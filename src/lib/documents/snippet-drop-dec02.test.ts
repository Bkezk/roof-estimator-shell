/**
 * Owner, Dec 2, 2026: "you should be able to click and drag to place snippets like the other
 * modules."
 *
 * A snippet of one module has dragged onto a sheet since Oct 28. A snippet that holds a whole
 * page (Nov 10) did not drag at all: its row was not a drag source, so the only way to place it
 * was its +, as a new page. Every row drags now, through the same drop code as a tile, and a
 * page snippet lands as its modules in their order in the gap under the pointer.
 *
 * Each block fails on the code before: snippet-drop.ts and model.ts addModules were not there,
 * the row said `draggable={!s.page_modules?.length}`, and the sheet took one module at a drop.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { editorReducer, EMPTY_EDITOR } from "@/components/documents/editor/editor-state";

import {
  addModules,
  type BodyModule,
  DEFAULT_OPTIONS,
  type DocModule,
  type DocPage,
  newModule,
  pagesSchema,
  richFromText,
} from "./model";
import {
  type DraggedSnippet,
  dropSnippet,
  isPageSnippet,
  SNIPPET_GONE_TEXT,
  snippetById,
  snippetModules,
} from "./snippet-drop";

const flat = (path: string) => readFileSync(path, "utf8").replace(/\s+/g, " ");

const body = (id: string, text: string): BodyModule => ({
  id,
  type: "body",
  text: richFromText(text),
});
const textOf = (m: DocModule) => (m.type === "body" ? JSON.stringify(m.text) : m.type);
const said = (text: string) => JSON.stringify(richFromText(text));

/** A page of three paragraphs, and a second page that must never be touched. */
const pages = (): DocPage[] => [
  { id: "p1", modules: [body("a", "first"), body("b", "second"), body("c", "third")] },
  { id: "p2", modules: [body("z", "other page")] },
];
const single: DraggedSnippet = { id: "s1", module: body("saved", "one module") };
const wholePage: DraggedSnippet = {
  id: "s2",
  // As the server stores a page snippet: `module` is its first, `page_modules` is all of it.
  module: body("w1", "heading"),
  page_modules: [body("w1", "heading"), { id: "w2", type: "hr" }, body("w3", "closing")],
};

describe("what a snippet puts on a page", () => {
  it("one module, as a fresh copy", () => {
    expect(isPageSnippet(single)).toBe(false);
    const got = snippetModules(single);
    expect(got).toHaveLength(1);
    expect(got[0]!.id).not.toBe("saved");
    expect(textOf(got[0]!)).toBe(said("one module"));
  });

  it("a whole page: every module, in the snippet's order, each a fresh copy", () => {
    expect(isPageSnippet(wholePage)).toBe(true);
    const got = snippetModules(wholePage);
    expect(got.map((m) => m.type)).toEqual(["body", "hr", "body"]);
    expect(textOf(got[0]!)).toBe(said("heading"));
    expect(textOf(got[2]!)).toBe(said("closing"));
    expect(got.map((m) => m.id)).not.toContain("w1");
    // Dropped twice, the two drops share no id: the same snippet can be placed again and again.
    const again = snippetModules(wholePage);
    expect(new Set([...got, ...again].map((m) => m.id)).size).toBe(6);
    // The snippet in the list is not changed by being dropped.
    expect(wholePage.page_modules!.map((m) => m.id)).toEqual(["w1", "w2", "w3"]);
  });

  it("an empty page list reads as the one module (a row saved before page snippets)", () => {
    expect(isPageSnippet({ page_modules: null })).toBe(false);
    expect(isPageSnippet({ page_modules: [] })).toBe(false);
    expect(snippetModules({ ...single, page_modules: [] })).toHaveLength(1);
  });

  it("a row that is gone from the list is said, not dropped as nothing", () => {
    expect(snippetById([single, wholePage], "s2")).toBe(wholePage);
    expect(() => snippetById([single], "s2")).toThrow(SNIPPET_GONE_TEXT);
    expect(SNIPPET_GONE_TEXT).toContain("That saved snippet is no longer in the list");
  });
});

