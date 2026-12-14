export const REVIEW_HEADER_TIER = {
  Full: "full",
  Compact: "compact",
  Overflow: "overflow",
} as const;

export type ReviewHeaderTier = (typeof REVIEW_HEADER_TIER)[keyof typeof REVIEW_HEADER_TIER];

export const REVIEW_HEADER_PROFILE = {
  Standard: "standard",
  Markdown: "markdown",
  MarkdownPreview: "markdownPreview",
  Editing: "editing",
  Minimal: "minimal",
} as const;

export type ReviewHeaderProfile =
  (typeof REVIEW_HEADER_PROFILE)[keyof typeof REVIEW_HEADER_PROFILE];

/** Baseline header width breakpoints (px) per active control profile. Measured
 * control widths can raise these floors dynamically for wider locales. */
export const REVIEW_HEADER_THRESHOLDS = {
  standard: { overflow: 640, compact: 820 },
  markdown: { overflow: 760, compact: 940 },
  markdownPreview: { overflow: 460, compact: 600 },
  editing: { overflow: 420, compact: 520 },
  minimal: { overflow: 0, compact: 520 },
} as const;

/** Layout metrics tied to `ReviewHeader`'s Tailwind classes so width math stays
 * synchronized with header spacing and metadata badges. */
export const REVIEW_HEADER_METRICS = {
  /** Header horizontal padding (`px-4` = 32px) + outer flex gap (`gap-2.5` = 10px). */
  chromeWidth: 42,
  /** Identity space reserved when sizing `full`, `compact`, and minimum `FileIcon + basename` (`20 + 8 + 100`). */
  identityReserve: { full: 260, compact: 180, minBase: 128 },
  /** Conservative toolbar estimates used only when layout widths are unmeasured. */
  fallbackControlsWidth: { overflow: 120, inline: 280 },
  /** Fallback badge width for `StatusPill` / `ChangeCounts` before DOM measurement. */
  fallbackMetadataWidth: 76,
  /** Horizontal gap between identity items (`gap-2` = 8px). */
  metadataGap: 8,
  /** Minimum leftover width required to render `dirname` alongside basename and badges. */
  minDirnameWidth: 64,
} as const;

export interface ReviewHeaderLayoutOptions {
  profile: ReviewHeaderProfile;
  measuredFullMinWidth?: number;
  measuredCompactMinWidth?: number;
}

export interface ReviewHeaderMetadataOptions {
  headerWidth: number;
  controlsWidth: number;
  tier: ReviewHeaderTier;
  statusPillWidth?: number;
  changeCountsWidth?: number;
}

export interface ReviewHeaderMetadataVisibility {
  showDirname: boolean;
  showStatusPill: boolean;
  showChangeCounts: boolean;
}

export interface LayoutMeasurements {
  headerWidth: number;
  controlsWidth: number;
  controlKey: string;
  minFullWidth: number;
  minCompactWidth: number;
  metadataKey: string;
  statusPillWidth: number;
  changeCountsWidth: number;
}

export function resolveReviewHeaderProfile({
  showLayoutToggle,
  markdown,
  editing,
}: {
  showLayoutToggle: boolean;
  markdown: boolean;
  editing: boolean;
}): ReviewHeaderProfile {
  if (editing) return REVIEW_HEADER_PROFILE.Editing;
  if (!showLayoutToggle) {
    return markdown ? REVIEW_HEADER_PROFILE.MarkdownPreview : REVIEW_HEADER_PROFILE.Minimal;
  }
  return markdown ? REVIEW_HEADER_PROFILE.Markdown : REVIEW_HEADER_PROFILE.Standard;
}

/** Map a measured header width and active control profile to a responsive tier.
 * `width <= 0` defaults to `"full"` so initial mount and layout-less tests
 * remain backwards-compatible. */
export function deriveReviewHeaderTier(
  width: number,
  {
    profile,
    measuredFullMinWidth = 0,
    measuredCompactMinWidth = 0,
  }: ReviewHeaderLayoutOptions,
): ReviewHeaderTier {
  if (width <= 0) return REVIEW_HEADER_TIER.Full;
  const baseline = REVIEW_HEADER_THRESHOLDS[profile];
  if (profile === REVIEW_HEADER_PROFILE.Minimal) {
    const compactThreshold = Math.max(baseline.compact, measuredFullMinWidth);
    return width < compactThreshold ? REVIEW_HEADER_TIER.Compact : REVIEW_HEADER_TIER.Full;
  }
  const overflowThreshold = Math.max(baseline.overflow, measuredCompactMinWidth);
  const compactThreshold = Math.max(baseline.compact, measuredFullMinWidth, overflowThreshold);
  if (width < overflowThreshold) return REVIEW_HEADER_TIER.Overflow;
  if (width < compactThreshold) return REVIEW_HEADER_TIER.Compact;
  return REVIEW_HEADER_TIER.Full;
}

