export function Roadmap() {
  const phases = [
    {
      phase: "Phase 1",
      label: "POC / MVP",
      period: "Q2 2026 (Now)",
      status: "current",
      color: "sky",
      icon: "🚀",
      items: [
        "Real-time voice transcription (Deepgram Nova-2)",
        "Speaker diarization (Doctor / Patient)",
        "AI medical summary (GPT-4o)",
        "Live clinical intelligence panel",
        "PDF report generation & transcript download",
        "Basic consultation management dashboard",
        "PostgreSQL persistence + REST API",
      ],
      tech: ["React", "Node.js", "Deepgram", "OpenAI GPT-4o", "PostgreSQL", "Replit"],
    },
    {
      phase: "Phase 2",
      label: "Product Launch",
      period: "Q3 2026",
      status: "upcoming",
      color: "violet",
      icon: "📦",
      items: [
        "Mobile app (React Native / Expo)",
        "Multi-clinic & multi-doctor support",
        "HIPAA-compliant infrastructure (AWS)",
        "Patient consent & recording controls",
        "ICD-10 / CPT code auto-suggestion",
        "EMR integration (FHIR R4 — Epic, Cerner)",
        "Secure patient portal & history",
      ],
      tech: ["React Native", "AWS ECS", "FHIR R4", "Redis", "Auth0", "Clerk", "S3"],
    },
    {
      phase: "Phase 3",
      label: "Scale & Intelligence",
      period: "Q4 2026",
      status: "planned",
      color: "emerald",
      icon: "🧠",
      items: [
        "Custom fine-tuned medical LLM (BioGPT / Med-PaLM)",
        "Drug interaction & dosage validation",
        "Analytics dashboard (clinic-level KPIs)",
        "Multi-language support (Hindi, Tamil, Telugu…)",
        "Real-time vital signs monitoring integration",
        "Telemedicine video consultation module",
        "SOC 2 Type II + ISO 27001 certification",
      ],
      tech: ["Med-PaLM 2", "BioGPT", "Snowflake", "Grafana", "WebRTC", "Kubernetes", "Terraform"],
    },
    {
      phase: "Phase 4",
      label: "Enterprise & Ecosystem",
      period: "Q1 2027",
      status: "planned",
      color: "amber",
      icon: "🏢",
      items: [
        "Hospital chain / enterprise licensing",
        "On-premise deployment option (air-gapped)",
        "Insurance claim auto-generation",
        "Predictive health analytics (readmission risk)",
        "Voice-triggered EHR data entry",
        "AI-driven follow-up reminders & scheduling",
        "Global expansion: FDA, CE Mark compliance",
      ],
      tech: ["On-prem Kubernetes", "OpenTelemetry", "Datadog", "Snowflake", "HL7 v2", "DICOM", "ISO 13485"],
    },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-white p-8 font-sans">
      <div className="max-w-6xl mx-auto">
        {/* Title */}
        <div className="mb-8 text-center">
          <div className="inline-flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-sky-500 flex items-center justify-center text-white font-bold text-lg">C</div>
            <h1 className="text-3xl font-bold text-white">ClinIQ — Product Roadmap</h1>
          </div>
          <p className="text-slate-400 text-sm">From Proof of Concept to Enterprise Healthcare Platform</p>
        </div>

        {/* Timeline connector */}
        <div className="relative">
          {/* Horizontal line */}
          <div className="hidden md:block absolute top-[3.5rem] left-0 right-0 h-0.5 bg-gradient-to-r from-sky-500 via-violet-500 via-emerald-500 to-amber-500 z-0" />

          <div className="grid grid-cols-1 md:grid-cols-4 gap-6 relative z-10">
            {phases.map((p, i) => (
              <PhaseCard key={i} {...p} />
            ))}
          </div>
        </div>

        {/* Technology Stack Summary */}
        <div className="mt-10">
          <h2 className="text-sm font-bold tracking-widest text-slate-400 uppercase mb-4 text-center">Full Technology Stack</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <TechGroup label="Frontend" icon="🎨" items={["React / Next.js 15", "React Native (Expo)", "Tailwind CSS", "shadcn/ui", "TanStack Query", "Recharts"]} color="violet" />
            <TechGroup label="Backend" icon="⚙️" items={["Node.js + Express", "Python FastAPI", "Kubernetes (EKS)", "AWS API Gateway", "Redis", "GraphQL / REST"]} color="sky" />
            <TechGroup label="AI / ML" icon="🤖" items={["Deepgram Nova-2 (STT)", "OpenAI GPT-4o", "Med-PaLM 2 / BioGPT", "Custom fine-tuned LLM", "Whisper (offline)", "spaCy (medical NLP)"]} color="emerald" />
            <TechGroup label="Cloud / Data" icon="☁️" items={["AWS (ECS, RDS, S3, SQS)", "PostgreSQL + Drizzle", "Elasticsearch", "Snowflake (analytics)", "Terraform (IaC)", "GitHub Actions (CI/CD)"]} color="amber" />
          </div>
        </div>
      </div>
    </div>
  );
}

