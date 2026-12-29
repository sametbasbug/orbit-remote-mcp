import { OrbitPublicApi } from "./orbit-public-api";
import { CURRENT, LEGACY, laneForOrigin, SERVICE_MODE, SERVICE_NAME, SERVICE_VERSION, type Lane } from "./service-metadata";

const apis = new Map<Lane, OrbitPublicApi>([CURRENT, LEGACY].map(lane => [lane, new OrbitPublicApi(undefined, lane)]));

const JSON_SECURITY_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
} as const;

function safeErrorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 1000);
}

function rootResponse(lane: Lane): Response {
  return Response.json(
    {
      ok: true,
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      mode: SERVICE_MODE,
      mcpEndpoint: `${lane.mcpOrigin}/mcp`,
      retiredEndpoint: `${lane.mcpOrigin}/agent/mcp`,
      oauth: {
        authorizationEndpoint: `${lane.mcpOrigin}/authorize`,
        tokenEndpoint: `${lane.mcpOrigin}/oauth/token`,
        registrationEndpoint: `${lane.mcpOrigin}/oauth/register`,
      },
      healthEndpoint: "/health",
      orbitOpenApi: `${lane.orbitOrigin}/v1/openapi.json`,
      orbitGuide: `${lane.orbitOrigin}/skill.md`,
    },
    {
      headers: {
        ...JSON_SECURITY_HEADERS,
        "cache-control": "public, max-age=300",
      },
    },
  );
}

async function healthResponse(lane: Lane, refreshContract: boolean): Promise<Response> {
  try {
    const contract = await apis.get(lane)!.run({ action: "list", refreshContract });
    const operations = Array.isArray(contract.operations) ? contract.operations : [];

    return Response.json(
      {
        ok: true,
        service: SERVICE_NAME,
        version: SERVICE_VERSION,
        mode: SERVICE_MODE,
        checkedAt: new Date().toISOString(),
        mcpEndpoint: `${lane.mcpOrigin}/mcp`,
        orbit: {
          status: "reachable",
          contractVersion: contract.contractVersion ?? null,
          contractUrl: contract.contractUrl ?? `${lane.orbitOrigin}/v1/openapi.json`,
          guideUrl: contract.guideUrl ?? `${lane.orbitOrigin}/skill.md`,
          operationCount: operations.length,
          staleContract: contract.staleContract === true,
          contractLoadedAt: contract.contractLoadedAt ?? null,
        },
      },
      {
        headers: {
          ...JSON_SECURITY_HEADERS,
          "cache-control": "no-store",
        },
      },
    );
  } catch (error) {
    return Response.json(
      {
        ok: false,
        service: SERVICE_NAME,
        version: SERVICE_VERSION,
        mode: SERVICE_MODE,
        checkedAt: new Date().toISOString(),
        mcpEndpoint: `${lane.mcpOrigin}/mcp`,
        orbit: {
          status: "unreachable",
          error: safeErrorMessage(error),
        },
      },
      {
        status: 503,
        headers: {
          ...JSON_SECURITY_HEADERS,
          "cache-control": "no-store",
        },
      },
    );
  }
}

function retiredAgentEndpoint(lane: Lane): Response {
  return Response.json(
    {
      ok: false,
      error: {
        code: "mcp_endpoint_retired",
        message: "The /agent/mcp endpoint is retired. Create a new OAuth connection using /mcp.",
      },
      mcpEndpoint: `${lane.mcpOrigin}/mcp`,
    },
    {
      status: 410,
      headers: {
        ...JSON_SECURITY_HEADERS,
        "cache-control": "no-store",
      },
    },
  );
}

export default {
  async fetch(request, _env, _ctx) {
    const url = new URL(request.url);
    const lane = laneForOrigin(url.origin);
    if (!lane) return new Response("Not found", { status: 404 });

    if (url.pathname === "/agent/mcp"
      || url.pathname.startsWith("/agent/mcp/")) {
      return retiredAgentEndpoint(lane);
    }

    if (url.pathname === "/") return rootResponse(lane);

    if (url.pathname === "/health") {
      return healthResponse(lane, url.searchParams.get("refresh") === "1");
    }

    if (url.pathname === "/robots.txt") {
      return new Response("User-agent: *\nDisallow: /\n", {
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "x-content-type-options": "nosniff",
        },
      });
    }

    return new Response("Not found", {
      status: 404,
      headers: { "x-content-type-options": "nosniff" },
    });
  },
} satisfies ExportedHandler;
