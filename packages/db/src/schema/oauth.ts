import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { account, session, user } from "./auth";
import { date } from "./columns";

export const oauthWebhookDelivery = pgTable(
  "oauth_webhook_delivery",
  {
    providerId: text("provider_id").notNull(),
    deliveryId: text("delivery_id").notNull(),
    revokedAccountId: text("revoked_account_id").references(() => account.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    primaryKey({ columns: [table.providerId, table.deliveryId] }),
    index("oauth_webhook_delivery_account_idx").on(table.revokedAccountId),
  ],
);

export const oauthClient = pgTable(
  "auth_oauth_client",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id").notNull().unique(),
    clientSecret: text("client_secret"),
    clientDiscoveryId: text("client_discovery_id"),
    disabled: boolean("disabled").default(false),
    skipConsent: boolean("skip_consent"),
    enableEndSession: boolean("enable_end_session"),
    subjectType: text("subject_type"),
    scopes: text("scopes").array(),
    clientCredentialsScopes: text("client_credentials_scopes").array(),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    createdAt: date("created_at"),
    updatedAt: date("updated_at"),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: text("contacts").array(),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    redirectUris: text("redirect_uris").array().notNull(),
    postLogoutRedirectUris: text("post_logout_redirect_uris").array(),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    grantTypes: text("grant_types").array(),
    responseTypes: text("response_types").array(),
    requirePKCE: boolean("require_pkce"),
    dpopBoundAccessTokens: boolean("dpop_bound_access_tokens").default(false),
    referenceId: text("reference_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  },
  (table) => [index("auth_oauth_client_user_id_idx").on(table.userId)],
);

export const oauthResource = pgTable("auth_oauth_resource", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull().unique(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: text("allowed_scopes").array(),
  customClaims: jsonb("custom_claims").$type<Record<string, unknown>>(),
  dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required").default(false),
  disabled: boolean("disabled").default(false),
  createdAt: date("created_at"),
  updatedAt: date("updated_at"),
  policyVersion: integer("policy_version").default(1),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
});

export const oauthClientResource = pgTable(
  "auth_oauth_client_resource",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    resourceId: text("resource_id")
      .notNull()
      .references(() => oauthResource.identifier, { onDelete: "cascade" }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: date("created_at"),
  },
  (table) => [
    index("auth_oauth_client_resource_client_id_idx").on(table.clientId),
    index("auth_oauth_client_resource_resource_id_idx").on(table.resourceId),
    uniqueIndex("auth_oauth_client_resource_pair_idx").on(table.clientId, table.resourceId),
  ],
);

export const oauthRefreshToken = pgTable(
  "auth_oauth_refresh_token",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => session.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    expiresAt: date("expires_at"),
    createdAt: date("created_at"),
    revoked: date("revoked"),
    rotatedAt: date("rotated_at"),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: date("rotation_replay_expires_at"),
    authTime: date("auth_time"),
    confirmation: jsonb("confirmation").$type<Record<string, unknown>>(),
    scopes: text("scopes").array().notNull(),
  },
  (table) => [
    index("auth_oauth_refresh_token_client_id_idx").on(table.clientId),
    index("auth_oauth_refresh_token_session_id_idx").on(table.sessionId),
    index("auth_oauth_refresh_token_user_id_idx").on(table.userId),
    index("auth_oauth_refresh_token_auth_code_id_idx").on(table.authorizationCodeId),
  ],
);

export const oauthAccessToken = pgTable(
  "auth_oauth_access_token",
  {
    id: text("id").primaryKey(),
    token: text("token").unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => session.id, { onDelete: "set null" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    refreshId: text("refresh_id").references(() => oauthRefreshToken.id, { onDelete: "set null" }),
    expiresAt: date("expires_at"),
    createdAt: date("created_at"),
    revoked: date("revoked"),
    confirmation: jsonb("confirmation").$type<Record<string, unknown>>(),
    scopes: text("scopes").array().notNull(),
  },
  (table) => [
    index("auth_oauth_access_token_client_id_idx").on(table.clientId),
    index("auth_oauth_access_token_session_id_idx").on(table.sessionId),
    index("auth_oauth_access_token_user_id_idx").on(table.userId),
    index("auth_oauth_access_token_auth_code_id_idx").on(table.authorizationCodeId),
    index("auth_oauth_access_token_refresh_id_idx").on(table.refreshId),
  ],
);

export const oauthConsent = pgTable(
  "auth_oauth_consent",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    scopes: text("scopes").array().notNull(),
    createdAt: date("created_at"),
    updatedAt: date("updated_at"),
  },
  (table) => [
    index("auth_oauth_consent_client_id_idx").on(table.clientId),
    index("auth_oauth_consent_user_id_idx").on(table.userId),
  ],
);

export const oauthClientAssertion = pgTable("auth_oauth_client_assertion", {
  id: text("id").primaryKey(),
  expiresAt: date("expires_at").notNull(),
});
