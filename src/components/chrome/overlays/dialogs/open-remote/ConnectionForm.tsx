import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { SshConnection } from "@/lib/api";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { connectionOrigin, remoteSessionOf, useRemoteSessions } from "@/store/remoteSessions";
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
  formOf,
  formProblem,
  visibleFormProblem,
  type ConnectionForm as Form,
} from "./model";

export const fieldClass = cn(
  "mt-1 h-9 w-full rounded-lg border border-black/10 bg-transparent px-3 text-[13.5px] text-neutral-800 outline-none placeholder:text-neutral-400 focus:border-[color:var(--accent)] disabled:opacity-60 dark:border-white/10 dark:text-neutral-100",
  focusRing,
);
const labelClass = "block text-[12.5px] font-medium text-neutral-600 dark:text-neutral-300";
const hintClass = "mt-1 text-[12px] text-neutral-400";

type TestState = { state: "idle" } | { state: "testing" } | { state: "ok"; detail: string } | { state: "failed"; message: string };

/** Add or edit a saved SSH connection (remote-ssh-repos D11): a name, host,
 * port and key file, and a Test that connects (sign-in questions included)
 * without saving anything. */
export function ConnectionForm({
  editing,
  onSaved,
  onCancel,
}: {
  /** The connection being edited, or null to add one. */
  editing: SshConnection | null;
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
  const shownProblem = visibleFormProblem(form, { editing: editing !== null });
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

  return (
    <>
      <form
        className="mt-4 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!problem && !saving) void save();
        }}
      >
        <label className={labelClass}>
          {t("dialogs.openRemote.nameLabel")}
          <input
            autoFocus
            value={form.name}
            onChange={(e) => update({ name: e.target.value })}
            placeholder={t("dialogs.openRemote.namePlaceholder")}
            className={fieldClass}
          />
          <div className={hintClass}>{t("dialogs.openRemote.nameHint")}</div>
        </label>
        <label className={labelClass}>
          {t("dialogs.openRemote.sshHostLabel")}
          <input
            value={form.host}
            onChange={(e) => update({ host: e.target.value })}
            placeholder={t("dialogs.openRemote.sshHostPlaceholder")}
            className={fieldClass}
          />
          <div className={hintClass}>{t("dialogs.openRemote.sshHostHint")}</div>
        </label>
        <label className={labelClass}>
          {t("dialogs.openRemote.sshPortLabel")}
          <input
            value={form.port}
            inputMode="numeric"
            onChange={(e) => update({ port: e.target.value })}
            placeholder={t("dialogs.openRemote.sshPortPlaceholder")}
            className={fieldClass}
          />
          <div className={hintClass}>{t("dialogs.openRemote.sshPortHint")}</div>
        </label>
        <label className={labelClass}>
          {t("dialogs.openRemote.sshKeyLabel")}
          <input
            value={form.identityFile}
            onChange={(e) => update({ identityFile: e.target.value })}
            placeholder={t("dialogs.openRemote.sshKeyPlaceholder")}
            className={cn(fieldClass, "font-mono text-[12.5px]")}
          />
          <div className={hintClass}>{t("dialogs.openRemote.sshKeyHint")}</div>
        </label>
        <EnvVarsEditor
          env={form.env}
          initCommand={form.initCommand}
          onEnvChange={(env) => update({ env })}
          onInitCommandChange={(initCommand) => update({ initCommand })}
        />
        {/* Enter saves from any field. */}
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>

      {isEditingConnected && (
        <div
          role="note"
          className="mt-3 rounded-lg border border-black/10 bg-black/[0.03] px-3 py-2 text-[12px] text-neutral-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-300"
        >
          {t("dialogs.openRemote.connectedEditNote")}
        </div>
      )}

      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          disabled={!!testProblem || test.state === "testing"}
          onClick={() => void runTest()}
          className={cn(
            "h-8 shrink-0 rounded-lg border border-black/10 px-3 text-[12.5px] hover:bg-black/5 disabled:opacity-45 dark:border-white/10 dark:hover:bg-white/5",
            focusRing,
          )}
        >
          {test.state === "testing" ? t("dialogs.openRemote.testing") : t("dialogs.openRemote.testConnection")}
        </button>
        <span role="status" className="min-w-0 text-[12.5px]">
          {test.state === "ok" && (
            <span className="text-emerald-600 dark:text-emerald-400">
              {t("dialogs.openRemote.connectedDetail", { detail: test.detail })}
            </span>
          )}
          {test.state === "failed" && <span className="text-rose-500">{test.message}</span>}
        </span>
      </div>

      {shownProblem && <DialogValidationError>{shownProblem}</DialogValidationError>}
      {error && <DialogValidationError>{error}</DialogValidationError>}
      <DialogFooter>
        <DialogCancelButton onClick={onCancel} />
        <DialogPrimaryButton onClick={() => void save()} disabled={!!problem || saving}>
          {editing ? t("dialogs.common.save") : t("dialogs.openRemote.addTitle")}
        </DialogPrimaryButton>
      </DialogFooter>
    </>
  );
}
