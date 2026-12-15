/** Sinkronisasi akses ARKA ke izin file Google Drive (khusus file yang dibuat ARKA). */

const DRIVE_FILES_API = "https://www.googleapis.com/drive/v3/files";

export type ShareRole = "reader" | "writer";

export interface DrivePermission {
  id: string;
  type: string;
  role: string;
  emailAddress?: string;
}

export interface ShareUser {
  id: string;
  email: string;
  divisiId: number | null;
  isActive: boolean | null;
}

export interface ShareRule {
  targetType: string;
  targetId: string;
  permission: string;
}

/** Daftar email yang harus punya akses beserta perannya. */
export function buildDesiredShares(params: {
  users: ShareUser[];
  createdBy: string | null;
  isPublicRead: boolean;
  rules: ShareRule[];
}): Map<string, ShareRole> {
  const desired = new Map<string, ShareRole>();
  for (const user of params.users) {
    if (user.isActive === false) continue;
    const matching = params.rules.filter((rule) =>
      rule.targetType === "user"
        ? rule.targetId === user.id
        : user.divisiId !== null && rule.targetId === String(user.divisiId),
    );
    if (user.id === params.createdBy || matching.some((r) => r.permission === "manage")) {
      desired.set(user.email.toLowerCase(), "writer");
    } else if (params.isPublicRead || matching.length > 0) {
      desired.set(user.email.toLowerCase(), "reader");
    }
  }
  return desired;
}

/**
 * Menghitung perubahan izin. Hanya email milik pegawai ARKA yang dicabut atau diubah,
 * sehingga share manual ke pihak luar dan pemilik file tidak tersentuh.
 */
export function planShareChanges(
  current: DrivePermission[],
  desired: Map<string, ShareRole>,
  arkaEmails: Set<string>,
) {
  const create: Array<{ email: string; role: ShareRole }> = [];
  const update: Array<{ id: string; email: string; role: ShareRole }> = [];
  const remove: Array<{ id: string; email: string }> = [];
  const existing = new Set<string>();

  for (const permission of current) {
    const email = permission.emailAddress?.toLowerCase();
    if (permission.type !== "user" || !email) continue;
    existing.add(email);
    if (permission.role === "owner" || !arkaEmails.has(email)) continue;
    const role = desired.get(email);
    if (!role) remove.push({ id: permission.id, email });
    else if (role !== permission.role) update.push({ id: permission.id, email, role });
  }

  for (const [email, role] of desired) {
    if (!existing.has(email)) create.push({ email, role });
  }

  return { create, update, remove };
}

async function driveRequest(token: string, url: string, method = "GET", body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 204) return {};
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!res.ok) throw new Error(json.error?.message || `Google Drive HTTP ${res.status}`);
  return json;
}

/** Menerapkan izin ke Google Drive. Mengembalikan email yang gagal diproses. */
export async function syncDrivePermissions(params: {
  accessToken: string;
  spreadsheetId: string;
  desired: Map<string, ShareRole>;
  arkaEmails: Set<string>;
}): Promise<{ failed: string[] }> {
  const base = `${DRIVE_FILES_API}/${encodeURIComponent(params.spreadsheetId)}/permissions`;
  const current: DrivePermission[] = [];
  let pageToken: string | undefined;
  do {
    const url = new URL(base);
    url.searchParams.set("pageSize", "100");
    url.searchParams.set("fields", "nextPageToken,permissions(id,type,role,emailAddress)");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const page = (await driveRequest(params.accessToken, url.toString())) as {
      permissions?: DrivePermission[];
      nextPageToken?: string;
    };
    current.push(...(page.permissions ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);

  const plan = planShareChanges(current, params.desired, params.arkaEmails);
  const failed: string[] = [];
  const attempt = async (email: string, run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (err) {
      console.error("[google-drive-share]", email, err);
      failed.push(email);
    }
  };

  // Berurutan agar tidak terkena rate limit Drive.
  for (const item of plan.remove) {
    await attempt(item.email, () =>
      driveRequest(params.accessToken, `${base}/${item.id}`, "DELETE"),
    );
  }
  for (const item of plan.update) {
    await attempt(item.email, () =>
      driveRequest(params.accessToken, `${base}/${item.id}`, "PATCH", { role: item.role }),
    );
  }
  for (const item of plan.create) {
    await attempt(item.email, () =>
      driveRequest(params.accessToken, `${base}?sendNotificationEmail=false`, "POST", {
        type: "user",
        role: item.role,
        emailAddress: item.email,
      }),
    );
  }

  return { failed };
}
