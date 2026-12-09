/**
 * Penjaga "respons terbaru menang" untuk request async di komponen klien.
 * Dipakai mis. saat berpindah tanggal/tab dengan cepat: hanya respons dari
 * request terakhir yang boleh mengubah state.
 */
export interface LatestRequestTracker {
  begin(): number;
  isLatest(token: number): boolean;
}

export function createLatestRequestTracker(): LatestRequestTracker {
  let latest = 0;
  return {
    begin() {
      latest += 1;
      return latest;
    },
    isLatest(token: number) {
      return token === latest;
    },
  };
}
