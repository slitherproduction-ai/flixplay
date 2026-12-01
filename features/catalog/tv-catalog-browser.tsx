import { useTvPages } from "./use-tv-pages";
import { appLocale, tr } from "@/core/i18n";
import { useHiddenCategoryNames } from "./hidden-categories";
import { useAppStore } from "@/store/useAppStore";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, FlatList, StyleSheet, TextInput, View, useWindowDimensions } from "react-native";
import { Colors } from "@/constants/theme";
import { TVFocusable, type TVFocusableHandle } from "@/components/tv-focusable";
import { AppText } from "@/components/ui";
import { CatalogBackground } from "@/components/catalog-background";
import { focusRememberedTvTarget, hasRememberedTvFocus, isTvFocusReturning, prepareTvFocusReturn, rememberTvFocus } from "@/core/navigation/tv-focus-memory";
import { useTvFocusRestoration } from "@/hooks/use-tv-focus-restoration";
import { useTVMode } from "@/hooks/use-tv-mode";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fetchTmdbPersonFilmography } from "@/services/tmdb";
import { catalogTitleKey, displayCategory, displayTitle, warmTitleKeys } from "@/features/catalog/display";
import { sizedImage } from "@/features/images/sizedImage";

// ---------------------------------------------------------------------------
// Filmes e Séries em TV no formato do ELVANOQ Play para Roku (BrowseView):
//   • cabeçalho com total de títulos e categorias;
//   • painel de categorias à esquerda, com contagem — a primeira linha é
//     "Buscar título ou ator" e a grade muda ao parar sobre uma categoria;
//   • grade de pôsteres à direita, com o rótulo da categoria;
//   • rodapé com o título focado e seus dados.
//
// Também é usado no tablet na horizontal (toque): sem menu lateral, alvos de
// toque maiores, título sob cada pôster e sem as dicas do controle remoto.
// ---------------------------------------------------------------------------

export type TvCatalogEntry = {
  id: string;
  title: string;
  poster: string;
  rating: number;
  year: number;
  category: string;
  /** ID estável do grupo no painel, quando disponível. */
  categoryId?: string;
  /** Duração (filme) ou temporadas (série). */
  detail: string;
  quality?: string;
};

type CategoryRow = {
  key: string;
  name: string;
  total: number | null;
  icon?: "search" | "star" | "grid-outline";
  special?: boolean;
  categoryId?: string;
  /** Nome original do provedor, sem a limpeza exclusiva de apresentação. */
  categoryName?: string;
};

const SEARCH_KEY = "__search";
const FAVORITES_KEY = "__favorites";
const ALL_KEY = "__all";
/** Mesmo atraso do `requestTimer` do Roku: rolar a lista não troca a grade a cada tecla. */
const CATEGORY_SETTLE_MS = 350;
const SEARCH_LIMIT = 120;

type Props = {
  kind: "movies" | "series";
  entries: TvCatalogEntry[];
  /** Ordem e IDs das categorias como chegam da lista (painel do provedor). */
  categories: { id: string; name: string }[];
  favoriteIds: string[];
  isSyncing: boolean;
  syncProgress: string | null;
  syncError: string | null;
  onOpen: (id: string) => void;
  onRefresh: () => void;
  /** Recupera sob demanda categorias que o catálogo global do provedor trouxe vazias. */
  onCategoryDemand?: (category: { id: string; name: string }) => void;
};

function formatCount(value: number) {
  return value.toLocaleString(appLocale());
}

