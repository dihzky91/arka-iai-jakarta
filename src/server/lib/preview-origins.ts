/**
 * QA-F09: host unik tiap deployment Preview Vercel (`*-<hash>-<team>.vercel.app`) tidak
 * sama dengan BETTER_AUTH_URL sehingga login ditolak "Invalid origin". Hanya pada
 * environment Preview, izinkan host persis milik deployment itu sendiri (VERCEL_URL dan
 * VERCEL_BRANCH_URL, diisi platform, bukan input pengguna). Tidak ada wildcard
 * `*.vercel.app` dan tidak berlaku di Production.
 */
export function previewDeploymentOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  if (env.VERCEL_ENV !== "preview") return [];
  return [env.VERCEL_URL, env.VERCEL_BRANCH_URL]
    .filter((host): host is string => Boolean(host) && /^[a-z0-9.-]+\.vercel\.app$/i.test(host as string))
    .map((host) => `https://${host}`);
}

