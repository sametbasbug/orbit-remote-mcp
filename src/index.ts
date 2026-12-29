import { OAuthProvider } from "@cloudflare/workers-oauth-provider";

import { agentMcpHandler } from "./agent-handler";
import { oauthDefaultHandler } from "./oauth-handler";
import { CURRENT, LEGACY, laneForOrigin, SERVICE_DISPLAY_NAME, type Lane } from "./service-metadata";
import { ORBIT_GRANT_SCOPES } from "./orbit-scopes";
import type { Env, WorkerBindings } from "./oauth-types";

function makeProvider(lane: Lane) {
  return new OAuthProvider<Env>({
    apiRoute: "/mcp",
    apiHandler: agentMcpHandler,
    defaultHandler: oauthDefaultHandler,
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    clientRegistrationEndpoint: "/oauth/register",
    scopesSupported: [...ORBIT_GRANT_SCOPES, "offline_access"],
    clientIdMetadataDocumentEnabled: true,
    requiredScopes: [...ORBIT_GRANT_SCOPES],
    resourceMetadata: {
      resource: `${lane.mcpOrigin}/mcp`,
      authorization_servers: [lane.mcpOrigin],
      bearer_methods_supported: ["header"],
      resource_name: SERVICE_DISPLAY_NAME,
    },
    onError({ status, code }) {
      console.warn(JSON.stringify({ event: "orbit_mcp.oauth_error", status, code }));
    },
  });
}

const currentProvider = makeProvider(CURRENT);
const legacyProvider = makeProvider(LEGACY);

function selectProvider(lane: Lane, bindings: WorkerBindings) {
  const namespace = lane === CURRENT ? bindings.OAUTH_COM_KV : bindings.OAUTH_KV;
  if (!namespace) throw new Error("Missing OAuth storage binding");
  // The provider installs OAUTH_PROVIDER on its env. Never share that mutable
  // facade between hosts, even when requests are concurrent on one isolate.
  const env = {
    OAUTH_KV: namespace,
    ORBIT_SERVICE: bindings.ORBIT_SERVICE,
    ORBIT_MCP_SERVICE_SECRET_V1: bindings.ORBIT_MCP_SERVICE_SECRET_V1,
    lane,
  } as Env;
  return { provider: lane === CURRENT ? currentProvider : legacyProvider, env };
}

async function sweep(lane: Lane, bindings: WorkerBindings) {
  const { provider, env } = selectProvider(lane, bindings);
  const cursorKey = "orbit_mcp:oauth_purge_cursor";
  const cursor = (await env.OAUTH_KV.get(cursorKey)) ?? undefined;
  const result = await provider.purgeExpiredData(env, { batchSize: 100, cursor });
  if (result.cursor) {
    await env.OAUTH_KV.put(cursorKey, result.cursor);
  } else {
    await env.OAUTH_KV.delete(cursorKey);
  }
}

export default {
  fetch(request, bindings, ctx) {
    const lane = laneForOrigin(new URL(request.url).origin);
    if (!lane) return new Response("Unknown OAuth origin", { status: 404 });
    const { provider, env } = selectProvider(lane, bindings);
    return provider.fetch(request, env, ctx);
  },
  scheduled(_controller, bindings, ctx) {
    ctx.waitUntil(Promise.all([sweep(LEGACY, bindings), sweep(CURRENT, bindings)]));
  },
} satisfies ExportedHandler<WorkerBindings>;
