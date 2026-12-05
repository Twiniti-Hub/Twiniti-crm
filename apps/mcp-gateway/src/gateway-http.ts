export type HijackedReply = {
  raw: {
    headersSent: boolean;
    writeHead: (statusCode: number, headers: Record<string, string>) => void;
    end: (body: string) => void;
  };
};

export function sendGatewayUnauthorized(reply: HijackedReply) {
  if (reply.raw.headersSent) return;
  reply.raw.writeHead(401, { "content-type": "application/json" });
  reply.raw.end(JSON.stringify({ error: "Unauthorized" }));
}

export function writeTransportError(reply: HijackedReply, error: unknown) {
  if (reply.raw.headersSent) return;
  reply.raw.writeHead(500, { "content-type": "application/json" });
  reply.raw.end(
    JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32603, message: error instanceof Error ? error.message : "Internal server error" }
    })
  );
}