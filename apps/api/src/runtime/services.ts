import type { OAuthVerificationResult } from "@kipivo/auth/factory";
import type { RequestIdentity } from "@kipivo/auth/session";
import type { ProcedureServices } from "@kipivo/orpc";
import type { RateLimitStore } from "../http/rate-limit";

interface OAuthDiscovery {
  authorizationServer(request: Request): Promise<Response>;
  openIdConfiguration(request: Request): Promise<Response>;
  protectedResource(): Response;
}

export interface Authentication {
  handle(request: Request): Promise<Response>;
  identify(headers: Headers, outgoing: Headers): RequestIdentity;
  discovery?: OAuthDiscovery;
  verifyOAuthRequest?(request: Request): Promise<OAuthVerificationResult>;
  trustedOrigins: readonly string[];
  cookiePrefix: string;
}

export interface MetricsEndpoint {
  token: string;
  render(): Promise<string>;
}

export interface AppServices {
  authentication?: Authentication;
  metrics?: MetricsEndpoint;
  procedures?: ProcedureServices;
  rateLimit?: RateLimitStore;
  ready?(): Promise<boolean>;
  trustProxy?: boolean;
}
