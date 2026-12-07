// The native provider OAuth sign-in modal (GL-139): sign in to GitLab (device
// flow — a one-time code) or Bitbucket (PKCE loopback — a browser round-trip),
// watch the live checklist, then land on the connected account. The resolved
// token is stored in the OS keychain by the backend; nothing secret reaches here.
// Follows the GL-106 GitHub sign-in shell and the shared step checklist. Cancel /
// close discards the codes and stops the flow.

import { useTranslation } from "react-i18next";
import {
  DIALOG_LAYER,
  DialogCloseRow,
  LARGE_PRIMARY_BUTTON,
  LARGE_SECONDARY_BUTTON,
  ModalFrame,
} from "@/components/chrome/overlays/dialogs/frame";

import { cn } from "@/lib/cn";
import { openExternalUrl } from "@/lib/openExternal";
import {
  KeyIcon,
} from "@/components/ui/icons";
import { InlineSpinner } from "@/components/ui/Loading";
import { useUi, type ProviderOauthSigninRequest } from "@/store/ui";
import { displayUrl, OutcomeBadge, StepRow } from "@/components/chrome/overlays/progress";
import { oauthModeFor, oauthStepCount, oauthStepLabel, oauthStepStatus } from "./steps";
import { useProviderOauthRun } from "./useProviderOauthRun";
import { forgeOf } from "@/components/chrome/forges";

export function ProviderOauthDialog() {
  const req = useUi((s) => s.providerOauthSignin);
  if (!req) return null;
  // Keyed so reopening always starts a fresh flow.
  return <ProviderOauthDialogBody key={`${req.provider}:${req.host}:${req.remote ?? ""}`} req={req} />;
}

