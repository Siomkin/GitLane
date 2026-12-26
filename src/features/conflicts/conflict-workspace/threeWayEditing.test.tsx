// The three-way and side-by-side views driven through the real workspace: what each control does
// to the text that ends up staged.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

import { ConflictWorkspace } from "./ConflictWorkspace";
import { useRepo } from "@/store/repo";
import { useUi } from "@/store/ui";

// Yours added "left", Theirs added "right", and both changed "one" and "two".
const hunk = (ours: string, theirs: string) => `<<<<<<< HEAD\n${ours}\n=======\n${theirs}\n>>>>>>> feat\n`;
const FILE = {
  path: "a.txt",
  binary: false,
  tooLarge: false,
  content: `left\ntop\n${hunk("one ours", "one theirs")}mid\n${hunk("two ours", "two theirs")}end\nright\n`,
  base: "top\none\nmid\ntwo\nend\n" as string | null,
  ours: "left\ntop\none ours\nmid\ntwo ours\nend\n",
  theirs: "top\none theirs\nmid\ntwo theirs\nend\nright\n",
};
const resolveConflictFile = vi.fn(async (_file: string, _text: string) => true);

const button = (name: string | RegExp, nth = 0) => screen.getAllByRole("button", { name })[nth];
const click = (name: string | RegExp, nth = 0) => fireEvent.click(button(name, nth));
const type = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const view = (name: string) => {
  click(/^View:/);
  fireEvent.click(screen.getByRole("menuitemradio", { name }));
};
const flush = () => act(async () => {});

async function open(file = FILE) {
  invokeMock.mockImplementation((cmd: string) => Promise.resolve(cmd === "conflict_file" ? { ...file } : null));
  render(<ConflictWorkspace />);
  await flush();
}

async function staged() {
  click(/^Mark resolved &/);
  await flush();
  return resolveConflictFile.mock.calls[0]?.[1];
}

beforeEach(() => {
  resolveConflictFile.mockClear();
  useUi.setState({ conflictMinimized: null, conflictTarget: null, conflictListCollapsed: false, conflictView: "three-way" });
  useRepo.setState({
    summary: {
      path: "/repo",
      workdir: "/repo",
      headBranch: "main",
      headOid: "x",
      detached: false,
      unborn: false,
      isWorktree: false,
    },
    operation: {
      kind: "merge",
      canSkip: false,
      files: [{ path: "a.txt", kind: "text", deletedSide: "", resolved: false }],
    },
    resolveConflictFile,
  });
});

