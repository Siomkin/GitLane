// The clone form: a validated remote-URL field, a one-line auth status (with
// opt-in manual credentials — CloneAuthStatus/CloneAuthOptions), and a
// destination chooser. Auth is resolved automatically (accounts, keychain,
// glab, system credentials); the form only asks when the user wants to
// override, so the first page is just "where from, where to".

import { Trans, useTranslation } from "react-i18next";
import type { OnboardingApi } from "@/features/onboarding/flows/useOnboarding";
import { AlertCircle, ChevronLeft, CloneIcon, FolderGlyph } from "@/features/onboarding/icons";
import { CloneAuthStatus } from "./CloneAuthStatus";
import { CheckIcon } from "@/components/ui/icons";

export const CloneForm = ({ ob }: { ob: OnboardingApi }) => {
  const { t } = useTranslation("onboarding");
  const { state, repo } = ob.cloneForm.validated;
  const borderCls =
    state === "valid"
      ? "border-emerald-400 dark:border-emerald-500/60 focus:ring-emerald-400/40"
      : state === "invalid"
        ? "border-red-400 dark:border-red-500/60 focus:ring-red-400/40"
        : "border-black/10 dark:border-white/10 focus:border-[color:var(--accent)] focus:ring-[color:var(--accent)]/40";
  const cloneBtnCls = ob.cloneForm.canClone
    ? "bg-[color:var(--accent)] hover:brightness-110"
    : "cursor-not-allowed bg-neutral-300 opacity-60 dark:bg-neutral-700";

  return (
    <div className="flex min-h-full items-center justify-center px-8 py-10">
      <div className="w-full max-w-[640px]">
        <button
          type="button"
          onClick={ob.goHome}
          className="mb-6 flex items-center gap-1.5 text-[13px] font-medium text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
        >
          <ChevronLeft className="h-4 w-4" />
          {t("actions.back")}
        </button>

        <div className="mb-7 flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-[var(--accent-soft)] text-[color:var(--accent)]">
            <CloneIcon className="h-6 w-6" />
          </span>
          <div>
            <div className="text-[20px] font-semibold tracking-tight text-neutral-900 dark:text-neutral-50">
              {t("clone.heading")}
            </div>
            <div className="text-[13.5px] text-neutral-500 dark:text-neutral-400">
              {t("clone.subheading")}
            </div>
          </div>
        </div>

        {/* URL field */}
        <label htmlFor="clone-remote-url" className="mb-1.5 block text-[13px] font-medium text-neutral-700 dark:text-neutral-300">
          {t("clone.remoteUrlLabel")}
        </label>
        <div className="relative">
          <input
            id="clone-remote-url"
            value={ob.cloneForm.url}
            onChange={(e) => ob.cloneForm.changeUrl(e.target.value)}
            placeholder={t("clone.remoteUrlPlaceholder")}
            spellCheck={false}
            autoFocus
            className={`h-11 w-full rounded-xl border bg-white pl-3.5 pr-10 font-mono text-[13.5px] text-neutral-800 shadow-sm outline-none transition placeholder:font-sans placeholder:text-neutral-400 focus:ring-2 dark:bg-neutral-800 dark:text-neutral-100 ${borderCls}`}
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2">
            {state === "valid" && <CheckIcon strokeWidth={2.2} className="h-4 w-4 text-emerald-500" />}
            {state === "invalid" && <AlertCircle className="h-4 w-4 text-red-500" />}
          </span>
        </div>
        <div className="mt-1.5 min-h-4 text-[12px]">
          {state === "invalid" && (
            <span className="text-red-500">
              {t("clone.urlInvalid")}
            </span>
          )}
          {state === "valid" && (
            <span className="text-neutral-400 dark:text-neutral-500">
              <Trans
                t={t}
                i18nKey="clone.urlValid"
                values={{ repo }}
                components={{
                  repo: <span className="font-medium text-neutral-600 dark:text-neutral-300" />,
                }}
              />
            </span>
          )}
        </div>

        {/* How this clone will authenticate (opt-in manual credentials). */}
        {state === "valid" && ob.cloneForm.remoteInfo.valid && <CloneAuthStatus ob={ob} />}

        {/* Destination */}
        <div className="mb-1.5 mt-5 block text-[13px] font-medium text-neutral-700 dark:text-neutral-300">
          {t("clone.localDestinationLabel")}
        </div>
        <div className="flex gap-2">
          <div className="flex h-11 min-w-0 flex-1 items-center rounded-xl border border-black/10 bg-white px-3.5 font-mono text-[13px] text-neutral-700 shadow-sm dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-200">
            <FolderGlyph className="mr-2 h-4 w-4 shrink-0 text-neutral-400" />
            {ob.cloneForm.parent ? (
              <div className="flex min-w-0 flex-1 items-center">
                <span className="truncate">{ob.cloneForm.parent}/</span>
                <input
                  value={ob.cloneForm.folder}
                  onChange={(e) => ob.cloneForm.setFolder(e.target.value)}
                  spellCheck={false}
                  aria-label={t("clone.destinationFolderAriaLabel")}
                  size={Math.min(Math.max(ob.cloneForm.folder.length, 1), 32)}
                  className="shrink-0 bg-transparent font-semibold text-[color:var(--accent)] outline-none"
                />
              </div>
            ) : (
              <span className="truncate font-sans text-neutral-400">{t("clone.chooseLocation")}</span>
            )}
          </div>
          <button
            type="button"
            onClick={ob.cloneForm.browseParent}
            className="h-11 rounded-xl border border-black/10 bg-white px-4 text-[13px] font-medium text-neutral-700 shadow-sm hover:bg-black/[0.03] dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-white/[0.04]"
          >
            {t("actions.browse")}
          </button>
        </div>
        <div className="mt-1.5 text-[12px]">
          {ob.cloneForm.parent && !ob.cloneForm.folderValid ? (
            <span className="text-red-500">{t("clone.folderInvalid")}</span>
          ) : (
            <span className="text-neutral-400 dark:text-neutral-500">
              {t("clone.destinationHint")}
            </span>
          )}
        </div>

        {/* Footer */}
        <div className="mt-8 flex items-center justify-end gap-2.5 border-t border-black/5 pt-5 dark:border-white/5">
          <button
            type="button"
            onClick={ob.goHome}
            className="h-10 rounded-xl px-4 text-[13.5px] font-medium text-neutral-600 hover:bg-black/5 dark:text-neutral-300 dark:hover:bg-white/5"
          >
            {t("actions.cancel")}
          </button>
          <button
            type="button"
            onClick={() => ob.cloneRun.start()}
            disabled={!ob.cloneForm.canClone}
            className={`flex h-10 items-center gap-2 rounded-xl px-5 text-[13.5px] font-semibold text-white shadow-sm transition ${cloneBtnCls}`}
          >
            <CloneIcon className="h-4 w-4" strokeWidth={1.9} />
            {t("clone.submit")}
          </button>
        </div>
      </div>
    </div>
  );
};
