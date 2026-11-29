import { Ionicons } from "@expo/vector-icons";
import { tr } from "@/core/i18n";
import { useCallback, useEffect, useState } from "react";
import { Platform, ScrollView, StyleSheet, Switch, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { AppText } from "@/components/ui";
import { TVFocusable } from "@/components/tv-focusable";
import { Group, GroupLabel, GroupRow, PremiumBackdrop, PremiumHeading, PremiumTopBar, premium, usePremiumContentStyle } from "@/components/premium-screen";
import { Colors } from "@/constants/theme";
import { TvSettingsShell, TvTone, tvFocus } from "@/components/tv-settings-shell";
import { readPlayerPreferences } from "@/features/player/playerConfig";
import { readVideoMode, VIDEO_MODE_KEY } from "@/features/player/videoHealing";
import { JOIN_QUALITIES_KEY, joinQualitiesEnabled } from "@/features/live/channelGroups";
import { useTVMode } from "@/hooks/use-tv-mode";
import { useResponsiveLayout } from "@/hooks/use-responsive-layout";
import { useAppStore } from "@/store/useAppStore";
import { DNS_MODE_KEY, parseDnsMode } from "@/services/dnsFallback";

export default function PlayerSettingsScreen() {
  const router = useRouter();
  const tvMode = useTVMode();
  const { isTablet } = useResponsiveLayout();
  const preferences = useAppStore((state) => state.preferences);
  const setPreference = useAppStore((state) => state.setPreference);
  const player = readPlayerPreferences(preferences);
  const [userAgent, setUserAgent] = useState(player.userAgent);
  const autoOpen = preferences.autoOpenLastChannel === true;
  const joinQualities = joinQualitiesEnabled(preferences);

  useEffect(() => setUserAgent(player.userAgent), [player.userAgent]);
  const saveUserAgent = useCallback(() => setPreference("playerUserAgent", userAgent.trim()), [setPreference, userAgent]);

  const contentStyle = usePremiumContentStyle({ tvMode, wide: isTablet }, 820);
  return <TvSettingsShell current="player"><View style={premium.screen}>
    <PremiumBackdrop />
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={contentStyle}>
      <PremiumTopBar title="Player" onBack={() => router.back()} />
      <PremiumHeading icon="play-circle-outline" title={tvMode ? "Reprodução" : "Preferências do player"} subtitle={tvMode ? "Como o player se comporta em canais, filmes e séries." : "Controles, transmissão e retomada."} />

      <GroupLabel title="Reprodução" />
      <Group>
        <GroupRow icon="hardware-chip-outline" title="Motor de reprodução" subtitle="Seleção automática com fallback entre HLS e TS" value="Expo Video" />
        <ChoiceRow divider title="Tempo dos controles" subtitle="Ocultar após inatividade" value={player.osdTimeoutMs} options={[{ label: "3s", value: 3000 }, { label: "5s", value: 5000 }, { label: "7s", value: 7000 }]} onChange={(value) => setPreference("osdTimeoutMs", value)} />
        <ChoiceRow divider title="Salto no vídeo" subtitle="Avançar e voltar pelas setas" value={player.seekStepSeconds} options={[{ label: "10s", value: 10 }, { label: "30s", value: 30 }, { label: "60s", value: 60 }]} onChange={(value) => setPreference("seekStepSeconds", value)} />
        <ChoiceRow divider title="Formato ao vivo" subtitle="Prioridade, mantendo o fallback" value={player.streamPreference} options={[{ label: "Auto", value: "auto" }, { label: "HLS", value: "hls" }, { label: "TS", value: "ts" }]} onChange={(value) => setPreference("streamPreference", value)} />
        <ChoiceRow divider title="Modo de vídeo" subtitle="Use Compatível só se a imagem não aparecer ou sair quebrada" value={readVideoMode(preferences)} options={[{ label: "Automático", value: "auto" }, { label: "Compatível", value: "compatible" }]} onChange={(value) => setPreference(VIDEO_MODE_KEY, value)} />
      </Group>

      <GroupLabel title="Conexão" />
      <Group>
        <ChoiceRow title="DNS seguro" subtitle="Usado quando a sua internet não encontra o servidor da lista. A conexão continua saindo do seu aparelho" value={parseDnsMode(preferences[DNS_MODE_KEY])} options={[{ label: "Automático", value: "auto" }, { label: "Google", value: "google" }, { label: "Cloudflare", value: "cloudflare" }, { label: "Desligado", value: "off" }]} onChange={(value) => setPreference(DNS_MODE_KEY, value)} />
      </Group>

      <GroupLabel title="Comportamento" />
      <Group>
        <ToggleRow icon="radio-outline" title="Abrir último canal" subtitle="Retomar ao abrir o aplicativo" value={autoOpen} onPress={() => setPreference("autoOpenLastChannel", !autoOpen)} />
        <ToggleRow divider icon="layers-outline" title="Juntar qualidades" subtitle="FHD, HD e SD do mesmo canal numa linha, com troca de fonte. Desligue se algum canal juntar errado" value={joinQualities} onPress={() => setPreference(JOIN_QUALITIES_KEY, !joinQualities)} />
        <ToggleRow divider icon="tv-outline" title="Modo Android TV" subtitle={Platform.isTV ? "Detectado automaticamente neste aparelho" : tvMode ? "Ativado manualmente" : "Navegação por controle remoto"} value={tvMode} disabled={Platform.isTV} onPress={() => { if (!Platform.isTV) setPreference("tvModeEnabled", !tvMode); }} />
      </Group>

      <GroupLabel title="Avançado" />
      <Group>
        <View style={styles.agentRow}>
          <View style={styles.phoneChoiceCopy}><AppText style={premium.rowTitle}>User-Agent</AppText><AppText style={premium.rowMeta}>Identificação enviada ao servidor pelo player</AppText></View>
          <TextInput value={userAgent} onChangeText={setUserAgent} onBlur={saveUserAgent} onSubmitEditing={saveUserAgent} maxLength={160} autoCapitalize="none" autoCorrect={false} selectTextOnFocus placeholder={tr("ELVANOQ Android Media Player")} placeholderTextColor={Colors.subtle} accessibilityLabel="User-Agent do player" style={[premium.input, styles.agentInput]} />
        </View>
      </Group>
    </ScrollView>
  </View></TvSettingsShell>;
}

function ToggleRow({ icon, title, subtitle, value, onPress, divider = false, disabled = false }: { icon: keyof typeof Ionicons.glyphMap; title: string; subtitle: string; value: boolean; onPress: () => void; divider?: boolean; disabled?: boolean }) {
  return <GroupRow icon={icon} title={title} subtitle={subtitle} divider={divider} disabled={disabled} accessibilityRole="switch" accessibilityState={{ checked: value }} onPress={onPress} right={<Switch focusable={false} pointerEvents="none" value={value} trackColor={{ false: "#293246", true: Colors.blue }} thumbColor={Colors.white} />} />;
}

function ChoiceRow<T extends string | number>({ title, subtitle, value, options, onChange, divider = false }: { title: string; subtitle: string; value: T; options: { label: string; value: T }[]; onChange: (value: T) => void; divider?: boolean }) {
  const tvMode = useTVMode();
  if (tvMode) {
    // TV: o valor escolhido tem ✓ e texto azul; o foco é só o anel claro.
    // Antes o escolhido era um botão branco e o foco um contorno azul — não
    // dava para saber qual valia.
    return <View style={[styles.choiceRow, styles.tvChoiceRow, divider && styles.tvDivider]}>
      <View style={premium.rowCopy}><AppText style={[premium.rowTitle, premium.tvRowTitle]}>{title}</AppText><AppText style={[premium.rowMeta, premium.tvRowMeta]}>{subtitle}</AppText></View>
      <View style={styles.tvSegment}>{options.map((option) => {
        const selected = value === option.value;
        return <TVFocusable key={String(option.value)} accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={`${title}: ${option.label}`} onPress={() => onChange(option.value)} focusStyle={tvFocus.ring} style={[styles.tvOption, selected && styles.tvOptionSelected]}>
          <AppText style={[styles.tvOptionText, selected && styles.tvOptionTextSelected]}>{option.label}</AppText>
        </TVFocusable>;
      })}</View>
    </View>;
  }
  return <View style={[styles.choiceRow, styles.phoneChoiceRow, divider && premium.dividerTop]}>
    <View style={styles.phoneChoiceCopy}><AppText style={premium.rowTitle}>{title}</AppText><AppText style={premium.rowMeta}>{subtitle}</AppText></View>
    <View style={styles.segment}>{options.map((option) => {
      const selected = value === option.value;
      return <TVFocusable key={String(option.value)} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`${title}: ${option.label}`} onPress={() => onChange(option.value)} focusStyle={styles.optionFocused} style={[styles.option, selected && styles.optionSelected]}><AppText style={[styles.optionText, selected && styles.optionTextSelected]}>{option.label}</AppText></TVFocusable>;
    })}</View>
  </View>;
}

