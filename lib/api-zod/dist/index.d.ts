export * from "./generated/api";
export * from "./generated/types";
import type { CreateConsultationBody as CreateConsultationBodyType, UpdateConsultationBody as UpdateConsultationBodyType, AudioChunkBody as AudioChunkBodyType, UpdateCheckpointsBody as UpdateCheckpointsBodyType } from "./generated/types";
export interface CreateConsultationBody extends CreateConsultationBodyType {
}
export declare const CreateConsultationBody: import("zod").ZodObject<{
    patientName: import("zod").ZodString;
    patientId: import("zod").ZodOptional<import("zod").ZodNullable<import("zod").ZodString>>;
}, "strip", import("zod").ZodTypeAny, {
    patientName: string;
    patientId?: string | null | undefined;
}, {
    patientName: string;
    patientId?: string | null | undefined;
}>;
export interface UpdateConsultationBody extends UpdateConsultationBodyType {
}
export declare const UpdateConsultationBody: import("zod").ZodObject<{
    patientName: import("zod").ZodOptional<import("zod").ZodString>;
    patientId: import("zod").ZodOptional<import("zod").ZodNullable<import("zod").ZodString>>;
    status: import("zod").ZodOptional<import("zod").ZodEnum<["active", "completed", "archived"]>>;
}, "strip", import("zod").ZodTypeAny, {
    status?: "active" | "completed" | "archived" | undefined;
    patientName?: string | undefined;
    patientId?: string | null | undefined;
}, {
    status?: "active" | "completed" | "archived" | undefined;
    patientName?: string | undefined;
    patientId?: string | null | undefined;
}>;
export interface AudioChunkBody extends AudioChunkBodyType {
}
export declare const AudioChunkBody: import("zod").ZodObject<{
    audioBase64: import("zod").ZodString;
    chunkStartMs: import("zod").ZodNumber;
    chunkEndMs: import("zod").ZodNumber;
    recordingStartMs: import("zod").ZodNumber;
    chunkSequenceId: import("zod").ZodNumber;
    retryAttempt: import("zod").ZodDefault<import("zod").ZodNumber>;
}, "strip", import("zod").ZodTypeAny, {
    recordingStartMs: number;
    audioBase64: string;
    chunkStartMs: number;
    chunkEndMs: number;
    chunkSequenceId: number;
    retryAttempt: number;
}, {
    recordingStartMs: number;
    audioBase64: string;
    chunkStartMs: number;
    chunkEndMs: number;
    chunkSequenceId: number;
    retryAttempt?: number | undefined;
}>;
export interface UpdateCheckpointsBody extends UpdateCheckpointsBodyType {
}
export declare const UpdateCheckpointsBody: import("zod").ZodObject<{
    checkpointId: import("zod").ZodString;
    completed: import("zod").ZodBoolean;
}, "strip", import("zod").ZodTypeAny, {
    completed: boolean;
    checkpointId: string;
}, {
    completed: boolean;
    checkpointId: string;
}>;
//# sourceMappingURL=index.d.ts.map