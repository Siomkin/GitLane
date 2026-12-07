// The in-app GitHub sign-in modal (GL-106): pick a host and start, watch the live
// device-flow checklist (one-time code + copy, "opening {host}", "waiting for
// authorization…", "account added"), then land on the new account with an offer
// to bind it to the open repo. Follows the GL-105 hand-off dialog shell and the
// shared step checklist. Cancel kills the gh child; closing mid-run cancels it too.

import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  DIALOG_LAYER,
  DialogCloseRow,
  LARGE_PRIMARY_BUTTON,
  LARGE_SECONDARY_BUTTON,
  ModalFrame,
} from "@/components/chrome/overlays/dialogs/frame";

import { useCopyFeedback } from "@/hooks/useCopyFeedback";
import { cn } from "@/lib/cn";
import { openExternalUrl } from "@/lib/openExternal";
import { CheckIcon, GitHubIcon } from "@/components/ui/icons";
import { Select } from "@/components/ui/Select";
import { focusRing, initials } from "@/lib/ui";
import { InlineSpinner } from "@/components/ui/Loading";
import { useAccounts } from "@/store/accounts";
import { useRepo } from "@/store/repo";
import { useUi, type GithubSigninRequest } from "@/store/ui";
import { deviceFlowStepLabel, displayUrl, OutcomeBadge, StepRow } from "@/components/chrome/overlays/progress";
import { SIGNIN_STEP_COUNT, signinStepStatus } from "./steps";
import { githubSigninCommand } from "./signinCommand";
import { useGithubSigninRun } from "./useGithubSigninRun";

export function GithubSigninDialog() {
  const req = useUi((s) => s.githubSignin);
  if (!req) return null;
  // Keyed so reopening (or a different host) always starts a fresh flow.
  return <GithubSigninDialogBody key={req.host} req={req} />;
}

