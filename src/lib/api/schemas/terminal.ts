// Runtime schemas for the terminal-agent / commit-agent / ACP settings
// catalogues and the PTY spawn response — the types in
// `terminal.ts` are inferred from these.

import { z } from "zod";

export const terminalAgentSchema = z.object({
  /** Stable unique id (fixed for the four built-ins, uuid for user-added). */
  id: z.string(),
  /** Display name — the toolbar button text and the Settings row title. */
  name: z.string(),
  /** Command typed into the running shell (e.g. `claude`, `claude --model ...`). */
  command: z.string(),
  /** One-line description shown as the toolbar tooltip / Settings subtitle. */
  description: z.string(),
  /** Visibility toggle — disabled agents stay in the config but hide from the toolbar. */
  enabled: z.boolean(),
  /** False when the command's binary isn't on PATH; the toolbar greys those out.
   *  Computed by the backend on each load — never persisted. */
  available: z.boolean(),
});

export const aiActionCommandSchema = z.object({
  /** Builtin ids stay stable (`short`, `full`, `impl`, `release`, `review`,
   *  `test`); user-added commands use a uuid. */
  id: z.string(),
  /** Picker label in the AI actions popup. */
  title: z.string(),
  /** Prompt sent to the agent. */
  instruction: z.string(),
  /** Disabled commands stay in Settings but hide from the popup picker. */
  enabled: z.boolean(),
});

export const commitAgentMessagesSchema = z.object({
  draftInstruction: z.string(),
  commitInstruction: z.string(),
  descriptionInstruction: z.string(),
  aiActions: z.array(aiActionCommandSchema),
});

export const acpAdapterSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** What to put in an agent's ACP command. */
  command: z.string(),
  /** Optional global install of the *adapter*, shown as a copyable hint —
   *  `npx -y` already fetches on demand, so this only buys a faster first run.
   *  Empty for agents whose CLI speaks ACP itself (`<cli> acp`). */
  install: z.string(),
  /** Where to get the underlying CLI, linked when a probe fails. */
  docs: z.string(),
  /** What the adapter drives, and therefore whose login it uses. */
  requires: z.string(),
  /** True when the adapter's executable resolves on PATH — a filesystem lookup,
   *  no process started, so readiness shows without the user checking anything.
   *  Only the model list needs a real launch. */
  available: z.boolean(),
});

export const acpModelSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
});

export const acpConfigOptionSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.string(),
  currentValue: z.string(),
  options: z.array(acpModelSchema),
});

export const acpProbeSchema = z.object({
  agentName: z.string(),
  agentVersion: z.string(),
  /** Empty when the adapter exposes no model selection — nothing to choose,
   *  not a failure. Prefer configOptions category `model` when present (Codex
   *  pairs it with a separate thought_level); fall back to
   *  models.availableModels. */
  models: z.array(acpModelSchema),
  currentModelId: z.string(),
  /** Select options beside the model list (effort, fast, …). Empty when the
   *  adapter offers none. */
  configOptions: z.array(acpConfigOptionSchema),
});

export const acpAgentSchema = z.object({
  id: z.string(),
  /** Display name — what the Draft / Describe menus list. */
  name: z.string(),
  /** The ACP adapter command, e.g. `cursor-agent acp`. */
  command: z.string(),
  /** Adapter-defined model id this agent pins its session to (`""` = the
   *  adapter's default), applied via `session/set_model` /
   *  `session/set_config_option`. */
  model: z.string(),
  /** Other session config pins keyed by option id (`effort`, `fast`, …).
   *  Empty / missing values mean the adapter default and are not sent. */
  config: z.record(z.string(), z.string()),
  description: z.string(),
  enabled: z.boolean(),
  /** True when the adapter's executable resolves on PATH. Computed per read. */
  available: z.boolean(),
});

export const ptySpawnResponseSchema = z.object({
  sessionId: z.number(),
});
