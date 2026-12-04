import { noteServerDate, noteServerTimestamp, serverNow } from "@/services/serverClock";
import { diagnoseListConnection } from "@/services/connectionDiagnosis";
import { Platform } from "react-native";
import { appLocale } from "@/core/i18n";
import type { ChannelItem, EpgProgram, SeriesItem, ServerProfile, VodMovie } from "@/store/types";
import { logTechnicalError } from "@/services/security/sanitize";
import { markDnsFailure, prewarmHost, readDnsMode, rewriteWithIp, shouldUseIp } from "@/services/dnsFallback";

export interface XtreamCategory {
  category_id: string;
  category_name: string;
  parent_id: number;
}

export interface XtreamUserInfo {
  username?: string;
  password?: string;
  /** 1 / "1" / true = authenticated, 0 / "0" / false = rejected */
  auth?: number | string | boolean;
  status?: string;
  exp_date?: string | null;
  max_connections?: string;
  active_cons?: string;
  allowed_output_formats?: string[];
}

export interface XtreamAuthResponse {
  user_info: XtreamUserInfo | null;
  server_info?: {
    url?: string;
    port?: string;
    https_port?: string;
    server_protocol?: string;
    timestamp_now?: number;
  };
}

export interface XtreamLiveStream {
  /** Posição do canal no painel (o número que o usuário digita no controle). */
  num?: number | string;
  stream_id: number;
  name: string;
  stream_icon: string;
  epg_channel_id?: string;
  category_id: string;
  tv_archive: number;
  tv_archive_duration?: number | string;
  direct_source?: string;
}

export interface XtreamVodStream {
  stream_id: number;
  name: string;
  stream_icon: string;
  rating: string;
  added: string;
  category_id: string;
  container_extension: string;
  plot?: string;
  year?: string;
}

export interface XtreamSeriesStream {
  series_id: number;
  name: string;
  cover: string;
  plot?: string;
  cast?: string;
  rating: string;
  releaseDate?: string;
  category_id: string;
}

export interface XtreamEpgItem {
  id: string;
  title: string;
  start: string;
  end: string;
  start_timestamp: string;
  stop_timestamp: string;
  description?: string;
}

function decodeUtf8Base64(value: string | undefined): string {
  if (!value) return "";
  const trimmed = value.trim();
  if (!trimmed || !/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) || trimmed.length % 4 !== 0) {
    return trimmed;
  }
  try {
    const binary = globalThis.atob(trimmed);
    const bytes = Array.from(binary, (char) =>
      `%${char.charCodeAt(0).toString(16).padStart(2, "0")}`,
    ).join("");
    const decoded = decodeURIComponent(bytes).trim();
    return decoded && /[\p{L}\p{N}]/u.test(decoded) ? decoded : trimmed;
  } catch {
    return trimmed;
  }
}

