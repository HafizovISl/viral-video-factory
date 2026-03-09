# Viral Video Factory

## Overview
AI-powered platform for creating viral short-form videos (Instagram Reels / YouTube Shorts / TikTok). Two independent factories:

### Фабрика "Истории" — Viral storytelling (historical/hero stories)
Uses Claude AI to generate complete scenarios based on viral formulas (SHOCK FACTS or HERO STORY), with frame prompts generated from actual audio transcription text. Image generation supports two generators: **Kie.ai/Nano Banana Pro** (fast, cheap) and **Midjourney v7** (high quality, with sref style codes). Animation via Kie.ai/Seedance 1.5 only (4s per frame at 720p, with ambient audio), Whisper API for word-level timing extraction, FFmpeg for final video assembly with crossfade transitions, ambient audio mixing (20% video + 100% voiceover), and subtitle overlay. Video duration matches audio length exactly.

### Фабрика "Суп" — "Что ты выберешь?" format
Interactive choice videos (30–70 sec). User picks a theme → Claude generates viral hook + 5–10 options with image prompts + voiceover script → Kie.ai NB/MJ generates hyperrealistic images → Seedance animates each → FFmpeg assembles with uploaded audio. Format: Hook (3s) → Options (4–7s each) → CTA. No Whisper step — fixed option durations.

## Tech Stack
- **Frontend**: React + Vite + Tailwind CSS + shadcn/ui + wouter routing
- **Backend**: Express.js + Node.js
- **Database**: PostgreSQL with Drizzle ORM
- **AI**: Anthropic Claude (via CLAUDE_API_KEY secret) for scenario generation + frame-specific prompt generation + topic generation (claude-sonnet-4-6)
- **Topic Research**: Perplexity API (via PERPLEXITY_API_KEY) — 3 parallel web searches before topic generation to find what's trending/viral right now
- **Dual AI for Topics**: Topic generation supports two providers — Claude (Haiku/Sonnet) and ChatGPT (GPT-4o) — selected via two buttons in the UI. Both use the same viral megaprompt.
- **Media Generation**: Kie.ai unified API (via KIEAI_API_KEY secret) for images and video
- **Audio Processing**: OpenAI Whisper API (via OPENAI_API_KEY secret) for word-level timing extraction + Claude AI for smart semantic grouping into frames
- **Video Assembly**: FFmpeg (fluent-ffmpeg) for trimming, crossfade transitions, concatenation, audio overlay, and subtitle burning

## Project Structure
- `client/src/pages/` — Dashboard, NewProject (3-step flow), ProjectDetail (step-by-step production UI), Settings
- `client/src/components/` — AppSidebar, ThemeToggle, TopicSelector, UI components
- `server/routes.ts` — API endpoints (step-by-step generation routes + Whisper + FFmpeg assembly + subtitles)
- `server/kieai.ts` — Kie.ai API service: unified createTask/pollTask for Nano Banana, Seedance 1.5
- `server/storage.ts` — Database CRUD operations (projects + production status)
- `server/claude-prompt.ts` — Claude system prompt (megaprompt v2 + viral patterns) for scenario generation
- `server/frame-prompts.ts` — Claude prompt template for generating frame-specific image/animation prompts based on timing text
- `server/seed.ts` — Seed data
- `server/db.ts` — Database connection
- `shared/schema.ts` — Drizzle schema + Zod validation types

