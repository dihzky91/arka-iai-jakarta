import { describe, expect, it } from "vitest";
import { getVisibleNavigationSections } from "@/components/layout/navigation";

describe("logbook navigation", () => {
  const legacyAdmin = { userRole: "admin" as const, userCapabilities: [], isSuperAdmin: true };
  const hrefs = (allowed: boolean) => getVisibleNavigationSections({ ...legacyAdmin, logbookViewAllowed: allowed })
    .flatMap(section => section.items.map(item => item.href));
  it("does not use legacy admin bypass for logbook", () => {
    expect(hrefs(false)).not.toContain("/jadwal-ujian/catatan-weekend");
    expect(hrefs(false)).toContain("/cuti");
  });
  it("shows logbook with dedicated access", () => {
    expect(hrefs(true)).toContain("/jadwal-ujian/catatan-weekend");
  });
});
