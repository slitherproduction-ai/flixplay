import { tr } from "@/core/i18n";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { Colors } from "@/constants/theme";
import { TVFocusable } from "@/components/tv-focusable";
import { AppText, SearchField } from "@/components/ui";
import type { ChannelItem } from "@/store/types";
import { isPreviewClaimed, previewStillPlaying, registerPreview } from "@/features/live/live-preview-handoff";

const PREVIEW_SOURCE_DELAY_MS = 180;

type CategoryPanelProps = {
  categories: string[];
  activeCategory: string;
  filter: string;
  categoryCounts: ReadonlyMap<string, number>;
  onFilterChange: (value: string) => void;
  onSelect: (category: string) => void;
};

/** TV-only category column. Kept separate from the screen state for focus stability. */
export function TvCategoryPanel({
  categories,
  activeCategory,
  filter,
  categoryCounts,
  onFilterChange,
  onSelect,
}: CategoryPanelProps) {
  const filteredCategories = useMemo(() => {
    const needle = filter.trim().toLocaleLowerCase();
    return categories.filter((item) => !needle || item.toLocaleLowerCase().includes(needle));
  }, [categories, filter]);

  return (
    <View style={styles.categoryPane}>
      <SearchField compact value={filter} onChangeText={onFilterChange} placeholder={tr("Pesquisar categoria")} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.categoryList}>
        {filteredCategories.map((item, index) => {
          const selected = item === activeCategory;
          return (
            <TVFocusable
              key={item}
              focusId={`live-category-${item}`}
              focusScope="live-categories"
              focusIndex={index}
              accessibilityRole="button"
              accessibilityLabel={`${item}, ${categoryCounts.get(item) ?? 0} canais`}
              onPress={() => onSelect(item)}
              style={[styles.categoryRow, selected && styles.categoryRowSelected]}
              focusStyle={styles.categoryRowFocused}
            >
              {selected ? <View style={styles.categoryMarker} /> : null}
              <AppText numberOfLines={2} style={[styles.categoryLabel, selected && styles.categoryLabelSelected]}>{item}</AppText>
              <AppText style={styles.categoryCount}>{categoryCounts.get(item) ?? 0}</AppText>
            </TVFocusable>
          );
        })}
      </ScrollView>
    </View>
  );
}

type ChannelPreviewProps = {
  channel: ChannelItem | undefined;
  /** "101 · Filmes" ao lado do nome (canvas). */
  meta?: string;
  width: number;
  /** A tab stays mounted after navigation; only the active route may emit audio. */
  active: boolean;
};

