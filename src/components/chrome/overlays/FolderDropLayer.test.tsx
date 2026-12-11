import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const useOsFolderDropMock = vi.hoisted(() => vi.fn<() => boolean>());
vi.mock("@/hooks/useOsFolderDrop", () => ({
  useOsFolderDrop: () => useOsFolderDropMock(),
}));

import { FolderDropLayer } from "./FolderDropLayer";

describe("FolderDropLayer", () => {
  it("renders nothing while no OS drag is active", () => {
    useOsFolderDropMock.mockReturnValue(false);
    const { container } = render(<FolderDropLayer />);
    expect(container.firstElementChild).toBeNull();
  });

  it("mounts FolderDropOverlay while an OS drag hovers the window", () => {
    useOsFolderDropMock.mockReturnValue(true);
    render(<FolderDropLayer />);
    expect(screen.getByText("Drop to open the folder as a repository")).toBeInTheDocument();
  });
});