function ProviderOauthDialogBody({ req }: { req: ProviderOauthSigninRequest }) {
  const { t } = useTranslation("graph");
  const close = useUi((s) => s.closeProviderOauthSignin);
  const run = useProviderOauthRun(req);
  const mode = oauthModeFor(req.provider);
  const presentation = forgeOf(req.provider);
  const forge = { name: presentation?.label ?? req.provider, Icon: presentation?.Icon ?? KeyIcon };

  const dismiss = () => {
    if (run.phase === "running") run.cancel();
    close();
  };


  const badge = (
    <OutcomeBadge
      tone={run.phase === "done" ? "success" : run.phase === "error" ? "failure" : "neutral"}
      icon={<forge.Icon className="h-[22px] w-[22px]" />}
    />
  );

  const title = t("dialogs.providerOauth.title", { forge: forge.name });
  return (
    <ModalFrame
      z={DIALOG_LAYER.Top}
      label={title}
      // Mid-run a stray backdrop click shouldn't drop the progress view; the
      // explicit close button (and Escape) still work.
      backdropDismiss={run.phase !== "running"}
      panelClassName="w-[440px]"
      onDismiss={dismiss}
    >
      <DialogCloseRow onClose={dismiss} badge={badge} />

      {run.phase === "configure" && (
        <>
          <div className="mt-3 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {title}
          </div>
          <div className="mt-2 text-[12.5px] leading-relaxed text-neutral-400">
            {mode === "device"
              ? t("dialogs.providerOauth.deviceDescription", { host: req.host })
              : t("dialogs.providerOauth.pkceDescription", { host: req.host })}
          </div>
          <button
            type="button"
            onClick={run.start}
            disabled={run.busy}
            className={cn(
              LARGE_PRIMARY_BUTTON,
              "mt-5 inline-flex w-full items-center justify-center gap-2",
              run.busy && "cursor-wait opacity-70 hover:brightness-100",
            )}
          >
            {run.busy ? (
              <>
                <InlineSpinner className="h-4 w-4" />
                {t("dialogs.providerOauth.finishingPrevious")}
              </>
            ) : (
              <>{title}</>
            )}
          </button>
        </>
      )}

      {run.phase === "running" && (
        <>
          <div className="mt-3 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {mode === "device"
              ? t("dialogs.providerOauth.enterCodeTitle", { host: req.host })
              : t("dialogs.providerOauth.authorizeBrowserTitle")}
          </div>

          {mode === "device" && (
            <>
              <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-black/10 bg-black/[0.02] px-4 py-3.5 dark:border-white/10 dark:bg-white/[0.03]">
                {run.code ? (
                  <span className="font-mono text-[26px] font-semibold tracking-[0.2em] text-neutral-800 dark:text-neutral-100">
                    {run.code}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-2 text-[13px] text-neutral-400">
                    <InlineSpinner className="h-4 w-4" />
                    {t("dialogs.providerOauth.requestingCode")}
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
                    {t("dialogs.providerOauth.didntOpenUrl", { url: displayUrl(run.url) })}
                  </button>
                ) : (
                  t("dialogs.providerOauth.browserWillOpen", { host: req.host })
                )}
              </div>
            </>
          )}

          {mode === "pkce" && (
            <div className="mt-4 flex items-center gap-3 rounded-xl border border-black/10 bg-black/[0.02] px-4 py-3.5 text-[13px] text-neutral-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-neutral-400">
              <InlineSpinner className="h-4 w-4 shrink-0" />
              <span>
                {t("dialogs.providerOauth.approveInBrowser")}{" "}
                {run.url && (
                  <button
                    type="button"
                    onClick={() => run.url && openExternalUrl(run.url)}
                    className="underline hover:text-neutral-700 dark:hover:text-neutral-200"
                  >
                    {t("dialogs.providerOauth.didntOpenShort")}
                  </button>
                )}
              </span>
            </div>
          )}

          <div className="mt-5 flex flex-col gap-3.5 pb-1">
            {Array.from({ length: oauthStepCount(mode) }, (_, i) => {
              const status = oauthStepStatus(i, run.reached, false);
              const label = oauthStepLabel(mode, i, req.host, status === "done");
              return (
                <StepRow
                  // This fixed checklist never inserts, removes, or reorders steps.
                  key={i}
                  label={label}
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
          <div className="mt-3 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {t("dialogs.providerOauth.signedInAs", { login: run.done.login })}
          </div>
          <div className="mt-2 text-[12.5px] leading-relaxed text-neutral-400">
            {run.done.boundRemote
              ? t("dialogs.providerOauth.boundRemoteNote", { remote: run.done.boundRemote })
              : t("dialogs.providerOauth.hostTokenNote", { host: run.done.host })}
          </div>
          <button
            type="button"
            autoFocus
            onClick={close}
            className={cn(LARGE_SECONDARY_BUTTON, "mt-5 w-full")}
          >
            {t("dialogs.common.done")}
          </button>
        </>
      )}

      {run.phase === "error" && (
        <>
          <div className="mt-3 text-[15px] font-semibold text-neutral-800 dark:text-neutral-100">
            {t("dialogs.providerOauth.errorTitle")}
          </div>
          <div className="mt-2 whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-neutral-400">
            {run.message}
          </div>
          <div className="mt-5 flex gap-2.5">
            <button
              type="button"
              onClick={close}
              className={cn(LARGE_SECONDARY_BUTTON, "flex-1")}
            >
              {t("dialogs.common.close")}
            </button>
            <button
              type="button"
              onClick={run.start}
              disabled={run.busy}
              className={cn(
                LARGE_PRIMARY_BUTTON,
                "inline-flex flex-1 items-center justify-center gap-2",
                run.busy && "cursor-wait opacity-70 hover:brightness-100",
              )}
            >
              {run.busy ? (
                <>
                  <InlineSpinner className="h-4 w-4" />
                  {t("dialogs.providerOauth.finishing")}
                </>
              ) : (
                t("dialogs.common.tryAgain")
              )}
            </button>
          </div>
        </>
      )}
    </ModalFrame>
  );
}
