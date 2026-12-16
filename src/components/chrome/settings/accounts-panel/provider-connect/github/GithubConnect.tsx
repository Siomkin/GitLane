// Connect GitHub, one method at a time: a switch over GitHub CLI, Access token
// and SSH key, and the chosen method's panel alone. GitHub CLI opens first
// because it also powers pull requests; opened from "Fix authentication…" the
// Access token method does, with no terminal instructions, and a refused
// permission highlights Contents: Read and write. The choice is local state:
// which method fits depends on why the screen opened.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountsConnectPrefill, AccountsConnectReason } from "@/store/ui";
import { MethodSwitch } from "@/components/chrome/settings/accounts-panel/provider-connect/methods";
import { CliMethod } from "./CliMethod";
import { githubMethods, initialMethod } from "./methods";
import { SshMethod } from "./SshMethod";
import { TokenMethod } from "./TokenMethod";

export function GithubConnect({
  refresh,
  reason = null,
  prefill = null,
}: {
  refresh: React.ReactNode;
  /** Why the screen opened (a "Fix authentication…" toast), if it did. */
  reason?: AccountsConnectReason | null;
  /** Host + username prefill when replacing an existing keychain token. */
  prefill?: AccountsConnectPrefill | null;
}) {
  useTranslation("settings");
  const forceToken = Boolean(prefill && prefill.replaceToken !== false);
  const [method, setMethod] = useState(() => (forceToken ? "token" : initialMethod(reason)));
  const fromFailure = reason !== null || forceToken;
  return (
    <div className="flex flex-col gap-4">
      <MethodSwitch value={method} options={githubMethods()} onChange={setMethod} />
      {method === "cli" && <CliMethod refresh={refresh} showTerminal={!fromFailure} />}
      {method === "token" && (
        <TokenMethod autoFocus={fromFailure} highlightContents={reason === "permission"} prefill={prefill} />
      )}
      {method === "ssh" && <SshMethod />}
    </div>
  );
}
