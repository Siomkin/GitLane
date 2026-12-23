// Read-only pull-request discussion plus the two surviving actions: bodyless
// approval and opening the provider page for authored collaboration.

import { useTranslation } from "react-i18next";
import { localized } from "@/lib/i18n";
import type { PrComment, PrDetail } from "@/lib/prs";
import { PR_PENDING_ACTION, anyPrActionPending, isPrActionPending, usePulls } from "@/store/pulls";
import { useUi } from "@/store/ui";
import { useRemotePrWriter } from "@/hooks/useServerLogin";
import { Markdown } from "@/components/ui/Markdown";
import { InlineSpinner } from "@/components/ui/Loading";
import { useOpenPrOnForge } from "@/features/pull-requests/prForgeOpen";
import { PR_ACTION_KEY, useKeyedPrAction } from "@/features/pull-requests/usePrAction";

export function PrConversation({ pr }: { pr: PrDetail }) {
  const { t } = useTranslation("pulls");
  return (
    <div>
      <div className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
        {t("conversation.heading")}
      </div>
      {pr.commentList.length === 0 ? (
        <div className="rounded-xl border border-dashed border-black/15 px-4 py-8 text-center text-[13px] text-neutral-400 dark:border-white/15">
          {t("conversation.empty")}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {pr.commentList.map((comment, index) => (
            <CommentCard
              key={`${comment.author.login}:${comment.createdAt}:${index}`}
              comment={comment}
            />
          ))}
        </div>
      )}
      <ConversationActions pr={pr} />
    </div>
  );
}

function CommentCard({ comment }: { comment: PrComment }) {
  return (
    <div className="rounded-xl border border-black/5 bg-white p-3.5 shadow-sm dark:border-white/10 dark:bg-neutral-800">
      <div className="mb-2 flex items-center gap-2.5">
        <span
          className="grid h-7 w-7 place-items-center rounded-md text-[11px] font-semibold text-white"
          style={{ background: "var(--accent)" }}
        >
          {comment.author.initials}
        </span>
        <span className="text-[13px] font-semibold text-neutral-800 dark:text-neutral-100">
          {comment.author.name}
        </span>
        <span className="text-[12px] text-neutral-400">{comment.age}</span>
      </div>
      <Markdown content={comment.body} />
    </div>
  );
}

function ConversationActions({ pr }: { pr: PrDetail }) {
  const { t } = useTranslation("pulls");
  const approvePr = usePulls((s) => s.approvePr);
  const pending = usePulls(anyPrActionPending());
  const approvePending = usePulls(isPrActionPending(PR_PENDING_ACTION.Approve, pr.num));
  const requestConfirm = useUi((s) => s.requestConfirm);
  const { pendingKey, start } = useKeyedPrAction();
  const approving = pendingKey === PR_ACTION_KEY.Approve || approvePending;
  const { open: openOnProvider, forgeName } = useOpenPrOnForge(pr);
  const writer = useRemotePrWriter();

  return (
    <div className="mt-2.5 flex items-center justify-end gap-2">
      <button type="button" onClick={openOnProvider} className={ghostBtn}>
        {t("actions.openOnForge", { forge: forgeName })}
      </button>
      {pr.state === "open" && (
        <button
          type="button"
          onClick={() =>
            requestConfirm({
              title: localized("pulls:conversation.approveTitle", { num: pr.num }),
              message: writer
                ? localized("pulls:conversation.approveMessageWithWriter", { writer: writer.label })
                : localized("pulls:conversation.approveMessage"),
              confirmLabel: localized("pulls:conversation.approve"),
              onConfirm: () => start(PR_ACTION_KEY.Approve, () => approvePr(pr.num, pr.url)),
            })
          }
          disabled={pending || writer?.login === null}
          title={writer?.label}
          aria-busy={approving}
          className={`${ghostBtn} text-emerald-600 dark:text-emerald-400`}
        >
          {approving && <InlineSpinner className="h-3.5 w-3.5" />}
          {approving ? t("conversation.approving") : t("conversation.approve")}
        </button>
      )}
    </div>
  );
}

const ghostBtn =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-black/10 px-3.5 text-[13px] font-medium text-neutral-700 hover:bg-black/5 disabled:opacity-45 dark:border-white/10 dark:text-neutral-200 dark:hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)]";
