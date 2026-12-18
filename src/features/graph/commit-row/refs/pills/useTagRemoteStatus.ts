import { useRepo } from "@/store/repo";
import { classifyTagRemoteStatus, TagRemoteStatus } from "@/lib/tagRemoteStatus";

/** Narrow primitive selectors for one tag pill's remote status so branch pills
 * never re-render when `remoteTags` updates. */
export function useTagRemoteStatus(
  name: string,
  refOid: string | null | undefined,
  commitOid: string,
  enabled: boolean,
): { status: TagRemoteStatus; remote: string | null } {
  const status = useRepo((s) =>
    enabled
      ? classifyTagRemoteStatus(name, refOid, commitOid, s.remoteTags)
      : TagRemoteStatus.Unknown,
  );
  const remote = useRepo((s) => (enabled ? s.remoteTags.remote : null));
  return { status, remote };
}