const PosterTile = memo(function PosterTile({
  entry,
  width,
  index,
  focusScope,
  preferred,
  restore,
  nextFocusLeft,
  touch,
  onOpen,
  onFocusEntry,
}: {
  entry: TvCatalogEntry;
  width: number;
  index: number;
  focusScope: string;
  preferred: boolean;
  /** Pode retomar o foco lembrado (falso enquanto o foco está nas categorias). */
  restore: boolean;
  /** Primeira coluna: ← volta à categoria selecionada, não à mais próxima na tela. */
  nextFocusLeft?: number;
  touch: boolean;
  onOpen: (id: string) => void;
  onFocusEntry: (entry: TvCatalogEntry) => void;
}) {
  const tile = (
    <TVFocusable
      accessibilityRole="button"
      accessibilityLabel={`${entry.title}${entry.rating > 0 ? `, nota ${entry.rating.toFixed(1)}` : ""}`}
      focusId={entry.id}
      focusScope={focusScope}
      focusIndex={index}
      restoreFocus={restore}
      hasTVPreferredFocus={preferred}
      nextFocusLeft={nextFocusLeft}
      onFocus={() => onFocusEntry(entry)}
      onPress={() => {
        if (restore) {
          rememberTvFocus(focusScope, entry.id, index);
          prepareTvFocusReturn(focusScope);
        }
        onOpen(entry.id);
      }}
      focusStyle={styles.posterFocused}
      style={[styles.poster, { width, height: Math.round(width * 1.5) }]}
    >
      <Image source={{ uri: sizedImage(entry.poster, "poster") }} contentFit="cover" transition={touch ? 180 : 0} recyclingKey={entry.id} style={StyleSheet.absoluteFill} />
      {!entry.poster ? (
        <View style={styles.posterFallback}>
          <AppText numberOfLines={3} style={styles.posterFallbackText}>{displayTitle(entry.title)}</AppText>
        </View>
      ) : null}
      {entry.quality ? (
        <View style={styles.posterQuality}><AppText style={styles.posterQualityText}>{entry.quality}</AppText></View>
      ) : null}
    </TVFocusable>
  );
  if (!touch) return tile;
  // No toque não há foco para alimentar o rodapé: o título vai sob o pôster.
  return (
    <View style={{ width }}>
      {tile}
      <AppText numberOfLines={1} style={styles.touchPosterTitle}>{displayTitle(entry.title)}</AppText>
      <AppText numberOfLines={1} style={styles.touchPosterMeta}>
        {[entry.year > 0 ? String(entry.year) : "", entry.rating > 0 ? `★ ${entry.rating.toFixed(1)}` : ""].filter(Boolean).join("  ·  ")}
      </AppText>
    </View>
  );
});

type FooterState =
  | { kind: "entry"; entry: TvCatalogEntry }
  | { kind: "category"; category: CategoryRow }
  | null;

