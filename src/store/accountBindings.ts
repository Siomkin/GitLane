// Pure helpers for the repo-level PR-account binding. Since the gitcredentials
// rework, per-REMOTE account choice lives in git itself (the https URL's
// username — see lib/remotes/remotes.ts); localStorage only keeps which account the
// **PR API** talks as (not a git operation), in the pre-GL-129 v2 shape that
// released builds already wrote. No Zustand, no IPC.

import type { GithubAccountRef } from "@/lib/api";
import { isRemoteLocator } from "@/lib/paths";
import type { RemoteUrlInfo } from "@/lib/remotes/remotes";
import { pickProviderTokenForHost, readRemoteTokenChoice, type StoredProviderToken } from "./accountsStorage";

export interface RepoAccountBindingV2 extends GithubAccountRef {
  version: 2;
}

/** Explicit "no PR account for this repo". Persisted (rather than deleting the
 * entry) so the choice is durable — on reopen it stays unbound instead of
 * silently falling back to the active `gh` account. */
export interface RepoAccountUnboundV2 {
  version: 2;
  unbound: true;
}

/** Every shape a repo's entry may hold: v2 bound/unbound, the original bare
 * string, or the GL-129-era v3 per-remote map (migrated by `syncRepoAccount`
 * into URL usernames; never written again). */
export type StoredRepoAccountEntry =
  | RepoAccountBindingV2
  | RepoAccountUnboundV2
  | { version: 3; remotes: Record<string, GithubAccountRef | { unbound: true } | string> }
  | string;

/** The subset of the store's `Account` the resolution rules need. */
export interface BindableAccount {
  id: string;
  provider: string;
  host: string;
  accountId: string;
  login: string;
  username: string;
  ref: GithubAccountRef;
}

export const STORED_ACCOUNT = {
  /** The binding matched a loaded account. */
  Account: "account",
  /** A durable "no account" — the user unbound this remote on purpose. */
  Unbound: "unbound",
  /** No usable binding; the caller picks the default. */
  Unset: "unset",
  /** A binding exists but matches no loaded account (a temporarily missing
   * account must never silently fall through to a different identity). */
  Unresolved: "unresolved",
} as const;
export type StoredAccountKind = (typeof STORED_ACCOUNT)[keyof typeof STORED_ACCOUNT];

/** In-memory outcome of matching a stored binding against the loaded account
 * list. Distinct from the persisted entry: nothing here is written back. */
export type StoredAccountResolution<A extends BindableAccount = BindableAccount> =
  | { kind: typeof STORED_ACCOUNT.Account; account: A }
  | { kind: typeof STORED_ACCOUNT.Unbound }
  | { kind: typeof STORED_ACCOUNT.Unset }
  | { kind: typeof STORED_ACCOUNT.Unresolved };

/** Stable account key — mirrors `Account.id` construction in `accounts.ts`. */
export function accountKey(ref: GithubAccountRef): string {
  return `${ref.provider}:${ref.host}:${ref.accountId}`;
}

/** Legacy (pre-v2) bindings stored a bare username-ish string; match it against
 * everything an old build might have written.
 * remove-after: v3.0 — delete last of the shims; an unmatched legacy binding already fails closed. */
export function accountMatchesLegacy(account: BindableAccount, legacy: string): boolean {
  return (
    account.id === legacy ||
    account.username === legacy ||
    account.login === legacy ||
    account.accountId === legacy
  );
}

/** Resolve a stored PR-account entry against the loaded account list.
 * - v2 ref → exact id match, else the {provider, host, login} fallback (an
 *   unhealthy account's id degrades to its login — GL-119).
 * - legacy string → loose match.
 * - v2 explicit unbound → `{ kind: "unbound" }` (durable "no PR account").
 * - v3 map (interim GL-129 shape) → resolves as unset here; `syncRepoAccount`
 *   handles the one-shot migration into git config once remotes are known.
 * - absent / unresolvable → `{ kind: "unset" }` (caller decides the default). */