function parseEpgTimestamp(value: string | undefined, fallback: string): number | null {
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 0) {
    return numeric > 10_000_000_000 ? numeric : numeric * 1000;
  }
  const normalized = fallback.trim().replace(" ", "T");
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatEpgTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString(appLocale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function normalizeEpgListings(
  listings: XtreamEpgItem[],
  nowMs = serverNow(),
): EpgProgram[] {
  return listings
    .map((item): EpgProgram | null => {
      const startTimestamp = parseEpgTimestamp(item.start_timestamp, item.start);
      const endTimestamp = parseEpgTimestamp(item.stop_timestamp, item.end);
      if (startTimestamp === null || endTimestamp === null || endTimestamp <= startTimestamp) {
        return null;
      }
      const isCurrent = nowMs >= startTimestamp && nowMs < endTimestamp;
      const elapsed = nowMs - startTimestamp;
      const duration = endTimestamp - startTimestamp;
      return {
        title: decodeUtf8Base64(item.title) || "Programa sem título",
        description: decodeUtf8Base64(item.description),
        start: formatEpgTime(startTimestamp),
        end: formatEpgTime(endTimestamp),
        startTimestamp,
        endTimestamp,
        isCurrent,
        progress: isCurrent
          ? Math.max(0, Math.min(100, Math.round((elapsed / duration) * 100)))
          : nowMs >= endTimestamp
            ? 100
            : 0,
      };
    })
    .filter((program): program is EpgProgram => program !== null)
    .sort((a, b) => (a.startTimestamp ?? 0) - (b.startTimestamp ?? 0));
}

export function refreshEpgProgress(
  programs: EpgProgram[],
  nowMs = serverNow(),
): EpgProgram[] {
  return programs.map((program) => {
    const start = program.startTimestamp;
    const end = program.endTimestamp;
    if (!start || !end || end <= start) return program;
    const isCurrent = nowMs >= start && nowMs < end;
    return {
      ...program,
      isCurrent,
      progress: isCurrent
        ? Math.max(0, Math.min(100, Math.round(((nowMs - start) / (end - start)) * 100)))
        : nowMs >= end
          ? 100
          : 0,
    };
  });
}

export interface M3uEntry {
  id: string;
  tvgId: string;
  name: string;
  logo: string;
  group: string;
  number: string | null;
  url: string;
  catchupDays?: number;
  catchupSource?: string;
}

export class XtreamApiError extends Error {
  status: number;
  /** Base server URL that was tested — used by the login screen for diagnostics. */
  testedUrl?: string;

  /** Início do corpo que não era JSON (só no login), para reconhecer lista vencida. */
  rawText?: string;

  constructor(message: string, status = 0, testedUrl?: string) {
    super(message);
    this.name = "XtreamApiError";
    this.status = status;
    this.testedUrl = testedUrl;
  }
}

/**
 * Total timeout per individual fetch attempt.
 * IPTV playlists with 5 000–30 000 entries can take 20–40 s over a slow
 * mobile connection, so 40 s is more realistic than the old 15 s limit.
 */
const REQUEST_TIMEOUT_MS = 40000;
const LARGE_CATALOG_TIMEOUT_MS = 120000;

/**
 * Full VOD/series payloads are commonly much larger than the live catalogue.
 * Keeping the authentication/category timeout short still gives fast feedback,
 * while large catalogue actions get enough time on entry-level TV devices and
 * slower providers.
 */
export function getXtreamRequestTimeoutMs(action?: string): number {
  return action === "get_vod_streams" || action === "get_series"
    ? LARGE_CATALOG_TIMEOUT_MS
    : REQUEST_TIMEOUT_MS;
}

/**
 * User-Agent widely accepted by IPTV servers.
 * Many providers block generic browser / Expo UA strings.
 */
const XTREAM_HEADERS: Record<string, string> = {
  "User-Agent": "IPTVSmartersPro/3.1.5",
  Accept: "application/json, text/plain, */*",
};

/**
 * Builds the sole Xtream API endpoint from the configured Host/DNS.
 * The configured protocol and explicit port are retained verbatim; credentials
 * live only in the encoded query string and are never used for diagnostics.
 */
export function buildXtreamApiUrl(
  profile: ServerProfile,
  action?: string,
  params: Record<string, string> = {},
) {
  const base = profile.serverUrl.replace(/\/+$/, "");
  const query = new URLSearchParams({
    username: profile.username,
    password: profile.password,
    ...params,
  });
  if (action) query.set("action", action);
  return `${base}/player_api.php?${query.toString()}`;
}

/**
 * Returns only transport candidates that preserve the provider's intent.
 * HTTPS is never downgraded. An explicitly configured HTTP endpoint remains
 * first, with HTTPS as an optional fallback on the same host, port and path.
 */
export function getSafeTransportCandidates(url: string): string[] {
  if (!url.startsWith("http://")) return [url];
  return [url, `https://${url.slice("http://".length)}`];
}

/** Fetch with an independent AbortController timeout so retries get a fresh clock. */
async function timedFetch(
  url: string,
  ms: number,
  externalSignal?: AbortSignal,
  extraHeaders?: Record<string, string>,
): Promise<Response> {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), ms);
  const abortFromCaller = () => ctrl.abort();
  externalSignal?.addEventListener("abort", abortFromCaller, { once: true });
  try {
    const headers = extraHeaders ? { ...XTREAM_HEADERS, ...extraHeaders } : XTREAM_HEADERS;
    const res = await fetch(url, { headers, signal: ctrl.signal });
    return res;
  } finally {
    clearTimeout(tid);
    externalSignal?.removeEventListener("abort", abortFromCaller);
  }
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

/**
 * Web strategy: connect directly to the provider.
 * Credentials must never be forwarded to third-party CORS proxies. When the
 * browser blocks the request, users should prefer HTTPS or the native app.
 */
