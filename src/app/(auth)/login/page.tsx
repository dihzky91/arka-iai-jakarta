import { redirect } from "next/navigation";
import { normalizeSafeInternalPath } from "@/lib/notifications";
import { getSession } from "@/server/actions/auth";
import { getSystemSettings } from "@/server/actions/systemSettings";
import { LoginPageClient } from "./LoginPageClient";

type LoginPageProps = {
  searchParams?: Promise<{ redirect?: string | string[] }>;
};

function isLoginTargetPath(path: string): boolean {
  return (
    path === "/login" ||
    path.startsWith("/login?") ||
    path.startsWith("/login/") ||
    path.startsWith("/login#")
  );
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const [resolvedSearchParams, settings] = await Promise.all([
    searchParams,
    getSystemSettings(),
  ]);
  const normalized = normalizeSafeInternalPath(resolvedSearchParams?.redirect);
  const redirectTo =
    normalized && !isLoginTargetPath(normalized) ? normalized : "/dashboard";

  if (await getSession()) {
    redirect(redirectTo);
  }

  return (
    <LoginPageClient
      redirectTo={redirectTo}
      systemIdentity={{
        namaSistem: settings.namaSistem,
        logoUrl: settings.logoUrl,
      }}
    />
  );
}
