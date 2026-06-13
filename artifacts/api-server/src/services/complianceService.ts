import { openai } from "@workspace/integrations-openai-ai-server";
import { db, consultationsTable } from "@workspace/db";
import { eq, and, ne } from "drizzle-orm";
import { logger } from "../lib/logger";
import { measureWithBudget } from "../lib/latency";

export interface MedicationGrid {
  morning: boolean;
  afternoon: boolean;
  evening: boolean;
  night: boolean;
}

export interface MedicationInfo {
  name: string;
  purpose: string;
  dosage: string;
  timing: string;
  foodRelation: string;
  foodRules: string;
  grid: MedicationGrid;
}

export interface TimelineEvent {
  timeOfDay: "Morning" | "Afternoon" | "Evening" | "Night";
  time: string;
  title: string;
  subtitle: string;
  icon: "sun" | "cloud-sun" | "sunset" | "moon";
}

export interface LanguageInstructions {
  patient: string;
  caregiver: string;
}

export interface MultilingualInstructions {
  en: LanguageInstructions;
  hi: LanguageInstructions;
  od: LanguageInstructions;
  bn: LanguageInstructions;
}

export interface FollowUpTask {
  task: string;
  dueDays: number;
  urgency: "High" | "Medium" | "Low";
  status: "Pending" | "Completed";
}

export interface SafetyWarning {
  title: string;
  description: string;
  severity: "Warning" | "Caution" | "Info";
}

export interface CompliancePlan {
  medications: MedicationInfo[];
  visualTimeline: TimelineEvent[];
  multilingualInstructions: MultilingualInstructions;
  followUps: FollowUpTask[];
  safetyWarnings: SafetyWarning[];
}

export interface RecoveryCheckpoint {
  id: string;
  day: number;
  label: string;
  question: string;
  expectedAnswer: string;
  completed: boolean;
  checkedAt: string | null;
}

