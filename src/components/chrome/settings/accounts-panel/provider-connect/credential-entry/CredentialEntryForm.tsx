// Save an HTTPS token/password for a forge. The GCM/helper setup card embeds
// this in helper-only mode: GitLane sends the credential once to
// `git credential approve`, then Git Credential Manager / the configured helper
// owns storage.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { defaultTransportUsername, isForgeAuthProvider } from "@/lib/remotes/forgeHelp";
import type { ForgeAuthProvider } from "@/lib/api";
import { useAccounts } from "@/store/accounts";
import { inputCls } from "@/components/chrome/settings/accounts-panel/provider-connect/ui";
import {
  canSubmit,
  githubPasswordWarning,
  hostFieldInitiallyEditable,
  resolveHost,
  secretPlaceholder,
} from "./credentialEntry";
import { CredentialSaveError } from "./CredentialSaveError";
import { githubReadOnlyNote, RemoteCheckResults } from "./RemoteCheckResults";
import type { CredentialSaveOutcome } from "@/store/accounts/credentialChecks";
import { useCredentialSave } from "./useCredentialSave";

export function CredentialEntryForm({ provider, usernameHint }: { provider: string; usernameHint?: string | null }) {
  const { t } = useTranslation("settings");
  const saveHttpsCredential = useAccounts((s) => s.saveHttpsCredential);
  const saveGithubToken = useAccounts((s) => s.saveGithubToken);
  const { outcome, busy, run, forgetThenRetry } = useCredentialSave();
  const [host, setHost] = useState(() => resolveHost(provider));
  const [hostEditable, setHostEditable] = useState(() => hostFieldInitiallyEditable(provider));
  const [advanced, setAdvanced] = useState(false);
  const [path, setPath] = useState("");
  const [username, setUsername] = useState(() => usernameHint ?? defaultTransportUsername(provider) ?? "");
  const [password, setPassword] = useState("");
  const disabled = busy || !canSubmit({ host, path, username, password });
  const warning = githubPasswordWarning(host, password);

  const github = provider === "github";
  // Keep the pasted secret on a failed save so the user can retry without
  // re-pasting — and when the helper never answered, so it can become a
  // GitLane token instead.
  const settle = (next: CredentialSaveOutcome) => {
    const nothingReached = next.ok && next.checks.some((c) => !c.ok && c.code === "credentialsMissing");
    if (next.ok && !(github && nothingReached)) setPassword("");
  };
  const submit = () => {
    const trackedProvider: ForgeAuthProvider | undefined = isForgeAuthProvider(provider) ? provider : undefined;
    void run(() => saveHttpsCredential(host.trim(), path.trim() || null, username.trim(), password, trackedProvider)).then(
      settle,
    );
  };
  const useGitlaneToken = () => void run(() => saveGithubToken(host.trim(), username.trim(), password)).then(settle);

  return (
    <div>
      <div className="mb-2 inline-flex items-center gap-1 rounded-lg border border-black/10 p-0.5 dark:border-white/[0.12]">
        <span className="px-2.5 py-1 text-[11.5px] font-semibold text-neutral-500 dark:text-neutral-400">
          {t("accounts.credentials.gcmTitle")}
        </span>
      </div>
      <p className="mb-2 text-[11.5px] leading-relaxed text-neutral-400 dark:text-neutral-500">
        {t("accounts.credentials.gcmSubtitle")}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder={t("accounts.credentials.httpsUsernamePlaceholder")}
          spellCheck={false}
          className={inputCls}
        />
        <input
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={secretPlaceholder(provider)}
          aria-label={github ? t("accounts.credentials.patAria") : t("accounts.credentials.tokenOrPasswordAria")}
          type="password"
          spellCheck={false}
          className={cn(
            "h-9 rounded-lg border border-black/10 bg-white px-2.5 text-[12.5px] text-neutral-700 placeholder:text-neutral-400 dark:border-white/[0.14] dark:bg-neutral-800 dark:text-neutral-200",
            focusRing,
          )}
        />
        {hostEditable && (
          <input value={host} onChange={(e) => setHost(e.target.value)} placeholder={t("accounts.credentials.hostPlaceholder")} spellCheck={false} className={inputCls} />
        )}
        {advanced && (
          <input
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder={t("accounts.credentials.pathScopePlaceholder")}
            spellCheck={false}
            className={inputCls}
          />
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-neutral-400 dark:text-neutral-500">
        <span>
          {t("accounts.credentials.onPrefix")}{" "}
          <span className="font-mono text-neutral-500 dark:text-neutral-400">{hostEditable ? host || "…" : host}</span>
        </span>
        {!hostEditable && (
          <button
            type="button"
            onClick={() => setHostEditable(true)}
            className="font-semibold text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
          >
            {t("accounts.credentials.edit")}
          </button>
        )}
        {!advanced && (
          <button
            type="button"
            onClick={() => setAdvanced(true)}
            className="font-semibold text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
          >
            {t("accounts.credentials.advanced")}
          </button>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={submit}
          className={cn(
            "h-9 rounded-lg bg-[var(--accent)] px-3.5 text-[12.5px] font-semibold text-white disabled:opacity-40",
            focusRing,
          )}
        >
          {t("accounts.card.saveCredential")}
        </button>
        <span className="text-[11.5px] leading-snug text-neutral-400 dark:text-neutral-500">
          {t("accounts.credentials.handOffNote")}
        </span>
      </div>
      <p className="mt-1.5 text-[11.5px] leading-snug text-neutral-400 dark:text-neutral-500">
        {t("accounts.credentials.exactCaseNote")}
      </p>
      {warning && <p className="mt-1.5 text-[12px] font-medium text-amber-600 dark:text-amber-400">{warning}</p>}
      {outcome?.ok === false && (
        <CredentialSaveError
          failure={outcome}
          busy={busy}
          onForgetShadowed={(name) => forgetThenRetry({ host: host.trim(), path: path.trim() || null }, name, submit)}
          onUseGitlaneToken={github ? useGitlaneToken : undefined}
        />
      )}
      {outcome?.ok === true && (
        <RemoteCheckResults
          checks={outcome.checks}
          note={outcome.note}
          readOnlyNote={github ? githubReadOnlyNote() : undefined}
          onUseGitlaneToken={github && password ? useGitlaneToken : undefined}
        />
      )}
    </div>
  );
}
