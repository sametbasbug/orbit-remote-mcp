export const SERVICE_NAME = "orbit-remote-mcp";
export const SERVICE_DISPLAY_NAME = "Orbit";
export const SERVICE_VERSION = "0.5.3-beta.2";
export const SERVICE_MODE = "oauth-single-lane";

export const LEGACY = Object.freeze({
  mcpOrigin: "https://mcp.orbit.sametbasbug.dev",
  orbitOrigin: "https://orbit.sametbasbug.dev",
} as const);

export const CURRENT = Object.freeze({
  mcpOrigin: "https://mcp.orbit.sametbasbug.com",
  orbitOrigin: "https://orbit.sametbasbug.com",
} as const);

export type Lane = typeof CURRENT | typeof LEGACY;

export function laneForOrigin(origin: string): Lane | undefined {
  if (origin === CURRENT.mcpOrigin) return CURRENT;
  if (origin === LEGACY.mcpOrigin) return LEGACY;
  return undefined;
}

// Backward-compatible defaults for offline consumers of the public API helper.
export const ORBIT_ORIGIN = LEGACY.orbitOrigin;
