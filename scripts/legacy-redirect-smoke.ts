import assert from "node:assert/strict";

const legacyOrigin = "https://mcp.orbit.sametbasbug.dev";
const currentOrigin = "https://mcp.orbit.sametbasbug.com";

// Never follow redirects or send credentials. The old origin is retired, not a
// second production OAuth issuer. Synthetic query markers must not cross it.
const probes = [
  { method: "GET", path: "/" },
  { method: "GET", path: "/health" },
  { method: "GET", path: "/.well-known/oauth-authorization-server" },
  { method: "GET", path: "/.well-known/oauth-protected-resource/mcp" },
  { method: "GET", path: "/authorize", query: "?smoke_probe=discard" },
  { method: "GET", path: "/oauth/orbit/callback", query: "?smoke_probe=discard" },
  { method: "GET", path: "/agent/mcp" },
  { method: "POST", path: "/mcp", query: "?smoke_probe=discard" },
  { method: "POST", path: "/oauth/token", query: "?smoke_probe=discard" },
  { method: "POST", path: "/oauth/register" },
];

for (const { method, path, query = "" } of probes) {
  const response = await fetch(`${legacyOrigin}${path}${query}`, {
    method,
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, 301, `${method} ${path}: expected permanent redirect.`);
  assert.equal(response.headers.get("location"), `${currentOrigin}${path}`,
    `${method} ${path}: redirect must preserve the path and discard the query.`);
  await response.body?.cancel();
}

console.log(JSON.stringify({ ok: true, legacyOrigin, currentOrigin, probes: probes.length }, null, 2));
