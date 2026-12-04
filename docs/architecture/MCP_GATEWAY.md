# Twiniti MCP gateway

The `@twiniti/mcp-gateway` service exposes one Streamable HTTP MCP endpoint that aggregates
Twiniti product MCP servers. Connector plugins (Grok Build, Cursor) can point at a single URL
while Loop, Needful Things, and later Chronos or SignalDesk remain the source of truth for
tools, scopes, and regional data boundaries.

## Endpoint

| Environment | URL (target) |
|---|---|
| Development | `https://mcp-dev.twiniti.ai/mcp` (Render service `twiniti-mcp-gateway-dev`) |
| Production | `https://mcp.twiniti.ai/mcp` (future) |
| Local | `http://localhost:10000/mcp` |

Stateless JSON-RPC mode matches each product MCP (`MCP-Protocol-Version: 2025-06-18`). No
stdio transport in phase 1.

## Authentication

1. **Gateway** — when `MCP_GATEWAY_BEARER_TOKEN` is set (required in production), send
   `Authorization: Bearer <gateway-token>` on every request.
2. **Loop** — send `X-Twiniti-Backend-Loop: Bearer twiniti_agent_<token>` with the workspace
   agent credential from Loop **Agents**.
3. **Needful Things** — send `X-Twiniti-Backend-Nt: Bearer <oauth-access-token>` from the
   member OAuth grant (**Profile → My agents**).

Only backends with a credential header on the request contribute tools to `tools/list` and
accept `tools/call` for that prefix.

## Region

Send `X-Twiniti-Region: us|eu|uk` to select the regional MCP URL for each backend. Defaults
to `DEFAULT_REGION` (usually `us`). The gateway never fans a tool call across regions.

## Tool names

Tools are namespaced as `<backend>.<original-tool>`:

- `loop.search_contacts`
- `nt.whoami`

Callers must use the prefixed name on `tools/call`. Descriptions are prefixed with the
human-readable backend label for discovery.

## Configuration

```text
MCP_GATEWAY_BEARER_TOKEN=
DEFAULT_REGION=us
ENABLED_BACKENDS=loop,nt
LOOP_MCP_URL_US=https://loop.us.twiniti.ai/mcp
LOOP_MCP_URL_EU=https://loop.eu.twiniti.ai/mcp
LOOP_MCP_URL_UK=https://loop.uk.twiniti.ai/mcp
NT_MCP_URL_US=https://nt-market-us-dev.onrender.com/mcp
NT_MCP_URL_EU=...
NT_MCP_URL_UK=...
MCP_BACKEND_TIMEOUT_MS=30000
```

## Connector plugin migration

Phase 1 ships the gateway service and documents header-based multi-backend auth.
Phase 2 updates marketplace plugins to use one `mcp.json` URL and a connection UI instead of
per-product `${LOOP_MCP_URL}` / `${NT_MCP_URL}` variables.

## Invariants

- No business logic reimplementation in the gateway.
- No `execute_any_tool` or model-selected backend URLs.
- Product MCPs continue to enforce scopes, billing, and approvals.
- Partial availability: disconnected backends are omitted from `tools/list` rather than
  failing the whole catalog.

## Linear

Planning and delivery: TWI-1128.