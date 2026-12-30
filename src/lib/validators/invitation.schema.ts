import { z } from "zod";
import { ACCOUNT_KINDS } from "@/lib/account-kind";

export const INVITE_DELIVERY_CHANNELS = ["whatsapp", "email", "both"] as const;
export type InviteDeliveryChannel = (typeof INVITE_DELIVERY_CHANNELS)[number];

export const inviteUserSchema = z
  .object({
    email: z.string().trim().toLowerCase().email("Email tidak valid."),
    namaLengkap: z.string().min(1, "Nama lengkap wajib diisi."),
    roleId: z.number().int().positive("Role wajib dipilih."),
    accountKind: z.enum(ACCOUNT_KINDS).optional(),
    divisiId: z.number().int().positive().optional(),
    jabatan: z.string().optional(),
    noHp: z.string().trim().max(30, "Nomor WhatsApp maksimal 30 karakter.").optional(),
    deliveryChannel: z.enum(INVITE_DELIVERY_CHANNELS).default("whatsapp"),
  })
  .superRefine((val, ctx) => {
    if (
      (val.deliveryChannel === "whatsapp" || val.deliveryChannel === "both") &&
      !val.noHp?.trim()
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["noHp"],
        message: "Nomor WhatsApp wajib diisi untuk pengiriman via WhatsApp.",
      });
    }
  });
export type InviteUserInput = z.infer<typeof inviteUserSchema>;

export const resendInviteSchema = z.object({
  invitationId: z.string().min(1),
  deliveryChannel: z.enum(INVITE_DELIVERY_CHANNELS).optional(),
  noHp: z.string().trim().max(30).optional(),
});
export type ResendInviteInput = z.infer<typeof resendInviteSchema>;

export const resendUserInvitationSchema = z
  .object({
    userId: z.string().min(1),
    deliveryChannel: z.enum(INVITE_DELIVERY_CHANNELS).default("whatsapp"),
    noHp: z.string().trim().max(30, "Nomor WhatsApp maksimal 30 karakter.").optional(),
  })
  .superRefine((val, ctx) => {
    if (
      (val.deliveryChannel === "whatsapp" || val.deliveryChannel === "both") &&
      !val.noHp?.trim()
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["noHp"],
        message: "Nomor WhatsApp wajib diisi untuk pengiriman via WhatsApp.",
      });
    }
  });
export type ResendUserInvitationInput = z.infer<typeof resendUserInvitationSchema>;

export const updateUserEmailSchema = z.object({
  userId: z.string().min(1),
  email: z.string().trim().toLowerCase().email("Format email tidak valid."),
  revokeSessions: z.boolean().optional().default(false),
});
export type UpdateUserEmailInput = z.infer<typeof updateUserEmailSchema>;

export const cancelInviteSchema = z.object({
  invitationId: z.string().min(1),
});
export type CancelInviteInput = z.infer<typeof cancelInviteSchema>;

export const toggleUserStatusSchema = z.object({
  userId: z.string().min(1),
  isActive: z.boolean(),
});
export type ToggleUserStatusInput = z.infer<typeof toggleUserStatusSchema>;

export const deleteUserSchema = z.object({
  userId: z.string().min(1),
});
export type DeleteUserInput = z.infer<typeof deleteUserSchema>;
