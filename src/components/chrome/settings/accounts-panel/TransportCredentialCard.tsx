import { useReducer, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ForgeAuthProvider } from "@/lib/api";
import { cn } from "@/lib/cn";
import { localized } from "@/lib/i18n";
import {
  defaultsToProviderTokenForPullRequests,
  isForgeAuthProvider,
  supportsProviderTokenAuth,
} from "@/lib/remotes/forgeHelp";
import { focusRing } from "@/lib/ui";
import { useAccounts } from "@/store/accounts";
import { useUi } from "@/store/ui";
import {
  CredentialSaveError,
  RemoteCheckResults,
  githubPasswordWarning,
  githubReadOnlyNote,
  secretPlaceholder,
  useCredentialSave,
} from "./provider-connect/credential-entry";
import { inputCls } from "./provider-connect/ui";
import { providerInitials, providerLabel, type ProviderKey } from "./providers";

export interface TransportCredentialAccount {
  provider: ProviderKey;
  credentialHost: string;
  credentialPath: string | null;
  login: string;
  remoteName: string;
}

type CredentialMessage = { tone: "ok" | "warn" | "error"; text: string };
interface CredentialDraftState {
  editing: boolean;
  usernameDraft: string;
  password: string;
  useForPullRequests: boolean;
  message: CredentialMessage | null;
}

type CredentialDraftAction =
  | { type: "open"; login: string; provider: ProviderKey }
  | { type: "close" }
  | { type: "username"; value: string }
  | { type: "password"; value: string }
  | { type: "useForPullRequests"; value: boolean }
  | { type: "message"; value: CredentialMessage | null }
  | { type: "saved"; value: CredentialMessage };

const initialCredentialDraft = (provider: ProviderKey): CredentialDraftState => ({
  editing: false,
  usernameDraft: "",
  password: "",
  useForPullRequests: defaultsToProviderTokenForPullRequests(provider),
  message: null,
});

function credentialDraftReducer(
  state: CredentialDraftState,
  action: CredentialDraftAction,
): CredentialDraftState {
  switch (action.type) {
    case "open":
      return {
        editing: true,
        usernameDraft: action.login,
        password: "",
        useForPullRequests: defaultsToProviderTokenForPullRequests(action.provider),
        message: null,
      };
    case "close":
      return { ...state, editing: false };
    case "username":
      return { ...state, usernameDraft: action.value };
    case "password":
      return { ...state, password: action.value };
    case "useForPullRequests":
      return { ...state, useForPullRequests: action.value };
    case "message":
      return { ...state, message: action.value };
    case "saved":
      return { ...state, editing: false, password: "", message: action.value };
  }
}

