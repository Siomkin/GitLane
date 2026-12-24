import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { isImeKey } from "@/lib/ime";
import { SearchIcon } from "@/components/ui/icons";
import { useUi, type PromptRequest } from "@/store/ui";
import {
  DIALOG_LAYER,
  DialogCancelButton,
  DialogFooter,
  DialogPrimaryButton,
  DialogTitle,
  DialogValidationError,
  ModalFrame,
} from "./frame";

/** In-app text-input modal for rename / tag / squash-message / new-branch
 * prompts. Replaces native `window.prompt`, which is unreliable in the Tauri
 * webview. The action lives in `prompt.onSubmit`, fired with the trimmed value.
 *
 * When the request carries `options`, the field becomes a searchable picker
 * (like the branch navigator): the input filters a clickable list and selecting
 * a row submits its value, so the user picks a ref instead of typing it. */
export function PromptDialog() {
  const prompt = useUi((s) => s.prompt);
  const promptId = useUi((s) => s.promptId);
  const closePrompt = useUi((s) => s.closePrompt);
  if (!prompt) return null;
  return (
    <ModalFrame
      z={DIALOG_LAYER.Top}
      label={prompt.title}
      panelClassName={prompt.multiline ? "w-[min(860px,calc(100vw-56px))]" : "w-[420px]"}
      onDismiss={closePrompt}
    >
      {/* Submitting one prompt can open the next without a render in between. */}
      <PromptForm key={promptId} prompt={prompt} />
    </ModalFrame>
  );
}

function PromptForm({ prompt }: { prompt: PromptRequest }) {
  const { t } = useTranslation("graph");
  const closePrompt = useUi((s) => s.closePrompt);
  const options = prompt.options ?? null;
  // With options the input is a search box (starts empty) and `defaultValue`
  // pre-highlights its row instead of pre-filling text.
  const [value, setValue] = useState(options ? "" : (prompt.defaultValue ?? ""));
  const [highlight, setHighlight] = useState(() =>
    Math.max(0, options?.findIndex((o) => o.value === prompt.defaultValue) ?? 0),
  );

  const query = value.trim().toLowerCase();
  const filtered = options
    ? options.filter(
        (o) =>
          !query ||
          o.value.toLowerCase().includes(query) ||
          (o.label ?? "").toLowerCase().includes(query),
      )
    : [];
  // Clamp the highlight to the live filtered list so a shrinking list never
  // points past the end.
  const active = filtered.length ? Math.min(highlight, filtered.length - 1) : -1;

  // A synchronous validity check on the typed value (create/rename branch use
  // this). Only meaningful for the plain text input — never with a picker or the
  // multiline editor. Blocks submit and shows an inline message.
  const validationError =
    !options && !prompt.multiline && prompt.validate && value.trim() !== ""
      ? prompt.validate(value.trim())
      : null;

  const fire = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    // A failed validator blocks submission (the button is also disabled, but a
    // keyboard Enter reaches here directly).
    if (!options && !prompt.multiline && prompt.validate && prompt.validate(trimmed)) return;
    // Close THIS prompt first, then run onSubmit — so a handler that opens a
    // follow-up prompt (e.g. the two-step annotated-tag flow) isn't immediately
    // clobbered by a trailing closePrompt() that would null the reopened prompt.
    const onSubmit = prompt.onSubmit;
    closePrompt();
    onSubmit(trimmed);
  };

  // With options, prefer the highlighted row; fall back to the typed value so a
  // ref outside the list (a SHA, HEAD~1) is still reachable.
  const submit = () => fire(options && active >= 0 ? filtered[active].value : value);
  const canSubmit = options
    ? filtered.length > 0 || value.trim() !== ""
    : value.trim() !== "" && !validationError;

  return (
    <>
      <DialogTitle>{prompt.title}</DialogTitle>
      {prompt.message && (
        <div className="mt-1 text-[12.5px] leading-relaxed text-neutral-400">{prompt.message}</div>
      )}
      {prompt.multiline ? (
        <textarea
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !isImeKey(e)) submit();
          }}
          placeholder={prompt.placeholder}
          className="mt-4 h-[min(56vh,460px)] min-h-[320px] w-full resize-y rounded-lg border border-black/10 bg-transparent px-3.5 py-3 font-mono text-[13px] leading-relaxed text-neutral-800 outline-none focus:border-[color:var(--accent)] dark:border-white/10 dark:text-neutral-100"
        />
      ) : options ? (
        <div className="mt-4">
          <div className="flex h-9 items-center gap-2 rounded-lg border border-black/10 bg-transparent px-2.5 focus-within:border-[color:var(--accent)] dark:border-white/10">
            <SearchIcon className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
            <input
              autoFocus
              role="combobox"
              aria-expanded
              aria-controls="prompt-options"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setHighlight(0);
              }}
              onKeyDown={(e) => {
                if (isImeKey(e)) return;
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setHighlight((h) => Math.min(h + 1, filtered.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setHighlight((h) => Math.max(h - 1, 0));
                } else if (e.key === "Enter") {
                  submit();
                }
              }}
              placeholder={prompt.placeholder ?? t("dialogs.prompt.searchPlaceholder")}
              className="min-w-0 flex-1 border-none bg-transparent text-[13.5px] text-neutral-800 outline-none placeholder:text-neutral-400 dark:text-neutral-100"
            />
          </div>
          <div
            id="prompt-options"
            role="listbox"
            className="mt-2 max-h-[260px] overflow-auto rounded-lg border border-black/5 dark:border-white/5"
          >
            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-[12px] text-neutral-400">{t("dialogs.prompt.noMatches")}</div>
            ) : (
              filtered.map((o, i) => (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setHighlight(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => fire(o.value)}
                  className={cn(
                    "flex w-full items-center gap-2 px-3 py-2 text-left text-[13px]",
                    i === active
                      ? "bg-[var(--accent)] text-white"
                      : "text-neutral-700 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.05]",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{o.label ?? o.value}</span>
                  {o.hint && (
                    <span className={cn("shrink-0 text-[11px]", i === active ? "text-white/75" : "text-neutral-400")}>
                      {o.hint}
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      ) : (
        <input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !isImeKey(e)) submit();
          }}
          placeholder={prompt.placeholder}
          className="mt-4 w-full rounded-lg border border-black/10 bg-transparent px-3 py-2.5 text-[13.5px] text-neutral-800 outline-none focus:border-[color:var(--accent)] dark:border-white/10 dark:text-neutral-100"
        />
      )}
      {validationError && <DialogValidationError>{validationError}</DialogValidationError>}
      <DialogFooter>
        <DialogCancelButton onClick={closePrompt} />
        <DialogPrimaryButton onClick={submit} disabled={!canSubmit}>
          {prompt.confirmLabel ?? t("dialogs.common.ok")}
        </DialogPrimaryButton>
      </DialogFooter>
    </>
  );
}
