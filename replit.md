# Viral Video Factory

## Overview
The Viral Video Factory is an AI-powered platform designed to create viral short-form videos for platforms like Instagram Reels, YouTube Shorts, and TikTok. It features two main production pipelines:

1.  **"Stories" Factory**: Specializes in viral storytelling, generating scenarios based on historical or hero narratives using Claude AI. It integrates image generation (Kie.ai/Nano Banana Pro or Midjourney v7) and video animation (Kie.ai/Seedance 1.5), with Whisper API for audio timing and FFmpeg for final video assembly, including crossfades, ambient audio mixing, and subtitle overlay.
    - **"Своя идея" mode** (`/new-idea`): User uploads their own title + voiceover text + (optional) audio → project created instantly without Claude. AssemblyAI splits audio into frames. Claude generates image prompts per frame. Image generation (auto/manual). Claude Vision generates animation prompts. Assembly by AssemblyAI timings. Route: `POST /api/projects/create-from-voiceover`. Scenario structure: `{ structure: "custom", ... }`.
2.  **"Soup" Factory**: Focuses on interactive "What will you choose?" format videos. Users select a theme, and Claude AI generates viral hooks, options, image prompts, animation prompts, and voiceover scripts. Kie.ai/Nano Banana Pro or Midjourney generate surrealist conceptual images, which Seedance animates. FFmpeg then assembles the final video with uploaded audio.

3.  **"Стройка" Factory**: Focuses on construction timelapse videos. AI generates 10 viral topics (Claude), user picks one, Claude generates 8 image prompts (SCENE LOCK for exterior × 5, interior × 2, hero × 1) + 7 video transition prompts. Nano Banana or Midjourney generate 8 images; Seedance 1.5 Pro animates 7 transitions (8s each, start+end frame, 2-image input); FFmpeg assembles ~53s final video with xfade crossfades (no audio).

4.  **"Звёзды" Factory**: Hollywood celebrity documentary stories. Perplexity searches for viral Hollywood scandals + Claude formats into 10 topics with `celebrity_slug`. Wikipedia REST API fetches celebrity thumbnail → passed as `image_input` reference to Nano Banana for every scene (face consistency). Same production pipeline as Stories (scenario → images → videos → assemble with audio). DB tables: `zvezdy_projects`, `zvezdy_production_status`. Routes: `/api/zvezdy/*`.
    - **"Своя идея" mode** (`/zvezdy/new-idea`): User uploads title + celebrity name (optional) + voiceover text + (optional) audio → NB-only project created instantly. Route: `POST /api/zvezdy/create-from-voiceover`. Uses dedicated `getZvezdyFramePromptsSystemPrompt()` for photorealistic prompts (no 2D art/graphic novel style).

The project aims to simplify and automate the creation of engaging, high-quality short-form video content with a strong focus on viral patterns and aesthetic consistency.

## User Preferences
- Interface language: Russian
- Dark cinematic theme with purple accents
- Focus on automation: AI does the work, user just clicks buttons
- No fake metrics — use viral_potential rating instead
- Simple language for users, no technical jargon in UI
- Project Detail page: step-by-step buttons + progress + galleries + downloads

## System Architecture

**Core Technologies:**
-   **Frontend**: React, Vite, Tailwind CSS, shadcn/ui, wouter for routing.
-   **Backend**: Express.js, Node.js.
-   **Database**: PostgreSQL with Drizzle ORM.
-   **AI**: Anthropic Claude (for scenario generation, prompt generation, topic generation), OpenAI Whisper API (for word-level timing extraction), Perplexity API (for topic research), ChatGPT (GPT-4o) as an alternative for topic generation.
-   **Media Generation**: Kie.ai unified API (Nano Banana for images, Seedance 1.5 for video animation).
-   **Video Processing**: FFmpeg for assembly, trimming, crossfades, concatenation, audio overlay, and subtitle burning.