describe("where a dropped snippet lands", () => {
  it("a whole page lands as its modules in their order, in the gap it was dropped in", () => {
    const before = pages();
    const { pages: after, ids } = dropSnippet(before, 0, 1, wholePage);
    expect(after[0]!.modules.map(textOf)).toEqual([
      said("first"),
      said("heading"),
      "hr",
      said("closing"),
      said("second"),
      said("third"),
    ]);
    // What was on the page keeps its ids and its order around the drop.
    expect(after[0]!.modules.map((m) => m.id).filter((id) => !ids.includes(id))).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(ids).toHaveLength(3);
    expect(after[0]!.modules.slice(1, 4).map((m) => m.id)).toEqual(ids);
    // Nothing else moves: the other page is the very same object, and no page was added.
    expect(after).toHaveLength(2);
    expect(after[1]).toBe(before[1]);
    expect(before[0]!.modules.map((m) => m.id)).toEqual(["a", "b", "c"]);
    expect(pagesSchema.safeParse(after).success).toBe(true);
  });

  it("the top gap, the bottom gap and a gap past the end", () => {
    expect(
      dropSnippet(pages(), 0, 0, wholePage)
        .pages[0]!.modules.slice(0, 3)
        .map((m) => m.type),
    ).toEqual(["body", "hr", "body"]);
    const bottom = dropSnippet(pages(), 0, 3, wholePage).pages[0]!.modules;
    expect(bottom.slice(0, 3).map((m) => m.id)).toEqual(["a", "b", "c"]);
    expect(bottom.slice(3).map((m) => m.type)).toEqual(["body", "hr", "body"]);
    const past = dropSnippet(pages(), 0, 99, wholePage).pages[0]!.modules;
    expect(past.slice(0, 3).map((m) => m.id)).toEqual(["a", "b", "c"]);
    expect(past).toHaveLength(6);
    expect(dropSnippet(pages(), 0, -4, single).pages[0]!.modules[0]!.type).toBe("body");
  });

  it("a one-module snippet lands as that one module, where it was dropped", () => {
    const { pages: after, ids } = dropSnippet(pages(), 0, 2, single);
    expect(after[0]!.modules.map(textOf)).toEqual([
      said("first"),
      said("second"),
      said("one module"),
      said("third"),
    ]);
    expect(ids).toEqual([after[0]!.modules[2]!.id]);
  });

  it("an empty page takes it too", () => {
    const empty: DocPage[] = [{ id: "e", modules: [] }];
    expect(dropSnippet(empty, 0, 0, wholePage).pages[0]!.modules.map((m) => m.type)).toEqual([
      "body",
      "hr",
      "body",
    ]);
  });

  it("a page that is not there takes nothing, and the pages are handed back as they were", () => {
    const before = pages();
    expect(dropSnippet(before, 7, 0, wholePage).pages).toBe(before);
    expect(addModules(before, 0, [], 1)).toBe(before);
  });
});

describe("Undo and redo treat a dropped snippet as one step", () => {
  const loaded = () =>
    editorReducer(EMPTY_EDITOR, {
      type: "load",
      doc: { title: "Made-up letter", pages: pages(), options: { ...DEFAULT_OPTIONS } },
    });

  it("three modules dropped are one step back and one step forward", () => {
    const start = loaded();
    const dropped = editorReducer(start, {
      type: "setPages",
      op: (p) => dropSnippet(p, 0, 1, wholePage).pages,
    });
    expect(dropped.pages[0]!.modules).toHaveLength(6);
    expect(dropped.past).toHaveLength(1);
    expect(dropped.dirty).toBe(true);
    const undone = editorReducer(dropped, { type: "undo" });
    expect(undone.pages).toBe(start.pages);
    expect(undone.past).toHaveLength(0);
    expect(undone.dirty).toBe(false);
    const redone = editorReducer(undone, { type: "redo" });
    expect(redone.pages).toBe(dropped.pages);
    expect(redone.pages[0]!.modules).toHaveLength(6);
  });

  it("a drop that lands nowhere is no step at all", () => {
    const start = loaded();
    const same = editorReducer(start, {
      type: "setPages",
      op: (p) => dropSnippet(p, 9, 0, wholePage).pages,
    });
    expect(same).toBe(start);
  });

  it("a tile still drops as one module in one step", () => {
    const start = loaded();
    const tile = newModule("hr");
    const dropped = editorReducer(start, {
      type: "setPages",
      op: (p) => addModules(p, 0, [tile], 0),
    });
    expect(dropped.pages[0]!.modules.map((m) => m.id)).toEqual([tile.id, "a", "b", "c"]);
    expect(dropped.past).toHaveLength(1);
  });
});

