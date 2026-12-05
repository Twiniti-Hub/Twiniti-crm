import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { assertScope, hasScope, type AuthActor } from "@twiniti/auth";
import { MCP_TOOL_ANNOTATIONS, MCP_TOOL_SCOPE_BY_NAME } from "@twiniti/contracts";
import { createMcpServer, listMcpTools, toolDefs } from "../mcp.js";

function delegated(scopes: string[]): AuthActor {
  return { type: "delegated", id: "m-1", organizationId: "org-1", hexclaveSubject: "sub-1", scopes };
}

async function connect(actor: AuthActor) {
  const server = createMcpServer(undefined as never, actor);
  const client = new Client({ name: "test", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, close: async () => { await client.close(); await server.close(); } };
}

describe("delegated actor scopes", () => {
  it("never treats the agent wildcard as authority for delegated actors", () => {
    assert.equal(hasScope(delegated(["*"]), "contacts:read"), false);
    assert.equal(hasScope({ type: "agent", id: "a", organizationId: "o", scopes: ["*"] }, "contacts:read"), true);
    assert.throws(() => assertScope(delegated([]), "contacts:read"), /Missing required scope/);
    assert.doesNotThrow(() => assertScope(delegated(["contacts:read"]), "contacts:read"));
  });
});

describe("MCP tool catalog for OAuth clients", () => {
  it("annotates every tool with title, hints and an oauth2 security scheme", () => {
    for (const tool of listMcpTools({ type: "agent", id: "a", organizationId: "o", scopes: ["*"] })) {
      assert.ok(tool.title, tool.name);
      assert.deepEqual(tool.annotations, { title: tool.title, ...MCP_TOOL_ANNOTATIONS[tool.name] });
      assert.equal(typeof tool.annotations.readOnlyHint, "boolean", tool.name);
      assert.deepEqual(tool.securitySchemes, [{ type: "oauth2", scopes: [MCP_TOOL_SCOPE_BY_NAME[tool.name]] }]);
    }
  });

  it("keeps tool scopes in sync with the shared OAuth scope map", () => {
    for (const tool of toolDefs) assert.equal(tool.scope, MCP_TOOL_SCOPE_BY_NAME[tool.name], tool.name);
  });

  it("lists only the tools a delegated grant permits", () => {
    const names = (scopes: string[]) => listMcpTools(delegated(scopes)).map((tool) => tool.name).sort();
    assert.deepEqual(names(["contacts:read"]), ["get_contact", "get_contact_timeline", "search_contacts"]);
    assert.deepEqual(names(["email_events:write"]), []);
    assert.deepEqual(names(["email_events:write", "contacts:update"]), ["log_outbound_email", "update_contact", "upsert_contact"]);
  });

  it("returns annotations and security schemes over the MCP protocol", async () => {
    const { client, close } = await connect(delegated(["segments:read"]));
    const { tools } = await client.listTools();
    await close();
    assert.deepEqual(tools.map((tool) => tool.name).sort(), ["estimate_segment_size", "get_segment", "list_segments"]);
    for (const tool of tools) {
      assert.equal(tool.annotations?.readOnlyHint, true);
      assert.equal(tool.annotations?.destructiveHint, false);
      assert.deepEqual(tool._meta?.securitySchemes, [{ type: "oauth2", scopes: ["segments:read"] }]);
    }
  });

  it("rejects tool calls outside the delegated scopes before touching data", async () => {
    const { client, close } = await connect(delegated(["contacts:read"]));
    await assert.rejects(
      client.callTool({ name: "create_contact", arguments: { email: "a@example.com" } }),
      /Missing required scope: contacts:create/
    );
    await assert.rejects(
      client.callTool({ name: "log_outbound_email", arguments: { email: "a@example.com" } }),
      /Missing required scope: email_events:write/
    );
    await close();
  });
});
