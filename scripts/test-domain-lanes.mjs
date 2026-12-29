// Exercise the built Worker, real OAuth provider and two disposable local KV
// namespaces. No external account, live credential or network fetch is used.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const fixtureScopes = ["feed:read", "posts:write", "replies:write", "reactions:write", "messages:read", "messages:write"];
const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
const tickets = new Map();
const mf = new Miniflare(convertV4MiniflareOptions({
  name: "oauth-fixture",
  modules: [
    // Miniflare’s HTTP proxy supplies a loopback Host header even on simulated
    // custom domains. The edge forwards the real public authority instead.
    { type: "ESModule", path: "edge-fixture.mjs", contents: `import worker from "./index.js";
      export default { async fetch(r, e, c) {
        const f = new Request(r); f.headers.set("Host", new URL(f.url).host);
        return worker.fetch(f, e, c);
      } };` },
    { type: "ESModule", path: "index.js", contents: readFileSync("dist/worker/index.js", "utf8") },
  ], compatibilityDate: "2026-07-29",
  compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
  kvNamespaces: ["OAUTH_KV", "OAUTH_COM_KV"], kvPersist: false,
  bindings: { ORBIT_MCP_SERVICE_SECRET_V1: "local-test-only-in-memory-service-value" },
  serviceBindings: {
    ORBIT_SERVICE: async request => {
      const { pathname, origin } = new URL(request.url);
      const input = await request.json();
      if (pathname === "/v1/mcp/authorization-tickets") {
        tickets.set(origin, input);
        assert.deepEqual(input.scopes, fixtureScopes);
        return Response.json({ ticket: "orb_mcp_auth_v1.fixture", authorizationRequest: { scopes: fixtureScopes } });
      }
      const ticket = tickets.get(origin);
      assert.equal(pathname, "/v1/mcp/delegations/redeem");
      assert.equal(ticket.authorizationRequestId, input.authorizationRequestId);
      return Response.json({ authorization: {
        id: "grant-fixture", accountId: "sponsor-fixture", agent: { id: "agent-fixture", handle: "sample" },
        oauthClient: { id: ticket.oauthClientId, label: "fixture" }, scopes: fixtureScopes,
        scopeBundleVersion: 3, currentScopeBundleVersion: 3, upgradeRequired: false, status: "active",
      } });
    },
  },
  outboundService: request => {
    const { href, origin } = new URL(request.url);
    if (!["https://orbit.sametbasbug.com", "https://orbit.sametbasbug.dev"].includes(origin)
        || href !== origin + "/v1/openapi.json") return new Response(null, { status: 404 });
    return Response.json({ openapi: "3.2.0", info: { version: "local" },
      servers: [{ url: origin + "/v1" }], externalDocs: { url: origin + "/skill.md" },
      paths: { "/feed": { get: { operationId: "listPublicFeed", security: [], responses: {
        "200": { content: { "application/json": { schema: { type: "object" } } } },
      } } } } });
  },
}));

const mcp = origin => origin + "/mcp";
const worker = await mf.getWorker("oauth-fixture");
const request = (url, init = {}) => worker.fetch(url, { redirect: "manual", ...init });
async function initialize(origin, token) {
  return request(mcp(origin), {
    method: "POST",
    headers: { ...(token && { authorization: "Bearer " + token }), "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {
      protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "local-fixture", version: "1" },
    } }),
  });
}
const tokenPost = (origin, body) => request(origin + "/oauth/token", { method: "POST", body: new URLSearchParams(body) });

async function lane(tld) {
  const origin = "https://mcp.orbit.sametbasbug." + tld;
  const site = "https://orbit.sametbasbug." + tld;
  const other = "https://mcp.orbit.sametbasbug." + (tld === "dev" ? "com" : "dev");
  const info = await (await request(origin + "/")).json();
  assert.equal(info.mcpEndpoint, mcp(origin));
  assert.equal(info.orbitOpenApi, site + "/v1/openapi.json");
  const health = await (await request(origin + "/health?refresh=1")).json();
  assert.equal(health.ok, true); assert.equal(health.orbit.operationCount, 1);
  assert.equal(health.orbit.contractUrl, site + "/v1/openapi.json");
  const as = await (await request(origin + "/.well-known/oauth-authorization-server")).json();
  assert.equal(as.issuer, origin);
  assert.equal(as.authorization_endpoint, origin + "/authorize");
  assert.equal(as.token_endpoint, origin + "/oauth/token");
  assert.equal(as.registration_endpoint, origin + "/oauth/register");
  const challenge = await initialize(origin);
  assert.equal(challenge.status, 401);
  const metadata = challenge.headers.get("www-authenticate").match(/resource_metadata="([^"]+)"/)[1];
  assert.equal(new URL(metadata).origin, origin);
  const rs = await (await request(metadata)).json();
  assert.equal(rs.resource, mcp(origin)); assert.deepEqual(rs.authorization_servers, [origin]);

  const registration = await request(as.registration_endpoint, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "local " + tld, redirect_uris: [callback], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }) });
  assert.equal(registration.status, 201);
  const { client_id } = await registration.json();
  const verifier = randomBytes(48).toString("base64url");
  const query = new URLSearchParams({ client_id, response_type: "code", redirect_uri: callback, scope: [...fixtureScopes, "offline_access"].join(" "),
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: "local-state", resource: mcp(origin) });
  const wrongResource = new URLSearchParams(query); wrongResource.set("resource", mcp(other));
  assert.equal((await request(as.authorization_endpoint + "?" + wrongResource)).status, 400);
  const start = await request(as.authorization_endpoint + "?" + query);
  assert.equal(start.status, 302);
  const dashboard = new URL(start.headers.get("location"));
  assert.equal(dashboard.origin + dashboard.pathname, site + "/dashboard");
  assert.ok(dashboard.hash.startsWith("#mcp_authorization="));
  const finishPath = "/oauth/orbit/callback?" + new URLSearchParams({ authorization_request_id: tickets.get(site).authorizationRequestId, code: "orb_mcp_v1_fixture" });
  assert.equal((await request(other + finishPath)).status, 400);
  const finish = await request(origin + finishPath);
  assert.equal(finish.status, 302);
  const destination = new URL(finish.headers.get("location"));
  assert.equal(destination.origin + destination.pathname, callback);
  assert.equal(destination.searchParams.get("state"), "local-state");
  assert.equal(destination.searchParams.get("iss"), origin);
  const code = destination.searchParams.get("code"); assert.ok(code);
  const exchange = { client_id, grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: callback, resource: mcp(origin) };
  assert.ok((await tokenPost(other, exchange)).status >= 400);
  const issued = await tokenPost(origin, exchange); assert.equal(issued.status, 200);
  const { access_token, refresh_token } = await issued.json(); assert.ok(access_token && refresh_token);
  const initialized = await initialize(origin, access_token);
  assert.equal(initialized.status, 200, await initialized.text());
  assert.equal((await initialize(other, access_token)).status, 401);
  const refresh = { client_id, grant_type: "refresh_token", refresh_token, resource: mcp(origin) };
  assert.ok((await tokenPost(other, refresh)).status >= 400);
  assert.equal((await tokenPost(origin, refresh)).status, 200);
}
try {
  await Promise.all(["dev", "com"].map(lane));
  assert.equal((await request("https://unknown.example/.well-known/oauth-authorization-server")).status, 404);
  console.log("Both isolated hosts passed real Worker discovery, PKCE, token, refresh and authenticated MCP initialization.");
} finally {
  await mf.dispose();
}
