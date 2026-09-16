export default function InteractionRules() {
  return (
    <div className="relative w-screen h-screen overflow-hidden" style={{ background: "#0f1629" }}>
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 70% 60% at 30% 50%, rgba(13,148,136,0.07) 0%, transparent 60%)" }} />

      {/* Slide number + label */}
      <div style={{ position: "absolute", top: "6vh", left: "6vw", display: "flex", alignItems: "center", gap: "1vw" }}>
        <span style={{ fontSize: "1.2vw", fontFamily: "'DM Sans', sans-serif", color: "#0d9488", fontWeight: 700, letterSpacing: "0.15em", textTransform: "uppercase" }}>03</span>
        <div style={{ width: "2.5vw", height: "1px", background: "#0d9488", opacity: 0.5 }} />
        <span style={{ fontSize: "1.2vw", fontFamily: "'DM Sans', sans-serif", color: "#475569", fontWeight: 500, letterSpacing: "0.1em", textTransform: "uppercase" }}>Interaction Rules</span>
      </div>

      {/* Headline */}
      <div style={{ position: "absolute", top: "17vh", left: "6vw" }}>
        <h2 style={{ fontSize: "4vw", fontFamily: "'DM Sans', sans-serif", color: "#e2e8f0", fontWeight: 700, lineHeight: 1.1, letterSpacing: "-0.025em", margin: 0 }}>
          Three click behaviours
        </h2>
      </div>

      {/* Rule cards */}
      <div style={{ position: "absolute", top: "32vh", left: "6vw", right: "6vw", display: "flex", gap: "2.5vw" }}>

        {/* Rule 1 */}
        <div style={{ flex: 1, background: "rgba(13,148,136,0.08)", border: "1px solid rgba(13,148,136,0.2)", borderRadius: "1vw", padding: "3.5vh 2.5vw" }}>
          <p style={{ fontSize: "4vw", fontFamily: "'DM Sans', sans-serif", color: "#0d9488", fontWeight: 700, margin: 0, lineHeight: 1, marginBottom: "2vh", opacity: 0.4 }}>01</p>
          <p style={{ fontSize: "2.2vw", fontFamily: "'DM Sans', sans-serif", color: "#e2e8f0", fontWeight: 700, margin: 0, marginBottom: "1.5vh", lineHeight: 1.2 }}>
            Click a satellite
          </p>
          <p style={{ fontSize: "1.8vw", fontFamily: "'DM Sans', sans-serif", color: "#94a3b8", fontWeight: 400, margin: 0, lineHeight: 1.5 }}>
            Springs to orbit top, others dim — line follows in sync
          </p>
        </div>

        {/* Rule 2 */}
        <div style={{ flex: 1, background: "rgba(129,140,248,0.08)", border: "1px solid rgba(129,140,248,0.2)", borderRadius: "1vw", padding: "3.5vh 2.5vw" }}>
          <p style={{ fontSize: "4vw", fontFamily: "'DM Sans', sans-serif", color: "#818cf8", fontWeight: 700, margin: 0, lineHeight: 1, marginBottom: "2vh", opacity: 0.4 }}>02</p>
          <p style={{ fontSize: "2.2vw", fontFamily: "'DM Sans', sans-serif", color: "#e2e8f0", fontWeight: 700, margin: 0, marginBottom: "1.5vh", lineHeight: 1.2 }}>
            Click again or center
          </p>
          <p style={{ fontSize: "1.8vw", fontFamily: "'DM Sans', sans-serif", color: "#94a3b8", fontWeight: 400, margin: 0, lineHeight: 1.5 }}>
            All circles spring back to default orbit positions
          </p>
        </div>

        {/* Rule 3 */}
        <div style={{ flex: 1, background: "rgba(71,85,105,0.18)", border: "1px solid rgba(71,85,105,0.3)", borderRadius: "1vw", padding: "3.5vh 2.5vw" }}>
          <p style={{ fontSize: "4vw", fontFamily: "'DM Sans', sans-serif", color: "#475569", fontWeight: 700, margin: 0, lineHeight: 1, marginBottom: "2vh", opacity: 0.6 }}>03</p>
          <p style={{ fontSize: "2.2vw", fontFamily: "'DM Sans', sans-serif", color: "#e2e8f0", fontWeight: 700, margin: 0, marginBottom: "1.5vh", lineHeight: 1.2 }}>
            Edit mode active
          </p>
          <p style={{ fontSize: "1.8vw", fontFamily: "'DM Sans', sans-serif", color: "#94a3b8", fontWeight: 400, margin: 0, lineHeight: 1.5 }}>
            Click opens the assignment popup — focus animation disabled
          </p>
        </div>

      </div>

      {/* Bottom note */}
      <div style={{ position: "absolute", bottom: "5.5vh", left: "6vw", right: "6vw", display: "flex", alignItems: "center", gap: "1.5vw" }}>
        <div style={{ height: "1px", flex: 1, background: "rgba(71,85,105,0.4)" }} />
        <p style={{ fontSize: "1.5vw", fontFamily: "'DM Sans', sans-serif", color: "#475569", fontWeight: 400, margin: 0, whiteSpace: "nowrap" }}>
          Spring physics: stiffness 240 · damping 26 · Framer Motion
        </p>
        <div style={{ height: "1px", flex: 1, background: "rgba(71,85,105,0.4)" }} />
      </div>
    </div>
  );
}
