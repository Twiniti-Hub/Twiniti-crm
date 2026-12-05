import assert from "node:assert/strict";
import { describe, it, afterEach } from "node:test";
import {
  assertFetchTargetAllowed,
  fetchCimdClientDocument,
  ipv4MappedIpv4Address,
  isBlockedIpAddress,
  resetCimdFetchStateForTests
} from "./cimd-fetch.js";

const clientUrl = "https://client-metadata.example/oauth-client.json";

afterEach(() => {
  resetCimdFetchStateForTests();
});

describe("ipv4MappedIpv4Address", () => {
  it("unwraps dotted and hex IPv4-mapped IPv6 addresses", () => {
    assert.equal(ipv4MappedIpv4Address("::ffff:127.0.0.1"), "127.0.0.1");
    assert.equal(ipv4MappedIpv4Address("::ffff:7f00:1"), "127.0.0.1");
    assert.equal(ipv4MappedIpv4Address("::ffff:169.254.169.254"), "169.254.169.254");
    assert.equal(ipv4MappedIpv4Address("::ffff:a9fe:a9fe"), "169.254.169.254");
  });
});

describe("isBlockedIpAddress", () => {
  it("blocks loopback, RFC1918, link-local, unique-local, CGNAT, benchmarking and mapped forms", () => {
    for (const ip of [
      "127.0.0.1",
      "127.8.8.8",
      "0.0.0.1",
      "10.0.0.1",
      "192.168.1.1",
      "172.16.0.1",
      "169.254.0.1",
      "100.64.0.1",
      "198.18.0.1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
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

  it("does not connect when DNS rebinds to loopback on fetch", async () => {
    let lookupCount = 0;
    let connectedTo: string | undefined;
    const client = await fetchCimdClientDocument(clientUrl, {
      dnsLookup: async () => {
        lookupCount += 1;
        return lookupCount === 1 ? [{ address: "203.0.113.10" }] : [{ address: "127.0.0.1" }];
      },
      httpsFetch: async (_url, pinnedAddress) => {
        connectedTo = pinnedAddress;
        return new Response(
          JSON.stringify({
            client_id: clientUrl,
            redirect_uris: ["https://chatgpt.com/callback"]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
    });
    assert.ok(client);
    assert.equal(connectedTo, "203.0.113.10");
  });

  it("rejects redirect responses without following them", async () => {
    const client = await fetchCimdClientDocument(clientUrl, {
      dnsLookup: async () => [{ address: "203.0.113.10" }],
      httpsFetch: async () => new Response(null, { status: 302, headers: { location: "https://other.example/doc" } })
    });
    assert.equal(client, null);
  });

  it("rejects non-https client metadata URLs before fetch even when DNS is public", async () => {
    let fetched = false;
    const client = await fetchCimdClientDocument("http://client-metadata.example/oauth-client.json", {
      dnsLookup: async () => [{ address: "93.184.216.34" }],
      httpsFetch: async () => {
        fetched = true;
        return new Response("{}", { status: 200 });
      }
    });
    assert.equal(client, null);
    assert.equal(fetched, false);
  });

  it("rejects metadata URLs with embedded userinfo before DNS lookup", async () => {
    let fetched = false;
    const client = await fetchCimdClientDocument("https://user:pass@client-metadata.example/oauth-client.json", {
      dnsLookup: async () => [{ address: "93.184.216.34" }],
      httpsFetch: async () => {
        fetched = true;
        return new Response("{}", { status: 200 });
      }
    });
    assert.equal(client, null);
    assert.equal(fetched, false);
  });

  it("rejects bracketed IPv6 literal hosts before fetch", async () => {
    const publicDns = async () => [{ address: "93.184.216.34" }];
    let fetched = false;
    const httpsFetch = async () => {
      fetched = true;
      return new Response("{}", { status: 200 });
    };
    assert.equal(
      await fetchCimdClientDocument("https://[::1]/oauth-client.json", { dnsLookup: publicDns, httpsFetch }),
      null
    );
    assert.equal(
      await fetchCimdClientDocument("https://[::ffff:127.0.0.1]/oauth-client.json", { dnsLookup: publicDns, httpsFetch }),
      null
    );
    assert.equal(fetched, false);
  });

  it("aborts chunked responses that exceed the byte cap without Content-Length", async () => {
    const encoder = new TextEncoder();
    const chunk = encoder.encode("x".repeat(32_768));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.close();
      }
    });
    const client = await fetchCimdClientDocument(clientUrl, {
      dnsLookup: async () => [{ address: "203.0.113.10" }],
      httpsFetch: async () => new Response(stream, { status: 200, headers: { "content-type": "application/json" } })
    });
    assert.equal(client, null);
  });

  it("returns metadata when fetch is allowed", async () => {
    const client = await fetchCimdClientDocument(clientUrl, {
      dnsLookup: async () => [{ address: "203.0.113.10" }],
      httpsFetch: async () =>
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