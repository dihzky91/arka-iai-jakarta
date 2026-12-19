import { betterAuth } from "better-auth";
import { previewDeploymentOrigins } from "@/server/lib/preview-origins";
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { passkey } from "@better-auth/passkey";

import { db } from "./db";
import {
  users,
  session as sessionTable,
  account as accountTable,
  verification as verificationTable,
  passkey as passkeyTable,
} from "./db/schema";
import { sendTemplatedEmail } from "@/lib/email/template-engine";
import { env } from "@/lib/env";
import { resetPasswordContext } from "./auth-reset-context";
import { activateInvitationAfterPasswordReset } from "@/server/lib/activate-invitation";

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: users,
      session: sessionTable,
      account: accountTable,
      verification: verificationTable,
      passkey: passkeyTable,
    },
    usePlural: false,
  }),

  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,

  // Izinkan request dari localhost dan semua subdomain devtunnels.ms
  // supaya tidak perlu ganti-ganti BETTER_AUTH_URL saat pakai dev tunnel.
  trustedOrigins: [
    "http://localhost:6700",
    // R06: wildcard dev tunnel hanya untuk pengembangan lokal (tidak di build production/preview).
    ...(process.env.NODE_ENV === "production" ? [] : ["https://*.devtunnels.ms"]),
    ...(process.env.BETTER_AUTH_URL ? [process.env.BETTER_AUTH_URL] : []),
    ...(process.env.NEXT_PUBLIC_APP_URL ? [process.env.NEXT_PUBLIC_APP_URL] : []),
    ...previewDeploymentOrigins(),
  ],

  generateId: () => crypto.randomUUID(),

  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    disableSignUp: true,
    minPasswordLength: 8,
    onPasswordReset: ({ user }) => activateInvitationAfterPasswordReset(user.id),
    // Better Auth memanggil callback ini setelah requestPasswordReset.
    // Dipakai untuk dua skenario:
    //  - Undangan aktivasi akun pegawai baru (createPegawai)
    //  - Reset kata sandi user existing (lupa password)
    sendResetPassword: async ({ user, url, token }) => {
      const ctx = resetPasswordContext.getStore();
      const isInvite = url.includes("invite=1");
      const cleanUrl =
        isInvite && token
          ? `${env.BETTER_AUTH_URL}/reset-password?token=${encodeURIComponent(token)}&invite=1`
          : url;

      if (ctx) {
        ctx.capturedUrl = cleanUrl;
        if (ctx.skipEmail) {
          return;
        }
      }

      // Better Auth meneruskan querystring callbackURL via param `url`.
      // Kita arahkan link ke halaman /reset-password agar UX konsisten.
      const templateKey = isInvite ? "auth_invite" : "auth_reset_password";

      void sendTemplatedEmail(templateKey, {
        to: user.email,
        toName: user.name ?? undefined,
        variables: {
          "recipient.nama": user.name ?? user.email,
          "auth.invite_url": cleanUrl,
          "auth.reset_url": url,
          "auth.inviter_name": ctx?.inviterName ?? "Admin ARKA",
          "auth.role": ctx?.roleName ?? "Staff",
          "auth.divisi": ctx?.divisiNama ?? "-",
          "auth.expiry": "1 jam",
        },
      });
    },
  },

  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 hari
    updateAge: 60 * 60 * 24,     // refresh sekali sehari
  },

  user: {
    // Mapping nama kolom Better Auth → nama kolom di schema Drizzle
    // "name" (Better Auth) → "namaLengkap" (kolom kita)
    fields: {
      name: "namaLengkap",
    },
    // Field tambahan di luar standar Better Auth yang ingin bisa diakses dari session
    additionalFields: {
      isActive: {
        type: "boolean",
        required: false,
        input: false,
      },
      role: {
        type: "string",
        defaultValue: "staff",
        input: false, // tidak bisa diisi user sendiri saat register
      },
      roleId: {
        type: "number",
        required: false,
        input: false,
      },
      isSuperAdmin: {
        type: "boolean",
        defaultValue: false,
        input: false,
      },
      divisiId: {
        type: "number",
        required: false,
        input: false,
      },
      jabatan: {
        type: "string",
        required: false,
        input: false,
      },
    },
  },

  databaseHooks: {
    session: {
      create: {
        before: async (newSession) => {
          const [user] = await db
            .select({ isActive: users.isActive })
            .from(users)
            .where(eq(users.id, newSession.userId))
            .limit(1);
          if (!user || user.isActive === false) {
            throw new APIError("FORBIDDEN", { message: "Akun tidak aktif." });
          }
        },
      },
    },
  },

  plugins: [
    nextCookies(),
    passkey({
      rpName: "ARKA IAI Jakarta",
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred",
      },
    }),
  ],
});

// Type helper — gunakan ini di server actions untuk type session
export type AuthSession = typeof auth.$Infer.Session;

// Type untuk user dari session (includes additionalFields)
export type SessionUser = AuthSession["user"];
