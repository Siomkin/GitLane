import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { SshConnection } from "@/lib/api";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { connectionOrigin, remoteSessionOf, useRemoteSessions } from "@/store/remoteSessions";
import { AlertCircleIcon, CheckIcon } from "@/components/ui/icons";
import {
  DialogCancelButton,
  DialogFooter,
  DialogPrimaryButton,
  DialogValidationError,
} from "@/components/chrome/overlays/dialogs/frame";
import { EnvVarsEditor } from "./EnvVarsEditor";
import {
  connectionOf,
  EMPTY_FORM,
  envRowProblems,
  formOf,
  formProblem,
  visibleFormProblem,
  type ConnectionForm as Form,
} from "./model";

export const fieldBaseClass = cn(
  "h-9 w-full rounded-lg border border-black/10 bg-black/[0.03] px-3 text-[13px] text-neutral-800 outline-none placeholder:text-neutral-400 focus:border-[color:var(--accent)] disabled:opacity-60 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-100",
  focusRing,
);
export const fieldClass = cn("mt-1.5", fieldBaseClass);
const labelClass = "block text-[12.5px] font-medium text-neutral-700 dark:text-neutral-200";

type TestState =
  | { state: "idle" }
  | { state: "testing" }
  | { state: "ok"; detail: string }
  | { state: "failed"; message: string };

/** Add or edit a saved SSH connection (remote-ssh-repos D11): a name, host,
 * port, key file, optional agent env vars and POSIX sh init command, and a
 * Test that connects without saving anything. */
