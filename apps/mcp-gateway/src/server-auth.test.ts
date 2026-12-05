import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sendGatewayUnauthorized } from "./gateway-http.js";
import { loadGatewayEnv } from "./env.js";

const env = loadGatewayEnv({
  LOOP_MCP_URL_US: "http://127.0.0.1:1/mcp",
  LOOP_MCP_URL_EU: "http://127.0.0.1:1/mcp",
  LOOP_MCP_URL_UK: "http://127.0.0.1:1/mcp",
  MCP_OAUTH_ISSUER: "https://loop-mcp.test",
  MCP_OAUTH_RESOURCE: "https://loop-mcp.test"
});

describe("sendGatewayUnauthorized", () => {
  it("writes a generic 401 JSON body on a hijacked reply", () => {
    let status = 0;
    let body = "";
    let wwwAuth = "";
    const reply = {
      raw: {
        headersSent: false,
        writeHead(code: number, headers: Record<string, string>) {
          status = code;
          wwwAuth = headers["www-authenticate"] ?? "";
        },
        end(payload: string) {
          body = payload;
        }
      }
    };
    sendGatewayUnauthorized(reply, env);
    assert.equal(status, 401);
    assert.deepEqual(JSON.parse(body), { error: "Unauthorized" });
    assert.match(wwwAuth, /resource_metadata=/);
  });
});