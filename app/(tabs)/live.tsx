import { Ionicons } from "@expo/vector-icons";
import { appLocale, tr } from "@/core/i18n";
import { Image } from "expo-image";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useDeferredValue, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Colors, Radii, Type } from "@/constants/theme";
import { TVFocusable } from "@/components/tv-focusable";
import { AppText, Chip, IconButton, SearchField, SectionHeader } from "@/components/ui";
import { AppIcon } from "@/components/app-icon";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTVMode } from "@/hooks/use-tv-mode";
import { useResponsiveLayout } from "@/hooks/use-responsive-layout";
import { useSyncStatus } from "@/hooks/useXtreamSync";
import { EPG_LIVE_PRELOAD_LIMIT, useEpgPreload, useEpgPreloader } from "@/hooks/useEpgPreload";
import { useAppStore } from "@/store/useAppStore";
import type { ChannelItem } from "@/store/types";
import { hasRememberedTvFocus } from "@/core/navigation/tv-focus-memory";
import { withTvTabEviction } from "@/components/tv-tab-eviction";
import { useTvFocusRestoration } from "@/hooks/use-tv-focus-restoration";
import { ParentalGate } from "@/components/parental-gate";
import { useCatalogPagination } from "@/hooks/use-catalog-pagination";
import { hydratePagedChannelsWithEpg } from "@/core/live/hydrate-paged-channels";
import { TvCategoryPanel, TvChannelPreview } from "@/features/live/tv-guide-panels";
import { claimPreviewFor, consumeReturnedChannel } from "@/features/live/live-preview-handoff";
import { isLazyLive, useLazyLiveCounts, useLazyLiveListing } from "@/features/live/lazyLive";
import { groupChannels, JOIN_QUALITIES_KEY } from "@/features/live/channelGroups";

import { useHiddenCategoryNames, withoutHidden } from "@/features/catalog/hidden-categories";
import { showDialog } from "@/components/app-dialog";
const LIVE_FOCUS_SCOPE = "live-channels";
const EMPTY_CHANNELS: ChannelItem[] = [];
const TV_PREVIEW_FOCUS_DELAY_MS = 180;

// ---------------------------------------------------------------------------
// View-mode persistence
// ---------------------------------------------------------------------------

type ViewMode = "list" | "grid";

function useViewMode(): [ViewMode, () => void] {
  const raw = useAppStore((state) => state.preferences["liveViewMode"]);
  const setPreference = useAppStore((state) => state.setPreference);
  const mode: ViewMode = raw === "grid" ? "grid" : "list";
  const toggle = useCallback(() => {
    setPreference("liveViewMode", mode === "grid" ? "list" : "grid");
  }, [mode, setPreference]);
  return [mode, toggle];
}

// ---------------------------------------------------------------------------
// Grid card component
// ---------------------------------------------------------------------------

interface GridCardProps {
  channel: ChannelItem;
  isFavorite: boolean;
  cardWidth: number;
  onPress: (id: string) => void;
  onFavorite: (id: string) => void;
  focusIndex: number;
  restoreFocus: boolean;
  onPreview: (channel: ChannelItem) => void;
}

function GridChannelCard({ channel, isFavorite, cardWidth, onPress, onFavorite, focusIndex, restoreFocus, onPreview }: GridCardProps) {
  const handlePress = useCallback(() => onPress(channel.id), [channel.id, onPress]);
  const handleFav = useCallback(() => onFavorite(channel.id), [channel.id, onFavorite]);

  return (
    <View style={[gridStyles.card, { width: cardWidth }]}>
      <TVFocusable
        accessibilityRole="button"
        accessibilityLabel={`Abrir ${channel.name}`}
        focusId={channel.id}
        focusScope={LIVE_FOCUS_SCOPE}
        focusIndex={focusIndex}
        restoreFocus={restoreFocus}
        onFocus={() => onPreview(channel)}
        onPress={handlePress}
        style={gridStyles.cardPressable}
      >
        <View style={gridStyles.logoArea}>
          {channel.logo ? (
            <Image source={{ uri: channel.logo }} contentFit="contain" style={gridStyles.logo} />
          ) : (
            <View style={gridStyles.logoFallback}>
              <AppText style={gridStyles.logoInitials}>
                {channel.name.slice(0, 2).toUpperCase()}
              </AppText>
            </View>
          )}
          <View style={gridStyles.liveBadge}>
            <View style={gridStyles.liveDot} />
            <AppText style={gridStyles.liveText}>AO VIVO</AppText>
          </View>
          <View style={gridStyles.numBadge}>
            <AppText style={gridStyles.numText}>{channel.number}</AppText>
          </View>
        </View>
        <View style={gridStyles.infoArea}>
          <AppText style={gridStyles.channelName} numberOfLines={1}>
            {channel.groupName ?? channel.name}
          </AppText>
          <AppText style={gridStyles.programName} numberOfLines={1}>
            {channel.sourceIds ? `${channel.sourceIds.length} fontes · ${channel.currentEpg.title}` : channel.currentEpg.title}
          </AppText>
          <View style={gridStyles.progressTrack}>
            <View
              style={[gridStyles.progressFill, { width: `${channel.currentEpg.progress}%` }]}
            />
          </View>
        </View>
      </TVFocusable>
      <TVFocusable
        accessibilityRole="button"
        accessibilityLabel={
          isFavorite ? `Remover ${channel.name} dos favoritos` : `Favoritar ${channel.name}`
        }
        onPress={handleFav}
        hitSlop={8}
        style={gridStyles.favBtn}
      >
        <AppIcon name="heart" size={15} filled={isFavorite} color={isFavorite ? Colors.blueBright : "#C9D2E3"} />
      </TVFocusable>
    </View>
  );
}

// ---------------------------------------------------------------------------
// List row component
// ---------------------------------------------------------------------------

interface ListRowProps {
  channel: ChannelItem;
  isFavorite: boolean;
  tvMode: boolean;
  onPress: (id: string) => void;
  onLongPress: (id: string) => void;
  onFavorite: (id: string) => void;
  focusIndex: number;
  restoreFocus: boolean;
  onPreview: (channel: ChannelItem) => void;
}

