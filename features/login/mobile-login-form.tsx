import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle } from "react-native-svg";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Animated, BackHandler, Easing, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/ui";
import { PORTAL_ORIGIN } from "@/constants/portal";
import { tr } from "@/core/i18n";
import { logTechnicalError } from "@/services/security/sanitize";
import { tf, TV } from "@/features/tv/tv-kit";
import type { ConnectProgress, ConnectPhase, TvLoginMethod } from "@/features/login/tv-login-form";

/**
 * Login do celular e do tablet por código do servidor e por Xtream (Host),
 * no desenho do canvas "ELVANOQ Play" (telas M1 e M2). A tela de ativação
 * (escolha do método) continua a mesma; esta é a tela que vem depois dela.
 */

type Field = "code" | "host" | "username" | "password" | null;

type Props = {
  method: TvLoginMethod;
  onMethod: (method: TvLoginMethod) => void;
  serverCode: string;
  onServerCode: (value: string) => void;
  host: string;
  onHost: (value: string) => void;
  username: string;
  onUsername: (value: string) => void;
  password: string;
  onPassword: (value: string) => void;
  showPassword: boolean;
  onTogglePassword: () => void;
  loading: boolean;
  progress: ConnectProgress;
  onConnect: () => void;
  onCancel: () => void;
  onBack: () => void;
  savedCount: number;
  onOpenSaved: () => void;
  refs: {
    code: RefObject<TextInput | null>;
    host: RefObject<TextInput | null>;
    username: RefObject<TextInput | null>;
    password: RefObject<TextInput | null>;
  };
};

const WORDMARK = require("@/assets/images/brand/ELVANOQ_wordmark_white_transparent.png");
const BACKDROP = require("@/assets/images/brand/ELVANOQ_login_mobile_backdrop_v5.jpg");
const MARK = require("@/assets/images/brand/ELVANOQ_mark.png");
const PHASE_PERCENT: Record<ConnectPhase, number> = { idle: 0, server: 25, account: 55, catalog: 80 };

