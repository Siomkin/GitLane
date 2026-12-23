// Repositories on another machine over SSH (remote-ssh-repos). Mirrors
// `commands/remote.rs`. `remote_invoke` has no wrapper here: `invoke()` routes
// every call whose path argument is an `ssh://` locator through it.

import { sshPromptEventSchema } from "@/lib/api/events";
import { invoke } from "@/lib/api/invoke";
import { parse } from "@/lib/api/validate";
import { z } from "zod";

/** What connecting to a host learned (Rust `RemoteHost`). */
export type RemoteHost = z.infer<typeof remoteHostSchema>;

/** A single environment variable exported before `gitlane-agent` starts (Rust `SshEnvVar`). */
export type SshEnvVar = z.infer<typeof sshEnvVarSchema>;

export const sshEnvVarSchema = z.object({
  key: z.string(),
  value: z.string(),
});

/** A saved SSH connection (Rust `SshConnection`): one per
 * `ssh://[user@]host[:port]` origin. `identityFile` is a path, never a key. */
export type SshConnection = z.infer<typeof sshConnectionSchema>;

export const sshConnectionSchema = z.object({
  name: z.string(),
  /** An address, IP or `~/.ssh/config` alias. */
  host: z.string(),
  user: z.string().nullable(),
  port: z.number().nullable(),
  identityFile: z.string().nullable(),
  /** Environment variables exported for `gitlane-agent` (not the remote terminal). */
  env: z.array(sshEnvVarSchema).default([]),
  /** Optional POSIX `sh` command run before `gitlane-agent` starts. */
  initCommand: z.string().nullable().default(null),
});

export const remoteHostSchema = z.object({
  /** `ssh://[user@]host[:port]`. */
  origin: z.string(),
  /** The connecting user's home directory on the host. */
  home: z.string().nullable(),
  /** The host's `git --version`. */
  git: z.string().nullable(),
});

export const remoteApi = {
  /** Connect to `locator`'s host now, installing GitLane's agent there first
   * if needed (progress arrives as `remote-session-changed`). */
  remoteConnect: async (locator: string) =>
    parse(remoteHostSchema, await invoke("remote_connect", { locator }), "remote_connect"),

  /** Test a connection as the form has it—key file, environment variables and
   * init command included—on a fresh connection that is closed straight after.
   * A live session to the host is neither reused nor disturbed. */
  testSshConnection: async (
    locator: string,
    identityFile: string | null,
    env: SshEnvVar[],
    initCommand: string | null,
  ) =>
    parse(
      remoteHostSchema,
      await invoke("test_ssh_connection", { locator, identityFile, env, initCommand }),
      "test_ssh_connection",
    ),

  /** `ssh` questions still waiting on the user, oldest first. */
  listSshPrompts: async () =>
    parse(z.array(sshPromptEventSchema), await invoke("list_ssh_prompts"), "list_ssh_prompts"),

  /** The saved SSH connections, sorted by name. */
  listSshConnections: async () =>
    parse(z.array(sshConnectionSchema), await invoke("list_ssh_connections"), "list_ssh_connections"),

  /** Save `connection` (replacing `previousOrigin`'s when editing); the saved list. */
  saveSshConnection: async (previousOrigin: string | null, connection: SshConnection) =>
    parse(
      z.array(sshConnectionSchema),
      await invoke("save_ssh_connection", { previousOrigin, connection }),
      "save_ssh_connection",
    ),

  /** Remove the saved connection for `origin`; the saved list. */
  deleteSshConnection: async (origin: string) =>
    parse(z.array(sshConnectionSchema), await invoke("delete_ssh_connection", { origin }), "delete_ssh_connection"),

  /** End the session to `locator`'s host. */
  remoteDisconnect: (locator: string) => invoke<void>("remote_disconnect", { locator }),

  /** Answer `ssh`'s question `id`: the password, passphrase or code, `"yes"`
   * to trust a host key, or `null` to cancel. One of the three commands that
   * carry a secret; it goes only to the `ssh` that asked. */
  answerSshPrompt: (id: number, secretAnswer: string | null) =>
    invoke<void>("answer_ssh_prompt", { id, secretAnswer }),

  /** Concrete `Host` names from `~/.ssh/config`, to suggest in the open dialog. */
  listSshHosts: async () =>
    parse(z.array(z.string()), await invoke("list_ssh_hosts"), "list_ssh_hosts"),
};