const identityChannels = (channels: ChannelItem[]) => channels;

function ListChannelRow({ channel, isFavorite, tvMode, onPress, onLongPress, onFavorite, focusIndex, restoreFocus, onPreview }: ListRowProps) {
  const handlePress = useCallback(() => onPress(channel.id), [channel.id, onPress]);
  const handleLong = useCallback(() => onLongPress(channel.id), [channel.id, onLongPress]);
  const handleFav = useCallback(() => onFavorite(channel.id), [channel.id, onFavorite]);

  const row = (
    <View style={styles.channelRow}>
        <TVFocusable
          accessibilityRole="button"
          accessibilityLabel={`Abrir ${channel.name}`}
          focusId={channel.id}
          focusScope={LIVE_FOCUS_SCOPE}
          focusIndex={focusIndex}
          restoreFocus={restoreFocus}
          onFocus={() => onPreview(channel)}
          onPress={handlePress}
          onLongPress={handleLong}
          style={[styles.channelPressable, tvMode && styles.tvChannelPressable]}
          focusStyle={tvMode ? styles.tvChannelFocused : undefined}
        >
          <View style={[styles.channelImage, tvMode && styles.tvChannelImage, tvMode && channel.logo ? styles.tvChannelImageLogo : null]}>
            {/* Logotipo inteiro e nítido sobre um fundo neutro; as iniciais
                só aparecem quando o canal não tem imagem. */}
            {channel.logo ? (
              <Image
                source={{ uri: channel.logo }}
                contentFit="contain"
                recyclingKey={channel.logo}
                style={tvMode ? StyleSheet.absoluteFill : styles.channelLogoImage}
              />
            ) : (
              <AppText style={[styles.channelInitials, tvMode && styles.tvChannelInitials]}>
                {(channel.groupName ?? channel.name).slice(0, 3).toUpperCase()}
              </AppText>
            )}
          </View>
          {tvMode ? <AppText style={styles.tvChannelNumber}>{channel.number}</AppText> : null}
          <View style={styles.channelDetails}>
            <View style={styles.channelTitleRow}>
              {!tvMode ? <AppText style={styles.channelNumber}>{channel.number}</AppText> : null}
              <AppText numberOfLines={tvMode ? 2 : 1} style={[styles.channelTitle, tvMode && styles.tvChannelTitle]}>{channel.groupName ?? channel.name}</AppText>
              {channel.sourceIds ? <AppText numberOfLines={1} style={[styles.sourceCount, tvMode && styles.tvSourceCount]}>{`${channel.sourceIds.length} fontes`}</AppText> : null}

            </View>
            {!tvMode ? (
              <>
                <AppText numberOfLines={1} style={styles.programTitle}><AppText style={styles.nowLabel}>AGORA  </AppText>{channel.currentEpg.title}</AppText>
                <View style={styles.programTimes}>
                  <AppText style={styles.programTime}>{channel.currentEpg.start}</AppText>
                  <View style={styles.programTrack}>
                    <View
                      style={[styles.programFill, { width: `${channel.currentEpg.progress}%` }]}
                    />
                  </View>
                  <AppText style={styles.programTime}>{channel.currentEpg.end}</AppText>
                </View>
                <AppText numberOfLines={1} style={styles.nextProgram}>
                  A seguir · {channel.nextProgram}
                </AppText>
              </>
            ) : null}
          </View>
        </TVFocusable>
        {tvMode ? (
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel={isFavorite ? `Remover ${channel.name} dos favoritos` : `Favoritar ${channel.name}`}
            onFocus={() => onPreview(channel)}
            onPress={handleFav}
            hitSlop={6}
            style={styles.tvFavoriteButton}
            focusStyle={styles.tvFavoriteFocused}
          >
            <Ionicons
              name={isFavorite ? "heart" : "heart-outline"}
              size={10}
              color={isFavorite ? "#FF5A5F" : "#8C97A8"}
            />
          </TVFocusable>
        ) : (
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel={
              isFavorite
                ? `Remover ${channel.name} dos favoritos`
                : `Favoritar ${channel.name}`
            }
            onPress={handleFav}
            hitSlop={8}
            style={styles.favoriteButton}
          >
            <AppIcon name="heart" size={19} filled={isFavorite} color={isFavorite ? Colors.blueBright : "#9AA6BD"} />
          </TVFocusable>
        )}
    </View>
  );

  // A BlurView per 33 px guide row overwhelms Fire TV's compositor while the
  // D-pad scrolls. TV rows are deliberately lightweight opaque views; mobile
  // keeps the existing glass treatment.
  if (tvMode) return <View style={[styles.channelCard, styles.tvChannelCard]}>{row}</View>;
  // Celular/tablet: superfície sólida (sem um desfoque por linha, que pesava
  // na rolagem de listas grandes).
  return <View style={[styles.channelCard, styles.mobileChannelCard]}>{row}</View>;
}

// ---------------------------------------------------------------------------
// Static list header (no interactive search here)
// ---------------------------------------------------------------------------

interface LiveHeaderProps {
  isSyncing: boolean;
  syncError: string | null;
  syncProgress: string | null;
  channels: ChannelItem[];
  filteredCount: number;
  categories: string[];
  category: string;
  viewMode: ViewMode;
  refresh: () => void;
  toggleViewMode: () => void;
  setCategory: (c: string) => void;
  tvMode: boolean;
  listOnly?: boolean;
}

const FAVORITES_LABEL = "Favoritos";

