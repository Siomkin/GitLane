import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRepo } from "@/store/repo";
import { ReviewStatusFooter } from "./ReviewStatusFooter";

const setDiffWhitespace = vi.fn();
const setDiffWholeFile = vi.fn();
const original = useRepo.getState();

beforeEach(() => useRepo.setState({ setDiffWhitespace, setDiffWholeFile }));
afterEach(() => {
  useRepo.setState({ setDiffWhitespace: original.setDiffWhitespace, setDiffWholeFile: original.setDiffWholeFile });
  vi.clearAllMocks();
});

describe("ReviewStatusFooter", () => {
  it("renders nothing without notices", () => {
    const { container } = render(<ReviewStatusFooter notices={[null, false, undefined]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("joins the notices once each and offers no action by default", () => {
    render(<ReviewStatusFooter notices={["Too long", null, "Truncated", "Truncated"]} />);
    expect(screen.getByTestId("review-status-footer")).toHaveTextContent("Too long · Truncated");
    expect(screen.getAllByText("Truncated")).toHaveLength(1);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("picks one action: full diff, then whitespace, then Changes mode", () => {
    const onShowFull = vi.fn();
    const { rerender } = render(
      <ReviewStatusFooter notices={["n"]} onShowFull={onShowFull} whitespaceIgnored needsChangesMode />,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(onShowFull).toHaveBeenCalledOnce();

    rerender(<ReviewStatusFooter notices={["n"]} whitespaceIgnored needsChangesMode />);
    fireEvent.click(screen.getByRole("button", { name: "Show whitespace" }));
    expect(setDiffWhitespace).toHaveBeenCalledWith("none");

    rerender(<ReviewStatusFooter notices={["n"]} needsChangesMode />);
    fireEvent.click(screen.getByRole("button", { name: "Switch to Changes" }));
    expect(setDiffWholeFile).toHaveBeenCalledWith(false);
  });
});