/** Pure state transition for `useReviewHeaderLayout`: handles cache invalidation
 * when `controlKey`/`metadataKey` changes and preserves monotonic per-key
 * anti-oscillation thresholds. */
export function updateLayoutMeasurements(
  prev: LayoutMeasurements,
  {
    tier,
    controlKey,
    metadataKey,
    controlsWidth,
    statusWidth,
    countsWidth,
  }: {
    tier: ReviewHeaderTier;
    controlKey: string;
    metadataKey: string;
    controlsWidth: number;
    statusWidth: number;
    countsWidth: number;
  },
): LayoutMeasurements {
  const sameControl = prev.controlKey === controlKey;
  const sameMetadata = prev.metadataKey === metadataKey;
  const nextControlsWidth = controlsWidth > 0 ? controlsWidth : prev.controlsWidth;

  let minFullWidth = sameControl ? prev.minFullWidth : 0;
  let minCompactWidth = sameControl ? prev.minCompactWidth : 0;

  if (prev.headerWidth > 0 && nextControlsWidth > 0) {
    const { chromeWidth, identityReserve } = REVIEW_HEADER_METRICS;
    if (tier === REVIEW_HEADER_TIER.Full) {
      minFullWidth = Math.max(minFullWidth, nextControlsWidth + chromeWidth + identityReserve.full);
    } else if (tier === REVIEW_HEADER_TIER.Compact) {
      minCompactWidth = Math.max(
        minCompactWidth,
        nextControlsWidth + chromeWidth + identityReserve.compact,
      );
    }
  }

  const statusPillWidth = Math.max(sameMetadata ? prev.statusPillWidth : 0, statusWidth);
  const changeCountsWidth = Math.max(sameMetadata ? prev.changeCountsWidth : 0, countsWidth);

  if (
    sameControl &&
    sameMetadata &&
    prev.controlsWidth === nextControlsWidth &&
    prev.minFullWidth === minFullWidth &&
    prev.minCompactWidth === minCompactWidth &&
    prev.statusPillWidth === statusPillWidth &&
    prev.changeCountsWidth === changeCountsWidth
  ) {
    return prev;
  }

  return {
    ...prev,
    controlsWidth: nextControlsWidth,
    controlKey,
    minFullWidth,
    minCompactWidth,
    metadataKey,
    statusPillWidth,
    changeCountsWidth,
  };
}

/** Progressively hide secondary identity metadata (`dirname` -> `StatusPill` ->
 * `ChangeCounts`) when the remaining identity budget cannot fit them alongside
 * the filename and right-hand toolbar controls. */
export function deriveReviewHeaderMetadata({
  headerWidth,
  controlsWidth,
  tier,
  statusPillWidth = 0,
  changeCountsWidth = 0,
}: ReviewHeaderMetadataOptions): ReviewHeaderMetadataVisibility {
  if (headerWidth <= 0) {
    return { showDirname: true, showStatusPill: true, showChangeCounts: true };
  }
  const {
    chromeWidth,
    identityReserve,
    fallbackControlsWidth,
    fallbackMetadataWidth,
    metadataGap,
    minDirnameWidth,
  } = REVIEW_HEADER_METRICS;
  const effectiveControlsWidth =
    controlsWidth > 0
      ? controlsWidth
      : tier === REVIEW_HEADER_TIER.Overflow
        ? fallbackControlsWidth.overflow
        : fallbackControlsWidth.inline;
  const availableIdentity = headerWidth - chromeWidth - effectiveControlsWidth;
  const budget = availableIdentity - identityReserve.minBase;
  const countsNeed = (changeCountsWidth > 0 ? changeCountsWidth : fallbackMetadataWidth) + metadataGap;
  const statusNeed = (statusPillWidth > 0 ? statusPillWidth : fallbackMetadataWidth) + metadataGap;
  const showChangeCounts = budget >= countsNeed;
  const showStatusPill = showChangeCounts && budget - countsNeed >= statusNeed;
  const showDirname =
    tier === REVIEW_HEADER_TIER.Full && showStatusPill && budget - countsNeed - statusNeed >= minDirnameWidth;
  return { showDirname, showStatusPill, showChangeCounts };
}
