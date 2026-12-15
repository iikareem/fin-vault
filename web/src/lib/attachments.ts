export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const ATTACHMENT_MAX_COUNT = 5;

export const ATTACHMENT_ACCEPT =
  "image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf";

const ALLOWED = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

export type AttachmentMeta = {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
};

export function isImageMime(mime: string) {
  return mime.startsWith("image/");
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function validateAttachmentFile(
  file: File,
): "ok" | "bad_mime" | "too_large" {
  const byExt =
    /\.(jpe?g|png|webp|pdf)$/i.test(file.name) &&
    (!file.type || file.type === "application/octet-stream");
  if (!ALLOWED.has(file.type) && !byExt) return "bad_mime";
  if (file.size > ATTACHMENT_MAX_BYTES) return "too_large";
  return "ok";
}