/** Isolated native preview surface so channel-list rendering never recreates its decoder. */
export function TvChannelPreview({ channel, width, active, meta }: ChannelPreviewProps) {
  const streamUrl = channel?.streamUrl;
  const loadedStreamUrl = useRef<string | undefined>(undefined);
  const player = useVideoPlayer(null, (videoPlayer) => {
    videoPlayer.muted = true;
    videoPlayer.volume = 0;
    videoPlayer.audioMixingMode = "doNotMix";
    // A prévia é pequena e muda a cada canal: buffer mínimo para não disputar
    // memória com o player principal em TVs fracas.
    try {
      videoPlayer.bufferOptions = {
        preferredForwardBufferDuration: 6,
        minBufferForPlayback: 1,
        maxBufferBytes: 12 * 1024 * 1024,
        prioritizeTimeOverSizeThreshold: false,
      };
    } catch { /* opções de buffer indisponíveis: segue com o padrão */ }
  });

  // Seção descarregada (volta à Início): o player desta prévia é liberado
  // junto, então ele sai do registro de passagem para a tela cheia.
  useEffect(() => () => {
    if (!isPreviewClaimed()) registerPreview(null);
  }, []);

  // Ao voltar da tela cheia, a superfície de vídeo é recriada para o player
  // (que estava desenhando na tela cheia) voltar a desenhar na prévia.
  const [surfaceKey, setSurfaceKey] = useState(0);
  const wasClaimedRef = useRef(false);

  useEffect(() => {
    if (!active && isPreviewClaimed()) {
      // O player desta prévia está tocando em tela cheia: não pausar nem soltar.
      wasClaimedRef.current = true;
      return;
    }
    if (active && wasClaimedRef.current) {
      wasClaimedRef.current = false;
      // Devolvido pela tela cheia: se ainda toca o canal da prévia, segue sem
      // recarregar; senão (trocou de canal lá), carrega o canal da prévia.
      if (channel?.id && previewStillPlaying(player, channel.id)) {
        loadedStreamUrl.current = streamUrl;
      } else {
        loadedStreamUrl.current = undefined;
      }
      setSurfaceKey((value) => value + 1);
    }
    if (!active || !streamUrl) {
      // Ao abrir o player principal (ou sair da aba), libera a fonte da prévia:
      // só pausar manteria o decodificador e o buffer ocupados, e muitas TVs
      // (TCL, Fire TV Lite) têm um único decodificador de vídeo por hardware.
      try {
        player.pause();
        if (loadedStreamUrl.current) {
          player.replace(null);
          loadedStreamUrl.current = undefined;
          registerPreview(null);
        }
      } catch { /* native player may already be disposed */ }
      return;
    }
    const alreadyPlaying = loadedStreamUrl.current === streamUrl;
    const timer = setTimeout(() => {
      try {
        if (loadedStreamUrl.current !== streamUrl) {
          player.replace({ uri: streamUrl });
          loadedStreamUrl.current = streamUrl;
        }
        if (channel?.id) registerPreview({ player, channelId: channel.id, streamUrl });
        player.muted = true;
        player.volume = 0;
        player.play();
      } catch {
        // The native player retries while a live endpoint is becoming available.
      }
    }, alreadyPlaying ? 0 : PREVIEW_SOURCE_DELAY_MS);
    return () => {
      clearTimeout(timer);
      // Emprestado à tela cheia: quem controla a reprodução agora é o player.
      if (isPreviewClaimed()) return;
      try { player.pause(); } catch { /* native player may already be disposed */ }
    };
  }, [active, channel?.id, streamUrl, player]);

  if (!channel) {
    return (
      <View style={[styles.preview, { width }]}>
        <View style={[styles.previewStage, styles.previewPlaceholder]}>
          <ActivityIndicator size="large" color={Colors.blueBright} />
          <AppText style={styles.previewPlaceholderText}>Preparando preview</AppText>
        </View>
        <View style={styles.previewCopy}>
          <AppText style={styles.previewProgram}>Selecione um canal para assistir</AppText>
          <AppText style={styles.previewDescription}>As informações do guia serão exibidas aqui.</AppText>
        </View>
      </View>
    );
  }

  const epg = channel.currentEpg;
  const hasSchedule = Boolean(epg.start || epg.end) && epg.title !== "Sem programação";
  return (
    <View style={[styles.preview, { width }]}>
      <View style={styles.previewStage}>
        <VideoView key={surfaceKey} player={player} contentFit="cover" nativeControls={false} surfaceType="textureView" style={StyleSheet.absoluteFill} />
        <View style={styles.previewLiveBadge}><View style={styles.liveDot} /><AppText style={styles.previewLiveText}>Ao vivo</AppText></View>
      </View>
      {/* Canvas: nome + "número · categoria", horários com barra e guia com AGORA. */}
      <View style={styles.previewCopy}>
        <View style={styles.previewTitleRow}>
          <AppText numberOfLines={1} style={styles.previewChannel}>{channel.groupName ?? channel.name}</AppText>
          {meta ? <AppText numberOfLines={1} style={styles.previewMeta}>{meta}</AppText> : null}
        </View>
        {hasSchedule ? (
          <View style={styles.previewTimeline}>
            <AppText style={styles.previewTime}>{epg.start}</AppText>
            <View style={styles.previewTrack}><View style={[styles.previewFill, { width: `${epg.progress}%` }]} /></View>
            <AppText style={styles.previewTime}>{epg.end}</AppText>
          </View>
        ) : (
          <View style={styles.previewLoading}><ActivityIndicator size="small" color={Colors.blueBright} /><AppText style={styles.previewLoadingText}>Buscando programação</AppText></View>
        )}
        <View style={styles.previewGuide}>
          <View style={[styles.guideRow, styles.guideRowNow]}>
            <AppText style={[styles.guideTime, styles.guideTimeNow]}>{epg.start || "—"}</AppText>
            <AppText numberOfLines={1} style={[styles.guideTitle, styles.guideTitleNow]}>{epg.title || "Carregando programação…"}</AppText>
            <AppText style={styles.guideNowTag}>AGORA</AppText>
          </View>
          {channel.nextProgram ? (
            <View style={[styles.guideRow, styles.guideRowNext]}>
              <AppText style={styles.guideTime}>{epg.end || ""}</AppText>
              <AppText numberOfLines={1} style={styles.guideTitle}>{channel.nextProgram}</AppText>
            </View>
          ) : null}
        </View>
        <AppText style={styles.previewHint}>→ prévia · OK tela cheia</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Canvas AoVivoTV (÷ 2 na tela de 960 dp): coluna de 160 + respiro de 12,5 até a divisória.
  // Colunas mais largas e letra 18 px (9 dp), pedido de 29/11.
  categoryPane: { width: 193, flexShrink: 0, minHeight: 0, gap: 7, paddingRight: 12.5, borderRightWidth: 0.5, borderRightColor: "rgba(238,242,248,0.10)" },
  categoryList: { gap: 0, paddingBottom: 10 },
  categoryRow: { height: 26, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingLeft: 10, paddingRight: 5, borderRadius: 6.5, borderWidth: 1, borderColor: "transparent" },
  categoryRowSelected: {},
  categoryMarker: { position: "absolute", left: 0, top: 6.5, width: 2, height: 12, borderRadius: 1, backgroundColor: Colors.text },
  categoryRowFocused: { backgroundColor: "rgba(238,242,248,0.10)", borderWidth: 1, borderColor: "rgba(238,242,248,0.55)", transform: [{ scale: 1 }] },
  // Nomes longos em até 2 linhas (antes cortavam).
  categoryLabel: { flex: 1, color: "#B8C1CE", fontFamily: "Inter_400Regular", fontSize: 9, lineHeight: 11 },
  categoryLabelSelected: { color: Colors.text, fontFamily: "Inter_600SemiBold" },
  categoryCount: { color: "#6B7585", fontFamily: "Inter_500Medium", fontSize: 8, fontVariant: ["tabular-nums"] },
  preview: { overflow: "hidden" },
  previewStage: { aspectRatio: 16 / 9, borderRadius: 8.5, backgroundColor: "#000", overflow: "hidden" },
  previewPlaceholder: { alignItems: "center", justifyContent: "center", gap: 12 },
  previewPlaceholderText: { color: Colors.muted, fontFamily: "Inter_600SemiBold", fontSize: 12 },
  previewWatermark: { position: "absolute", right: 14, bottom: 13, width: 66, height: 42, opacity: 0.78 },
  previewLiveBadge: { position: "absolute", top: 8.5, left: 8.5, height: 16, flexDirection: "row", alignItems: "center", gap: 4.5, paddingHorizontal: 6.5, borderRadius: 5, backgroundColor: "rgba(8,11,17,0.7)" },
  liveDot: { width: 4.5, height: 4.5, borderRadius: 2.5, backgroundColor: "#FF5A5F" },
  previewLiveText: { fontFamily: "Inter_700Bold", fontSize: 9.5, color: Colors.text },
  previewCopy: { gap: 0, paddingTop: 10 },
  previewTitleRow: { flexDirection: "row", alignItems: "baseline", gap: 7.5 },
  previewChannel: { flexShrink: 1, fontFamily: "Inter_700Bold", fontSize: 14, lineHeight: 19, color: Colors.text },
  previewMeta: { flexShrink: 0, fontFamily: "Inter_400Regular", fontSize: 10, color: "#8C97A8" },
  previewHint: { marginTop: 10, fontFamily: "Inter_400Regular", fontSize: 10, color: "#7C8797" },
  guideRow: { flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 6.5, paddingHorizontal: 7, marginHorizontal: -7 },
  guideRowNow: { borderRadius: 6.5, backgroundColor: "rgba(238,242,248,0.08)", borderLeftWidth: 2, borderLeftColor: Colors.text },
  guideRowNext: { borderTopWidth: 0.5, borderTopColor: "rgba(238,242,248,0.07)" },
  guideTime: { width: 40, fontFamily: "Inter_400Regular", fontSize: 11, color: "#8C97A8", fontVariant: ["tabular-nums"] },
  guideTimeNow: { fontFamily: "Inter_600SemiBold", color: Colors.text },
  guideTitle: { flex: 1, fontFamily: "Inter_400Regular", fontSize: 11, color: "#B8C1CE" },
  guideTitleNow: { fontFamily: "Inter_600SemiBold", color: Colors.text },
  guideNowTag: { fontFamily: "Inter_700Bold", fontSize: 9, color: "#FF5A5F" },
  previewProgram: { fontFamily: "Inter_600SemiBold", fontSize: 12, lineHeight: 16, color: Colors.text },
  previewTimeline: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 6 },
  previewTime: { fontSize: 10, color: "#8C97A8", fontVariant: ["tabular-nums"] },
  previewTrack: { flex: 1, height: 1.5, borderRadius: 1, overflow: "hidden", backgroundColor: "rgba(238,242,248,0.12)" },
  previewFill: { height: "100%", borderRadius: 3, backgroundColor: Colors.text },
  previewLoading: { minHeight: 22, flexDirection: "row", alignItems: "center", gap: 8 },
  previewLoadingText: { fontSize: 11, color: Colors.muted },
  previewDescription: { fontSize: 10, lineHeight: 14, color: "#B8C1CE" },
  previewGuide: { marginTop: 10 },
  previewGuideItem: { flex: 1, gap: 3, minHeight: 48, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 8, borderWidth: 0.5, borderColor: "rgba(238,242,248,0.10)" },
  previewGuideItemActive: { borderLeftWidth: 3, borderLeftColor: Colors.text, backgroundColor: "rgba(238,242,248,0.08)" },
  previewGuideLabel: { color: "#FF5A5F", fontFamily: "Inter_700Bold", fontSize: 8, letterSpacing: 0.5 },
  previewGuideLabelNext: { color: Colors.muted, letterSpacing: 0 },
  previewGuideTitle: { color: Colors.text, fontFamily: "Inter_600SemiBold", fontSize: 11 },
});
