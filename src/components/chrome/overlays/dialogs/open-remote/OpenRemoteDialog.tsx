import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { i18n } from "@/lib/i18n";
import { REMOTE_LOCATOR_PREFIX } from "@/lib/paths";
import { connectionOrigin, remoteSessionOf, useRemoteSessions, type RemoteSession } from "@/store/remoteSessions";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import {
  DIALOG_LAYER,
  DialogCancelButton,
  DialogFooter,
  DialogPrimaryButton,
  DialogTitle,
  DialogValidationError,
  ModalFrame,
} from "@/components/chrome/overlays/dialogs/frame";
import { ConnectionForm } from "./ConnectionForm";
import { FolderBrowser } from "./FolderBrowser";
import { HostPicker } from "./HostPicker";

function progressText(host: string, session: RemoteSession | undefined): string {
  if (session?.state === "installing" && session.progress) {
    return session.progress.stage === "downloading"
      ? i18n.t("graph:dialogs.openRemote.downloadingProgress", { host, percent: session.progress.percent })
      : i18n.t("graph:dialogs.openRemote.uploadingProgress", { host, percent: session.progress.percent });
  }
  return i18n.t("graph:dialogs.openRemote.connectingProgress", { host });
}

type Step =
  | { kind: "pick" }
  | { kind: "add" }
  | { kind: "connecting"; origin: string }
  | { kind: "browse"; origin: string; dir: string };

/** "Open remote repository…" (remote-ssh-repos): pick a saved connection, an
 * SSH config host, or add a connection; connecting surfaces sign-in
 * questions, the helper install and errors before any tab exists; then browse
 * the server's folders and pick a repository. */
export function OpenRemoteDialog() {
  const { t } = useTranslation("graph");
  const request = useUi((s) => s.openRemote);
  const close = useUi((s) => s.closeOpenRemote);
  const sshHosts = useRemoteSessions((s) => s.sshHosts);
  const connections = useRemoteSessions((s) => s.connections);
  const loadSshHosts = useRemoteSessions((s) => s.loadSshHosts);
  const loadConnections = useRemoteSessions((s) => s.loadConnections);
  const connect = useRemoteSessions((s) => s.connect);
  const releaseUnused = useRemoteSessions((s) => s.releaseUnused);
  const [step, setStep] = useState<Step>({ kind: "pick" });
  const [error, setError] = useState<string | null>(null);
  const connectingOrigin = step.kind === "connecting" ? step.origin : "";
  const session = useRemoteSessions(remoteSessionOf(connectingOrigin));

  useEffect(() => {
    if (!request) return;
    setStep({ kind: "pick" });
    setError(null);
    void loadSshHosts();
    void loadConnections();
  }, [request, loadSshHosts, loadConnections]);

  if (!request) return null;

  const nameOf = (origin: string) =>
    connections.find((c) => connectionOrigin(c) === origin)?.name ?? origin.slice(REMOTE_LOCATOR_PREFIX.length);

  const pick = async (origin: string) => {
    setError(null);
    setStep({ kind: "connecting", origin });
    try {
      const reached = await connect(`${origin}/`);
      // Closed while connecting: nothing will use this session.
      if (useUi.getState().openRemote !== request) {
        void releaseUnused(origin, useRepo.getState().openPaths);
        return;
      }
      setStep({ kind: "browse", origin, dir: reached.home ?? "/" });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStep({ kind: "pick" });
    }
  };

  // Leaving without opening must not strand the session the dialog started.
  const dismiss = () => {
    if (step.kind === "browse") void releaseUnused(step.origin, useRepo.getState().openPaths);
    close();
  };

  const open = (origin: string, path: string) => {
    const onOpen = request.onOpen;
    close();
    onOpen(`${origin}${path}`);
  };

  const title = step.kind === "add" ? t("dialogs.openRemote.addTitle") : t("dialogs.openRemote.openTitle");
  return (
    <ModalFrame
      z={DIALOG_LAYER.Top}
      label={title}
      panelClassName="flex w-[520px] max-h-[85vh] flex-col overflow-hidden"
      busy={step.kind === "connecting"}
      backdropDismiss={step.kind !== "add"}
      onDismiss={dismiss}
    >
      <div className="flex-none">
        <DialogTitle>
          {title}
          {step.kind !== "add" && (
            <span className="ml-2 rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 align-middle text-[10.5px] font-semibold uppercase tracking-wide text-[color:var(--accent)]">
              {t("dialogs.openRemote.betaBadge")}
            </span>
          )}
        </DialogTitle>
        <div className="mt-1 text-[12.5px] leading-relaxed text-neutral-400">
          {step.kind === "browse"
            ? t("dialogs.openRemote.browseDescription", { host: nameOf(step.origin) })
            : step.kind === "add"
              ? t("dialogs.openRemote.addDescription")
              : t("dialogs.openRemote.pickDescription")}
        </div>
      </div>

      {step.kind === "add" && (
        <ConnectionForm
          editing={null}
          scrollable
          onSaved={(c) => void pick(connectionOrigin(c))}
          onCancel={() => setStep({ kind: "pick" })}
        />
      )}
      {(step.kind === "pick" || step.kind === "connecting") && (
        <HostPicker
          connections={connections}
          sshHosts={sshHosts}
          busy={step.kind === "connecting"}
          onPick={(origin) => void pick(origin)}
          onAdd={() => setStep({ kind: "add" })}
        />
      )}
      {step.kind === "browse" && (
        <FolderBrowser
          origin={step.origin}
          dir={step.dir}
          onNavigate={(dir) => setStep({ ...step, dir })}
          onOpen={(path) => open(step.origin, path)}
        />
      )}

      {error && <DialogValidationError>{error}</DialogValidationError>}
      {step.kind === "connecting" && (
        <div role="status" className="mt-3 text-[12.5px] text-neutral-500 dark:text-neutral-400">
          {progressText(nameOf(step.origin), session)}
        </div>
      )}
      {step.kind !== "add" && (
        <DialogFooter>
          {step.kind === "browse" ? (
            <>
              <DialogCancelButton
                onClick={() => {
                  void releaseUnused(step.origin, useRepo.getState().openPaths);
                  setStep({ kind: "pick" });
                }}
              >
                {t("dialogs.openRemote.changeHost")}
              </DialogCancelButton>
              <DialogPrimaryButton onClick={() => open(step.origin, step.dir)}>
                {t("dialogs.openRemote.openThisFolder")}
              </DialogPrimaryButton>
            </>
          ) : (
            <DialogCancelButton onClick={dismiss} />
          )}
        </DialogFooter>
      )}
    </ModalFrame>
  );
}