export function MobileLoginForm(props: Props) {
  const { method, loading, progress } = props;
  const insets = useSafeAreaInsets();
  const [focused, setFocused] = useState<Field>(null);
  const code = method === "xtream-code";
  const percent = PHASE_PERCENT[progress.phase];

  // Voltar do Android: cancela a conexão ou volta à ativação.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (loading) props.onCancel();
      else props.onBack();
      return true;
    });
    return () => sub.remove();
  }, [loading, props]);

  const field = (name: Exclude<Field, null>) => ({
    focused: focused === name,
    onFocus: () => setFocused(name),
    onBlur: () => setFocused((current) => (current === name ? null : current)),
  });

  const openPortal = () => {
    void Linking.openURL(`${PORTAL_ORIGIN}/adicionar-lista/`).catch((error) => logTechnicalError("Login/openPortal", error));
  };

  return (
    <View style={styles.screen}>
      <Image source={BACKDROP} contentFit="cover" contentPosition="top" style={styles.backdrop} />
      <LinearGradient colors={["rgba(8,11,17,0.3)", "rgba(8,11,17,0.6)", TV.bg]} locations={[0, 0.45, 1]} style={styles.backdropVeil} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.flex}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.content, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 24 }]}
        >
          <View style={styles.column}>
            <View style={styles.header}>
              {loading ? (
                <Pressable accessibilityRole="button" onPress={props.onCancel} hitSlop={12} style={styles.cancel}>
                  <AppText style={styles.cancelText}>Cancelar</AppText>
                </Pressable>
              ) : (
                <Pressable accessibilityRole="button" onPress={props.onBack} hitSlop={12} style={styles.cancel}>
                  <AppText style={styles.cancelText}>Cancelar</AppText>
                </Pressable>
              )}
              {!loading && props.savedCount > 0 ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Abrir listas salvas" onPress={props.onOpenSaved} hitSlop={10} style={({ pressed }) => [styles.savedLink, pressed && styles.pressed]}>
                  <AppText style={styles.savedLinkText}>{tf("Listas salvas · {0}", props.savedCount)}</AppText>
                </Pressable>
              ) : null}
            </View>

            {loading ? (
              <StepsCard progress={progress} percent={percent} />
            ) : (
              <>
                <Image source={WORDMARK} contentFit="contain" contentPosition="left" accessibilityLabel="ELVANOQ Play" style={styles.logo} />
                <AppText style={styles.title}>Entre na sua lista</AppText>
                <AppText style={styles.subtitle}>{code ? "Use o código, o usuário e a senha que a sua revenda enviou." : "Informe o host Xtream com a porta, o usuário e a senha."}</AppText>

                <View accessibilityRole="tablist" style={styles.tabs}>
                  <Tab label="Código do servidor" active={code} disabled={loading} onPress={() => props.onMethod("xtream-code")} />
                  <Tab label="Xtream por Host" active={!code} disabled={loading} onPress={() => props.onMethod("xtream")} />
                </View>

                {code ? (
                  <View style={styles.fields}>
                    <Input {...field("code")} inputRef={props.refs.code} label="Código do servidor" value={props.serverCode} onChangeText={props.onServerCode} placeholder="Ex.: pfast" strong editable={!loading} onSubmitEditing={() => props.refs.username.current?.focus()} />
                    <View style={styles.pair}>
                      <Input {...field("username")} inputRef={props.refs.username} label="Usuário" value={props.username} onChangeText={props.onUsername} placeholder="Seu usuário" style={styles.half} editable={!loading} onSubmitEditing={() => props.refs.password.current?.focus()} />
                      <Input {...field("password")} inputRef={props.refs.password} label="Senha" value={props.password} onChangeText={props.onPassword} placeholder="Sua senha" secure={!props.showPassword} style={styles.half} editable={!loading} onSubmitEditing={props.onConnect}
                        trailing={<EyeButton shown={props.showPassword} onPress={props.onTogglePassword} />} />
                    </View>
                  </View>
                ) : (
                  <View style={styles.fields}>
                    <Input {...field("host")} inputRef={props.refs.host} label="Endereço do servidor" value={props.host} onChangeText={props.onHost} placeholder="Ex.: http://servidor.com:8080" keyboardType="url" editable={!loading} onSubmitEditing={() => props.refs.username.current?.focus()}
                      trailing={<ProtocolChip host={props.host} />} />
                    <View style={styles.pair}>
                      <Input {...field("username")} inputRef={props.refs.username} label="Usuário" value={props.username} onChangeText={props.onUsername} placeholder="Seu usuário" style={styles.half} editable={!loading} onSubmitEditing={() => props.refs.password.current?.focus()} />
                      <Input {...field("password")} inputRef={props.refs.password} label="Senha" value={props.password} onChangeText={props.onPassword} placeholder="Sua senha" secure={!props.showPassword} style={styles.half} editable={!loading} onSubmitEditing={props.onConnect}
                        trailing={<EyeButton shown={props.showPassword} onPress={props.onTogglePassword} />} />
                    </View>
                  </View>
                )}
                <ConnectButton loading={loading} percent={percent} onPress={props.onConnect} />
              </>
            )}

            <View style={styles.footer}>
              {loading ? (
                <AppText style={styles.footerText}>Se algo falhar, o app mostra o motivo e o que fazer.</AppText>
              ) : (
                <>
                  <AppText style={styles.footerText}>Os dados ficam só neste aparelho</AppText>
                  <Pressable accessibilityRole="link" accessibilityLabel="Cadastrar pelo Portal" onPress={openPortal} hitSlop={10} style={({ pressed }) => pressed && styles.pressed}>
                    <AppText style={styles.footerLink}>Cadastrar pelo Portal</AppText>
                  </Pressable>
                </>
              )}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function Tab({ label, active, disabled, onPress }: { label: string; active: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: active }} disabled={disabled} onPress={onPress} style={[styles.tab, active && styles.tabActive]}>
      <AppText style={[styles.tabText, active && styles.tabTextActive]}>{label}</AppText>
    </Pressable>
  );
}

type InputProps = {
  inputRef: RefObject<TextInput | null>;
  icon?: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  focused: boolean;
  onFocus: () => void;
  onBlur: () => void;
  secure?: boolean;
  strong?: boolean;
  compact?: boolean;
  editable?: boolean;
  keyboardType?: "default" | "url";
  trailing?: ReactNode;
  onSubmitEditing?: () => void;
  style?: StyleProp<ViewStyle>;
};

function Input({ inputRef, label, value, onChangeText, placeholder, focused, onFocus, onBlur, secure, strong, editable = true, keyboardType, trailing, onSubmitEditing, style }: InputProps) {
  return (
    <View style={style}>
      <AppText style={styles.inputLabel}>{label}</AppText>
      <Pressable onPress={() => inputRef.current?.focus()} style={[styles.input, focused && styles.inputFocused]}>
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          placeholder={tr(placeholder)}
          placeholderTextColor={TV.dim}
          secureTextEntry={secure}
          autoCapitalize="none"
          autoCorrect={false}
          editable={editable}
          keyboardType={keyboardType === "url" ? "url" : "default"}
          returnKeyType="next"
          onSubmitEditing={onSubmitEditing}
          onFocus={onFocus}
          onBlur={onBlur}
          accessibilityLabel={label}
          style={[styles.inputText, strong && styles.inputStrong]}
        />
        {trailing}
      </Pressable>
    </View>
  );
}

