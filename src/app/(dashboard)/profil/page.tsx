import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { UserProfileCard } from "@/components/profil/UserProfileCard";
import { ChangePasswordCard } from "@/components/profil/ChangePasswordCard";
import { PasskeyManagementCard } from "@/components/profil/PasskeyManagementCard";
import { NotifikasiPreferencesCard } from "@/components/pengaturan/NotifikasiPreferencesCard";
import { PushDevicesCard } from "@/components/pengaturan/PushDevicesCard";
import { getMyProfile } from "@/server/actions/profile";
import { getMyNotificationPreferences } from "@/server/actions/notificationPreferences";
import { listMyPushDevices } from "@/server/actions/pushSubscriptions";

export const metadata: Metadata = {
  title: "Profil Saya | ARKA",
};

export default async function ProfilPage() {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");

  const [notifPrefs, pushOverview] = await Promise.all([
    getMyNotificationPreferences(),
    listMyPushDevices(),
  ]);

  return (
    <PageWrapper
      title="Profil Saya"
      description="Kelola nama, foto, keamanan biometrik, preferensi notifikasi, dan perangkat Web Push Anda."
    >
      <div className="max-w-3xl space-y-6">
        <UserProfileCard initial={profile} />
        <ChangePasswordCard />
        <PasskeyManagementCard />
        <NotifikasiPreferencesCard
          initial={notifPrefs}
          initialPush={pushOverview}
        />
        <PushDevicesCard initial={pushOverview} />
      </div>
    </PageWrapper>
  );
}
