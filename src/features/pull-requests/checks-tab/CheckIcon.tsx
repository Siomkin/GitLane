import { cn } from "@/lib/cn";
import type { PrCheckTone } from "./prChecks";

export const checkToneClass: Record<PrCheckTone, string> = {
  pass: "text-emerald-500",
  fail: "text-rose-500",
  pending: "text-amber-500",
  skipped: "text-neutral-400",
  none: "text-neutral-400",
};

/** Fades a running check in and out, so it does not look finished. */
export const checkMotionClass = (tone: PrCheckTone) =>
  tone === "pending" && "animate-pulse motion-reduce:animate-none";

export const CheckIcon = ({
  tone,
  className,
  strokeWidth = "2",
}: {
  tone: PrCheckTone;
  className?: string;
  strokeWidth?: string;
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    className={cn(className ?? "h-4 w-4", checkMotionClass(tone))}
  >
    {tone === "pass" ? (
      <path d="M20 6 9 17l-5-5" />
    ) : tone === "fail" ? (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v4M12 16h.01" />
      </>
    ) : tone === "pending" ? (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ) : (
      <>
        <circle cx="12" cy="12" r="9" strokeDasharray="3 3" />
        <path d="M9 12h6" />
      </>
    )}
  </svg>
);
