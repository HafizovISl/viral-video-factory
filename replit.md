# Viral Video Factory

## Overview
AI-powered pipeline for creating viral video scripts for Instagram Reels / YouTube Shorts / TikTok. Uses Claude AI to generate complete scenarios based on viral formulas (SHOCK FACTS or HERO STORY), breaking them into 22-25 scenes with detailed prompts for image generation (Kie.ai/Nano Banana), animation (Seaart/Seedance), and voiceover with SSML markup (ElevenLabs). Target video duration: 70-85 seconds. Interface fully in Russian.

## Tech Stack
- **Frontend**: React + Vite + Tailwind CSS + shadcn/ui + wouter routing
- **Backend**: Express.js + Node.js
- **Database**: PostgreSQL with Drizzle ORM
- **AI**: Anthropic Claude (via CLAUDE_API_KEY secret) for scenario and topic generation

## Project Structure
- `client/src/pages/` — Dashboard, NewProject (3-step flow), ProjectDetail, Settings
- `client/src/components/` — AppSidebar, ThemeToggle, TopicSelector, UI components
- `server/routes.ts` — API endpoints
- `server/storage.ts` — Database CRUD operations
- `server/claude-prompt.ts` — Claude system prompt (megaprompt v2) for scenario generation
- `server/seed.ts` — Seed data
- `server/db.ts` — Database connection
- `shared/schema.ts` — Drizzle schema + Zod validation types

## API Routes
- `GET /api/projects` — List all projects
- `GET /api/projects/:id` — Get single project
- `POST /api/projects/generate` — Generate scenario via Claude AI
- `POST /api/topics/generate` — Generate 10 rich viral topics with key_facts, viral_potential, structure_type
- `GET /api/settings/status` — Check API key configuration status
- `DELETE /api/projects/:id` — Delete project

## Database Schema
- `projects` table: id, topic, status, scenario (JSONB), images, videos, audio, totalScenes, totalDuration, timestamps

## Key Features
- Dark/light theme toggle
- **3-step new project flow**: Topic selection (AI or manual) → Settings → Generation with progress
- AI topic generation with rich metadata (key_facts, viral_potential, structure_type, atmosphere)
- Scenario generation with Claude AI (two structures: SHOCK facts or HERO story)
- Scene-by-scene editor with tabs for Scenes, Image Prompts, Animation, Voice/SSML
- Copy-to-clipboard for all prompts
- Settings page showing API key status
- Pipeline status tracking

## New Project Flow (v3)
1. **Topic Step**: Big "Generate 10 topics" button OR manual input link
2. **Settings Step**: Duration slider (60-90s) + "What you'll get" checklist
3. **Generating Step**: Progress bar with shimmer animation + status checklist

## User Preferences
- Interface language: Russian
- Dark cinematic theme with purple accents
- Focus on automation: AI does the work, user just selects
- No fake metrics (no "5M views") — use viral_potential rating instead
- Simple language for users, no technical jargon in UI

## Running
```bash
npm run dev
```

## Design
- Purple primary accent (262 hue)
- Dark mode by default
- Sidebar navigation
- Card-based layout
