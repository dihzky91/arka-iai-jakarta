import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { IdentitasSistemCard } from "@/components/pengaturan/IdentitasSistemCard";
import { ProfilAkunCard } from "@/components/pengaturan/ProfilAkunCard";
import { NotifikasiPreferencesCard } from "@/components/pengaturan/NotifikasiPreferencesCard";
import {
  SistemStatusSection,
  type SystemEnvStatus,
} from "@/components/pengaturan/SistemStatusSection";
import { env } from "@/lib/env";
import { parseStorageProviderKind } from "@/lib/storage";
import { parseHybridCloudinaryFolders } from "@/lib/storage/providers/hybrid";
import { ManajemenUserCard } from "@/components/pengaturan/ManajemenUserCard";
import { RoleManagementCard } from "@/components/pengaturan/RoleManagementCard";
import { DingtalkConfigCard } from "@/components/pengaturan/DingtalkConfigCard";
import { DivisiManager } from "@/components/divisi/DivisiManager";
import { PejabatManager } from "@/components/pejabat/PejabatManager";
import { PengaturanTabs } from "@/components/pengaturan/PengaturanTabs";
import {
  getSystemSettings,
} from "@/server/actions/systemSettings";
import { getCurrentUserAccess } from "@/server/actions/auth";
import { getMyProfile } from "@/server/actions/profile";
import { getMyNotificationPreferences } from "@/server/actions/notificationPreferences";
import {
  listInvitations,
  listUsersForManagement,
} from "@/server/actions/invitations";
import { listDivisi, type DivisiRow } from "@/server/actions/divisi";
import {
  listCapabilityMetadata,
  listRoleManagementRows,
  listRoleOptions,
} from "@/server/actions/roles";
import {
  getDingtalkConfig,
  getDingtalkSyncStatus,
  getDingtalkUserMappings,
} from "@/server/actions/dingtalk/config";
import { listPejabat, type PejabatRow } from "@/server/actions/pejabat";
import { listPegawaiReference } from "@/server/actions/pegawai";
import { listWhatsappMessageTemplates } from "@/server/actions/jadwal-otomatis/whatsapp";

export const metadata: Metadata = {
  title: "Pengaturan | ARKA",
};