export function TransportCredentialCard({ account }: { account: TransportCredentialAccount }) {
  const { t } = useTranslation(["settings", "common"]);
  const [draft, dispatchDraft] = useReducer(
    credentialDraftReducer,
    account.provider,
    initialCredentialDraft,
  );
  const saveRemoteCredential = useAccounts((s) => s.saveRemoteCredential);
  const saveGithubToken = useAccounts((s) => s.saveGithubToken);
  const saveProviderToken = useAccounts((s) => s.saveProviderToken);
  const forgetHttpsCredential = useAccounts((s) => s.forgetHttpsCredential);
  const setRemoteUsername = useAccounts((s) => s.setRemoteUsername);
  const requestConfirm = useUi((s) => s.requestConfirm);
  const { outcome, setOutcome, busy, run, forgetThenRetry } = useCredentialSave();
  const username = draft.editing ? draft.usernameDraft : account.login;
  const disabled = busy || username.trim() === "" || draft.password === "";
  const warning = githubPasswordWarning(account.credentialHost, draft.password);
  const forge = providerLabel(account.provider);
  const trackedProvider: ForgeAuthProvider | undefined = isForgeAuthProvider(account.provider)
    ? account.provider
    : undefined;
  const canTryPullRequests = supportsProviderTokenAuth(account.provider);

  const toggleEditing = () => {
    // A failure and its recovery belong to the draft they came from.
    setOutcome(null);
    if (draft.editing) {
      dispatchDraft({ type: "close" });
      return;
    }
    dispatchDraft({ type: "open", login: account.login, provider: account.provider });
  };

  const github = account.provider === "github";
  // Set once a GitHub save fell back to the helper after the keychain refused,
  // so a missing helper then reads as "neither storage is available".
  const [viaHelper, setViaHelper] = useState(false);

  // GitHub: GitLane's own keychain token, which sets the user's helpers aside
  // for this host, so a stale or non-answering helper entry cannot get in the way.
  const saveAsGitlaneToken = () => {
    const typed = username.trim();
    // Git looks the token up by the URL's username, so keep its spelling.
    const user = typed.toLowerCase() === account.login.toLowerCase() ? account.login : typed;
    dispatchDraft({ type: "message", value: null });
    setViaHelper(false);
    void run(() => saveGithubToken(account.credentialHost, user, draft.password)).then(async (next) => {
      if (!next.ok) return;
      if (user !== account.login) await setRemoteUsername(account.remoteName, user);
      dispatchDraft({ type: "saved", value: { tone: "ok", text: t("settings:accounts.card.savedGitlaneToken") } });
    });
  };

  const save = () => (github ? saveAsGitlaneToken() : saveWithHelper());

  const saveWithHelper = () => {
    const cleanUser = username.trim();
    dispatchDraft({ type: "message", value: null });
    if (github) setViaHelper(true);
    void run(() => saveRemoteCredential(account.remoteName, cleanUser, draft.password)).then(async (saved) => {
      // A failure renders inline from `outcome` with the backend's own message.
      if (!saved.ok) return;
      if (canTryPullRequests && trackedProvider && draft.useForPullRequests) {
        const prSaved = await saveProviderToken(
          trackedProvider,
          account.credentialHost,
          cleanUser,
          draft.password,
        );
        if (!prSaved) {
          setOutcome(null);
          dispatchDraft({
            type: "message",
            value: {
              tone: "warn",
              text: t("settings:accounts.card.savedTransportPrFailed"),
            },
          });
          return;
        }
        dispatchDraft({
          type: "saved",
          value: { tone: "ok", text: t("settings:accounts.card.savedTransportAndPrs") },
        });
        return;
      }
      dispatchDraft({ type: "saved", value: { tone: "ok", text: t("settings:accounts.card.savedTransport") } });
    });
  };
  const forget = () =>
    requestConfirm({
      title: localized("settings:accounts.card.forgetTitle", { forge }),
      message: localized("settings:accounts.card.forgetMessage"),
      confirmLabel: localized("settings:accounts.card.forget"),
      danger: true,
      onConfirm: () =>
        void forgetHttpsCredential(account.credentialHost, account.credentialPath, account.login, trackedProvider),
    });
  const remove = () =>
    requestConfirm({
      title: localized("settings:accounts.card.removeTitle", { login: account.login, remote: account.remoteName }),
      message: localized("settings:accounts.card.removeMessage"),
      confirmLabel: localized("settings:accounts.card.remove"),
      danger: true,
      onConfirm: () => void setRemoteUsername(account.remoteName, null),
    });

  return (
    <div className="px-3.5 py-3">
      <div className="flex items-center gap-3">
        <span className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-[11px] bg-black/[0.06] text-[12px] font-bold text-neutral-500 dark:bg-white/[0.08] dark:text-neutral-300">
          {providerInitials(forge)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13.5px] font-semibold text-neutral-900 dark:text-white">@{account.login}</span>
            <span className="grid h-[17px] place-items-center rounded-full bg-blue-500/12 px-2 text-[10px] font-semibold text-blue-600 dark:text-blue-400">
              {t("settings:accounts.card.gcmHelperBadge")}
            </span>
          </div>
          <div className="mt-0.5 truncate text-[12px] text-neutral-500 dark:text-neutral-400">
            {t("settings:accounts.card.transportOnlyLine", {
              remote: account.remoteName,
              host: account.credentialHost,
            })}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={toggleEditing}
            className={cn(
              "rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium text-neutral-500 transition hover:bg-black/[0.04] hover:text-neutral-700 dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-neutral-200",
              focusRing,
            )}
          >
            {draft.editing ? t("common:actions.cancel") : t("settings:accounts.card.update")}
          </button>
          <button
            type="button"
            onClick={forget}
            className={cn(
              "rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium text-neutral-500 transition hover:bg-rose-500/10 hover:text-rose-600 dark:text-neutral-400 dark:hover:text-rose-400",
              focusRing,
            )}
          >
            {t("settings:accounts.card.forget")}
          </button>
          <button
            type="button"
            onClick={remove}
            className={cn(
              "rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium text-neutral-500 transition hover:bg-rose-500/10 hover:text-rose-600 dark:text-neutral-400 dark:hover:text-rose-400",
              focusRing,
            )}
          >
            {t("settings:accounts.card.remove")}
          </button>
        </div>
      </div>
      {draft.editing && (
        <div className="mt-3 rounded-lg border border-black/[0.06] bg-black/[0.025] p-3 dark:border-white/[0.08] dark:bg-white/[0.04]">
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              value={username}
              onChange={(e) => dispatchDraft({ type: "username", value: e.target.value })}
              placeholder={t("settings:accounts.credentials.httpsUsernamePlaceholder")}
              spellCheck={false}
              className={inputCls}
            />
            <input
              value={draft.password}
              onChange={(e) => dispatchDraft({ type: "password", value: e.target.value })}
              placeholder={secretPlaceholder(account.provider)}
              type="password"
              spellCheck={false}
              className={cn(
                "h-9 rounded-lg border border-black/10 bg-white px-2.5 text-[12.5px] text-neutral-700 placeholder:text-neutral-400 dark:border-white/[0.14] dark:bg-neutral-800 dark:text-neutral-200",
                focusRing,
              )}
            />
          </div>
          {canTryPullRequests && (
            <label className="mt-2 flex items-center gap-2 text-[12px] font-medium text-neutral-600 dark:text-neutral-300">
              <input
                type="checkbox"
                checked={draft.useForPullRequests}
                onChange={(e) =>
                  dispatchDraft({ type: "useForPullRequests", value: e.target.checked })
                }
                className="h-4 w-4 accent-[var(--accent)]"
              />
              {t("settings:accounts.card.tryForPullRequests")}
            </label>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={save}
              className={cn(
                "h-9 rounded-lg bg-[var(--accent)] px-3.5 text-[12.5px] font-semibold text-white disabled:opacity-40",
                focusRing,
              )}
            >
              {t("settings:accounts.card.saveCredential")}
            </button>
            <span className="text-[11.5px] leading-snug text-neutral-400 dark:text-neutral-500">
              {github ? (
                <>
                  {t("settings:accounts.card.storeKeychainHintBefore")}{" "}
                  <span className="font-mono">{account.remoteName}</span>.
                </>
              ) : (
                <>
                  {t("settings:accounts.card.storeHelperHintBefore")}{" "}
                  <span className="font-mono">{account.remoteName}</span>{" "}
                  {t("settings:accounts.card.storeHelperHintMiddle")}
                  {canTryPullRequests && draft.useForPullRequests
                    ? ` ${t("settings:accounts.card.storeHelperHintKeychain")}`
                    : ""}
                  .
                </>
              )}
            </span>
          </div>
        </div>
      )}
      {draft.editing && warning && (
        <p className="mt-2 text-[12px] font-medium text-amber-600 dark:text-amber-400">{warning}</p>
      )}
      {outcome?.ok === false && (
        <CredentialSaveError
          failure={outcome}
          busy={busy}
          keychainFailed={viaHelper}
          onForgetShadowed={(name) =>
            forgetThenRetry({ host: account.credentialHost, path: account.credentialPath }, name, saveWithHelper)
          }
          onUseHelper={github ? saveWithHelper : undefined}
          onUseGitlaneToken={github ? saveAsGitlaneToken : undefined}
        />
      )}
      {outcome?.ok === true && (
        <RemoteCheckResults
          checks={outcome.checks}
          note={outcome.note}
          readOnlyNote={github ? githubReadOnlyNote() : undefined}
        />
      )}
      {draft.message && (
        <div
          className={cn(
            "mt-2 text-[12px] font-medium",
            draft.message.tone === "ok" && "text-emerald-600 dark:text-emerald-400",
            draft.message.tone === "warn" && "text-amber-600 dark:text-amber-400",
            draft.message.tone === "error" && "text-rose-600 dark:text-rose-400",
          )}
        >
          {draft.message.text}
        </div>
      )}
    </div>
  );
}
