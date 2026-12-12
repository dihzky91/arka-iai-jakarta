/**
 * Parse koordinat dari link Google Maps panjang atau teks "lat, lng".
 * Link pendek (maps.app.goo.gl) tidak memuat koordinat sehingga tidak terbaca.
 */
export function tryParseCoordinatesOrGoogleMapsUrl(
  input: string,
): { lat: number; lng: number } | null {
  const text = input.trim();
  const match =
    // Pin exact di Google Maps URL: "!3d-6.197!4d106.832"
    text.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ??
    // "@-6.197,106.832" atau "q=-6.197,106.832"
    text.match(/(?:@|[?&]q=)(-?\d+\.\d+),\s*(-?\d+\.\d+)/) ??
    // "-6.1974, 106.8321"
    text.match(/^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
