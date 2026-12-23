import { describe, expect, it } from "vitest";
import {
  REVIEW_HEADER_PROFILE,
  REVIEW_HEADER_THRESHOLDS,
  REVIEW_HEADER_TIER,
  deriveReviewHeaderMetadata,
  deriveReviewHeaderTier,
  resolveReviewHeaderProfile,
  updateLayoutMeasurements,
  type LayoutMeasurements,
} from "./reviewHeaderLayout";

describe("resolveReviewHeaderProfile", () => {
  it("maps active control flags to explicit profiles", () => {
    expect(resolveReviewHeaderProfile({ showLayoutToggle: true, markdown: false, editing: false })).toBe(
      REVIEW_HEADER_PROFILE.Standard,
    );
    expect(resolveReviewHeaderProfile({ showLayoutToggle: true, markdown: true, editing: false })).toBe(
      REVIEW_HEADER_PROFILE.Markdown,
    );
    expect(resolveReviewHeaderProfile({ showLayoutToggle: false, markdown: true, editing: false })).toBe(
      REVIEW_HEADER_PROFILE.MarkdownPreview,
    );
    expect(resolveReviewHeaderProfile({ showLayoutToggle: false, markdown: false, editing: true })).toBe(
      REVIEW_HEADER_PROFILE.Editing,
    );
    expect(resolveReviewHeaderProfile({ showLayoutToggle: false, markdown: false, editing: false })).toBe(
      REVIEW_HEADER_PROFILE.Minimal,
    );
  });
});

describe("deriveReviewHeaderTier", () => {
  it("defaults to full when observed width is 0 or negative", () => {
    expect(deriveReviewHeaderTier(0, { profile: REVIEW_HEADER_PROFILE.Standard })).toBe(REVIEW_HEADER_TIER.Full);
    expect(deriveReviewHeaderTier(-10, { profile: REVIEW_HEADER_PROFILE.Markdown })).toBe(REVIEW_HEADER_TIER.Full);
    expect(deriveReviewHeaderTier(0, { profile: REVIEW_HEADER_PROFILE.Minimal })).toBe(REVIEW_HEADER_TIER.Full);
  });

  it("derives overflow, compact, and full tiers for standard, markdown, preview, and editing profiles", () => {
    for (const profile of [
      REVIEW_HEADER_PROFILE.Standard,
      REVIEW_HEADER_PROFILE.Markdown,
      REVIEW_HEADER_PROFILE.MarkdownPreview,
      REVIEW_HEADER_PROFILE.Editing,
    ]) {
      const { overflow, compact } = REVIEW_HEADER_THRESHOLDS[profile];
      expect(deriveReviewHeaderTier(overflow - 1, { profile })).toBe(REVIEW_HEADER_TIER.Overflow);
      expect(deriveReviewHeaderTier(overflow, { profile })).toBe(REVIEW_HEADER_TIER.Compact);
      expect(deriveReviewHeaderTier(compact - 1, { profile })).toBe(REVIEW_HEADER_TIER.Compact);
      expect(deriveReviewHeaderTier(compact, { profile })).toBe(REVIEW_HEADER_TIER.Full);
    }
  });

  it("escalates tiers when measured controls require more width than static baselines", () => {
    const opts = {
      profile: REVIEW_HEADER_PROFILE.Standard,
      measuredFullMinWidth: 960,
      measuredCompactMinWidth: 780,
    };

    expect(deriveReviewHeaderTier(760, opts)).toBe(REVIEW_HEADER_TIER.Overflow);
    expect(deriveReviewHeaderTier(780, opts)).toBe(REVIEW_HEADER_TIER.Compact);
    expect(deriveReviewHeaderTier(959, opts)).toBe(REVIEW_HEADER_TIER.Compact);
    expect(deriveReviewHeaderTier(960, opts)).toBe(REVIEW_HEADER_TIER.Full);
  });

  it("never enters overflow for minimal (binary) profile", () => {
    const { compact } = REVIEW_HEADER_THRESHOLDS.minimal;
    const opts = { profile: REVIEW_HEADER_PROFILE.Minimal };

    expect(deriveReviewHeaderTier(200, opts)).toBe(REVIEW_HEADER_TIER.Compact);
    expect(deriveReviewHeaderTier(compact - 1, opts)).toBe(REVIEW_HEADER_TIER.Compact);
    expect(deriveReviewHeaderTier(compact, opts)).toBe(REVIEW_HEADER_TIER.Full);
  });
});

