import { invoke } from "@/lib/api/invoke";
import { editorProbeResultSchema, externalEditorSchema } from "@/lib/api/schemas";
import { parse } from "@/lib/api/validate";
import { z } from "zod";

/** A user-configurable external editor: an IDE or editor launched on a worktree
 *  file using a command template (`{file}`, `{repo}`, `{line}`). The full list
 *  lives in a backend config file (`external-editors.json` in app data dir) and
 *  is edited from Settings. */
export type ExternalEditor = z.infer<typeof externalEditorSchema>;

/** Result of probing whether an external editor command's executable resolves locally. */
export type EditorProbeResult = z.infer<typeof editorProbeResultSchema>;

export const externalEditorsApi = {
  /** All configured external editors with availability probed live. */
  externalEditorsGet: async (): Promise<ExternalEditor[]> =>
    parse(
      z.array(externalEditorSchema),
      await invoke("external_editors_get"),
      "external_editors_get",
    ),

  /** Persist the full editor list (replaces the config). `available` / `resolvedPath` are ignored. */
  externalEditorsSet: (editors: ExternalEditor[]) =>
    invoke<void>("external_editors_set", { editors }),

  /** Reset the editor config to the shipped defaults; returns the fresh list. */
  externalEditorsReset: async (): Promise<ExternalEditor[]> =>
    parse(
      z.array(externalEditorSchema),
      await invoke("external_editors_reset"),
      "external_editors_reset",
    ),

  /** Probe whether a single command template's executable resolves on the local machine. */
  externalEditorProbe: async (command: string): Promise<EditorProbeResult> =>
    parse(
      editorProbeResultSchema,
      await invoke("external_editor_probe", { command }),
      "external_editor_probe",
    ),
};
