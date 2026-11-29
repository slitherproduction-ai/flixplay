import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, BackHandler, Easing, StyleSheet, View, useWindowDimensions } from "react-native";
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Path, Stop } from "react-native-svg";
import { AppText } from "@/components/ui";
import { tr } from "@/core/i18n";
import { catalogSyncedAtKey } from "@/hooks/useXtreamSync";
import { useAppStore } from "@/store/useAppStore";
import type { ServerProfile } from "@/store/types";

/**
 * "Bem-vindo de volta" (canvas aprovado em 25/11/2026; igual a Roku, LG,
 * Samsung, MSX e Whale): abre com a lista já ativa, no celular, tablet e TV.
 * Centralizado no fundo do login, com o carregamento em volta do símbolo do
 * ELVANOQ Play: anel que avança com as etapas (licença → servidor →
 * catálogo salvo), cometa, órbita e satélite girando. "Tudo pronto" esmaece
 * para o Início. Licença bloqueada vai direto ao Início, onde o aviso de
 * acesso já trata o caso. Voltar leva ao login (trocar de lista). Uma vez por
 * abertura do app.
 */

const BACKDROP_TV = require("@/assets/images/brand/ELVANOQ_login_tv_backdrop_v5.jpg");
const BACKDROP_MOBILE = require("@/assets/images/brand/ELVANOQ_login_mobile_backdrop_v5.jpg");
const MARK = require("@/assets/images/brand/ELVANOQ_mark.png");

const LABELS = ["Confirmando a licença…", "Conectando ao servidor da lista…", "Carregando canais, filmes e séries…", "Tudo pronto"];
const FILLS = [0.12, 0.38, 0.7, 1];
const TIPS_TV = [
  "No ao vivo, aperte → duas vezes para abrir as opções do canal.",
  "Segure OK num canal ou filme para salvar na Minha Lista.",
  "Em Ajustes você esconde as categorias que não usa.",
];
const TIPS_TOUCH = [
  "Toque e segure um canal ou filme para salvar na Minha Lista.",
  "Em Ajustes você esconde as categorias que não usa.",
  "Em Listas salvas você troca de lista com um toque.",
];
/** Tempo mínimo em cada etapa, para o anel não "piscar" quando tudo já está salvo. */
export const WELCOME_STAGE_MS = 380;
const FADE_MS = 420;

let shownThisLaunch = false;
export function shouldShowWelcomeBack(): boolean {
  return !shownThisLaunch;
}

export function welcomeGreeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return "Bom dia,";
  if (hour >= 12 && hour < 18) return "Boa tarde,";
  return "Boa noite,";
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const R = 72;
const C = 2 * Math.PI * R;
const VIEW = 165;
const TIP_MS = 3000;
const TOTALS_MS = 1500;
const A = { text: "#EEF2F8", sub: "#B8C1CE", muted: "#8C97A8", bg: "#080B11" };

/** Último filme ou episódio em andamento desta lista (para "Continuar de onde parou"). */
function lastInProgress(serverId: string) {
  const items = useAppStore.getState().history
    .filter((item) => (!item.serverId || item.serverId === serverId) && item.type !== "live" && item.durationMs > 0)
    .filter((item) => item.positionMs / item.durationMs > 0.03 && item.positionMs / item.durationMs < 0.95)
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return items[0] ?? null;
}

function catalogTotals() {
  const cache = useAppStore.getState().contentCache;
  const live = cache.liveCount ?? cache.liveChannels.length;
  return { live, movies: cache.vodMovies.length, series: cache.seriesList.length };
}

