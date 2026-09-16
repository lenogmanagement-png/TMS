export default function DefaultState() {
  return (
    <div className="relative w-screen h-screen overflow-hidden" style={{ background: "#0f1629" }}>
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 50% 70% at 75% 50%, rgba(13,148,136,0.06) 0%, transparent 65%)" }} />

      {/* Slide number + label — top left */}
      <div style={{ position: "absolute", top: "6vh", left: "6vw", display: "flex", alignItems: "center", gap: "1vw" }}>
        <span style={{ fontSize: "1.2vw", fontFamily: "'DM Sans', sans-serif", color: "#0d9488", fontWeight: 700, letterSpacing: "0.15em", textTransform: "uppercase" }}>01</span>
        <div style={{ width: "2.5vw", height: "1px", background: "#0d9488", opacity: 0.5 }} />
        <span style={{ fontSize: "1.2vw", fontFamily: "'DM Sans', sans-serif", color: "#475569", fontWeight: 500, letterSpacing: "0.1em", textTransform: "uppercase" }}>Default State</span>
      </div>

      {/* Left text panel */}
      <div style={{ position: "absolute", left: "6vw", top: "50%", transform: "translateY(-52%)", width: "36vw" }}>
        <h2 style={{ fontSize: "4.2vw", fontFamily: "'DM Sans', sans-serif", color: "#e2e8f0", fontWeight: 700, lineHeight: 1.1, letterSpacing: "-0.025em", margin: 0, marginBottom: "4vh", textWrap: "balance" } as React.CSSProperties}>
          All circles in orbit
        </h2>
        <div style={{ display: "flex", flexDirection: "column", gap: "2.4vh" }}>
          <div style={{ display: "flex", gap: "1.2vw", alignItems: "flex-start" }}>
            <div style={{ width: "0.7vw", height: "0.7vw", borderRadius: "50%", background: "#0d9488", flexShrink: 0, marginTop: "0.6vh" }} />
            <p style={{ fontSize: "2vw", fontFamily: "'DM Sans', sans-serif", color: "#cbd5e1", fontWeight: 400, margin: 0, lineHeight: 1.45 }}>
              Center circle holds the Top Management slot
            </p>
          </div>
          <div style={{ display: "flex", gap: "1.2vw", alignItems: "flex-start" }}>
            <div style={{ width: "0.7vw", height: "0.7vw", borderRadius: "50%", background: "#818cf8", flexShrink: 0, marginTop: "0.6vh" }} />
            <p style={{ fontSize: "2vw", fontFamily: "'DM Sans', sans-serif", color: "#cbd5e1", fontWeight: 400, margin: 0, lineHeight: 1.45 }}>
              Satellites sit at equal angles on the orbit ring
            </p>
          </div>
          <div style={{ display: "flex", gap: "1.2vw", alignItems: "flex-start" }}>
            <div style={{ width: "0.7vw", height: "0.7vw", borderRadius: "50%", background: "#fbbf24", flexShrink: 0, marginTop: "0.6vh" }} />
            <p style={{ fontSize: "2vw", fontFamily: "'DM Sans', sans-serif", color: "#cbd5e1", fontWeight: 400, margin: 0, lineHeight: 1.45 }}>
              Lines connect center to each satellite with colored dot markers
            </p>
          </div>
        </div>
        <p style={{ fontSize: "1.5vw", fontFamily: "'DM Sans', sans-serif", color: "#475569", fontWeight: 400, margin: 0, marginTop: "3.5vh" }}>
          Click any satellite to trigger the morph animation
        </p>
      </div>

      {/* Right SVG diagram */}
      <svg
        style={{ position: "absolute", right: "3vw", top: "50%", transform: "translateY(-50%)", width: "50vw", height: "78vh" }}
        viewBox="0 0 420 400"
        preserveAspectRatio="xMidYMid meet"
      >
        {/* Orbit ring */}
        <circle cx="210" cy="210" r="145" fill="none" stroke="#1e293b" strokeWidth="1.5" strokeDasharray="4 6" />
        {/* Inner ring */}
        <circle cx="210" cy="210" r="74" fill="none" stroke="#1e293b" strokeWidth="1.2" />

        {/* Lines + dots — sat0 (right, indigo) */}
        <line x1="282" y1="210" x2="316" y2="210" stroke="#818cf8" strokeWidth="2" />
        <circle cx="282" cy="210" r="3.5" fill="#818cf8" />
        <circle cx="316" cy="210" r="5" fill="#818cf8" />

        {/* Lines + dots — sat1 (bottom-right, amber) */}
        <line x1="232" y1="278" x2="243" y2="311" stroke="#fbbf24" strokeWidth="2" />
        <circle cx="232" cy="278" r="3.5" fill="#fbbf24" />
        <circle cx="243" cy="311" r="5" fill="#fbbf24" />

        {/* Lines + dots — sat2 (bottom-left, emerald) */}
        <line x1="152" y1="257" x2="124" y2="277" stroke="#34d399" strokeWidth="2" />
        <circle cx="152" cy="257" r="3.5" fill="#34d399" />
        <circle cx="124" cy="277" r="5" fill="#34d399" />

        {/* Lines + dots — sat3 (top-left, rose) */}
        <line x1="152" y1="163" x2="124" y2="143" stroke="#f87171" strokeWidth="2" />
        <circle cx="152" cy="163" r="3.5" fill="#f87171" />
        <circle cx="124" cy="143" r="5" fill="#f87171" />

        {/* Lines + dots — sat4 (top-right, violet) */}
        <line x1="232" y1="142" x2="243" y2="109" stroke="#a78bfa" strokeWidth="2" />
        <circle cx="232" cy="142" r="3.5" fill="#a78bfa" />
        <circle cx="243" cy="109" r="5" fill="#a78bfa" />

        {/* Center circle */}
        <circle cx="210" cy="210" r="60" fill="#0d9488" fillOpacity="0.25" />
        <circle cx="210" cy="210" r="60" fill="none" stroke="#0d9488" strokeWidth="2.5" />
        <text x="210" y="205" textAnchor="middle" fill="#0d9488" fontSize="12" fontFamily="DM Sans, sans-serif" fontWeight="700">Top</text>
        <text x="210" y="223" textAnchor="middle" fill="#94a3b8" fontSize="11" fontFamily="DM Sans, sans-serif" fontWeight="400">Management</text>

        {/* Satellite circles */}
        <circle cx="355" cy="210" r="35" fill="#818cf8" fillOpacity="0.2" />
        <circle cx="355" cy="210" r="35" fill="none" stroke="#818cf8" strokeWidth="2.5" />

        <circle cx="255" cy="348" r="35" fill="#fbbf24" fillOpacity="0.2" />
        <circle cx="255" cy="348" r="35" fill="none" stroke="#fbbf24" strokeWidth="2.5" />

        <circle cx="93" cy="295" r="35" fill="#34d399" fillOpacity="0.2" />
        <circle cx="93" cy="295" r="35" fill="none" stroke="#34d399" strokeWidth="2.5" />

        <circle cx="93" cy="125" r="35" fill="#f87171" fillOpacity="0.2" />
        <circle cx="93" cy="125" r="35" fill="none" stroke="#f87171" strokeWidth="2.5" />

        <circle cx="255" cy="72" r="35" fill="#a78bfa" fillOpacity="0.2" />
        <circle cx="255" cy="72" r="35" fill="none" stroke="#a78bfa" strokeWidth="2.5" />
      </svg>
    </div>
  );
}
