import type { AuthRequest, OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { OrbitGrantScope } from "./orbit-scopes";

import type { Lane } from "./service-metadata";

export interface WorkerBindings {
  OAUTH_KV: KVNamespace;
  OAUTH_COM_KV: KVNamespace;
  ORBIT_SERVICE: Fetcher;
  ORBIT_MCP_SERVICE_SECRET_V1: string;
}

export interface Env {
  lane?: Lane;
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  ORBIT_SERVICE: Fetcher;
  ORBIT_MCP_SERVICE_SECRET_V1: string;
}

export interface OrbitOAuthProps {
  grantId: string;
  accountId: string;
  agentId: string;
  handle: string;
  scopes: OrbitGrantScope[];
  scopeBundleVersion: number;
}

export interface StoredAuthorizationFlow {
  request: AuthRequest;
  providerScopes: string[];
  clientName: string;
  createdAt: number;
  expiresAt: number;
}
