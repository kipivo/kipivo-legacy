import type { PersonalBoard } from "@kipivo/account/board";
import { maxFileBytes } from "@kipivo/account/files";
import type { AuditEvent } from "@kipivo/admin/audit";
import { accountRoles, defaultAccountRole } from "@kipivo/rbac";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  unique,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const accountRole = pgEnum("account_role", accountRoles);

const date = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => date("created_at").defaultNow().notNull();
const updatedAt = () =>
  date("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull();

export const user = pgTable("auth_user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  twoFactorEnabled: boolean("two_factor_enabled").default(false).notNull(),
  image: text("image"),
  role: accountRole("role").default(defaultAccountRole).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const personalApiKey = pgTable(
  "personal_api_key",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    digest: text("digest").notNull().unique(),
    suffix: text("suffix").notNull(),
    emailVerified: boolean("email_verified").notNull(),
    createdAt: createdAt(),
    expiresAt: date("expires_at").notNull(),
  },
  (table) => [index("personal_api_key_user_id_idx").on(table.userId)],
);

export const personalBoard = pgTable(
  "personal_board",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    tasks: jsonb("tasks").$type<PersonalBoard["tasks"]>().notNull(),
  },
  (table) => [
    check("personal_board_revision", sql`${table.revision} > 0`),
    check("personal_board_tasks", sql`jsonb_typeof(${table.tasks}) = 'array'`),
  ],
);

export const personalFile = pgTable(
  "personal_file",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    size: integer("size").notNull(),
    createdAt: date("created_at").notNull(),
  },
  (table) => [
    index("personal_file_user_created_id_idx").on(table.userId, table.createdAt, table.id),
    check("personal_file_size", sql`${table.size} between 0 and ${sql.raw(String(maxFileBytes))}`),
  ],
);

export const personalFileUpload = pgTable(
  "personal_file_upload",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    size: integer("size").notNull(),
    expiresAt: date("expires_at").notNull(),
  },
  (table) => [
    index("personal_file_upload_user_expiry_idx").on(table.userId, table.expiresAt),
    index("personal_file_upload_expiry_idx").on(table.expiresAt, table.id),
    check(
      "personal_file_upload_size",
      sql`${table.size} between 0 and ${sql.raw(String(maxFileBytes))}`,
    ),
  ],
);

export const pendingFileDeletion = pgTable(
  "pending_file_deletion",
  {
    storageKey: text("storage_key").primaryKey(),
    createdAt: createdAt(),
    availableAt: date("available_at").defaultNow().notNull(),
    leaseToken: uuid("lease_token"),
    attempts: integer("attempts").default(0).notNull(),
  },
  (table) => [
    index("pending_file_deletion_created_at_idx").on(table.createdAt),
    index("pending_file_deletion_available_idx").on(table.availableAt, table.storageKey),
  ],
);

export const adminAuditLog = pgTable(
  "admin_audit_log",
  {
    id: bigint("id", { mode: "bigint" }).generatedAlwaysAsIdentity().primaryKey(),
    createdAt: createdAt(),
    actorId: text("actor_id").notNull(),
    event: jsonb("event").$type<AuditEvent>().notNull(),
  },
  (t) => [index("admin_audit_log_action_id_idx").on(sql`(${t.event}->>'action')`, t.id)],
);

export const configKey = pgTable(
  "config_key",
  {
    key: text("key").primaryKey(),
    scope: text("scope", { enum: ["instance", "user"] }).notNull(),
    editor: text("editor", { enum: ["system", "admin", "owner"] }).notNull(),
    defaultValue: jsonb("default_value").$type<Record<string, unknown>>(),
  },
  (t) => [
    unique().on(t.key, t.scope),
    check(
      "config_key_policy",
      sql`(${t.scope} = 'instance' AND ${t.editor} IN ('system','admin')) OR (${t.scope} = 'user' AND ${t.editor} IN ('system','owner'))`,
    ),
    check(
      "config_key_default",
      sql`${t.defaultValue} IS NULL OR jsonb_typeof(${t.defaultValue}) = 'object'`,
    ),
  ],
);

export const configApp = pgTable(
  "config_app",
  {
    scope: text("scope").notNull().default("instance"),
    key: text("key").primaryKey(),
    value: jsonb("value").$type<Record<string, unknown>>().notNull(),
  },
  ({ key, value, scope }) => [
    foreignKey({
      columns: [key, scope],
      foreignColumns: [configKey.key, configKey.scope],
    }),
    check("config_app_scope", sql`${scope} = 'instance'`),
    check("config_app_object", sql`jsonb_typeof(${value}) = 'object'`),
    check(
      "config_app_admin_setup_state",
      sql`${key} <> 'admin_setup' OR ${value} IN ('{"status":"pending"}'::jsonb, '{"status":"closed"}'::jsonb)`,
    ),
  ],
);

