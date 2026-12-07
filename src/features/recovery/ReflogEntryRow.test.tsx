import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ReflogEntryRow } from "./ReflogEntryRow";

describe("ReflogEntryRow", () => {
  it("renders reflog entry metadata and dispatches branch/checkout actions", () => {
    const onBranch = vi.fn();
    const onCheckout = vi.fn();
    const entry = {
      oid: "abcdef1234567890",
      shortOid: "abcdef1",
      selector: "HEAD@{1}",
      shortSelector: "HEAD@{1}",
      refName: "refs/heads/feat",
      subject: "reset: moving to HEAD~1",
      timestamp: 1700000000,
      committerName: "Alex",
      committerEmail: "alex@example.com",
      message: "reset: moving to HEAD~1",
    };

    render(<ReflogEntryRow entry={entry} onBranch={onBranch} onCheckout={onCheckout} />);

    expect(screen.getByText("abcdef1")).toBeInTheDocument();
    expect(screen.getByText("reset: moving to HEAD~1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Branch" }));
    expect(onBranch).toHaveBeenCalledWith(entry, "recovery/feat");
    fireEvent.click(screen.getByRole("button", { name: "Checkout" }));
    expect(onCheckout).toHaveBeenCalledWith(entry);
  });
});
