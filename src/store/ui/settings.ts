// The global Settings modal and the one-shot editor intents repo-scoped
// surfaces hand it. Survives a repo switch — the repo-scoped windows in
// `windows.ts` do not.

import type { ForgeAuthProvider } from "@/lib/api";
import type { SliceSet } from "./slice";
import type { WindowsSlice } from "./windows";

export type SettingsTab =
  | "general"
  | "accounts"
  | "identities"
  | "ssh"
  | "agents"
  | "terminal"
  | "editors"
  | "prompts"
  | "shortcuts"
  | "about";

/** Seed values handed to the global Profiles editor when a repo-scoped surface
 * starts a create (e.g. adopting an unmanaged local identity). */
export interface ProfilePrefill {
  name?: string;
  email?: string;
  signingKey?: string;
  gpgFormat?: "openpgp" | "ssh";
  gpgSign?: boolean;
  tagGpgSign?: boolean;
}

/** A pending editor request for Settings → Profiles, set by repo-scoped
 * surfaces (the repo Identity panel, the title-bar chip) when they hand off
 * profile creation/editing to the global panel. Consumed once on mount. */
export type IdentitiesIntent =
  | { kind: "new"; prefill?: ProfilePrefill }
  | { kind: "edit"; id: string };

/** A pending connect request for Settings → Accounts: which provider's connect
 * view to land on. Set by auth-failure surfaces ("Fix authentication…"),
 * consumed once by the Accounts panel on mount. Never persisted. */
export type AccountsConnectIntent = "github" | ForgeAuthProvider;

/** Why the connect view was opened. `authFailure` (a "Fix authentication…"
 * toast) lands GitHub on its token form with no terminal instructions;
 * `permission` (a `forbidden` refusal) does the same and also highlights the
 * token's Contents: Read and write setting. */
export type AccountsConnectReason = "authFailure" | "permission";

/** Non-secret host + username + webRoot prefill when opening a provider's
 * connect view for an explicitly chosen remote or to replace an existing
 * keychain token in place. */
export interface AccountsConnectPrefill {
  host: string;
  username?: string;
  webRoot?: string | null;
  /** When false (ordinary connect from a selected remote), keep the provider's
   * default connect method rather than forcing the Access token tab. Defaults
   * to true for "Update token" flows. */
  replaceToken?: boolean;
}

/** Where App settings was opened from when a remote's "Connect account" handed
 * off to Accounts: drives the "Back to <repo>" link, and the account ids that
 * existed at hand-off let Repository settings spot the one new account to bind.
 * Account ids are non-secret locators. Transient — never persisted. */
export interface SettingsReturn {
  repoPath: string;
  repoName: string;
  remote: string;
  accountIdsBefore: string[];
}

export interface SettingsSlice {
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  /** Pending Settings → Profiles editor request (transient, consumed on mount). */
  identitiesIntent: IdentitiesIntent | null;
  accountsConnectIntent: AccountsConnectIntent | null;
  accountsConnectReason: AccountsConnectReason | null;
  accountsConnectPrefill: AccountsConnectPrefill | null;
  /** Pending Settings → AI Agents request to expand the CLI launcher card. */
  cliLauncherIntent: boolean;
  settingsReturn: SettingsReturn | null;
  /** One-shot hand-back for Repository settings after "Back to <repo>". */
  repoSettingsBindHint: SettingsReturn | null;

  openSettings: (tab?: SettingsTab) => void;
  closeSettings: () => void;
  setSettingsTab: (tab: SettingsTab) => void;
  /** Open global Settings → Profiles, optionally queueing an editor intent
   * (new/edit) for the panel to consume. */
  openIdentitiesSettings: (intent?: IdentitiesIntent) => void;
  /** Clear the pending Profiles editor request once the panel has consumed it. */
  clearIdentitiesIntent: () => void;
  /** Open global Settings → Accounts, optionally queueing a provider whose
   * connect view the panel should land on (auth-failure "Fix authentication…"). */
  openAccountsSettings: (
    intent?: AccountsConnectIntent,
    reason?: AccountsConnectReason,
    from?: SettingsReturn,
    prefill?: AccountsConnectPrefill,
  ) => void;
  /** Clear the pending Accounts connect request once the panel has consumed it. */
  clearAccountsConnectIntent: () => void;
  /** Open global Settings → AI Agents with the CLI launcher card expanded. */
  openCliLauncherSettings: () => void;
  /** Clear the pending CLI launcher expand request once consumed. */
  clearCliLauncherIntent: () => void;
  /** Close App settings and reopen Repository settings on Remotes, handing the
   * return record over as the bind hint. No-op without a return target. */
  returnToRepoSettings: () => void;
  clearRepoSettingsBindHint: () => void;
}

/** The global Settings modal owns the keyboard while it is up. */
export const overlayOpenSettings = (s: SettingsSlice) => s.settingsOpen;

export function createSettingsSlice(
  set: SliceSet<SettingsSlice & Pick<WindowsSlice, "repoSettingsOpen" | "repoSettingsSection">>,
): SettingsSlice {
  return {
    settingsOpen: false,
    settingsTab: "general",
    identitiesIntent: null,
    accountsConnectIntent: null,
    accountsConnectReason: null,
    accountsConnectPrefill: null,
    cliLauncherIntent: false,
    settingsReturn: null,
    repoSettingsBindHint: null,

    openSettings: (tab) => set((s) => ({ settingsOpen: true, settingsTab: tab ?? s.settingsTab })),
    closeSettings: () =>
      set({
        settingsOpen: false,
        identitiesIntent: null,
        accountsConnectIntent: null,
        accountsConnectReason: null,
        accountsConnectPrefill: null,
        cliLauncherIntent: false,
        settingsReturn: null,
      }),
    setSettingsTab: (tab) => set({ settingsTab: tab }),
    openIdentitiesSettings: (intent) =>
      set({ settingsOpen: true, settingsTab: "identities", identitiesIntent: intent ?? null }),
    clearIdentitiesIntent: () =>
      set((s) => (s.identitiesIntent === null ? s : { identitiesIntent: null })),
    openAccountsSettings: (intent, reason, from, prefill) =>
      set({
        settingsOpen: true,
        settingsTab: "accounts",
        accountsConnectIntent: intent ?? null,
        accountsConnectReason: reason ?? null,
        accountsConnectPrefill: prefill ?? null,
        settingsReturn: from ?? null,
      }),
    clearAccountsConnectIntent: () =>
      set((s) =>
        s.accountsConnectIntent === null &&
        s.accountsConnectReason === null &&
        s.accountsConnectPrefill === null
          ? s
          : { accountsConnectIntent: null, accountsConnectReason: null, accountsConnectPrefill: null },
      ),
    openCliLauncherSettings: () =>
      set({ settingsOpen: true, settingsTab: "agents", cliLauncherIntent: true }),
    clearCliLauncherIntent: () =>
      set((s) => (!s.cliLauncherIntent ? s : { cliLauncherIntent: false })),
    returnToRepoSettings: () =>
      set((s) =>
        s.settingsReturn === null
          ? s
          : {
              settingsOpen: false,
              identitiesIntent: null,
              accountsConnectIntent: null,
              accountsConnectReason: null,
              accountsConnectPrefill: null,
              settingsReturn: null,
              repoSettingsBindHint: s.settingsReturn,
              repoSettingsOpen: true,
              repoSettingsSection: "remotes",
            },
      ),
    clearRepoSettingsBindHint: () =>
      set((s) => (s.repoSettingsBindHint === null ? s : { repoSettingsBindHint: null })),
  };
}