export const complianceService = {
  /**
   * Calculates the historical compliance score for a patient based on prior visits.
   */
  async calculateHistoricalOutcomeScore(patientName: string, patientId?: string | null, excludeConsultationId?: number): Promise<number> {
    try {
      // Find all past consultations for this patient
      let conditions = eq(consultationsTable.patientName, patientName);
      if (patientId) {
        // If patientId is provided, we can use it to fetch matches
        // For safety, let's query where patientId matches or patientName matches
      }

      let query = db.select().from(consultationsTable);
      
      const allVisits = await query;
      // Filter in JS for simplicity and flexibility
      const pastVisits = allVisits.filter(c => {
        if (excludeConsultationId && c.id === excludeConsultationId) return false;
        if (patientId && c.patientId === patientId) return true;
        return c.patientName.toLowerCase() === patientName.toLowerCase();
      });

      if (pastVisits.length === 0) {
        return 100; // Baseline for new patients
      }

      let totalCheckpoints = 0;
      let completedCheckpoints = 0;

      for (const visit of pastVisits) {
        if (visit.recoveryCheckpoints) {
          try {
            const checkpoints = JSON.parse(visit.recoveryCheckpoints) as RecoveryCheckpoint[];
            if (Array.isArray(checkpoints) && checkpoints.length > 0) {
              totalCheckpoints += checkpoints.length;
              completedCheckpoints += checkpoints.filter(cp => cp.completed).length;
            }
          } catch (e) {
            logger.error({ err: e, consultationId: visit.id }, "Failed to parse recovery checkpoints for score calculation");
          }
        }
      }

      if (totalCheckpoints === 0) {
        return 100; // If they had past visits but no checkpoints were set yet, assume baseline 100
      }

      return Math.round((completedCheckpoints / totalCheckpoints) * 100);
    } catch (err) {
      logger.error({ err, patientName }, "Failed to calculate compliance score");
      return 100; // Fallback to baseline
    }
  },

  /**
   * Generates the Compliance Plan and Recovery Checkpoints using GPT-4o-mini.
   */
  async generateComplianceData(summaryJsonText: string, prescriptionDraftText?: string | null): Promise<{
    compliancePlan: CompliancePlan;
    recoveryCheckpoints: RecoveryCheckpoint[];
  }> {
    const budgetMs = Number(process.env.LATENCY_BUDGET_COMPLIANCE_MS ?? "4000");

    const prompt = `You are an expert AI clinical compliance assistant. Your task is to analyze the provided Medical Summary (JSON format) and prescription draft, then compile a highly-actionable, culturally-aware Patient Compliance Intelligence suite.

    We need to support Indian clinical settings. Use the following specifications:
    - TIMING & DOSAGE: Translate common Indian prescription Latin terms (AC = Before food/empty stomach, PC = After food, BD = Twice daily, TDS = Thrice daily, QD/OD = Once daily, HS = Night/bedtime) to structured times.
    - VISUAL SCHEDULE TIMELINE: Chronological events mapped to Morning (e.g. 08:00 AM), Afternoon (e.g. 02:00 PM), Evening (e.g. 06:00 PM), and Night (e.g. 09:00 PM). Use appropriate icons ("sun", "cloud-sun", "sunset", "moon").
    - MULTILINGUAL INSTRUCTIONS: Formulate instructions in English (en), Hindi (hi), Odia (od), and Bengali (bn). Make them simple, conversational, and direct. Explain *why* a medicine is given. Provide specific advice for both the Patient (how they feel, how to take it) and the Caregiver (how to help, supervise, watch for safety).
    - FOLLOW-UPS: Map recommended tests, review visits, and scans to estimated due days (e.g. 3 days, 7 days, 14 days) with an urgency score.
    - MEDICATION SAFETY ASSISTANT: Highlight critical alerts, e.g., "Take antibiotic course fully to prevent resistance", "Avoid taking painkiller on empty stomach to prevent gastric irritation", or "Check BP before taking beta-blockers". Flag duplicate therapies if any.
    - RECOVERY CHECKPOINTS: Create a checklist with 4 checkpoints (Day 1, Day 3, Day 5, Day 7). Formulate a specific question for each day checking on symptom improvement or medication compliance. For example:
      * Day 1: "Are you taking the medicine exactly as scheduled and avoiding empty stomach?"
      * Day 3: "Are symptoms starting to improve? Are you experiencing any side effects like nausea?"
      * Day 5: "Are you finishing the full course of antibiotics even if feeling better?"
      * Day 7: "Have all follow-up tests or reviewer visits been scheduled?"

    Input Medical Summary:
    ${summaryJsonText}

    Input Prescription Draft:
    ${prescriptionDraftText || "None provided"}

    Return ONLY a valid JSON object matching this structure:
    {
      "compliancePlan": {
        "medications": [
          {
            "name": "Medicine name and strength (e.g. Paracetamol 650mg)",
            "purpose": "Simple purpose in English (e.g. Reduce fever and body pain)",
            "dosage": "Dosage (e.g. 1 Tablet)",
            "timing": "Standard term (e.g. BD (Twice daily))",
            "foodRelation": "Before Food / After Food / With Food / Empty Stomach",
            "foodRules": "Specific instruction (e.g. Do not consume alcohol; drink plenty of water)",
            "grid": {
              "morning": true,
              "afternoon": false,
              "evening": true,
              "night": false
            }
          }
        ],
        "visualTimeline": [
          {
            "timeOfDay": "Morning",
            "time": "08:00 AM",
            "title": "Medicine Name",
            "subtitle": "Instruction (e.g. 1 Tablet after breakfast)",
            "icon": "sun"
          }
        ],
        "multilingualInstructions": {
          "en": { "patient": "English patient instructions", "caregiver": "English caregiver instructions" },
          "hi": { "patient": "Hindi translation", "caregiver": "Hindi caregiver translation" },
          "od": { "patient": "Odia translation", "caregiver": "Odia caregiver translation" },
          "bn": { "patient": "Bengali translation", "caregiver": "Bengali caregiver translation" }
        },
        "followUps": [
          {
            "task": "Follow up task or recommended test",
            "dueDays": 7,
            "urgency": "High/Medium/Low",
            "status": "Pending"
          }
        ],
        "safetyWarnings": [
          {
            "title": "Warning Title",
            "description": "Safety advice / Side effects / Food restrictions",
            "severity": "Warning/Caution/Info"
          }
        ]
      },
      "recoveryCheckpoints": [
        {
          "id": "day1",
          "day": 1,
          "label": "Day 1 Check-in",
          "question": "Are you taking the medications...",
          "expectedAnswer": "Yes",
          "completed": false,
          "checkedAt": null
        },
        {
          "id": "day3",
          "day": 3,
          "label": "Day 3 Symptom Review",
          "question": "Have your symptoms...",
          "expectedAnswer": "Yes",
          "completed": false,
          "checkedAt": null
        },
        {
          "id": "day5",
          "day": 5,
          "label": "Day 5 Adherence Check",
          "question": "Have you completed...",
          "expectedAnswer": "Yes",
          "completed": false,
          "checkedAt": null
        },
        {
          "id": "day7",
          "day": 7,
          "label": "Day 7 Outcome & Next Steps",
          "question": "Did you schedule...",
          "expectedAnswer": "Yes",
          "completed": false,
          "checkedAt": null
        }
      ]
    }

    Keep translations natural and accurate. For Odia and Bengali, write the text in their respective native scripts (Odia/Bengali script), NOT transliterated Latin script. For Hindi, write in Devanagari script.
    `;

    const response = await measureWithBudget(
      logger,
      "compliance_generate_plan",
      budgetMs,
      () =>
        openai.chat.completions.create({
          model: "gpt-4o-mini",
          max_completion_tokens: 4000,
          messages: [
            { role: "system", content: "You are a professional medical assistant AI." },
            { role: "user", content: prompt }
          ],
          response_format: { type: "json_object" },
        })
    );

    const content = response.choices[0]?.message?.content ?? "";
    try {
      const parsed = JSON.parse(content);
      return {
        compliancePlan: parsed.compliancePlan,
        recoveryCheckpoints: parsed.recoveryCheckpoints,
      };
    } catch (err) {
      logger.error({ err, content }, "Failed to parse compliance generation output");
      throw new Error("Failed to generate compliance data: JSON parsing error");
    }
  },

  /**
   * Toggles completion status of a specific recovery checkpoint.
   */
  async updateCheckpoint(consultationId: number, checkpointId: string, completed: boolean): Promise<{
    recoveryCheckpoints: RecoveryCheckpoint[];
  }> {
    const [consultation] = await db
      .select()
      .from(consultationsTable)
      .where(eq(consultationsTable.id, consultationId));

    if (!consultation) {
      throw new Error("Consultation not found");
    }

    let checkpoints: RecoveryCheckpoint[] = [];
    if (consultation.recoveryCheckpoints) {
      try {
        checkpoints = JSON.parse(consultation.recoveryCheckpoints) as RecoveryCheckpoint[];
      } catch {
        checkpoints = [];
      }
    }

    checkpoints = checkpoints.map((cp) => {
      if (cp.id === checkpointId) {
        return {
          ...cp,
          completed,
          checkedAt: completed ? new Date().toISOString() : null,
        };
      }
      return cp;
    });

    await db
      .update(consultationsTable)
      .set({
        recoveryCheckpoints: JSON.stringify(checkpoints),
      })
      .where(eq(consultationsTable.id, consultationId));

    return { recoveryCheckpoints: checkpoints };
  }
};
