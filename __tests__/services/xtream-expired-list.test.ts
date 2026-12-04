import { authenticateXtream, XTREAM_ACCOUNT_INACTIVE } from "@/services/xtream";
import { listProblemFromMessage } from "@/features/login/listProblem";
import type { ServerProfile } from "@/store/types";

/** Lista vencida em painéis que não devolvem o JSON do Xtream: "A lista venceu (ou foi bloqueada)", não "não é uma lista". */
const profile: ServerProfile = {
  id: "t", name: "Teste", serverUrl: "https://provider.test", username: "user", password: "pass",
  isActive: true, expiryDate: "", maxConnections: null, activeConnections: null, format: null,
};
const XTREAM = '{"user_info":{"auth":0}}';

function serve(account: string, probe: string | Error) {
  globalThis.fetch = jest.fn((input: RequestInfo | URL) => {
    const url = String(input);
    const body = url.includes("elvanoq-verifica") ? probe : account;
    if (body instanceof Error) return Promise.reject(body);
    return Promise.resolve(new Response(body, { status: 200 }));
  }) as unknown as typeof fetch;
}

async function messageFor(account: string, probe: string | Error) {
  serve(account, probe);
  try { await authenticateXtream(profile); return "autenticou"; } catch (e) { return (e as Error).message; }
}

describe("lista vencida", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = originalFetch; });

  it("corpo vazio num servidor Xtream: conta não liberada", async () => {
    const message = await messageFor("", XTREAM);
    expect(message).toBe(XTREAM_ACCOUNT_INACTIVE);
    expect(listProblemFromMessage(message).kind).toBe("inactive");
  });
  it('"null" para qualquer conta: conta não liberada', async () => {
    expect(await messageFor("null", "null")).toBe(XTREAM_ACCOUNT_INACTIVE);
  });
  it("texto de conta expirada: a lista venceu", async () => {
    expect(listProblemFromMessage(await messageFor("Your account has expired", "")).kind).toBe("expired");
  });
  it("avisos do PHP antes do JSON: lê o JSON", async () => {
    serve('<br /><b>Warning</b>: x<br />\n{"user_info":{"auth":1,"status":"Expired"}}', XTREAM);
    await expect(authenticateXtream(profile)).resolves.toMatchObject({ user_info: { status: "Expired" } });
  });
  it("página web (endereço errado) continua não sendo uma lista", async () => {
    const message = await messageFor("<html><body>domínio expired</body></html>", "<html><body>oi</body></html>");
    expect(listProblemFromMessage(message).kind).toBe("invalid");
  });
});
