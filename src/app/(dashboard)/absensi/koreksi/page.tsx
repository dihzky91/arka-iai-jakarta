import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";

import { PageWrapper } from "@/components/layout/PageWrapper";
import { AttendanceCorrectionList } from "@/components/absensi/AttendanceCorrectionList";
import { Button } from "@/components/ui/button";
import { requireSession } from "@/server/actions/auth";
import { userHasExplicitCapability } from "@/server/lib/user-capabilities";

export const metadata: Metadata = {
  title: "Koreksi Absensi | ARKA",
};

export default async function Page() {
  const session = await requireSession();
  const [canRequest, canApprove, canManage] = await Promise.all([
    userHasExplicitCapability(
      session.user.id,
      "absensi:correction_request",
    ),
    userHasExplicitCapability(
      session.user.id,
      "absensi:correction_approve",
    ),
    userHasExplicitCapability(session.user.id, "absensi:manage"),
  ]);

  if (!canRequest && !canApprove && !canManage) {
    redirect("/absensi");
  }

  return (
    <PageWrapper
      title="Koreksi Absensi"
      description="Pengajuan, persetujuan, dan pengalihan koreksi jam absensi."
      backHref="/absensi"
    >
      <div className="space-y-4">
        {canRequest && (
          <div className="flex justify-end">
            <Button asChild size="sm" className="min-h-10 sm:min-h-9">
              <Link href="/absensi/koreksi/baru">
                <Plus className="mr-1.5 h-4 w-4" />
                Ajukan Koreksi
              </Link>
            </Button>
          </div>
        )}
        <AttendanceCorrectionList
          canRequest={canRequest}
          canApprove={canApprove}
          canManage={canManage}
        />
      </div>
    </PageWrapper>
  );
}
