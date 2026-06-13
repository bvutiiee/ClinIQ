export * from "./generated/api";
export * from "./generated/types";

import { CreateConsultationBody as CreateConsultationBodySchema, UpdateConsultationBody as UpdateConsultationBodySchema, AudioChunkBody as AudioChunkBodySchema, UpdateCheckpointsBody as UpdateCheckpointsBodySchema } from "./generated/api";
import type { CreateConsultationBody as CreateConsultationBodyType, UpdateConsultationBody as UpdateConsultationBodyType, AudioChunkBody as AudioChunkBodyType, UpdateCheckpointsBody as UpdateCheckpointsBodyType } from "./generated/types";

export interface CreateConsultationBody extends CreateConsultationBodyType {}
export const CreateConsultationBody = CreateConsultationBodySchema;

export interface UpdateConsultationBody extends UpdateConsultationBodyType {}
export const UpdateConsultationBody = UpdateConsultationBodySchema;

export interface AudioChunkBody extends AudioChunkBodyType {}
export const AudioChunkBody = AudioChunkBodySchema;

export interface UpdateCheckpointsBody extends UpdateCheckpointsBodyType {}
export const UpdateCheckpointsBody = UpdateCheckpointsBodySchema;


