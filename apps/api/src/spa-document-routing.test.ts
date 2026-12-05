import assert from "node:assert/strict";
import { test } from "node:test";
import { isGuestSpaDocumentPath } from "./spa-document-paths.js";

function guestMayReceiveSpaIndex(pathname: string, cookie?: string) {
  const url = pathname.split("?")[0] ?? pathname;
  const isDocumentPath = !url.startsWith("/api/") && !url.startsWith("/documentation") && url !== "/mcp";
  const hasSession = Boolean(cookie?.includes("hexclave_session="));
  return isDocumentPath && (hasSession || isGuestSpaDocumentPath(url));
}

test("signed-out GET /oauth/consent is routed to the SPA shell", () => {
  assert.equal(isGuestSpaDocumentPath("/oauth/consent"), true);
  assert.equal(guestMayReceiveSpaIndex("/oauth/consent"), true);
  assert.equal(guestMayReceiveSpaIndex("/contacts"), false);
});