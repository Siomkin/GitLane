import { useCallback, useEffect, useRef, useState } from "react";
import type { ForgeKind, ForgeProbeResult } from "@/lib/api";
import type { ForgeOverrideKey } from "@/lib/remotes/remoteForge";
import { isForgeOverrideKey } from "./remoteConfigDraft";

export type ForgeProbeState =
  | { status: "idle" }
  | { status: "probing" }
  | { status: "detected"; kind: ForgeKind; version: string | null }
  | { status: "notFound" }
  | { status: "error"; message: string };

/** Generation-guarded async server probe for the remote editor.
 * Invalidates any in-flight completion when the user edits fields, cancels,
 * or unmounts the editor so stale probe responses can never overwrite newer edits. */
export function useForgeDetection(
  onProbeForge: (webUrl: string) => Promise<ForgeProbeResult>,
  onDetected: (kind: ForgeOverrideKey) => void,
) {
  const [probeState, setProbeState] = useState<ForgeProbeState>({ status: "idle" });
  const probeGenRef = useRef(0);

  const invalidateProbe = useCallback(() => {
    probeGenRef.current += 1;
    setProbeState((prev) => (prev.status === "idle" ? prev : { status: "idle" }));
  }, []);

  useEffect(() => {
    return () => {
      probeGenRef.current += 1;
    };
  }, []);

  const detect = useCallback(
    async (probeTarget: string | null) => {
      if (!probeTarget) return;
      const gen = ++probeGenRef.current;
      setProbeState({ status: "probing" });
      try {
        const result = await onProbeForge(probeTarget);
        if (gen !== probeGenRef.current) return;
        if (result.kind && isForgeOverrideKey(result.kind)) {
          onDetected(result.kind);
          setProbeState({ status: "detected", kind: result.kind, version: result.version ?? null });
        } else {
          setProbeState({ status: "notFound" });
        }
      } catch (e) {
        if (gen !== probeGenRef.current) return;
        setProbeState({ status: "error", message: String(e) });
      }
    },
    [onDetected, onProbeForge],
  );

  return { probeState, detect, invalidateProbe };
}
