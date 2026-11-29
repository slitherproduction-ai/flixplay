import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View, ActivityIndicator } from "react-native";
import { TVFocusable } from "@/components/tv-focusable";
import { AppText } from "@/components/ui";
import { displayTitle } from "@/features/catalog/display";
import { FallbackImage, imageCandidates } from "@/features/images/fallbackImage";
import { sizedImage } from "@/features/images/sizedImage";
import type { TvDetailsProps } from "@/features/details/tv-details";
import type { EpisodeItem, PlayHistory } from "@/store/types";

/**
 * Detalhes na TV iguais ao canvas (DetalheFilmeTV / DetalheSerieTV, 1324×745):
 * cada medida do canvas × 0,725 na tela lógica de 960×540 dp (TvDensity.kt).
 */
const C = {
  bg: "#080B11",
  text: "#EEF2F8",
  sub: "#B8C1CE",
  muted: "#8C97A8",
  faint: "#7C8797",
  back: "#9AA4B3",
  ok: "#5EE0A8",
  blue: "#7FB2FF",
};

function hhmm(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** "01:45:00", "105 min" ou "1h 45min" → minutos. */
function durationMinutes(value?: string | null): number {
  const text = String(value ?? "").trim();
  if (!text) return 0;
  const clock = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const hours = /(\d+)\s*h/i.exec(text);
  const minutes = /(\d+)\s*min/i.exec(text);
  if (hours || minutes) return (hours ? Number(hours[1]) * 60 : 0) + (minutes ? Number(minutes[1]) : 0);
  const plain = Number(text);
  return Number.isFinite(plain) && plain > 0 ? Math.round(plain) : 0;
}

function useClock(): string {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 20_000);
    return () => clearInterval(timer);
  }, []);
  return hhmm(now);
}

