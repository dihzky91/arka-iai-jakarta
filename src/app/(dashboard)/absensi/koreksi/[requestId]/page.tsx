import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageWrapper } from "@/components/layout/PageWrapper";
import {
  AttendanceCorrectionDetail,
  type AttendanceCorrectionDetailData,
} from "@/components/absensi/AttendanceCorrectionDetail";
import { requireSession } from "@/server/actions/auth";
import { getAttendanceCorrectionDetail } from "@/server/actions/attendance-correction";
import { userHasExplicitCapability } from "@/server/lib/user-capabilities";

export const metadata: Metadata = {
  title: "Detail Koreksi Absensi | ARKA",
};

type PageProps = {
  params: Promise<{ requestId: string }>;
};

export default async function Page({ params }: PageProps) {
  const { requestId } = await params;
  const session = await requireSession();

  const [canApprove, canManage] = await Promise.all([
    userHasExplicitCapability(
      session.user.id,
      "absensi:correction_approve",
    ),
    userHasExplicitCapability(session.user.id, "absensi:manage"),
  ]);

  const res = await getAttendanceCorrectionDetail({ requestId });
  if (!res.ok) {
    if (res.code === "NOT_FOUND" || res.code === "FORBIDDEN") {
      notFound();
    }
    return (
      <PageWrapper title="Detail Koreksi Absensi" backHref="/absensi/koreksi">
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {res.error}
        </p>
      </PageWrapper>
    );
  }

  return (
    <PageWrapper
      title="Detail Koreksi Absensi"
      description="Status, nilai usulan, riwayat keputusan, dan aksi sesuai peran."
      backHref="/absensi/koreksi"
    >
      <AttendanceCorrectionDetail
        initial={
          {
            scope: res.scope,
            request: res.request,
          } as AttendanceCorrectionDetailData
        }
        canApprove={canApprove}
        canManage={canManage}
      />
    </PageWrapper>
  );
}