function EyeButton({ shown, onPress }: { shown: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={shown ? "Ocultar senha" : "Mostrar senha"} onPress={onPress} hitSlop={6} style={styles.eye}>
      <Ionicons name={shown ? "eye-off-outline" : "eye-outline"} size={20} color={TV.muted} />
    </Pressable>
  );
}

function ProtocolChip({ host }: { host: string }) {
  const value = host.trim().toLowerCase();
  if (!value) return null;
  const https = value.startsWith("https://");
  return (
    <View style={[styles.proto, !https && styles.protoPlain]}>
      <AppText style={[styles.protoText, !https && { color: TV.muted }]}>{https ? "HTTPS" : "HTTP"}</AppText>
    </View>
  );
}

function ConnectButton({ loading, percent, onPress }: { loading: boolean; percent: number; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Conectar" accessibilityState={{ busy: loading }} disabled={loading} onPress={onPress} style={({ pressed }) => [styles.connect, loading && styles.connectBusy, pressed && styles.pressed]}>
      {loading ? (
        <>
          <View style={[styles.connectFill, { width: `${percent}%` }]} />
          <AppText style={styles.connectBusyText}>{tf("Conectando… {0}%", percent)}</AppText>
        </>
      ) : (
        <>
          <AppText style={styles.connectText}>Conectar</AppText>
        </>
      )}
    </Pressable>
  );
}

type StepState = "done" | "active" | "pending";

function StepsCard({ progress, percent }: { progress: ConnectProgress; percent: number }) {
  const order: ConnectPhase[] = ["server", "account", "catalog"];
  const at = order.indexOf(progress.phase);
  const state = (index: number): StepState => (at < 0 ? "pending" : index < at ? "done" : index === at ? "active" : "pending");
  const seconds = progress.serverMs != null ? (progress.serverMs / 1000).toFixed(1).replace(".", ",") : null;
  const expiry = progress.expiry && progress.expiry !== "Ilimitado" && progress.expiry !== "Não informado"
    ? tf("Vence em {0}", progress.expiry)
    : progress.expiry === "Ilimitado" ? tr("Sem vencimento") : "";
  const screens = progress.screens ? tf(progress.screens === 1 ? "{0} tela" : "{0} telas", progress.screens) : "";
  const accountDetail = [expiry, screens].filter(Boolean).join(" · ");
  return (
    <View style={styles.steps}>
      <View style={styles.stepsHead}>
        <View style={styles.miniRing}>
          <Svg width={96} height={96} viewBox="0 0 96 96" style={[StyleSheet.absoluteFill, { transform: [{ rotate: "-90deg" }] }]}>
            <Circle cx={48} cy={48} r={44} fill="none" stroke="rgba(238,242,248,0.08)" strokeWidth={2} />
            <Circle cx={48} cy={48} r={44} fill="none" stroke={TV.text} strokeWidth={2.5} strokeLinecap="round" strokeDasharray={276.46} strokeDashoffset={276.46 * (1 - percent / 100)} />
          </Svg>
          <Image source={MARK} contentFit="contain" style={styles.miniMark} />
        </View>
        <AppText style={styles.stepsTitle}>Preparando sua lista</AppText>
        <AppText style={styles.stepsPercent}>{tf("Conectando… {0}%", percent)}</AppText>
      </View>
      <Step state={state(0)} title="Servidor encontrado" detail={state(0) === "done" && seconds ? tf("Respondeu em {0} s", seconds) : state(0) === "active" ? "Procurando o servidor…" : ""} />
      <Step state={state(1)} title="Conta ativa" detail={state(1) === "done" ? accountDetail : state(1) === "active" ? "Conferindo a conta…" : ""} />
      <Step state={state(2)} title="Carregando o catálogo" detail={state(2) === "active" ? "Canais, filmes e séries" : ""} bar={state(2) === "active"} />
      <Step state="pending" title="Abrir o Início" />
    </View>
  );
}

function Step({ state, title, detail, bar }: { state: StepState; title: string; detail?: string; bar?: boolean }) {
  return (
    <View style={styles.step}>
      {state === "done" ? (
        <View style={styles.stepIcon}><Ionicons name="checkmark" size={18} color={TV.success} /></View>
      ) : state === "active" ? (
        <View style={styles.stepIcon}><View style={styles.stepSpinner} /></View>
      ) : (
        <View style={styles.stepIcon}><View style={styles.stepPendingDot} /></View>
      )}
      <View style={styles.stepBody}>
        <AppText style={[styles.stepTitle, state === "pending" && { color: TV.muted }]}>{title}</AppText>
        {detail ? <AppText style={styles.stepDetail}>{detail}</AppText> : null}
        {bar ? <LoadingBar /> : null}
      </View>
    </View>
  );
}

