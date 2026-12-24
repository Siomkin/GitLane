import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { focusRing } from "@/lib/ui";
import { PlusIcon } from "@/components/ui/icons";
import { effectiveRemoteInfo } from "@/lib/remotes/remoteForge";
import { isValidRemoteName, validateRemoteUrl } from "@/lib/remotes/remotes";
import { RemoteProtocolSwitch } from "./RemoteProtocolSwitch";
import { RemoteUrlField } from "./RemoteUrlField";
import { RemoteValidityLine } from "./RemoteValidityLine";

const LABEL = "mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-400 dark:text-neutral-500";

/** "Add remote" affordance: a dashed button that expands to a name + URL form
 * with live validation, then calls `onAdd`. Collapses only after a *successful*
 * add — on failure the form stays open with the user's input. */
export const AddRemoteForm = ({
  busy,
  startOpen = false,
  onAdd,
}: {
  busy: boolean;
  /** Mount expanded and scrolled into view (an "Add remote…" deep link). */
  startOpen?: boolean;
  /** Resolves true when the remote was added; false leaves the form open. */
  onAdd: (name: string, url: string) => Promise<boolean>;
}) => {
  const { t } = useTranslation(["settings", "common"]);
  const [open, setOpen] = useState(startOpen);
  const formRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (startOpen) formRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [startOpen]);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");

  const nameTrimmed = name.trim();
  const nameValid = isValidRemoteName(nameTrimmed);
  const urlValidity = validateRemoteUrl(url);
  const canSave = urlValidity.ok && nameValid && !busy;

  const reset = () => {
    setOpen(false);
    setName("");
    setUrl("");
  };

  const submit = async () => {
    if (!canSave) return;
    if (await onAdd(nameTrimmed, url.trim())) reset();
  };

  if (!open) {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen(true)}
        className="flex h-11 items-center justify-center gap-2 rounded-xl border border-dashed border-black/15 text-[13.5px] font-medium text-neutral-500 hover:border-black/25 hover:text-neutral-700 disabled:opacity-40 dark:border-white/15 dark:text-neutral-400 dark:hover:border-white/25 dark:hover:text-neutral-200"
      >
        <PlusIcon className="h-4 w-4" />
        {t("settings:repoSettings.remotes.addButton")}
      </button>
    );
  }

  return (
    <div ref={formRef} className="scroll-m-4 rounded-xl border border-[color:var(--accent)]/40 bg-white p-4 shadow-sm dark:bg-neutral-800">
      <div className="grid grid-cols-[160px_1fr] gap-3">
        <label className="block">
          <span className={LABEL}>{t("settings:repoSettings.remotes.nameLabel")}</span>
          <input
            type="text"
            value={name}
            spellCheck={false}
            autoFocus
            placeholder="origin"
            aria-label={t("settings:repoSettings.remotes.nameAria")}
            aria-invalid={nameTrimmed.length > 0 && !nameValid}
            onChange={(e) => setName(e.target.value)}
            className={`h-10 w-full rounded-lg border bg-black/[0.02] px-3 font-mono text-[13px] text-neutral-900 outline-none focus:ring-2 focus:ring-[var(--accent-soft)] dark:bg-white/[0.04] dark:text-white ${
              nameTrimmed.length > 0 && !nameValid
                ? "border-rose-400/70 focus:border-rose-500"
                : "border-black/10 focus:border-[color:var(--accent)] dark:border-white/10"
            }`}
          />
        </label>
        <div>
          <label className={LABEL} htmlFor="add-remote-url">
            {t("settings:repoSettings.remotes.urlLabel")}
          </label>
          <RemoteProtocolSwitch
            url={url}
            onChange={setUrl}
            webRoot={effectiveRemoteInfo({ fetchUrl: url, pushUrl: url }).webRoot}
          >
            <RemoteUrlField id="add-remote-url" value={url} onChange={setUrl} invalid={urlValidity.level === "bad"} ariaLabel={t("settings:repoSettings.remotes.urlAria")} />
          </RemoteProtocolSwitch>
        </div>
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-3">
        {nameTrimmed.length > 0 && !nameValid ? (
          <span className="text-[12.5px] font-medium text-rose-600 dark:text-rose-400">
            {t("settings:repoSettings.remotes.invalidName")}
          </span>
        ) : (
          <RemoteValidityLine validity={urlValidity} />
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={reset}
            className="h-9 rounded-lg border border-black/10 px-3.5 text-[13px] font-semibold text-neutral-600 hover:bg-black/[0.04] dark:border-white/[0.14] dark:text-neutral-300 dark:hover:bg-white/[0.06]"
          >
            {t("common:actions.cancel")}
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={submit}
            className={`h-9 rounded-lg bg-[var(--accent)] px-4 text-[13px] font-semibold text-white shadow-sm transition hover:brightness-110 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 ${focusRing}`}
          >
            {t("settings:repoSettings.remotes.addButton")}
          </button>
        </div>
      </div>
    </div>
  );
};
