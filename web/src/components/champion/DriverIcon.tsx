import type { Driver, DriverKind } from "@/lib/item-drivers";

// A "why players buy it" driver as an icon (lib/item-drivers.ts): the augment's own icon, or a small generic glyph
// for a lineup (magic damage, shields, marksmen, tanks, supports), drawn in currentColor.
const PATH: Record<string, string> = {
  magic: "M8 1.5l1.6 4.9 4.9 1.6-4.9 1.6L8 14.5l-1.6-4.9L1.5 8l4.9-1.6z",
  shields: "M8 1.8l5 1.9v4.1c0 3.1-2.1 5.4-5 6.4-2.9-1-5-3.3-5-6.4V3.7z",
  marksmen: "M8 3a5 5 0 1 0 0 10A5 5 0 0 0 8 3zM8 1v4M8 11v4M1 8h4M11 8h4",
  tanks: "M3 13.5V7.5a5 5 0 0 1 10 0v6M3 9.5h10M8 9.5v4",
  supports: "M8 13.5S2.2 9.8 2.2 5.9A2.9 2.9 0 0 1 8 4.6a2.9 2.9 0 0 1 5.8 1.3c0 3.9-5.8 7.6-5.8 7.6z",
};
const glyph = (k: DriverKind) => PATH[k.replace(/^ally-/, "")] ?? (k === "ally-mages" ? PATH.magic : PATH.shields);

export default function DriverIcon({ d, size = 16, className }: { d: Driver; size?: number; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- self-hosted 16px icon, as elsewhere on the card
  if ("augment" in d) return <img className={className ? `round ${className}` : "round"} src={`/icons/augments/${d.augment}.webp`} alt="" width={size} height={size} loading="lazy" />;
  return (
    <svg className={className ? `cp-driver-glyph ${className}` : "cp-driver-glyph"} viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path d={glyph(d.kind)} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
