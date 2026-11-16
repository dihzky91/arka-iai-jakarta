import { z } from "zod";

export const INVITE_DELIVERY_CHANNELS = ["whatsapp", "email", "both"] as const;
export type InviteDeliveryChannel = (typeof INVITE_DELIVERY_CHANNELS)[number];

export const inviteUserSchema = z
  .object({
    email: z.string().email("Email tidak valid."),
    namaLengkap: z.string().min(1, "Nama lengkap wajib diisi."),
    roleId: z.number().int().positive("Role wajib dipilih."),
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
