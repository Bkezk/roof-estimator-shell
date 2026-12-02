/**
 * A saved snippet dragged onto a page (owner, Dec 2, 2026: "you should be able to click and drag
 * to place snippets like the other modules").
 *
 * A snippet of ONE module has dragged onto a sheet since Oct 28, like a tile. A snippet that
 * holds a whole page (Nov 10, "Save page as snippet") could only be added with its +, as a new
 * page: its row did not drag at all. Now every row drags. What lands is what the snippet holds,
 * as fresh copies in their order, in the gap under the pointer (drop-index.ts), on the page it
 * is dropped on: one module, or a page snippet's modules one after the other. Nothing else on
 * the page moves and no new page is made. A page snippet's + still adds it as a new page.
 *
 * One drop is one change to the pages, so Undo takes all of it back in one step.
 *
 * Pure: no React, no server. Tested in snippet-drop-dec02.test.ts.
 */
import { addModules, cloneModule, type DocModule, type DocPage } from "./model";

/** A saved snippet as the Modules tab lists it (documents.functions.ts SavedModuleRow). */
export interface DraggedSnippet {
  id: string;
  module: DocModule;
  /** A page snippet: the page's modules in order. Null or absent: the one module above. */
  page_modules?: readonly DocModule[] | null | undefined;
}

/** Said when the row that was dragged is no longer in the list. */
export const SNIPPET_GONE_TEXT =
  "That saved snippet is no longer in the list (it may have been deleted). Reload the page and try again.";

/** Whether the snippet holds a whole page (several modules), not one module. */
export const isPageSnippet = (s: Pick<DraggedSnippet, "page_modules">): boolean =>
  (s.page_modules?.length ?? 0) > 0;

/**
 * What a snippet puts on a page: fresh copies (new ids, so the same snippet can be placed any
 * number of times), in the snippet's own order.
 */
export function snippetModules(s: DraggedSnippet): DocModule[] {
  return (isPageSnippet(s) ? s.page_modules! : [s.module]).map(cloneModule);
}

/** The snippet a drag names by its id. Throws SNIPPET_GONE_TEXT when it is not in the list. */
export function snippetById<T extends DraggedSnippet>(snippets: readonly T[], id: string): T {
  const found = snippets.find((s) => s.id === id);
  if (!found) throw new Error(SNIPPET_GONE_TEXT);
  return found;
}

/**
 * The pages after a snippet was dropped on page `pageIndex` in gap `at` (0 is above the first
 * module; the number of modules on the page, or more, is the bottom), and the ids of what
 * landed, in order. They land together; what was on the page keeps its order around them.
 */
export function dropSnippet(
  pages: readonly DocPage[],
  pageIndex: number,
  at: number,
  snippet: DraggedSnippet,
): { pages: DocPage[]; ids: string[] } {
  const modules = snippetModules(snippet);
  return { pages: addModules(pages, pageIndex, modules, at), ids: modules.map((m) => m.id) };
}
