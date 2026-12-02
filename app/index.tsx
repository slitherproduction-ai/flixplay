import { Redirect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { Colors } from "@/constants/theme";
import { TVFocusable } from "@/components/tv-focusable";
import { AppText } from "@/components/ui";
import { getStartupScreen } from "@/core/startup/recovery";
import { getSecureStorageStatus, subscribeSecureStorageStatus } from "@/services/security/secureStorage";
import { useAppStore } from "@/store/useAppStore";
import { useTVMode } from "@/hooks/use-tv-mode";
import { WelcomeBack, shouldShowWelcomeBack } from "@/features/login/welcome-back";

// Celular: igual ao splash do sistema (símbolo EP no fundo #03070F), sem troca de tela.
const mobileMark = require("@/assets/images/brand/ELVANOQ_splash_native_mark_v5.png");
const tvSplash = require("@/assets/images/brand/ELVANOQ_splash_tv_v3.png");

function FullScreenSplash() {
  const tvMode = useTVMode();
  if (!tvMode) {
    return (
      <View testID="placeholder-screen" style={styles.mobileSplash}>
        <Image source={mobileMark} contentFit="contain" style={styles.mobileMark} accessibilityLabel="ELVANOQ Play" />
      </View>
    );
  }
  return (
    <View testID="placeholder-screen" style={styles.splash}>
      <Image source={tvSplash} contentFit="cover" style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={styles.splashVeil} />
      <View style={styles.splashLoading}>
        <ActivityIndicator size="small" color={Colors.white} />
      </View>
    </View>
  );
}

export default function Index() {
  const activeServerId = useAppStore((state) => state.activeServerId);
  const servers = useAppStore((state) => state.servers);
  const hasHydrated = useAppStore((state) => state._hasHydrated);
  const setHydrating = useAppStore((state) => state.setHydrating);
  const router = useRouter();
  const tvMode = useTVMode();
  const [timedOut, setTimedOut] = useState(false);
  const [secureStatus, setSecureStatus] = useState(getSecureStorageStatus);

  useEffect(() => {
    return subscribeSecureStorageStatus(setSecureStatus);
  }, []);

  useEffect(() => {
    if (hasHydrated) return;
    const timeout = setTimeout(() => setTimedOut(true), 4000);
    return () => clearTimeout(timeout);
  }, [hasHydrated]);

  const retrySecureStorage = useCallback(() => {
    setTimedOut(false);
    setHydrating();
    void useAppStore.persist.rehydrate();
  }, [setHydrating]);

  const startupScreen = getStartupScreen({
    hydrated: hasHydrated,
    timedOut,
    secureStorageStatus: secureStatus,
  });

  if (startupScreen === "loading") {
    return <FullScreenSplash />;
  }

  if (startupScreen === "recovery") {
    return (
      <View style={styles.splash}>
        <View style={styles.recoveryIcon}>
          <Ionicons name="shield-outline" size={30} color={Colors.blueBright} />
        </View>
        <AppText style={styles.recoveryTitle}>Não foi possível acessar o armazenamento seguro</AppText>
        <AppText style={styles.recoveryBody}>
          Seus dados locais foram preservados. Tente novamente ou informe as credenciais no login.
        </AppText>
        <TVFocusable hasTVPreferredFocus accessibilityRole="button" accessibilityLabel="Tentar novamente" onPress={retrySecureStorage} style={styles.primaryButton}>
          <Ionicons name="refresh" size={17} color={Colors.background} />
          <AppText style={styles.primaryButtonText}>Tentar novamente</AppText>
        </TVFocusable>
        <TVFocusable accessibilityRole="button" accessibilityLabel="Voltar ao login" onPress={() => router.replace("/login")} style={styles.secondaryButton}>
          <AppText style={styles.secondaryButtonText}>Voltar ao login</AppText>
        </TVFocusable>
      </View>
    );
  }

  // Redirect to login if there's no active server, or if the stored activeServerId
  // no longer matches any saved server (e.g. user cleared storage externally).
  const serverExists = servers.some((s) => s.id === activeServerId);
  if (!activeServerId || !serverExists) {
    return <Redirect href="/login" />;
  }

  // "Bem-vindo de volta" (celular, tablet e TV): licença → servidor → catálogo
  // salvo e entra sozinho na lista (uma vez por abertura do app; Voltar leva ao
  // login para trocar de lista).
  if (shouldShowWelcomeBack()) {
    const server = servers.find((s) => s.id === activeServerId);
    if (server) return <WelcomeBack server={server} tvMode={tvMode} />;
  }

  return <Redirect href="/(tabs)" />;
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.background,
    padding: 28,
    gap: 14,
  },
  // Mesmo fundo e tamanho do ícone do splash do Android 12+ (288 dp).
  mobileSplash: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#03070f" },
  mobileMark: { width: 288, height: 288 },
  splashVeil: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(1, 5, 12, 0.08)" },
  splashLoading: { position: "absolute", bottom: 28, alignSelf: "center", width: 30, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 15, backgroundColor: "rgba(0,0,0,0.24)" },
  loadingText: { color: Colors.muted, fontSize: 14 },
  recoveryIcon: { width: 62, height: 62, borderRadius: 31, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(47,123,255,0.12)" },
  recoveryTitle: { color: Colors.text, fontSize: 20, fontWeight: "700", textAlign: "center" },
  recoveryBody: { color: Colors.muted, fontSize: 14, lineHeight: 20, textAlign: "center", maxWidth: 420 },
  primaryButton: { minHeight: 50, minWidth: 230, borderRadius: 25, paddingHorizontal: 22, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderWidth: 1, borderColor: "rgba(255,255,255,0.82)", backgroundColor: Colors.white },
  primaryButtonText: { color: Colors.background, fontSize: 15, fontWeight: "700" },
  secondaryButton: { minHeight: 46, minWidth: 230, borderRadius: 23, paddingHorizontal: 20, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: Colors.border },
  secondaryButtonText: { color: Colors.text, fontSize: 14, fontWeight: "600" },
});
