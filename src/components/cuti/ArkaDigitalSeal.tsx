"use client";

import styles from "./ArkaDigitalSeal.module.css";

export type ArkaSealStatus = "pending" | "stage1" | "final";
const states = {
  pending: { color: "#64748b", label: "MENUNGGU", sub: "PERSETUJUAN" },
  stage1: { color: "#1d4ed8", label: "TAHAP 1", sub: "DISETUJUI" },
  final: { color: "#047857", label: "DISETUJUI", sub: "FINAL" },
} as const;

export function ArkaDigitalSeal({ status, animate = false, className = "h-32 w-32" }: {
  status: ArkaSealStatus;
  animate?: boolean;
  className?: string;
}) {
  const state = states[status];
  return (
    <svg viewBox="0 0 144 144" role="img" aria-label={`ARKA Digital Seal: ${state.label} ${state.sub}`}
      className={`${className} ${animate ? styles.stamp : ""}`}>
      <circle cx="72" cy="72" r="67" fill="white" stroke={state.color} strokeWidth="2.5" />
      <circle cx="72" cy="72" r="61" fill="none" stroke={state.color} strokeWidth="1" />
      <g fill={state.color} textAnchor="middle" fontFamily="Arial, sans-serif">
        <text x="72" y="38" fontSize="11" fontWeight="700" letterSpacing="1.5">ARKA</text>
        <text x="72" y="51" fontSize="8" fontWeight="600" letterSpacing="1">DIGITAL SEAL</text>
        <path d={status === "pending" ? "M66 65h12M66 70h12" : "M62 67l7 7 14-15"} fill="none" stroke={state.color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <text x="72" y="90" fontSize="13" fontWeight="700">{state.label}</text>
        <text x="72" y="103" fontSize="9" fontWeight="700" letterSpacing=".8">{state.sub}</text>
        <text x="72" y="116" fontSize="7">IAI DKI JAKARTA</text>
      </g>
    </svg>
  );
}
