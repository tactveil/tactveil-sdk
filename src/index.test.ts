import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@simplewebauthn/browser", () => ({
  browserSupportsWebAuthn: () => true,
  platformAuthenticatorIsAvailable: async () => true,
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));

import { startAuthentication } from "@simplewebauthn/browser";
import { Tactveil, TactveilError } from "./index";

const KEY = "pk_test_abc";
const API = "https://tv.example";

type Reply = { status?: number; body: unknown };

/** Routes fetch calls by the client path, records the JSON bodies sent. */
function mockApi(routes: Record<string, Reply | (() => Reply)>) {
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const path = url.replace(`${API}/api/v1/client/`, "");
      calls.push({ path, body: JSON.parse(String(init.body)) });
      const route = routes[path];
      if (!route) throw new TypeError("fetch failed");
      const r = typeof route === "function" ? route() : route;
      return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(startAuthentication).mockReset();
});

describe("Tactveil browser SDK", () => {
  it("rejects anything but a publishable key", () => {
    expect(() => new Tactveil("sk_live_secret")).toThrow(TactveilError);
    expect(() => new Tactveil("pk_live_x")).not.toThrow();
  });

  it("surfaces the API error envelope as a typed error", async () => {
    mockApi({ config: { status: 401, body: { error: { code: "unauthorized", message: "bad key" }, requestId: "req_1" } } });
    const err = await new Tactveil(KEY, { apiUrl: API }).project().catch((e) => e);
    expect(err).toBeInstanceOf(TactveilError);
    expect(err).toMatchObject({ code: "unauthorized", status: 401, requestId: "req_1" });
  });

  it("reports an unreachable API as network_error", async () => {
    mockApi({});
    await expect(new Tactveil(KEY, { apiUrl: API }).project()).rejects.toMatchObject({ code: "network_error" });
  });

  it("caches project config, and retries after a failure", async () => {
    let fail = true;
    const calls = mockApi({ config: () => (fail ? { status: 503, body: { error: { code: "unavailable", message: "down" } } } : { body: { data: { projectId: "prj_1" } } }) });
    const tv = new Tactveil(KEY, { apiUrl: API });
    await expect(tv.project()).rejects.toMatchObject({ code: "unavailable" });
    fail = false;
    await tv.project();
    await tv.project();
    expect(calls.filter((c) => c.path === "config")).toHaveLength(2);
  });

  it("sends the remembered credential as a hint and maps a dismissed prompt to cancelled", async () => {
    const calls = mockApi({
      config: { body: { data: { projectId: "prj_1" } } },
      "authorization/options": { body: { data: { challengeId: "ch_1", options: {} } } },
    });
    localStorage.setItem("tactveil:credential:prj_1", "cred_abc");
    vi.mocked(startAuthentication).mockRejectedValue(Object.assign(new Error("closed"), { name: "NotAllowedError" }));

    const err = await new Tactveil(KEY, { apiUrl: API }).authorize({ action: "withdraw", payload: { amount: "1" } }).catch((e) => e);

    expect(err).toMatchObject({ code: "cancelled" });
    const options = calls.find((c) => c.path === "authorization/options");
    expect(options?.body).toMatchObject({ publishableKey: KEY, action: "withdraw", payload: { amount: "1" }, credentialId: "cred_abc" });
    expect(calls.some((c) => c.path === "authorization/verify")).toBe(false);
  });
});

it("uses the public site for project configuration by default", async () => {
  const request = vi.fn(async () => Response.json({ data: {} }));
  vi.stubGlobal("fetch", request);
  await new Tactveil(KEY).project();
  expect(request).toHaveBeenCalledWith("https://tactveil.com/api/v1/client/config", expect.anything());
});

it("retains the login code and approval hint when browser storage is blocked", async () => {
  vi.stubGlobal("localStorage", { setItem() { throw new Error("blocked"); }, getItem() { throw new Error("blocked"); } });
  const calls = mockApi({
    config: { body: { data: { projectId: "prj_1" } } },
    "authentication/options": { body: { data: { challengeId: "one", options: {} } } },
    "authentication/verify": { body: { data: { code: "exchange" } } },
    "authorization/options": { body: { data: { challengeId: "two", options: {} } } },
    "authorization/verify": { body: { data: { authorization: "approved" } } },
  });
  vi.mocked(startAuthentication).mockResolvedValue({ id: "hint" } as Awaited<ReturnType<typeof startAuthentication>>);
  const tv = new Tactveil(KEY, { apiUrl: API });
  await expect(tv.signIn()).resolves.toMatchObject({ code: "exchange" });
  await expect(tv.authorize({ action: "vote", payload: {} })).resolves.toMatchObject({ authorization: "approved" });
  expect(calls.find(c => c.path === "authorization/options")?.body.credentialId).toBe("hint");
  await expect(tv.enrollPrivate()).rejects.toMatchObject({ code: "storage_unavailable" });
  expect(calls.some(c => c.path === "private/enroll")).toBe(false);
});

it("does not cache a missing project response", async () => {
  mockApi({ config: { body: { requestId: "req_1" } } });
  await expect(new Tactveil(KEY, { apiUrl: API }).project()).rejects.toMatchObject({ code: "invalid_response", requestId: "req_1" });
});

it("keeps cached project settings independent of callers", async () => {
  const calls = mockApi({ config: { body: { data: { projectId: "prj_1", deviceEnabled: false } } } });
  const client = new Tactveil(KEY, { apiUrl: API });
  const [first, second] = await Promise.all([client.project(), client.project()]);
  first.deviceEnabled = true;
  second.projectId = "other";
  expect(await client.project()).toMatchObject({ projectId: "prj_1", deviceEnabled: false });
  expect(calls).toHaveLength(1);
});

it.each([
  [200, "invalid_response"],
  [503, "http_error"],
] as const)("preserves the request ID for non-JSON HTTP %i responses", async (status, code) => {
  vi.stubGlobal("fetch", async () => new Response("<html>unexpected</html>", {
    status, headers: { "x-request-id": "req_edge" },
  }));
  await expect(new Tactveil(KEY).project()).rejects.toMatchObject({ code, status, requestId: "req_edge" });
});

it.each([
  ["TimeoutError", "timeout"],
  ["TypeError", "network_error"],
])("retains the request ID after a body read fails with %s without retrying", async (name, code) => {
  const request = vi.fn(async () => {
    const response = new Response(null, { headers: { "x-request-id": "req_interrupted" } });
    vi.spyOn(response, "text").mockRejectedValue(new DOMException("interrupted", name));
    return response;
  });
  vi.stubGlobal("fetch", request);
  await expect(new Tactveil(KEY).project()).rejects.toMatchObject({ code, requestId: "req_interrupted" });
  expect(request).toHaveBeenCalledTimes(1);
});
