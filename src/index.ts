import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface TactveilOptions {
  /** Tactveil API origin. Default https://tactveil.com */
  apiUrl?: string;
  /**
   * Device-risk signals (FingerprintJS open source) are only collected when the project enabled
   * them in the dashboard AND you pass deviceConsent: true after asking the user.
   */
  deviceConsent?: boolean;
  timeoutMs?: number;
}

export class TactveilError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly requestId?: string;

  constructor(code: string, message: string, status?: number, requestId?: string) {
    super(message);
    this.code = code;
    this.status = status;
    this.requestId = requestId;
    this.name = "TactveilError";
  }
}

export interface ProjectConfig {
  projectId: string;
  name: string;
  rpId: string;
  environment: "test" | "live";
  deviceEnabled: boolean;
  privateEnabled: boolean;
  pqCredentials: "prefer" | "require";
}

export interface SignInResult {
  /** One-time code. Send it to YOUR backend, which exchanges it with @tactveil/server. Valid 2 minutes. */
  code: string;
  expiresAt: string;
}

export interface AuthorizeResult {
  /** Signed, single-use authorization (TVA1, Ed25519 + ML-DSA-65). Send to your backend with the payload. */
  authorization: string;
  action: string;
  digest: string;
  expiresAt: number;
  /** COSE algorithm of the passkey that approved it */
  credentialAlg: number;
}

export interface PrivateAuthorizeResult {
  challengeId: string;
  action: string;
  payload: JsonValue;
  /** Semaphore v4 Groth16 proof; verify on your backend with TactveilServer.verifyPrivateProof */
  proof: unknown;
  metrics: { provingMs: number; groupSize: number; proofBytes: number };
}

export interface Capabilities {
  webauthn: boolean;
  platformAuthenticator: boolean;
  conditionalMediation: boolean;
}

const DEFAULT_API = "https://tactveil.com";
const PRIVATE_KEY_PREFIX = "tactveil:private:";
const CREDENTIAL_KEY_PREFIX = "tactveil:credential:";

export class Tactveil {
  private readonly api: string;
  private readonly timeoutMs: number;
  private config: Promise<ProjectConfig> | null = null;

  private readonly publishableKey: string;
  private readonly opts: TactveilOptions;
  private credentialHint?: string;

  constructor(publishableKey: string, opts: TactveilOptions = {}) {
    this.publishableKey = publishableKey;
    this.opts = opts;
    if (!/^pk_(test|live)_/.test(publishableKey)) throw new TactveilError("invalid_key", "expected a pk_test_ or pk_live_ publishable key");
    this.api = (opts.apiUrl ?? DEFAULT_API).replace(/\/$/, "");
    this.timeoutMs = opts.timeoutMs ?? 30_000;
  }

  static async capabilities(): Promise<Capabilities> {
    const webauthn = browserSupportsWebAuthn();
    return {
      webauthn,
      platformAuthenticator: webauthn ? await platformAuthenticatorIsAvailable().catch(() => false) : false,
      conditionalMediation:
        webauthn && typeof PublicKeyCredential.isConditionalMediationAvailable === "function"
          ? await PublicKeyCredential.isConditionalMediationAvailable().catch(() => false)
          : false,
    };
  }

