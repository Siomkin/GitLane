import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DIALOG_LAYER, ModalFrame } from "@/components/chrome/overlays/dialogs/frame";
import type { AcpAdapter, AcpAgent } from "@/lib/api";
import { AgentOverflowMenu } from "./AgentOverflowMenu";

const agent: AcpAgent = {
  id: "a",
  name: "Codex",
  command: "codex",
  model: "",
  config: {},
  description: "",
  enabled: true,
  available: true,
};
const adapter: AcpAdapter = {
  id: "codex",
  name: "Codex",
  command: "codex",
  install: "npm i -g codex",
  docs: "",
  requires: "",
  available: true,
};

function setup(state: { editing: boolean; dirty: boolean }) {
  const calls = {
    onEdit: vi.fn(),
    onCollapse: vi.fn(),
    onSave: vi.fn(),
    onAddAnother: vi.fn(),
    onDelete: vi.fn(),
  };
  const onDismiss = vi.fn();
  render(
    <ModalFrame z={DIALOG_LAYER.Base} label="Settings" onDismiss={onDismiss}>
      <AgentOverflowMenu agent={agent} adapter={adapter} canAddAnother {...state} {...calls} />
    </ModalFrame>,
  );
  return { ...calls, onDismiss };
}

describe("AgentOverflowMenu", () => {
  it("stays open to confirm the copied install command, and Escape leaves Settings open", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    const { onDismiss } = setup({ editing: false, dirty: false });
    const trigger = screen.getByRole("button", { name: "Actions for Codex" });
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Copy install command" }));
    expect(writeText).toHaveBeenCalledWith("npm i -g codex");
    expect(await screen.findByRole("menuitem", { name: /copied/i })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it.each([
    { editing: false, dirty: false, runs: "onEdit" },
    { editing: true, dirty: true, runs: "onSave" },
    { editing: true, dirty: false, runs: "onCollapse" },
  ] as const)("first item runs $runs when editing=$editing, dirty=$dirty", async ({ runs, ...state }) => {
    const user = userEvent.setup();
    const calls = setup(state);
    await user.click(screen.getByRole("button", { name: "Actions for Codex" }));
    await user.click(screen.getAllByRole("menuitem")[0]);
    for (const name of ["onEdit", "onSave", "onCollapse"] as const) {
      expect(calls[name]).toHaveBeenCalledTimes(name === runs ? 1 : 0);
    }
  });
});
