# Viral Video Factory

## Overview
AI-powered pipeline for creating viral video scripts for Instagram Reels / YouTube Shorts / TikTok. Users enter a topic and AI generates a complete scenario with 22-25 scenes, each including image prompts, animation prompts, voiceover text, and SSML markup.

## Tech Stack
- **Frontend**: React + Vite + Tailwind CSS + shadcn/ui + wouter routing
- **Backend**: Express.js + Node.js
- **Database**: PostgreSQL with Drizzle ORM
- **AI**: Anthropic Claude (via Replit AI Integrations) for scenario generation

## Project Structure
- `client/src/pages/` — Dashboard, NewProject, ProjectDetail pages
- `client/src/components/` — AppSidebar, ThemeToggle, UI components
- `server/routes.ts` — API endpoints
- `server/storage.ts` — Database CRUD operations
- `server/claude-prompt.ts` — Claude system prompt for scenario generation
- `server/seed.ts` — Seed data
- `server/db.ts` — Database connection
- `shared/schema.ts` — Drizzle schema + Zod validation types

## API Routes
- `GET /api/projects` — List all projects
- `GET /api/projects/:id` — Get single project
- `POST /api/projects/generate` — Generate scenario via Claude AI
- `DELETE /api/projects/:id` — Delete project

## Database Schema
- `projects` table: id, topic, status, scenario (JSONB), images, videos, audio, totalScenes, totalDuration, timestamps

## Key Features
- Dark/light theme toggle
- Scenario generation with Claude AI (two structures: SHOCK facts or HERO story)
- Scene-by-scene editor with tabs for Scenes, Image Prompts, Animation, Voice/SSML
- Copy-to-clipboard for all prompts
- Collapsible scene cards with color-coded sections
- Pipeline status tracking
- Example topics for quick start

## Running
```bash
npm run dev
```

## Design
- Purple primary accent (262 hue)
- Dark mode by default
- Sidebar navigation
- Card-based layout
