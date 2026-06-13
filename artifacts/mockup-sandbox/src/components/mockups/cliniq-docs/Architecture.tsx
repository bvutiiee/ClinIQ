export function Architecture() {
  return (
    <div className="min-h-screen bg-slate-950 text-white p-8 font-sans">
      <div className="max-w-6xl mx-auto">
        {/* Title */}
        <div className="mb-8 text-center">
          <div className="inline-flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-sky-500 flex items-center justify-center text-white font-bold text-lg">C</div>
            <h1 className="text-3xl font-bold text-white">ClinIQ — Production Architecture</h1>
          </div>
          <p className="text-slate-400 text-sm">AI-Powered Healthcare Consultation Platform</p>
        </div>

        {/* Architecture Layers */}
        <div className="space-y-4">

          {/* Layer 1: Client */}
          <div className="relative">
            <LayerLabel label="CLIENT LAYER" color="bg-violet-600" />
            <div className="grid grid-cols-3 gap-3 mt-2">
              <Box icon="🖥️" title="Web App" desc="React + Next.js 15" sub="Deployed on Vercel / AWS CloudFront" color="violet" />
              <Box icon="📱" title="Mobile App" desc="React Native / Flutter" sub="iOS & Android via Expo EAS" color="violet" />
              <Box icon="🏥" title="Clinic Portal" desc="Admin Dashboard" sub="Role-based access control" color="violet" />
            </div>
          </div>

          {/* Arrow */}
          <Arrow label="HTTPS / WSS / REST + WebSocket" />

          {/* Layer 2: API Gateway + Auth */}
          <div className="relative">
            <LayerLabel label="API GATEWAY + SECURITY" color="bg-amber-600" />
            <div className="grid grid-cols-4 gap-3 mt-2">
              <Box icon="🚪" title="API Gateway" desc="AWS API Gateway / Kong" sub="Rate limiting · Load balancing" color="amber" />
              <Box icon="🔐" title="Auth Service" desc="Clerk / Auth0" sub="OAuth 2.0 · JWT · RBAC" color="amber" />
              <Box icon="🛡️" title="WAF / CDN" desc="AWS CloudFront + WAF" sub="DDoS protection · Edge caching" color="amber" />
              <Box icon="🔒" title="TLS / Encryption" desc="End-to-End Encryption" sub="AES-256 at rest · TLS 1.3" color="amber" />
            </div>
          </div>

          {/* Arrow */}
          <Arrow label="Internal Service Mesh (Kubernetes / AWS ECS)" />

          {/* Layer 3: Backend Microservices */}
          <div className="relative">
            <LayerLabel label="BACKEND MICROSERVICES (Node.js + Python FastAPI)" color="bg-sky-600" />
            <div className="grid grid-cols-5 gap-3 mt-2">
              <Box icon="🩺" title="Consultation Service" desc="Node.js / Express" sub="CRUD · Session mgmt" color="sky" />
              <Box icon="🎙️" title="Transcription Service" desc="Python FastAPI" sub="Deepgram WebSocket proxy" color="sky" />
              <Box icon="🧠" title="AI / NLP Service" desc="Python FastAPI" sub="OpenAI · Claude · Llama" color="sky" />
              <Box icon="🔔" title="Notification Service" desc="Node.js" sub="Email · SMS · Push" color="sky" />
              <Box icon="📋" title="EMR Integration" desc="FHIR / HL7" sub="Epic · Cerner · DrChrono" color="sky" />
            </div>
          </div>

          {/* Arrow */}
          <Arrow label="AI / ML API Calls + Streaming" />

          {/* Layer 4: AI / ML */}
          <div className="relative">
            <LayerLabel label="AI / ML LAYER" color="bg-emerald-600" />
            <div className="grid grid-cols-4 gap-3 mt-2">
              <Box icon="🎧" title="Deepgram Nova-2" desc="Real-time ASR" sub="Indian accents · Speaker diarization · en-IN" color="emerald" />
              <Box icon="✨" title="OpenAI GPT-4o" desc="Medical Summarization" sub="Structured JSON · SOAP notes" color="emerald" />
              <Box icon="🔬" title="Med-PaLM 2 / BioGPT" desc="Clinical NLP" sub="ICD-10 coding · Drug interaction" color="emerald" />
              <Box icon="🤖" title="Custom Fine-tuned LLM" desc="Domain-specific Model" sub="Medical corpus · HIPAA-safe" color="emerald" />
            </div>
          </div>

          {/* Arrow */}
          <Arrow label="Persistent Storage + Cache Layer" />

          {/* Layer 5: Data */}
          <div className="relative">
            <LayerLabel label="DATA LAYER" color="bg-rose-600" />
            <div className="grid grid-cols-5 gap-3 mt-2">
              <Box icon="🐘" title="PostgreSQL" desc="Primary Database" sub="AWS RDS · Multi-AZ · HIPAA" color="rose" />
              <Box icon="⚡" title="Redis" desc="Cache + Sessions" sub="AWS ElastiCache · Pub/Sub" color="rose" />
              <Box icon="🗄️" title="S3 Object Storage" desc="Audio + Documents" sub="Encrypted audio files · PDFs" color="rose" />
              <Box icon="🔍" title="Elasticsearch" desc="Search Engine" sub="Patient records · History" color="rose" />
              <Box icon="📊" title="Data Warehouse" desc="Analytics" sub="Snowflake / BigQuery · BI" color="rose" />
            </div>
          </div>

          {/* Layer 6: Infra */}
          <div className="relative">
            <LayerLabel label="INFRASTRUCTURE + DEVOPS" color="bg-slate-600" />
            <div className="grid grid-cols-5 gap-3 mt-2">
              <Box icon="☁️" title="AWS / GCP" desc="Cloud Provider" sub="Multi-region · 99.99% SLA" color="slate" />
              <Box icon="🐳" title="Kubernetes (EKS)" desc="Container Orchestration" sub="Auto-scaling · Blue/green deploy" color="slate" />
              <Box icon="🔧" title="Terraform" desc="Infrastructure as Code" sub="GitOps · Reproducible infra" color="slate" />
              <Box icon="📈" title="Monitoring" desc="Datadog / Grafana" sub="APM · Alerts · Logs" color="slate" />
              <Box icon="🔄" title="CI/CD" desc="GitHub Actions" sub="Automated tests · Deployments" color="slate" />
            </div>
          </div>

        </div>

        {/* Compliance footer */}
        <div className="mt-6 flex gap-3 flex-wrap justify-center">
          {["HIPAA Compliant", "SOC 2 Type II", "ISO 27001", "GDPR Ready", "FHIR R4", "HL7 v2.x"].map(tag => (
            <span key={tag} className="px-3 py-1.5 bg-slate-800 border border-slate-600 rounded-full text-xs text-slate-300 font-medium">{tag}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

const colorMap: Record<string, string> = {
  violet: "border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/20",
  amber:  "border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20",
  sky:    "border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20",
  emerald:"border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20",
  rose:   "border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20",
  slate:  "border-slate-500/40 bg-slate-700/30 hover:bg-slate-700/50",
};

const dotMap: Record<string, string> = {
  violet: "bg-violet-400", amber: "bg-amber-400", sky: "bg-sky-400",
  emerald: "bg-emerald-400", rose: "bg-rose-400", slate: "bg-slate-400",
};

function Box({ icon, title, desc, sub, color }: { icon: string; title: string; desc: string; sub: string; color: string }) {
  return (
    <div className={`border rounded-xl p-3 transition-all cursor-default ${colorMap[color]}`}>
      <div className="text-xl mb-1">{icon}</div>
      <div className="text-sm font-semibold text-white leading-tight">{title}</div>
      <div className="text-xs text-slate-300 mt-0.5 font-medium">{desc}</div>
      <div className={`mt-2 pt-2 border-t border-white/10 text-[10px] text-slate-400 leading-snug`}>{sub}</div>
    </div>
  );
}

function LayerLabel({ label, color }: { label: string; color: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className={`h-5 w-1 rounded-full ${color}`} />
      <span className="text-[10px] font-bold tracking-widest text-slate-400 uppercase">{label}</span>
    </div>
  );
}

function Arrow({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center gap-1 py-1">
      <div className="w-px h-3 bg-slate-600" />
      <span className="text-[10px] text-slate-500 bg-slate-900 px-2 py-0.5 rounded border border-slate-700">{label}</span>
      <div className="w-px h-3 bg-slate-600" />
    </div>
  );
}
