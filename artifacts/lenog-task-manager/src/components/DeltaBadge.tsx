import { ArrowUp, ArrowDown } from "lucide-react";

/** Small pill showing a month-over-month progress change, e.g. "+2%" in green or "-3%" in red. */
export function DeltaBadge({ delta, size = "sm" }: { delta: number | null; size?: "sm" | "md" }) {
  if (delta === null) return null;
  const isUp = delta > 0;
  const isDown = delta < 0;
  const color = isUp ? "#16a34a" : isDown ? "#dc2626" : "#94a3b8";
  const bg = isUp ? "rgba(22,163,74,0.12)" : isDown ? "rgba(220,38,38,0.12)" : "rgba(148,163,184,0.15)";
  const label = delta === 0 ? "No change" : `${isUp ? "+" : ""}${delta}%`;
  const fontSize = size === "sm" ? 9 : 11;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 2, color, background: bg,
      borderRadius: 999, padding: size === "sm" ? "1px 6px" : "2px 8px", fontSize, fontWeight: 700, lineHeight: 1.4, whiteSpace: "nowrap",
    }}>
      {isUp && <ArrowUp size={fontSize} strokeWidth={3} />}
      {isDown && <ArrowDown size={fontSize} strokeWidth={3} />}
      {label}
    </span>
  );
}
