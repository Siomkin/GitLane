import { useRef, type ReactNode } from "react";
import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { cn } from "@/lib/cn";
import { CloseOnWindowBlur, POPUP_SURFACE, mergeClassName, usePortalContainer } from "./popup";

/** Base UI closes on `pointerdown`, before the rest of the same press is
 * dispatched, so without this the click would activate whatever the menu
 * covered. Only the primary button: a right press must still open the next
 * row's own menu. */
function absorbRestOfPress() {
  const press = new AbortController();
  const absorb = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const options = { capture: true, signal: press.signal };
  window.addEventListener("mousedown", absorb, options);
  window.addEventListener("mouseup", absorb, options);
  window.addEventListener(
    "click",
    (event) => {
      absorb(event);
      press.abort();
    },
    options,
  );
  // A press that ends as a drag has no click; the next input ends it instead.
  window.addEventListener("pointerdown", () => press.abort(), options);
  window.addEventListener("keydown", () => press.abort(), options);
}

function Menu({
  onOpenChange,
  children,
  ...props
}: Omit<MenuPrimitive.Root.Props, "actionsRef" | "children"> & { children?: ReactNode }) {
  const actions = useRef<MenuPrimitive.Root.Actions | null>(null);
  return (
    <MenuPrimitive.Root
      {...props}
      actionsRef={actions}
      onOpenChange={(open, details) => {
        onOpenChange?.(open, details);
        const { event, isCanceled, reason } = details;
        if (
          reason === "outside-press" &&
          !isCanceled &&
          event.type === "pointerdown" &&
          (event as PointerEvent).button === 0
        ) {
          absorbRestOfPress();
        }
      }}
    >
      <CloseOnWindowBlur actions={actions} />
      {children}
    </MenuPrimitive.Root>
  );
}

function MenuTrigger(props: MenuPrimitive.Trigger.Props) {
  return <MenuPrimitive.Trigger data-slot="menu-trigger" {...props} />;
}

/** The panel. `className` supplies width and padding; pass `surface={false}` to
 * also supply the background, border and shadow. */
function MenuContent({
  className,
  surface = true,
  align = "end",
  side = "bottom",
  sideOffset = 6,
  anchor,
  collisionAvoidance,
  sticky,
  ...props
}: MenuPrimitive.Popup.Props &
  Pick<
    MenuPrimitive.Positioner.Props,
    "align" | "side" | "sideOffset" | "anchor" | "collisionAvoidance" | "sticky"
  > & { surface?: boolean }) {
  return (
    // An open menu is always the topmost surface, dialogs included. The layer
    // sits on the portal so it also raises Base UI's click-absorbing backdrop.
    <MenuPrimitive.Portal container={usePortalContainer()} className="relative z-[90]">
      <MenuPrimitive.Positioner
        data-slot="menu-positioner"
        align={align}
        side={side}
        sideOffset={sideOffset}
        collisionPadding={8}
        anchor={anchor}
        collisionAvoidance={collisionAvoidance}
        sticky={sticky}
        className="outline-none"
      >
        <MenuPrimitive.Popup
          data-slot="menu-content"
          className={mergeClassName(
            cn("gp-pop max-h-(--available-height) overflow-y-auto outline-none", surface && POPUP_SURFACE),
            className,
          )}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}

const itemBase = "cursor-default select-none outline-none";

function MenuItem({ className, ...props }: MenuPrimitive.Item.Props) {
  return (
    <MenuPrimitive.Item data-slot="menu-item" className={mergeClassName(itemBase, className)} {...props} />
  );
}

function MenuCheckboxItem({ className, ...props }: MenuPrimitive.CheckboxItem.Props) {
  return (
    <MenuPrimitive.CheckboxItem
      data-slot="menu-checkbox-item"
      className={mergeClassName(itemBase, className)}
      {...props}
    />
  );
}

const MenuRadioGroup = MenuPrimitive.RadioGroup;

function MenuRadioItem({ className, ...props }: MenuPrimitive.RadioItem.Props) {
  return (
    <MenuPrimitive.RadioItem
      data-slot="menu-radio-item"
      closeOnClick
      className={mergeClassName(itemBase, className)}
      {...props}
    />
  );
}

const MenuGroup = MenuPrimitive.Group;
const MenuGroupLabel = MenuPrimitive.GroupLabel;

function MenuSeparator({ className }: { className?: string }) {
  return (
    <MenuPrimitive.Separator
      className={cn("h-px bg-black/5 dark:bg-white/5", className ?? "my-1")}
    />
  );
}

export {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
};
