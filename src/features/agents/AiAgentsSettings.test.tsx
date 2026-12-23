import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import type { AcpAdapter, AcpAgent } from "@/lib/api";
import {
  DEFAULT_COMMIT_AGENT_MESSAGES,
  useCommitAgentMessages,
} from "@/store/commitAgentMessages";
import { useAcpAgents } from "@/store/acpAgents";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";
import { AiAgentsSettings } from "./AiAgentsSettings";

const agent = (over: Partial<AcpAgent> = {}): AcpAgent => ({
  id: "claude",
  name: "Claude Code",
  command: "npx -y @agentclientprotocol/claude-agent-acp",
  model: "",
  config: {},
  description: "",
  enabled: true,
  available: true,
  ...over,
});

const adapter = (over: Partial<AcpAdapter> = {}): AcpAdapter => ({
  id: "cursor",
  name: "Cursor",
  command: "cursor-agent acp",
  install: "",
  docs: "https://cursor.com/downloads",
  requires: "The `cursor-agent` CLI, signed in.",
  available: true,
  ...over,
});

function stubBackend(agents: AcpAgent[] = [agent()], adapters: AcpAdapter[] = [adapter()]) {
  let stored = agents;
  invokeMock.mockImplementation((command: string, args?: unknown) => {
    if (command === "acp_agents_get") return Promise.resolve(stored);
    if (command === "acp_agents_set") {
      stored = (args as { agents: AcpAgent[] }).agents;
      return Promise.resolve();
    }
    if (command === "acp_agents_reset") {
      stored = agents;
      return Promise.resolve(stored);
    }
    if (command === "acp_adapters") return Promise.resolve(adapters);
    if (command === "acp_probe")
      return Promise.resolve({
        agentName: "Agent",
        agentVersion: "1",
        currentModelId: "m",
        models: [{ id: "m", name: "M", description: "" }],
        configOptions: [],
      });
    if (command === "commit_agent_messages_get")
      return Promise.resolve(DEFAULT_COMMIT_AGENT_MESSAGES);
    if (command === "commit_agent_messages_set") return Promise.resolve();
    return Promise.resolve();
  });
}

/** One Claude Code agent whose probe offers two models and an Effort option. */
function stubEffortProbe(configured: AcpAgent) {
  stubBackend([configured], [adapter(), adapter({ id: "claude", name: "Claude Code", command: agent().command })]);
  const backend = invokeMock.getMockImplementation()!;
  invokeMock.mockImplementation((command: string, args?: unknown) =>
    command === "acp_probe"
      ? Promise.resolve({
          agentName: "Claude",
          agentVersion: "0.66.0",
          currentModelId: "opus[1m]",
          models: [
            { id: "opus[1m]", name: "Opus", description: "" },
            { id: "haiku", name: "Haiku", description: "" },
          ],
          configOptions: [
            {
              id: "effort",
              name: "Effort",
              category: "thought_level",
              currentValue: "medium",
              options: [
                { id: "low", name: "Low", description: "" },
                { id: "high", name: "High", description: "" },
              ],
            },
          ],
        })
      : backend(command, args),
  );
}

/** Open the ⋯ menu for a configured agent row. */
function openAgentMenu(name: string) {
  fireEvent.click(screen.getByRole("button", { name: `Actions for ${name}` }));
}

beforeEach(() => {
  invokeMock.mockReset();
  useAcpAgents.setState({ agents: [agent()], loading: false, error: null, adapters: [], acpStatus: {} });
  useCommitAgentMessages.setState({
    messages: DEFAULT_COMMIT_AGENT_MESSAGES,
    loading: false,
    error: null,
  });
  useRepo.setState({
    summary: { path: "/repo", workdir: "/repo", headBranch: "main", headOid: "a", detached: false, unborn: false, isWorktree: false },
  });
  useUi.setState({ confirm: null });
});

