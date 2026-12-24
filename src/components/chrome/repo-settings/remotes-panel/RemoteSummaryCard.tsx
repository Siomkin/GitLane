import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import type { RemoteInfo } from "@/lib/api";
import { ForgeIcon } from "@/components/chrome/forges";
import { effectiveRemoteInfo } from "@/lib/remotes/remoteForge";
import { forgeKindForRemoteProvider, providerSupportsPrs } from "@/lib/remotes/remotes";

/** Headline card for the default (fetch/upstream) remote — its host, the remote name, PR
 * capability, and the account derived from that remote's auth context. For a
 * GitLab (GL-145) or Bitbucket (GL-141) remote the account label is the
 * glab / stored-token handle rather than a bound gh account. */
export const RemoteSummaryCard = ({
  remote,
  accountLabel,
}: {
  remote: RemoteInfo;
  accountLabel: string | null;
}) => {
  const { t } = useTranslation("settings");
  const info = effectiveRemoteInfo(remote);
  const isGitlab = info.provider === "gitlab";
  const prs = providerSupportsPrs(info.provider);
  const prsReady = prs && Boolean(accountLabel);
  const transportConfigured = Boolean(info.ssh || info.user);
  const transportOnly = prs && !prsReady && transportConfigured;
  const transportAccountLabel = info.ssh
    ? t("repoSettings.remotes.summary.sshKey")
    : info.user
      ? `@${info.user}`
      : null;
  const statusLabel = prsReady
    ? t(
        isGitlab
          ? "repoSettings.remotes.summary.mergeRequestsEnabled"
          : "repoSettings.remotes.summary.pullRequestsEnabled",
      )
    : transportOnly
      ? t("repoSettings.remotes.summary.gitAuthConfigured")
      : prs
        ? t(
            isGitlab
              ? "repoSettings.remotes.summary.signInMergeRequests"
              : "repoSettings.remotes.summary.signInPullRequests",
          )
        : t(
            isGitlab
              ? "repoSettings.remotes.summary.mergeRequestsUnavailable"
              : "repoSettings.remotes.summary.pullRequestsUnavailable",
          );

  return (
    <div className="flex items-center gap-3.5 rounded-xl border border-black/[0.07] bg-white p-4 dark:border-white/[0.08] dark:bg-neutral-800/60">
      <span className="grid h-10 w-10 place-items-center rounded-lg bg-black/[0.04] text-neutral-700 dark:bg-white/[0.06] dark:text-neutral-200">
        <ForgeIcon kind={forgeKindForRemoteProvider(info.provider)} className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <div className="text-[14px] font-semibold text-neutral-900 dark:text-white">
          {info.displayHost ?? info.host ?? t("repoSettings.remotes.unknownHostTitle")}
        </div>
        <div className="text-[12.5px] text-neutral-500 dark:text-neutral-400">
          {t("repoSettings.remotes.summary.defaultRemotePrefix")}{" "}
          <span className="font-mono">{remote.name}</span>
        </div>
      </div>
      <div className="ml-auto flex items-center gap-3">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 text-[12px] font-medium",
            prsReady
              ? "text-emerald-600 dark:text-emerald-400"
              : transportOnly
                ? "text-blue-600 dark:text-blue-400"
              : prs
                ? "text-amber-600 dark:text-amber-400"
                : "text-neutral-500 dark:text-neutral-400",
          )}
        >
          <span
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              prsReady ? "bg-emerald-500" : transportOnly ? "bg-blue-500" : prs ? "bg-amber-500" : "bg-neutral-400",
            )}
          />
          {statusLabel}
        </span>
        {(accountLabel || transportAccountLabel) && (
          <span className="text-[12.5px] text-neutral-500 dark:text-neutral-400">
            {accountLabel
              ? t("repoSettings.remotes.summary.account")
              : t("repoSettings.remotes.summary.transport")}{" "}
            <span className="font-medium text-neutral-700 dark:text-neutral-200">
              {accountLabel ?? transportAccountLabel}
            </span>
          </span>
        )}
      </div>
    </div>
  );
};
