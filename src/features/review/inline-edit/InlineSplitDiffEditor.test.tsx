import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { isMac } from "@/lib/platform";
import { useRepo } from "@/store/repo";
import { InlineSplitDiffEditor } from "./InlineSplitDiffEditor";

it("keeps the baseline read-only, highlights edits and routes save to the shared draft", async () => {
  const initial = useRepo.getState();
  const saveFileEdit = vi.fn();
  const closeInlineDiffEdit = vi.fn();
  useRepo.setState({
    saveFileEdit,
    closeInlineDiffEdit,
    fileView: {
      path: "a.txt", surface: "diff", baseline: "before", loading: false, error: null,
      content: { text: "before", size: 6, binary: false, truncated: false, expectedState: "s" },
      edit: { draft: "before", baseSize: 6, baseExpectedState: "s", saving: false, error: null },
    },
  });
  const result = render(<InlineSplitDiffEditor />);
  try {
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "after" } });
    expect(useRepo.getState().fileView?.edit?.draft).toBe("after");
    await waitFor(() => expect(screen.getByText("before").closest(".bg-rose-500\\/15")).toBeTruthy());
    fireEvent.keyDown(input, { code: "KeyS", metaKey: isMac, ctrlKey: !isMac });
    expect(saveFileEdit).toHaveBeenCalledOnce();

    // Independent horizontal scroll on the baseline pane survives edits on the right.
    const leftPane = screen.getByText("before").closest("div.overflow-auto") as HTMLDivElement;
    leftPane.scrollLeft = 120;
    fireEvent.change(input, { target: { value: "after more" } });
    expect(leftPane.scrollLeft).toBe(120);

    fireEvent.keyDown(input, { key: "Escape", keyCode: 229 }); // cancels an IME composition
    expect(closeInlineDiffEdit).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(closeInlineDiffEdit).toHaveBeenCalledOnce();
  } finally {
    result.unmount();
    useRepo.setState(initial, true);
  }
});