async function fetchWebDirect(
  url: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Response> {
  try {
    return await timedFetch(url, timeoutMs, signal);
  } catch (directErr) {
    if (isAbortError(directErr)) {
      throw new XtreamApiError(
        `Host não respondeu (Timeout após ${Math.round(timeoutMs / 1000)}s). Verifique a URL e sua conexão.`,
        0,
      );
    }
    throw new XtreamApiError(
      "Conexão bloqueada pelo navegador (CORS / Mixed Content). " +
        "Tente HTTPS no campo Host, ou use o aplicativo nativo para conexões HTTP.",
      0,
    );
  }
}

/** Returns true when Android itself rejected a configured HTTP connection. */
function isCleartextBlockError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : "";
  return msg.includes("cleartext") || msg.includes("not permitted by network security");
}

/**
 * Native requests intentionally use only the protocol and port supplied by the
 * server code or by the user. Retrying HTTP as HTTPS changes the destination
 * contract and can turn a valid Xtream endpoint into an unrelated 404.
 */
/**
 * DNS alternativo: com o host marcado (falhou pelo DNS do sistema) vai direto
 * pelo IP; numa falha de rede pelo caminho normal, marca e repete pelo IP.
 * Só troca o endereço que o app consulta — a conexão continua saindo do aparelho.
 */
async function fetchNativeWithDnsFallback(url: string, timeoutMs: number, signal?: AbortSignal): Promise<Response> {
  if (shouldUseIp(url)) {
    const viaIp = await rewriteWithIp(url).catch(() => null);
    if (viaIp && !signal?.aborted && readDnsMode() !== "off") {
      try {
        return await timedFetch(viaIp.url, timeoutMs, signal, { Host: viaIp.host });
      } catch (ipErr) {
        if (isAbortError(ipErr) || signal?.aborted) throw ipErr;
        // IP também falhou: tenta o caminho normal uma última vez.
      }
    }
    return timedFetch(url, timeoutMs, signal);
  }
  try {
    const res = await timedFetch(url, timeoutMs, signal);
    prewarmHost(url);
    return res;
  } catch (err) {
    if (isAbortError(err) || signal?.aborted || isCleartextBlockError(err) || readDnsMode() === "off") throw err;
    const viaIp = await rewriteWithIp(url).catch(() => null);
    if (!viaIp || signal?.aborted || readDnsMode() === "off") throw err;
    const res = await timedFetch(viaIp.url, timeoutMs, signal, { Host: viaIp.host });
    if (res.ok) markDnsFailure(url);
    return res;
  }
}

