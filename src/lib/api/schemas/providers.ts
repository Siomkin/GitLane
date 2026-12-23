// Runtime schemas for the non-GitHub provider auth surface (forge auth status,
// credential helpers, GitLane-owned provider tokens, native OAuth) — the
// types in `providers.ts` are inferred from these. Nothing here ever carries a secret.

import { z } from "zod";
import { ForgeKind } from "@/lib/api/git/types/repo";

export const forgeAuthProviderSchema = z.enum([
  "gitlab",
  "bitbucket",
  "azure-devops",
  "gitea",
  "forgejo",
  ForgeKind.CursorOrigin,
]);

/** `TokenProvider`: a forge-auth provider or GitHub (a pasted GitHub token). */
export const tokenProviderSchema = z.union([forgeAuthProviderSchema, z.literal("github")]);

export const forgeAccountSchema = z.object({
  username: z.string(),
  name: z.string().optional(),
});

export const forgeAuthStatusSchema = z.object({
  provider: forgeAuthProviderSchema,
  forge: z.string(),
  cli: z.string().nullable(),
  authMethod: z.string(),
  available: z.boolean(),
  authenticated: z.boolean().nullable(),
  loginCommand: z.string(),
  docsUrl: z.string(),
  notes: z.string(),
  /** Present only when authenticated and GitLane could resolve the account. */
  account: forgeAccountSchema.optional(),
});

export const credentialSaveResultSchema = z.object({
  username: z.string(),
  helper: z.string(),
});

export const credentialForgetResultSchema = z.object({
  helper: z.string(),
});

export const providerTokenStatusSchema = z.object({
  provider: z.string(),
  host: z.string(),
  accountId: z.string(),
  login: z.string(),
  hasToken: z.boolean(),
});

export const providerOauthResultSchema = z.object({
  provider: z.string(),
  host: z.string(),
  accountId: z.string(),
  login: z.string(),
  name: z.string().optional(),
  transportUsername: z.string(),
  hasToken: z.boolean(),
});
