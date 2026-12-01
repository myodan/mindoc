const MiB = 1024 * 1024;

export const MAX_FILE_BYTES = 5 * MiB;
export const DEFAULT_FILE_QUOTA_BYTES = 5 * 1024 * MiB;
// Keep the encoded model request below 50 MB after base64 expansion.
export const MAX_CONTEXT_FILE_BYTES = 36 * MiB;

const mediaTypes: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  json: "application/json",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export const ATTACHMENT_ACCEPT = Object.keys(mediaTypes)
  .map((extension) => `.${extension}`)
  .join(",");

export function attachmentMediaType(filename: string) {
  const extension = filename.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  return extension && Object.hasOwn(mediaTypes, extension) ? mediaTypes[extension] : undefined;
}

// Stored Agent parts reference these private IDs, not a public storage URL.
export const ATTACHMENT_PROTOCOL = "mindoc-file:";

export function attachmentIdFromUrl(url: string) {
  return url.startsWith(ATTACHMENT_PROTOCOL) ? url.slice(ATTACHMENT_PROTOCOL.length) : undefined;
}
