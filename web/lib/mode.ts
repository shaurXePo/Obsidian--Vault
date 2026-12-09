// PUBLIC_MODE=1 turns the site into a public app: no site password, no personal vault (an empty
// one instead), and each visitor gets their own private set of papers, keyed by a random cookie.
export const isPublic = () => process.env.PUBLIC_MODE === "1" || process.env.PUBLIC_MODE === "true";

export const VISITOR_COOKIE = "rm_visitor";
/** Set when this browser uploads or removes a paper, so its next page load skips cached paper lists. */
export const REV_COOKIE = "rm_rev";
export const revCookie = () => `${REV_COOKIE}=${Date.now()}; Path=/; SameSite=Lax; Max-Age=31536000`;
export const isVisitorId = (v: string | undefined | null): v is string => !!v && /^[a-f0-9-]{36}$/.test(v);
