// Title-bar identity chip. Leads with the repo's commit identity — the source
// you commit as (this computer / a manual identity, GL-130). The popover is a
// status card, not a switcher: commit authorship opens Commit author settings;
// provider-account auth opens Remote access, because the same provider account
// is used for fetch/push and pull/merge requests on the default remote — a bound
// gh account for GitHub, or glab / a stored token for GitLab (GL-146) and
// Bitbucket (GL-141).

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CURSOR_ORIGIN_HOST, ForgeKind } from "@/lib/api";
import { useDismiss } from "@/hooks/useDismiss";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { useAccounts } from "@/store/accounts";
import { appliedCommitSource, useIdentities } from "@/store/identities";
import { selectCommitSource } from "@/lib/identities";
import { profileInitials } from "@/lib/profiles";
import { accountMatchesPrRemote } from "@/lib/prRemote";
import { BitbucketIcon, CursorOriginIcon, ForgejoIcon, GitBranchIcon, GitHubIcon, GiteaIcon, GitLabIcon } from "@/components/ui/icons";
import { repoLabel } from "@/lib/paths";

type RemotePrIconKind = "github" | "gitlab" | "bitbucket" | "gitea" | "forgejo" | "origin" | "none";

const NON_GITHUB_FORGE_DISPLAY: Partial<
  Record<string, { defaultHost: string; iconKind: Exclude<RemotePrIconKind, "github" | "none">; isMr?: boolean }>
> = {
  [ForgeKind.CursorOrigin]: { defaultHost: CURSOR_ORIGIN_HOST, iconKind: "origin" },
  [ForgeKind.GitLab]: { defaultHost: "gitlab.com", iconKind: "gitlab", isMr: true },
  [ForgeKind.Bitbucket]: { defaultHost: "bitbucket.org", iconKind: "bitbucket" },
  [ForgeKind.Gitea]: { defaultHost: "gitea.com", iconKind: "gitea" },
  [ForgeKind.Forgejo]: { defaultHost: "codeberg.org", iconKind: "forgejo" },
};

