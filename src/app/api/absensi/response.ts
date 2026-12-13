import { NextResponse } from "next/server";

const headers = { "Cache-Control": "private, no-store" };

export function attendanceJson(data: unknown) {
  return NextResponse.json({ ok: true, data }, { headers });
}

export function attendanceError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : "";
  const status = message === "Unauthorized" ? 401
    : message === "Forbidden" ? 403
    : message === "Not Found" ? 404
    : 500;
  return NextResponse.json(
    { ok: false, error: status === 500 ? fallback : message },
    { status, headers },
  );
}
