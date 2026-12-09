// A single-password lock for a personal site. The session cookie is an HMAC of the password,
// so changing SITE_PASSWORD signs everyone out. Uses Web Crypto so it runs in the proxy too.

export const SESSION_COOKIE = "rm_session";
const MESSAGE = "researchmind-session-v1";

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sessionToken(password: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(MESSAGE)));
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function isValidSession(cookie: string | undefined, password: string): Promise<boolean> {
  return !!cookie && safeEqual(cookie, await sessionToken(password));
}

/** Only same-site paths, so the login form can't be used to redirect somewhere else. */
export function safeNext(next: unknown): string {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
}