async function fetchNativeWithConfiguredProtocol(
  url: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Response> {
  try {
    return await fetchNativeWithDnsFallback(url, timeoutMs, signal);
  } catch (err) {
    if (isAbortError(err)) {
      throw new XtreamApiError(
        `Host não respondeu (Timeout após ${Math.round(timeoutMs / 1000)}s). Verifique o endereço, a porta e sua conexão.`,
        0,
      );
    }
    if (isCleartextBlockError(err)) {
      throw new XtreamApiError(
        "Tráfego HTTP bloqueado pelo sistema. Esta instalação precisa permitir conexões HTTP para este servidor.",
        0,
      );
    }
    throw new XtreamApiError(
      "Não foi possível alcançar o servidor. Verifique o endereço, a porta e sua conexão.",
      0,
    );
  }
}

function fetchWithConfiguredProtocol(
  url: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Response> {
  return Platform.OS === "web"
    ? fetchWebDirect(url, timeoutMs, signal)
    : fetchNativeWithConfiguredProtocol(url, timeoutMs, signal);
}

function describeXtreamStage(action?: string): string {
  if (!action) return "autenticação";
  const labels: Record<string, string> = {
    get_live_categories: "catálogo de categorias ao vivo",
    get_live_streams: "catálogo de canais",
    get_vod_categories: "catálogo de categorias de filmes",
    get_vod_streams: "catálogo de filmes",
    get_series_categories: "catálogo de categorias de séries",
    get_series: "catálogo de séries",
    get_series_info: "detalhes da série",
    get_vod_info: "detalhes do filme",
    get_short_epg: "EPG",
    get_simple_data_table: "EPG",
  };
  return labels[action] ?? "catálogo";
}

function createSafeEndpointDiagnostic(url: string, status: number): Error {
  try {
    const parsed = new URL(url);
    const port = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
    return new Error(
      // Sem o endereço do servidor: o registro aparece no Diagnóstico e no relatório.
      `protocol=${parsed.protocol.slice(0, -1)} port=${port} path=${parsed.pathname || "/"} status=${status}${status === 0 ? " (sem resposta)" : ""}`,
    );
  } catch {
    return new Error(`endpoint=invalid status=${status}`);
  }
}

/**
 * Xtream clones do not all use the same JSON shape. Standard panels return an
 * array, while some return an object keyed by numeric IDs or wrap the list in
 * `data`, `results`, `streams`, `categories` or `series`.
 */
export function normalizeXtreamList<T>(body: unknown): T[] {
  if (Array.isArray(body)) return body as T[];
  if (!body || typeof body !== "object") return [];

  const record = body as Record<string, unknown>;
  for (const key of ["data", "results", "streams", "categories", "series"]) {
    if (Array.isArray(record[key])) return record[key] as T[];
  }

  const entries = Object.entries(record);
  if (
    entries.length > 0 &&
    entries.every(([key, value]) => /^\d+$/.test(key) && value !== null && typeof value === "object")
  ) {
    return entries
      .sort(([left], [right]) => Number(left) - Number(right))
      .map(([, value]) => value as T);
  }

  return [];
}

/** Parse raw fetch Response into a typed body, throwing XtreamApiError on any anomaly. */
async function parseXtreamResponse<T>(response: Response, action?: string): Promise<T> {
  // Hora do servidor para o guia (relógio do aparelho errado): serverClock.
  try { noteServerDate(response.headers?.get?.("date")); } catch { /* opcional */ }
  if (!response.ok) {
    const stage = describeXtreamStage(action);
    const denied = response.status === 401 || response.status === 403;
    const tlsGatewayFailure = response.status === 502 || response.status === 525 || response.status === 526;
    const msg = response.status === 404
      ? `A rota de ${stage} do servidor Xtream não foi encontrada (HTTP 404). Confirme o Host/DNS, a porta e se o painel fornece /player_api.php.`
      : denied
        ? `O servidor recusou o acesso durante ${stage} (HTTP ${response.status}). Confira o usuário e a senha da lista ou fale com a sua revenda.`
        : tlsGatewayFailure
          ? "O domínio do servidor falhou na conexão segura (TLS/SSL). A autenticação não foi enviada. Use o endereço e a porta Xtream fornecidos pelo provedor ou solicite a correção do certificado."
          : response.status >= 500
            ? `O servidor da lista está fora do ar ou sobrecarregado (HTTP ${response.status}). Tente novamente em alguns minutos.`
            : `${stage.charAt(0).toUpperCase()}${stage.slice(1)} respondeu com status ${response.status}.`;
    throw new XtreamApiError(msg, response.status);
  }

  // Read raw text first — some servers prepend a BOM or extra whitespace
  const text = await response.text();
  // Sem `replace`/`trim`: em listas de dezenas de MB, cada um criaria uma
  // segunda cópia do texto inteiro (pico de memória em Fire TV de 1 GB).
  // JSON.parse já aceita espaços nas pontas; só o BOM precisa ser pulado.
  let start = 0;
  while (start < text.length) {
    const code = text.charCodeAt(start);
    if (code !== 0xfeff && code > 32) break;
    start += 1;
  }

  if (start >= text.length) {
    const error = new XtreamApiError("Servidor retornou resposta vazia.");
    if (!action) error.rawText = "";
    throw error;
  }

  let body: unknown;
  try {
    body = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(start) : text);
  } catch {
    // Login: painéis com avisos do PHP antes do JSON (lista vencida vinha assim).
    const lenient = !action ? jsonInside(text) : undefined;
    if (lenient !== undefined) return lenient as T;
    const error = new XtreamApiError(
      "O servidor respondeu algo que não é uma lista. Confira o endereço do servidor.",
    );
    if (!action) error.rawText = text.slice(start, start + 1000).trim();
    throw error;
  }

  if (body && typeof body === "object" && "error" in body) {
    const raw = (body as Record<string, unknown>).error;
    const message =
      typeof raw === "string" && raw.trim()
        ? raw.trim()
        : "O servidor rejeitou a solicitação.";
    throw new XtreamApiError(message, response.status);
  }

  return body as T;
}

/** Safety net: re-map any unhandled low-level error to XtreamApiError. */
function mapFetchError(err: unknown): never {
  if (err instanceof XtreamApiError) throw err;
  if (isAbortError(err)) {
    throw new XtreamApiError(
      "Host não respondeu (Timeout). Verifique a URL e sua conexão.",
      0,
    );
  }
  const msg =
    err instanceof Error ? err.message.toLowerCase() : "";
  if (
    msg.includes("network request failed") ||
    msg.includes("failed to fetch") ||
    msg.includes("network")
  ) {
    throw new XtreamApiError(
      "Erro de rede. Verifique se o servidor aceita conexões HTTP e sua internet está funcionando.",
      0,
    );
  }
  throw new XtreamApiError("Não foi possível alcançar o servidor Xtream Codes.", 0);
}

async function requestXtream<T>(
  profile: ServerProfile,
  action?: string,
  params: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<T> {
  const url = buildXtreamApiUrl(profile, action, params);
  const timeoutMs = getXtreamRequestTimeoutMs(action);
  try {
    let response: Response;
    try {
      response = await fetchWithConfiguredProtocol(url, timeoutMs, signal);
    } catch (connectionError) {
      // Sem resposta do servidor: diz se é bloqueio de DNS, endereço errado,
      // servidor fora do ar ou aparelho sem internet (connectionDiagnosis).
      if (!signal?.aborted && !(connectionError instanceof XtreamApiError && connectionError.status > 0)) {
        const diagnosis = await diagnoseListConnection(profile.serverUrl).catch(() => null);
        if (diagnosis) throw new XtreamApiError(diagnosis.message, 0, profile.serverUrl);
      }
      throw connectionError;
    }
    return await parseXtreamResponse<T>(response, action);
  } catch (err) {
    logTechnicalError("Xtream", createSafeEndpointDiagnostic(url, err instanceof XtreamApiError ? err.status : 0));
    // Attach the clean base URL for diagnostics if not already set
    if (err instanceof XtreamApiError && !err.testedUrl) {
      err.testedUrl = profile.serverUrl;
    }
    mapFetchError(err);
  }
}

async function requestXtreamList<T>(
  profile: ServerProfile,
  action: string,
  params: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<T[]> {
  const body = await requestXtream<unknown>(profile, action, params, signal);
  return normalizeXtreamList<T>(body);
}

/**
 * Normalise auth responses from different Xtream Codes server variants:
 *  - Standard:  { user_info: { auth, username, … }, server_info: { … } }
 *  - Flat:      { auth: 1, username: "…", status: "Active", … }  (non-standard clones)
 *  - Array:     [{ auth: 1, username: "…" }]  (rare legacy format)
 */
function normalizeAuthResponse(raw: unknown): XtreamAuthResponse {
  if (!raw || typeof raw !== "object") return { user_info: null };

  // Standard wrapped format
  if ("user_info" in (raw as Record<string, unknown>)) {
    return raw as XtreamAuthResponse;
  }

  const obj = raw as Record<string, unknown>;

  // Flat format — auth/username/status at root level
  if ("auth" in obj || "username" in obj || "status" in obj) {
    return { user_info: obj as XtreamUserInfo };
  }

  // Array format
  if (Array.isArray(raw) && raw.length > 0 && raw[0] && typeof raw[0] === "object") {
    return { user_info: raw[0] as XtreamUserInfo };
  }

  return { user_info: null };
}

/** JSON de objeto no meio de um texto (ex.: avisos do PHP antes dele). */
function jsonInside(text: string): unknown {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a <= 0 || b <= a) return undefined;
  try { return JSON.parse(text.slice(a, b + 1)); } catch { return undefined; }
}

/**
 * Lista vencida em painéis que não devolvem o JSON do Xtream (corpo vazio,
 * "null", um texto como "Account expired"): o motivo vem do texto ou de um
 * teste com usuário falso. Se o servidor responder como Xtream, o endereço
 * está certo e é a conta que não foi liberada (vencida ou bloqueada).
 */
export const XTREAM_ACCOUNT_INACTIVE =
  "A lista não está ativa no servidor: ela venceu ou foi bloqueada. Fale com a sua revenda para renovar.";
const emptyish = (text: string) => /^(null|false|0|\[\]|\{\})?$/i.test(text.trim());

export function accountProblemFromText(text: string): string {
  const value = text.trim();
  if (!value || value.length > 1000 || value.startsWith("<")) return "";
  const lower = value.toLowerCase();
  if (/expir|vencid|venceu/.test(lower)) return "A lista venceu. Fale com a sua revenda para renovar.";
  if (/banned|blocked|disabled|bloquead|desativad/.test(lower)) return "A lista está bloqueada no servidor. Fale com a sua revenda.";
  return "";
}

async function serverAnswersAsXtream(profile: ServerProfile, ownText: string): Promise<boolean> {
  try {
    const probe = await requestXtream<unknown>({ ...profile, username: "elvanoq-verifica", password: "elvanoq-verifica" });
    if (probe && typeof probe === "object" && ("user_info" in probe || "auth" in probe)) return true;
    // Painel que responde igual ("null", "[]") para qualquer conta recusada.
    return emptyish(JSON.stringify(probe) ?? "") && emptyish(ownText);
  } catch (error) {
    return error instanceof XtreamApiError && error.rawText !== undefined && emptyish(error.rawText) && emptyish(ownText);
  }
}

export async function authenticateXtream(profile: ServerProfile): Promise<XtreamAuthResponse> {
  let raw: unknown;
  try {
    raw = await requestXtream<unknown>(profile);
  } catch (error) {
    if (!(error instanceof XtreamApiError) || error.rawText === undefined) throw error;
    const known = accountProblemFromText(error.rawText);
    if (known) throw new XtreamApiError(known, 0, profile.serverUrl);
    if (await serverAnswersAsXtream(profile, error.rawText)) throw new XtreamApiError(XTREAM_ACCOUNT_INACTIVE, 0, profile.serverUrl);
    throw error;
  }
  const result = normalizeAuthResponse(raw);
  if (!result.user_info && (raw === null || emptyish(JSON.stringify(raw) ?? "")) && await serverAnswersAsXtream(profile, "null")) {
    throw new XtreamApiError(XTREAM_ACCOUNT_INACTIVE, 0, profile.serverUrl);
  }
  noteServerTimestamp(result.server_info?.timestamp_now);
  return result;
}

export const getLiveCategories = (profile: ServerProfile, signal?: AbortSignal) =>
  requestXtreamList<XtreamCategory>(profile, "get_live_categories", {}, signal);

export const getLiveStreams = (profile: ServerProfile, categoryId?: string, signal?: AbortSignal) =>
  requestXtreamList<XtreamLiveStream>(
    profile,
    "get_live_streams",
    categoryId ? { category_id: categoryId } : {},
    signal,
  );

export const getVodCategories = (profile: ServerProfile, signal?: AbortSignal) =>
  requestXtreamList<XtreamCategory>(profile, "get_vod_categories", {}, signal);

export const getVodStreams = (profile: ServerProfile, categoryId?: string, signal?: AbortSignal) =>
  requestXtreamList<XtreamVodStream>(
    profile,
    "get_vod_streams",
    categoryId ? { category_id: categoryId } : {},
    signal,
  );

export const getSeriesCategories = (profile: ServerProfile, signal?: AbortSignal) =>
  requestXtreamList<XtreamCategory>(profile, "get_series_categories", {}, signal);

export const getSeries = (profile: ServerProfile, categoryId?: string, signal?: AbortSignal) =>
  requestXtreamList<XtreamSeriesStream>(
    profile,
    "get_series",
    categoryId ? { category_id: categoryId } : {},
    signal,
  );

export const getSeriesInfo = (profile: ServerProfile, seriesId: string, signal?: AbortSignal) =>
  requestXtream<unknown>(profile, "get_series_info", { series_id: seriesId }, signal);

export const getVodInfo = (profile: ServerProfile, vodId: string, signal?: AbortSignal) =>
  requestXtream<unknown>(profile, "get_vod_info", { vod_id: vodId }, signal);

/**
 * Primeira imagem larga (`info.backdrop_path`) de um get_vod_info ou
 * get_series_info. O campo vem como lista ou como texto; só endereços http(s)
 * são aceitos, como no Roku.
 */
export function pickBackdrop(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const info = (body as { info?: unknown }).info;
  if (!info || typeof info !== "object") return "";
  const value = (info as { backdrop_path?: unknown }).backdrop_path;
  const candidates = Array.isArray(value) ? value : [value];
  for (const entry of candidates) {
    if (typeof entry !== "string") continue;
    const url = entry.trim();
    if (/^https?:\/\//i.test(url)) return url;
  }
  return "";
}

export const getShortEpg = (
  profile: ServerProfile,
  streamId: string,
  limit = 4,
) =>
  requestXtream<{ epg_listings: XtreamEpgItem[] }>(
    profile,
    "get_short_epg",
    { stream_id: streamId, limit: String(limit) },
  );

export const getSimpleDataTable = (
  profile: ServerProfile,
  streamId: string,
) =>
  requestXtream<{ epg_listings: XtreamEpgItem[] }>(
    profile,
    "get_simple_data_table",
    { stream_id: streamId },
  );

/**
 * Build an Xtream Codes live-stream URL.
 *
 * The username and password are placed in the URL *path* exactly as the server
 * expects them — NO encodeURIComponent. Xtream Codes servers do path matching
 * on the literal string and typically do NOT decode percent-encoded segments,
 * so encoding special chars (@ + ! etc.) would produce 404s.
 */
export function createStreamUrl(
  profile: ServerProfile,
  streamId: string,
  extension = "m3u8",
) {
  const base = profile.serverUrl.replace(/\/+$/, "");
  return `${base}/live/${profile.username}/${profile.password}/${streamId}.${extension}`;
}

/** Build an Xtream Codes VOD (movie) URL — credentials unencoded (see note on createStreamUrl). */
export function createVodUrl(
  profile: ServerProfile,
  streamId: string,
  containerExtension = "mp4",
) {
  const base = profile.serverUrl.replace(/\/+$/, "");
  return `${base}/movie/${profile.username}/${profile.password}/${streamId}.${containerExtension}`;
}

/** Build an Xtream Codes series episode URL — credentials unencoded (see note on createStreamUrl). */
export function createSeriesEpisodeUrl(
  profile: Pick<ServerProfile, "serverUrl" | "username" | "password">,
  streamId: string,
  containerExtension = "mp4",
) {
  const base = profile.serverUrl.replace(/\/+$/, "");
  return `${base}/series/${profile.username}/${profile.password}/${streamId}.${containerExtension}`;
}

export function mapVodStreamToMovie(
  stream: XtreamVodStream,
  category: XtreamCategory | undefined,
  profile: ServerProfile,
): VodMovie {
  const rating = parseFloat(stream.rating) || 0;
  const year = parseInt(stream.year ?? "0", 10) || 0;
  const quality = /\b(4K|UHD)\b/i.test(stream.name)
    ? "4K"
    : /\bFHD\b|1080P/i.test(stream.name)
      ? "FHD"
      : /\bHD\b|720P/i.test(stream.name)
        ? "HD"
        : undefined;
  return {
    id: `movie-${stream.stream_id}`,
    title: stream.name,
    streamId: String(stream.stream_id),
    poster: stream.stream_icon || "",
    backdrop: stream.stream_icon || "",
    rating: Math.min(10, Math.max(0, rating)),
    year,
    duration: "N/A",
    genre: category?.category_name ?? "Geral",
    categoryId: String(stream.category_id ?? category?.category_id ?? ""),
    plot: stream.plot ?? "",
    streamUrl: createVodUrl(profile, String(stream.stream_id), stream.container_extension || "mp4"),
    containerExtension: stream.container_extension || "mp4",
    quality,
    addedAt: stream.added || undefined,
  };
}

export function mapSeriesStreamToItem(
  stream: XtreamSeriesStream,
  category: XtreamCategory | undefined,
): SeriesItem {
  const rating = parseFloat(stream.rating) || 0;
  const year = stream.releaseDate
    ? parseInt(stream.releaseDate.slice(0, 4), 10) || 0
    : 0;
  return {
    id: `series-${stream.series_id}`,
    title: stream.name,
    seriesId: String(stream.series_id),
    poster: stream.cover || "",
    backdrop: stream.cover || "",
    rating: Math.min(10, Math.max(0, rating)),
    year,
    seasonsCount: 0,
    genre: category?.category_name ?? "Geral",
    categoryId: String(stream.category_id ?? category?.category_id ?? ""),
    plot: stream.plot ?? "",
  };
}

/**
 * Título do #EXTINF: o texto depois da primeira vírgula FORA de aspas, para que
 * atributos como group-title="Filmes, Ação" não cortem o nome do canal.
 */
export function extinfTitle(metadata: string): string {
  let inQuotes = false;
  for (let index = 0; index < metadata.length; index += 1) {
    const char = metadata[index];
    if (char === '"') inQuotes = !inQuotes;
    else if (char === "," && !inQuotes) return metadata.slice(index + 1).trim();
  }
  return "";
}

export function parseM3uPlaylist(text: string): M3uEntry[] {
  const entries: M3uEntry[] = [];
  const seen = new Set<string>();
  // Uma linha por vez, sem montar um segundo array com a lista inteira.
  let pending: string | null = null;
  let pendingGroup = "";
  let start = 0;
  const length = text.length;
  while (start <= length) {
    let end = text.indexOf("\n", start);
    if (end === -1) end = length;
    const line = text.slice(start, end).trim();
    start = end + 1;
    if (!line) continue;
    if (line.startsWith("#EXTINF")) {
      pending = line;
      pendingGroup = "";
      continue;
    }
    if (line.startsWith("#")) {
      // #EXTVLCOPT, #KODIPROP etc. podem ficar entre o #EXTINF e o link: o
      // canal continua pendente. #EXTGRP vale como grupo quando falta group-title.
      if (pending && line.startsWith("#EXTGRP:")) pendingGroup = line.slice(8).trim();
      continue;
    }
    if (!pending) continue;
    const metadata = pending;
    const url = line;
    pending = null;
    const title = extinfTitle(metadata) || "Canal sem nome";
    // M3U attributes use quoted values. `tvg-chno` and `channel-number` are
    // both seen in the wild, so preserve either without inventing a number.
    const attribute = (name: string) => metadata.match(new RegExp(`${name}="([^"]*)"`, "i"))?.[1]?.trim() ?? "";
    const tvgId = attribute("tvg-id");
    const group = attribute("group-title") || pendingGroup || "Geral";
    const logo = attribute("tvg-logo");
    const number = attribute("tvg-chno") || attribute("channel-number") || null;
    const catchupMode = attribute("catchup").toLowerCase();
    const catchupDays = Number(attribute("catchup-days"));
    const catchupSource = attribute("catchup-source");
    const id = tvgId || `m3u-${entries.length + 1}`;
    // A playlist often repeats a channel under more than one group. The stream
    // URL is the only reliable deduplication key when tvg-id is absent.
    const dedupeKey = `${tvgId || id}\u0000${url}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    entries.push({
      id, tvgId, name: title, logo, group, number, url,
      catchupDays: catchupMode && catchupMode !== "none" && Number.isFinite(catchupDays) && catchupDays > 0 ? catchupDays : undefined,
      catchupSource: catchupMode && catchupMode !== "none" && catchupSource ? catchupSource : undefined,
    });
  }
  return entries;
}

export function mapLiveStreamToChannel(
  stream: XtreamLiveStream,
  category: XtreamCategory,
  profile: ServerProfile,
  /** Posição na lista (1, 2, 3…), usada quando o painel não envia `num`. */
  position?: number,
): ChannelItem {
  const panelNumber = Number(stream.num);
  const number = Number.isFinite(panelNumber) && panelNumber > 0
    ? String(Math.trunc(panelNumber))
    : position && position > 0
      ? String(position)
      : String(stream.stream_id);
  return {
    id: `channel-${stream.stream_id}`,
    name: stream.name,
    number,
    streamId: String(stream.stream_id),
    logo: stream.stream_icon,
    categoryId: category.category_id,
    categoryName: category.category_name,
    epgChannelId: stream.epg_channel_id,
    catchupDays: Number(stream.tv_archive) === 1 && Number(stream.tv_archive_duration) > 0
      ? Number(stream.tv_archive_duration)
      : undefined,
    currentEpg: {
      title: "Carregando programação...",
      start: "--:--",
      end: "--:--",
      progress: 0,
    },
    nextProgram: "Programação não informada",
    streamUrl:
      stream.direct_source ||
      createStreamUrl(profile, String(stream.stream_id)),
  };
}
