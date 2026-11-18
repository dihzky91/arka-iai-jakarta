import { MessageSquare } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { JadwalDetailProps } from "./jadwal-detail/types";
import { APP_TIME_ZONE } from "@/lib/utils";

interface KelasLogTabProps {
  logs: JadwalDetailProps["whatsappLogs"];
}

function formatDateTime(value: Date) {
  return value.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: APP_TIME_ZONE,
  });
}

export function KelasLogTab({ logs }: KelasLogTabProps) {
  return (
    <Card className="rounded-[24px]">
      <CardContent className="pt-6">
        <div className="mb-4 flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-primary" />
          <p className="text-sm font-medium">Log Aktivitas WhatsApp</p>
        </div>

        {logs.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
            Belum ada log aktivitas WhatsApp untuk kelas ini.
          </p>
        ) : (
          <div className="space-y-2">
            {logs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border p-3 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary" className="text-[10px]">
                      {log.templateKey}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {log.recipientRole}
                      {log.recipientName ? ` · ${log.recipientName}` : ""}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {formatDateTime(log.sentAt)}
                  </span>
                </div>
                <p className="mt-1.5 line-clamp-2 whitespace-pre-line text-sm text-muted-foreground">
                  {log.messageContent}
                </p>
                {log.recipientWhatsappNumber && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {log.recipientWhatsappNumber}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
