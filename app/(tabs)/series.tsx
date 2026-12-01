import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useMemo, useDeferredValue, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Colors } from "@/constants/theme";
import { TVFocusable } from "@/components/tv-focusable";
import { useTVMode } from "@/hooks/use-tv-mode";
import { useResponsiveLayout } from "@/hooks/use-responsive-layout";
import { useSyncStatus } from "@/hooks/useXtreamSync";
import { AppText, EmptyState, PosterCard } from "@/components/ui";
import { useAppStore } from "@/store/useAppStore";
import type { SeriesItem } from "@/store/types";
import { withTvTabEviction } from "@/components/tv-tab-eviction";
import { useTvFocusRestoration } from "@/hooks/use-tv-focus-restoration";
import { useCatalogPagination } from "@/hooks/use-catalog-pagination";
import { CatalogBackground } from "@/components/catalog-background";
import { MobileCatalogHeader, type CatalogCategoryOption } from "@/features/catalog/mobile-catalog-header";
import { displayCategory } from "@/features/catalog/display";
import { useDedupedTitles } from "@/features/catalog/use-deduped-titles";
import { TvCatalogBrowser, type TvCatalogEntry } from "@/features/catalog/tv-catalog-browser";
import { useSeriesCategoryFallback } from "@/features/catalog/use-series-category-fallback";

import { useHiddenCategoryNames, withoutHidden } from "@/features/catalog/hidden-categories";
const SERIES_FOCUS_SCOPE = "series-grid";

/** Temporadas quando informadas; caso contrário, ano e categoria (nunca "Temporadas não…"). */
function seasonsMeta(count: number, year: number, genre: string): string {
  const parts = [
    count > 0 ? `${count} temporada${count !== 1 ? "s" : ""}` : year > 0 ? String(year) : "",
    displayCategory(genre),
  ];
  return parts.filter(Boolean).join(" · ");
}

const FAVORITES_KEY = "__favorites__";
const ALL_KEY = "__all__";

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------

function SeriesScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const tvMode = useTVMode();
  const { isTablet, isTabletLandscape, contentPadding } = useResponsiveLayout();
  const [genre, setGenre] = useState(ALL_KEY);
  const [query, setQuery] = useState("");
  // A digitação continua fluida: o filtro de milhares de itens roda com o
  // valor "atrasado" e o React descarta os cálculos que ficaram velhos.
  const deferredQuery = useDeferredValue(query);

  const hPad = tvMode ? 46 : isTablet ? contentPadding : 16;
  // Sem menu lateral na TV: a seção usa a largura inteira.
  const availableWidth = width;
  const numColumns = tvMode
    ? (width >= 1500 ? 9 : width >= 1100 ? 7 : 6)
    : (isTabletLandscape ? 6 : isTablet ? 4 : width >= 1000 ? 5 : width >= 700 ? 4 : 3);
  const colGap = tvMode ? 12 : 10;
  const cardWidth = Math.floor((availableWidth - hPad * 2 - colGap * (numColumns - 1)) / numColumns);
  // TvCatalogBrowser owns TV focus restoration; the mobile list is not mounted there.
  const { listRef, onScrollToIndexFailed } = useTvFocusRestoration<SeriesItem>(SERIES_FOCUS_SCOPE, false, numColumns);

  const pagedTv = useAppStore(state => Boolean(state.contentCache.seriesRevision));
  const allSeries = useAppStore((state) => state.contentCache.seriesList);
  const hiddenCategories = useHiddenCategoryNames("series");
  const seriesList = useMemo(() => withoutHidden(allSeries, hiddenCategories, (item) => item.genre), [allSeries, hiddenCategories]);
  const activeServerId = useAppStore((state) => state.activeServerId);
  const allCategories = useAppStore((state) => state.contentCache.seriesCategories);
  const cachedCategories = useMemo(() => withoutHidden(allCategories, hiddenCategories, (item) => item.name), [allCategories, hiddenCategories]);
  const favoriteSeriesIds = useAppStore((state) => state.favoriteSeriesIds);
  const { isSyncing, syncError, syncProgress, refresh } = useSyncStatus();
  const { loadCategory: loadSeriesCategory } = useSeriesCategoryFallback();

  const genres = useMemo<CatalogCategoryOption[]>(
    () => [
      { key: FAVORITES_KEY, label: "Favoritos" },
      { key: ALL_KEY, label: "Todas" },
      ...cachedCategories.map((category) => ({ key: category.id, label: category.name })),
    ],
    [cachedCategories],
  );
  const selectedCategory = useMemo(
    () => cachedCategories.find((category) => category.id === genre),
    [cachedCategories, genre],
  );

  const filteredSeries = useMemo(() => {
    if (pagedTv) return [];
    if (genre === FAVORITES_KEY) {
      return seriesList.filter((item) => favoriteSeriesIds.includes(item.id));
    }
    const q = deferredQuery.trim().toLowerCase();
    return seriesList.filter((item) => {
      const matchGenre = genre === ALL_KEY || (selectedCategory
        ? item.categoryId === selectedCategory.id || (!item.categoryId && item.genre === selectedCategory.name)
        : false);
      const matchQ = !q || `${item.title} ${item.genre}`.toLowerCase().includes(q);
      return matchGenre && matchQ;
    });
  }, [pagedTv, seriesList, genre, deferredQuery, favoriteSeriesIds, selectedCategory]);
  const pager = useCatalogPagination<SeriesItem>(activeServerId, "seriesList", {
    categoryName: selectedCategory?.name ?? "",
    query: genre === FAVORITES_KEY ? "" : query.trim(),
    sort: "name_asc",
  });
  // Versões da mesma série (dublada/legendada) viram um único cartão.
  // O agrupamento é preparado em segundo plano para não travar a tela.
  const pagedSeries = useMemo(() => withoutHidden(pager.items, hiddenCategories, (item) => item.genre), [pager.items, hiddenCategories]);
  const visibleSeries = useDedupedTitles(pager.enabled && genre !== FAVORITES_KEY ? pagedSeries : filteredSeries);

  const handleSeries = useCallback(
    (id: string) => { router.push(`/details/${id}`); },
    [router],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: SeriesItem; index: number }) => (
      <PosterCard
        title={item.title}
        image={item.poster}
        meta={seasonsMeta(item.seasonsCount, item.year, item.genre)}
        rating={item.rating}
        width={cardWidth}
        focusId={item.id}
        focusScope={SERIES_FOCUS_SCOPE}
        focusIndex={index}
        restoreFocus={tvMode}
        onPress={() => handleSeries(item.id)}
      />
    ),
    [cardWidth, handleSeries, tvMode],
  );

  const keyExtractor = useCallback((item: SeriesItem) => item.id, []);
  const isEmpty = !isSyncing && seriesList.length === 0;

  const handleSetGenre = useCallback((g: string) => setGenre(g), []);

  // useMemo returns a React ELEMENT so FlatList reconciles in place and never
  // unmounts the header when filteredSeries.length changes during search.
  const listHeaderElement = useMemo(
    () => (
      <MobileCatalogHeader
        title="Séries"
        noun={{ singular: "série", plural: "séries" }}
        totalCount={seriesList.length}
        filteredCount={visibleSeries.length}
        isSyncing={isSyncing}
        syncProgress={syncProgress}
        syncError={syncError}
        onRetry={refresh}
        query={query}
        setQuery={setQuery}
        searchPlaceholder="Buscar por título ou gênero"
        categories={genres}
        category={genre}
        setCategory={handleSetGenre}
        favoritesKey={FAVORITES_KEY}
      />
    ),
    [isSyncing, syncError, syncProgress, genres, genre, visibleSeries.length, seriesList.length, refresh, handleSetGenre, query],
  );

  const listEmptyElement = useMemo(
    () =>
      isEmpty ? (
        <View style={styles.empty}>
          <Ionicons name="albums-outline" size={32} color={Colors.subtle} />
          <AppText style={styles.emptyTitle}>Nenhuma série disponível</AppText>
          <AppText style={styles.emptyBody}>
            Toque em Atualizar para baixar o catálogo do servidor.
          </AppText>
          <TVFocusable
            onPress={refresh}
            style={styles.syncBtn}
            accessibilityLabel="Sincronizar séries"
          >
            <Ionicons name="refresh" size={15} color={Colors.white} />
            <AppText style={styles.syncBtnText}>Sincronizar agora</AppText>
          </TVFocusable>
        </View>
      ) : genre === FAVORITES_KEY ? (
        <View style={styles.empty}>
          <Ionicons name="star-outline" size={32} color={Colors.subtle} />
          <AppText style={styles.emptyTitle}>Sem séries favoritas</AppText>
          <AppText style={styles.emptyBody}>
            Abra uma série e toque em Mais tarde para salvar para depois.
          </AppText>
        </View>
      ) : (
        <EmptyState
          title="Nenhuma série encontrada"
          body="Tente buscar por outro título ou selecione Todas para explorar o catálogo."
        />
      ),
    [isEmpty, refresh, genre],
  );

  // TV: navegação no formato do ELVANOQ Play para Roku (painel de categorias
  // + grade de pôsteres), na ordem em que as séries chegam da lista.
  // O mesmo navegador atende o tablet na horizontal (toque).
  const catalogBrowserMode = tvMode || isTabletLandscape;
  const tvEntriesRaw = useMemo<TvCatalogEntry[]>(() => {
    if (!catalogBrowserMode || pagedTv) return [];
    return seriesList.map((item) => ({
      id: item.id,
      title: item.title,
      poster: item.poster,
      rating: item.rating,
      year: item.year,
      category: item.genre,
      categoryId: item.categoryId,
      detail: item.seasonsCount > 0 ? `${item.seasonsCount} temporada${item.seasonsCount !== 1 ? "s" : ""}` : "",
    }));
  }, [catalogBrowserMode, pagedTv, seriesList]);
  const tvEntries = useDedupedTitles(tvEntriesRaw);
  const tvCategories = cachedCategories;

  if (catalogBrowserMode) {
    return (
      <TvCatalogBrowser
        kind="series"
        entries={tvEntries}
        categories={tvCategories}
        favoriteIds={favoriteSeriesIds}
        isSyncing={isSyncing}
        syncProgress={syncProgress}
        syncError={syncError}
        onOpen={handleSeries}
        onRefresh={refresh}
        onCategoryDemand={loadSeriesCategory}
      />
    );
  }

  return (
    <View style={styles.screen}>
      <CatalogBackground />
      <View style={styles.ambient} />
      <FlatList
        ref={listRef}
        key={`series-${numColumns}`}
        data={visibleSeries}
        numColumns={numColumns}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ListHeaderComponent={listHeaderElement}
        ListEmptyComponent={listEmptyElement}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="none"
        // Atualizar o catálogo: puxar a lista para baixo (o andamento aparece no cabeçalho).
        refreshControl={<RefreshControl refreshing={false} onRefresh={refresh} tintColor={Colors.blueBright} colors={[Colors.blue]} progressBackgroundColor={Colors.backgroundRaised} />}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          tvMode && styles.tvContent,
          { paddingHorizontal: hPad },
        ]}
        columnWrapperStyle={numColumns > 1 ? [styles.columnWrapper, { gap: colGap }] : undefined}
        ItemSeparatorComponent={() => <View style={styles.rowSeparator} />}
        initialNumToRender={20}
        maxToRenderPerBatch={25}
        windowSize={7}
        removeClippedSubviews={Platform.OS === "android"}
        onScrollToIndexFailed={onScrollToIndexFailed}
        onEndReached={pager.enabled && genre !== FAVORITES_KEY ? pager.loadMore : undefined}
        onEndReachedThreshold={0.5}
        ListFooterComponent={pager.loading && visibleSeries.length > 0 ? <ActivityIndicator color={Colors.blueBright} style={styles.pageLoader} /> : null}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  ambient: {
    position: "absolute",
    right: -100,
    top: -110,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: "rgba(47,123,255, 0.07)",
  },
  // The field is part of the virtualized header so Android never draws the
  // FlatList native surface above it.
  searchBar: { marginTop: -2, marginBottom: 2, padding: 6, borderRadius: 14 },
  content: { gap: 0, paddingTop: 0, paddingBottom: 40 },
  tvContent: { paddingBottom: 54 },
  headerBlock: { gap: 19, paddingTop: 22, marginBottom: 16 },
  syncBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: "rgba(229,9,20,0.1)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(229,9,20,0.2)",
    marginHorizontal: -20,
  },
  syncText: { fontSize: 12, color: Colors.red, flex: 1 },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: "rgba(229,9,20,0.1)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(229,9,20,0.2)",
    marginHorizontal: -20,
  },
  errorBannerText: { fontSize: 12, color: "#FF8B91", flex: 1 },
  retryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: "rgba(229,9,20,0.18)",
  },
  retryText: { fontSize: 12, color: "#FF8B91", fontFamily: "Inter_600SemiBold" },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 14,
  },
  headingCopy: { flex: 1, gap: 4 },
  kicker: { fontFamily: "Inter_600SemiBold", fontSize: 12, color: Colors.red },
  subtitle: { fontSize: 13, color: Colors.muted },
  libraryIcon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.glassSoft,
  },
  genreScroller: { flexGrow: 0, marginHorizontal: -20 },
  genreContent: { gap: 8, paddingHorizontal: 20, paddingVertical: 2 },
  columnWrapper: { alignItems: "flex-start" },
  rowSeparator: { height: 20 },
  pageLoader: { paddingVertical: 20 },
  empty: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 44,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.glassSoft,
  },
  emptyTitle: { fontFamily: "Inter_600SemiBold", fontSize: 16, color: Colors.text },
  emptyBody: { fontSize: 13, color: Colors.muted, textAlign: "center", maxWidth: 280 },
  syncBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginTop: 4,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: Colors.red,
  },
  syncBtnText: { fontFamily: "Inter_600SemiBold", fontSize: 13, color: Colors.white },
});

export default withTvTabEviction(SeriesScreen, "/series");
