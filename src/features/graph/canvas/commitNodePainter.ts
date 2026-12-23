import type { CommitNodeIdentity } from "@/lib/commitAgents";

/** Neutral fill behind the "+N" overflow badge and agent badge icons —
 * legible on both themes (design's neutral-700). */
const BADGE_NEUTRAL = "#4b5563";
// Design proportions (30px avatar: 2px gap, 1px ring) scaled to node size.
const GAP_RATIO = 2 / 15;
const RING_RATIO = 3 / 15;
// Hollow junction ring for merge commits (Variant 2, issue #684): compact
// enough that avatar/initial work commits dominate the row, while staying
// legible and targetable on 1x displays over 2.4px lane strokes.
const MERGE_RING_RADIUS_COMPACT = 4;
const MERGE_RING_RADIUS_COMFORTABLE = 4.5;
const MERGE_RING_SELECTED_BUMP = 0.5;
const MERGE_RING_STROKE = 1.8;
const MERGE_RING_SELECTED_STROKE = 2;
const MERGE_SELECTED_OFFSET = 3.5;
const COMFORTABLE_AVATAR_THRESHOLD = 12;
const HEAD_RING_OFFSET = 2.5;
const HEAD_RING_STROKE = 1.6;

/** Companion badge for co-authored commits: one co-author shows their own
 * mini avatar (agent icon or initials on their identity colour); several
 * collapse into a neutral "+N". */
export interface CommitNodeBadge {
  count: number;
  initials: string;
  color: string;
  image: HTMLImageElement | null;
  /** When true, clip the badge image full-bleed to the badge disc (human
   * procedural avatars) instead of inset like an AI agent glyph. */
  fullBleed?: boolean;
}

interface DrawCommitNodeOptions {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
  outerRadius: number;
  /** Radius of the avatar disc when the node renders as an author avatar —
   * density-dependent (the row height bounds it), chosen by GraphLayer. */
  avatarRadius: number;
  color: string;
  surface: string;
  nodeStroke: string;
  headRing: string;
  selectedRing: string;
  nodeAlpha: number;
  selected: boolean;
  merge: boolean;
  head: boolean;
  identity: CommitNodeIdentity | null;
  agentImage: HTMLImageElement | null;
  humanImage?: HTMLImageElement | null;
  badge: CommitNodeBadge | null;
}

/** Paint one commit node. A null identity is the preference-off fast path and
 * paints regular commits with the classic dot painter. Agent images that are
 * still decoding (or failed) use that same fallback. Avatar nodes follow the
 * "Author on the dot" design: the filled identity-coloured avatar sits in a
 * surface gap ringed by the lane colour (the accent ring when selected), with
 * the co-author badge tucked on the bottom-right edge.
 *
 * A merge commit paints as a compact hollow junction ring (surface-filled
 * cutout stroked in its lane colour) — no avatar, no initials, no co-author
 * badge — so real work commits stand out while merge junctions stay clearly
 * legible over lane lines (issue #684). Selection rings the junction, and a
 * merge that happens to be HEAD keeps the checked-out ring. */
export function drawCommitNode({
  ctx,
  x,
  y,
  outerRadius,
  avatarRadius,
  color,
  surface,
  nodeStroke,
  headRing,
  selectedRing,
  nodeAlpha,
  selected,
  merge,
  head,
  identity,
  agentImage,
  humanImage = null,
  badge,
}: DrawCommitNodeOptions) {
  // Merges always paint as a hollow junction ring regardless of the icons
  // preference — author identity stays reserved for regular commits.
  const iconIdentity =
    !merge && (identity?.kind === "human" || (identity?.kind === "agent" && agentImage))
      ? identity
      : null;
  const comfortable = avatarRadius >= COMFORTABLE_AVATAR_THRESHOLD;
  const paintedRadius = merge
    ? (comfortable ? MERGE_RING_RADIUS_COMFORTABLE : MERGE_RING_RADIUS_COMPACT) +
      (selected ? MERGE_RING_SELECTED_BUMP : 0)
    : iconIdentity
      ? Math.max(outerRadius, avatarRadius)
      : outerRadius;
  const gap = iconIdentity ? Math.max(1.2, paintedRadius * GAP_RATIO) : 0;
  const ringRadius = paintedRadius + gap + Math.max(1, paintedRadius * (RING_RATIO - GAP_RATIO));
  const selectedOffset = merge
    ? MERGE_SELECTED_OFFSET
    : iconIdentity
      ? ringRadius - paintedRadius + 2
      : 4;

  ctx.globalAlpha = nodeAlpha;
  if (selected) {
    ctx.beginPath();
    ctx.arc(x, y, paintedRadius + selectedOffset, 0, Math.PI * 2);
    ctx.strokeStyle = selectedRing;
    ctx.globalAlpha = nodeAlpha * 0.4;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.globalAlpha = nodeAlpha;
  }

  if (merge) {
    const strokeWidth =
      selected || comfortable ? MERGE_RING_SELECTED_STROKE : MERGE_RING_STROKE;
    drawMergeNode(ctx, x, y, paintedRadius, color, surface, strokeWidth);
    if (head) drawHeadRing(ctx, x, y, paintedRadius, headRing);
    return;
  }

  if (!iconIdentity) {
    drawClassicNode(ctx, x, y, outerRadius, color, nodeStroke);
    if (head) drawHeadRing(ctx, x, y, outerRadius, headRing);
    return;
  }

  // Gap + hairline ring, the canvas equivalent of the design's stacked
  // box-shadow: lane colour normally, the accent (selection) colour when
  // selected. HEAD needs no extra ring — the avatar look marks it with the
  // "Checked out" pill and the dashed WIP connector, per the design.
  ctx.beginPath();
  ctx.arc(x, y, ringRadius, 0, Math.PI * 2);
  ctx.fillStyle = selected ? selectedRing : color;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, paintedRadius + gap, 0, Math.PI * 2);
  ctx.fillStyle = surface;
  ctx.fill();

  if (iconIdentity.kind === "human") {
    drawHumanAvatar(
      ctx,
      x,
      y,
      paintedRadius,
      iconIdentity.color,
      iconIdentity.initials,
      humanImage,
    );
  } else if (agentImage) {
    drawAgentIcon(ctx, x, y, paintedRadius, iconIdentity.agent.color, agentImage);
  }

  if (badge && badge.count > 0) {
    drawCoAuthorBadge(ctx, x, y, paintedRadius, surface, badge);
  }
}

