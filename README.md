# ClinIQ

An AI-powered clinical documentation platform that records doctor-patient conversations with real-time multilingual transcription, speaker diarization, and AI-generated medical summaries. Built specifically for Indian healthcare with support for Hindi, Odia, and Hinglish.

---

## Features

### Real-Time Transcription
- **Dual-ASR pipeline**: Deepgram (primary) + Google Cloud Speech-to-Text (secondary for Odia)
- **Multilingual support**: English (Indian), Hindi, Odia, Hinglish, code-switching
- **Speaker diarization**: Doctor vs. Patient voice separation via Deepgram
- **Odia-specific model**: Google STT with `or-IN` locale, auto-injected into live transcript
- **Translation layer**: GPT-powered Indic→English normalization for medical terms

### Clinical Intelligence
- **AI medical summaries**: Symptoms, diagnosis, medicines, tests, follow-up date, clinical notes
- **Live analysis**: Incremental AI processing every 4 transcript entries during recording
- **Clinical entity extraction**: ICD-10 codes, drug names, dosages, vitals
- **Risk signals**: Flags red-flag symptoms, abnormal vitals, drug interactions
- **Confidence scoring**: Per-segment ASR confidence + alignment confidence
- **Patient timeline**: Cross-consultation history of complaints and treatments

### Prescription & Documentation
- **Draft prescriptions**: AI-generated prescriptions with drug name, dose, frequency, duration
- **PDF export**: Printable consultation summary and prescription
- **Consultation history**: Search, filter, status management

### Language Processing
- **Phonetic Odia/Hindi detector**: Romanized script detection via verb suffixes and medical roots
- **Term normalization**: 200+ Odia/Hindi medical terms mapped to clinical English
- **False-positive prevention**: Word-boundary matching prevents substring collisions

---

## Architecture

```
Browser
 ├── Deepgram WebSocket (250ms slices) → real-time diarized transcript
 └── Secondary MediaRecorder (5s cycles) → Backend → Google STT (or-IN)

Backend (Express + TypeScript)
 ├── /transcript          → Translation pipeline → DB
 ├── /audio-chunk         → Google STT → Alignment buffer
 ├── /live-analysis       → GPT-4o-mini → clinical entities
 └── /generate-summary    → GPT-4o-mini → structured summary

Alignment Engine
 └── Timestamp-based merge: picks higher-confidence result per segment
```

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18 + Vite + TypeScript + Tailwind CSS + shadcn/ui |
| Backend | Node.js + Express 5 + TypeScript |
| Database | PostgreSQL + Drizzle ORM |
| Primary ASR | Deepgram Nova-2 (multilingual, diarization) |
| Secondary ASR | Google Cloud Speech-to-Text v1 (or-IN, service account auth) |
| AI Summaries | OpenAI GPT-4o-mini |
| Translation | OpenAI GPT-4o-mini (Indic→English normalization) |
| Package Manager | pnpm workspaces (monorepo) |

---

## Project Structure

```
cliniq/
├── artifacts/
│   ├── api-server/                  # Express backend
│   │   └── src/
│   │       ├── clinical/
│   │       │   ├── secondary-asr.ts      # Google STT client (service account auth)
│   │       │   ├── transcript-aligner.ts # Timestamp-based ASR merge engine
│   │       │   ├── translator.ts         # GPT Indic→English translation pipeline
│   │       │   ├── phonetic-detector.ts  # Romanized Odia/Hindi keyword detection
│   │       │   ├── language-detector.ts  # Script + romanization language detection
│   │       │   ├── preprocessor.ts       # Term normalization + filler removal
│   │       │   ├── terms-dictionary.json # 200+ Odia/Hindi→English medical terms
│   │       │   └── config.json           # ASR and language config flags
│   │       ├── routes/
│   │       │   └── consultations.ts      # All consultation + transcript endpoints
│   │       ├── db/
│   │       │   └── schema.ts             # Drizzle schema
│   │       ├── app.ts
│   │       └── index.ts
│   └── cliniq/                      # React frontend
│       └── src/
│           ├── pages/
│           │   ├── home.tsx
│           │   ├── consultation-new.tsx
│           │   ├── record-consultation.tsx   # Dual MediaRecorder + live transcript
│           │   ├── summary-consultation.tsx  # AI summary display + PDF export
│           │   ├── history.tsx
│           │   ├── patient-timelines.tsx
│           │   └── prescriptions.tsx
│           └── components/
├── lib/
│   ├── api-spec/            # OpenAPI specification
│   ├── api-client-react/    # Generated React Query hooks
│   ├── api-zod/             # Generated Zod validation schemas
│   └── db/                  # Drizzle ORM schema & migrations
├── docker-compose.yml
└── .env.example
```

