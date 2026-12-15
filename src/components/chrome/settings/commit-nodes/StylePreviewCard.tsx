import { cn } from "@/lib/cn";
import type { CommitAvatarStyle } from "@/lib/commitAvatars";
import { focusRing } from "@/lib/ui";
import { useCommitAvatarUri } from "@/hooks/useCommitAvatarUri";

export function StylePreviewCard({
  style,
  selected,
  email,
  name,
  color,
  fallbackInitials,
  label,
  onSelect,
}: {
  style: CommitAvatarStyle;
  selected: boolean;
  email: string;
  name: string;
  color: string;
  fallbackInitials: string;
  label: string;
  onSelect: () => void;
}) {
  const uri = useCommitAvatarUri(email, name, { style });

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex flex-col items-center gap-1.5 rounded-xl border px-2 py-2.5 text-center transition",
        selected
          ? "border-[color:var(--accent)] bg-[color:var(--accent)]/10 text-neutral-900 dark:text-white"
          : "border-black/10 bg-black/[0.02] text-neutral-600 hover:bg-black/[0.04] dark:border-white/10 dark:bg-white/[0.03] dark:text-neutral-300 dark:hover:bg-white/[0.06]",
        focusRing,
      )}
    >
      <span
        aria-hidden="true"
        className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full text-[11px] font-bold text-white ring-1 ring-black/10 dark:ring-white/15"
        style={{ background: color }}
      >
        {uri ? (
          <img src={uri} alt="" className="h-full w-full object-cover" />
        ) : (
          fallbackInitials
        )}
      </span>
      <span className="truncate text-[11.5px] font-medium">{label}</span>
    </button>
  );
}