function createFooterStore() {
  let value: FooterState = null;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next: FooterState) => {
      value = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/**
 * Faixa do título (ou da categoria) sob o foco, acima da grade — como no
 * Roku, LG e MSX. Só ela é redesenhada ao navegar; a altura é fixa para a
 * grade não pular quando o conteúdo muda.
 */
function CatalogFooter({ store, visibleCount }: { store: ReturnType<typeof createFooterStore>; visibleCount: number }) {
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  if (!state) return <View style={styles.footer} />;
  let title: string;
  let meta: string;
  let rating = 0;
  if (state.kind === "category") {
    const { category } = state;
    title = category.special ? "Buscar" : category.name;
    meta = category.special
      ? "OK  digitar o nome do título ou de um ator"
      : `${formatCount(category.total ?? 0)} títulos   •   →  ou  OK para ver os títulos`;
  } else {
    const { entry } = state;
    rating = entry.rating;
    title = displayTitle(entry.title);
    meta = [
      entry.year > 0 ? String(entry.year) : "",
      entry.detail,
      displayCategory(entry.category),
      entry.rating > 0 ? `Nota ${entry.rating.toFixed(1)}` : "",
    ].filter(Boolean).join("   •   ");
  }
  return (
    <View pointerEvents="none" style={styles.footer}>
      <AppText numberOfLines={1} style={styles.footerTitle}>{title}</AppText>
      <View style={styles.footerRow}>
        {rating > 0 ? <Ionicons name="star" size={11} color={Colors.amber} /> : null}
        <AppText numberOfLines={1} style={styles.footerMeta}>{meta}</AppText>
        <AppText style={styles.footerCount}>{formatCount(visibleCount)} títulos</AppText>
      </View>
    </View>
  );
}

const CategoryRowItem = memo(function CategoryRowItem({
  item,
  index,
  kind,
  selected,
  preferred,
  touch,
  onFocusRow,
  onPressRow,
  onSelectedTag,
}: {
  item: CategoryRow;
  index: number;
  kind: string;
  selected: boolean;
  preferred: boolean;
  touch: boolean;
  onFocusRow: (item: CategoryRow) => void;
  onPressRow: (item: CategoryRow) => void;
  onSelectedTag: (tag: number | null) => void;
}) {
  const [focused, setFocused] = useState(false);
  const rowRef = useRef<TVFocusableHandle>(null);
  useEffect(() => {
    if (selected) onSelectedTag(rowRef.current?.getNodeHandle() ?? null);
  }, [onSelectedTag, selected]);
  const highlight = selected || item.special;
  return (
    <TVFocusable
      ref={rowRef}
      accessibilityRole="button"
      accessibilityLabel={item.total !== null ? `${item.name}, ${item.total} títulos` : item.name}
      accessibilityState={{ selected }}
      hasTVPreferredFocus={preferred}
      focusId={`${kind}-category-${item.key}`}
      focusScope={`${kind}-categories`}
      focusIndex={index}
      onFocus={() => { setFocused(true); onFocusRow(item); }}
      onBlur={() => setFocused(false)}
      onPress={() => onPressRow(item)}
      focusStyle={styles.categoryFocused}
      style={({ pressed }) => [styles.categoryRow, touch && styles.touchCategoryRow, selected && styles.categoryRowSelected, pressed && styles.categoryPressed]}
    >
      {item.icon ? (
        <Ionicons name={item.icon} size={12} color={focused ? Colors.background : highlight ? Colors.blueBright : Colors.muted} />
      ) : !touch ? (
        <View style={[styles.categoryDot, selected && styles.categoryDotSelected, selected && focused && styles.categoryDotFocused]} />
      ) : selected && !focused ? <View style={styles.categoryMarker} /> : null}
      <AppText numberOfLines={1} style={[styles.categoryName, touch && styles.touchCategoryName, highlight && styles.categoryNameSelected, focused && styles.categoryTextFocused]}>{item.name}</AppText>
      {item.total !== null ? (
        <AppText style={[styles.categoryCount, selected && styles.categoryCountSelected, focused && styles.categoryTextFocused]}>{formatCount(item.total)}</AppText>
      ) : null}
    </TVFocusable>
  );
});

export function TvCatalogBrowser({
  kind,
  entries,
  categories: providerCategories,
  favoriteIds,
  isSyncing,
  syncProgress,
  syncError,
  onOpen,
  onRefresh,
  onCategoryDemand,
}: Props) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const touch = !useTVMode();
  const focusScope = `${kind}-grid`;
  const sectionTitle = kind === "movies" ? "Filmes" : "Séries";
  const noun = kind === "movies" ? "filme" : "série";

  const [selectedKey, setSelectedKey] = useState<string>(ALL_KEY);
  // O item sob o foco alimenta só o rodapé. Guardá-lo em estado da tela
  // redesenhava painel e grade a cada tecla — lento em Fire TV Stick.
  const footerStore = useRef(createFooterStore()).current;
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [searchResults, setSearchResults] = useState<TvCatalogEntry[]>([]);
  const [searchPerson, setSearchPerson] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A grade só pode puxar o foco (primeiro pôster ou pôster lembrado) enquanto
  // o usuário está nela ou ainda não saiu dela. Com o foco nas categorias, a
  // grade que remonta ao trocar de categoria ("Todas") não rouba mais o foco.
  const [gridMayFocus, setGridMayFocus] = useState(true);
  const gridHadFocus = useRef(false);
  const visibleCountRef = useRef(0);
  const selectedKeyRef = useRef<string>(ALL_KEY);
  const [selectedRowTag, setSelectedRowTag] = useState<number | null>(null);
  const inputRef = useRef<TextInput>(null);
  const searchGeneration = useRef(0);

  // Layout derivado do Roku (painel 400 px + grade de 6 colunas a 1920 px).
  const contentWidth = width - (touch ? insets.left + insets.right : 0);
  const sidePadding = touch ? 32 : 28;
  const panelWidth = Math.round(touch ? Math.min(280, Math.max(220, contentWidth * 0.22)) : Math.min(220, Math.max(180, contentWidth * 0.22)));
  const panelGap = touch ? 24 : 20;
  const columns = touch && contentWidth >= 1400 ? 7 : 6;
  const gridGap = 12;
  const gridWidth = contentWidth - sidePadding * 2 - panelWidth - panelGap;
  // Desconta o recuo interno da grade (espaço para a ampliação do foco).
  const gridInset = 8;
  const posterWidth = Math.floor((gridWidth - gridInset * 2 - gridGap * (columns - 1)) / columns);
  const { listRef, onScrollToIndexFailed } = useTvFocusRestoration<TvCatalogEntry>(focusScope, !touch, columns);

  const server = useAppStore(state => state.activeServerId);
  const revision = useAppStore(state => kind === "movies" ? state.contentCache.vodRevision : state.contentCache.seriesRevision);
  const hidden = useHiddenCategoryNames(kind);
  const [actorTitles, setActorTitles] = useState<string[]>([]);
  const categoryId = selectedKey.startsWith("category:") ? selectedKey.slice(9) : undefined;
  const category = categoryId ? providerCategories.find(row => row.id === categoryId)?.name
    : selectedKey.startsWith("category-name:") ? selectedKey.slice(14) : undefined;
  const pages = useTvPages(server ?? "", kind === "movies" ? "vodMovies" : "seriesList", revision, {
    categoryId, category, hidden: [...hidden],
    sort: kind === "movies" ? "added_desc" : "name_asc",
    ids: selectedKey === FAVORITES_KEY ? favoriteIds : undefined,
    query: selectedKey === SEARCH_KEY ? submittedQuery : undefined,
    titles: selectedKey === SEARCH_KEY ? actorTitles : undefined,
  }, selectedKey !== SEARCH_KEY || submittedQuery.length >= 2);
  const totalEntries = revision ? pages.counts.reduce((n, row) => n + row.total, 0) : entries.length;

  const counts = useMemo(() => {
    const byName = new Map<string, number>();
    const byId = new Map<string, number>();
    if (revision) {
      for (const row of pages.counts) {
        byName.set(row.name, (byName.get(row.name) ?? 0) + row.total);
        if (row.id) byId.set(row.id, (byId.get(row.id) ?? 0) + row.total);
      }
      return { byName, byId };
    }
    for (const entry of entries) {
      const name = entry.category || "Sem categoria";
      byName.set(name, (byName.get(name) ?? 0) + 1);
      if (entry.categoryId) byId.set(entry.categoryId, (byId.get(entry.categoryId) ?? 0) + 1);
    }
    return { byName, byId };
  }, [entries, revision, pages.counts]);
  const providerCategoryNames = useMemo(
    () => new Map(providerCategories.map((category) => [category.id, category.name])),
    [providerCategories],
  );

  const categories = useMemo<CategoryRow[]>(() => {
    const ordered: CategoryRow[] = [
      { key: SEARCH_KEY, name: "Buscar título ou ator", total: null, icon: "search", special: true },
      { key: FAVORITES_KEY, name: "Minha Lista", total: favoriteIds.length, icon: "star" },
      { key: ALL_KEY, name: "Todas", total: totalEntries, icon: "grid-outline" },
    ];
    const seen = new Set<string>();
    for (const category of providerCategories) {
      if (seen.has(category.id)) continue;
      seen.add(category.id);
      const total = counts.byId.get(category.id) ?? counts.byName.get(category.name) ?? 0;
      ordered.push({ key: `category:${category.id}`, name: displayCategory(category.name), total, categoryId: category.id, categoryName: category.name });
    }
    // Categorias presentes nos títulos mas ausentes da lista de categorias.
    const knownNames = new Set(providerCategoryNames.values());
    for (const [name, total] of counts.byName) {
      if (!knownNames.has(name)) ordered.push({ key: `category-name:${name}`, name: displayCategory(name), total, categoryName: name });
    }
    return ordered;
  }, [providerCategories, providerCategoryNames, counts, totalEntries, favoriteIds.length]);

  const realCategoryCount = categories.length - 3;

  const selectedCategory = categories.find((category) => category.key === selectedKey) ?? categories[2];

  // Primeira abertura (lista completa ainda baixando, "Todas" vazia): carrega
  // sozinho as primeiras categorias, para a grade não abrir em branco.
  const autoDemanded = useRef(false);
  useEffect(() => {
    if (autoDemanded.current || !onCategoryDemand || !revision || pages.loading) return;
    if (selectedKey !== ALL_KEY || totalEntries > 0) return;
    const firstEmpty = categories.filter((category) => category.categoryId && category.categoryName && category.total === 0).slice(0, 1);
    if (firstEmpty.length === 0) return;
    autoDemanded.current = true;
    for (const category of firstEmpty) onCategoryDemand({ id: category.categoryId!, name: category.categoryName! });
  }, [categories, onCategoryDemand, pages.loading, revision, selectedKey, totalEntries]);

  const visibleEntries = useMemo(() => {
    if (revision) return pages.entries;
    if (selectedKey === SEARCH_KEY) return searchResults;
    if (selectedKey === ALL_KEY) return entries;
    if (selectedKey === FAVORITES_KEY) {
      const ids = new Set(favoriteIds);
      return entries.filter((entry) => ids.has(entry.id));
    }
    return entries.filter((entry) => selectedCategory?.categoryId
      ? entry.categoryId === selectedCategory.categoryId
        || (!entry.categoryId && entry.category === providerCategoryNames.get(selectedCategory.categoryId))
      : (entry.category || "Sem categoria") === selectedCategory?.categoryName);
  }, [revision, pages.entries, entries, favoriteIds, providerCategoryNames, searchResults, selectedCategory, selectedKey]);

  visibleCountRef.current = visibleEntries.length;
  selectedKeyRef.current = selectedKey;

  useEffect(() => () => { if (settleTimer.current) clearTimeout(settleTimer.current); }, []);

  const selectCategory = useCallback((category: CategoryRow) => {
    setSelectedKey(category.key);
    // Vazia: baixa na hora. Com títulos: o hook atualiza em segundo plano
    // (uma vez por sessão), como o Roku faz ao abrir cada categoria.
    if (category.categoryId && category.categoryName) {
      onCategoryDemand?.({ id: category.categoryId, name: category.categoryName });
    }
  }, [onCategoryDemand]);

  const handleCategoryFocus = useCallback((category: CategoryRow) => {
    // Voltando de Detalhes, o Android pode dar o foco à primeira categoria
    // ("Buscar título ou ator"): devolve ao título e não troca de categoria.
    if (isTvFocusReturning(focusScope)) {
      if (settleTimer.current) clearTimeout(settleTimer.current);
      setGridMayFocus(true);
      focusRememberedTvTarget(focusScope);
      return;
    }
    footerStore.set({ kind: "category", category });
    // Foco inicial em "Todas" enquanto os títulos carregam não desliga o foco
    // automático da grade; qualquer outro movimento nas categorias desliga.
    const initialAll = !gridHadFocus.current && visibleCountRef.current === 0 && category.key === selectedKeyRef.current;
    if (!initialAll) setGridMayFocus(false);
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => selectCategory(category), CATEGORY_SETTLE_MS);
  }, [focusScope, footerStore, selectCategory]);

  const handleCategoryPress = useCallback((category: CategoryRow) => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    selectCategory(category);
    // "Buscar": OK abre o teclado, como no Roku.
    if (category.key === SEARCH_KEY) requestAnimationFrame(() => inputRef.current?.focus());
  }, [selectCategory]);

  const handleEntryFocus = useCallback((entry: TvCatalogEntry) => {
    footerStore.set({ kind: "entry", entry });
    gridHadFocus.current = true;
    setGridMayFocus(true);
  }, [footerStore]);

  // Busca: primeiro pergunta ao TMDB se o texto é um ator; depois procura na
  // lista pelo título e pela filmografia encontrada.
  const runSearch = useCallback(async (term: string) => {
    const trimmed = term.trim();
    const generation = searchGeneration.current + 1;
    searchGeneration.current = generation;
    setSubmittedQuery(trimmed);
    setActorTitles([]);
    setSearchPerson("");
    if (trimmed.length < 2) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }
    setSearchLoading(true);
    if (revision) {
      try {
        const result = await fetchTmdbPersonFilmography(trimmed, kind === "movies" ? "movie" : "tv");
        if (generation === searchGeneration.current && result) {
          setActorTitles(result.titles.map(catalogTitleKey).filter(Boolean));
          setSearchPerson(result.person);
        }
      } catch { /* resultados por título seguem disponíveis */ } finally {
        if (generation === searchGeneration.current) setSearchLoading(false);
      }
      return;
    }
    // Prepara as chaves em lotes antes de filtrar (não trava o controle remoto).
    await warmTitleKeys(entries.map((entry) => entry.title)).promise;
    if (generation !== searchGeneration.current) return;
    const wanted = catalogTitleKey(trimmed);
    const byTitle = entries.filter((entry) => catalogTitleKey(entry.title).includes(wanted));
    let results = byTitle;
    let person = "";
    try {
      const filmography = await fetchTmdbPersonFilmography(trimmed, kind === "movies" ? "movie" : "tv");
      if (filmography && filmography.titles.length > 0) {
        const titles = new Set(filmography.titles.map(catalogTitleKey).filter(Boolean));
        const byPerson = entries.filter((entry) => titles.has(catalogTitleKey(entry.title)));
        if (byPerson.length > 0) {
          person = filmography.person;
          const seen = new Set(byPerson.map((entry) => entry.id));
          results = [...byPerson, ...byTitle.filter((entry) => !seen.has(entry.id))];
        }
      }
    } catch { /* busca por ator é opcional */ }
    if (generation !== searchGeneration.current) return;
    setSearchPerson(person);
    setSearchResults(results.slice(0, SEARCH_LIMIT));
    setSearchLoading(false);
  }, [entries, kind, revision]);

  useEffect(() => {
    if (selectedKey !== SEARCH_KEY) return;
    const timer = setTimeout(() => { void runSearch(query); }, 450);
    return () => clearTimeout(timer);
  }, [query, runSearch, selectedKey]);

  const eyebrow = selectedKey === SEARCH_KEY
    ? (submittedQuery
      ? `Resultados para "${submittedQuery}"${searchPerson ? ` · com ${searchPerson}` : ""}`
      : "Busca")
    : selectedCategory.name;

  const renderCategory = useCallback(({ item, index }: { item: CategoryRow; index: number }) => (
    <CategoryRowItem
      item={item}
      index={index}
      kind={kind}
      touch={touch}
      selected={item.key === selectedKey}
      preferred={!touch && item.key === ALL_KEY && selectedKey === ALL_KEY && gridMayFocus && !gridHadFocus.current && visibleEntries.length === 0}
      onFocusRow={handleCategoryFocus}
      onPressRow={handleCategoryPress}
      onSelectedTag={setSelectedRowTag}
    />
  ), [gridMayFocus, handleCategoryFocus, handleCategoryPress, kind, selectedKey, touch, visibleEntries.length]);

  const preferFirstPoster = gridMayFocus && !hasRememberedTvFocus(focusScope);
  const renderPoster = useCallback(({ item, index }: { item: TvCatalogEntry; index: number }) => (
    <PosterTile
      entry={item}
      width={posterWidth}
      index={index}
      focusScope={focusScope}
      preferred={!touch && preferFirstPoster && index === 0}
      restore={!touch && gridMayFocus}
      nextFocusLeft={!touch && index % columns === 0 ? selectedRowTag ?? undefined : undefined}
      touch={touch}
      onOpen={onOpen}
      onFocusEntry={handleEntryFocus}
    />
  ), [columns, focusScope, gridMayFocus, handleEntryFocus, onOpen, posterWidth, preferFirstPoster, selectedRowTag, touch]);

  const emptyMessage = pages.loading ? "Carregando catálogo…" : selectedKey === SEARCH_KEY
    ? (searchLoading
      ? "Buscando em todo o catálogo…"
      : submittedQuery.length >= 2
        ? `Nada encontrado para "${submittedQuery}". Tente outro título ou o nome de um ator.`
        : `Aperte OK em "Buscar" e digite o nome ${kind === "movies" ? "do filme" : "da série"} ou de um ator.`)
    : selectedKey === FAVORITES_KEY
      ? `Nenhum${kind === "series" ? "a" : ""} ${noun} na Minha Lista ainda.`
      : isSyncing
        ? (syncProgress ?? "Carregando catálogo…")
        : "Nenhum título encontrado na lista atual.";

  return (
    <View style={styles.screen}>
      <CatalogBackground />
      <LinearGradient
        pointerEvents="none"
        colors={["rgba(47,123,255,0.10)", "rgba(7,11,20,0)"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.6, y: 0.5 }}
        style={StyleSheet.absoluteFill}
      />

      <View style={[styles.header, { paddingHorizontal: sidePadding, paddingTop: (touch ? insets.top + 18 : 26) }]}>
        <View style={styles.headerCopy}>
          <AppText style={[styles.title, touch && styles.touchTitle]}>{sectionTitle}</AppText>
          <AppText style={[styles.count, touch && styles.touchCount]}>
            {isSyncing && entries.length === 0
              ? (syncProgress ?? "Carregando…")
              : `${formatCount(totalEntries)} títulos   •   ${formatCount(realCategoryCount)} categorias`}
          </AppText>
        </View>
        <View style={styles.headerRight}>
          {touch ? null : <AppText style={styles.hint}>
            {kind === "series" ? "←  Categorias e Busca   •   OK  Temporadas e episódios" : "←  Categorias e Busca   •   OK  Detalhes e assistir"}
          </AppText>}
          {syncError || pages.error ? (
            <TVFocusable accessibilityRole="button" accessibilityLabel="Tentar sincronizar novamente" onPress={pages.error ? pages.retry : onRefresh} style={styles.retry} focusStyle={styles.retryFocused}>
              <Ionicons name="refresh" size={12} color={Colors.background} />
              <AppText style={styles.retryText}>Tentar novamente</AppText>
            </TVFocusable>
          ) : isSyncing ? <ActivityIndicator size="small" color={Colors.blueBright} /> : null}
        </View>
      </View>

      <View style={[styles.body, { paddingHorizontal: sidePadding, gap: panelGap }]}>
        <View style={[styles.panel, { width: panelWidth }]}>
          <AppText style={styles.panelTitle}>Categorias</AppText>
          <FlatList
            data={categories}
            keyExtractor={(item) => item.key}
            renderItem={renderCategory}
            showsVerticalScrollIndicator={false}
            initialNumToRender={16}
            windowSize={7}
            contentContainerStyle={styles.panelList}
          />
        </View>

        <View style={styles.gridArea}>
          <AppText numberOfLines={1} style={styles.eyebrow}>{eyebrow}</AppText>
          {touch ? null : <CatalogFooter store={footerStore} visibleCount={visibleEntries.length} />}
          {selectedKey === SEARCH_KEY ? (
            <View style={[styles.searchBox, touch && styles.touchSearchBox]}>
              <Ionicons name="search" size={14} color={Colors.blueBright} />
              <TextInput
                ref={inputRef}
                onFocus={() => { if (isTvFocusReturning(focusScope)) focusRememberedTvTarget(focusScope); }}
                value={query}
                onChangeText={setQuery}
                onSubmitEditing={() => { void runSearch(query); }}
                placeholder={tr(`Nome ${kind === "movies" ? "do filme" : "da série"} ou de um ator`)}
                placeholderTextColor={Colors.subtle}
                returnKeyType="search"
                autoCorrect={false}
                autoCapitalize="none"
                style={[styles.searchInput, touch && styles.touchSearchInput]}
                accessibilityLabel="Buscar título ou ator"
              />
              {searchLoading ? <ActivityIndicator size="small" color={Colors.blueBright} /> : null}
            </View>
          ) : null}
          <FlatList
            ref={listRef}
            key={`${kind}-grid-${columns}-${selectedKey}`}
            data={visibleEntries}
            onEndReached={revision ? pages.loadMore : undefined}
            onEndReachedThreshold={0.6}
            numColumns={columns}
            keyExtractor={(item) => item.id}
            renderItem={renderPoster}
            columnWrapperStyle={{ gap: gridGap }}
            ItemSeparatorComponent={() => <View style={{ height: touch ? 18 : gridGap + 2 }} />}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.gridContent, { paddingBottom: touch ? 32 : Math.round(height * 0.08) }]}
            initialNumToRender={18}
            maxToRenderPerBatch={18}
            windowSize={5}
            removeClippedSubviews
            onScrollToIndexFailed={onScrollToIndexFailed}
            ListEmptyComponent={
              <View style={styles.empty}>
                <Ionicons name={selectedKey === SEARCH_KEY ? "search" : kind === "movies" ? "film-outline" : "albums-outline"} size={26} color={Colors.subtle} />
                <AppText style={styles.emptyText}>{emptyMessage}</AppText>
              </View>
            }
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  header: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 16, paddingTop: 26, paddingBottom: 14 },
  headerCopy: { gap: 3 },
  title: { fontFamily: "Inter_700Bold", fontSize: 22, lineHeight: 27, letterSpacing: -0.5, color: Colors.text },
  count: { fontSize: 10, color: Colors.muted },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 12 },
  hint: { fontSize: 10, color: Colors.muted },
  retry: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7, backgroundColor: Colors.white },
  retryFocused: { borderWidth: 2, borderColor: Colors.blueBright },
  retryText: { fontFamily: "Inter_600SemiBold", fontSize: 10, color: Colors.background },

  body: { flex: 1, flexDirection: "row" },
  // Trilho das categorias: superfície única, sem moldura (TvTone.rail).
  panel: { paddingTop: 10, paddingHorizontal: 6, borderTopLeftRadius: 14, borderTopRightRadius: 14, backgroundColor: "rgba(10,16,28,0.92)" },
  panelTitle: { marginBottom: 6, paddingHorizontal: 8, fontFamily: "Inter_500Medium", fontSize: 11, color: Colors.muted },
  panelList: { gap: 2, paddingBottom: 24 },
  categoryRow: { minHeight: 26, flexDirection: "row", alignItems: "center", gap: 7, paddingLeft: 10, paddingRight: 8, borderRadius: 7, borderWidth: 1, borderColor: "transparent" },
  // Selecionada = fundo elevado + ponto ciano; em foco = pílula clara (a
  // mesma regra do menu da Início e dos Ajustes).
  categoryRowSelected: { backgroundColor: "rgba(238,242,248,0.05)" },
  categoryFocused: { backgroundColor: "rgba(238,242,248,0.10)", borderColor: "rgba(238,242,248,0.55)", transform: [{ scale: 1 }] },
  categoryDot: { width: 5, height: 5, borderRadius: 3, marginRight: 1, backgroundColor: "transparent" },
  categoryDotSelected: { backgroundColor: Colors.text },
  categoryDotFocused: { backgroundColor: Colors.text },
  categoryMarker: { position: "absolute", left: 0, top: 6, bottom: 6, width: 3, borderRadius: 2, backgroundColor: Colors.text },
  categoryName: { flex: 1, fontSize: 11, color: "#C9D3E3" },
  categoryNameSelected: { fontFamily: "Inter_600SemiBold", color: Colors.text },
  categoryCount: { fontSize: 9, color: Colors.muted },
  categoryCountSelected: { color: "#9AA6BD" },
  categoryTextFocused: { fontFamily: "Inter_600SemiBold", color: Colors.text },
  categoryPressed: { opacity: 0.7 },
  // Tablet (toque): alvos de 40 dp e texto maior.
  touchCategoryRow: { minHeight: 40, borderRadius: 9 },
  touchCategoryName: { fontSize: 13 },
  touchTitle: { fontSize: 28, lineHeight: 34 },
  touchCount: { fontSize: 12 },
  touchSearchBox: { height: 44 },
  touchSearchInput: { height: 44, fontSize: 14 },
  touchPosterTitle: { marginTop: 7, fontFamily: "Inter_600SemiBold", fontSize: 12, color: Colors.text },
  touchPosterMeta: { marginTop: 2, fontSize: 10, color: Colors.muted },

  gridArea: { flex: 1, minWidth: 0 },
  eyebrow: { marginTop: 2, marginBottom: 10, fontFamily: "Inter_500Medium", fontSize: 11, color: Colors.muted },
  searchBox: { flexDirection: "row", alignItems: "center", gap: 8, height: 36, marginBottom: 12, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: "rgba(127,178,255,0.28)", backgroundColor: "rgba(13,20,34,0.9)" },
  searchInput: { flex: 1, height: 36, paddingVertical: 0, fontFamily: "Inter_500Medium", fontSize: 12, color: Colors.text },
  gridContent: { paddingTop: 8, paddingHorizontal: 8 },
  poster: { overflow: "hidden", borderRadius: 9, borderWidth: 1, borderColor: "rgba(190,222,255,0.10)", backgroundColor: Colors.backgroundRaised },
  // Foco do pôster: anel branco + leve ampliação (branco = onde estou).
  posterFocused: { borderWidth: 1.5, borderColor: "rgba(238,242,248,0.85)", transform: [{ scale: 1.03 }] },
  posterFallback: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", padding: 8 },
  posterFallbackText: { textAlign: "center", fontFamily: "Inter_600SemiBold", fontSize: 10, color: Colors.muted },
  posterQuality: { position: "absolute", top: 5, right: 5, paddingHorizontal: 4, paddingVertical: 1, borderRadius: 3, backgroundColor: "rgba(7,11,20,0.78)" },
  posterQualityText: { fontFamily: "Inter_700Bold", fontSize: 7, letterSpacing: 0.3, color: Colors.text },
  empty: { alignItems: "center", justifyContent: "center", gap: 10, paddingTop: 70, paddingHorizontal: 30 },
  emptyText: { maxWidth: 380, textAlign: "center", fontSize: 12, lineHeight: 17, color: Colors.muted },
  footer: { height: 46, marginBottom: 6, paddingHorizontal: 8, gap: 4, justifyContent: "center" },
  footerTitle: { fontFamily: "Inter_700Bold", fontSize: 18, lineHeight: 22, letterSpacing: -0.3, color: Colors.text },
  footerRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  footerMeta: { flex: 1, fontSize: 11, color: "#B8C1CE" },
  footerCount: { fontSize: 10, color: Colors.muted },
});