export default async function PengaturanPage() {
  const [systemSettingsData, access, profile, notifPrefs, whatsappTemplates] = await Promise.all([
    getSystemSettings(),
    getCurrentUserAccess(),
    getMyProfile(),
    getMyNotificationPreferences(),
    listWhatsappMessageTemplates(),
  ]);

  if (!profile) {
    redirect("/login");
  }

  const isSuperAdmin = access?.isSuperAdmin ?? false;
  const capSet = new Set(access?.capabilities ?? []);
  const hasCap = (cap: Parameters<typeof capSet.has>[0]) =>
    isSuperAdmin || capSet.has(cap);

  const canManagePengaturan = hasCap("pengaturan:manage");
  const canManageUsers = hasCap("users:manage");
  const canManageRoles = hasCap("roles:manage");
  const canViewDivisi = hasCap("divisi:view") || hasCap("divisi:manage");
  const canManageDivisi = hasCap("divisi:manage");
  const canViewPejabat = hasCap("pejabat:view") || hasCap("pejabat:manage");
  const canManagePejabat = hasCap("pejabat:manage");

  let invitations: Awaited<ReturnType<typeof listInvitations>> = [];
  let userRows: Awaited<ReturnType<typeof listUsersForManagement>>["rows"] = [];
  let divisiOptions: Array<{ id: number; nama: string }> = [];
  let divisiRows: DivisiRow[] = [];
  let pejabatRows: PejabatRow[] = [];
  let pegawaiRef: Awaited<ReturnType<typeof listPegawaiReference>> = [];
  let roleOptions: Awaited<ReturnType<typeof listRoleOptions>> = [];
  let roleRows: Awaited<ReturnType<typeof listRoleManagementRows>> = [];
  let capabilityMetadata: Awaited<
    ReturnType<typeof listCapabilityMetadata>
  > | null = null;

  let dingtalkConfig: Awaited<ReturnType<typeof getDingtalkConfig>> | null = null;
  let dingtalkSyncStatus: Awaited<
    ReturnType<typeof getDingtalkSyncStatus>
  > | null = null;
  let dingtalkMappings: Awaited<ReturnType<typeof getDingtalkUserMappings>>["data"] = [];

  const [
    usersBundle,
    divisiData,
    rolesBundle,
    pejabatBundle,
    dingtalkBundle,
  ] = await Promise.all([
    canManageUsers
      ? Promise.all([
          listInvitations(),
          listUsersForManagement().then((r) => r.rows),
          listRoleOptions(),
        ])
      : Promise.resolve(null),
    canManageUsers || canViewDivisi ? listDivisi() : Promise.resolve(null),
    canManageRoles
      ? Promise.all([listRoleManagementRows(), listCapabilityMetadata()])
      : Promise.resolve(null),
    canViewPejabat
      ? Promise.all([listPejabat(), listPegawaiReference()])
      : Promise.resolve(null),
    canManagePengaturan
      ? Promise.all([
          getDingtalkConfig(),
          getDingtalkSyncStatus(),
          getDingtalkUserMappings().then((r) => r.data),
        ])
      : Promise.resolve(null),
  ]);

  if (usersBundle) {
    [invitations, userRows, roleOptions] = usersBundle;
  }
  if (divisiData) {
    divisiRows = divisiData;
    divisiOptions = divisiData.map((r) => ({ id: r.id, nama: r.nama }));
  }
  if (rolesBundle) {
    [roleRows, capabilityMetadata] = rolesBundle;
  }
  if (pejabatBundle) {
    [pejabatRows, pegawaiRef] = pejabatBundle;
  }
  if (dingtalkBundle) {
    [dingtalkConfig, dingtalkSyncStatus, dingtalkMappings] = dingtalkBundle;
  }

  const storageProvider: SystemEnvStatus["storageProvider"] =
    parseStorageProviderKind(env.STORAGE_PROVIDER);

  const envStatus: SystemEnvStatus = {
    storageProvider,
    storageMaxFileMb: env.STORAGE_MAX_FILE_MB,
    storagePublicBaseUrl: env.STORAGE_PUBLIC_BASE_URL,
    storageLocalDir: env.STORAGE_LOCAL_DIR,
    allowedMimeTypes: env.STORAGE_ALLOWED_MIME_TYPES.split(",")
      .map((item) => item.trim())
      .filter(Boolean),
    cloudinaryReady: Boolean(
      env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET,
    ),
    hostedReady: Boolean(
      env.HOSTED_STORAGE_BASE_URL && env.HOSTED_STORAGE_SECRET,
    ),
    hostedBaseUrl: env.HOSTED_STORAGE_BASE_URL,
    hybridCloudinaryFolders: parseHybridCloudinaryFolders(),
    mailjetReady: Boolean(
      env.MAILJET_API_KEY &&
        env.MAILJET_API_SECRET &&
        env.MAILJET_FROM_EMAIL &&
        env.MAILJET_FROM_NAME,
    ),
    brevoReady: Boolean(
      env.BREVO_API_KEY && env.BREVO_FROM_EMAIL && env.BREVO_FROM_NAME,
    ),
    databaseReady: Boolean(env.DATABASE_URL),
    authSecretReady: Boolean(env.BETTER_AUTH_SECRET),
    fonnteConfigured: Boolean(env.FONNTE_TOKEN),
  };

  return (
    <PageWrapper
      title="Pengaturan"
      description="Kelola profil pribadi, preferensi notifikasi, identitas sistem, dan status integrasi."
    >
      <PengaturanTabs
        profil={<ProfilAkunCard initial={profile} />}
        notifikasi={<NotifikasiPreferencesCard initial={notifPrefs} />}
        identitas={
          <IdentitasSistemCard
            initial={systemSettingsData}
            isAdmin={canManagePengaturan}
          />
        }
        sistem={
          <SistemStatusSection
            systemSettings={systemSettingsData}
            isAdmin={canManagePengaturan}
            whatsappTemplates={whatsappTemplates}
            envStatus={envStatus}
          />
        }
        manajemenUser={
          canManageUsers ? (
            <ManajemenUserCard
              invitations={invitations}
              users={userRows}
              divisiOptions={divisiOptions}
              roleOptions={roleOptions}
              currentUserId={profile.id}
              invitationWhatsappTemplate={
                whatsappTemplates.find((t) => t.templateKey === "user_invitation")
                  ?.content
              }
            />
          ) : undefined
        }
        roleManagement={
          canManageRoles && capabilityMetadata ? (
            <RoleManagementCard
              roles={roleRows}
              capabilityGroups={capabilityMetadata.groups}
              capabilityLabels={capabilityMetadata.labels}
            />
          ) : undefined
        }
        dingtalk={
          canManagePengaturan ? (
            <DingtalkConfigCard
              initialConfig={dingtalkConfig?.data ?? null}
              initialSyncStatus={dingtalkSyncStatus?.data ?? null}
              initialMappings={dingtalkMappings}
            />
          ) : undefined
        }
        divisi={
          canViewDivisi ? (
            <DivisiManager initialData={divisiRows} canManage={canManageDivisi} />
          ) : undefined
        }
        pejabat={
          canViewPejabat ? (
            <PejabatManager
              initialData={pejabatRows}
              canManage={canManagePejabat}
              userOptions={pegawaiRef.map((item) => ({
                id: item.id,
                label: `${item.namaLengkap} - ${item.email}`,
              }))}
            />
          ) : undefined
        }
      />
    </PageWrapper>
  );
}
