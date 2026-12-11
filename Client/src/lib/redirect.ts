// Safe handling of the "?next=/some/page" address used after login.

// Returns the path if it is a plain page on THIS site, otherwise null.
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;

  // Must start with ONE slash ("//evil.site" and "https://..." are refused).
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  // No backslashes or control characters (browsers treat "/\evil.site" oddly).
  if (/[\\\u0000-\u001f]/.test(raw)) return null;

  try {
    // Resolve it against a dummy address: if it escapes, the origin changes.
    const url = new URL(raw, "http://localhost");
    if (url.origin !== "http://localhost") return null;

    // Never bounce back to the sign-in pages (would loop).
    if (url.pathname === "/login" || url.pathname === "/register") return null;

    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

// Reads ?next= from the browser address bar. Call it only in the browser
// (inside useEffect or an event handler), never while rendering.
export function readNextFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  return safeNextPath(new URLSearchParams(window.location.search).get("next"));
}

// Builds "/register?next=..." style links that keep the wanted page.
export function withNext(path: string, next: string | null): string {
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
}