// One adapter's live status, in a chip: unknown until checked, then the
// adapter's own name + version, or the reason it could not answer.
//
// A successful probe proves three things at once — the adapter is installed,
// it launches, and the CLI behind it is signed in — which is why there is one
// indicator rather than three.

import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import type { AcpStatus } from "@/store/acpAgents";
import type { AcpReadiness } from "./acpFields";

export function AcpStatusPill({
  status,
  /** PATH readiness, known without launching anything. Used only while the
   *  adapter has not been launched: "Ready" means the CLI is there, which is a
   *  weaker claim than a successful probe but a free one. An `npx`-style
   *  launcher is `unproven` — it resolves everywhere, so it earns no colour. */
  readiness,
  /** Dot-only for dense rows — the label moves into the hover title so the
   *  agent name / command aren't repeated beside them. */
  compact = false,
}: {
  status: AcpStatus;
  readiness?: AcpReadiness;
  compact?: boolean;
}) {
  const { t } = useTranslation("terminal");
  const { label, title, tone, dot } = statusPresentation(status, readiness, t);

  if (compact) {
    return (
      <span
        role="img"
        aria-label={label}
        title={title}
        className="grid h-7 w-5 shrink-0 place-items-center"
      >
        <span className={cn("h-2 w-2 rounded-full", dot)} />
      </span>
    );
  }

  return (
    <span
      title={title !== label ? title : undefined}
      className={cn(
        "inline-flex h-7 max-w-[240px] shrink-0 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium",
        tone,
      )}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dot)} />
      <span className="truncate">{label}</span>
    </span>
  );
}

function statusPresentation(
  status: AcpStatus,
  readiness: AcpReadiness | undefined,
  t: TFunction<"terminal">,
): { label: string; title: string; tone: string; dot: string } {
  if (status.state === "unknown" && readiness !== undefined) {
    if (readiness === "ready") {
      return {
        label: t("acp.status.ready"),
        title: t("acp.status.readyTitle"),
        tone: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
        dot: "bg-emerald-500",
      };
    }
    if (readiness === "unproven") {
      // Green here was a lie: it meant `npx` exists, which it does on every
      // machine with Node, whether or not this adapter has ever run.
      return {
        label: t("acp.status.notChecked"),
        title: t("acp.status.unprovenTitle"),
        tone: "bg-black/[0.04] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-400",
        dot: "bg-neutral-300 dark:bg-neutral-600",
      };
    }
    return {
      label: t("acp.status.needsCli"),
      title: t("acp.status.needsCliTitle"),
      tone: "bg-black/[0.04] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-400",
      dot: "bg-neutral-300 dark:bg-neutral-600",
    };
  }

  if (status.state === "ok") {
    const label =
      [status.probe.agentName, status.probe.agentVersion].filter(Boolean).join(" ") ||
      t("acp.status.connected");
    return {
      label,
      title: label,
      tone: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      dot: "bg-emerald-500",
    };
  }

  if (status.state === "failed") {
    const fallback = t("acp.status.unavailable");
    return {
      label: fallback,
      title: status.error || fallback,
      tone: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
      dot: "bg-rose-500",
    };
  }

  if (status.state === "checking") {
    const connecting = t("acp.status.connecting");
    return {
      label: connecting,
      title: connecting,
      tone: "bg-[var(--accent-soft)] text-[color:var(--accent)]",
      dot: "animate-pulse bg-[color:var(--accent)]",
    };
  }

  return {
    label: t("acp.status.notCheckedLower"),
    title: t("acp.status.notCheckedYet"),
    tone: "bg-black/[0.04] text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-400",
    dot: "bg-neutral-300 dark:bg-neutral-600",
  };
}
