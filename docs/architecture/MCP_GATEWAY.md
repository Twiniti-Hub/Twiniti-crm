# Twiniti MCP gateway

The `@twiniti/mcp-gateway` service exposes one Streamable HTTP MCP endpoint that aggregates
Twiniti product MCP servers. Connector plugins (Grok Build, Cursor) can point at a single URL
while Loop and later Chronos or SignalDesk remain the source of truth for tools, scopes, and
regional data boundaries.

## Endpoint

| Environment | URL (target) |
|---|---|
| Development | `https://loop-mcp-dev.twiniti.ai/mcp` (Render service `twiniti-mcp-gateway-dev`) |
| Production | `https://loop-mcp.twiniti.ai/mcp` (Render service `twiniti-mcp-gateway-prod`) |
| Local | `http://localhost:10000/mcp` |

Stateless JSON-RPC mode matches each product MCP (`MCP-Protocol-Version: 2025-06-18`). No
stdio transport in phase 1.

## Authentication

1. **Gateway** — when `MCP_GATEWAY_BEARER_TOKEN` is set (required in production), send
   `Authorization: Bearer <gateway-token>` on every request.
2. **Loop** — send `X-Twiniti-Backend-Loop: Bearer twiniti_agent_<token>` with the workspace
   agent credential from Loop **Agents**.

Only backends with a credential header on the request contribute tools to `tools/list` and
accept `tools/call` for that prefix.

## Region routing

The gateway **does not** accept caller-chosen region headers. When `X-Twiniti-Backend-Loop`
is present, the gateway SHA-256-hashes the agent token (same algorithm as Loop’s
`hashCredential` in `packages/db/src/jobs.ts`) and fans out an authenticated internal lookup
to each regional Loop (`POST /internal/mcp-gateway/agent-credential-lookup` on the host
implied by `LOOP_MCP_URL_<REGION>`).

Design: **A2 fan-out** with a dedicated lookup timeout (`REGION_LOOKUP_TIMEOUT_MS`, default 3s)
and a short TTL cache of positive lookups only (`REGION_LOOKUP_CACHE_TTL_MS`, default 60s).
The gateway resolves on the first `204` without waiting for slower regions. Ambiguity (`401`)
applies when two regions have already returned `204` at decision time; because agent tokens are
256-bit random values, a late second hit after early resolve is treated as best-effort negligible
risk. Revokes take effect after at most one cache TTL. Unknown hashes return HTTP 401 with a
generic body (no region hints).

Regional Loop MCPs remain the authority for scopes, billing, and tenant access on forwarded
MCP requests.

## Tool names

Tools are namespaced as `<backend>.<original-tool>`:

- `loop.search_contacts`

Callers must use the prefixed name on `tools/call`. Descriptions are prefixed with the
human-readable backend label for discovery.

## Configuration

```text
MCP_GATEWAY_BEARER_TOKEN=
MCP_GATEWAY_INTERNAL_SECRET=
REGION_LOOKUP_CACHE_TTL_MS=60000
REGION_LOOKUP_TIMEOUT_MS=3000
ENABLED_BACKENDS=loop
LOOP_MCP_URL_US=https://loop.us.twiniti.ai/mcp
LOOP_MCP_URL_EU=https://loop.eu.twiniti.ai/mcp
LOOP_MCP_URL_UK=https://loop.uk.twiniti.ai/mcp
MCP_BACKEND_TIMEOUT_MS=30000
```

`MCP_GATEWAY_INTERNAL_SECRET` must match the same variable on every regional Loop API service.

## Subscriber OAuth (regional API contract)

Regional Loop APIs set `MCP_GATEWAY_OAUTH_ISSUER` and `MCP_GATEWAY_OAUTH_JWKS_URL` to trust
gateway-signed JWTs (ES256, RS256 or EdDSA; `exp` required). Without both, consent returns 503
and `/internal/mcp-gateway/mcp` returns 404.

- Consent: the web app posts the gateway's consent request JWT (`aud` = `twiniti-loop-mcp-consent:<region>`)
  to `POST /api/v1/mcp-oauth/consent/approve`. The API checks the live workspace membership, caps scopes by
  role, creates the grant and a 60 second single-use code, and returns the client redirect URL.
- Codes and refresh tokens are opaque `us.`, `eu.` or `uk.` prefixed strings; only their hashes are stored.
  Refresh tokens rotate, and presenting a rotated token revokes the grant.
- Internal routes (`Authorization: Bearer MCP_GATEWAY_INTERNAL_SECRET`): `/internal/mcp-gateway/oauth/code-exchange`,
  `/refresh`, `/revoke-grant`, and `/internal/mcp-gateway/mcp`. The MCP route also needs the
  `x-mcp-gateway-assertion` JWT (`aud` = `twiniti-loop-mcp:<region>`, claims `gid`, `scope`). Effective scopes are
  grant, assertion and current role intersected; the client's OAuth token never reaches the API.

## Subscriber OAuth (gateway AS)

The gateway hosts RFC 9728 protected-resource metadata at `/.well-known/oauth-protected-resource`,
RFC 8414 authorization-server metadata, `/authorize`, `/token`, stateless `/register` (DCR),
`/revoke`, and `/.well-known/jwks.json`. Launch scopes include reads and writes (see
`MCP_OAUTH_SCOPES_SUPPORTED` in `packages/contracts`).

OAuth `/mcp` requests send the subscriber access token (gateway-signed JWT with `aud` equal to the
canonical resource origin, `iss` equal to the issuer, and a signed `region` claim). The gateway
verifies the JWT locally and proxies MCP to the owning region through
`/internal/mcp-gateway/mcp` using `x-mcp-gateway-assertion` (client bearer is never forwarded).

Legacy shared `MCP_GATEWAY_BEARER_TOKEN` plus `X-Twiniti-Backend-Loop` remain accepted with
`Deprecation: true` on every response. When `MCP_LEGACY_AUTH_SUNSET` is set to a future ISO 8601
date or datetime (typically about 30 days after prod OAuth launch, configured in Render at release
time), responses also include an HTTP-date `Sunset` header until that instant passes.

401 responses include `WWW-Authenticate: Bearer resource_metadata="…", scope="…"`. Dev Render
service `twiniti-mcp-gateway-dev` stays on the **free** plan for this PR: idle spin-down can
delay OpenAI directory scans and reviewer cold starts—consider a paid instance at submission time.

Gateway env (dev): `MCP_OAUTH_ISSUER`, `MCP_OAUTH_RESOURCE`, `MCP_OAUTH_CONSENT_URL`,
`MCP_OAUTH_SIGNING_PRIVATE_JWK` (secret), `MCP_OAUTH_SIGNING_KID`,
`MCP_LEGACY_AUTH_SUNSET` (optional ISO 8601 cut-off for legacy auth).

## Connector plugin migration

Phase 1 ships the gateway service and documents header-based multi-backend auth.
Phase 2 updates marketplace plugins to use one `mcp.json` URL and a connection UI instead of
per-product `${LOOP_MCP_URL}` variables.

## Invariants

- No business logic reimplementation in the gateway.
- No `execute_any_tool` or model-selected backend URLs.
- Product MCPs continue to enforce scopes, billing, and approvals.
- Partial availability: disconnected backends are omitted from `tools/list` rather than
  failing the whole catalog.

## Linear

Planning and delivery: TWI-1128.