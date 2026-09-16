export default function TitleSlide() {
  return (
    <div className="relative w-screen h-screen overflow-hidden" style={{ background: "#0f1629" }}>
      {/* Background gradient */}
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 60% 80% at 80% 50%, rgba(13,148,136,0.08) 0%, transparent 70%)" }} />

      {/* Decorative orbit rings — right side */}
      <svg
        style={{ position: "absolute", right: "-8vw", top: "50%", transform: "translateY(-50%)", width: "58vw", height: "90vh", opacity: 0.13 }}
        viewBox="0 0 420 400"
        preserveAspectRatio="xMidYMid meet"
      >
        <circle cx="210" cy="200" r="165" fill="none" stroke="#0d9488" strokeWidth="0.8" strokeDasharray="3 6" />
        <circle cx="210" cy="200" r="74" fill="none" stroke="#0d9488" strokeWidth="0.8" />
        <circle cx="210" cy="200" r="60" fill="#0d9488" fillOpacity="0.9" />
        <circle cx="375" cy="200" r="35" fill="#818cf8" fillOpacity="0.9" />
        <circle cx="261" cy="357" r="35" fill="#fbbf24" fillOpacity="0.9" />
        <circle cx="82" cy="308" r="35" fill="#34d399" fillOpacity="0.9" />
        <circle cx="82" cy="92" r="35" fill="#f87171" fillOpacity="0.9" />
        <circle cx="261" cy="43" r="35" fill="#a78bfa" fillOpacity="0.9" />
      </svg>

      {/* Left content */}
      <div style={{ position: "absolute", left: "7vw", top: "50%", transform: "translateY(-50%)" }}>
        <p style={{ fontSize: "1.3vw", fontFamily: "'DM Sans', sans-serif", color: "#0d9488", fontWeight: 700, letterSpacing: "0.18em", textTransform: "uppercase", margin: 0, marginBottom: "2.2vh" }}>
          Lenog Task Management
        </p>
        <div style={{ width: "3.5vw", height: "0.35vh", background: "#0d9488", marginBottom: "3.5vh", borderRadius: "2px" }} />
        <h1 style={{ fontSize: "7vw", fontFamily: "'DM Sans', sans-serif", color: "#e2e8f0", fontWeight: 700, lineHeight: 1.0, letterSpacing: "-0.03em", margin: 0 }}>
          Org Chart
        </h1>
        <h2 style={{ fontSize: "7vw", fontFamily: "'DM Sans', sans-serif", color: "#0d9488", fontWeight: 700, lineHeight: 1.0, letterSpacing: "-0.03em", margin: 0, marginBottom: "3vh" }}>
          Circle Morph
        </h2>
        <p style={{ fontSize: "2vw", fontFamily: "'DM Sans', sans-serif", color: "#94a3b8", fontWeight: 400, margin: 0, lineHeight: 1.55, maxWidth: "38vw", textWrap: "pretty" } as React.CSSProperties}>
          Focus animation — how satellites respond to selection and orbit to position
        </p>
      </div>

      {/* Bottom step indicators */}
      <div style={{ position: "absolute", bottom: "5.5vh", left: "7vw", display: "flex", gap: "1.2vw", alignItems: "center" }}>
        <span style={{ fontSize: "1.5vw", fontFamily: "'DM Sans', sans-serif", color: "#0d9488", fontWeight: 500 }}>Default State</span>
        <span style={{ color: "#334155", fontSize: "1.4vw" }}>→</span>
        <span style={{ fontSize: "1.5vw", fontFamily: "'DM Sans', sans-serif", color: "#64748b", fontWeight: 500 }}>Focused State</span>
        <span style={{ color: "#334155", fontSize: "1.4vw" }}>→</span>
        <span style={{ fontSize: "1.5vw", fontFamily: "'DM Sans', sans-serif", color: "#64748b", fontWeight: 500 }}>Interaction Rules</span>
      </div>
    </div>
  );
}