## API Routes
- `GET /api/projects` — List all projects
- `GET /api/projects/:id` — Get single project
- `POST /api/projects/generate` — Generate scenario via Claude AI
- `POST /api/topics/generate` — Generate 10 rich viral topics
- `POST /api/upload-audio` — Upload MP3 file for a project (multipart form)
- `POST /api/process-whisper` — Process uploaded audio through Whisper API, extract word-level timings grouped by sentences
- `POST /api/generate-frame-prompts` — Generate image/animation prompts per frame via Claude based on timing text
- `POST /api/generate-animation-prompts-from-images` — Claude Vision analyzes each generated image and rewrites animation prompts based on actual visual content (detects lamps, open mouths, hands near objects, crowds)
- `PATCH /api/projects/:id/generator-settings` — Update image generator settings (imageGenerator, mjSpeed, selectedSrefCode)
- `POST /api/generate-images` — Start async image generation (Nano Banana or Midjourney based on project settings)
- `POST /api/regenerate-image` — Regenerate single image by frameIndex; for MJ saves all 4 variants
- `POST /api/select-mj-variant` — Switch active image for a frame to one of its 4 MJ variants
- `GET /api/sref-presets` — List all sref (Midjourney style reference) presets
- `POST /api/sref-presets` — Create new sref preset
- `PATCH /api/sref-presets/:id` — Update sref preset
- `DELETE /api/sref-presets/:id` — Delete sref preset
- `POST /api/sref-auto-select` — Claude auto-selects best sref preset for project topic
- `POST /api/sref-presets/:id/generate-preview` — Generate preview image via Midjourney for sref code
- `GET /api/nb-style-presets` — List all NB Style presets
- `POST /api/nb-style-presets/analyze-image` — Upload moodboard image, Claude Vision analyzes style (palette, atmosphere, tags), saves to DB
- `PATCH /api/nb-style-presets/:id` — Update NB style preset
- `DELETE /api/nb-style-presets/:id` — Delete NB style preset (+ file cleanup)
- `POST /api/nb-style-presets` — Create empty style collection (name + stats)
- `GET /api/nb-style-presets/:id/images` — Get all images in a collection
- `POST /api/nb-style-presets/:id/images` — Upload image to existing collection
- `DELETE /api/nb-style-images/:id` — Remove image from collection
- `POST /api/nb-style-presets/:id/analyze-collection` — Claude Vision analyzes ALL images in collection together
- `POST /api/nb-style-auto-select` — Claude reads project topic + all NB style descriptions and selects the best one
- `POST /api/generate-videos` — Start async video animation (Kie.ai Seedance 1.5)
- `POST /api/assemble-video` — Upload MP3 + FFmpeg assembly (trim, crossfade, concat, audio overlay)
- `POST /api/add-subtitles` — Add subtitles to final video with selected style (10 styles available)
- `GET /api/subtitle-styles` — List available subtitle styles
- `GET /api/production-status/:id` — Get generation progress for a project
- `GET /api/download/:projectId/final` — Download final assembled video
- `GET /api/download/:projectId/subtitled` — Download video with subtitles
- `GET /api/download/:projectId/timings` — Download timings as CSV
- `GET /api/settings/status` — Check API key configuration + credits
- `DELETE /api/projects/:id` — Delete project

## Kie.ai API Integration (server/kieai.ts)
- **Nano Banana API**: `POST https://api.kie.ai/api/v1/jobs/createTask`, poll `GET /jobs/recordInfo?taskId={id}`
- **Midjourney API**: `POST https://api.kie.ai/api/v1/mj/generate`, poll `GET /mj/record-info?taskId={id}`
- **Models used**:
  - Images (NB): `nano-banana-2` (text-to-image, 9:16, 1K resolution)
  - Images (MJ): `taskType: mj_txt2img`, version 7, speed: relaxed/fast/turbo, sref via `--sref` in prompt
  - Videos: `bytedance/seedance-1.5-pro` (input_urls, 4s duration, 1080p, 9:16)
- **MJ returns 4 images** — all 4 persisted to GCS as variants; user can pick from 2×2 grid in gallery
- **Concurrency**: NB images=3 parallel (30s delay), MJ images=1 serial (15s delay), Videos=2 parallel

## Database Schema
- `projects` table: id, topic, status, scenario (JSONB), timings (JSONB), images, videos, audio, finalVideo, subtitledVideo, totalScenes, totalDuration, **imageGenerator** (nano_banana|midjourney), **mjSpeed** (relaxed|fast|turbo), **selectedSrefCode**, **selectedNbStyleId** (FK→nb_style_presets), **mjVariants** (JSONB: `{ [frameIndex]: string[] }` — all 4 MJ variant URLs per frame), timestamps
- `production_status` table: id, projectId, status, progress, currentStep, imagesGenerated, imagesDone, videosGenerated, videosDone, voiceDone, estimatedTime, error, timestamps
- `sref_presets` table: id, code, description, tags[], previewUrl, createdAt
- `nb_style_presets` table: id, name, description, tags[], imageUrl (primary ref), colorPalette, atmosphere, **viewsCount**, **likesCount**, **sourceUrl**, createdAt
- `nb_style_images` table: id, presetId (FK→nb_style_presets), imageUrl, order, createdAt — multiple images per style collection

