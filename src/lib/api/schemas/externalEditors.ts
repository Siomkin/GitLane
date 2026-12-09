// Runtime schemas for the external-editors catalogue and probe result —
// mirrors the interfaces in `externalEditors.ts`.

import { z } from "zod";
import type { EditorProbeResult, ExternalEditor } from "@/lib/api/externalEditors";
import { assertEqual } from "./assertEqual";

export const externalEditorSchema = z.object({
  id: z.string(),
  name: z.string(),
  command: z.string(),
  enabled: z.boolean(),
  builtin: z.boolean(),
  available: z.boolean(),
  resolvedPath: z.string().optional(),
});

export const editorProbeResultSchema = z.object({
  available: z.boolean(),
  resolvedPath: z.string().optional(),
});

assertEqual<z.infer<typeof externalEditorSchema>, ExternalEditor>(true);
assertEqual<z.infer<typeof editorProbeResultSchema>, EditorProbeResult>(true);
