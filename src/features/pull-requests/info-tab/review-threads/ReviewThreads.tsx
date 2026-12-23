// Inline review threads for a PR — the file/line-anchored comments from the
// review, grouped by file, each resolvable. Mirrors GitHub's resolve / "Hide
// resolved" behaviour and the design's thread card (line/outdated/resolved
// badges, bot/author comment badges, an anchored diff snippet when the
// provider supplied one, and a footer Resolve / Unresolve toggle). Threads +
// the resolve mutation come from the pulls store.

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { relativeAge, uiAuthor, type PrSummary } from "@/lib/prs";
import type { PrComment, ReviewThread } from "@/lib/api";
import { usePulls } from "@/store/pulls";
import { Markdown } from "@/components/ui/Markdown";
import { ReviewThreadControls } from "./ReviewThreadControls";
import { reviewThreadsModel } from "./reviewThreadsModel";
import { PaginationNotice } from "@/features/pull-requests/PaginationNotice";
import { ThreadDiffSnippet } from "./ThreadDiffSnippet";
import { CheckIcon } from "@/components/ui/icons";

const isBot = (name: string) => name.toLowerCase().endsWith("[bot]");

export function ReviewThreads({ pr }: { pr: PrSummary }) {
  const { t } = useTranslation("pulls");
  const threads = usePulls((s) => s.prResources.threads.data[pr.num]?.threads);
  const threadsError = usePulls((s) => s.prResources.threads.errors[pr.num]);
  const threadsTruncated = usePulls((s) => s.prResources.threads.data[pr.num]?.truncated);
  const loadPrThreads = usePulls((s) => s.loadPrThreads);
  const prsFetchedAt = usePulls((s) => s.prsFetchedAt);
  const [hideResolved, setHideResolved] = useState(true);

  useEffect(() => {
    void loadPrThreads(pr.num);
  }, [pr.num, prsFetchedAt, loadPrThreads]);

  // Memoized by the inputs that actually change it, so reply/pending rerenders
  // don't redo the filtering/grouping. Computed before the early returns —
  // hooks must run unconditionally.
  const model = useMemo(() => reviewThreadsModel(threads ?? [], hideResolved), [threads, hideResolved]);

  // Threads load automatically, so a failure here is the most visible: show an
  // inline retry rather than silently rendering nothing (and never touch the
  // PR list, which a shared error would have blanked).
  if (threadsError && !threads) {
    return (
      <div className="rounded-xl border border-dashed border-rose-300/50 px-4 py-5 text-center text-[12.5px] text-neutral-400 dark:border-rose-400/25">
        <div className="mb-2.5 whitespace-pre-wrap break-words">{t("threads.loadError")}</div>
        <button type="button"
          onClick={() => void loadPrThreads(pr.num, true)}
          className="rounded-md border border-black/10 px-2.5 py-1 text-[12px] font-medium text-neutral-700 hover:bg-black/5 dark:border-white/10 dark:text-neutral-200 dark:hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)]"
        >
          {t("actions.retry")}
        </button>
      </div>
    );
  }

  if (!threads || threads.length === 0) return null;

  const { total, resolvedCount, allHidden, byFile } = model;

  return (
    <div>
      {threadsTruncated && (
        <PaginationNotice>
          {t("threads.truncated", { count: threads.length })}
        </PaginationNotice>
      )}
      <div className="mb-3 flex items-center">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          {t("threads.heading")}
        </span>
        <span className="ml-2 grid h-[18px] place-items-center rounded bg-black/[0.06] px-1.5 text-[10px] font-semibold text-neutral-500 dark:bg-white/10">
          {total}
        </span>
        {resolvedCount > 0 && (
          <button type="button"
            onClick={() => setHideResolved((h) => !h)}
            className="ml-auto rounded text-[12px] font-medium text-[color:var(--accent)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)]"
          >
            {hideResolved ? t("threads.showResolved", { count: resolvedCount }) : t("threads.hideResolved")}
          </button>
        )}
      </div>

      {allHidden ? (
        <div className="rounded-xl border border-dashed border-black/15 px-4 py-7 text-center text-[13px] text-neutral-400 dark:border-white/15">
          {t("threads.allResolved", { count: resolvedCount })}
        </div>
      ) : (
        <div className="space-y-5">
          {byFile.map((group) => (
            <div key={group.path}>
              <div className="mb-2 truncate font-mono text-[12px] text-neutral-400">{group.path}</div>
              <div className="space-y-2.5">
                {group.threads.map((t) => (
                  <ThreadCard key={t.id} pr={pr} thread={t} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ThreadCard({ pr, thread }: { pr: PrSummary; thread: ReviewThread }) {
  const { t } = useTranslation("pulls");
  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border shadow-sm",
        thread.isResolved
          ? "border-black/5 bg-black/[0.02] dark:border-white/10 dark:bg-white/[0.02]"
          : "border-black/5 bg-white dark:border-white/10 dark:bg-neutral-800",
      )}
    >
      <div className="flex items-center gap-2 px-3.5 pb-2.5 pt-3">
        <span className="font-mono text-[11.5px] text-neutral-400">
          {thread.line != null ? t("threads.line", { line: thread.line }) : t("threads.originalLine")}
        </span>
        {thread.isOutdated && (
          <span className="grid h-5 place-items-center rounded bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-400/15 dark:text-amber-300">
            {t("threads.outdated")}
          </span>
        )}
        {thread.isResolved && (
          <span className="flex h-5 items-center gap-1 rounded bg-purple-100 px-1.5 text-[10px] font-semibold text-purple-600 dark:bg-purple-400/15 dark:text-purple-300">
            <CheckIcon strokeWidth="3" className="h-2.5 w-2.5" />
            {t("threads.resolved")}
          </span>
        )}
      </div>

      <ThreadDiffSnippet diffHunk={thread.diffHunk} />

      <div className="space-y-3.5 px-3.5 pb-1">
        {thread.comments.map((c, index) => (
          <ThreadComment
            key={`${c.author.login}:${c.createdAt}:${index}`}
            comment={c}
            prAuthorLogin={pr.author.login}
          />
        ))}
        {thread.commentsTruncated && (
          <div className="text-[11.5px] italic text-neutral-400">
            {t("threads.commentsTruncated")}
          </div>
        )}
      </div>

      <ReviewThreadControls prNum={pr.num} prUrl={pr.url} thread={thread} />
    </div>
  );
}

function ThreadComment({ comment, prAuthorLogin }: { comment: PrComment; prAuthorLogin: string }) {
  const { t } = useTranslation("pulls");
  // Thread comments carry only a login (no display name), so identity is the
  // login — comparing display names never matched a PR author who has one.
  const author = uiAuthor(comment.author);
  const name = author.name;
  const bot = isBot(name) || isBot(author.login);
  const isAuthor = author.login !== "" && author.login === prAuthorLogin;

  return (
    <div className="flex gap-2.5">
      {bot ? (
        <span className="grid h-6 w-6 flex-none place-items-center rounded-md bg-violet-500 text-white">
          <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5">
            <path d="M12 3l1.4 4.6L18 9l-4.6 1.4L12 15l-1.4-4.6L6 9l4.6-1.4z" />
          </svg>
        </span>
      ) : (
        <span
          className="grid h-6 w-6 flex-none place-items-center rounded-md text-[10px] font-semibold text-white"
          style={{ background: "var(--accent)" }}
        >
          {author.initials}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[13px] font-semibold text-neutral-800 dark:text-neutral-100">{name}</span>
          {bot && <Badge>{t("threads.bot")}</Badge>}
          {isAuthor && <Badge>{t("threads.author")}</Badge>}
          <span className="text-[11px] text-neutral-400">{relativeAge(comment.createdAt)}</span>
        </div>
        <div className="mt-1">
          <Markdown content={comment.body} />
        </div>
      </div>
    </div>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="grid h-[17px] place-items-center rounded border border-black/10 px-1.5 text-[10px] font-medium text-neutral-500 dark:border-white/15 dark:text-neutral-400">
      {children}
    </span>
  );
}
