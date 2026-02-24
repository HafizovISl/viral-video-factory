# Viral Video Factory

## Overview
AI-powered pipeline for creating viral video scripts for Instagram Reels / YouTube Shorts / TikTok. Uses Claude AI to generate complete scenarios based on viral formulas (SHOCK FACTS or HERO STORY), breaking them into 30 scenes with detailed prompts for image generation (Kie.ai/Nano Banana Pro), animation (Kie.ai/Seedance 1.5 only, 4s per frame at 720p), Whisper API for automatic timing extraction from audio, and FFmpeg for final video assembly. Target video duration: 70-90 seconds. Interface fully in Russian.

## Tech Stack
- **Frontend**: React + Vite + Tailwind CSS + shadcn/ui + wouter routing
- **Backend**: Express.js + Node.js
- **Database**: PostgreSQL with Drizzle ORM
- **AI**: Anthropic Claude (via CLAUDE_API_KEY secret) for scenario and topic generation
- **Media Generation**: Kie.ai unified API (via KIEAI_API_KEY secret) for images and video
- **Audio Processing**: OpenAI Whisper API (via OPENAI_API_KEY secret) for timing extraction
- **Video Assembly**: FFmpeg (fluent-ffmpeg) for trimming, concatenation, and audio overlay

## Project Structure
- `client/src/pages/` — Dashboard, NewProject (3-step flow), ProjectDetail (step-by-step production UI), Settings
- `client/src/components/` — AppSidebar, ThemeToggle, TopicSelector, UI components
- `server/routes.ts` — API endpoints (step-by-step generation routes + Whisper + FFmpeg assembly)
- `server/kieai.ts` — Kie.ai API service: unified createTask/pollTask for Nano Banana, Seedance 1.5
- `server/storage.ts` — Database CRUD operations (projects + production status)
- `server/claude-prompt.ts` — Claude system prompt (megaprompt v2 + viral patterns) for scenario generation
- `server/seed.ts` — Seed data
- `server/db.ts` — Database connection
- `shared/schema.ts` — Drizzle schema + Zod validation types

## API Routes
- `GET /api/projects` — List all projects
- `GET /api/projects/:id` — Get single project
- `POST /api/projects/generate` — Generate scenario via Claude AI
- `POST /api/topics/generate` — Generate 10 rich viral topics
- `POST /api/upload-audio` — Upload MP3 file for a project (multipart form)
- `POST /api/process-whisper` — Process uploaded audio through Whisper API, extract timings
- `POST /api/generate-images` — Start async image generation (Kie.ai Nano Banana)
- `POST /api/generate-videos` — Start async video animation (Kie.ai Seedance 1.5)
- `POST /api/assemble-video` — Upload MP3 + FFmpeg assembly (trim, concat, audio overlay)
- `GET /api/production-status/:id` — Get generation progress for a project
- `GET /api/download/:projectId/final` — Download final assembled video
- `GET /api/download/:projectId/timings` — Download timings as CSV
- `GET /api/settings/status` — Check API key configuration + credits
- `DELETE /api/projects/:id` — Delete project

## Kie.ai API Integration (server/kieai.ts)
All services use the same unified Kie.ai Market API:
- **Endpoint**: `POST https://api.kie.ai/api/v1/jobs/createTask`
- **Polling**: `GET https://api.kie.ai/api/v1/jobs/recordInfo?taskId={id}`
- **Task states**: waiting → queuing → generating → success/fail
- **Result format**: `resultJson: { resultUrls: ["url1", "url2"] }`
- **Models used**:
  - Images: `nano-banana-pro` (text-to-image, 9:16 aspect ratio)
  - Videos: `bytedance/seedance-1.5-pro` (input_urls, 4s duration, 720p, 9:16)
- **Concurrency**: Images up to 3 parallel, Videos up to 2 parallel, 30s delay between task submissions

## Database Schema
- `projects` table: id, topic, status, scenario (JSONB), timings (JSONB), images, videos, audio, finalVideo, totalScenes, totalDuration, timestamps
- `production_status` table: id, projectId, status, progress, currentStep, imagesGenerated, imagesDone, videosGenerated, videosDone, voiceDone, estimatedTime, error, timestamps

## Project Statuses (Step-by-Step Workflow)
- `draft` — Initial state
- `scenario_ready` — Scenario generated, next: upload MP3 for Whisper
- `timings_ready` — Whisper timings extracted, next: generate images
- `images_generating` — Image generation in progress (async)
- `images_ready` — Images done, next: generate videos
- `videos_generating` — Video animation in progress (async)
- `videos_ready` — Videos done, next: FFmpeg assembly
- `assembling` — FFmpeg trimming + concatenation + audio overlay in progress
- `completed` — Final video assembled, download available
- `error` — Error occurred, retry buttons

## Key Features
- Dark/light theme toggle
- **3-step new project flow**: Topic selection (AI or manual) → Settings → Generation with progress
- AI topic generation with rich metadata (key_facts, viral_potential, structure_type, atmosphere)
- Scenario generation with Claude AI (two structures: SHOCK facts or HERO story, always 30 frames)
- **Viral patterns**: Claude prompt includes patterns from 5 successful videos (792k-380k views): hook-questions, poetic statements, short sentences, specific numbers, emotional imagery, plot-twists
- **Whisper integration**: Upload MP3, extract word-level timings, auto-group into frames
- **Step-by-step production**: scenario → timings → images → videos → assembly → completed
- **Seedance 1.5 only**: 4-second videos at 720p, 9:16 aspect ratio
- **FFmpeg assembly**: Download videos, trim to exact timings, concatenate, overlay audio, produce final MP4
- **Real-time progress**: Polling-based progress updates during each step
- **Image/Video galleries**: Collapsible galleries to preview generated content
- **Download section**: Final video + links for images, videos, and JSON scenario
- Collapsible scenario details (voiceover text per scene)
- Settings page showing API key status + credit balance

## Step-by-Step Production Flow
1. User creates project → Claude generates scenario with 30 scenes
2. User uploads MP3 (voiced in ElevenLabs) → Whisper extracts word-level timings
3. System groups sentences into 20-30 frames based on audio duration
4. User clicks "Сгенерировать изображения" → Kie.ai Nano Banana generates 9:16 images
5. Progress shown with progress bar, images appear in gallery
6. User clicks "Сгенерировать видео" → Kie.ai Seedance 1.5 animates each image (4s)
7. Progress shown with progress bar, videos appear in gallery
8. User uploads MP3 again → FFmpeg trims each video to frame duration, concatenates, overlays audio
9. Final video ready for download

## User Preferences
- Interface language: Russian
- Dark cinematic theme with purple accents
- Focus on automation: AI does the work, user just clicks buttons
- No fake metrics — use viral_potential rating instead
- Simple language for users, no technical jargon in UI
- Project Detail page: step-by-step buttons + progress + galleries + downloads

## Running
```bash
npm run dev
```

## Design
- Purple primary accent (262 hue)
- Dark mode by default
- Sidebar navigation
- Card-based layout
