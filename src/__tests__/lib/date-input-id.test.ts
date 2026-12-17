import {describe,it,expect} from "vitest";
import {parseIndonesianDate,formatIndonesianDate,formatDateDraft,validOperationalDate} from "@/lib/date-input-id";
describe("date drafts",()=>{
 it("does not commit partial year",()=>{for(const s of ["17/12/2","17/12/20","17/12/202","17/12/0020","31/02/2026"])expect(parseIndonesianDate(s)).toBeNull();});
 it("round trips date and leap year",()=>{expect(parseIndonesianDate("17/12/2026")).toBe("2026-12-17");expect(formatIndonesianDate("2027-01-02")).toBe("02/01/2027");expect(parseIndonesianDate("29/02/2028")).toBe("2028-02-29");expect(validOperationalDate("2026-02-29")).toBe(false);expect(formatDateDraft("17122026")).toBe("17/12/2026");});
});
