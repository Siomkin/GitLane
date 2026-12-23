import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useUi } from "@/store/ui";
import { AvatarSeedPicker } from "./AvatarSeedPicker";

describe("AvatarSeedPicker", () => {
  afterEach(() => {
    useUi.setState({
      commitAvatarStyle: "initials",
      commitAvatarSeed: "",
      identityAvatarSeeds: {},
    });
  });

  it("opens a popover, edits/randomizes/resets a per-identity seed", async () => {
    useUi.setState({ commitAvatarStyle: "lorelei" });
    render(<AvatarSeedPicker email="Alice@Example.com" name="Alice" />);
    const trigger = screen.getByRole("button", { name: "Seed" });
    fireEvent.click(trigger);

    const input = screen.getByRole("textbox", { name: "Custom avatar seed" });

    await waitFor(() => {
      const previewImg = screen.getByTestId("avatar-seed-preview").querySelector("img");
      expect(previewImg?.getAttribute("src")?.startsWith("data:image/svg+xml")).toBe(true);
    });

    fireEvent.change(input, { target: { value: "my-look" } });
    expect(useUi.getState().identityAvatarSeeds).toEqual({
      "alice@example.com": "my-look",
    });

    fireEvent.click(screen.getByRole("button", { name: "Randomize avatar seed" }));
    expect(useUi.getState().identityAvatarSeeds["alice@example.com"]).toMatch(/^[0-9a-f]{8}$/);

    fireEvent.click(screen.getByRole("button", { name: "Reset to default" }));
    expect(useUi.getState().identityAvatarSeeds).toEqual({});
  });

  it("shows a brief note when the active avatar style is Initials", () => {
    useUi.setState({ commitAvatarStyle: "initials" });
    render(<AvatarSeedPicker email="alice@example.com" name="Alice" />);
    fireEvent.click(screen.getByRole("button", { name: "Seed" }));
    expect(
      screen.getByText(
        "Takes effect when a procedural avatar style is selected in General → Commit nodes.",
      ),
    ).toBeInTheDocument();
  });

  it("preserves spaces while typing multi-word seeds and normalizes the stored value", () => {
    useUi.setState({ commitAvatarStyle: "thumbs" });
    render(<AvatarSeedPicker email="alice@example.com" name="Alice" />);
    fireEvent.click(screen.getByRole("button", { name: "Seed" }));

    const input = screen.getByRole("textbox", { name: "Custom avatar seed" });
    fireEvent.change(input, { target: { value: "my" } });
    expect(input).toHaveValue("my");
    fireEvent.change(input, { target: { value: "my " } });
    expect(input).toHaveValue("my ");
    fireEvent.change(input, { target: { value: "my avatar" } });
    expect(input).toHaveValue("my avatar");
    expect(useUi.getState().identityAvatarSeeds).toEqual({
      "alice@example.com": "my avatar",
    });
  });
});