/** Botão do canvas: principal claro (foco = contorno azul), demais em contorno fino. */
function CanvasButton({ label, extra, primary = false, icon, progress, preferred = false, accessibilityLabel, onPress }: {
  label: string;
  extra?: string;
  primary?: boolean;
  icon?: "play";
  progress?: number;
  preferred?: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  return (
    <TVFocusable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      hasTVPreferredFocus={preferred}
      onPress={onPress}
      focusStyle={primary ? styles.primaryFocused : styles.secondaryFocused}
      style={[styles.button, primary ? styles.primary : styles.secondary]}
    >
      {icon ? <Ionicons name="play" size={11} color={C.bg} /> : null}
      <AppText style={[styles.buttonText, primary && styles.primaryText]}>{label}</AppText>
      {extra ? <AppText style={styles.primaryExtra}>{extra}</AppText> : null}
      {progress && progress > 0 ? <View style={[styles.primaryBar, { width: `${Math.min(100, progress)}%` }]} /> : null}
    </TVFocusable>
  );
}

function EpisodeCard({ episode, entry, fallback, onPlay }: {
  episode: EpisodeItem;
  entry: PlayHistory | undefined;
  fallback: string;
  onPlay: (id: string) => void;
}) {
  const pct = entry && entry.durationMs > 0 ? Math.min(1, entry.positionMs / entry.durationMs) : 0;
  const done = pct >= 0.95;
  const total = durationMinutes(episode.duration) || (entry && entry.durationMs > 0 ? Math.round(entry.durationMs / 60_000) : 0);
  const left = entry && entry.durationMs > 0 ? Math.max(1, Math.ceil((entry.durationMs - entry.positionMs) / 60_000)) : 0;
  const totalText = total > 0 ? `${total} min` : "";
  const sub = done
    ? [totalText, "Assistido"].filter(Boolean).join(" · ")
    : pct > 0
      ? [totalText, `Restam ${left} min`].filter(Boolean).join(" · ")
      : totalText;
  return (
    <TVFocusable
      accessibilityRole="button"
      accessibilityLabel={`Episódio ${episode.episodeNumber}: ${episode.title}`}
      onPress={() => onPlay(episode.id)}
      focusStyle={styles.cardFocused}
      style={styles.episode}
    >
      <View style={styles.episodeImage}>
        <Image
          source={{ uri: episode.thumbnail ? sizedImage(episode.thumbnail, "still") : sizedImage(fallback, "backdrop") }}
          contentFit="cover"
          transition={160}
          style={StyleSheet.absoluteFill}
        />
      </View>
      {pct > 0 ? (
        <View style={styles.track}><View style={[styles.fill, { width: `${done ? 100 : Math.round(pct * 100)}%` }]} /></View>
      ) : <View style={styles.trackEmpty} />}
      <AppText numberOfLines={1} style={styles.episodeTitle}>{`${episode.episodeNumber}. ${episode.title || "Episódio"}`}</AppText>
      <AppText numberOfLines={1} style={styles.episodeSub}>
        {done ? <AppText style={styles.episodeDone}>✓ </AppText> : null}
        {sub || " "}
      </AppText>
    </TVFocusable>
  );
}

export function TvCanvasDetails({
  movie,
  show,
  tmdb,
  tmdbLoading,
  fallbackSynopsis,
  synopsisLoading,
  season,
  seasonsCount,
  episodes,
  episodesLoading,
  episodesError,
  history,
  canResume,
  isFavorite,
  isBlocked,
  recommendations,
  onPlay,
  onFavorite,
  onToggleBlocked,
  onSeasonChange,
  onOpenTitle,
  variants,
  onSelectVariant,
}: TvDetailsProps) {
  const clock = useClock();
  const item = movie ?? show;
  const [status, setStatus] = useState("");
  const confident = Boolean(tmdb?.confidentMatch);
  const title = (confident && tmdb?.title) || displayTitle(item?.title ?? "") || "Conteúdo";
  const backdropSources = imageCandidates(
    sizedImage(confident ? tmdb?.backdropUrl : "", "backdrop"),
    sizedImage(item?.backdrop, "backdrop"),
    sizedImage(item?.poster, "backdrop"),
  );
  const serverPlot = (item?.plot ?? "").trim();
  const hasServerPlot = serverPlot.length > 30 && serverPlot.toLowerCase() !== "n/a";
  const synopsis = tmdb?.synopsis ?? (hasServerPlot ? serverPlot : fallbackSynopsis);
  const rating = tmdb?.rating ?? item?.rating ?? 0;
  const genre = (tmdb?.genres.length ? tmdb.genres[0] : item?.genre?.split(/[,/]/)[0]?.trim()) ?? "";
  const year = item?.year && item.year > 0 ? String(item.year) : (tmdb?.releaseDate ?? "").slice(0, 4);
  const minutes = durationMinutes(movie?.duration);

  const movieEntry = useMemo(() => (movie ? history.find((entry) => entry.contentId === movie.id) : undefined), [history, movie]);
  const movieLeft = movieEntry && movieEntry.durationMs > 0 ? Math.max(1, Math.ceil((movieEntry.durationMs - movieEntry.positionMs) / 60_000)) : 0;
  const movieProgress = movieEntry && movieEntry.durationMs > 0 ? Math.round((movieEntry.positionMs / movieEntry.durationMs) * 100) : 0;
  const endsAt = minutes > 0 ? hhmm(new Date(Date.now() + (canResume && movieLeft ? movieLeft : minutes) * 60_000)) : "";

  // Série: "Continuar T1 E2" no último episódio visto.
  const seriesResume = useMemo(() => {
    if (!show || !canResume) return "";
    const last = history
      .filter((entry) => entry.seriesId === show.id)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
    const match = last ? /T(\d+):E(\d+)/.exec(last.subtitle) : null;
    return match ? `Continuar T${match[1]} E${match[2]}` : "Continuar";
  }, [canResume, history, show]);

  const meta = [
    year,
    genre,
    show ? (seasonsCount > 0 ? `${seasonsCount} temporada${seasonsCount !== 1 ? "s" : ""}` : "") : minutes > 0 ? `${minutes} min` : "",
    rating > 0 ? `★ ${rating.toFixed(1).replace(".", ",")}` : "",
  ].filter(Boolean).join(" · ");

  const historyById = useMemo(() => {
    const map = new Map<string, PlayHistory>();
    for (const entry of history) map.set(entry.contentId, entry);
    return map;
  }, [history]);

  useEffect(() => {
    if (show && episodesLoading) setStatus("Carregando temporadas…");
    else setStatus("");
  }, [episodesLoading, show]);

  const handleFavorite = () => {
    onFavorite();
    setStatus(isFavorite ? "Removido da Minha Lista." : "Adicionado à Minha Lista.");
  };
  const handleTrailer = () => {
    if (tmdb?.trailerUrl?.startsWith("https://")) void WebBrowser.openBrowserAsync(tmdb.trailerUrl);
  };

  const plot = synopsis ? (
    <AppText numberOfLines={show ? 3 : 2} style={show ? styles.seriesPlot : styles.plot}>{synopsis}</AppText>
  ) : synopsisLoading || tmdbLoading ? (
    <View style={styles.loadingRow}><ActivityIndicator size="small" color={C.muted} /><AppText style={styles.loadingText}>Buscando informações…</AppText></View>
  ) : null;

  const actions = (
    <View style={styles.actions}>
      <CanvasButton
        primary
        preferred
        icon="play"
        label={show ? seriesResume || "Assistir" : canResume ? "Continuar" : "Assistir"}
        extra={!show && canResume && movieLeft ? `· restam ${movieLeft} min` : undefined}
        progress={!show && canResume ? movieProgress : undefined}
        onPress={() => onPlay()}
      />
      <CanvasButton label={isFavorite ? "Na Minha Lista" : "Minha Lista"} onPress={handleFavorite} />
      {tmdb?.trailerUrl ? <CanvasButton label="Trailer" accessibilityLabel={`Trailer de ${title}`} onPress={handleTrailer} /> : null}
      <TVFocusable
        accessibilityRole="button"
        accessibilityLabel={isBlocked ? "Remover bloqueio parental" : "Bloquear conteúdo"}
        onPress={onToggleBlocked}
        focusStyle={styles.secondaryFocused}
        style={[styles.button, styles.secondary, styles.iconButton]}
      >
        <Ionicons name={isBlocked ? "lock-closed" : "lock-open-outline"} size={12} color={C.text} />
      </TVFocusable>
    </View>
  );

  const versions = variants.length > 1 ? (
    <View>
      <AppText style={styles.versionLabel}>Versão</AppText>
      <View style={styles.versionRow}>
        {variants.map((option) => {
          const selected = option.id === item?.id;
          const [kind, ...rest] = option.label.split(" ");
          return (
            <TVFocusable
              key={option.id}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={option.label}
              onPress={() => { if (!selected) onSelectVariant(option.id); }}
              focusStyle={styles.versionFocused}
              style={[styles.version, selected && styles.versionSelected]}
            >
              <AppText style={styles.versionKind}>{kind}</AppText>
              {rest.length ? <AppText style={styles.versionQuality}>{rest.join(" ")}</AppText> : null}
            </TVFocusable>
          );
        })}
      </View>
    </View>
  ) : null;

  if (show) {
    return (
      <View style={styles.screen}>
        <View style={styles.seriesArt}>
          <FallbackImage sources={backdropSources} contentFit="cover" transition={400} style={StyleSheet.absoluteFill} />
          <LinearGradient pointerEvents="none" colors={["rgba(8,11,17,0.92)", "rgba(8,11,17,0.6)", "rgba(8,11,17,0.05)"]} locations={[0, 0.42, 0.78]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
          <LinearGradient pointerEvents="none" colors={["rgba(8,11,17,0)", C.bg]} locations={[0.5, 1]} style={StyleSheet.absoluteFill} />
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.seriesContent}>
          <AppText style={styles.seriesBack}>Voltar</AppText>
          <View style={styles.seriesHead}>
            <AppText numberOfLines={2} style={styles.seriesTitle}>{title}</AppText>
            {meta ? <AppText numberOfLines={1} style={styles.seriesMeta}>{meta}</AppText> : null}
            {plot}
            {actions}
            {status ? <AppText numberOfLines={1} style={styles.status}>{status}</AppText> : null}
          </View>
          <View style={styles.tabs}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsRow}>
              {Array.from({ length: Math.max(1, seasonsCount) }, (_, index) => index + 1).map((number) => {
                const selected = number === season;
                return (
                  <TVFocusable
                    key={number}
                    accessibilityRole="button"
                    accessibilityLabel={`Temporada ${number}`}
                    accessibilityState={{ selected }}
                    onPress={() => onSeasonChange(number)}
                    focusStyle={styles.tabFocused}
                    style={[styles.tab, selected && styles.tabSelected]}
                  >
                    <AppText style={[styles.tabText, selected && styles.tabTextSelected]}>{`Temporada ${number}`}</AppText>
                  </TVFocusable>
                );
              })}
            </ScrollView>
          </View>
          {episodesLoading ? (
            <View style={[styles.loadingRow, styles.episodesPad]}><ActivityIndicator size="small" color={C.blue} /><AppText style={styles.loadingText}>Carregando episódios…</AppText></View>
          ) : episodesError ? (
            <AppText style={[styles.loadingText, styles.episodesPad]}>{episodesError}</AppText>
          ) : episodes.length === 0 ? (
            <AppText style={[styles.loadingText, styles.episodesPad]}>Nenhum episódio disponível nesta temporada.</AppText>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.episodesRow}>
              {episodes.map((episode) => (
                <EpisodeCard key={episode.id} episode={episode} entry={historyById.get(episode.id)} fallback={item?.backdrop || item?.poster || ""} onPlay={onPlay} />
              ))}
            </ScrollView>
          )}
        </ScrollView>
      </View>
    );
  }

  const infoRows: { label: string; value: string; big?: boolean }[] = [
    endsAt ? { label: "Termina às", value: endsAt, big: true } : null,
    tmdb?.cast.length ? { label: "Elenco", value: tmdb.cast.slice(0, 3).map((person) => person.name).join(", ") } : null,
  ].filter(Boolean) as { label: string; value: string; big?: boolean }[];

  return (
    <View style={styles.screen}>
      <FallbackImage sources={backdropSources} contentFit="cover" transition={500} style={StyleSheet.absoluteFill} />
      <LinearGradient pointerEvents="none" colors={["rgba(8,11,17,0.94)", "rgba(8,11,17,0.72)", "rgba(8,11,17,0.15)"]} locations={[0, 0.38, 0.7]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
      <LinearGradient pointerEvents="none" colors={["rgba(8,11,17,0.35)", "rgba(8,11,17,0)", "rgba(8,11,17,0)", "rgba(8,11,17,0.92)"]} locations={[0, 0.3, 0.55, 1]} style={StyleSheet.absoluteFill} />
      <View style={styles.topBar}>
        <AppText style={styles.back}>Voltar</AppText>
        <AppText style={styles.clock}>{clock}</AppText>
      </View>
      <View style={styles.movieBody}>
        <View style={styles.movieMain}>
          <AppText numberOfLines={2} style={styles.title}>{title}</AppText>
          {meta ? <AppText numberOfLines={1} style={styles.meta}>{meta}</AppText> : null}
          {plot}
          {versions}
          {actions}
          {status || isBlocked ? <AppText numberOfLines={1} style={styles.status}>{status || "Conteúdo protegido pelo PIN parental."}</AppText> : null}
        </View>
        {infoRows.length ? (
          <View style={styles.info}>
            {infoRows.map((row) => (
              <View key={row.label} style={styles.infoRow}>
                <AppText style={styles.infoLabel}>{row.label}</AppText>
                <AppText numberOfLines={2} style={row.big ? styles.infoBig : styles.infoValue}>{row.value}</AppText>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      {recommendations.length > 0 ? (
        <View style={styles.recs}>
          <AppText style={styles.recsTitle}>Recomendados para você</AppText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.recsRow}>
            {recommendations.map((entry) => (
              <TVFocusable
                key={entry.id}
                accessibilityRole="button"
                accessibilityLabel={`Abrir ${entry.title}`}
                onPress={() => onOpenTitle(entry.id)}
                focusStyle={styles.cardFocused}
                style={styles.rec}
              >
                <View style={styles.recPoster}>
                  <Image source={{ uri: sizedImage(entry.poster, "poster") }} contentFit="cover" transition={160} style={StyleSheet.absoluteFill} />
                </View>
                <AppText numberOfLines={1} style={styles.recName}>{displayTitle(entry.title)}</AppText>
              </TVFocusable>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  topBar: { position: "absolute", top: 21.75, left: 40.5, right: 40.5, flexDirection: "row", justifyContent: "space-between" },
  back: { fontFamily: "Inter_400Regular", fontSize: 10, color: C.back },
  clock: { fontFamily: "Inter_600SemiBold", fontSize: 10, color: C.text },
  // Filme: bloco ancorado embaixo (bottom 262 no canvas).
  movieBody: { position: "absolute", left: 40.5, right: 40.5, bottom: 190, flexDirection: "row", alignItems: "flex-end", gap: 35 },
  movieMain: { flex: 1, maxWidth: 464 },
  title: { fontFamily: "Inter_700Bold", fontSize: 27.5, lineHeight: 30.5, letterSpacing: -0.7, color: C.text },
  meta: { marginTop: 7, fontFamily: "Inter_400Regular", fontSize: 11, color: C.sub },
  plot: { marginTop: 7, maxWidth: 406, fontFamily: "Inter_400Regular", fontSize: 11, lineHeight: 16, color: C.sub },
  versionLabel: { marginTop: 11.5, marginBottom: 6, fontFamily: "Inter_400Regular", fontSize: 10, color: C.muted },
  versionRow: { flexDirection: "row", gap: 6 },
  version: { height: 29, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, borderRadius: 7, borderWidth: 0.75, borderColor: "rgba(238,242,248,0.16)" },
  versionSelected: { backgroundColor: "rgba(238,242,248,0.12)", borderColor: "rgba(238,242,248,0.5)" },
  versionFocused: { borderColor: C.blue, borderWidth: 1.5, transform: [] },
  versionKind: { fontFamily: "Inter_600SemiBold", fontSize: 11, color: C.text },
  versionQuality: { fontFamily: "Inter_400Regular", fontSize: 11, color: C.muted },
  actions: { marginTop: 11.5, flexDirection: "row", flexWrap: "wrap", gap: 7 },
  button: { height: 35, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 13, borderRadius: 8.7, overflow: "hidden" },
  primary: { minWidth: 167, paddingHorizontal: 14.5, backgroundColor: C.text, borderWidth: 1.5, borderColor: C.text },
  secondary: { borderWidth: 0.75, borderColor: "rgba(238,242,248,0.22)" },
  iconButton: { width: 35, paddingHorizontal: 0, justifyContent: "center" },
  primaryFocused: { borderColor: C.blue, borderWidth: 1.5, transform: [] },
  secondaryFocused: { backgroundColor: "rgba(238,242,248,0.10)", borderColor: "rgba(238,242,248,0.55)", transform: [] },
  buttonText: { fontFamily: "Inter_500Medium", fontSize: 11, color: C.text },
  primaryText: { fontFamily: "Inter_600SemiBold", color: C.bg },
  primaryExtra: { fontFamily: "Inter_500Medium", fontSize: 11, color: "#4A5466" },
  primaryBar: { position: "absolute", left: 0, bottom: 0, height: 2, backgroundColor: C.bg, opacity: 0.55 },
  status: { marginTop: 7, fontFamily: "Inter_400Regular", fontSize: 10, color: C.muted },
  info: { width: 181 },
  infoRow: { paddingVertical: 7, borderTopWidth: 0.75, borderTopColor: "rgba(238,242,248,0.14)" },
  infoLabel: { fontFamily: "Inter_400Regular", fontSize: 10, lineHeight: 14.5, color: C.muted },
  infoBig: { marginTop: 1.5, fontFamily: "Inter_600SemiBold", fontSize: 13, color: C.text },
  infoValue: { marginTop: 1.5, fontFamily: "Inter_400Regular", fontSize: 10, lineHeight: 14.5, color: C.sub },
  recs: { position: "absolute", left: 40.5, right: 0, bottom: 19 },
  recsTitle: { marginBottom: 8.5, fontFamily: "Inter_600SemiBold", fontSize: 11, color: C.text },
  recsRow: { gap: 8.5, paddingRight: 40 },
  rec: { width: 75.5, borderRadius: 6, borderWidth: 1, borderColor: "transparent" },
  recPoster: { width: "100%", height: 113, overflow: "hidden", borderRadius: 6, backgroundColor: "#10151F" },
  recName: { marginTop: 4, fontFamily: "Inter_400Regular", fontSize: 10, color: C.sub },
  cardFocused: { borderColor: C.blue, borderWidth: 1.5, transform: [] },
  loadingRow: { marginTop: 7, flexDirection: "row", alignItems: "center", gap: 7 },
  loadingText: { fontFamily: "Inter_400Regular", fontSize: 10, color: C.muted },
  // Série: arte 1324×536 do canvas no topo.
  seriesArt: { position: "absolute", left: 0, top: 0, right: 0, height: 394 },
  seriesContent: { paddingBottom: 30 },
  seriesBack: { marginTop: 20.25, marginLeft: 40.5, fontFamily: "Inter_400Regular", fontSize: 10, color: C.faint },
  seriesHead: { marginTop: 50.75, marginLeft: 40.5, maxWidth: 406 },
  seriesTitle: { fontFamily: "Inter_700Bold", fontSize: 26, lineHeight: 30, letterSpacing: -0.65, color: C.text },
  seriesMeta: { marginTop: 6, fontFamily: "Inter_400Regular", fontSize: 10, color: C.sub },
  seriesPlot: { marginTop: 8.5, fontFamily: "Inter_400Regular", fontSize: 11.5, lineHeight: 17.5, color: C.sub },
  tabs: { marginTop: 21.75, marginHorizontal: 40.5, borderBottomWidth: 0.75, borderBottomColor: "rgba(238,242,248,0.10)" },
  tabsRow: { gap: 17.5 },
  tab: { paddingBottom: 7, borderBottomWidth: 1.5, borderBottomColor: "transparent" },
  tabSelected: { borderBottomColor: C.text },
  tabFocused: { borderBottomColor: C.blue, transform: [] },
  tabText: { fontFamily: "Inter_500Medium", fontSize: 11.5, color: C.muted },
  tabTextSelected: { fontFamily: "Inter_600SemiBold", color: C.text },
  episodesPad: { marginLeft: 40.5, marginTop: 13 },
  episodesRow: { marginTop: 13, gap: 11.5, paddingHorizontal: 40.5 },
  episode: { width: 181, borderRadius: 7, borderWidth: 1, borderColor: "transparent" },
  episodeImage: { width: "100%", height: 101.5, overflow: "hidden", borderRadius: 7, backgroundColor: "#10151F" },
  track: { marginTop: 6, height: 2, overflow: "hidden", borderRadius: 1, backgroundColor: "rgba(238,242,248,0.12)" },
  trackEmpty: { marginTop: 6, height: 2 },
  fill: { height: 2, borderRadius: 1, backgroundColor: C.text },
  episodeTitle: { marginTop: 6, fontFamily: "Inter_600SemiBold", fontSize: 11, color: C.text },
  episodeSub: { marginTop: 1.5, fontFamily: "Inter_400Regular", fontSize: 10, color: C.muted },
  episodeDone: { color: C.ok, fontSize: 10 },
});
