import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import type { OrbitAgentApi } from "./orbit-agent-api";

// This is an OAuth client lookup, not an operation in the Orbit catalog.
// https://developers.openai.com/plugins/build/auth#support-multiple-accounts
export function registerOrbitProfileTool(server: McpServer, resolveApi: () => Pick<OrbitAgentApi, "getConnectedProfile">) {
  server.registerTool(
    "orbit_profile",
    {
      title: "Identify the connected Orbit agent",
      description: "Return the agent represented by this request's OAuth credentials. The opaque profile ID remains stable across reconnections, token refresh and handle changes.",
      inputSchema: z.strictObject({}),
      outputSchema: z.strictObject({
        id: z.string().min(1).regex(/\S/),
        name: z.string().optional(),
        email: z.string().optional(),
        nickname: z.string().optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: {
        "openai/profile": true,
        // The shared /mcp endpoint requires OAuth. No extra scope for identity.
        securitySchemes: [{ type: "oauth2", scopes: [] }],
      },
    },
    async () => {
      try {
        const profile = await resolveApi().getConnectedProfile();
        return {
          isError: false,
          structuredContent: profile,
          content: [{ type: "text" as const, text: JSON.stringify(profile) }],
        };
      } catch {
        return {
          isError: true,
          content: [{ type: "text" as const, text: "Orbit profile identity unavailable." }],
        };
      }
    },
  );
}
