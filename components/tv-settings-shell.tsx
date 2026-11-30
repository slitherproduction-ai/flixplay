import { Ionicons } from "@expo/vector-icons";
import { LanguagePicker } from "@/components/language-selector";
import { useRouter } from "expo-router";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { TVFocusable } from "@/components/tv-focusable";
import { AppText } from "@/components/ui";
import { APP_INFO } from "@/constants/app";
import { Colors } from "@/constants/theme";
import { useTVMode } from "@/hooks/use-tv-mode";
import { useAppStore } from "@/store/useAppStore";
import { showDialog } from "@/components/app-dialog";

/**
 * Ajustes na TV (2.17.58): menu fixo à esquerda e o conteúdo à direita, como
 * nas TVs Google e Apple. Substitui a grade de cartões com bordas e a ida e
 * volta entre telas. As telas de Ajustes que usam o padrão "premium" ficam
 * dentro do painel e escondem a própria barra de Voltar (o Voltar do
 * controle continua funcionando).
 */

/** Cores das superfícies da TV: níveis por tom, sem bordas. */
export const TvTone = {
  rail: "#080B11",
  surface: "#10151F",
  surfaceHigh: "rgba(238,242,248,0.10)",
  divider: "rgba(238,242,248,0.10)",
  ring: "rgba(238,242,248,0.55)",
  danger: "#FF8A8A",
} as const;

/** Foco único da TV (redesign autoral): contorno fino e fundo levemente claro, sem aumento. */
export const tvFocus = StyleSheet.create({
  ring: { borderWidth: 1.5, borderColor: TvTone.ring, backgroundColor: TvTone.surfaceHigh, transform: [] },
  ringOnly: { borderWidth: 1.5, borderColor: TvTone.ring, transform: [] },
});

export type TvSettingsSection = "lists" | "player" | "smart-connection" | "parental" | "categories" | "diagnostics" | "about";

const ShellContext = createContext(false);

/** Verdadeiro quando a tela está dentro do painel de Ajustes da TV. */
export function useInTvSettingsShell(): boolean {
  return useContext(ShellContext);
}

const ITEMS: { key: TvSettingsSection; label: string; icon: keyof typeof Ionicons.glyphMap; path: string | null }[] = [
  { key: "lists", label: "Listas", icon: "list-outline", path: null },
  { key: "player", label: "Reprodução", icon: "play-circle-outline", path: "/settings/player" },
  { key: "smart-connection", label: "Smart Connection", icon: "swap-horizontal-outline", path: "/settings/smart-connection" },
  { key: "parental", label: "Controle parental", icon: "lock-closed-outline", path: "/settings/parental" },
  { key: "categories", label: "Categorias visíveis", icon: "eye-outline", path: "/settings/categories" },
  { key: "diagnostics", label: "Diagnóstico", icon: "pulse-outline", path: "/settings/diagnostics" },
  { key: "about", label: "Sobre o aplicativo", icon: "information-circle-outline", path: "/settings/about" },
];

/** Telas que abrem em tela cheia (precisam da largura toda). */
const FULL_SCREEN: TvSettingsSection[] = ["diagnostics", "about"];