const styles = StyleSheet.create({
  choiceRow: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  phoneChoiceRow: { flexDirection: "column", alignItems: "stretch" },
  phoneChoiceCopy: { gap: 2 },
  segment: { flexDirection: "row", flexWrap: "wrap", alignSelf: "flex-start", maxWidth: "100%", gap: 2, padding: 3, borderRadius: 12, backgroundColor: "rgba(7,11,20,0.7)" },
  option: { minWidth: 46, minHeight: 34, alignItems: "center", justifyContent: "center", paddingHorizontal: 9, borderRadius: 9 },
  optionSelected: { backgroundColor: "#F4F8FF" },
  optionFocused: { borderWidth: 2, borderColor: Colors.blueBright, transform: [{ scale: 1.06 }] },
  optionText: { fontFamily: "Inter_600SemiBold", fontSize: 12, color: Colors.muted },
  optionTextSelected: { color: Colors.background },
  agentRow: { gap: 10, paddingHorizontal: 14, paddingVertical: 14 },
  agentInput: { fontSize: 13 },
  // Canvas ReproducaoTV: botões de 24,5 dp com contorno; o escolhido com fundo claro.
  tvChoiceRow: { minHeight: 37.5, paddingHorizontal: 0, paddingVertical: 7, gap: 11.5 },
  tvDivider: { borderTopWidth: 0.75, borderTopColor: "rgba(238,242,248,0.07)" },
  tvSegment: { flexDirection: "row", gap: 6 },
  tvOption: { minWidth: 40, height: 24.5, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 10, borderRadius: 6.5, borderWidth: 0.75, borderColor: "rgba(238,242,248,0.16)" },
  tvOptionSelected: { backgroundColor: "rgba(238,242,248,0.12)", borderColor: "rgba(238,242,248,0.5)" },
  tvOptionText: { fontFamily: "Inter_400Regular", fontSize: 10, color: "#B8C1CE" },
  tvOptionTextSelected: { fontFamily: "Inter_600SemiBold", color: Colors.text },
});
