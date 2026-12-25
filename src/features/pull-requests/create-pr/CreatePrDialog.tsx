// "New pull request" — raised from the PR list header and from the commit
// modal's commit-push-open-PR path. Collects the target (a base branch, or the
// open pull request this branch was cut from), title, description, commits, and
// reviewers, then opens it through the pulls store.

import { useTranslation } from "react-i18next";
import { InlineSpinner } from "@/components/ui/Loading";
import { DIALOG_LAYER, ModalFrame } from "@/components/chrome/overlays/dialogs/frame";
import { useUi } from "@/store/ui";
import { useRemotePrWriter } from "@/hooks/useServerLogin";
import { CommitsPanel } from "./CommitsPanel";
import { DescriptionEditor } from "./DescriptionEditor";
import { ReviewersRow } from "./ReviewersRow";
import { StackMap } from "./StackMap";
import { TargetBar } from "./TargetBar";
import { useCreatePrForm } from "./useCreatePrForm";

export function CreatePrDialog() {
  const open = useUi((s) => s.createPrOpen);
  if (!open) return null;
  return <CreatePrDialogBody />;
}

function CreatePrDialogBody() {
  const { t } = useTranslation("pulls");
  const form = useCreatePrForm();
  // Over SSH the server's own login opens it (remote/ssh-repos).
  const writer = useRemotePrWriter();
  const { range } = form;

  return (
    <ModalFrame
      z={DIALOG_LAYER.Base}
      label={t("createPr.title")}
      bare
      panelClassName="flex max-h-[88vh] w-[720px] max-w-[94vw] flex-col overflow-hidden"
      onDismiss={form.closeCurrent}
    >
      <div className="flex items-start gap-3 border-b border-black/5 px-5 pb-3.5 pt-4 dark:border-white/5">
        <div className="min-w-0">
          <div className="text-[16px] font-semibold text-neutral-800 dark:text-neutral-100">
            {t("createPr.title")}
          </div>
          <div className="mt-0.5 text-[12.5px] text-neutral-500 dark:text-neutral-400">
            {t("createPr.from")} <span className="font-mono">{form.head || "?"}</span>
            {form.publishTarget && (
              <>
                {" — "}
                {t("createPr.notPushedWillPublish")}{" "}
                <span className="font-mono">{form.publishTarget}</span>
              </>
            )}
          </div>
        </div>
        {writer && (
          <div className="ml-auto shrink-0 text-right" title={writer.label}>
            <div className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-neutral-400">
              {t("createPr.openingOnServerAs", { server: writer.server })}
            </div>
            <div className="font-mono text-[12.5px] text-neutral-700 dark:text-neutral-200">
              {writer.login === null ? t("createPr.notSignedIn") : (writer.login ?? t("createPr.serverOwnLogin"))}
            </div>
          </div>
        )}
        {!writer && form.account && (
          <div
            className="ml-auto shrink-0 text-right"
            title={t("createPr.openingAsTitle", { login: form.account.login, host: form.account.host })}
          >
            <div className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-neutral-400">
              {t("createPr.openingAs")}
            </div>
            <div className="font-mono text-[12.5px] text-neutral-700 dark:text-neutral-200">
              {form.account.login}
            </div>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-2.5 overflow-auto px-5 py-3.5">
        <TargetBar
          head={form.head}
          base={form.base}
          branches={form.branches}
          onBase={form.setBase}
          onStacked={form.setStacked}
          canStack={form.canStack}
          stacked={form.stacked}
          parent={form.parent}
        />

        <StackMap
          title={form.stacked ? t("createPr.map.stackTitle") : t("createPr.map.baseTitle")}
          meta={form.mapMeta}
          rows={form.mapRows}
          compare={range.compare}
        />

        <input
          autoFocus
          value={form.title}
          onChange={(e) => form.setTitle(e.target.value)}
          placeholder={t("createPr.titlePlaceholder")}
          aria-label={t("createPr.titlePlaceholder")}
          autoCorrect="on"
          autoCapitalize="sentences"
          className="h-10 w-full rounded-lg border border-black/10 bg-transparent px-3 text-[14px] font-semibold text-neutral-800 outline-none transition-colors placeholder:text-neutral-400 focus:border-[color:var(--accent)] dark:border-white/10 dark:text-neutral-100"
        />

        <DescriptionEditor
          body={form.body}
          onBody={form.setBody}
          tab={form.tab}
          onTab={form.setTab}
          templates={form.templates}
          onTemplate={(template) => void form.applyTemplate(template)}
          onFromCommits={form.fillFromCommits}
          canFillFromCommits={range.commits.length > 0}
          canRestore={form.replacedBody !== null}
          onRestore={form.restoreDraft}
        />

        <CommitsPanel
          commits={range.commits}
          truncated={range.truncated}
          loading={range.loading}
          failed={range.failed}
          note={form.stacked ? t("createPr.commits.thisLayerOnly") : ""}
        />

        <ReviewersRow
          candidates={form.candidates}
          selected={form.reviewers}
          onSelected={form.setReviewers}
        />
      </div>

      <div className="shrink-0 border-t border-black/5 px-5 py-3.5 dark:border-white/5">
        {/* The merge order gets its own line. Sharing the action row meant a
            three-layer stack ("Merges bottom-up: #322, #323, then this one.")
            wrapped the checkbox and both buttons alongside it. */}
        {form.awaitingForge && (
          <div className="mb-2.5 text-[12px] text-neutral-500 dark:text-neutral-400">
            {t("createPr.checkingRepo")}
          </div>
        )}
        {form.crossRepoError && (
          <div
            role="alert"
            className="mb-2.5 text-[12px] text-amber-700 dark:text-amber-400"
          >
            {form.crossRepoError}
          </div>
        )}
        {form.mergeNote && (
          <div className="mb-2.5 text-[12px] text-neutral-500 dark:text-neutral-400">
            {form.mergeNote}
          </div>
        )}
        <div className="flex items-center gap-3">
          <label className="flex shrink-0 cursor-pointer select-none items-center gap-2 whitespace-nowrap text-[13px] text-neutral-600 dark:text-neutral-300">
            <input
              type="checkbox"
              checked={form.draft}
              onChange={(e) => form.setDraft(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            {t("createPr.createAsDraft")}
          </label>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={form.closeCurrent}
              className="h-9 whitespace-nowrap rounded-lg px-4 text-[13px] text-neutral-600 hover:bg-black/5 dark:text-neutral-300 dark:hover:bg-white/5"
            >
              {t("actions.cancel")}
            </button>
            <button
              type="button"
              onClick={() => void form.submit()}
              disabled={!form.canSubmit || form.pending || form.submitting || writer?.login === null}
              aria-busy={form.creating || form.submitting}
              className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent)] px-4 text-[13px] font-medium text-white hover:brightness-110 disabled:opacity-45"
            >
              {(form.creating || form.submitting) && <InlineSpinner className="h-3.5 w-3.5" />}
              {form.publishing
                ? t("createPr.submit.pushing")
                : form.creating || form.submitting
                  ? t("createPr.submit.creating")
                  : form.publishTarget
                    ? form.draft
                      ? t("createPr.submit.pushAndCreateDraft")
                      : t("createPr.submit.pushAndCreate")
                    : form.draft
                      ? t("createPr.submit.createDraft")
                      : t("createPr.submit.create")}
            </button>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}
