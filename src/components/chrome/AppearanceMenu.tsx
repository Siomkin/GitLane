// Title-bar appearance picker. A three-way menu over the persisted theme
// preference (Auto / Light / Dark) — the old button was a two-state flip, so
// `system` could only be reached from Settings and was silently lost on click.
// The trigger mirrors the stored *preference*, not the resolved paint mode, so
// "Auto" keeps its own glyph even when the OS happens to be dark.

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { focusRing } from "@/lib/ui";
import { Menu, MenuContent, MenuTrigger, MenuRadioGroup, MenuRadioItem } from "@/components/ui/menu";
import { useUi, type Theme } from "@/store/ui";
import { AutoThemeIcon, MoonIcon, SunIcon } from "@/components/ui/icons";

const OPTIONS: { value: Theme; Icon: typeof SunIcon }[] = [
  { value: "system", Icon: AutoThemeIcon },
  { value: "light", Icon: SunIcon },
  { value: "dark", Icon: MoonIcon },
];

export function AppearanceMenu() {
  const { t } = useTranslation("chrome");
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);

  const current = OPTIONS.find((o) => o.value === theme) ?? OPTIONS[2];
  const currentLabel = t(`appearance.options.${current.value}`);
  const triggerTitle = t("appearance.title", { mode: currentLabel });

  return (
    <Menu>
      <MenuTrigger
        className={cn(
          "grid h-8 w-8 place-items-center rounded-lg text-neutral-500 hover:bg-black/5 dark:text-neutral-400 dark:hover:bg-white/5",
          "data-popup-open:rounded-b-none data-popup-open:bg-neutral-200 data-popup-open:text-[color:var(--accent)] dark:data-popup-open:bg-neutral-800 dark:data-popup-open:text-[color:var(--accent)]",
          focusRing,
        )}
        title={triggerTitle}
        aria-label={triggerTitle}
      >
        <current.Icon className="h-4 w-4" />
      </MenuTrigger>

      {/* Hangs straight off the trigger (no gap, same width) and lists only the
          other two choices — the current one is already showing in the trigger. */}
      <MenuContent
        surface={false}
        align="start"
        sideOffset={0}
        aria-label={t("appearance.menuLabel")}
        className="w-8 rounded-b-lg bg-neutral-200 pb-1 dark:bg-neutral-800"
      >
        <MenuRadioGroup value={theme} onValueChange={(value: Theme) => setTheme(value)}>
          {OPTIONS.filter((o) => o.value !== theme).map(({ value, Icon }) => {
            const label = t(`appearance.options.${value}`);
            return (
              <MenuRadioItem
                key={value}
                value={value}
                label={label}
                title={label}
                aria-label={label}
                className="grid h-[26px] w-8 place-items-center rounded-md text-neutral-500 data-highlighted:bg-black/5 data-highlighted:text-neutral-800 dark:text-neutral-400 dark:data-highlighted:bg-white/5 dark:data-highlighted:text-neutral-100"
              >
                <Icon className="h-4 w-4" />
              </MenuRadioItem>
            );
          })}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
