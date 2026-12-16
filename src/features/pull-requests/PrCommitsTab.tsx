// PR Commits tab. The PR detail fetch carries a fast first-paint commit list
// (gh pr view --json …,commits), but that projection is capped and has no
// signature data. So on open this lazily loads the full, verified commit list
// via paginated GraphQL (`loadPrCommits`) and *replaces* the cached list —
// `verified` is reliable structured data (signature.isValid), never inferred.
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { CheckIcon, CopyIcon } from "@/components/ui/icons";
import { useCopyFeedback } from "@/hooks/useCopyFeedback";
import { openExternalUrl } from "@/lib/openExternal";
import { cn } from "@/lib/cn";
import type { PrCommitView, PrDetail } from "@/lib/prs";
import { usePulls } from "@/store/pulls";
import { useRepo } from "@/store/repo";
import { Loading, LoadError } from "@/components/ui/Loading";
import { PaginationNotice } from "./PaginationNotice";
import { PrForgeIcon, prForgeOpenName } from "./prForgeOpen";

export function PrCommitsTab({ pr }: { pr: PrDetail }) {
  const { t } = useTranslation("pulls");
  const loadPrCommits = usePulls((s) => s.loadPrCommits);
  const commitsError = usePulls((s) => s.prResources.commits.errors[pr.num]);
  const commitsLoaded = usePulls((s) => !!s.prResources.commits.data[pr.num]);
  const commitsTruncated = usePulls((s) => s.prResources.commits.data[pr.num]?.truncated);
  const prsFetchedAt = usePulls((s) => s.prsFetchedAt);

  useEffect(() => {
    void loadPrCommits(pr.num);
  }, [pr.num, prsFetchedAt, loadPrCommits]);

  if (pr.commits.length === 0) {
    // With no fast-path list to fall back on, the full load is the whole
    // story — tri-state like the Diff/Checks tabs: error → blocking retry,
    // still in flight → spinner, confirmed-loaded → the real empty state.
    if (commitsError) {
      return <LoadError message={commitsError} onRetry={() => void loadPrCommits(pr.num, true)} />;
    }
    if (!commitsLoaded) {
      return <Loading label={t("commits.loading")} />;
    }
    return (
      <div className="py-10 text-center text-[13px] text-neutral-400">
        {t("commits.empty")}
      </div>
    );
  }
  return (
    <>
      {commitsTruncated && (
        <PaginationNotice>
          {t("commits.truncated", { count: pr.commits.length })}
        </PaginationNotice>
      )}
      {/* The full-list load is supplementary — the capped `gh pr view` list
          below still renders — so a failure gets a quiet notice, not a
          blocking error state (GL-165). */}
      {commitsError && (
        <div
          role="status"
          className="mb-2.5 flex items-center gap-3 rounded-lg border border-amber-500/20 bg-amber-500/[0.07] px-3 py-2 text-[12px] leading-5 text-amber-700 dark:text-amber-300"
        >
          <span className="min-w-0 flex-1">
            {t("commits.partialError")}
          </span>
          <button
            type="button"
            onClick={() => void loadPrCommits(pr.num, true)}
            className="flex-none rounded-md border border-amber-500/30 px-2 py-0.5 text-[11.5px] font-medium hover:bg-amber-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)]"
          >
            {t("actions.retry")}
          </button>
        </div>
      )}
      <div className="divide-y divide-black/5 overflow-hidden rounded-xl border border-black/5 bg-white shadow-sm dark:divide-white/5 dark:border-white/10 dark:bg-neutral-800">
        {pr.commits.map((c) => (
          <CommitRow key={c.oid} commit={c} />
        ))}
      </div>
    </>
  );
}

function CommitRow({ commit }: { commit: PrCommitView }) {
  const { t } = useTranslation("pulls");
  const { copied, copy } = useCopyFeedback();
  const forge = useRepo((s) => s.forge);
  const forgeName = prForgeOpenName(forge?.kind, forge?.forge);
  const openLabel = t("commits.openOnForge", { forge: forgeName });

  // The transient `copied` check on the pill is the feedback — no toast. It
  // only shows after the clipboard write resolves, so a rejected write never
  // fakes success (the pill just stays unchanged).
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5">
      <span
        className={cn(
          "grid h-6 w-6 flex-none place-items-center rounded-md text-[10px] font-semibold",
          commit.hasAuthor
            ? "text-white"
            : "bg-black/[0.06] text-neutral-400 dark:bg-white/10",
        )}
        style={commit.hasAuthor ? { background: "var(--accent)" } : undefined}
      >
        {commit.author.initials}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-[13px] text-neutral-800 dark:text-neutral-100">
            {commit.headline}
          </span>
          {commit.verified && (
            <span
              title={t("commits.verifiedTitle", { forge: forgeName })}
              className="flex flex-none items-center gap-1 rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400"
            >
              <CheckIcon strokeWidth="2.6" className="h-3 w-3" />
              {t("commits.verified")}
            </span>
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-neutral-400">
          <span className={cn("truncate", !commit.hasAuthor && "italic")}>{commit.author.name}</span>
          <span className="text-neutral-300 dark:text-neutral-600">·</span>
          <span className="flex-none">{commit.age}</span>
        </div>
      </div>
      <button
        type="button"
        onClick={() => void copy(commit.oid)}
        title={t("commits.copySha", { oid: commit.oid })}
        className="flex flex-none items-center gap-1.5 rounded-md bg-black/[0.04] px-2 py-1 font-mono text-[11px] text-neutral-500 transition-colors hover:bg-black/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] dark:bg-white/[0.06] dark:text-neutral-400 dark:hover:bg-white/10"
      >
        {commit.shortOid}
        {copied ? (
          <CheckIcon strokeWidth="2.4" className="h-3.5 w-3.5 text-emerald-500" />
        ) : (
          <CopyIcon className="h-3.5 w-3.5" />
        )}
      </button>
      {commit.url && (
        <button
          type="button"
          onClick={() => openExternalUrl(commit.url)}
          title={openLabel}
          aria-label={openLabel}
          className="grid h-7 w-7 flex-none place-items-center rounded-md text-neutral-400 transition-colors hover:bg-black/[0.05] hover:text-neutral-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] dark:hover:bg-white/[0.08] dark:hover:text-neutral-200"
        >
          <PrForgeIcon kind={forge?.kind} className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
