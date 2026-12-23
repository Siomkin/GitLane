// Runtime schemas for the external-editors catalogue and probe result —
// the types in `externalEditors.ts` are inferred from these.

import { z } from "zod";

export const externalEditorSchema = z.object({
  /** Stable unique id (fixed for built-ins, uuid for user-added). */
  id: z.string(),
  /** Display name — context menu label and Settings row title. */
  name: z.string(),
  /** Command template (e.g. `code --goto {file}:{line}`). */
  command: z.string(),
  /** Visibility toggle — disabled editors stay in the config but hide from context menus. */
  enabled: z.boolean(),
  /** True for shipped built-in presets. */
  builtin: z.boolean(),
  /** True when the command's executable resolves on PATH or a known app bundle fallback.
   *  Computed by the backend on each load — never persisted. */
  available: z.boolean(),
  /** Resolved executable path when detected; omitted when unavailable. */
  resolvedPath: z.string().optional(),
});

export const editorProbeResultSchema = z.object({
  available: z.boolean(),
  resolvedPath: z.string().optional(),
});
