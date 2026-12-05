/** Regional Loop internal lookup URL derived from the public MCP endpoint URL. */
export function loopAgentCredentialLookupUrl(loopMcpUrl: string): string {
  const parsed = new URL(loopMcpUrl);
  parsed.pathname = "/internal/mcp-gateway/agent-credential-lookup";
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
}