import { z } from "zod";
import { invoke } from "@/lib/api/invoke";
import { parse } from "@/lib/api/validate";

export const CLI_LAUNCHER_STATE = {
  Installed: "installed",
  NotInstalled: "notInstalled",
  NeedsUpdate: "needsUpdate",
  Conflict: "conflict",
} as const;

export type CliLauncherState = (typeof CLI_LAUNCHER_STATE)[keyof typeof CLI_LAUNCHER_STATE];

/** Live status of the `gitlane` command-line launcher on `PATH` (Rust
 *  `cli_launcher::CliLauncherStatus`). */
export type CliLauncherStatus = z.infer<typeof cliLauncherStatusSchema>;

export const cliLauncherStatusSchema = z.object({
  state: z.enum(Object.values(CLI_LAUNCHER_STATE)),
  command: z.string(),
  /** The launcher on disk starts this GitLane, even if an update is offered. */
  usable: z.boolean(),
  path: z.string(),
  target: z.string(),
  onPath: z.boolean(),
  pathHint: z.string().optional(),
  shadowedBy: z.string().optional(),
});

export const cliLauncherApi = {
  /** Inspect the current `gitlane` CLI launcher status without touching disk. */
  cliLauncherStatus: async (): Promise<CliLauncherStatus> =>
    parse(
      cliLauncherStatusSchema,
      await invoke("cli_launcher_status"),
      "cli_launcher_status",
    ),

  /** Install or update the GitLane-owned `gitlane` CLI launcher. */
  cliLauncherInstall: async (): Promise<CliLauncherStatus> =>
    parse(
      cliLauncherStatusSchema,
      await invoke("cli_launcher_install"),
      "cli_launcher_install",
    ),

  /** Remove the GitLane-owned `gitlane` CLI launcher. */
  cliLauncherUninstall: async (): Promise<CliLauncherStatus> =>
    parse(
      cliLauncherStatusSchema,
      await invoke("cli_launcher_uninstall"),
      "cli_launcher_uninstall",
    ),
};
