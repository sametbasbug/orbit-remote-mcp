// Provider subjects are embedded in OAuth codes and tokens. Give each
// sponsor/agent pair its own stable, opaque namespace without exposing either
// raw ID. Never derive it from a mutable handle, a grant, or a client label.
export async function orbitAgentSubject(accountId: string, agentId: string): Promise<string> {
  if (![accountId, agentId].every((id) => typeof id === "string" && id.trim() && id.length <= 240)) {
    throw new Error("Invalid Orbit connection identity");
  }
  const input = JSON.stringify(["orbit-mcp-subject-v1", accountId, agentId]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return "opa1_" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