function LiveHeader({
  isSyncing,
  syncError,
  syncProgress,
  channels,
  filteredCount,
  categories,
  category,
  viewMode,
  refresh,
  toggleViewMode,
  setCategory,
  tvMode,
  listOnly = false,
}: LiveHeaderProps) {
  if (tvMode && listOnly) {
    // Redesign autoral: sem o título "Canais disponíveis" (a busca fica no topo da coluna).
    return isSyncing ? <AppText style={styles.tvListCount}>Carregando…</AppText> : null;
  }
  return (
    <View style={styles.headerBlock}>
      {isSyncing ? (
        <View style={styles.syncBanner}>
          <ActivityIndicator size="small" color={Colors.green} />
          <AppText style={styles.syncText}>{syncProgress ?? "Sincronizando..."}</AppText>
        </View>
      ) : null}

      {syncError ? (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle" size={15} color="#FF8B91" />
          <AppText style={styles.errorBannerText} numberOfLines={2}>
            {syncError}
          </AppText>
          <TVFocusable
            onPress={refresh}
            style={styles.retryBtn}
            accessibilityLabel="Tentar novamente"
          >
            <AppText style={styles.retryText}>Tentar</AppText>
          </TVFocusable>
        </View>
      ) : null}

      {tvMode ? <View style={[styles.header, styles.tvHeader]}>
        {tvMode ? (
          <View style={styles.tvGuideStatus}>
            <AppText style={styles.tvGuideCount}>{isSyncing ? (syncProgress ?? "Carregando canais") : ""}</AppText>
            <TvLiveUtility />
          </View>
        ) : (
          <View style={styles.headerCopy}>
            <AppText style={Type.display}>TV ao Vivo</AppText>
            <AppText style={styles.headerSubtitle}>
              {isSyncing ? (syncProgress ?? "Carregando...") : `${channels.length} canais disponíveis`}
            </AppText>
          </View>
        )}
        <View style={styles.headerActions}>
          {!tvMode ? <>
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel={viewMode === "grid" ? "Mudar para lista" : "Mudar para grade"}
            onPress={toggleViewMode}
            style={({ pressed }) => [styles.viewToggle, tvMode && styles.tvViewToggle, pressed && styles.pressed]}
          >
            <Ionicons
              name={viewMode === "grid" ? "list-outline" : "grid-outline"}
              size={20}
              color={Colors.text}
            />
          </TVFocusable>
          <IconButton icon="refresh" label="Atualizar lista" onPress={refresh} size={tvMode ? 36 : 42} />
          </> : null}
        </View>
      </View> : null}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[styles.categoryScroller, tvMode && styles.tvCategoryScroller]}
        contentContainerStyle={[styles.categoryContent, tvMode && styles.tvCategoryContent]}
      >
        {categories.map((item, index) => (
          <Chip
            key={item}
            label={item}
            selected={category === item}
              selectedTone={tvMode ? "light" : "blue"}
            hasTVPreferredFocus={index === 0 && !hasRememberedTvFocus(LIVE_FOCUS_SCOPE)}
            onPress={() => setCategory(item)}
            icon={item === FAVORITES_LABEL ? (tvMode ? "star" : "heart") : undefined}
            compact={tvMode}
          />
        ))}
      </ScrollView>

      {tvMode ? (
        isSyncing ? <AppText style={styles.tvListCount}>Carregando…</AppText> : null
      ) : (
        // Celular/tablet: só a contagem (o título fica no topo, como em Filmes).
        <AppText style={styles.mobileResultCount}>
          {isSyncing ? "Carregando…" : `${filteredCount.toLocaleString(appLocale())} ${filteredCount === 1 ? "canal" : "canais"}${category === FAVORITES_LABEL ? " favoritos" : ""}`}
        </AppText>
      )}
    </View>
  );
}

function TvLiveUtility() {
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <View style={styles.tvUtility}>
      <Ionicons name="radio-outline" size={18} color={Colors.text} />
      <AppText style={styles.tvUtilityTime}>{clock.toLocaleTimeString(appLocale(), { hour: "2-digit", minute: "2-digit" })}</AppText>
      <Ionicons name="settings-outline" size={19} color={Colors.muted} />
    </View>
  );
}

/** Relógio no canto (canvas), redesenhado só a cada 20 s. */
function TvLiveClock() {
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 20_000);
    return () => clearInterval(timer);
  }, []);
  return <AppText style={styles.tvTopClock}>{`${String(clock.getHours()).padStart(2, "0")}:${String(clock.getMinutes()).padStart(2, "0")}`}</AppText>;
}

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------

