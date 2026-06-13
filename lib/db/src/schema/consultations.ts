import { pgTable, text, serial, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const consultationsTable = pgTable("consultations", {
  id: serial("id").primaryKey(),
  patientName: text("patient_name").notNull(),
  patientId: text("patient_id"),
  status: text("status").notNull().default("active"),
  transcript: text("transcript"),
  summary: text("summary"),
  clinicalEntities: text("clinical_entities"),
  prescriptionDraft: text("prescription_draft"),
  followUpPlan: text("follow_up_plan"),
  compliancePlan: text("compliance_plan"),
  recoveryCheckpoints: text("recovery_checkpoints"),
  complianceScore: integer("compliance_score"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export const insertConsultationSchema = createInsertSchema(consultationsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertConsultation = z.infer<typeof insertConsultationSchema>;
export type Consultation = typeof consultationsTable.$inferSelect;

// ── Clinic settings schema ───────────────────────────────────────────────────
export const clinicSettingsTable = pgTable("clinic_settings", {
  id: serial("id").primaryKey(),
  doctorName: text("doctor_name").notNull().default("Dr. Sharma"),
  doctorRegNo: text("doctor_reg_no").notNull().default("MCI-12345"),
  doctorQualifications: text("doctor_qualifications").notNull().default("MBBS, MD (General Medicine)"),
  clinicName: text("clinic_name").notNull().default("ClinIQ Family Clinic"),
  clinicAddress: text("clinic_address").notNull().default("123 Healthcare Lane, Bhubaneswar, Odisha"),
  clinicContact: text("clinic_contact").notNull().default("+91 98765 43210"),
  clinicTimings: text("clinic_timings").notNull().default("Mon - Sat: 9:00 AM - 1:00 PM, 5:00 PM - 9:00 PM"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});

export type ClinicSettings = typeof clinicSettingsTable.$inferSelect;

// ── Custom clinical vocabulary schema ────────────────────────────────────────
export const customVocabularyTable = pgTable("custom_vocabulary", {
  id: serial("id").primaryKey(),
  term: text("term").notNull(),
  replacement: text("replacement").notNull(),
  type: text("type").notNull().default("term"), // 'term' or 'abbreviation'
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type CustomVocabulary = typeof customVocabularyTable.$inferSelect;
