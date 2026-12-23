import { useTranslation } from "react-i18next";
import { ForgeKind } from "@/lib/api";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useAccounts } from "@/store/accounts";
import { usePulls } from "@/store/pulls";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";

interface ErrorAction {
  key: string;
  label: string;
  onClick: () => void;
}

const ACTION_BUTTON_CLASS = cn(
  "rounded-md border border-black/10 px-2 py-1 text-[11.5px] font-medium text-neutral-600 hover:bg-black/5 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5",
  focusRing,
);

export function PrErrorActions() {
  const { t } = useTranslation("pulls");
  const prErrorKind = usePulls((state) => state.prErrorKind);
  const prErrorCode = usePulls((state) => state.prErrorCode);
  const openAccountsSettings = useUi((state) => state.openAccountsSettings);
  const openRepoSettings = useUi((state) => state.openRepoSettings);
  const forge = useRepo((state) => state.forge);
  const prAccountProvider = useAccounts((state) => state.prAccountRef()?.provider ?? null);
  const prAccountHost = useAccounts((state) => state.prAccountRef()?.host ?? null);
  const prAccountLogin = useAccounts((state) => state.prAccountRef()?.login ?? null);

  const actions: ErrorAction[] = [];
  const openRemotes = () => openRepoSettings("remotes");

  if (
    forge?.kind === ForgeKind.GitHub &&
    prAccountProvider === "native" &&
    prErrorKind === "auth"
  ) {
    if (prErrorCode === "notAuthenticated") {
      actions.push({
        key: "update-github-token",
        label: t("list.updateToken"),
        onClick: () =>
          openAccountsSettings(
            "github",
            "authFailure",
            undefined,
            prAccountHost && prAccountLogin
              ? { host: prAccountHost, username: prAccountLogin }
              : undefined,
          ),
      });
    }
    actions.push({
      key: "switch-account",
      label: t("list.switchAccount"),
      onClick: openRemotes,
    });
  } else if (
    (forge?.kind === ForgeKind.Gitea || forge?.kind === ForgeKind.Forgejo) &&
    prErrorKind === "auth"
  ) {
    const provider = forge.kind;
    actions.push({
      key: "gitea-token",
      label: prAccountProvider === "native" ? t("list.updateToken") : t("list.addToken"),
      onClick: () => {
        const host = prAccountHost ?? forge.host ?? undefined;
        const prefill = host
          ? { host, ...(prAccountLogin ? { username: prAccountLogin } : {}) }
          : undefined;
        openAccountsSettings(provider, "authFailure", undefined, prefill);
      },
    });
    actions.push({
      key: "configure-remote",
      label: t("list.configureRemote"),
      onClick: openRemotes,
    });
  } else if (prErrorCode === "unsupportedForge") {
    actions.push({
      key: "configure-remote",
      label: t("list.configureRemote"),
      onClick: openRemotes,
    });
  }

  if (actions.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {actions.map((action) => (
        <button
          key={action.key}
          type="button"
          onClick={action.onClick}
          className={ACTION_BUTTON_CLASS}
        >
          {action.label}
        </button>
      ))}
    </div>
  );
}
