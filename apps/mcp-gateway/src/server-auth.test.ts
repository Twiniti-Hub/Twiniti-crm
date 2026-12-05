import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sendGatewayUnauthorized } from "./gateway-http.js";

describe("sendGatewayUnauthorized", () => {
  it("writes a generic 401 JSON body on a hijacked reply", () => {
    let status = 0;
    let body = "";
    const reply = {
      raw: {
        headersSent: false,
        writeHead(code: number) {
          status = code;
        },
        end(payload: string) {
          body = payload;
        }
      }
    };
    sendGatewayUnauthorized(reply);
    assert.equal(status, 401);
    assert.deepEqual(JSON.parse(body), { error: "Unauthorized" });
  });
});