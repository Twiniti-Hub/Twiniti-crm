const DCR_REDIRECT_HOST_ALLOWLIST = new Set([
  "chatgpt.com",
  "www.chatgpt.com",
  "localhost",
  "127.0.0.1"
]);

const DOCUMENTED_CURSOR_REDIRECT_URIS = new Set([
  "https://www.cursor.com/agents/mcp/oauth/callback",
  "http://localhost:8787/callback"
]);

function redirectHostAllowed(uri: string): boolean {
  if (DOCUMENTED_CURSOR_REDIRECT_URIS.has(uri)) return true;
  try {
    const parsed = new URL(uri);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    if (parsed.protocol === "http:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") {
      return false;
    }
    return DCR_REDIRECT_HOST_ALLOWLIST.has(parsed.hostname);
  } catch {
    return false;
  }
}

export function validateRedirectUris(redirectUris: string[]): string | null {
  if (redirectUris.length === 0) return "redirect_uris required";
  for (const uri of redirectUris) {
    if (!redirectHostAllowed(uri)) return `redirect_uri not allowed: ${uri}`;
  }
  return null;
}