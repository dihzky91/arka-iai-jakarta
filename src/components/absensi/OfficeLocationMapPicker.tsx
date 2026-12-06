"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

interface OfficeLocationMapPickerProps {
  lat: number;
  lng: number;
  radiusMeter: number;
  onChange: (lat: number, lng: number) => void;
}

const PIN_ICON = L.divIcon({
  className: "arka-map-pin",
  html: `<div style="
    width: 28px;
    height: 28px;
    border-radius: 50% 50% 50% 0;
    background: #0f4c81;
    border: 3px solid #ffffff;
    box-shadow: 0 2px 8px rgba(0,0,0,0.35);
    transform: rotate(-45deg);
    margin-left: -14px;
    margin-top: -28px;
  "></div>`,
  iconSize: [28, 28],
  iconAnchor: [0, 0],
});

export function OfficeLocationMapPicker({
  lat,
  lng,
  radiusMeter,
  onChange,
}: OfficeLocationMapPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Init Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const validLat = Number.isFinite(lat) ? lat : -6.2088;
    const validLng = Number.isFinite(lng) ? lng : 106.8456;
    const validRadius = Number.isFinite(radiusMeter) ? Math.max(20, radiusMeter) : 150;

    const map = L.map(containerRef.current, {
      center: [validLat, validLng],
      zoom: 17,
      zoomControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 19,
    }).addTo(map);

    const marker = L.marker([validLat, validLng], {
      draggable: true,
      icon: PIN_ICON,
    }).addTo(map);

    const circle = L.circle([validLat, validLng], {
      radius: validRadius,
      color: "#0f4c81",
      fillColor: "#0f4c81",
      fillOpacity: 0.15,
      weight: 2,
    }).addTo(map);

    marker.on("dragend", () => {
      const pos = marker.getLatLng();
      circle.setLatLng(pos);
      onChangeRef.current(
        Number(pos.lat.toFixed(6)),
        Number(pos.lng.toFixed(6)),
      );
    });

    map.on("click", (e: L.LeafletMouseEvent) => {
      marker.setLatLng(e.latlng);
      circle.setLatLng(e.latlng);
      onChangeRef.current(
        Number(e.latlng.lat.toFixed(6)),
        Number(e.latlng.lng.toFixed(6)),
      );
    });

    mapRef.current = map;
    markerRef.current = marker;
    circleRef.current = circle;

    // Pastikan ukuran tile rapi setelah animasi Dialog selesai
    const resizeTimer = setTimeout(() => {
      map.invalidateSize();
    }, 250);

    return () => {
      clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync marker, circle, dan view saat koordinat / radius berubah dari luar
  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    const circle = circleRef.current;
    if (!map || !marker || !circle) return;

    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      const current = marker.getLatLng();
      const movedSignificantly =
        Math.abs(current.lat - lat) > 0.00001 ||
        Math.abs(current.lng - lng) > 0.00001;
      marker.setLatLng([lat, lng]);
      circle.setLatLng([lat, lng]);
      if (movedSignificantly) {
        map.panTo([lat, lng], { animate: true });
      }
    }

    if (Number.isFinite(radiusMeter) && radiusMeter >= 20) {
      circle.setRadius(radiusMeter);
    }
  }, [lat, lng, radiusMeter]);

  return (
    <div className="relative overflow-hidden rounded-lg border">
      <div ref={containerRef} className="z-0 h-[240px] w-full" />
      <p className="border-t bg-muted/40 px-3 py-1.5 text-[11px] text-muted-foreground">
        Klik langsung di peta atau geser pin biru untuk menentukan titik tepat
        gedung kantor. Lingkaran biru menunjukkan area radius WFO.
      </p>
    </div>
  );
}
