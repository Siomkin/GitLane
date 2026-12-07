// The provider's own CLI (glab, az, origin, tea): signed in, not installed, or
// installed but not signed in — each state worded so none reads as a broken
// account.

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { openExternalUrl } from "@/lib/openExternal";
import type { ForgeAuthStatus } from "@/lib/api";
import { prSupportedFor } from "@/components/chrome/settings/accounts-panel/providers";
import { CopyCommand } from "@/components/chrome/settings/accounts-panel/CopyCommand";
import { MethodPanel, mutedTextCls } from "@/components/chrome/settings/accounts-panel/provider-connect/methods";
import { forgeCapabilities } from "./methods";

function CliState({ status }: { status: ForgeAuthStatus }) {
  const { t } = useTranslation("settings");
  const cli = status.cli ?? "";
  if (status.authenticated) {
    return (
      <p className={mutedTextCls}>
        {t("accounts.connect.forgeCli.signedInBefore")}{" "}
        <code className="font-mono text-[12px]">{cli}</code>
        {status.account?.username ? (
          <>
            {" "}
            {t("accounts.connect.forgeCli.signedInAs")}{" "}
            <span className="font-semibold">@{status.account.username}</span>
          </>
        ) : null}
        {t("accounts.connect.forgeCli.signedInAfter")}
      </p>
    );
  }
  if (!status.available) {
    return (
      <div>
        <p className={mutedTextCls}>
          {t("accounts.connect.forgeCli.notInstalledBefore")}{" "}
          <code className="font-mono text-[12px]">{cli}</code>{" "}
          {t("accounts.connect.forgeCli.notInstalledAfter")}
        </p>
        <button
          type="button"
          onClick={() => openExternalUrl(status.docsUrl)}
          className={cn(
            "mt-2.5 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 text-[12.5px] font-semibold text-white transition hover:brightness-110",
            focusRing,
          )}
        >
          {t("accounts.connect.forgeCli.installButton", { cli })}
        </button>
      </div>
    );
  }
  return (
    <div>
      <p className={mutedTextCls}>{t("accounts.connect.forgeCli.runLoginHint")}</p>
      <div className="mt-2.5">
        <CopyCommand command={status.loginCommand} />
      </div>
    </div>
  );
}

export function CliMethod({ status, recommended }: { status: ForgeAuthStatus; recommended: boolean }) {
  const { t } = useTranslation("settings");
  const cli = status.cli ?? "";
  const prSupported = prSupportedFor(status.provider);
  return (
    <MethodPanel
      capabilities={forgeCapabilities(status, "cli")}
      title={status.authMethod}
      badge={recommended ? { label: t("accounts.connect.recommended"), accent: true } : undefined}
      intro={
        <>
          {t("accounts.connect.forgeCli.introBefore")}{" "}
          <code className="font-mono">{cli}</code>{" "}
          {t("accounts.connect.forgeCli.introAfterCli")}{" "}
          {cli === "glab"
            ? t(
                prSupported ? "accounts.connect.forgeCli.introGlabPr" : "accounts.connect.forgeCli.introGlabNoPr",
                { forge: status.forge },
              )
            : t(
                prSupported ? "accounts.connect.forgeCli.introOtherPr" : "accounts.connect.forgeCli.introOtherNoPr",
                { forge: status.forge },
              )}
        </>
      }
    >
      <CliState status={status} />
    </MethodPanel>
  );
}
