import { useTranslation } from "react-i18next";

/** Compact accent pill indicating an active live SSH session on a host. */
export function ConnectedBadge() {
  const { t } = useTranslation("graph");
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--accent)]">
      <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--accent)]" aria-hidden />
      {t("dialogs.openRemote.connected")}
    </span>
  );
}

/** Monospace metadata pills (`3 env vars`, `init command`) rendered on a
 * dedicated sub-row beneath a saved SSH connection's origin/key subtitle. */
export function EnvInitBadges({ badges }: { badges: readonly string[] }) {
  if (badges.length === 0) return null;
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {badges.map((badge) => (
        <span
          key={badge}
          className="rounded border border-black/10 bg-black/[0.03] px-1.5 py-0.5 font-mono text-[11px] text-neutral-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-400"
        >
          {badge}
        </span>
      ))}
    </span>
  );
}
