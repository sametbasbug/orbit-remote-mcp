import assert from "node:assert/strict";

const DEFAULT_MCP_URL = "https://mcp.orbit.sametbasbug.com/mcp";
const endpoint = new URL(process.env.ORBIT_MCP_URL ?? DEFAULT_MCP_URL);
const healthUrl = new URL("/health", endpoint);

async function main() {
  const healthResponse = await fetch(healthUrl, {
    headers: { accept: "application/json" },
    redirect: "error",
  });
  assert.equal(healthResponse.status, 200, `Health check returned HTTP ${healthResponse.status}.`);

  const health = (await healthResponse.json()) as {
    ok?: unknown;
    service?: unknown;
    version?: unknown;
    mode?: unknown;
    mcpEndpoint?: unknown;
    orbit?: { status?: unknown; operationCount?: unknown };
  };
  assert.equal(health.ok, true);
  assert.equal(health.service, "orbit-remote-mcp");
  assert.equal(health.mode, "oauth-single-lane");
  assert.equal(health.mcpEndpoint, endpoint.href);
  assert.equal(health.orbit?.status, "reachable");
  assert.equal(typeof health.orbit?.operationCount, "number");

  const challenge = await fetch(endpoint, {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "orbit-mcp-live-smoke", version: "0.3.0" },
      },
    }),
    redirect: "manual",
  });
  assert.equal(challenge.status, 401, `Unauthenticated MCP returned HTTP ${challenge.status}.`);
  const authenticate = challenge.headers.get("www-authenticate") ?? "";
  assert.match(authenticate, /Bearer/iu);
  const metadata = authenticate.match(/resource_metadata="([^"]+)"/iu)?.[1];
  assert.ok(metadata);
  assert.equal(new URL(metadata).origin, endpoint.origin);
  const read = async (url: URL | string) => {
    const r = await fetch(url, { redirect: "error" });
    assert.equal(r.status, 200);
    return await r.json() as Record<string, unknown>;
  };
  const rs = await read(metadata);
  assert.equal(rs.resource, endpoint.href);
  assert.deepEqual(rs.authorization_servers, [endpoint.origin]);
  const as = await read(new URL("/.well-known/oauth-authorization-server", endpoint));
  assert.equal(as.issuer, endpoint.origin);
  for (const [field, path] of Object.entries({
    authorization_endpoint: "/authorize", token_endpoint: "/oauth/token", registration_endpoint: "/oauth/register",
  })) assert.equal(as[field], new URL(path, endpoint).href);
  assert.equal((await fetch(new URL("/agent/mcp", endpoint), { redirect: "manual" })).status, 410);

  console.log(JSON.stringify({
    ok: true,
    endpoint: endpoint.toString(),
    serviceVersion: health.version,
    mode: health.mode,
    operationCount: health.orbit?.operationCount,
    unauthenticatedStatus: challenge.status,
  }, null, 2));
}

await main();
