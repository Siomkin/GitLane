import { afterEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CommitNode } from "@/lib/api";
import { applyLocale, resetToDefaultLocale } from "@/lib/i18n/instance";
import { useUi } from "@/store/ui";
import { identityColor } from "@/lib/identityColor";
import { NodeHoverCard } from "./NodeHoverCard";
import { formatFullDate } from "@/features/graph/rows/model/historyRowShared";
import { graphLaneX } from "@/features/graph/palette";

function hover() {
  fireEvent.mouseEnter(screen.getByTestId("node-hover-target"));
}

// The graph column is wide enough here that the node (lane 1) is inside it.
const WIDE_COL = 210;

afterEach(() => {
  useUi.setState({
    identityColors: {},
    commitAvatarStyle: "initials",
    commitAvatarSeed: "",
    identityAvatarSeeds: {},
  });
  resetToDefaultLocale();
});

function commit(overrides: Partial<CommitNode> = {}): CommitNode {
  return {
    id: "abc123",
    shortId: "abc123",
    summary: "Fix things",
    body: "",
    authorName: "Marta Kowalska",
    authorEmail: "marta@example.com",
    timestamp: 1_752_000_000,
    parents: ["def456"],
    lane: 1,
    row: 3,
    refs: [],
    ...overrides,
  };
}

describe("NodeHoverCard", () => {
  it("shows the author name, full email, and formatted commit timestamp in the hover card on hover", () => {
    const sample = commit({ authorEmail: "marta@example.com" });
    const expectedDate = formatFullDate(sample.timestamp);
    expect(expectedDate).toBeDefined();

    render(<NodeHoverCard commit={sample} graphColW={WIDE_COL} />);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    hover();
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    expect(screen.getByText("Marta Kowalska")).toBeInTheDocument();
    // Full email, not truncated with an ellipsis.
    expect(screen.getByText("marta@example.com")).toBeInTheDocument();
    expect(screen.getByTestId("node-hover-timestamp")).toHaveTextContent(expectedDate ?? "");
    expect(screen.queryByText(/co-authored/i)).not.toBeInTheDocument();
  });

  it("renders a formatted timestamp for Unix epoch 0 and updates on locale switch", async () => {
    render(<NodeHoverCard commit={commit({ timestamp: 0 })} graphColW={WIDE_COL} />);
    hover();
    const enTimestamp = formatFullDate(0);
    expect(enTimestamp).toBeDefined();
    expect(screen.getByTestId("node-hover-timestamp")).toHaveTextContent(enTimestamp ?? "");

    await act(async () => {
      await applyLocale("zh-CN");
    });
    const zhTimestamp = formatFullDate(0);
    expect(zhTimestamp).toBeDefined();
    expect(zhTimestamp).not.toBe(enTimestamp);
    expect(screen.getByTestId("node-hover-timestamp")).toHaveTextContent(zhTimestamp ?? "");
  });

  it("omits the timestamp row when the commit timestamp is invalid", () => {
    render(<NodeHoverCard commit={commit({ timestamp: Number.NaN })} graphColW={WIDE_COL} />);
    hover();
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    expect(screen.queryByTestId("node-hover-timestamp")).not.toBeInTheDocument();
  });

  it("lists co-authors from trailers", () => {
    render(
      <NodeHoverCard
        commit={commit({
          body: [
            "Co-authored-by: Jonas Deri <jonas@example.com>",
            "Co-authored-by: Claude <noreply@anthropic.com>",
          ].join("\n"),
        })}
        graphColW={WIDE_COL}
      />,
    );
    hover();
    expect(screen.getByText("Co-authored · 2")).toBeInTheDocument();
    expect(screen.getByText("Jonas Deri")).toBeInTheDocument();
    expect(screen.getByText("Claude")).toBeInTheDocument();
  });

  it("renders nothing for unknown automation", () => {
    const { container } = render(
      <NodeHoverCard
        commit={commit({ authorName: "github-actions[bot]", authorEmail: "bot@users.noreply.github.com" })}
        graphColW={WIDE_COL}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("is purely informational — no colour picker on the card", () => {
    render(<NodeHoverCard commit={commit({ authorEmail: "marta@example.com" })} graphColW={WIDE_COL} />);
    hover();
    expect(screen.queryByRole("button", { name: /colour/i })).not.toBeInTheDocument();
  });

  it("honours a saved identity-colour override for the author badge", () => {
    useUi.setState({ identityColors: { "marta@example.com": "#abcdef" } });
    render(<NodeHoverCard commit={commit({ authorEmail: "marta@example.com" })} graphColW={WIDE_COL} />);
    hover();
    expect(identityColor("marta@example.com", useUi.getState().identityColors)).toBe("#abcdef");
  });

  it("uses a hoisted identityColors prop without reading the store", () => {
    render(
      <NodeHoverCard
        commit={commit({ authorEmail: "marta@example.com" })}
        graphColW={WIDE_COL}
        identityColors={{ "marta@example.com": "#123456" }}
      />,
    );
    hover();
    const badge = screen.getByText("MK");
    expect(badge.style.background).toBe("#123456");
  });

  it("does not render a hover target when the node sits beyond a narrowed graph column", () => {
    // lane 1 → graphLaneX ≈ 51px; a very narrow column clips the node.
    render(<NodeHoverCard commit={commit()} graphColW={20} />);
    expect(screen.queryByTestId("node-hover-target")).not.toBeInTheDocument();
  });

  it("offsets the hover target horizontally by branchOffset when the Branch / Tag column is visible", () => {
    render(<NodeHoverCard commit={commit({ lane: 0 })} graphColW={100} branchOffset={140} />);
    const target = screen.getByTestId("node-hover-target");
    expect(target.style.left).toBe(`${140 + graphLaneX(0)}px`);
  });

  it("renders procedural avatars for human author and co-author while keeping agent marks", async () => {
    useUi.setState({ commitAvatarStyle: "thumbs" });
    render(
      <NodeHoverCard
        commit={commit({
          body: [
            "Co-authored-by: Jonas Deri <jonas@example.com>",
            "Co-authored-by: Claude <noreply@anthropic.com>",
          ].join("\n"),
        })}
        graphColW={WIDE_COL}
      />,
    );
    hover();

    await waitFor(() => {
      const imgs = screen.getByRole("tooltip").querySelectorAll("img");
      expect(imgs).toHaveLength(3);
      expect(imgs[0].getAttribute("src")?.startsWith("data:image/svg+xml")).toBe(true);
      expect(imgs[1].getAttribute("src")?.startsWith("data:image/svg+xml")).toBe(true);
      // Claude keeps its bundled mark (not a DiceBear data URI).
      expect(imgs[2].className).toContain("h-4 w-4");
    });
  });
});
