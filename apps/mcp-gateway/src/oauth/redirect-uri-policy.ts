const DCR_REDIRECT_HOST_ALLOWLIST = new Set([
  "chatgpt.com",
  "www.chatgpt.com",
  "www.cursor.com",
  "cursor.com",
  "localhost",
  "127.0.0.1"
]);

function cursorMcpCallbackAllowed(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    return parsed.protocol === "cursor:" && parsed.hostname === "anysphere.cursor-mcp" && parsed.pathname === "/oauth/callback";
  } catch {
    return false;
  }
}

function redirectHostAllowed(uri: string): boolean {
  if (cursorMcpCallbackAllowed(uri)) return true;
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