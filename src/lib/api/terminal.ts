import { invoke } from "@/lib/api/invoke";
import { isRemoteLocator } from "@/lib/paths";
import {
  acpAdapterSchema,
  acpAgentSchema,
  acpConfigOptionSchema,
  acpModelSchema,
  acpProbeSchema,
  aiActionCommandSchema,
  commitAgentMessagesSchema,
  ptySpawnResponseSchema,
  terminalAgentSchema,
} from "@/lib/api/schemas";
import { parse } from "@/lib/api/validate";
import { z } from "zod";

/** A user-configurable terminal agent: an AI CLI (or any command) launched by
 * typing `command` into the integrated terminal's shell. The full list lives in
 * a backend config file (app data dir) and is edited from Settings. */
export type TerminalAgent = z.infer<typeof terminalAgentSchema>;

export type AiActionCommand = z.infer<typeof aiActionCommandSchema>;

export type CommitAgentMessages = z.infer<typeof commitAgentMessagesSchema>;

/** An ACP adapter GitLane knows how to launch, offered in Settings. */
export type AcpAdapter = z.infer<typeof acpAdapterSchema>;

/** What an adapter reports about itself on a bare handshake. */
export type AcpProbe = z.infer<typeof acpProbeSchema>;

export type AcpModel = z.infer<typeof acpModelSchema>;

/** A session config option other than the model selector (effort, fast, …). */
export type AcpConfigOption = z.infer<typeof acpConfigOptionSchema>;

/** An AI agent: one that answers in-app requests over ACP. Separate from
 *  `TerminalAgent`, which is a command typed into a terminal tab — the two share
 *  nothing but the word "agent". */
export type AcpAgent = z.infer<typeof acpAgentSchema>;

export type PtySpawnResponse = z.infer<typeof ptySpawnResponseSchema>;

export const terminalApi = {
  /** All configured terminal agents with availability probed via PATH. */
  terminalAgentsGet: async (): Promise<TerminalAgent[]> =>
    parse(z.array(terminalAgentSchema), await invoke("terminal_agents_get"), "terminal_agents_get"),

  /** Persist the full agent list (replaces the config). `available` is ignored. */
  terminalAgentsSet: (agents: TerminalAgent[]) =>
    invoke<void>("terminal_agents_set", { agents }),

  /** Reset the agent config to the shipped defaults; returns the fresh list. */
  terminalAgentsReset: async (): Promise<TerminalAgent[]> =>
    parse(
      z.array(terminalAgentSchema),
      await invoke("terminal_agents_reset"),
      "terminal_agents_reset",
    ),

  /** Read the editable instructions used by commit-agent actions. */
  commitAgentMessagesGet: async (): Promise<CommitAgentMessages> =>
    parse(
      commitAgentMessagesSchema,
      await invoke("commit_agent_messages_get"),
      "commit_agent_messages_get",
    ),

  /** Persist agent-action instructions independently from the agent list. */
  commitAgentMessagesSet: (messages: CommitAgentMessages) =>
    invoke<void>("commit_agent_messages_set", { messages }),

  /** Restore the shipped agent-action instructions and return them. */
  commitAgentMessagesReset: async (): Promise<CommitAgentMessages> =>
    parse(
      commitAgentMessagesSchema,
      await invoke("commit_agent_messages_reset"),
      "commit_agent_messages_reset",
    ),

  /** Probe whether a single command's executable resolves on PATH (live check). */
  terminalAgentProbe: async (command: string) =>
    parse(z.boolean(), await invoke("terminal_agent_probe", { command }), "terminal_agent_probe"),

  /** The user's AI agents (the ones that answer Draft / Describe over ACP). */
  acpAgentsGet: async (): Promise<AcpAgent[]> =>
    parse(z.array(acpAgentSchema), await invoke("acp_agents_get"), "acp_agents_get"),

  /** Persist the full AI-agent list (replaces the config). */
  acpAgentsSet: (agents: AcpAgent[]) => invoke<void>("acp_agents_set", { agents }),

  /** Reset the AI-agent list to the seeded defaults; returns the fresh list. */
  acpAgentsReset: async (): Promise<AcpAgent[]> =>
    parse(z.array(acpAgentSchema), await invoke("acp_agents_reset"), "acp_agents_reset"),

  /** The ACP adapters GitLane has been verified against (static list). */
  acpAdapters: async (): Promise<AcpAdapter[]> =>
    parse(z.array(acpAdapterSchema), await invoke("acp_adapters"), "acp_adapters"),

  /** Ask an ACP adapter what it is and which models it offers. A successful
   *  probe means installed + launchable + signed in; a rejection says which of
   *  those failed. Backs the Settings status row and model picker. */
  acpProbe: async (agentCommand: string, path: string): Promise<AcpProbe> =>
    parse(acpProbeSchema, await invoke("acp_probe", { agentCommand, path }), "acp_probe"),

  /** Ask an ACP-capable agent one question about the repo at `path` and resolve
   *  with its answer. Structured alternative to the terminal + mailbox handoff:
   *  no token, no delivery contract, no polling, and failures say what broke.
   *  `config` carries non-model session pins (effort, fast, …). `runId` tags
   *  every `acp-progress` tick so concurrent Draft/Describe banners stay isolated. */
  acpPrompt: async (
    agentCommand: string,
    path: string,
    model: string,
    config: Record<string, string>,
    prompt: string,
    runId: string,
  ) =>
    parse(
      z.string(),
      await invoke("acp_prompt", { agentCommand, path, model, config, prompt, runId }),
      "acp_prompt",
    ),

  /** Stop the ACP turn `runId` started, ending the adapter process. Resolves
   *  `false` when the turn had already finished — Stop arriving late is normal,
   *  not an error. */
  acpCancel: async (runId: string) =>
    parse(z.boolean(), await invoke("acp_cancel", { runId }), "acp_cancel"),

  /** Spawn a new in-app terminal PTY running the user's shell in `path`.
   *  Returns its `sessionId`; existing sessions keep running. For an `ssh://`
   *  locator the shell runs on the server through the user's `ssh`, started on
   *  this computer: `pty_spawn_remote` takes `locator`, not `path`, so
   *  `invoke()` does not forward it to the agent (remote-server-terminal). */
  ptySpawn: async (path: string, cols: number, rows: number): Promise<PtySpawnResponse> => {
    const [command, args] = isRemoteLocator(path)
      ? (["pty_spawn_remote", { locator: path, cols, rows }] as const)
      : (["pty_spawn", { path, cols, rows }] as const);
    return parse(ptySpawnResponseSchema, await invoke(command, args), command);
  },

  /** Forward user keystrokes (from xterm.js) to session `sessionId`'s stdin. */
  ptyWrite: (sessionId: number, data: Uint8Array) =>
    invoke<void>("pty_write", { sessionId, data }),

  /** Resize session `sessionId`'s PTY to match the xterm.js viewport. */
  ptyResize: (sessionId: number, cols: number, rows: number) =>
    invoke<void>("pty_resize", { sessionId, cols, rows }),

  /** Kill one terminal tab's shell. Called when the user closes that tab. */
  ptyKill: (sessionId: number) => invoke<void>("pty_kill", { sessionId }),
};
