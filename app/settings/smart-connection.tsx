import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { Group, GroupLabel, GroupRow, PremiumBackdrop, PremiumHeading, PremiumTopBar, premium, usePremiumContentStyle } from "@/components/premium-screen";
import { TvSettingsShell } from "@/components/tv-settings-shell";
import { useTVMode } from "@/hooks/use-tv-mode";
import { useResponsiveLayout } from "@/hooks/use-responsive-layout";
import { useAppStore } from "@/store/useAppStore";
import { DNS_MODE_KEY, parseDnsMode, clearDnsCache } from "@/services/dnsFallback";

const MODES = [
  { label: "Automático", value: "auto", subtitle: "Prioriza o DNS do dispositivo" },
  { label: "Google", value: "google", subtitle: "Resolvedor alternativo do Google" },
  { label: "Cloudflare", value: "cloudflare", subtitle: "Resolvedor alternativo, sem proxy de conteúdo" },
  { label: "Desligado", value: "off", subtitle: "Usa apenas o DNS do dispositivo" },
] as const;

export default function SmartConnectionScreen() {
  const router = useRouter();
  const tvMode = useTVMode();
  const { isTablet } = useResponsiveLayout();
  const mode = parseDnsMode(useAppStore((state) => state.preferences[DNS_MODE_KEY]));
  const setPreference = useAppStore((state) => state.setPreference);
  const contentStyle = usePremiumContentStyle({ tvMode, wide: isTablet }, 820);
  return <TvSettingsShell current="smart-connection"><View style={premium.screen}>
    <PremiumBackdrop />
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={contentStyle}>
      <PremiumTopBar title="Smart Connection" onBack={() => router.back()} />
      <PremiumHeading icon="swap-horizontal-outline" title="Smart Connection" subtitle="Gerencie a resolução de rede sem alterar o DNS do aparelho." />
      <GroupLabel title="Servidor DNS" />
      <Group>
        {MODES.map((option, index) => <GroupRow key={option.value} icon={mode === option.value ? "checkmark-circle-outline" : "ellipse-outline"} title={option.label} subtitle={option.subtitle} divider={index > 0} value={mode === option.value ? "✓" : undefined} accessibilityRole="button" accessibilityState={{ selected: mode === option.value }} chevron={false} onPress={() => { if (mode !== option.value) { clearDnsCache(); setPreference(DNS_MODE_KEY, option.value); } }} />)}
      </Group>
      <GroupLabel title="Diagnóstico" />
      <Group>
        <GroupRow icon="pulse-outline" title="Diagnóstico" subtitle="Conexão, catálogo e cache" onPress={() => router.push("/settings/diagnostics")} />
        <GroupRow divider icon="refresh-outline" title="Restaurar configurações padrão" subtitle="Limpa o cache DNS e retorna ao modo automático" onPress={() => { clearDnsCache(); setPreference(DNS_MODE_KEY, "auto"); }} />
      </Group>
    </ScrollView>
  </View></TvSettingsShell>;
}
