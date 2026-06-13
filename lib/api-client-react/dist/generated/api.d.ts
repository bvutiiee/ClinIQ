import type { QueryKey, UseMutationOptions, UseMutationResult, UseQueryOptions, UseQueryResult } from '@tanstack/react-query';
import type { AudioChunkBody, Consultation, ConsultationStats, CreateConsultationBody, DeepgramTokenResponse, ErrorResponse, HealthStatus, TranscriptEntryBody, UpdateCheckpointsBody, UpdateConsultationBody } from './api.schemas';
import { customFetch } from '../custom-fetch';
import type { ErrorType, BodyType } from '../custom-fetch';
type AwaitedInput<T> = PromiseLike<T> | T;
type Awaited<O> = O extends AwaitedInput<infer T> ? T : never;
type SecondParameter<T extends (...args: never) => unknown> = Parameters<T>[1];
/**
 * Returns server health status
 * @summary Health check
 */
export declare const getHealthCheckUrl: () => string;
export declare const healthCheck: (options?: RequestInit) => Promise<HealthStatus>;
export declare const getHealthCheckQueryKey: () => readonly ["/api/healthz"];
export declare const getHealthCheckQueryOptions: <TData = Awaited<ReturnType<typeof healthCheck>>, TError = ErrorType<unknown>>(options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof healthCheck>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
}) => UseQueryOptions<Awaited<ReturnType<typeof healthCheck>>, TError, TData> & {
    queryKey: QueryKey;
};
export type HealthCheckQueryResult = NonNullable<Awaited<ReturnType<typeof healthCheck>>>;
export type HealthCheckQueryError = ErrorType<unknown>;
/**
 * @summary Health check
 */
export declare function useHealthCheck<TData = Awaited<ReturnType<typeof healthCheck>>, TError = ErrorType<unknown>>(options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof healthCheck>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
}): UseQueryResult<TData, TError> & {
    queryKey: QueryKey;
};
/**
 * Returns a list of all saved consultations
 * @summary List all consultations
 */
export declare const getListConsultationsUrl: () => string;
export declare const listConsultations: (options?: RequestInit) => Promise<Consultation[]>;
export declare const getListConsultationsQueryKey: () => readonly ["/api/consultations"];
export declare const getListConsultationsQueryOptions: <TData = Awaited<ReturnType<typeof listConsultations>>, TError = ErrorType<unknown>>(options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof listConsultations>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
}) => UseQueryOptions<Awaited<ReturnType<typeof listConsultations>>, TError, TData> & {
    queryKey: QueryKey;
};
export type ListConsultationsQueryResult = NonNullable<Awaited<ReturnType<typeof listConsultations>>>;
export type ListConsultationsQueryError = ErrorType<unknown>;
/**
 * @summary List all consultations
 */
export declare function useListConsultations<TData = Awaited<ReturnType<typeof listConsultations>>, TError = ErrorType<unknown>>(options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof listConsultations>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
}): UseQueryResult<TData, TError> & {
    queryKey: QueryKey;
};
/**
 * @summary Create a new consultation session
 */
