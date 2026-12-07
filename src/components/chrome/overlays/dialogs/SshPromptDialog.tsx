import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { REMOTE_LOCATOR_PREFIX } from "@/lib/paths";
import { focusRing } from "@/lib/ui";
import { useRemoteSessions } from "@/store/remoteSessions";
import type { SshPromptEvent } from "@/lib/api";
import {
  DIALOG_LAYER,
  DialogCancelButton,
  DialogFooter,
  DialogPrimaryButton,
  DialogTitle,
  ModalFrame,
} from "@/components/chrome/overlays/dialogs/frame";

/** The `SHA256:…` fingerprint in ssh's unknown-host question, if present. */
export function fingerprintOf(prompt: string): string | null {
  // OpenSSH 10 writes "fingerprint is: SHA256:…", older ones "is SHA256:….".
  return prompt.match(/fingerprint is:?\s+(\S+?)\.?\s*$/m)?.[1] ?? null;
}

/** A question `ssh` asked while connecting to a remote repository's host
 * (remote-ssh-repos D4): trust a new host key, or a password / passphrase /
 * one-time code. Shown above everything, including the restoring workspace.
 * The typed answer lives only in this component until it is sent. */
export function SshPromptDialog() {
  const prompt = useRemoteSessions((s) => s.prompts[0]);
  if (!prompt) return null;
  // Keyed by id so the next question starts with an empty field.
  return <PromptPanel key={prompt.id} prompt={prompt} />;
}

function PromptPanel({ prompt }: { prompt: SshPromptEvent }) {
  const { t } = useTranslation("graph");
  const answerPrompt = useRemoteSessions((s) => s.answerPrompt);
  const [answer, setAnswer] = useState("");
  const host = prompt.origin.slice(REMOTE_LOCATOR_PREFIX.length);
  const cancel = () => void answerPrompt(prompt.id, null);

  if (prompt.kind === "hostKey") {
    const fingerprint = fingerprintOf(prompt.prompt);
    const trustTitle = t("dialogs.sshPrompt.trustTitle", { host });
    return (
      <ModalFrame z={DIALOG_LAYER.Top} label={trustTitle} backdropDismiss={false} onDismiss={cancel}>
        <DialogTitle>{trustTitle}</DialogTitle>
        <div className="mt-2 text-[13px] leading-relaxed text-neutral-500 dark:text-neutral-400">
          {t("dialogs.sshPrompt.trustMessage", { host })}
        </div>
        {fingerprint && (
          <div className="mt-3 break-all rounded-lg bg-black/[0.04] px-3 py-2 font-mono text-[12px] text-neutral-700 dark:bg-white/[0.06] dark:text-neutral-200">
            {fingerprint}
          </div>
        )}
        <details className="mt-2 text-[12px] text-neutral-400">
          <summary className={cn("cursor-pointer select-none", focusRing)}>{t("dialogs.sshPrompt.whatSshSaid")}</summary>
          <pre className="mt-1 whitespace-pre-wrap font-mono text-[11.5px]">{prompt.prompt.trim()}</pre>
        </details>
        <DialogFooter>
          <DialogCancelButton onClick={cancel} />
          <DialogPrimaryButton autoFocus onClick={() => void answerPrompt(prompt.id, "yes")}>
            {t("dialogs.sshPrompt.trustAndConnect")}
          </DialogPrimaryButton>
        </DialogFooter>
      </ModalFrame>
    );
  }

  const submit = () => void answerPrompt(prompt.id, answer);
  const signInTitle = t("dialogs.sshPrompt.signInTitle", { host });
  return (
    <ModalFrame z={DIALOG_LAYER.Top} label={signInTitle} backdropDismiss={false} onDismiss={cancel}>
      <DialogTitle>{signInTitle}</DialogTitle>
      <form
        className="mt-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="text-[12.5px] text-neutral-500 dark:text-neutral-400">
          {prompt.prompt.trim()}
          <input
            type="password"
            autoFocus
            autoComplete="off"
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            className={cn(
              "mt-1 h-9 w-full rounded-lg border border-black/10 bg-transparent px-3 text-[13.5px] text-neutral-800 outline-none focus:border-[color:var(--accent)] dark:border-white/10 dark:text-neutral-100",
              focusRing,
            )}
          />
        </label>
        <div className="mt-2 text-[12px] text-neutral-400">
          {t("dialogs.sshPrompt.notSavedHint")}
        </div>
      </form>
      <DialogFooter>
        <DialogCancelButton onClick={cancel} />
        <DialogPrimaryButton onClick={submit}>{t("dialogs.common.continue")}</DialogPrimaryButton>
      </DialogFooter>
    </ModalFrame>
  );
}
