"use client";
// AI keys a visitor connects: kept in their own browser (localStorage), sent with each AI request
// in a header, used by this site's server for that one request and never stored there.
import { useEffect, useState } from "react";
import { CLAUDE_MODELS, OPENROUTER_MODELS } from "./modelLists";
import type { ModelOption } from "./types";

const OR_KEY = "researchmind-openrouter-key";
const ANTHROPIC_KEY = "researchmind-anthropic-key";
const EVENT = "researchmind-keys";

export interface UserKeys {
  openrouter: string | null;
  anthropic: string | null;
}

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};

export function getUserKeys(): UserKeys {
  return { openrouter: read(OR_KEY), anthropic: read(ANTHROPIC_KEY) };
}

export function setUserKey(which: keyof UserKeys, value: string | null) {
  try {
    const k = which === "openrouter" ? OR_KEY : ANTHROPIC_KEY;
    if (value) localStorage.setItem(k, value.trim());
    else localStorage.removeItem(k);
  } catch {
    // storage blocked: the key lasts until the page closes at most
  }
  window.dispatchEvent(new Event(EVENT));
}

export function keyHeaders(): Record<string, string> {
  const keys = getUserKeys();
  return {
    ...(keys.openrouter ? { "x-user-openrouter-key": keys.openrouter } : {}),
    ...(keys.anthropic ? { "x-user-anthropic-key": keys.anthropic } : {}),
  };
}

export function useUserKeys(): UserKeys {
  const [keys, setKeys] = useState<UserKeys>({ openrouter: null, anthropic: null });
  useEffect(() => {
    const update = () => setKeys(getUserKeys());
    update();
    window.addEventListener(EVENT, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(EVENT, update);
      window.removeEventListener("storage", update);
    };
  }, []);
  return keys;
}

/** The server's models plus whatever the visitor's own keys unlock, without duplicates. */
export function useAvailableModels(serverModels: ModelOption[]): ModelOption[] {
  const keys = useUserKeys();
  const all = [...serverModels, ...(keys.openrouter ? OPENROUTER_MODELS : []), ...(keys.anthropic ? CLAUDE_MODELS : [])];
  return all.filter((m, i) => all.findIndex((x) => x.id === m.id) === i);
}

/* ---------- Sign in with OpenRouter (OAuth PKCE) ---------- */

const VERIFIER = "researchmind-pkce-verifier";

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function startOpenRouterSignIn(callbackUrl: string) {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  sessionStorage.setItem(VERIFIER, verifier);
  const url = new URL("https://openrouter.ai/auth");
  url.searchParams.set("callback_url", callbackUrl);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("key_label", "ResearchMind");
  window.location.assign(url.toString());
}

/** Exchanges the ?code= OpenRouter sent back for the user's key, and saves it. */
export async function finishOpenRouterSignIn(code: string): Promise<void> {
  const verifier = sessionStorage.getItem(VERIFIER);
  if (!verifier) throw new Error("The sign-in expired or started in another tab. Try again.");
  const res = await fetch("https://openrouter.ai/api/v1/auth/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
  });
  sessionStorage.removeItem(VERIFIER);
  const body = (await res.json().catch(() => ({}))) as { key?: string; error?: { message?: string } };
  if (!res.ok || !body.key) throw new Error(body.error?.message ?? `OpenRouter said no (${res.status}).`);
  setUserKey("openrouter", body.key);
}
