import { useLayoutEffect, useRef, type ComponentProps } from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { cn } from "@/lib/cn";

export type PopoverChangeEventDetails = PopoverPrimitive.Root.ChangeEventDetails;

function mergeClassName<TState>(
  base: string,
  extra: string | ((state: TState) => string | undefined) | undefined,
): string | ((state: TState) => string) {
  if (typeof extra === "function") return (state) => cn(base, extra(state));
  return cn(base, extra);
}

function Popover(props: PopoverPrimitive.Root.Props) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

function PopoverTrigger(props: PopoverPrimitive.Trigger.Props) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

function PopoverContent({
  className,
  positionerClassName,
  align = "start",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 6,
  collisionPadding = 8,
  anchor,
  container,
  keepMounted,
  ...props
}: PopoverPrimitive.Popup.Props &
  Pick<
    PopoverPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "collisionPadding" | "anchor"
  > &
  Pick<PopoverPrimitive.Portal.Props, "container" | "keepMounted"> & {
    positionerClassName?: string;
  }) {
  const defaultContainerRef = useRef<HTMLElement | null>(null);
  if (
    container === undefined &&
    typeof document !== "undefined" &&
    !defaultContainerRef.current?.isConnected
  ) {
    defaultContainerRef.current = document.querySelector<HTMLElement>(".gp-root");
  }
  useLayoutEffect(() => {
    if (container === undefined) {
      defaultContainerRef.current =
        document.querySelector<HTMLElement>(".gp-root") ?? document.body;
    }
  }, [container]);

  const resolvedContainer = container !== undefined ? container : defaultContainerRef;

  return (
    <PopoverPrimitive.Portal container={resolvedContainer} keepMounted={keepMounted}>
      <PopoverPrimitive.Positioner
        data-slot="popover-positioner"
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        anchor={anchor}
        className={cn("isolate z-40 outline-none", positionerClassName)}
      >
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={mergeClassName(
            cn(
              "z-40 w-72 origin-(--transform-origin) rounded-xl border border-[var(--border2)] bg-[var(--bg)] p-3 text-[var(--text)] shadow-[var(--shadow-pop)] outline-none dark:bg-[var(--elev)]",
              "transition-[opacity,transform] duration-150 ease-out data-starting-style:scale-[0.97] data-starting-style:opacity-0 data-ending-style:scale-[0.97] data-ending-style:opacity-0",
            ),
            className,
          )}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}

function PopoverHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="popover-header"
      className={cn("flex flex-col gap-0.5 text-sm", className)}
      {...props}
    />
  );
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  return (
    <PopoverPrimitive.Title
      data-slot="popover-title"
      className={mergeClassName("font-semibold text-[var(--text)]", className)}
      {...props}
    />
  );
}

function PopoverDescription({ className, ...props }: PopoverPrimitive.Description.Props) {
  return (
    <PopoverPrimitive.Description
      data-slot="popover-description"
      className={mergeClassName("text-xs text-[var(--text3)]", className)}
      {...props}
    />
  );
}

function PopoverClose(props: PopoverPrimitive.Close.Props) {
  return <PopoverPrimitive.Close data-slot="popover-close" {...props} />;
}

function PopoverArrow({ className, ...props }: PopoverPrimitive.Arrow.Props) {
  return (
    <PopoverPrimitive.Arrow
      data-slot="popover-arrow"
      className={mergeClassName(
        "data-[side=bottom]:top-[-8px] data-[side=left]:right-[-13px] data-[side=left]:rotate-90 data-[side=right]:left-[-13px] data-[side=right]:-rotate-90 data-[side=top]:bottom-[-8px] data-[side=top]:rotate-180",
        className,
      )}
      {...props}
    />
  );
}

export {
  Popover,
  PopoverArrow,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
};
