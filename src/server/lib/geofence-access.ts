import "server-only";

import { requireExplicitCapability } from "@/server/actions/auth";

export async function requireGeofenceManagement(operation: string) {
  try {
    return await requireExplicitCapability("absensi:manage");
  } catch (error) {
    if (error instanceof Error && ["Unauthorized", "Forbidden"].includes(error.message)) {
      console.warn("[attendance] geofence access denied", {
        operation,
        reason: error.message,
      });
    }
    throw error;
  }
}
