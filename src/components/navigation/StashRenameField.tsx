import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { isImeKey } from "@/lib/ime";
import { focusRing } from "@/lib/ui";
import { Spinner } from "@/components/ui/Loading";

export interface StashLabelParts {
  /** Fixed branch lead-in such as `"On main:"`, or null when the stash label
   * had no branch prefix. */
  prefix: string | null;
  /** Editable human-readable part of the stash label. */
  name: string;
}

/** Split a stash subject into its fixed `On <branch>:` lead-in and editable
 * name, matching `git/write/stash_rename.rs`. */
export function splitStashMessage(message: string): StashLabelParts {
  const rest = message.startsWith("WIP on ")
    ? message.slice("WIP on ".length)
    : message.startsWith("On ")
      ? message.slice("On ".length)
      : null;
  if (rest !== null) {
    const sep = rest.indexOf(": ");
    if (sep > 0) {
      return {
        prefix: `On ${rest.slice(0, sep)}:`,
        name: rest.slice(sep + 2),
      };
    }
  }
  return { prefix: null, name: message };
}

/** Inline rename field shared by the graph and navigator stash rows.
 * Enter saves when non-empty and changed; Escape or blur cancels. */
export function StashRenameField({
  message,
  onSave,
  onCancel,
  className,
}: {
  message: string;
  onSave: (name: string) => Promise<void> | void;
  onCancel: () => void;
  className?: string;
}) {
  const { t } = useTranslation("navigation");
  const { prefix, name: initialName } = useMemo(() => splitStashMessage(message), [message]);
  const [value, setValue] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Prevents a blur fired right after Enter or Escape from calling onCancel.
  const settledRef = useRef(false);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  const cancel = () => {
    if (settledRef.current || saving) return;
    settledRef.current = true;
    onCancel();
  };

  const submit = async () => {
    if (settledRef.current || saving) return;
    const trimmed = value.trim();
    if (!trimmed || trimmed === initialName.trim()) {
      cancel();
      return;
    }
    settledRef.current = true;
    setSaving(true);
    try {
      await onSave(trimmed);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={cn("flex min-w-0 flex-1 items-center gap-1.5", className)}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {prefix && (
        <span className="shrink-0 select-none text-[12px] text-neutral-400 dark:text-neutral-500">
          {prefix}
        </span>
      )}
      <input
        ref={inputRef}
        type="text"
        value={value}
        readOnly={saving}
        aria-busy={saving || undefined}
        aria-label={t("navigator.stashRow.renameAriaLabel")}
        placeholder={t("navigator.stashRow.renamePlaceholder")}
        onChange={(e) => setValue(e.target.value)}
        onBlur={cancel}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (saving || isImeKey(e)) return;
          if (e.key === "Escape") {
            e.preventDefault();
            cancel();
          } else if (e.key === "Enter") {
            e.preventDefault();
            void submit();
          }
        }}
        className={cn(
          "h-6 min-w-0 flex-1 rounded border border-black/15 bg-white px-1.5 text-[13px] text-neutral-900 dark:border-white/15 dark:bg-neutral-900 dark:text-neutral-100",
          saving && "opacity-70",
          focusRing,
        )}
      />
      {saving && <Spinner className="h-3.5 w-3.5 shrink-0" />}
    </div>
  );
}
