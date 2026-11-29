import { Ionicons } from "@expo/vector-icons";
import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TVFocusable } from "@/components/tv-focusable";
import { AppText } from "@/components/ui";
import { Colors } from "@/constants/theme";
import { TvTone, tvFocus, useInTvSettingsShell } from "@/components/tv-settings-shell";
import { useTVMode } from "@/hooks/use-tv-mode";

/**
 * Linguagem visual premium compartilhada pelas telas secundárias (Sobre,
 * Ajustes, Controle parental, Player, Diagnóstico, Adicionar lista…):
 * brilho azul no topo, barra com Voltar circular e título centralizado,
 * rótulos de grupo discretos e linhas agrupadas em um único cartão.
 */

/** Brilho de marca no topo da tela. Fica atrás do conteúdo e não recebe toques. */
/**
 * Fundo das telas de Ajustes. Redesign autoral: liso, sem o brilho colorido
 * de antes (a altura continua aceita para não mudar quem chama).
 */
export function PremiumBackdrop(_props: { height?: number }) {
  return null;
}

/** Barra superior: Voltar circular, título centralizado e ação opcional à direita. */
export function PremiumTopBar({
  title,
  onBack,
  backIcon = "chevron-back",
  backLabel = "Voltar",
  right,
}: {
  title: string;
  onBack: () => void;
  backIcon?: keyof typeof Ionicons.glyphMap;
  backLabel?: string;
  right?: ReactNode;
}) {
  // Dentro do painel de Ajustes da TV o menu à esquerda já situa a tela e o
  // Voltar do controle funciona: a barra sairia só ocupando espaço.
  const inShell = useInTvSettingsShell();
  if (inShell) return right ? <View style={premium.tvTopRight}>{right}</View> : null;
  return (
    <View style={premium.topBar}>
      <TVFocusable
        accessibilityRole="button"
        accessibilityLabel={backLabel}
        onPress={onBack}
        focusStyle={premium.backFocused}
        style={({ pressed }) => [premium.backButton, pressed && premium.pressed]}
      >
        <Ionicons name={backIcon} size={22} color={Colors.text} />
      </TVFocusable>
      <AppText numberOfLines={1} style={premium.topTitle}>{title}</AppText>
      {right ?? <View style={premium.topSpacer} />}
    </View>
  );
}

/** Cabeçalho grande da página, abaixo da barra (título + descrição curta). */
export function PremiumHeading({ title, subtitle, icon }: { title: string; subtitle?: string; icon?: keyof typeof Ionicons.glyphMap }) {
  const tvMode = useTVMode();
  if (tvMode) {
    // TV: título alinhado à esquerda, sem ícone grande nem texto centralizado.
    return (
      <View style={premium.tvHeading}>
        <AppText style={premium.tvHeadingTitle}>{title}</AppText>
        {subtitle ? <AppText style={premium.tvHeadingSubtitle}>{subtitle}</AppText> : null}
      </View>
    );
  }
  return (
    <View style={premium.heading}>
      {icon ? <View style={premium.headingIcon}><Ionicons name={icon} size={24} color={Colors.blueBright} /></View> : null}
      <AppText style={premium.headingTitle}>{title}</AppText>
      {subtitle ? <AppText style={premium.headingSubtitle}>{subtitle}</AppText> : null}
    </View>
  );
}

export function GroupLabel({ title, action }: { title: string; action?: ReactNode }) {
  const tvMode = useTVMode();
  return (
    <View style={[premium.groupLabelRow, tvMode && premium.tvGroupLabelRow]}>
      <AppText style={[premium.groupLabel, tvMode && premium.tvGroupLabel]}>{title}</AppText>
      {action}
    </View>
  );
}

