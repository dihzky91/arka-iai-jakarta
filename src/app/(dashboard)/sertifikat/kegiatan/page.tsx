import type { Metadata } from "next";
import { AccessDenied } from "@/components/layout/AccessDenied";
import { PageWrapper } from "@/components/layout/PageWrapper";
import { isForbiddenError } from "@/lib/forbidden-error";
import { EventManager } from "@/components/sertifikat/EventManager";
import {
  listEventTemplateOptions,
  listEvents,
} from "@/server/actions/sertifikat/events";
import { listSignatories } from "@/server/actions/sertifikat/signatories";

export const metadata: Metadata = {
  title: "Kegiatan Sertifikat | ARKA",
};

export default async function Page() {
  let loaded: [
    Awaited<ReturnType<typeof listEvents>>,
    Awaited<ReturnType<typeof listSignatories>>,
    Awaited<ReturnType<typeof listEventTemplateOptions>>,
  ];
  try {
    loaded = await Promise.all([listEvents(), listSignatories(), listEventTemplateOptions()]);
  } catch (error) {
    if (isForbiddenError(error)) return <AccessDenied />;
    throw error;
  }
  const [eventList, signatories, templates] = loaded;

  return (
    <PageWrapper
      title="Sertifikat & Kegiatan"
      description="Kelola kegiatan, penandatangan, peserta, dan QR verifikasi sertifikat."
    >
      <EventManager
        initialEventList={eventList}
        signatoryOptions={signatories}
        templateOptions={templates}
      />
    </PageWrapper>
  );
}
