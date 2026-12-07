// The right-rail (30px column) affordance per diff line: a grab handle to start
// a comment selection, or — once a note ends on this line — a marker that
// toggles the saved card.

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { MessageSquareIcon } from "@/components/ui/icons";
import type { LineRowComments } from "./useLineComments";

export const CommentHandle = ({ row }: { row: LineRowComments }) => {
  const { t } = useTranslation("review");
  if (row.showHandle) {
    return (
      <button
        type="button"
        onMouseDown={row.onHandleDown}
        title={t("comments.handleTitle")}
        aria-label={t("comments.handleAria")}
        className="grid h-[18px] w-[18px] cursor-pointer place-items-center rounded-md bg-neutral-500/15 text-neutral-600 opacity-0 transition hover:bg-neutral-500/25 focus:opacity-100 group-hover/line:opacity-100 dark:text-neutral-300"
      >
        <MessageSquareIcon width={10} height={10} strokeWidth={2} />
      </button>
    );
  }
  if (row.isAnchor) {
    return (
      <button
        type="button"
        onClick={row.toggleCard}
        title={t("comments.toggleComment")}
        aria-label={t("comments.toggleComment")}
        className={cn(
          "grid h-[18px] w-[18px] place-items-center rounded-md text-neutral-500 transition-colors dark:text-neutral-400",
          row.cardOpen ? "bg-neutral-500/25 ring-1 ring-neutral-400" : "bg-neutral-500/15 hover:bg-neutral-500/25",
        )}
      >
        <MessageSquareIcon width={10} height={10} strokeWidth={2} />
      </button>
    );
  }
  return null;
};
