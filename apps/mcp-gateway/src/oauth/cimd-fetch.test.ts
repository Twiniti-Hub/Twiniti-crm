import assert from "node:assert/strict";
import { describe, it, afterEach } from "node:test";
import {
  assertFetchTargetAllowed,
  fetchCimdClientDocument,
  isBlockedIpAddress,
  resetCimdFetchStateForTests
} from "./cimd-fetch.js";

const clientUrl = "https://client-metadata.example/oauth-client.json";

afterEach(() => {
  resetCimdFetchStateForTests();
});

describe("isBlockedIpAddress", () => {
  it("blocks loopback, RFC1918, link-local, unique-local and unspecified addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.0.0.1",
      "192.168.1.1",
      "172.16.0.1",
      "169.254.0.1",
      "::1",
      "fe80::1",
      "fc00::1",
      "fd12:3456:789a:1::1",
      "0.0.0.0",
      "::"
    ]) {
      assert.equal(isBlockedIpAddress(ip), true, ip);
    }
    assert.equal(isBlockedIpAddress("8.8.8.8"), false);
  });
});

describe("fetchCimdClientDocument", () => {
  it("rejects hosts resolving to private addresses", async () => {
    const client = await fetchCimdClientDocument(clientUrl, {
      dnsLookup: async () => [{ address: "10.0.0.5" }]
    });
    assert.equal(client, null);
  });

  it("rejects redirect responses without following them", async () => {
    const client = await fetchCimdClientDocument(clientUrl, {
      dnsLookup: async () => [{ address: "203.0.113.10" }],
      fetchImpl: async () => new Response(null, { status: 302, headers: { location: "https://other.example/doc" } })
    });
    assert.equal(client, null);
  });

  it("rejects non-https client metadata URLs", async () => {
    const client = await fetchCimdClientDocument("http://client-metadata.example/oauth-client.json");
    assert.equal(client, null);
  });

  it("caps response size", async () => {
    const oversized = "x".repeat(70_000);
    const client = await fetchCimdClientDocument(clientUrl, {
      dnsLookup: async () => [{ address: "203.0.113.10" }],
      fetchImpl: async () =>
        new Response(JSON.stringify({ client_id: clientUrl, redirect_uris: ["https://chatgpt.com/cb"], pad: oversized }), {
          status: 200,
          headers: { "content-type": "application/json" }
        })
    });
    assert.equal(client, null);
  });

  it("returns metadata when fetch is allowed", async () => {
    const client = await fetchCimdClientDocument(clientUrl, {
      dnsLookup: async () => [{ address: "203.0.113.10" }],
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            client_id: clientUrl,
            redirect_uris: ["https://chatgpt.com/callback"],
            client_name: "Claude"
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
    });
    assert.ok(client);
    assert.deepEqual(client?.redirectUris, ["https://chatgpt.com/callback"]);
  });
});

describe("assertFetchTargetAllowed", () => {
  it("rejects literal private IPv4 hosts", async () => {
    assert.equal(await assertFetchTargetAllowed(new URL("https://127.0.0.1/doc.json")), false);
  });
});