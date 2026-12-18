// Collapsible card at the top of Settings → AI Agents explaining how to open
// local repositories directly from external AI coding agents (Claude Code,
// Cursor, Codex, OpenCode) or a terminal. Collapsed by default with a 1-click
// "Copy agent prompt" action on the header row.

import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  TerminalPromptIcon,
} from "@/components/ui/icons";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/SegmentedControl";
import { useCopyFeedback } from "@/hooks/useCopyFeedback";
import { CLI_LAUNCHER_STATE, type CliLauncherStatus } from "@/lib/api";
import { cn } from "@/lib/cn";
import { isMac, isTauri, isWindows } from "@/lib/platform";
import { focusRing } from "@/lib/ui";
import { CliLauncherSection } from "@/components/chrome/settings/cli-launcher";
import { useCliLauncher } from "@/store/cliLauncher";
import { useUi } from "@/store/ui";

export type CliPlatform = "macos" | "linux" | "windows";

const PLATFORM_OPTIONS: readonly SegmentedOption<CliPlatform>[] = [
  { value: "macos", label: <span className="text-[11px]">macOS</span> },
  { value: "linux", label: <span className="text-[11px]">Linux</span> },
  { value: "windows", label: <span className="text-[11px]">Windows</span> },
];

export const CLI_OPEN_COMMANDS: Record<
  CliPlatform,
  { example: string; placeholder: string }
> = {
  macos: {
    example: "open -a GitLane /path/to/repo",
    placeholder: "open -a GitLane <path> [...]",
  },
  linux: {
    example: "GitLane /path/to/repo",
    placeholder: "GitLane [--] <path> [...]",
  },
  windows: {
    example: "GitLane.exe C:\\path\\to\\repo",
    placeholder: "GitLane.exe [--] <path> [...]",
  },
};

function defaultPlatform(): CliPlatform {
  if (isMac) return "macos";
  if (isWindows) return "windows";
  return "linux";
}

function resolveCliOpenCommand(
  platform: CliPlatform,
  hostPlatform: CliPlatform,
  launcherStatus: CliLauncherStatus | null,
): { example: string; placeholder: string } {
  if (
    platform === hostPlatform &&
    launcherStatus?.state === CLI_LAUNCHER_STATE.Installed &&
    launcherStatus.onPath
  ) {
    if (!launcherStatus.shadowedBy) {
      const cmd = launcherStatus.command;
      return {
        example:
          platform === "windows"
            ? `${cmd} C:\\path\\to\\repo`
            : `${cmd} /path/to/repo`,
        placeholder: `${cmd} [--] <path> [...]`,
      };
    }
    // On Windows, falling back to bare `GitLane.exe` would still resolve to an
    // earlier `gitlane.exe` on PATH; point at the exact executable path instead.
    if (platform === "windows" && launcherStatus.target) {
      const quotedTarget = `"${launcherStatus.target}"`;
      return {
        example: `${quotedTarget} C:\\path\\to\\repo`,
        placeholder: `${quotedTarget} [--] <path> [...]`,
      };
    }
  }
  return CLI_OPEN_COMMANDS[platform];
}

