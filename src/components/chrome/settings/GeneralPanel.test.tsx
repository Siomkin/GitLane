import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useLanguageSync } from "@/hooks/useResolvedLanguage";
import { useUi } from "@/store/ui";
import { GeneralPanel } from "./GeneralPanel";

function GeneralPanelWithLanguageSync() {
  useLanguageSync();
  return <GeneralPanel />;
}

beforeEach(() => {
  useUi.setState({
    showCommitNodeIcons: true,
    commitAvatarStyle: "initials",
    commitAvatarSeed: "",
    identityAvatarSeeds: {},
    language: "system",
  });
});

describe("GeneralPanel commit-node preference", () => {
  it("defaults to icons and persists the classic-dot choice", () => {
    expect(useUi.getInitialState().showCommitNodeIcons).toBe(true);
    render(<GeneralPanel />);
    const toggle = screen.getByRole("switch", { name: "Show commit icons" });
    expect(toggle).toHaveAttribute("aria-checked", "true");

    fireEvent.click(toggle);

    expect(useUi.getState().showCommitNodeIcons).toBe(false);
    expect(toggle).toHaveAttribute("aria-checked", "false");
    const persisted = JSON.parse(localStorage.getItem("gitlane.ui") ?? "{}") as {
      state?: { showCommitNodeIcons?: boolean };
    };
    expect(persisted.state?.showCommitNodeIcons).toBe(false);
  });

  it("lets users choose a procedural style, edit/randomize/clear the global seed, and disables controls appropriately", async () => {
    render(<GeneralPanel />);
    const styleSelect = screen.getByRole("combobox", { name: "Commit avatar style" });
    const seedInput = screen.getByRole("textbox", { name: "Global avatar seed" });
    const randomBtn = screen.getByRole("button", { name: "Randomize avatar seed" });

    // Under default Initials, style is enabled, the 4x2 grid is collapsed, and global seed controls are disabled.
    expect(styleSelect).toHaveValue("initials");
    expect(styleSelect).not.toBeDisabled();
    expect(screen.queryByTestId("commit-avatar-style-grid")).toBeNull();
    expect(seedInput).toBeDisabled();
    expect(randomBtn).toBeDisabled();

    // Selecting Thumbs reveals the 4x2 style grid, enables global seed controls, and renders a live SVG preview.
    fireEvent.change(styleSelect, { target: { value: "thumbs" } });
    expect(useUi.getState().commitAvatarStyle).toBe("thumbs");
    expect(screen.getByTestId("commit-avatar-style-grid")).toBeInTheDocument();
    expect(seedInput).not.toBeDisabled();
    expect(randomBtn).not.toBeDisabled();

    // Clicking a style card in the 4x2 grid switches the active style directly.
    fireEvent.click(
      within(screen.getByTestId("commit-avatar-style-grid")).getByRole("button", {
        name: "Identicon",
      }),
    );
    expect(useUi.getState().commitAvatarStyle).toBe("identicon");
    expect(styleSelect).toHaveValue("identicon");

    // Clicking "Settings → Identities" routes to the Identities tab.
    fireEvent.click(screen.getByRole("button", { name: "Settings → Identities" }));
    expect(useUi.getState().settingsTab).toBe("identities");

    await waitFor(() => {
      const previewImg = screen
        .getByTestId("commit-avatar-style-preview")
        .querySelector("img");
      expect(previewImg?.getAttribute("src")?.startsWith("data:image/svg+xml")).toBe(true);
    });

    // Entering a custom global seed persists it and shows the Clear button.
    fireEvent.change(seedInput, { target: { value: "team-a" } });
    expect(useUi.getState().commitAvatarSeed).toBe("team-a");
    const persisted = JSON.parse(localStorage.getItem("gitlane.ui") ?? "{}") as {
      state?: { commitAvatarStyle?: string; commitAvatarSeed?: string };
    };
    expect(persisted.state?.commitAvatarStyle).toBe("identicon");
    expect(persisted.state?.commitAvatarSeed).toBe("team-a");

    // Clearing restores empty seed.
    fireEvent.click(screen.getByRole("button", { name: "Clear avatar seed" }));
    expect(useUi.getState().commitAvatarSeed).toBe("");

    // Randomizing populates a non-empty seed.
    fireEvent.click(randomBtn);
    expect(useUi.getState().commitAvatarSeed).toMatch(/^[0-9a-f]{8}$/);

    // Turning Commit icons off disables both style and seed controls.
    fireEvent.click(screen.getByRole("switch", { name: "Show commit icons" }));
    expect(styleSelect).toBeDisabled();
    expect(seedInput).toBeDisabled();
    expect(randomBtn).toBeDisabled();
  });
});

describe("GeneralPanel language selector", () => {
  it("lists System (Auto) and native autonyms, persists the selection, and live-switches", async () => {
    render(<GeneralPanelWithLanguageSync />);

    const select = screen.getByRole("combobox", { name: "Language" });
    expect(select).toHaveValue("system");
    const options = within(select).getAllByRole("option") as HTMLOptionElement[];
    expect(options.map((option) => [option.value, option.textContent])).toEqual([
      ["system", "System (Auto)"],
      ["de", "Deutsch"],
      ["en", "English"],
      ["es", "Español"],
      ["fr", "Français"],
      ["ru", "Русский"],
      ["ja", "日本語"],
      ["zh-CN", "简体中文"],
    ]);

    fireEvent.change(select, { target: { value: "zh-CN" } });

    expect(useUi.getState().language).toBe("zh-CN");
    const persisted = JSON.parse(localStorage.getItem("gitlane.ui") ?? "{}") as {
      state?: { language?: string };
    };
    expect(persisted.state?.language).toBe("zh-CN");

    await waitFor(() => {
      expect(screen.getByText("通用")).toBeInTheDocument();
      expect(screen.getByText("外观与布局偏好设置。")).toBeInTheDocument();
      expect(document.documentElement.lang).toBe("zh-CN");
    });

    // Native autonyms stay recognizable even when switched to Simplified Chinese.
    expect(screen.getByRole("option", { name: "跟随系统（自动）" })).toHaveValue("system");
    expect(screen.getByRole("option", { name: "English" })).toHaveValue("en");
    expect(screen.getByRole("option", { name: "简体中文" })).toHaveValue("zh-CN");
  });
});