  private async post<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const signal = AbortSignal.timeout(this.timeoutMs);
    const payload = JSON.stringify({ publishableKey: this.publishableKey, ...body });
    let res: Response;
    let headerRequestId: string | undefined;
    let text: string;
    try {
      res = await fetch(`${this.api}/api/v1/client/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: payload,
        signal,
      });
      headerRequestId = res.headers.get("x-request-id") ?? undefined;
      text = await res.text();
    } catch (error) {
      const timedOut = signal.aborted || (error instanceof Error && error.name === "TimeoutError");
      const code = timedOut ? "timeout" : "network_error";
      const message = timedOut ? "Tactveil request timed out" : "could not reach Tactveil";
      throw new TactveilError(code, message, undefined, headerRequestId);
    }

    let json: { data?: T; error?: { code?: string; message?: string }; requestId?: string } | null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    const requestId = json?.requestId ?? headerRequestId;
    if (!res.ok || json?.error) {
      const code = json?.error?.code ?? "http_error";
      const message = json?.error?.message ?? `HTTP ${res.status}`;
      throw new TactveilError(code, message, res.status, requestId);
    }
    if (json?.data == null) {
      throw new TactveilError("invalid_response", "missing API response data", res.status, requestId);
    }
    return json.data;
  }

  /** Public project settings (cached). */
  project(): Promise<ProjectConfig> {
    this.config ??= this.post<ProjectConfig>("config", {}).catch((e) => {
      this.config = null;
      throw e;
    });
    return this.config.then(config => ({ ...config }));
  }

  private async deviceSignal(): Promise<{ visitorId: string; confidence: number } | undefined> {
    if (!this.opts.deviceConsent) return undefined;
    const cfg = await this.project();
    if (!cfg.deviceEnabled) return undefined;
    try {
      const FingerprintJS = await import("@fingerprintjs/fingerprintjs");
      const agent = await FingerprintJS.load({ monitoring: false });
      const r = await agent.get();
      return { visitorId: r.visitorId, confidence: r.confidence.score };
    } catch {
      return undefined; // risk signal is optional; never block sign-in on it
    }
  }

  private static ceremonyError(e: unknown): TactveilError {
    const err = e as { name?: string; message?: string };
    if (err?.name === "NotAllowedError") return new TactveilError("cancelled", "the passkey prompt was dismissed or timed out");
    if (err?.name === "InvalidStateError") return new TactveilError("credential_exists", "a passkey for this account already exists on this authenticator");
    if (err?.name === "SecurityError") return new TactveilError("rp_mismatch", "this page's domain does not match the project's relying-party ID");
    return e instanceof TactveilError ? e : new TactveilError("webauthn_error", err?.message ?? "passkey ceremony failed");
  }

  /** Create a new account with a passkey. `userName` is shown only in the user's passkey manager. */
  signUp(input: { userName?: string } = {}): Promise<SignInResult> {
    return this.register({ userName: input.userName });
  }

  /** Add a passkey to an existing account (new device or recovery). Token comes from your backend. */
  addPasskey(enrollmentToken: string, input: { userName?: string } = {}): Promise<SignInResult> {
    return this.register({ userName: input.userName, enrollmentToken });
  }

  private async register(input: { userName?: string; enrollmentToken?: string }): Promise<SignInResult> {
    const { challengeId, options } = await this.post<{ challengeId: string; options: PublicKeyCredentialCreationOptionsJSON }>("registration/options", input);
    let response;
    try {
      response = await startRegistration({ optionsJSON: options });
    } catch (e) {
      throw Tactveil.ceremonyError(e);
    }
    const result = await this.post<SignInResult>("registration/verify", {
      challengeId,
      response,
      enrollmentToken: input.enrollmentToken,
      device: await this.deviceSignal(),
    });
    await this.rememberCredential(response.id);
    return result;
  }

  /** Sign in with any passkey registered for this project (discoverable credentials, no username). */
  async signIn(): Promise<SignInResult> {
    const { challengeId, options } = await this.post<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON }>("authentication/options", {});
    let response;
    try {
      response = await startAuthentication({ optionsJSON: options });
    } catch (e) {
      throw Tactveil.ceremonyError(e);
    }
    const result = await this.post<SignInResult>("authentication/verify", { challengeId, response, device: await this.deviceSignal() });
    await this.rememberCredential(response.id);
    return result;
  }

  /**
   * Approve one specific action with a passkey (user verification required).
   * Amounts must be strings (e.g. amountMinor: "250000000"); numbers must be integers.
   */
  async authorize(input: { action: string; payload: JsonValue }): Promise<AuthorizeResult> {
    let credentialId = this.credentialHint;
    if (!credentialId) {
      const key = CREDENTIAL_KEY_PREFIX + (await this.project()).projectId;
      try {
        credentialId = localStorage.getItem(key) ?? undefined;
      } catch {
        // Discoverable credentials still work without persistent storage.
      }
    }
    const { challengeId, options } = await this.post<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON }>("authorization/options", { ...input, credentialId });
    let response;
    try {
      response = await startAuthentication({ optionsJSON: options });
    } catch (e) {
      throw Tactveil.ceremonyError(e);
    }
    return this.post<AuthorizeResult>("authorization/verify", { challengeId, response });
  }

  /** Credential id (public) of the last passkey used here, so approvals prompt for that passkey. */
  private async rememberCredential(id: string): Promise<void> {
    this.credentialHint = id;
    try {
      localStorage.setItem(CREDENTIAL_KEY_PREFIX + (await this.project()).projectId, id);
    } catch {
      // A failed optional hint write must never discard a valid one-time code.
    }
  }

  // ------------------------- private (zero-knowledge) authorization -------------------------

  private async storageKey(): Promise<string> {
    return PRIVATE_KEY_PREFIX + (await this.project()).projectId;
  }

  /** True if this browser holds a private credential for this project. */
  async hasPrivateCredential(): Promise<boolean> {
    return localStorage.getItem(await this.storageKey()) !== null;
  }

  /**
   * Generates a private membership secret IN THIS BROWSER and enrolls its commitment, approved
   * with a passkey. The secret never leaves the device unless you call exportPrivateCredential().
   */
  async enrollPrivate(): Promise<{ rootVersion: number }> {
    const key = await this.storageKey();
    const probe = key + ":probe";
    try {
      localStorage.setItem(probe, "1");
      localStorage.removeItem(probe);
    } catch {
      throw new TactveilError("storage_unavailable", "allow browser storage before enrolling a private credential");
    }
    const { Identity } = await import("@semaphore-protocol/core");
    const identity = new Identity();
    const commitment = identity.commitment.toString();
    const approval = await this.authorize({ action: "tactveil.private.enroll", payload: { commitment } });
    const r = await this.post<{ root: string; version: number }>("private/enroll", { commitment, authorization: approval.authorization });
    localStorage.setItem(key, identity.export());
    return { rootVersion: r.version };
  }

  /** Base64 private secret, for user-controlled backup. Treat it like a password. */
  async exportPrivateCredential(): Promise<string | null> {
    return localStorage.getItem(await this.storageKey());
  }

  async importPrivateCredential(secret: string): Promise<void> {
    const { Identity } = await import("@semaphore-protocol/core");
    Identity.import(secret); // throws if malformed
    localStorage.setItem(await this.storageKey(), secret);
  }

  async forgetPrivateCredential(): Promise<void> {
    localStorage.removeItem(await this.storageKey());
  }

  /**
   * Proves "a non-revoked member of this project's group approves this exact action" without
   * revealing which member. `scope` makes the approval one-per-member (e.g. "proposal-42");
   * omitted, each challenge is its own scope (single-use authorization).
   * This does not prove a fresh biometric check; combine with authorize() when you need that.
   */
  async privateAuthorize(input: { action: string; payload: JsonValue; scope?: string }): Promise<PrivateAuthorizeResult> {
    const secret = localStorage.getItem(await this.storageKey());
    if (!secret) throw new TactveilError("not_enrolled", "no private credential in this browser; call enrollPrivate() first");
    const [{ Identity, Group, generateProof }, group, challenge] = await Promise.all([
      import("@semaphore-protocol/core"),
      this.post<{ members: string[]; root: string; version: number }>("private/group", {}),
      this.post<{ challengeId: string; message: string; scope: string }>("private/challenge", input),
    ]);
    const identity = Identity.import(secret);
    const group_ = new Group(group.members.map((m) => BigInt(m)));
    if (group_.indexOf(identity.commitment) < 0) throw new TactveilError("not_member", "this credential is not (or no longer) in the group");
    const t0 = performance.now();
    const proof = await generateProof(identity, group_, challenge.message, challenge.scope);
    const provingMs = Math.round(performance.now() - t0);
    return {
      challengeId: challenge.challengeId,
      action: input.action,
      payload: input.payload,
      proof,
      metrics: { provingMs, groupSize: group_.size, proofBytes: JSON.stringify(proof).length },
    };
  }
}