function GithubSigninDialogBody({ req }: { req: GithubSigninRequest }) {
  const { t } = useTranslation("graph");
  const closeGithubSignin = useUi((s) => s.closeGithubSignin);
  const setRepoAccount = useAccounts((s) => s.setRepoAccount);
  const repoPath = useRepo((s) => s.summary?.path);
  const run = useGithubSigninRun();

  const [mode, setMode] = useState<"dotcom" | "enterprise">(
    req.host === "github.com" || req.host === "" ? "dotcom" : "enterprise",
  );
  const [host, setHost] = useState(req.host === "" ? "github.com" : req.host);
  const codeCopy = useCopyFeedback();
  const commandCopy = useCopyFeedback();

  const effectiveHost = mode === "dotcom" ? "github.com" : host.trim();

  // The escape hatch when the in-app flow can't finish (a gh version whose
  // prompts we can't drive, a locked-down keychain, an odd shell env): `gh` owns
  // the credentials either way, so a plain terminal login lands in exactly the
  // same place and GitLane picks the account up on the next accounts refresh.
  const manualCommand = githubSigninCommand(effectiveHost);

  const close = () => {
    if (run.phase === "running") run.cancel();
    closeGithubSignin();
  };

  const copyCode = () => {
    if (run.code) void codeCopy.copy(run.code);
  };

  // A failed write leaves the button as-is; the command is shown for manual copy.
  const copyCommand = () => void commandCopy.copy(manualCommand);

  const bind = async () => {
    if (run.done?.accountId) await setRepoAccount(run.done.accountId);
    closeGithubSignin();
  };

  const badge = (
    <OutcomeBadge
      tone={run.phase === "done" ? "success" : run.phase === "error" ? "failure" : "neutral"}
      icon={<GitHubIcon className="h-[22px] w-[22px]" />}
    />
  );

  return (
    <ModalFrame
      z={DIALOG_LAYER.Top}
      label={t("dialogs.githubSignin.title")}
      // Mid-run a stray backdrop click shouldn't drop the progress view; the
      // explicit close button (and Escape) still work.
      backdropDismiss={run.phase !== "running"}
      panelClassName="w-[440px]"
      onDismiss={close}
    >
      <DialogCloseRow onClose={close} badge={badge} />

      {run.phase === "configure" && (
        <>
          <div className="mt-3 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {t("dialogs.githubSignin.title")}
          </div>
          <div className="mt-2 text-[12.5px] leading-relaxed text-neutral-400">
            <Trans
              t={t}
              i18nKey="dialogs.githubSignin.description"
              components={{
                cli: (
                  <span className="rounded-md bg-black/[0.05] px-1.5 py-0.5 font-mono text-[11.5px] text-neutral-700 dark:bg-white/[0.07] dark:text-neutral-200" />
                ),
              }}
            />
          </div>
          <div className="mt-4 flex items-center gap-2 text-[12.5px] text-neutral-500 dark:text-neutral-400">
            <span className="shrink-0">{t("dialogs.githubSignin.hostLabel")}</span>
            <Select
              wrapperClassName="min-w-0 flex-1"
              value={mode}
              onChange={(e) => setMode(e.target.value as "dotcom" | "enterprise")}
              aria-label={t("dialogs.githubSignin.hostAriaLabel")}
              className={cn(
                "h-9 w-full rounded-md border border-black/10 bg-white pl-2.5 text-[12.5px] font-medium text-neutral-700 focus:border-[color:var(--accent)] dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-200",
                focusRing,
              )}
            >
              <option value="dotcom" className="dark:bg-neutral-800">
                {t("dialogs.githubSignin.dotcomOption")}
              </option>
              <option value="enterprise" className="dark:bg-neutral-800">
                {t("dialogs.githubSignin.enterpriseOption")}
              </option>
            </Select>
          </div>
          {mode === "enterprise" && (
            <input
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder={t("dialogs.githubSignin.enterprisePlaceholder")}
              aria-label={t("dialogs.githubSignin.enterpriseAriaLabel")}
              className="mt-2 h-9 w-full rounded-md border border-black/10 bg-white px-2.5 font-mono text-[12.5px] text-neutral-700 outline-none focus:border-[color:var(--accent)] dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-200"
            />
          )}
          <button
            type="button"
            onClick={() => run.start(effectiveHost)}
            disabled={!effectiveHost}
            className={cn(LARGE_PRIMARY_BUTTON, "mt-5 w-full")}
          >
            {t("dialogs.githubSignin.signIn")}
          </button>
        </>
      )}

      {run.phase === "running" && (
        <>
          <div className="mt-3 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {t("dialogs.githubSignin.enterCodeTitle", { host: effectiveHost })}
          </div>
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-black/10 bg-black/[0.02] px-4 py-3.5 dark:border-white/10 dark:bg-white/[0.03]">
            {run.code ? (
              <>
                <span className="font-mono text-[26px] font-semibold tracking-[0.24em] text-neutral-800 dark:text-neutral-100">
                  {run.code}
                </span>
                <button
                  type="button"
                  onClick={copyCode}
                  className={cn(
                    "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-black/10 bg-black/[0.03] px-2.5 text-[12px] font-semibold text-neutral-700 hover:bg-black/[0.06] dark:border-white/10 dark:bg-white/[0.05] dark:text-neutral-200 dark:hover:bg-white/10",
                    focusRing,
                  )}
                >
                  {codeCopy.copied ? <CheckIcon className="h-4 w-4 text-emerald-500" /> : null}
                  {codeCopy.copied ? t("dialogs.common.copied") : t("dialogs.common.copy")}
                </button>
              </>
            ) : (
              <span className="inline-flex items-center gap-2 text-[13px] text-neutral-400">
                <InlineSpinner className="h-4 w-4" />
                {t("dialogs.githubSignin.requestingCode")}
              </span>
            )}
          </div>
          <div className="mt-2 text-center text-[11.5px] text-neutral-400">
            {run.url ? (
              <button
                type="button"
                onClick={() => run.url && openExternalUrl(run.url)}
                className="hover:text-neutral-600 hover:underline dark:hover:text-neutral-300"
              >
                {t("dialogs.githubSignin.didntOpenUrl", { url: displayUrl(run.url) })}
              </button>
            ) : (
              t("dialogs.githubSignin.browserWillOpen", { host: effectiveHost })
            )}
          </div>

          <div className="mt-5 flex flex-col gap-3.5 pb-1">
            {Array.from({ length: SIGNIN_STEP_COUNT }, (_, i) => {
              const status = signinStepStatus(i, run.reached, false);
              return (
                <StepRow
                  key={i}
                  label={deviceFlowStepLabel(i, effectiveHost, status === "done")}
                  status={status}
                />
              );
            })}
          </div>
          <button
            type="button"
            onClick={run.cancel}
            className={cn(LARGE_SECONDARY_BUTTON, "mt-5 w-full")}
          >
            {t("dialogs.common.cancel")}
          </button>
        </>
      )}

      {run.phase === "done" && run.done && (
        <>
          <div className="mt-3 flex items-center gap-2 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {run.done.login ? (
              <>
                {t("dialogs.githubSignin.signedInAsPrefix")}
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold text-white"
                    style={{ background: "#5b8def" }}
                  >
                    {initials(run.done.login, "GH")}
                  </span>
                  @{run.done.login}
                </span>
              </>
            ) : (
              <>{t("dialogs.githubSignin.signedInTo", { host: run.done.host })}</>
            )}
          </div>
          {run.done.accountId && repoPath ? (
            <>
              <div className="mt-2 text-[12.5px] leading-relaxed text-neutral-400">
                {t("dialogs.githubSignin.bindRepoQuestion")}
              </div>
              <div className="mt-5 flex gap-2.5">
                <button
                  type="button"
                  onClick={closeGithubSignin}
                  className={cn(LARGE_SECONDARY_BUTTON, "flex-1")}
                >
                  {t("dialogs.githubSignin.notNow")}
                </button>
                <button
                  type="button"
                  onClick={bind}
                  className={cn(LARGE_PRIMARY_BUTTON, "flex-1")}
                >
                  {t("dialogs.githubSignin.useForRepo")}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="mt-2 text-[12.5px] leading-relaxed text-neutral-400">
                {t("dialogs.githubSignin.addedReady", { host: run.done.host })}
              </div>
              <button
                type="button"
                autoFocus
                onClick={closeGithubSignin}
                className={cn(LARGE_SECONDARY_BUTTON, "mt-5 w-full")}
              >
                {t("dialogs.common.done")}
              </button>
            </>
          )}
        </>
      )}

      {run.phase === "error" && (
        <>
          <div className="mt-3 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {t("dialogs.githubSignin.errorTitle")}
          </div>
          <div className="mt-2 whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-neutral-400">
            {run.message}
          </div>

          <div className="mt-4 rounded-xl border border-black/10 bg-black/[0.02] px-3.5 py-3 dark:border-white/10 dark:bg-white/[0.03]">
            <div className="text-[12.5px] leading-relaxed text-neutral-500 dark:text-neutral-400">
              <Trans
                t={t}
                i18nKey="dialogs.githubSignin.terminalHint"
                components={{
                  cli: (
                    <span className="rounded-md bg-black/[0.05] px-1.5 py-0.5 font-mono text-[11.5px] text-neutral-700 dark:bg-white/[0.07] dark:text-neutral-200" />
                  ),
                }}
              />
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg border border-black/10 bg-white/60 px-2.5 py-1.5 font-mono text-[11.5px] text-neutral-700 dark:border-white/10 dark:bg-black/20 dark:text-neutral-200">
                {manualCommand}
              </code>
              <button
                type="button"
                onClick={copyCommand}
                aria-label={t("dialogs.githubSignin.copyCommandAriaLabel")}
                className={cn(
                  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-black/10 bg-black/[0.03] px-2.5 text-[12px] font-semibold text-neutral-700 hover:bg-black/[0.06] dark:border-white/10 dark:bg-white/[0.05] dark:text-neutral-200 dark:hover:bg-white/10",
                  focusRing,
                )}
              >
                {commandCopy.copied ? <CheckIcon className="h-4 w-4 text-emerald-500" /> : null}
                {commandCopy.copied ? t("dialogs.common.copied") : t("dialogs.common.copy")}
              </button>
            </div>
          </div>

          <div className="mt-5 flex gap-2.5">
            <button
              type="button"
              onClick={closeGithubSignin}
              className={cn(LARGE_SECONDARY_BUTTON, "flex-1")}
            >
              {t("dialogs.common.close")}
            </button>
            <button
              type="button"
              onClick={() => run.start(effectiveHost)}
              disabled={!effectiveHost}
              className={cn(LARGE_PRIMARY_BUTTON, "flex-1")}
            >
              {t("dialogs.common.tryAgain")}
            </button>
          </div>
        </>
      )}
    </ModalFrame>
  );
}
