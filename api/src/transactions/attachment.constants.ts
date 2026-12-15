export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const ATTACHMENT_MAX_COUNT = 5;

export const ATTACHMENT_ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export type AttachmentMeta = {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
};

export function attachmentMeta(
  row:
    | {
        id: string;
        filename: string;
        mimeType: string;
        sizeBytes: number;
      }
    | null
    | undefined,
): AttachmentMeta | null {
  if (!row) return null;
  return {
    id: row.id,
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
  };
}

export function attachmentMetaList(
  rows:
    | {
        id: string;
        filename: string;
        mimeType: string;
        sizeBytes: number;
      }[]
    | null
    | undefined,
): AttachmentMeta[] {
  if (!rows?.length) return [];
  return rows.map((row) => ({
    id: row.id,
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
  }));
}

export function assertAttachmentFile(file?: Express.Multer.File) {
  if (!file) {
    throw new Error('NO_FILE');
  }
  if (!ATTACHMENT_ALLOWED_MIME.has(file.mimetype)) {
    throw new Error('BAD_MIME');
  }
  if (file.size > ATTACHMENT_MAX_BYTES) {
    throw new Error('TOO_LARGE');
  }
}