function LoadingBar() {
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(x, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [x]);
  return (
    <View style={styles.bar}>
      <Animated.View style={[styles.barFill, { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-110, 300] }) }] }]} />
    </View>
  );
}

const LINK = "#7FB2FF";
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: TV.bg },
  flex: { flex: 1 },
  backdrop: { position: "absolute", left: 0, right: 0, top: 0, height: 340, opacity: 0.5 },
  backdropVeil: { position: "absolute", left: 0, right: 0, top: 0, height: 350 },
  content: { flexGrow: 1, paddingHorizontal: 24, alignItems: "center" },
  column: { flex: 1, width: "100%", maxWidth: 480 },
  header: { height: 32, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  logo: { marginTop: 110, width: 110, height: 16 },
  savedLink: { height: 32, justifyContent: "center" },
  savedLinkText: { fontFamily: TV.regular, fontSize: 13, color: LINK },
  cancel: { height: 32, justifyContent: "center" },
  cancelText: { fontFamily: TV.medium, fontSize: 14, color: TV.muted },
  title: { marginTop: 16, fontFamily: TV.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.55, color: TV.text },
  subtitle: { marginTop: 6, fontFamily: TV.regular, fontSize: 14, lineHeight: 21, color: TV.muted },
  tabs: { marginTop: 24, flexDirection: "row", gap: 24, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: TV.divider },
  tab: { height: 40, paddingBottom: 10, justifyContent: "flex-end", borderBottomWidth: 2, borderBottomColor: "transparent" },
  tabActive: { borderBottomColor: TV.text },
  tabText: { fontFamily: TV.medium, fontSize: 15, color: TV.dim },
  tabTextActive: { fontFamily: TV.semi, color: TV.text },
  fields: { gap: 14, marginTop: 20 },
  pair: { flexDirection: "row", gap: 10 },
  half: { flex: 1 },
  inputLabel: { marginBottom: 7, fontFamily: TV.regular, fontSize: 13, color: TV.dim },
  input: { height: 50, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: "rgba(238,242,248,0.10)", backgroundColor: TV.field },
  inputFocused: { borderWidth: 1.5, borderColor: LINK },
  inputText: { flex: 1, padding: 0, margin: 0, fontFamily: TV.medium, fontSize: 16, lineHeight: 21, color: TV.text },
  inputStrong: { fontFamily: TV.semi, letterSpacing: 0.6 },
  eye: { width: 40, height: 44, marginRight: -8, alignItems: "center", justifyContent: "center" },
  proto: { paddingVertical: 3, paddingHorizontal: 6, borderRadius: 6 },
  protoPlain: {},
  protoText: { fontFamily: TV.bold, fontSize: 11, color: TV.success },
  connect: { height: 52, marginTop: 24, borderRadius: 12, backgroundColor: TV.text, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, overflow: "hidden" },
  connectBusy: { backgroundColor: TV.surface, borderWidth: 1, borderColor: "rgba(238,242,248,0.16)" },
  connectFill: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: "rgba(238,242,248,0.10)" },
  connectText: { fontFamily: TV.semi, fontSize: 16, color: TV.bg },
  connectBusyText: { fontFamily: TV.semi, fontSize: 15, color: TV.text },
  steps: { marginTop: 70 },
  stepsHead: { marginBottom: 14 },
  miniRing: { width: 96, height: 96, alignItems: "center", justifyContent: "center" },
  miniMark: { width: 34, height: 34 },
  stepsTitle: { marginTop: 16, fontFamily: TV.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.55, color: TV.text },
  stepsPercent: { marginTop: 6, fontFamily: TV.regular, fontSize: 14, color: TV.muted },
  step: { flexDirection: "row", alignItems: "flex-start", gap: 14, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(238,242,248,0.07)" },
  stepIcon: { width: 22, height: 22, alignItems: "center", justifyContent: "center" },
  stepSpinner: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: TV.text, borderRightColor: "transparent" },
  stepPendingDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#3A4352" },
  stepBody: { flex: 1, gap: 2, minHeight: 22, justifyContent: "center" },
  stepTitle: { fontFamily: TV.medium, fontSize: 15, color: TV.text },
  stepDetail: { fontFamily: TV.regular, fontSize: 13, color: TV.dim },
  bar: { marginTop: 8, height: 3, borderRadius: 2, backgroundColor: "rgba(238,242,248,0.10)", overflow: "hidden" },
  barFill: { width: 110, height: 3, borderRadius: 2, backgroundColor: TV.text },
  footer: { marginTop: "auto", paddingTop: 24, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  footerText: { fontFamily: TV.regular, fontSize: 12, color: TV.dim },
  footerLink: { fontFamily: TV.medium, fontSize: 12, color: LINK },
  pressed: { opacity: 0.8 },
});