describe("updateLayoutMeasurements", () => {
  const base: LayoutMeasurements = {
    headerWidth: 700,
    controlsWidth: 0,
    controlKey: "de|standard|true|false|false",
    minFullWidth: 0,
    minCompactWidth: 0,
    metadataKey: "de|M|12345|6789|false",
    statusPillWidth: 0,
    changeCountsWidth: 0,
  };

  it("caches monotonic compact threshold for anti-oscillation and resets when controlKey changes", () => {
    const measuredCompact = updateLayoutMeasurements(base, {
      tier: REVIEW_HEADER_TIER.Compact,
      controlKey: base.controlKey,
      metadataKey: base.metadataKey,
      controlsWidth: 540,
      statusWidth: 80,
      countsWidth: 110,
    });
    expect(measuredCompact.minCompactWidth).toBe(540 + 42 + 180);

    // Transitioning to overflow shrinks controlsWidth to 110, but minCompactWidth stays cached.
    const inOverflow = updateLayoutMeasurements(measuredCompact, {
      tier: REVIEW_HEADER_TIER.Overflow,
      controlKey: base.controlKey,
      metadataKey: base.metadataKey,
      controlsWidth: 110,
      statusWidth: 0,
      countsWidth: 0,
    });
    expect(inOverflow.minCompactWidth).toBe(762);
    expect(inOverflow.statusPillWidth).toBe(80);
    expect(inOverflow.changeCountsWidth).toBe(110);

    // Switching locale (controlKey) resets cached thresholds cleanly.
    const afterLocaleSwitch = updateLayoutMeasurements(inOverflow, {
      tier: REVIEW_HEADER_TIER.Overflow,
      controlKey: "zh-CN|standard|true|false|false",
      metadataKey: "zh-CN|M|12345|6789|false",
      controlsWidth: 110,
      statusWidth: 0,
      countsWidth: 0,
    });
    expect(afterLocaleSwitch.minCompactWidth).toBe(0);
    expect(afterLocaleSwitch.statusPillWidth).toBe(0);
    expect(afterLocaleSwitch.changeCountsWidth).toBe(0);
  });
});

describe("deriveReviewHeaderMetadata", () => {
  it("shows all metadata when width is 0 or ample", () => {
    expect(
      deriveReviewHeaderMetadata({
        headerWidth: 0,
        controlsWidth: 0,
        tier: REVIEW_HEADER_TIER.Full,
      }),
    ).toEqual({ showDirname: true, showStatusPill: true, showChangeCounts: true });

    expect(
      deriveReviewHeaderMetadata({
        headerWidth: 960,
        controlsWidth: 380,
        tier: REVIEW_HEADER_TIER.Full,
        statusPillWidth: 64,
        changeCountsWidth: 64,
      }),
    ).toEqual({ showDirname: true, showStatusPill: true, showChangeCounts: true });
  });

  it("restores metadata at the same width when badge widths shrink", () => {
    expect(
      deriveReviewHeaderMetadata({
        headerWidth: 380,
        controlsWidth: 120,
        tier: REVIEW_HEADER_TIER.Overflow,
        statusPillWidth: 80,
        changeCountsWidth: 110,
      }),
    ).toEqual({ showDirname: false, showStatusPill: false, showChangeCounts: false });

    expect(
      deriveReviewHeaderMetadata({
        headerWidth: 380,
        controlsWidth: 120,
        tier: REVIEW_HEADER_TIER.Overflow,
        statusPillWidth: 50,
        changeCountsWidth: 40,
      }),
    ).toEqual({ showDirname: false, showStatusPill: false, showChangeCounts: true });
  });
});
