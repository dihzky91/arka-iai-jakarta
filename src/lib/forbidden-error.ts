/** Guard server action memakai `throw new Error("Forbidden")`; halaman memetakannya ke AccessDenied. */
export function isForbiddenError(error: unknown): boolean {
  return error instanceof Error && error.message === "Forbidden";
}
