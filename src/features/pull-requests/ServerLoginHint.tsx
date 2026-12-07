import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { serverLoginFixCommand, useServerLogin, useServerName } from "@/hooks/useServerLogin";
import { usePulls } from "@/store/pulls";
import { useRemoteSessions } from "@/store/remoteSessions";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";

const TOOL_NAME = { gh: "GitHub CLI (gh)", glab: "GitLab CLI (glab)" } as const;
const FORGE_NAME = { gh: "GitHub", glab: "GitLab" } as const;

const buttonClass = cn(
  "rounded-md border border-black/10 px-2 py-1 text-[11.5px] font-medium text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
  focusRing,
);

/** For a repository opened over SSH whose server can't serve pull requests:
 * what to fix on that server, with its terminal one click away
 * (remote/ssh-repos: "The server's forge login is shown with how to fix it").
 * GitLane never runs the sign-in or asks for a secret. Renders nothing when
 * the server is ready, or for a local repository. */
export function ServerLoginHint() {
  const { t } = useTranslation("pulls");
  const login = useServerLogin();
  const path = useRepo((s) => s.summary?.path ?? "");
  const expandTerminal = useUi((s) => s.expandTerminal);
  const server = useServerName(path);
  if (!login?.provider || !login.host || !server) return null;
  const tool = TOOL_NAME[login.provider];
  const forge = FORGE_NAME[login.provider];
  const command = serverLoginFixCommand(login);
  let message: string;
  if (!login.installed) {
    message = login.requiredVersion
      ? t("serverLogin.notInstalledWithVersion", {
          tool,
          server,
          forge,
          version: login.requiredVersion,
        })
      : t("serverLogin.notInstalled", { tool, server, forge });
  } else if (!login.supported) {
    message = login.requiredVersion
      ? t("serverLogin.tooOldWithVersion", {
          tool,
          server,
          version: login.requiredVersion,
        })
      : t("serverLogin.tooOld", { tool, server });
  } else if (command) {
    message = t("serverLogin.notSignedIn", { server, forge, host: login.host });
  } else {
    return null;
  }
  const retry = async () => {
    await useRemoteSessions.getState().loadServerLogin(path, true);
    await usePulls.getState().loadPullRequests(true);
  };
  return (
    <div role="note" className="mx-2 my-2 space-y-2 rounded-lg border border-black/10 p-3 text-[11.5px] leading-relaxed text-neutral-500 dark:border-white/10 dark:text-neutral-400">
      <p>{message}</p>
      {command && (
        <code className="block select-all rounded bg-black/5 px-2 py-1 font-mono text-[11px] text-neutral-700 dark:bg-white/5 dark:text-neutral-200">
          {command}
        </code>
      )}
      <div className="flex gap-1.5">
        <button type="button" className={buttonClass} onClick={expandTerminal}>
          {t("serverLogin.openTerminal")}
        </button>
        <button type="button" className={buttonClass} onClick={() => void retry()}>
          {t("actions.retry")}
        </button>
      </div>
    </div>
  );
}
