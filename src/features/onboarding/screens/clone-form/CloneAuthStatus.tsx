// The one-line auth status under a valid clone URL: how this clone will
// authenticate (from the same resolved plan startClone uses), with a quiet
// affordance to open the manual credential inputs. SSH URLs get key-setup
// link-outs instead — there is nothing to type for SSH.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { openExternalUrl } from "@/lib/openExternal";
import { sshKeyHelp } from "@/lib/remotes/forgeHelp";
import { cloneProviderFor } from "@/features/onboarding/flows/cloneAuth";
import type { OnboardingApi } from "@/features/onboarding/flows/useOnboarding";
import { CloneAuthOptions } from "./CloneAuthOptions";

const linkCls =
  "font-semibold text-[color:var(--accent)] hover:underline";

export const CloneAuthStatus = ({ ob }: { ob: OnboardingApi }) => {
  const { t } = useTranslation("onboarding");
  const [open, setOpen] = useState(false);
  const plan = ob.cloneForm.authPlan;

  if (plan.method === "ssh") {
    const help = sshKeyHelp(cloneProviderFor(ob.cloneForm.remoteInfo), ob.cloneForm.remoteInfo.host ?? "");
    return (
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-neutral-500 dark:text-neutral-400">
        <span>{ob.cloneForm.authStatus}</span>
        {help.addUrl && (
          <button type="button" onClick={() => openExternalUrl(help.addUrl!)} className={linkCls}>
            {t("cloneAuth.addSshKey")}
          </button>
        )}
        {help.docsUrl && (
          <button type="button" onClick={() => openExternalUrl(help.docsUrl!)} className={linkCls}>
            {t("cloneAuth.sshSetupDocs")}
          </button>
        )}
      </div>
    );
  }

  // A default plan with nothing resolved is the "public repo or set up later"
  // case — the affordance invites credentials; anything else offers to change.
  const nothingResolved = plan.method === "system" && !plan.login;
  return (
    <div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-neutral-500 dark:text-neutral-400">
        <span>{ob.cloneForm.authStatus}</span>
        <button type="button" onClick={() => setOpen((v) => !v)} className={linkCls}>
          {open
            ? t("cloneAuth.hideCredentials")
            : nothingResolved
              ? t("cloneAuth.addCredentials")
              : t("cloneAuth.changeCredentials")}
        </button>
      </div>
      {open && <CloneAuthOptions ob={ob} />}
    </div>
  );
};