const colorStyles: Record<string, { border: string; bg: string; badge: string; dot: string; tag: string }> = {
  sky:    { border: "border-sky-500/50",    bg: "bg-sky-500/10",    badge: "bg-sky-500 text-white",          dot: "bg-sky-400",    tag: "bg-sky-500/20 text-sky-300 border-sky-500/30" },
  violet: { border: "border-violet-500/50", bg: "bg-violet-500/10", badge: "bg-violet-600 text-white",        dot: "bg-violet-400", tag: "bg-violet-500/20 text-violet-300 border-violet-500/30" },
  emerald:{ border: "border-emerald-500/50",bg: "bg-emerald-500/10",badge: "bg-emerald-600 text-white",       dot: "bg-emerald-400",tag: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30" },
  amber:  { border: "border-amber-500/50",  bg: "bg-amber-500/10",  badge: "bg-amber-500 text-slate-900",     dot: "bg-amber-400",  tag: "bg-amber-500/20 text-amber-300 border-amber-500/30" },
};

function PhaseCard({ phase, label, period, status, color, icon, items, tech }: {
  phase: string; label: string; period: string; status: string; color: string; icon: string; items: string[]; tech: string[]
}) {
  const s = colorStyles[color];
  return (
    <div className={`border rounded-2xl p-5 flex flex-col gap-4 ${s.border} ${s.bg} ${status === "current" ? "ring-2 ring-sky-500/40 shadow-lg shadow-sky-900/30" : ""}`}>
      {/* Phase header */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${s.badge}`}>{phase}</span>
          {status === "current" && (
            <span className="flex items-center gap-1 text-[10px] text-sky-400 font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-pulse" /> LIVE
            </span>
          )}
        </div>
        <div>
          <div className="text-lg font-bold text-white leading-tight">{icon} {label}</div>
          <div className="text-xs text-slate-400 mt-0.5">{period}</div>
        </div>
      </div>

      {/* Features */}
      <div className="flex-1">
        <div className="text-[10px] font-semibold tracking-widest text-slate-500 uppercase mb-2">Features</div>
        <ul className="space-y-1.5">
          {items.map((item, i) => (
            <li key={i} className="flex items-start gap-2">
              <div className={`w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0 ${s.dot}`} />
              <span className="text-xs text-slate-300 leading-snug">{item}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Tech tags */}
      <div>
        <div className="text-[10px] font-semibold tracking-widest text-slate-500 uppercase mb-2">Tech</div>
        <div className="flex flex-wrap gap-1">
          {tech.map((t, i) => (
            <span key={i} className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${s.tag}`}>{t}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

function TechGroup({ label, icon, items, color }: { label: string; icon: string; items: string[]; color: string }) {
  const s = colorStyles[color];
  return (
    <div className={`border rounded-xl p-4 ${s.border} ${s.bg}`}>
      <div className="text-sm font-bold text-white mb-3">{icon} {label}</div>
      <ul className="space-y-1.5">
        {items.map((item, i) => (
          <li key={i} className="flex items-center gap-2">
            <div className={`w-1 h-1 rounded-full flex-shrink-0 ${s.dot}`} />
            <span className="text-[11px] text-slate-300">{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
