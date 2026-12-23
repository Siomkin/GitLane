import type { Tone } from "./model/diffTones";
import { DIFF_ADD, DIFF_DEL } from "@/lib/diffTones";

/** Shortest visible mark, as a fraction of the strip. */
const MIN_BAND = 0.005;

/** One SVG path covering every contiguous run of `tone`, in row units. */
function bandPath(tones: Tone[], tone: Tone): string {
  let d = "";
  for (let i = 0; i < tones.length; i++) {
    if (tones[i] !== tone) continue;
    const start = i;
    while (tones[i + 1] === tone) i++;
    d += `M0 ${start}h1v${Math.max(i + 1 - start, tones.length * MIN_BAND)}h-1z`;
  }
  return d;
}

// Condensed change overview pinned to the right edge of the scroll area, so the
// changed regions of a long file are visible at a glance. Positions are
// fractions of the rendered row count, matching the scroll height.
//
// Two paths, not an element per band: hundreds of translucent elements over the
// scroller make WebKit drop frames on every scroll.
export function ChangeMinimap({ tones }: { tones: Tone[] }) {
  const add = bandPath(tones, "add");
  const del = bandPath(tones, "del");
  if (!add && !del) return null;
  return (
    <div className="pointer-events-none absolute right-0 top-0 h-full w-2.5 border-l border-black/5 dark:border-white/5 bg-black/[0.03] dark:bg-white/[0.04]">
      <svg
        aria-hidden
        className="absolute inset-0 h-full w-full px-px"
        viewBox={`0 0 1 ${tones.length}`}
        preserveAspectRatio="none"
        fillOpacity={0.45}
      >
        {/* Additions last: where an edit's two marks overlap, the new text shows. */}
        {del && <path d={del} fill={DIFF_DEL} />}
        {add && <path d={add} fill={DIFF_ADD} />}
      </svg>
    </div>
  );
}