---

## API Reference

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/healthz` | Health check |
| GET | `/api/consultations` | List all consultations |
| POST | `/api/consultations` | Create new consultation |
| GET | `/api/consultations/stats` | Dashboard statistics |
| GET | `/api/consultations/:id` | Get consultation by ID |
| PATCH | `/api/consultations/:id` | Update consultation |
| DELETE | `/api/consultations/:id` | Delete consultation |
| POST | `/api/consultations/:id/transcript` | Append transcript entry (with alignment) |
| POST | `/api/consultations/:id/audio-chunk` | Submit audio chunk for Google STT |
| POST | `/api/consultations/:id/live-analysis` | Run incremental AI clinical analysis |
| POST | `/api/consultations/:id/generate-summary` | Generate full AI medical summary |
| GET | `/api/consultations/:id/deepgram-token` | Get scoped Deepgram API token |

---

## Getting Started

### Prerequisites

- Node.js 20+
- pnpm 10+
- PostgreSQL 14+

### Setup

```bash
# 1. Clone the repository
git clone https://github.com/your-org/cliniq.git
cd cliniq

# 2. Install dependencies
pnpm install

# 3. Copy and fill environment variables
cp .env.example .env
# Edit .env with your API keys (see Environment Variables section)

# 4. Push the database schema
pnpm --filter @workspace/db run push

# 5. Start the API server (port 8080)
pnpm --filter @workspace/api-server run dev

# 6. Start the frontend (separate terminal)
pnpm --filter @workspace/cliniq run dev
```

### Docker

```bash
docker-compose up
```

---

## Environment Variables

Copy `.env.example` to `.env` and fill in the values.

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | ✅ | PostgreSQL connection string |
| `DEEPGRAM_API_KEY` | ✅ | Deepgram API key — [deepgram.com](https://deepgram.com) |
| `AI_INTEGRATIONS_OPENAI_BASE_URL` | ✅ | OpenAI base URL (auto-set on Replit) |
| `AI_INTEGRATIONS_OPENAI_API_KEY` | ✅ | OpenAI API key — [platform.openai.com](https://platform.openai.com) |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | ✅ | Google Cloud service account JSON (for Odia STT) |
| `SESSION_SECRET` | ✅ | Express session secret (any long random string) |
| `PORT` | optional | Server port (default: 8080) |
| `GOOGLE_CLOUD_API_KEY` | optional | Legacy Google API key (service account preferred) |
| `USE_WHISPER_PIPELINE` | optional | `true` to use Whisper chunk transcription pipeline |
| `VITE_USE_WHISPER_PIPELINE` | optional | `true` to enable Whisper-only streaming mode in frontend |

### Getting API Keys

**Deepgram** — Real-time transcription + diarization
1. Sign up at [deepgram.com](https://deepgram.com)
2. Create an API key in the dashboard

**OpenAI** — Medical summaries and translation
1. Sign up at [platform.openai.com](https://platform.openai.com)
2. Create an API key under API Keys

**Google Cloud** — Odia Speech-to-Text
1. Create a project at [console.cloud.google.com](https://console.cloud.google.com)
2. Enable the **Cloud Speech-to-Text API** in API Library
3. Create a **Service Account** with the "Cloud Speech Client" role
4. Download the JSON key file
5. Paste the entire JSON content as the `GOOGLE_SERVICE_ACCOUNT_JSON` value

---

## Supported Languages

| Language | Deepgram | Google STT | Translation |
|----------|----------|------------|-------------|
| English (Indian) | ✅ | ✅ | — |
| Hindi | ✅ | ✅ | ✅ GPT |
| Odia | — | ✅ or-IN | ✅ GPT |
| Hinglish | ✅ | ✅ | ✅ GPT |
| Hindi-Odia mix | partial | ✅ | ✅ GPT |

---

## Medical Summary Format

```json
{
  "symptoms": ["fever", "body ache", "sore throat"],
  "diagnosis": "Viral upper respiratory tract infection",
  "medicines": [
    { "name": "Paracetamol", "dose": "500mg", "frequency": "TDS", "duration": "5 days" }
  ],
  "testsRecommended": ["CBC", "CRP"],
  "followUpDate": "2026-04-28",
  "followUpNotes": "Return if fever persists beyond 3 days",
  "riskFlags": [],
  "clinicalNotes": "Patient advised rest, warm fluids, steam inhalation"
}
```

---

## License

MIT