export declare const getCreateConsultationUrl: () => string;
export declare const createConsultation: (createConsultationBody: CreateConsultationBody, options?: RequestInit) => Promise<Consultation>;
export declare const getCreateConsultationMutationOptions: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof createConsultation>>, TError, {
        data: BodyType<CreateConsultationBody>;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationOptions<Awaited<ReturnType<typeof createConsultation>>, TError, {
    data: BodyType<CreateConsultationBody>;
}, TContext>;
export type CreateConsultationMutationResult = NonNullable<Awaited<ReturnType<typeof createConsultation>>>;
export type CreateConsultationMutationBody = BodyType<CreateConsultationBody>;
export type CreateConsultationMutationError = ErrorType<ErrorResponse>;
/**
* @summary Create a new consultation session
*/
export declare const useCreateConsultation: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof createConsultation>>, TError, {
        data: BodyType<CreateConsultationBody>;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationResult<Awaited<ReturnType<typeof createConsultation>>, TError, {
    data: BodyType<CreateConsultationBody>;
}, TContext>;
/**
 * Returns aggregate stats for the dashboard
 * @summary Get consultation statistics
 */
export declare const getGetConsultationStatsUrl: () => string;
export declare const getConsultationStats: (options?: RequestInit) => Promise<ConsultationStats>;
export declare const getGetConsultationStatsQueryKey: () => readonly ["/api/consultations/stats"];
export declare const getGetConsultationStatsQueryOptions: <TData = Awaited<ReturnType<typeof getConsultationStats>>, TError = ErrorType<unknown>>(options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof getConsultationStats>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
}) => UseQueryOptions<Awaited<ReturnType<typeof getConsultationStats>>, TError, TData> & {
    queryKey: QueryKey;
};
export type GetConsultationStatsQueryResult = NonNullable<Awaited<ReturnType<typeof getConsultationStats>>>;
export type GetConsultationStatsQueryError = ErrorType<unknown>;
/**
 * @summary Get consultation statistics
 */
export declare function useGetConsultationStats<TData = Awaited<ReturnType<typeof getConsultationStats>>, TError = ErrorType<unknown>>(options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof getConsultationStats>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
}): UseQueryResult<TData, TError> & {
    queryKey: QueryKey;
};
/**
 * @summary Get a specific consultation
 */
export declare const getGetConsultationUrl: (id: number) => string;
export declare const getConsultation: (id: number, options?: RequestInit) => Promise<Consultation>;
export declare const getGetConsultationQueryKey: (id: number) => readonly [`/api/consultations/${number}`];
export declare const getGetConsultationQueryOptions: <TData = Awaited<ReturnType<typeof getConsultation>>, TError = ErrorType<ErrorResponse>>(id: number, options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof getConsultation>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
}) => UseQueryOptions<Awaited<ReturnType<typeof getConsultation>>, TError, TData> & {
    queryKey: QueryKey;
};
export type GetConsultationQueryResult = NonNullable<Awaited<ReturnType<typeof getConsultation>>>;
export type GetConsultationQueryError = ErrorType<ErrorResponse>;
/**
 * @summary Get a specific consultation
 */
export declare function useGetConsultation<TData = Awaited<ReturnType<typeof getConsultation>>, TError = ErrorType<ErrorResponse>>(id: number, options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof getConsultation>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
}): UseQueryResult<TData, TError> & {
    queryKey: QueryKey;
};
/**
 * @summary Update a consultation
 */
