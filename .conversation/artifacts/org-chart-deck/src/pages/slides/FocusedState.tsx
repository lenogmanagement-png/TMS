export default function FocusedState() {
  return (
    <div className="relative w-screen h-screen overflow-hidden" style={{ background: "#0f1629" }}>
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 50% 70% at 75% 50%, rgba(129,140,248,0.06) 0%, transparent 65%)" }} />

      {/* Slide number + label */}
      <div style={{ position: "absolute", top: "6vh", left: "6vw", display: "flex", alignItems: "center", gap: "1vw" }}>
        <span style={{ fontSize: "1.2vw", fontFamily: "'DM Sans', sans-serif", color: "#818cf8", fontWeight: 700, letterSpacing: "0.15em", textTransform: "uppercase" }}>02</span>
        <div style={{ width: "2.5vw", height: "1px", background: "#818cf8", opacity: 0.5 }} />
        <span style={{ fontSize: "1.2vw", fontFamily: "'DM Sans', sans-serif", color: "#475569", fontWeight: 500, letterSpacing: "0.1em", textTransform: "uppercase" }}>Focused State</span>
      </div>

      {/* Left text panel */}
      <div style={{ position: "absolute", left: "6vw", top: "50%", transform: "translateY(-52%)", width: "36vw" }}>
        <h2 style={{ fontSize: "4.2vw", fontFamily: "'DM Sans', sans-serif", color: "#e2e8f0", fontWeight: 700, lineHeight: 1.1, letterSpacing: "-0.025em", margin: 0, marginBottom: "4vh", textWrap: "balance" } as React.CSSProperties}>
          Selected circle rises to 12 o'clock
        </h2>
        <div style={{ display: "flex", flexDirection: "column", gap: "2.4vh" }}>
          <div style={{ display: "flex", gap: "1.2vw", alignItems: "flex-start" }}>
            <div style={{ width: "0.7vw", height: "0.7vw", borderRadius: "50%", background: "#818cf8", flexShrink: 0, marginTop: "0.6vh" }} />
            <p style={{ fontSize: "2vw", fontFamily: "'DM Sans', sans-serif", color: "#cbd5e1", fontWeight: 400, margin: 0, lineHeight: 1.45 }}>
              Selected satellite springs to orbit top — directly above center
            </p>
          </div>
          <div style={{ display: "flex", gap: "1.2vw", alignItems: "flex-start" }}>
            <div style={{ width: "0.7vw", height: "0.7vw", borderRadius: "50%", background: "#0d9488", flexShrink: 0, marginTop: "0.6vh" }} />
            <p style={{ fontSize: "2vw", fontFamily: "'DM Sans', sans-serif", color: "#cbd5e1", fontWeight: 400, margin: 0, lineHeight: 1.45 }}>
              Connecting line tracks the circle in real time via spring physics
            </p>
          </div>
          <div style={{ display: "flex", gap: "1.2vw", alignItems: "flex-start" }}>
            <div style={{ width: "0.7vw", height: "0.7vw", borderRadius: "50%", background: "#475569", flexShrink: 0, marginTop: "0.6vh" }} />
            <p style={{ fontSize: "2vw", fontFamily: "'DM Sans', sans-serif", color: "#cbd5e1", fontWeight: 400, margin: 0, lineHeight: 1.45 }}>
              Other satellites shrink to 52% and fade to 25% opacity
            </p>
          </div>
        </div>
        <p style={{ fontSize: "1.5vw", fontFamily: "'DM Sans', sans-serif", color: "#475569", fontWeight: 400, margin: 0, marginTop: "3.5vh" }}>
          Click center or the same satellite to return to default
        </p>
      </div>

      {/* Right SVG diagram — focused state */}
      <svg
        style={{ position: "absolute", right: "3vw", top: "50%", transform: "translateY(-50%)", width: "50vw", height: "78vh" }}
        viewBox="0 0 420 400"
        preserveAspectRatio="xMidYMid meet"
      >
        {/* Orbit ring */}
        <circle cx="210" cy="220" r="145" fill="none" stroke="#1e293b" strokeWidth="1.5" strokeDasharray="4 6" />
        {/* Inner ring */}
        <circle cx="210" cy="220" r="74" fill="none" stroke="#1e293b" strokeWidth="1.2" />

        {/* Dimmed satellites — sat1-4 at small size */}
        <circle cx="255" cy="358" r="18" fill="#fbbf24" fillOpacity="0.1" />
        <circle cx="255" cy="358" r="18" fill="none" stroke="#fbbf24" strokeWidth="1.5" strokeOpacity="0.25" />

        <circle cx="93" cy="305" r="18" fill="#34d399" fillOpacity="0.1" />
        <circle cx="93" cy="305" r="18" fill="none" stroke="#34d399" strokeWidth="1.5" strokeOpacity="0.25" />

        <circle cx="93" cy="135" r="18" fill="#f87171" fillOpacity="0.1" />
        <circle cx="93" cy="135" r="18" fill="none" stroke="#f87171" strokeWidth="1.5" strokeOpacity="0.25" />

        <circle cx="255" cy="82" r="18" fill="#a78bfa" fillOpacity="0.1" />
        <circle cx="255" cy="82" r="18" fill="none" stroke="#a78bfa" strokeWidth="1.5" strokeOpacity="0.25" />

        {/* Connecting line — from top of center to bottom of focused circle */}
        <line x1="210" y1="160" x2="210" y2="125" stroke="#818cf8" strokeWidth="2" strokeOpacity="0.9" />
        <circle cx="210" cy="125" r="4.5" fill="#818cf8" fillOpacity="0.9" />
        <circle cx="210" cy="160" r="3" fill="#818cf8" fillOpacity="0.9" />

        {/* Center circle — dimmed */}
        <circle cx="210" cy="220" r="60" fill="#0d9488" fillOpacity="0.1" />
        <circle cx="210" cy="220" r="60" fill="none" stroke="#0d9488" strokeWidth="2" strokeOpacity="0.45" />
        <text x="210" y="215" textAnchor="middle" fill="#0d9488" fontSize="12" fontFamily="DM Sans, sans-serif" fontWeight="700" opacity="0.5">Top</text>
        <text x="210" y="233" textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="DM Sans, sans-serif" fontWeight="400" opacity="0.5">Management</text>

        {/* Focused satellite — sat0 at top (1.5× size) */}
        <circle cx="210" cy="82" r="52" fill="#818cf8" fillOpacity="0.22" />
        <circle cx="210" cy="82" r="52" fill="none" stroke="#818cf8" strokeWidth="3" />
        <text x="210" y="78" textAnchor="middle" fill="#818cf8" fontSize="11" fontFamily="DM Sans, sans-serif" fontWeight="700">Sarah</text>
        <text x="210" y="94" textAnchor="middle" fill="#c7d2fe" fontSize="10" fontFamily="DM Sans, sans-serif" fontWeight="400">Director</text>

        {/* "FOCUSED" label */}
        <text x="210" y="18" textAnchor="middle" fill="#818cf8" fontSize="10" fontFamily="DM Sans, sans-serif" fontWeight="700" letterSpacing="2">SELECTED</text>
        <line x1="160" y1="22" x2="190" y2="22" stroke="#818cf8" strokeWidth="0.8" strokeOpacity="0.4" />
        <line x1="230" y1="22" x2="260" y2="22" stroke="#818cf8" strokeWidth="0.8" strokeOpacity="0.4" />

        {/* Dim label */}
        <text x="345" y="224" textAnchor="start" fill="#475569" fontSize="10" fontFamily="DM Sans, sans-serif" fontWeight="400">25% opacity</text>
        <text x="345" y="238" textAnchor="start" fill="#475569" fontSize="10" fontFamily="DM Sans, sans-serif" fontWeight="400">52% scale</text>
      </svg>
    </div>
  );
}
