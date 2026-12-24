import { useTranslation } from "react-i18next";
import { NavViewMode } from "@/store/ui";
import { FolderTreeIcon, ListIcon } from "@/components/ui/icons";
import { SegmentedControl } from "@/components/ui/SegmentedControl";

/** Compact icon-only Tree / Flat toggle positioned beside the navigator search
 * input. */
export function ViewModeToggle({
  value,
  onChange,
}: {
  value: NavViewMode;
  onChange: (mode: NavViewMode) => void;
}) {
  const { t } = useTranslation("navigation");
  return (
    <SegmentedControl
      variant="icon"
      value={value}
      options={[
        { value: NavViewMode.Tree, label: <FolderTreeIcon className="h-3.5 w-3.5" />, name: t("navigator.viewMode.tree") },
        { value: NavViewMode.Flat, label: <ListIcon className="h-3.5 w-3.5" />, name: t("navigator.viewMode.flat") },
      ]}
      onChange={onChange}
      ariaLabel={t("navigator.viewMode.ariaLabel")}
    />
  );
}