export function TvSettingsShell({ current, children }: { current: TvSettingsSection; children: ReactNode }) {
  const tvMode = useTVMode();
  const router = useRouter();
  const logout = useAppStore((state) => state.logout);
  const [languageOpen, setLanguageOpen] = useState(false);

  const open = useCallback((item: (typeof ITEMS)[number]) => {
    if (item.key === current) return;
    // Na aba Ajustes (Listas) as outras seções entram por cima; entre seções
    // troca no lugar, para o Voltar sempre levar de volta às Listas.
    if (item.path === null) {
      if (router.canGoBack()) router.back();
      return;
    }
    if (current === "lists" || FULL_SCREEN.includes(item.key)) router.push(item.path as never);
    else router.replace(item.path as never);
  }, [current, router]);

  const confirmLogout = useCallback(() => {
    showDialog("Sair da conta", "Desconectar da lista atual? Você precisará entrar novamente.", [
      { text: "Cancelar", style: "cancel" },
      { text: "Sair", style: "destructive", onPress: () => { logout(); router.replace("/login"); } },
    ]);
  }, [logout, router]);

  if (!tvMode) return <>{children}</>;
  return (
    <ShellContext.Provider value>
      <View style={styles.root}>
        <View style={styles.rail} accessibilityRole="menu">
          <AppText style={styles.railTitle}>Ajustes</AppText>
          {ITEMS.map((item) => {
            const active = item.key === current;
            // Canvas: Idioma entre Categorias visíveis e Diagnóstico.
            const language = item.key === "diagnostics" ? (
              <TVFocusable key="language" accessibilityRole="menuitem" accessibilityLabel="Idioma" onPress={() => setLanguageOpen(true)} focusStyle={tvFocus.ring} style={styles.railItem}>
                <Ionicons name="globe-outline" size={12} color={Colors.muted} />
                <AppText numberOfLines={1} style={styles.railLabel}>Idioma</AppText>
              </TVFocusable>
            ) : null;
            return [language, (
              <TVFocusable
                key={item.key}
                accessibilityRole="menuitem"
                accessibilityLabel={item.label}
                accessibilityState={{ selected: active }}
                hasTVPreferredFocus={false}
                onPress={() => open(item)}
                focusStyle={tvFocus.ring}
                style={[styles.railItem, active && styles.railItemActive]}
              >
                {active ? <View style={styles.railMarker} /> : null}
                <Ionicons name={item.icon} size={12} color={active ? Colors.text : Colors.muted} />
                <AppText numberOfLines={1} style={[styles.railLabel, active && styles.railLabelActive]}>{item.label}</AppText>
              </TVFocusable>
            )];
          })}
          <View style={styles.railSpacer} />
          <TVFocusable accessibilityRole="button" accessibilityLabel="Sair da conta" onPress={confirmLogout} focusStyle={tvFocus.ring} style={styles.railItem}>
            <Ionicons name="log-out-outline" size={12} color={TvTone.danger} />
            <AppText style={[styles.railLabel, styles.railDanger]}>Sair da conta</AppText>
          </TVFocusable>
          <AppText style={styles.railVersion}>{APP_INFO.name} {APP_INFO.versionLabel}</AppText>
        </View>
        <View style={styles.content}>{children}</View>
      </View>
      {languageOpen ? <LanguagePicker tv onClose={() => setLanguageOpen(false)} /> : null}
    </ShellContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: "row", backgroundColor: Colors.background },
  // Canvas AjustesAutoralTV (× 0,725): menu de 290 px com padding 40 24 32 44.
  rail: { width: 210, paddingTop: 29, paddingBottom: 23, paddingLeft: 32, paddingRight: 17.5, gap: 3, backgroundColor: TvTone.rail, borderRightWidth: 0.75, borderRightColor: TvTone.divider },
  railTitle: { paddingBottom: 19, fontFamily: "Inter_700Bold", fontSize: 17.5, letterSpacing: -0.35, color: Colors.text },
  railItem: { height: 30.5, flexDirection: "row", alignItems: "center", gap: 8.5, paddingHorizontal: 10, borderRadius: 7, borderWidth: 1, borderColor: "transparent" },
  railItemActive: { backgroundColor: "rgba(238,242,248,0.06)" },
  railMarker: { position: "absolute", left: 0, top: 8, width: 2, height: 14.5, borderRadius: 1, backgroundColor: Colors.text },
  railLabel: { flex: 1, fontFamily: "Inter_500Medium", fontSize: 11, color: "#B8C1CE" },
  railLabelActive: { fontFamily: "Inter_600SemiBold", color: Colors.text },
  railDanger: { color: TvTone.danger, fontFamily: "Inter_500Medium" },
  railSpacer: { flex: 1 },
  railVersion: { paddingTop: 6, fontFamily: "Inter_400Regular", fontSize: 10, color: "#7C8797" },
  content: { flex: 1, minWidth: 0 },
});