export declare const getUpdateConsultationUrl: (id: number) => string;
export declare const updateConsultation: (id: number, updateConsultationBody: UpdateConsultationBody, options?: RequestInit) => Promise<Consultation>;
export declare const getUpdateConsultationMutationOptions: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof updateConsultation>>, TError, {
        id: number;
        data: BodyType<UpdateConsultationBody>;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationOptions<Awaited<ReturnType<typeof updateConsultation>>, TError, {
    id: number;
    data: BodyType<UpdateConsultationBody>;
}, TContext>;
export type UpdateConsultationMutationResult = NonNullable<Awaited<ReturnType<typeof updateConsultation>>>;
export type UpdateConsultationMutationBody = BodyType<UpdateConsultationBody>;
export type UpdateConsultationMutationError = ErrorType<ErrorResponse>;
/**
* @summary Update a consultation
*/
export declare const useUpdateConsultation: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof updateConsultation>>, TError, {
        id: number;
        data: BodyType<UpdateConsultationBody>;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationResult<Awaited<ReturnType<typeof updateConsultation>>, TError, {
    id: number;
    data: BodyType<UpdateConsultationBody>;
}, TContext>;
/**
 * @summary Delete a consultation
 */
export declare const getDeleteConsultationUrl: (id: number) => string;
export declare const deleteConsultation: (id: number, options?: RequestInit) => Promise<void>;
export declare const getDeleteConsultationMutationOptions: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof deleteConsultation>>, TError, {
        id: number;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationOptions<Awaited<ReturnType<typeof deleteConsultation>>, TError, {
    id: number;
}, TContext>;
export type DeleteConsultationMutationResult = NonNullable<Awaited<ReturnType<typeof deleteConsultation>>>;
export type DeleteConsultationMutationError = ErrorType<ErrorResponse>;
/**
* @summary Delete a consultation
*/
export declare const useDeleteConsultation: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof deleteConsultation>>, TError, {
        id: number;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationResult<Awaited<ReturnType<typeof deleteConsultation>>, TError, {
    id: number;
}, TContext>;
/**
 * @summary Append to a consultation transcript
 */
export declare const getAppendTranscriptUrl: (id: number) => string;
export declare const appendTranscript: (id: number, transcriptEntryBody: TranscriptEntryBody, options?: RequestInit) => Promise<Consultation>;
export declare const getAppendTranscriptMutationOptions: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof appendTranscript>>, TError, {
        id: number;
        data: BodyType<TranscriptEntryBody>;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationOptions<Awaited<ReturnType<typeof appendTranscript>>, TError, {
    id: number;
    data: BodyType<TranscriptEntryBody>;
}, TContext>;
export type AppendTranscriptMutationResult = NonNullable<Awaited<ReturnType<typeof appendTranscript>>>;
export type AppendTranscriptMutationBody = BodyType<TranscriptEntryBody>;
export type AppendTranscriptMutationError = ErrorType<ErrorResponse>;
/**
* @summary Append to a consultation transcript
*/
export declare const useAppendTranscript: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof appendTranscript>>, TError, {
        id: number;
        data: BodyType<TranscriptEntryBody>;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationResult<Awaited<ReturnType<typeof appendTranscript>>, TError, {
    id: number;
    data: BodyType<TranscriptEntryBody>;
}, TContext>;
/**
 * @summary Generate AI medical summary for a consultation
 */
export declare const getGenerateSummaryUrl: (id: number) => string;
export declare const generateSummary: (id: number, options?: RequestInit) => Promise<Consultation>;
export declare const getGenerateSummaryMutationOptions: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof generateSummary>>, TError, {
        id: number;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationOptions<Awaited<ReturnType<typeof generateSummary>>, TError, {
    id: number;
}, TContext>;
export type GenerateSummaryMutationResult = NonNullable<Awaited<ReturnType<typeof generateSummary>>>;
export type GenerateSummaryMutationError = ErrorType<ErrorResponse>;
/**
* @summary Generate AI medical summary for a consultation
*/
export declare const useGenerateSummary: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof generateSummary>>, TError, {
        id: number;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationResult<Awaited<ReturnType<typeof generateSummary>>, TError, {
    id: number;
}, TContext>;
/**
 * @summary Get a temporary Deepgram API token for real-time transcription
 */
export declare const getGetDeepgramTokenUrl: (id: number) => string;
export declare const getDeepgramToken: (id: number, options?: RequestInit) => Promise<DeepgramTokenResponse>;
export declare const getGetDeepgramTokenQueryKey: (id: number) => readonly [`/api/consultations/${number}/deepgram-token`];
export declare const getGetDeepgramTokenQueryOptions: <TData = Awaited<ReturnType<typeof getDeepgramToken>>, TError = ErrorType<ErrorResponse>>(id: number, options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof getDeepgramToken>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
}) => UseQueryOptions<Awaited<ReturnType<typeof getDeepgramToken>>, TError, TData> & {
    queryKey: QueryKey;
};
export type GetDeepgramTokenQueryResult = NonNullable<Awaited<ReturnType<typeof getDeepgramToken>>>;
export type GetDeepgramTokenQueryError = ErrorType<ErrorResponse>;
/**
 * @summary Get a temporary Deepgram API token for real-time transcription
 */
export declare function useGetDeepgramToken<TData = Awaited<ReturnType<typeof getDeepgramToken>>, TError = ErrorType<ErrorResponse>>(id: number, options?: {
    query?: UseQueryOptions<Awaited<ReturnType<typeof getDeepgramToken>>, TError, TData>;
    request?: SecondParameter<typeof customFetch>;
}): UseQueryResult<TData, TError> & {
    queryKey: QueryKey;
};
/**
 * @summary Send audio chunk for secondary ASR
 */
export declare const getAudioChunkUrl: (id: number) => string;
export declare const audioChunk: (id: number, audioChunkBody: AudioChunkBody, options?: RequestInit) => Promise<Consultation>;
export declare const getAudioChunkMutationOptions: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof audioChunk>>, TError, {
        id: number;
        data: BodyType<AudioChunkBody>;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationOptions<Awaited<ReturnType<typeof audioChunk>>, TError, {
    id: number;
    data: BodyType<AudioChunkBody>;
}, TContext>;
export type AudioChunkMutationResult = NonNullable<Awaited<ReturnType<typeof audioChunk>>>;
export type AudioChunkMutationBody = BodyType<AudioChunkBody>;
export type AudioChunkMutationError = ErrorType<ErrorResponse>;
/**
* @summary Send audio chunk for secondary ASR
*/
export declare const useAudioChunk: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof audioChunk>>, TError, {
        id: number;
        data: BodyType<AudioChunkBody>;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationResult<Awaited<ReturnType<typeof audioChunk>>, TError, {
    id: number;
    data: BodyType<AudioChunkBody>;
}, TContext>;
/**
 * @summary Generate AI compliance plan for a consultation
 */
export declare const getGenerateComplianceUrl: (id: number) => string;
export declare const generateCompliance: (id: number, options?: RequestInit) => Promise<Consultation>;
export declare const getGenerateComplianceMutationOptions: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof generateCompliance>>, TError, {
        id: number;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationOptions<Awaited<ReturnType<typeof generateCompliance>>, TError, {
    id: number;
}, TContext>;
export type GenerateComplianceMutationResult = NonNullable<Awaited<ReturnType<typeof generateCompliance>>>;
export type GenerateComplianceMutationError = ErrorType<ErrorResponse>;
/**
* @summary Generate AI compliance plan for a consultation
*/
export declare const useGenerateCompliance: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof generateCompliance>>, TError, {
        id: number;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationResult<Awaited<ReturnType<typeof generateCompliance>>, TError, {
    id: number;
}, TContext>;
/**
 * @summary Update recovery coach checkpoint status
 */
export declare const getUpdateCheckpointsUrl: (id: number) => string;
export declare const updateCheckpoints: (id: number, updateCheckpointsBody: UpdateCheckpointsBody, options?: RequestInit) => Promise<Consultation>;
export declare const getUpdateCheckpointsMutationOptions: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof updateCheckpoints>>, TError, {
        id: number;
        data: BodyType<UpdateCheckpointsBody>;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationOptions<Awaited<ReturnType<typeof updateCheckpoints>>, TError, {
    id: number;
    data: BodyType<UpdateCheckpointsBody>;
}, TContext>;
export type UpdateCheckpointsMutationResult = NonNullable<Awaited<ReturnType<typeof updateCheckpoints>>>;
export type UpdateCheckpointsMutationBody = BodyType<UpdateCheckpointsBody>;
export type UpdateCheckpointsMutationError = ErrorType<ErrorResponse>;
/**
* @summary Update recovery coach checkpoint status
*/
export declare const useUpdateCheckpoints: <TError = ErrorType<ErrorResponse>, TContext = unknown>(options?: {
    mutation?: UseMutationOptions<Awaited<ReturnType<typeof updateCheckpoints>>, TError, {
        id: number;
        data: BodyType<UpdateCheckpointsBody>;
    }, TContext>;
    request?: SecondParameter<typeof customFetch>;
}) => UseMutationResult<Awaited<ReturnType<typeof updateCheckpoints>>, TError, {
    id: number;
    data: BodyType<UpdateCheckpointsBody>;
}, TContext>;
export {};
//# sourceMappingURL=api.d.ts.map