function LiveScreen() {
  const router = useRouter();
  const tvMode = useTVMode();
  const { isTablet, isTabletLandscape, contentPadding } = useResponsiveLayout();
  const [isScreenFocused, setIsScreenFocused] = useState(true);
  const [previewChannelId, setPreviewChannelId] = useState<string | null>(null);
  const previewFocusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Use Expo Router's focus hook rather than importing React Navigation
  // directly: the router owns the navigation integration in the release bundle.
  useFocusEffect(useCallback(() => {
    // Voltando da tela cheia: mantém a seleção no canal que estava tocando lá
    // (inclusive depois de canal +/-), para a prévia seguir sem recarregar.
    const returnedChannelId = consumeReturnedChannel();
    if (returnedChannelId) setPreviewChannelId(returnedChannelId);
    setIsScreenFocused(true);
    return () => {
      // A seleção é mantida: ao voltar, a prévia continua no mesmo canal. O
      // decodificador é liberado pela própria prévia quando ela não foi
      // emprestada à tela cheia.
      if (previewFocusTimer.current) clearTimeout(previewFocusTimer.current);
      setIsScreenFocused(false);
    };
  }, []));
  const { width } = useWindowDimensions();
  const [category, setCategory] = useState("Todos");
  const [categoryQuery, setCategoryQuery] = useState("");
  const [query, setQuery] = useState("");
  // A digitação continua fluida: o filtro de milhares de itens roda com o
  // valor "atrasado" e o React descarta os cálculos que ficaram velhos.
  const deferredQuery = useDeferredValue(query);
  const [viewMode, toggleViewMode] = useViewMode();
  const insets = useSafeAreaInsets();
  const [pendingChannelId, setPendingChannelId] = useState<string | null>(null);

  const favoriteChannelIds = useAppStore((state) => state.favoriteChannelIds);
  const isContentBlocked = useAppStore((state) => state.isContentBlocked);
  const isCategoryBlocked = useAppStore((state) => state.isCategoryBlocked);
  const toggleFavoriteChannel = useAppStore((state) => state.toggleFavoriteChannel);
  const allChannels = useAppStore((state) => state.contentCache.liveChannels);
  // Categorias ocultas em Ajustes > Categorias visíveis somem da lista inteira.
  const hiddenCategories = useHiddenCategoryNames("live");
  const channels = useMemo(() => withoutHidden(allChannels, hiddenCategories, (channel) => channel.categoryName), [allChannels, hiddenCategories]);
  const activeServerId = useAppStore((state) => state.activeServerId);
  const activeServer = useAppStore((state) => state.servers.find((server) => server.id === state.activeServerId));
  const liveRevision = useAppStore((state) => state.contentCache.liveRevision);
  const liveCount = useAppStore((state) => state.contentCache.liveCount);
  // TV + Xtream: a lista vem do banco, por categoria (como no Roku).
  const lazy = tvMode && isLazyLive(activeServer) && liveRevision !== undefined;
  const allCategories = useAppStore((state) => state.contentCache.liveCategories);
  const cachedCategories = useMemo(() => withoutHidden(allCategories, hiddenCategories, (item) => item.name), [allCategories, hiddenCategories]);
  const { isSyncing, syncError, syncProgress, refresh } = useSyncStatus();
  // The TV guide is intentionally a list: its row-to-preview relationship is
  // the primary D-pad interaction and must not change with a persisted mobile
  // grid preference.
  const effectiveViewMode: ViewMode = tvMode ? "list" : viewMode;

  const categories = useMemo(
    () => [FAVORITES_LABEL, "Todos", ...cachedCategories.map((c) => c.name)],
    [cachedCategories],
  );
  const lazyCounts = useLazyLiveCounts(lazy, activeServer, liveRevision, hiddenCategories);
  const memoryCounts = useMemo(() => {
    if (lazy) return null;
    const counts = new Map<string, number>();
    counts.set(FAVORITES_LABEL, favoriteChannelIds.length);
    counts.set("Todos", channels.length);
    for (const channel of channels) {
      counts.set(channel.categoryName, (counts.get(channel.categoryName) ?? 0) + 1);
    }
    return counts;
  }, [channels, favoriteChannelIds.length, lazy]);
  const categoryCounts = useMemo(() => {
    if (memoryCounts) return memoryCounts;
    const counts = new Map(lazyCounts);
    counts.set(FAVORITES_LABEL, favoriteChannelIds.length);
    return counts;
  }, [favoriteChannelIds.length, lazyCounts, memoryCounts]);
  const lazyCategory = useMemo(
    () => (category === FAVORITES_LABEL || category === "Todos" ? null : cachedCategories.find((item) => item.name === category) ?? null),
    [cachedCategories, category],
  );
  const listing = useLazyLiveListing({
    enabled: lazy,
    profile: activeServer,
    revision: liveRevision,
    category: lazyCategory,
    favorites: category === FAVORITES_LABEL ? favoriteChannelIds : null,
    query: category === FAVORITES_LABEL ? "" : deferredQuery,
    hidden: hiddenCategories,
  });

  const filteredChannels = useMemo(() => {
    if (lazy) return EMPTY_CHANNELS;
    const q = deferredQuery.trim().toLowerCase();
    return channels.filter((ch) => {
      if (category === FAVORITES_LABEL) return favoriteChannelIds.includes(ch.id);
      const matchCat = category === "Todos" || ch.categoryName === category;
      const matchQ = !q || `${ch.name} ${ch.currentEpg.title}`.toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [channels, category, deferredQuery, favoriteChannelIds, lazy]);
  const pager = useCatalogPagination<ChannelItem>(activeServerId, "liveChannels", {
    categoryName: category === FAVORITES_LABEL || category === "Todos" ? "" : category,
    query: category === FAVORITES_LABEL ? "" : query.trim(),
    sort: "channel_number",
  });
  // Qualidades do mesmo canal (FHD/HD/SD/ALT) numa linha só (channelGroups),
  // a menos que o usuário desligue em Ajustes › Player › Juntar qualidades.
  const joinQualities = useAppStore((state) => state.preferences[JOIN_QUALITIES_KEY] !== false);
  const visibleChannels = useMemo(
    () => (joinQualities ? groupChannels : identityChannels)(lazy
      ? hydratePagedChannelsWithEpg(listing.items, channels)
      : pager.enabled && category !== FAVORITES_LABEL
        ? hydratePagedChannelsWithEpg(withoutHidden(pager.items, hiddenCategories, (channel) => channel.categoryName), channels)
        : filteredChannels),
    [joinQualities, lazy, listing.items, pager.enabled, pager.items, category, filteredChannels, channels, hiddenCategories],
  );
  // Busca de um canal pelo id: a listagem aberta e o conjunto em memória.
  const findChannel = useCallback(
    (channelId: string | null) => (channelId
      ? visibleChannels.find((item) => item.id === channelId) ?? channels.find((item) => item.id === channelId)
      : undefined),
    [channels, visibleChannels],
  );
  const listedCount = lazy
    ? (deferredQuery.trim() && category !== FAVORITES_LABEL ? visibleChannels.length : categoryCounts.get(category) ?? visibleChannels.length)
    : filteredChannels.length;
  // Preload beyond the rendered window so cards already have Now/Next as the
  // user changes category or scrolls. The queue keeps the provider protected.
  // TV rows intentionally show logo + name only. Preloading EPG for an
  // 8,000-channel list continually mutates the catalog while the user moves
  // focus, which is the source of the navigation hitching. On TV, load EPG
  // only for the settled preview channel below.
  useEpgPreload(tvMode ? EMPTY_CHANNELS : visibleChannels, EPG_LIVE_PRELOAD_LIMIT);
  const preloadVisibleEpg = useEpgPreloader();

  useEffect(() => {
    if (!previewChannelId && visibleChannels[0]) setPreviewChannelId(visibleChannels[0].id);
  }, [previewChannelId, visibleChannels]);

  const previewChannel = useMemo(
    () => findChannel(previewChannelId) ?? visibleChannels[0],
    [findChannel, previewChannelId, visibleChannels],
  );

  const handlePreviewChannel = useCallback((channel: ChannelItem) => {
    if (previewFocusTimer.current) clearTimeout(previewFocusTimer.current);
    const applyPreview = () => {
      setPreviewChannelId(channel.id);
      // The focused row receives priority, so the now/next panel updates
      // without scheduling work for every channel crossed by the D-pad.
      preloadVisibleEpg([channel], 1);
    };
    if (!tvMode) {
      applyPreview();
      return;
    }
    previewFocusTimer.current = setTimeout(applyPreview, TV_PREVIEW_FOCUS_DELAY_MS);
  }, [preloadVisibleEpg, tvMode]);

  const handleViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: { item: ChannelItem }[] }) => {
      if (tvMode) return;
      preloadVisibleEpg(viewableItems.map(({ item }) => item), viewableItems.length);
    },
    [preloadVisibleEpg, tvMode],
  );

  const handleChannel = useCallback(
    (channelId: string) => {
      const channel = findChannel(channelId);
      if (!channel) return;
      if (isContentBlocked(channel.id) || isCategoryBlocked("live", channel.categoryId)) {
        setPendingChannelId(channel.id);
        return;
      }
      // Na TV, se a prévia já toca este canal, a tela cheia usa o mesmo player.
      if (tvMode) claimPreviewFor(channel.id);
      router.push({
        pathname: "/player",
        params: {
          id: channel.id,
          title: channel.name,
          type: "live",
          streamUrl: channel.streamUrl,
          parentalCategoryKind: "live",
          parentalCategoryId: channel.categoryId,
        },
      });
    },
    [findChannel, isCategoryBlocked, isContentBlocked, router, tvMode],
  );

  const openAuthorizedChannel = useCallback(() => {
    if (!pendingChannelId) return;
    const channel = findChannel(pendingChannelId);
    setPendingChannelId(null);
    if (!channel) return;
    if (tvMode) claimPreviewFor(channel.id);
    router.push({ pathname: "/player", params: { id: channel.id, title: channel.name, type: "live", streamUrl: channel.streamUrl, parentalCategoryKind: "live", parentalCategoryId: channel.categoryId } });
  }, [findChannel, pendingChannelId, router, tvMode]);

  const handleGuide = useCallback(
    (channelId: string) => {
      const channel = findChannel(channelId);
      if (!channel) return;
      showDialog(
        channel.name,
        `${channel.currentEpg.title} · ${channel.currentEpg.start}–${channel.currentEpg.end}\nA seguir: ${channel.nextProgram}`,
      );
    },
    [findChannel],
  );

  const isEmpty = !isSyncing && (lazy ? (liveCount ?? 0) === 0 && visibleChannels.length === 0 : channels.length === 0);

  // The guide shares a single responsive canvas: the channel column remains
  // comfortable for D-pad navigation while preview/EPG receive enough width
  // on 720p and 1080p televisions.  Previous fixed dimensions made the two
  // panes compete on smaller TV panels.
  const horizontalPadding = tvMode ? Math.max(20, Math.min(32, Math.round(width * 0.018))) : isTablet ? contentPadding : 20;
  // Sem menu lateral na TV: a seção usa a largura inteira.
  const availableWidth = width;
  const tvGuideWidth = Math.min(1640, availableWidth - horizontalPadding * 2);
  // Canvas AoVivoTV: prévia de 391,5 dp (783 px em 1080p); colunas fixas à esquerda.
  const tvPreviewWidth = tvMode ? Math.max(260, Math.round(width - 32 - 193 - 376 - 14 - 32)) : Math.round(Math.min(620, Math.max(350, tvGuideWidth * 0.43)));
  // Compact gaps recover horizontal room for long category and channel names
  // without shrinking the preview/EPG panel itself.
  const tvPreviewGap = Math.max(10, Math.min(16, Math.round(tvGuideWidth * 0.011)));
  const columnGap = 10;
  const numGridColumns = tvMode
    ? (width >= 1500 ? 6 : width >= 1100 ? 5 : 4)
    : (isTabletLandscape ? 4 : isTablet ? 3 : width >= 768 ? 3 : 2);
  const gridCardWidth =
    (availableWidth - horizontalPadding * 2 - columnGap * (numGridColumns - 1)) / numGridColumns;
  const activeColumns = effectiveViewMode === "grid" ? numGridColumns : 1;
  const { listRef, onScrollToIndexFailed } = useTvFocusRestoration<ChannelItem>(LIVE_FOCUS_SCOPE, tvMode, activeColumns);

  // Linha agrupada: é favorita se alguma fonte for; desmarcar tira todas.
  const sourceIdsByChannel = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const channel of visibleChannels) if (channel.sourceIds) map.set(channel.id, channel.sourceIds);
    return map;
  }, [visibleChannels]);
  const handleFavorite = useCallback((channelId: string) => {
    const ids = sourceIdsByChannel.get(channelId);
    if (!ids) { toggleFavoriteChannel(channelId); return; }
    const marked = ids.filter((sourceId) => favoriteChannelIds.includes(sourceId));
    if (marked.length === 0) toggleFavoriteChannel(channelId);
    else for (const sourceId of marked) toggleFavoriteChannel(sourceId);
  }, [favoriteChannelIds, sourceIdsByChannel, toggleFavoriteChannel]);

  const renderItem = useCallback(
    ({ item: channel, index }: { item: ChannelItem; index: number }) => {
      const isFavorite = (channel.sourceIds ?? [channel.id]).some((sourceId) => favoriteChannelIds.includes(sourceId));
      if (effectiveViewMode === "grid") {
        return (
          <GridChannelCard
            channel={channel}
            isFavorite={isFavorite}
            cardWidth={gridCardWidth}
            onPress={handleChannel}
            onFavorite={handleFavorite}
            focusIndex={index}
            restoreFocus={tvMode}
            onPreview={handlePreviewChannel}
          />
        );
      }
      return (
        <ListChannelRow
          channel={channel}
          isFavorite={isFavorite}
          tvMode={tvMode}
          onPress={handleChannel}
          onLongPress={handleGuide}
          onFavorite={handleFavorite}
          focusIndex={index}
          restoreFocus={tvMode}
          onPreview={handlePreviewChannel}
        />
      );
    },
    [favoriteChannelIds, effectiveViewMode, gridCardWidth, handleChannel, handleGuide, handleFavorite, tvMode, handlePreviewChannel],
  );

  const keyExtractor = useCallback((item: ChannelItem) => item.id, []);

  const handleCategoryChange = useCallback((c: string) => setCategory(c), []);

  // useMemo returns a React ELEMENT so FlatList reconciles in-place when
  // filteredChannels.length changes — prevents header unmount and keyboard dismissal.
  const listHeaderElement = useMemo(
    () => (
      <LiveHeader
        isSyncing={isSyncing}
        syncError={syncError}
        syncProgress={syncProgress}
        channels={channels}
        filteredCount={listedCount}
        categories={categories}
        category={category}
        viewMode={effectiveViewMode}
        refresh={refresh}
        toggleViewMode={toggleViewMode}
        setCategory={handleCategoryChange}
        tvMode={tvMode}
        listOnly={tvMode}
      />
    ),
    [
      isSyncing, syncError, syncProgress, channels, listedCount,
      categories, category, effectiveViewMode, refresh, toggleViewMode, handleCategoryChange, tvMode,
    ],
  );

  const listEmptyElement = useMemo(
    () =>
      isEmpty ? (
        <View style={styles.empty}>
          <Ionicons name="cloud-offline-outline" size={32} color={Colors.subtle} />
          <AppText style={styles.emptyTitle}>Nenhum canal disponível</AppText>
          <AppText style={styles.emptyBody}>
            Toque em Atualizar para sincronizar os canais do servidor.
          </AppText>
          <TVFocusable
            onPress={refresh}
            style={styles.syncBtn}
            accessibilityLabel="Sincronizar canais"
          >
            <Ionicons name="refresh" size={15} color={Colors.background} />
            <AppText style={styles.syncBtnText}>Sincronizar agora</AppText>
          </TVFocusable>
        </View>
      ) : category === FAVORITES_LABEL && visibleChannels.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="star-outline" size={32} color={Colors.subtle} />
          <AppText style={styles.emptyTitle}>Sem canais favoritos</AppText>
          <AppText style={styles.emptyBody}>
            Toque na estrela ao lado de um canal para adicioná-lo aos favoritos.
          </AppText>
        </View>
      ) : (
        <View style={styles.empty}>
          <Ionicons name="search-outline" size={28} color={Colors.subtle} />
          <AppText style={styles.emptyTitle}>Nenhum canal encontrado</AppText>
          <AppText style={styles.emptyBody}>Tente outra categoria ou ajuste a busca.</AppText>
        </View>
      ),
    [isEmpty, refresh, category, visibleChannels.length],
  );

  const channelList = (
    <FlatList
      ref={listRef}
      key={effectiveViewMode === "grid" ? `grid-${numGridColumns}` : "list"}
      data={visibleChannels}
      numColumns={effectiveViewMode === "grid" ? numGridColumns : 1}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      ListHeaderComponent={listHeaderElement}
      ListEmptyComponent={listEmptyElement}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="none"
      contentInsetAdjustmentBehavior="automatic"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[
        styles.content,
        tvMode && styles.tvContent,
        { paddingHorizontal: tvMode ? 0 : horizontalPadding },
      ]}
      columnWrapperStyle={effectiveViewMode === "grid" ? { gap: columnGap } : undefined}
      ItemSeparatorComponent={
        effectiveViewMode === "list" ? () => <View style={[styles.rowSeparator, tvMode && styles.tvRowSeparator]} /> : null
      }
      initialNumToRender={20}
      maxToRenderPerBatch={25}
      windowSize={7}
      removeClippedSubviews={Platform.OS === "android"}
      onViewableItemsChanged={handleViewableItemsChanged}
      onScrollToIndexFailed={onScrollToIndexFailed}
      onEndReached={lazy ? listing.loadMore : pager.enabled && category !== FAVORITES_LABEL ? pager.loadMore : undefined}
      onEndReachedThreshold={0.5}
      ListFooterComponent={(lazy ? listing.loading : pager.loading) && visibleChannels.length > 0 ? <ActivityIndicator color={Colors.blueBright} style={styles.pageLoader} /> : null}
    />
  );

  if (tvMode) {
    return (
      <View style={styles.screen}>
        <ParentalGate visible={pendingChannelId !== null} onAuthorized={openAuthorizedChannel} onClose={() => setPendingChannelId(null)} />
        <View style={styles.ambient} />
        <View style={styles.tvTopBar}><TvLiveClock /></View>
        <View style={[styles.tvGuideLayout, styles.tvThreePaneLayout, { gap: 0, paddingHorizontal: 32 }]}>
          <TvCategoryPanel
            categories={categories}
            activeCategory={category}
            filter={categoryQuery}
            categoryCounts={categoryCounts}
            onFilterChange={setCategoryQuery}
            onSelect={handleCategoryChange}
          />
          <View style={styles.tvChannelPane}>
            <View style={styles.tvChannelSearch}><SearchField compact value={query} onChangeText={setQuery} placeholder={tr("Buscar canal ou número")} /></View>
            {channelList}
          </View>
          <View style={[styles.tvPreviewPane, { width: tvPreviewWidth }]}>
            <TvChannelPreview
              channel={previewChannel}
              width={tvPreviewWidth}
              active={isScreenFocused}
              meta={previewChannel ? [previewChannel.number, previewChannel.categoryName].filter(Boolean).join(" · ") : undefined}
            />
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <ParentalGate visible={pendingChannelId !== null} onAuthorized={openAuthorizedChannel} onClose={() => setPendingChannelId(null)} />
      <View style={styles.ambient} />
      {/* Título e busca fora da FlatList (a busca não remonta ao digitar).
          Mesmo padrão de Filmes e Séries: título + total, depois a busca. */}
      <View style={[styles.searchBar, { paddingHorizontal: horizontalPadding, paddingTop: insets.top + 14 }]}>
        <View style={styles.mobileTitleRow}>
          <AppText style={styles.mobileTitle}>TV ao Vivo</AppText>
          <AppText style={styles.mobileTotal}>
            {isSyncing && channels.length === 0 ? (syncProgress ?? "Carregando…") : `${channels.length.toLocaleString(appLocale())} canais`}
          </AppText>
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel={effectiveViewMode === "grid" ? "Mudar para lista" : "Mudar para grade"}
            onPress={toggleViewMode}
            hitSlop={6}
            style={({ pressed }) => [styles.mobileTitleButton, pressed && styles.pressed]}
          >
            <Ionicons name={effectiveViewMode === "grid" ? "list-outline" : "grid-outline"} size={18} color={Colors.text} />
          </TVFocusable>
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel="Atualizar lista"
            onPress={refresh}
            hitSlop={6}
            style={({ pressed }) => [styles.mobileTitleButton, pressed && styles.pressed]}
          >
            <Ionicons name="refresh" size={18} color={Colors.text} />
          </TVFocusable>
        </View>
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder={tr("Buscar canal ou número")}
        />
      </View>
      {channelList}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Grid card styles
// ---------------------------------------------------------------------------

const gridStyles = StyleSheet.create({
  card: {
    borderRadius: 14,
    backgroundColor: "#0E1524",
    overflow: "hidden",
  },
  cardPressable: { flex: 1 },
  logoArea: {
    height: 92,
    backgroundColor: "#1A2438",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  logo: { width: "72%", height: "72%" },
  logoFallback: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(59,130,246,0.18)",
    borderWidth: 1,
    borderColor: "rgba(96,165,250,0.3)",
  },
  logoInitials: { fontFamily: "Inter_700Bold", fontSize: 18, color: Colors.blueBright },
  liveBadge: {
    position: "absolute",
    top: 7,
    right: 7,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: "#FF5A5F",
  },
  liveDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: Colors.white },
  liveText: { fontFamily: "Inter_700Bold", fontSize: 7, letterSpacing: 0.3, color: Colors.white },
  numBadge: {
    position: "absolute",
    top: 7,
    left: 7,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: "rgba(7,11,20,0.75)",
  },
  numText: { fontFamily: "Inter_600SemiBold", fontSize: 9, color: "#C9D2E3" },
  infoArea: { gap: 4, padding: 10, paddingRight: 36, paddingBottom: 12 },
  channelName: { fontFamily: "Inter_600SemiBold", fontSize: 13, color: Colors.text },
  programName: { fontSize: 11, color: "#9AA6BD" },
  progressTrack: {
    height: 2,
    borderRadius: 1,
    overflow: "hidden",
    backgroundColor: "rgba(255,255,255,0.12)",
    marginTop: 2,
  },
  progressFill: { height: "100%", borderRadius: 1, backgroundColor: Colors.blueBright },
  favBtn: {
    position: "absolute",
    bottom: 10,
    right: 8,
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: "transparent",
  },
});

// ---------------------------------------------------------------------------
// Screen-level styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  nowLabel: { fontFamily: "Inter_700Bold", fontSize: 10, letterSpacing: 0.4, color: "#FF5A5F" },
  screen: { flex: 1, backgroundColor: Colors.background },
  ambient: {
    position: "absolute",
    top: -120,
    right: -110,
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: "rgba(16, 185, 129, 0.07)",
  },
  searchBar: { paddingTop: 12, paddingBottom: 3, gap: 14 },
  mobileTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  mobileTitle: { flex: 1, fontFamily: "Inter_700Bold", fontSize: 28, lineHeight: 34, letterSpacing: -0.5, color: Colors.text },
  mobileTotal: { fontSize: 13, color: "#9AA6BD" },
  mobileTitleButton: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: "#0E1524" },
  mobileResultCount: { fontSize: 12, color: "#9AA6BD", marginTop: 2 },
  tvSearchBar: { paddingTop: 18, paddingBottom: 10 },
  content: { gap: 0, paddingTop: 0, paddingBottom: 35 },
  tvContent: { paddingBottom: 42 },
  // A real flex row, rather than an absolutely-positioned overlay, keeps the
  // channel list and the programme panel proportional at 720p and 1080p.
  // Canvas AoVivoTV (÷ 2): relógio em y 21; colunas a partir de y 52.
  tvTopBar: { height: 52, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", paddingHorizontal: 32, paddingTop: 4 },
  tvTopClock: { fontFamily: "Inter_600SemiBold", fontSize: 12, color: Colors.text, fontVariant: ["tabular-nums"] },
  tvGuideLayout: { flex: 1, minHeight: 0, flexDirection: "row", paddingBottom: 18 },
  tvThreePaneLayout: { paddingTop: 0 },
  tvChannelPane: {
    width: 376,
    flexShrink: 0,
    minHeight: 0,
    paddingHorizontal: 13,
    borderRightWidth: 0.5,
    borderRightColor: "rgba(238,242,248,0.10)",
  },
  tvChannelSearch: { paddingBottom: 7 },
  tvPreviewPane: { flexShrink: 0, alignSelf: "flex-start", paddingLeft: 16 },
  headerBlock: { gap: 10, paddingTop: 8, marginBottom: 4 },
  syncBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: "rgba(16,185,129,0.1)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(16,185,129,0.2)",
    marginHorizontal: -20,
  },
  syncText: { fontSize: 12, color: Colors.green, flex: 1 },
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
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 14,
  },
  tvHeader: { minHeight: 28, justifyContent: "flex-end" },
  headerCopy: { flex: 1, gap: 4 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  tvGuideStatus: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 14 },
  tvGuideCount: { color: "rgba(226,239,255,0.72)", fontFamily: "Inter_500Medium", fontSize: 10 },
  kicker: { fontFamily: "Inter_600SemiBold", fontSize: 12, color: Colors.green },
  headerSubtitle: { fontSize: 13, color: Colors.muted },
  tvKicker: { fontSize: 12 },
  tvHeaderTitle: { fontSize: 22, lineHeight: 27, letterSpacing: -0.45 },
  tvHeaderSubtitle: { fontSize: 11 },
  viewToggle: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.glass,
  },
  tvViewToggle: { width: 36, height: 36, borderRadius: 11 },
  pressed: { opacity: 0.72 },
  categoryScroller: { flexGrow: 0, marginHorizontal: -20 },
  categoryContent: { gap: 8, paddingHorizontal: 20, paddingVertical: 2 },
  tvCategoryScroller: { marginTop: -2 },
  tvCategoryContent: { gap: 6, paddingVertical: 0 },
  tvListHeading: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginTop: 2, marginBottom: 2 },
  tvListTitle: { color: Colors.text, fontFamily: "Inter_700Bold", fontSize: 17, lineHeight: 21, letterSpacing: -0.2 },
  tvListCount: { color: Colors.subtle, fontFamily: "Inter_500Medium", fontSize: 10 },
  rowSeparator: { height: 8 },
  tvRowSeparator: { height: 1.5 },
  pageLoader: { paddingVertical: 20 },
  channelCard: { minHeight: 116, borderRadius: Radii.medium },
  mobileChannelCard: { minHeight: 76, borderRadius: 14, backgroundColor: "#0E1524" },
  // TV rows deliberately mirror the category rows: logo + channel name only.
  tvChannelCard: { minHeight: 26.5, borderRadius: 6.5, backgroundColor: "transparent", borderColor: "transparent", borderWidth: 0 },
  channelRow: { flex: 1, flexDirection: "row", alignItems: "center" },
  channelPressable: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 11,
  },
  tvChannelPressable: { height: 26.5, minHeight: 26.5, gap: 7, paddingHorizontal: 7, paddingVertical: 1.5, borderRadius: 6.5, borderWidth: 1, borderColor: "transparent" },
  tvChannelFocused: { borderWidth: 1.5, borderColor: "rgba(238,242,248,0.55)", backgroundColor: "rgba(238,242,248,0.10)", transform: [{ scale: 1 }], opacity: 1 },
  // TV favorite lives beside the channel name and receives its own D-pad
  // target, without adding program metadata back into the compact guide row.
  tvFavoriteButton: { width: 22, height: 22, marginLeft: 2, alignItems: "center", justifyContent: "center", borderRadius: 6.5, borderWidth: 1, borderColor: "transparent", flexShrink: 0 },
  tvFavoriteFocused: { borderWidth: 1, borderColor: "rgba(238,242,248,0.55)", backgroundColor: "rgba(238,242,248,0.10)", elevation: 0, shadowOpacity: 0, shadowRadius: 0, transform: [{ scale: 1 }] },
  channelImage: {
    width: 60,
    height: 46,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#1A2438",
  },
  tvChannelImage: { width: 20, height: 20, borderRadius: 5, backgroundColor: "#E9EDF3" },
  tvChannelImageLogo: { backgroundColor: "transparent" },
  tvChannelInitials: { fontSize: 5.5, color: "#0B1220", letterSpacing: -0.15 },
  channelLogoImage: { width: "78%", height: "62%" },
  channelInitials: { fontFamily: "Inter_700Bold", fontSize: 17, color: Colors.white },
  channelDetails: { flex: 1, gap: 4 },
  channelTitleRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  channelNumber: { fontFamily: "Inter_600SemiBold", fontSize: 10, color: Colors.subtle },
  tvChannelNumber: { width: 22, fontSize: 8, color: "#8C97A8", fontVariant: ["tabular-nums"] },
  channelTitle: { flexShrink: 1, fontFamily: "Inter_700Bold", fontSize: 14, color: Colors.text },
  // Exact TV guide scale: compact enough for six-or-more visible channels,
  // while preserving a calm viewing distance on a 720p or 1080p panel.
  // TV/Fire TV: compact channel rows, matching the requested 12 px hierarchy.
  tvChannelTitle: { flex: 1, fontFamily: "Inter_600SemiBold", fontSize: 9, lineHeight: 11 },
  sourceCount: { fontFamily: "Inter_600SemiBold", fontSize: 11, color: Colors.muted },
  tvSourceCount: { fontFamily: "Inter_400Regular", fontSize: 8, lineHeight: 11, color: "#8C97A8" },
  liveBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 5,
    backgroundColor: "rgba(229, 9, 20, 0.14)",
  },
  liveDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: Colors.red },
  liveText: { fontFamily: "Inter_700Bold", fontSize: 8, letterSpacing: 0.4, color: "#FF6870" },
  programTitle: { fontFamily: "Inter_500Medium", fontSize: 11, color: Colors.text },
  tvProgramTitle: { fontSize: 10, lineHeight: 13, color: "rgba(222,235,250,0.84)" },
  programTimes: { flexDirection: "row", alignItems: "center", gap: 6 },
  programTime: { fontVariant: ["tabular-nums"], fontSize: 9, color: Colors.subtle },
  programTrack: {
    flex: 1,
    height: 3,
    overflow: "hidden",
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.15)",
  },
  programFill: { height: "100%", borderRadius: 2, backgroundColor: Colors.blueBright },
  nextProgram: { fontSize: 9, color: Colors.subtle },
  favoriteButton: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.06)",
    marginRight: 11,
    flexShrink: 0,
  },
  empty: {
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 44,
    borderRadius: Radii.medium,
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
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.82)",
    backgroundColor: Colors.white,
  },
  syncBtnText: { fontFamily: "Inter_600SemiBold", fontSize: 13, color: Colors.background },
  tvUtility: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: 13, paddingHorizontal: 10, borderRadius: 10, backgroundColor: "rgba(12,23,40,0.54)" },
  tvUtilityTime: { color: Colors.text, fontFamily: "Inter_600SemiBold", fontSize: 15, fontVariant: ["tabular-nums"] },
});

export default withTvTabEviction(LiveScreen, "/live");