describe("the snippets list is a drag source handled by the same drop code as the tiles", () => {
  const route = flat("src/components/documents/editor-screen.tsx");
  const canvas = flat("src/components/documents/editor/page-canvas.tsx");
  const rows = route.slice(
    route.indexOf("{props.savedModules.map((s) => ("),
    route.indexOf("</ul>", route.indexOf("{props.savedModules.map((s) => (")),
  );
  const sheet = canvas.slice(
    canvas.indexOf("function Sheet("),
    canvas.indexOf("function carriesModule("),
  );

  it("every row drags, a whole-page snippet included", () => {
    expect(rows).toContain(" draggable onDragStart={(e) => {");
    expect(rows).not.toContain("draggable={!s.page_modules?.length}");
    expect(rows).not.toContain("if (s.page_modules?.length) return;");
    expect(rows).toContain("e.dataTransfer.setData(SNIPPET_DRAG_TYPE, s.id);");
    expect(rows).toContain('e.dataTransfer.effectAllowed = "copy";');
    expect(rows).toContain(
      'className="flex cursor-grab items-center gap-1 px-2 py-1 text-sm hover:bg-accent/50 active:cursor-grabbing"',
    );
    // The row says what a drag and what the + each do, in plain words.
    expect(rows).toContain(
      "`${s.name}: a whole page. Drag it onto a page to put it there, or use + to add it as a new page`",
    );
    expect(rows).not.toContain("a whole page; its + adds it as a new page");
  });

  it("the click is as it was: a page snippet's + adds a new page, a module's + adds to the page", () => {
    expect(rows).toContain("? props.onAddSavedPage(s.name, s.page_modules)");
    expect(rows).toContain(": props.onAddSaved(s.module)");
    expect(route).toContain("insertPageSnippet(state.pages, selectedPageIndex(state), modules)");
  });

  it("the sheet takes a tile and a snippet through one check, one line and one drop", () => {
    // One check for both kinds of drag, shared by the dragover and the drop.
    expect(canvas).toContain(
      "return types.includes(MODULE_DRAG_TYPE) || types.includes(SNIPPET_DRAG_TYPE);",
    );
    expect(sheet.split("if (!carriesModule(e.dataTransfer)) return;")).toHaveLength(3);
    // One drop indicator, whatever is dragged.
    expect(sheet.split("data-drop-line")).toHaveLength(2);
    expect(sheet).toContain("const { at } = dropTarget(e.clientY);");
    // One function says what the drop carries, a tile's module or a snippet's.
    expect(sheet).toContain("modules = droppedModules(e.dataTransfer, env.snippets);");
    const carried = canvas.slice(canvas.indexOf("function droppedModules("));
    expect(carried).toContain("return [newModule(type as ModuleType)];");
    expect(carried).toContain("return snippetModules(snippetById(snippets, snippetId));");
    expect(canvas).not.toContain("function droppedModule(");
  });

  it("one drop is one change to the pages, so one undo step", () => {
    expect(sheet.split('type: "setPages"')).toHaveLength(2);
    expect(sheet).toContain("op: (pages) => addModules(pages, props.index, dropped, at),");
  });

  it("the editor hands the canvas each snippet's page modules", () => {
    expect(flat("src/components/documents/editor/editor-context.tsx")).toContain(
      "snippets: ReadonlyArray<DraggedSnippet & { name: string }>;",
    );
    expect(route).toContain("snippets: savedModules.data ?? EMPTY_SNIPPETS,");
  });

  it("nothing is placed by itself: the only places a snippet is put are the drop and the +", () => {
    expect(canvas.split("snippetModules(")).toHaveLength(2);
    expect(route).not.toContain("snippetModules(");
    expect(route).not.toContain("dropSnippet(");
  });
});
