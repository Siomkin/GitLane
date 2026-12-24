import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { WarningIcon } from "@/components/ui/icons";
import { convertRemoteUrlProtocol, detectRemoteProtocol, RemoteProtocol } from "@/lib/remotes/remoteUrlProtocol";

const OPTIONS = [
  { value: RemoteProtocol.Https, label: "HTTPS" },
  { value: RemoteProtocol.Ssh, label: "SSH" },
] as const;

/** Lays an HTTPS / SSH selector beside the URL field (`children`). Selecting a
 * protocol rewrites the field at once; the text stays editable. */
export const RemoteProtocolSwitch = ({
  url,
  onChange,
  webRoot,
  forgeOverride,
  children,
}: {
  url: string;
  onChange: (url: string) => void;
  /** Web root of the URL being edited, never of the saved remote. */
  webRoot: string | null;
  forgeOverride?: string;
  children: ReactNode;
}) => {
  const { t } = useTranslation("settings");
  // A conversion can drop a port or username, so toggling back must restore the
  // previous text instead of converting again. Any edit makes `after` stale.
  const [last, setLast] = useState<{ before: string; after: string; port: string | null } | null>(null);
  const applied = last?.after === url ? last : null;
  const protocol = detectRemoteProtocol(url, { forgeOverride });

  const select = (target: RemoteProtocol) => {
    if (target === protocol) return;
    if (applied) {
      setLast(null);
      onChange(applied.before);
      return;
    }
    const converted = convertRemoteUrlProtocol(url, target, { webRoot, forgeOverride });
    if (!converted) return;
    setLast({ before: url, after: converted.url, port: converted.carriedPort });
    onChange(converted.url);
  };

  return (
    <div>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">{children}</div>
        <SegmentedControl
          value={protocol}
          options={OPTIONS}
          onChange={select}
          disabled={protocol === null}
          ariaLabel={t("repoSettings.remotes.protocolAria")}
          className="w-[132px] shrink-0"
        />
      </div>
      {applied?.port && (
        <p role="status" className="mt-2 flex items-start gap-1.5 text-[12.5px] text-amber-600 dark:text-amber-400">
          <WarningIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {t("repoSettings.remotes.checkSshPort", { port: applied.port })}
        </p>
      )}
    </div>
  );
};
