import { z } from "zod";
import { invoke } from "@/lib/api/invoke";
import { assertEqual } from "@/lib/api/schemas/assertEqual";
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
export interface CliLauncherStatus {
  state: CliLauncherState;
  command: string;
  /** The launcher on disk starts this GitLane, even if an update is offered. */
  usable: boolean;
  path: string;
  target: string;
  onPath: boolean;
  pathHint?: string;
  shadowedBy?: string;
}

export const cliLauncherStatusSchema = z.object({
  state: z.enum(["installed", "notInstalled", "needsUpdate", "conflict"]),
  command: z.string(),
  usable: z.boolean(),
  path: z.string(),
  target: z.string(),
  onPath: z.boolean(),
  pathHint: z.string().optional(),
  shadowedBy: z.string().optional(),
});

assertEqual<z.infer<typeof cliLauncherStatusSchema>, CliLauncherStatus>(true);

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