export const configUser = pgTable(
  "config_user",
  {
    scope: text("scope").notNull().default("user"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").$type<Record<string, unknown>>().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.key, t.scope],
      foreignColumns: [configKey.key, configKey.scope],
    }),
    check("config_user_scope", sql`${t.scope} = 'user'`),
    primaryKey({ columns: [t.userId, t.key] }),
    check("config_user_object", sql`jsonb_typeof(${t.value}) = 'object'`),
  ],
);

export const session = pgTable(
  "auth_session",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    expiresAt: date("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    activeOrganizationId: text("active_organization_id"),
  },
  (table) => [index("auth_session_user_id_idx").on(table.userId)],
);

export const account = pgTable(
  "auth_account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: date("access_token_expires_at"),
    refreshTokenExpiresAt: date("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("auth_account_user_id_idx").on(table.userId),
    uniqueIndex("auth_account_provider_account_idx").on(table.providerId, table.accountId),
  ],
);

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

export const verification = pgTable(
  "auth_verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: date("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("auth_verification_identifier_idx").on(table.identifier)],
);

export const twoFactor = pgTable(
  "auth_two_factor",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").default(true).notNull(),
    failedVerificationCount: integer("failed_verification_count").default(0).notNull(),
    lockedUntil: date("locked_until"),
  },
  (table) => [
    index("auth_two_factor_secret_idx").on(table.secret),
    index("auth_two_factor_user_id_idx").on(table.userId),
  ],
);

export const passkey = pgTable(
  "auth_passkey",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    createdAt: date("created_at").defaultNow(),
    aaguid: text("aaguid"),
  },
  (table) => [
    index("auth_passkey_user_id_idx").on(table.userId),
    index("auth_passkey_credential_id_idx").on(table.credentialID),
  ],
);

export const jwks = pgTable("auth_jwks", {
  id: text("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: createdAt(),
  expiresAt: date("expires_at"),
  alg: text("alg"),
  crv: text("crv"),
});

export const deviceCode = pgTable("auth_device_code", {
  id: text("id").primaryKey(),
  deviceCode: text("device_code").notNull().unique(),
  userCode: text("user_code").notNull().unique(),
  userId: text("user_id"),
  expiresAt: date("expires_at").notNull(),
  status: text("status").notNull(),
  lastPolledAt: date("last_polled_at"),
  pollingInterval: integer("polling_interval"),
  clientId: text("client_id"),
  scope: text("scope"),
  resources: text("resources").array(),
  oauthClientId: text("oauth_client_id"),
});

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

export const organization = pgTable("auth_organization", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  logo: text("logo"),
  createdAt: createdAt(),
  metadata: text("metadata"),
});

export const orgBoard = pgTable(
  "org_board",
  {
    orgId: text("org_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    tasks: jsonb("tasks").$type<PersonalBoard["tasks"]>().notNull(),
  },
  (table) => [
    check("org_board_revision", sql`${table.revision} > 0`),
    check("org_board_tasks", sql`jsonb_typeof(${table.tasks}) = 'array'`),
  ],
);

export const member = pgTable(
  "auth_member",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").default("member").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("auth_member_organization_id_idx").on(table.organizationId),
    index("auth_member_user_id_idx").on(table.userId),
    uniqueIndex("auth_member_org_user_uidx").on(table.organizationId, table.userId),
  ],
);

export const invitation = pgTable(
  "auth_invitation",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role"),
    status: text("status").default("pending").notNull(),
    expiresAt: date("expires_at").notNull(),
    createdAt: createdAt(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("auth_invitation_organization_id_idx").on(table.organizationId),
    index("auth_invitation_email_idx").on(table.email),
  ],
);

export const authEmailJob = pgTable(
  "auth_email_job",
  {
    id: uuid("id").primaryKey(),
    payload: text("payload"),
    status: text("status", { enum: ["pending", "sent", "failed"] })
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: date("expires_at").notNull(),
    availableAt: date("available_at").notNull().defaultNow(),
    leaseToken: uuid("lease_token"),
    leaseUntil: date("lease_until"),
    createdAt: createdAt(),
    finishedAt: date("finished_at"),
    failure: text("failure", { enum: ["expired", "attempts", "provider", "disabled", "payload"] }),
  },
  (table) => [
    index("auth_email_job_available_idx")
      .on(table.availableAt, table.id)
      .where(sql`${table.status} = 'pending'`),
    index("auth_email_job_expires_idx")
      .on(table.expiresAt)
      .where(sql`${table.status} = 'pending'`),
    index("auth_email_job_finished_idx")
      .on(table.finishedAt)
      .where(sql`${table.finishedAt} is not null`),
    check("auth_email_job_status", sql`${table.status} in ('pending', 'sent', 'failed')`),
    check("auth_email_job_attempts", sql`${table.attempts} >= 0`),
    check(
      "auth_email_job_lease",
      sql`(${table.leaseToken} is null) = (${table.leaseUntil} is null)`,
    ),
    check(
      "auth_email_job_lifecycle",
      sql`
      (${table.status} = 'pending' and ${table.payload} is not null and ${table.finishedAt} is null)
      or (${table.status} <> 'pending' and ${table.payload} is null and ${table.finishedAt} is not null and ${table.leaseToken} is null)
    `,
    ),
  ],
);
