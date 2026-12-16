"use client";
import { useMemo, useState, type ReactNode } from "react";
import { Tactveil, TactveilError, type SignInResult, type TactveilOptions } from "./index.ts";

export interface TactveilButtonProps {
  projectKey: string;
  /** "signIn" (default) uses an existing passkey; "signUp" creates an account. */
  mode?: "signIn" | "signUp";
  options?: TactveilOptions;
  onSuccess: (result: SignInResult) => void | Promise<void>;
  onError?: (error: TactveilError) => void;
  className?: string;
  children?: ReactNode;
}

/** One-button passkey sign-in. Send result.code to your backend and exchange it there. */
export function TactveilButton({ projectKey, mode = "signIn", options, onSuccess, onError, className, children }: TactveilButtonProps) {
  const client = useMemo(() => new Tactveil(projectKey, options), [projectKey, options]);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await onSuccess(mode === "signUp" ? await client.signUp() : await client.signIn());
    } catch (e) {
      onError?.(e instanceof TactveilError ? e : new TactveilError("unknown", String(e)));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className={className} onClick={run} disabled={busy} aria-busy={busy}>
      {children ?? (mode === "signUp" ? "Create account with a passkey" : "Sign in with a passkey")}
    </button>
  );
}

export { Tactveil, TactveilError };