## Topic Generation (Anti-Repetition System)
- **9 categories**: shock, hero, mystery, absurd, triumph, **dark_power** (replaced russia/USSR — now all global history), ancient, sacred, wonder
- **hook field**: Required "first 3 seconds" phrasing — conflict/paradox, no name/year opener, ends on open tension
- **moral field**: Required "last phrase" — universal aphorism people share/save
- **fingerprint field**: Each Claude-generated topic has a "region, period, core_event" string (~15 words) — saved to `topic_history` DB and sent back as exclusion context on next generation (semantic dedup)
- **Region rotation**: 8 regions rotate per batch (Asia, Middle East, Americas, etc.) — forces different events each call
- **Category emphasis rotation**: 5 accent combinations — biases which categories get the most creative attention
- **Server-side history**: All shown topics auto-saved to `topic_history` DB; exclusion happens server-side using fingerprints (no localStorage limit, no 200-item cap). `DELETE /api/topic-history` clears history.

## Project Statuses (Step-by-Step Workflow)
- `draft` — Initial state
- `scenario_ready` — Scenario generated, next: upload MP3 for Whisper
- `timings_ready` — Whisper timings extracted, next: generate frame prompts (STRONGLY RECOMMENDED) → generate images
- `images_generating` — Image generation in progress (async)
- `images_ready` — Images done, next: generate videos
- `videos_generating` — Video animation in progress (async)
- `videos_ready` — Videos done, next: FFmpeg assembly
- `assembling` — FFmpeg trimming + crossfade + concatenation + audio overlay in progress
- `completed` — Final video assembled, next: add subtitles (optional)
- `subtitles_adding` — Subtitle overlay in progress
- `subtitles_ready` — Subtitled video ready for download
- `error` — Error occurred, retry buttons

## Key Features
- Dark/light theme toggle
- **3-step new project flow**: Topic selection (AI or manual) → Settings → Generation with progress
- AI topic generation with rich metadata (key_facts, viral_potential, structure_type, atmosphere)
- Scenario generation with Claude AI (two structures: SHOCK facts or HERO story)
- **Frame-specific prompts**: After Whisper extracts timings, Claude generates image/animation prompts matching each frame's actual audio text
- **Strict vertical format**: All image prompts enforce 9:16 VERTICAL portrait orientation
- **Safe animation**: No walking/running/flying in animation prompts — only camera movement + atmospheric effects
- **Viral patterns**: Claude prompt v3 — 18 top-video mega-analysis (15M+ total views): 12 viral rules, 8 hook formulas, 6 theme-based visual palettes, "name in finale" technique, staccato rhythm, priority topic categories
- **Whisper integration**: Word-level timestamps, sentence-based grouping into frames
- **Step-by-step production**: scenario → timings → (frame prompts) → images → videos → assembly → subtitles → done
- **Crossfade transitions**: 0.3s fade-in/fade-out between clips for smooth transitions
- **Seedance 1.5 only**: 4-second videos at 1080p, 9:16 aspect ratio
- **FFmpeg assembly**: Download videos, adapt each to exact timing (trim if ≤4s, slow-motion if >4s), crossfade, concatenate with gap-fill, overlay audio, produce final MP4
- **Smart timing sync**: Each video segment covers from its frame start to next frame start (no gaps), minimum 2.0s, slow-motion fills frames >4s
- **Audio mixing**: Ambient audio from Seedance clips preserved (150% volume) + voiceover (100%)
- **Image regeneration**: Per-frame regenerate button with parallel support, overrides persist in DB
- **Subtitles**: 10 subtitle styles (classic, bold yellow, box black, box red, neon cyan, etc.), burned via FFmpeg
- **Real-time progress**: Polling-based progress updates during each step
- **Image/Video galleries**: Collapsible galleries to preview generated content
- **Download section**: Final video, subtitled video, links for images, videos, and JSON scenario
- Collapsible scenario details (voiceover text per scene)
- Settings page showing API key status + credit balance

## Step-by-Step Production Flow
1. User creates project → Claude generates scenario with scenes
2. User uploads MP3 (voiced in ElevenLabs) → Whisper extracts word-level timings
3. System groups words into sentences, then into frames (~3s each) based on audio duration
4. (Optional) User clicks "Создать промпты по озвучке" → Claude generates image/animation prompts matching each frame's text
5. User clicks "Сгенерировать изображения" → Kie.ai Nano Banana generates strict 9:16 vertical images
6. Progress shown with progress bar, images appear in gallery
7. User clicks "Сгенерировать видео" → Kie.ai Seedance 1.5 animates each image (4s, safe motion only)
8. Progress shown with progress bar, videos appear in gallery
9. User uploads MP3 → FFmpeg trims each video to frame duration, adds crossfade, concatenates, overlays audio
10. Final video ready → User selects subtitle style → System burns subtitles with FFmpeg
11. Subtitled video ready for download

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