export function resolvePrAccount<A extends BindableAccount>(
  entry: StoredRepoAccountEntry | undefined,
  accounts: A[],
): StoredAccountResolution<A> {
  if (entry === undefined) return { kind: STORED_ACCOUNT.Unset };
  if (typeof entry === "string") {
    const account = accounts.find((a) => accountMatchesLegacy(a, entry));
    return account ? { kind: STORED_ACCOUNT.Account, account } : { kind: STORED_ACCOUNT.Unset };
  }
  if ("remotes" in entry) return { kind: STORED_ACCOUNT.Unset };
  if ("unbound" in entry) return { kind: STORED_ACCOUNT.Unbound };
  const account =
    accounts.find((a) => a.id === accountKey(entry)) ??
    (entry.login
      ? accounts.find(
          (a) => a.provider === entry.provider && a.host === entry.host && a.login === entry.login,
        )
      : undefined);
  return account ? { kind: STORED_ACCOUNT.Account, account } : { kind: STORED_ACCOUNT.Unset };
}

// ---- v3 per-remote bindings (interim GL-129 shape, read for migration only) ----

export type RemoteBindingV3 = Extract<StoredRepoAccountEntry, { version: 3; remotes: unknown }>;
export type RemoteBindingValue = RemoteBindingV3["remotes"][string];

/** Whether `account` can serve the remote described by `info` — the account's
 * host is the remote's credential authority (or the bare host when the remote
 * URL carries a `www.` prefix the account list normalizes away). */
export function accountMatchesRemoteHost(
  account: Pick<BindableAccount, "host">,
  info: { host: string | null; credentialHost: string | null },
) {
  if (!info.host || !info.credentialHost) return false;
  return account.host === info.credentialHost || (info.credentialHost.startsWith("www.") && account.host === info.host);
}

export function isV3Binding(entry: StoredRepoAccountEntry | undefined): entry is RemoteBindingV3 {
  // Check the version tag too, not just the `remotes` key: corrupt/foreign
  // localStorage shaped like `{ remotes: … }` must not enter the v3 migration
  // path (it falls through to the v2/legacy rules, which fail closed).
  return (
    typeof entry === "object" &&
    entry !== null &&
    "remotes" in entry &&
    "version" in entry &&
    entry.version === 3
  );
}

export function resolveRemoteBinding<A extends BindableAccount>(
  binding: RemoteBindingValue | undefined,
  accounts: A[],
): StoredAccountResolution<A> {
  if (binding === undefined) return { kind: STORED_ACCOUNT.Unset };
  if (typeof binding === "string") {
    const account = accounts.find((a) => accountMatchesLegacy(a, binding));
    return account
      ? { kind: STORED_ACCOUNT.Account, account }
      : { kind: STORED_ACCOUNT.Unresolved };
  }
  if ("unbound" in binding) return { kind: STORED_ACCOUNT.Unbound };
  const resolved = resolvePrAccount({ version: 2, ...binding }, accounts);
  switch (resolved.kind) {
    case STORED_ACCOUNT.Unset:
      return { kind: STORED_ACCOUNT.Unresolved };
    case STORED_ACCOUNT.Unbound:
    case STORED_ACCOUNT.Unresolved:
    case STORED_ACCOUNT.Account:
      return resolved;
  }
}

export function prEntryFromRemoteBinding(
  binding: RemoteBindingValue | undefined,
  accounts: BindableAccount[],
): StoredRepoAccountEntry | undefined {
  const resolved = resolveRemoteBinding(binding, accounts);
  switch (resolved.kind) {
    case STORED_ACCOUNT.Unbound:
      return { version: 2, unbound: true };
    case STORED_ACCOUNT.Unset:
    case STORED_ACCOUNT.Unresolved:
      return undefined;
    case STORED_ACCOUNT.Account:
      return { version: 2, ...resolved.account.ref };
  }
}

/** The default-remote selection a legacy (pre-gitcredentials) binding encodes:
 * v3 maps resolve their default-remote entry; v2/legacy entries resolve
 * repo-wide. `{ kind: "unresolved" }` (unlike `resolvePrAccount`'s
 * `{ kind: "unset" }`) distinguishes "a binding exists but no loaded account
 * matches it" so the caller can wait instead of silently switching identity. */
