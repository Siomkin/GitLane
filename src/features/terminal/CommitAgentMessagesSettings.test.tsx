import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { isMac } from "@/lib/platform";
import { ShortcutId, formatShortcut } from "@/lib/shortcuts";
import { DEFAULT_COMMIT_AGENT_MESSAGES, useCommitAgentMessages } from "@/store/commitAgentMessages";
import { useUi } from "@/store/ui";
import { CommitAgentMessagesSettings } from "./CommitAgentMessagesSettings";

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue(DEFAULT_COMMIT_AGENT_MESSAGES);
  useCommitAgentMessages.setState({
    messages: DEFAULT_COMMIT_AGENT_MESSAGES,
    loading: false,
    error: null,
  });
  useUi.setState({ shortcutOverrides: {} });
});

describe("CommitAgentMessagesSettings shortcut hints", () => {
  it("shows the default AI actions shortcut, updates live on rebind, and switches to unbound copy when unassigned", () => {
    render(<CommitAgentMessagesSettings />);

    const defaultChord = formatShortcut(ShortcutId.AiActions, isMac);
    expect(screen.getByText((text) => text.includes(defaultChord))).toBeInTheDocument();

    const customOverrides = { [ShortcutId.AiActions]: { mod: true, alt: true, code: "KeyK" } };
    const customChord = formatShortcut(ShortcutId.AiActions, isMac, customOverrides);
    act(() => {
      useUi.setState({ shortcutOverrides: customOverrides });
    });
    expect(screen.getByText((text) => text.includes(customChord))).toBeInTheDocument();
    expect(screen.queryByText((text) => text.includes(defaultChord))).not.toBeInTheDocument();

    act(() => {
      useUi.setState({ shortcutOverrides: { [ShortcutId.AiActions]: null } });
    });
    expect(
      screen.getByText(/Commands in the popup from the commit \/ WIP menu and Review all\./),
    ).toBeInTheDocument();
    expect(screen.queryByText((text) => text.includes(customChord))).not.toBeInTheDocument();
  });
});
