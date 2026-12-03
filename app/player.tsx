import { catalogDatabase } from "@/data/database/catalogDatabase";
import { loadChannelSources } from "@/features/live/loadChannelSources";
import { isLazyLive, withStreamUrls } from "@/features/live/lazyLive";
import { applyDnsToPlaybackUrls } from "@/services/dnsFallback";
import { useTvVideo } from "@/hooks/use-tv-video";
import { appLocale } from "@/core/i18n";
import { Ionicons } from "@expo/vector-icons";
import { dialogStyles } from "@/components/app-dialog";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import {
  useVideoPlayer,
  VideoView,
  type AudioTrack,
  type SubtitleTrack,
} from "expo-video";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  useCallback,
  useEffect,
  forwardRef,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import {
  ActivityIndicator,
  Animated,
  AppState,
  BackHandler,
  Easing,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";
import { Colors, Shadows } from "@/constants/theme";
import { TVFocusable, type TVFocusableHandle } from "@/components/tv-focusable";
import { AppText, ChannelLogo, GlassCard } from "@/components/ui";
import { ParentalGate } from "@/components/parental-gate";
import {
  getTVRemoteEvent,
  useTVRemote,
  type TVKeyDownEvent,
  type TVRemoteEvent,
} from "@/hooks/use-tv-remote";
import { useTVMode } from "@/hooks/use-tv-mode";
import { useChannelEpg } from "@/hooks/useChannelEpg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppStore } from "@/store/useAppStore";
import { autoContentFit } from "@/features/player/aspectFit";
import { reducePlayerUi, type PlayerUiLayer } from "@/store/playerUiState";
import type { ChannelItem, ContentType, EpgProgram, ServerProfile } from "@/store/types";
import { notifyFullscreenChannel, releasePreview, takeClaimedPreview } from "@/features/live/live-preview-handoff";
import { logTechnicalError, logTechnicalEvent } from "@/services/security/sanitize";
import { recordVideoOpen, type VideoOpenKind } from "@/services/performanceMonitor";
import {
  buildFallbackUrls,
  buildPlayerHeaders,
  nextChannelNumberInput,
  readPlayerPreferences,
} from "@/features/player/playerConfig";
import { mapPlayerError } from "@/features/player/ErrorMapper";
import {
  decideProgressPersistence,
  shouldResumeAt,
} from "@/features/player/ProgressPolicy";
import { createPlaybackSessionGuard } from "@/features/player/SessionGuard";
import { isPlaybackBlocked } from "@/services/security/parentalPolicy";
import { openInExternalPlayer } from "@/services/externalPlayer";
import { buildCatchupCandidates, buildCatchupUrl } from "@/services/catchup";
import { detectLiveFormat, effectiveStreamPreference, formatMemoryKey } from "@/features/player/format-memory";
import { readVideoMode, useVideoHealing, VIDEO_AUTO_FIX_KEY } from "@/features/player/videoHealing";
import { noteLiveFormat, preferredLiveFormat } from "@/features/player/format-score";
import { channelSources, groupChannels as groupChannelQualities, joinQualitiesEnabled } from "@/features/live/channelGroups";
import { createSeriesEpisodeUrl, getSeriesInfo } from "@/services/xtream";
import { deviceTier, playerBufferProfile, setPlaybackKeepAwake } from "@/services/deviceProfile";
import { setPlaybackActive } from "@/services/playbackActivity";
import {
  getIntroSkipTarget,
  getNextEpisodeCountdown,
  playedToTheEnd,
  readIntroEndSeconds,
} from "@/features/player/EpisodeAutomation";
import { parseSeriesEpisodeNavigation, type SeriesEpisodeNavigation } from "@/features/player/seriesNavigation";
import { sizedImage } from "@/features/images/sizedImage";
import { AppIcon, type AppIconName } from "@/components/app-icon";
import { displayCategory } from "@/features/catalog/display";

/** Format seconds → hh:mm:ss */
/** "8:41" ou "1:02:15" (canvas). */
function shortTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "0:00";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = Math.floor(secs % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

function formatTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "0:00:00";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = Math.floor(secs % 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Format remaining time as -hh:mm:ss */
function formatRemaining(current: number, total: number): string {
  const remaining = Math.max(0, total - current);
  if (!Number.isFinite(remaining)) return "-0:00:00";
  const h = Math.floor(remaining / 3600);
  const m = Math.floor((remaining % 3600) / 60);
  const s = Math.floor(remaining % 60);
  return `-${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

type Panel = "audio" | "subtitles" | "speed" | "ratio" | "quality" | null;
type ActivePanel = Exclude<Panel, null>;


/** Reconexões automáticas do ao vivo depois de erro de rede. */
const LIVE_ERROR_RETRIES = 3;
// Abertura que fica em "Carregando" sem erro (servidor segura a conexão, canal
// fora do ar): passado este tempo sem imagem, conta como falha e segue para o
// próximo formato — como Samsung/LG 1.1.7 e Roku 1.1.7. Sem formato do ao
// vivo lembrado nesta lista, a 1ª tentativa desiste antes (6 s, 1.1.8).
const OPEN_LIVE_MS = 12_000;
const OPEN_LIVE_FIRST_MS = 6_000;
const OPEN_VOD_MS = 30_000;

const SPEED_OPTIONS = [
  { label: "0.5x", value: 0.5 },
  { label: "0.75x", value: 0.75 },
  { label: "1.0x (Normal)", value: 1.0 },
  { label: "1.25x", value: 1.25 },
  { label: "1.5x", value: 1.5 },
  { label: "2.0x", value: 2.0 },
];

type RatioOption = {
  label: string;
  contentFit: "contain" | "cover" | "fill";
  aspectRatio?: number;
};

const AUTO_RATIO_LABEL = "Automático";
const RATIO_PREFERENCE_KEY = "playerAspectMode";

const RATIO_OPTIONS: RatioOption[] = [
  { label: AUTO_RATIO_LABEL, contentFit: "contain" },
  { label: "Original / Ajustar", contentFit: "contain" },
  { label: "16:9 (Widescreen)", contentFit: "contain", aspectRatio: 16 / 9 },
  { label: "4:3 (TV Clássica)", contentFit: "contain", aspectRatio: 4 / 3 },
  { label: "Zoom / Cobrir", contentFit: "cover" },
  { label: "Esticar", contentFit: "fill" },
];

function readParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

// ─── Standalone helpers (reduce cognitive complexity of listener callbacks) ───

type DurationRefs = {
  durationSetRef: React.MutableRefObject<boolean>;
};

function tryReadDuration(
  p: unknown,
  refs: DurationRefs,
  setDuration: (d: number) => void,
) {
  try {
    const dur = (p as { duration?: number }).duration;
    if (dur && Number.isFinite(dur) && dur > 0 && !refs.durationSetRef.current) {
      refs.durationSetRef.current = true;
      setDuration(dur);
    }
  } catch (durErr) {
    logTechnicalError("Player/duration", durErr);
  }
}

// ─── Custom hook: TV remote handling ─────────────────────────────────────────

type RemoteHandlerParams = {
  contentType: ContentType;
  uiLayer: PlayerUiLayer;
  panel: Panel;
  playButtonRef: React.RefObject<TVFocusableHandle | null>;
  handleBackPress: () => void;
  handleSeek: (s: number) => void;
  handleTogglePlayback: () => void;
  zapPrevious: () => void;
  zapNext: () => void;
  seekStepSeconds: number;
  onDigit: (digit: number) => void;
  onCycleRatio: () => void;
  onOpenEpg: () => void;
  onOpenTracks: () => void;
  onToggleFavorite: () => void;
  showControlsWithTimer: () => void;
  revealTvOsd: (target?: "transport" | "top") => void;
  focusTopControls: () => void;
  setPanel: React.Dispatch<React.SetStateAction<Panel>>;
  /** Foco do controle na barra de tempo (filmes e episódios na TV). */
  isTimelineFocused: () => boolean;
  onTimelineStep: (direction: -1 | 1) => void;
};

function usePlayerRemote(p: RemoteHandlerParams) {
  return useCallback(
    (event: TVRemoteEvent) => {
      if (event === "back") {
        p.handleBackPress();
        return;
      }
      // Let the menu own directional focus and OK while it is open.
      if (p.panel) return;
      if (event.startsWith("digit")) {
        p.onDigit(Number(event.slice(5)));
        return;
      }
      if (event === "channelUp") { p.zapPrevious(); return; }
      if (event === "channelDown") { p.zapNext(); return; }
      if (event === "red") { p.onToggleFavorite(); return; }
      if (event === "green") { p.onCycleRatio(); return; }
      if (event === "yellow") { p.onOpenTracks(); return; }
      if (event === "blue") { p.onOpenEpg(); return; }
      if (p.uiLayer !== "osd") {
        if (p.uiLayer === "hidden" && p.contentType === "live" && (event === "up" || event === "down")) {
          // Ao vivo (redesign autoral): ▲▼ com o OSD escondido trocam de canal.
          if (event === "up") p.zapPrevious(); else p.zapNext();
          return;
        }
        if (p.uiLayer === "hidden") {
          // First remote interaction always restores the player interface.
          // Channel switching stays on the dedicated channel +/- keys, so an
          // UP press cannot be swallowed before the OSD becomes navigable.
          p.revealTvOsd(event === "up" ? "top" : "transport");
        }
        return;
      }
      // On Android TV/Fire TV the platform must keep ownership of the D-pad
      // while the OSD is visible.  Intercepting these events here used to open
      // the channel switcher or zap channels before the focused TVFocusable
      // could receive them, making the player controls impossible to navigate.
      p.showControlsWithTimer();
      if (event === "select") {
        // The focused Pressable receives OK/DPAD_CENTER natively and invokes
        // its own action.  Do not duplicate it as a global player shortcut.
        return;
      }
      // Directional keys now move the native TV focus between the visible
      // controls.  Channel zapping and seeking remain available while the OSD
      // is hidden, where no interactive control is focused.
      if (event === "up" && p.contentType === "live") {
        p.focusTopControls();
        return;
      }
      // Barra de tempo com foco: ◀/▶ voltam e avançam o vídeo.
      if ((event === "left" || event === "right") && p.contentType !== "live" && p.isTimelineFocused()) {
        p.onTimelineStep(event === "left" ? -1 : 1);
        return;
      }
      if (event === "left" || event === "right" || event === "down") return;
    },
    // eslint dependencies mirror RemoteHandlerParams fields used inside
    [p],
  );
}

// ─── Pure helpers extracted to keep PlayerScreen under complexity budget ──────

function resolveContentType(type: string): ContentType {
  if (type === "live") return "live";
  if (type === "episode") return "episode";
  if (type === "series") return "series";
  return "movie";
}

function computeProgressPct(
  contentType: ContentType,
  currentTime: number,
  duration: number,
): number {
  if (contentType === "live") return 1;
  if (duration <= 0) return 0;
  return Math.min(1, currentTime / duration);
}

/** Próxima fonte do canal ainda não tentada nesta troca automática. */
function nextUntriedSource(sources: { id: string; label: string }[], currentId: string, tried: Set<string>) {
  if (sources.length < 2) return null;
  const start = Math.max(0, sources.findIndex((source) => source.id === currentId));
  for (let step = 1; step < sources.length; step++) {
    const candidate = sources[(start + step) % sources.length];
    if (!tried.has(candidate.id) && candidate.id !== currentId) return candidate;
  }
  return null;
}

export default function PlayerScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    id?: string | string[];
    title?: string | string[];
    type?: string | string[];
    streamUrl?: string | string[];
    subtitle?: string | string[];
    thumbnail?: string | string[];
    seriesId?: string | string[];
    parentalCategoryKind?: string | string[];
    parentalCategoryId?: string | string[];
    introEndSeconds?: string | string[];
  }>();
  const id = readParam(params.id) ?? "";
  const title = readParam(params.title) ?? "Conteúdo";
  const type = readParam(params.type) ?? "movie";
  const streamUrl = readParam(params.streamUrl) ?? "";
  const sourceSubtitle = readParam(params.subtitle) ?? "";
  const sourceThumbnail = readParam(params.thumbnail) ?? "";
  const sourceSeriesId = readParam(params.seriesId);
  const sourceParentalCategoryKind = readParam(params.parentalCategoryKind);
  const sourceParentalCategoryId = readParam(params.parentalCategoryId);
  const sourceIntroEndSeconds = readIntroEndSeconds({ intro_end_seconds: readParam(params.introEndSeconds) });
  const tvMode = useTVMode();
  const insets = useSafeAreaInsets();
  const saveHistory = useAppStore((state) => state.saveHistory);
  const recordContentPlay = useAppStore((state) => state.recordContentPlay);
  const removeHistoryItem = useAppStore((state) => state.removeHistoryItem);
  const cachedChannels = useAppStore((state) => state.contentCache.liveChannels);
  const [loadedSources, setLoadedSources] = useState<{ serverId: string; channels: ChannelItem[] } | null>(null);
  const activeServerId = useAppStore((state) => state.activeServerId);
  const activeServer = useAppStore((state) => state.servers.find((server) => server.id === activeServerId));
  const allChannels = useMemo(() => {
    const merged = new Map(cachedChannels.map((channel) => [channel.id, channel]));
    if (loadedSources?.serverId === activeServerId) {
      for (const channel of loadedSources.channels) if (!merged.has(channel.id)) merged.set(channel.id, channel);
    }
    return [...merged.values()];
  }, [cachedChannels, loadedSources, activeServerId]);
  const accessControl = useAppStore((state) => state.accessControl);
  const codeAccessBlocked = accessControl.isBlocked;
  const requiresPortalAccess = Boolean(
    activeServer?.portalManaged ||
    (activeServer?.sourceType === "xtream-code" && activeServer.portalMigrationState === "confirmed"),
  );
  const portalAccessGranted = !requiresPortalAccess || accessControl.snapshot?.state === "granted";
  const favoriteChannelIds = useAppStore((state) => state.favoriteChannelIds);
  const toggleFavoriteChannel = useAppStore((state) => state.toggleFavoriteChannel);
  const isContentBlocked = useAppStore((state) => state.isContentBlocked);
  const isCategoryBlocked = useAppStore((state) => state.isCategoryBlocked);
  const loadingLocalVideo = useTvVideo(sourceSeriesId || id);
  const cachedMovies = useAppStore((state) => state.contentCache.vodMovies);
  const cachedSeries = useAppStore((state) => state.contentCache.seriesList);
  const activatePip = useAppStore((state) => state.activatePip);
  const preferences = useAppStore((state) => state.preferences);
  const playerPreferences = useMemo(() => readPlayerPreferences(preferences), [preferences]);
  const baseRequestHeaders = useMemo(
    () => buildPlayerHeaders(playerPreferences.userAgent),
    [playerPreferences.userAgent],
  );

  const contentType: ContentType = resolveContentType(type);
  const directPlaybackBlocked = useMemo(() => {
    if (isPlaybackBlocked(id, sourceSeriesId, isContentBlocked)) return true;
    if (sourceParentalCategoryId && sourceParentalCategoryKind === "live") return isCategoryBlocked("live", sourceParentalCategoryId);
    if (sourceParentalCategoryId && sourceParentalCategoryKind === "movies") return isCategoryBlocked("movies", sourceParentalCategoryId);
    if (sourceParentalCategoryId && sourceParentalCategoryKind === "series") return isCategoryBlocked("series", sourceParentalCategoryId);
    if (contentType === "live") {
      const channel = allChannels.find((item) => item.id === id);
      return Boolean(channel && isCategoryBlocked("live", channel.categoryId));
    }
    if (contentType === "movie") {
      const movie = cachedMovies.find((item) => item.id === id);
      return Boolean(movie && isCategoryBlocked("movies", movie.categoryId));
    }
    const series = cachedSeries.find((item) => item.id === (sourceSeriesId ?? id));
    return Boolean(series && isCategoryBlocked("series", series.categoryId));
  }, [allChannels, cachedMovies, cachedSeries, contentType, id, isCategoryBlocked, isContentBlocked, sourceParentalCategoryId, sourceParentalCategoryKind, sourceSeriesId]);

  // ─── Player state ────────────────────────────────────────────────────────────
  const [uiLayer, dispatchUi] = useReducer(reducePlayerUi, "osd");
  const controlsVisible = uiLayer === "osd";
  const [panel, setPanel] = useState<Panel>(null);
  const panelRef = useRef<Panel>(null);
  panelRef.current = panel;
  const [isPlaying, setIsPlaying] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [volume, setVolume] = useState(1);
  const [brightness, setBrightness] = useState(1);

  // ─── Progress tracking ───────────────────────────────────────────────────────
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const progressBarWidthRef = useRef(0);
  const progressBarRef = useRef<View>(null);
  const progressBarPageXRef = useRef(0);
  const dragProgressPctRef = useRef(0);
  const isDraggingRef = useRef(false);
  const durationSetRef = useRef(false);

  // ─── Options state ───────────────────────────────────────────────────────────
  const [audioTracks, setAudioTracks] = useState<AudioTrack[]>([]);
  const [subtitleTracks, setSubtitleTracks] = useState<SubtitleTrack[]>([]);
  const [selectedAudio, setSelectedAudio] = useState<AudioTrack | null>(null);
  const [selectedSubtitle, setSelectedSubtitle] = useState<SubtitleTrack | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  // Formato da tela: lembra a escolha do usuário (padrão "Automático").
  const [selectedRatio, setSelectedRatio] = useState<RatioOption>(() => {
    const saved = useAppStore.getState().preferences[RATIO_PREFERENCE_KEY];
    return RATIO_OPTIONS.find((option) => option.label === saved) ?? RATIO_OPTIONS[0];
  });
  const [videoAspect, setVideoAspect] = useState<number | null>(null);
  const windowSize = useWindowDimensions();
  const effectiveFit = selectedRatio.label === AUTO_RATIO_LABEL
    ? autoContentFit(videoAspect, windowSize.height > 0 ? windowSize.width / windowSize.height : 16 / 9)
    : selectedRatio.contentFit;
  const [channelNumberInput, setChannelNumberInput] = useState("");
  const [pendingProtectedChannelId, setPendingProtectedChannelId] = useState<string | null>(null);
  const [pendingDirectPlayback, setPendingDirectPlayback] = useState(false);
  const [seriesEpisodes, setSeriesEpisodes] = useState<SeriesEpisodeNavigation[]>([]);
  const [episodeAdvanceCancelled, setEpisodeAdvanceCancelled] = useState(false);
  // Guarda QUAL episódio terminou, não só "terminou": o player é a mesma tela
  // ao passar para o próximo episódio (router.replace), e um booleano ainda
  // "true" do episódio anterior disparava o avanço de novo no primeiro render
  // do novo — o app pulava episódio atrás de episódio sozinho.
  const [endedEpisodeId, setEndedEpisodeId] = useState<string | null>(null);
  // A capa só fica atrás do player enquanto o vídeo carrega. Com o vídeo
  // pronto ela sai: filmes em formato de cinema (mais largos que a tela)
  // deixam faixas acima/abaixo, e ali aparecia a capa em vez de preto.
  const [videoReady, setVideoReady] = useState(false);
  const episodeEnded = endedEpisodeId === id;

  // ─── Overlays ─────────────────────────────────────────────────────────────
  const playButtonRef = useRef<TVFocusableHandle>(null);
  const topControlsRef = useRef<TVFocusableHandle>(null);
  const timelineRef = useRef<TVFocusableHandle>(null);
  const timelineFocusedRef = useRef(false);
  const pendingTvOsdFocusRef = useRef<"transport" | "top">("transport");
  const videoViewRef = useRef<VideoView>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [osdOpacity] = useState(() => new Animated.Value(1));
  const urlAttemptRef = useRef(0);
  const resumeAppliedRef = useRef(false);
  const lastSavedSecondRef = useRef(0);
  const latestPositionRef = useRef(0);
  const latestDurationRef = useRef(0);
  const channelNumberTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const zapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingChannelIndexRef = useRef<number | null>(null);
  const sessionGuardRef = useRef(createPlaybackSessionGuard());
  const currentChannelIdRef = useRef(id);
  const recordedPlaybackRef = useRef<string | null>(null);
  const episodeAdvanceHandledRef = useRef(false);
  const episodeAdvanceRevealedRef = useRef(false);
  const [previousChannelId, setPreviousChannelId] = useState<string | null>(null);
  const isCurrentChannelFavorite = contentType === "live" && favoriteChannelIds.includes(id);
  const isCurrentContentBlocked = directPlaybackBlocked;

  // Em "Auto", começa pelo formato que já funcionou nesta lista (HLS ou TS).
  // Lido uma vez por stream: gravar o formato não recria a fonte em reprodução.
  const dnsPlayback = useMemo(() => {
    const serverId = useAppStore.getState().activeServerId;
    const key = formatMemoryKey(serverId);
    const remembered = key ? useAppStore.getState().preferences[key] : null;
    // Ajustado pelo desempenho de cada formato nesta lista (format-score).
    const preferred = contentType === "live" ? preferredLiveFormat(serverId, remembered) : remembered;
    const urls = buildFallbackUrls(streamUrl, contentType, effectiveStreamPreference(playerPreferences.streamPreference, preferred));
    // DNS alternativo: endereços pelo IP (já em cache) entram como alternativas,
    // ou na frente quando o DNS da operadora já falhou para este servidor.
    return applyDnsToPlaybackUrls(urls);
  }, [streamUrl, contentType, playerPreferences.streamPreference]);
  const fallbackUrls = dnsPlayback.urls;
  const requestHeaders = useMemo(
    () => (dnsPlayback.hostHeader ? { ...baseRequestHeaders, Host: dnsPlayback.hostHeader } : baseRequestHeaders),
    [baseRequestHeaders, dnsPlayback.hostHeader],
  );
  // Rever programa: fila de endereços alternativos e endereço em uso.
  const catchupQueueRef = useRef<string[]>([]);
  const catchupActiveRef = useRef(false);
  // Retomada automática quando o vídeo para de chegar.
  const lastProgressAtRef = useRef(Date.now());
  const lastObservedTimeRef = useRef(-1);
  const stallRecoveriesRef = useRef(0);
  // Desempenho por formato (format-score): início da tentativa em curso e se a
  // abertura dela ainda não foi registrada.
  const formatAttemptRef = useRef({ at: Date.now(), pending: true });
  // Reconexões do ao vivo depois de "error" (rede caiu): até 3, com espera crescente.
  const liveErrorRetriesRef = useRef(0);
  const liveRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  // Abertura: do toque até a imagem (Diagnóstico) e o limite sem imagem.
  const openStartedAtRef = useRef(Date.now());
  const openRecordedRef = useRef(false);
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A retomada só é armada depois que o vídeo começou a andar: um servidor
  // lento na abertura não pode ser reiniciado em loop.
  const playbackStartedRef = useRef(false);
  const [reconnecting, setReconnecting] = useState(false);
  const controlsVisibleRef = useRef(controlsVisible);
  controlsVisibleRef.current = controlsVisible;
  const lastUiTimeUpdateRef = useRef(0);

  // TV: aberto a partir da prévia do guia, usa o mesmo player que já toca o
  // canal (sem recarregar) e o devolve ao sair, para a prévia seguir tocando.
  const [sharedPreviewPlayer] = useState(() => (contentType === "live" && tvMode ? takeClaimedPreview(id) : null));
  const ownPlayer = useVideoPlayer(
    sharedPreviewPlayer || loadingLocalVideo ? null : { uri: fallbackUrls[0] ?? "", headers: requestHeaders },
    (videoPlayer) => {
      videoPlayer.loop = false;
      videoPlayer.timeUpdateEventInterval = 1;
      // Buffer por perfil do aparelho: o padrão do ExoPlayer reserva até
      // ~128 MB, o que em TVs com 1–1,5 GB de RAM (TCL, Fire TV Lite, boxes)
      // causa coletas de memória e engasgos; aparelhos com 3 GB+ ganham folga
      // para redes instáveis. Ao vivo guarda menos à frente.
      try {
        videoPlayer.bufferOptions = {
          ...playerBufferProfile(contentType === "live", tvMode),
          prioritizeTimeOverSizeThreshold: false,
          waitsToMinimizeStalling: true,
        };
      } catch (bufferError) {
        logTechnicalError("Player/bufferOptions", bufferError);
      }
      if (!loadingLocalVideo && !sharedPreviewPlayer && !directPlaybackBlocked && !codeAccessBlocked && portalAccessGranted) videoPlayer.play();
    },
  );
  const player = sharedPreviewPlayer ?? ownPlayer;
  // Tela preta com som: recria a vista do vídeo no modo ajustado (ver videoHealing).
  const videoHealing = useVideoHealing(player, {
    mode: readVideoMode(preferences),
    autoFix: preferences[VIDEO_AUTO_FIX_KEY] === true,
    initiallyRendered: Boolean(sharedPreviewPlayer),
  });
  // Player da prévia do ao vivo já chega tocando (não emite "readyToPlay" de novo).
  useEffect(() => {
    try { if (sharedPreviewPlayer || player.status === "readyToPlay") setVideoReady(true); } catch { /* opcional */ }
  }, [player, sharedPreviewPlayer]);
  useEffect(() => {
    if (!sharedPreviewPlayer) return undefined;
    try {
      sharedPreviewPlayer.loop = false;
      sharedPreviewPlayer.timeUpdateEventInterval = 1;
      sharedPreviewPlayer.muted = false;
      sharedPreviewPlayer.volume = 1;
      if (!directPlaybackBlocked && !codeAccessBlocked && portalAccessGranted) sharedPreviewPlayer.play();
    } catch (sharedError) {
      logTechnicalError("Player/shared-preview", sharedError);
    }
    // Ao sair, a prévia volta a controlar o player (mudo, na tela de canais).
    return () => releasePreview();
    // Só na montagem: o player emprestado é o mesmo durante toda a tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Ref gives mutable access to the player without triggering the
  // react-hooks/immutability rule, which blocks direct mutation of hook values.
  const playerRef = useRef(player);
  useEffect(() => {
    playerRef.current = player;
  }, [player]);

  const currentChannel = useMemo(() => allChannels.find((ch) => ch.id === id), [allChannels, id]);
  // Celular/tablet: lista lateral com os canais do mesmo grupo (troca sem sair do player).
  const [channelsOpen, setChannelsOpen] = useState(false);
  const groupChannels = useMemo(() => {
    if (!channelsOpen || !currentChannel) return [];
    const inCategory = allChannels.filter((ch) => ch.categoryId === currentChannel.categoryId);
    return (joinQualitiesEnabled(useAppStore.getState().preferences) ? groupChannelQualities(inCategory) : inCategory).slice(0, 400);
  }, [allChannels, channelsOpen, currentChannel]);
  // Fontes do mesmo canal (FHD/HD/SD/ALT, channelGroups): "Fonte" troca entre
  // elas e, se o canal não abre, o player passa para a próxima sozinho.
  const joinQualities = joinQualitiesEnabled(preferences);
  useEffect(() => {
    if (contentType !== "live" || !currentChannel || !activeServer || !isLazyLive(activeServer)) return;
    let cancelled = false;
    loadChannelSources(currentChannel, (offset, limit) => catalogDatabase.tvPage<ChannelItem>(
      activeServer.id, "liveChannels", { categoryId: currentChannel.categoryId, sort: "position" }, offset, limit,
    ), () => cancelled).then((channels) => {
      if (!cancelled) setLoadedSources({ serverId: activeServer.id, channels: withStreamUrls(activeServer, channels) });
    }).catch((error) => {
      if (!cancelled) logTechnicalError("Player/channel-sources", error);
    });
    return () => { cancelled = true; };
  }, [contentType, currentChannel?.id, currentChannel?.name, currentChannel?.categoryId, activeServer]);

  const qualitySources = useMemo(
    () => (contentType === "live" && currentChannel ? channelSources(currentChannel, allChannels) : []),
    [allChannels, contentType, currentChannel],
  );
  const qualitySourcesRef = useRef(qualitySources);
  qualitySourcesRef.current = qualitySources;
  const sourceIndex = qualitySources.findIndex((source) => source.id === id);
  const sourceLabel = qualitySources.length > 1 && sourceIndex >= 0
    ? `${qualitySources[sourceIndex].label} · ${sourceIndex + 1}/${qualitySources.length}`
    : null;
  // Fontes já tentadas na troca automática; zerado quando o usuário troca de canal.
  const triedSourcesRef = useRef(new Set<string>());
  const autoSourceSwitchRef = useRef(false);
  const switchChannelRef = useRef<(channelId: string) => void>(() => undefined);
  // Troca de canal pelas setas: uma parada por canal, não por qualidade.
  const zapChannels = useMemo(() => (joinQualities && contentType === "live" ? groupChannelQualities(allChannels) : allChannels), [allChannels, contentType, joinQualities]);
  const currentSeries = sourceSeriesId
    ? cachedSeries.find((series) => series.id === sourceSeriesId)
    : undefined;
  const backdrop =
    sourceThumbnail ||
    currentChannel?.logo ||
    cachedMovies.find((movie) => movie.id === id)?.backdrop ||
    "";
  const epg = useChannelEpg(contentType === "live" ? id : undefined);

  useEffect(() => {
    if (contentType !== "episode" || !sourceSeriesId || !currentSeries || !activeServer) {
      setSeriesEpisodes([]);
      return;
    }
    let cancelled = false;
    getSeriesInfo(activeServer, currentSeries.seriesId)
      .then((payload) => {
        if (!cancelled) setSeriesEpisodes(parseSeriesEpisodeNavigation(payload, sourceSeriesId, activeServer));
      })
      .catch((error: unknown) => {
        logTechnicalError("Player/series-navigation", error);
        if (!cancelled) setSeriesEpisodes([]);
      });
    return () => { cancelled = true; };
  }, [activeServer, contentType, currentSeries, sourceSeriesId]);

  const currentEpisodeIndex = seriesEpisodes.findIndex((episode) => episode.id === id);
  const nextEpisode = currentEpisodeIndex >= 0 ? seriesEpisodes[currentEpisodeIndex + 1] : undefined;
  const introSkipTarget = getIntroSkipTarget(currentTime, duration, sourceIntroEndSeconds);
  const canSkipIntro = contentType === "episode" && introSkipTarget !== null;
  const nextEpisodeCountdown = getNextEpisodeCountdown(
    currentTime,
    duration,
    contentType === "episode" && Boolean(nextEpisode) && isPlaying && !episodeAdvanceCancelled,
  );

  useEffect(() => {
    setEpisodeAdvanceCancelled(false);
    setEndedEpisodeId(null);
    episodeAdvanceHandledRef.current = false;
    episodeAdvanceRevealedRef.current = false;
  }, [id]);

  // Live channels do not have progress, but they still belong in the user's
  // recent activity. This lets Home prioritise the channels actually watched
  // without affecting "Continuar assistindo", which intentionally ignores live.
  useEffect(() => {
    if (contentType !== "live" || !id || !streamUrl) return;
    saveHistory({
      contentId: id,
      type: "live",
      title,
      subtitle: currentChannel?.currentEpg?.title ?? "Canal ao vivo",
      thumbnail: sourceThumbnail || currentChannel?.logo || "",
      streamUrl,
      positionMs: 0,
      durationMs: 0,
      updatedAt: new Date().toISOString(),
    });
  }, [contentType, currentChannel?.currentEpg?.title, currentChannel?.logo, id, saveHistory, sourceThumbnail, streamUrl, title]);

  // A history entry is deliberately unique per item, so it only describes the
  // latest progress. Keep an independent counter for the Home "most watched"
  // recommendation, once per real playback session and scoped by server.
  useEffect(() => {
    if (contentType === "live" || !id || !streamUrl || directPlaybackBlocked) return;
    const rankedContentId = contentType === "episode" ? sourceSeriesId ?? id : id;
    const sessionKey = `${contentType}:${id}:${rankedContentId}`;
    if (recordedPlaybackRef.current === sessionKey) return;
    recordedPlaybackRef.current = sessionKey;
    recordContentPlay(rankedContentId);
  }, [contentType, directPlaybackBlocked, id, recordContentPlay, sourceSeriesId, streamUrl]);

  // Dados exibidos no histórico ficam num ref: assim persistProgress não muda
  // quando o catálogo termina de sincronizar durante o filme, e os ouvintes do
  // player não são recriados (o que zerava a tentativa de URL em uso).
  const historyMetaRef = useRef({ title, sourceSubtitle, backdrop, streamUrl, sourceSeriesId });
  historyMetaRef.current = { title, sourceSubtitle, backdrop, streamUrl, sourceSeriesId };
  const persistProgress = useCallback(
    (positionSeconds: number, durationSeconds: number) => {
      if (contentType === "live") return;
      const decision = decideProgressPersistence(positionSeconds, durationSeconds);
      if (decision.action === "ignore") return;
      if (decision.action === "remove") {
        removeHistoryItem(id);
        return;
      }
      const meta = historyMetaRef.current;
      saveHistory({
        contentId: id,
        type: contentType,
        title: meta.title,
        subtitle: meta.sourceSubtitle,
        thumbnail: meta.backdrop,
        streamUrl: meta.streamUrl,
        seriesId: meta.sourceSeriesId,
        positionMs: decision.positionMs,
        durationMs: decision.durationMs,
        updatedAt: new Date().toISOString(),
      });
    },
    [contentType, id, removeHistoryItem, saveHistory],
  );

  useEffect(() => {
    currentChannelIdRef.current = id;
    resumeAppliedRef.current = false;
    lastSavedSecondRef.current = 0;
    latestPositionRef.current = 0;
    latestDurationRef.current = 0;
    // Próximo episódio usa a mesma tela: o estado de reprodução do anterior
    // (tempo, duração, "já começou") não pode valer para o novo.
    playbackStartedRef.current = false;
    lastObservedTimeRef.current = -1;
    stallRecoveriesRef.current = 0;
    pendingSeekRef.current = null;
    openStartedAtRef.current = Date.now();
    openRecordedRef.current = false;
    formatAttemptRef.current = { at: Date.now(), pending: true };
    setCurrentTime(0);
    setDuration(0);
    // Ao vivo troca de canal com o vídeo já na tela: a capa não volta.
    if (contentType !== "live") setVideoReady(false);
  }, [contentType, id]);

  useEffect(() => {
    if (!directPlaybackBlocked) return;
    try { player.pause(); } catch { /* ignore */ }
    // Schedule UI state after the playback side-effect to avoid a cascading
    // render while React is synchronizing the native player.
    const timer = setTimeout(() => {
      setIsPlaying(false);
      setPendingDirectPlayback(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [directPlaybackBlocked, id, player]);

  useEffect(() => {
    if (!requiresPortalAccess || loadingLocalVideo) return;
    if (codeAccessBlocked) {
      try { player.pause(); } catch { /* The global gate still prevents interaction. */ }
      const timer = setTimeout(() => router.replace("/(tabs)"), 0);
      return () => clearTimeout(timer);
    }
    if (!directPlaybackBlocked && portalAccessGranted) {
      try { player.play(); setIsPlaying(true); } catch { /* The native player may still be preparing. */ }
    }
  }, [codeAccessBlocked, directPlaybackBlocked, player, portalAccessGranted, loadingLocalVideo, requiresPortalAccess, router]);

  const authorizeDirectPlayback = useCallback(() => {
    setPendingDirectPlayback(false);
    try { player.play(); setIsPlaying(true); } catch (cause) { logTechnicalError("Player/parental-unlock", cause); }
  }, [player]);

  // ─── Player event listeners ──────────────────────────────────────────────
  useEffect(() => {
    const sessionGuard = sessionGuardRef.current;
    const sessionToken = sessionGuard.begin();
    urlAttemptRef.current = 0;
    liveErrorRetriesRef.current = 0;
    durationSetRef.current = false;

    const durationRefs = { durationSetRef };
    const openKind: VideoOpenKind = contentType === "live" ? "live" : contentType === "movie" ? "movies" : "series";
    const recordOpen = (ok: boolean) => {
      if (openRecordedRef.current) return;
      openRecordedRef.current = true;
      recordVideoOpen(openKind, ok ? Date.now() - openStartedAtRef.current : null, Boolean(sharedPreviewPlayer) && urlAttemptRef.current === 0);
    };
    const clearOpenTimer = () => {
      if (openTimerRef.current) clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    };
    // Sem imagem dentro do limite: trata como erro e segue o mesmo caminho
    // (próximo formato / próximo endereço do rever / mensagem de erro).
    const armOpenTimer = () => {
      clearOpenTimer();
      if (playbackStartedRef.current) return;
      try { if (player.status === "readyToPlay") return; } catch { /* segue */ }
      const key = formatMemoryKey(useAppStore.getState().activeServerId);
      const remembered = key ? useAppStore.getState().preferences[key] : null;
      const live = contentType === "live";
      const firstTry = live && !catchupActiveRef.current && urlAttemptRef.current === 0 && !remembered && fallbackUrls.length > 1;
      const limit = !live ? OPEN_VOD_MS : firstTry ? OPEN_LIVE_FIRST_MS : OPEN_LIVE_MS;
      openTimerRef.current = setTimeout(() => {
        openTimerRef.current = null;
        if (!sessionGuard.isCurrent(sessionToken) || playbackStartedRef.current) return;
        try { if (player.status === "readyToPlay") return; } catch { /* segue */ }
        // Em segundo plano não conta: espera de novo quando voltar.
        if (AppState.currentState !== "active") { armOpenTimer(); return; }
        logTechnicalEvent("Player", `sem imagem em ${Math.round(limit / 1000)} s (tentativa ${urlAttemptRef.current + 1})`);
        handleSourceFailure({ status: "error", error: { message: "open timeout" } });
      }, limit);
    };

    const handleSourceFailure = (status: { status: string; error?: unknown }) => {
      clearOpenTimer();
      // Rever programa: tenta o próximo formato de arquivo antes de desistir,
      // sem cair no ao vivo.
      if (catchupActiveRef.current) {
        const nextCatchup = catchupQueueRef.current.shift();
        if (nextCatchup) {
          try {
            setIsBuffering(true);
            player.replace({ uri: nextCatchup, headers: requestHeaders });
            player.play();
            armOpenTimer();
            return;
          } catch (catchupErr) {
            logTechnicalError("Player/catchup-fallback", catchupErr);
          }
        }
        logTechnicalError("Player/catchup", status);
        setPlayerError("Este programa não está disponível para rever.");
        return;
      }
      const nextAttempt = urlAttemptRef.current + 1;
      if (contentType === "live" && !playbackStartedRef.current && formatAttemptRef.current.pending) {
        formatAttemptRef.current = { ...formatAttemptRef.current, pending: false };
        noteLiveFormat(useAppStore.getState().activeServerId, fallbackUrls[urlAttemptRef.current], { failed: true });
      }
      if (nextAttempt < fallbackUrls.length) {
        urlAttemptRef.current = nextAttempt;
        formatAttemptRef.current = { at: Date.now(), pending: true };
        try {
          setIsBuffering(true);
          player.replace({ uri: fallbackUrls[nextAttempt], headers: requestHeaders });
          player.play();
          armOpenTimer();
        } catch (replaceErr) {
          logTechnicalError("Player/fallback", replaceErr);
          recordOpen(false);
          setPlayerError(mapPlayerError(status).message);
        }
      } else if (contentType === "live" && playbackStartedRef.current && liveErrorRetriesRef.current < LIVE_ERROR_RETRIES) {
        // Ao vivo que já estava tocando: uma queda de rede vira "error".
        // Reconecta sozinho 3 vezes, com espera crescente (3, 6 e 9 s), como
        // Roku, LG e Samsung. Canal que nunca abriu mostra o erro na hora.
        liveErrorRetriesRef.current += 1;
        const attempt = liveErrorRetriesRef.current;
        logTechnicalError("Player/live-reconnect", status);
        setReconnecting(true);
        setIsBuffering(true);
        if (liveRetryTimerRef.current) clearTimeout(liveRetryTimerRef.current);
        liveRetryTimerRef.current = setTimeout(() => {
          liveRetryTimerRef.current = null;
          if (!sessionGuard.isCurrent(sessionToken)) return;
          urlAttemptRef.current = 0;
          try {
            player.replace({ uri: fallbackUrls[0], headers: requestHeaders });
            player.play();
          } catch (reconnectErr) {
            logTechnicalError("Player/live-reconnect", reconnectErr);
            setReconnecting(false);
            setPlayerError(mapPlayerError(status).message);
          }
        }, 3_000 * attempt);
      } else if (contentType === "live" && !playbackStartedRef.current && nextUntriedSource(qualitySourcesRef.current, id, triedSourcesRef.current)) {
        // O canal não abriu em nenhum formato: tenta a próxima fonte (outra qualidade).
        const next = nextUntriedSource(qualitySourcesRef.current, id, triedSourcesRef.current)!;
        logTechnicalEvent("Player", `fonte não abriu; tentando ${next.label}`);
        autoSourceSwitchRef.current = true;
        switchChannelRef.current(next.id);
      } else {
        logTechnicalError("Player/playback", status);
        setReconnecting(false);
        recordOpen(false);
        setPlayerError(contentType === "live" && !playbackStartedRef.current
          ? "O canal não abriu. Ele pode estar fora do ar ou o limite de conexões da lista foi atingido. Tente novamente ou escolha outro canal."
          : mapPlayerError(status).message);
      }
    };

    // O player já pode estar carregando antes de o listener existir.
    try { if (player.status === "loading") armOpenTimer(); } catch { /* segue */ }
    if (sharedPreviewPlayer && !openRecordedRef.current) {
      try { if (player.status === "readyToPlay") recordOpen(true); } catch { /* segue */ }
    }

    const statusSub = player.addListener("statusChange", (status) => {
      if (!sessionGuard.isCurrent(sessionToken)) return;
      if (status.status === "loading") {
        if (!openTimerRef.current && !playbackStartedRef.current) armOpenTimer();
        return;
      }
      if (status.status === "readyToPlay") {
        clearOpenTimer();
        recordOpen(true);
        setVideoReady(true);
        setPlayerError(null);
        setIsBuffering(false);
        lastProgressAtRef.current = Date.now();
        if (pendingSeekRef.current !== null) {
          const seekTo = pendingSeekRef.current;
          pendingSeekRef.current = null;
          try { player.currentTime = seekTo; } catch { /* posição indisponível: segue do início */ }
        }
        if (contentType === "live" && !catchupActiveRef.current) {
          const key = formatMemoryKey(useAppStore.getState().activeServerId);
          const format = detectLiveFormat(fallbackUrls[urlAttemptRef.current]);
          const state = useAppStore.getState();
          if (key && format && state.preferences[key] !== format) state.setPreference(key, format);
          if (formatAttemptRef.current.pending) {
            formatAttemptRef.current = { ...formatAttemptRef.current, pending: false };
            noteLiveFormat(state.activeServerId, fallbackUrls[urlAttemptRef.current], { openMs: Date.now() - formatAttemptRef.current.at });
          }
        }
        tryReadDuration(player, durationRefs, setDuration);
        const mediaDuration = player.duration;
        latestDurationRef.current = mediaDuration;
        if (contentType !== "live" && !resumeAppliedRef.current && mediaDuration > 0) {
          resumeAppliedRef.current = true;
          const saved = useAppStore.getState().history.find((item) => item.contentId === id);
          const resumeSeconds = (saved?.positionMs ?? 0) / 1000;
          if (shouldResumeAt(resumeSeconds, mediaDuration)) {
            player.currentTime = resumeSeconds;
            setCurrentTime(resumeSeconds);
            latestPositionRef.current = resumeSeconds;
          }
        }
        return;
      }
      if (status.status !== "error") return;
      handleSourceFailure(status);
    });

    const sourceSub = player.addListener("sourceLoad", (payload) => {
      if (!sessionGuard.isCurrent(sessionToken)) return;
      // Tamanho do vídeo para o formato "Automático".
      const tracks = (payload as { availableVideoTracks?: { size?: { width?: number; height?: number } }[] }).availableVideoTracks;
      const size = tracks?.find((track) => (track.size?.width ?? 0) > 0 && (track.size?.height ?? 0) > 0)?.size;
      setVideoAspect(size && size.width && size.height ? size.width / size.height : null);
      setAudioTracks(payload.availableAudioTracks);
      setSubtitleTracks(payload.availableSubtitleTracks);
      setSelectedAudio(player.audioTrack);
      setSelectedSubtitle(player.subtitleTrack);
    });

    const timeSub = player.addListener(
      "timeUpdate" as Parameters<typeof player.addListener>[0],
      (payload: unknown) => {
        if (!sessionGuard.isCurrent(sessionToken)) return;
        const tp = payload as { currentTime?: number };
        if (typeof tp.currentTime === "number") {
          if (tp.currentTime !== lastObservedTimeRef.current) {
            if (lastObservedTimeRef.current >= 0) playbackStartedRef.current = true;
            lastObservedTimeRef.current = tp.currentTime;
            lastProgressAtRef.current = Date.now();
            if (stallRecoveriesRef.current > 0 || liveErrorRetriesRef.current > 0) {
              stallRecoveriesRef.current = 0;
              liveErrorRetriesRef.current = 0;
              setReconnecting(false);
            }
          }
          // Menos renderizações por segundo: com os controles ocultos, o ao
          // vivo não precisa do tempo na tela e o filme atualiza a cada 5 s
          // (episódios seguem a cada 1 s por causa de "Pular abertura" e da
          // contagem para o próximo episódio).
          const nowMs = Date.now();
          const uiInterval = controlsVisibleRef.current || contentType === "episode" ? 0 : contentType === "live" ? 30_000 : 5_000;
          if (!isDraggingRef.current && nowMs - lastUiTimeUpdateRef.current >= uiInterval) {
            lastUiTimeUpdateRef.current = nowMs;
            setCurrentTime(tp.currentTime);
          }
          setIsBuffering(false);
          latestPositionRef.current = tp.currentTime;
          const mediaDuration = player.duration;
          if (mediaDuration > 0) {
            setDuration(mediaDuration);
            latestDurationRef.current = mediaDuration;
          }
          const wholeSecond = Math.floor(tp.currentTime);
          if (
            contentType !== "live" &&
            mediaDuration > 0 &&
            wholeSecond - lastSavedSecondRef.current >= 30
          ) {
            lastSavedSecondRef.current = wholeSecond;
            persistProgress(tp.currentTime, mediaDuration);
          }
        }
        if (!durationSetRef.current) {
          tryReadDuration(player, durationRefs, setDuration);
        }
      },
    );

    const playingSub = player.addListener("playingChange", (payload) => {
      if (!sessionGuard.isCurrent(sessionToken)) return;
      setIsPlaying(payload.isPlaying);
    });

    const endSub = player.addListener("playToEnd", () => {
      if (!sessionGuard.isCurrent(sessionToken)) return;
      // "Terminou" sem ter tocado: o servidor entregou um arquivo vazio ou
      // cortado (arquivo ausente, limite de conexões). Antes isso contava como
      // fim do episódio e o app pulava episódio atrás de episódio sozinho.
      // Só é fim de verdade se o vídeo andou e chegou perto do final.
      const total = latestDurationRef.current > 0 ? latestDurationRef.current : player.duration;
      const position = latestPositionRef.current;
      const reallyEnded = contentType === "live" || playedToTheEnd(playbackStartedRef.current, position, total);
      if (!reallyEnded) {
        logTechnicalError("Player/ended-early", { contentType, position, total, attempt: urlAttemptRef.current });
        const nextAttempt = urlAttemptRef.current + 1;
        if (nextAttempt < fallbackUrls.length) {
          urlAttemptRef.current = nextAttempt;
          try {
            setIsBuffering(true);
            player.replace({ uri: fallbackUrls[nextAttempt], headers: requestHeaders });
            player.play();
            return;
          } catch (replaceErr) {
            logTechnicalError("Player/ended-early-fallback", replaceErr);
          }
        }
        setIsBuffering(false);
        setPlayerError(contentType === "episode"
          ? "Este episódio não pôde ser reproduzido. O servidor não enviou o vídeo (arquivo indisponível ou limite de conexões). Tente novamente em instantes."
          : "Este conteúdo não pôde ser reproduzido. O servidor não enviou o vídeo (arquivo indisponível ou limite de conexões). Tente novamente em instantes.");
        return;
      }
      removeHistoryItem(id);
      setEndedEpisodeId(id);
    });

    return () => {
      sessionGuard.end(sessionToken);
      clearOpenTimer();
      if (liveRetryTimerRef.current) {
        clearTimeout(liveRetryTimerRef.current);
        liveRetryTimerRef.current = null;
      }
      statusSub.remove();
      timeSub.remove();
      sourceSub.remove();
      playingSub.remove();
      endSub.remove();
      persistProgress(latestPositionRef.current, latestDurationRef.current);
    };
  }, [contentType, fallbackUrls, id, persistProgress, player, removeHistoryItem, requestHeaders, sharedPreviewPlayer]);

  // ─── Retomada automática ─────────────────────────────────────────────────
  // Se o vídeo para de avançar (carregando ou "tocando" sem progresso), reabre
  // a mesma fonte no mesmo ponto. Pausa do usuário e app em segundo plano não
  // contam. Depois de 3 tentativas sem progresso, mostra o erro.
  useEffect(() => {
    if (directPlaybackBlocked || codeAccessBlocked || !portalAccessGranted) return;
    lastProgressAtRef.current = Date.now();
    const interval = setInterval(() => {
      if (AppState.currentState !== "active" || playerError) return;
      const current = playerRef.current;
      const status = current.status;
      if (status === "idle" || status === "error" || !playbackStartedRef.current) {
        lastProgressAtRef.current = Date.now();
        return;
      }
      if (status === "readyToPlay" && !current.playing) {
        lastProgressAtRef.current = Date.now();
        return;
      }
      const limit = contentType === "live" ? 20_000 : 30_000;
      if (Date.now() - lastProgressAtRef.current < limit) return;
      if (stallRecoveriesRef.current >= 3) {
        setReconnecting(false);
        setPlayerError("O sinal parou de chegar. Confira a internet e tente novamente.");
        return;
      }
      const uri = catchupActiveRef.current ? null : fallbackUrls[urlAttemptRef.current] ?? fallbackUrls[0];
      if (!uri) return;
      stallRecoveriesRef.current += 1;
      if (contentType === "live") noteLiveFormat(useAppStore.getState().activeServerId, uri, { stalled: true });
      lastProgressAtRef.current = Date.now();
      setReconnecting(true);
      setIsBuffering(true);
      try {
        if (contentType !== "live" && latestPositionRef.current > 0) pendingSeekRef.current = latestPositionRef.current;
        current.replace({ uri, headers: requestHeaders });
        current.play();
      } catch (recoverError) {
        logTechnicalError("Player/stall-recovery", recoverError);
      }
    }, 4_000);
    return () => clearInterval(interval);
  }, [codeAccessBlocked, contentType, directPlaybackBlocked, fallbackUrls, playerError, portalAccessGranted, requestHeaders]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") {
        persistProgress(latestPositionRef.current, latestDurationRef.current);
      }
    });
    return () => subscription.remove();
  }, [persistProgress]);

  // Celular: tela ligada só enquanto o vídeo toca (na TV fica sempre ligada).
  useEffect(() => {
    setPlaybackKeepAwake(isPlaying);
  }, [isPlaying]);
  useEffect(() => () => setPlaybackKeepAwake(false), []);
  useEffect(() => {
    setPlaybackActive(true);
    // Aparelhos de pouca memória: o vídeo precisa da memória que as capas das
    // telas de baixo ainda ocupam (Fire TV Stick fechava o app no player).
    // As capas voltam do disco ao sair do player.
    if (deviceTier === "low") void Image.clearMemoryCache().catch(() => false);
    return () => setPlaybackActive(false);
  }, []);

  // Apply playback rate whenever it changes.
  // Uses playerRef to satisfy react-hooks/immutability (the hook value itself
  // is not mutated in the effect body; the ref is the mutable indirection).
  useEffect(() => {
    try {
      const p = playerRef.current as unknown as Record<string, unknown>;
      if (typeof p["playbackRate"] !== "undefined") {
        p["playbackRate"] = playbackRate;
      }
    } catch (rateErr) {
      logTechnicalError("Player/rate", rateErr);
    }
  }, [playbackRate]);

  // ─── Controls visibility timer ───────────────────────────────────────────
  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const showControlsWithTimer = useCallback(() => {
    dispatchUi({ type: "SHOW_OSD" });
    clearHideTimer();
    hideTimerRef.current = setTimeout(() => {
      if (!isDraggingRef.current && !panelRef.current) dispatchUi({ type: "AUTO_HIDE" });
    }, playerPreferences.osdTimeoutMs);
  }, [clearHideTimer, playerPreferences.osdTimeoutMs]);

  const revealTvOsd = useCallback((target: "transport" | "top" = "transport") => {
    pendingTvOsdFocusRef.current = target;
    showControlsWithTimer();
  }, [showControlsWithTimer]);

  // A countdown must be visible even when the normal OSD has already faded.
  // Reveal it once; resetting on a new episode avoids repeated timer churn.
  useEffect(() => {
    if (nextEpisodeCountdown === null || episodeAdvanceRevealedRef.current) return;
    episodeAdvanceRevealedRef.current = true;
    showControlsWithTimer();
  }, [nextEpisodeCountdown, showControlsWithTimer]);

  const focusTopControls = useCallback(() => {
    pendingTvOsdFocusRef.current = "top";
    showControlsWithTimer();
    // The OSD is already mounted, but waiting one frame lets Android TV apply
    // its visible/focusable state before the imperative focus request.
    requestAnimationFrame(() => topControlsRef.current?.focus());
  }, [showControlsWithTimer]);

  useEffect(() => {
    Animated.timing(osdOpacity, {
      toValue: controlsVisible ? 1 : 0,
      duration: controlsVisible ? 160 : 260,
      useNativeDriver: true,
    }).start();
  }, [controlsVisible, osdOpacity]);

  useEffect(() => {
    if (!tvMode || !controlsVisible) return;
    const timer = setTimeout(() => {
      // O controle já levou o foco à barra de tempo (▲ com o OSD escondido:
      // o Android move o foco antes de o app receber a tecla). Fica nela.
      if (timelineFocusedRef.current) {
        pendingTvOsdFocusRef.current = "transport";
        return;
      }
      // ▲ com o OSD escondido: em filmes e episódios vai direto para a barra
      // de tempo; ao vivo, para os botões de cima.
      if (pendingTvOsdFocusRef.current === "top") (contentType === "live" ? topControlsRef : timelineRef).current?.focus();
      else playButtonRef.current?.focus();
      pendingTvOsdFocusRef.current = "transport";
    }, 20);
    return () => clearTimeout(timer);
  }, [contentType, controlsVisible, tvMode]);

  useEffect(() => {
    showControlsWithTimer();
    return clearHideTimer;
  }, [clearHideTimer, showControlsWithTimer]);

  // ─── Seek bar handlers ───────────────────────────────────────────────────
  const handleProgressLayout = useCallback((e: LayoutChangeEvent) => {
    progressBarWidthRef.current = Math.max(1, e.nativeEvent.layout.width);
    requestAnimationFrame(() => {
      progressBarRef.current?.measureInWindow((x) => {
        progressBarPageXRef.current = x;
      });
    });
  }, []);

  const progressPercentFromEvent = useCallback((e: GestureResponderEvent) => {
    const width = Math.max(1, progressBarWidthRef.current);
    const pageX = e.nativeEvent.pageX;
    const relativeX = Number.isFinite(pageX) && progressBarPageXRef.current > 0
      ? pageX - progressBarPageXRef.current
      : e.nativeEvent.locationX;
    return Math.max(0, Math.min(1, relativeX / width));
  }, []);

  const seekToPercent = useCallback(
    (pct: number) => {
      if (contentType === "live" || duration <= 0) return;
      const targetSecs = Math.max(0, Math.min(duration, pct * duration));
      try {
        player.currentTime = targetSecs;
        latestPositionRef.current = targetSecs;
        setCurrentTime(targetSecs);
      } catch (seekErr) {
        logTechnicalError("Player/seekbar", seekErr);
      }
    },
    [contentType, duration, player],
  );

  const handleProgressGrant = useCallback(
    (e: GestureResponderEvent) => {
      isDraggingRef.current = true;
      const pct = progressPercentFromEvent(e);
      dragProgressPctRef.current = pct;
      seekToPercent(pct);
      showControlsWithTimer();
    },
    [progressPercentFromEvent, seekToPercent, showControlsWithTimer],
  );

  const handleProgressMove = useCallback(
    (e: GestureResponderEvent) => {
      if (!isDraggingRef.current) return;
      const pct = progressPercentFromEvent(e);
      dragProgressPctRef.current = pct;
      seekToPercent(pct);
    },
    [progressPercentFromEvent, seekToPercent],
  );

  const handleProgressRelease = useCallback(() => {
    isDraggingRef.current = false;
    seekToPercent(dragProgressPctRef.current);
    showControlsWithTimer();
  }, [seekToPercent, showControlsWithTimer]);

  const handleVolumeChange = useCallback((value: number) => {
    const next = Math.max(0, Math.min(1, value));
    try {
      const mutablePlayer = playerRef.current as unknown as { volume?: number; muted?: boolean };
      mutablePlayer.volume = next;
      if (next > 0) mutablePlayer.muted = false;
      setVolume(next);
    } catch (error) {
      logTechnicalError("Player/volume", error);
    }
  }, []);

  const handleBrightnessChange = useCallback((value: number) => {
    setBrightness(Math.max(0.2, Math.min(1, value)));
  }, []);

  // ─── Playback controls ───────────────────────────────────────────────────
  const handleConfirmExit = useCallback(() => {
    try {
      persistProgress(currentTime, duration);
    } catch (saveError) {
      logTechnicalError("Player/progress", saveError);
    }
    router.back();
  }, [currentTime, duration, persistProgress, router]);

  const handleBackPress = useCallback(() => {
    if (panel) {
      setPanel(null);
      showControlsWithTimer();
      return;
    }
    clearHideTimer();
    // Ao vivo: Voltar primeiro fecha o que estiver aberto (controles, guia ou
    // confirmação); com a tela limpa, retorna direto à lista de canais.
    if (contentType === "live") {
      if (uiLayer === "osd" || uiLayer === "epg" || uiLayer === "exit-confirmation") {
        dispatchUi({ type: "HIDE" });
        return;
      }
      handleConfirmExit();
      return;
    }
    dispatchUi({ type: "BACK" });
  }, [clearHideTimer, contentType, handleConfirmExit, panel, showControlsWithTimer, uiLayer]);

  const handleRequestExit = useCallback(() => {
    clearHideTimer();
    setPanel(null);
    dispatchUi({ type: "REQUEST_EXIT" });
  }, [clearHideTimer]);

  const handleTogglePlayback = useCallback(() => {
    if (isPlaying) {
      persistProgress(latestPositionRef.current, latestDurationRef.current);
      player.pause();
    } else {
      player.play();
    }
  }, [isPlaying, persistProgress, player]);

  const handleSeek = useCallback(
    (seconds: number) => {
      if (contentType === "live") return;
      try {
        const nextTime = Math.max(0, Math.min(duration || Number.POSITIVE_INFINITY, latestPositionRef.current + seconds));
        player.currentTime = nextTime;
        latestPositionRef.current = nextTime;
        setCurrentTime(nextTime);
        showControlsWithTimer();
        setPlayerError(null);
      } catch (seekError) {
        logTechnicalError("Player/seek", seekError);
        setPlayerError("Não foi possível alterar o ponto da reprodução.");
      }
    },
    [contentType, duration, player, showControlsWithTimer],
  );

  const handleSkipIntro = useCallback(() => {
    if (contentType !== "episode" || introSkipTarget === null) return;
    try {
      player.currentTime = introSkipTarget;
      latestPositionRef.current = introSkipTarget;
      setCurrentTime(introSkipTarget);
      showControlsWithTimer();
    } catch (error) {
      logTechnicalError("Player/skip-intro", error);
    }
  }, [contentType, introSkipTarget, player, showControlsWithTimer]);

  const handleNextEpisode = useCallback(() => {
    if (!nextEpisode) return;
    episodeAdvanceHandledRef.current = true;
    persistProgress(latestPositionRef.current, latestDurationRef.current);
    const seriesTitle = sourceSubtitle.replace(/\s·\sT\d+:E\d+$/, "") || currentSeries?.title || title;
    router.replace({
      pathname: "/player",
      params: {
        id: nextEpisode.id,
        title: `${seriesTitle} · T${nextEpisode.seasonNumber}:E${nextEpisode.episodeNumber}`,
        type: "episode",
        streamUrl: nextEpisode.streamUrl,
        subtitle: seriesTitle,
        thumbnail: sourceThumbnail || backdrop,
        seriesId: sourceSeriesId,
        ...(nextEpisode.introEndSeconds ? { introEndSeconds: String(nextEpisode.introEndSeconds) } : {}),
      },
    });
  }, [backdrop, currentSeries?.title, nextEpisode, persistProgress, router, sourceSeriesId, sourceSubtitle, sourceThumbnail, title]);

  const handleCancelNextEpisode = useCallback(() => {
    setEpisodeAdvanceCancelled(true);
    setEndedEpisodeId(null);
    showControlsWithTimer();
  }, [showControlsWithTimer]);

  useEffect(() => {
    if (
      !episodeEnded ||
      contentType !== "episode" ||
      !nextEpisode ||
      episodeAdvanceCancelled ||
      episodeAdvanceHandledRef.current
    ) return;
    episodeAdvanceHandledRef.current = true;
    const timer = setTimeout(handleNextEpisode, 0);
    return () => clearTimeout(timer);
  }, [contentType, episodeAdvanceCancelled, episodeEnded, handleNextEpisode, nextEpisode]);

  const handlePanel = useCallback((nextPanel: Panel) => {
    setPanel((current) => (current === nextPanel ? null : nextPanel));
    showControlsWithTimer();
  }, [showControlsWithTimer]);

  const handleSwitchChannel = useCallback(
    (channelId: string, parentalApproved = false) => {
      const channel = allChannels.find((item) => item.id === channelId);
      if (!channel) return;
      if (!autoSourceSwitchRef.current) triedSourcesRef.current = new Set();
      autoSourceSwitchRef.current = false;
      if (currentChannelIdRef.current) triedSourcesRef.current.add(currentChannelIdRef.current);
      triedSourcesRef.current.add(channel.id);
      if (!parentalApproved && (isContentBlocked(channel.id) || isCategoryBlocked("live", channel.categoryId))) {
        setPendingProtectedChannelId(channel.id);
        return;
      }
      try {
        const outgoingChannelId = currentChannelIdRef.current;
        if (outgoingChannelId && outgoingChannelId !== channel.id) {
          setPreviousChannelId(outgoingChannelId);
        }
        currentChannelIdRef.current = channel.id;
        sessionGuardRef.current.invalidate();
        const zapServerId = useAppStore.getState().activeServerId;
        const formatKey = formatMemoryKey(zapServerId);
        const preferredUrl = buildFallbackUrls(
          channel.streamUrl,
          "live",
          effectiveStreamPreference(
            playerPreferences.streamPreference,
            preferredLiveFormat(zapServerId, formatKey ? useAppStore.getState().preferences[formatKey] : null),
          ),
        )[0] ?? channel.streamUrl;
        formatAttemptRef.current = { at: Date.now(), pending: true };
        catchupActiveRef.current = false;
        catchupQueueRef.current = [];
        stallRecoveriesRef.current = 0;
        playbackStartedRef.current = false;
        lastObservedTimeRef.current = -1;
        setReconnecting(false);
        urlAttemptRef.current = 0;
        durationSetRef.current = false;
        setIsBuffering(true);
        player.replace({ uri: preferredUrl, headers: requestHeaders });
        if (sharedPreviewPlayer) notifyFullscreenChannel(channel.id, preferredUrl);
        player.play();
        setPlayerError(null);
        setIsPlaying(true);
        setCurrentTime(0);
        setDuration(0);
        resumeAppliedRef.current = true;
        router.setParams({
          id: channel.id,
          title: channel.name,
          type: "live",
          streamUrl: channel.streamUrl,
        });
        setPanel(null);
        showControlsWithTimer();
      } catch (switchError) {
        logTechnicalError("Player/zapping", switchError);
        setPlayerError("Não foi possível trocar para este canal.");
      }
    },
    [allChannels, isCategoryBlocked, isContentBlocked, player, playerPreferences.streamPreference, requestHeaders, router, showControlsWithTimer],
  );
  switchChannelRef.current = handleSwitchChannel;
  // "Fonte" abre a lista de qualidades do canal; escolher troca e devolve o
  // foco ao botão Fonte (na TV), em vez de voltar para Reproduzir/Pausar.
  const sourcePillRef = useRef<TVFocusableHandle>(null);
  const handleOpenSources = useCallback(() => {
    if (qualitySourcesRef.current.length === 0) return;
    handlePanel("quality");
  }, [handlePanel]);
  const handleSelectQuality = useCallback((sourceId: string) => {
    if (sourceId !== id) handleSwitchChannel(sourceId);
    setPanel(null);
    showControlsWithTimer();
    if (tvMode) setTimeout(() => sourcePillRef.current?.focus(), 60);
  }, [handleSwitchChannel, id, showControlsWithTimer, tvMode]);

  const switchAuthorizedChannel = useCallback(() => {
    const channelId = pendingProtectedChannelId;
    setPendingProtectedChannelId(null);
    if (channelId) handleSwitchChannel(channelId, true);
  }, [handleSwitchChannel, pendingProtectedChannelId]);

  const zapByOffset = useCallback(
    (offset: number) => {
      if (zapChannels.length === 0) return;
      const currentIndex = zapChannels.findIndex((channel) => channel.id === id || channel.sourceIds?.includes(id));
      const baseIndex = pendingChannelIndexRef.current ?? (currentIndex >= 0 ? currentIndex : 0);
      const nextIndex = (baseIndex + offset + zapChannels.length) % zapChannels.length;
      pendingChannelIndexRef.current = nextIndex;
      if (zapTimerRef.current) clearTimeout(zapTimerRef.current);
      zapTimerRef.current = setTimeout(() => {
        const targetIndex = pendingChannelIndexRef.current;
        pendingChannelIndexRef.current = null;
        if (targetIndex !== null && zapChannels[targetIndex]) handleSwitchChannel(zapChannels[targetIndex].id);
      }, 120);
    },
    [zapChannels, handleSwitchChannel, id],
  );

  const zapPrevious = useCallback(() => zapByOffset(-1), [zapByOffset]);
  const zapNext = useCallback(() => zapByOffset(1), [zapByOffset]);
  const handlePreviousChannel = useCallback(() => {
    if (previousChannelId) handleSwitchChannel(previousChannelId);
  }, [handleSwitchChannel, previousChannelId]);

  const handleChannelDigit = useCallback((digit: number) => {
    if (contentType !== "live") return;
    setChannelNumberInput((current) => {
      const next = nextChannelNumberInput(current, digit);
      if (channelNumberTimerRef.current) clearTimeout(channelNumberTimerRef.current);
      channelNumberTimerRef.current = setTimeout(() => {
        const normalized = String(Number(next));
        const target = allChannels.find((channel) => String(Number(channel.number)) === normalized);
        if (target) handleSwitchChannel(target.id);
        setChannelNumberInput("");
      }, 1500);
      return next;
    });
    showControlsWithTimer();
  }, [allChannels, contentType, handleSwitchChannel, showControlsWithTimer]);

  useEffect(() => () => {
    if (channelNumberTimerRef.current) clearTimeout(channelNumberTimerRef.current);
    if (zapTimerRef.current) clearTimeout(zapTimerRef.current);
  }, []);

  const handleTap = useCallback(() => {
    if (uiLayer === "hidden") {
      showControlsWithTimer();
      return;
    }
    if (uiLayer === "osd") {
      clearHideTimer();
      dispatchUi({ type: "HIDE" });
    }
  }, [clearHideTimer, showControlsWithTimer, uiLayer]);

  const handleRetry = useCallback(() => {
    liveErrorRetriesRef.current = 0;
    if (!fallbackUrls[0]) {
      setPlayerError("Endereço do stream não informado.");
      return;
    }
    setPlayerError(null);
    urlAttemptRef.current = 0;
    durationSetRef.current = false;
    catchupActiveRef.current = false;
    catchupQueueRef.current = [];
    stallRecoveriesRef.current = 0;
    lastProgressAtRef.current = Date.now();
    setReconnecting(false);
    setIsBuffering(true);
    try {
      player.replace({ uri: fallbackUrls[0], headers: requestHeaders });
      player.play();
    } catch (retryErr) {
      logTechnicalError("Player/retry", retryErr);
      setPlayerError("Não foi possível reiniciar a reprodução.");
    }
  }, [fallbackUrls, player, requestHeaders]);

  // ─── Option selectors ────────────────────────────────────────────────────
  const handleSelectAudio = useCallback(
    (track: AudioTrack) => {
      playerRef.current.audioTrack = track;
      setSelectedAudio(track);
      setPanel(null);
      showControlsWithTimer();
    },
    [showControlsWithTimer],
  );

  const handleSelectSubtitle = useCallback(
    (track: SubtitleTrack | null) => {
      playerRef.current.subtitleTrack = track;
      setSelectedSubtitle(track);
      setPanel(null);
      showControlsWithTimer();
    },
    [showControlsWithTimer],
  );

  const handleSelectSpeed = useCallback(
    (value: number) => {
      setPlaybackRate(value);
      setPanel(null);
      showControlsWithTimer();
    },
    [showControlsWithTimer],
  );

  const handleSelectRatio = useCallback(
    (option: RatioOption) => {
      setSelectedRatio(option);
      useAppStore.getState().setPreference(RATIO_PREFERENCE_KEY, option.label);
      setPanel(null);
      showControlsWithTimer();
    },
    [showControlsWithTimer],
  );

  const handleCycleRatio = useCallback(() => {
    handlePanel("ratio");
  }, [handlePanel]);

  const handleOpenTracks = useCallback(() => {
    if (audioTracks.length > 1) setPanel("audio");
    else if (subtitleTracks.length > 0) setPanel("subtitles");
    else return;
    showControlsWithTimer();
  }, [audioTracks.length, showControlsWithTimer, subtitleTracks.length]);

  // TV (canvas): pílula "1x" abre as velocidades.
  const handleOpenSpeed = useCallback(() => {
    setPanel((current) => (current === "speed" ? null : "speed"));
    showControlsWithTimer();
  }, [showControlsWithTimer]);

  const handleToggleChannelFavorite = useCallback(() => {
    if (contentType !== "live" || !id) return;
    toggleFavoriteChannel(id);
    showControlsWithTimer();
  }, [contentType, id, showControlsWithTimer, toggleFavoriteChannel]);

  const handleOpenParentalSettings = useCallback(() => {
    showControlsWithTimer();
    router.push("/settings/parental");
  }, [router, showControlsWithTimer]);

  // ─── Native Picture-in-Picture ───────────────────────────────────────────
  const handleTogglePip = useCallback(async () => {
    persistProgress(latestPositionRef.current, latestDurationRef.current);
    if (Platform.OS !== "web") {
      try {
        const videoView = videoViewRef.current;
        if (videoView) {
          await videoView.startPictureInPicture();
          return;
        }
      } catch (pipError) {
        logTechnicalError("Player/PiP", pipError);
      }
    }
    const pipSubtitle = contentType === "live" ? "Canal ao vivo" : sourceSubtitle;
    activatePip(streamUrl, title, contentType, id, backdrop, pipSubtitle);
    router.back();
  }, [activatePip, backdrop, contentType, id, persistProgress, router, sourceSubtitle, streamUrl, title]);

  const handleOpenExternalPlayer = useCallback(async () => {
    try {
      player.pause();
      setIsPlaying(false);
      await openInExternalPlayer(fallbackUrls[urlAttemptRef.current] ?? streamUrl);
    } catch (externalError) {
      logTechnicalError("Player/external", externalError);
      setPlayerError(externalError instanceof Error ? externalError.message : "Não foi possível abrir o player externo.");
    }
  }, [fallbackUrls, player, streamUrl]);

  // ─── TV remote ───────────────────────────────────────────────────────────
  const handleOpenEpg = useCallback(() => {
    clearHideTimer();
    setPanel(null);
    dispatchUi({ type: "OPEN_EPG" });
  }, [clearHideTimer]);

  const handlePlayCatchup = useCallback((program: EpgProgram) => {
    const [catchupUrl, ...alternatives] = buildCatchupCandidates(currentChannel, activeServer, program);
    if (!catchupUrl) return;
    catchupQueueRef.current = alternatives;
    catchupActiveRef.current = true;
    try {
      clearHideTimer();
      durationSetRef.current = false;
      player.replace({ uri: catchupUrl, headers: requestHeaders });
      player.play();
      setIsPlaying(true);
      setCurrentTime(0);
      setDuration(0);
      setPlayerError(null);
      dispatchUi({ type: "HIDE" });
    } catch (catchupError) {
      logTechnicalError("Player/catchup", catchupError);
      setPlayerError("Não foi possível iniciar o programa anterior.");
    }
  }, [activeServer, clearHideTimer, currentChannel, player, requestHeaders]);

  const handleCloseOverlay = useCallback(() => {
    dispatchUi({ type: "HIDE" });
  }, []);

  // ◀/▶ na barra de tempo: passos maiores quando o usuário aperta seguido
  // (10 s → 30 s → 60 s), como nos players de TV.
  const timelineStepRef = useRef({ at: 0, streak: 0, direction: 0 });
  const isTimelineFocused = useCallback(() => timelineFocusedRef.current, []);
  const handleTimelineStep = useCallback((direction: -1 | 1) => {
    const now = Date.now();
    const last = timelineStepRef.current;
    const streak = last.direction === direction && now - last.at < 700 ? last.streak + 1 : 0;
    timelineStepRef.current = { at: now, streak, direction };
    const base = Math.max(5, playerPreferences.seekStepSeconds || 10);
    const step = streak >= 6 ? base * 6 : streak >= 3 ? base * 3 : base;
    handleSeek(direction * step);
  }, [handleSeek, playerPreferences.seekStepSeconds]);
  const handleTimelineFocus = useCallback((focused: boolean) => {
    timelineFocusedRef.current = focused;
    if (focused) showControlsWithTimer();
  }, [showControlsWithTimer]);

  const remoteParams: RemoteHandlerParams = useMemo(
    () => ({
      contentType,
      uiLayer,
      panel,
      playButtonRef,
      handleBackPress,
      handleSeek,
      handleTogglePlayback,
      zapPrevious,
      zapNext,
      seekStepSeconds: playerPreferences.seekStepSeconds,
      onDigit: handleChannelDigit,
      onCycleRatio: handleCycleRatio,
      onOpenEpg: handleOpenEpg,
      onOpenTracks: handleOpenTracks,
      onToggleFavorite: handleToggleChannelFavorite,
      showControlsWithTimer,
      revealTvOsd,
      focusTopControls,
      setPanel,
      isTimelineFocused,
      onTimelineStep: handleTimelineStep,
    }),
    [
      contentType,
      uiLayer,
      panel,
      handleBackPress,
      handleSeek,
      handleTogglePlayback,
      handleOpenEpg,
      handleChannelDigit,
      handleCycleRatio,
      handleOpenTracks,
      handleToggleChannelFavorite,
      playerPreferences.seekStepSeconds,
      zapNext,
      zapPrevious,
      showControlsWithTimer,
      revealTvOsd,
      focusTopControls,
      isTimelineFocused,
      handleTimelineStep,
    ],
  );

  const handleRemoteEvent = usePlayerRemote(remoteParams);

  useTVRemote(handleRemoteEvent, tvMode);

  const handleNativeKeyDown = useCallback(
    (event: TVKeyDownEvent) => {
      if (Platform.OS !== "web" || !tvMode) return;
      const remoteEvent = getTVRemoteEvent(
        event.nativeEvent.key,
        event.nativeEvent.code,
      );
      if (remoteEvent && remoteEvent !== "back") handleRemoteEvent(remoteEvent);
    },
    [handleRemoteEvent, tvMode],
  );

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        handleRemoteEvent("back");
        return true;
      },
    );
    return () => subscription.remove();
  }, [handleRemoteEvent]);

  const progressPct = computeProgressPct(contentType, currentTime, duration);

  const keyAwareProps = {
    style: styles.screen,
    onKeyDown: handleNativeKeyDown,
  } as unknown as React.ComponentProps<typeof View>;

  return (
    <View {...keyAwareProps}>
      <ParentalGate
        visible={pendingProtectedChannelId !== null}
        onAuthorized={switchAuthorizedChannel}
        onClose={() => setPendingProtectedChannelId(null)}
      />
      <ParentalGate
        visible={pendingDirectPlayback}
        onAuthorized={authorizeDirectPlayback}
        onClose={() => router.back()}
      />
      {!videoReady ? (
        <>
          <Image
            source={{ uri: sizedImage(backdrop, "backdrop") }}
            contentFit="cover"
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.backdropVeil} />
        </>
      ) : null}
      <VideoView
        key={videoHealing.key}
        ref={videoViewRef}
        player={player}
        surfaceType={videoHealing.surfaceType}
        useExoShutter={videoHealing.useExoShutter}
        onFirstFrameRender={videoHealing.onFirstFrameRender}
        style={[
          StyleSheet.absoluteFill,
          selectedRatio.aspectRatio
            ? styles.videoAspectContainer
            : undefined,
        ]}
        contentFit={effectiveFit}
        nativeControls={false}
        allowsPictureInPicture
        startsPictureInPictureAutomatically={Platform.OS === "android" && !tvMode}
      />
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.brightnessVeil, { opacity: 1 - brightness }]}
      />

      {/* Buffering indicator */}
      {isBuffering ? (
        <View style={styles.bufferingOverlay} pointerEvents="none">
          <ActivityIndicator size="large" color={Colors.blueBright} />
          <AppText style={styles.bufferingText}>{reconnecting ? "O sinal parou de chegar. Reconectando…" : "Carregando…"}</AppText>
        </View>
      ) : null}

      {channelNumberInput ? (
        <View style={styles.channelNumberOverlay} pointerEvents="none">
          <AppText style={styles.channelNumberLabel}>Canal</AppText>
          <AppText style={styles.channelNumberValue}>{channelNumberInput}</AppText>
        </View>
      ) : null}

      <Pressable
        accessibilityLabel="Mostrar ou ocultar controles"
        onPress={handleTap}
        accessible={!tvMode}
        focusable={!tvMode}
        style={styles.tapOverlay}
      />

      <View pointerEvents="box-none" style={styles.overlay}>
        <Animated.View
          pointerEvents={controlsVisible ? "box-none" : "none"}
          style={[
            styles.osdLayer,
            {
              opacity: osdOpacity,
              paddingTop: Math.max(16, insets.top + 8),
              paddingBottom: Math.max(18, insets.bottom + 12),
              paddingLeft: Math.max(18, insets.left + 18),
              paddingRight: tvMode
                ? Math.max(18, insets.right + 18)
                : Math.max(52, insets.right + 18),
            },
          ]}
        >
          <LinearGradient
            pointerEvents="none"
            colors={["transparent", "rgba(3,7,14,0.30)", "rgba(3,7,14,0.94)"]}
            locations={[0.36, 0.68, 1]}
            style={StyleSheet.absoluteFill}
          />
          <PlayerTopBar
            topControlsRef={topControlsRef}
            tvMode={tvMode}
            endsAt={contentType !== "live" && duration > 0 ? endsAtLabel(currentTime, duration, playbackRate) : null}
            contentType={contentType}
            onBack={handleRequestExit}
            onTogglePip={handleTogglePip}
            onOpenTracks={handleOpenTracks}
            onCycleRatio={handleCycleRatio}
            favorite={isCurrentChannelFavorite}
            onToggleFavorite={handleToggleChannelFavorite}
            protectedContent={isCurrentContentBlocked}
            onOpenParentalSettings={handleOpenParentalSettings}
            ratioLabel={selectedRatio.label}
          />
          {!tvMode ? (
            <SideAdjustments
              volume={volume}
              brightness={brightness}
              onVolumeChange={handleVolumeChange}
              onBrightnessChange={handleBrightnessChange}
              onInteraction={showControlsWithTimer}
              safeLeft={insets.left}
              safeRight={insets.right}
              hideRight={channelsOpen}
            />
          ) : null}
          {tvMode ? null : <PlayerCenterControls
            playButtonRef={playButtonRef}
            isPlaying={isPlaying}
            isLive={contentType === "live"}
            onTogglePlayback={handleTogglePlayback}
            onBackward={contentType === "live" ? zapPrevious : () => handleSeek(-10)}
            onForward={contentType === "live" ? zapNext : () => handleSeek(10)}
          />}
          <PlayerBottomPanel
            title={title}
            subtitle={sourceSubtitle}
            artwork={currentChannel?.logo ?? backdrop}
            contentType={contentType}
            isPlaying={isPlaying}
            panel={panel}
            currentTime={currentTime}
            duration={duration}
            progressPct={progressPct}
            selectedAudio={selectedAudio}
            selectedSubtitle={selectedSubtitle}
            audioTracks={audioTracks}
            subtitleTracks={subtitleTracks}
            playbackRate={playbackRate}
            selectedRatio={selectedRatio}
            currentEpg={epg.current}
            nextEpg={epg.next ?? null}
            liveMeta={currentChannel ? [currentChannel.number, displayCategory(currentChannel.categoryName)].filter(Boolean).join("  ·  ") : ""}
            endsAt={contentType !== "live" && duration > 0 ? endsAtLabel(currentTime, duration, playbackRate) : null}
            tvControls={!tvMode && contentType === "live" ? (
              <View style={styles.phoneLiveActions}>
                <TVFocusable
                  accessibilityRole="button"
                  accessibilityLabel={channelsOpen ? "Fechar lista de canais" : "Abrir lista de canais do grupo"}
                  onPress={() => { setChannelsOpen((open) => !open); showControlsWithTimer(); }}
                  style={({ pressed }) => [styles.phonePill, channelsOpen && styles.phonePillActive, pressed && styles.pressed]}
                >
                  <AppIcon name="list" size={15} color={channelsOpen ? Colors.background : Colors.white} />
                  <AppText style={[styles.phonePillText, channelsOpen && styles.phonePillTextActive]}>Canais</AppText>
                </TVFocusable>
                {sourceLabel ? (
                  <TVFocusable
                    accessibilityRole="button"
                    accessibilityLabel={`Fonte do canal: ${sourceLabel}. Escolher qualidade`}
                    onPress={handleOpenSources}
                    style={({ pressed }) => [styles.phonePill, pressed && styles.pressed]}
                  >
                    <AppIcon name="live" size={15} color={Colors.white} />
                    <AppText style={styles.phonePillText}>{sourceLabel}</AppText>
                  </TVFocusable>
                ) : null}
              </View>
            ) : tvMode ? (
              <TvTransportRow
                playButtonRef={playButtonRef}
                topControlsRef={topControlsRef}
                isPlaying={isPlaying}
                isLive={contentType === "live"}
                onTogglePlayback={handleTogglePlayback}
                onBackward={contentType === "live" ? zapPrevious : () => handleSeek(-10)}
                onForward={contentType === "live" ? zapNext : () => handleSeek(10)}
                onOpenTracks={handleOpenTracks}
                onCycleRatio={handleCycleRatio}
                ratioLabel={selectedRatio.label}
                sourceLabel={sourceLabel}
                sourcePillRef={sourcePillRef}
                onOpenSources={handleOpenSources}
                favorite={isCurrentChannelFavorite}
                onToggleFavorite={handleToggleChannelFavorite}
                protectedContent={isCurrentContentBlocked}
                onOpenParentalSettings={handleOpenParentalSettings}
                onOpenExternal={Platform.OS === "android" && !isCurrentContentBlocked ? handleOpenExternalPlayer : undefined}
                speedLabel={`${playbackRate}x`.replace(".", ",")}
                onOpenSpeed={handleOpenSpeed}
              />
            ) : null}
            onProgressLayout={handleProgressLayout}
            onProgressGrant={handleProgressGrant}
            onProgressMove={handleProgressMove}
            onProgressRelease={handleProgressRelease}
            progressBarRef={progressBarRef}
            canSkipIntro={canSkipIntro}
            onSkipIntro={handleSkipIntro}
            nextEpisode={nextEpisode}
            nextEpisodeCountdown={nextEpisodeCountdown}
            onNextEpisode={handleNextEpisode}
            onCancelNextEpisode={handleCancelNextEpisode}
            onSelectAudio={handleSelectAudio}
            onSelectSubtitle={handleSelectSubtitle}
            qualityOptions={qualitySources}
            currentQualityId={id}
            onSelectQuality={handleSelectQuality}
            onSelectSpeed={handleSelectSpeed}
            onSelectRatio={handleSelectRatio}
            onTimelineFocus={handleTimelineFocus}
            timelineRef={timelineRef}
          />
          {!tvMode && contentType === "live" && channelsOpen ? (
            <PhoneChannelsPanel
              channels={groupChannels}
              currentId={id}
              groupName={displayCategory(currentChannel?.categoryName ?? "") || "Canais"}
              onSelect={(channelId) => { handleSwitchChannel(channelId); showControlsWithTimer(); }}
              onScroll={showControlsWithTimer}
              topInset={Math.max(12, insets.top)}
              rightInset={Math.max(0, insets.right)}
            />
          ) : null}
        </Animated.View>

        <PlayerStatus
          loading={!playerError && player.status === "loading"}
          error={playerError}
          onRetry={handleRetry}
          cover={contentType !== "live" && currentTime <= 0 ? sourceThumbnail || backdrop : ""}
          coverTitle={title}
          coverSubtitle={sourceSubtitle}
        />
      </View>

      <Modal
        visible={panel !== null}
        transparent
        animationType="fade"
        supportedOrientations={["portrait", "landscape", "landscape-left", "landscape-right"]}
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={handleBackPress}
      >
        <View style={[styles.optionOverlay, {
          paddingTop: Math.max(68, insets.top + 54),
          paddingBottom: Math.max(16, insets.bottom + 8),
          paddingRight: Math.max(20, insets.right + 20),
          paddingLeft: Math.max(20, insets.left + 20),
        }]}>
          <Pressable accessibilityLabel="Fechar opções" focusable={false} style={StyleSheet.absoluteFill} onPress={handleBackPress} />
          {panel ? <ActivePanelSection
            panel={panel}
            selectedAudio={selectedAudio}
            selectedSubtitle={selectedSubtitle}
            audioTracks={audioTracks}
            subtitleTracks={subtitleTracks}
            playbackRate={playbackRate}
            selectedRatio={selectedRatio}
            onSelectAudio={handleSelectAudio}
            onSelectSubtitle={handleSelectSubtitle}
            onSelectSpeed={handleSelectSpeed}
            onSelectRatio={handleSelectRatio}
            qualityOptions={qualitySources}
            currentQualityId={id}
            onSelectQuality={handleSelectQuality}
          /> : null}
        </View>
      </Modal>

      {/* EPG Modal */}
      <Modal
        visible={uiLayer === "epg"}
        transparent
        animationType="slide"
        onRequestClose={handleCloseOverlay}
      >
        <EpgPanel
          channelName={title}
          programs={epg.programs}
          isLoading={epg.isLoading}
          error={epg.error}
          canPlayCatchup={(program) => buildCatchupUrl(currentChannel, activeServer, program) !== null}
          onPlayCatchup={handlePlayCatchup}
          onClose={handleCloseOverlay}
        />
      </Modal>

      <Modal
        visible={uiLayer === "exit-confirmation"}
        transparent
        animationType="fade"
        onRequestClose={handleCloseOverlay}
      >
        {/* Mesmo cartão das janelas do app (Sair da conta, excluir lista…). */}
        <View style={dialogStyles.backdrop}>
          <View accessibilityViewIsModal accessibilityRole="alert" style={dialogStyles.card}>
            <AppText style={dialogStyles.title}>Sair deste conteúdo?</AppText>
            <AppText style={dialogStyles.message}>Seu progresso será salvo automaticamente.</AppText>
            <View style={dialogStyles.actions}>
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel="Continuar assistindo"
                hasTVPreferredFocus
                onPress={handleCloseOverlay}
                focusStyle={dialogStyles.ghostFocused}
                style={({ pressed }) => [dialogStyles.button, dialogStyles.ghost, pressed && dialogStyles.pressed]}
              >
                <AppText style={[dialogStyles.buttonText, dialogStyles.cancelText]}>Continuar assistindo</AppText>
              </TVFocusable>
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel="Sair"
                onPress={handleConfirmExit}
                focusStyle={dialogStyles.ghostFocused}
                style={({ pressed }) => [dialogStyles.button, dialogStyles.ghost, pressed && dialogStyles.pressed]}
              >
                <AppText style={[dialogStyles.buttonText, dialogStyles.destructiveText]}>Sair</AppText>
              </TVFocusable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

// ─── Player Top Bar ──────────────────────────────────────────────────────────

function hhmm(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** "termina às 22:12": hora atual + o que falta (na velocidade escolhida). */
function endsAtLabel(currentTime: number, duration: number, rate: number): string | null {
  const remaining = Math.max(0, duration - currentTime) / Math.max(0.25, rate || 1);
  if (!Number.isFinite(remaining) || remaining <= 0) return null;
  return `termina às ${hhmm(new Date(Date.now() + remaining * 1000))}`;
}

function PlayerTopBar({
  topControlsRef,
  tvMode,
  endsAt,
  contentType,
  onBack,
  onTogglePip,
  onOpenTracks,
  onCycleRatio,
  favorite,
  onToggleFavorite,
  protectedContent,
  onOpenParentalSettings,
  ratioLabel,
}: {
  topControlsRef: Ref<TVFocusableHandle>;
  tvMode: boolean;
  endsAt: string | null;
  contentType: ContentType;
  onBack: () => void;
  onTogglePip: () => void;
  onOpenTracks: () => void;
  onCycleRatio: () => void;
  favorite: boolean;
  onToggleFavorite: () => void;
  protectedContent: boolean;
  onOpenParentalSettings: () => void;
  ratioLabel: string;
}) {
  // TV: no topo só o Voltar e o relógio; as ações ficam na faixa de baixo
  // (TvTransportRow), como no Roku, na LG e no MSX.
  if (tvMode) {
    return (
      <View pointerEvents="box-none" style={styles.topBar}>
        <PlayerTopAction icon="back" label="Voltar" onPress={onBack} />
        <View style={styles.topSpacer} />
        <View style={styles.tvClockBlock}>
          <AppText style={styles.tvClockText}>{hhmm(new Date())}</AppText>
        </View>
      </View>
    );
  }
  return (
    <View pointerEvents="box-none" style={styles.topBar}>
      <PlayerTopAction icon="back" label="Voltar" onPress={onBack} />
      <View style={styles.topSpacer} />
      <View style={styles.topActions}>
        <PlayerTopAction ref={topControlsRef} icon="tracks" label="Faixas de áudio e legendas" onPress={onOpenTracks} />
        <PlayerTopAction
          icon="pip"
          label="Picture-in-Picture"
          onPress={onTogglePip}
        />
        {contentType === "live" ? (
          <PlayerTopAction
            icon="heart"
            filled={favorite}
            label={favorite ? "Remover dos favoritos" : "Adicionar aos favoritos"}
            onPress={onToggleFavorite}
            active={favorite}
          />
        ) : null}
        <PlayerTopAction
          icon={protectedContent ? "lock" : "unlock"}
          label={protectedContent ? "Conteúdo protegido: abrir controle parental" : "Abrir controle parental"}
          onPress={onOpenParentalSettings}
          active={protectedContent}
        />
        {/* Proporção como texto (Automático, 16:9, Zoom…), como era na TV. */}
        <TVFocusable accessibilityRole="button" accessibilityLabel={`Proporção de tela: ${ratioLabel}. Alterar`} onPress={onCycleRatio} hitSlop={8} style={({ pressed }) => [styles.ratioChip, pressed && { opacity: 0.7 }]}>
          <AppText numberOfLines={1} style={styles.ratioChipText}>{ratioLabel}</AppText>
          <Ionicons name="chevron-down" size={12} color={Colors.white} />
        </TVFocusable>
      </View>
    </View>
  );
}

type PlayerTopActionProps = {
  icon: AppIconName;
  filled?: boolean;
  label: string;
  onPress: () => void;
  active?: boolean;
};

const PlayerTopAction = forwardRef<TVFocusableHandle, PlayerTopActionProps>(function PlayerTopAction({ icon, label, onPress, active = false, filled = false }, ref) {
  return (
    <TVFocusable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      focusStyle={styles.playerTopActionFocused}
      style={({ pressed }) => [styles.playerTopAction, pressed && styles.playerTopActionPressed]}
    >
      <AppIcon name={icon} size={24} color={active ? Colors.blueBright : Colors.white} filled={filled} />
    </TVFocusable>
  );
});

/** Lista lateral de canais do grupo (celular/tablet), dentro dos controles. */
function PhoneChannelsPanel({
  channels,
  currentId,
  groupName,
  onSelect,
  onScroll,
  topInset,
  rightInset,
}: {
  channels: { id: string; name: string; number: string; logo: string; currentEpg: { title: string }; groupName?: string; sourceIds?: string[] }[];
  currentId: string;
  groupName: string;
  onSelect: (channelId: string) => void;
  onScroll: () => void;
  topInset: number;
  rightInset: number;
}) {
  const initialIndex = Math.max(0, channels.findIndex((channel) => channel.id === currentId));
  return (
    <View style={[styles.phoneChannels, { paddingTop: topInset, paddingRight: 10 + rightInset }]}>
      <View style={styles.phoneChannelsHeader}>
        <AppText numberOfLines={1} style={styles.phoneChannelsTitle}>{groupName}</AppText>
        <AppText style={styles.phoneChannelsCount}>{channels.length} canais</AppText>
      </View>
      <FlatList
        data={channels}
        keyExtractor={(item) => item.id}
        initialScrollIndex={initialIndex > 3 ? initialIndex - 2 : 0}
        getItemLayout={(_, index) => ({ length: 54, offset: 54 * index, index })}
        onScrollBeginDrag={onScroll}
        initialNumToRender={12}
        windowSize={5}
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => {
          const current = item.id === currentId || Boolean(item.sourceIds?.includes(currentId));
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Assistir ${item.name}`}
              accessibilityState={{ selected: current }}
              onPress={() => onSelect(item.id)}
              style={({ pressed }) => [styles.phoneChannelRow, current && styles.phoneChannelRowCurrent, pressed && styles.pressed]}
            >
              <AppText style={styles.phoneChannelNumber}>{item.number}</AppText>
              <ChannelLogo image={item.logo} name={item.name} size={30} />
              <View style={styles.phoneChannelCopy}>
                <AppText numberOfLines={1} style={styles.phoneChannelName}>{item.groupName ?? item.name}</AppText>
                <AppText numberOfLines={1} style={styles.phoneChannelProgram}>{item.currentEpg?.title || "Programação não informada"}</AppText>
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

/**
 * Faixa de controles da TV, sob a barra de tempo: reproduzir/pausar, voltar
 * e avançar (ou trocar de canal) à esquerda; áudio e legendas, tela e as
 * demais ações à direita. Nada no centro da imagem. Foco: pílula clara.
 */
function TvTransportRow({
  playButtonRef,
  topControlsRef,
  isPlaying,
  isLive,
  onTogglePlayback,
  onBackward,
  onForward,
  onOpenTracks,
  onCycleRatio,
  ratioLabel,
  sourceLabel,
  sourcePillRef,
  onOpenSources,
  favorite,
  onToggleFavorite,
  protectedContent,
  onOpenParentalSettings,
  onOpenExternal,
  speedLabel,
  onOpenSpeed,
}: {
  playButtonRef: Ref<TVFocusableHandle>;
  topControlsRef: Ref<TVFocusableHandle>;
  isPlaying: boolean;
  isLive: boolean;
  onTogglePlayback: () => void;
  onBackward: () => void;
  onForward: () => void;
  onOpenTracks: () => void;
  onCycleRatio: () => void;
  ratioLabel: string;
  sourceLabel: string | null;
  sourcePillRef: Ref<TVFocusableHandle>;
  onOpenSources: () => void;
  favorite: boolean;
  onToggleFavorite: () => void;
  protectedContent: boolean;
  onOpenParentalSettings: () => void;
  onOpenExternal?: () => void;
  speedLabel: string;
  onOpenSpeed: () => void;
}) {
  return (
    <View style={styles.tvTransport}>
      {isLive ? (
        // Ao vivo (redesign autoral): sem pausa nem avanço; a troca de canal é
        // pelas setas ▲▼ do controle (com o OSD escondido) ou CH+/CH−.
        <View style={styles.tvZapHint} accessibilityLabel="Use para cima ou para baixo para trocar de canal">
          <View style={styles.tvZapKeys}><AppText style={styles.tvZapKeyText}>{"▲\n▼"}</AppText></View>
          <AppText style={styles.tvZapText}>Trocar de canal</AppText>
        </View>
      ) : (
        <>
          <TvPill
            ref={playButtonRef}
            round
            preferred
            icon={isPlaying ? "pause" : "play"}
            accessibilityLabel={isPlaying ? "Pausar" : "Reproduzir"}
            onPress={onTogglePlayback}
          />
          <TvPill round icon="refresh" flip accessibilityLabel="Voltar 10 segundos" onPress={onBackward} />
          <TvPill round icon="refresh" accessibilityLabel="Avançar 10 segundos" onPress={onForward} />
        </>
      )}
      <View style={styles.topSpacer} />
      <TvPill ref={isLive ? playButtonRef : topControlsRef} preferred={isLive} appIcon="tracks" label="Áudio e legendas" accessibilityLabel="Faixas de áudio e legendas" onPress={onOpenTracks} />
      {!isLive ? (
        <TvPill appIcon="speed" label={speedLabel} accessibilityLabel={`Velocidade: ${speedLabel}`} onPress={onOpenSpeed} />
      ) : null}
      {isLive ? (
        <TvPill ref={sourcePillRef} appIcon="live" label="Qualidade" accessibilityLabel={`Selecionar qualidade do canal${sourceLabel ? `: ${sourceLabel}` : ""}`} onPress={onOpenSources} />
      ) : null}
      {isLive ? (
        <TvPill
          appIcon="heart"
          filled={favorite}
          active={favorite}
          accessibilityLabel={favorite ? "Remover dos favoritos" : "Adicionar aos favoritos"}
          onPress={onToggleFavorite}
        />
      ) : null}
      <TvPill
        appIcon={protectedContent ? "lock" : "unlock"}
        active={protectedContent}
        accessibilityLabel={protectedContent ? "Conteúdo protegido: abrir controle parental" : "Abrir controle parental"}
        onPress={onOpenParentalSettings}
      />
    </View>
  );
}

type TvPillProps = {
  icon?: keyof typeof Ionicons.glyphMap;
  /** Ícone do redesign (o mesmo do canvas e das outras plataformas). */
  appIcon?: AppIconName;
  filled?: boolean;
  label?: string;
  accessibilityLabel: string;
  onPress: () => void;
  active?: boolean;
  round?: boolean;
  preferred?: boolean;
  /** Espelha o ícone (voltar 10 s com a mesma seta do avançar). */
  flip?: boolean;
};

const TvPill = forwardRef<TVFocusableHandle, TvPillProps>(function TvPill({ icon, appIcon, filled = false, label, accessibilityLabel, onPress, active = false, round = false, preferred = false, flip = false }, ref) {
  const [focused, setFocused] = useState(false);
  // Canvas: botões translúcidos com texto claro; foco = fundo leve + contorno claro.
  const color = active ? Colors.blueBright : Colors.white;
  return (
    <TVFocusable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hasTVPreferredFocus={preferred}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      focusStyle={round ? styles.tvPillRoundFocused : styles.tvPillFocused}
      style={[styles.tvPill, round && styles.tvPillRound, !label && !round && styles.tvPillIconOnly]}
    >
      {icon ? <Ionicons name={icon} size={round ? 17 : 13} color={color} style={flip ? styles.tvIconFlip : undefined} /> : null}
      {appIcon ? <AppIcon name={appIcon} size={13} color={color} filled={filled} /> : null}
      {label ? <AppText numberOfLines={1} style={[styles.tvPillText, { color }]}>{label}</AppText> : null}
    </TVFocusable>
  );
});

/** The reference transport cluster stays centered over the video, independent
 * from the program details and progress rail at the bottom. */
function PlayerCenterControls({
  playButtonRef,
  isPlaying,
  isLive,
  onTogglePlayback,
  onBackward,
  onForward,
}: {
  playButtonRef: Ref<TVFocusableHandle>;
  isPlaying: boolean;
  isLive: boolean;
  onTogglePlayback: () => void;
  onBackward: () => void;
  onForward: () => void;
}) {
  return (
    <View pointerEvents="box-none" style={styles.centerControls}>
      <TVFocusable
        accessibilityRole="button"
        accessibilityLabel={isLive ? "Canal anterior" : "Retroceder 10 segundos"}
        onPress={onBackward}
        focusStyle={styles.centerControlFocused}
        style={styles.centerTransportButton}
      >
        <Ionicons name="play-skip-back" size={34} color={Colors.white} />
      </TVFocusable>
      <TVFocusable
        ref={playButtonRef}
        accessibilityRole="button"
        accessibilityLabel={isPlaying ? "Pausar" : "Reproduzir"}
        onPress={onTogglePlayback}
        hasTVPreferredFocus
        focusStyle={styles.centerControlFocused}
        style={styles.centerPlayButton}
      >
        <Ionicons name={isPlaying ? "pause" : "play"} size={42} color={Colors.white} />
      </TVFocusable>
      <TVFocusable
        accessibilityRole="button"
        accessibilityLabel={isLive ? "Próximo canal" : "Avançar 10 segundos"}
        onPress={onForward}
        focusStyle={styles.centerControlFocused}
        style={styles.centerTransportButton}
      >
        <Ionicons name="play-skip-forward" size={34} color={Colors.white} />
      </TVFocusable>
    </View>
  );
}

/** Compact touch controls that sit above the bottom OSD instead of inside it. */
function SideAdjustments({
  volume,
  brightness,
  onVolumeChange,
  onBrightnessChange,
  onInteraction,
  safeLeft,
  safeRight,
  hideRight = false,
}: {
  volume: number;
  brightness: number;
  onVolumeChange: (value: number) => void;
  onBrightnessChange: (value: number) => void;
  onInteraction: () => void;
  safeLeft: number;
  safeRight: number;
  /** Com a lista de canais aberta, o volume sai da frente dela. */
  hideRight?: boolean;
}) {
  return (
    <>
      <VerticalAdjustment
        side="left"
        icon="sunny-outline"
        value={brightness}
        accessibilityLabel="Ajustar brilho visual"
        onChange={onBrightnessChange}
        onInteraction={onInteraction}
        edgeInset={safeLeft}
      />
      {hideRight ? null : (
      <VerticalAdjustment
        side="right"
        icon={volume === 0 ? "volume-mute-outline" : "volume-high-outline"}
        value={volume}
        accessibilityLabel="Ajustar volume"
        onChange={onVolumeChange}
        onInteraction={onInteraction}
        edgeInset={safeRight}
      />
      )}
    </>
  );
}

function VerticalAdjustment({
  side,
  icon,
  value,
  accessibilityLabel,
  onChange,
  onInteraction,
  edgeInset,
}: {
  side: "left" | "right";
  icon: keyof typeof Ionicons.glyphMap;
  value: number;
  accessibilityLabel: string;
  onChange: (value: number) => void;
  onInteraction: () => void;
  edgeInset: number;
}) {
  const heightRef = useRef(1);
  const update = useCallback((y: number) => {
    onChange(1 - Math.max(0, Math.min(1, y / heightRef.current)));
    onInteraction();
  }, [onChange, onInteraction]);
  return (
    <View
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
      onLayout={(event) => { heightRef.current = Math.max(1, event.nativeEvent.layout.height); }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(event) => update(event.nativeEvent.locationY)}
      onResponderMove={(event) => update(event.nativeEvent.locationY)}
      style={[
        styles.sideAdjustment,
        side === "left"
          ? [styles.sideAdjustmentLeft, { left: Math.max(18, edgeInset + 18) }]
          : [styles.sideAdjustmentRight, { right: Math.max(50, edgeInset + 18) }],
      ]}
    >
      <Ionicons name={icon} size={25} color={Colors.white} />
      <View style={styles.adjustmentTrack}>
        <View style={[styles.adjustmentFill, { height: `${Math.round(value * 100)}%` }]} />
        <View style={[styles.adjustmentKnob, { bottom: `${Math.round(value * 100)}%` }]} />
      </View>
    </View>
  );
}

// ─── Player Status ─────────────────────────────────────────────────────────

/** Linha fina indeterminada (só transform, no thread nativo). */
function OpeningLine() {
  const shift = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(shift, { toValue: 1, duration: 1_100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [shift]);
  return (
    <View style={styles.openingTrack}>
      <Animated.View
        style={[styles.openingBar, { transform: [{ translateX: shift.interpolate({ inputRange: [0, 1], outputRange: [-240, 960] }) }] }]}
      />
    </View>
  );
}

function PlayerStatus({
  loading,
  error,
  onRetry,
  cover,
  coverTitle,
  coverSubtitle,
}: {
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  /** TV, antes do primeiro quadro: a capa já baixada na tela anterior. */
  cover: string;
  coverTitle: string;
  coverSubtitle: string;
}) {
  // Na TV, ao abrir um filme ou episódio, a capa (já em cache da tela
  // anterior) aparece na hora no lugar do círculo girando.
  if (loading && cover && !error) {
    return (
      <View pointerEvents="none" style={styles.openingCover}>
        <Image source={{ uri: sizedImage(cover, "backdrop") }} contentFit="cover" transition={0} style={StyleSheet.absoluteFill} />
        <View style={styles.openingVeil} />
        <View style={styles.openingCopy}>
          <AppText style={styles.openingEyebrow}>Abrindo</AppText>
          <AppText numberOfLines={2} style={styles.openingTitle}>{coverTitle}</AppText>
          {coverSubtitle ? <AppText numberOfLines={1} style={styles.openingSubtitle}>{coverSubtitle}</AppText> : null}
        </View>
        <OpeningLine />
      </View>
    );
  }
  return (
    <>
      {loading ? (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color={Colors.white} />
          <AppText style={styles.loadingText}>Preparando reprodução...</AppText>
        </View>
      ) : null}
      {error ? (
        <View style={styles.playerError}>
          <Ionicons name="warning-outline" size={17} color={Colors.amber} />
          <AppText style={styles.playerErrorText}>{error}</AppText>
          <TVFocusable
            accessibilityRole="button"
            onPress={onRetry}
            style={styles.retryButton}
          >
            <AppText style={styles.playerRetry}>Tentar</AppText>
          </TVFocusable>
        </View>
      ) : null}
    </>
  );
}

// ─── Player Bottom Panel ──────────────────────────────────────────────────────

function PlayerBottomPanel({
  title,
  subtitle,
  artwork,
  contentType,
  isPlaying,
  panel,
  currentTime,
  duration,
  progressPct,
  selectedAudio,
  selectedSubtitle,
  audioTracks,
  subtitleTracks,
  playbackRate,
  selectedRatio,
  currentEpg,
  nextEpg,
  liveMeta,
  endsAt,
  tvControls,
  onProgressLayout,
  onProgressGrant,
  onProgressMove,
  onProgressRelease,
  progressBarRef,
  canSkipIntro,
  onSkipIntro,
  nextEpisode,
  nextEpisodeCountdown,
  onNextEpisode,
  onCancelNextEpisode,
  onSelectAudio,
  onSelectSubtitle,
  onSelectSpeed,
  onSelectRatio,
  qualityOptions,
  currentQualityId,
  onSelectQuality,
  onTimelineFocus,
  timelineRef,
}: {
  title: string;
  subtitle: string;
  artwork: string;
  contentType: ContentType;
  isPlaying: boolean;
  panel: Panel;
  currentTime: number;
  duration: number;
  progressPct: number;
  selectedAudio: AudioTrack | null;
  selectedSubtitle: SubtitleTrack | null;
  audioTracks: AudioTrack[];
  subtitleTracks: SubtitleTrack[];
  playbackRate: number;
  selectedRatio: RatioOption;
  currentEpg: EpgProgram | null;
  nextEpg: EpgProgram | null;
  /** Número e grupo do canal ("102 · Esportes"). */
  liveMeta: string;
  qualityOptions: { id: string; label: string }[];
  currentQualityId: string;
  onSelectQuality: (id: string) => void;
  /** "termina às 22:12" (filmes e episódios). */
  endsAt: string | null;
  /** Faixa de controles sob a barra de tempo (TV) ou ações do ao vivo (celular). */
  tvControls: ReactNode;
  onProgressLayout: (e: LayoutChangeEvent) => void;
  onProgressGrant: (e: GestureResponderEvent) => void;
  onProgressMove: (e: GestureResponderEvent) => void;
  onProgressRelease: () => void;
  progressBarRef: Ref<View>;
  canSkipIntro: boolean;
  onSkipIntro: () => void;
  nextEpisode?: SeriesEpisodeNavigation;
  nextEpisodeCountdown: number | null;
  onNextEpisode: () => void;
  onCancelNextEpisode: () => void;
  onSelectAudio: (option: AudioTrack) => void;
  onSelectSubtitle: (option: SubtitleTrack | null) => void;
  onSelectSpeed: (value: number) => void;
  onSelectRatio: (option: RatioOption) => void;
  onTimelineFocus: (focused: boolean) => void;
  timelineRef: React.RefObject<TVFocusableHandle | null>;
}) {
  const isLive = contentType === "live";
  // TV: a barra de tempo recebe foco (◀/▶ voltam e avançam). Ela aponta
  // ◀/▶ para si mesma, para o foco não sair dela ao procurar vizinhos.
  const timelineFocusRef = timelineRef;
  const [timelineHandle, setTimelineHandle] = useState<number | undefined>(undefined);
  const [timelineFocused, setTimelineFocused] = useState(false);
  const seekableOnTv = useTVMode() && !isLive;
  useEffect(() => {
    if (seekableOnTv) setTimelineHandle(timelineFocusRef.current?.getNodeHandle() ?? undefined);
  }, [seekableOnTv]);
  const liveProgressPct = Math.max(2, Math.min(100, currentEpg?.progress ?? 2));

  const leftLabel = isLive
    ? currentTime > 0
      ? new Date().toLocaleTimeString(appLocale(), {
          hour: "2-digit",
          minute: "2-digit",
        })
      : "AO VIVO"
    : formatTime(currentTime);

  const rightLabel = isLive ? "AO VIVO" : formatRemaining(currentTime, duration);

  // TV (canvas PlayerFilmeTV / PlayerAoVivoTV): sem logo; "● Ao vivo  101 · Grupo",
  // título, programa atual e "A seguir" à direita; tempos embaixo da barra.
  const tvLiveLeft = isLive ? Math.max(0, Math.ceil(((currentEpg?.endTimestamp ?? 0) - Date.now()) / 60_000)) : 0;
  const tvTimes = Platform.isTV
    ? isLive
      ? { left: currentEpg?.start ?? "", center: currentEpg?.endTimestamp ? `${tvLiveLeft} min restantes` : currentEpg?.title ? "" : "Transmissão ao vivo", right: currentEpg?.end ?? "" }
      : { left: shortTime(currentTime), center: "", right: [endsAt ? endsAt.replace(/^termina/, "Termina") : "", duration > 0 ? `−${shortTime(Math.max(0, duration - currentTime))}` : ""].filter(Boolean).join(" · ") }
    : null;

  return (
    <View style={[styles.bottomPanel, Platform.isTV && styles.tvBottomPanel]}>
      {Platform.isTV ? (
        <View style={styles.tvSummary}>
          {isLive ? (
            <View style={styles.tvSummaryMetaRow}>
              <View style={styles.tvLiveDot} />
              <AppText style={styles.tvLiveWord}>Ao vivo</AppText>
              {liveMeta ? <AppText numberOfLines={1} style={styles.tvSummaryMeta}>{liveMeta}</AppText> : null}
            </View>
          ) : (
            <AppText numberOfLines={1} style={styles.tvSummaryMeta}>
              {[contentType === "episode" ? "Episódio" : "Filme", subtitle].filter(Boolean).join(" · ")}
            </AppText>
          )}
          <AppText numberOfLines={1} style={styles.tvSummaryTitle}>{title}</AppText>
          {isLive && (currentEpg?.title || nextEpg?.title) ? (
            <View style={styles.tvNowRow}>
              <AppText numberOfLines={1} style={styles.tvNowTitle}>{currentEpg?.title ?? ""}</AppText>
              {nextEpg?.title ? (
                <AppText numberOfLines={1} style={styles.tvNextText}>
                  {`A seguir · ${nextEpg.start ? `${nextEpg.start} ` : ""}`}<AppText style={styles.tvNextTitle}>{nextEpg.title}</AppText>
                </AppText>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : (
      <View style={styles.mediaSummary}>
        <ChannelLogo image={artwork} name={title} size={Platform.isTV ? 52 : 38} />
        <View style={styles.mediaSummaryCopy}>
          <AppText numberOfLines={1} style={[styles.mediaSummaryMeta, tvControls ? styles.tvSummaryEyebrow : null]}>
            {isLive ? (liveMeta || "AO VIVO") : contentType === "episode" ? "SÉRIE" : "FILME"}
            {!isLive && subtitle ? ` · ${subtitle}` : ""}
          </AppText>
          <AppText numberOfLines={1} style={[styles.mediaSummaryTitle, !Platform.isTV && styles.phoneSummaryTitle]}>{title}</AppText>
          {isLive ? (
            <>
              <View style={styles.tvEpgRow}>
                <AppText style={styles.tvEpgLabel}>AGORA</AppText>
                <AppText numberOfLines={1} style={styles.tvEpgTitle}>{currentEpg?.title ?? "Programação não informada"}</AppText>
                {currentEpg?.start ? <AppText style={styles.tvEpgTime}>{currentEpg.start}{currentEpg.end ? ` – ${currentEpg.end}` : ""}</AppText> : null}
              </View>
              {nextEpg?.title ? (
                <View style={styles.tvEpgRow}>
                  <AppText style={[styles.tvEpgLabel, styles.tvEpgLabelNext]}>A SEGUIR</AppText>
                  <AppText numberOfLines={1} style={[styles.tvEpgTitle, styles.tvEpgTitleNext]}>{nextEpg.title}</AppText>
                  {nextEpg.start ? <AppText style={styles.tvEpgTime}>{nextEpg.start}</AppText> : null}
                </View>
              ) : null}
            </>
          ) : (
            <AppText numberOfLines={1} style={styles.mediaSummaryProgram}>
              {isLive ? currentEpg?.title ?? "Programação não informada" : `${isPlaying ? "Reproduzindo" : "Pausado"}${endsAt ? `  ·  ${endsAt}` : ""}`}
            </AppText>
          )}
        </View>
        {isLive ? (
          <View style={styles.liveBadge}>
            <View style={styles.liveBadgeDot} />
            <AppText style={styles.liveBadgeText}>AO VIVO</AppText>
          </View>
        ) : null}
      </View>
      )}
      {contentType === "episode" && (canSkipIntro || nextEpisode) ? (
        <View style={styles.episodeActions}>
          {canSkipIntro ? (
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Pular abertura"
              onPress={onSkipIntro}
              focusStyle={styles.whiteActionFocused}
              style={styles.episodeActionPrimary}
            >
              <Ionicons name="play-skip-forward-outline" size={16} color={Colors.black} />
              <AppText style={styles.episodeActionPrimaryText}>Pular abertura</AppText>
            </TVFocusable>
          ) : null}
          {nextEpisode ? (
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel={nextEpisodeCountdown
                ? `Próximo episódio em ${nextEpisodeCountdown} segundos: ${nextEpisode.title}`
                : `Próximo episódio: ${nextEpisode.title}`}
              onPress={onNextEpisode}
              focusStyle={styles.whiteActionFocused}
              style={styles.episodeActionPrimary}
            >
              <AppText numberOfLines={1} style={styles.episodeActionPrimaryText}>
                {nextEpisodeCountdown ? `Próximo em ${nextEpisodeCountdown}s` : "Próximo episódio"}
              </AppText>
              <Ionicons name="play-skip-forward-outline" size={16} color={Colors.black} />
            </TVFocusable>
          ) : null}
          {nextEpisodeCountdown ? (
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Cancelar avanço automático"
              onPress={onCancelNextEpisode}
              focusStyle={styles.whiteActionFocused}
              style={styles.episodeActionPrimary}
            >
              <Ionicons name="close-outline" size={16} color={Colors.black} />
              <AppText style={styles.episodeActionPrimaryText}>Cancelar</AppText>
            </TVFocusable>
          ) : null}
        </View>
      ) : null}
      {/* Progress / Timeline */}
      <View style={styles.timelineRow}>
        {tvTimes ? null : <AppText style={styles.timeText}>{leftLabel}</AppText>}
        <TVFocusable
          ref={timelineFocusRef}
          focusable={seekableOnTv}
          disabled={!seekableOnTv}
          accessibilityRole="adjustable"
          accessibilityLabel="Barra de tempo: use esquerda e direita para voltar ou avançar"
          nextFocusLeft={timelineHandle}
          nextFocusRight={timelineHandle}
          onFocus={() => { setTimelineFocused(true); onTimelineFocus(true); }}
          onBlur={() => { setTimelineFocused(false); onTimelineFocus(false); }}
          focusStyle={styles.timelineFocusRing}
          style={styles.timelineFocusArea}
        >
        <View
          ref={progressBarRef}
          onLayout={onProgressLayout}
          onStartShouldSetResponder={() => !isLive}
          onMoveShouldSetResponder={() => !isLive}
          onResponderGrant={onProgressGrant}
          onResponderMove={onProgressMove}
          onResponderRelease={onProgressRelease}
          onResponderTerminationRequest={() => true}
          style={[styles.timeline, styles.timelineInner, isLive && styles.timelineLive, tvTimes && styles.tvTimeline]}
        >
          <View
            style={[
              styles.timelineFill,
              isLive
                ? [styles.timelineFillLive, { width: `${liveProgressPct}%` }]
                : { width: `${Math.round(progressPct * 100)}%` },
            ]}
          />
          {!isLive ? (
            <View
              style={[
                styles.timelineKnob,
                tvTimes && styles.tvTimelineKnob,
                { left: `${Math.round(Math.max(0, progressPct * 100 - 1))}%` },
              ]}
            />
          ) : null}
        </View>
        </TVFocusable>
        {tvTimes ? null : <AppText style={styles.timeText}>{rightLabel}</AppText>}
      </View>
      {tvTimes ? (
        <View style={styles.tvTimesRow}>
          <AppText style={[styles.tvTimeText, !isLive && styles.tvTimeTextStrong]}>{tvTimes.left}</AppText>
          {tvTimes.center ? <AppText style={styles.tvTimeText}>{tvTimes.center}</AppText> : null}
          <AppText style={styles.tvTimeText}>{tvTimes.right}</AppText>
        </View>
      ) : null}
      {timelineFocused ? (
        <AppText style={styles.timelineHint}>◀ voltar   ▶ avançar   (segure apertando para ir mais rápido)</AppText>
      ) : null}
      {tvControls}


    </View>
  );
}

type ActivePanelSectionProps = {
  panel: ActivePanel;
  selectedAudio: AudioTrack | null;
  selectedSubtitle: SubtitleTrack | null;
  audioTracks: AudioTrack[];
  subtitleTracks: SubtitleTrack[];
  playbackRate: number;
  selectedRatio: RatioOption;
  onSelectAudio: (o: AudioTrack) => void;
  onSelectSubtitle: (o: SubtitleTrack | null) => void;
  onSelectSpeed: (v: number) => void;
  onSelectRatio: (o: RatioOption) => void;
  qualityOptions: { id: string; label: string }[];
  currentQualityId: string;
  onSelectQuality: (id: string) => void;
};

function trackKey(track: AudioTrack | SubtitleTrack): string {
  return track.id ?? `${track.language}:${track.label}:${track.name ?? ""}`;
}

function trackLabel(track: AudioTrack | SubtitleTrack): string {
  const name = track.name?.trim() || track.label?.trim();
  const language = track.language?.trim();
  if (name && language && name.toLocaleLowerCase() !== language.toLocaleLowerCase()) {
    return `${name} (${language})`;
  }
  return name || language || "Faixa padrão";
}

function ActivePanelSection(props: ActivePanelSectionProps) {
  const { panel, selectedAudio, selectedSubtitle, audioTracks, subtitleTracks, playbackRate, selectedRatio,
    onSelectAudio, onSelectSubtitle, onSelectSpeed, onSelectRatio, qualityOptions, currentQualityId, onSelectQuality } = props;

  if (panel === "quality") {
    return (
      <OptionPanel title="Qualidade">
        {qualityOptions.length <= 1 ? (
          <AppText style={styles.optionValueText}>Este canal possui apenas uma fonte disponível na lista.</AppText>
        ) : null}
        {qualityOptions.map((opt) => (
          <OptionChip key={opt.id} label={opt.label} selected={opt.id === currentQualityId} preferred={opt.id === currentQualityId} onSelect={() => onSelectQuality(opt.id)} />
        ))}
      </OptionPanel>
    );
  }

  if (panel === "audio") {
    return (
      <OptionPanel title="Faixa de Áudio">
        {audioTracks.map((track) => (
          <OptionChip key={trackKey(track)} label={trackLabel(track)} selected={selectedAudio ? trackKey(track) === trackKey(selectedAudio) : track.isDefault === true} onSelect={() => onSelectAudio(track)} />
        ))}
      </OptionPanel>
    );
  }
  if (panel === "subtitles") {
    return (
      <OptionPanel title="Legendas">
        <OptionChip label="Desativadas" selected={selectedSubtitle === null} onSelect={() => onSelectSubtitle(null)} />
        {subtitleTracks.map((track) => (
          <OptionChip key={trackKey(track)} label={trackLabel(track)} selected={selectedSubtitle ? trackKey(track) === trackKey(selectedSubtitle) : false} onSelect={() => onSelectSubtitle(track)} />
        ))}
      </OptionPanel>
    );
  }
  if (panel === "speed") {
    return (
      <OptionPanel title="Velocidade de Reprodução">
        {SPEED_OPTIONS.map((opt) => (
          <OptionChip key={opt.label} label={opt.label} selected={opt.value === playbackRate} onSelect={() => onSelectSpeed(opt.value)} />
        ))}
      </OptionPanel>
    );
  }
  if (panel === "ratio") {
    return (
      <OptionPanel title="Proporção de Tela">
        {RATIO_OPTIONS.map((opt) => (
          <OptionChip key={opt.label} label={opt.label} selected={opt.label === selectedRatio.label} onSelect={() => onSelectRatio(opt)} />
        ))}
      </OptionPanel>
    );
  }
  return null;
}

function PlayerOptionButton({
  icon,
  label,
  panel,
  active,
  onPanelChange,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  panel: ActivePanel;
  active: boolean;
  onPanelChange: (panel: Panel) => void;
}) {
  const handlePress = useCallback(() => {
    onPanelChange(panel);
  }, [onPanelChange, panel]);

  return (
    <TVFocusable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.optionButton,
        active && styles.optionButtonActive,
        pressed && styles.pressed,
      ]}
    >
      <Ionicons
        name={icon}
        size={18}
        color={active ? Colors.blueBright : Colors.text}
      />
      <AppText style={[styles.optionLabel, active && styles.optionLabelActive]}>
        {label}
      </AppText>
    </TVFocusable>
  );
}

function OptionPanel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View accessibilityViewIsModal style={styles.optionMenu}>
      <AppText style={styles.optionMenuTitle}>{title}</AppText>
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={{ flexGrow: 0, flexShrink: 1 }}
        contentContainerStyle={styles.optionValues}
      >
        {children}
      </ScrollView>
    </View>
  );
}

function OptionChip({
  label,
  selected,
  preferred = false,
  onSelect,
}: {
  label: string;
  selected: boolean;
  /** Na TV, o foco entra direto nesta opção quando o painel abre. */
  preferred?: boolean;
  onSelect: () => void;
}) {
  const handlePress = useCallback(() => {
    onSelect();
  }, [onSelect]);

  return (
    <TVFocusable
      accessibilityRole="button"
      hasTVPreferredFocus={preferred || selected}
      accessibilityState={{ selected }}
      focusStyle={styles.optionValueFocused}
      onPress={handlePress}
      style={[styles.optionValue, selected && styles.optionValueSelected]}
    >
      <AppText
        style={[
          styles.optionValueText,
          selected && styles.optionValueTextSelected,
        ]}
      >
        {label}
      </AppText>
      {selected ? (
        <Ionicons name="checkmark" size={18} color="#53D6A0" />
      ) : null}
    </TVFocusable>
  );
}

// ─── EPG Panel ────────────────────────────────────────────────────────────────

function EpgPanel({
  channelName,
  programs,
  isLoading,
  error,
  canPlayCatchup,
  onPlayCatchup,
  onClose,
}: {
  channelName: string;
  programs: EpgProgram[];
  isLoading: boolean;
  error: string | null;
  canPlayCatchup: (program: EpgProgram) => boolean;
  onPlayCatchup: (program: EpgProgram) => void;
  onClose: () => void;
}) {
  const now = new Date();
  const currentHour = now.getHours();
  const currentMin = now.getMinutes();

  return (
    <View style={styles.modalBackdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <GlassCard style={styles.epgSheet} intensity={34}>
        {/* Header */}
        <View style={styles.epgHeader}>
          <View style={styles.epgHeaderLeft}>
            <View style={styles.epgLiveDot} />
            <AppText style={styles.epgKicker}>GUIA DE PROGRAMAÇÃO</AppText>
          </View>
          <AppText style={styles.epgChannelName} numberOfLines={1}>
            {channelName}
          </AppText>
          <TVFocusable onPress={onClose} style={styles.epgCloseBtn} accessibilityLabel="Fechar guia">
            <Ionicons name="close" size={20} color={Colors.text} />
          </TVFocusable>
        </View>

        {/* Live time indicator */}
        <View style={styles.epgTimeRow}>
          <Ionicons name="time-outline" size={18} color="#53D6A0" />
          <AppText style={styles.epgCurrentTime}>
            {String(currentHour).padStart(2, "0")}:
            {String(currentMin).padStart(2, "0")} — Horário atual
          </AppText>
        </View>

        {/* Program list */}
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.epgList}
        >
          {isLoading && programs.length === 0 ? (
            <View style={styles.epgState}>
              <ActivityIndicator color={Colors.blueBright} />
              <AppText style={styles.epgStateText}>Buscando programação real...</AppText>
            </View>
          ) : null}
          {!isLoading && programs.length === 0 ? (
            <View style={styles.epgState}>
              <Ionicons name="calendar-outline" size={24} color={Colors.subtle} />
              <AppText style={styles.epgStateText}>{error ?? "Este canal não forneceu dados de EPG."}</AppText>
            </View>
          ) : null}
          {programs.map((entry) => (
            <EpgProgramRow
              key={`${entry.startTimestamp ?? entry.start}-${entry.title}`}
              entry={entry}
              canPlayCatchup={canPlayCatchup(entry)}
              onPlayCatchup={onPlayCatchup}
            />
          ))}
        </ScrollView>
      </GlassCard>
    </View>
  );
}

function EpgProgramRow({ entry, canPlayCatchup, onPlayCatchup }: { entry: EpgProgram; canPlayCatchup: boolean; onPlayCatchup: (program: EpgProgram) => void }) {
  return (
    <View
      style={[styles.epgEntry, entry.isCurrent && styles.epgEntryCurrent]}
    >
      <View style={styles.epgEntryTime}>
        <AppText
          style={[
            styles.epgTime,
            entry.isCurrent && styles.epgTimeCurrent,
          ]}
        >
          {entry.start}
        </AppText>
        <AppText style={styles.epgTimeEnd}>{entry.end}</AppText>
      </View>
      <View style={styles.epgEntryContent}>
        <View style={styles.epgEntryHeader}>
          {entry.isCurrent ? (
            <View style={styles.epgNowBadge}>
              <AppText style={styles.epgNowText}>AO VIVO</AppText>
            </View>
          ) : null}
          <AppText
            style={[
              styles.epgTitle,
              entry.isCurrent && styles.epgTitleCurrent,
            ]}
            numberOfLines={1}
          >
            {entry.title}
          </AppText>
        </View>
        {entry.isCurrent ? (
          <View style={styles.epgProgressBar}>
            <View
              style={[
                styles.epgProgressFill,
                { width: `${entry.progress}%` },
              ]}
            />
          </View>
        ) : null}
        <AppText style={styles.epgDescription} numberOfLines={2}>
          {entry.description}
        </AppText>
        {canPlayCatchup ? (
          <TVFocusable onPress={() => onPlayCatchup(entry)} style={styles.catchupButton} accessibilityLabel={`Assistir ${entry.title} desde o início`}>
            <Ionicons name="play-back-outline" size={18} color="#53D6A0" />
            <AppText style={styles.catchupButtonText}>Assistir do início</AppText>
          </TVFocusable>
        ) : null}
      </View>
    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  screen: { flex: 1, overflow: "hidden", backgroundColor: Colors.black },
  backdropVeil: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.44)",
  },
  brightnessVeil: { backgroundColor: Colors.black },
  tapOverlay: { ...StyleSheet.absoluteFill },
  videoAspectContainer: { alignSelf: "center" },
  overlay: {
    ...StyleSheet.absoluteFill,
  },
  osdLayer: {
    ...StyleSheet.absoluteFill,
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 18,
  },

  // Buffering
  bufferingOverlay: {
    position: "absolute",
    top: "42%",
    alignSelf: "center",
    alignItems: "center",
    gap: 8,
    padding: 18,
    borderRadius: 16,
    backgroundColor: "rgba(7,9,14,0.72)",
  },
  bufferingText: {
    fontSize: 11,
    color: Colors.text,
  },
  channelNumberOverlay: {
    position: "absolute",
    top: 34,
    right: 34,
    minWidth: 104,
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(96,165,250,0.62)",
    backgroundColor: "rgba(7,9,14,0.90)",
  },
  channelNumberLabel: { fontFamily: "Inter_700Bold", fontSize: 12, color: Colors.blueBright },
  channelNumberValue: { fontFamily: "Inter_700Bold", fontSize: 28, color: Colors.white },

  // Top bar — bare glyphs preserve the light, floating reference composition.
  topBar: { flexDirection: "row", alignItems: "center" },
  topSpacer: { flex: 1 },
  topActions: { flexDirection: "row", alignItems: "center", gap: 14 },
  playerTopAction: {
    width: 28,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
  },
  playerTopActionPressed: { opacity: 0.64 },
  playerTopActionFocused: {
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.82)",
    borderRadius: 4,
    backgroundColor: "rgba(0,0,0,0.18)",
    transform: [{ scale: 1 }],
    shadowOpacity: 0,
    elevation: 0,
  },

  // Celular/tablet: ações do ao vivo e lista lateral de canais.
  // Celular: título e guia menores (o título de 26 dp ocupava meia tela deitada).
  phoneSummaryTitle: { fontSize: 18, lineHeight: 22 },
  phoneLiveActions: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 },
  phonePill: { height: 34, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 13, borderRadius: 17, backgroundColor: "rgba(244,248,255,0.14)" },
  phonePillActive: { backgroundColor: "#F4F8FF" },
  phonePillText: { fontFamily: "Inter_600SemiBold", fontSize: 12, color: Colors.white },
  phonePillTextActive: { color: Colors.background },
  phoneChannels: { position: "absolute", top: 0, right: 0, bottom: 0, width: 290, paddingLeft: 10, paddingBottom: 10, backgroundColor: "rgba(10,16,28,0.94)" },
  phoneChannelsHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 6, paddingBottom: 8 },
  phoneChannelsTitle: { flex: 1, fontFamily: "Inter_700Bold", fontSize: 13, color: Colors.white },
  phoneChannelsCount: { fontSize: 11, color: "#9AA6BD" },
  phoneChannelRow: { height: 50, marginBottom: 4, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 8, borderRadius: 12 },
  phoneChannelRowCurrent: { backgroundColor: "#1A2438" },
  phoneChannelNumber: { width: 28, fontFamily: "Inter_600SemiBold", fontSize: 11, color: "#7F8BA3" },
  phoneChannelCopy: { flex: 1, minWidth: 0, gap: 2 },
  phoneChannelName: { fontFamily: "Inter_600SemiBold", fontSize: 12, color: Colors.white },
  phoneChannelProgram: { fontSize: 10, color: "#9AA6BD" },

  // TV: relógio no topo e faixa única de controles embaixo.
  tvClockBlock: { alignItems: "flex-end", gap: 1 },
  tvClockText: { fontFamily: "Inter_600SemiBold", fontSize: 11, color: Colors.white },
  tvEndsText: { fontFamily: "Inter_500Medium", fontSize: 10, color: "rgba(244,248,255,0.7)" },
  tvTransport: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 13 },
  tvZapHint: { flexDirection: "row", alignItems: "center", gap: 7 },
  tvZapKeys: { width: 22, height: 32, borderRadius: 6, borderWidth: 0.75, borderColor: "rgba(238,242,248,0.22)", alignItems: "center", justifyContent: "center" },
  tvZapKeyText: { fontSize: 8, lineHeight: 10, color: Colors.white, textAlign: "center" },
  tvZapText: { fontFamily: "Inter_400Regular", fontSize: 11, color: "#B8C1CE" },
  ratioChip: { height: 34, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, borderRadius: 9, borderWidth: 1, borderColor: "rgba(238,242,248,0.24)" },
  ratioChipText: { maxWidth: 120, fontFamily: "Inter_600SemiBold", fontSize: 12, color: Colors.white },
  // Canvas (× 0,725): pílulas de 32 dp com fundo 0,06; redondos de 37,5 dp sem fundo.
  tvPill: { height: 32, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 10, borderRadius: 8.5, borderWidth: 1, borderColor: "transparent", backgroundColor: "rgba(238,242,248,0.06)" },
  tvPillIconOnly: { width: 32, paddingHorizontal: 0 },
  tvPillRound: { width: 37.5, height: 37.5, borderRadius: 19, paddingHorizontal: 0, backgroundColor: "transparent" },
  tvPillFocused: { backgroundColor: "rgba(238,242,248,0.12)", borderWidth: 1, borderColor: "rgba(238,242,248,0.6)", transform: [] },
  tvPillRoundFocused: { backgroundColor: "rgba(238,242,248,0.12)", borderWidth: 1, borderColor: "rgba(238,242,248,0.6)", transform: [] },
  tvPillText: { fontFamily: "Inter_500Medium", fontSize: 11 },
  tvIconFlip: { transform: [{ scaleX: -1 }] },
  tvBottomPanel: { gap: 0, paddingHorizontal: 0 },
  tvSummary: { gap: 0 },
  tvSummaryMetaRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  tvLiveDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: "#FF5A5F" },
  tvLiveWord: { marginRight: 3, fontFamily: "Inter_600SemiBold", fontSize: 11, color: Colors.text },
  tvSummaryMeta: { fontFamily: "Inter_400Regular", fontSize: 11, lineHeight: 14, color: "#B8C1CE" },
  tvSummaryTitle: { marginTop: 5, fontFamily: "Inter_700Bold", fontSize: 23, lineHeight: 28, letterSpacing: -0.45, color: Colors.text },
  tvNowRow: { marginTop: 8, flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
  tvNowTitle: { flexShrink: 1, fontFamily: "Inter_600SemiBold", fontSize: 12.5, color: Colors.text },
  tvNextText: { flexShrink: 0, maxWidth: "50%", fontFamily: "Inter_400Regular", fontSize: 10, color: "#8C97A8" },
  tvNextTitle: { fontFamily: "Inter_400Regular", fontSize: 10, color: "#B8C1CE" },
  tvTimeline: { height: 3, borderRadius: 1.5, backgroundColor: "rgba(238,242,248,0.16)" },
  tvTimelineKnob: { top: -4.5, width: 11.5, height: 11.5, borderRadius: 6, borderWidth: 0 },
  tvTimesRow: { marginTop: 2, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  tvTimeText: { fontFamily: "Inter_400Regular", fontSize: 10, color: "#8C97A8", fontVariant: ["tabular-nums"] },
  tvTimeTextStrong: { fontFamily: "Inter_600SemiBold", color: Colors.text },
  tvSummaryEyebrow: { fontFamily: "Inter_700Bold", fontSize: 12, color: Colors.blueBright },
  tvEpgRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  tvEpgLabel: { width: 58, fontFamily: "Inter_700Bold", fontSize: 12, color: Colors.blueBright },
  tvEpgLabelNext: { color: "rgba(244,248,255,0.6)" },
  tvEpgTitle: { flexShrink: 1, fontFamily: "Inter_600SemiBold", fontSize: 12, color: Colors.white },
  tvEpgTitleNext: { fontFamily: "Inter_500Medium", color: "rgba(244,248,255,0.8)" },
  tvEpgTime: { fontFamily: "Inter_500Medium", fontSize: 11, color: "rgba(244,248,255,0.6)" },

  // Center transport: visually detached from the lower information region.
  centerControls: {
    position: "absolute",
    top: "43%",
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 90,
  },
  centerTransportButton: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
    backgroundColor: "transparent",
  },
  centerPlayButton: {
    width: 56,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 28,
    backgroundColor: "transparent",
  },
  centerControlFocused: {
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.78)",
    backgroundColor: "rgba(0,0,0,0.18)",
    transform: [{ scale: 1 }],
    shadowOpacity: 0,
    elevation: 0,
  },

  // Side sliders stay outside the information block, leaving them reachable on phones.
  sideAdjustment: {
    position: "absolute",
    top: "27%",
    bottom: "34%",
    zIndex: 20,
    width: 32,
    alignItems: "center",
    gap: 10,
    paddingVertical: 2,
  },
  sideAdjustmentLeft: { left: 14 },
  sideAdjustmentRight: { right: 14 },
  adjustmentTrack: {
    flex: 1,
    width: 3,
    overflow: "visible",
    justifyContent: "flex-end",
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.48)",
  },
  adjustmentFill: { width: "100%", borderRadius: 2, backgroundColor: Colors.white },
  adjustmentKnob: {
    position: "absolute",
    alignSelf: "center",
    width: 14,
    height: 14,
    borderRadius: 7,
    marginBottom: -7,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: "rgba(7,9,14,0.48)",
  },

  // Quick switcher

  // Loading / Error
  loadingOverlay: {
    position: "absolute",
    top: "42%",
    alignSelf: "center",
    alignItems: "center",
    gap: 10,
    padding: 17,
    borderRadius: 16,
    backgroundColor: "rgba(7,9,14,0.65)",
  },
  loadingText: { fontSize: 12, color: Colors.white },
  openingCover: { ...StyleSheet.absoluteFill, backgroundColor: Colors.background },
  openingVeil: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(4,9,18,0.62)" },
  openingCopy: { position: "absolute", left: 48, right: 48, bottom: 46, gap: 6 },
  openingEyebrow: { fontFamily: "Inter_700Bold", fontSize: 12, color: Colors.blueBright },
  openingTitle: { fontFamily: "Inter_700Bold", fontSize: 24, lineHeight: 29, color: Colors.white },
  openingSubtitle: { fontFamily: "Inter_500Medium", fontSize: 12, color: "rgba(244,248,255,0.75)" },
  openingTrack: { position: "absolute", left: 0, right: 0, bottom: 0, height: 3, overflow: "hidden", backgroundColor: "rgba(244,248,255,0.12)" },
  openingBar: { width: 240, height: 3, backgroundColor: Colors.blueBright },
  playerError: {
    position: "absolute",
    top: "44%",
    right: 24,
    left: 24,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: "rgba(7,9,14,0.84)",
  },
  playerErrorText: { flex: 1, fontSize: 11, color: Colors.text },
  playerRetry: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 11,
    color: Colors.blueBright,
  },
  retryButton: {
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: 8,
    borderRadius: 9,
  },

  // Bottom panel
  bottomPanel: {
    width: "100%",
    alignSelf: "stretch",
    gap: 8,
    paddingHorizontal: 4,
    paddingVertical: 0,
  },
  mediaSummary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 2,
  },
  mediaSummaryCopy: { flex: 1, gap: 2 },
  mediaSummaryMeta: {
    fontFamily: "Inter_500Medium",
    fontSize: 11,
    lineHeight: 14,
    color: "rgba(255,255,255,0.82)",
  },
  mediaSummaryTitle: {
    fontFamily: "Inter_700Bold",
    fontSize: 26,
    lineHeight: 31,
    color: Colors.white,
  },
  mediaSummaryProgram: {
    fontFamily: "Inter_500Medium",
    fontSize: 13,
    lineHeight: 16,
    color: "rgba(255,255,255,0.86)",
  },
  episodeActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    paddingLeft: 64,
  },
  episodeActionPrimary: {
    minHeight: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 13,
    borderRadius: 17,
    backgroundColor: Colors.white,
  },
  whiteActionFocused: { backgroundColor: Colors.white, borderWidth: 2, borderColor: Colors.blueBright, opacity: 1, transform: [{ scale: 1.025 }] },
  episodeActionPrimaryText: { fontFamily: "Inter_700Bold", fontSize: 11, color: Colors.black },
  liveBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 5,
    backgroundColor: "rgba(7,9,14,0.72)",
  },
  liveBadgeDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Colors.red },
  liveBadgeText: { fontFamily: "Inter_700Bold", fontSize: 11, color: Colors.white },

  timelineFocusArea: { flex: 1, paddingVertical: 8, borderRadius: 10, borderWidth: 0 },
  timelineFocusRing: { borderWidth: 2, borderColor: Colors.blueBright, backgroundColor: "rgba(77,163,255,0.10)", paddingHorizontal: 6 },
  // Dentro da área focável a barra ocupa a largura, não a altura.
  timelineInner: { flex: 0, alignSelf: "stretch" },
  timelineHint: { color: "rgba(244,248,255,0.78)", fontSize: 13, textAlign: "center", marginTop: 4 },
  // Timeline / seek bar
  timelineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  timeText: {
    minWidth: 48,
    fontVariant: ["tabular-nums"],
    fontFamily: "Inter_500Medium",
    fontSize: 12,
    color: Colors.white,
  },
  timeline: {
    flex: 1,
    height: 4,
    overflow: "visible",
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.22)",
  },
  timelineLive: {},
  timelineFill: {
    height: "100%",
    borderRadius: 2,
    backgroundColor: Colors.white,
  },
  timelineFillLive: {
    backgroundColor: Colors.white,
  },
  timelineKnob: {
    position: "absolute",
    top: -4,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: Colors.white,
    borderWidth: 2,
    borderColor: "rgba(0,0,0,0.3)",
  },

  // Option row
  optionButton: {
    minWidth: 58,
    minHeight: 36,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingHorizontal: 8,
    borderRadius: 9,
  },
  optionButtonActive: { backgroundColor: "rgba(59,130,246,0.16)" },
  optionLabel: {
    fontFamily: "Inter_500Medium",
    fontSize: 8,
    color: "rgba(255,255,255,0.72)",
  },
  optionLabelActive: { color: Colors.blueBright },

  // Floating menu shared by touch and remote controls, outside the OSD layout.
  optionOverlay: { flex: 1, alignItems: "flex-end", justifyContent: "flex-start" },
  optionMenu: {
    width: 320, maxWidth: "100%", maxHeight: "100%", flexShrink: 1,
    padding: 8, borderRadius: 18, borderWidth: 1,
    borderColor: "rgba(238,242,248,0.16)", backgroundColor: "rgba(15,21,31,0.98)",
  },
  optionMenuTitle: { fontFamily: "Inter_600SemiBold", fontSize: 12, color: Colors.muted, padding: 10 },
  optionValues: { gap: 3 },
  optionValue: {
    minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12,
    borderWidth: 2, borderColor: "transparent",
  },
  optionValueSelected: { backgroundColor: "rgba(238,242,248,0.10)" },
  optionValueFocused: { borderColor: Colors.white, transform: [{ scale: 1 }] },
  optionValueText: { flexShrink: 1, fontFamily: "Inter_400Regular", fontSize: 16, color: "#B8C1CE" },
  optionValueTextSelected: { fontFamily: "Inter_600SemiBold", color: Colors.text },

  // EPG Modal
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "flex-end",
  },
  epgSheet: {
    maxHeight: "75%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    // Keep this translucent: EpgPanel is a GlassCard and an opaque surface
    // here would visually cancel the BlurView behind its contents.
    backgroundColor: "rgba(13,17,26,0.78)",
    borderTopWidth: 1,
    borderTopColor: "rgba(173,216,255,0.24)",
    paddingTop: 4,
    paddingBottom: 30,
    ...Shadows.card,
  },
  epgHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.08)",
  },
  epgHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  epgLiveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Colors.red,
  },
  epgKicker: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 9,
    letterSpacing: 1,
    color: Colors.blueBright,
  },
  epgChannelName: {
    flex: 1,
    fontFamily: "Inter_700Bold",
    fontSize: 16,
    color: Colors.text,
  },
  epgCloseBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  epgTimeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  epgCurrentTime: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
    color: Colors.blueBright,
  },
  epgList: {
    paddingHorizontal: 16,
    paddingBottom: 20,
    gap: 8,
  },
  epgState: { alignItems: "center", paddingVertical: 34, gap: 10 },
  epgStateText: { fontSize: 11, textAlign: "center", color: Colors.muted },
  epgEntry: {
    flexDirection: "row",
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.07)",
    backgroundColor: "rgba(255,255,255,0.04)",
  },
  epgEntryCurrent: {
    borderColor: "rgba(96,165,250,0.4)",
    backgroundColor: "rgba(59,130,246,0.1)",
  },
  epgEntryTime: {
    width: 46,
    alignItems: "flex-end",
    gap: 3,
    paddingTop: 2,
  },
  epgTime: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
    color: Colors.muted,
  },
  epgTimeCurrent: { color: Colors.blueBright },
  epgTimeEnd: { fontSize: 10, color: Colors.subtle },
  epgEntryContent: { flex: 1, gap: 6 },
  epgEntryHeader: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  epgNowBadge: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 5,
    backgroundColor: Colors.red,
  },
  epgNowText: {
    fontFamily: "Inter_700Bold",
    fontSize: 8,
    color: Colors.white,
    letterSpacing: 0.5,
  },
  epgTitle: { fontFamily: "Inter_600SemiBold", fontSize: 13, color: Colors.text },
  epgTitleCurrent: { color: Colors.white },
  epgProgressBar: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.15)",
    overflow: "hidden",
  },
  epgProgressFill: {
    height: "100%",
    borderRadius: 2,
    backgroundColor: Colors.blueBright,
  },
  epgDescription: { fontSize: 11, lineHeight: 16, color: Colors.muted },
  catchupButton: { flexDirection: "row", alignSelf: "flex-start", alignItems: "center", gap: 6, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 8, backgroundColor: "rgba(59,130,246,0.13)" },
  catchupButtonText: { fontFamily: "Inter_600SemiBold", fontSize: 11, color: Colors.blueBright },

  pressed: { opacity: 0.72 },
});
