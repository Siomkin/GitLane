import { useTranslation } from "react-i18next";
import { PlusIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { useUi } from "@/store/ui";

/** Opens Repository settings on the Add remote form. Sits on the Remotes section
 * header (`All` view) and atop the dedicated `Remotes` category tab. */
export function AddRemoteButton({ showLabel = false }: { showLabel?: boolean }) {
  const { t } = useTranslation("navigation");
  const openRepoSettings = useUi((s) => s.openRepoSettings);
  const label = t("navigator.addRemote");

  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={() => openRepoSettings("remotes", { kind: "add" })}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded px-1 py-0.5 text-[10px] font-medium text-neutral-400 transition-colors hover:bg-black/5 hover:text-neutral-600 dark:hover:bg-white/5 dark:hover:text-neutral-200",
        focusRing,
      )}
    >
      <PlusIcon className="h-3 w-3" strokeWidth="2" />
      {showLabel && <span>{label}</span>}
    </button>
  );
}
