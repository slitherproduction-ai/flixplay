import { Ionicons } from "@expo/vector-icons";
import { LanguagePicker } from "@/components/language-selector";
import { useLanguageStore } from "@/core/i18n";
import { useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { Colors } from "@/constants/theme";
import { APP_INFO } from "@/constants/app";
import { TVFocusable } from "@/components/tv-focusable";
import { AppText } from "@/components/ui";
import { useSyncStatus } from "@/hooks/useXtreamSync";
import { useTVMode } from "@/hooks/use-tv-mode";
import { useAppStore } from "@/store/useAppStore";
import type { ServerProfile } from "@/store/types";
import { useResponsiveLayout } from "@/hooks/use-responsive-layout";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { maskUsername } from "@/features/login/loginValidation";
import { TvSettingsShell, TvTone, tvFocus } from "@/components/tv-settings-shell";
import { showDialog } from "@/components/app-dialog";

/**
 * Descrição da lista sem expor o Host/DNS do servidor (mesma regra da tela de
 * Listas Salvas do login e do Roku): listas do Portal e por código nunca
 * mostram o endereço resolvido.
 */
function describeServer(server: ServerProfile): string {
  if (server.portalManaged) return `Recebida do Portal · ${server.sourceType === "m3u" ? "M3U" : "Xtream"}`;
  if (server.sourceType === "xtream-code" && server.serverCode) return `Código ${server.serverCode} · ${maskUsername(server.username)}`;
  return `${maskUsername(server.username)} · ${server.sourceType === "m3u" ? "M3U" : "Xtream"}`;
}

function expiryLabel(server?: ServerProfile): string {
  const value = server?.expiryDate?.trim();
  return value && value !== "Não informado" ? value : "Sem data";
}

type StatusTone = "success" | "warning" | "neutral";

/** Traduz o status Xtream e define a cor: só "ativa" aparece em verde. */
function statusInfo(status?: string | null): { label: string; tone: StatusTone } {
  const value = (status ?? "").trim().toLowerCase();
  if (!value) return { label: "Indisponível", tone: "neutral" };
  if (value === "active") return { label: "Ativa", tone: "success" };
  if (value === "expired") return { label: "Expirada", tone: "warning" };
  if (value === "banned") return { label: "Bloqueada", tone: "warning" };
  if (value === "disabled") return { label: "Desativada", tone: "warning" };
  return { label: status ?? "", tone: "neutral" };
}

export default function SettingsScreen() {
  const router = useRouter();
  const tvMode = useTVMode();
  const insets = useSafeAreaInsets();
  const { isTablet, contentPadding, contentMaxWidth } = useResponsiveLayout();
  const { isSyncing, refresh: syncRefresh } = useSyncStatus();
  const servers = useAppStore((state) => state.servers);
  const activeServerId = useAppStore((state) => state.activeServerId);
  const setActiveServer = useAppStore((state) => state.setActiveServer);
  const removeServer = useAppStore((state) => state.removeServer);
  const removeAllServers = useAppStore((state) => state.removeAllServers);
  const logout = useAppStore((state) => state.logout);
  const activeServer = servers.find((server) => server.id === activeServerId);

  const [editingLists, setEditingLists] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const languagePreference = useLanguageStore((state) => state.preference);
  const languageLabel = languagePreference === "en" ? "English" : languagePreference === "pt" ? "Português (Brasil)" : "Automático";

  const handleServer = useCallback((id: string) => {
    setActiveServer(id);
  }, [setActiveServer]);

  const handleLogout = useCallback(() => {
    showDialog(
      "Sair da conta",
      "Deseja desconectar da lista atual? Você precisará entrar novamente.",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Sair",
          style: "destructive",
          onPress: () => {
            logout();
            router.replace("/login");
          },
        },
      ]
    );
  }, [logout, router]);

  const handleDeleteServer = useCallback((id: string, name: string) => {
    const isActive = id === activeServerId;
    showDialog(
      "Excluir lista",
      `Excluir lista "${name}"? As credenciais salvas serão removidas permanentemente.${isActive ? "\n\nEsta é sua lista ativa — você será desconectado." : ""}`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: async () => {
            try {
              await removeServer(id);
              if (isActive) router.replace("/login");
            } catch {
              showDialog("Não foi possível excluir", "Os dados foram preservados. Tente novamente.");
            }
          },
        },
      ]
    );
  }, [activeServerId, removeServer, router]);

  const handleDeleteAllServers = useCallback(() => {
    showDialog(
      "Excluir todas as listas",
      "Todas as listas e credenciais salvas serão removidas permanentemente. Você será desconectado.",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir todas",
          style: "destructive",
          onPress: async () => {
            try {
              await removeAllServers();
              router.replace("/login");
            } catch {
              showDialog("Não foi possível excluir", "Os dados foram preservados. Tente novamente.");
            }
          },
        },
      ]
    );
  }, [removeAllServers, router]);

  const handleAbout = useCallback(() => {
    router.push("/settings/about");
  }, [router]);

  // O andamento aparece na própria linha ("Sincronizando…"); um alerta
  // interrompia a navegação, principalmente no controle remoto.
  const handleSyncIptv = useCallback(() => {
    syncRefresh();
  }, [syncRefresh]);
  const activeStatus = statusInfo(activeServer?.status);

  if (tvMode) {
    return (
      <TvSettingsDashboard
        activeServer={activeServer}
        servers={servers}
        activeServerId={activeServerId}
        isSyncing={isSyncing}
        onSelectServer={handleServer}
        onDeleteServer={handleDeleteServer}
        onDeleteAll={handleDeleteAllServers}
        onAddServer={() => router.push("/server/add")}
        onPlayer={() => router.push("/settings/player")}
        onParental={() => router.push("/settings/parental")}
        onCategories={() => router.push("/settings/categories")}
        onSync={handleSyncIptv}
        onDiagnostics={() => router.push("/settings/diagnostics")}
        onAbout={handleAbout}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          // Edge-to-edge no Android: o conteúdo começa abaixo da barra de status.
          { paddingTop: insets.top + 22 },
          isTablet && { paddingHorizontal: contentPadding, width: "100%", maxWidth: Math.min(contentMaxWidth ?? 760, 760), alignSelf: "center" },
        ]}
      >
        <AppText style={styles.pageTitle}>Ajustes</AppText>
        <AppText style={styles.version}>{APP_INFO.name} {APP_INFO.version}</AppText>

        {/* Lista em uso: nome, origem e a situação numa linha (redesign autoral). */}
        {activeServer ? (
          <View style={styles.accountCard}>
            <View style={styles.accountHeader}>
              <View style={styles.accountAvatar}><AppText style={styles.accountInitial}>{(activeServer.name.trim().charAt(0) || "E").toLocaleUpperCase("pt-BR")}</AppText></View>
              <View style={styles.accountCopy}>
                <AppText numberOfLines={1} style={styles.accountName}>{activeServer.name}</AppText>
                <AppText numberOfLines={1} style={styles.accountMeta}>{describeServer(activeServer)}</AppText>
              </View>
            </View>
            <View style={styles.statusStrip}>
              <StatusItem label="" value={activeStatus.label} tone={activeStatus.tone} dot />
              {expiryLabel(activeServer) !== "Sem data" ? <StatusItem label="" value={`Válida até ${expiryLabel(activeServer)}`} /> : null}
              {activeServer.maxConnections ? <StatusItem label="" value={`${activeServer.activeConnections ?? 0} de ${activeServer.maxConnections} conexões`} /> : null}
            </View>
            {activeServer.serverUrl.startsWith("http://") && !activeServer.portalManaged && activeServer.sourceType !== "xtream-code" ? (
              <View style={styles.httpWarning}><Ionicons name="shield-outline" size={14} color={Colors.amber} /><AppText style={styles.httpWarningText}>Conexão sem criptografia fornecida pelo servidor.</AppText></View>
            ) : null}
            <TVFocusable accessibilityRole="button" accessibilityLabel="Atualizar lista" accessibilityState={{ busy: isSyncing }} disabled={isSyncing} onPress={handleSyncIptv} style={({ pressed }) => [styles.primaryButton, isSyncing && styles.settingsRowDisabled, pressed && styles.pressed]}>
              {isSyncing ? <ActivityIndicator size="small" color={Colors.background} /> : null}
              <AppText style={styles.primaryButtonText}>{isSyncing ? "Sincronizando…" : "Atualizar lista"}</AppText>
            </TVFocusable>
          </View>
        ) : null}

        <GroupLabel
          title="Suas listas"
          action={servers.length > 0 ? { label: editingLists ? "Concluir" : "Editar", onPress: () => setEditingLists((value) => !value) } : undefined}
        />
        <View style={styles.group}>
          {servers.map((server, index) => {
            const active = server.id === activeServerId;
            const expiry = expiryLabel(server);
            return (
              <View key={server.id} style={[styles.listRow, index > 0 && styles.groupDivider]}>
                <TVFocusable
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${server.name}${active ? ", lista ativa" : ""}`}
                  disabled={editingLists}
                  onPress={() => handleServer(server.id)}
                  style={({ pressed }) => [styles.listRowMain, pressed && styles.pressed]}
                >
                  <View style={styles.listRowCopy}>
                    <AppText numberOfLines={1} style={[styles.rowTitle, active && styles.rowTitleActive]}>{server.name}</AppText>
                    <AppText numberOfLines={1} style={styles.rowMeta}>{active ? "Em uso · " : ""}{describeServer(server)}{expiry !== "Sem data" ? ` · Válida até ${expiry}` : ""}</AppText>
                  </View>
                  {active && !editingLists ? <Ionicons name="checkmark" size={20} color={Colors.blueBright} /> : null}
                </TVFocusable>
                {editingLists ? (
                  <TVFocusable
                    accessibilityRole="button"
                    accessibilityLabel={`Excluir lista ${server.name}`}
                    onPress={() => handleDeleteServer(server.id, server.name)}
                    style={({ pressed }) => [styles.deleteButton, pressed && styles.pressed]}
                  >
                    <Ionicons name="trash-outline" size={17} color={Colors.red} />
                    <AppText style={styles.deleteText}>Excluir</AppText>
                  </TVFocusable>
                ) : null}
              </View>
            );
          })}
          <TVFocusable accessibilityRole="button" onPress={() => router.push("/server/add")} style={({ pressed }) => [styles.groupRow, servers.length > 0 && styles.groupDivider, pressed && styles.pressed]}>
            <Ionicons name="add" size={18} color={Colors.blueBright} />
            <AppText style={[styles.rowTitle, styles.rowTitleAccent]}>Adicionar lista</AppText>
          </TVFocusable>
          {editingLists && servers.length > 1 ? (
            <TVFocusable accessibilityRole="button" onPress={handleDeleteAllServers} style={({ pressed }) => [styles.groupRow, styles.groupDivider, pressed && styles.pressed]}>
              <Ionicons name="trash-outline" size={17} color={Colors.red} />
              <AppText style={[styles.rowTitle, styles.rowTitleDanger]}>Excluir todas as listas</AppText>
            </TVFocusable>
          ) : null}
        </View>

        <GroupLabel title="Preferências" />
        <View style={styles.group}>
          <GroupRow icon="play-circle-outline" title="Reprodução" subtitle="Controles, salto no vídeo e formato" onPress={() => router.push("/settings/player")} />
          <GroupRow icon="swap-horizontal-outline" title="Smart Connection" subtitle="DNS e diagnóstico de conexão" onPress={() => router.push("/settings/smart-connection" as never)} divider />
          <GroupRow icon="lock-closed-outline" title="Controle parental" subtitle="PIN e categorias protegidas" onPress={() => router.push("/settings/parental")} divider />
          <GroupRow icon="eye-outline" title="Categorias visíveis" subtitle="Escolha o que aparece nas listas" onPress={() => router.push("/settings/categories")} divider />
          <GroupRow icon="globe-outline" title="Idioma" value={languageLabel} onPress={() => setLanguageOpen(true)} divider />
        </View>
        {languageOpen ? <LanguagePicker tv={false} onClose={() => setLanguageOpen(false)} /> : null}

        <GroupLabel title="Suporte" />
        <View style={styles.group}>
          {!activeServer ? <GroupRow icon="refresh" title="Atualizar lista" subtitle={isSyncing ? "Sincronizando…" : "Canais, filmes e séries"} onPress={handleSyncIptv} disabled={isSyncing} loading={isSyncing} /> : null}
          <GroupRow icon="pulse-outline" title="Diagnóstico" subtitle="Conexão, catálogo e cache" onPress={() => router.push("/settings/diagnostics")} divider={!activeServer} />
          <GroupRow icon="information-circle-outline" title="Sobre o aplicativo" value={APP_INFO.version} onPress={handleAbout} divider />
        </View>

        <View style={styles.logoutWrap}>
          <TVFocusable accessibilityRole="button" accessibilityLabel="Sair da conta" onPress={handleLogout} style={({ pressed }) => [styles.groupRow, styles.logoutRow, pressed && styles.pressed]}>
            <Ionicons name="log-out-outline" size={18} color="#FF8A8A" />
            <AppText style={[styles.rowTitle, styles.rowTitleDanger]}>Sair da conta</AppText>
          </TVFocusable>
        </View>
      </ScrollView>
    </View>
  );
}

/** Título de seção (texto normal, linha fina acima) com ação opcional à direita. */
function GroupLabel({ title, action }: { title: string; action?: { label: string; onPress: () => void } }) {
  return (
    <View style={styles.groupLabelRow}>
      <AppText style={styles.groupLabel}>{title}</AppText>
      {action ? (
        <TVFocusable accessibilityRole="button" onPress={action.onPress} hitSlop={10} style={({ pressed }) => [styles.groupAction, pressed && styles.pressed]}>
          <AppText style={styles.groupActionText}>{action.label}</AppText>
        </TVFocusable>
      ) : null}
    </View>
  );
}

function GroupRow({ icon, title, subtitle, value, onPress, disabled = false, loading = false, divider = false }: { icon: keyof typeof Ionicons.glyphMap; title: string; subtitle?: string; value?: string; onPress: () => void; disabled?: boolean; loading?: boolean; divider?: boolean }) {
  return (
    <TVFocusable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled, busy: loading }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.groupRow, divider && styles.groupDivider, pressed && styles.pressed]}>
      <Ionicons name={icon} size={18} color={Colors.muted} />
      <View style={styles.listRowCopy}>
        <AppText style={styles.rowTitle}>{title}</AppText>
        {subtitle ? <AppText numberOfLines={1} style={styles.rowMeta}>{subtitle}</AppText> : null}
      </View>
      {value ? <AppText numberOfLines={1} style={styles.rowValue}>{value}</AppText> : null}
      {loading ? <ActivityIndicator size="small" color={Colors.blueBright} /> : <Ionicons name="chevron-forward" size={16} color="#5A6577" />}
    </TVFocusable>
  );
}

function TvSettingsDashboard({
  activeServer,
  servers,
  activeServerId,
  isSyncing,
  onSelectServer,
  onDeleteServer,
  onDeleteAll,
  onAddServer,
  onPlayer,
  onParental,
  onCategories,
  onSync,
  onDiagnostics,
  onAbout,
  onLogout,
}: {
  activeServer?: ServerProfile;
  servers: ServerProfile[];
  activeServerId: string;
  isSyncing: boolean;
  onSelectServer: (id: string) => void;
  onDeleteServer: (id: string, name: string) => void;
  onDeleteAll: () => void;
  onAddServer: () => void;
  onPlayer: () => void;
  onParental: () => void;
  onCategories: () => void;
  onSync: () => void;
  onDiagnostics: () => void;
  onAbout: () => void;
  onLogout: () => void;
}) {
  // As outras seções (Reprodução, Controle parental…) estão no menu à
  // esquerda (TvSettingsShell); aqui fica só o que é das listas.
  void onPlayer; void onParental; void onCategories; void onDiagnostics; void onAbout; void onLogout;
  const status = activeServer ? statusInfo(activeServer.status) : null;
  return (
    <TvSettingsShell current="lists">
      {/* Canvas AjustesAutoralTV: "Lista em uso" e "Suas listas" lado a lado. */}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.tvPane}>
        <View style={styles.tvColumns}>
          <View style={styles.tvColumn}>
            <AppText style={styles.tvLabel}>Lista em uso</AppText>
            {activeServer && status ? (
              <>
                <View style={styles.tvUsing}>
                  <View style={styles.tvAvatar}><AppText style={styles.tvAvatarText}>{(activeServer.name.trim()[0] ?? "L").toUpperCase()}</AppText></View>
                  <View style={styles.tvUsingCopy}>
                    <AppText numberOfLines={1} style={styles.tvUsingName}>{activeServer.name}</AppText>
                    <AppText numberOfLines={1} style={styles.tvUsingMeta}>{describeServer(activeServer)}</AppText>
                  </View>
                </View>
                <View style={styles.tvStatusRow}>
                  <View style={styles.tvStatusItem}>
                    <View style={[styles.tvDot, status.tone === "warning" && styles.tvDotWarn]} />
                    <AppText style={styles.tvStatusOn}>{status.label}</AppText>
                  </View>
                  <AppText style={styles.tvStatusText}>{`Válida até ${expiryLabel(activeServer)}`}</AppText>
                  {activeServer.maxConnections ? (
                    <AppText style={styles.tvStatusText}>{`${activeServer.activeConnections ?? 0} de ${activeServer.maxConnections} conexões`}</AppText>
                  ) : null}
                </View>
              </>
            ) : (
              <AppText style={styles.tvUsingMeta}>Nenhuma lista em uso.</AppText>
            )}
            <View style={styles.tvButtons}>
              <TVFocusable accessibilityRole="button" accessibilityLabel="Atualizar lista" disabled={isSyncing} onPress={onSync} focusStyle={styles.tvPrimaryFocused} style={[styles.tvPill, styles.tvPillPrimary, isSyncing && styles.settingsRowDisabled]}>
                {isSyncing ? <ActivityIndicator size="small" color={Colors.background} /> : null}
                <AppText style={[styles.tvPillText, styles.tvPillPrimaryText]}>{isSyncing ? "Atualizando…" : "Atualizar lista"}</AppText>
              </TVFocusable>
            </View>
          </View>
          <View style={styles.tvColumn}>
            <View style={styles.tvSection}>
              <AppText style={styles.tvLabel}>Suas listas</AppText>
              <View style={styles.tvServerList}>
                {servers.map((server, index) => {
                  const active = server.id === activeServerId;
                  return (
                    <View key={server.id} style={[styles.tvServerLine, index > 0 && styles.tvServerDivider]}>
                      <TVFocusable accessibilityRole="button" accessibilityLabel={active ? `${server.name}, em uso` : `Usar a lista ${server.name}`} accessibilityState={{ selected: active }} onPress={() => onSelectServer(server.id)} focusStyle={tvFocus.ring} style={styles.tvServerItem}>
                        <View style={styles.tvServerCopy}>
                          <AppText numberOfLines={1} style={[styles.tvServerName, active && styles.tvServerNameActive]}>{server.name}</AppText>
                          <AppText numberOfLines={1} style={styles.tvServerMeta}>{active ? `Em uso · ${describeServer(server)}` : describeServer(server)}</AppText>
                        </View>
                        {active ? <Ionicons name="checkmark" size={13} color={Colors.green} /> : null}
                      </TVFocusable>
                      <TVFocusable accessibilityRole="button" accessibilityLabel={`Excluir lista ${server.name}`} onPress={() => onDeleteServer(server.id, server.name)} focusStyle={styles.tvDeleteFocused} style={styles.tvServerDelete}>
                        <Ionicons name="trash-outline" size={12} color={Colors.muted} />
                      </TVFocusable>
                    </View>
                  );
                })}
                <TVFocusable accessibilityRole="button" accessibilityLabel="Adicionar lista" onPress={onAddServer} focusStyle={tvFocus.ring} style={[styles.tvAddRow, servers.length > 0 && styles.tvServerDivider]}>
                  <Ionicons name="add" size={13} color={Colors.blueBright} />
                  <AppText style={styles.tvAddText}>Adicionar lista</AppText>
                </TVFocusable>
              </View>
              {servers.length > 1 ? (
                <TVFocusable accessibilityRole="button" accessibilityLabel="Excluir todas as listas" onPress={onDeleteAll} focusStyle={tvFocus.ring} style={styles.tvDeleteAll}>
                  <Ionicons name="trash-outline" size={11} color={TvTone.danger} />
                  <AppText style={styles.tvDeleteAllText}>Excluir todas as listas</AppText>
                </TVFocusable>
              ) : null}
            </View>
          </View>
        </View>
        <AppText style={styles.tvKeysHint}>▲▼ menu · ▶ conteúdo · OK escolher</AppText>
      </ScrollView>
    </TvSettingsShell>
  );
}


function StatusItem({ label, value, tone = "neutral", dot = false }: { label: string; value: string | number; tone?: StatusTone; dot?: boolean }) {
  return (
    <View style={styles.statusItem}>
      {label ? <AppText style={styles.statusLabel}>{label}</AppText> : null}
      {dot ? <View style={[styles.statusDot, tone === "success" ? styles.statusDotOk : tone === "warning" ? styles.statusDotWarn : null]} /> : null}
      <AppText numberOfLines={1} style={[styles.statusValue, tone === "success" && styles.statusValueSuccess, tone === "warning" && styles.statusValueWarning]}>{value}</AppText>
    </View>
  );
}

const L = "rgba(238,242,248,0.10)";
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  content: { paddingHorizontal: 24, paddingBottom: 48 },
  pageTitle: { fontFamily: "Inter_700Bold", fontSize: 28, lineHeight: 34, letterSpacing: -0.6, color: Colors.text },
  version: { marginTop: 4, fontSize: 13, color: Colors.muted },

  accountCard: { marginTop: 30 },
  accountHeader: { flexDirection: "row", alignItems: "center", gap: 14 },
  accountAvatar: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 13, backgroundColor: "#1A2333" },
  accountInitial: { fontFamily: "Inter_700Bold", fontSize: 20, color: Colors.text },
  accountCopy: { flex: 1, minWidth: 0 },
  accountName: { fontFamily: "Inter_600SemiBold", fontSize: 18, color: Colors.text },
  accountMeta: { marginTop: 2, fontSize: 13, color: Colors.muted },
  statusStrip: { marginTop: 16, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 14, rowGap: 6 },
  statusItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  statusLabel: { fontSize: 12, color: Colors.muted },
  statusValue: { fontSize: 14, color: "#B8C1CE" },
  statusValueSuccess: { color: Colors.text },
  statusValueWarning: { color: Colors.amber },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Colors.muted },
  statusDotOk: { backgroundColor: Colors.green },
  statusDotWarn: { backgroundColor: Colors.amber },
  httpWarning: { marginTop: 12, flexDirection: "row", alignItems: "center", gap: 7 },
  httpWarningText: { flex: 1, fontSize: 12, color: Colors.amber },
  primaryButton: { marginTop: 18, alignSelf: "flex-start", height: 42, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, backgroundColor: Colors.text },
  primaryButtonText: { fontFamily: "Inter_600SemiBold", fontSize: 14, color: Colors.background },

  groupLabelRow: { marginTop: 32, paddingTop: 22, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: L, flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" },
  groupLabel: { fontSize: 13, color: Colors.muted },
  groupAction: { paddingVertical: 4, paddingHorizontal: 2 },
  groupActionText: { fontSize: 13, color: Colors.blueBright },
  group: { marginTop: 6 },
  groupDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(238,242,248,0.07)" },
  groupRow: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 8 },
  listRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  listRowMain: { flex: 1, minHeight: 58, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  listRowCopy: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { fontFamily: "Inter_500Medium", fontSize: 15, color: Colors.text },
  rowTitleActive: { fontFamily: "Inter_600SemiBold" },
  rowTitleAccent: { color: Colors.blueBright },
  rowTitleDanger: { color: "#FF8A8A" },
  rowMeta: { fontSize: 12, color: Colors.muted },
  rowValue: { maxWidth: 170, fontSize: 14, color: Colors.muted },
  rowIcon: {},
  rowIconAccent: {},
  rowIconDanger: {},
  deleteButton: { minHeight: 38, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: "rgba(255,90,95,0.35)" },
  deleteText: { fontFamily: "Inter_600SemiBold", fontSize: 12, color: Colors.red },
  logoutWrap: { marginTop: 24, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: L },
  logoutRow: {},
  settingsRowDisabled: { opacity: 0.55 },
  pressed: { opacity: 0.72 },

  // ─── TV (Listas no canvas AjustesAutoralTV × 0,725) ───
  tvPane: { paddingLeft: 35, paddingRight: 40.5, paddingTop: 29, paddingBottom: 22 },
  tvColumns: { flexDirection: "row", gap: 35 },
  tvColumn: { flex: 1, minWidth: 0 },
  tvLabel: { fontFamily: "Inter_400Regular", fontSize: 10, color: Colors.muted },
  tvUsing: { marginTop: 11.5, flexDirection: "row", alignItems: "center", gap: 10 },
  tvAvatar: { width: 35, height: 35, alignItems: "center", justifyContent: "center", borderRadius: 9.5, backgroundColor: "#1A2333" },
  tvAvatarText: { fontFamily: "Inter_700Bold", fontSize: 14.5, color: Colors.text },
  tvUsingCopy: { flex: 1, minWidth: 0 },
  tvUsingName: { fontFamily: "Inter_600SemiBold", fontSize: 13, color: Colors.text },
  tvUsingMeta: { marginTop: 1.5, fontFamily: "Inter_400Regular", fontSize: 10, color: Colors.muted },
  tvStatusRow: { marginTop: 11.5, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 10, rowGap: 4 },
  tvStatusItem: { flexDirection: "row", alignItems: "center", gap: 4.5 },
  tvDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: Colors.green },
  tvDotWarn: { backgroundColor: Colors.amber },
  tvStatusOn: { fontFamily: "Inter_400Regular", fontSize: 10, color: Colors.text },
  tvStatusText: { fontFamily: "Inter_400Regular", fontSize: 10, color: "#B8C1CE" },
  tvButtons: { marginTop: 13, flexDirection: "row", gap: 7 },
  tvPill: { height: 30.5, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 11.5, borderRadius: 8.5, borderWidth: 1, borderColor: "transparent" },
  tvPillPrimary: { backgroundColor: Colors.text, borderColor: Colors.text },
  tvPillText: { fontFamily: "Inter_600SemiBold", fontSize: 10, color: Colors.text },
  tvPillPrimaryText: { color: Colors.background },
  tvPrimaryFocused: { borderWidth: 1.5, borderColor: Colors.blueBright, transform: [] },
  tvSection: { paddingTop: 16, borderTopWidth: 0.75, borderTopColor: L },
  tvServerList: { marginTop: 4 },
  tvServerLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  tvServerDivider: { borderTopWidth: 0.5, borderTopColor: "rgba(238,242,248,0.07)" },
  tvServerItem: { flex: 1, height: 42, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 6, borderRadius: 7, borderWidth: 1, borderColor: "transparent" },
  tvServerCopy: { flex: 1, minWidth: 0 },
  tvServerName: { fontFamily: "Inter_500Medium", fontSize: 11, color: Colors.text },
  tvServerNameActive: { fontFamily: "Inter_600SemiBold" },
  tvServerMeta: { marginTop: 1.5, fontFamily: "Inter_400Regular", fontSize: 10, color: Colors.muted },
  tvServerDelete: { width: 30, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 7, borderWidth: 1, borderColor: "transparent" },
  tvDeleteFocused: { borderWidth: 1, borderColor: TvTone.ring, backgroundColor: "rgba(255,90,95,0.16)", transform: [] },
  tvAddRow: { height: 36, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 6, borderRadius: 7, borderWidth: 1, borderColor: "transparent" },
  tvAddText: { fontFamily: "Inter_500Medium", fontSize: 11, color: Colors.blueBright },
  tvDeleteAll: { marginTop: 8, alignSelf: "flex-start", height: 28, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, borderRadius: 7, borderWidth: 1, borderColor: "transparent" },
  tvDeleteAllText: { fontFamily: "Inter_500Medium", fontSize: 10, color: TvTone.danger },
  tvKeysHint: { marginTop: 21.75, fontFamily: "Inter_400Regular", fontSize: 10, color: "#7C8797" },
});
