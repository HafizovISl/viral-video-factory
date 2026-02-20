# Viral Video Factory

## Overview
AI-powered pipeline for creating viral video scripts for Instagram Reels / YouTube Shorts / TikTok. Uses Claude AI to generate complete scenarios based on viral formulas (SHOCK FACTS or HERO STORY), breaking them into 30 scenes with detailed prompts for image generation (Kie.ai/Nano Banana Pro), animation (Kie.ai/Kling 2.6 or Seedance 1.5 — user selectable), and voiceover (Kie.ai/ElevenLabs). Target video duration: 70-90 seconds. Interface fully in Russian.

## Tech Stack
- **Frontend**: React + Vite + Tailwind CSS + shadcn/ui + wouter routing
- **Backend**: Express.js + Node.js
- **Database**: PostgreSQL with Drizzle ORM
- **AI**: Anthropic Claude (via CLAUDE_API_KEY secret) for scenario and topic generation
- **Media Generation**: Kie.ai unified API (via KIEAI_API_KEY secret) for images, video, and voice

## Project Structure
- `client/src/pages/` — Dashboard, NewProject (3-step flow), ProjectDetail (step-by-step production UI), Settings
- `client/src/components/` — AppSidebar, ThemeToggle, TopicSelector, UI components
- `server/routes.ts` — API endpoints (step-by-step generation routes)
- `server/kieai.ts` — Kie.ai API service: unified createTask/pollTask for Nano Banana, Kling 2.6, Seedance 1.5, ElevenLabs
- `server/storage.ts` — Database CRUD operations (projects + production status)
- `server/claude-prompt.ts` — Claude system prompt (megaprompt v2) for scenario generation
- `server/seed.ts` — Seed data
- `server/db.ts` — Database connection
- `shared/schema.ts` — Drizzle schema + Zod validation types

## API Routes
- `GET /api/projects` — List all projects
- `GET /api/projects/:id` — Get single project
- `POST /api/projects/generate` — Generate scenario via Claude AI
- `POST /api/topics/generate` — Generate 10 rich viral topics
- `POST /api/generate-images` — Start async image generation (Kie.ai Nano Banana)
- `POST /api/generate-videos` — Start async video animation (Kie.ai Seedance)
- `GET /api/production-status/:id` — Get generation progress for a project
- `GET /api/settings/status` — Check API key configuration + credits
- `DELETE /api/projects/:id` — Delete project

## Kie.ai API Integration (server/kieai.ts)
All 3 services use the same unified Kie.ai Market API:
- **Endpoint**: `POST https://api.kie.ai/api/v1/jobs/createTask`
- **Polling**: `GET https://api.kie.ai/api/v1/jobs/recordInfo?taskId={id}`
- **Task states**: waiting → queuing → generating → success/fail
- **Result format**: `resultJson: { resultUrls: ["url1", "url2"] }`
- **Models used**:
  - Images: `nano-banana-pro` (text-to-image, 9:16 aspect ratio)
  - Videos (user selectable):
    - `kling-2.6/image-to-video` — Kling 2.6 (image_urls, duration number, mode std)
    - `bytedance/seedance-1.5-pro` — Seedance 1.5 (input_urls, duration string, aspect_ratio, resolution)
  - Voice: `elevenlabs/text-to-speech-turbo-2-5`
- **Video model selection**: User picks Kling 2.6 or Seedance 1.5 before generating videos (UI toggle on project detail page)
- **Concurrency**: Images up to 3 parallel, Videos up to 2 parallel, 30s delay between task submissions

## Database Schema
- `projects` table: id, topic, status, scenario (JSONB), images, videos, audio, totalScenes, totalDuration, timestamps
- `production_status` table: id, projectId, status, progress, currentStep, imagesGenerated, imagesDone, videosGenerated, videosDone, voiceDone, estimatedTime, error, timestamps

## Project Statuses (Step-by-Step Workflow)
- `draft` — Initial state
- `scenario_ready` — Scenario generated, button: "Сгенерировать изображения"
- `images_generating` — Image generation in progress (async)
- `images_ready` — Images done, button: "Сгенерировать видео"
- `videos_generating` — Video animation in progress (async)
- `videos_ready` — All done, download buttons
- `error` — Error occurred, retry buttons

## Key Features
- Dark/light theme toggle
- **3-step new project flow**: Topic selection (AI or manual) → Settings → Generation with progress
- AI topic generation with rich metadata (key_facts, viral_potential, structure_type, atmosphere)
- Scenario generation with Claude AI (two structures: SHOCK facts or HERO story, always 30 frames)
- **Step-by-step production**: scenario → images → videos → download
- **Real Kie.ai API**: Async task creation + polling with concurrent execution
- **Real-time progress**: Polling-based progress updates during each step
- **Image/Video galleries**: Collapsible galleries to preview generated content
- **Download section**: Download links for images, videos, and JSON scenario
- Collapsible scenario details (voiceover text per scene)
- Settings page showing API key status + credit balance

## Step-by-Step Production Flow
1. User opens `/project/[id]` with scenario_ready status
2. Clicks "Сгенерировать изображения" → backend sends tasks to Kie.ai Nano Banana
3. Progress shown: "Генерация изображений (5/30)..." with progress bar
4. Images done → gallery collapsible + video model selector (Kling 2.6 / Seedance 1.5) + "Сгенерировать видео" button
5. User selects video model → clicks generate → backend sends tasks to Kie.ai (Kling 2.6 or Seedance 1.5)
6. Progress shown: "Анимация видео — Kling 2.6 (3/30)..." with progress bar
7. Videos done → "Всё готово!" + galleries + download cards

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