export function IdentityChip() {
  const { t } = useTranslation("chrome");
  const summary = useRepo((s) => s.summary);
  const forge = useRepo((s) => s.forge);
  const repoIdentity = useAccounts((s) => s.repoIdentity);
  const accounts = useAccounts((s) => s.accounts);
  const repoAccountId = useAccounts((s) => s.repoAccountId);
  // Select primitives from the provider-aware PR auth selector so returning a
  // fresh object never forces extra re-renders.
  const forgePrReady = useAccounts((s) => s.prAuthFor(forge?.kind).ready);
  const forgePrLabel = useAccounts((s) => s.prAuthFor(forge?.kind).label);
  const manuals = useIdentities((s) => s.manualIdentities);
  const defaultIdentity = useIdentities((s) => s.defaultIdentity);
  const loadIdentities = useIdentities((s) => s.loadIdentities);
  const loadDefaultIdentity = useIdentities((s) => s.loadDefaultIdentity);
  const openRepoSettings = useUi((s) => s.openRepoSettings);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useDismiss(open, close, ref);

  useEffect(() => {
    loadIdentities();
    void loadDefaultIdentity();
  }, [loadIdentities, loadDefaultIdentity]);

  if (!summary) return null;

  const selection = selectCommitSource(repoIdentity, manuals, appliedCommitSource(), defaultIdentity);
  const activeManual =
    selection.kind === "manual" ? manuals.find((p) => p.id === selection.id) ?? null : null;
  const account = accounts.find((a) => a.id === repoAccountId) ?? null;
  // Same semantics as the Identity panel: a bound account only works when its
  // host matches the PR remote's. Unknown forge → assume fine (backend guards).
  const accountMismatch = account !== null && !accountMatchesPrRemote(account, forge);

  // The "REMOTE & PR AS" row is provider-aware: non-GitHub PR forges read their
  // resolved provider PR status, while GitHub reads the bound gh account or
  // keychain token.
  const nonGithubForge = forge?.kind ? NON_GITHUB_FORGE_DISPLAY[forge.kind] : undefined;
  let remotePr: { title: string; subtitle: string; kind: RemotePrIconKind };
  if (nonGithubForge) {
    remotePr = forgePrReady
      ? {
          title: forgePrLabel ?? t("identityChip.signedIn"),
          subtitle: t(
            nonGithubForge.isMr ? "identityChip.remoteMergeRequests" : "identityChip.remotePullRequests",
            { host: forge?.host ?? nonGithubForge.defaultHost },
          ),
          kind: nonGithubForge.iconKind,
        }
      : {
          title: t("identityChip.noAccount"),
          subtitle: t(
            nonGithubForge.isMr
              ? "identityChip.systemCredsMergeRequestsOff"
              : "identityChip.systemCredsPullRequestsOff",
          ),
          kind: "none",
        };
  } else if (account) {
    remotePr = {
      title: `@${account.username}`,
      subtitle: accountMismatch
        ? t("identityChip.remoteHostMismatch", { host: account.host })
        : account.healthy
          ? t("identityChip.remotePrs", { host: account.host })
          : t("identityChip.remoteNeedsReauth", { host: account.host }),
      kind: "github",
    };
  } else if (forgePrLabel) {
    remotePr = {
      title: forgePrLabel,
      subtitle: t("identityChip.remotePrs", { host: forge?.host ?? "github.com" }),
      kind: "github",
    };
  } else {
    remotePr = { title: t("identityChip.noAccount"), subtitle: t("identityChip.systemCredsPrsOff"), kind: "none" };
  }

  const label =
    activeManual?.label ??
    // Matches the settings picker's wording (CommitAsZone) for the global-config
    // fallback: the repo pins nothing, so commits use the global git identity.
    (selection.kind === "computer"
      ? t("identityChip.defaultGitIdentity")
      : repoIdentity?.name ?? t("identityChip.customIdentity"));

  // What git config actually resolves to — shown under the commit-as row.
  const identityLine = repoIdentity
    ? `${repoIdentity.name} · ${repoIdentity.email}`
    : defaultIdentity
      ? `${defaultIdentity.name} · ${defaultIdentity.email}`
      : t("identityChip.noIdentityInConfig");

  const goCommitSettings = () => {
    close();
    openRepoSettings("identity");
  };
  const goAccessSettings = () => {
    close();
    openRepoSettings("remotes");
  };

  return (
    <div ref={ref} className="relative">
      <button type="button"
        onClick={() => setOpen((v) => !v)}
        title={t("identityChip.buttonTitle")}
        className="flex h-8 items-center gap-1.5 rounded-full pl-1 pr-2.5 hover:bg-black/5 dark:hover:bg-white/5"
      >
        {activeManual ? (
          <span
            className="grid h-6 w-6 place-items-center rounded-full text-[10px] font-semibold text-white"
            style={{ background: activeManual.color }}
          >
            {profileInitials(activeManual.label)}
          </span>
        ) : (
          <span className="grid h-6 w-6 place-items-center rounded-full bg-black/[0.05] text-neutral-400 dark:bg-white/[0.06] dark:text-neutral-400">
            <GitBranchIcon className="h-3.5 w-3.5" />
          </span>
        )}
        <span className="max-w-[120px] truncate text-[13px] font-medium text-neutral-700 dark:text-neutral-200">
          {label}
        </span>
      </button>

      {open && (
        <div className="absolute right-0 top-[34px] z-[70] w-[280px] overflow-hidden rounded-xl border border-black/10 bg-white shadow-[0_18px_44px_-8px_rgba(0,0,0,0.42)] dark:border-white/10 dark:bg-neutral-800">
          <div className="flex items-center justify-between gap-2 border-b border-black/10 px-3.5 py-2.5 dark:border-white/10">
            <span className="text-[11px] font-semibold tracking-wider text-neutral-400">
              {t("identityChip.heading")}
            </span>
            <span className="min-w-0 truncate text-[12px] text-neutral-600 dark:text-neutral-300">
              {repoLabel(summary.workdir ?? summary.path)}
            </span>
          </div>

          {/* Status only — changing happens on each row's owning settings page. */}
          <StatusRow
            heading={t("identityChip.commitAs")}
            onClick={goCommitSettings}
            actionTitle={t("identityChip.commitAsTitle")}
            avatar={
              activeManual ? (
                <span
                  className="grid h-[26px] w-[26px] place-items-center rounded-md text-[11px] font-bold text-white"
                  style={{ background: activeManual.color }}
                >
                  {profileInitials(activeManual.label)}
                </span>
              ) : (
                <span className="grid h-[26px] w-[26px] place-items-center rounded-md bg-black/[0.05] text-neutral-400 dark:bg-white/[0.06]">
                  <GitBranchIcon className="h-3.5 w-3.5" />
                </span>
              )
            }
            title={label}
            subtitle={identityLine}
          />

          <div className="border-t border-black/10 dark:border-white/10">
            <StatusRow
              heading={t("identityChip.remotePrAs")}
              onClick={goAccessSettings}
              actionTitle={t("identityChip.remotePrAsTitle")}
              avatar={
                remotePr.kind === "github" && account ? (
                  <span
                    className="grid h-[26px] w-[26px] place-items-center rounded-md text-[11px] font-bold text-white"
                    style={{ background: account.color }}
                  >
                    {account.username.slice(0, 2).toUpperCase()}
                  </span>
                ) : remotePr.kind === "github" ? (
                  <span className="grid h-[26px] w-[26px] place-items-center rounded-md bg-black/[0.05] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-300">
                    <GitHubIcon className="h-3.5 w-3.5" />
                  </span>
                ) : remotePr.kind === "gitlab" ? (
                  <span className="grid h-[26px] w-[26px] place-items-center rounded-md bg-black/[0.05] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-300">
                    <GitLabIcon className="h-3.5 w-3.5" />
                  </span>
                ) : remotePr.kind === "bitbucket" ? (
                  <span className="grid h-[26px] w-[26px] place-items-center rounded-md bg-black/[0.05] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-300">
                    <BitbucketIcon className="h-3.5 w-3.5" />
                  </span>
                ) : remotePr.kind === "gitea" ? (
                  <span className="grid h-[26px] w-[26px] place-items-center rounded-md bg-black/[0.05] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-300">
                    <GiteaIcon className="h-3.5 w-3.5" />
                  </span>
                ) : remotePr.kind === "forgejo" ? (
                  <span className="grid h-[26px] w-[26px] place-items-center rounded-md bg-black/[0.05] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-300">
                    <ForgejoIcon className="h-3.5 w-3.5" />
                  </span>
                ) : remotePr.kind === "origin" ? (
                  <span className="grid h-[26px] w-[26px] place-items-center rounded-md bg-black/[0.05] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-300">
                    <CursorOriginIcon className="h-3.5 w-3.5" />
                  </span>
                ) : (
                  <span className="grid h-[26px] w-[26px] place-items-center rounded-md bg-black/[0.05] text-[11px] text-neutral-400 dark:bg-white/[0.06] dark:text-neutral-500">
                    —
                  </span>
                )
              }
              title={remotePr.title}
              subtitle={remotePr.subtitle}
            />
          </div>

          <button type="button"
            onClick={goAccessSettings}
            className="flex w-full items-center gap-2 border-t border-black/10 px-3.5 py-2.5 text-left text-[12px] text-neutral-600 hover:bg-black/5 hover:text-neutral-800 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5 dark:hover:text-neutral-100"
          >
            <GitBranchIcon className="h-3.5 w-3.5" /> {t("identityChip.remoteAccessSettings")}
          </button>
        </div>
      )}
    </div>
  );
}

/** One display-only section (label + current value) that opens its owning
 * settings page — the popover reports state, the page changes it. */
function StatusRow({
  heading,
  onClick,
  actionTitle,
  avatar,
  title,
  subtitle,
}: {
  heading: string;
  onClick: () => void;
  actionTitle: string;
  avatar: React.ReactNode;
  title: string;
  subtitle: string;
}) {
  return (
    <div>
      <div className="px-3.5 pt-2.5 text-[11px] font-semibold tracking-wider text-neutral-400">{heading}</div>
      <button type="button"
        onClick={onClick}
        title={actionTitle}
        className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-black/5 dark:hover:bg-white/5"
      >
        {avatar}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12.5px] font-semibold text-neutral-800 dark:text-neutral-100">{title}</div>
          <div className="truncate text-[11px] text-neutral-400">{subtitle}</div>
        </div>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 text-neutral-300 dark:text-neutral-600">
          <path d="m9 6 6 6-6 6" />
        </svg>
      </button>
    </div>
  );
}