describe("three-way editing", () => {
  it("applies an added line from its own button", async () => {
    await open();
    click("Apply");
    click("Accept Yours");
    click("Accept Yours");
    click("Ignore this change from Theirs");
    expect(await staged()).toBe("left\ntop\none ours\nmid\ntwo ours\nend\n");
  });

  it("needs every one-side change applied or ignored before staging", async () => {
    await open();
    click("Accept Yours");
    click("Accept Theirs");
    expect(button(/^Mark resolved &/)).toBeDisabled();

    click("Apply this change from Yours");
    click("Ignore this change from Theirs");
    expect(await staged()).toBe("left\ntop\none ours\nmid\ntwo theirs\nend\n");
  });

  it("takes one side everywhere but leaves the other side's changes to the user", async () => {
    await open();
    click(/^All Left/);
    expect(button(/^Mark resolved &/)).toBeDisabled();
    click(/^Apply non-conflicting \(1\)/);
    expect(await staged()).toBe("left\ntop\none ours\nmid\ntwo ours\nend\nright\n");
  });

  it("takes Theirs everywhere", async () => {
    await open();
    click(/All Right/);
    expect(screen.getByText("2 of 2 conflicts resolved")).toBeInTheDocument();
  });

  it("ignoring a side of a conflict keeps the other one", async () => {
    await open();
    click(/^Apply non-conflicting/);
    click("Ignore Yours (keeps Theirs)");
    click("Both");
    expect(await staged()).toBe("left\ntop\none theirs\nmid\ntwo ours\ntwo theirs\nend\nright\n");
  });

  it("stages lines typed in and around the conflicts", async () => {
    await open();
    click(/^Apply non-conflicting/);
    type("Conflict 1 result", "one merged\none more");
    type("Conflict 2 result", "");
    type("Result lines 2 to 2", "top edited");
    expect(await staged()).toBe("left\ntop edited\none merged\none more\nmid\nend\nright\n");
  });

  it("undoes a typed line, an applied change and a conflict", async () => {
    await open();
    click(/^Apply non-conflicting/);
    click("Accept Yours");
    type("Result lines 2 to 2", "top edited");
    // Typing git's own text back is not an edit any more.
    type("Result lines 2 to 2", "top");
    while (screen.queryAllByRole("button", { name: "Undo" }).length > 0) click("Undo");
    expect(button(/^Apply non-conflicting \(2\)/)).toBeInTheDocument();
    expect(screen.getByText("0 of 2 conflicts resolved")).toBeInTheDocument();
  });

  it("shows the ancestor of the conflict the user moves to", async () => {
    await open();
    click("Base");
    const drawer = screen.getByRole("region", { name: "Common ancestor" });
    expect(drawer).toHaveTextContent(/Conflict 1 of 2.*one$/);
    click("Next conflict");
    expect(drawer).toHaveTextContent(/Conflict 2 of 2.*two$/);
    click("Hide the common ancestor");
    expect(drawer).not.toBeInTheDocument();
  });

  it("says when both sides added the file", async () => {
    await open({
      ...FILE,
      base: null,
      content: hunk("one ours", "one theirs"),
      ours: "one ours\n",
      theirs: "one theirs\n",
    });
    click("Base");
    expect(screen.getByText(/Both sides added this file/)).toBeInTheDocument();
  });

  it("keeps decisions when switching to Inline and back", async () => {
    await open();
    click("Accept Yours");
    view("Inline");
    expect(screen.getByText("1 of 2 conflicts resolved")).toBeInTheDocument();
    click("Undo");
    click(/Current \(ours\)/);
    view("3-Way");
    expect(screen.getByTitle(/Conflict 1 resolved · took Yours/)).toBeInTheDocument();
  });

  it("keeps a pending change read-only until it is applied or ignored", async () => {
    // Theirs changed "end" to "END" away from the conflicts.
    await open({
      ...FILE,
      content: FILE.content.replace("end\nright", "gap\nEND"),
      base: "top\none\nmid\ntwo\ngap\nend\n",
      ours: "left\ntop\none ours\nmid\ntwo ours\ngap\nend\n",
      theirs: "top\none theirs\nmid\ntwo theirs\ngap\nEND\n",
    });
    expect(screen.getByDisplayValue("end")).toHaveAttribute("readonly");
    click(/^Apply non-conflicting/);
    expect(screen.getByDisplayValue("END")).not.toHaveAttribute("readonly");
  });

  it("reopens a conflict when its ancestor text is typed back", async () => {
    await open();
    type("Conflict 1 result", "onex");
    expect(screen.getByText("1 of 2 conflicts resolved")).toBeInTheDocument();
    type("Conflict 1 result", "one");
    expect(screen.getByText("0 of 2 conflicts resolved")).toBeInTheDocument();
  });

  it("keeps a blank line that was typed on and erased, until Backspace removes it", async () => {
    const blank = (text: string) => text.replace("mid\n", "\n");
    await open({
      ...FILE,
      content: blank(FILE.content),
      base: blank(FILE.base!),
      ours: blank(FILE.ours),
      theirs: blank(FILE.theirs),
    });
    click(/^Apply non-conflicting/);
    click("Accept Yours");
    click("Accept Yours");
    const line = "Result lines 4 to 4";
    type(line, "x");
    type(line, "");
    expect(screen.getByLabelText(line)).toHaveValue("");
    fireEvent.keyDown(screen.getByLabelText(line), { key: "Backspace" });
    expect(await staged()).toBe("left\ntop\none ours\ntwo ours\nend\nright\n");
  });
});

