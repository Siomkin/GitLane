import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { selectVisiblePrs } from "@/lib/prs";
import { ForgeKind, headStateOf } from "@/lib/api";
import { canCreatePullRequests } from "@/lib/forgeHelp";
import { useAccounts } from "@/store/accounts";
import { usePulls } from "@/store/pulls";
import { useRepo } from "@/store/repo";
import { useRemotePrWriter } from "@/hooks/useServerLogin";
import { useUi } from "@/store/ui";
import { Spinner } from "@/components/ui/Loading";
import { PrListSkeleton } from "@/components/ui/Skeleton";
import { PlusIcon, RefreshIcon } from "@/components/ui/icons";
import { StackBadge } from "./pr-stack";
import { stateView } from "./prState";
import { PrUpdatedStatus } from "./PrUpdatedStatus";
import { ServerLoginHint } from "./ServerLoginHint";

// Docked sidebar for PR mode. The branch navigator that used to share this panel
// now floats from the "Checked out" trigger (see BranchNavigator), so in history
// mode the graph reclaims the full width.
export function LeftPanel() {
  return (
    <aside className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-black/5 bg-white shadow-sm dark:border-white/5 dark:bg-neutral-800 max-[820px]:hidden">
      <PullRequestsPanel />
    </aside>
  );
}

