import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { whatsappMessageTemplates } from "@/server/db/schema";

export const USER_INVITATION_TEMPLATE_KEY = "user_invitation" as const;

export const USER_INVITATION_DEFAULT_TEMPLATE = [
  "Halo {{nama}},",
  "",
  "Anda diundang oleh {{pengundang}} untuk bergabung ke sistem ARKA IAI Jakarta sebagai *{{role}}*{{divisi_info}}.",
  "",
  "Silakan aktivasi akun dan atur kata sandi Anda melalui tautan berikut:",
  "{{link_aktivasi}}",
  "",
  "Tautan ini berlaku selama {{masa_berlaku}}. Terima kasih.",
].join("\n");

export interface UserInvitationTemplateVars {
  nama: string;
  email: string;
  role: string;
  divisi?: string | null;
  jabatan?: string | null;
  pengundang: string;
  linkAktivasi: string;
  masaBerlaku?: string;
}

export async function renderUserInvitationWhatsappMessage(
  vars: UserInvitationTemplateVars,
): Promise<string> {
  const [row] = await db
    .select({ content: whatsappMessageTemplates.content })
    .from(whatsappMessageTemplates)
    .where(eq(whatsappMessageTemplates.templateKey, USER_INVITATION_TEMPLATE_KEY))
    .limit(1);

  const template = row?.content?.trim() || USER_INVITATION_DEFAULT_TEMPLATE;
  const divisiNama = vars.divisi?.trim() ?? "";
  const divisiInfo = divisiNama ? ` (Divisi ${divisiNama})` : "";

  const replacements: Record<string, string> = {
    "{{nama}}": vars.nama,
    "{{email}}": vars.email,
    "{{role}}": vars.role,
    "{{divisi}}": divisiNama || "-",
    "{{divisi_info}}": divisiInfo,
    "{{jabatan}}": vars.jabatan?.trim() || "-",
    "{{pengundang}}": vars.pengundang,
    "{{link_aktivasi}}": vars.linkAktivasi,
    "{{masa_berlaku}}": vars.masaBerlaku ?? "1 jam",
  };

  let rendered = template;
  for (const [token, value] of Object.entries(replacements)) {
    rendered = rendered.replaceAll(token, value);
  }
  return rendered;
}

