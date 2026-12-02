/**
 * Deleting a page, the one way: the Pages list menu and the bin under each page (owner, Nov 10:
 * "add a little trash can icon to the right of save as snippet that lets you delete the page").
 * Nothing is asked first; the toast offers Undo, and Ctrl+Z takes it back too.
 */
import type { Dispatch } from "react";
import { toast } from "sonner";

import { type DocPage, removePage, restorePage } from "@/lib/documents/model";
import { pdfPageDeletedText, removePdfPage, restorePdfPage } from "@/lib/documents/pdf-kept-pages";

import type { EditorAction } from "./editor-state";

export function deletePageWithUndo(
  dispatch: Dispatch<EditorAction>,
  pages: readonly DocPage[],
  page: DocPage,
) {
  const i = pages.findIndex((p) => p.id === page.id);
  if (i < 0) return;
  const wasOnly = pages.length === 1;
  dispatch({ type: "setPages", op: (p) => removePage(p, page.id) });
  toast(`Page ${i + 1} deleted`, {
    action: {
      label: "Undo",
      onClick: () => dispatch({ type: "setPages", op: (p) => restorePage(p, i, page, wasOnly) }),
    },
  });
}

/**
 * Deleting ONE page of an imported PDF, the one way too (owner, Dec 2, 2026: "when you import a
 * document i wasnt able to delete individual pages at least i want able to when i uploaded a
 * multipage pdf"): the line's own page menu in the Pages list and the bin over each of the
 * import's sheets on the canvas. `filePage` is the page's number in the file. As for a page:
 * nothing is asked first, the toast offers Undo, and Ctrl+Z takes it back too. The rule is
 * pdf-kept-pages.ts; deleting the last page left takes the import out of the document.
 */
export function deletePdfPageWithUndo(
  dispatch: Dispatch<EditorAction>,
  pages: readonly DocPage[],
  moduleId: string,
  filePage: number,
) {
  const removed = removePdfPage(pages, moduleId, filePage);
  if (!removed) return;
  const { undo } = removed;
  // Worked out again on the pages as they are when the change lands, like every page operation.
  dispatch({
    type: "setPages",
    op: (p) => removePdfPage(p, moduleId, filePage)?.pages ?? (p as DocPage[]),
  });
  toast(pdfPageDeletedText(removed.name, removed.n, removed.of), {
    action: {
      label: "Undo",
      onClick: () => dispatch({ type: "setPages", op: (p) => restorePdfPage(p, undo) }),
    },
  });
}
