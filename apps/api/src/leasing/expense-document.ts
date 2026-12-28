import { BadRequestException, HttpException } from "../http/errors.ts";

/** The proxy in front of the API lets no more through (`apps/shell`). */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

const SIGNATURES = {
  "application/pdf": [0x25, 0x50, 0x44, 0x46, 0x2d],
  "image/jpeg": [0xff, 0xd8, 0xff],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
} as const;

export const DOCUMENT_TYPES = Object.keys(SIGNATURES) as (keyof typeof SIGNATURES)[];

/** Reads an uploaded file, and stops as soon as it is too big. */
export async function readUpload(request: Request) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_DOCUMENT_BYTES) throw new HttpException("The file must be 10 MB or less", 413);
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export async function readDocument(request: Request) {
  const content = await readUpload(request);
  // What the bytes say, not what the client says: this file is served to other people.
  const contentType = DOCUMENT_TYPES.find((type) =>
    SIGNATURES[type].every((byte, i) => content[i] === byte),
  );
  if (!contentType) throw new BadRequestException("The file must be a PDF, JPEG or PNG");
  return { content, contentType };
}

/** Always a download: a file someone else uploaded never opens as a page of Tower. */
export function documentResponse(document: {
  name: string;
  contentType: string;
  content: Uint8Array;
}) {
  const encoded = encodeURIComponent(document.name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return new Response(new Uint8Array(document.content), {
    headers: {
      "content-type": document.contentType,
      "content-disposition": `attachment; filename*=UTF-8''${encoded}`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