export function Group({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const tvMode = useTVMode();
  return <View style={[premium.group, tvMode && premium.tvGroup, style]}>{children}</View>;
}

/** Linha de grupo. Com onPress vira um item focável (TV) com chevron ou elemento à direita. */
export function GroupRow({
  icon,
  iconColor = Colors.blueBright,
  title,
  subtitle,
  value,
  right,
  onPress,
  divider = false,
  destructive = false,
  disabled = false,
  chevron,
  accessibilityRole,
  accessibilityState,
  hasTVPreferredFocus,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  iconColor?: string;
  title: string;
  subtitle?: string;
  value?: string;
  right?: ReactNode;
  onPress?: () => void;
  divider?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  chevron?: boolean;
  accessibilityRole?: "button" | "switch" | "link";
  accessibilityState?: { checked?: boolean; selected?: boolean; expanded?: boolean; disabled?: boolean };
  hasTVPreferredFocus?: boolean;
}) {
  const tvMode = useTVMode();
  const color = destructive ? "#FF8B91" : iconColor;
  const content = (
    <>
      {/* TV (canvas): linhas só com texto, sem ícone. */}
      {icon && !tvMode ? <View style={[premium.rowIcon, destructive && premium.rowIconDestructive]}><Ionicons name={icon} size={18} color={color} /></View> : null}
      <View style={premium.rowCopy}>
        <AppText numberOfLines={1} style={[premium.rowTitle, tvMode && premium.tvRowTitle, destructive && { color }]}>{title}</AppText>
        {subtitle ? <AppText numberOfLines={2} style={[premium.rowMeta, tvMode && premium.tvRowMeta]}>{subtitle}</AppText> : null}
      </View>
      {value ? <AppText numberOfLines={1} style={[premium.rowValue, tvMode && premium.tvRowValue]}>{value}</AppText> : null}
      {right}
      {onPress && (chevron ?? !right) ? <Ionicons name="chevron-forward" size={tvMode ? 12 : 16} color={Colors.subtle} /> : null}
    </>
  );
  const rowStyle = [premium.row, tvMode && premium.tvRow, divider && (tvMode ? premium.tvDividerTop : premium.dividerTop)];
  if (!onPress) return <View style={rowStyle}>{content}</View>;
  return (
    <TVFocusable
      accessibilityRole={accessibilityRole ?? "button"}
      accessibilityLabel={title}
      accessibilityState={{ disabled, ...accessibilityState }}
      disabled={disabled}
      hasTVPreferredFocus={hasTVPreferredFocus}
      onPress={onPress}
      focusStyle={tvMode ? tvFocus.ring : premium.rowFocused}
      style={({ pressed }) => [...rowStyle, pressed && premium.rowPressed, disabled && premium.disabled]}
    >
      {content}
    </TVFocusable>
  );
}

/** Botão principal (branco) ou secundário (vidro), no padrão da tela Sobre. */
export function PremiumButton({
  label,
  icon,
  onPress,
  variant = "primary",
  disabled = false,
  loading = false,
  hasTVPreferredFocus,
  style,
}: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  variant?: "primary" | "secondary" | "destructive";
  disabled?: boolean;
  loading?: boolean;
  hasTVPreferredFocus?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const tvMode = useTVMode();
  const primary = variant === "primary";
  const tint = primary ? Colors.background : variant === "destructive" ? "#FF8B91" : Colors.text;
  return (
    <TVFocusable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      hasTVPreferredFocus={hasTVPreferredFocus}
      onPress={onPress}
      focusStyle={tvMode ? (primary ? premium.tvPrimaryFocused : tvFocus.ring) : primary ? premium.primaryFocused : premium.secondaryFocused}
      style={({ pressed }) => [
        premium.button,
        tvMode && premium.tvButton,
        primary ? premium.primaryButton : variant === "destructive" ? (tvMode ? premium.tvDestructiveButton : premium.destructiveButton) : (tvMode ? premium.tvSecondaryButton : premium.secondaryButton),
        pressed && premium.pressed,
        (disabled || loading) && premium.disabled,
        style,
      ]}
    >
      {icon ? <Ionicons name={loading ? "hourglass-outline" : icon} size={17} color={tint} /> : null}
      <AppText style={[premium.buttonText, tvMode && premium.tvButtonText, { color: tint }]}>{label}</AppText>
    </TVFocusable>
  );
}

/** Contêiner do conteúdo rolável: margens, área segura e largura máxima em tablet/TV. */
export function usePremiumContentStyle({ tvMode, wide }: { tvMode: boolean; wide: boolean }, maxWidth = 820) {
  const insets = useSafeAreaInsets();
  const inShell = useInTvSettingsShell();
  // Dentro do painel de Ajustes da TV: margens do painel, largura toda dele.
  if (inShell) return [premium.content, premium.tvShellContent];
  return [
    premium.content,
    { paddingTop: insets.top + (tvMode ? 28 : 12), paddingBottom: insets.bottom + 40 },
    tvMode && premium.tvContent,
    (wide || tvMode) && { width: "100%" as const, maxWidth, alignSelf: "center" as const },
  ];
}

export const premium = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  glow: { position: "absolute", top: 0, right: 0, left: 0 },
  content: { gap: 18, paddingHorizontal: 20 },
  tvContent: { paddingHorizontal: 46 },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  backButton: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 21, borderWidth: 0, backgroundColor: "rgba(8,11,17,0.5)" },
  backFocused: { borderWidth: 1.5, borderColor: "rgba(238,242,248,0.55)", backgroundColor: "rgba(238,242,248,0.10)", transform: [] },
  topTitle: { flex: 1, textAlign: "center", fontFamily: "Inter_600SemiBold", fontSize: 15, color: Colors.text },
  topSpacer: { width: 42 },

  heading: { alignItems: "center", gap: 6, paddingTop: 2, paddingBottom: 2 },
  headingIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", marginBottom: 2 },
  headingTitle: { textAlign: "center", fontFamily: "Inter_700Bold", fontSize: 28, lineHeight: 34, letterSpacing: -0.8, color: Colors.text },
  headingSubtitle: { maxWidth: 460, textAlign: "center", fontSize: 13, lineHeight: 19, color: Colors.muted },

  card: { gap: 14, paddingVertical: 16, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: "rgba(238,242,248,0.10)" },
  groupLabelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12, marginBottom: -10, paddingTop: 18, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(238,242,248,0.10)" },
  groupLabel: { fontFamily: "Inter_400Regular", fontSize: 13, color: Colors.muted },
  group: { overflow: "hidden" },
  dividerTop: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(238,242,248,0.07)" },
  row: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 10 },
  rowFocused: { borderWidth: 1.5, borderColor: "rgba(238,242,248,0.55)", backgroundColor: "rgba(238,242,248,0.10)", transform: [{ scale: 1 }] },
  rowPressed: { backgroundColor: "rgba(238,242,248,0.05)" },
  rowIcon: { width: 22, height: 34, alignItems: "center", justifyContent: "center" },
  rowIconDestructive: {},
  rowCopy: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { fontFamily: "Inter_500Medium", fontSize: 15, color: Colors.text },
  rowMeta: { fontSize: 11, lineHeight: 15, color: Colors.muted },
  rowValue: { maxWidth: "50%", fontFamily: "Inter_400Regular", fontSize: 14, color: Colors.muted },

  button: { minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 18, borderRadius: 12 },
  primaryButton: { backgroundColor: "#EEF2F8" },
  secondaryButton: { borderWidth: 1, borderColor: "rgba(238,242,248,0.16)", backgroundColor: "transparent" },
  destructiveButton: { borderWidth: 1, borderColor: "rgba(255,90,95,0.32)", backgroundColor: "transparent" },
  buttonText: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
  primaryFocused: { borderWidth: 1.5, borderColor: Colors.blueBright, transform: [] },
  secondaryFocused: { borderWidth: 1.5, borderColor: "rgba(238,242,248,0.55)", backgroundColor: "rgba(238,242,248,0.10)", transform: [] },

  input: { minHeight: 50, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: "rgba(238,242,248,0.10)", backgroundColor: "#10151F", fontFamily: "Inter_400Regular", fontSize: 15, color: Colors.text },
  fieldLabel: { paddingHorizontal: 2, fontFamily: "Inter_400Regular", fontSize: 13, color: Colors.muted },
  error: { flexDirection: "row", alignItems: "flex-start", gap: 8, padding: 12, borderRadius: 12, backgroundColor: "rgba(229,9,20,0.12)" },
  errorText: { flex: 1, fontSize: 12, lineHeight: 17, color: "#FF8B91" },
  footnote: { alignSelf: "center", textAlign: "center", fontSize: 11, lineHeight: 16, color: Colors.subtle },
  pressed: { opacity: 0.76, transform: [{ scale: 0.99 }] },
  disabled: { opacity: 0.5 },

  // TV (2.17.58): superfícies sem borda, foco único (tvFocus) e textos para ler de longe.
  // Canvas ReproducaoTV (× 0,725): conteúdo com padding 40 56 30 48.
  tvShellContent: { gap: 10, paddingLeft: 35, paddingRight: 40.5, paddingTop: 29, paddingBottom: 22 },
  tvTopRight: { alignSelf: "flex-end" },
  tvHeading: { gap: 3, paddingBottom: 0 },
  tvHeadingTitle: { fontFamily: "Inter_700Bold", fontSize: 17.5, lineHeight: 22, letterSpacing: -0.35, color: Colors.text },
  tvHeadingSubtitle: { fontFamily: "Inter_400Regular", fontSize: 10, lineHeight: 14, color: Colors.muted },
  tvGroupLabelRow: { marginBottom: -8, marginTop: 6, paddingTop: 0, paddingHorizontal: 0, borderTopWidth: 0 },
  tvGroupLabel: { fontFamily: "Inter_400Regular", fontSize: 10, color: Colors.muted },
  tvGroup: { borderWidth: 0, borderRadius: 0, backgroundColor: "transparent" },
  tvRow: { minHeight: 37.5, gap: 11.5, paddingHorizontal: 10, paddingVertical: 7, marginHorizontal: -10, borderRadius: 7, borderWidth: 1, borderColor: "transparent" },
  tvDividerTop: { borderTopColor: TvTone.divider },
  tvRowIcon: { width: 22, height: 32 },
  tvRowTitle: { fontFamily: "Inter_500Medium", fontSize: 11.5 },
  tvRowMeta: { marginTop: 2, fontFamily: "Inter_400Regular", fontSize: 10, lineHeight: 14, color: Colors.muted },
  tvRowValue: { fontFamily: "Inter_400Regular", fontSize: 11, color: "#B8C1CE" },
  tvButton: { minHeight: 30.5, height: 30.5, borderRadius: 8.5, paddingHorizontal: 11.5 },
  tvSecondaryButton: { borderWidth: 1.5, borderColor: "rgba(238,242,248,0.16)", backgroundColor: "transparent" },
  tvDestructiveButton: { borderWidth: 1.5, borderColor: "transparent", backgroundColor: "transparent" },
  tvButtonText: { fontSize: 10 },
  // Botão branco: o anel claro sumiria nele, então o foco é o contorno azul.
  tvPrimaryFocused: { borderWidth: 1.5, borderColor: Colors.blueBright, transform: [] },
});
