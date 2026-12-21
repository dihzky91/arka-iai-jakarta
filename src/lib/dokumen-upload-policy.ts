/** Shared policy for Repository Dokumen only. No global storage limit changes. */
export const REPOSITORY_MAX_FILE_MB = 50;
export const REPOSITORY_MAX_FILE_BYTES = REPOSITORY_MAX_FILE_MB * 1024 * 1024;
export const REPOSITORY_SERVER_FALLBACK_BYTES = 3 * 1024 * 1024;
export const REPOSITORY_UPLOAD_TIMEOUT_MS = 600_000;
export const REPOSITORY_TICKET_TTL_SECONDS = 900;
export const REPOSITORY_CLAIM_TTL_SECONDS = 1_200;

export function repositorySizeError(size: number): string | null {
  if (!Number.isSafeInteger(size) || size <= 0) return "File kosong atau ukuran tidak valid.";
  if (size > REPOSITORY_MAX_FILE_BYTES) return `Ukuran file melebihi ${REPOSITORY_MAX_FILE_MB} MB.`;
  return null;
}