describe("side-by-side editing", () => {
  const TICK = "Toggle line selection";
  const BLOCK = "Select whole conflict block";
  const openSplit = async (file = FILE) => {
    useUi.setState({ conflictView: "split" });
    await open(file);
  };

  it("stages single lines picked from both sides, with git's one-side changes in", async () => {
    await openSplit({
      ...FILE,
      content: FILE.content.replace("one ours\n", "one ours\nextra ours\n"),
      ours: FILE.ours.replace("one ours\n", "one ours\nextra ours\n"),
    });
    // Yours' second line of conflict 1, then Theirs' line of the same conflict.
    click(TICK, 1);
    click(TICK, 3);
    click("All A", 1);
    expect(await staged()).toBe("left\ntop\nextra ours\none theirs\nmid\ntwo ours\nend\nright\n");
  });

  it("shares its picks with 3-Way, and reopens a conflict once nothing is ticked", async () => {
    await openSplit();
    click(TICK, 0);
    view("3-Way");
    expect(screen.getByTitle(/Conflict 1 resolved · took Yours/)).toBeInTheDocument();
    view("Side by side");
    click(BLOCK, 0);
    expect(screen.getByText("0 of 2 conflicts resolved")).toBeInTheDocument();
  });

  it("accepts a whole side everywhere but keeps typed text", async () => {
    await openSplit();
    type("Conflict 1 resolution", "one merged");
    click("Accept all", 1);
    expect(screen.getByLabelText("Conflict 1 resolution")).toHaveValue("one merged");
    expect(await staged()).toBe("left\ntop\none merged\nmid\ntwo theirs\nend\nright\n");
  });

  it("reopens a conflict when the typed text is erased, but keeps a cleared pick empty", async () => {
    await openSplit();
    type("Conflict 1 resolution", "x");
    type("Conflict 1 resolution", "");
    expect(screen.getByText("0 of 2 conflicts resolved")).toBeInTheDocument();
    click("Both", 0);
    type("Conflict 1 resolution", "");
    click("All B", 1);
    expect(await staged()).toBe("left\ntop\nmid\ntwo theirs\nend\nright\n");
  });

  it("shows a side that deleted the lines as taken", async () => {
    await openSplit({ ...FILE, content: FILE.content.replace("one ours\n", ""), ours: FILE.ours.replace("one ours\n", "") });
    click("All A", 0);
    expect(screen.getByText("1 of 2 conflicts resolved")).toBeInTheDocument();
    expect(screen.getByText(/^Conflict 1 — edit/)).toBeInTheDocument();
    click("Undo");
    expect(screen.getByText("0 of 2 conflicts resolved")).toBeInTheDocument();
  });

  it("remembers the picked view for the next conflict", async () => {
    await open();
    view("Side by side");
    expect(useUi.getState().conflictView).toBe("split");
    click(/^View: Side by side/);
    expect(screen.getByRole("menuitemradio", { name: "Side by side" })).toBeChecked();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: /^View: Side by side/ })).toHaveFocus());
  });
});

describe("auto-resolve", () => {
  const SOURCE = {
    ...FILE,
    path: "a.ts",
    content: `top\n${hunk("f(a, b)", "f(a,c)")}mid\n${hunk("  x()", "x()")}mid\n${hunk("one", "two")}`,
    base: "top\nf(a,b)\nmid\ny()\nmid\nzero\n",
    ours: "top\nf(a, b)\nmid\n  x()\nmid\none\n",
    theirs: "top\nf(a,c)\nmid\nx()\nmid\ntwo\n",
  };
  beforeEach(() => {
    useRepo.setState({
      operation: {
        kind: "merge",
        canSkip: false,
        files: [{ path: "a.ts", kind: "text", deletedSide: "", resolved: false }],
      },
    });
  });

  it("says what it took and why, and stages it", async () => {
    await open(SOURCE);
    click("Auto-resolve (2)");
    expect(screen.queryByRole("button", { name: /^Auto-resolve/ })).toBeNull();
    screen.getByTitle("Conflict 1 · took Theirs · Yours only reformatted");
    screen.getByTitle("Conflict 2 · took Yours · formatting only");
    click("Accept Yours");
    expect(await staged()).toBe("top\nf(a,c)\nmid\n  x()\nmid\none\n");
  });

  it("marks an open conflict and offers both sides on its own line", async () => {
    await open(SOURCE);
    screen.getByText("Conflict 3 of 3 · original shown");
    fireEvent.click(screen.getAllByRole("button", { name: "Both" })[2]);
    screen.getByTitle("Conflict 3 resolved · kept both");
    expect(screen.queryByText(/^Conflict 3 of/)).toBeNull();
  });

  it("undoes one, then the rest", async () => {
    await open(SOURCE);
    click("Auto-resolve (2)");
    click("Undo");
    button("Auto-resolve (1)");
    click("Undo auto-resolved (1)");
    button("Auto-resolve (2)");
    expect(screen.queryByRole("button", { name: /^Undo auto-resolved/ })).toBeNull();
  });

  it("is not offered for other file types", async () => {
    await open({ ...SOURCE, path: "a.txt" });
    expect(screen.queryByRole("button", { name: /^Auto-resolve/ })).toBeNull();
  });
});
