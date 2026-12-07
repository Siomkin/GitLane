import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

vi.mock("./App", () => ({
  default: () => {
    throw new Error("shell exploded");
  },
}));

import { Root } from "./Root";
import { useUi } from "./store/ui";

describe("Root", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useUi.setState({ language: "system" });
  });

  it("shows a Reload screen instead of a blank window when the app shell throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(<Root />);

    expect(screen.getByRole("alert")).toHaveTextContent("GitLane hit an error.");
    expect(screen.getByRole("alert")).toHaveTextContent("shell exploded");
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
  });

  it("paints the crash screen dark when the dark theme is selected", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    useUi.setState({ theme: "dark" });

    render(<Root />);

    expect(screen.getByRole("alert").closest(".dark")).not.toBeNull();
  });

  it("localizes the crash screen and updates document lang when zh-CN is active", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    useUi.setState({ language: "zh-CN" });

    render(<Root />);

    await waitFor(() => {
      expect(document.documentElement.lang).toBe("zh-CN");
      expect(screen.getByRole("alert")).toHaveTextContent("GitLane 遇到了错误。");
      expect(screen.getByRole("alert")).toHaveTextContent("shell exploded");
      expect(screen.getByRole("button", { name: "重新加载" })).toBeInTheDocument();
    });
  });
});
