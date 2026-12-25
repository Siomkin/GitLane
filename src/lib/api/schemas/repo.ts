// Runtime schemas for `open_repo`, `recents_status`, `repo_forge`,
// `list_remotes`, and the identity reads — mirrors `src-tauri/src/git/types/repo.rs`.

import { z } from "zod";
import { ForgeKind } from "@/lib/api/git/types/repo";

export const repoSummarySchema = z.object({
  path: z.string(),
  workdir: z.string().nullable(),
  headBranch: z.string().nullable(),
  headOid: z.string().nullable(),
  detached: z.boolean(),
  /** True when HEAD is unborn (fresh `git init`, no commits yet) — the UI
   * shows "No commits yet" instead of "No branch". */
  unborn: z.boolean(),
  /** True when this checkout is a *linked* worktree. */
  isWorktree: z.boolean(),
  /** The main checkout's path for a linked worktree — the stable repository
   * identity (GL-109/GL-110); null for the main checkout itself. Optional for
   * fixtures; the backend always sends it. */
  mainPath: z.string().nullish(),
});

export const repoIdentitySchema = z.object({
  name: z.string(),
  email: z.string(),
  /** `user.signingkey` pinned locally, if any. */
  signingKey: z.string().optional(),
  /** `gpg.format` — "openpgp" or "ssh". */
  gpgFormat: z.string().optional(),
  /** `commit.gpgsign` pinned locally, if any. */
  gpgSign: z.boolean().optional(),
  /** `tag.gpgsign` pinned locally, if any. */
  tagGpgSign: z.boolean().optional(),
});

export const signingKeySchema = z.object({
  /** Written to `user.signingkey` — a full GPG fingerprint or SSH public-key
   * path. */
  value: z.string(),
  /** GPG uid, or SSH key type + comment. */
  label: z.string(),
  format: z.enum(["openpgp", "ssh"]),
});

export const recentStatusSchema = z.object({
  path: z.string(),
  exists: z.boolean(),
  branch: z.string().nullable(),
  /** True when the path is a *linked* worktree of some repository. */
  isWorktree: z.boolean(),
  /** The main checkout's path when `isWorktree` (see RepoSummary.mainPath).
   * Optional for fixtures; the backend always sends it. */
  mainPath: z.string().nullish(),
});

export const droppedPathProbeSchema = z.object({
  path: z.string(),
  kind: z.enum(["file", "missing", "folder", "repository"]),
  repoRoot: z.string().nullable(),
});

const forgeKindSchema = z.enum(Object.values(ForgeKind));

export const forgeCapabilitiesSchema = z.object({
  create: z.boolean(),
  mergeMethods: z.array(z.enum(["merge", "squash", "rebase"])),
  stateActions: z.array(z.enum(["close", "reopen", "ready"])),
  deleteBranch: z.boolean(),
  stacks: z.boolean(),
});

export const repoForgeSchema = z.object({
  /** True when the repo has at least one remote with a URL. */
  hasRemote: z.boolean(),
  /** Forge key (see {@link ForgeKind}), or null when the host is unrecognised. */
  kind: forgeKindSchema.nullable(),
  /** Human forge label ("GitHub", "GitLab", …), or null when unrecognised. */
  forge: z.string().nullable(),
  /** Remote host (e.g. "github.com"), or null when no remote is configured. */
  host: z.string().nullable(),
  /** Browser URL for the repo (`https://host/owner/repo`), or null when none. */
  webUrl: z.string().nullable(),
  /** The pull-request features this forge's adapter implements (Rust
   * `ForgeCapabilities`), or null when there is no remote or the host is not a
   * pull-request forge. Optional for fixtures; the backend always sends it. */
  capabilities: forgeCapabilitiesSchema.nullish(),
  /** Primary configured git remote whose effective push URL matches the
   * repository resolved by the active PR provider, or null when no configured
   * remote pushes to that repository. Optional for fixtures; the backend always
   * sends it. */
  prRemote: z.string().nullish(),
  /** All configured git remotes whose effective push URLs exclusively match
   * the resolved PR repository (same-repository aliases). Optional for
   * fixtures; the backend always sends it. */
  prRemotes: z.array(z.string()).optional(),
  /** Identifies the resolved PR repository across publish and create. */
  prRepositoryId: z.string().nullish(),
});

export const remoteInfoSchema = z.object({
  /** Remote name (e.g. "origin"). */
  name: z.string(),
  /** Fetch URL. */
  fetchUrl: z.string(),
  /** Push URL — equals the fetch URL unless a separate push URL is set. */
  pushUrl: z.string(),
  /** True for the repo's default (fetch/upstream) remote — not the push remote. */
  isDefault: z.boolean(),
  /** Explicit per-remote forge override from `remote.<name>.gitlaneForge`. */
  forgeOverride: z.string().optional(),
  /** Explicit per-remote Web/API base URL override from `remote.<name>.gitlaneWebUrl`. */
  webUrlOverride: z.string().optional(),
  /** Browser URL of the repository this remote pushes to; absent when it has no
   * web page (e.g. a local path). */
  webUrl: z.string().optional(),
});

export const forgeProbeResultSchema = z.object({
  /** Detected forge key (`"gitea"`, `"forgejo"`), or null when unrecognized. */
  kind: z.string().nullable(),
  /** Server-reported version string (e.g. `"1.23.4"`), or null. */
  version: z.string().nullable(),
  /** Canonicalized Web/API base URL that was probed. */
  webUrl: z.string(),
});
