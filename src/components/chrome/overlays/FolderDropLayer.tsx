import { useOsFolderDrop } from "@/hooks/useOsFolderDrop";
import { FolderDropOverlay } from "./FolderDropOverlay";

/** Self-contained host for the native OS folder-drop listener so hover
 * enter/leave toggles only this leaf instead of re-rendering `<App />`. */
export const FolderDropLayer = () => (useOsFolderDrop() ? <FolderDropOverlay /> : null);