**Key Features and Design Patterns:**
-   **Modular Project Structure**: Organized into `client/` and `server/` with clear separation of concerns (e.g., `server/routes.ts` for API, `server/kieai.ts` for Kie.ai integration, `server/storage.ts` for DB operations).
-   **Step-by-Step Workflow**: A guided, multi-stage production process (draft → scenario_ready → timings_ready → images_generating → images_ready → videos_generating → videos_ready → assembling → completed → subtitles_adding → subtitles_ready).
-   **AI-Driven Content Generation**:
    -   Claude AI generates complete video scenarios based on viral formulas and user input.
    -   Claude AI generates frame-specific image and animation prompts from audio transcriptions.
    -   AI-powered topic generation with 9 categories × 30 topics per batch, anti-repetition fingerprinting, mandatory fact-checking requirement ("только реальные документальные факты").
    -   **Topic categories** (30 per batch): `russia_dark`×4, `russia_hero`×4, `sacred`×4, `dark_system`×3, `dark_everyday`×3, `conspiracy`×3, `world_hero`×3, `wonder`×3, `absurd`×3. Russia/USSR always 8+ topics (was random 1-in-4 slot).
    -   Claude Vision analyzes generated images for refined animation prompts and style analysis for NB presets.
-   **Flexible Image Generation**: Supports both Kie.ai Nano Banana (fast) and Midjourney v7 (high quality) with options for speed and style references (sref codes). Midjourney generates 4 variants per image, allowing user selection.
-   **Two-Image System (Суп)**: Each Суп option now has `image_prompt_1` (before state) and `image_prompt_2` (after state). Seedance animates the transition between both frames (e.g. closed capsule→cooked bowl, closed door→city). Options stored with `image_url_1`, `image_url_2`.
-   **Whisper Timing Analysis (Суп)**: After uploading MP3, user can run Whisper word-level analysis to determine exact timestamp for each option name in the voiceover. Timings stored in `audio_timings` JSONB column. Assembly uses timing data to set correct per-segment video duration (gap between consecutive option starts).
-   **SSML Voiceover Script**: `generateSoupVoiceoverScript` returns `{ text, ssml, timings }` — SSML includes `<break>` tags sized to match each option's duration for proper ElevenLabs pacing.
-   **Automated Video Animation**: Utilizes Kie.ai Seedance 1.5 for animating images into 4-second, 1080p, 9:16 aspect ratio video clips. For Суп: passes 2 images for start→end frame transition. For Stories: single image with camera motion.
-   **Advanced Video Assembly**: FFmpeg handles precise video trimming to match audio timings, applies 0.3s crossfade transitions, concatenates clips, overlays audio (ambient + voiceover), and burns subtitles.
-   **Dynamic Styling**: Sref presets for Midjourney and NB Style presets allow for consistent visual aesthetics across projects, with AI assistance for auto-selection based on project topic.
-   **Real-time Feedback**: Polling-based progress updates for each generation step, with visual galleries for previewing generated images and videos.
-   **Bulk Error Recovery**: "Перегенерировать все с ошибками" button in video galleries (both Истории and Звёзды) — one-click sequential regeneration of all failed clips without touching successful ones.
-   **UI/UX**: Dark mode by default with purple accents, sidebar navigation, card-based layouts, and a 3-step new project flow.

## External Dependencies

-   **Anthropic Claude API**: For AI-driven scenario generation, frame prompt generation, and topic generation.
-   **OpenAI Whisper API**: For highly accurate word-level timing extraction from uploaded audio.
-   **Perplexity API**: For conducting parallel web searches to identify trending and viral topics.
-   **Kie.ai Unified API**:
    -   **Nano Banana**: For text-to-image generation (`nano-banana-2` model, 9:16, 1K resolution).
    -   **Grok Imagine**: For video animation from images (`grok-imagine/image-to-video` model, 6s, 720p, 20 tokens vs Seedance's 60 tokens).
-   **useapi.net Midjourney v3 API**: For high-quality image generation. Flow: POST `/v3/midjourney/jobs/imagine` → poll `/v3/midjourney/jobs/{jobId}` → button U1-U4 → poll upscale jobs → 4 URLs. Auth: `USEAPI_API_KEY`. No channel ID needed (v3 auto-discovers). Account managed at `https://api.useapi.net/v3/midjourney/accounts`.
-   **ElevenLabs Sound Effects API**: For AI-generated sound effects per frame (sizzling oil, water, crowd noise, etc.). Module: `server/elevenlabs-sfx.ts`. Route: `POST /api/projects/:id/generate-sfx`. DB fields: `sfx_video`, `sfx_data`. Volume adjustable (5-30%, default 12%). Claude Haiku picks SFX descriptions, ElevenLabs generates audio, FFmpeg mixes with `amix` filter using `adelay` per frame timing.
-   **FFmpeg**: Open-source multimedia framework used for all video assembly, trimming, concatenation, audio overlay, SFX mixing, and subtitle burning tasks.
-   **PostgreSQL**: Relational database for persistent storage of project data, production status, sref presets, and NB style presets.