describe("AiAgentsSettings", () => {
  it("adds a supported adapter as an agent, which is what puts it in the menus", async () => {
    // Knowing an agent is supported does nothing on its own: the Draft and
    // Describe menus list the user's *agents*, so the catalogue needs a way
    // across.
    stubBackend();
    render(<AiAgentsSettings />);

    fireEvent.click(await screen.findByRole("button", { name: "Add" }));

    const names = screen.getAllByLabelText("Agent name").map((i) => (i as HTMLInputElement).value);
    expect(names).toContain("Cursor");

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("acp_agents_set", {
        agents: expect.arrayContaining([
          expect.objectContaining({ name: "Cursor", command: "cursor-agent acp" }),
        ]),
      }),
    );
    expect(screen.queryByRole("button", { name: "Save agents" })).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Save Cursor" })).toBeDisabled();
  });

  it("names a second agent for the same adapter distinctly", async () => {
    // Two agents on one adapter is how two models stay a click apart, and the
    // menus list agents by name. "Add another profile" lives on the row menu.
    stubBackend();
    render(<AiAgentsSettings />);

    fireEvent.click(await screen.findByRole("button", { name: "Add" }));
    expect(await screen.findByLabelText("Agent name")).toHaveValue("Cursor");
    openAgentMenu("Cursor");
    fireEvent.click(screen.getByRole("menuitem", { name: "Add another profile" }));

    expect(screen.getByLabelText("Agent name")).toHaveValue("Cursor 2");
    expect(screen.getByRole("button", { name: "Actions for Cursor" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actions for Cursor 2" })).toBeInTheDocument();
  });

  it("probes on expand, so the model list is there without pressing Connect", async () => {
    stubBackend();
    invokeMock.mockImplementation((command: string) => {
      if (command === "acp_agents_get") return Promise.resolve([agent()]);
      if (command === "acp_adapters")
        return Promise.resolve([adapter(), adapter({ id: "claude", name: "Claude Code", command: agent().command })]);
      if (command === "acp_probe")
        return Promise.resolve({
          agentName: "Codex",
          agentVersion: "1.1.14",
          currentModelId: "gpt-5.6-luna[medium]",
          models: [{ id: "gpt-5.6-sol[low]", name: "GPT-5.6-Sol (low)", description: "" }],
          configOptions: [],
        });
      return Promise.resolve();
    });
    render(<AiAgentsSettings />);

    openAgentMenu("Claude Code");
    fireEvent.click(screen.getByRole("menuitem", { name: "Configure…" }));

    expect(await screen.findByRole("option", { name: "GPT-5.6-Sol (low)" })).toBeInTheDocument();
  });

  it("refuses a second agent for an adapter that offers no model or effort choice", async () => {
    // Without models or thought_level options, a duplicate would be identical
    // in every respect — the only reason to have two is two pins.
    stubBackend([agent({ command: "cursor-agent acp", name: "Cursor" })]);
    useAcpAgents.setState({
      agents: [agent({ command: "cursor-agent acp", name: "Cursor" })],
      acpStatus: {
        "cursor-agent acp": {
          state: "ok",
          probe: {
            agentName: "Cursor",
            agentVersion: "1",
            currentModelId: "",
            models: [],
            configOptions: [],
          },
        },
      },
    });
    render(<AiAgentsSettings />);

    const add = await screen.findByRole("button", { name: "Added" });
    expect(add).toBeDisabled();
    expect(add).toHaveAttribute(
      "title",
      expect.stringContaining("already in your list"),
    );

    openAgentMenu("Cursor");
    const another = screen.getByRole("menuitem", { name: "Add another profile" });
    expect(another).toHaveAttribute("aria-disabled", "true");
    expect(another).toHaveAttribute("title", expect.stringContaining("offers no model or effort choice"));
  });

  it("shows Effort when the probe advertises a thought_level option", async () => {
    stubBackend();
    invokeMock.mockImplementation((command: string) => {
      if (command === "acp_agents_get") return Promise.resolve([agent()]);
      if (command === "acp_adapters")
        return Promise.resolve([adapter(), adapter({ id: "claude", name: "Claude Code", command: agent().command })]);
      if (command === "acp_probe")
        return Promise.resolve({
          agentName: "Claude",
          agentVersion: "0.66.0",
          currentModelId: "opus[1m]",
          models: [
            { id: "opus[1m]", name: "Opus", description: "" },
            { id: "haiku", name: "Haiku", description: "" },
          ],
          configOptions: [
            {
              id: "effort",
              name: "Effort",
              category: "thought_level",
              currentValue: "medium",
              options: [
                { id: "low", name: "Low", description: "" },
                { id: "high", name: "High", description: "" },
              ],
            },
          ],
        });
      if (command === "commit_agent_messages_get")
        return Promise.resolve(DEFAULT_COMMIT_AGENT_MESSAGES);
      return Promise.resolve();
    });
    render(<AiAgentsSettings />);

    openAgentMenu("Claude Code");
    fireEvent.click(screen.getByRole("menuitem", { name: "Configure…" }));

    expect(await screen.findByRole("combobox", { name: "Effort" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "High" })).toBeInTheDocument();
  });

  it("saves a picked model and drops a config pin reset to the adapter default", async () => {
    stubEffortProbe(agent({ model: "opus[1m]", config: { effort: "high" } }));
    render(<AiAgentsSettings />);

    openAgentMenu("Claude Code");
    fireEvent.click(screen.getByRole("menuitem", { name: "Configure…" }));
    const effort = await screen.findByRole("combobox", { name: "Effort" });
    fireEvent.change(effort, { target: { value: "low" } });
    fireEvent.change(effort, { target: { value: "" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Model" }), { target: { value: "haiku" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Claude Code" }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("acp_agents_set", {
        agents: [expect.objectContaining({ model: "haiku", config: {} })],
      }),
    );
  });

  it("clears the model and config pins when the adapter changes", async () => {
    stubEffortProbe(agent({ model: "opus[1m]", config: { effort: "high" } }));
    render(<AiAgentsSettings />);

    openAgentMenu("Claude Code");
    fireEvent.click(screen.getByRole("menuitem", { name: "Configure…" }));
    await screen.findByRole("combobox", { name: "Effort" });
    fireEvent.change(screen.getByRole("combobox", { name: "Adapter" }), { target: { value: "cursor" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Claude Code" }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("acp_agents_set", {
        agents: [expect.objectContaining({ command: "cursor-agent acp", model: "", config: {} })],
      }),
    );
  });

  it("uses a searchable model picker when the adapter returns many models", async () => {
    stubBackend();
    const models = Array.from({ length: 12 }, (_, i) => ({
      id: `model-${i}`,
      name: `Model ${i}`,
      description: "",
    }));
    invokeMock.mockImplementation((command: string) => {
      if (command === "acp_agents_get") return Promise.resolve([agent()]);
      if (command === "acp_adapters")
        return Promise.resolve([adapter(), adapter({ id: "claude", name: "Claude Code", command: agent().command })]);
      if (command === "acp_probe")
        return Promise.resolve({
          agentName: "Cursor",
          agentVersion: "1",
          currentModelId: "model-0",
          models,
          configOptions: [],
        });
      if (command === "commit_agent_messages_get")
        return Promise.resolve(DEFAULT_COMMIT_AGENT_MESSAGES);
      return Promise.resolve();
    });
    render(<AiAgentsSettings />);

    openAgentMenu("Claude Code");
    fireEvent.click(screen.getByRole("menuitem", { name: "Configure…" }));

    const picker = await screen.findByRole("combobox", { name: "Model" });
    fireEvent.focus(picker);
    fireEvent.change(picker, { target: { value: "Model 11" } });
    expect(await screen.findByRole("option", { name: "Model 11" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Model 0" })).not.toBeInTheDocument();
  });

  it("offers Cursor effort variants as selectable models from --list-models", async () => {
    // ACP only advertises one preset per model; the CLI list has low/medium/high
    // × fast as separate ids, so changing effort means picking a different model.
    stubBackend([
      agent({
        command: "cursor-agent acp",
        model: "cursor-grok-4.5-high",
      }),
    ]);
    invokeMock.mockImplementation((command: string) => {
      if (command === "acp_agents_get")
        return Promise.resolve([
          agent({
            command: "cursor-agent acp",
            model: "cursor-grok-4.5-high",
          }),
        ]);
      if (command === "acp_adapters")
        return Promise.resolve([
          adapter({ id: "cursor", name: "Cursor", command: "cursor-agent acp" }),
        ]);
      if (command === "acp_probe")
        return Promise.resolve({
          agentName: "Cursor",
          agentVersion: "1",
          currentModelId: "grok-4.5[effort=high,fast=true]",
          models: [
            { id: "cursor-grok-4.5-low", name: "Cursor Grok 4.5 Low", description: "" },
            { id: "cursor-grok-4.5-high", name: "Cursor Grok 4.5", description: "" },
            {
              id: "cursor-grok-4.5-high-fast",
              name: "Cursor Grok 4.5 Fast",
              description: "",
            },
          ],
          configOptions: [],
        });
      if (command === "commit_agent_messages_get")
        return Promise.resolve(DEFAULT_COMMIT_AGENT_MESSAGES);
      return Promise.resolve();
    });
    render(<AiAgentsSettings />);

    openAgentMenu("Claude Code");
    fireEvent.click(screen.getByRole("menuitem", { name: "Configure…" }));

    const model = await screen.findByRole("combobox", { name: "Model" });
    expect(model).toHaveValue("cursor-grok-4.5-high");
    expect(screen.getByRole("option", { name: "Cursor Grok 4.5 Low" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Cursor Grok 4.5 Fast" })).toBeInTheDocument();
    // No separate read-only Effort control — variants live in the model list.
    expect(screen.queryByText("Effort")).not.toBeInTheDocument();
  });

  it("shows baked-in effort chips when the adapter locks them into the model id", async () => {
    stubBackend([
      agent({
        command: "cursor-agent acp",
        model: "grok-4.5[effort=high,fast=true]",
      }),
    ]);
    invokeMock.mockImplementation((command: string) => {
      if (command === "acp_agents_get")
        return Promise.resolve([
          agent({
            command: "cursor-agent acp",
            model: "grok-4.5[effort=high,fast=true]",
          }),
        ]);
      if (command === "acp_adapters")
        return Promise.resolve([adapter(), adapter({ id: "claude", name: "Claude Code", command: agent().command })]);
      if (command === "acp_probe")
        return Promise.resolve({
          agentName: "Cursor",
          agentVersion: "1",
          currentModelId: "grok-4.5[effort=high,fast=true]",
          models: [
            {
              id: "grok-4.5[effort=high,fast=true]",
              name: "grok-4.5",
              description: "",
            },
          ],
          configOptions: [],
        });
      if (command === "commit_agent_messages_get")
        return Promise.resolve(DEFAULT_COMMIT_AGENT_MESSAGES);
      return Promise.resolve();
    });
    render(<AiAgentsSettings />);

    openAgentMenu("Claude Code");
    fireEvent.click(screen.getByRole("menuitem", { name: "Configure…" }));

    expect(await screen.findByText("Effort")).toBeInTheDocument();
    expect(screen.getByText("high")).toBeInTheDocument();
    expect(screen.getByText("Fast")).toBeInTheDocument();
    expect(screen.getByText("true")).toBeInTheDocument();
  });

  it("keeps the row Save disabled until that row changes, and requires a name", async () => {
    stubBackend();
    render(<AiAgentsSettings />);

    openAgentMenu("Claude Code");
    fireEvent.click(screen.getByRole("menuitem", { name: "Configure…" }));

    const save = await screen.findByRole("button", { name: "Save Claude Code" });
    expect(save).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "" } });
    expect(save).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Renamed" } });
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("acp_agents_set", {
        agents: [expect.objectContaining({ name: "Renamed" })],
      }),
    );
    expect(screen.queryByLabelText("Agent name")).not.toBeInTheDocument();
  });

  it("saves an enable toggle immediately, without the row editor", async () => {
    stubBackend();
    render(<AiAgentsSettings />);

    fireEvent.click(await screen.findByRole("switch", { name: "Disable Claude Code" }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("acp_agents_set", {
        agents: [expect.objectContaining({ name: "Claude Code", enabled: false })],
      }),
    );
  });

  it("cancels an in-progress rename without writing", async () => {
    stubBackend();
    render(<AiAgentsSettings />);

    openAgentMenu("Claude Code");
    fireEvent.click(screen.getByRole("menuitem", { name: "Configure…" }));
    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Throw this away" } });
    fireEvent.click(screen.getByRole("button", { name: /^Cancel / }));

    expect(screen.queryByLabelText("Agent name")).not.toBeInTheDocument();
    expect(invokeMock).not.toHaveBeenCalledWith("acp_agents_set", expect.anything());
    expect(screen.getByText("Claude Code")).toBeVisible();
  });

  it("explains itself when nothing is configured yet", async () => {
    stubBackend([], []);
    useAcpAgents.setState({ agents: [] });
    render(<AiAgentsSettings />);

    expect(await screen.findByText(/No AI agents yet/)).toBeVisible();
  });

  it("folds the catalogue behind Ready / Needs install tabs with search", async () => {
    stubBackend(
      [],
      [
        adapter({ id: "cursor", name: "Cursor", available: true }),
        adapter({
          id: "goose",
          name: "Goose",
          command: "goose",
          available: false,
          install: "brew install block-goose-cli",
          requires: "Block's goose CLI.",
        }),
      ],
    );
    useAcpAgents.setState({ agents: [] });
    render(<AiAgentsSettings />);

    expect(await screen.findByText("ADD AN AGENT")).toBeVisible();
    expect(screen.getByRole("tab", { name: /Ready to use/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Cursor")).toBeVisible();

    fireEvent.click(screen.getByRole("tab", { name: /Needs install/ }));
    expect(screen.getByText("Goose")).toBeVisible();
    expect(screen.getByRole("button", { name: "Copy install" })).toBeVisible();

    fireEvent.change(screen.getByLabelText("Search agents"), { target: { value: "nope" } });
    expect(screen.getByText(/No agents match that search/)).toBeVisible();
  });

  it("does not call an npx-launched agent Ready before it has ever run", async () => {
    // `npx` is on every machine with Node, so PATH said "Ready" for adapters
    // that had never been fetched — the row was green and the first click
    // failed. A CLI that *is* the adapter keeps the green.
    const npx = agent({ id: "a", name: "Claude Code" });
    const cursor = agent({ id: "b", name: "Cursor", command: "cursor-agent acp" });
    stubBackend([npx, cursor], []);
    useAcpAgents.setState({ agents: [npx, cursor], adapters: [] });
    render(<AiAgentsSettings />);

    expect(await screen.findByRole("img", { name: "Not checked" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Ready" })).toBeInTheDocument();
  });

  it("puts the install command in the open row, not only in the ⋯ menu", async () => {
    // The one moment it is needed is a launch that just failed, and until now
    // that moment showed an error with nothing runnable next to it.
    const claude = adapter({
      id: "claude",
      name: "Claude Code",
      command: agent().command,
      install: "npm i -g @agentclientprotocol/claude-agent-acp",
    });
    stubBackend([agent()], [claude]);
    invokeMock.mockImplementation((command: string) => {
      if (command === "acp_agents_get") return Promise.resolve([agent()]);
      if (command === "acp_adapters") return Promise.resolve([claude]);
      if (command === "acp_probe") return Promise.reject(new Error("`npx` was not found on PATH."));
      if (command === "commit_agent_messages_get")
        return Promise.resolve(DEFAULT_COMMIT_AGENT_MESSAGES);
      return Promise.resolve();
    });
    render(<AiAgentsSettings />);

    openAgentMenu("Claude Code");
    fireEvent.click(screen.getByRole("menuitem", { name: "Configure…" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("`npx` was not found on PATH.");
    expect(screen.getByText("npm i -g @agentclientprotocol/claude-agent-acp")).toBeVisible();
    expect(screen.getByRole("button", { name: "Copy" })).toBeVisible();
  });

  it("still checks an adapter with no repository open", async () => {
    // These settings are global, so gating the probe on an open repo made
    // Connect a button that silently did nothing — the state a new user is in.
    const claude = adapter({ id: "claude", name: "Claude Code", command: agent().command });
    stubBackend([agent()], [claude]);
    useRepo.setState({ summary: undefined });
    render(<AiAgentsSettings />);

    openAgentMenu("Claude Code");
    fireEvent.click(screen.getByRole("menuitem", { name: "Configure…" }));

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "acp_probe",
        expect.objectContaining({ agentCommand: agent().command, path: "" }),
      ),
    );
  });

  it("marks the first enabled agent as DEFAULT", async () => {
    stubBackend([
      agent({ id: "a", name: "First", enabled: true }),
      agent({ id: "b", name: "Second", enabled: true, command: "cursor-agent acp" }),
    ]);
    useAcpAgents.setState({
      agents: [
        agent({ id: "a", name: "First", enabled: true }),
        agent({ id: "b", name: "Second", enabled: true, command: "cursor-agent acp" }),
      ],
    });
    render(<AiAgentsSettings />);

    const defaultBadges = await screen.findAllByText("DEFAULT");
    expect(defaultBadges).toHaveLength(1);
    expect(screen.getByText("First")).toBeVisible();
    expect(screen.getByText("Second")).toBeVisible();
  });
});