export function legacyDefaultSelection<A extends BindableAccount>(
  entry: StoredRepoAccountEntry | undefined,
  defaultRemoteName: string | null,
  accounts: A[],
): StoredAccountResolution<A> {
  if (isV3Binding(entry)) {
    return defaultRemoteName
      ? resolveRemoteBinding(entry.remotes[defaultRemoteName], accounts)
      : { kind: STORED_ACCOUNT.Unset };
  }
  const resolved = resolvePrAccount(entry, accounts);
  if (resolved.kind === STORED_ACCOUNT.Unset && entry !== undefined)
    return { kind: STORED_ACCOUNT.Unresolved };
  return resolved;
}

/** Pick the PR-API account for the open repo. Derived-from-URL wins; a legacy
 * stored binding is the upgrade bridge when the HTTPS URL has no username;
 * SSH or no remote falls back to the `gh` active account; unbound/unresolved
 * mean "no account, do not fall back". */
export function selectDefaultAccount<A extends BindableAccount>({
  defaultRemote,
  derived,
  stored,
  activeAccountId,
  accounts,
}: {
  defaultRemote: { ssh: boolean } | null;
  derived: A | null;
  stored: StoredAccountResolution<A>;
  activeAccountId: string | null;
  accounts: A[];
}): A | null {
  if (defaultRemote && !defaultRemote.ssh) {
    return derived ?? (stored.kind === STORED_ACCOUNT.Account ? stored.account : null);
  }
  switch (stored.kind) {
    case STORED_ACCOUNT.Unbound:
    case STORED_ACCOUNT.Unresolved:
      return null;
    case STORED_ACCOUNT.Unset:
      return accounts.find((a) => a.id === activeAccountId) ?? null;
    case STORED_ACCOUNT.Account:
      return stored.account;
  }
}

/** Whether a local repository's default remote is a bare GitHub HTTPS URL
 * (no URL username) whose transport and account picker already resolve to a
 * saved GitHub keychain token. When true, stale legacy `gh` bindings in
 * localStorage must not shadow that token for pull requests. */
export function bareGithubRemoteUsesKeychainToken(
  path: string,
  bindingKey: string,
  defaultRemoteName: string | null,
  defaultInfo: RemoteUrlInfo | null,
  providerTokens: Record<string, StoredProviderToken>,
): boolean {
  if (isRemoteLocator(path) || !defaultInfo || defaultInfo.ssh || defaultInfo.user) return false;
  if (defaultInfo.provider !== "github" || !defaultInfo.credentialHost) return false;
  const chosen = defaultRemoteName ? readRemoteTokenChoice(bindingKey, defaultRemoteName) : undefined;
  return pickProviderTokenForHost(providerTokens, defaultInfo.credentialHost, "github", chosen) !== undefined;
}

/** Resolve the default-remote `gh` account for `syncRepoAccount`, suppressing
 * stale legacy `localStorage` bindings when a bare GitHub HTTPS remote already
 * resolves to a saved keychain token. */
export function resolveRepoDefaultAccount<A extends BindableAccount>(opts: {
  path: string;
  bindingKey: string;
  entry: StoredRepoAccountEntry | undefined;
  defaultRemoteName: string | null;
  defaultInfo: RemoteUrlInfo | null;
  derivedDefault: A | null;
  activeAccountId: string | null;
  accounts: A[];
  providerTokens: Record<string, StoredProviderToken>;
}): { selected: A | null; usesKeychainToken: boolean } {
  const usesKeychainToken = bareGithubRemoteUsesKeychainToken(
    opts.path,
    opts.bindingKey,
    opts.defaultRemoteName,
    opts.defaultInfo,
    opts.providerTokens,
  );
  const stored = usesKeychainToken
    ? { kind: STORED_ACCOUNT.Unset }
    : legacyDefaultSelection(opts.entry, opts.defaultRemoteName, opts.accounts);
  const selected = selectDefaultAccount({
    defaultRemote: opts.defaultInfo ? { ssh: opts.defaultInfo.ssh } : null,
    derived: opts.derivedDefault,
    stored,
    activeAccountId: opts.activeAccountId,
    accounts: opts.accounts,
  });
  return { selected, usesKeychainToken };
}

export function accountRefFromApi(a: {
  provider?: GithubAccountRef["provider"];
  host?: string;
  accountId?: string;
  login?: string;
  username: string;
}): GithubAccountRef {
  return {
    provider: a.provider ?? "gh",
    host: a.host ?? "github.com",
    accountId: a.accountId || a.login || a.username,
    login: a.login || a.username,
  };
}
