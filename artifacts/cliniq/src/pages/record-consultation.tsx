import React, { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useLocation } from "wouter";
import {
  useGetConsultation,
  getGetConsultationQueryKey,
  useGetDeepgramToken,
  getGetDeepgramTokenQueryKey,
  useAppendTranscript,
  useUpdateConsultation
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import {
  Mic, Square, Loader2, ArrowRight, UserCircle, Stethoscope,
  AlertTriangle, ExternalLink, Brain, Thermometer, Pill,
  Tag, Activity, Sparkles, RefreshCw, FlaskConical, Languages,
  Heart, ShieldAlert, Globe, Clock, Check, CheckSquare, Info
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { TranscriptEntry, TranscriptEntrySpeaker } from "@workspace/api-client-react";

interface LiveSymptom {
  name: string;
  sourceSnippet?: string;
}

interface LiveVital {
  label: string;
  value: string;
  isAbnormal?: boolean;
  sourceSnippet?: string;
}

interface LiveAnalysis {
  symptoms: (string | LiveSymptom)[];
  vitals: LiveVital[];
  medicines: string[];
  keywords: string[];
  preliminaryAssessment: string;
  riskSignals?: { signal: string; severity: "low" | "medium" | "high" }[];
  suggestedTests?: string[];
  suggestedQuestions?: string[];
  safetyWarnings?: string[];
  confidenceScore?: number;
  ai_suggestion?: boolean;
  preprocessing?: {
    detectedLanguages?: string[];
    fillersRemoved?: boolean;
    abbreviationExpansions?: string[];
    multilingualSubstitutions?: { original: string; replaced: string }[];
  };
}

interface SegmentDebugInfo {
  rawText: string;
  normalizedText: string;
  detectedLanguages: string[];
  languageConfidence: number;
  sourceChosen: "deepgram" | "google";
  clinicalInterpretation: string;
}

function getSymptomName(s: string | LiveSymptom): string {
  return typeof s === "string" ? s : s.name;
}
function getSymptomSnippet(s: string | LiveSymptom): string | undefined {
  return typeof s === "string" ? undefined : s.sourceSnippet;
}

const EMPTY_ANALYSIS: LiveAnalysis = {
  symptoms: [],
  vitals: [],
  medicines: [],
  keywords: [],
  preliminaryAssessment: "",
  riskSignals: [],
  suggestedTests: [],
  confidenceScore: undefined
};

const ANALYZE_EVERY_N = 4; // trigger after every 4 new transcript entries

export default function RecordConsultation() {
  const { id } = useParams<{ id: string }>();
  const consultationId = parseInt(id, 10);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const useWhisperPipeline = import.meta.env.VITE_USE_WHISPER_PIPELINE === "true";

  const [isRecording, setIsRecording] = useState(false);
  const [localTranscript, setLocalTranscript] = useState<TranscriptEntry[]>([]);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [liveAnalysis, setLiveAnalysis] = useState<LiveAnalysis>(EMPTY_ANALYSIS);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [lastAnalyzedCount, setLastAnalyzedCount] = useState(0);
  const [showTranslated, setShowTranslated] = useState(false);
  const [latestSegmentDebug, setLatestSegmentDebug] = useState<SegmentDebugInfo | null>(null);
  // Map from timestamp → {translatedText, detectedLanguage} stored after server confirms translation
  const [translationsMap, setTranslationsMap] = useState<Record<string, { translatedText: string | null; detectedLanguage: string | null }>>({});
  // Tracks whether secondary ASR (Google STT) is active in the current session
  const [secondaryAsrActive, setSecondaryAsrActive] = useState<boolean | null>(null);
  const liveDebugMode = new URLSearchParams(window.location.search).get("debug") === "1";

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  // Secondary MediaRecorder — sends 5-second chunks to backend for Google STT (or-IN)
  const secondaryRecorderRef = useRef<MediaRecorder | null>(null);
  const secondaryChunkTimerRef = useRef<NodeJS.Timeout | null>(null);
  const chunkSequenceRef = useRef<number>(0);
  const recordingStartMsRef = useRef<number>(0);
  const chunkStartMsRef = useRef<number>(0);
  const socketRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const isRecordingRef = useRef(false);

  const { data: consultation, isLoading: consultationLoading } = useGetConsultation(consultationId, {
    query: { enabled: !!consultationId, queryKey: getGetConsultationQueryKey(consultationId) }
  });

  const { data: tokenData, isLoading: tokenLoading, error: tokenError } = useGetDeepgramToken(consultationId, {
    query: { enabled: !!consultationId, queryKey: getGetDeepgramTokenQueryKey(consultationId) }
  });

  const appendTranscript = useAppendTranscript();
  const updateConsultation = useUpdateConsultation();

  useEffect(() => {
    if (consultation?.transcript) {
      try {
        const parsed = JSON.parse(consultation.transcript) as Array<TranscriptEntry & { translatedText?: string; detectedLanguage?: string }>;
        if (Array.isArray(parsed)) {
          setLocalTranscript(parsed);
          // Populate translations map from stored entries
          const map: Record<string, { translatedText: string | null; detectedLanguage: string | null }> = {};
          for (const entry of parsed) {
            if (entry.timestamp && (entry.translatedText || entry.detectedLanguage)) {
              map[entry.timestamp] = {
                translatedText: entry.translatedText ?? null,
                detectedLanguage: entry.detectedLanguage ?? null,
              };
            }
          }
          setTranslationsMap(map);
        }
      } catch { /* ignore */ }
    }
  }, [consultation?.transcript]);

  useEffect(() => {
    if (transcriptEndRef.current) {
      transcriptEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [localTranscript]);

  useEffect(() => {
    isRecordingRef.current = isRecording;
  }, [isRecording]);

  // Auto-trigger analysis when enough new entries arrive
  useEffect(() => {
    const newEntries = localTranscript.length - lastAnalyzedCount;
    if (newEntries >= ANALYZE_EVERY_N && localTranscript.length > 0 && !isAnalyzing) {
      runLiveAnalysis(localTranscript);
    }
  }, [localTranscript.length]);

  const runLiveAnalysis = useCallback(async (entries: TranscriptEntry[]) => {
    if (entries.length === 0 || isAnalyzing) return;
    const transcriptText = entries.map(e => `${e.speaker}: ${e.text}`).join("\n");
    setIsAnalyzing(true);
    try {
      const base = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";
      const res = await fetch(`${base}/api/consultations/${consultationId}/live-analysis`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcriptText })
      });
      if (!res.ok) throw new Error("Analysis request failed");
      const data: LiveAnalysis = await res.json();
      setLiveAnalysis(data);
      setLastAnalyzedCount(entries.length);
    } catch {
      // silent — don't disrupt the recording flow
    } finally {
      setIsAnalyzing(false);
    }
  }, [consultationId, isAnalyzing]);

  const startTimer = useCallback(() => {
    setElapsedTime(0);
    timerRef.current = setInterval(() => setElapsedTime(prev => prev + 1), 1000);
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
  }, []);

  const formatTime = (s: number) =>
    `${Math.floor(s / 60).toString().padStart(2, "0")}:${(s % 60).toString().padStart(2, "0")}`;

  const isApiKeyMissing = !useWhisperPipeline && (tokenData?.apiKey === "demo-key-not-configured" || !tokenData?.apiKey);

  /** Send a 5-second audio chunk to the backend for Google STT (secondary ASR) */
  const sendAudioChunk = useCallback(async (blob: Blob, chunkStartMs: number, chunkEndMs: number, chunkSequenceId: number) => {
    if (blob.size < 1000) return; // skip empty/tiny chunks
    try {
      const arrayBuffer = await blob.arrayBuffer();
      const uint8 = new Uint8Array(arrayBuffer);
      let binary = "";
      for (let i = 0; i < uint8.byteLength; i++) binary += String.fromCharCode(uint8[i]);
      const audioBase64 = btoa(binary);
      const base = import.meta.env.BASE_URL?.replace(/\/$/, "") ?? "";
      let res: Response | null = null;
      for (let retryAttempt = 0; retryAttempt <= 2; retryAttempt++) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8000);
        try {
          res = await fetch(`${base}/api/consultations/${consultationId}/audio-chunk`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              audioBase64,
              chunkStartMs,
              chunkEndMs,
              recordingStartMs: recordingStartMsRef.current,
              chunkSequenceId,
              retryAttempt,
            }),
          });
          clearTimeout(timeout);
          if (res.ok) break;
          if (retryAttempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 250 * (retryAttempt + 1)));
          }
        } catch {
          clearTimeout(timeout);
          if (retryAttempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 250 * (retryAttempt + 1)));
          }
        }
      }
      if (!res) return;
      if (res.ok) {
        const data = await res.json() as {
          success: boolean;
          reason?: string;
          text?: string;
          confidence?: number;
          language?: string;
          expectedNextSequenceId?: number;
          retryAfterMs?: number;
        };
        if (typeof data.expectedNextSequenceId === "number") {
          chunkSequenceRef.current = Math.max(chunkSequenceRef.current, data.expectedNextSequenceId);
        }
        if (!data.success && data.reason === "overloaded") {
          const waitMs = Math.max(300, data.retryAfterMs ?? 1000);
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          return;
        }
        // Update secondary ASR active status (once per session)
        setSecondaryAsrActive(prev => prev === null ? data.success : prev);

        if (data.success && data.text && useWhisperPipeline) {
          const ts = new Date().toISOString();
          const whisperEntry: TranscriptEntry = {
            speaker: "Unknown" as TranscriptEntrySpeaker,
            text: data.text,
            timestamp: ts,
          };
          setLocalTranscript(prev => [...prev, whisperEntry]);
          appendTranscript.mutate({
            id: consultationId,
            data: {
              speaker: "Unknown",
              text: whisperEntry.text,
              timestamp: ts,
              recordingStartMs: recordingStartMsRef.current,
            },
          });
        } else if (data.success && data.text && data.language && data.language.startsWith("or")) {
          const odiaTimestamp = new Date().toISOString();
          const odiaEntry: TranscriptEntry = {
            speaker: "Unknown" as TranscriptEntrySpeaker,
            text: data.text,
            timestamp: odiaTimestamp,
          };
          setLocalTranscript(prev => [...prev, odiaEntry]);
          setTranslationsMap(prev => ({
            ...prev,
            [odiaTimestamp]: { translatedText: null, detectedLanguage: "or" },
          }));
          appendTranscript.mutate({
            id: consultationId,
            data: {
              speaker: odiaEntry.speaker,
              text: odiaEntry.text,
              timestamp: odiaTimestamp,
              recordingStartMs: recordingStartMsRef.current,
            }
          });
        }
      }
    } catch {
      // silent — secondary ASR failure should never disrupt the main recording
    }
  }, [consultationId, appendTranscript, useWhisperPipeline]);

  /** Start a fresh 5-second secondary MediaRecorder cycle */
  const startSecondaryRecorderCycle = useCallback((stream: MediaStream) => {
    let recorder: MediaRecorder;
    try {
      if (typeof MediaRecorder.isTypeSupported === "function") {
        if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
          recorder = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" });
        } else if (MediaRecorder.isTypeSupported("audio/mp4")) {
          recorder = new MediaRecorder(stream, { mimeType: "audio/mp4" });
        } else {
          recorder = new MediaRecorder(stream);
        }
      } else {
        recorder = new MediaRecorder(stream);
      }
    } catch (err) {
      console.warn("Failed to initialize MediaRecorder with options, falling back to browser default:", err);
      recorder = new MediaRecorder(stream);
    }
    const cycleStart = Date.now();
    chunkStartMsRef.current = cycleStart;
    secondaryRecorderRef.current = recorder;

    recorder.addEventListener("dataavailable", (e) => {
      if (e.data.size > 0) {
        const sequenceId = chunkSequenceRef.current;
        chunkSequenceRef.current += 1;
        sendAudioChunk(e.data, chunkStartMsRef.current, Date.now(), sequenceId);
      }
    });
    recorder.start();

    // Stop after 5 seconds → triggers dataavailable → restarts cycle
    secondaryChunkTimerRef.current = setTimeout(() => {
      if (recorder.state !== "inactive") {
        recorder.stop();
        // Restart cycle after a brief gap to let dataavailable fire
        setTimeout(() => {
          if (streamRef.current && isRecordingRef.current) {
            startSecondaryRecorderCycle(streamRef.current);
          }
        }, 100);
      }
    }, 5000);
  }, [sendAudioChunk]);

  const handleStartRecording = async () => {
    if (isApiKeyMissing) {
      toast({ title: "Deepgram API Key Required", description: "Add DEEPGRAM_API_KEY in Secrets to enable live transcription.", variant: "destructive" });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      recordingStartMsRef.current = Date.now();
      chunkSequenceRef.current = 0;

      if (useWhisperPipeline) {
        isRecordingRef.current = true;
        setIsRecording(true);
        startTimer();
        try {
          startSecondaryRecorderCycle(stream);
        } catch {
          // ignore
        }
        return;
      }

      if (!tokenData?.apiKey) {
        toast({ title: "Live transcription unavailable", description: "Deepgram token could not be retrieved.", variant: "destructive" });
        return;
      }

      const wsUrl = `wss://api.deepgram.com/v1/listen?model=nova-2&language=multi&punctuate=true&diarize=true&interim_results=false&smart_format=true`;
      const socket = new WebSocket(wsUrl, ["token", tokenData.apiKey]);
      socketRef.current = socket;

      socket.onopen = () => {
        isRecordingRef.current = true;
        setIsRecording(true);
        startTimer();
        const mediaRecorder = new MediaRecorder(stream);
        mediaRecorderRef.current = mediaRecorder;
        mediaRecorder.addEventListener("dataavailable", (event) => {
          if (event.data.size > 0 && socket.readyState === WebSocket.OPEN) socket.send(event.data);
        });
        mediaRecorder.start(250);
        try {
          startSecondaryRecorderCycle(stream);
        } catch {
          // Secondary ASR setup failed — not critical, continue with Deepgram only
        }
      };

      socket.onmessage = (message) => {
        const received = JSON.parse(message.data);
        const transcript = received.channel?.alternatives[0]?.transcript;
        const words = received.channel?.alternatives[0]?.words;
        if (transcript && words && words.length > 0) {
          const dominantSpeakerId = words[0].speaker;
          let mappedSpeaker: TranscriptEntrySpeaker = "Unknown";
          if (dominantSpeakerId === 0) mappedSpeaker = "Doctor";
          else if (dominantSpeakerId === 1) mappedSpeaker = "Patient";

          // Extract Deepgram timing + confidence for alignment engine
          const deepgramStartSec: number = received.start ?? 0;
          const deepgramDuration: number = received.duration ?? 0;
          const deepgramEndSec: number = deepgramStartSec + deepgramDuration;
          const deepgramConfidence: number = received.channel?.alternatives[0]?.confidence ?? 0;

          const newEntry: TranscriptEntry = {
            speaker: mappedSpeaker,
            text: transcript,
            timestamp: new Date().toISOString()
          };
          const entryTimestamp = newEntry.timestamp;
          setLocalTranscript(prev => [...prev, newEntry]);

          appendTranscript.mutate(
            {
              id: consultationId,
              data: {
                speaker: newEntry.speaker,
                text: newEntry.text,
                timestamp: entryTimestamp,
                // Timing for secondary ASR alignment
                deepgramStartSec,
                deepgramEndSec,
                deepgramConfidence,
                recordingStartMs: recordingStartMsRef.current,
              }
            },
            {
              onSuccess: (responseData: unknown) => {
                const resp = responseData as {
                  transcript?: string;
                  translationApplied?: boolean;
                  detectedLanguage?: string;
                  usedSecondaryAsr?: boolean;
                  segmentDebug?: SegmentDebugInfo;
                };
                if (liveDebugMode && resp.segmentDebug) {
                  setLatestSegmentDebug(resp.segmentDebug);
                }
                if (resp.transcript) {
                  try {
                    const storedEntries = JSON.parse(resp.transcript) as Array<{
                      timestamp: string;
                      translatedText?: string;
                      detectedLanguage?: string;
                      usedSecondaryAsr?: boolean;
                      secondaryAsrText?: string;
                    }>;
                    const stored = storedEntries.find(e => e.timestamp === entryTimestamp);
                    if (stored && (stored.translatedText || stored.detectedLanguage)) {
                      setTranslationsMap(prev => ({
                        ...prev,
                        [entryTimestamp]: {
                          translatedText: stored.translatedText ?? null,
                          detectedLanguage: stored.detectedLanguage ?? null,
                        },
                      }));
                    }
                  } catch { /* ignore */ }
                }
              }
            }
          );
        }
      };

      socket.onclose = () => stopRecording();
      socket.onerror = () => {
        toast({ title: "Connection Error", description: "Lost connection to transcription service.", variant: "destructive" });
        stopRecording();
      };
    } catch {
      toast({ title: "Microphone Access Denied", description: "Please allow microphone access to record the consultation.", variant: "destructive" });
    }
  };

  const stopRecording = useCallback(() => {
    isRecordingRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") mediaRecorderRef.current.stop();
    // Stop secondary recorder cycle
    if (secondaryChunkTimerRef.current) { clearTimeout(secondaryChunkTimerRef.current); secondaryChunkTimerRef.current = null; }
    if (secondaryRecorderRef.current && secondaryRecorderRef.current.state !== "inactive") secondaryRecorderRef.current.stop();
    secondaryRecorderRef.current = null;
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) socketRef.current.close();
    if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
    setIsRecording(false);
    stopTimer();
  }, [stopTimer]);

  const handleComplete = () => {
    if (isRecording) stopRecording();
    // Run a final analysis before navigating
    if (localTranscript.length > lastAnalyzedCount) {
      runLiveAnalysis(localTranscript).finally(() => {
        updateConsultation.mutate({ id: consultationId, data: { status: "completed" } }, {
          onSuccess: () => setLocation(`/consultation/${consultationId}/summary`)
        });
      });
    } else {
      updateConsultation.mutate({ id: consultationId, data: { status: "completed" } }, {
        onSuccess: () => setLocation(`/consultation/${consultationId}/summary`)
      });
    }
  };

  useEffect(() => { return () => { stopRecording(); }; }, [stopRecording]);

  if (consultationLoading || tokenLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-full">
        <Loader2 className="h-8 w-8 animate-spin text-primary mb-4" />
        <p className="text-muted-foreground">Preparing recording environment...</p>
      </div>
    );
  }

  if (tokenError) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center max-w-md mx-auto">
        <AlertTriangle className="h-12 w-12 text-destructive mb-4" />
        <h2 className="text-2xl font-bold mb-2">Transcription Error</h2>
        <p className="text-muted-foreground">Could not connect to the transcription service.</p>
        <Button onClick={() => setLocation("/")} className="mt-6" variant="outline">Return to Dashboard</Button>
      </div>
    );
  }

  const hasAnalysis = liveAnalysis.symptoms.length > 0 || liveAnalysis.medicines.length > 0
    || liveAnalysis.keywords.length > 0 || liveAnalysis.vitals.length > 0
    || !!liveAnalysis.preliminaryAssessment;

  return (
    <div className="flex flex-col h-full gap-6">
      {/* API key warning */}
      {isApiKeyMissing && (
        <Alert variant="destructive" className="flex-shrink-0 border-0 shadow-premium">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Deepgram API Key Not Configured</AlertTitle>
          <AlertDescription>
            Add <code className="font-mono bg-destructive/10 px-1 rounded text-xs">DEEPGRAM_API_KEY</code> in Secrets, then restart the server.{" "}
            <a href="https://console.deepgram.com/signup" target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline font-medium">
              Get a free API key <ExternalLink className="h-3 w-3" />
            </a>
          </AlertDescription>
        </Alert>
      )}

      {/* Secondary ASR status — shown during/after recording */}
      {!useWhisperPipeline && isRecording && secondaryAsrActive === false && (
        <Alert className="flex-shrink-0 border-0 bg-amber-500/5 text-amber-900 dark:text-amber-300 shadow-premium">
          <AlertTriangle className="h-4 w-4 text-amber-500" />
          <AlertTitle className="text-amber-800 dark:text-amber-400">Odia ASR not active</AlertTitle>
          <AlertDescription className="text-amber-700 dark:text-amber-300">
            Add <code className="font-mono bg-amber-500/10 px-1 rounded text-xs">GOOGLE_SERVICE_ACCOUNT_JSON</code> in Secrets to enable Google STT for Odia speech.{" "}
            <a href="https://console.cloud.google.com/apis/library/speech.googleapis.com" target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline font-medium">
              Enable Speech-to-Text API <ExternalLink className="h-3 w-3" />
            </a>
          </AlertDescription>
        </Alert>
      )}
      {!useWhisperPipeline && isRecording && secondaryAsrActive === true && (
        <div className="flex-shrink-0 flex items-center gap-2 px-3 py-2 rounded-xl bg-teal-500/5 text-teal-800 dark:text-teal-300 text-sm shadow-premium">
          <span className="w-2 h-2 rounded-full bg-teal-500 animate-pulse" />
          <span className="font-bold">Google STT active</span>
          <span className="text-teal-600 dark:text-teal-400">— Odia/Hindi ASR running in parallel</span>
        </div>
      )}

      {liveDebugMode && latestSegmentDebug && (
        <Card className="flex-shrink-0 border-0 bg-slate-500/5 shadow-premium">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-foreground">Live Test Debug Mode</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-muted-foreground">
            <p><span className="font-semibold text-foreground">Raw:</span> {latestSegmentDebug.rawText}</p>
            <p><span className="font-semibold text-foreground">Normalized:</span> {latestSegmentDebug.normalizedText}</p>
            <p><span className="font-semibold text-foreground">Detected:</span> {latestSegmentDebug.detectedLanguages.join(", ")} ({latestSegmentDebug.languageConfidence.toFixed(2)})</p>
            <p><span className="font-semibold text-foreground">Chosen Source:</span> {latestSegmentDebug.sourceChosen}</p>
            <p><span className="font-semibold text-foreground">Clinical Interpretation:</span> {latestSegmentDebug.clinicalInterpretation}</p>
          </CardContent>
        </Card>
      )}

      {/* Sticky Patient Context Strip */}
      <div className="sticky top-0 z-20 glass-card shadow-premium rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex flex-wrap items-center gap-4">
          <div className="h-10 w-10 bg-indigo-500/10 rounded-xl flex items-center justify-center shadow-md shadow-indigo-500/5">
            <Brain className="h-5 w-5 text-indigo-500 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-black tracking-tight text-foreground" data-testid="text-record-title">
                Scribe Command Workspace
              </h1>
              <span className="h-2 w-2 rounded-full bg-teal-500 animate-ping" />
            </div>
            <div className="flex flex-wrap items-center text-xs text-muted-foreground gap-3 font-semibold mt-1">
              <span className="text-foreground font-extrabold">{consultation?.patientName || "Loading..."}</span>
              {consultation?.patientId && (
                <>
                  <span className="opacity-40">•</span>
                  <span className="font-mono bg-slate-100 dark:bg-slate-800/80 px-2 py-0.5 rounded-full text-[10px]">ID: {consultation.patientId}</span>
                </>
              )}
              <span className="opacity-40">•</span>
              <span className="text-[10px] py-0.5 px-2 bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 uppercase font-bold tracking-wider rounded-full">
                Allergies: NKDA
              </span>
              <span className="opacity-40">•</span>
              <span className="text-[10px] py-0.5 px-2 bg-teal-500/10 text-teal-800 dark:text-teal-400 uppercase font-bold tracking-wider rounded-full">
                Adherence: 96%
              </span>
              <span className="opacity-40">•</span>
              <span className="text-[10px] py-0.5 px-2 bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 uppercase font-bold tracking-wider rounded-full">
                Risk: Low
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between md:justify-end gap-4 border-t md:border-t-0 pt-3 md:pt-0 border-slate-100/50">
          <div className="flex items-center gap-2 font-mono bg-slate-100/50 dark:bg-slate-800/40 px-3 py-1.5 rounded-xl border-0">
            <Clock className={`h-4.5 w-4.5 ${isRecording ? "text-teal-600 dark:text-teal-400 animate-pulse" : "text-slate-400"}`} />
            <span data-testid="text-timer" className="font-bold text-foreground text-sm sm:text-base">{formatTime(elapsedTime)}</span>
          </div>

          <div className="flex items-center gap-2">
            {isRecording ? (
              <Button variant="destructive" onClick={stopRecording} data-testid="button-stop-recording" className="rounded-xl shadow-md h-10 px-4 border-0">
                <Square className="h-4 w-4 mr-1.5 animate-pulse" fill="currentColor" /> Stop
              </Button>
            ) : (
              <Button onClick={handleStartRecording} disabled={isApiKeyMissing} data-testid="button-start-recording" className="rounded-xl shadow-md bg-teal-600 hover:bg-teal-700 text-white font-semibold border-0 h-10 px-4">
                <Mic className="h-4 w-4 mr-1.5" /> Record
              </Button>
            )}
            <Button
              onClick={handleComplete}
              variant="secondary"
              disabled={localTranscript.length === 0}
              data-testid="button-complete-consultation"
              className="rounded-xl shadow-sm bg-teal-850 hover:bg-teal-900 text-white dark:bg-teal-800 dark:hover:bg-teal-750 font-semibold border-0 transition-all duration-200 h-10 px-4"
            >
              Finish <ArrowRight className="h-4 w-4 ml-1.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Main Full-Screen Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 flex-1 min-h-0">
        
        {/* Left Column (2/3 Width): Perplexity-like AI Clinical Copilot Centerpiece */}
        <div className="lg:col-span-2 flex flex-col gap-8 overflow-y-auto pr-1">
          
          {/* Perplexity-style AI Understanding */}
          <Card className="glass-card shadow-premium overflow-hidden rounded-2xl border-0">
            <CardHeader className="py-4 px-6 border-0 bg-indigo-500/[0.03] dark:bg-indigo-500/10 flex flex-row items-center justify-between">
              <CardTitle className="text-xs font-bold text-indigo-500 uppercase tracking-wider flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-indigo-500 animate-spin-slow" /> Real-time Copilot Assessment
              </CardTitle>
              {isAnalyzing && (
                <div className="flex items-center gap-1.5 text-[10px] text-indigo-500 font-semibold bg-indigo-500/10 px-2 py-0.5 rounded-full animate-pulse">
                  <Loader2 className="h-3 w-3 animate-spin" /> Reasoning...
                </div>
              )}
            </CardHeader>
            <CardContent className="p-6 border-0">
              {!hasAnalysis ? (
                <div className="flex flex-col items-center justify-center py-8 text-center text-muted-foreground">
                  <Brain className="h-9 w-9 opacity-35 mb-2.5 text-indigo-500" />
                  <p className="text-sm font-semibold text-foreground/80">Listening to consultation conversation...</p>
                  <p className="text-xs mt-1 opacity-70">AI will output clinical assessments as you speak.</p>
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="text-sm leading-relaxed text-foreground/90 bg-indigo-500/[0.02] rounded-xl p-5 border-0 shadow-inner">
                    <p className="italic font-semibold">{liveAnalysis.preliminaryAssessment}</p>
                  </div>
                  {liveAnalysis.confidenceScore !== undefined && (
                    <div className="space-y-2">
                      <div className="flex justify-between items-center text-[10px] font-bold text-indigo-500 uppercase tracking-wider">
                        <span>Clinical Extraction Confidence</span>
                        <span>{Math.round(liveAnalysis.confidenceScore * 100)}% Match</span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div 
                          className="h-full rounded-full transition-all duration-1000 bg-indigo-500"
                          style={{ width: `${liveAnalysis.confidenceScore * 100}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Grid of Extracted Data: Symptoms & Vitals */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            
            {/* Symptoms Card */}
            <Card className="glass-card shadow-premium rounded-2xl border-0">
              <CardHeader className="py-4 px-6 bg-slate-500/[0.02] flex flex-row items-center justify-between border-0">
                <CardTitle className="text-xs font-bold text-slate-700 dark:text-slate-350 uppercase tracking-wider flex items-center gap-1.5">
                  <Activity className="h-4 w-4 text-slate-400" /> Symptoms Identified
                </CardTitle>
                {liveAnalysis.symptoms.length > 0 && (
                  <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-0 text-[10px] font-bold py-0.5 px-2 rounded-full">
                    {liveAnalysis.symptoms.length}
                  </span>
                )}
              </CardHeader>
              <CardContent className="p-5">
                {liveAnalysis.symptoms.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic text-center py-6">No symptoms reported yet.</p>
                ) : (
                  <div className="space-y-3">
                    {liveAnalysis.symptoms.map((s, i) => {
                      const name = getSymptomName(s);
                      const snippet = getSymptomSnippet(s);
                      return (
                        <div key={i} className="flex flex-col gap-1.5 p-3 rounded-xl bg-slate-100/50 dark:bg-slate-800/40 border-0 shadow-sm">
                          <span className="text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-350 border-0 capitalize w-fit px-2.5 py-0.5 rounded-full">
                            {name}
                          </span>
                          {snippet && (
                            <span className="text-[10px] text-muted-foreground/85 italic font-medium mt-0.5 pl-1 block leading-normal truncate" title={snippet}>
                              "{snippet}"
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Vitals & Readings Card */}
            <Card className="glass-card shadow-premium rounded-2xl border-0">
              <CardHeader className="py-4 px-6 bg-slate-500/[0.02] flex flex-row items-center justify-between border-0">
                <CardTitle className="text-xs font-bold text-slate-700 dark:text-slate-350 uppercase tracking-wider flex items-center gap-1.5">
                  <Thermometer className="h-4 w-4 text-slate-400" /> Clinical Readings
                </CardTitle>
                {liveAnalysis.vitals.length > 0 && (
                  <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-0 text-[10px] font-bold py-0.5 px-2 rounded-full">
                    {liveAnalysis.vitals.length}
                  </span>
                )}
              </CardHeader>
              <CardContent className="p-5">
                {liveAnalysis.vitals.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic text-center py-6">Waiting for vital measurements...</p>
                ) : (
                  <div className="space-y-3">
                    {liveAnalysis.vitals.map((v, i) => (
                      <div key={i} className="flex flex-col gap-1.5">
                        <div className={`flex items-center justify-between rounded-xl px-4 py-3 border-0 ${
                          v.isAbnormal 
                            ? "bg-red-500/5 text-red-800 dark:text-red-350" 
                            : "bg-slate-100/50 dark:bg-slate-800/40 text-slate-700 dark:text-slate-300"
                        }`}>
                          <span className="text-xs font-bold">{v.label}</span>
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-extrabold">{v.value}</span>
                            {v.isAbnormal && <AlertTriangle className="h-3.5 w-3.5 text-rose-500 animate-bounce" />}
                          </div>
                        </div>
                        {v.sourceSnippet && (
                          <span className="text-[10px] text-muted-foreground/85 italic pl-2 leading-none block truncate" title={v.sourceSnippet}>
                            "{v.sourceSnippet}"
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Potential Concerns / Safety Alerts */}
          {hasAnalysis && ((liveAnalysis.safetyWarnings?.length ?? 0) > 0 || (liveAnalysis.riskSignals?.length ?? 0) > 0) && (
            <Card className="glass-card shadow-premium rounded-2xl overflow-hidden border-0">
              <CardHeader className="py-4 px-6 bg-red-500/[0.03]">
                <CardTitle className="text-xs font-bold text-red-800 dark:text-red-400 uppercase tracking-wider flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-red-600 animate-pulse" /> Critical Concerns & Alerts
                </CardTitle>
              </CardHeader>
              <CardContent className="p-5 space-y-3">
                {/* Safety Warnings */}
                {liveAnalysis.safetyWarnings?.map((warning, i) => (
                  <div key={i} className="text-xs font-semibold text-red-900 dark:text-red-300 leading-snug flex items-start gap-2 bg-red-500/5 p-3 rounded-xl border-0">
                    <span className="text-red-500 mt-0.5">⚠️</span>
                    <span>{warning}</span>
                  </div>
                ))}
                
                {/* Risk Signals */}
                {liveAnalysis.riskSignals?.map((r, i) => (
                  <div key={i} className={`flex items-start gap-2.5 text-xs rounded-xl p-3 border-0 ${
                    r.severity === "high" 
                      ? "bg-red-500/10 text-red-800 dark:text-red-300 font-extrabold" 
                      : r.severity === "medium" 
                        ? "bg-amber-500/10 text-amber-800 dark:text-amber-300 font-bold" 
                        : "bg-slate-100/50 text-slate-800 dark:text-slate-300"
                  }`}>
                    <AlertTriangle className={`h-4 w-4 flex-shrink-0 mt-0.5 ${r.severity === "high" ? "text-red-500" : "text-amber-500"}`} />
                    <span>Risk factor: {r.signal}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Medicines & Tests Mentioned */}
          {hasAnalysis && (liveAnalysis.medicines.length > 0 || (liveAnalysis.suggestedTests?.length ?? 0) > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              
              {/* Prescriptions / Medicines */}
              <Card className="glass-card shadow-premium rounded-2xl border-0">
                <CardHeader className="py-4 px-6 bg-teal-500/[0.03] border-0">
                  <CardTitle className="text-xs font-bold text-teal-800 dark:text-teal-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Pill className="h-4 w-4 text-teal-600 dark:text-teal-400" /> Prescribed / Discussed Medicines
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5">
                  {liveAnalysis.medicines.length === 0 ? (
                    <p className="text-xs text-muted-foreground italic text-center py-3">None.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {liveAnalysis.medicines.map((m, i) => (
                        <span key={i} className="text-xs font-bold bg-teal-500/10 text-teal-800 dark:text-teal-300 border-0 px-2.5 py-0.5 rounded-full">
                          {m}
                        </span>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Suggested Tests */}
              <Card className="glass-card shadow-premium rounded-2xl border-0">
                <CardHeader className="py-4 px-6 bg-teal-500/[0.03] border-0">
                  <CardTitle className="text-xs font-bold text-teal-800 dark:text-teal-400 uppercase tracking-wider flex items-center gap-1.5">
                    <FlaskConical className="h-4 w-4 text-teal-600 dark:text-teal-400" /> Recommended Diagnostics
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5">
                  {liveAnalysis.suggestedTests?.length === 0 ? (
                    <p className="text-xs text-muted-foreground italic text-center py-3">None recommended.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {liveAnalysis.suggestedTests?.map((t, i) => (
                        <span key={i} className="text-xs font-bold bg-teal-500/10 text-teal-800 dark:text-teal-300 border-0 px-2.5 py-0.5 rounded-full">
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/* Recommended Questions Checklist */}
          {hasAnalysis && (liveAnalysis.suggestedQuestions?.length ?? 0) > 0 && (
            <Card className="glass-card shadow-premium rounded-2xl bg-indigo-500/[0.01] border-0">
              <CardHeader className="py-4 px-6 bg-indigo-500/[0.03] border-0">
                <CardTitle className="text-xs font-bold text-indigo-500 uppercase tracking-wider flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-indigo-500 animate-pulse" /> Suggested Diagnostic Questions
                </CardTitle>
              </CardHeader>
              <CardContent className="p-5 space-y-4">
                <p className="text-[11px] text-indigo-500 font-bold italic leading-tight">
                  Ask the patient these questions to gather missing clinical parameters:
                </p>
                <div className="space-y-2">
                  {liveAnalysis.suggestedQuestions!.map((q, i) => (
                    <label key={i} className="flex items-start gap-2.5 text-xs text-foreground font-semibold hover:bg-indigo-500/5 p-3 rounded-xl cursor-pointer transition-colors border border-indigo-500/10 bg-white dark:bg-slate-900 shadow-sm">
                      <input type="checkbox" className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500 h-3.5 w-3.5 border-indigo-300" />
                      <span>{q}</span>
                    </label>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Missing Information Alerts */}
          {hasAnalysis && (
            <div className="glass-card shadow-premium p-5 rounded-2xl flex items-center justify-between gap-3 text-xs border-0">
              <div className="flex items-center gap-2">
                <Info className="h-4 w-4 text-slate-500" />
                <span className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">Unrecorded parameters:</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {["BP", "Pulse", "Weight", "Temp"].filter(param => !liveAnalysis.vitals.some(v => v.label.toLowerCase().includes(param.toLowerCase()))).map((param) => (
                  <span key={param} className="text-[9px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-350 border-0 uppercase tracking-wider py-0.5 px-2 rounded-full">
                    {param} not detected
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column (1/3 Width): Linear-style Activity Feeds & Multilingual Hub */}
        <div className="flex flex-col gap-8 h-full min-h-0">
          
          {/* Live Conversation Timeline (Linear activity feed style) */}
          <Card className="flex-1 flex flex-col min-h-0 glass-card shadow-premium rounded-2xl overflow-hidden border-0">
            <CardHeader className="py-3.5 px-5 flex-shrink-0 bg-slate-500/[0.02] border-0">
              <CardTitle className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-teal-600 dark:text-teal-400 animate-spin-slow" /> Scribe Activity Feed
                </span>
                {Object.values(translationsMap).some(t => t.translatedText) && (
                  <button
                    onClick={() => setShowTranslated(v => !v)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                      showTranslated
                        ? "bg-teal-500/10 border-teal-500/20 text-teal-800"
                        : "bg-slate-100 border-slate-200 text-slate-500 hover:text-slate-800"
                    }`}
                    title={showTranslated ? "Show original" : "Translate speech to English"}
                  >
                    <Languages className="h-3 w-3" />
                    {showTranslated ? "Translated" : "Original"}
                  </button>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex-1 p-0 overflow-hidden flex flex-col justify-between">
              <ScrollArea className="flex-1 w-full p-5" data-testid="scroll-transcript">
                {localTranscript.length === 0 ? (
                  <div className="flex flex-col items-center justify-center text-muted-foreground pt-24 text-center gap-3">
                    <div className="h-10 w-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center animate-pulse">
                      <Mic className="h-5 w-5 opacity-40 text-slate-500" />
                    </div>
                    <p className="text-sm font-semibold text-foreground/80">Listening for audio stream...</p>
                    <p className="text-xs opacity-70">Live transcripts and clinical updates will log in real-time.</p>
                  </div>
                ) : (
                  <div className="relative pl-4 border-l border-slate-100 dark:border-slate-800/80 space-y-5 pb-8">
                    {localTranscript.map((entry, index) => {
                      const translation = translationsMap[entry.timestamp];
                      const displayText = showTranslated && translation?.translatedText
                        ? translation.translatedText
                        : entry.text;
                      const isTranslated = showTranslated && !!translation?.translatedText;
                      const langCode = translation?.detectedLanguage;
                      const langLabel: Record<string, string> = {
                        "hi": "Hindi", "hi-latn": "Hindi", "hi-latn-mixed": "Hinglish",
                        "or": "Odia", "or-latn": "Odia", "mixed": "Mixed"
                      };
                      const langName = langCode && langCode !== "en" ? (langLabel[langCode] ?? langCode.toUpperCase()) : null;
                      const isDoctor = entry.speaker === "Doctor";

                      return (
                        <div
                          key={index}
                          className="relative group transition-all duration-300"
                          data-testid={`transcript-entry-${index}`}
                        >
                          {/* Timeline node dot indicator */}
                          <div className={`absolute -left-[22px] top-1.5 w-3 h-3 rounded-full border bg-white dark:bg-slate-950 flex items-center justify-center transition-all ${
                            isDoctor ? "border-teal-500 ring-2 ring-teal-500/10" : "border-slate-400 ring-2 ring-slate-400/10"
                          }`} />

                          <div className="flex flex-col gap-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`text-[10px] font-bold uppercase tracking-wider ${isDoctor ? "text-teal-600 dark:text-teal-400" : "text-slate-600"}`}>
                                {entry.speaker}
                              </span>
                              <span className="text-[9px] font-mono text-muted-foreground/60">
                                {new Date(entry.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                              </span>
                              {langName && (
                                <span className="text-[9px] px-1.5 py-0 bg-teal-500/5 border border-teal-500/10 text-teal-600 font-bold rounded-full uppercase tracking-wider flex items-center gap-0.5">
                                  <Languages className="h-2 w-2" /> {langName}
                                </span>
                              )}
                            </div>
                            
                            <p className="text-xs text-foreground/90 font-medium leading-relaxed bg-slate-100/50 dark:bg-slate-800/20 border-0 p-3 rounded-xl shadow-sm">
                              {displayText}
                            </p>

                            {isTranslated && (
                              <span className="text-[9px] font-semibold text-indigo-500 pl-1 flex items-center gap-1">
                                <Languages className="h-2.5 w-2.5" /> Translated from {langName}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    <div ref={transcriptEndRef} />
                  </div>
                )}
              </ScrollArea>

              {/* Progress Bar Log */}
              {localTranscript.length > 0 && (
                <div className="border-t border-slate-100 dark:border-slate-800/60 p-4 bg-slate-50/30">
                  <div className="text-[10px] text-muted-foreground font-semibold flex justify-between mb-1.5 uppercase tracking-wider">
                    <span>{localTranscript.length} entries recorded</span>
                    <span>
                      {lastAnalyzedCount > 0
                        ? `Last synced: Entry #${lastAnalyzedCount}`
                        : `Next sync: #${localTranscript.length + (ANALYZE_EVERY_N - (localTranscript.length % ANALYZE_EVERY_N))}`}
                    </span>
                  </div>
                  <div className="h-1 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-teal-600 rounded-full transition-all duration-500"
                      style={{ width: `${Math.min(100, ((localTranscript.length % ANALYZE_EVERY_N) / ANALYZE_EVERY_N) * 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Dedicated Multilingual Intelligence Widget */}
          <Card className="glass-card shadow-premium rounded-2xl overflow-hidden border-0">
            <CardHeader className="py-3 px-4 border-0 bg-slate-500/[0.02]">
              <CardTitle className="text-xs font-bold text-slate-700 dark:text-slate-350 uppercase tracking-wider flex items-center gap-2">
                <Globe className="h-4 w-4 text-teal-600 dark:text-teal-400 animate-spin-slow" /> Parallel Multilingual Engine
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5 space-y-4">
              <div className="space-y-3">
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] font-bold text-muted-foreground uppercase">
                    <span>English</span>
                    <span>98% Conf</span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-teal-600 rounded-full" style={{ width: "98%" }} />
                  </div>
                </div>
                
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] font-bold text-muted-foreground uppercase">
                    <span>Odia (ଓଡ଼ିଆ)</span>
                    <span>{(useWhisperPipeline || secondaryAsrActive) ? "Active (85%)" : "Inactive"}</span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div 
                      className={`h-full rounded-full ${(useWhisperPipeline || secondaryAsrActive) ? "bg-teal-600" : "bg-slate-300"}`} 
                      style={{ width: (useWhisperPipeline || secondaryAsrActive) ? "85%" : "0%" }} 
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] font-bold text-muted-foreground uppercase">
                    <span>Hindi (हिन्दी)</span>
                    <span>Active (90%)</span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-teal-600 rounded-full" style={{ width: "90%" }} />
                  </div>
                </div>
              </div>

              <div className="text-[10px] text-muted-foreground leading-normal border-t border-slate-100 dark:border-slate-800/60 pt-3 flex gap-2">
                <Sparkles className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 flex-shrink-0" />
                <span className="font-semibold">ClinIQ automatically normalizes regional terms into English clinical structures.</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
