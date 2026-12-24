import { ForgeKind } from "@/lib/api";
import type { RepoForge } from "@/lib/api";
import { supportsPullRequests } from "@/lib/remotes/forgeHelp";
import { authoritiesMatch } from "@/lib/remotes/remoteForge";

/** Remote-provider indicator states (mirrors the design's `provider` tweak). */
export type ProviderState = "connected" | "transport-auth" | "needs-auth" | "unsupported" | "missing" | "error";

/** Auth signals the derivation reads from the accounts store. */
export interface ProviderAuthCtx {
  accounts: { host: string }[];
  accountsError: string | null;
  accountsLoading: boolean;
  repoAccountRef: { host: string } | null;
  /** Whether PR/MR API auth is ready for the active forge (e.g. glab/token for
   * GitLab, keychain token for Bitbucket/Gitea/Forgejo/GitHub, or Origin CLI). */
  prAuthReady: boolean;
  /** Whether the active forge's PR auth relies on an async CLI probe (`glab` /
   * `origin`) that should stay optimistic until `forgeAuthSettled`. */
  awaitsForgeAuth?: boolean;
  /** Whether the remote has a visible git transport auth signal: SSH or HTTPS
   * userinfo. Bare HTTPS helper/GCM credentials may exist, but the URL alone
   * cannot prove that they are configured. */
  transportConfigured: boolean;
  /** True once the non-GitHub forge CLI probe has settled (list or error). */
  forgeAuthSettled: boolean;
}

/** Resolve the provider indicator's state — the *connection* status of the
 * repo's remote, surfaced as a link to the repo on its host:
 *   - missing         no remote configured
 *   - unsupported     remote host GitLane doesn't recognise as a forge
 *   - connected       recognised forge whose PR/MR API auth is ready (or non-PR forge)
 *   - transport-auth  git fetch/push auth is configured, but PR/MR API auth is not
 *   - needs-auth      recognised forge with no known transport/API auth signal yet
 *   - error           GitHub remote whose account probe failed (e.g. `gh` missing) */
export const deriveProviderState = (forge: RepoForge, ctx: ProviderAuthCtx): ProviderState => {
  if (!forge.hasRemote) return "missing";
  if (forge.kind === null) return "unsupported";
  if (!supportsPullRequests(forge.kind)) return "connected";
  if (forge.kind !== ForgeKind.GitHub) {
    if (ctx.prAuthReady) return "connected";
    if (ctx.awaitsForgeAuth && !ctx.forgeAuthSettled) return "connected";
    return ctx.transportConfigured ? "transport-auth" : "needs-auth";
  }
  // GitHub — surface sign-in state via the accounts store (gh accounts + keychain token).
  if (ctx.accountsLoading && ctx.accounts.length === 0) return "connected";
  // Case-insensitive + port-tolerant matching (mirrors backend `authorities_match`).
  const host = (forge.host ?? "github.com").toLowerCase();
  const bound = ctx.repoAccountRef !== null && authoritiesMatch(ctx.repoAccountRef.host, host);
  const hasAccount = ctx.accounts.some((a) => authoritiesMatch(a.host, host));
  if (ctx.accountsError) return "error";
  if (bound || hasAccount || ctx.prAuthReady) return "connected";
  if (ctx.transportConfigured) return "transport-auth";
  return "needs-auth";
};
