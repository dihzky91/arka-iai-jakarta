"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  Fingerprint,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  APP_BRAND_NAME,
  APP_BRAND_TAGLINE,
  APP_ORGANIZATION_NAME,
} from "@/lib/branding";

const REMEMBER_KEY = "iaij.login.rememberedEmail";

interface LoginPageClientProps {
  redirectTo: string;
  systemIdentity: {
    namaSistem: string;
    logoUrl: string | null;
  };
}

export function LoginPageClient({
  redirectTo,
  systemIdentity,
}: LoginPageClientProps) {
  const router = useRouter();
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  const [loading, setLoading] = useState(false);
  const [dingtalkLoading, setDingtalkLoading] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [passkeySupported, setPasskeySupported] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(REMEMBER_KEY);
      if (saved) {
        setEmail(saved);
        setRemember(true);
      }
    } catch {
      // localStorage tidak tersedia (mode privat) — abaikan.
    }
    setPasskeySupported(
      typeof window !== "undefined" &&
        typeof window.PublicKeyCredential !== "undefined" &&
        window.isSecureContext,
    );
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail, password }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(
          (body as { message?: string })?.message ??
            "Gagal masuk. Periksa email & kata sandi.",
        );
      }
      try {
        if (remember) {
          window.localStorage.setItem(REMEMBER_KEY, normalizedEmail);
        } else {
          window.localStorage.removeItem(REMEMBER_KEY);
        }
      } catch {
        // abaikan kegagalan localStorage
      }
      setEmail(normalizedEmail);
      const destination = redirectTo || "/dashboard";
      router.push(destination);
      window.location.assign(destination);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan");
    } finally {
      setLoading(false);
    }
  }

  async function handleDingTalkLogin() {
    setDingtalkLoading(true);
    setError(null);
    try {
      await authClient.signIn.oauth2({
        providerId: "dingtalk",
        callbackURL: redirectTo || "/dashboard",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal login dengan DingTalk");
      setDingtalkLoading(false);
    }
  }

  async function handlePasskeyLogin() {
    setPasskeyLoading(true);
    setError(null);
    try {
      const res = await authClient.signIn.passkey();
      if (res?.error) {
        const code = ("code" in res.error ? res.error.code : "")?.toUpperCase() ?? "";
        const msg = (res.error.message ?? "").toLowerCase();
        if (code.includes("CANCELLED") || msg.includes("cancel") || msg.includes("abort")) {
          setError("Verifikasi sidik jari / passkey dibatalkan.");
        } else if (code.includes("PASSKEY_NOT_FOUND") || msg.includes("not found")) {
          setError(
            "Passkey tidak ditemukan atau sudah dihapus. Silakan masuk dengan email & kata sandi.",
          );
        } else {
          setError(
            res.error.message ||
              "Gagal verifikasi biometrik. Silakan coba lagi atau gunakan email & kata sandi.",
          );
        }
        setPasskeyLoading(false);
        return;
      }

      const destination = redirectTo || "/dashboard";
      router.push(destination);
      window.location.assign(destination);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.toLowerCase().includes("cancel") || msg.toLowerCase().includes("abort")) {
        setError("Verifikasi sidik jari / passkey dibatalkan.");
      } else {
        setError(msg || "Gagal login dengan sidik jari / passkey.");
      }
      setPasskeyLoading(false);
    }
  }

  function handleTogglePasswordVisibility() {
    setShowPassword((current) => {
      const next = !current;
      if (passwordInputRef.current) {
        passwordInputRef.current.type = next ? "text" : "password";
      }
      return next;
    });
  }

  const appName =
    systemIdentity.namaSistem ||
    process.env.NEXT_PUBLIC_APP_NAME ||
    APP_BRAND_NAME;
  const appVersion = process.env.NEXT_PUBLIC_APP_VERSION || "v1.0.0";
  const year = new Date().getFullYear();

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-8">
      {/* Pattern dot halus */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(circle_at_1px_1px,_rgba(27,54,126,0.07)_1px,_transparent_0)] bg-[length:24px_24px]"
      />
      {/* Ambient glow bernuansa IAI (navy & aksen merah sangat tipis) */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-80 bg-[radial-gradient(60%_65%_at_50%_0%,_rgba(27,54,126,0.14),_transparent_72%)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute right-0 bottom-0 -z-10 h-72 w-72 bg-[radial-gradient(circle_at_100%_100%,_rgba(200,29,37,0.05),_transparent_70%)]"
      />

      <div className="w-full max-w-[420px]">
        {/* Card utama dengan header brand terintegrasi */}
        <div className="overflow-hidden rounded-2xl border border-border/80 bg-card/95 shadow-[0_20px_50px_-14px_rgba(15,23,42,0.10)] ring-1 ring-foreground/[0.02] backdrop-blur-sm">
          {/* Garis aksen tipis khas warna IAI */}
          <div
            aria-hidden
            className="h-1 w-full bg-linear-to-r from-[#1B367E] via-[#2B54B5] to-[#C81D25]"
          />

          <div className="p-6 sm:p-8">
            {/* Brand Header */}
            <div className="flex flex-col items-center text-center">
              {systemIdentity.logoUrl ? (
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white p-1.5 shadow-sm ring-1 ring-[#1B367E]/15">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={systemIdentity.logoUrl}
                    alt={appName}
                    className="h-full w-full object-contain"
                  />
                </div>
              ) : (
                <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-linear-to-br from-[#1B367E] to-[#2B54B5] text-white shadow-md shadow-[#1B367E]/25 ring-1 ring-[#1B367E]/20">
                  <Building2 className="h-7 w-7" strokeWidth={2.2} />
                  <span className="absolute -right-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full bg-success text-success-foreground ring-2 ring-background">
                    <ShieldCheck className="h-3 w-3" />
                  </span>
                </div>
              )}

              <h1 className="mt-3.5 text-xl font-bold tracking-tight text-foreground">
                {appName}
              </h1>
              <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                {APP_BRAND_TAGLINE}
              </p>
            </div>

            <div className="my-6 border-t border-border/70" />

            <div>
              <h2 className="text-base font-semibold text-foreground">
                Masuk ke akun Anda
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Gunakan email terdaftar untuk mengakses ruang kerja.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-xs font-medium text-foreground/90">
                  Email
                </Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@email.com"
                    autoComplete="username webauthn"
                    aria-invalid={!!error || undefined}
                    className="h-11 rounded-xl pl-10"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label
                    htmlFor="password"
                    className="text-xs font-medium text-foreground/90"
                  >
                    Kata Sandi
                  </Label>
                  <a
                    href="mailto:admin@iai-jakarta.or.id?subject=Permohonan%20Reset%20Kata%20Sandi"
                    className="text-xs font-medium text-[#1B367E] hover:underline dark:text-sky-400"
                  >
                    Lupa kata sandi?
                  </a>
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="password"
                    ref={passwordInputRef}
                    type={showPassword ? "text" : "password"}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="current-password"
                    aria-invalid={!!error || undefined}
                    className="h-11 rounded-xl pr-10 pl-10"
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleTogglePasswordVisibility}
                    className="absolute top-1/2 right-1.5 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                    aria-label={
                      showPassword
                        ? "Sembunyikan kata sandi"
                        : "Tampilkan kata sandi"
                    }
                    aria-pressed={showPassword}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center pt-0.5">
                <Label
                  htmlFor="remember"
                  className="flex cursor-pointer items-center gap-2 text-xs font-normal text-muted-foreground select-none hover:text-foreground"
                >
                  <Checkbox
                    id="remember"
                    checked={remember}
                    onCheckedChange={(v) => setRemember(v === true)}
                  />
                  Ingat email saya
                </Label>
              </div>

              {error ? (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/30 bg-destructive/8 px-3.5 py-2.5 text-sm text-destructive"
                >
                  {error}
                </div>
              ) : null}

              <Button
                type="submit"
                disabled={loading}
                className="h-11 w-full rounded-xl bg-[#1B367E] text-white shadow-sm shadow-[#1B367E]/25 transition-colors hover:bg-[#152B66]"
                size="lg"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Memproses...
                  </>
                ) : (
                  <>
                    Masuk
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            </form>

            <div className="relative my-5">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-border/80" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-card px-2.5 text-muted-foreground">
                  atau
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              {passkeySupported ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={passkeyLoading || dingtalkLoading || loading}
                  onClick={handlePasskeyLogin}
                  className="h-11 w-full rounded-xl border-border/90 text-foreground/90 hover:bg-muted/60"
                  size="lg"
                >
                  {passkeyLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Memverifikasi sidik jari...
                    </>
                  ) : (
                    <>
                      <Fingerprint className="h-4 w-4 shrink-0 text-[#1B367E] dark:text-sky-400" />
                      Login dengan Sidik Jari / Passkey
                    </>
                  )}
                </Button>
              ) : null}

              <Button
                type="button"
                variant="outline"
                disabled={dingtalkLoading || passkeyLoading || loading}
                onClick={handleDingTalkLogin}
                className="h-11 w-full rounded-xl border-border/90 text-foreground/90 hover:bg-muted/60"
                size="lg"
              >
                {dingtalkLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Menghubungkan ke DingTalk...
                  </>
                ) : (
                  <>
                    {/* DingTalk official mark */}
                    <svg
                      viewBox="0 0 24 24"
                      className="h-4 w-4 shrink-0 text-[#0089FF]"
                      aria-hidden="true"
                      fill="currentColor"
                    >
                      <path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm5.16 7.36c-.28.88-.93 2.09-1.78 3.16h1.27c.25 0 .37.29.2.48l-3.7 4.22c-.19.22-.55.08-.53-.21l.23-2.66h-1.15c-.26 0-.42-.28-.3-.51l.83-1.6c-1.56-.34-3.09-1.16-4.02-2.29-.18-.22-.02-.55.26-.53 1.4.09 2.91.02 4.35-.25-1.16-.51-2.26-1.26-3.06-2.16-.2-.22-.04-.57.26-.55 2.38.18 4.86.95 6.84 2.13.38.22.55.38.3.77z" />
                    </svg>
                    Login dengan DingTalk
                  </>
                )}
              </Button>
            </div>

            <div className="mt-5 border-t border-border/70 pt-4 text-center text-xs text-muted-foreground">
              Belum punya akses?{" "}
              <a
                href="mailto:admin@iai-jakarta.or.id?subject=Permohonan%20Akses%20Sistem"
                className="font-medium text-foreground hover:text-[#1B367E] hover:underline dark:hover:text-sky-400"
              >
                Hubungi admin sistem
              </a>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-5 flex items-center justify-between px-1 text-xs text-muted-foreground">
          <span>
            © {year} {APP_ORGANIZATION_NAME}
          </span>
          <span className="font-mono">{appVersion}</span>
        </div>
      </div>
    </main>
  );
}