export function CliAgentOpenCard({
  initialPlatform,
}: {
  /** Override detected host OS (used in tests). */
  initialPlatform?: CliPlatform;
}) {
  const { t } = useTranslation("terminal");
  const bodyId = useId();
  const hostPlatform = initialPlatform ?? defaultPlatform();
  const cliLauncherIntent = useUi((s) => s.cliLauncherIntent);
  const clearCliLauncherIntent = useUi((s) => s.clearCliLauncherIntent);
  const launcherStatus = useCliLauncher((s) => s.status);
  const loadLauncher = useCliLauncher((s) => s.load);
  const [expanded, setExpanded] = useState(() => cliLauncherIntent);

  // Prime launcher status even while collapsed so the 1-click "Copy agent
  // prompt" button uses `gitlane` as soon as the CLI launcher is on PATH.
  useEffect(() => {
    if (!isTauri || launcherStatus !== null) return;
    void loadLauncher();
  }, [launcherStatus, loadLauncher]);

  // One-shot hand-off from the macOS app menu ("Install gitlane Command Line
  // Tool…") opens Settings → AI Agents with this card expanded.
  useEffect(() => {
    if (!cliLauncherIntent) return;
    if (expanded && isTauri) {
      void loadLauncher();
    } else {
      setExpanded(true);
    }
    clearCliLauncherIntent();
  }, [cliLauncherIntent, clearCliLauncherIntent, expanded, loadLauncher]);
  const [platform, setPlatform] = useState<CliPlatform>(() => hostPlatform);
  const promptCopy = useCopyFeedback();
  const commandCopy = useCopyFeedback();

  const { example, placeholder } = resolveCliOpenCommand(
    platform,
    hostPlatform,
    launcherStatus,
  );
  const promptLine = t("cliOpen.agentPromptLine");
  const saveLine = t("cliOpen.agentPromptSaveLine");
  const capabilitiesNote = t("cliOpen.capabilitiesNote");
  const agentSnippet = `${promptLine}\n${placeholder}\n${capabilitiesNote}\n${saveLine}`;

  const handlePlatformChange = (next: CliPlatform) => {
    setPlatform(next);
    promptCopy.reset();
    commandCopy.reset();
  };

  return (
    <section
      aria-label={t("cliOpen.title")}
      className="overflow-hidden rounded-xl border border-black/[0.08] bg-black/[0.02] dark:border-white/[0.08] dark:bg-white/[0.03]"
    >
      <div className="flex items-center gap-3 p-3.5 sm:p-4">
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => setExpanded((open) => !open)}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left",
            focusRing,
          )}
        >
          <span
            aria-hidden="true"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--accent-soft)] text-[color:var(--accent)]"
          >
            <TerminalPromptIcon className="h-[18px] w-[18px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] font-semibold leading-snug text-neutral-900 dark:text-white">
              {t("cliOpen.title")}
            </span>
            <span className="mt-0.5 block text-[12px] leading-snug text-neutral-500 dark:text-neutral-400">
              {t("cliOpen.subtitle")}
            </span>
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void promptCopy.copy(agentSnippet)}
            className={cn(
              "inline-flex h-[30px] items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors",
              promptCopy.copied
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[color:var(--accent)]"
                : "border-black/10 bg-white text-neutral-800 hover:bg-black/[0.04] dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-100 dark:hover:bg-white/[0.08]",
              focusRing,
            )}
          >
            {promptCopy.copied ? (
              <CheckIcon className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <CopyIcon className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{promptCopy.copied ? t("cliOpen.copied") : t("cliOpen.copyAgentPrompt")}</span>
          </button>

          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={bodyId}
            aria-label={t("cliOpen.toggleAria")}
            onClick={() => setExpanded((open) => !open)}
            className={cn(
              "grid h-[30px] w-[30px] place-items-center rounded-lg text-neutral-500 transition-colors hover:bg-black/5 hover:text-neutral-800 dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-neutral-100",
              focusRing,
            )}
          >
            <ChevronDownIcon
              className={cn("h-4 w-4 transition-transform", expanded && "rotate-180")}
            />
          </button>
        </div>
      </div>

      {expanded && (
        <div
          id={bodyId}
          className="flex flex-col gap-3.5 border-t border-black/[0.06] p-4 dark:border-white/[0.07]"
        >
          <CliLauncherSection />

          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold tracking-[0.07em] text-neutral-400 dark:text-neutral-500">
                {t("cliOpen.terminalCommandLabel")}
              </span>
              <SegmentedControl
                value={platform}
                options={PLATFORM_OPTIONS}
                onChange={handlePlatformChange}
                ariaLabel={t("cliOpen.platformAria")}
                className="w-[200px] p-0.5"
              />
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg border border-black/[0.07] bg-white px-3 py-2 dark:border-white/[0.07] dark:bg-[var(--bg)]">
              <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-neutral-900 dark:text-neutral-100">
                {example}
              </code>
              <button
                type="button"
                aria-label={t("cliOpen.copyCommandAria")}
                onClick={() => void commandCopy.copy(example)}
                className={cn(
                  "inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors",
                  commandCopy.copied
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[color:var(--accent)]"
                    : "border-black/10 bg-black/[0.02] text-neutral-700 hover:bg-black/[0.05] dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.08]",
                  focusRing,
                )}
              >
                {commandCopy.copied ? (
                  <CheckIcon className="h-3 w-3 shrink-0" />
                ) : (
                  <CopyIcon className="h-3 w-3 shrink-0" />
                )}
                <span>{commandCopy.copied ? t("cliOpen.copied") : t("cliOpen.copyCommand")}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold tracking-[0.07em] text-neutral-400 dark:text-neutral-500">
                {t("cliOpen.agentInstructionsLabel")}
              </span>
              <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
                {t("cliOpen.agentInstructionsHint")}
              </span>
            </div>

            <div className="rounded-lg border border-black/[0.07] bg-white px-3 py-2.5 text-[12px] leading-relaxed text-neutral-700 dark:border-white/[0.07] dark:bg-[var(--bg)] dark:text-neutral-200">
              <div>{promptLine}</div>
              <code className="my-1 inline-block font-mono text-[11.5px] text-[color:var(--accent)]">
                {placeholder}
              </code>
              <div className="text-neutral-500 dark:text-neutral-400">{saveLine}</div>
            </div>
          </div>

          <p className="text-[11.5px] leading-relaxed text-neutral-400 dark:text-neutral-500">
            {capabilitiesNote}
          </p>
        </div>
      )}
    </section>
  );
}