export function ConnectionForm({
  editing,
  scrollable = false,
  onSaved,
  onCancel,
}: {
  /** The connection being edited, or null to add one. */
  editing: SshConnection | null;
  /** Pin the footer and scroll only the form fields (used inside modals). */
  scrollable?: boolean;
  onSaved: (connection: SshConnection) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation("graph");
  const saveConnection = useRemoteSessions((s) => s.saveConnection);
  const testConnection = useRemoteSessions((s) => s.testConnection);
  const editingOrigin = editing ? connectionOrigin(editing) : "";
  const editingSession = useRemoteSessions(remoteSessionOf(editingOrigin));
  const isEditingConnected = Boolean(editing && editingSession?.state === "connected");
  const [form, setForm] = useState<Form>(editing ? formOf(editing) : EMPTY_FORM);
  const [test, setTest] = useState<TestState>({ state: "idle" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problem = formProblem(form, { needName: true });
  const testProblem = formProblem(form, { needName: false });
  const rawShownProblem = visibleFormProblem(form, { editing: editing !== null });
  const rowErrors = envRowProblems(form.env);
  const isShownInlineOnRow = rawShownProblem !== null && rowErrors.some((p) => p?.message === rawShownProblem);
  const shownProblem = isShownInlineOnRow ? null : rawShownProblem;

  const update = (patch: Partial<Form>) => {
    setForm({ ...form, ...patch });
    setTest({ state: "idle" });
    setError(null);
  };

  const runTest = async () => {
    const connection = connectionOf(form);
    const origin = connectionOrigin(connection);
    setTest({ state: "testing" });
    try {
      const host = await testConnection(
        `${origin}/`,
        connection.identityFile,
        connection.env,
        connection.initCommand,
      );
      setTest({ state: "ok", detail: host.git ?? t("dialogs.openRemote.connected") });
    } catch (e) {
      setTest({ state: "failed", message: e instanceof Error ? e.message : String(e) });
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const connection = connectionOf(form);
      await saveConnection(editing ? connectionOrigin(editing) : null, connection);
      onSaved(connection);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  const fields = (
    <form
      className="mt-4 flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!problem && !saving) void save();
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          {t("dialogs.openRemote.nameLabel")}
          <input
            autoFocus
            value={form.name}
            onChange={(e) => update({ name: e.target.value })}
            placeholder={t("dialogs.openRemote.namePlaceholder")}
            className={fieldClass}
          />
        </label>
        <label className={labelClass}>
          {t("dialogs.openRemote.sshKeyLabel")}
          <input
            value={form.identityFile}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            autoComplete="off"
            onChange={(e) => update({ identityFile: e.target.value })}
            placeholder={t("dialogs.openRemote.sshKeyPlaceholder")}
            className={cn(fieldClass, "font-mono text-[12.5px]")}
          />
        </label>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_108px]">
        <label className={labelClass}>
          {t("dialogs.openRemote.sshHostLabel")}
          <input
            value={form.host}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            autoComplete="off"
            onChange={(e) => update({ host: e.target.value })}
            placeholder={t("dialogs.openRemote.sshHostPlaceholder")}
            className={cn(fieldClass, "font-mono text-[12.5px]")}
          />
        </label>
        <label className={labelClass}>
          {t("dialogs.openRemote.sshPortLabel")}
          <input
            value={form.port}
            inputMode="numeric"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            autoComplete="off"
            onChange={(e) => update({ port: e.target.value })}
            placeholder={t("dialogs.openRemote.sshPortPlaceholder")}
            className={cn(fieldClass, "font-mono text-[12.5px]")}
          />
        </label>
      </div>

      <EnvVarsEditor
        env={form.env}
        initCommand={form.initCommand}
        onEnvChange={(env) => update({ env })}
        onInitCommandChange={(initCommand) => update({ initCommand })}
      />
      {/* Enter saves from any field. */}
      <button type="submit" hidden aria-hidden tabIndex={-1} />
    </form>
  );

  const feedback = (
    <>
      {isEditingConnected && (
        <div
          role="note"
          className="mt-3 rounded-lg border border-black/10 bg-black/[0.03] px-3 py-2 text-[12px] text-neutral-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-300"
        >
          {t("dialogs.openRemote.connectedEditNote")}
        </div>
      )}

      {!scrollable && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!!testProblem || test.state === "testing"}
            onClick={() => void runTest()}
            className={cn(
              "h-8 shrink-0 rounded-lg border border-black/10 bg-black/[0.02] px-3 text-[12.5px] font-medium text-neutral-700 hover:bg-black/5 disabled:opacity-45 dark:border-white/10 dark:bg-white/[0.03] dark:text-neutral-200 dark:hover:bg-white/[0.07]",
              focusRing,
            )}
          >
            {test.state === "testing" ? t("dialogs.openRemote.testing") : t("dialogs.openRemote.testConnection")}
          </button>
          <span role="status" className="min-w-0 text-[12.5px]">
            {test.state === "ok" && (
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                <CheckIcon className="h-3.5 w-3.5 shrink-0" />
                {t("dialogs.openRemote.connectedDetail", { detail: test.detail })}
              </span>
            )}
          </span>
        </div>
      )}

      {test.state === "failed" && (
        <div
          role="alert"
          className="mt-3 flex gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/[0.07] px-3.5 py-2.5 text-[12px] leading-relaxed text-rose-700 dark:bg-rose-500/[0.10] dark:text-rose-200"
        >
          <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
          <div className="min-w-0 break-words">{test.message}</div>
        </div>
      )}

      {scrollable && test.state === "ok" && (
        <div
          role="status"
          className="mt-3 inline-flex items-center gap-1.5 text-[12.5px] text-emerald-600 dark:text-emerald-400"
        >
          <CheckIcon className="h-3.5 w-3.5 shrink-0" />
          {t("dialogs.openRemote.connectedDetail", { detail: test.detail })}
        </div>
      )}

      {shownProblem && <DialogValidationError>{shownProblem}</DialogValidationError>}
      {error && <DialogValidationError>{error}</DialogValidationError>}
    </>
  );

  if (scrollable) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {fields}
          {feedback}
        </div>
        <div className="mt-4 flex flex-none items-center justify-between gap-2 border-t border-black/[0.06] pt-3.5 dark:border-white/[0.06]">
          <button
            type="button"
            disabled={!!testProblem || test.state === "testing"}
            onClick={() => void runTest()}
            className={cn(
              "h-8 shrink-0 rounded-lg border border-black/10 bg-black/[0.02] px-3 text-[12.5px] font-medium text-neutral-700 hover:bg-black/5 disabled:opacity-45 dark:border-white/10 dark:bg-white/[0.03] dark:text-neutral-200 dark:hover:bg-white/[0.07]",
              focusRing,
            )}
          >
            {test.state === "testing" ? t("dialogs.openRemote.testing") : t("dialogs.openRemote.testConnection")}
          </button>
          <div className="flex items-center gap-2">
            <DialogCancelButton onClick={onCancel} />
            <DialogPrimaryButton onClick={() => void save()} disabled={!!problem || saving}>
              {editing ? t("dialogs.common.save") : t("dialogs.openRemote.addTitle")}
            </DialogPrimaryButton>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {fields}
      {feedback}
      <DialogFooter>
        <DialogCancelButton onClick={onCancel} />
        <DialogPrimaryButton onClick={() => void save()} disabled={!!problem || saving}>
          {editing ? t("dialogs.common.save") : t("dialogs.openRemote.addTitle")}
        </DialogPrimaryButton>
      </DialogFooter>
    </>
  );
}