function drawMergeNode(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  surface: string,
  lineWidth: number,
) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = surface;
  ctx.fill();
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = color;
  ctx.stroke();
}

function drawHeadRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  headRing: string,
) {
  ctx.beginPath();
  ctx.arc(x, y, radius + HEAD_RING_OFFSET, 0, Math.PI * 2);
  ctx.strokeStyle = headRing;
  ctx.lineWidth = HEAD_RING_STROKE;
  ctx.stroke();
}

function drawClassicNode(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  nodeStroke: string,
) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = nodeStroke;
  ctx.stroke();
}

function drawHumanAvatar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  initials: string,
  image: HTMLImageElement | null,
) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  if (image) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(image, x - radius, y - radius, radius * 2, radius * 2);
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.fillStyle = "#ffffff";
  const fontSize = initials.length === 1 ? radius * 0.95 : radius * 0.75;
  ctx.font = `700 ${fontSize.toFixed(1)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(initials, x, y + radius * 0.05);
  ctx.restore();
}

function drawAgentIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  image: HTMLImageElement,
) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  const iconRadius = radius - 1.4;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, iconRadius + 0.4, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(
    image,
    x - iconRadius,
    y - iconRadius,
    iconRadius * 2,
    iconRadius * 2,
  );
  ctx.restore();
}

function drawCoAuthorBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  avatarRadius: number,
  surface: string,
  badge: CommitNodeBadge,
) {
  // Design: 18px badge on a 30px node (0.6 radius ratio), sitting on the
  // bottom-right corner (`-bottom-1 -right-1`) so it overlaps the avatar rather
  // than floating past it, with a `ring-2` surface halo.
  const badgeRadius = Math.max(4, avatarRadius * 0.6);
  const bx = x + avatarRadius * 0.68;
  const by = y + avatarRadius * 0.68;
  const single = badge.count === 1;

  // Surface halo separates the badge from the avatar underneath (design's
  // `ring-2 ring-white`), then the badge disc itself.
  ctx.beginPath();
  ctx.arc(bx, by, badgeRadius + Math.max(1, badgeRadius * 0.22), 0, Math.PI * 2);
  ctx.fillStyle = surface;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(bx, by, badgeRadius, 0, Math.PI * 2);
  // A single co-author badges in its own colour (a human's identity colour or
  // an agent's brand colour behind the white glyph); an overflow "+N" is
  // neutral so it reads as a count, not a person.
  ctx.fillStyle = single ? badge.color : BADGE_NEUTRAL;
  ctx.fill();

  if (single && badge.image) {
    const imgRadius = badge.fullBleed ? badgeRadius : badgeRadius * 0.8;
    const clipRadius = badge.fullBleed ? badgeRadius : imgRadius + 0.3;
    ctx.save();
    ctx.beginPath();
    ctx.arc(bx, by, clipRadius, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(
      badge.image,
      bx - imgRadius,
      by - imgRadius,
      imgRadius * 2,
      imgRadius * 2,
    );
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.fillStyle = "#ffffff";
  const fontSize = single ? badgeRadius * 0.85 : badgeRadius * 0.95;
  ctx.font = `700 ${fontSize.toFixed(1)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(single ? badge.initials : `+${badge.count}`, bx, by + badgeRadius * 0.05);
  ctx.restore();
}
