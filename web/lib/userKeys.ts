"use client";
// AI keys a visitor connects: kept in their own browser (localStorage), sent with each AI request
// in a header, used by this site's server for that one request and never stored there.
import { useEffect, useState } from "react";
import { getLocalOllama, LOCAL_EVENT, type LocalOllama } from "./localOllama";
import { CLAUDE_MODELS, OPENROUTER_MODELS, OPENROUTER_PAID_MODELS, localOption } from "./modelLists";
import type { ModelOption } from "./types";

const OR_KEY = "researchmind-openrouter-key";
const ANTHROPIC_KEY = "researchmind-anthropic-key";
const OLLAMA_KEY = "researchmind-ollama-key";
const HF_KEY = "researchmind-hf-key";
const EVENT = LOCAL_EVENT;

export interface UserKeys {
  openrouter: string | null;
  anthropic: string | null;
  /** An Ollama Cloud API key. */
  ollama: string | null;
  /** A Hugging Face token with Inference Providers permission. */
  hf: string | null;
  /** Ollama on this computer, if connected. */
  local: LocalOllama | null;
}

type KeyName = "openrouter" | "anthropic" | "ollama" | "hf";
const STORE: Record<KeyName, string> = { openrouter: OR_KEY, anthropic: ANTHROPIC_KEY, ollama: OLLAMA_KEY, hf: HF_KEY };

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};

export function getUserKeys(): UserKeys {
  return { openrouter: read(OR_KEY), anthropic: read(ANTHROPIC_KEY), ollama: read(OLLAMA_KEY), hf: read(HF_KEY), local: getLocalOllama() };
}

export function setUserKey(which: KeyName, value: string | null) {
  try {
    if (value) localStorage.setItem(STORE[which], value.trim());
    else localStorage.removeItem(STORE[which]);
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
    ...(keys.ollama ? { "x-user-ollama-key": keys.ollama } : {}),
    ...(keys.hf ? { "x-user-hf-key": keys.hf } : {}),
  };
}

const EMPTY: UserKeys = { openrouter: null, anthropic: null, ollama: null, hf: null, local: null };

export function useUserKeys(): UserKeys {
  const [keys, setKeys] = useState<UserKeys>(EMPTY);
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

/* ---------- models that change over time (/api/models) ---------- */

interface LiveModels {
  openrouterFree: ModelOption[];
  ollama: ModelOption[];
  huggingface: ModelOption[];
  server: { openrouter: boolean; ollama: boolean; huggingface: boolean };
}

let live: Promise<LiveModels> | null = null;
const NO_LIVE: LiveModels = { openrouterFree: [], ollama: [], huggingface: [], server: { openrouter: false, ollama: false, huggingface: false } };

function fetchLive(): Promise<LiveModels> {
  live ??= fetch("/api/models")
    .then((r) => (r.ok ? (r.json() as Promise<LiveModels>) : NO_LIVE))
    .catch(() => NO_LIVE);
  return live;
}

export function useLiveModels(): LiveModels {
  const [value, setValue] = useState<LiveModels>(NO_LIVE);
  useEffect(() => {
    let on = true;
    fetchLive().then((v) => on && setValue(v));
    return () => {
      on = false;
    };
  }, []);
  return value;
}

/** The server's models plus whatever the visitor's own connections unlock, without duplicates. */
export function useAvailableModels(serverModels: ModelOption[]): ModelOption[] {
  const keys = useUserKeys();
  const liveModels = useLiveModels();
  const openrouter = keys.openrouter || liveModels.server.openrouter;
  const all = [
    ...serverModels,
    ...(keys.local ? keys.local.models.map(localOption) : []),
    ...(keys.openrouter ? OPENROUTER_MODELS : []),
    // Shown so people know they exist; they run once the visitor connects their own OpenRouter account.
    ...(!keys.openrouter && liveModels.server.openrouter ? OPENROUTER_PAID_MODELS.map((m) => ({ ...m, group: "Paid · OpenRouter (connect your account)" })) : []),
    ...(openrouter ? liveModels.openrouterFree : []),
    ...(keys.ollama || liveModels.server.ollama ? liveModels.ollama : []),
    ...(keys.hf || liveModels.server.huggingface ? (liveModels.huggingface ?? []) : []),
    ...(keys.anthropic ? CLAUDE_MODELS : []),
  ];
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
