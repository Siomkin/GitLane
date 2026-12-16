import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { readElementWidth } from "@/hooks/useElementWidth";
import {
  deriveReviewHeaderMetadata,
  deriveReviewHeaderTier,
  updateLayoutMeasurements,
  type LayoutMeasurements,
  type ReviewHeaderMetadataVisibility,
  type ReviewHeaderProfile,
  type ReviewHeaderTier,
} from "./reviewHeaderLayout";

export interface UseReviewHeaderLayoutOptions {
  locale: string;
  profile: ReviewHeaderProfile;
  showEdit: boolean;
  showDifferenceNav: boolean;
  dirty: boolean;
  saving: boolean;
  status: string;
  add: number;
  del: number;
  binary: boolean;
}

/** Observe `ReviewHeader` and its right-hand toolbar controls with
 * `ResizeObserver`, returning element refs alongside non-oscillating tier and
 * metadata visibility decisions. */
export function useReviewHeaderLayout({
  locale,
  profile,
  showEdit,
  showDifferenceNav,
  dirty,
  saving,
  status,
  add,
  del,
  binary,
}: UseReviewHeaderLayoutOptions): {
  headerRef: React.RefObject<HTMLDivElement | null>;
  controlsRef: React.RefObject<HTMLDivElement | null>;
  statusPillRef: React.RefObject<HTMLSpanElement | null>;
  changeCountsRef: React.RefObject<HTMLSpanElement | null>;
  tier: ReviewHeaderTier;
} & ReviewHeaderMetadataVisibility {
  const headerRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const statusPillRef = useRef<HTMLSpanElement>(null);
  const changeCountsRef = useRef<HTMLSpanElement>(null);

  const controlKey = `${locale}|${profile}|${showEdit}|${showDifferenceNav}|${dirty}|${saving}`;
  const metadataKey = `${locale}|${status}|${add}|${del}|${binary}`;

  const [measurements, setMeasurements] = useState<LayoutMeasurements>({
    headerWidth: 0,
    controlsWidth: 0,
    controlKey,
    minFullWidth: 0,
    minCompactWidth: 0,
    metadataKey,
    statusPillWidth: 0,
    changeCountsWidth: 0,
  });

  const activeMinFull = measurements.controlKey === controlKey ? measurements.minFullWidth : 0;
  const activeMinCompact = measurements.controlKey === controlKey ? measurements.minCompactWidth : 0;
  const activeStatusWidth = measurements.metadataKey === metadataKey ? measurements.statusPillWidth : 0;
  const activeCountsWidth = measurements.metadataKey === metadataKey ? measurements.changeCountsWidth : 0;

  const tier = deriveReviewHeaderTier(measurements.headerWidth, {
    profile,
    measuredFullMinWidth: activeMinFull,
    measuredCompactMinWidth: activeMinCompact,
  });

  useEffect(() => {
    const headerEl = headerRef.current;
    const controlsEl = controlsRef.current;
    if (!headerEl) return;

    const updateFromEntries = (entries: ResizeObserverEntry[]) => {
      let nextHeader: number | null = null;
      let nextControls: number | null = null;
      for (const entry of entries) {
        if (entry.target === headerEl) nextHeader = readElementWidth(headerEl, entry);
        else if (entry.target === controlsEl) nextControls = readElementWidth(controlsEl, entry);
      }
      if (nextHeader === null && nextControls === null) return;
      setMeasurements((prev) => {
        const headerWidth = nextHeader ?? prev.headerWidth;
        const controlsWidth = nextControls ?? prev.controlsWidth;
        if (headerWidth === prev.headerWidth && controlsWidth === prev.controlsWidth) return prev;
        return { ...prev, headerWidth, controlsWidth };
      });
    };

    const initialHeader = readElementWidth(headerEl);
    if (initialHeader > 0) {
      setMeasurements((prev) => (prev.headerWidth === initialHeader ? prev : { ...prev, headerWidth: initialHeader }));
    }

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateFromEntries);
    observer.observe(headerEl);
    if (controlsEl) observer.observe(controlsEl);
    return () => observer.disconnect();
  }, []);

  // Reconcile cached thresholds and badge widths only when tier, controls,
  // metadata, or initial header measurability change — avoiding redundant DOM
  // reads during continuous header resizes.
  const hasHeaderWidth = measurements.headerWidth > 0;
  useLayoutEffect(() => {
    const measuredControls = readElementWidth(controlsRef.current);
    const statusWidth = readElementWidth(statusPillRef.current);
    const countsWidth = readElementWidth(changeCountsRef.current);

    setMeasurements((prev) =>
      updateLayoutMeasurements(prev, {
        tier,
        controlKey,
        metadataKey,
        controlsWidth: measuredControls,
        statusWidth,
        countsWidth,
      }),
    );
  }, [tier, hasHeaderWidth, measurements.controlsWidth, controlKey, metadataKey]);

  const metadata = deriveReviewHeaderMetadata({
    headerWidth: measurements.headerWidth,
    controlsWidth: measurements.controlsWidth,
    tier,
    statusPillWidth: activeStatusWidth,
    changeCountsWidth: activeCountsWidth,
  });

  return { headerRef, controlsRef, statusPillRef, changeCountsRef, tier, ...metadata };
}