export function WelcomeBack({ server, tvMode }: { server: ServerProfile; tvMode: boolean }) {
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const portrait = height > width;
  const u = Math.max(0.82, Math.min(1.8, portrait ? width / 430 : Math.min(width / 960, height / 540)));
  const n = (value: number) => Math.round(value * u);
  const ring = n(VIEW);

  const progress = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const intro = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const iris = useRef(new Animated.Value(0)).current;
  const tipFade = useRef(new Animated.Value(0)).current;
  const totalsAnim = useRef(new Animated.Value(0)).current;
  const [stage, setStage] = useState(0);
  const [k, setK] = useState(0);
  const leaving = useRef(false);
  const tips = tvMode ? TIPS_TV : TIPS_TOUCH;
  // Cada abertura começa numa dica diferente: as que a pessoa ainda não viu aparecem primeiro.
  const tipStart = useMemo(() => {
    const prefs = useAppStore.getState().preferences;
    const start = Number(prefs["welcomeTipStart"] ?? 0) || 0;
    useAppStore.getState().setPreference("welcomeTipStart", (start + 1) % 1000);
    return start;
  }, []);
  const [tipIndex, setTipIndex] = useState(tipStart);
  const greeting = useMemo(() => welcomeGreeting(), []);
  const resume = useMemo(() => lastInProgress(server.id), [server.id]);
  const totals = useMemo(() => catalogTotals(), []);

  useEffect(() => {
    shownThisLaunch = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (fn: () => void, ms: number) => { timers.push(setTimeout(fn, ms)); };
    const spinLoop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 2600, easing: Easing.linear, useNativeDriver: true }));
    spinLoop.start();
    Animated.timing(intro, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const totalsId = totalsAnim.addListener(({ value }) => setK(value));

    const go = (href: "/(tabs)" | "/login") => {
      if (leaving.current) return;
      leaving.current = true;
      router.replace(href);
    };
    const toStage = (value: number) => {
      setStage(value);
      Animated.timing(progress, { toValue: FILLS[value], duration: 360, easing: Easing.out(Easing.quad), useNativeDriver: false }).start();
    };
    toStage(0);
    // Etapas reais do Android: a licença já validada pelo aviso de acesso
    // (bloqueada: o Início mostra o aviso) e o catálogo salvo neste aparelho.
    later(() => {
      if (useAppStore.getState().accessControl.isBlocked) { go("/(tabs)"); return; }
      toStage(1);
      later(() => {
        toStage(2);
        later(() => {
          const synced = Number(useAppStore.getState().preferences[catalogSyncedAtKey(server.id)] ?? 0) > 0;
          // Sem catálogo salvo, o Início baixa a lista com o próprio aviso de sincronização.
          if (!synced) { go("/(tabs)"); return; }
          toStage(3);
          Animated.timing(totalsAnim, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
          later(() => {
            // Saída em íris: o anel se abre e a tela some, direto para o Início.
            Animated.parallel([
              Animated.timing(iris, { toValue: 1, duration: FADE_MS, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
              Animated.timing(fade, { toValue: 0, duration: FADE_MS, easing: Easing.in(Easing.quad), useNativeDriver: true }),
            ]).start(() => go("/(tabs)"));
          }, resume ? TOTALS_MS + 500 : TOTALS_MS);
        }, WELCOME_STAGE_MS);
      }, WELCOME_STAGE_MS);
    }, WELCOME_STAGE_MS);

    const showTip = () => {
      tipFade.setValue(0);
      Animated.sequence([
        Animated.timing(tipFade, { toValue: 1, duration: 300, useNativeDriver: true }),
        Animated.delay(TIP_MS - 600),
        Animated.timing(tipFade, { toValue: 0, duration: 300, useNativeDriver: true }),
      ]).start();
    };
    showTip();
    const tipTimer = setInterval(() => { setTipIndex((i) => i + 1); showTip(); }, TIP_MS);

    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      go("/login");
      return true;
    });
    return () => {
      timers.forEach(clearTimeout);
      clearInterval(tipTimer);
      spinLoop.stop();
      totalsAnim.removeListener(totalsId);
      back.remove();
    };
  }, [fade, intro, iris, progress, resume, router, server.id, spin, tipFade, totalsAnim]);

  const name = server.name?.trim() || "Minha lista";
  const done = stage === 3;
  const rise = { opacity: intro, transform: [{ translateY: intro.interpolate({ inputRange: [0, 1], outputRange: [n(8), 0] }) }] };
  const layer = { position: "absolute" as const, left: 0, top: 0, width: ring, height: ring };
  const count = (value: number) => Math.round(value * k).toLocaleString("pt-BR");
  const totalsText = [
    totals.live ? `${count(totals.live)} ${tr("canais")}` : "",
    totals.movies ? `${count(totals.movies)} ${tr("filmes")}` : "",
    totals.series ? `${count(totals.series)} ${tr("séries")}` : "",
  ].filter(Boolean).join(" · ");
  const pct = Math.round(FILLS[stage] * 100);
  const tipPos = tipIndex % tips.length;
  const remainingMin = resume ? Math.max(1, Math.round((resume.durationMs - resume.positionMs) / 60000)) : 0;

  return (
    <Animated.View style={[styles.screen, { opacity: fade }]} accessibilityLiveRegion="polite" accessibilityLabel={`${tr("Bem-vindo de volta")}. ${tr(LABELS[stage])}`}>
      <Image source={portrait ? BACKDROP_MOBILE : BACKDROP_TV} contentFit="cover" style={[StyleSheet.absoluteFill, styles.backdrop]} />
      <View style={[StyleSheet.absoluteFill, styles.veil]} />
      <View style={[styles.center, { paddingHorizontal: n(24) }]}>
        <Animated.View style={[{ width: ring, height: ring }, { opacity: intro, transform: [{ scale: iris.interpolate({ inputRange: [0, 1], outputRange: [1, 5] }) }] }]}>
          <Svg width={ring} height={ring} viewBox={`0 0 ${VIEW} ${VIEW}`} style={layer}>
            <Circle cx={VIEW / 2} cy={VIEW / 2} r={R} fill="none" stroke="rgba(238,242,248,0.08)" strokeWidth={1.5} />
            <AnimatedCircle
              cx={VIEW / 2} cy={VIEW / 2} r={R} fill="none" stroke={A.text} strokeWidth={2} strokeLinecap="round"
              strokeDasharray={`${C} ${C}`}
              strokeDashoffset={progress.interpolate({ inputRange: [0, 1], outputRange: [C, 0] })}
              transform={`rotate(-90 ${VIEW / 2} ${VIEW / 2})`}
            />
          </Svg>
          {!done ? (
            <Animated.View style={[layer, { transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }]}>
              <Svg width={ring} height={ring} viewBox={`0 0 ${VIEW} ${VIEW}`}>
                <Defs>
                  <SvgGradient id="welcomeComet" x1="0" y1="0" x2="1" y2="0">
                    <Stop offset="0" stopColor={A.text} stopOpacity={0} />
                    <Stop offset="1" stopColor={A.text} stopOpacity={0.6} />
                  </SvgGradient>
                </Defs>
                <Path d={`M${VIEW / 2 - 20} ${VIEW / 2 - R + 2.8} A${R} ${R} 0 0 1 ${VIEW / 2} ${VIEW / 2 - R}`} fill="none" stroke="url(#welcomeComet)" strokeWidth={2} strokeLinecap="round" />
                <Circle cx={VIEW / 2} cy={VIEW / 2 - R} r={3.2} fill={A.text} />
              </Svg>
            </Animated.View>
          ) : null}
          <View style={{ position: "absolute", left: ring * 0.36, top: ring * 0.36, width: ring * 0.28, height: ring * 0.28 }}>
            <Image source={MARK} contentFit="contain" style={StyleSheet.absoluteFill} accessibilityLabel="ELVANOQ Play" />
          </View>
        </Animated.View>

        <Animated.View style={[styles.copy, rise]}>
          <AppText numberOfLines={1} style={[styles.greeting, { fontSize: n(14), marginTop: n(26) }]}>{`${tr(greeting.replace(/,$/, ""))} · ${name}`}</AppText>
          <AppText style={[styles.title, { fontSize: n(tvMode ? 30 : 26), lineHeight: n(tvMode ? 36 : 32), marginTop: n(6) }]}>Bem-vindo de volta</AppText>
          <AppText style={[styles.status, { fontSize: n(14), marginTop: n(10) }]}>
            {done ? (totalsText || tr("Tudo pronto")) : `${tr(LABELS[stage])} · ${pct}%`}
          </AppText>
          {done && resume ? (
            <Animated.View style={[styles.resume, { marginTop: n(26), padding: n(10), paddingRight: n(16), gap: n(14), borderRadius: n(14), opacity: totalsAnim, transform: [{ translateY: totalsAnim.interpolate({ inputRange: [0, 1], outputRange: [n(10), 0] }) }] }]}>
              {resume.thumbnail ? <Image source={{ uri: resume.thumbnail }} contentFit="cover" style={{ width: n(44), height: n(62), borderRadius: n(7) }} /> : null}
              <View>
                <AppText style={[styles.resumeLabel, { fontSize: n(12) }]}>Continuar de onde parou</AppText>
                <AppText numberOfLines={1} style={[styles.resumeTitle, { fontSize: n(15), marginTop: n(3), maxWidth: n(220) }]}>{`${resume.title} · ${remainingMin} min`}</AppText>
                <View style={[styles.resumeTrack, { marginTop: n(8), width: n(150), height: n(3) }]}>
                  <View style={[styles.resumeFill, { width: `${Math.round((resume.positionMs / resume.durationMs) * 100)}%` }]} />
                </View>
              </View>
            </Animated.View>
          ) : null}
        </Animated.View>
      </View>
      {!done ? (
        <Animated.View style={[styles.tipRow, { bottom: n(tvMode ? 46 : 70), paddingHorizontal: n(36), opacity: tipFade }]}>
          <AppText style={[styles.tipLead, { fontSize: n(12), marginBottom: n(6) }]}>Dica</AppText>
          <AppText style={[styles.tip, { fontSize: n(15), lineHeight: n(22), maxWidth: n(tvMode ? 560 : 320) }]}>{tips[tipPos]}</AppText>
        </Animated.View>
      ) : null}
      {!done ? (
        <View style={[styles.dots, { bottom: n(tvMode ? 26 : 48), gap: n(6) }]}>
          {tips.map((tip, index) => (
            <View key={tip} style={{ height: n(5), borderRadius: n(3), width: index === tipPos ? n(16) : n(5), backgroundColor: index === tipPos ? A.text : "rgba(238,242,248,0.25)" }} />
          ))}
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: A.bg },
  backdrop: { opacity: 0.32 },
  veil: { backgroundColor: "rgba(8,11,17,0.55)" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  copy: { alignItems: "center" },
  greeting: { color: A.muted, textAlign: "center" },
  title: { fontFamily: "Inter_700Bold", color: A.text, letterSpacing: -0.5, textAlign: "center" },
  status: { color: A.sub, textAlign: "center" },
  resume: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "rgba(238,242,248,0.12)", backgroundColor: "rgba(16,21,31,0.85)" },
  resumeLabel: { color: A.muted },
  resumeTitle: { fontFamily: "Inter_600SemiBold", color: A.text },
  resumeTrack: { borderRadius: 2, backgroundColor: "rgba(238,242,248,0.12)", overflow: "hidden" },
  resumeFill: { height: "100%", backgroundColor: A.text },
  tipRow: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  tipLead: { color: A.muted, textAlign: "center" },
  tip: { color: A.sub, textAlign: "center" },
  dots: { position: "absolute", left: 0, right: 0, flexDirection: "row", justifyContent: "center", alignItems: "center" },
});
