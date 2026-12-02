/**
 * Upload a PDF to a ticket or a bid: the one server function every Documents list calls (owner,
 * Dec 2, 2026: "can you add the ability to upload a document when clicking the documents tab
 * and just be able to upload a PDF so its associated with the ticket/bid etc.").
 *
 * The file comes the way every file reaches this server (the PDF library, a document's picture,
 * a property's cover photo): as base64 in the call, written by the server with the caller's own
 * client. The work, its order and its refusals are lib/document-upload.server.ts
 * (`storeUploadedPdf`); the rule and the sentences are lib/document-upload.ts. No notice is
 * sent to anybody.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware.hardened";
import { UPLOAD_BASE64_MAX, UPLOAD_TOO_BIG } from "@/lib/document-upload";
import { storeUploadedPdf } from "@/lib/document-upload.server";

export const uploadDocumentPdf = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        bidId: z.string().uuid().optional(),
        serviceJobId: z.string().uuid().optional(),
        fileName: z.string().max(400),
        fileType: z.string().max(120),
        // An empty file is told by the rule ("This file is empty…"), not by the parser.
        base64: z.string().max(UPLOAD_BASE64_MAX, UPLOAD_TOO_BIG),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ id: string; title: string }> => {
    // The bytes as they are (a Buffer is a Uint8Array: no second copy of a 25 MB file).
    const comma = data.base64.startsWith("data:") ? data.base64.indexOf(",") + 1 : 0;
    const bytes: Uint8Array = Buffer.from(comma ? data.base64.slice(comma) : data.base64, "base64");
    const { randomUUID } = await import("node:crypto");
    return storeUploadedPdf(
      context,
      {
        bidId: data.bidId,
        serviceJobId: data.serviceJobId,
        fileName: data.fileName,
        fileType: data.fileType,
        bytes,
      },
      randomUUID(),
    );
  });
