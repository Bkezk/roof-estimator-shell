/**
 * "Upload a PDF": the one upload control of every Documents list (owner, Dec 2, 2026: "can you
 * add the ability to upload a document when clicking the documents tab and just be able to
 * upload a PDF so its associated with the ticket/bid etc."). It sits in the list's own header
 * (documents-panel.tsx DocumentsList), so the ticket's Documents box, the estimator's and the
 * bid lists' Documents panel, a trade bid's and the opportunity's linked bid all have it and no
 * screen carries a copy.
 *
 * One press opens the device's file picker for PDFs (no `capture`: a phone offers its Files
 * app). The file is checked here with the rule the server checks again
 * (lib/document-upload.ts uploadProblem: a PDF by its type and its first bytes, not empty, 25 MB
 * at most), then sent; while it goes the button is busy and takes no second press. A refusal or
 * a failure is a red toast with the sentence, and nothing is left half made
 * (lib/document-upload.server.ts). Shown to the people who may make a document here: Documents
 * access (access.ts hasDocumentsAccess); nobody else sees the button.
 */
import { useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Upload } from "lucide-react";

import { hasDocumentsAccess } from "@/lib/access";
import { useAuth } from "@/lib/auth-store";
import {
  UPLOAD_ACCEPT,
  UPLOAD_BUSY,
  UPLOAD_BUTTON,
  uploadFailureLine,
  uploadProblem,
} from "@/lib/document-upload";
import { uploadDocumentPdf } from "@/lib/document-upload.functions";
import { Button } from "@/components/ui/button";

import { fileBase64, fileHead } from "./document-files";
import { errText } from "./document-types";

export function UploadPdfButton(props: {
  /** The bid the PDF is kept with, or… */
  bidId?: string | undefined;
  /** …the ticket. Exactly one of the two. */
  serviceJobId?: string | undefined;
  size?: "sm" | "default" | undefined;
}) {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const uploadFn = useServerFn(uploadDocumentPdf);
  const input = useRef<HTMLInputElement>(null);
  const upload = useMutation({
    mutationFn: async (file: File) => {
      // The same rule the server asks again: said here before a large file is sent at all.
      const problem = uploadProblem({
        name: file.name,
        type: file.type,
        size: file.size,
        head: await fileHead(file),
      });
      if (problem) throw new Error(problem);
      return uploadFn({
        data: {
          ...(props.bidId ? { bidId: props.bidId } : {}),
          ...(props.serviceJobId ? { serviceJobId: props.serviceJobId } : {}),
          fileName: file.name,
          fileType: file.type,
          base64: await fileBase64(file),
        },
      });
    },
    onSuccess: (r) => {
      toast.success(`"${r.title}" was uploaded`);
      // Every list and the ticket's count read the same key family (document-types documentsKey).
      void qc.invalidateQueries({ queryKey: ["documents"] });
    },
    onError: (e) => toast.error(uploadFailureLine(errText(e))),
    // The same file can be picked again after a refusal.
    onSettled: () => {
      if (input.current) input.current.value = "";
    },
  });
  if (!hasDocumentsAccess(profile)) return null;
  if (!props.bidId === !props.serviceJobId) return null;
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={UPLOAD_ACCEPT}
        className="hidden"
        tabIndex={-1}
        aria-hidden
        data-input="upload-pdf"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && !upload.isPending) upload.mutate(file);
        }}
      />
      <Button
        type="button"
        variant="outline"
        size={props.size ?? "default"}
        disabled={upload.isPending}
        aria-busy={upload.isPending}
        data-action="upload-pdf"
        data-busy={upload.isPending ? "true" : undefined}
        title="Keep a PDF of your own with these documents (25 MB at most)"
        onClick={() => {
          if (!upload.isPending) input.current?.click();
        }}
      >
        {upload.isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Upload className="h-4 w-4" />
        )}
        {upload.isPending ? UPLOAD_BUSY : UPLOAD_BUTTON}
      </Button>
    </>
  );
}
