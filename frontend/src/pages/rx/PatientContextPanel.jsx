/**
 * PatientContextPanel — left-rail panel for the Rx Workspace.
 * Shows: patient basics, current consultation snapshot, relevant history.
 */
import { User, Stethoscope, AlertCircle, History, Calendar } from "lucide-react";

const Chip = ({ children, tone = "default" }) => {
  const tones = {
    default: "bg-secondary text-secondary-foreground border-border",
    warn: "bg-amber-50 text-amber-900 border-amber-200",
    danger: "bg-red-50 text-red-900 border-red-200",
    info: "bg-blue-50 text-blue-900 border-blue-200",
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs ${tones[tone]}`}>
      {children}
    </span>
  );
};

const Section = ({ icon: Icon, title, children }) => (
  <div className="mb-6" data-testid={`rx-ctx-section-${title.toLowerCase().replace(/\s+/g, "-")}`}>
    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
      <Icon className="h-3.5 w-3.5" />
      {title}
    </div>
    <div className="text-sm">{children}</div>
  </div>
);

export default function PatientContextPanel({ context }) {
  if (!context) return null;
  const { patient = {}, consultation = {}, relevant_history = {} } = context;
  const symptoms = consultation.symptoms || [];
  const allergies = consultation.allergies || [];
  const prevAllergies = relevant_history.previous_allergies || [];
  const prevMeds = relevant_history.previous_medications || [];
  const uniqAllergies = Array.from(new Set([...allergies, ...prevAllergies]));

  return (
    <aside
      className="w-full lg:w-[340px] shrink-0 border-r border-border bg-card px-6 py-6 overflow-y-auto"
      data-testid="rx-patient-context-panel"
    >
      <Section icon={User} title="Patient">
        <div className="font-display text-lg font-bold" data-testid="rx-ctx-patient-name">
          {patient.name || "Unknown"}
        </div>
        <div className="text-xs text-muted-foreground mt-1 space-x-2">
          {patient.age ? <span>Age {patient.age}</span> : null}
          {patient.gender ? <span>· {patient.gender}</span> : null}
          {patient.id ? <span>· ID {patient.id.slice(-6)}</span> : null}
        </div>
      </Section>

      {consultation.session_id ? (
        <Section icon={Stethoscope} title="Current Consultation">
          {consultation.diagnosis ? (
            <div className="mb-2">
              <div className="text-xs text-muted-foreground mb-1">Working diagnosis</div>
              <div className="font-medium">{consultation.diagnosis}</div>
            </div>
          ) : null}
          {symptoms.length > 0 ? (
            <div className="mb-2">
              <div className="text-xs text-muted-foreground mb-1">Symptoms</div>
              <div className="flex flex-wrap gap-1.5">
                {symptoms.map((s, i) => <Chip key={i}>{s}</Chip>)}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground italic">
              No clinical extraction yet — run "Extract Entities" on the session for context.
            </p>
          )}
          {consultation.date ? (
            <div className="mt-3 text-xs text-muted-foreground flex items-center gap-1">
              <Calendar className="h-3 w-3" />
              {new Date(consultation.date).toLocaleString()}
            </div>
          ) : null}
        </Section>
      ) : null}

      {uniqAllergies.length > 0 ? (
        <Section icon={AlertCircle} title="Known Allergies">
          <div className="flex flex-wrap gap-1.5">
            {uniqAllergies.map((a, i) => (
              <Chip key={i} tone="danger">{a}</Chip>
            ))}
          </div>
        </Section>
      ) : null}

      {prevMeds.length > 0 ? (
        <Section icon={History} title="Previous Medications">
          <ul className="space-y-1 text-xs">
            {prevMeds.slice(0, 6).map((m, i) => (
              <li key={i} className="flex justify-between gap-2 text-muted-foreground">
                <span className="text-foreground truncate">{m.name}{m.strength ? ` · ${m.strength}` : ""}</span>
                <span className="shrink-0">{m.at ? new Date(m.at).toLocaleDateString() : ""}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <div className="mt-8 rounded-md border border-dashed border-muted-foreground/30 bg-muted/30 p-3 text-xs text-muted-foreground leading-relaxed">
        <b className="text-foreground">Context-aware:</b> Medicine suggestions and dose defaults use this consultation snapshot. The doctor remains the final decision-maker.
      </div>
    </aside>
  );
}