function PullRequestsPanel() {
  const { t } = useTranslation("pulls");
  const prFilter = useUi((state) => state.prFilter);
  const setPrFilter = useUi((state) => state.setPrFilter);
  const prSelected = useUi((state) => state.prSelected);
  const selectPr = useUi((state) => state.selectPr);
  const pullRequests = usePulls((state) => state.pullRequests);
  const stackBadges = usePulls((state) => state.prStackBadges);
  const prsLoading = usePulls((state) => state.prsLoading);
  const prError = usePulls((state) => state.prError);
  const prErrorKind = usePulls((state) => state.prErrorKind);
  const prErrorCode = usePulls((state) => state.prErrorCode);
  const prsFetchedAt = usePulls((state) => state.prsFetchedAt);
  const refreshPullRequests = usePulls((state) => state.refreshPullRequests);
  const loadPullRequests = usePulls((state) => state.loadPullRequests);
  const openCreatePr = useUi((state) => state.openCreatePr);
  const openAccountsSettings = useUi((state) => state.openAccountsSettings);
  const openRepoSettings = useUi((state) => state.openRepoSettings);
  const forge = useRepo((state) => state.forge);
  const prAccountProvider = useAccounts((state) => state.prAccountRef()?.provider ?? null);
  const prAccountHost = useAccounts((state) => state.prAccountRef()?.host ?? null);
  const prAccountLogin = useAccounts((state) => state.prAccountRef()?.login ?? null);
  // Only a real (committed-to) branch can open a PR: detached or missing heads
  // resolve no branch name, and an unborn branch resolves a name but has no
  // commits, so there's nothing to open a PR from — keep "New PR" disabled even
  // though the raw `headBranch` field is set (GL-115).
  const headBranch = useRepo((state) => {
    const head = headStateOf(state.summary);
    return head.kind === "branch" ? head.branch : null;
  });
  const unborn = useRepo((state) => headStateOf(state.summary).kind === "unborn");
  // The forge's declared `create` capability. A still-loading forge (`null`)
  // keeps the button enabled so GitHub users are not blocked while detection
  // finishes.
  const canCreatePr = useRepo((state) => canCreatePullRequests(state.forge));
  const writer = useRemotePrWriter();
  // Foreground-load whenever the panel opens so the spinner is visible (the
  // repo-open prefetch is quiet and only feeds the badge).
  useEffect(() => {
    void loadPullRequests();
  }, [loadPullRequests]);

  const visible = selectVisiblePrs(pullRequests, prFilter);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-2.5 border-b border-black/5 p-2.5 dark:border-white/5">
        <div className="flex rounded-lg bg-black/[0.06] p-0.5 dark:bg-white/[0.06]">
          {(["open", "closed", "all"] as const).map((key) => (
            <button type="button"
              key={key}
              onClick={() => setPrFilter(key)}
              className={cn(
                "flex-1 rounded-md py-1.5 text-[13px] capitalize transition-colors",
                prFilter === key
                  ? "bg-white font-medium text-neutral-800 shadow-sm dark:bg-neutral-700 dark:text-neutral-100"
                  : "font-medium text-neutral-500 dark:text-neutral-400",
              )}
            >
              {t(`list.filter.${key}`)}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-400">
          <PrUpdatedStatus loading={prsLoading} fetchedAt={prsFetchedAt} />
          <div className="flex items-center gap-2">
            <button type="button"
              onClick={() => openCreatePr()}
              disabled={!headBranch || unborn || !canCreatePr || writer?.login === null}
              title={
                writer?.login === null
                  ? writer.label
                  : !canCreatePr
                  ? t("list.newPrUnavailable")
                  : unborn
                    ? t("list.newPrUnborn")
                    : headBranch
                      ? writer
                        ? t("list.newPrWithWriter", { writer: writer.label })
                        : t("list.newPrTitle")
                      : t("list.newPrNoBranch")
              }
              className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-neutral-500 hover:bg-black/5 hover:text-neutral-800 disabled:opacity-50 dark:text-neutral-400 dark:hover:bg-white/5 dark:hover:text-neutral-100"
            >
              <PlusIcon className="h-3 w-3" />
              {t("list.newPr")}
            </button>
            <span className="h-3 w-px bg-black/10 dark:bg-white/10" />
            <button type="button"
              onClick={() => void refreshPullRequests()}
              disabled={prsLoading}
              title={t("list.refreshTitle")}
              className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-neutral-500 hover:bg-black/5 hover:text-neutral-800 disabled:opacity-50 dark:text-neutral-400 dark:hover:bg-white/5 dark:hover:text-neutral-100"
            >
              {prsLoading ? (
                <Spinner className="h-3 w-3" />
              ) : (
                <RefreshIcon strokeWidth="1.7" className="h-3 w-3" />
              )}
              {t("list.refresh")}
            </button>
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-auto p-2">
        {prError && !prsLoading && (
          <div className="space-y-2.5 px-2 py-3 text-[11.5px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            <p>{prError}</p>
            {forge?.kind === ForgeKind.GitHub &&
              prAccountProvider === "native" &&
              prErrorKind === "auth" && (
              <div className="flex flex-wrap gap-1.5">
                {prErrorCode === "notAuthenticated" && (
                  <button
                    type="button"
                    onClick={() =>
                      openAccountsSettings(
                        "github",
                        "authFailure",
                        undefined,
                        prAccountHost && prAccountLogin
                          ? { host: prAccountHost, username: prAccountLogin }
                          : undefined,
                      )
                    }
                    className={cn(
                      "rounded-md border border-black/10 px-2 py-1 text-[11.5px] font-medium text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
                      focusRing,
                    )}
                  >
                    {t("list.updateToken")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openRepoSettings("remotes")}
                  className={cn(
                    "rounded-md border border-black/10 px-2 py-1 text-[11.5px] font-medium text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
                    focusRing,
                  )}
                >
                  {t("list.switchAccount")}
                </button>
              </div>
            )}
            {(forge?.kind === ForgeKind.Gitea || forge?.kind === ForgeKind.Forgejo) &&
              prErrorKind === "auth" && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const host = prAccountHost ?? forge.host ?? undefined;
                    const prefill = host
                      ? { host, ...(prAccountLogin ? { username: prAccountLogin } : {}) }
                      : undefined;
                    openAccountsSettings(forge.kind as "gitea" | "forgejo", "authFailure", undefined, prefill);
                  }}
                  className={cn(
                    "rounded-md border border-black/10 px-2 py-1 text-[11.5px] font-medium text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
                    focusRing,
                  )}
                >
                  {prAccountProvider === "native" ? t("list.updateToken") : t("list.addToken")}
                </button>
                <button
                  type="button"
                  onClick={() => openRepoSettings("remotes")}
                  className={cn(
                    "rounded-md border border-black/10 px-2 py-1 text-[11.5px] font-medium text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
                    focusRing,
                  )}
                >
                  {t("list.configureRemote")}
                </button>
              </div>
            )}
            {prErrorCode === "unsupportedForge" && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => openRepoSettings("remotes")}
                  className={cn(
                    "rounded-md border border-black/10 px-2 py-1 text-[11.5px] font-medium text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
                    focusRing,
                  )}
                >
                  {t("list.configureRemote")}
                </button>
              </div>
            )}
          </div>
        )}
        {!prsLoading && <ServerLoginHint />}
        {!prError && prsLoading && <PrListSkeleton />}
        {!prError && !prsLoading && visible.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-16 text-center text-neutral-400">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              className="h-8 w-8"
            >
              <circle cx="6" cy="6" r="2" />
              <circle cx="18" cy="18" r="2" />
              <path d="M6 8v10" />
              <path d="M18 16V9a3 3 0 0 0-3-3h-2" />
              <path d="m13 3-3 3 3 3" />
            </svg>
            <span className="text-[13px]">
              {prFilter === "open"
                ? t("list.emptyOpen")
                : prFilter === "closed"
                  ? t("list.emptyClosed")
                  : t("list.emptyAll")}
            </span>
          </div>
        )}
        {!prError &&
          !prsLoading &&
          visible.map((pr) => {
            const sv = stateView(pr);
            const selected = pr.num === prSelected;
            return (
              <div
                key={pr.num}
                role="button"
                tabIndex={0}
                aria-pressed={selected}
                aria-label={t("list.itemAriaLabel", { num: pr.num, title: pr.title })}
                onClick={() => selectPr(pr.num)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    selectPr(pr.num);
                  }
                }}
                className={cn(
                  "cursor-pointer rounded-xl border p-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
                  selected
                    ? "border-[color:var(--accent)] bg-[var(--accent-soft)]"
                    : "border-black/5 hover:bg-black/5 dark:border-white/5 dark:hover:bg-white/5",
                )}
              >
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="font-mono text-neutral-400">#{pr.num}</span>
                  <span className={cn("flex items-center gap-1 font-medium", sv.text)}>
                    <span className={cn("h-1.5 w-1.5 rounded-full", sv.dot)} />
                    {sv.label}
                  </span>
                  {stackBadges[pr.num] && <StackBadge membership={stackBadges[pr.num]} />}
                  <span className="ml-auto text-neutral-400">{pr.age}</span>
                </div>
                <div className="mt-1 line-clamp-2 text-[13px] font-semibold leading-snug text-neutral-800 dark:text-neutral-100">
                  {pr.title}
                </div>
                <div className="mt-2 flex items-center gap-2 font-mono text-[11px]">
                  <span className="flex min-w-0 items-center gap-1 text-neutral-400">
                    <span className="truncate">{pr.branch}</span>
                    <span className="shrink-0">→</span>
                    <span className="shrink-0">{pr.base}</span>
                  </span>
                  <span className="ml-auto flex shrink-0 items-center gap-1.5">
                    <span className="text-[color:var(--accent)]">+{pr.add}</span>
                    <span className="text-rose-500">−{pr.del}</span>
                  </span>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}
