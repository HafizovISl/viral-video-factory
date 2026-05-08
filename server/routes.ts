import express from "express";
import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_MASTER_SYSTEM_PROMPT } from "./claude-prompt";
import { getFramePromptsSystemPrompt, getZvezdyFramePromptsSystemPrompt } from "./frame-prompts";
import { scenarioSchema } from "@shared/schema";
import { z } from "zod";
import {
  generateImage,
  generateImageMidjourney,
  generateImageMidjourneyAll,
  generateImageGptImage2,
  generateVideo,
  createVideoTask,
  createSeedanceVideoTask,
  pollVideoTask,
  generateVoiceover,
  checkCredits,
  runConcurrent,
  checkNbTaskStatus,
  checkMjTaskStatus,
} from "./kieai";
import { insertSrefPresetSchema, insertNbStylePresetSchema } from "@shared/schema";
import { generateSoupIdeas, generateSoupVoiceoverScript, SOUP_THEMES } from "./soup-claude-prompt";
import { generateStroykaTopics, generateStroykaPrompts } from "./stroyka-claude-prompt";
import multer from "multer";
import OpenAI from "openai";
import fs from "fs";
import path from "path";
import ffmpeg from "fluent-ffmpeg";
import { uploadVideoToStorage, getSignedDownloadUrl, videoExistsInStorage } from "./video-storage";
import { uploadNbStyleImage, deleteNbStyleImage, streamNbStyleImage, downloadNbStyleImageAsBuffer, downloadNbStyleImageAsDataUrl, getNbStylePublicGcsUrl, tryMakeNbStylePublic, uploadProjectImage, streamProjectImage, uploadProjectVideo, streamProjectVideo, getProjectImagePublicGcsUrl, ensureProjectImagePublic, uploadProjectAudio, downloadProjectAudio, streamProjectAudio } from "./nb-image-storage";
import os from "os";
import { generateSoundEffect, generateAllSfx, buildSfxMixCommand, type SfxFrameDescription } from "./elevenlabs-sfx";
import { execFile } from "child_process";

const cancelledProjects = new Set<number>();
const runningStroykaAssembles = new Map<number, any>(); // projectId → fluent-ffmpeg command

// In-memory job store for async topic generation (avoids proxy timeout)
interface TopicJob {
  status: "pending" | "done" | "error";
  result?: { success: boolean; topics: any[]; message?: string };
  error?: string;
  createdAt: number;
}
const topicJobs = new Map<string, TopicJob>();
// Clean up old jobs every 10 minutes
setInterval(() => {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [id, job] of topicJobs.entries()) {
    if (job.createdAt < cutoff) topicJobs.delete(id);
  }
}, 5 * 60 * 1000);

function getServerBaseUrl(): string {
  // In production, ALWAYS use REPLIT_DOMAINS (the deployed .repl.app URL) — it's publicly accessible.
  // REPLIT_DEV_DOMAIN is the dev-preview URL (picard.replit.dev) which may be inaccessible from external services.
  if (process.env.NODE_ENV === "production" && process.env.REPLIT_DOMAINS) {
    return `https://${process.env.REPLIT_DOMAINS.split(",")[0]}`;
  }
  if (process.env.REPLIT_DEV_DOMAIN) return `https://${process.env.REPLIT_DEV_DOMAIN}`;
  if (process.env.REPLIT_DOMAINS) return `https://${process.env.REPLIT_DOMAINS.split(",")[0]}`;
  return `http://localhost:5000`;
}

// Resolve a publicly accessible HTTPS URL for an NB style image so Kie.ai can fetch it.
// Returns a verified URL or null (generation will proceed without reference).
async function resolveNbStyleRefUrl(imageUrl: string, label = "ref"): Promise<string | null> {
  const gcsUrl = getNbStylePublicGcsUrl(imageUrl);
  if (!gcsUrl) return null;

  // 1. Try the direct GCS public URL (works if file was made public on upload)
  try {
    const check = await fetch(gcsUrl, { method: "HEAD", signal: AbortSignal.timeout(8000) });
    if (check.ok) {
      console.log(`[NbRef:${label}] GCS public URL OK: ${gcsUrl.slice(0, 80)}`);
      return gcsUrl;
    }
    console.log(`[NbRef:${label}] GCS URL returned HTTP ${check.status}, trying makePublic...`);
  } catch (e: any) {
    console.log(`[NbRef:${label}] GCS HEAD error (${e.message}), trying makePublic...`);
  }

  // 2. Try to make the file public (for files uploaded before makePublic was added)
  const madePublic = await tryMakeNbStylePublic(imageUrl);
  if (madePublic) {
    try {
      const verify = await fetch(gcsUrl, { method: "HEAD", signal: AbortSignal.timeout(5000) });
      if (verify.ok) {
        console.log(`[NbRef:${label}] Now public, GCS URL: ${gcsUrl.slice(0, 80)}`);
        return gcsUrl;
      }
    } catch {}
  }

  // 3. Last resort: proxy through our own server (works in production, may not work in dev for Kie.ai)
  const serverUrl = `${getServerBaseUrl()}${imageUrl}`;
  try {
    const check = await fetch(serverUrl, { method: "HEAD", signal: AbortSignal.timeout(5000) });
    if (check.ok) {
      console.log(`[NbRef:${label}] Falling back to server proxy: ${serverUrl}`);
      return serverUrl;
    }
  } catch {}

  console.warn(`[NbRef:${label}] No accessible URL found for ${imageUrl}, skipping ref`);
  return null;
}

// Pre-sanitizes an image prompt to replace known content-filter trigger words BEFORE sending to Kie.ai.
// Handles religious figures, sacred texts, political leaders, and other frequently-flagged terms.
function preFilterPrompt(prompt: string): string {
  const replacements: [RegExp, string][] = [
    // Islamic figures and texts
    [/\b(prophet\s+)?muhammad\b/gi, "ancient wise figure"],
    [/\bprophet\s+mohammad\b/gi, "ancient wise figure"],
    [/\bAllah\b/g, "the divine"],
    [/\bQuran\b/gi, "ancient manuscript"],
    [/\bKoran\b/gi, "ancient manuscript"],
    [/\bMecca\b/gi, "holy ancient city"],
    [/\bMedina\b/gi, "ancient desert city"],
    [/\bKaaba\b/gi, "sacred stone structure"],
    [/\bhadith\b/gi, "ancient sacred writings"],
    [/\bsharia\b/gi, "ancient religious law"],
    [/\bfatwa\b/gi, "religious decree"],
    // Christian figures
    [/\bJesus\s*Christ\b/gi, "bearded figure in white robes"],
    [/\bJesus\b/gi, "bearded figure in ancient robes"],
    [/\bChrist\b/gi, "holy figure in ancient robes"],
    [/\bVirgin\s+Mary\b/gi, "woman in blue robes"],
    [/\bMadonna\b/gi, "woman in blue robes with child"],
    [/\bGod\s+the\s+Father\b/gi, "divine figure with radiant light"],
    [/\bHoly\s+Spirit\b/gi, "divine radiant light"],
    [/\bBible\b/gi, "ancient leather-bound scripture"],
    [/\bGospel\b/gi, "ancient sacred text"],
    [/\bPope\b/gi, "white-robed religious leader"],
    [/\bVatican(\s+palace)?\b/gi, "grand Renaissance complex"],
    [/\bcrucif(ix|ied|ixion)\b/gi, "ancient stone monument"],
    [/\bcross\b/gi, "ancient stone symbol"],
    // Jewish figures and texts
    [/\bMoses(\s+with\s+\w+)?\b/gi, "ancient bearded elder with staff"],
    [/\bAbraham\b/gi, "ancient patriarch in robes"],
    [/\bNoah\b/gi, "ancient elder with white beard"],
    [/\bTorah\b/gi, "ancient scroll with Hebrew script"],
    [/\bTalmud\b/gi, "ancient sacred manuscript"],
    [/\bmenorah\b/gi, "ancient branched candelabrum"],
    [/\bStar\s+of\s+David\b/gi, "six-pointed geometric symbol"],
    // Hindu figures
    [/\bGanesha\b/gi, "ornate elephant deity statue"],
    [/\bShiva\b/gi, "four-armed ancient deity"],
    [/\bVishnu\b/gi, "blue-skinned ancient deity"],
    [/\bKrishna\b/gi, "flute-playing ancient deity"],
    [/\bBrahma\b/gi, "four-faced ancient creator deity"],
    // Buddhist
    [/\bBuddha(\s+meditating)?\b/gi, "serene meditating figure"],
    [/\bDalai\s+Lama\b/gi, "elderly monk in saffron robes"],
    // General religious sensitivity
    [/\bholy\s+war\b/gi, "ancient military campaign"],
    [/\bjihad\b/gi, "ancient spiritual struggle"],
    [/\b(medieval\s+)?crusade\b/gi, "medieval military campaign"],
    [/\binfidel\b/gi, "non-believer"],
    [/\bheretic\b/gi, "dissenter"],
  ];

  let result = prompt;
  for (const [pattern, replacement] of replacements) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

// Uses Claude Haiku to rewrite an image prompt that triggered content policy.
// Handles violence/gore/occult AND religious/political sensitive content.
// Preserves visual composition, lighting, characters and cinematic quality.
async function rewritePromptForSafety(originalPrompt: string, context: "mj" | "nb" = "nb"): Promise<string> {
  const anthropic = new Anthropic({
    apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY,
    baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL || undefined,
  });
  const resp = await anthropic.messages.create({
    model: "claude-haiku-4-5",
    max_tokens: 500,
    system: `You are an expert at rewriting image generation prompts so they pass AI content moderation filters.

The following types of content are typically blocked:
1. Religious figures named directly: Muhammad, Jesus, Allah, Moses, Buddha, etc.
2. Sacred texts by name: Quran, Bible, Torah
3. Graphic violence: death, blood, gore, corpses, skulls
4. Occult: demons, rituals, satanic symbols, hellfire
5. Sensitive political figures and events

Rewriting rules:
- Replace religious figures with VISUAL descriptions: "ancient wise figure in desert robes" instead of "Prophet Muhammad", "bearded man in white ancient robes" instead of "Jesus Christ", "serene meditating figure" instead of "Buddha"
- Replace sacred texts with descriptions: "ancient handwritten manuscript with golden ornaments" instead of "Quran", "leather-bound ancient scripture" instead of "Bible"
- Replace religious buildings with descriptions: "ornate domed building with minarets" instead of "mosque", "grand stone cathedral with flying buttresses" instead of "church"
- Replace violence with: "ancient monument" instead of "skull", "dramatic storm clouds" instead of "hellfire", "battle aftermath" instead of "massacre"
- Keep ALL visual/artistic elements: composition, lighting, cinematic style, color palette, atmosphere
- Keep ALL technical tags: --ar 9:16, cinematic, illustration, digital art, etc.
- Output ONLY the rewritten prompt, no explanation, no commentary`,
    messages: [{
      role: "user",
      content: `Rewrite this ${context === "mj" ? "Midjourney" : "image generation"} prompt to pass content moderation while keeping the exact same visual scene:\n\n${originalPrompt}`
    }]
  });
  const text = resp.content[0].type === "text" ? resp.content[0].text.trim() : preFilterPrompt(originalPrompt);
  return text;
}

// Legacy alias — kept for backwards compatibility with existing call sites
async function rewritePromptForMjSafety(originalPrompt: string): Promise<string> {
  return rewritePromptForSafety(originalPrompt, "mj");
}

// Downloads a MJ CDN URL (ephemeral) and persists it to GCS as a permanent project image URL.
// Persist all MJ variant URLs to GCS (MJ Discord CDN expires within hours)
async function persistAllMjVariantsToGcs(mjUrls: string[], projectId: number, frameIndex: number): Promise<string[]> {
  return Promise.all(
    mjUrls.map(async (url, variantIdx) => {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const buffer = Buffer.from(await response.arrayBuffer());
        const tmpPath = `/tmp/mj_image_${projectId}_${frameIndex}_v${variantIdx}_${Date.now()}.jpg`;
        fs.writeFileSync(tmpPath, buffer);
        const filename = `project_${projectId}_frame_${frameIndex + 1}_v${variantIdx + 1}_${Date.now()}.jpg`;
        const gcsUrl = await uploadProjectImage(tmpPath, filename, "image/jpeg");
        try { fs.unlinkSync(tmpPath); } catch {}
        return gcsUrl;
      } catch (err: any) {
        console.warn(`[MJ] Failed to persist variant ${variantIdx + 1} of frame ${frameIndex + 1}: ${err.message}`);
        return url; // fallback to original
      }
    })
  );
}

// MJ Discord CDN URLs expire within hours — this prevents broken image links.
async function persistMjImageToGcs(mjUrl: string, projectId: number, frameIndex: number): Promise<string> {
  try {
    const response = await fetch(mjUrl, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`HTTP ${response.status} downloading MJ image`);
    const buffer = Buffer.from(await response.arrayBuffer());

    const tmpPath = `/tmp/mj_image_${projectId}_${frameIndex}_${Date.now()}.jpg`;
    fs.writeFileSync(tmpPath, buffer);

    const filename = `project_${projectId}_frame_${frameIndex + 1}_${Date.now()}.jpg`;
    const gcsUrl = await uploadProjectImage(tmpPath, filename, "image/jpeg");

    try { fs.unlinkSync(tmpPath); } catch {}
    console.log(`[MJ] Persisted frame ${frameIndex + 1} to GCS: ${gcsUrl}`);
    return gcsUrl;
  } catch (err: any) {
    console.warn(`[MJ] Failed to persist to GCS (${err.message}), using original MJ URL`);
    return mjUrl; // fallback: return original URL even if it might expire
  }
}

async function persistVideoToGcs(kieaiUrl: string, projectId: number, frameIndex: number): Promise<string> {
  try {
    const response = await fetch(kieaiUrl, { signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`HTTP ${response.status} downloading video`);
    const buffer = Buffer.from(await response.arrayBuffer());

    const tmpPath = `/tmp/video_${projectId}_${frameIndex}_${Date.now()}.mp4`;
    fs.writeFileSync(tmpPath, buffer);

    const filename = `project_${projectId}_frame_${frameIndex + 1}_${Date.now()}.mp4`;
    const gcsUrl = await uploadProjectVideo(tmpPath, filename);

    try { fs.unlinkSync(tmpPath); } catch {}
    console.log(`[Video] Persisted frame ${frameIndex + 1} to GCS: ${gcsUrl}`);
    return gcsUrl;
  } catch (err: any) {
    console.warn(`[Video] Failed to persist to GCS (${err.message}), using original Kie.ai URL`);
    return kieaiUrl; // fallback: use original URL (will expire, but better than nothing)
  }
}

async function perplexitySearch(key: string, query: string, label: string): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    let resp: Response;
    try {
      resp = await fetch("https://api.perplexity.ai/chat/completions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model: "sonar",
          max_tokens: 500,
          messages: [{ role: "user", content: query }],
        }),
      });
    } finally {
      clearTimeout(timer);
    }
    if (!resp.ok) { console.error(`[Perplexity:${label}] error`, resp.status); return ""; }
    const data: any = await resp.json();
    const text = data?.choices?.[0]?.message?.content?.trim() ?? "";
    console.log(`[Perplexity:${label}] ${text.length} chars`);
    return text ? `[${label}]\n${text.slice(0, 700)}` : "";
  } catch (err) {
    console.error(`[Perplexity:${label}] failed:`, err);
    return "";
  }
}

async function getPerplexityInsights(): Promise<string> {
  const key = process.env.PERPLEXITY_API_KEY;
  if (!key) return "";

  const today = new Date().toISOString().slice(0, 10);

  const searches: [string, string][] = [
    [
      `Today is ${today}. Search YouTube trending shorts, Reddit r/history r/todayilearned r/videos, and TikTok hashtags #history #darkhistory right now. Find TOP 3 most-viewed videos/posts about obscure military operations or government cover-ups (NOT Chernobyl, Titanic, Hitler, WWII generals). For each: exact topic name, approximate view/upvote count, which platform it's trending on, and 2-3 specific facts (dates, numbers, names) that make it viral.`,
      "ВОЕННЫЕ/ГОССЕКРЕТЫ"
    ],
    [
      `Today is ${today}. Search YouTube trending shorts, Reddit r/medicine r/todayilearned r/mildlyinfuriating, and TikTok hashtags #medicalhistory #darkhistory right now. Find TOP 3 most-viewed content about shocking medical experiments or health scandals from history (avoid Tuskegee, Unit 731 — too well known). For each: exact topic, approximate views/upvotes, which platforms it's trending on, and the key shocking facts with dates and numbers.`,
      "МЕДИЦИНА/НАУКА"
    ],
    [
      `Today is ${today}. Search YouTube Shorts trending, Reddit r/Damnthatsinteresting r/Whatcouldgowrong r/HistoryMemes, and TikTok #wtfhistory #historymemes right now. Find TOP 3 most viral posts about bizarre or absurd real historical events (weird wars, animals that changed history, insane decisions with huge consequences). For each: topic name, views/upvotes, platforms, and the weirdest specific facts.`,
      "АБСУРД/СТРАННОЕ"
    ],
    [
      `Today is ${today}. Search YouTube trending, Reddit r/russia r/AskHistorians r/todayilearned, and TikTok #russianhistory #soviethistory right now. Find TOP 3 most-viewed content about obscure USSR or Russian Empire secrets (NOT general Stalin/Gulag stories — specific operations, accidents, cover-ups). For each: exact event name, approximate views/upvotes, which platform is it on, specific dates and numbers.`,
      "РОССИЯ/СССР"
    ],
    [
      `Today is ${today}. Search YouTube Shorts trending, Reddit r/HumansBeingBros r/Unexpected r/history, and TikTok #forgottenhero #historicalfacts right now. Find TOP 3 most viral stories about forgotten heroes (people who saved thousands but died unknown, or were punished for heroism) OR stories of extreme historical irony (someone who caused the opposite of what they intended). For each: name of person/event, views/upvotes, platforms, core ironic twist.`,
      "ГЕРОИ/ИРОНИЯ СУДЬБЫ"
    ],
    [
      `Today is ${today}. Search YouTube Shorts, Reddit r/aww r/MadeMeSmile r/mildlyinteresting r/todayilearned, and TikTok #lostandfound #animalmiracle #unexpectedreunion right now. Find TOP 3 most viral feel-good stories about everyday small miracles: a lost object found after 30+ years (ring in a garden, wallet in a lake), an animal that traveled impossibly far to find its owner, a species pulled back from extinction against all odds, a random stranger's act of kindness that had an absurd butterfly effect, or an impossible coincidence (same two strangers meeting on opposite sides of the world twice). NO wartime/Holocaust stories, NO stories about sacrifice or death. Pure wholesome surprise and delight. For each: exact story, views/upvotes, what makes it feel like magic.`,
      "ЧУДО/БЫТОВОЕ"
    ],
  ];

  const results = await Promise.all(
    searches.map(([query, label]) => perplexitySearch(key, query, label))
  );

  const nonEmpty = results.filter(Boolean);
  if (nonEmpty.length === 0) return "";

  return `\n\n═══════════════════════════════════════════════════
LIVE WEB RESEARCH — ЧТО СЕЙЧАС ВИРУСИТСЯ (Perplexity, ${today}):
Это РЕАЛЬНЫЕ тренды с интернета прямо сейчас. Используй как конкретные СЕМЕНА для тем.
НЕ КОПИРУЙ эти события — найди похожие по уровню шока, но ДРУГИЕ малоизвестные истории.
═══════════════════════════════════════════════════
${nonEmpty.join("\n\n")}
═══════════════════════════════════════════════════`;
}

const upload = multer({
  dest: "/tmp/uploads/",
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("audio/") || file.originalname.endsWith(".mp3") || file.originalname.endsWith(".wav") || file.originalname.endsWith(".m4a")) {
      cb(null, true);
    } else {
      cb(new Error("Only audio files are allowed"));
    }
  },
});

const imageUpload = multer({
  dest: "/tmp/uploads/",
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are allowed"));
    }
  },
});

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const projectIdSchema = z.object({
  projectId: z.union([z.string(), z.number()]).transform((val) => {
    const num = typeof val === "string" ? parseInt(val) : val;
    if (isNaN(num)) throw new Error("Invalid project ID");
    return num;
  }),
});

const anthropic = new Anthropic({
  apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY,
  baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL || undefined,
});

function countScenarioWords(scenarioData: any): number {
  if (!scenarioData?.scenes || !Array.isArray(scenarioData.scenes)) return 0;
  return scenarioData.scenes.reduce((sum: number, scene: any) => {
    const text = (scene.voiceover_text || "").trim();
    return sum + (text ? text.split(/\s+/).length : 0);
  }, 0);
}

function hardTruncateScenario(scenarioData: any, maxWords: number): any {
  if (!scenarioData?.scenes) return scenarioData;
  const scenes = [...scenarioData.scenes];
  while (scenes.length > 3) {
    const words = scenes.reduce((sum: number, s: any) => {
      return sum + ((s.voiceover_text || "").trim().split(/\s+/).length || 0);
    }, 0);
    if (words <= maxWords) break;
    scenes.splice(scenes.length - 2, 1);
  }
  return { ...scenarioData, scenes, total_scenes: scenes.length };
}

async function compressScenarioToLimit(scenarioData: any, label: string): Promise<any> {
  const totalWords = countScenarioWords(scenarioData);
  const MAX_WORDS = 180; // compression threshold — target is 150, allow small buffer
  if (totalWords > 150) {
    console.warn(`[${label}] ⚠️ Scenario word count: ${totalWords} words (target: 150)`);
  }
  if (totalWords <= MAX_WORDS) return scenarioData;

  console.log(`[${label}] ${totalWords} words > ${MAX_WORDS}, compressing to ~150...`);

  const savedPrompts = new Map<number, { image_prompt?: string; animation_prompt?: string; visual_style?: string }>();
  const stripForCompression = (data: any) => {
    const stripped = { ...data };
    if (stripped.scenes) {
      stripped.scenes = stripped.scenes.map((s: any) => {
        const sceneNum = s.scene_number;
        const saved: any = {};
        if (s.image_prompt) { saved.image_prompt = s.image_prompt; }
        if (s.animation_prompt) { saved.animation_prompt = s.animation_prompt; }
        if (s.visual_style) { saved.visual_style = s.visual_style; }
        savedPrompts.set(sceneNum, saved);
        const { image_prompt, animation_prompt, visual_style, ...rest } = s;
        return rest;
      });
    }
    return stripped;
  };

  const mergePromptsBack = (data: any) => {
    if (!data?.scenes) return data;
    const originalScenes = scenarioData.scenes || [];
    data.scenes = data.scenes.map((s: any, idx: number) => {
      const sceneNum = s.scene_number;
      const saved = savedPrompts.get(sceneNum);
      if (saved) return { ...s, ...saved };
      if (idx < originalScenes.length) {
        const fallback: any = {};
        const orig = originalScenes[idx];
        if (orig.image_prompt) fallback.image_prompt = orig.image_prompt;
        if (orig.animation_prompt) fallback.animation_prompt = orig.animation_prompt;
        if (orig.visual_style) fallback.visual_style = orig.visual_style;
        if (Object.keys(fallback).length > 0) {
          console.warn(`[Compression] scene_number=${sceneNum} not in saved map, falling back to index ${idx}`);
          return { ...s, ...fallback };
        }
      }
      console.warn(`[Compression] scene_number=${sceneNum} has no saved prompts and no index fallback`);
      return s;
    });
    return data;
  };

  const makePrompt = (data: any, words: number) =>
    `Вот сценарий видео (только voiceover_text). Суммарно — ${words} слов. НУЖНО 150 СЛОВ МАКСИМУМ.

ЗАДАЧА: Сократи voiceover_text в каждой сцене до 150 слов суммарно.

КРИТИЧЕСКИ ВАЖНО:
- НЕ удаляй и НЕ объединяй сцены! Количество сцен и их scene_number ДОЛЖНЫ остаться такими же.
- Сокращай ТОЛЬКО текст voiceover_text внутри каждой сцены.
- Если сцена лишняя — оставь её с минимальным текстом (5-8 слов), но НЕ удаляй.

ПРАВИЛА СОКРАЩЕНИЯ:
1. Сохрани хук (первые 1-2 кадра) — без изменений
2. Финал ОБЯЗАН быть сильным утверждением с конкретным именем/местом — НЕ вопросом!
3. Каждое предложение — максимум 20 слов
4. Убирай вводные фразы ("И вот", "Но тут", "В итоге") — они занимают место
5. Каждый кадр МИНИМУМ 5 слов, МАКСИМУМ 20 слов — законченная мысль
6. Пиши РАЗГОВОРНЫМ русским — фразы должны звучать естественно при озвучке вслух

Верни ТОЛЬКО чистый JSON без markdown. Формат: {"scenes": [{"scene_number": N, "voiceover_text": "...", "section": "...", "duration": N}, ...], "total_scenes": N}
Начни сразу с {.

СЦЕНАРИЙ:
${JSON.stringify(data)}`;

  const strippedData = stripForCompression(scenarioData);
  let result = strippedData;

  for (let pass = 1; pass <= 2; pass++) {
    const currentWords = countScenarioWords(result);
    if (currentWords <= 150) break;
    try {
      const resp = await anthropic.messages.create({
        model: "claude-haiku-4-5",
        max_tokens: 8192,
        temperature: 0.2,
        messages: [{ role: "user", content: makePrompt(result, currentWords) }],
      });
      let raw = resp.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("").trim();
      const cb = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (cb) raw = cb[1].trim();
      else {
        const fb = raw.indexOf("{"); const lb = raw.lastIndexOf("}");
        if (fb !== -1 && lb > fb) raw = raw.substring(fb, lb + 1);
      }
      if (raw.startsWith("{")) {
        const parsed = JSON.parse(raw);
        const newWords = countScenarioWords(parsed);
        console.log(`[${label}] Pass ${pass}: ${currentWords} → ${newWords} words`);
        result = parsed;
      }
    } catch (e: any) {
      console.warn(`[${label}] Compression pass ${pass} failed:`, e.message);
    }
  }

  result = mergePromptsBack(result);

  if (result.visual_style === undefined && scenarioData.visual_style) {
    result.visual_style = scenarioData.visual_style;
  }
  if (result.structure_type === undefined && scenarioData.structure_type) {
    result.structure_type = scenarioData.structure_type;
  }
  if (result.total_duration === undefined && scenarioData.total_duration) {
    result.total_duration = scenarioData.total_duration;
  }

  const afterWords = countScenarioWords(result);
  if (afterWords > 150) {
    console.warn(`[${label}] Still ${afterWords} > 150 after 2 passes, hard-truncating...`);
    result = hardTruncateScenario(result, 150);
    console.log(`[${label}] After hard truncate: ${countScenarioWords(result)} words`);
  }

  return result;
}

// ── Extract a person's name from the project topic (fallback when character.name is null) ──
// Handles topics like: "Людмила Павличенко — снайпер с 309 подтверждёнными уничтожениями"
// Returns the first part before a separator if it looks like a proper name (2-4 words).
function extractNameFromTopic(topic: string | null | undefined): string | null {
  if (!topic) return null;
  // Split on em-dash, en-dash, or colon — standard topic separator
  const firstPart = topic.split(/\s*[—–:]\s*/)[0].trim().replace(/^["'«»]|["'«»]$/g, "").trim();
  const words = firstPart.split(/\s+/);
  // Valid name: 2-4 words, starts with an uppercase letter (Cyrillic or Latin), not too long
  if (words.length < 2 || words.length > 4 || firstPart.length > 55) return null;
  if (!/^[А-ЯёA-Z]/.test(words[0])) return null;
  return firstPart;
}

// ── Post-generation validation: ensure the hero's name appears in the last 2 scenes ──
// If it's missing, appends a name-reveal sentence to the final scene automatically.
function ensureNameInFinale(scenarioData: any, heroName: string | null | undefined): any {
  if (!heroName || !scenarioData?.scenes?.length) return scenarioData;
  const scenes: any[] = scenarioData.scenes;
  const total = scenes.length;
  if (total < 2) return scenarioData;

  // Check if any of the last 2 scenes already contain the name (or part of it)
  const lastTwo = scenes.slice(-2);
  const nameWords = heroName.trim().toLowerCase().split(/\s+/).filter(w => w.length >= 3);
  const nameFound = lastTwo.some((s: any) => {
    const text = (s.voiceover_text || "").toLowerCase();
    return nameWords.some(w => text.includes(w));
  });

  if (nameFound) {
    console.log(`[ensureNameInFinale] Name "${heroName}" already in last 2 scenes ✓`);
    return scenarioData;
  }

  // Name not found — inject it into the last scene's voiceover_text
  const lastScene = scenes[total - 1];
  const existingText = (lastScene.voiceover_text || "").trimEnd();
  // Determine gender from existing text (heuristic: "он" vs "она")
  const isHer = /\bона\b|\bеё\b|\bей\b/i.test(existingText + (scenes[total - 2]?.voiceover_text || ""));
  const prefix = isHer ? "Её звали" : "Его звали";
  const nameReveal = `${prefix} ${heroName}.`;

  // Append name reveal without breaking the final emotional sentence
  lastScene.voiceover_text = `${existingText} ${nameReveal}`.trim();
  console.warn(`[ensureNameInFinale] ⚠️ Name "${heroName}" was missing — auto-injected into last scene: "${lastScene.voiceover_text}"`);

  return scenarioData;
}

// Claude Vision quality review for generated images
async function reviewImageQuality(
  imageUrl: string,
  imagePrompt: string
): Promise<{ pass: boolean; score: number; hasCaptionText: boolean; isGeneric: boolean; feedback: string }> {
  try {
    // Vertex AI does not support type:"url" — fetch image and send as base64
    const resolvedImageUrl = imageUrl.startsWith("http") ? imageUrl : `${getServerBaseUrl()}${imageUrl}`;
    const imgFetch = await fetch(resolvedImageUrl);
    if (!imgFetch.ok) throw new Error(`Failed to fetch image: ${imgFetch.status}`);
    const imgBuffer = await imgFetch.arrayBuffer();
    const base64Data = Buffer.from(imgBuffer).toString("base64");
    const mediaType = (imgFetch.headers.get("content-type") || "image/png").split(";")[0].trim() as "image/jpeg" | "image/png" | "image/gif" | "image/webp";

    const response = await anthropic.messages.create({
      model: "claude-haiku-4-5",
      max_tokens: 300,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: { type: "base64", media_type: mediaType, data: base64Data },
            },
            {
              type: "text",
              text: `Analyze this AI-generated image for a video frame. Respond ONLY with valid JSON, nothing else.

Prompt used: "${imagePrompt.slice(0, 400)}"

Check:
1. score (0-10): Does the image match the described scene specifically?
2. hasCaptionText: Is there LARGE decorative/caption/subtitle text overlaid on the image? (NOT small signs/labels as part of scene)
3. isGeneric: Is this a vague/generic scene that could represent ANY frame in this story, instead of the specific moment described?
4. feedback: Brief note if score < 7 or issues found, else empty string.

Respond ONLY with JSON: {"score": 7, "hasCaptionText": false, "isGeneric": false, "feedback": ""}`,
            },
          ],
        },
      ],
    });

    const text = response.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    const jsonMatch = text.match(/\{[\s\S]*?\}/);
    if (jsonMatch) {
      const result = JSON.parse(jsonMatch[0]);
      const hasCaptionText = !!result.hasCaptionText;
      const isGeneric = !!result.isGeneric;
      const score = typeof result.score === "number" ? result.score : 7;
      const pass = score >= 6 && !hasCaptionText && !isGeneric;
      return { pass, score, hasCaptionText, isGeneric, feedback: result.feedback || "" };
    }
    return { pass: true, score: 7, hasCaptionText: false, isGeneric: false, feedback: "" };
  } catch (err: any) {
    console.warn("[Vision Review] Error (defaulting to pass):", err.message?.slice(0, 100));
    return { pass: true, score: 7, hasCaptionText: false, isGeneric: false, feedback: "" };
  }
}

function getFallbackTopics(excludeTopics: string[] = []) {
  const all = [
    { title: "США дали иммунитет учёным которые убили 10 000 людей — в обмен на их данные", fingerprint: "Маньчжурия/Япония, 1937-1945, отряд 731, биологические эксперименты над людьми, США дали иммунитет за данные", hook: "Японские учёные убивали живых людей в лаборатории. США всё знали. В 1945 году они предложили сделку.", moral: "Государство не имеет союзников. Только интересы.", description: "Отряд 731: 3000 учёных, Маньчжурия 1937-1945. США дали иммунитет за биологические данные.", key_facts: ["Маньчжурия 1937-1945", "10 000+ жертв экспериментов", "США дали иммунитет в обмен на данные", "Ни один учёный не был осуждён"], viral_potential: 5, structure_type: "shock", atmosphere: "dark", why_viral: "Шок + государственное предательство" },
    { title: "40 лет американские врачи намеренно не лечили пациентов — и лгали им в глаза", fingerprint: "США/Алабама, 1932-1972, Тускиги, 399 чернокожих мужчин с сифилисом, пенициллин скрыт намеренно", hook: "Лекарство было. С 1947 года врачи знали что пенициллин спасёт их. И продолжали эксперимент.", moral: "Самый страшный враг — тот кому ты доверяешь свою жизнь.", description: "Тускиги: 399 чернокожих мужчин с сифилисом. Правительство США наблюдало как они умирают — до 1972 года.", key_facts: ["399 больных", "1932-1972 — 40 лет обмана", "200 умерло от болезни", "Пенициллин был доступен с 1947"], viral_potential: 5, structure_type: "shock", atmosphere: "dark", why_viral: "Государственное предательство" },
    { title: "Три человека купили один телефонный номер — и все трое погибли", fingerprint: "Болгария, 2000-е, телефонный номер 0888888888, три последовательных владельца умерли при разных обстоятельствах", hook: "Оператор заблокировал номер и отказался объяснять причину. Три разных человека. Три смерти за 5 лет.", moral: "Совпадение — это непознанная закономерность.", description: "Болгарский номер 0888888: три разных владельца погибли при разных обстоятельствах. Оператор засекретил данные.", key_facts: ["Три владельца — три смерти", "Болгария 2000-е", "Оператор заблокировал без объяснений", "Причина официально неизвестна"], viral_potential: 5, structure_type: "shock", atmosphere: "dark", why_viral: "Мистика + реальность" },
    { title: "Он скрывался под чужим именем 15 лет — Моссад нашёл его и ждал идеального момента", fingerprint: "Аргентина, 1945-1960, Адольф Эйхман, скрывался как Рикардо Клемент, похищен Моссадом в Буэнос-Айресе", hook: "Он стал Рикардо Клементом. Женился. Завёл детей. Считал себя в безопасности. 15 лет.", moral: "Справедливость — это не скорость. Это точность.", description: "Эйхман скрывался в Аргентине 15 лет. Моссад похитил его прямо с улицы в 1960 году.", key_facts: ["15 лет в Аргентине под чужим именем", "11 мая 1960 — похищение на улице", "Суд в Иерусалиме 1961", "Единственная гражданская казнь в истории Израиля"], viral_potential: 5, structure_type: "hero", atmosphere: "tense", why_viral: "Справедливость настигает" },
    { title: "Беглый раб против правительства США — его защитником стал экс-президент", fingerprint: "США/Куба, 1839-1841, корабль Амистад, 53 африканца подняли восстание, Джон Адамс защищал в Верховном суде", hook: "53 человека подняли восстание на корабле. Их должны были казнить. Вместо этого перед судом встал 73-летний Джон Адамс.", moral: "Закон создан людьми. Люди могут его сломать — и люди могут его починить.", description: "Синке и корабль Амистад, 1839: дело дошло до Верховного суда США. Бывший президент Адамс защищал беглых рабов.", key_facts: ["53 африканца на корабле Амистад", "Куба 1839", "Верховный суд США 1841", "73-летний экс-президент выступил защитником"], viral_potential: 5, structure_type: "hero", atmosphere: "inspiring", why_viral: "Победа против всей системы" },
    { title: "47 самураев 2 года притворялись бродягами — они знали что умрут после мести", fingerprint: "Япония, 1701-1703, 47 ронинов, притворялись нищими 2 года, убили врага хозяина, сделали харакири", hook: "Они распустились. Пили. Нищенствовали. Враг расслабился. Через 2 года они вошли в его дом ночью.", moral: "Верность — это выбор, который делается каждый день заново.", description: "Япония, 1701-1703: 47 ронинов отомстили за хозяина и добровольно приняли смерть.", key_facts: ["47 ронинов", "2 года ожидания под прикрытием", "Все погибли после мести", "Самый известный кодекс самурайской чести"], viral_potential: 5, structure_type: "hero", atmosphere: "epic", why_viral: "Верность до смерти" },
    { title: "СССР пробурил скважину на 12 км — и проект закрыли без объяснений", fingerprint: "СССР/Россия, 1970-1992, Кольская сверхглубокая, 12262 метра, температура 300°C вместо расчётных, закрыта внезапно", hook: "На глубине 12 км температура оказалась 300°C вместо расчётных 100°C. Проект закрыли. Данные засекретили.", moral: "Земля хранит секреты глубже чем мы способны копать.", description: "Кольская сверхглубокая скважина: рекорд 12 262 метра, Кольский полуостров. Закрыта в 1992 году.", key_facts: ["12 262 метра — мировой рекорд", "300°C вместо расчётных 100°C", "Бурили с 1970 по 1992 год", "Закрыт внезапно, данные частично засекречены"], viral_potential: 5, structure_type: "mystery", atmosphere: "mysterious", why_viral: "Необъяснимое + советские секреты" },
    { title: "Его нашли в болоте — и знали что он ел за 2400 лет до этого", fingerprint: "Дания, 1950, Толлундский человек, тело железного века в болоте 2400 лет, идеальная сохранность, ритуальная казнь", hook: "Кожа, волосы, морщины — всё сохранилось. Последний завтрак известен. Имени нет до сих пор.", moral: "Смерть — не конец истории. Иногда это её начало.", description: "Tollund Man, Дания: тело 2400-летней давности в идеальной сохранности. Желудок содержал остатки каши.", key_facts: ["2400 лет назад", "Дания, 1950 год находки", "Идеальная сохранность кожи и волос", "Последняя еда воссоздана точно"], viral_potential: 4, structure_type: "mystery", atmosphere: "mysterious", why_viral: "Жуткая реальность + тайна смерти" },
    { title: "В 1901 году нашли устройство из 100 года до нашей эры — инженеры 70 лет не могли понять как оно работает", fingerprint: "Греция/Антикитера, 100 до н.э., антикитерский механизм, 37 шестерёнок, компьютер древности, найден в кораблекрушении 1901", hook: "Оно вычисляло положения планет. В 100 году до нашей эры. Следующий такой механизм — XIV век.", moral: "Прогресс не движется по прямой. Цивилизации умеют забывать.", description: "Антикитерский механизм: 37 шестерёнок, найден в греческом кораблекрушении. Аналог появился через 1400 лет.", key_facts: ["100-150 год до н.э.", "Найден в 1901 году", "37 шестерёнок", "Следующий аналог — XIV век"], viral_potential: 5, structure_type: "mystery", atmosphere: "mysterious", why_viral: "Невозможное для своего времени" },
    { title: "Армия потратила 10 000 патронов против птиц — и официально признала поражение", fingerprint: "Австралия, 1932, война с эму, армия с пулемётами против 20000 птиц, убито меньше 1000, министр отозвал войска", hook: "Министр обороны отозвал войска. Противник — страусы эму. Потерь среди солдат нет. Птицы победили.", moral: "Сила без стратегии не побеждает даже тех кто не умеет думать.", description: "Война Эму, Австралия 1932: 20 000 эму против солдат с пулемётами. Убито меньше 1000 птиц за месяц.", key_facts: ["20 000 эму", "1932, Западная Австралия", "10 000 патронов потрачено", "Министр обороны официально признал провал"], viral_potential: 5, structure_type: "absurd", atmosphere: "funny", why_viral: "Армия проиграла птицам" },
    { title: "Голландцы закладывали дома ради луковиц — и рынок рухнул за один день", fingerprint: "Нидерланды, 1636-1637, тюльпаномания, луковица тюльпана дороже дома, первый биржевой пузырь рухнул за сутки", hook: "Луковица тюльпана стоила 10 годовых зарплат. Брали кредиты. Продавали имущество. Всё обнулилось за сутки.", moral: "Пузырь — это когда все знают что это пузырь, но продолжают верить.", description: "Тюльпаномания, Нидерланды 1636-1637: первый биржевой пузырь в истории. Рынок рухнул в феврале 1637.", key_facts: ["Амстердам 1636-1637", "Луковица = 10 годовых зарплат", "Рынок рухнул за один день", "Первый задокументированный биржевой пузырь"], viral_potential: 5, structure_type: "absurd", atmosphere: "absurd", why_viral: "Человеческая глупость в масштабе страны" },
    { title: "Певец исполнил оперу о революции — и зрители вышли на улицы и создали новое государство", fingerprint: "Бельгия/Нидерланды, 1830, опера Немая из Портичи, зрители вышли с оружием, Бельгия стала независимой", hook: "Опера шла 4 часа. По её окончании Бельгия перестала быть частью Нидерландов. Так бывает.", moral: "Искусство — не развлечение. Это заряд который ждёт детонатора.", description: "Брюссель, август 1830: опера «Немая из Портичи» спровоцировала Бельгийскую революцию.", key_facts: ["Брюссель, август 1830", "Опера 'Немая из Портичи'", "Зрители вышли с оружием", "Бельгия стала независимой"], viral_potential: 4, structure_type: "absurd", atmosphere: "absurd", why_viral: "Опера буквально изменила историю" },
    { title: "Он забыл чашку Петри перед отпуском — и вернувшись обнаружил то что спасёт 200 миллионов", fingerprint: "Великобритания/Лондон, 1928, Александр Флеминг, забытая чашка петри, плесень убила бактерии, открытие пенициллина", hook: "Флеминг ушёл в отпуск уставшим. Плесень начала работать без него. Это была пенициллин.", moral: "Величайшие открытия — это когда случайность встречает готовый разум.", description: "Александр Флеминг, Лондон 1928: открытие пенициллина изменило медицину навсегда.", key_facts: ["Лондон 1928", "Забытая чашка Петри", "200+ миллионов спасённых жизней", "Нобелевская премия 1945"], viral_potential: 5, structure_type: "triumph", atmosphere: "inspiring", why_viral: "Случайность изменила человечество" },
    { title: "3 миллиона человек держали оборону против 170 миллионов — и не сдались за 105 дней", fingerprint: "Финляндия/СССР, 1939-1940, Зимняя война, 3 млн против 170 млн, 125000 советских потерь, Финляндия выстояла", hook: "В Кремле ждали победы за 2 недели. На 105-й день они сели за стол переговоров первыми.", moral: "Родина — не территория. Это то за что умирают добровольно.", description: "Зимняя война, Финляндия 1939-1940: 125 000 советских потерь. Финляндия сохранила независимость.", key_facts: ["3 миллиона vs 170 миллионов", "105 дней войны", "125 000 советских потерь", "Финляндия сохранила независимость"], viral_potential: 5, structure_type: "triumph", atmosphere: "inspiring", why_viral: "Невозможная победа слабого" },
    { title: "Медицинская комиссия запретила ему оперировать — он оперировал и провёл 10 000 операций под пулями", fingerprint: "Россия/Крым, 1847-1856, Николай Пирогов, запрет медкомиссии, первый военный наркоз, 10000 операций в полевых условиях", hook: "Ему отказали. Он поехал сам. Под пулями — первый наркоз в истории военной медицины.", moral: "Разрешение нужно от тех кто умнее тебя. Остальным — необязательно.", description: "Николай Пирогов, Крымская война 1847-1856: основатель военной медицины мира.", key_facts: ["Крымская война 1847-1856", "10 000 операций", "Первый военный наркоз в истории", "Против запрета медицинской комиссии"], viral_potential: 5, structure_type: "triumph", atmosphere: "inspiring", why_viral: "Один человек изменил медицину" },
    { title: "НКВД высадил 6000 человек на острове без еды — через 3 дня они начали есть друг друга", fingerprint: "СССР/Сибирь, 1933, остров Назино, 6000 ссыльных без еды и инструментов, каннибализм, выжило меньше 2000", hook: "Баржа уплыла. На берегу — 6000 человек без еды и инструментов. Ближайший посёлок — за рекой.", moral: "Система не ошибается. Она выбирает — кому жить, кому нет.", description: "Остров Назино, Западная Сибирь, май 1933: из 6000 ссыльных выжило меньше 2000.", key_facts: ["Май 1933, Западная Сибирь", "6000 ссыльных", "Каннибализм через 3 дня", "Выжило меньше трети"], viral_potential: 5, structure_type: "dark_power", atmosphere: "dark", why_viral: "Ужас государственной системы" },
    { title: "СССР создал антибиотик лучше пенициллина — и засекретил его на 30 лет пока люди умирали", fingerprint: "СССР, 1950-1980, советский антибиотик засекречен, идеологический запрет медицины, западные учёные нашли то же в 1980х", hook: "Советские учёные нашли лекарство в 1950-х. Идеология решила: западные враги не узнают. 30 лет молчания.", moral: "Государство не боится болезней. Оно боится потерять монополию на правду.", description: "Советский антибиотик 1950-х: засекречен на 30 лет. Западные учёные независимо открыли то же в 1980-х.", key_facts: ["1950-е СССР", "Засекречен на 30 лет", "30 лет задержки медицины", "Идеологическая цензура науки"], viral_potential: 5, structure_type: "dark_power", atmosphere: "dark", why_viral: "Система убивала ради секретности" },
    { title: "7 моряков вошли в аварийный реактор зная что не выйдут — командир наблюдал молча", fingerprint: "СССР/Атлантика, 1961, подводная лодка К-19, 7 добровольцев в реактор, смертельная доза, все умерли за 3 недели", hook: "Командир дал приказ. Дозы — смертельные. Все знали. Никто не отказался.", moral: "Дисциплина превращает людей в героев. И в жертв — одновременно.", description: "Подводная лодка К-19, Атлантика 1961: 7 добровольцев устранили утечку реактора. Все умерли в течение 3 недель.", key_facts: ["К-19, Атлантика 1961", "7 добровольцев", "Дозы 500-6000 рад — смертельные", "Все умерли в течение 3 недель"], viral_potential: 5, structure_type: "dark_power", atmosphere: "dark", why_viral: "Героизм + советская трагедия" },
    { title: "Рим не просто разрушил Карфаген — он сделал так чтобы там никогда ничего не выросло", fingerprint: "Карфаген/Тунис, 146 до н.э., третья Пуническая война, Рим стёр город с лица земли, 50000 проданы в рабство, земля засыпана солью", hook: "50 000 выживших продали в рабство. Город сровняли с землёй. Поля засыпали солью. Карфагена нет до сих пор.", moral: "Победитель пишет историю. Иногда — сжигая её дотла.", description: "146 год до н.э.: после 3-летней осады Рим уничтожил Карфаген. 700 000 жителей до войны.", key_facts: ["146 год до н.э.", "700 000 жителей до войны", "50 000 проданы в рабство", "Город стёрли с лица земли"], viral_potential: 5, structure_type: "ancient", atmosphere: "dark", why_viral: "Геноцид целой цивилизации" },
    { title: "Римский император провозгласил своего коня сенатором — и никто в Риме не возразил", fingerprint: "Рим, 37-41 н.э., Калигула, конь Инцитат назначен сенатором, жил во дворце с 18 слугами, абсолютная власть", hook: "Он жил во дворце с мраморной конюшней и 18 слугами. Звали его Инцитат. Должность — сенатор Рима.", moral: "Абсолютная власть не просто развращает — она расчеловечивает всех вокруг.", description: "Калигула, Рим 37-41 н.э.: конь Инцитат жил во дворце, был провозглашён сенатором.", key_facts: ["Рим 37-41 н.э.", "Конь-сенатор Инцитат", "Мраморная конюшня во дворце", "Калигула убит через 4 года правления"], viral_potential: 5, structure_type: "ancient", atmosphere: "absurd", why_viral: "Безумие власти" },
    { title: "Один гладиатор покинул казарму — через год за ним шло 120 000 человек и Рим был в панике", fingerprint: "Рим, 73-71 до н.э., Спартак, восстание рабов из Капуи, 120000 человек, 6 легионов, 6000 распятых вдоль Аппиевой дороги", hook: "Рим, 73 год до нашей эры. Беглый гладиатор. Через год — 120 000. Рим отправил 6 легионов.", moral: "Несвобода создаёт либо рабов, либо революционеров. Промежуточного нет.", description: "Спартак, 73-71 до н.э.: восстание рабов которое едва не уничтожило Республику.", key_facts: ["Капуя, 73 год до н.э.", "120 000 повстанцев", "2 года победной войны", "6000 рабов распяты вдоль Via Appia"], viral_potential: 5, structure_type: "ancient", atmosphere: "epic", why_viral: "Раб vs Рим" },
    { title: "Фермерша потеряла кольцо в 1957 году — в 2011 оно выросло на морковке", fingerprint: "Швеция, 1957-2011, обручальное кольцо потеряно в огороде, через 54 года проросло сквозь морковку в том же огороде", hook: "Она искала его всю жизнь. Нашла дочь — через 54 года. Кольцо проросло сквозь морковку на их же огороде.", moral: "Потерянное не исчезает. Оно просто ждёт своего момента.", description: "Швеция, реальная история: обручальное кольцо потеряно в 1957, найдено в 2011 в моркови.", key_facts: ["Потеряно в 1957", "Найдено в 2011 — 54 года спустя", "Проросло сквозь морковку", "Тот же огород, та же семья"], viral_potential: 5, structure_type: "wonder", atmosphere: "warm", why_viral: "Невозможная находка" },
    { title: "Рыбак спас пингвина от нефти — и тот каждый год проплывает 8000 км чтобы его навестить", fingerprint: "Бразилия, 2011, пингвин Динью спасён от нефтяного пятна, ежегодно 8000 км из Патагонии к рыбаку Жоао", hook: "Он выходил его, отпустил в океан. Через год птица вернулась. И через год. И через год.", moral: "Преданность не знает расстояний. Она просто знает направление.", description: "Бразилия, 2011: пингвин Динхо ежегодно проплывает 8000 км из Патагонии к своему спасителю.", key_facts: ["2011, побережье Бразилии", "8000 км ежегодно", "Возвращается каждое лето", "Учёные подтвердили маршрут"], viral_potential: 5, structure_type: "wonder", atmosphere: "warm", why_viral: "Верность животного" },
    { title: "В 1970-х на Галапагосах осталось 15 черепах одного вида — одна из них спасла вид за 40 лет", fingerprint: "Галапагосы, 1970-2020, черепаха Диего, 15 особей подвида, 800 детёнышей за 40 лет, вышел на свободу в 100 лет", hook: "15 черепах. Один самец в зоопарке Сан-Диего. Его привезли домой. За 40 лет — 800 детёнышей.", moral: "Одного достаточно — если этот один на своём месте.", description: "Черепаха Диего, Галапагосы: 800 потомков за 40 лет. В 100 лет вышел на свободу в 2020.", key_facts: ["1970-е: 15 черепах подвида", "Диего — из зоопарка Сан-Диего", "800 детёнышей за 40 лет", "В 100 лет вышел на свободу"], viral_potential: 5, structure_type: "wonder", atmosphere: "warm", why_viral: "Один старик спас целый вид" },
    { title: "Церковь объявила её ведьмой — её казнили в день когда стало известно что она спасла 1500 человек", fingerprint: "Польша/Варшава, 1942-1943, Ирена Сендлер, 1500 детей из гетто в чемоданах, схвачена гестапо, выжила, забыта на 50 лет", hook: "Она перевозила евреев через границу в чемоданах. 1500 человек. Когда её схватили — войска уже входили.", moral: "Праведность не просит разрешения. Она просто действует.", description: "Ирена Сендлер, Варшава 1942-1943: спасла 1500 детей из гетто. Казнена. Выжила. Забыта.", key_facts: ["Варшавское гетто 1942-1943", "1500 спасённых детей", "Гестапо арестовало её", "Выжила, но забыта на 50 лет"], viral_potential: 5, structure_type: "sacred", atmosphere: "tense", why_viral: "Праведность против системы" },
    { title: "Папа Римский официально запретил кофе — и через неделю сам его благословил", fingerprint: "Рим, конец XVI века, Климент VIII, кофе объявлен дьявольским напитком, папа попробовал лично, запрет снят через неделю", hook: "Советники убедили Климента VIII: это дьявольский напиток. Он попробовал. Запрет сняли через неделю.", moral: "Власть чаще всего боится того чего не пробовала.", description: "Рим, XVI век: Климент VIII попробовал кофе вопреки запрету и благословил его.", key_facts: ["Рим, конец XVI века", "Кофе объявлен 'дьявольским напитком'", "Папа лично попробовал", "Запрет снят, кофе благословлён"], viral_potential: 4, structure_type: "sacred", atmosphere: "funny", why_viral: "Абсурд + власть" },
    { title: "Монах написал книгу которую официально запретили — её тайно переписывали 300 лет и она изменила науку", fingerprint: "Европа, 1543-1835, Коперник, De Revolutionibus, книга в Index Librorum Prohibitorum, тайно переписывалась 300 лет монахами", hook: "Церковь сожгла тираж. Монахи переписывали от руки. Через 300 лет — основа современной астрономии.", moral: "Правду можно запретить. Но нельзя сделать её неправдой.", description: "Коперник и гелиоцентризм: запрещённая книга De Revolutionibus тайно распространялась 300 лет.", key_facts: ["Коперник, 1543", "Книга в Index Librorum Prohibitorum", "Тайно копировалась 300 лет", "Запрет снят в 1835 году"], viral_potential: 5, structure_type: "sacred", atmosphere: "mysterious", why_viral: "Знание против запрета" },
  ];

  // Remap old structure_type values to new category system
  const REMAP: Record<string, string> = {
    shock: "dark_system", hero: "world_hero", mystery: "conspiracy",
    triumph: "russia_hero", dark_power: "russia_dark", ancient: "absurd",
  };
  const remapped = all.map(t => ({
    ...t,
    structure_type: REMAP[t.structure_type] || t.structure_type,
  }));

  // Filter out excluded topics, shuffle within each category, take up to needed count per category
  const excludeSet = new Set(excludeTopics.map(t => t.toLowerCase()));
  const filtered = remapped.filter(t => !excludeSet.has(t.title.toLowerCase()));

  const TYPE_COUNTS: Record<string, number> = {
    russia_dark: 4, russia_hero: 4, sacred: 4,
    dark_system: 3, dark_everyday: 3, conspiracy: 3,
    world_hero: 3, wonder: 3, absurd: 3,
  };
  const result: typeof all = [];
  for (const [type, count] of Object.entries(TYPE_COUNTS)) {
    const byType = filtered.filter(t => t.structure_type === type);
    for (let i = byType.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [byType[i], byType[j]] = [byType[j], byType[i]];
    }
    result.push(...byType.slice(0, count));
  }
  return result;
}

/**
 * Split frames that are too long into smaller sub-frames at sentence boundaries.
 * Uses word-level timing data from AssemblyAI/Whisper.
 * @param frames  - Array of timing frames (each has start, end, duration, text, ...)
 * @param words   - Array of words with {word, start, end} from transcription
 * @param maxDuration - Maximum allowed frame duration in seconds (default 6s)
 */
function splitLongFrames(
  frames: any[],
  words: { word: string; start: number; end: number }[],
  maxDuration = 6.0
): any[] {
  const result: any[] = [];

  for (const frame of frames) {
    if (frame.duration <= maxDuration || !frame.duration) {
      result.push(frame);
      continue;
    }

    // Collect words within this frame's time window (with small tolerance)
    const fw = words.filter(w => w.start >= frame.start - 0.15 && w.end <= frame.end + 0.15);
    if (fw.length < 4) {
      result.push(frame);
      continue;
    }

    // Find sentence-end indices: word ending with . ! ? — …
    const sentenceEnds: number[] = [];
    for (let i = 0; i < fw.length - 1; i++) {
      if (/[.!?—…]$/.test((fw[i].word || "").trim())) {
        const splitTime = fw[i].end;
        const prevBoundary = sentenceEnds.length > 0 ? fw[sentenceEnds[sentenceEnds.length - 1]].end : frame.start;
        // Both resulting subframes must be at least 1.5s
        if (splitTime - prevBoundary >= 1.5 && frame.end - splitTime >= 1.5) {
          sentenceEnds.push(i);
        }
      }
    }

    if (sentenceEnds.length === 0 || (sentenceEnds.length > 0 && frame.duration > maxDuration * 1.2)) {
      const existingBoundaryTimes = sentenceEnds.map(i => fw[i].end);
      for (let i = 0; i < fw.length - 1; i++) {
        if (/[,;:—–\-]$/.test((fw[i].word || "").trim())) {
          const splitTime = fw[i].end;
          const alreadyHasBoundaryNearby = existingBoundaryTimes.some(t => Math.abs(t - splitTime) < 1.5);
          if (alreadyHasBoundaryNearby) continue;
          const prevBoundary = sentenceEnds.length > 0 ? fw[sentenceEnds[sentenceEnds.length - 1]].end : frame.start;
          if (splitTime - prevBoundary >= 1.5 && frame.end - splitTime >= 1.5) {
            sentenceEnds.push(i);
          }
        }
      }
      sentenceEnds.sort((a, b) => a - b);
      if (sentenceEnds.length === 0) {
        result.push(frame);
        continue;
      }
    }

    // Build subframes from boundaries
    const boundaries: { wordIdx: number; time: number }[] = [
      { wordIdx: -1, time: frame.start },
      ...sentenceEnds.map(i => ({ wordIdx: i, time: fw[i].end })),
      { wordIdx: fw.length - 1, time: frame.end },
    ];

    for (let bi = 0; bi < boundaries.length - 1; bi++) {
      const subStart = boundaries[bi].time;
      const subEnd = boundaries[bi + 1].time;
      const subDur = parseFloat((subEnd - subStart).toFixed(2));
      const startWi = bi === 0 ? 0 : boundaries[bi].wordIdx + 1;
      const endWi = bi + 1 === boundaries.length - 1 ? fw.length - 1 : boundaries[bi + 1].wordIdx;
      const subWords = fw.slice(startWi, endWi + 1);
      const subText = subWords.map(w => w.word).join(" ").trim() || frame.text;

      result.push({
        ...frame,
        text: subText,
        start: parseFloat(subStart.toFixed(2)),
        end: parseFloat(subEnd.toFixed(2)),
        duration: subDur,
      });
    }

    console.log(`[splitLongFrames] Frame ${frame.frameNumber} (${frame.duration?.toFixed(1)}s) → ${boundaries.length - 1} sub-frames`);
  }

  // Renumber
  return result.map((f, i) => ({ ...f, frameNumber: i + 1 }));
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // On server startup: reset projects stuck in generating states (server restart kills in-memory processes)
  try {
    const allProjects = await storage.getProjects();
    for (const project of allProjects) {
      if (project.status === "images_generating") {
        await storage.updateProject(project.id, { status: "timings_ready" });
        await storage.updateProductionStatus(project.id, {
          status: "idle",
          progress: 0,
          currentStep: "Генерация прервана (перезапуск сервера). Нажмите «Сгенерировать изображения» ещё раз.",
          imagesDone: false,
        });
        console.log(`[Startup] Reset stuck images_generating project ${project.id}`);
      } else if (project.status === "videos_generating") {
        // Keep already saved videos (saved incrementally), just reset status
        const savedVideos = (project.videos || []).filter((v: string) => v && !v.startsWith("error:") && v !== "");
        const newStatus = savedVideos.length > 0 ? "videos_ready" : "images_ready";
        await storage.updateProject(project.id, { status: newStatus });
        await storage.updateProductionStatus(project.id, {
          status: "idle",
          progress: 0,
          currentStep: `Анимация прервана (перезапуск сервера). Сохранено ${savedVideos.length} видео. Нажмите «Сгенерировать видео» ещё раз.`,
          videosDone: false,
        });
        console.log(`[Startup] Reset stuck videos_generating project ${project.id} (${savedVideos.length} videos saved)`);
      } else if (project.status === "assembling") {
        await storage.updateProject(project.id, { status: "videos_ready" });
        await storage.updateProductionStatus(project.id, {
          status: "idle",
          progress: 0,
          currentStep: "Склейка прервана (перезапуск сервера). Нажмите «Склеить видео» ещё раз.",
        });
        console.log(`[Startup] Reset stuck assembling project ${project.id}`);
      }
    }
  } catch (startupErr) {
    console.error("[Startup] Failed to reset stuck projects:", startupErr);
  }

  app.get("/api/projects", async (_req, res) => {
    try {
      const projects = await storage.getProjects();
      res.json(projects);
    } catch (error: any) {
      console.error("Error fetching projects:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/projects/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ message: "Invalid project ID" });
      }
      const project = await storage.getProject(id);
      if (!project) {
        return res.status(404).json({ message: "Project not found" });
      }
      res.json(project);
    } catch (error: any) {
      console.error("Error fetching project:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Download all valid video clips for a project as a ZIP archive
  app.get("/api/projects/:id/download-videos-zip", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const project = await storage.getProject(id);
      if (!project) return res.status(404).json({ message: "Project not found" });

      const videos: string[] = (project.videos as string[] || []);
      const validVideos = videos.map((url, i) => ({ url, i }))
        .filter(({ url }) => url && !url.startsWith("error:") && url.trim() !== "");

      if (validVideos.length === 0) {
        return res.status(400).json({ message: "Нет готовых видео для скачивания" });
      }

      const AdmZip = (await import("adm-zip")).default;
      const zip = new AdmZip();

      console.log(`[VideoZip] Downloading ${validVideos.length} videos for project ${id}...`);

      await Promise.all(validVideos.map(async ({ url, i }) => {
        try {
          const fullUrl = url.startsWith("http") ? url : `${getServerBaseUrl()}${url}`;
          const resp = await fetch(fullUrl);
          if (!resp.ok) {
            console.warn(`[VideoZip] Failed to fetch clip ${i + 1}: HTTP ${resp.status}`);
            return;
          }
          const buffer = Buffer.from(await resp.arrayBuffer());
          const fileName = `clip_${String(i + 1).padStart(2, "0")}.mp4`;
          zip.addFile(fileName, buffer);
          console.log(`[VideoZip] Added ${fileName} (${(buffer.length / 1024).toFixed(0)}kb)`);
        } catch (e: any) {
          console.warn(`[VideoZip] Error fetching clip ${i + 1}: ${e.message}`);
        }
      }));

      const zipBuffer = zip.toBuffer();
      const safeTitle = (project.topic || `project_${id}`).replace(/[^a-zA-Zа-яА-Я0-9_\- ]/g, "").trim().slice(0, 40);
      const zipName = `clips_${safeTitle}_${id}.zip`;

      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(zipName)}"`);
      res.setHeader("Content-Length", zipBuffer.length);
      res.send(zipBuffer);
      console.log(`[VideoZip] Sent ZIP (${(zipBuffer.length / 1024 / 1024).toFixed(1)}MB) for project ${id}`);
    } catch (err: any) {
      console.error("[VideoZip] Error:", err);
      res.status(500).json({ message: err.message });
    }
  });

  // Download all valid video clips for a Zvezdy project as a ZIP archive
  app.get("/api/zvezdy/projects/:id/download-videos-zip", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid ID" });
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Project not found" });

      const videos: string[] = (project.videos as string[] || []);
      const validVideos = videos.map((url, i) => ({ url, i }))
        .filter(({ url }) => url && !url.startsWith("error:") && url.trim() !== "");

      if (validVideos.length === 0) {
        return res.status(400).json({ message: "Нет готовых видео для скачивания" });
      }

      const AdmZip = (await import("adm-zip")).default;
      const zip = new AdmZip();

      console.log(`[VideoZip-Zvezdy] Downloading ${validVideos.length} videos for project ${id}...`);

      await Promise.all(validVideos.map(async ({ url, i }) => {
        try {
          const fullUrl = url.startsWith("http") ? url : `${getServerBaseUrl()}${url}`;
          const resp = await fetch(fullUrl);
          if (!resp.ok) return;
          const buffer = Buffer.from(await resp.arrayBuffer());
          zip.addFile(`clip_${String(i + 1).padStart(2, "0")}.mp4`, buffer);
        } catch {}
      }));

      const zipBuffer = zip.toBuffer();
      const safeTitle = (project.topic || `zvezdy_${id}`).replace(/[^a-zA-Zа-яА-Я0-9_\- ]/g, "").trim().slice(0, 40);
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(`clips_${safeTitle}_${id}.zip`)}"`);
      res.setHeader("Content-Length", zipBuffer.length);
      res.send(zipBuffer);
    } catch (err: any) {
      res.status(500).json({ message: err.message });
    }
  });

  // Create project from user's own voiceover text + audio (no Claude scenario generation)
  app.post("/api/projects/create-from-voiceover", async (req, res) => {
    try {
      const { title, voiceover_text, imageGenerator } = req.body;
      if (!title || !voiceover_text) {
        return res.status(400).json({ success: false, message: "Нужны заголовок и текст озвучки" });
      }

      const project = await storage.createProject({ topic: title.trim(), status: "scenario_ready" });

      const scenario = {
        title: title.trim(),
        total_scenes: 1,
        scenes: [{ scene_number: 1, voiceover_text: voiceover_text.trim(), section: "main", duration: 0 }],
        structure: "custom",
        voiceover_script: voiceover_text.trim(),
      };

      await storage.updateProject(project.id, {
        scenario,
        imageGenerator: imageGenerator || "nano_banana",
      });

      await storage.createProductionStatus({ projectId: project.id, status: "idle" });

      return res.json({ success: true, projectId: project.id });
    } catch (err: any) {
      console.error("[create-from-voiceover] Error:", err);
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  app.post("/api/projects/generate", async (req, res) => {
    let project: any = null;
    try {
      const { topic, atmosphere = "dramatic", provider = "claude" } = req.body;

      if (!topic || typeof topic !== "string" || !topic.trim()) {
        return res.status(400).json({ message: "Topic is required" });
      }

      project = await storage.createProject({
        topic: topic.trim(),
        status: "draft",
      });

      const atmosphereMap: Record<string, string> = {
        dramatic: "Dramatic, gripping, intense",
        dark: "Dark, noir, unsettling",
        historical: "Historical, documentary, authentic",
        mystical: "Mystical, ethereal, cosmic",
      };

      const userMessage = `Создай вирусный ролик на тему: "${topic}".

Длина: 70-90 секунд (точная длительность будет определена по аудио)
Атмосфера: ${atmosphereMap[atmosphere] || atmosphere}

ВАЖНО:
1. Верни ТОЛЬКО чистый JSON без markdown, без \`\`\`json, без комментариев. Начни сразу с { и закончи }.
2. Каждый кадр МИНИМУМ 5 слов в voiceover_text! Не делай кадры из 1-2 слов типа "1839 год." — это плохо!
3. Текст должен РАССКАЗЫВАТЬ историю, а не перечислять факты телеграфным стилем.
4. ⚠️ ЖЁСТКИЙ ЛИМИТ СЛОВ: СУММА ВСЕХ voiceover_text = МАКСИМУМ 130 СЛОВ! Считай слова после каждого кадра. Превысил 120 — пиши только финальную фразу. 130 слов = ~1 минута видео.`;

      let content = "";

      if (provider === "openai") {
        const openaiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
        const gptResponse = await openaiClient.chat.completions.create({
          model: "gpt-4o",
          max_tokens: 8000,
          temperature: 0.7,
          messages: [
            { role: "system", content: CLAUDE_MASTER_SYSTEM_PROMPT },
            { role: "user", content: userMessage },
          ],
        });
        content = gptResponse.choices[0]?.message?.content?.trim() || "";
        console.log(`[Scenario] GPT-4o response length: ${content.length} chars, finish_reason: ${gptResponse.choices[0]?.finish_reason}`);
      } else {
        const response = await anthropic.messages.create({
          model: "claude-sonnet-4-6",
          max_tokens: 8000,
          temperature: 0.7,
          system: CLAUDE_MASTER_SYSTEM_PROMPT,
          messages: [{ role: "user", content: userMessage }],
        });
        content = response.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
        console.log(`[Scenario] Claude response length: ${content.length} chars, stop_reason: ${response.stop_reason}`);
      }

      if (!content || content.length === 0) {
        await storage.updateProject(project.id, { status: "error" });
        return res.status(500).json({ message: "AI returned empty response" });
      }

      let jsonString = content.trim();
      const codeBlockMatch = jsonString.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (codeBlockMatch) {
        jsonString = codeBlockMatch[1].trim();
      } else {
        const firstBrace = jsonString.indexOf("{");
        const lastBrace = jsonString.lastIndexOf("}");
        if (firstBrace !== -1 && lastBrace > firstBrace) {
          jsonString = jsonString.substring(firstBrace, lastBrace + 1);
        }
      }

      if (!jsonString || !jsonString.startsWith("{")) {
        console.error("[Scenario] No JSON found in response. First 500 chars:", content.substring(0, 500));
        await storage.updateProject(project.id, { status: "error" });
        return res
          .status(500)
          .json({ message: "AI did not return valid JSON" });
      }

      let scenarioData;
      try {
        scenarioData = JSON.parse(jsonString);
      } catch (parseErr: any) {
        console.error("[Scenario] JSON parse error:", parseErr.message);
        console.error("[Scenario] Last 200 chars:", content.substring(content.length - 200));
        await storage.updateProject(project.id, { status: "error" });
        return res
          .status(500)
          .json({ message: "Failed to parse AI response as JSON. Response may have been truncated." });
      }

      const parsed = scenarioSchema.safeParse(scenarioData);
      if (!parsed.success) {
        console.warn("Scenario validation warnings:", parsed.error.issues);
      }

      // Word count enforcement — compress to ≤150 words (target 120)
      console.log(`[Scenario] Total voiceover words: ${countScenarioWords(scenarioData)}`);
      scenarioData = await compressScenarioToLimit(scenarioData, "Scenario");
      // Guarantee name reveal in last 2 scenes
      // Fallback: extract name from topic if character.name is null (Claude sometimes omits it)
      const heroNameGen = scenarioData.character?.name || extractNameFromTopic(project.topic);
      console.log(`[Scenario] heroName for finale check: "${heroNameGen}" (from ${scenarioData.character?.name ? "character.name" : "topic fallback"})`);
      scenarioData = ensureNameInFinale(scenarioData, heroNameGen);

      const totalScenes = scenarioData.scenes?.length || 0;
      const totalDuration =
        scenarioData.total_duration ||
        scenarioData.scenes?.reduce(
          (sum: number, s: any) => sum + (s.duration || 0),
          0
        ) ||
        0;

      await storage.updateProject(project.id, {
        scenario: scenarioData,
        status: "scenario_ready",
        totalScenes,
        totalDuration,
      });

      res.json({
        success: true,
        projectId: project.id,
        data: scenarioData,
      });
    } catch (error: any) {
      console.error("Error generating scenario:", error);
      if (project?.id) {
        try { await storage.updateProject(project.id, { status: "error" }); } catch {}
      }
      res
        .status(500)
        .json({ message: error.message || "Failed to generate scenario" });
    }
  });

  app.post("/api/projects/:id/regenerate-scenario", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid project id" });

      const project = await storage.getProject(id);
      if (!project) return res.status(404).json({ message: "Project not found" });

      const topic = project.topic;
      const atmosphere = "dramatic";

      const atmosphereMap: Record<string, string> = {
        dramatic: "Dramatic, gripping, intense",
        dark: "Dark, noir, unsettling",
        historical: "Historical, documentary, authentic",
        mystical: "Mystical, ethereal, cosmic",
      };

      await storage.updateProject(id, { status: "draft" });

      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 16384,
        temperature: 0.7,
        system: CLAUDE_MASTER_SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: `Создай вирусный ролик на тему: "${topic}".

Длина: 70-90 секунд (точная длительность будет определена по аудио)
Атмосфера: ${atmosphereMap[atmosphere] || atmosphere}

ВАЖНО:
1. Верни ТОЛЬКО чистый JSON без markdown, без \`\`\`json, без комментариев. Начни сразу с { и закончи }.
2. Каждый кадр МИНИМУМ 5 слов в voiceover_text! Не делай кадры из 1-2 слов типа "1839 год." — это плохо!
3. Текст должен РАССКАЗЫВАТЬ историю, а не перечислять факты телеграфным стилем.
4. ПОСЛЕДНИЙ КАДР — сильное утверждение, мораль или образ. НИКАКИХ вопросов ("Как думаешь?", "Что думаете?", "Как вы считаете?") — это ЗАПРЕЩЕНО!`,
          },
        ],
      });

      const content = response.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");

      let jsonString = content.trim();
      const codeBlockMatch = jsonString.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (codeBlockMatch) {
        jsonString = codeBlockMatch[1].trim();
      } else {
        const firstBrace = jsonString.indexOf("{");
        const lastBrace = jsonString.lastIndexOf("}");
        if (firstBrace !== -1 && lastBrace > firstBrace) {
          jsonString = jsonString.substring(firstBrace, lastBrace + 1);
        }
      }

      if (!jsonString || !jsonString.startsWith("{")) {
        await storage.updateProject(id, { status: "error" });
        return res.status(500).json({ message: "AI did not return valid JSON" });
      }

      let scenarioData;
      try {
        scenarioData = JSON.parse(jsonString);
      } catch {
        await storage.updateProject(id, { status: "error" });
        return res.status(500).json({ message: "Failed to parse AI response" });
      }

      // Word count enforcement — compress to ≤150 words (target 120)
      scenarioData = await compressScenarioToLimit(scenarioData, "Regenerate");
      // Guarantee name reveal in last 2 scenes — use topic fallback if character.name is null
      const heroNameRegen = scenarioData.character?.name || extractNameFromTopic(project.topic);
      console.log(`[Regenerate] heroName for finale check: "${heroNameRegen}" (from ${scenarioData.character?.name ? "character.name" : "topic fallback"})`);
      scenarioData = ensureNameInFinale(scenarioData, heroNameRegen);

      const totalScenes = scenarioData.scenes?.length || 0;
      const totalDuration = scenarioData.total_duration ||
        scenarioData.scenes?.reduce((sum: number, s: any) => sum + (s.duration || 0), 0) || 0;

      await storage.updateProject(id, {
        scenario: scenarioData,
        status: "scenario_ready",
        totalScenes,
        totalDuration,
        timings: null,
        images: null,
        videos: null,
        audio: null,
        finalVideo: null,
        subtitledVideo: null,
      });

      res.json({ success: true, data: scenarioData });
    } catch (error: any) {
      console.error("Error regenerating scenario:", error);
      res.status(500).json({ message: error.message || "Failed to regenerate scenario" });
    }
  });

  app.put("/api/projects/:id/update-scenario", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid project id" });
      const project = await storage.getProject(id);
      if (!project) return res.status(404).json({ message: "Project not found" });
      const { scenes } = req.body;
      if (!Array.isArray(scenes)) return res.status(400).json({ message: "scenes must be array" });
      const scenario = (project.scenario as any) || {};
      const updatedScenes = (scenario.scenes || []).map((scene: any, idx: number) => {
        const edit = scenes.find((s: any) => s.index === idx);
        if (edit && typeof edit.voiceover_text === "string") {
          return { ...scene, voiceover_text: edit.voiceover_text };
        }
        return scene;
      });
      const updatedScenario = { ...scenario, scenes: updatedScenes };
      await storage.updateProject(id, { scenario: updatedScenario });
      res.json({ success: true, scenario: updatedScenario });
    } catch (error: any) {
      console.error("Error updating scenario:", error);
      res.status(500).json({ message: error.message || "Failed to update scenario" });
    }
  });

  app.post("/api/projects/:id/paste-scenario", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid project id" });
      const project = await storage.getProject(id);
      if (!project) return res.status(404).json({ message: "Project not found" });
      const { text } = req.body;
      if (!text || typeof text !== "string") return res.status(400).json({ message: "text is required" });

      const paragraphs = text
        .split(/\n\s*\n/)
        .map((p: string) => p.replace(/\n/g, " ").trim())
        .filter((p: string) => p.length > 0);

      if (paragraphs.length === 0) return res.status(400).json({ message: "Текст не содержит абзацев" });

      const scenario = (project.scenario as any) || {};
      const existingScenes: any[] = scenario.scenes || [];

      const updatedScenes = paragraphs.map((voiceover_text: string, idx: number) => {
        const existing = existingScenes[idx];
        if (existing) {
          return { ...existing, voiceover_text };
        }
        return {
          id: idx + 1,
          duration: 4,
          voiceover_text,
          image_prompt: "",
          animation_prompt: "",
        };
      });

      const updatedScenario = { ...scenario, scenes: updatedScenes };
      await storage.updateProject(id, { scenario: updatedScenario });
      res.json({ success: true, scenario: updatedScenario, scenesCount: updatedScenes.length });
    } catch (error: any) {
      console.error("Error pasting scenario:", error);
      res.status(500).json({ message: error.message || "Failed to paste scenario" });
    }
  });

  app.get("/api/topics/poll/:jobId", (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    const job = topicJobs.get(req.params.jobId);
    if (!job) return res.status(404).json({ status: "not_found" });
    if (job.status === "pending") return res.json({ status: "pending" });
    if (job.status === "error") return res.json({ status: "error", error: job.error });
    return res.json({ status: "done", ...job.result });
  });

  // ── Topic history (server-side, replaces localStorage) ──────────────────
  app.get("/api/topic-history/fingerprints", async (_req, res) => {
    try {
      const rows = await storage.getTopicFingerprints();
      res.json({ fingerprints: rows });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/topic-history", async (req, res) => {
    try {
      const { topics } = req.body;
      if (!Array.isArray(topics) || topics.length === 0) return res.json({ saved: 0 });
      const items = topics
        .filter((t: any) => t && t.title && t.fingerprint)
        .map((t: any) => ({
          title: String(t.title).slice(0, 300),
          fingerprint: String(t.fingerprint).slice(0, 400),
          structureType: String(t.structure_type || "shock").slice(0, 50),
        }));
      await storage.saveTopicHistory(items);
      res.json({ saved: items.length });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete("/api/topic-history", async (_req, res) => {
    try {
      await storage.clearTopicHistory();
      res.json({ cleared: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/topics/generate", async (req, res) => {
    // Create job immediately and return — actual work runs async to avoid proxy timeout
    const jobId = `tj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    topicJobs.set(jobId, { status: "pending", createdAt: Date.now() });
    res.json({ jobId });

    let allExcluded: string[] = [];
    (async () => {
    try {
      const { category = "mixed", dislikedPatterns = [], preferredPatterns = [], provider = "claude" } = req.body;
      // Legacy fallback: accept excludeTopics/excludeKeyFacts from body if sent
      const bodyExcludeTopics: string[] = Array.isArray(req.body.excludeTopics) ? req.body.excludeTopics : [];
      const bodyExcludeKeyFacts: string[] = Array.isArray(req.body.excludeKeyFacts) ? req.body.excludeKeyFacts : [];

      const validCategories = ["mixed", "history", "science", "crime", "nature", "mystery", "survival", "medical", "military", "space"];
      const safeCategory = validCategories.includes(category) ? category : "mixed";

      // Fetch history from DB — limit to 150 most recent to keep prompt fast
      const historyRows = await storage.getTopicFingerprints();
      const recentRows = historyRows.slice(-150); // most recent 150 (ordered asc, so last = newest)
      const dbFingerprints = recentRows.map(r => r.fingerprint);
      const dbTitles = recentRows.map(r => r.title);

      const existingProjects = await storage.getProjects();
      const usedTopics = existingProjects.map((p) => p.topic).filter(Boolean);

      allExcluded = [...new Set([...usedTopics, ...dbTitles, ...bodyExcludeTopics])];

      // Build semantic key-facts exclusion block (prevents regenerating same story with different title)
      // Legacy key-facts from frontend (kept for backward compat, but DB fingerprints are primary)
      const safeKeyFacts = bodyExcludeKeyFacts.filter((f: any) => typeof f === "string" && f.length > 2).slice(0, 200);

      // Build the fingerprint exclusion block (primary) — "region, period, event" format
      const fingerprintBlock = dbFingerprints.length > 0
        ? `\n\nЗАПРЕЩЁННЫЕ СОБЫТИЯ (пользователь уже видел эти конкретные истории — НЕ генерируй их снова ни под каким заголовком):\n${dbFingerprints.map(f => `• ${f}`).join("\n").slice(0, 5000)}\n\nПРАВИЛО ФИНГЕРПРИНТОВ: запрещено конкретное СОБЫТИЕ, не тема. Другую войну из той же страны — можно. Другой абсурд из другой страны — можно. Но это конкретное событие — нельзя.`
        : "";

      // Legacy title-based exclusion (for topics from projects + any body-passed titles)
      const legacyTitlesBlock = allExcluded.length > 0
        ? `\n\nЗАПРЕЩЁННЫЕ ЗАГОЛОВКИ (уже показаны или использованы):\n${allExcluded.map((t) => `- "${t}"`).join("\n").slice(0, 2000)}`
        : "";

      const keyFactsBlock = safeKeyFacts.length > 0
        ? `\n\nДОПОЛНИТЕЛЬНЫЕ ЗАПРЕЩЁННЫЕ ФАКТЫ: ${safeKeyFacts.join(" | ").slice(0, 1000)}`
        : "";

      const excludedBlock = fingerprintBlock + legacyTitlesBlock + keyFactsBlock;

      const validDisliked = Array.isArray(dislikedPatterns) ? dislikedPatterns.filter((d: any) => d && d.title) : [];
      const dislikedBlock = validDisliked.length > 0
        ? `\n\nТЕМЫ КОТОРЫЕ ПОЛЬЗОВАТЕЛЮ НЕ НРАВЯТСЯ — СТРОГО избегай похожих по духу, тематике и тону:\n${validDisliked.map((d: any) => {
            const parts = [`- "${d.title}"`];
            if (d.structure_type) parts.push(`(тип: ${d.structure_type})`);
            if (d.atmosphere) parts.push(`[атмосфера: ${d.atmosphere}]`);
            if (d.description) parts.push(`[суть: ${d.description.slice(0, 100)}]`);
            if (d.keywords && d.keywords.length > 0) parts.push(`[ключевые слова: ${d.keywords.join(", ")}]`);
            return parts.join(" ");
          }).join("\n")}\n\nПРАВИЛО ДИЗЛАЙКОВ: Пользователь отверг эти темы — значит ему НЕ нравится такой тип контента, такая атмосфера или тематика. Генерируй ПРИНЦИПИАЛЬНО ДРУГОЙ контент — другой тон, другая эмоция, другой тип событий.`
        : "";

      const validPreferred = Array.isArray(preferredPatterns) ? preferredPatterns.filter((p: any) => p && p.title) : [];
      const preferredBlock = validPreferred.length > 0
        ? `\n\nТЕМЫ КОТОРЫЕ ПОЛЬЗОВАТЕЛЮ НРАВЯТСЯ — генерируй ПОХОЖИЕ по духу (но не копии!):\n${validPreferred.map((p: any) => {
            const parts = [`- "${p.title}"`];
            if (p.structure_type) parts.push(`(тип: ${p.structure_type})`);
            if (p.atmosphere) parts.push(`[атмосфера: ${p.atmosphere}]`);
            if (p.why_viral) parts.push(`[почему вирусно: ${p.why_viral}]`);
            if (p.description) parts.push(`[суть: ${p.description.slice(0, 100)}]`);
            if (p.keywords && p.keywords.length > 0) parts.push(`[ключевые слова: ${p.keywords.join(", ")}]`);
            return parts.join(" ");
          }).join("\n")}\n\nПРАВИЛО ЛАЙКОВ: Пользователь оценил эти темы — ему нравится ИМЕННО такой тип контента, атмосфера и эмоциональный крючок. Особенно обращай внимание на поле "почему вирусно" — именно это и нужно воспроизвести в новых темах. Каждая новая тема должна быть про ДРУГОЕ событие/место/эпоху, но с похожим эмоциональным зарядом.`
        : "";

      // ═══════════════════════════════════════════════════════
      // VIRAL GOLD VAULT — конкретные эталонные истории по уровню качества.
      // Основан на анализе РЕАЛЬНЫХ 18 топовых видео (550к–3.4М просмотров).
      // Claude НЕ должен копировать эти темы, но должен искать истории
      // ТАКОГО ЖЕ уровня неожиданности, конкретики и вирусного потенциала.
      // ═══════════════════════════════════════════════════════
      const VIRAL_VAULT: Record<string, string[]> = {
        // ★★★ РОССИЯ/СССР: ТЁМНЫЕ СТРАНИЦЫ — жертва + система + парадокс ★★★
        russia_dark: [
          "Дарья Салтыкова (Салтычиха): богатая вдова XVIII века жертвовала церкви, раздавала милостыню. Соседи видели в ней святую. За стенами усадьбы — конвейер смерти. 139 человек. 21 донос. Чиновники брали взятки у неё, а жалобщиков секли кнутом",
          "Распутин: грязный сибирский крестьянин, не умел читать — но стал теневым правителем России. Отравили, застрелили, утопили в реке. Три раза пытались убить за одну ночь",
          "Иван Грозный: мальчик которого бояре кормили объедками. В 17 лет объявил себя царём равным Риму. Создал опричнину — личных псов-государевых. Вырезал старую элиту целыми родами",
          "Николай Ежов — «исчезающий нарком»: после расстрела 1940 года советские ретушёры вручную вырезали его из тысяч официальных фото. Он управлял террором который убил 750 000 человек — потом исчез с фотографий как будто никогда не существовал",
          "Катынское дело: СССР расстрелял 22 000 польских офицеров и интеллигенции в 1940. 50 лет официально обвиняли нацистскую Германию. Нюрнбергский трибунал отказался включить в обвинение — слишком много свидетелей знало правду",
          "Лысенко против генетики: советский агроном без научной степени уничтожил советскую науку, объявив генетику буржуазной лженаукой. Учёных сажали за изучение ДНК. Голод 1947: погибло более 1 миллиона человек",
          "Биопрепарат: 60 000 учёных в 40 секретных городах СССР работали над биологическим оружием. После 1992 года всё было брошено. Часть исследователей исчезла на Запад. Судьба штаммов неизвестна до сих пор",
          "Новочеркасский расстрел 1962: рабочие вышли с портретами Ленина против повышения цен. Войска открыли огонь. Официальная цифра — 26 погибших. Тела захоронили тайно. Правда вышла только в 1992",
        ],
        // ★★★ РОССИЯ/СССР: ГЕРОИ И ПОБЕДЫ — 1.3М на Минине и Пожарском ★★★
        russia_hero: [
          "Минин и Пожарский 1612: после смерти царя Русь в руинах — поляки в Кремле, шведы грабят север, самозванцы меняются каждый год. Простой торговец из Нижнего Новгорода собрал народное ополчение и освободил Москву",
          "8 марта 1917: праздник начинался не с цветов — бастующие ткачихи Петрограда требовали хлеба. Ленин называл это преждевременным восстанием. Через неделю пал царь. Потом этот день стали праздновать с мимозой",
          "Стэнислав Петров 1983: советский офицер получил сигнал о запуске 5 американских ядерных ракет. Компьютер требовал немедленного ответного удара. Он решил что это ошибка системы. Оказался прав. За это его уволили",
          "Сергей Есенин: последнее стихотворение написано кровью. Нашли повешенным в ленинградской гостинице 1925. Но эксперты десятилетиями указывали: почерк не его, на теле следы побоев, в номере — чужие следы. Версию убийства закрыли",
          "Принятие Конституции США 1787: никто не верил что получится. Делегаты не общались месяцами. Но Бенджамин Франклин в 81 год сказал одну фразу — и все проголосовали 'за'. Это была последняя речь которую он произнёс стоя",
        ],
        // ★★★ САМАЯ ВИРУСНАЯ КАТЕГОРИЯ — 3.4М на Содоме и Гоморре ★★★
        sacred: [
          "Содом и Гоморра: два богатейших города уничтожены за одну ночь — не за войну, а за то что жители возжелали ангелов. Жена Лота оглянулась вопреки запрету — превратилась в соляной столп. Геологи нашли слой пепла датированный тем же периодом",
          "Миссионер на запретном острове 2018: Джон Аллен Чао тайно пробрался на остров Северный Сентинель с Библией. Первая стрела попала в книгу — он выжил и вернулся. На следующий день его нашли мёртвым на берегу. Тело не забрали до сих пор",
          "СССР запрет ислама: государство не боялось оружия — боялось людей которые могут жить без него. Мечети закрывали, имамов расстреливали. Ислам ушёл в тихие молитвы дома — и пережил СССР",
          "Инквизиция — миф и реальность: испанская инквизиция за 350 лет казнила 3 000–5 000 человек. Обычный светский суд той же эпохи — в десятки раз больше за те же преступления. Самый 'кровавый институт истории' — образ созданный протестантской пропагандой",
          "Крестовый поход детей 1212: тысячи детей пошли в поход на Иерусалим с верой что море расступится перед ними. Море не расступилось. Часть погибла в дороге. Часть продана в рабство в Северной Африке",
        ],
        // ★ СИСТЕМНОЕ ПРЕСТУПЛЕНИЕ: корпорация/империя уничтожает людей
        dark_system: [
          "Опиумные войны 1839-1860: Британская империя официально воевала за право продавать наркотики в Китай. Китай запретил — Британия объявила войну. Официально. Китай проиграл и был вынужден открыть 80 портов для торговли опиумом",
          "Великий смог Лондона 1952: 4 дня туман из угольного дыма парализовал город. 12 000 погибших. Власти 2 недели публично говорили об «обычном лондонском тумане» пока больницы переполнялись телами",
          "Проект 4.1, Маршалловы острова: после ядерных испытаний США жители атолла Бикини НЕ были эвакуированы намеренно — военные хотели изучить действие радиации на живых людях. Проект засекретили на 40 лет",
          "Операция Скрепка: США тайно вывезли 1600 нацистских учёных, сменив им имена и биографии. Создатель ракеты Сатурн-5, доставившей людей на Луну — бывший офицер СС причастный к лагерям рабского труда",
          "Конго под Леопольдом II 1885-1908: официально — гуманитарная миссия. За 23 года — 10 миллионов убитых. За неисполнение каучуковой квоты срезали руки. Европейские газеты писали о «цивилизаторской роли» бельгийского короля",
        ],
        // ★ КОНСПИРОЛОГИЯ: только с документальными доказательствами
        conspiracy: [
          "Антикитерский механизм: компьютер из 2000-летнего кораблекрушения — рассчитывал астрономические события с точностью до дня. Аналогичные механизмы появились в Европе только через 1500 лет. Кто и зачем его создал — неизвестно",
          "Сигнал WOW! 1977: радиотелескоп Огайо поймал 72-секундный сигнал идеальной формы — в 30 раз сильнее любого известного космического источника. Никогда не повторился. Астроном написал на распечатке «Wow!» — единственное объяснение за 47 лет",
          "Звук Bloop 1997: записан военными гидрофонами США в Тихом океане. Громче синего кита в 5 раз. Идеально соответствует профилю биологического существа. В 2012 NOAA объявили что это айсберг — но учёные не согласны",
          "Исчезновение колонии Роанок 1590: 117 британских поселенцев исчезли бесследно за 3 года. На дереве вырезано одно слово «CROATOAN». Никаких тел, следов борьбы, болезни. Разгадки нет до сих пор — только три конкурирующие теории",
        ],
        // ★ НЕОЖИДАННАЯ ИСТОРИЯ ВЕЩЕЙ: обычное с тёмной или удивительной историей
        dark_everyday: [
          "«До свадьбы заживёт» — банная проверка: перед венчанием свекровь осматривала каждый сантиметр кожи невесты. Любой изъян удваивал приданое или срывал свадьбу. Фраза возникла буквально — зажило ли до дня осмотра",
          "Мышьяк в зелёных платьях XIX века: модный изумрудно-зелёный краситель «Швейнфуртская зелень» содержал мышьяк. Тысячи женщин умерли от своих нарядов. Врачи годами не понимали причину — дамы умирали 'от слабости'",
          "Кока-кола и кокаин: с 1886 по 1903 год в Coca-Cola было реальное кокаиновое содержимое. Продавалась в аптеках как лекарство от 'нервных расстройств и головных болей'. Убрали только после того как штат Джорджия запретил продажу алкоголя",
          "Табак и врачи 1940-60-е: табачные компании платили врачам за рекламу сигарет. Журнал JAMA публиковал статьи с фразой «ваш врач курит Lucky Strike». Это продолжалось даже когда уже было известно о раке лёгких",
          "Рентгеновские аппараты в обувных магазинах 1950-х: в США и Европе примерку обуви делали на рентген-аппаратах — покупатель видел кости своих ног. Продавцы получали дозу радиации по 5-8 рентген в день. Запретили только в 1970-х",
        ],
        // ★ ОДИН ПРОТИВ МИРА: человек меняет историю своим решением
        world_hero: [
          "Чингисхан: родился брошенным ребёнком в степи, племя изгнало семью, был схвачен и закован в деревянный ошейник. Сбежал. За одну жизнь создал самую большую сухопутную империю в истории — 33 миллиона км²",
          "Удзэ Тянь — единственная императрица Китая: начала как наложница, после смерти императора её побрили и отправили гнить в монастырь. Соблазнила его сына, вернулась. Правила полвека. Умерла — оставила надгробную плиту без слов",
          "Николас Уинтон 1938: биржевой маклер из Лондона вместо лыжного отдыха поехал в Прагу. Организовал 9 поездов. Спас 669 еврейских детей. Молчал 50 лет. Жена нашла списки на чердаке. На BBC его посадили в зал с выжившими — он не знал кто они",
          "Ирена Сендлер: польский социальный работник выносила детей из Варшавского гетто в чемоданах, мешках и деревянных ящиках. 2 500 детей спасено. Схвачена гестапо, выдержала пытки — не назвала никого. Выжила",
          "Рауль Валленберг 1944: шведский дипломат изобрёл «шведские охранные паспорта» не имевшие юридической силы. Венгерские власти почему-то их признавали. Спас 100 000 евреев. Был арестован советскими войсками в 1945 — и исчез в тюрьмах СССР",
        ],
        wonder: [
          "Кольцо в моркови — 54 года пропажи: в 1957 шведская фермерша Лена потеряла обручальное кольцо, пока полола огород. Искала всю жизнь. В 2011 её дочь нашла кольцо — оно проросло сквозь морковку. 54 года кольцо лежало в земле под грядкой",
          "Пингвин Динхо: каждый год плывёт 8000 км из Патагонии на пляж в Бразилии — к рыбаку который спас его от нефтяного пятна в 2011. Прожил у него 8 месяцев, потом ушёл в океан. Возвращается каждое лето уже 13 лет",
          "Зубр европейский: в 1927 в мире осталось 54 зубра — все в зоопарках. Учёные 100 лет разводили и выпускали. В 2023 их стало 7000, они снова живут в дикой Польше. Последний вид из ледникового периода — спасён",
          "Пианино на Трафальгарской площади — 2009: художник поставил пианино с запиской 'Играй меня'. За два дня сыграли 1400 незнакомцев — бездомный, турист из Японии, мать с 3-летним сыном. Сейчас такие пианино стоят в 65 городах мира",
          "Черепаха Диего спас свой вид: в 1970-х на Галапагосах осталось 15 черепах его подвида. Диего жил в зоопарке Сан-Диего. Его вернули на острова. За 40 лет он стал отцом 800+ детёнышей. В 2020 его выпустили на свободу в 100 лет",
        ],
        absurd: [
          "Война эму 1932: Австралия официально объявила войну эму, послала армию с пулемётами. За месяц уничтожено 2500 птиц из 20 000. Армия отступила. Эму победили. Военный министр официально признал поражение от птиц",
          "Тюльпаномания 1637: луковица тюльпана стоила как 10 домов в Амстердаме. Люди продавали имущество ради цветка. Рынок рухнул за 3 дня. Первый финансовый пузырь в истории — и никто не понял как это случилось",
          "Великая война за свиней 1859: американский солдат застрелил британскую свинью на острове Сан-Хуан. Обе страны прислали войска. Противостояние длилось 13 лет. Жертв: одна свинья",
          "Вторжение кроликов в Австралию: 24 кролика завезли в 1859. К 1920 году — 10 миллиардов особей. Построили стену 3256 км — самый длинный забор в мире. Кролики обошли его за год",
          "Пьяный слон, Мичиган 1856: слон цирка выпил несколько вёдер виски, вырвался на свободу, разгромил три квартала. Суд Мичигана официально приговорил слона к смерти. Расстреляли из пушки",
        ],
        ancient: [
          "Клеопатра предана братом: в 18 лет собственный 10-летний брат-муж изгнал её из дворца. Она не убежала — завернулась в ковёр, тайно проникла к Цезарю, завоевала его за одну ночь и вернулась царицей",
          "Гелиогабал — 14-летний безумный император: запер сенаторов на банкете и спустил тысячи розовых лепестков с потолка пока они задыхались. Правил 4 года — убит собственной преторианской гвардией",
          "Спартак 73-71 до н.э.: один беглый гладиатор из Капуи. Через год — 120 000 человек. Рим отправил 6 легионов. Победили только предательством — после двух лет поражений подряд. 6000 рабов распяли вдоль Аппиевой дороги",
          "Нерон и пожар Рима 64 н.э.: не только не поджигал — организовал крупнейшую в истории Рима гуманитарную помощь. Открыл дворцы для беженцев, строил временные рынки. Христиане стали удобным виновником для сенаторов которые хотели его свергнуть",
          "Карфагенские топхеты: финикийцы приносили в жертву детей богу Молоху — в бронзовых руках нагретого идола. Раскопки 1921 года: 20 000 урн с детскими костями. Историки до сих пор спорят: жертвоприношение или кладбище мертворождённых",
        ],
      };

      const shuffled = <T>(arr: T[]): T[] => {
        const copy = [...arr];
        for (let i = copy.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
      };

      const randomSeed = Math.floor(Math.random() * 1000000);

      // Ротация мирового региона для не-российских категорий — меняет 60% тем каждый батч
      // Россия/СССР — всегда в обязательных категориях russia_dark + russia_hero (8 тем)
      const REGION_POOL = [
        "Азия (Китай, Япония, Индия, Корея, Юго-Восточная Азия) — любая эпоха",
        "Ближний Восток, Персия и Северная Африка — любая эпоха",
        "Западная и Южная Европа — 14–19 века",
        "Северная и Южная Америка — до 1950 года",
        "Африка южнее Сахары и Океания — любая эпоха",
        "Любой регион — 20 век (не Вторая мировая, не Холокост)",
        "Скандинавия, Арктика и Северные народы — любая эпоха",
        "Древний мир: Египет, Греция, Рим, Месопотамия — до 500 н.э.",
      ];
      // Russia/USSR is now ALWAYS mandatory (2 dedicated categories = 8 topics)
      // World region rotates for non-Russian categories
      const regionFocus = REGION_POOL[randomSeed % REGION_POOL.length];

      // Ротация акцента внутри категорий — меняет «угол» генерации каждый раз
      const CATEGORY_EMPHASIS_POOL = [
        "Особый акцент: sacred + conspiracy + dark_everyday. Истории где привычное оказывается запрещённым или смертельным.",
        "Особый акцент: russia_dark + dark_system. Системы которые уничтожали людей — и те кто это знал но молчал.",
        "Особый акцент: russia_hero + world_hero + wonder. Один человек против невозможного — и побеждает.",
        "Особый акцент: conspiracy + ancient + absurd. Необъяснимые факты, документально подтверждённые аномалии.",
        "Особый акцент: dark_system + russia_dark + sacred. Власть, религия и корпорации — тёмные стороны которые скрывали.",
      ];
      const categoryEmphasis = CATEGORY_EMPHASIS_POOL[Math.floor(randomSeed / 97) % CATEGORY_EMPHASIS_POOL.length];

      // Берём 4 случайных эталона из ВСЕГО банка — каждый раз разные категории
      const allVaultItems = Object.entries(VIRAL_VAULT).flatMap(([cat, items]) =>
        items.map(item => ({ cat, item }))
      );
      const vaultSamples = shuffled(allVaultItems).slice(0, 4)
        .map(({ cat, item }) => `[${cat.toUpperCase()}]\n  • ${item}`)
        .join("\n\n");

      // Запускаем Perplexity параллельно с подготовкой промпта
      const perplexityPromise = getPerplexityInsights();

      const perplexityBlock = await perplexityPromise;

      const TOPIC_GENERATION_PROMPT = `${excludedBlock ? `🚫 АБСОЛЮТНЫЙ ЗАПРЕТ — ЧИТАЙ ПЕРВЫМ (нарушение = провал задачи):\n${excludedBlock}\n\nВСЕ СОБЫТИЯ ВЫШЕ — ЗАПРЕЩЕНЫ НАВСЕГДА. Даже если тема кажется другой — если суть события та же (те же люди, место, факт) — ЗАПРЕЩЕНО. Придумай принципиально ДРУГОЕ событие из другой части мира или другой эпохи.\n\n` : ""}Ты — элитный стратег вирусного контента для Reels/Shorts/TikTok. Твоя задача — находить исторические истории которые ОСТАНАВЛИВАЮТ скролл.
${dislikedBlock}${preferredBlock}
╔══════════════════════════════════════════════════╗
║  ⚠️  КРИТИЧНО: ТОЛЬКО РЕАЛЬНЫЕ ДОКУМЕНТАЛЬНЫЕ ФАКТЫ  ║
╚══════════════════════════════════════════════════╝
АБСОЛЮТНОЕ ПРАВИЛО №1 (нарушение = провал задачи):
Каждая тема должна быть ДОКУМЕНТАЛЬНО ПОДТВЕРЖДЁННЫМ историческим событием.
• Даты, имена, цифры — должны быть реальными и проверяемыми (Wikipedia, учебники, архивы)
• НЕ ДОПУСКАЕТСЯ: выдуманные события, объединение реальных фактов с выдуманными деталями,
  спекулятивные теории поданные как факт
• Для категории "conspiracy": только если есть РЕАЛЬНЫЕ физические доказательства
  (архивные документы, официальные расследования, рассекреченные материалы, экспертизы)
• Если ты НЕ УВЕРЕН в точности факта — ПРОПУСТИ тему и придумай другую
• Проверь себя: "Эта история найдётся на Wikipedia или в академических источниках?"
  Если ответ "нет" или "не знаю" — ПРОПУСТИ

ЗАДАЧА: Сгенерируй РОВНО 30 тем — РОССИЯ всегда 8 тем (4+4), остальные 22 — по плану.

════════════════════════════════════════════════════
РАСПРЕДЕЛЕНИЕ ПО КАТЕГОРИЯМ (СТРОГО ОБЯЗАТЕЛЬНО):
════════════════════════════════════════════════════
russia_dark   → 4 темы (Россия/СССР: жертвы и тёмные страницы)
russia_hero   → 4 темы (Россия/СССР: герои, победы, неожиданные повороты)
sacred        → 4 темы (САМАЯ ВИРУСНАЯ — религия, мифы, запреты, табу)
dark_system   → 3 темы (корпорации/империи/государства уничтожающие людей)
dark_everyday → 3 темы (тёмная или неожиданная история обычных вещей/фраз)
conspiracy    → 3 темы (документально подтверждённые загадки и тайны)
world_hero    → 3 темы (один человек + невозможное + последствие для мира)
wonder        → 3 темы (чудо, тепло, умиление — позитивный баланс)
absurd        → 3 темы (исторический WTF — звучит как выдумка, но реальность)
ИТОГО = 30 тем

МИРОВОЙ РЕГИОН этого батча (для non-Russia категорий): ${regionFocus}
Не менее 12 из 22 мировых тем должны быть из этого региона. Остальные — свободно.

ПЕРСОНАЛЬНЫЕ ИСТОРИИ (ОБЯЗАТЕЛЬНО — минимум 8 из 30 тем):
О КОНКРЕТНОМ ЧЕЛОВЕКЕ, не об абстрактном событии.
Формат: «Один человек + невозможное/невероятное действие + последствие для мира».
Примеры структуры (НЕ копируй, придумай другие):
• Врач одним решением спас тысячи — и узнал об этом через 30 лет
• Крестьянка отказалась покинуть зону отчуждения — суд встал на её сторону
• Один офицер нарушил приказ — предотвратил ядерную войну
Требования: конкретная роль или имя + одно конкретное действие + измеримое последствие.

АКЦЕНТ ЭТОГО БАТЧА: ${categoryEmphasis}

Seed: ${randomSeed}
${perplexityBlock}

═══════════════════════════════════════════════════
VIRAL GOLD VAULT — ТОЛЬКО УРОВЕНЬ КАЧЕСТВА (НЕ темы для копирования!)
═══════════════════════════════════════════════════
⚠️ КРИТИЧЕСКИ ВАЖНО: ЭТИ ПРИМЕРЫ ЗАПРЕЩЕНО ИСПОЛЬЗОВАТЬ КАК ТЕМЫ.
Они показывают ФОРМАТ и УРОВЕНЬ конкретики — НЕ являются вдохновением для тем.
НЕ генерируй темы про: Minamata/ртуть, Radium Girls/свинец, K-19/Хирошима, Хатико/собака/верность,
Пингвин Динхо/рыбак, кольцо в моркови, Черепаха Диего, Зубры 1927, Кольская скважина,
Содом и Гоморра, Николас Уинтон/дети из Праги — они уже использованы как ПРИМЕРЫ КАЧЕСТВА.
Изучи ТОЛЬКО структуру: как подан факт, какие цифры, какой поворот — и найди ДРУГИЕ малоизвестные истории.

${vaultSamples}

════════════════════════════════════════════════════
МЕХАНИКА ВИРУСНОСТИ — ПОЧЕМУ ИСТОРИИ ЗАЛЕТАЮТ:
════════════════════════════════════════════════════
Анализ топ-видео с суммарным охватом 15+ млн выявил ОДНУ общую черту победителей — не тему,
а ЭМОЦИОНАЛЬНЫЙ МЕХАНИЗМ. Тема сама по себе не делает видео вирусным. Делает это структура:

✅ РАБОТАЕТ — история вызывает одну из этих эмоций:
  • КОГНИТИВНЫЙ ДИССОНАНС — то что ты думал, оказывается неправдой ("это была не X, а Y")
  • ПРАВЕДНЫЙ ГНЕВ — кто-то должен был это знать, но от нас скрыли
  • МЫ vs ОНИ — зритель мгновенно понимает чья он сторона: слабый vs сильный, народ vs власть
  • НАРУШЕНИЕ ТАБУ — произошло то, о чём не говорят вслух, но все думают
  • ВОСХИЩЕНИЕ НЕВОЗМОЖНЫМ — это не могло произойти, но произошло

❌ НЕ РАБОТАЕТ — история просто интересная:
  • "Любопытный факт о Древнем Риме" → нет эмоции, нет реакции
  • "Как жили люди в средневековье" → нет парадокса, нет вовлечённости
  • Красивая история без конфликта или противоречия

ВЫВОД: Ищи не "интересные темы" — ищи темы где есть СТРУКТУРНЫЙ ПАРАДОКС.
Этот парадокс может быть в ЛЮБОЙ области: медицина, природа, экономика, война, наука,
повседневная жизнь, власть — неважно. Важен механизм, не тема.

════════════════════════════════════════════════════
8 ФОРМУЛ ВИРУСНЫХ ЗАГОЛОВКОВ:
════════════════════════════════════════════════════
① ПАРАДОКС+ТАБУ: "Произошло [нарушение негласного правила] → [последствие которое нельзя было ожидать]"
   ✓ "Их уничтожили, когда они возжелали ангелов"
   ✓ "Врач который спас 100 000 детей — умер в психиатрической больнице"
② ВОПРОС-ПАРАДОКС: "Почему [мощная сторона] боялась [заведомо слабого]?"
   ✓ "Почему крупнейшая империя боялась одного безоружного монаха"
   ✓ "Почему США засекретили данные о стаде обычных коров"
③ ПРЕДАТЕЛЬСТВО: "[Кому доверяли больше всех] предал [в самый важный момент]"
   ✓ "Главного конструктора советской ракеты сдали свои же коллеги"
④ АНТИТЕЗИС: "Это выглядело как [ожидаемое] — но было [шокирующим противоположным]"
   ✓ "Это была не ностальгия. Это была подготовка к концу света."
   ✓ "Он не спасал жизни. Он продавал их. И получил за это медаль."
⑤ МРАЧНАЯ ИНТРИГА: "[Конкретная точка отсчёта], после которой [метафора необратимого]"
   ✓ "23 февраля, день когда горы потеряли свой голос"
   ✓ "В тот день завод закрылся. 40 лет его никто не открывал. Внутри нашли кое-что странное."
⑥ ЗАГАДКА-ДОКУМЕНТ: "[Задокументированный факт] — который официально не существует"
   ✓ "Колонна идёт с 80-х, но её нет ни в одном архиве"
   ✓ "Этот остров есть на картах 1600-х годов. Его никогда не существовало."
⑦ ПРОВОКАЦИОННОЕ УТВЕРЖДЕНИЕ: "Это [неожиданная характеристика чего-то привычного] которое [масштабное последствие]"
   ✓ "Это памятник жадности, который чуть не уничтожил Америку"
   ✓ "Это был самый мирный договор в истории. Он убил 20 миллионов человек."
⑧ ШОКОВАЯ ЗАВЯЗКА: "[Действие которое кажется невозможным] — и это только начало"
   ✓ "Они ждали годы в тени, чтобы убить одного человека"
   ✓ "Она отказалась от трона четырежды. На пятый раз её казнили."

Используй эти формулы как шаблон заголовка — заменяй скобки конкретикой своей темы.

════════════════════════════════════════════════════
5 КРИТЕРИЕВ ВИРУСНОСТИ (ВСЕ ДОЛЖНЫ ПРИСУТСТВОВАТЬ):
════════════════════════════════════════════════════
1. СТРУКТУРНЫЙ ПАРАДОКС: в истории есть противоречие между ожидаемым и реальным
   ✓ "Человек который изобрёл противогаз — погиб от отравления газом"
   ✗ "Интересный факт о химическом оружии"

2. КОНКРЕТИКА УБИВАЕТ АБСТРАКЦИЮ: цифры, имена, даты, места — всегда
   ✓ "12 000 погибших за 4 дня. Власти назвали это 'необычным туманом'"
   ✗ "Много людей погибло от загрязнения воздуха"

3. ЭМОЦИОНАЛЬНАЯ СТОРОНА — зритель должен знать за кого он болеет:
   слабый vs сильный / жертва vs система / одиночка vs толпа / правда vs ложь
   ✓ "Один учёный знал правду. Его уволили. 40 лет спустя оказалось, что он был прав."
   ✗ "Правительство приняло решение о реорганизации."

4. ВИЗУАЛЬНЫЙ ПОТЕНЦИАЛ: история которую можно показать в 15-20 ярких кадрах
5. TWIST ФИНАЛ: последний факт переворачивает всё сказанное до него

════════════════════════════════════════════════════
РАСШИРЕННЫЙ ЧЁРНЫЙ СПИСОК (НЕ ИСПОЛЬЗОВАТЬ ВООБЩЕ):
════════════════════════════════════════════════════
ЗАЕЗЖЕННЫЕ ДО ДЫР — знает каждый, сделано тысячу раз:
Чернобыль, Титаник, Помпеи, Гитлер/Нацистская Германия, Холокост (в целом),
перевал Дятлова, Бермудский треугольник, Атлантида,
Сталин (в целом), Ленин, Наполеон Ватерлоо,
Юлий Цезарь, Александр Македонский, Леонардо да Винчи,
Никола Тесла vs Эдисон, Колизей гладиаторы, Спарта 300 спартанцев,
Дезмонд Досс (Hacksaw Ridge — голливудский фильм!),
Взрыв в Галифаксе, Бостонская резня, Площадь Тяньаньмэнь (в целом),
История Амелии Эрхарт, Тунгусский метеорит, Призрак корабля Flying Dutchman,
Тамам Шуд, Комната 17 в отеле Сесил (Элиза Лам — слишком популярно)

МОЖНО С НОВЫМ УГЛОМ (не банальный пересказ):
Клеопатра — ТОЛЬКО через угол предательства её 10-летним братом (реальный конкурент получил 1.5М просм!)
Распутин — ТОЛЬКО если есть нераскрытый новый угол (не "его убийство"), например связь с разведкой

НЕ БОЛЕЕ 30% тем про смерть/убийства!

════════════════════════════════════════════════════
РЕАЛЬНЫЕ ДАННЫЕ — ХУКИ ИЗ ТОП-ВИДЕО КОНКУРЕНТОВ:
════════════════════════════════════════════════════
Это НАСТОЯЩИЕ первые фразы видео которые набрали 1–3.4 млн просмотров.
Изучи структуру хука — именно ТАК начинаются вирусные видео:

→ 3.4М: "Их уничтожили, когда они возжелали ангелов." [пауза перед объяснением]
→ 1.5М: "Самую могущественную женщину в истории предал её же десятилетний брат."
→ 1.3М: "После смерти царя Фёдора Иоанновича, Русь погрузилась во мрак смуты."
→ 1.2М: "Давай честно. Это единственная теория заговора, которую историки просто не могут объяснить."
→ 1М:   "Почему в СССР считали опасным не оружие и не армию, а обычный намаз?"
→ 843к: "Нас учили, что наркотики толкают бандиты. Но что, если дилер — это целая империя?"
→ 409к: "Самые нежные духи в истории создал человек, который жил в мире без единого запаха."

ПАТТЕРН ХУКА: [неожиданный контраст] или [вопрос-парадокс] или [провокационное переосмысление]
Первое предложение должно создавать когнитивный диссонанс — зритель не может НЕ досмотреть.

════════════════════════════════════════════════════
9 КАТЕГОРИЙ (ОБЯЗАТЕЛЬНОЕ РАСПРЕДЕЛЕНИЕ — 30 тем):
════════════════════════════════════════════════════

1. "russia_dark" — ★ РОССИЯ/СССР: ТЁМНЫЕ СТРАНИЦЫ [400к–1.3М на реальных видео]
   ОБЯЗАТЕЛЬНО 4 ТЕМЫ. Только задокументированные события.
   Формула: [известная фигура или официальный образ] + [скрытый ужас за фасадом] + [система покрывала]
   Хук-шаблон: "Самый [прилагательное] [X] в истории России [делал благочестивое] — но за стенами..."
   Лучшее: палачи в образе святых (Салтычиха), сумасшедшие правители (Распутин), 
   советские фальсификации (Ежов, Катынь), тихие трагедии которые замалчивали (Новочеркасск)
   Строго документально: реальные имена, реальные суды/расследования, реальные архивы
   → РОВНО 4 темы, structure_type: "russia_dark"

2. "russia_hero" — ★ РОССИЯ/СССР: ГЕРОИ И ПОБЕДЫ [1.3М на Минине, 360к на 8 марта]
   ОБЯЗАТЕЛЬНО 4 ТЕМЫ. Только задокументированные события.
   Формула: [катастрофа/беспросветность] → [один обычный человек поднимается] → [невозможный результат]
   Хук-шаблон: "Когда [катастрофа], никто не верил. Но [один человек из народа] сделал невозможное."
   Лучшее: народные герои (Минин), военные развилки (Петров 1983), социальные победы (8 марта 1917),
   люди которых потом забыли или наказали за подвиг
   Строго документально: реальные люди, реальные события, реальные последствия
   → РОВНО 4 темы, structure_type: "russia_hero"

3. "sacred" — ★★★ РЕЛИГИЯ, МИФЫ И ЗАПРЕТЫ [РЕКОРД 3.4М просмотров — Содом и Гоморра!]
   ОБЯЗАТЕЛЬНО 4 ТЕМЫ. Самая вирусная категория — не религиозные факты, а парадокс с сакральным.
   Формула: [известный религиозный символ/событие] + [неожиданный реальный факт] + [когнитивный диссонанс]
   Хук-шаблон: "Их уничтожили, когда они [действие которого никто не ожидал]."
   Лучшее: библейские события с реальными археологическими свидетельствами, государство vs вера,
   табу которое нарушили с последствиями, религиозные мифы оказавшиеся правдой или ложью
   Любая религия, любая эпоха. Строго: никаких выдумок — только задокументированные факты.
   → РОВНО 4 темы, structure_type: "sacred"

4. "dark_system" — СИСТЕМНОЕ ПРЕСТУПЛЕНИЕ: корпорация/государство/империя уничтожает людей [843к]
   Ключевое: виновник — СИСТЕМА, не отдельный злодей. И система знала что делала.
   Формула: [невинная вещь/процесс] → [система намеренно убивала/скрывала] → [масштаб жертв]
   Хук-шаблон: "Не пулями. Не войной. [Чем именно — неожиданный ответ]."
   Лучшее: корпоративные тайны (табак + врачи), колониальные схемы (опиум), 
   государственные эксперименты на людях, индустриальные катастрофы которые замалчивали
   → 3 темы, structure_type: "dark_system"

5. "dark_everyday" — ТЁМНАЯ ИСТОРИЯ ОБЫЧНЫХ ВЕЩЕЙ [200к на "До свадьбы заживёт"]
   Формула: [знакомая всем вещь/фраза/традиция] + [шокирующее происхождение или история]
   Хук-шаблон: "Думаешь, [знакомая вещь] — это просто [привычное объяснение]? На самом деле..."
   Лучшее: фразы с тёмным происхождением, моды которые убивали (мышьяк в красителях),
   продукты с шокирующей историей (Кока-кола, табак), медицина которая калечила
   Строго документально: реальные исторические факты, реальная этимология, реальные случаи.
   → 3 темы, structure_type: "dark_everyday"

6. "conspiracy" — ДОКУМЕНТАЛЬНО ПОДТВЕРЖДЁННЫЕ ТАЙНЫ [1.2М на "теорию которую история не объясняет"]
   СТРОГО: только темы с РЕАЛЬНЫМИ физическими доказательствами — не домыслы, а факты.
   Формула: [задокументированный факт №1] + [задокументированный факт №2] + [официальная наука не объясняет]
   Хук-шаблон: "Три независимых источника описали одно. Официальная наука молчит уже X лет."
   Лучшее: археологические артефакты опережающие эпоху (Антикитер), 
   необъяснённые сигналы из космоса (WOW!-сигнал), исчезновения с задокументированными уликами
   → 3 темы, structure_type: "conspiracy"

7. "world_hero" — ОДИН ЧЕЛОВЕК ПРОТИВ МИРА: личность которая изменила историю [200к–843к]
   Формула: [ничтожная отправная точка] → [одно невозможное решение] → [последствия для миллионов]
   Хук-шаблон: "[Он/она] начал[а] как [унизительный статус]. Закончил[а] как [невозможный итог]."
   Лучшее: герои начавшие с нуля (Чингисхан, Удзэ Тянь), невидимые спасители (Уинтон, Сендлер),
   люди принявшие одно решение изменившее миллионы судеб
   Любая страна, любая эпоха (НЕ Россия — для России есть russia_hero)
   → 3 темы, structure_type: "world_hero"

8. "wonder" — БЫТОВОЕ ЧУДО: истории с реакцией "аааааа!" [аудитория: все возрасты]
   ЭТО НЕ: война, смерти, героизм ценой жизни, тяжёлые темы
   ЭТО ДА: потерянная вещь нашлась через 30–50 лет невероятным способом,
           животное которое преодолело невозможное расстояние чтобы вернуться,
           вид спасённый от вымирания одним человеком или командой,
           незнакомцы объединённые случайным предметом в публичном месте
   Хук-шаблон: "[Потеря/Разлука] — через [X лет/км] — [Невероятное возвращение/находка]"
   Тон: тёплый, восторженный, улыбка-сквозь-удивление. Строго документально — реальные истории.
   → 3 темы, structure_type: "wonder"

9. "absurd" — ИСТОРИЧЕСКИЙ WTF: звучит как выдумка, но 100% реально [стабильно 200к+]
   Лучшее: нелепые войны (эму, свиньи), абсурдные решения с огромными последствиями,
   животные которые изменили историю, официальные постановления которые звучат как анекдот
   Строго: только задокументированные события (официальные источники, газеты эпохи, архивы)
   Хук-шаблон: "[Страна/организация] официально [абсурдное решение]. И это изменило [всё]."
   → 3 темы, structure_type: "absurd"

════════════════════════════════════════════════════
ФОРМАТ ОТВЕТА — JSON (РОВНО 27 элементов):
════════════════════════════════════════════════════
Каждая тема ОБЯЗАТЕЛЬНО содержит hook и moral — это не опционально.

ПРАВИЛА hook (первые 3 секунды видео):
• НЕ начинать с имени персонажа или с года
• Должен содержать конфликт или парадокс
• Заканчивается на незакрытом напряжении — зритель ДОЛЖЕН хотеть узнать что дальше
• Примеры уровня: "Медицинская комиссия запретила ему оперировать. Он продолжил. За 35 лет — 12 000 спасённых."
               "300 инженеров, правительство и корпорация — против одной 14-летней девочки с тетрадкой."

ПРАВИЛА moral (последняя фраза видео):
• Универсальный афоризм или вывод — не просто итог событий
• Именно ради него люди ставят лайк и пересылают
• Примеры уровня: "Абсолютная власть не просто развращает — расчеловечивает."
               "Государство не боится учёных. Оно боится тех, кто оказывается прав."
               "Иногда единственный человек который видит правду — тот кому нечего терять."

════════════════════════════════════════════════════
ПРАВИЛА ЗАГОЛОВКА — КРИТИЧЕСКИ ВАЖНО:
════════════════════════════════════════════════════
ЗАПРЕЩЕНО (немедленно отклоняется):
  ✗ "Калигула — лошадь сенатор Рима"      ← имя + ярлык из 3-5 слов
  ✗ "К-19 — смерть за реактор"            ← объект + краткий итог
  ✗ "Карфаген — Рим стёр город"           ← название + факт
  ✗ "Остров Назино — Сталинский ад"       ← место + ярлык
ОБЯЗАТЕЛЬНО:
  ✓ Конфликт или парадокс видны с первых 5 слов
  ✓ НЕ начинается с имени человека или топонима
  ✓ Создаёт незакрытое напряжение — зритель ДОЛЖЕН хотеть узнать что дальше
  ✓ Примеры ХОРОШО: "Римский император провозгласил коня сенатором — и никто не возразил"
                     "7 моряков вошли в аварийный реактор зная что не выйдут"
                     "СССР создал антибиотик лучше пенициллина — и засекретил его на 30 лет"

{
  "topics": [
    {
      "title": "Конфликт или парадокс с первых 5 слов. БЕЗ 'Имя — ярлык' формата. Минимум 10 слов.",
      "fingerprint": "регион, период, суть_события — 10-15 слов. Пример: 'Австралия, 1932, армия потратила 10000 патронов против эму и проиграла'. Или: 'Япония/Маньчжурия, 1937-1945, биологические эксперименты над людьми, США дали иммунитет'. Используется для исключения повторов.",
      "hook": "Первые 3 секунды видео. Конфликт или парадокс. Незакрытое напряжение. НЕ начинать с имени/года.",
      "description": "1-2 коротких предложения, максимум 120 символов. Конкретные цифры, дата, место.",
      "moral": "Последняя фраза видео — универсальный афоризм. Ради него ставят лайк.",
      "key_facts": ["факт+цифра", "самое шокирующее", "финальный twist"],
      "viral_potential": 5,
      "structure_type": "russia_dark",
      "atmosphere": "dark",
      "why_viral": "3-5 слов: злость/шок/восхищение"
    }
  ]
}

structure_type: ТОЧНО одно из: "russia_dark","russia_hero","sacred","dark_system","dark_everyday","conspiracy","world_hero","wonder","absurd"
atmosphere: "dark","mysterious","tense","inspiring","absurd","funny","triumphant","epic","sacred","warm","hopeful"

СЧЁТЧИК ОБЯЗАТЕЛЕН:
russia_dark=4, russia_hero=4, sacred=4, dark_system=3, dark_everyday=3, conspiracy=3, world_hero=3, wonder=3, absurd=3
ИТОГО = 30 тем. Верни ТОЛЬКО JSON.`;

      let content = "";

      if (provider === "openai") {
        // ── OpenAI GPT-4o path ──────────────────────────────────────────────
        const openaiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
        const gptModel = "gpt-4o";
        let gptResponse: any;
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            gptResponse = await openaiClient.chat.completions.create({
              model: gptModel,
              max_tokens: 8000,
              temperature: 1.0,
              messages: [{ role: "user", content: TOPIC_GENERATION_PROMPT }],
            });
            console.log(`[TopicGen/OpenAI] Success model=${gptModel} attempt=${attempt} tokens=${gptResponse.usage?.completion_tokens}`);
            break;
          } catch (err: any) {
            if (attempt < 3) {
              console.log(`[TopicGen/OpenAI] Error attempt ${attempt}/3, retry in ${attempt * 3}s: ${err.message}`);
              await new Promise(r => setTimeout(r, attempt * 3000));
            } else {
              throw err;
            }
          }
        }
        content = gptResponse?.choices?.[0]?.message?.content?.trim() || "";
      } else {
        // ── Claude path (default) with GPT-4o fallback on credit error ─────
        console.log(`[TopicGen] DB fingerprints: ${dbFingerprints.length}/total=${historyRows.length} (using 150 most recent), excluded titles: ${allExcluded.length}`);
        if (dbFingerprints.length > 0) {
          console.log(`[TopicGen] Exclusion preview (first 3 fingerprints):\n${dbFingerprints.slice(0,3).map(f=>`  • ${f}`).join('\n')}`);
        }
        let response: any;
        let claudeFailed = false;
        // Sonnet first for topic generation — 30 topics exceed Haiku's 8K token limit
        const modelsToTry = ["claude-sonnet-4-6", "claude-haiku-4-5"];
        let modelUsed = modelsToTry[0];
        outerLoop:
        for (const model of modelsToTry) {
          modelUsed = model;
          for (let attempt = 1; attempt <= 3; attempt++) {
            try {
              response = await anthropic.messages.create({
                model,
                max_tokens: model.includes("haiku") ? 8000 : 16000,
                temperature: 1.0,
                messages: [{ role: "user", content: TOPIC_GENERATION_PROMPT }],
              }, { timeout: 300000 }); // 5-minute timeout
              if (response.stop_reason === "max_tokens") {
                console.warn(`[TopicGen] WARNING: response truncated by max_tokens! model=${model} — trying next model`);
                break; // try next model (Haiku → skip, Sonnet already at 16k)
              }
              console.log(`[TopicGen] Success with model=${model} attempt=${attempt} stop_reason=${response.stop_reason} output_tokens=${response.usage?.output_tokens}`);
              break outerLoop;
            } catch (err: any) {
              const isOverloaded = err?.status === 529 || err?.message?.includes("overloaded") || err?.message?.includes("Overloaded");
              const isLowBalance = err?.message?.includes("credit balance") || err?.message?.includes("Your credit balance");
              if (isLowBalance) {
                console.warn(`[TopicGen] Claude credit balance too low — falling back to GPT-4o`);
                claudeFailed = true;
                break outerLoop;
              }
              if (isOverloaded && attempt < 3) {
                console.log(`[TopicGen] ${model} overloaded, retry ${attempt}/3 in ${attempt * 3}s...`);
                await new Promise(r => setTimeout(r, attempt * 3000));
                continue;
              }
              if (isOverloaded) {
                console.log(`[TopicGen] ${model} exhausted, trying next model...`);
                break;
              }
              throw err;
            }
          }
        }

        if (!response) throw new Error("All Claude models overloaded");
        content = response.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
      }

      // Extract JSON - handle markdown code blocks and both object/array formats
      const stripped = content.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();

      let topicsArr: any[] = [];
      let parsedOk = false;

      // Helper: try to parse as {topics:[]} or plain array, return array or null
      const tryParse = (s: string): any[] | null => {
        try {
          const d = JSON.parse(s);
          if (Array.isArray(d) && d.length > 0) return d;
          if (d && Array.isArray(d.topics) && d.topics.length > 0) return d.topics;
        } catch {}
        return null;
      };

      // 1. Try direct parse of the stripped string
      const direct = tryParse(stripped);
      if (direct) { topicsArr = direct; parsedOk = true; }

      // 2. Extract the outermost {...} using a bracket scanner (handles greedy regex issues)
      if (!parsedOk) {
        const start = stripped.indexOf("{");
        if (start !== -1) {
          let depth = 0;
          let end = -1;
          for (let i = start; i < stripped.length; i++) {
            if (stripped[i] === "{") depth++;
            else if (stripped[i] === "}") { depth--; if (depth === 0) { end = i; break; } }
          }
          if (end !== -1) {
            const result = tryParse(stripped.slice(start, end + 1));
            if (result) { topicsArr = result; parsedOk = true; }
          }
        }
      }

      // 3. Extract the outermost [...] using a bracket scanner
      if (!parsedOk) {
        const start = stripped.indexOf("[");
        if (start !== -1) {
          let depth = 0;
          let end = -1;
          for (let i = start; i < stripped.length; i++) {
            if (stripped[i] === "[") depth++;
            else if (stripped[i] === "]") { depth--; if (depth === 0) { end = i; break; } }
          }
          if (end !== -1) {
            const result = tryParse(stripped.slice(start, end + 1));
            if (result) { topicsArr = result; parsedOk = true; }
          }
        }
      }

      // 4. Try truncation recovery — find all complete topic objects via }] boundary
      if (!parsedOk) {
        try {
          // Find the last fully-closed topic object before truncation
          const topicsStart = stripped.indexOf('"topics"');
          const arrStart = topicsStart !== -1 ? stripped.indexOf("[", topicsStart) : stripped.indexOf("[");
          if (arrStart !== -1) {
            // Walk back from end to find last complete object close
            let lastGoodEnd = -1;
            let depth = 0;
            let inString = false;
            let escape = false;
            for (let i = arrStart + 1; i < stripped.length; i++) {
              const c = stripped[i];
              if (escape) { escape = false; continue; }
              if (c === "\\") { escape = true; continue; }
              if (c === '"') { inString = !inString; continue; }
              if (inString) continue;
              if (c === "{") depth++;
              else if (c === "}") { depth--; if (depth === 0) lastGoodEnd = i; }
            }
            if (lastGoodEnd !== -1) {
              const repaired = stripped.slice(arrStart, lastGoodEnd + 1) + "]";
              const arr = JSON.parse(repaired);
              if (Array.isArray(arr) && arr.length > 0) { topicsArr = arr; parsedOk = true; console.log(`[TopicGen] Recovered ${arr.length} topics from truncated JSON`); }
            }
          }
        } catch {}
      }

      if (!parsedOk || topicsArr.length === 0) {
        console.error("No valid JSON found in Claude response. Full content length:", content.length, "First 200 chars:", content.slice(0, 200));
        return res.json({ success: false, message: "AI did not return valid JSON", topics: getFallbackTopics(allExcluded) });
      }

      // Validate and sanitize each topic
      // NEW category system — only these 9 types are valid
      const NEW_VALID_TYPES = ["russia_dark", "russia_hero", "sacred", "dark_system", "dark_everyday", "conspiracy", "world_hero", "wonder", "absurd"];
      // Legacy remap: old types → new types (in case Claude uses old values)
      const LEGACY_REMAP: Record<string, string> = {
        shock: "dark_system", hero: "world_hero", mystery: "conspiracy",
        triumph: "russia_hero", dark_power: "russia_dark", ancient: "absurd",
      };
      const sanitized = topicsArr
        .filter((t: any) => t && typeof t === "object" && t.title && t.structure_type)
        .map((t: any) => {
          const rawType = String(t.structure_type);
          const resolvedType = NEW_VALID_TYPES.includes(rawType)
            ? rawType
            : (LEGACY_REMAP[rawType] || "dark_system");
          return {
            title: String(t.title).slice(0, 200),
            fingerprint: String(t.fingerprint || "").slice(0, 400),
            hook: String(t.hook || "").slice(0, 400),
            description: String(t.description || "").slice(0, 500),
            moral: String(t.moral || "").slice(0, 300),
            key_facts: Array.isArray(t.key_facts) ? t.key_facts.map((f: any) => String(f)) : [],
            viral_potential: Number(t.viral_potential) || 5,
            structure_type: resolvedType,
            atmosphere: String(t.atmosphere || "dark"),
            why_viral: String(t.why_viral || ""),
          };
        });

      console.log(`Topics generated: ${sanitized.length} items, types: ${sanitized.map((t: any) => t.structure_type).join(",")}`);
      if (sanitized.length > 0) {
        const sample = sanitized[0];
        console.log(`[TopicGen] Sample topic[0] hook="${sample.hook?.slice(0, 60)}" moral="${sample.moral?.slice(0, 60)}" fingerprint="${sample.fingerprint?.slice(0, 60)}"`);
      }

      // Post-generation dedup: remove topics that Claude generated despite the exclusion rule
      // Checks against DB titles (exact lower-case match) — catches Claude ignoring instructions
      const dbTitleSet = new Set(dbTitles.map(t => t.toLowerCase().trim()));
      const deduped = sanitized.filter((t: any) => {
        const tl = t.title.toLowerCase().trim();
        if (dbTitleSet.has(tl)) {
          console.log(`[TopicGen] DEDUP: removed "${t.title.slice(0, 60)}" (already in history)`);
          return false;
        }
        return true;
      });
      const dedupedCount = sanitized.length - deduped.length;
      if (dedupedCount > 0) console.log(`[TopicGen] Dedup removed ${dedupedCount} topics Claude generated despite exclusion`);
      const sanitizedFinal = deduped;

      if (sanitizedFinal.length === 0) {
        return res.json({ success: false, message: "No valid topics after sanitization", topics: getFallbackTopics(allExcluded) });
      }

      // Balance categories: ensure correct count per type, backfill from fallback if missing
      const TYPE_COUNTS: Record<string, number> = {
        russia_dark: 4, russia_hero: 4, sacred: 4,
        dark_system: 3, dark_everyday: 3, conspiracy: 3,
        world_hero: 3, wonder: 3, absurd: 3,
      };
      const ALL_TYPES = Object.keys(TYPE_COUNTS);
      const byType: Record<string, any[]> = {};
      for (const type of ALL_TYPES) byType[type] = [];
      for (const t of sanitizedFinal) {
        if (ALL_TYPES.includes(t.structure_type)) byType[t.structure_type].push(t);
      }

      // Identify which categories need backfilling
      const incompleteTypes = ALL_TYPES.filter(type => byType[type].length < TYPE_COUNTS[type]);
      if (incompleteTypes.length > 0) {
        console.log(`[TopicGen] Incomplete categories: ${incompleteTypes.map(t => `${t}(${byType[t].length}/${TYPE_COUNTS[t]})`).join(",")} — backfilling`);
        const fallbackAll = getFallbackTopics([...allExcluded, ...sanitizedFinal.map((t: any) => t.title)]);
        for (const type of incompleteTypes) {
          const needed = TYPE_COUNTS[type] - byType[type].length;
          const existingTitles = new Set(byType[type].map((t: any) => t.title));
          const fallbackForType = fallbackAll
            .filter((t: any) => t.structure_type === type && !existingTitles.has(t.title))
            .slice(0, needed);
          byType[type].push(...fallbackForType);
        }
      }

      // Take exactly TYPE_COUNTS[type] per category
      const balanced: any[] = [];
      for (const type of ALL_TYPES) {
        balanced.push(...byType[type].slice(0, TYPE_COUNTS[type]));
      }

      // BLOCKING save — must await so data is written before job completes
      // (non-blocking was causing data loss on server restarts)
      const historyItems = balanced
        .map((t: any) => ({
          title: String(t.title).slice(0, 300),
          fingerprint: String(t.fingerprint || t.title).slice(0, 400),
          structureType: String(t.structure_type || "shock").slice(0, 50),
        }));
      if (historyItems.length > 0) {
        try {
          await storage.saveTopicHistory(historyItems);
          console.log(`[TopicGen] ✓ Saved ${historyItems.length} topics to DB (${balanced.filter((t:any)=>t.fingerprint && t.fingerprint!==t.title).length} with AI fingerprint)`);
        } catch(saveErr: any) {
          console.warn("[TopicGen] Failed to save topic history:", saveErr.message);
        }
      }

      topicJobs.set(jobId, { status: "done", result: { success: true, topics: balanced }, createdAt: Date.now() });
    } catch (error: any) {
      console.error("Error generating topics:", error);
      const fallback = getFallbackTopics(allExcluded);
      topicJobs.set(jobId, { status: "done", result: { success: false, message: error.message || "Failed to generate topics", topics: fallback }, createdAt: Date.now() });
    }
    })();
  });

  app.get("/api/settings/status", async (_req, res) => {
    try {
      const hasKieKey = !!process.env.KIEAI_API_KEY;
      let credits: number | null = null;

      if (hasKieKey) {
        try {
          credits = await checkCredits();
        } catch {}
      }

      const services = [
        {
          id: "claude",
          name: "Claude AI",
          description: "Генерация сценариев",
          configured: !!process.env.CLAUDE_API_KEY,
          envKey: "CLAUDE_API_KEY",
        },
        {
          id: "openai",
          name: "OpenAI Whisper",
          description: "Анализ таймингов аудио",
          configured: !!process.env.OPENAI_API_KEY,
          envKey: "OPENAI_API_KEY",
        },
        {
          id: "kieai",
          name: "Kie.ai (Nano Banana)",
          description: "Генерация изображений",
          configured: hasKieKey,
          envKey: "KIEAI_API_KEY",
        },
        {
          id: "seedance",
          name: "Kie.ai (Seedance 1.5)",
          description: "Анимация видео (720p, 4с/кадр)",
          configured: hasKieKey,
          envKey: "KIEAI_API_KEY",
        },
        {
          id: "elevenlabs",
          name: "Kie.ai (ElevenLabs)",
          description: "Озвучка",
          configured: hasKieKey,
          envKey: "KIEAI_API_KEY",
        },
      ];

      res.json({ services, credits });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/generate-images", async (req, res) => {
    try {
      const parsed = projectIdSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request: projectId is required" });
      }

      const id = parsed.data.projectId;
      const forceRegenerate = req.body.forceRegenerate === true;
      const project = await storage.getProject(id);

      if (!project) {
        return res.status(404).json({ message: "Project not found" });
      }

      if (!project.scenario) {
        return res.status(400).json({ message: "Project has no scenario" });
      }

      if (project.status === "images_generating") {
        return res.status(409).json({ message: "Генерация изображений уже запущена" });
      }

      if (!process.env.KIEAI_API_KEY) {
        return res.status(400).json({ message: "KIEAI_API_KEY not configured" });
      }

      if (forceRegenerate) {
        await storage.updateProject(id, { status: "images_generating", images: [], mjVariants: {} });
        console.log(`[GenerateImages] Force regenerate: cleared existing images for project ${id}`);
      } else {
        await storage.updateProject(id, { status: "images_generating" });
      }

      const existing = await storage.getProductionStatus(id);
      if (existing) {
        await storage.updateProductionStatus(id, {
          status: "generating_images",
          progress: 0,
          currentStep: forceRegenerate ? "Перегенерация изображений с нуля..." : "Подготовка к генерации изображений...",
          imagesGenerated: 0,
          imagesDone: false,
          error: null,
        });
      } else {
        await storage.createProductionStatus({ projectId: id, status: "generating_images" });
        await storage.updateProductionStatus(id, { currentStep: "Подготовка к генерации изображений..." });
      }

      generateImagesProcess(id).catch((err) => {
        console.error("Image generation process error:", err);
      });

      res.json({ success: true, message: "Image generation started" });
    } catch (error: any) {
      console.error("Error starting image generation:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // ── Reset images: clear all images and return project to timings_ready ──
  app.post("/api/projects/:id/reset-images", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid project id" });
      const project = await storage.getProject(id);
      if (!project) return res.status(404).json({ message: "Project not found" });

      await storage.updateProject(id, { status: "timings_ready", images: [], mjVariants: {} });
      console.log(`[ResetImages] Cleared images for project ${id}, status → timings_ready`);

      res.json({ success: true, message: "Images cleared" });
    } catch (error: any) {
      console.error("Error resetting images:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // ── Recovery: poll existing Kie.ai task IDs to retrieve already-generated images ──
  app.post("/api/recover-images", async (req, res) => {
    try {
      const { projectId } = req.body;
      if (!projectId) return res.status(400).json({ message: "projectId is required" });
      const project = await storage.getProject(Number(projectId));
      if (!project) return res.status(404).json({ message: "Project not found" });

      const timings = (project.timings as any) || {};
      const imageTaskIds: Record<string, { id: string; type: "nb" | "mj" }> = timings.imageTaskIds || {};

      if (Object.keys(imageTaskIds).length === 0) {
        return res.json({ recovered: 0, message: "Нет сохранённых task ID для восстановления" });
      }

      const currentImages: string[] = (project.images as string[]) || [];
      const currentMjVariants: Record<string, string[]> = (project.mjVariants as any) || {};
      let recovered = 0;
      let pending = 0;
      let failed = 0;

      for (const [frameStr, { id: taskId, type }] of Object.entries(imageTaskIds)) {
        const frameIndex = Number(frameStr);
        // Skip frames that already have a valid image
        if (currentImages[frameIndex] && currentImages[frameIndex].startsWith("http")) continue;

        try {
          if (type === "mj") {
            const status = await checkMjTaskStatus(taskId);
            if (status.done && !status.failed && status.urls.length > 0) {
              // Persist MJ images to GCS
              const persistedUrls = await persistAllMjVariantsToGcs(status.urls, Number(projectId), frameIndex);
              currentImages[frameIndex] = persistedUrls[0];
              currentMjVariants[String(frameIndex)] = persistedUrls;
              recovered++;
              console.log(`[Recover] Frame ${frameIndex + 1} recovered from MJ task ${taskId}`);
            } else if (status.failed) {
              failed++;
            } else {
              pending++;
            }
          } else {
            const status = await checkNbTaskStatus(taskId);
            if (status.done && !status.failed && status.urls.length > 0) {
              currentImages[frameIndex] = status.urls[0];
              recovered++;
              console.log(`[Recover] Frame ${frameIndex + 1} recovered from NB task ${taskId}`);
            } else if (status.failed) {
              failed++;
            } else {
              pending++;
            }
          }
        } catch (e: any) {
          console.warn(`[Recover] Frame ${frameIndex + 1} task ${taskId} check failed:`, e.message);
          failed++;
        }
      }

      if (recovered > 0) {
        const successfulImages = currentImages.filter(u => u && u.startsWith("http"));
        const updateData: any = { images: currentImages };
        if (Object.keys(currentMjVariants).length > 0) updateData.mjVariants = currentMjVariants;
        if (successfulImages.length > 0) updateData.status = "images_ready";
        await storage.updateProject(Number(projectId), updateData);
      }

      res.json({
        recovered,
        pending,
        failed,
        total: Object.keys(imageTaskIds).length,
        message: recovered > 0
          ? `Восстановлено ${recovered} изображений!`
          : pending > 0
          ? `${pending} задач ещё в обработке, попробуй через минуту`
          : `Восстановить не удалось (${failed} ошибок)`,
      });
    } catch (e: any) {
      console.error("[Recover]", e);
      res.status(500).json({ message: e.message });
    }
  });

  app.post("/api/regenerate-image", async (req, res) => {
    try {
      const { projectId, frameIndex } = req.body;
      if (!projectId || frameIndex === undefined) {
        return res.status(400).json({ message: "projectId and frameIndex are required" });
      }

      const project = await storage.getProject(projectId);
      if (!project) {
        return res.status(404).json({ message: "Project not found" });
      }

      if (!process.env.KIEAI_API_KEY) {
        return res.status(400).json({ message: "KIEAI_API_KEY not configured" });
      }

      const images = (project.images as string[]) || [];
      const scenario = project.scenario as any;
      const allScenes = scenario?.scenes || [];
      const timings = project.timings as any;
      const timingFrames = timings?.frames || [];
      const hasFramePrompts = timings?.promptsGenerated && timingFrames.length > 0 && timingFrames[0]?.image_prompt;

      const enforceRules = (prompt: string): string => {
        // Replace overhead/bird's-eye compositions that destroy vertical framing
        prompt = prompt
          .replace(/\boverhead\s+(view|shot|perspective|angle)\b/gi, "dramatic close-up view")
          .replace(/\bbird['']?s[-\s]?eye\s+(view|shot|perspective)\b/gi, "dramatic eye-level view")
          .replace(/\btop[-\s]?down\s+(view|shot|perspective|angle)\b/gi, "low-angle perspective")
          .replace(/\btop[-\s]?(view|angle|shot)\b/gi, "eye-level view")
          .replace(/\barial\s+(view|shot|perspective)\b/gi, "ground-level view")
          .replace(/\bfrom\s+above\b/gi, "from eye level");
        if (!prompt.toLowerCase().includes("vertical")) {
          prompt += ", STRICTLY 9:16 VERTICAL portrait orientation, taller than wide";
        }
        if (!prompt.toLowerCase().includes("no english")) {
          prompt += ", NO caption text overlays, NO subtitle text overlaid on the image, NO decorative title text over the scene";
        }
        if (!prompt.toLowerCase().includes("eye-level") && !prompt.toLowerCase().includes("eye level")) {
          prompt += ", eye-level or low-angle camera perspective, NEVER bird's-eye view, NEVER top-down composition";
        }
        return prompt;
      };

      let prompt: string;
      if (req.body.imagePrompt?.trim()) {
        prompt = preFilterPrompt(enforceRules(req.body.imagePrompt.trim()));
      } else if (hasFramePrompts && timingFrames[frameIndex]?.image_prompt) {
        prompt = preFilterPrompt(enforceRules(timingFrames[frameIndex].image_prompt));
      } else if (allScenes[frameIndex]?.image_prompt) {
        prompt = preFilterPrompt(enforceRules(allScenes[frameIndex].image_prompt));
      } else {
        prompt = "dark graphic novel illustration, cinematic noir, 9:16 VERTICAL portrait orientation, NO caption overlays, NO subtitle text, NO decorative title text on the image";
      }

      console.log(`[Regenerate] Frame ${frameIndex + 1} for project ${projectId}`);

      const imageGenerator = project.imageGenerator || "nano_banana";
      const useMidjourney = imageGenerator === "midjourney";
      const mjSpeed = (project.mjSpeed || "relaxed") as "relaxed" | "fast" | "turbo";
      const selectedSrefCode = project.selectedSrefCode || undefined;

      let url: string;
      let regenVariants: string[] | null = null;
      if (useMidjourney) {
        // MJ retry strategy: 1) full prompt, 2) simplified prompt — sref always preserved if selected
        let mjError: Error | null = null;

        const mjStrategies = [
          { label: "full", promptOverride: undefined as string | undefined },
          {
            label: "simplified",
            promptOverride: prompt.slice(0, 200).replace(/,\s*$/, "") +
              ", STRICTLY 9:16 VERTICAL portrait orientation, cinematic illustration, dark atmospheric style, highly detailed",
          },
        ];
        for (const strategy of mjStrategies) {
          try {
            const usePrompt = strategy.promptOverride || prompt;
            console.log(`[Regenerate MJ] Frame ${frameIndex + 1} attempt "${strategy.label}"...`);
            const mjUrls = await generateImageMidjourneyAll(usePrompt, mjSpeed, selectedSrefCode);
            const persistedUrls = await persistAllMjVariantsToGcs(mjUrls, projectId, frameIndex);
            url = persistedUrls[0];
            regenVariants = persistedUrls;
            console.log(`[Regenerate MJ] Frame ${frameIndex + 1} done (${strategy.label}) — ${persistedUrls.length} variants`);
            mjError = null;
            break;
          } catch (stratErr: any) {
            mjError = stratErr;
            console.warn(`[Regenerate MJ] Frame ${frameIndex + 1} strategy "${strategy.label}" failed: ${stratErr.message}`);
          }
        }
        if (mjError) {
          // Both strategies failed — try Claude prompt rewrite (keep sref)
          console.warn(`[Regenerate MJ] Frame ${frameIndex + 1} all strategies failed, asking Claude to rewrite prompt`);
          console.warn(`[Regenerate MJ] Original prompt snippet: ${prompt.slice(0, 200)}`);
          try {
            const safePrompt = await rewritePromptForMjSafety(prompt);
            console.log(`[Regenerate MJ] Claude safe prompt: ${safePrompt.slice(0, 200)}`);
            const mjUrls = await generateImageMidjourneyAll(safePrompt, mjSpeed, selectedSrefCode);
            const persistedUrls = await persistAllMjVariantsToGcs(mjUrls, projectId, frameIndex);
            url = persistedUrls[0];
            regenVariants = persistedUrls;
            console.log(`[Regenerate MJ] Frame ${frameIndex + 1} done (Claude-rewritten prompt)`);
          } catch (rewriteErr: any) {
            console.error(`[Regenerate MJ] Claude-rewritten prompt also failed: ${rewriteErr.message}`);
            throw mjError; // re-throw the original error
          }
        }
      } else {
        let nbPrompt = prompt;
        try {
          url = await generateImage(nbPrompt, "9:16");
        } catch (nbErr: any) {
          const isContentFlagged = nbErr.message?.includes("CONTENT_FLAGGED") || nbErr.message?.includes("E005") || nbErr.message?.toLowerCase().includes("flagged as sensitive");
          if (isContentFlagged) {
            console.warn(`[Regenerate NB] Frame ${frameIndex + 1} content flagged — asking Claude to rewrite`);
            nbPrompt = await rewritePromptForSafety(prompt, "nb");
            console.log(`[Regenerate NB] Claude-rewritten: ${nbPrompt.slice(0, 120)}`);
            url = await generateImage(nbPrompt, "9:16");
          } else {
            throw nbErr;
          }
        }

        // Claude Vision review — auto-retry once if issues detected
        const review = await reviewImageQuality(url, nbPrompt);
        const regenFlags = [review.hasCaptionText ? "⚠️ caption text" : null, review.isGeneric ? "⚠️ generic scene" : null].filter(Boolean).join(" ");
        console.log(`[Regenerate] Vision score: ${review.score}${regenFlags ? " " + regenFlags : ""}`);
        if (!review.pass) {
          console.log(`[Regenerate] Retrying frame ${frameIndex + 1} due to: ${review.feedback || (review.isGeneric ? "generic scene" : "low score")}`);
          url = await generateImage(nbPrompt, "9:16");
        }
      }

      // Re-read the LATEST project data right before saving to avoid race conditions
      // when multiple frames are being regenerated concurrently (each reads stale images array).
      const freshProject = await storage.getProject(projectId);
      const freshImages = [...((freshProject?.images as string[]) || [])];
      while (freshImages.length <= frameIndex) {
        freshImages.push("");
      }
      freshImages[frameIndex] = url;

      // Clear the video for this frame — image changed, old video is stale
      const freshVideos = [...((freshProject?.videos as string[]) || [])];
      while (freshVideos.length <= frameIndex) freshVideos.push("");
      freshVideos[frameIndex] = "";

      const regenUpdate: any = { images: freshImages, videos: freshVideos };
      if (regenVariants) {
        const freshMjVariants = (freshProject?.mjVariants as Record<string, string[]>) || {};
        freshMjVariants[String(frameIndex)] = regenVariants;
        regenUpdate.mjVariants = freshMjVariants;
      }
      await storage.updateProject(projectId, regenUpdate);

      console.log(`[Regenerate] Frame ${frameIndex + 1} done: ${url.substring(0, 60)}...`);

      res.json({ success: true, url, frameIndex, variants: regenVariants || undefined });
    } catch (error: any) {
      console.error("Error regenerating image:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Select one of the 4 MJ variants as the active image for a frame
  app.post("/api/select-mj-variant", async (req, res) => {
    try {
      const { projectId, frameIndex, variantIndex } = req.body;
      if (!projectId || frameIndex === undefined || variantIndex === undefined) {
        return res.status(400).json({ message: "projectId, frameIndex, and variantIndex are required" });
      }
      const project = await storage.getProject(projectId);
      if (!project) return res.status(404).json({ message: "Project not found" });

      const mjVariants = (project.mjVariants as Record<string, string[]>) || {};
      const frameVariants = mjVariants[String(frameIndex)];
      if (!frameVariants || !frameVariants[variantIndex]) {
        return res.status(404).json({ message: "Variant not found" });
      }

      const images = [...((project.images as string[]) || [])];
      while (images.length <= frameIndex) images.push("");
      images[frameIndex] = frameVariants[variantIndex];

      // Clear the video for this frame — image changed, old video is stale
      const videos = [...((project.videos as string[]) || [])];
      while (videos.length <= frameIndex) videos.push("");
      videos[frameIndex] = "";

      await storage.updateProject(projectId, { images, videos });

      res.json({ success: true, url: frameVariants[variantIndex], frameIndex });
    } catch (error: any) {
      console.error("Error selecting MJ variant:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/regenerate-video", async (req, res) => {
    try {
      const { projectId, frameIndex } = req.body;
      if (!projectId || frameIndex === undefined) {
        return res.status(400).json({ message: "projectId and frameIndex are required" });
      }

      const project = await storage.getProject(projectId);
      if (!project) return res.status(404).json({ message: "Project not found" });
      if (!process.env.KIEAI_API_KEY) return res.status(400).json({ message: "KIEAI_API_KEY not configured" });

      const images = (project.images as string[]) || [];
      const videos = (project.videos as string[]) || [];
      const timings = project.timings as any;
      const scenario = project.scenario as any;
      const timingFrames = timings?.frames || [];
      const allScenes = scenario?.scenes || [];

      const imageUrl = images[frameIndex];
      if (!imageUrl || imageUrl.startsWith("error:")) {
        return res.status(400).json({ message: "Нет изображения для этого кадра — сначала сгенерируйте изображение" });
      }

      // Resolve relative/proxy URLs to server public URL for Kie.ai.
      // Do NOT use GCS direct URLs (bucket ACL may prevent public access).
      const resolvedImageUrl = imageUrl.startsWith("https://") || imageUrl.startsWith("http://")
        ? imageUrl
        : `${getServerBaseUrl()}${imageUrl}`;
      console.log(`[RegenVideo] Image URL resolved: ${resolvedImageUrl.slice(0, 100)}`);

      const hasFramePrompts = timings?.promptsGenerated && timingFrames[frameIndex]?.animation_prompt;
      const defaultPrompt = hasFramePrompts
        ? timingFrames[frameIndex].animation_prompt
        : (allScenes[frameIndex]?.animation_prompt || "Slow cinematic camera movement, atmospheric lighting, 9:16 vertical");
      const animationPrompt = req.body.animationPrompt?.trim() || defaultPrompt;

      console.log(`[RegenVideo] Frame ${frameIndex + 1} for project ${projectId}, prompt: ${animationPrompt.substring(0, 80)}...`);

      let url: string;
      try {
        const kieaiUrl = await generateVideo([resolvedImageUrl], animationPrompt, 4);
        url = await persistVideoToGcs(kieaiUrl, projectId, frameIndex);
      } catch (seedanceErr: any) {
        const isContentFlagged = seedanceErr.message?.includes("CONTENT_FLAGGED") || seedanceErr.message?.includes("E005") || seedanceErr.message?.toLowerCase().includes("nsfw");
        if (isContentFlagged) {
          console.warn(`[RegenVideo] Content flagged (${seedanceErr.message.slice(0, 60)}) on frame ${frameIndex + 1} — using Ken Burns fallback`);
          url = await kenBurnsVideoFromImage(imageUrl, projectId, frameIndex);
        } else {
          // Try simplified prompt once
          console.warn(`[RegenVideo] Frame ${frameIndex + 1} first attempt failed, retrying with safe prompt`);
          const kieaiUrl2 = await generateVideo([resolvedImageUrl], "Slow cinematic push in, atmospheric particles, subtle ambient light shift", 4);
          url = await persistVideoToGcs(kieaiUrl2, projectId, frameIndex);
        }
      }

      while (videos.length <= frameIndex) videos.push("");
      videos[frameIndex] = url;
      await storage.updateProject(projectId, { videos });

      console.log(`[RegenVideo] Frame ${frameIndex + 1} done`);
      res.json({ success: true, url, frameIndex });
    } catch (error: any) {
      console.error("Error regenerating video:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Manually set a video URL for a specific frame (user pastes URL from Kie.ai or any CDN)
  app.post("/api/set-video-url", async (req, res) => {
    try {
      const { projectId, frameIndex, videoUrl } = req.body;
      if (!projectId || frameIndex === undefined || !videoUrl) {
        return res.status(400).json({ message: "projectId, frameIndex, videoUrl required" });
      }
      const project = await storage.getProject(Number(projectId));
      if (!project) return res.status(404).json({ message: "Project not found" });

      const videos: string[] = [...((project.videos as string[]) || [])];
      while (videos.length <= frameIndex) videos.push("");
      videos[frameIndex] = videoUrl;

      await storage.updateProject(Number(projectId), { videos });
      console.log(`[Manual] Set video URL for project ${projectId} frame ${frameIndex}: ${videoUrl.slice(0, 80)}`);
      res.json({ success: true, frameIndex, videoUrl });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  const frameVideoUpload = multer({
    dest: "/tmp/uploads/",
    limits: { fileSize: 500 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (file.mimetype.startsWith("video/") || file.originalname.endsWith(".mp4") || file.originalname.endsWith(".mov")) {
        cb(null, true);
      } else {
        cb(new Error("Only video files are allowed"));
      }
    },
  });

  app.post("/api/upload-frame-video", frameVideoUpload.single("video"), async (req: any, res) => {
    try {
      const { projectId, frameIndex } = req.body;
      if (!projectId || frameIndex === undefined || !req.file) {
        return res.status(400).json({ message: "projectId, frameIndex, video file required" });
      }
      const project = await storage.getProject(Number(projectId));
      if (!project) return res.status(404).json({ message: "Project not found" });

      const tmpPath = req.file.path;
      const filename = `project_${projectId}_frame_${frameIndex}_upload_${Date.now()}.mp4`;
      const gcsUrl = await uploadProjectVideo(tmpPath, filename);
      fs.unlinkSync(tmpPath);

      const videos: string[] = [...((project.videos as string[]) || [])];
      while (videos.length <= Number(frameIndex)) videos.push("");
      videos[Number(frameIndex)] = gcsUrl;

      await storage.updateProject(Number(projectId), { videos });
      console.log(`[UploadFrameVideo] Saved frame ${frameIndex} for project ${projectId}: ${gcsUrl.slice(0, 80)}`);
      res.json({ success: true, frameIndex: Number(frameIndex), videoUrl: gcsUrl });
    } catch (error: any) {
      if (req.file?.path) { try { fs.unlinkSync(req.file.path); } catch {} }
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/projects/:id/upload-frame-image", imageUpload.single("image"), async (req: any, res) => {
    try {
      const projectId = parseInt(req.params.id);
      const frameIndex = parseInt(req.body.frameIndex);
      if (isNaN(projectId) || isNaN(frameIndex) || !req.file) {
        return res.status(400).json({ message: "projectId, frameIndex, and image file are required" });
      }

      const project = await storage.getProject(projectId);
      if (!project) return res.status(404).json({ message: "Project not found" });

      const tmpPath = req.file.path;
      const ext = req.file.originalname?.split(".").pop()?.toLowerCase() || "jpg";
      const filename = `project_${projectId}_frame_${frameIndex}_manual_${Date.now()}.${ext}`;
      const mimeType = req.file.mimetype || "image/jpeg";
      const gcsUrl = await uploadProjectImage(tmpPath, filename, mimeType);
      fs.unlinkSync(tmpPath);

      const scenarioData = project.scenario as any;
      const timingsData = project.timings as any;
      const timingFramesData = timingsData?.frames || [];
      const scenariosCount = scenarioData?.scenes?.length || 0;
      // Always use maximum of timing frames and scenario scenes (split frames must not be lost)
      const totalScenes = timingFramesData.length > 0
        ? Math.max(timingFramesData.length, scenariosCount)
        : scenariosCount;
      const images: string[] = [...((project.images as string[]) || [])];
      while (images.length < totalScenes) images.push("");
      images[frameIndex] = gcsUrl;

      const filledCount = images.filter((u) => u && !u.startsWith("error:")).length;
      const allFilled = totalScenes > 0 && filledCount >= totalScenes;

      const updateData: any = { images };
      if (allFilled && (project.status === "timings_ready" || project.status === "mj_unavailable")) {
        updateData.status = "images_ready";
      }
      await storage.updateProject(projectId, updateData);

      console.log(`[ManualUpload] Frame ${frameIndex} for project ${projectId}: ${gcsUrl.slice(0, 80)} (${filledCount}/${totalScenes})`);
      res.json({ success: true, frameIndex, imageUrl: gcsUrl, filledCount, totalScenes, allFilled });
    } catch (error: any) {
      if (req.file?.path) { try { fs.unlinkSync(req.file.path); } catch {} }
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/recover-video-tasks/:projectId", async (req, res) => {
    try {
      const projectId = Number(req.params.projectId);
      const project = await storage.getProject(projectId);
      if (!project) return res.status(404).json({ message: "Project not found" });

      const taskIds = (project.videoTaskIds || []) as string[];
      const videos = (project.videos || []) as string[];
      const recovered: number[] = [];
      const updatedTaskIds = [...taskIds];
      const updatedVideos = [...videos];

      for (let i = 0; i < taskIds.length; i++) {
        const taskId = taskIds[i];
        if (!taskId) continue;

        try {
          console.log(`[Recover] Checking taskId ${taskId} for frame ${i + 1}...`);
          const urls = await pollUntilDone(taskId, 30000);
          if (urls.length > 0) {
            updatedVideos[i] = urls[0];
            updatedTaskIds[i] = "";
            recovered.push(i);
            console.log(`[Recover] Frame ${i + 1} recovered: ${urls[0].substring(0, 60)}`);
          }
        } catch (err: any) {
          console.warn(`[Recover] Frame ${i + 1} taskId ${taskId} not done yet or failed: ${err.message}`);
        }
      }

      if (recovered.length > 0) {
        await storage.updateProject(projectId, {
          videos: updatedVideos,
          videoTaskIds: updatedTaskIds,
          ...(updatedVideos.every(v => v && !v.startsWith("error:")) ? { status: "videos_ready" } : {}),
        });
      }

      res.json({ recovered, total: taskIds.filter(Boolean).length });
    } catch (err: any) {
      console.error("Error recovering video tasks:", err);
      res.status(500).json({ message: err.message });
    }
  });

  app.post("/api/soften-video-prompt", async (req, res) => {
    try {
      const { prompt, frameText } = req.body;
      if (!prompt) return res.status(400).json({ message: "prompt is required" });

      const client = new Anthropic({
        apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY,
        baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL || undefined,
      });

      const systemPrompt = `You rewrite Kie.ai animation prompts that were flagged as sensitive content (E005 policy violation).

Rules:
- Keep the emotional atmosphere, cinematic style, and scene context
- Remove ALL mentions of: blood, gore, violence, weapons, guns, rifles, shooting, massacre, death, murder, war crimes, victims, suffering, injuries, flames on people, panic, screaming crowd
- Replace with: cinematic camera movements, atmospheric lighting, fog, shadows, emotional faces, documentary style, dramatic skies, moody color grading
- Keep similar scene energy (historical, epic, dramatic) but visually safe
- Output 40-70 words max
- Always include: 9:16 vertical, cinematic
- Return ONLY the rewritten prompt, no explanation, no quotes`;

      const userMsg = frameText
        ? `Original prompt: "${prompt}"\n\nFrame voiceover text (for context): "${frameText}"\n\nRewrite this prompt to pass Kie.ai content moderation.`
        : `Original prompt: "${prompt}"\n\nRewrite this prompt to pass Kie.ai content moderation.`;

      const response = await client.messages.create({
        model: "claude-haiku-4-5",
        max_tokens: 300,
        system: systemPrompt,
        messages: [{ role: "user", content: userMsg }],
      });

      const rewritten = (response.content[0] as any).text?.trim();
      if (!rewritten) throw new Error("Claude returned empty response");

      res.json({ prompt: rewritten });
    } catch (error: any) {
      console.error("Error softening prompt:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/soften-image-prompt", async (req, res) => {
    try {
      const { prompt, frameText } = req.body;
      if (!prompt) return res.status(400).json({ message: "prompt is required" });

      const client = new Anthropic({
        apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY,
        baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL || undefined,
      });

      const systemPrompt = `You rewrite image generation prompts for Kie.ai that were flagged as sensitive content (E005) when used as input for video animation.

Rules:
- Keep the scene setting, historical era, atmosphere, lighting style
- Remove ALL mentions of: blood, gore, wounds, dead bodies, weapons, guns, rifles, shooting, massacre, war crimes, victims, suffering, burning people, screaming crowds in panic
- Replace with: dignified historical figures, dramatic skies, atmospheric environment, symbolic objects, cinematic framing
- Keep: crowds, soldiers, monuments, historical settings, dramatic lighting, fog, shadows — just avoid violent imagery
- The scene should still feel dramatic and historically significant
- Output 50-90 words
- Always include: 9:16 VERTICAL portrait, NO caption text overlays
- Return ONLY the rewritten prompt, no explanation, no quotes`;

      const userMsg = frameText
        ? `Original image prompt: "${prompt}"\n\nFrame voiceover text (for context): "${frameText}"\n\nRewrite to pass Kie.ai content moderation while keeping the historical/dramatic feel.`
        : `Original image prompt: "${prompt}"\n\nRewrite to pass Kie.ai content moderation while keeping the historical/dramatic feel.`;

      const response = await client.messages.create({
        model: "claude-haiku-4-5",
        max_tokens: 350,
        system: systemPrompt,
        messages: [{ role: "user", content: userMsg }],
      });

      const rewritten = (response.content[0] as any).text?.trim();
      if (!rewritten) throw new Error("Claude returned empty response");

      res.json({ prompt: rewritten });
    } catch (error: any) {
      console.error("Error softening image prompt:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/generate-videos", async (req, res) => {
    try {
      const parsed = projectIdSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request: projectId is required" });
      }

      const id = parsed.data.projectId;
      const project = await storage.getProject(id);

      if (!project) {
        return res.status(404).json({ message: "Project not found" });
      }

      if (!project.images || project.images.length === 0) {
        return res.status(400).json({ message: "Project has no images - generate images first" });
      }

      if (project.status === "videos_generating") {
        return res.status(409).json({ message: "Генерация видео уже запущена" });
      }

      if (!process.env.KIEAI_API_KEY) {
        return res.status(400).json({ message: "KIEAI_API_KEY not configured" });
      }

      await storage.updateProject(id, { status: "videos_generating" });

      await storage.updateProductionStatus(id, {
        status: "generating_videos",
        progress: 0,
        currentStep: "Подготовка к анимации видео (Grok Imagine)...",
        videosGenerated: 0,
        videosDone: false,
        error: null,
      });

      generateVideosProcess(id).catch((err) => {
        console.error("Video generation process error:", err);
      });

      res.json({ success: true, message: "Video generation started", model: "grok" });
    } catch (error: any) {
      console.error("Error starting video generation:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/production-status/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ message: "Invalid project ID" });
      }

      const status = await storage.getProductionStatus(id);
      if (!status) {
        return res.json({
          status: "not_started",
          progress: 0,
          currentStep: null,
          imagesGenerated: 0,
          imagesDone: false,
          videosGenerated: 0,
          videosDone: false,
          voiceDone: false,
        });
      }

      res.json(status);
    } catch (error: any) {
      console.error("Error fetching production status:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/cancel-generation", async (req, res) => {
    try {
      const parsed = projectIdSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request: projectId is required" });
      }

      const id = parsed.data.projectId;
      const project = await storage.getProject(id);
      if (!project) {
        return res.status(404).json({ message: "Project not found" });
      }

      cancelledProjects.add(id);

      const previousStatus = project.status;
      let newStatus = "timings_ready";
      if (previousStatus === "subtitles_adding") {
        // Revert to completed so user can try again with different style
        newStatus = "completed";
      } else if (previousStatus === "assembling" && (project.videos as string[] || []).some((v: string) => v && (v.startsWith("http") || v.startsWith("/api/")) && !v.startsWith("error:"))) {
        newStatus = "videos_ready";
      } else if (previousStatus === "videos_generating" && project.images && project.images.length > 0) {
        newStatus = "images_ready";
      }
      if (!project.timings) {
        newStatus = "scenario_ready";
      }
      if (previousStatus === "assembling") {
        await storage.updateProject(id, { finalVideo: null });
      }

      await storage.updateProject(id, { status: newStatus });
      await storage.updateProductionStatus(id, {
        status: "cancelled",
        currentStep: "Генерация отменена",
        progress: 0,
        error: null,
      });

      console.log(`[Cancel] Project ${id} generation cancelled, status set to ${newStatus}`);
      res.json({ success: true, message: "Generation cancelled", newStatus });
    } catch (error: any) {
      console.error("Error cancelling generation:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Advance project from timings_ready/mj_unavailable to images_ready (or videos_ready if videos exist)
  app.post("/api/projects/:id/mark-images-ready", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid project ID" });
      const project = await storage.getProject(id);
      if (!project) return res.status(404).json({ message: "Project not found" });

      const validVideos = (project.videos as string[] || []).filter(
        (v: string) => v && (v.startsWith("http") || v.startsWith("/api/")) && !v.startsWith("error:")
      );
      const validImages = (project.images || []).filter(
        (u: string) => u && (u.startsWith("http") || u.startsWith("/api/")) && !u.startsWith("error:")
      );

      let newStatus: string;
      if (validVideos.length > 0) {
        newStatus = "videos_ready";
      } else if (validImages.length > 0) {
        newStatus = "images_ready";
      } else {
        newStatus = "timings_ready";
      }

      await storage.updateProject(id, { status: newStatus });
      await storage.updateProductionStatus(id, { status: "idle", progress: 0, currentStep: null, error: null });
      res.json({ success: true, newStatus });
    } catch (error: any) {
      console.error("Error marking images ready:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/upload-audio", upload.single("audio"), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ message: "No audio file uploaded" });
      }
      const projectId = parseInt(req.body.projectId);
      if (isNaN(projectId)) {
        return res.status(400).json({ message: "Invalid project ID" });
      }
      const project = await storage.getProject(projectId);
      if (!project) {
        fs.unlinkSync(req.file.path);
        return res.status(404).json({ message: "Project not found" });
      }

      const ext = path.extname(req.file.originalname) || ".mp3";
      const uploadsDir = path.join(process.cwd(), "uploads");
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
      const newPath = path.join(uploadsDir, `project_${projectId}_audio${ext}`);
      fs.copyFileSync(req.file.path, newPath);
      try { fs.unlinkSync(req.file.path); } catch {}

      await storage.updateProject(projectId, { audio: newPath });

      res.json({
        success: true,
        filePath: newPath,
        fileName: req.file.originalname,
        fileSize: req.file.size,
      });
    } catch (error: any) {
      console.error("Error uploading audio:", error);
      if (req.file) {
        try { fs.unlinkSync(req.file.path); } catch {}
      }
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/process-whisper", async (req, res) => {
    try {
      const parsed = projectIdSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request: projectId is required" });
      }
      const id = parsed.data.projectId;
      const project = await storage.getProject(id);
      if (!project) {
        return res.status(404).json({ message: "Project not found" });
      }
      if (!project.audio) {
        return res.status(400).json({ message: "No audio file uploaded for this project" });
      }
      const transcriptionProvider = (req.body.provider as string) || "whisper";

      if (transcriptionProvider === "assemblyai") {
        if (!process.env.ASSEMBLYAI_API_KEY) {
          return res.status(400).json({ message: "ASSEMBLYAI_API_KEY not configured" });
        }
      } else {
        if (!process.env.OPENAI_API_KEY) {
          return res.status(400).json({ message: "OPENAI_API_KEY not configured" });
        }
      }

      const audioPath = project.audio;
      if (!fs.existsSync(audioPath)) {
        return res.status(400).json({ message: "Audio file not found on disk" });
      }

      console.log(`[Whisper] Processing audio for project ${id} via ${transcriptionProvider}: ${audioPath}`);

      let words: any[] = [];
      let segments: any[] = [];
      let totalDuration = 0;

      if (transcriptionProvider === "assemblyai") {
        // Step 1: Upload audio to AssemblyAI (read into buffer — Node fetch doesn't support ReadableStream without duplex)
        const audioBuffer = fs.readFileSync(audioPath);
        const uploadRes = await fetch("https://api.assemblyai.com/v2/upload", {
          method: "POST",
          headers: { authorization: process.env.ASSEMBLYAI_API_KEY! },
          body: audioBuffer,
        });
        if (!uploadRes.ok) throw new Error(`AssemblyAI upload failed: ${uploadRes.status} ${await uploadRes.text()}`);
        const { upload_url } = await uploadRes.json() as any;
        console.log(`[AssemblyAI] Audio uploaded: ${upload_url}`);

        // Step 2: Create transcription job
        const transcriptRes = await fetch("https://api.assemblyai.com/v2/transcript", {
          method: "POST",
          headers: {
            authorization: process.env.ASSEMBLYAI_API_KEY!,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            audio_url: upload_url,
            language_code: "ru",
            speech_models: ["universal-2"],
          }),
        });
        if (!transcriptRes.ok) throw new Error(`AssemblyAI transcript create failed: ${transcriptRes.status} ${await transcriptRes.text()}`);
        const { id: transcriptId } = await transcriptRes.json() as any;
        console.log(`[AssemblyAI] Transcript job created: ${transcriptId}`);

        // Step 3: Poll until completed (timeout 10 minutes)
        const deadline = Date.now() + 10 * 60 * 1000;
        let transcriptData: any = null;
        while (Date.now() < deadline) {
          await new Promise(r => setTimeout(r, 3000));
          const pollRes = await fetch(`https://api.assemblyai.com/v2/transcript/${transcriptId}`, {
            headers: { authorization: process.env.ASSEMBLYAI_API_KEY! },
          });
          transcriptData = await pollRes.json() as any;
          console.log(`[AssemblyAI] Status: ${transcriptData.status}`);
          if (transcriptData.status === "completed") break;
          if (transcriptData.status === "error") throw new Error(`AssemblyAI transcription error: ${transcriptData.error}`);
        }
        if (!transcriptData || transcriptData.status !== "completed") {
          throw new Error("AssemblyAI transcription timed out after 10 minutes");
        }

        // Step 4: Normalize words — AssemblyAI uses milliseconds, convert to seconds
        words = (transcriptData.words || []).map((w: any) => ({
          word: w.text,
          start: w.start / 1000,
          end: w.end / 1000,
        }));
        totalDuration = transcriptData.audio_duration || 0;
        console.log(`[AssemblyAI] Got ${words.length} words, total duration: ${totalDuration}s`);
      } else {
        // Default: OpenAI Whisper
        const fileStream = fs.createReadStream(audioPath);
        const whisperResponse = await openai.audio.transcriptions.create({
          file: fileStream,
          model: "whisper-1",
          response_format: "verbose_json",
          timestamp_granularities: ["word", "segment"],
        });
        words = (whisperResponse as any).words || [];
        segments = (whisperResponse as any).segments || [];
        totalDuration = (whisperResponse as any).duration || 0;
        console.log(`[Whisper] Got ${words.length} words, ${segments.length} segments, total duration: ${totalDuration}s`);
      }

      // Step 1: Extract raw sentences from Whisper data
      const rawSentences: { text: string; start: number; end: number }[] = [];

      if (words.length >= 10) {
        let currentSentenceWords: any[] = [];
        for (let w = 0; w < words.length; w++) {
          const word = words[w];
          currentSentenceWords.push(word);
          const wordText = (word.word || "").trim();
          const endsWithPunctuation = /[.!?;:—]$/.test(wordText);
          const isLastWord = w === words.length - 1;
          if (endsWithPunctuation || isLastWord) {
            const text = currentSentenceWords.map((cw: any) => (cw.word || "").trim()).join(" ").trim();
            if (text.length > 0) {
              rawSentences.push({
                text,
                start: currentSentenceWords[0].start,
                end: currentSentenceWords[currentSentenceWords.length - 1].end,
              });
            }
            currentSentenceWords = [];
          }
        }
        console.log(`[Whisper] Extracted ${rawSentences.length} sentences from ${words.length} words`);
      }

      if (rawSentences.length < 5 && segments.length > 0) {
        rawSentences.length = 0;
        for (const seg of segments) {
          const text = (seg.text || "").trim();
          if (text.length > 0) {
            rawSentences.push({ text, start: seg.start, end: seg.end });
          }
        }
        console.log(`[Whisper] Fallback: using ${rawSentences.length} segments`);
      }

      // Fix totalDuration if Whisper reports it wrong
      if (rawSentences.length > 0) {
        const lastSentenceEnd = rawSentences[rawSentences.length - 1].end;
        if (lastSentenceEnd > totalDuration) {
          console.log(`[Whisper] Fixing duration: Whisper reported ${totalDuration}s but last sentence ends at ${lastSentenceEnd}s`);
          totalDuration = lastSentenceEnd;
        }
      }

      // === СЦЕНАРНАЯ ГРУППИРОВКА — приоритет перед Claude ===
      const frames: any[] = [];
      let usedScenarioGrouping = false;

      const scenarioData = project.scenario as any;
      const scenesList: any[] = scenarioData?.scenes || [];

      if (scenesList.length >= 2 && scenesList[0]?.voiceover_text && words.length >= 10) {
        console.log(`[Whisper] Scenario-based grouping: ${scenesList.length} scenes`);
        const normalizeW = (t: string) =>
          t.toLowerCase().replace(/[^а-яёa-z0-9]/gi, ' ').replace(/\s+/g, ' ').trim();

        const wordNorms = words.map((w: any) => normalizeW(w.word || ''));
        const sceneStartWordIdx: number[] = [];
        let searchFrom = 0;

        for (let si = 0; si < scenesList.length; si++) {
          const voiceoverText = scenesList[si].voiceover_text || '';
          const sceneWordList = normalizeW(voiceoverText).split(' ').filter(Boolean);
          if (sceneWordList.length === 0) { sceneStartWordIdx.push(searchFrom); continue; }

          const searchTokens = sceneWordList.slice(0, Math.min(3, sceneWordList.length));
          let bestMatchIdx = -1;

          for (let wi = searchFrom; wi <= words.length - searchTokens.length; wi++) {
            let hits = 0;
            for (let ti = 0; ti < searchTokens.length; ti++) {
              const tw = wordNorms[wi + ti] || '';
              const sw = searchTokens[ti];
              if (tw === sw || tw.includes(sw) || sw.includes(tw)) hits++;
            }
            if (hits >= Math.min(2, searchTokens.length)) { bestMatchIdx = wi; break; }
          }

          if (bestMatchIdx !== -1) {
            sceneStartWordIdx.push(bestMatchIdx);
            searchFrom = bestMatchIdx + Math.max(1, Math.floor(sceneWordList.length * 0.6));
          } else {
            const ratio = si / scenesList.length;
            const estimatedIdx = Math.max(searchFrom, Math.floor(ratio * words.length));
            sceneStartWordIdx.push(estimatedIdx);
            searchFrom = estimatedIdx + 1;
            console.log(`[Whisper] Scene ${si + 1}: no match found, using proportional position`);
          }
        }

        const scenarioFrames: any[] = [];
        for (let i = 0; i < scenesList.length; i++) {
          const startIdx = Math.min(sceneStartWordIdx[i], words.length - 1);
          const endIdx = i + 1 < sceneStartWordIdx.length
            ? Math.max(startIdx, sceneStartWordIdx[i + 1] - 1)
            : words.length - 1;
          const clampedEnd = Math.min(endIdx, words.length - 1);
          const start = words[startIdx].start;
          const end = words[clampedEnd].end;
          const duration = end - start;
          if (duration < 0.1) continue;
          scenarioFrames.push({
            frameNumber: scenarioFrames.length + 1,
            start: parseFloat(start.toFixed(2)),
            end: parseFloat(end.toFixed(2)),
            duration: parseFloat(duration.toFixed(2)),
            text: scenesList[i].voiceover_text || '',
          });
        }

        if (scenarioFrames.length >= 2) {
          console.log(`[Whisper] Scenario grouping done: ${scenarioFrames.length} frames`);
          frames.push(...scenarioFrames);
          usedScenarioGrouping = true;
        } else {
          console.log(`[Whisper] Scenario grouping failed (${scenarioFrames.length}), falling back to Claude`);
        }
      }

      if (!usedScenarioGrouping) {
        if (rawSentences.length === 0) {
          return res.status(400).json({ message: "Whisper не смог распознать текст в аудио. Попробуйте другой файл." });
        }

        // Step 2: Smart semantic grouping via Claude
        console.log(`[Whisper] Sending ${rawSentences.length} sentences to Claude for semantic grouping...`);

        const targetFrames = Math.max(20, Math.min(55, Math.round(totalDuration / 2.5)));

      const groupingPrompt = `Проанализируй текст и тайминги из аудио-транскрипции.

Сгруппируй ${rawSentences.length} предложений в ${targetFrames - 3}-${targetFrames + 3} КАДРОВ по СМЫСЛОВЫМ БЛОКАМ.

ПРАВИЛА ГРУППИРОВКИ:
1. Каждый кадр = одна СЦЕНА или одна МЫСЛЬ (1-2 предложения)
2. НЕ механически делить, а по ЛОГИКЕ повествования
3. СТРОГО: длина кадра 2-4 секунды. НИКОГДА меньше 2 секунд! НИКОГДА больше 5 секунд!
4. Хук (первые 1-2 кадра) — одно яркое предложение, 2-3 секунды
5. Короткие предложения (<3 слов, <2 секунд) ОБЯЗАТЕЛЬНО ОБЪЕДИНЯЙ с соседними!
   Пример: "Но это еда." (0.8с) → объединить с предыдущим или следующим
   Пример: "Крахмал, это углеводы." + "Это калории." = один кадр
6. ВАЖНО: Цель — БОЛЬШЕ кадров с КОРОТКОЙ длительностью. Предпочитай делить, а не объединять!
7. Длинное предложение (>5 секунд) — раздели на 2 кадра по паузам в речи
8. Не разрывай одно предложение в середине слова
9. Проверяй итоговую длину каждого кадра — если <2с или >5с, перегруппируй!

ПРЕДЛОЖЕНИЯ С ТАЙМИНГАМИ:
${rawSentences.map((s, i) => `[${i + 1}] ${s.start.toFixed(1)}-${s.end.toFixed(1)}s: "${s.text}"`).join("\n")}

Верни JSON массив кадров:
[
  {
    "sentences": [1, 2, 3],
    "text": "Объединённый текст предложений 1, 2 и 3"
  }
]

ВАЖНО:
- Каждое предложение должно попасть ровно в один кадр
- Номера предложений (sentences) идут по порядку внутри кадра
- Не пропускай предложения
- Поле "text" = текст объединённых предложений (как в оригинале, не переписывай)
- Верни ТОЛЬКО JSON массив, без markdown`;

      const claudeResponse = await anthropic.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 4096,
        temperature: 0.3,
        messages: [{ role: "user", content: groupingPrompt }],
      });

      const claudeContent = claudeResponse.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
      let claudeFrames: any[] = [];

      try {
        const jsonMatch = claudeContent.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          claudeFrames = JSON.parse(jsonMatch[0]);
        }
      } catch (e) {
        console.warn(`[Whisper] Claude grouping parse failed, falling back to mechanical grouping`);
      }

      if (claudeFrames.length >= 5) {
        console.log(`[Whisper] Claude grouped into ${claudeFrames.length} semantic frames`);

        for (let i = 0; i < claudeFrames.length; i++) {
          const cf = claudeFrames[i];
          const sentenceIndices: number[] = cf.sentences || [];
          if (sentenceIndices.length === 0) continue;

          const frameSentences = sentenceIndices
            .map((idx: number) => rawSentences[idx - 1])
            .filter(Boolean);

          if (frameSentences.length === 0) continue;

          const start = frameSentences[0].start;
          const end = frameSentences[frameSentences.length - 1].end;

          frames.push({
            frameNumber: frames.length + 1,
            start: parseFloat(start.toFixed(2)),
            end: parseFloat(end.toFixed(2)),
            duration: parseFloat((end - start).toFixed(2)),
            text: cf.text || frameSentences.map((s: any) => s.text).join(" ").trim(),
          });
        }
      }

      // Fallback: mechanical grouping if Claude fails
      if (frames.length < 5) {
        console.log(`[Whisper] Fallback: mechanical grouping (Claude produced ${frames.length} frames)`);
        frames.length = 0;

        const targetDur = totalDuration / targetFrames;
        let currentGroup: typeof rawSentences = [];
        let groupStart = 0;

        for (let s = 0; s < rawSentences.length; s++) {
          const sentence = rawSentences[s];
          if (currentGroup.length === 0) {
            groupStart = sentence.start;
          }
          currentGroup.push(sentence);

          const groupDuration = sentence.end - groupStart;
          const isLast = s === rawSentences.length - 1;
          const shouldSplit = groupDuration >= targetDur || isLast;

          if (shouldSplit) {
            const groupEnd = currentGroup[currentGroup.length - 1].end;
            frames.push({
              frameNumber: frames.length + 1,
              start: parseFloat(groupStart.toFixed(2)),
              end: parseFloat(groupEnd.toFixed(2)),
              duration: parseFloat((groupEnd - groupStart).toFixed(2)),
              text: currentGroup.map(g => g.text).join(" ").trim(),
            });
            currentGroup = [];
          }
        }
      }

      // Fix overlapping frames
      for (let i = 1; i < frames.length; i++) {
        if (frames[i].start < frames[i - 1].end) {
          frames[i].start = frames[i - 1].end;
          frames[i].duration = parseFloat((frames[i].end - frames[i].start).toFixed(2));
        }
      }

      // Post-process: merge too-short frames (<2s) with neighbors
      const MIN_FRAME_DURATION = 1.2;
      let mergedFrames: any[] = [];
      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        if (f.duration < MIN_FRAME_DURATION && mergedFrames.length > 0) {
          const prev = mergedFrames[mergedFrames.length - 1];
          prev.end = f.end;
          prev.duration = parseFloat((prev.end - prev.start).toFixed(2));
          prev.text = prev.text + " " + f.text;
          console.log(`[Whisper] Merged short frame (${f.duration.toFixed(1)}s) "${f.text.substring(0, 40)}..." into previous`);
        } else if (f.duration < MIN_FRAME_DURATION && mergedFrames.length === 0 && i + 1 < frames.length) {
          frames[i + 1].start = f.start;
          frames[i + 1].duration = parseFloat((frames[i + 1].end - frames[i + 1].start).toFixed(2));
          frames[i + 1].text = f.text + " " + frames[i + 1].text;
          console.log(`[Whisper] Merged short frame (${f.duration.toFixed(1)}s) "${f.text.substring(0, 40)}..." into next`);
        } else {
          mergedFrames.push({ ...f });
        }
      }

      if (mergedFrames.length >= 3) {
        console.log(`[Whisper] After merge: ${frames.length} → ${mergedFrames.length} frames`);
        frames.length = 0;
        frames.push(...mergedFrames);
      }

      // Post-process: split too-long frames (>6s) back into smaller ones
      const MAX_FRAME_DURATION = 4.5;
      const splitFrames: any[] = [];
      for (const f of frames) {
        if (f.duration <= MAX_FRAME_DURATION) {
          splitFrames.push(f);
          continue;
        }
        // Find rawSentences within this frame's time range
        const frameSentences = rawSentences.filter((s: any) =>
          s.start >= f.start - 0.2 && s.end <= f.end + 0.2
        );
        if (frameSentences.length >= 2) {
          // Split into groups targeting ~3s each
          const numGroups = Math.max(2, Math.round(f.duration / 3.0));
          const perGroup = Math.ceil(frameSentences.length / numGroups);
          let addedGroups = 0;
          for (let g = 0; g < numGroups; g++) {
            const groupSents = frameSentences.slice(g * perGroup, (g + 1) * perGroup);
            if (groupSents.length === 0) continue;
            const gStart = groupSents[0].start;
            const gEnd = groupSents[groupSents.length - 1].end;
            if (gEnd - gStart < 0.3) continue;
            splitFrames.push({
              frameNumber: 0,
              start: parseFloat(gStart.toFixed(2)),
              end: parseFloat(gEnd.toFixed(2)),
              duration: parseFloat((gEnd - gStart).toFixed(2)),
              text: groupSents.map((s: any) => s.text).join(" ").trim(),
            });
            addedGroups++;
          }
          console.log(`[Whisper] Split long frame (${f.duration.toFixed(1)}s) into ${addedGroups} frames`);
        } else {
          // Single sentence — split at midpoint by words
          const midpoint = f.start + f.duration / 2;
          const words = f.text.split(" ");
          const half = Math.floor(words.length / 2);
          if (half > 0 && words.length - half > 0) {
            splitFrames.push({
              frameNumber: 0,
              start: parseFloat(f.start.toFixed(2)),
              end: parseFloat(midpoint.toFixed(2)),
              duration: parseFloat((midpoint - f.start).toFixed(2)),
              text: words.slice(0, half).join(" "),
            });
            splitFrames.push({
              frameNumber: 0,
              start: parseFloat(midpoint.toFixed(2)),
              end: parseFloat(f.end.toFixed(2)),
              duration: parseFloat((f.end - midpoint).toFixed(2)),
              text: words.slice(half).join(" "),
            });
            console.log(`[Whisper] Split long single-sentence frame (${f.duration.toFixed(1)}s) at midpoint`);
          } else {
            splitFrames.push(f);
          }
        }
      }
      if (splitFrames.length > frames.length) {
        console.log(`[Whisper] After split: ${frames.length} → ${splitFrames.length} frames`);
        frames.length = 0;
        frames.push(...splitFrames);
      }

      }  // end if (!usedScenarioGrouping)

      const rawValidFrames = frames.filter((f: any) => f.duration > 0.3);

      // Split long frames (>6s) at sentence boundaries using word-level timing
      const normalizedWords = words.map((w: any) => ({ word: (w.word || "").trim(), start: w.start, end: w.end }));
      const splitValid = splitLongFrames(rawValidFrames, normalizedWords, 6.0);
      if (splitValid.length !== rawValidFrames.length) {
        console.log(`[Whisper] splitLongFrames: ${rawValidFrames.length} → ${splitValid.length} frames`);
      }
      const validFrames = splitValid;
      for (let i = 0; i < validFrames.length; i++) {
        validFrames[i].frameNumber = i + 1;
      }

      if (validFrames.length < 3) {
        return res.status(400).json({
          message: `Слишком мало кадров после обработки (${validFrames.length}). Попробуйте другой аудиофайл.`,
        });
      }

      let totalFramesDuration = 0;
      for (const f of validFrames) {
        totalFramesDuration += f.duration;
      }
      const coverage = totalFramesDuration / totalDuration;
      console.log(`[Whisper] Final: ${validFrames.length} frames, duration: ${totalFramesDuration.toFixed(1)}s, audio: ${totalDuration.toFixed(1)}s, coverage: ${(coverage * 100).toFixed(0)}%`);

      const sentenceCount = rawSentences.length;
      const timingsData = {
        totalDuration: parseFloat(totalDuration.toFixed(2)),
        sentenceCount,
        frameCount: validFrames.length,
        avgFrameDuration: parseFloat((totalDuration / validFrames.length).toFixed(2)),
        frames: validFrames,
        words: normalizedWords,
      };

      // Only advance to timings_ready if the project hasn't progressed further.
      // Never downgrade an already-advanced status (e.g. videos_ready → timings_ready).
      const STATUS_ORDER = ["draft", "scenario_ready", "timings_ready", "images_generating", "images_ready", "videos_generating", "videos_ready", "assembling", "completed", "subtitles_adding", "subtitles_ready"];
      const currentStatusIdx = STATUS_ORDER.indexOf(project.status || "draft");
      const timingsReadyIdx = STATUS_ORDER.indexOf("timings_ready");
      const newStatus = currentStatusIdx > timingsReadyIdx ? project.status! : "timings_ready";

      await storage.updateProject(id, {
        timings: timingsData,
        totalScenes: validFrames.length,
        totalDuration: Math.round(totalDuration),
        status: newStatus,
      });

      console.log(`[Whisper] Timings processed: ${validFrames.length} frames, avg ${timingsData.avgFrameDuration}s`);

      res.json({ success: true, timings: timingsData });
    } catch (error: any) {
      console.error("Error processing Whisper:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/generate-review", async (req, res) => {
    try {
      const { projectId } = req.body;
      if (!projectId) return res.status(400).json({ message: "projectId is required" });
      const project = await storage.getProject(projectId);
      if (!project) return res.status(404).json({ message: "Project not found" });
      const scenario = project.scenario as any;
      if (!scenario?.scenes?.length) return res.status(400).json({ message: "Сначала сгенерируй сценарий" });

      const voiceoverLines = scenario.scenes
        .map((s: any, i: number) => `${i + 1}. ${s.voiceover_text}`)
        .join("\n");

      const prompt = `Ты — автор вирусного контента для Instagram Reels и TikTok. Напиши рецензию-описание для короткого видео на основе его текста озвучки.

ТЕКСТ ОЗВУЧКИ ВИДЕО:
${voiceoverLines}

ТРЕБОВАНИЯ К РЕЦЕНЗИИ:
1. ЗАГОЛОВОК: яркий, с 1-2 emoji, передаёт суть и интригу. Пример: "24 кролика против целого континента 🐇🇦🇺"
2. АБЗАЦ: один сплошной текст, 4-6 предложений, 80-120 слов. Структура:
   - Начало: контекст (кто, где, когда, что сделал)
   - Середина: самый шокирующий/драматичный факт или поворот
   - Конец: масштаб последствий или универсальный вывод
3. СТИЛЬ: язык живой и захватывающий, без штампов, без восклицаний в тексте (только в заголовке через emoji). Читатель должен хотеть посмотреть видео.
4. ЯЗЫК: русский, разговорный но грамотный.

ФОРМАТ ОТВЕТА (только JSON, без markdown):
{
  "title": "...",
  "text": "..."
}`;

      const response = await anthropic.messages.create({
        model: "claude-opus-4-5",
        max_tokens: 500,
        messages: [{ role: "user", content: prompt }],
      });

      const raw = (response.content[0] as any).text?.trim() || "";
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error("Claude не вернул JSON");
      const parsed = JSON.parse(jsonMatch[0]);
      const reviewText = `${parsed.title}\n\n${parsed.text}`;

      await storage.updateProject(projectId, { review: reviewText });
      res.json({ review: reviewText });
    } catch (error: any) {
      console.error("Error generating review:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/reset-to-images", async (req, res) => {
    try {
      const { projectId } = req.body;
      if (!projectId) return res.status(400).json({ message: "projectId is required" });
      const project = await storage.getProject(projectId);
      if (!project) return res.status(404).json({ message: "Project not found" });
      await storage.updateProject(projectId, {
        status: "timings_ready",
        images: null as any,
        videos: null as any,
        videoTaskIds: null as any,
        mjVariants: null as any,
        finalVideo: null as any,
        subtitledVideo: null as any,
      });
      await storage.updateProductionStatus(projectId, { status: "idle", progress: 0, currentStep: null, error: null });
      res.json({ success: true });
    } catch (error: any) {
      console.error("Error resetting to images:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/reset-to-assembly", async (req, res) => {
    try {
      const { projectId } = req.body;
      if (!projectId) return res.status(400).json({ message: "projectId is required" });
      const project = await storage.getProject(projectId);
      if (!project) return res.status(404).json({ message: "Project not found" });
      // Check if stored audio file actually exists on disk; if not, clear it so
      // the frontend knows to show the upload form instead of auto-assembling
      const audioExists = project.audio && fs.existsSync(project.audio);
      await storage.updateProject(projectId, {
        status: "videos_ready",
        finalVideo: null as any,
        subtitledVideo: null as any,
        ...(audioExists ? {} : { audio: null as any }),
      });
      await storage.updateProductionStatus(projectId, { status: "idle", progress: 0, currentStep: null, error: null });
      res.json({ success: true, audioAvailable: !!audioExists });
    } catch (error: any) {
      console.error("Error resetting to assembly:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Analyze assembly: Claude reviews all frames and recommends startOffset per frame
  app.post("/api/analyze-assembly", async (req, res) => {
    try {
      const { projectId } = req.body;
      const id = parseInt(projectId);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid projectId" });

      const project = await storage.getProject(id);
      if (!project) return res.status(404).json({ message: "Project not found" });
      if (!project.timings) return res.status(400).json({ message: "No timings" });
      if (!project.videos || project.videos.length === 0) return res.status(400).json({ message: "No videos" });

      const timings = project.timings as any;
      const frames = timings.frames || [];
      const SOURCE_DUR = 4.0;

      // Calculate segment durations (same logic as assembleVideoProcess)
      const frameData: any[] = [];
      for (let i = 0; i < frames.length; i++) {
        const videoUrl = (project.videos || [])[i];
        if (!videoUrl || videoUrl.startsWith("error:") || videoUrl === "") continue;

        const frame = frames[i];
        const nextFrame = frames[i + 1] || null;
        const segmentStart = frame.start;
        const totalDuration = (timings.totalDuration || frames[frames.length - 1].end) + 1.5;
        const segmentEnd = nextFrame ? nextFrame.start : Math.max(frame.end, totalDuration);
        const segmentDuration = Math.max(0.5, segmentEnd - segmentStart);

        const mode = segmentDuration <= SOURCE_DUR ? "trim" : "slow-motion";
        const availableForOffset = SOURCE_DUR; // 4s source
        const maxOffset = Math.max(0, availableForOffset - segmentDuration - 0.2); // leave buffer

        frameData.push({
          frameIndex: i,
          frameNumber: frame.frameNumber,
          text: frame.text || "",
          segmentDuration: parseFloat(segmentDuration.toFixed(2)),
          mode,
          maxOffset: parseFloat(maxOffset.toFixed(2)),
          imagePromptSnippet: (frame.image_prompt || "").slice(0, 80),
          animationPromptSnippet: (frame.animation_prompt || "").slice(0, 60),
        });
      }

      const claudePrompt = `Ты — опытный монтажёр вирусных вертикальных видео (Instagram Reels / TikTok).

Тебе нужно проанализировать каждый кадр и порекомендовать: с какого момента начинать воспроизведение 4-секундного Seedance-видео.

КОНТЕКСТ:
- Каждый кадр = 4-секундное видео от AI-аниматора Seedance 1.5
- Для кадров в режиме "trim": видео ОБРЕЗАЕТСЯ до нужной длительности → выбор startOffset определяет КАКУЮ часть видео мы показываем
- Для кадров в режиме "slow-motion": видео ЗАМЕДЛЯЕТСЯ → startOffset всегда 0 (нужно всё видео)
- startOffset = сколько секунд пропустить в начале 4s-видео (диапазон: 0.0 до maxOffset)

ПРИНЦИПЫ ХОРОШЕГО МОНТАЖА:
- Для trim-кадров: если animation_prompt начинается с "slow crane shot rising" или "slow pull back" — рекомендуй startOffset=0.3-0.5s, чтобы пропустить медленный старт движения и показать основную часть сцены
- Для trim-кадров: если это портрет (close_up face) — startOffset=0 (показываем с самого начала)
- Для trim-кадров: если это широкий план с атмосферой — startOffset=0.2-0.5s чтобы камера уже "вошла" в сцену
- Для slow-motion — всегда 0

КАДРЫ:
${frameData.map(f => `Кадр #${f.frameNumber} (frameIndex=${f.frameIndex}):
  Текст: "${f.text.slice(0, 100)}"
  Режим: ${f.mode} | Длительность сегмента: ${f.segmentDuration}s | Max startOffset: ${f.maxOffset}s
  Изображение: ${f.imagePromptSnippet || "(нет)"}
  Анимация: ${f.animationPromptSnippet || "(нет)"}`).join("\n\n")}

Верни JSON массив — ТОЛЬКО JSON, без пояснений:
[
  {
    "frameIndex": 0,
    "startOffset": 0.0,
    "note": "краткое пояснение на русском (1 предложение)"
  },
  ...
]

Количество элементов = ${frameData.length} (по одному на каждый кадр выше).
startOffset для slow-motion кадров ВСЕГДА = 0.
startOffset НЕ должен превышать maxOffset кадра.`;

      const response = await anthropic.messages.create({
        model: "claude-haiku-4-5",
        max_tokens: 2000,
        messages: [{ role: "user", content: claudePrompt }],
      });

      const rawText = (response.content.find((b: any) => b.type === "text") as any)?.text || "[]";
      const jsonMatch = rawText.match(/\[[\s\S]*\]/);
      if (!jsonMatch) return res.status(500).json({ message: "Claude did not return valid JSON" });

      const planRaw = JSON.parse(jsonMatch[0]) as Array<{ frameIndex: number; startOffset: number; note: string }>;

      // Merge Claude plan with our calculated frame data
      const result = frameData.map(f => {
        const entry = planRaw.find(p => p.frameIndex === f.frameIndex);
        const rawOffset = entry?.startOffset ?? 0;
        const safeOffset = Math.min(Math.max(0, rawOffset), f.maxOffset);
        return {
          frameIndex: f.frameIndex,
          frameNumber: f.frameNumber,
          text: f.text,
          segmentDuration: f.segmentDuration,
          mode: f.mode,
          startOffset: parseFloat(safeOffset.toFixed(2)),
          note: entry?.note || (f.mode === "slow-motion" ? `Замедление до ${(f.segmentDuration / SOURCE_DUR).toFixed(2)}x` : "Обрезка"),
          imagePromptSnippet: f.imagePromptSnippet,
        };
      });

      res.json({ frames: result });
    } catch (error: any) {
      console.error("Error analyzing assembly:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/assemble-video", upload.single("audio"), async (req, res) => {
    try {
      const projectId = parseInt(req.body.projectId);
      if (isNaN(projectId)) {
        return res.status(400).json({ message: "Invalid project ID" });
      }
      const project = await storage.getProject(projectId);
      if (!project) {
        return res.status(404).json({ message: "Project not found" });
      }
      if (!project.videos || project.videos.length === 0) {
        return res.status(400).json({ message: "No videos generated yet" });
      }
      if (!project.timings) {
        return res.status(400).json({ message: "No timings data — process Whisper first" });
      }
      if (project.status === "assembling") {
        return res.status(409).json({ message: "Сборка видео уже запущена" });
      }

      let audioPath = project.audio;
      if (req.file) {
        const ext = path.extname(req.file.originalname) || ".mp3";
        const uploadsDir = path.join(process.cwd(), "uploads");
        if (!fs.existsSync(uploadsDir)) {
          fs.mkdirSync(uploadsDir, { recursive: true });
        }
        audioPath = path.join(uploadsDir, `project_${projectId}_audio${ext}`);
        fs.copyFileSync(req.file.path, audioPath);
        try { fs.unlinkSync(req.file.path); } catch {}
        await storage.updateProject(projectId, { audio: audioPath });
      }
      if (!audioPath || !fs.existsSync(audioPath)) {
        return res.status(400).json({ message: "Audio file not found — upload MP3 first" });
      }

      await storage.updateProject(projectId, { status: "assembling" });
      await storage.updateProductionStatus(projectId, {
        status: "assembling",
        progress: 0,
        currentStep: "Подготовка к финальной склейке...",
        error: null,
      });

      // Parse optional assembly plan from Claude analysis
      let assemblyPlan: Array<{ frameIndex: number; startOffset: number }> | undefined;
      if (req.body.assemblyPlan) {
        try {
          assemblyPlan = JSON.parse(req.body.assemblyPlan);
          console.log(`[Assembly] Using Claude assembly plan: ${assemblyPlan?.length} frames`);
        } catch {
          console.warn("[Assembly] Failed to parse assemblyPlan JSON, ignoring");
        }
      }

      // Auto-run analyze-assembly if no plan was provided
      if (!assemblyPlan && project.videos && project.videos.length > 0 && project.timings) {
        try {
          console.log(`[Assembly] No assemblyPlan provided — running auto analyze-assembly for project ${projectId}`);
          const timings = project.timings as any;
          const frames = timings.frames || [];
          const SOURCE_DUR = 4.0;
          const autoFrameData: any[] = [];
          for (let i = 0; i < frames.length; i++) {
            const videoUrl = (project.videos || [])[i];
            if (!videoUrl || videoUrl.startsWith("error:") || videoUrl === "") continue;
            const frame = frames[i];
            const nextFrame = frames[i + 1] || null;
            const segmentStart = frame.start;
            const totalDurAuto = (timings.totalDuration || frames[frames.length - 1].end) + 1.5;
            const segmentEnd = nextFrame ? nextFrame.start : Math.max(frame.end, totalDurAuto);
            const segmentDuration = Math.max(0.5, segmentEnd - segmentStart);
            const mode = segmentDuration <= SOURCE_DUR ? "trim" : "slow-motion";
            const maxOffset = Math.max(0, SOURCE_DUR - segmentDuration - 0.2);
            autoFrameData.push({
              frameIndex: i,
              frameNumber: frame.frameNumber,
              text: frame.text || "",
              segmentDuration: parseFloat(segmentDuration.toFixed(2)),
              mode,
              maxOffset: parseFloat(maxOffset.toFixed(2)),
              imagePromptSnippet: (frame.image_prompt || "").slice(0, 80),
              animationPromptSnippet: (frame.animation_prompt || "").slice(0, 60),
            });
          }
          const autoPrompt = `Ты — опытный монтажёр вирусных вертикальных видео (Instagram Reels / TikTok).

Тебе нужно проанализировать каждый кадр и порекомендовать: с какого момента начинать воспроизведение 4-секундного Seedance-видео.

КОНТЕКСТ:
- Каждый кадр = 4-секундное видео от AI-аниматора Seedance 1.5
- Для кадров в режиме "trim": видео ОБРЕЗАЕТСЯ до нужной длительности → выбор startOffset определяет КАКУЮ часть видео мы показываем
- Для кадров в режиме "slow-motion": видео ЗАМЕДЛЯЕТСЯ → startOffset всегда 0 (нужно всё видео)
- startOffset = сколько секунд пропустить в начале 4s-видео (диапазон: 0.0 до maxOffset)

ПРИНЦИПЫ ХОРОШЕГО МОНТАЖА:
- Для trim-кадров: если animation_prompt начинается с "slow crane shot rising" или "slow pull back" — рекомендуй startOffset=0.3-0.5s, чтобы пропустить медленный старт движения и показать основную часть сцены
- Для trim-кадров: если это портрет (close_up face) — startOffset=0 (показываем с самого начала)
- Для trim-кадров: если это широкий план с атмосферой — startOffset=0.2-0.5s чтобы камера уже "вошла" в сцену
- Для slow-motion — всегда 0

КАДРЫ:
${autoFrameData.map(f => `Кадр #${f.frameNumber} (frameIndex=${f.frameIndex}):
  Текст: "${f.text.slice(0, 100)}"
  Режим: ${f.mode} | Длительность сегмента: ${f.segmentDuration}s | Max startOffset: ${f.maxOffset}s
  Изображение: ${f.imagePromptSnippet || "(нет)"}
  Анимация: ${f.animationPromptSnippet || "(нет)"}`).join("\n\n")}

Верни JSON массив — ТОЛЬКО JSON, без пояснений:
[{ "frameIndex": 0, "startOffset": 0.0 }, ...]

Количество элементов = ${autoFrameData.length}.
startOffset для slow-motion кадров ВСЕГДА = 0.
startOffset НЕ должен превышать maxOffset кадра.`;

          const autoAnalysisResponse = await anthropic.messages.create({
            model: "claude-haiku-4-5",
            max_tokens: 2000,
            messages: [{ role: "user", content: autoPrompt }],
          });
          const autoRawText = (autoAnalysisResponse.content.find((b: any) => b.type === "text") as any)?.text || "[]";
          const autoJsonMatch = autoRawText.match(/\[[\s\S]*\]/);
          if (autoJsonMatch) {
            const autoPlanRaw = JSON.parse(autoJsonMatch[0]) as Array<{ frameIndex: number; startOffset: number }>;
            assemblyPlan = autoFrameData.map(f => {
              const entry = autoPlanRaw.find(p => p.frameIndex === f.frameIndex);
              const rawOffset = entry?.startOffset ?? 0;
              const safeOffset = parseFloat(Math.min(Math.max(0, rawOffset), f.maxOffset).toFixed(2));
              return { frameIndex: f.frameIndex, startOffset: safeOffset };
            });
            console.log(`[Assembly] Auto analyze-assembly completed: ${assemblyPlan.length} frames planned`);
          }
        } catch (autoErr: any) {
          console.warn(`[Assembly] Auto analyze-assembly failed, proceeding without plan: ${autoErr.message}`);
        }
      }

      assembleVideoProcess(projectId, audioPath, assemblyPlan).catch((err) => {
        console.error("Assembly process error:", err);
      });

      res.json({ success: true, message: "Video assembly started" });
    } catch (error: any) {
      console.error("Error starting assembly:", error);
      if (req.file) {
        try { fs.unlinkSync(req.file.path); } catch {}
      }
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/download/:projectId/final", async (req, res) => {
    try {
      const projectId = parseInt(req.params.projectId);
      if (isNaN(projectId)) {
        return res.status(400).json({ message: "Invalid project ID" });
      }
      const project = await storage.getProject(projectId);
      if (!project || !project.finalVideo) {
        return res.status(404).json({ message: "Final video not found" });
      }
      const isLocalPath = project.finalVideo.startsWith("/tmp/");
      if (!isLocalPath) {
        const signedUrl = await getSignedDownloadUrl(project.finalVideo, 1800);
        return res.redirect(signedUrl);
      }
      if (!fs.existsSync(project.finalVideo)) {
        await storage.updateProject(projectId, { status: "videos_ready", finalVideo: null });
        await storage.updateProductionStatus(projectId, { status: "cancelled", progress: 0, currentStep: "Файл потерян — требуется пересборка", error: null });
        return res.status(404).json({ message: "Файл видео не найден. Статус сброшен — запустите склейку заново." });
      }
      res.download(project.finalVideo, `final_video_${projectId}.mp4`);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/download/:projectId/timings", async (req, res) => {
    try {
      const projectId = parseInt(req.params.projectId);
      if (isNaN(projectId)) {
        return res.status(400).json({ message: "Invalid project ID" });
      }
      const project = await storage.getProject(projectId);
      if (!project || !project.timings) {
        return res.status(404).json({ message: "Timings not found" });
      }
      const timings = project.timings as any;
      let csv = "Frame,Start,End,Duration,Text\n";
      for (const frame of timings.frames) {
        csv += `${frame.frameNumber},${frame.start.toFixed(1)},${frame.end.toFixed(1)},${frame.duration.toFixed(1)},"${frame.text.replace(/"/g, '""')}"\n`;
      }
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", `attachment; filename=timings_project_${projectId}.csv`);
      res.send(csv);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/generate-frame-prompts", async (req, res) => {
    try {
      const parsed = projectIdSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request: projectId is required" });
      }
      const id = parsed.data.projectId;
      const project = await storage.getProject(id);
      if (!project) return res.status(404).json({ message: "Project not found" });
      if (!project.timings) return res.status(400).json({ message: "No timings — process Whisper first" });
      if (!project.scenario) return res.status(400).json({ message: "No scenario" });

      const timings = project.timings as any;
      const scenario = project.scenario as any;
      const frameTexts = (timings.frames || []).map((f: any) => ({
        frameNumber: f.frameNumber,
        text: f.text,
        duration: f.duration,
      }));

      const isCustomProject = scenario.structure === "custom";
      const visualStyle = scenario.visual_style ||
        (isCustomProject
          ? "cinematic documentary photography, sharp focus, dramatic natural lighting, 9:16 vertical format"
          : "dark graphic novel illustration, noir cinematography, 9:16 vertical format");
      const colorAccent = scenario.color_accent || scenario.color_palette ||
        (isCustomProject ? "rich warm tones, deep shadows, cinematic contrast" : "cold blue and deep red lighting");
      const characterDesc = scenario.character?.description || null;
      const topic = scenario.topic || project.topic;

      // Analyze NB style collection images with Claude Vision for style-aware prompts
      let nbStyleAnalysis: string | null = null;
      if (project.selectedNbStyleId) {
        try {
          const nbPreset = await storage.getNbStylePreset(project.selectedNbStyleId);
          if (nbPreset) {
            // Collect up to 4 images: primary + collection images
            const collectionImages = await storage.getNbStyleImages(nbPreset.id);
            const imageUrlsToAnalyze: string[] = [];
            if (nbPreset.imageUrl) imageUrlsToAnalyze.push(nbPreset.imageUrl);
            for (const img of collectionImages.slice(0, 3)) {
              if (img.imageUrl && !imageUrlsToAnalyze.includes(img.imageUrl)) {
                imageUrlsToAnalyze.push(img.imageUrl);
              }
            }

            // Download images from GCS as base64 for Claude Vision
            const visionContent: any[] = [];
            for (const imgUrl of imageUrlsToAnalyze.slice(0, 4)) {
              const result = await downloadNbStyleImageAsBuffer(imgUrl);
              if (result) {
                visionContent.push({
                  type: "image",
                  source: { type: "base64", media_type: result.mimeType, data: result.buffer.toString("base64") },
                });
              }
            }

            if (visionContent.length > 0) {
              visionContent.push({
                type: "text",
                text: `Это изображения из коллекции стиля "${nbPreset.name}".
${nbPreset.description ? `Описание стиля: ${nbPreset.description}` : ""}
${nbPreset.colorPalette ? `Цветовая палитра: ${nbPreset.colorPalette}` : ""}
${nbPreset.atmosphere ? `Атмосфера: ${nbPreset.atmosphere}` : ""}

Проанализируй КОНКРЕТНЫЕ технические характеристики этого стиля для использования в промптах Nano Banana:

1. ТЕХНИКА: (акварель/масло/карандаш/цифровая живопись/анимационный стиль/и т.д.)
2. ЦВЕТОВАЯ ПАЛИТРА: (точные цвета, насыщенность, контраст)
3. ОСВЕЩЕНИЕ: (мягкое/жёсткое/драматическое/цветное/направление)
4. ТЕКСТУРЫ И ЛИНИИ: (штриховка/гладкие/зернистые/пастозные мазки)
5. ХАРАКТЕРНЫЕ ЭЛЕМЕНТЫ: (уникальные детали визуального стиля)
6. ФОРМУЛА СТИЛЯ ДЛЯ ПРОМПТА: напиши 1-2 строки на АНГЛИЙСКОМ, которые нужно добавить в конец каждого промпта для Nano Banana, чтобы результат соответствовал этому стилю.

Отвечай кратко и точно — это будет использоваться как инструкция для генерации промптов изображений.`,
              });

              console.log(`[FramePrompts] Analyzing ${visionContent.length - 1} NB style images with Claude Vision for "${nbPreset.name}"`);
              const visionResp = await anthropic.messages.create({
                model: "claude-sonnet-4-6",
                max_tokens: 800,
                messages: [{ role: "user", content: visionContent }],
              });
              nbStyleAnalysis = (visionResp.content.find((b: any) => b.type === "text") as any)?.text || null;
              console.log(`[FramePrompts] NB style analysis: ${nbStyleAnalysis?.slice(0, 200)}...`);
            }
          }
        } catch (e: any) {
          console.warn(`[FramePrompts] NB style analysis failed (${e.message}), proceeding without style context`);
        }
      }

      const systemPrompt = getFramePromptsSystemPrompt(topic, visualStyle, colorAccent, characterDesc, nbStyleAnalysis);

      const SHOT_ROTATION = ["extreme_close_up", "medium", "wide", "close_up", "detail", "medium", "extreme_wide", "close_up", "overhead", "medium", "detail", "wide", "pov", "close_up", "extreme_close_up", "medium", "wide", "detail", "medium", "close_up", "extreme_wide", "overhead", "detail", "medium", "wide", "close_up", "pov", "extreme_close_up", "medium", "detail", "wide", "close_up", "medium", "detail", "overhead", "extreme_close_up", "wide", "medium", "close_up", "detail"];
      const SUBJECT_ROTATION = ["character_face", "environment", "object", "character_action", "crowd", "architecture", "character_face", "nature_element", "object", "character_action", "environment", "symbolic", "character_face", "object", "crowd", "character_action", "architecture", "character_face", "environment", "detail", "crowd", "object", "character_action", "nature_element", "character_face", "architecture", "symbolic", "object", "character_action", "environment", "crowd", "character_face", "object", "architecture", "nature_element", "character_action", "symbolic", "environment", "crowd", "object"];

      const shotPlan = frameTexts.map((f: any, i: number) => ({
        frameNumber: f.frameNumber,
        shot_type: SHOT_ROTATION[i % SHOT_ROTATION.length],
        subject_focus: SUBJECT_ROTATION[i % SUBJECT_ROTATION.length],
      }));

      console.log(`[FramePrompts] Generating prompts for ${frameTexts.length} frames, project ${id}`);

      // Batch Claude calls: max 10 frames per request to prevent output truncation
      const BATCH_SIZE = 10;
      const promptsArray: any[] = [];

      // Full voiceover text — passed as narrative context in every batch
      const fullVoiceover = frameTexts.map((f: any) => f.text).join(" ");

      for (let batchStart = 0; batchStart < frameTexts.length; batchStart += BATCH_SIZE) {
        const batchFrames = frameTexts.slice(batchStart, batchStart + BATCH_SIZE);
        const batchShots = shotPlan.slice(batchStart, batchStart + BATCH_SIZE);
        const batchNum = Math.floor(batchStart / BATCH_SIZE) + 1;
        const totalBatches = Math.ceil(frameTexts.length / BATCH_SIZE);

        const userMessage = `Тема: ${topic}

━━━ ПОЛНЫЙ ТЕКСТ ОЗВУЧКИ ━━━
"${fullVoiceover}"
━━━━━━━━━━━━━━━━━━━━━━━━━━━

═══ ШАГ 1: ОПРЕДЕЛИ ГЛАВНЫЙ СЕТТИНГ РОЛИКА (сделай это мысленно перед генерацией) ═══
Прочитай весь текст и ответь себе:
• ГДЕ происходит действие? (конкретное место: дом, завод, улица, офис и т.д.)
• ЧТО является главным предметом/продуктом/явлением?
• КТО главный герой или субъект действия?
Держи этот сеттинг в уме при создании КАЖДОГО промпта — все кадры происходят в одной и той же вселенной этого ролика.

═══ ШАГ 2: ПРАВИЛА ДЛЯ КАЖДОГО КАДРА ═══
• ПОЛНОЕ ПРЕДЛОЖЕНИЕ → визуализируй буквально то, о чём говорится, оставаясь в сеттинге ролика
• ФРАГМЕНТ (часть предложения, обрывается на середине) → найди это предложение в полном тексте выше, восстанови полный смысл, визуализируй весь смысл — НЕ только это слово/обрывок
• НИКОГДА не интерпретируй слово буквально если оно метафора или часть большего контекста
  Пример: "бетонная пленка" в тексте про выгребную яму = жировой налёт на стенках ямы, НЕ строительный бетон
  Пример: "грунте" в тексте про септик = почва вокруг дренажного поля септика, НЕ карьер или поле

ОБЯЗАТЕЛЬНЫЙ ПЛАН ЧЕРЕДОВАНИЯ — используй ТОЧНО эти shot_type и subject_focus:
${batchShots.map((s: any) => `Кадр ${s.frameNumber}: shot_type="${s.shot_type}", subject_focus="${s.subject_focus}"`).join("\n")}

Кадры этого батча (${batchFrames.length} штук, батч ${batchNum}/${totalBatches}):

${batchFrames.map((f: any) => `Кадр ${f.frameNumber} (${f.duration}с): "${f.text}"`).join("\n")}

⚠️ КРИТИЧЕСКИ ВАЖНО:
1. Каждый промпт должен быть узнаваемо связан с ТЕМОЙ и СЕТТИНГОМ всего ролика
2. Если кадр — фрагмент предложения — смотри его в полном тексте озвучки, визуализируй ПОЛНЫЙ СМЫСЛ фразы
3. Перед каждым промптом спроси себя: "Зритель сразу поймёт, что это ролик про [тему]?"
4. Неоднозначные слова — всегда трактуй через призму темы ролика, не буквально

Верни JSON-массив ТОЛЬКО для этих ${batchFrames.length} кадров (номера ${batchFrames[0].frameNumber}–${batchFrames[batchFrames.length - 1].frameNumber}).`;

        console.log(`[FramePrompts] Batch ${batchNum}/${totalBatches}: frames ${batchFrames[0].frameNumber}–${batchFrames[batchFrames.length - 1].frameNumber}`);

        const response = await anthropic.messages.create({
          model: "claude-sonnet-4-6",
          max_tokens: 8000,
          system: systemPrompt,
          messages: [{ role: "user", content: userMessage }],
        });

        const text = response.content
          .filter((b: any) => b.type === "text")
          .map((b: any) => b.text)
          .join("");

        const jsonMatch = text.match(/\[[\s\S]*\]/);
        if (!jsonMatch) {
          console.error(`[FramePrompts] Batch ${batchNum} returned no valid JSON. Raw: ${text.slice(0, 300)}`);
          return res.status(500).json({ message: `Батч ${batchNum}: Claude не вернул корректный JSON` });
        }

        let batchPrompts: any[];
        try {
          batchPrompts = JSON.parse(jsonMatch[0]);
        } catch {
          return res.status(500).json({ message: `Батч ${batchNum}: ошибка парсинга JSON` });
        }

        console.log(`[FramePrompts] Batch ${batchNum}: got ${batchPrompts.length}/${batchFrames.length} prompts`);
        if (batchPrompts.length < batchFrames.length) {
          console.warn(`[FramePrompts] Batch ${batchNum} truncated: expected ${batchFrames.length}, got ${batchPrompts.length}`);
        }
        promptsArray.push(...batchPrompts);
      }

      console.log(`[FramePrompts] Total prompts collected: ${promptsArray.length}/${timings.frames.length}`);

      const updatedFrames = timings.frames.map((frame: any, i: number) => {
        const prompt = promptsArray[i] || promptsArray.find((p: any) => p.frameNumber === frame.frameNumber);
        if (prompt) {
          return {
            ...frame,
            image_prompt: prompt.image_prompt,
            animation_prompt: prompt.animation_prompt,
            shot_type: prompt.shot_type || "medium",
          };
        }
        // Fallback: keep existing prompt if any, otherwise mark frame as needing a prompt
        if (frame.image_prompt) return frame;
        console.warn(`[FramePrompts] Frame ${frame.frameNumber} (index ${i}) got no prompt from Claude`);
        return frame;
      });

      const updatedTimings = { ...timings, frames: updatedFrames, promptsGenerated: true };
      await storage.updateProject(id, { timings: updatedTimings });

      console.log(`[FramePrompts] Saved ${updatedFrames.length} frame prompts for project ${id}`);
      res.json({ success: true, frameCount: updatedFrames.length });
    } catch (error: any) {
      console.error("Error generating frame prompts:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/generate-animation-prompts-from-images", async (req, res) => {
    try {
      const parsed = projectIdSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid request" });

      const id = parsed.data.projectId;
      const project = await storage.getProject(id);
      if (!project) return res.status(404).json({ message: "Project not found" });
      if (!project.images || !project.timings) {
        return res.status(400).json({ message: "Need images and timings first" });
      }

      const images = project.images as string[];
      const timings = project.timings as any;
      const frames = timings.frames || [];

      const VISION_SYSTEM = `You are a cinematic animation director for Grok image-to-video AI.

CRITICAL RULE: You are bringing an EXISTING painted/illustrated/photographic image to life.
DO NOT invent new characters, new scenes, or new visual content.
Describe ONLY the subtle physical movement of elements ALREADY VISIBLE in this specific image.

Grok will hallucinate entirely new content if you say "figure walks" or "person turns" in a generic way.
Instead, name the SPECIFIC elements you see and describe how THEY come to life.

═══ STEP 1: IDENTIFY what's in the image ═══
Look carefully. Name the specific painted/illustrated elements:
- What is the main subject? (a hand, a face, a soldier, ruins, a crowd, fire, water, etc.)
- What material/medium? (oil painting, dark illustration, photograph, graphic novel art, etc.)
- What lighting? (warm amber, cold blue, dramatic chiaroscuro, candlelight, etc.)
- What atmosphere? (dark fog, dust particles, smoke, snow, rain, heat haze)

═══ STEP 2: WRITE the animation — element-specific movement ═══

PAINTED/ILLUSTRATED HAND or GESTURE:
→ "the [painted/illustrated] [fingers/fist/palm] subtly [shift/settle/tense], [fabric/sleeve] fabric catches a slow breath of air, [warm/cold] light plays across [painted/illustrated] skin texture, slow macro push in"

FACE / PORTRAIT (painted or illustrated):
→ "micro-tension builds in the [jaw/brow] of the painted [face], [eyes] shift infinitesimally, [warm/cold] [painted] light source deepens slightly, camera breathes slowly forward toward the face"

FIGURE / BODY (already in image):
→ "the [specific clothing: coat/armor/robe] fabric settles with slow weight, [hair/strands] shift imperceptibly in still air, the [painted/illustrated] form gains living depth, slow cinematic push in"

FIRE / EMBERS / FLAME:
→ "organic [amber/orange] flame pulses with living rhythm, glowing embers drift upward slowly, [warm/golden] light plays across [the stone/the face/the wood], camera holds absolutely still"

SMOKE / FOG / DUST / ASH:
→ "[grey/white] particles drift imperceptibly through [warm/cold] light, atmospheric haze deepens, [color] light rays gain volumetric depth, subtle camera drift [left/right]"

ARCHITECTURE / RUINS / BUILDINGS:
→ "slow crane shot rising along [the structure], revealing full height, dust particles suspended in [golden/grey] light, atmosphere deepens with volumetric haze"

WATER / REFLECTIONS:
→ "water surface ripples outward in slow organic motion, light caustics dance across [stones/walls], camera holds static, ambient [cool/warm] light shifts subtly"

WIDE SHOT / LANDSCAPE / CROWD:
→ "slow sweeping camera drift [left/right], atmospheric haze drifts across the scene, dust particles suspended in [golden/silver] light, distant elements barely stirring"

═══ STEP 3: SAFETY additions ═══
Add these protective phrases if you see these elements:
- Lantern/torch hanging: "lantern rigidly fixed, NO swinging, shadow completely anchored"
- Open mouth visible: "mouth sealed, NO lip movement, NO vocalization"
- Hands touching objects: "objects completely fixed in space, NO tracking following hands"

═══ OUTPUT FORMAT ═══
2-3 sentences in English. Be SPECIFIC — name what you actually see (the pointing fist, the dark oil-paint background, the olive-green coat sleeve, the harsh chiaroscuro light). 
End with: "smooth fluid motion, 9:16 vertical, no scene change, 4 seconds"

NEVER use generic placeholders like [object] — replace with what you actually see.
NEVER describe new characters appearing — only animate existing painted/illustrated elements.`;

      console.log(`[VisionPrompts] Starting Vision analysis for ${Math.min(images.length, frames.length)} frames`);

      const BATCH_SIZE = 3;
      const updatedFrames = [...frames];

      for (let i = 0; i < Math.min(images.length, frames.length); i += BATCH_SIZE) {
        const batchPromises: Promise<void>[] = [];

        for (let batchIdx = 0; batchIdx < BATCH_SIZE; batchIdx++) {
          const frameIdx = i + batchIdx;
          if (frameIdx >= frames.length || frameIdx >= images.length) break;

          const imageUrl = images[frameIdx];
          if (!imageUrl || imageUrl.startsWith("error:")) continue;

          batchPromises.push((async () => {
            try {
              // Vertex AI does not support type:"url" — fetch image and send as base64
              const resolvedImageUrl = imageUrl.startsWith("http") ? imageUrl : `${getServerBaseUrl()}${imageUrl}`;
              const imgFetch = await fetch(resolvedImageUrl);
              if (!imgFetch.ok) throw new Error(`Failed to fetch image: ${imgFetch.status}`);
              const imgBuffer = await imgFetch.arrayBuffer();
              const base64Data = Buffer.from(imgBuffer).toString("base64");
              const mediaType = (imgFetch.headers.get("content-type") || "image/png").split(";")[0].trim() as "image/jpeg" | "image/png" | "image/gif" | "image/webp";

              const response = await anthropic.messages.create({
                model: "claude-haiku-4-5",
                max_tokens: 400,
                system: VISION_SYSTEM,
                messages: [{
                  role: "user",
                  content: [
                    {
                      type: "image",
                      source: { type: "base64", media_type: mediaType, data: base64Data },
                    },
                    {
                      type: "text",
                      text: "Analyze this image carefully. Name the specific painted/illustrated elements you see, then write the Grok animation prompt following the system rules. Remember: only animate what's already in the image.",
                    }
                  ]
                }],
              });

              const animPrompt = response.content
                .filter((b: any) => b.type === "text")
                .map((b: any) => b.text)
                .join("").trim();

              if (animPrompt) {
                updatedFrames[frameIdx] = {
                  ...updatedFrames[frameIdx],
                  animation_prompt: animPrompt,
                  visionGenerated: true,
                };
              }
              console.log(`[VisionPrompts] Frame ${frameIdx + 1}/${frames.length}: OK`);
            } catch (err: any) {
              console.warn(`[VisionPrompts] Frame ${frameIdx + 1} failed: ${err.message}`);
            }
          })());
        }

        await Promise.all(batchPromises);
      }

      const updatedTimings = { ...timings, frames: updatedFrames, visionPromptsGenerated: true };
      await storage.updateProject(id, { timings: updatedTimings });

      const successCount = updatedFrames.filter((f: any) => f.visionGenerated).length;
      console.log(`[VisionPrompts] Done: ${successCount}/${frames.length} frames updated`);
      res.json({ success: true, frameCount: successCount });
    } catch (error: any) {
      console.error("Error in Vision prompt generation:", error);
      res.status(500).json({ message: error.message });
    }
  });

  const videoUpload = multer({
    dest: "/tmp/uploads/",
    limits: { fileSize: 500 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (file.mimetype.startsWith("video/") || file.originalname.endsWith(".mp4")) {
        cb(null, true);
      } else {
        cb(new Error("Only video files are allowed"));
      }
    },
  });

  const SUBTITLE_STYLES: Record<string, { name: string; fontsize: number; fontcolor: string; outlineColor: string; outline: number; shadow: number; boxEnabled: boolean; boxcolor: string; bold: boolean; italic: boolean }> = {
    classic:          { name: "Классический белый",   fontsize: 26, fontcolor: "#FFFFFF", outlineColor: "#000000", outline: 3, shadow: 2, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
    bold_yellow:      { name: "Жёлтый жирный",        fontsize: 30, fontcolor: "#FFFF00", outlineColor: "#000000", outline: 4, shadow: 3, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
    tiktok_bold:      { name: "ТикТок белый",          fontsize: 28, fontcolor: "#FFFFFF", outlineColor: "#000000", outline: 5, shadow: 0, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
    tiktok_yellow:    { name: "ТикТок жёлтый",         fontsize: 30, fontcolor: "#FFE500", outlineColor: "#1A1400", outline: 5, shadow: 0, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
    tiktok_big:       { name: "Крупный ударный",       fontsize: 38, fontcolor: "#FFFF00", outlineColor: "#000000", outline: 6, shadow: 3, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
    box_black:        { name: "Чёрная подложка",       fontsize: 24, fontcolor: "#FFFFFF", outlineColor: "#000000", outline: 0, shadow: 0, boxEnabled: true,  boxcolor: "#000000@0.75",bold: true,  italic: false },
    box_red:          { name: "Красная подложка",      fontsize: 24, fontcolor: "#FFFFFF", outlineColor: "#000000", outline: 0, shadow: 0, boxEnabled: true,  boxcolor: "#CC0000@0.85",bold: true,  italic: false },
    neon_cyan:        { name: "Неон голубой",           fontsize: 28, fontcolor: "#00FFFF", outlineColor: "#003333", outline: 2, shadow: 2, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
    cinema:           { name: "Кино-стиль",             fontsize: 23, fontcolor: "#FFFFFF", outlineColor: "#000000", outline: 1, shadow: 1, boxEnabled: true,  boxcolor: "#000000@0.65",bold: false, italic: false },
    gradient_purple:  { name: "Фиолетовый акцент",     fontsize: 28, fontcolor: "#E0B0FF", outlineColor: "#2D0050", outline: 3, shadow: 2, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
    outline_thick:    { name: "Толстая обводка",        fontsize: 32, fontcolor: "#FFFFFF", outlineColor: "#000000", outline: 7, shadow: 0, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
    fire_orange:      { name: "Огненный оранжевый",    fontsize: 29, fontcolor: "#FF6600", outlineColor: "#1A0A00", outline: 4, shadow: 2, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
  };

  app.get("/api/subtitle-styles", (_req, res) => {
    const styles = Object.entries(SUBTITLE_STYLES).map(([key, style]) => ({
      id: key,
      name: style.name,
    }));
    res.json(styles);
  });

  app.post("/api/projects/:id/generate-sfx", async (req, res) => {
    try {
      const projectId = parseInt(req.params.id);
      console.log(`[SFX] Starting SFX generation for project ${projectId}`);
      if (isNaN(projectId)) return res.status(400).json({ message: "Invalid project ID" });

      const project = await storage.getProject(projectId);
      if (!project) return res.status(404).json({ message: "Project not found" });
      if (!project.finalVideo) return res.status(400).json({ message: "Сначала соберите видео (финальная склейка)" });
      if (!project.timings) return res.status(400).json({ message: "Нет таймингов" });

      if (!process.env.ELEVENLABS_API_KEY) {
        return res.status(400).json({ message: "ELEVENLABS_API_KEY not configured" });
      }

      const sfxVolume = parseFloat(req.body.volume || "0.12");
      const timings = project.timings as any;
      const frames = timings.frames || [];
      const scenario = project.scenario as any;
      const topic = scenario?.topic || project.topic;

      await storage.updateProductionStatus(projectId, {
        status: "assembling",
        progress: 5,
        currentStep: "Claude анализирует кадры для звуковых эффектов...",
        error: null,
      });

      res.json({ success: true, message: "SFX generation started" });

      (async () => {
        try {
          const frameDescriptions = frames.map((f: any, i: number) => {
            const nextFrame = frames[i + 1];
            const end = nextFrame ? nextFrame.start : (f.end + 1.5);
            return {
              frameNumber: f.frameNumber,
              text: f.text,
              imagePrompt: f.image_prompt || "",
              start: f.start,
              end: end,
              duration: Math.max(0.5, end - f.start),
            };
          });

          const claudePrompt = `Ты — саунд-дизайнер для коротких вирусных видео. Тебе дали список кадров из ролика про "${topic}".

Для КАЖДОГО кадра создай короткое описание звукового эффекта (SFX) на АНГЛИЙСКОМ. Этот промпт пойдёт в ElevenLabs Sound Effects API.

ПРАВИЛА:
1. SFX должен ТОЧНО соответствовать визуальному содержанию кадра
2. Описание 5-15 слов, конкретное и атмосферное
3. НЕ используй музыку — только звуковые эффекты и атмосферу
4. Примеры хороших описаний:
   - Сковородка с маслом: "hot oil sizzling and crackling in a frying pan"
   - Вода из трубы: "water gushing and splashing from a large industrial pipe"
   - Толпа: "distant crowd murmuring in a large hall"
   - Лаборатория: "eerie laboratory ambient with quiet electronic hum"
   - Документы/бумаги: "papers rustling and shuffling on wooden desk"
   - Завод: "industrial factory ambient noise with distant machinery"
   - Ветер/природа: "cold wind howling through empty field"

КАДРЫ:
${frameDescriptions.map((f: any) => `Кадр ${f.frameNumber} (${f.duration.toFixed(1)}с): Текст: "${f.text}" | Визуал: "${f.imagePrompt.slice(0, 120)}"`).join("\n")}

Верни JSON массив, ТОЛЬКО JSON:
[{"frameNumber": 1, "sfx_prompt": "...описание звука на английском..."}, ...]

Количество элементов = ${frameDescriptions.length}.`;

          const claudeResponse = await anthropic.messages.create({
            model: "claude-haiku-4-5",
            max_tokens: 4000,
            messages: [{ role: "user", content: claudePrompt }],
          });

          const claudeText = (claudeResponse.content.find((b: any) => b.type === "text") as any)?.text || "[]";
          const jsonMatch = claudeText.match(/\[[\s\S]*\]/);
          if (!jsonMatch) throw new Error("Claude не вернул JSON с описаниями звуков");

          const sfxDescriptions = JSON.parse(jsonMatch[0]) as Array<{ frameNumber: number; sfx_prompt: string }>;
          console.log(`[SFX] Claude generated ${sfxDescriptions.length} SFX descriptions`);

          await storage.updateProductionStatus(projectId, {
            progress: 15,
            currentStep: `Генерация ${sfxDescriptions.length} звуковых эффектов через ElevenLabs...`,
          });

          const sfxFrames: SfxFrameDescription[] = sfxDescriptions.map((desc) => {
            const frameInfo = frameDescriptions.find((f: any) => f.frameNumber === desc.frameNumber);
            return {
              frameNumber: desc.frameNumber,
              sfxPrompt: desc.sfx_prompt,
              duration: frameInfo?.duration || 3,
              start: frameInfo?.start || 0,
              end: frameInfo?.end || 3,
            };
          });

          const sfxFiles = await generateAllSfx(sfxFrames, projectId, (done, total) => {
            const progress = 15 + Math.round((done / total) * 60);
            storage.updateProductionStatus(projectId, {
              progress,
              currentStep: `Сгенерировано ${done}/${total} звуковых эффектов...`,
            });
          });

          if (sfxFiles.length === 0) {
            throw new Error("Не удалось сгенерировать ни одного звукового эффекта");
          }

          console.log(`[SFX] Generated ${sfxFiles.length}/${sfxFrames.length} SFX files`);

          await storage.updateProductionStatus(projectId, {
            progress: 80,
            currentStep: "Микширование звуковых эффектов с видео...",
          });

          let videoPath = project.finalVideo!;
          const isLocalTmp = videoPath.startsWith("/tmp/") && fs.existsSync(videoPath);
          if (!isLocalTmp) {
            const tmpVideoPath = path.join(os.tmpdir(), `sfx_input_${projectId}.mp4`);
            console.log(`[SFX] Downloading video from storage: ${videoPath.slice(0, 80)}...`);
            const signedUrl = await getSignedDownloadUrl(videoPath, 600);
            const videoResponse = await fetch(signedUrl);
            if (!videoResponse.ok) throw new Error(`Failed to download video from storage: ${videoResponse.status}`);
            const videoBuffer = Buffer.from(await videoResponse.arrayBuffer());
            fs.writeFileSync(tmpVideoPath, videoBuffer);
            console.log(`[SFX] Downloaded video: ${(videoBuffer.length / 1024 / 1024).toFixed(1)}MB`);
            videoPath = tmpVideoPath;
          }

          const outputPath = path.join(os.tmpdir(), `sfx_final_${projectId}.mp4`);
          const { cmd, args } = buildSfxMixCommand(videoPath, sfxFiles, outputPath, sfxVolume);

          await new Promise<void>((resolve, reject) => {
            console.log(`[SFX] Running: ${cmd} ${args.slice(0, 5).join(" ")}...`);
            execFile(cmd, args, { maxBuffer: 50 * 1024 * 1024 }, (error, stdout, stderr) => {
              if (error) {
                console.error(`[SFX] FFmpeg error: ${stderr}`);
                reject(new Error(`FFmpeg SFX mix failed: ${error.message}`));
              } else {
                console.log(`[SFX] FFmpeg mix completed: ${outputPath}`);
                resolve();
              }
            });
          });

          if (!fs.existsSync(outputPath)) {
            throw new Error("SFX output file not found after FFmpeg");
          }

          let sfxVideoPath = outputPath;
          try {
            const storageKey = `videos/project_${projectId}/sfx_video.mp4`;
            const gcsUrl = await uploadVideoToStorage(outputPath, storageKey);
            sfxVideoPath = gcsUrl || outputPath;
            console.log(`[SFX] Uploaded to storage: ${sfxVideoPath}`);
          } catch (uploadErr: any) {
            console.warn(`[SFX] Storage upload failed, using local: ${uploadErr.message}`);
          }

          const sfxData = {
            generatedAt: new Date().toISOString(),
            volume: sfxVolume,
            totalEffects: sfxFiles.length,
            descriptions: sfxDescriptions,
          };

          await storage.updateProject(projectId, { sfxVideo: sfxVideoPath, sfxData });
          await storage.updateProductionStatus(projectId, {
            status: "completed",
            progress: 100,
            currentStep: `SFX готов! ${sfxFiles.length} звуковых эффектов добавлено.`,
          });

          for (const sfx of sfxFiles) {
            try { fs.unlinkSync(sfx.sfxPath); } catch {}
          }
          try { fs.rmdirSync(path.join(os.tmpdir(), `sfx_project_${projectId}`)); } catch {}
          if (!isLocalTmp && videoPath.startsWith("/tmp/")) {
            try { fs.unlinkSync(videoPath); } catch {}
          }

        } catch (err: any) {
          console.error(`[SFX] Error for project ${projectId}:`, err);
          await storage.updateProductionStatus(projectId, {
            status: "completed",
            progress: 100,
            currentStep: "SFX: ошибка",
            error: err.message,
          });
        }
      })();

    } catch (error: any) {
      console.error("[SFX] Route error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/projects/:id/download-sfx", async (req, res) => {
    try {
      const projectId = parseInt(req.params.id);
      if (isNaN(projectId)) return res.status(400).json({ message: "Invalid project ID" });
      const project = await storage.getProject(projectId);
      if (!project || !project.sfxVideo) return res.status(404).json({ message: "SFX видео не найдено" });

      const isLocalPath = project.sfxVideo.startsWith("/tmp/");
      if (!isLocalPath) {
        const signedUrl = await getSignedDownloadUrl(project.sfxVideo, 1800);
        return res.redirect(signedUrl);
      }
      if (!fs.existsSync(project.sfxVideo)) {
        return res.status(404).json({ message: "SFX файл не найден на диске" });
      }
      res.download(project.sfxVideo, `sfx_video_${projectId}.mp4`);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/add-subtitles", videoUpload.single("video"), async (req, res) => {
    try {
      const projectId = parseInt(req.body.projectId);
      if (isNaN(projectId)) {
        return res.status(400).json({ message: "Invalid project ID" });
      }
      const styleId = req.body.style || "classic";
      const style = SUBTITLE_STYLES[styleId];
      if (!style) {
        return res.status(400).json({ message: "Invalid subtitle style" });
      }

      const project = await storage.getProject(projectId);
      if (!project) return res.status(404).json({ message: "Project not found" });
      if (!project.timings) return res.status(400).json({ message: "No timings data" });

      const uploadsDir = path.join(process.cwd(), "uploads");
      if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

      let videoPath: string | null = project.finalVideo;
      if (req.file) {
        const destPath = path.join(uploadsDir, `project_${projectId}_for_subtitles.mp4`);
        fs.copyFileSync(req.file.path, destPath);
        try { fs.unlinkSync(req.file.path); } catch {}
        videoPath = destPath;
      } else if (videoPath && !videoPath.startsWith("/tmp/")) {
        // Video is in cloud storage — download it first
        console.log(`[Subtitles] Downloading video from storage for project ${projectId}...`);
        const localPath = path.join(uploadsDir, `project_${projectId}_for_subtitles.mp4`);
        const signedUrl = await getSignedDownloadUrl(videoPath, 3600);
        const videoRes = await fetch(signedUrl);
        if (!videoRes.ok) throw new Error(`Failed to download video from storage: ${videoRes.status}`);
        const buffer = Buffer.from(await videoRes.arrayBuffer());
        fs.writeFileSync(localPath, buffer);
        videoPath = localPath;
        console.log(`[Subtitles] Downloaded ${(buffer.length / 1024 / 1024).toFixed(1)} MB`);
      }

      if (!videoPath || !fs.existsSync(videoPath)) {
        return res.status(400).json({ message: "No video file found" });
      }

      await storage.updateProject(projectId, { status: "subtitles_adding" });

      addSubtitlesProcess(projectId, videoPath, styleId).catch((err) => {
        console.error("Subtitles process error:", err);
      });

      res.json({ success: true, message: "Adding subtitles..." });
    } catch (error: any) {
      console.error("Error starting subtitle process:", error);
      if (req.file) { try { fs.unlinkSync(req.file.path); } catch {} }
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/download/:projectId/subtitled", async (req, res) => {
    try {
      const projectId = parseInt(req.params.projectId);
      if (isNaN(projectId)) return res.status(400).json({ message: "Invalid project ID" });
      const project = await storage.getProject(projectId);
      if (!project || !project.subtitledVideo) return res.status(404).json({ message: "Subtitled video not found" });
      const isLocalPath2 = project.subtitledVideo.startsWith("/tmp/");
      if (!isLocalPath2) {
        const signedUrl2 = await getSignedDownloadUrl(project.subtitledVideo, 1800);
        return res.redirect(signedUrl2);
      }
      if (!fs.existsSync(project.subtitledVideo)) return res.status(404).json({ message: "File not found on disk" });
      res.download(project.subtitledVideo, `subtitled_video_${projectId}.mp4`);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.delete("/api/projects/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ message: "Invalid project ID" });
      }
      // Clean up local audio file if present
      try {
        const proj = await storage.getProject(id);
        if (proj?.audio && fs.existsSync(proj.audio)) {
          fs.unlinkSync(proj.audio);
          console.log(`[Delete] Removed audio file: ${proj.audio}`);
        }
      } catch {}
      await storage.deleteProject(id);
      res.status(204).send();
    } catch (error: any) {
      console.error("Error deleting project:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // ─── Project settings (image generator / sref) ──────────────────────────────

  app.patch("/api/projects/:id/generator-settings", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid project ID" });

      const { imageGenerator, mjSpeed, selectedSrefCode, selectedNbStyleId } = req.body;
      const updates: Record<string, any> = {};
      if (imageGenerator !== undefined) updates.imageGenerator = imageGenerator;
      if (mjSpeed !== undefined) updates.mjSpeed = mjSpeed;
      if ("selectedSrefCode" in req.body) updates.selectedSrefCode = selectedSrefCode ?? null;
      if ("selectedNbStyleId" in req.body) updates.selectedNbStyleId = selectedNbStyleId ?? null;

      const project = await storage.updateProject(id, updates);
      res.json(project);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Resume image generation with Nano Banana after MJ circuit-breaker pause
  app.post("/api/projects/:id/resume-with-nb", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid project ID" });

      const project = await storage.getProject(id);
      if (!project) return res.status(404).json({ message: "Project not found" });
      if (project.status !== "mj_unavailable") {
        return res.status(400).json({ message: "Project is not paused for MJ fallback" });
      }

      // Switch generator to NB and reset status to images_generating
      await storage.updateProject(id, { imageGenerator: "nano_banana", status: "images_generating" });
      await storage.updateProductionStatus(id, {
        status: "generating",
        currentStep: "Переключились на Nano Banana 2, продолжаем генерацию...",
        progress: 0,
      });

      res.json({ success: true, message: "Resuming with Nano Banana 2" });

      // Fire off generation in background (same as the original generate-images call)
      generateImagesProcess(id).catch((err: any) => {
        console.error(`[resume-with-nb] Error:`, err.message);
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ─── Sref presets CRUD ───────────────────────────────────────────────────────

  app.get("/api/sref-presets", async (_req, res) => {
    try {
      const presets = await storage.getSrefPresets();
      res.json(presets);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/sref-presets", async (req, res) => {
    try {
      const parsed = insertSrefPresetSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid preset data", errors: parsed.error.errors });
      }
      const preset = await storage.createSrefPreset(parsed.data);
      res.json(preset);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/sref-presets/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid preset ID" });
      const preset = await storage.updateSrefPreset(id, req.body);
      if (!preset) return res.status(404).json({ message: "Preset not found" });
      res.json(preset);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.delete("/api/sref-presets/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid preset ID" });
      await storage.deleteSrefPreset(id);
      res.status(204).send();
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ─── Sref auto-select (Claude picks best sref for topic) ────────────────────

  app.post("/api/sref-auto-select", async (req, res) => {
    try {
      const { projectId } = req.body;
      if (!projectId) return res.status(400).json({ message: "projectId is required" });

      const project = await storage.getProject(projectId);
      if (!project) return res.status(404).json({ message: "Project not found" });

      const presets = await storage.getSrefPresets();
      if (presets.length === 0) {
        return res.json({ code: null, message: "Нет доступных стилей — добавьте пресеты на странице Стили" });
      }

      const anthropic = new Anthropic({
        apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY,
        baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL || undefined,
      });
      const presetsText = presets.map(p =>
        `Code: ${p.code}\nDescription: ${p.description}\nTags: ${(p.tags || []).join(", ")}`
      ).join("\n\n");

      const message = await anthropic.messages.create({
        model: "claude-haiku-4-5",
        max_tokens: 100,
        messages: [{
          role: "user",
          content: `You are an art director selecting the best Midjourney style reference (--sref) for a viral video.\n\nProject topic: ${project.topic}\n\nAvailable sref presets:\n${presetsText}\n\nSelect the SINGLE BEST matching sref code. Reply with ONLY the code number (e.g. "1234567890"), nothing else.`,
        }],
      });

      const code = (message.content[0] as any).text?.trim().replace(/[^0-9]/g, "") || null;
      if (!code) {
        return res.json({ code: null, message: "Клод не смог подобрать стиль" });
      }

      await storage.updateProject(projectId, { selectedSrefCode: code });
      const matchedPreset = presets.find(p => p.code === code);
      res.json({ code, description: matchedPreset?.description || "" });
    } catch (error: any) {
      console.error("Sref auto-select error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // ─── Sref smart import: analyze screenshot → extract code + description ────────

  app.post("/api/sref-presets/analyze-image", imageUpload.single("image"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ message: "No image file provided" });

      const uploadsDir = path.join(process.cwd(), "uploads", "previews");
      if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

      // Read file and convert to base64 for Claude Vision
      const imageBuffer = fs.readFileSync(req.file.path);
      const base64Image = imageBuffer.toString("base64");
      const mimeType = req.file.mimetype as "image/jpeg" | "image/png" | "image/webp" | "image/gif";

      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      const visionPromptText = `This is a screenshot from a Midjourney style reference page. Extract the following information and respond with ONLY valid JSON (no markdown, no code blocks):
{
  "code": "the sref number code (digits only, e.g. 2111397844)",
  "description": "the style name and description (e.g. 'Morning Monsters | No. 27 — Red, green, black versatile animated style')",
  "tags": ["tag1", "tag2", "tag3"]
}

Rules:
- "code": look for --sref followed by a number, extract ONLY the digits
- "description": combine the style name/title with any textual description visible
- "tags": 3-6 short descriptive tags based on the visual style (e.g. "dark", "animated", "cinematic", "horror")
- If you cannot find a sref code, set "code" to null
- Respond with ONLY the JSON object, nothing else`;

      const visionResult = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        max_tokens: 400,
        messages: [{
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: { url: `data:${mimeType};base64,${base64Image}`, detail: "low" },
            },
            { type: "text", text: visionPromptText },
          ],
        }],
      });

      const rawText = visionResult.choices[0]?.message?.content?.trim() || "{}";
      let extracted: { code: string | null; description: string; tags: string[] };
      try {
        extracted = JSON.parse(rawText);
      } catch {
        // Try to extract JSON from the response
        const match = rawText.match(/\{[\s\S]*\}/);
        extracted = match ? JSON.parse(match[0]) : { code: null, description: "", tags: [] };
      }

      if (!extracted.code) {
        fs.unlinkSync(req.file.path);
        return res.status(422).json({
          message: "Не удалось найти sref-код на этом изображении. Убедитесь, что на скриншоте видна строка с --sref и числовым кодом.",
        });
      }

      // Save the image as preview
      const ext = path.extname(req.file.originalname) || ".jpg";
      const tempFileName = `sref_tmp_${Date.now()}${ext}`;
      const tempPath = path.join(uploadsDir, tempFileName);
      fs.copyFileSync(req.file.path, tempPath);
      fs.unlinkSync(req.file.path);

      // Create the preset
      const preset = await storage.createSrefPreset({
        code: extracted.code,
        description: extracted.description || `Sref ${extracted.code}`,
        tags: Array.isArray(extracted.tags) ? extracted.tags : [],
        previewUrl: `/uploads/previews/${tempFileName}`,
      });

      // Rename with real ID
      const finalFileName = `sref_${preset.id}_preview${ext}`;
      const finalPath = path.join(uploadsDir, finalFileName);
      fs.renameSync(tempPath, finalPath);
      const updated = await storage.updateSrefPreset(preset.id, { previewUrl: `/uploads/previews/${finalFileName}` });

      res.json(updated);
    } catch (error: any) {
      console.error("Sref analyze-image error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // ─── Sref preview image upload ───────────────────────────────────────────────

  app.post("/api/sref-presets/:id/upload-preview", imageUpload.single("image"), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid preset ID" });

      if (!req.file) return res.status(400).json({ message: "No image file provided" });

      const preset = await storage.getSrefPreset(id);
      if (!preset) return res.status(404).json({ message: "Preset not found" });

      const uploadsDir = path.join(process.cwd(), "uploads", "previews");
      if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

      const ext = path.extname(req.file.originalname) || ".jpg";
      const fileName = `sref_${id}_preview${ext}`;
      const destPath = path.join(uploadsDir, fileName);

      fs.copyFileSync(req.file.path, destPath);
      fs.unlinkSync(req.file.path);

      const previewUrl = `/uploads/previews/${fileName}`;
      const updated = await storage.updateSrefPreset(id, { previewUrl });
      res.json(updated);
    } catch (error: any) {
      console.error("Sref preview upload error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // Serve uploads directory as static files
  app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

  // ─── Sref preview generation (MJ image for a sref code) ─────────────────────

  app.post("/api/sref-presets/:id/generate-preview", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid preset ID" });

      const preset = await storage.getSrefPreset(id);
      if (!preset) return res.status(404).json({ message: "Preset not found" });

      if (!process.env.KIEAI_API_KEY) {
        return res.status(400).json({ message: "KIEAI_API_KEY not configured" });
      }

      const previewPrompt = `dark cinematic scene, dramatic lighting, professional photography, 9:16 VERTICAL portrait orientation`;
      const url = await generateImageMidjourney(previewPrompt, "relaxed", preset.code);

      const updated = await storage.updateSrefPreset(id, { previewUrl: url });
      res.json(updated);
    } catch (error: any) {
      console.error("Sref preview generation error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // ─── NB Style Presets CRUD ───────────────────────────────────────────────────

  app.get("/api/nb-styles/:filename", async (req, res) => {
    try {
      await streamNbStyleImage(req.params.filename, res);
    } catch (error: any) {
      if (!res.headersSent) res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/project-images/:filename", async (req, res) => {
    try {
      await streamProjectImage(req.params.filename, res);
    } catch (error: any) {
      if (!res.headersSent) res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/project-videos/:filename", async (req, res) => {
    try {
      await streamProjectVideo(req.params.filename, res);
    } catch (error: any) {
      if (!res.headersSent) res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/project-audio/:filename", async (req, res) => {
    try {
      await streamProjectAudio(req.params.filename, res);
    } catch (error: any) {
      if (!res.headersSent) res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/rotate-image", async (req, res) => {
    try {
      const { projectId, frameIndex, direction = "cw" } = req.body;
      if (!projectId || frameIndex === undefined) {
        return res.status(400).json({ message: "projectId and frameIndex are required" });
      }

      const project = await storage.getProject(Number(projectId));
      if (!project) return res.status(404).json({ message: "Project not found" });

      const images = (project.images as string[]) || [];
      const imageUrl = images[frameIndex];
      if (!imageUrl || imageUrl.startsWith("error:")) {
        return res.status(400).json({ message: "No valid image at this frame" });
      }

      // Resolve full URL for download
      const fullUrl = imageUrl.startsWith("http") ? imageUrl : `${getServerBaseUrl()}${imageUrl}`;

      // Download image to temp file
      const tmpDir = os.tmpdir();
      const tmpInput = path.join(tmpDir, `rotate_in_${Date.now()}.jpg`);
      const tmpOutput = path.join(tmpDir, `rotate_out_${Date.now()}.jpg`);

      const imgResp = await fetch(fullUrl);
      if (!imgResp.ok) throw new Error(`Failed to download image: ${imgResp.status}`);
      const imgBuf = Buffer.from(await imgResp.arrayBuffer());
      fs.writeFileSync(tmpInput, imgBuf);

      // Rotate with ffmpeg: transpose=1 = 90°CW, transpose=2 = 90°CCW
      const transposeValue = direction === "ccw" ? 2 : 1;
      await new Promise<void>((resolve, reject) => {
        ffmpeg(tmpInput)
          .videoFilters(`transpose=${transposeValue}`)
          .output(tmpOutput)
          .on("end", () => resolve())
          .on("error", (err: any) => reject(err))
          .run();
      });

      // Upload rotated image to GCS
      const filename = `proj_${projectId}_frame${frameIndex + 1}_rot${direction}_${Date.now()}.jpg`;
      const newUrl = await uploadProjectImage(tmpOutput, filename, "image/jpeg");

      // Cleanup temp files
      try { fs.unlinkSync(tmpInput); } catch {}
      try { fs.unlinkSync(tmpOutput); } catch {}

      // Update project images array
      images[frameIndex] = newUrl;
      await storage.updateProject(Number(projectId), { images });

      console.log(`[RotateImage] Frame ${frameIndex + 1} rotated ${direction === "ccw" ? "90°CCW" : "90°CW"} → ${newUrl}`);
      res.json({ success: true, url: newUrl, frameIndex });
    } catch (error: any) {
      console.error("[RotateImage] Error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/nb-style-presets", async (_req, res) => {
    try {
      const presets = await storage.getNbStylePresets();
      res.json(presets);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.patch("/api/nb-style-presets/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid preset ID" });
      const preset = await storage.updateNbStylePreset(id, req.body);
      if (!preset) return res.status(404).json({ message: "Preset not found" });
      res.json(preset);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.delete("/api/nb-style-presets/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid preset ID" });
      const preset = await storage.getNbStylePreset(id);
      if (preset?.imageUrl) {
        if (preset.imageUrl.startsWith("/api/nb-styles/")) {
          await deleteNbStyleImage(preset.imageUrl).catch(e => console.warn("[NbStorage] Delete failed:", e.message));
        } else if (preset.imageUrl.startsWith("/uploads/")) {
          const filePath = path.join(process.cwd(), preset.imageUrl);
          if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        }
      }
      await storage.deleteNbStylePreset(id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/nb-style-presets", async (req, res) => {
    try {
      const { name, viewsCount, likesCount, sourceUrl } = req.body;
      if (!name?.trim()) return res.status(400).json({ message: "name required" });
      const preset = await storage.createNbStylePreset({
        name: name.trim(),
        description: "",
        tags: [],
        imageUrl: "",
        viewsCount: viewsCount ? Number(viewsCount) : 0,
        likesCount: likesCount ? Number(likesCount) : 0,
        sourceUrl: sourceUrl || null,
      });
      res.json(preset);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/nb-style-presets/:id/images", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid preset ID" });
      const images = await storage.getNbStyleImages(id);
      res.json(images);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/nb-style-presets/:id/images", imageUpload.single("image"), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid preset ID" });
      if (!req.file) return res.status(400).json({ message: "No image file provided" });

      const preset = await storage.getNbStylePreset(id);
      if (!preset) return res.status(404).json({ message: "Preset not found" });

      const existingImages = await storage.getNbStyleImages(id);
      const ext = path.extname(req.file.originalname) || ".jpg";
      const finalFileName = `nb_${id}_img${existingImages.length + 1}${ext}`;
      const imageUrl = await uploadNbStyleImage(req.file.path, finalFileName, req.file.mimetype);
      fs.unlinkSync(req.file.path);

      const img = await storage.createNbStyleImage({
        presetId: id,
        imageUrl,
        order: existingImages.length,
      });

      // If this is the first image, set it as the primary imageUrl for the preset
      if (!preset.imageUrl) {
        await storage.updateNbStylePreset(id, { imageUrl });
      }

      res.json(img);
    } catch (error: any) {
      console.error("NB add image error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.delete("/api/nb-style-images/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid image ID" });
      await storage.deleteNbStyleImage(id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/nb-style-presets/:id/analyze-collection", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid preset ID" });

      const preset = await storage.getNbStylePreset(id);
      if (!preset) return res.status(404).json({ message: "Preset not found" });

      const images = await storage.getNbStyleImages(id);
      if (images.length === 0) return res.status(400).json({ message: "No images in collection" });

      const openaiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      // Download images from GCS and convert to base64 (OpenAI can't access Replit internal URLs)
      const imageContents: any[] = [];
      for (const img of images.slice(0, 5)) {
        const result = await downloadNbStyleImageAsBuffer(img.imageUrl);
        if (result) {
          const base64 = result.buffer.toString("base64");
          const dataUrl = `data:${result.mimeType};base64,${base64}`;
          imageContents.push({ type: "image_url", image_url: { url: dataUrl, detail: "low" } });
        }
      }

      if (imageContents.length === 0) {
        return res.status(400).json({ message: "Не удалось загрузить изображения для анализа" });
      }

      const visionPromptText = `You are analyzing ${images.length} reference images from the same visual style collection.
These images all share a common aesthetic. Analyze their collective style and return ONLY valid JSON:
{
  "description": "2-3 sentence description in Russian: color palette, lighting, composition, mood, what makes this style unique for viral video content",
  "colorPalette": "Main colors as comma-separated list in Russian",
  "atmosphere": "ONE word in Russian: меланхолия | тревога | вдохновение | мистика | напряжение | тоска | торжество | тишина | ужас | надежда | драма",
  "tags": ["tag1", "tag2", "tag3", "tag4", "tag5"]
}
Focus on shared visual elements across ALL images. Respond with ONLY the JSON object.`;

      imageContents.push({ type: "text", text: visionPromptText });

      const visionResult = await openaiClient.chat.completions.create({
        model: "gpt-4o-mini",
        max_tokens: 600,
        messages: [{ role: "user", content: imageContents }],
      });

      const rawText = visionResult.choices[0]?.message?.content?.trim() || "{}";
      let extracted: { description: string; colorPalette: string; atmosphere: string; tags: string[] };
      try {
        extracted = JSON.parse(rawText);
      } catch {
        const match = rawText.match(/\{[\s\S]*\}/);
        extracted = match ? JSON.parse(match[0]) : { description: "", colorPalette: "", atmosphere: "", tags: [] };
      }

      const updated = await storage.updateNbStylePreset(id, {
        description: extracted.description || "",
        colorPalette: extracted.colorPalette || "",
        atmosphere: extracted.atmosphere || "",
        tags: Array.isArray(extracted.tags) ? extracted.tags : [],
      });

      res.json(updated);
    } catch (error: any) {
      console.error("NB analyze-collection error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/nb-style-presets/analyze-image", imageUpload.single("image"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ message: "No image file provided" });

      const imageBuffer = fs.readFileSync(req.file.path);
      const base64Image = imageBuffer.toString("base64");
      const mimeType = req.file.mimetype as "image/jpeg" | "image/png" | "image/webp" | "image/gif";

      const openaiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

      const visionPromptText = `You are analyzing a visual style reference / moodboard image for AI image generation.
Analyze the visual style and return ONLY valid JSON (no markdown, no code blocks):
{
  "name": "Short evocative style name (3-5 words, in Russian)",
  "description": "2-3 sentence description of the visual style in Russian: color palette, lighting, composition principles, mood",
  "colorPalette": "Main colors as comma-separated list in Russian (e.g. 'тёмно-синий, янтарный, чёрный')",
  "atmosphere": "ONE word in Russian describing the mood: меланхолия | тревога | вдохновение | мистика | напряжение | тоска | торжество | тишина | ужас | надежда",
  "tags": ["tag1", "tag2", "tag3", "tag4"]
}

Rules:
- name: creative, evocative, in Russian
- tags: 4-6 short descriptive tags in Russian (e.g. "силуэты", "минимализм", "тёмный", "закат", "нуар")
- Focus on what makes this style UNIQUE visually
- Respond with ONLY the JSON object`;

      const visionResult = await openaiClient.chat.completions.create({
        model: "gpt-4o-mini",
        max_tokens: 500,
        messages: [{
          role: "user",
          content: [
            { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64Image}`, detail: "low" } },
            { type: "text", text: visionPromptText },
          ],
        }],
      });

      const rawText = visionResult.choices[0]?.message?.content?.trim() || "{}";
      let extracted: { name: string; description: string; colorPalette: string; atmosphere: string; tags: string[] };
      try {
        extracted = JSON.parse(rawText);
      } catch {
        const match = rawText.match(/\{[\s\S]*\}/);
        extracted = match ? JSON.parse(match[0]) : { name: "Новый стиль", description: "", colorPalette: "", atmosphere: "", tags: [] };
      }

      // Create DB record first to get the ID
      const preset = await storage.createNbStylePreset({
        name: extracted.name || "Новый стиль",
        description: extracted.description || "",
        colorPalette: extracted.colorPalette || "",
        atmosphere: extracted.atmosphere || "",
        tags: Array.isArray(extracted.tags) ? extracted.tags : [],
        imageUrl: "",
      });

      // Upload image to Object Storage with final filename
      const ext = path.extname(req.file.originalname) || ".jpg";
      const finalFileName = `nb_${preset.id}_style${ext}`;
      const imageUrl = await uploadNbStyleImage(req.file.path, finalFileName, req.file.mimetype);
      fs.unlinkSync(req.file.path);

      const updated = await storage.updateNbStylePreset(preset.id, { imageUrl });

      // Also create an nb_style_image record for collection support
      await storage.createNbStyleImage({ presetId: preset.id, imageUrl, order: 0 });

      res.json(updated);
    } catch (error: any) {
      console.error("NB style analyze-image error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/nb-style-auto-select", async (req, res) => {
    try {
      const { projectId } = req.body;
      if (!projectId) return res.status(400).json({ message: "projectId required" });

      const project = await storage.getProject(Number(projectId));
      if (!project) return res.status(404).json({ message: "Project not found" });

      const presets = await storage.getNbStylePresets();
      if (presets.length === 0) return res.status(404).json({ message: "No NB style presets found" });

      const presetsText = presets.map(p =>
        `ID ${p.id}: "${p.name}" | Палитра: ${p.colorPalette} | Атмосфера: ${p.atmosphere} | Теги: ${(p.tags || []).join(", ")} | Описание: ${p.description}`
      ).join("\n");

      const scenario = project.scenario as any;
      const projectAtmosphere = scenario?.atmosphere || "";
      const structureType = scenario?.structure_type || "";

      const autoSelectResponse = await anthropic.messages.create({
        model: "claude-haiku-4-5",
        max_tokens: 200,
        messages: [{
          role: "user",
          content: `Тема проекта: "${project.topic}"
Атмосфера: ${projectAtmosphere}
Структура: ${structureType}

Доступные NB стили:
${presetsText}

Выбери ОДИН стиль который лучше всего подходит по настроению, цветовой палитре и атмосфере для этой темы.
Ответь ТОЛЬКО JSON: {"id": <число>, "reason": "<1 предложение почему>"}`
        }],
      });

      const content = autoSelectResponse.content[0]?.type === "text" ? autoSelectResponse.content[0].text : "";
      const match = content.match(/\{[\s\S]*\}/);
      if (!match) return res.status(500).json({ message: "Could not parse auto-select response" });

      const { id, reason } = JSON.parse(match[0]);
      const selected = presets.find(p => p.id === Number(id));
      if (!selected) return res.status(404).json({ message: "Selected preset not found" });

      await storage.updateProject(Number(projectId), { selectedNbStyleId: selected.id });
      res.json({ preset: selected, reason });
    } catch (error: any) {
      console.error("NB style auto-select error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/test-style-images", async (req, res) => {
    try {
      const { projectId, nbStyleIds } = req.body;
      if (!projectId || !Array.isArray(nbStyleIds) || nbStyleIds.length === 0) {
        return res.status(400).json({ message: "projectId and nbStyleIds required" });
      }

      const project = await storage.getProject(Number(projectId));
      if (!project) return res.status(404).json({ message: "Project not found" });

      const timings = project.timings as any;
      const scenario = project.scenario as any;
      const hasFramePrompts = timings?.promptsGenerated && timings?.frames?.[0]?.image_prompt;

      let testPrompt: string;
      if (hasFramePrompts) {
        // Pick a middle frame (1/3 into the story) — avoids "hook" frames which are often just objects/tablets
        const frames = timings.frames as any[];
        const pickIdx = Math.min(Math.floor(frames.length / 3), frames.length - 1);
        // Find first frame with a human/character prompt near that index, fallback to pickIdx
        let bestIdx = pickIdx;
        for (let i = pickIdx; i < Math.min(pickIdx + 4, frames.length); i++) {
          const p: string = frames[i]?.image_prompt || "";
          if (/\b(person|man|woman|soldier|figure|warrior|human|crowd|people|face|portrait)\b/i.test(p)) {
            bestIdx = i;
            break;
          }
        }
        testPrompt = frames[bestIdx].image_prompt;
      } else if (scenario?.scenes) {
        const scenes = scenario.scenes as any[];
        const pickIdx = Math.min(Math.floor(scenes.length / 3), scenes.length - 1);
        testPrompt = scenes[pickIdx]?.image_prompt || scenes[0]?.image_prompt;
        if (!testPrompt) return res.status(400).json({ message: "Нет промпта для изображения. Сначала сгенерируй сценарий." });
      } else {
        return res.status(400).json({ message: "Нет промпта для изображения. Сначала сгенерируй промпты по кадрам или сценарий." });
      }

      if (!testPrompt.toLowerCase().includes("vertical")) {
        testPrompt += ", STRICTLY 9:16 VERTICAL portrait orientation, taller than wide";
      }

      const styleIds = (nbStyleIds as number[]).slice(0, 5);
      const results: Array<{ styleId: number; styleName: string; styleImageUrl: string; generatedUrl?: string; error?: string }> = [];

      for (const styleId of styleIds) {
        const preset = await storage.getNbStylePreset(styleId);
        if (!preset) {
          results.push({ styleId, styleName: "Неизвестный стиль", styleImageUrl: "", error: "Стиль не найден" });
          continue;
        }

        // Get publicly accessible URL for the reference image so Kie.ai can fetch it
        let refImages: string[] = [];
        if (preset.imageUrl) {
          const refUrl = await resolveNbStyleRefUrl(preset.imageUrl, preset.name);
          if (refUrl) refImages = [refUrl];
        }

        try {
          console.log(`[StyleTest] Generating for "${preset.name}" — ref: ${refImages.length > 0 ? "YES (" + refImages[0].slice(0, 60) + "...)" : "NO (no style)"}`);
          let kieUrl: string | undefined;
          for (let attempt = 0; attempt <= 1; attempt++) {
            const useRef = attempt === 0 ? refImages : [];
            try {
              kieUrl = await generateImage(testPrompt, "9:16", useRef);
              break;
            } catch (err: any) {
              if (attempt === 0 && refImages.length > 0) {
                console.warn(`[StyleTest] Attempt 1 failed (${err.message?.slice(0, 80)}), retrying without ref...`);
                continue;
              }
              throw err;
            }
          }
          if (!kieUrl) throw new Error("No URL returned from image generation");

          // Download from Kie.ai and save to local uploads/style-tests/ (served by Express /uploads static)
          let finalUrl = kieUrl;
          try {
            const imgResp = await fetch(kieUrl, { signal: AbortSignal.timeout(30000) });
            if (imgResp.ok) {
              const buf = Buffer.from(await imgResp.arrayBuffer());
              const localDir = path.join(process.cwd(), "uploads", "style-tests");
              fs.mkdirSync(localDir, { recursive: true });
              const localFilename = `style_test_${styleId}_${Date.now()}.png`;
              fs.writeFileSync(path.join(localDir, localFilename), buf);
              finalUrl = `/uploads/style-tests/${localFilename}`;
              console.log(`[StyleTest] Saved generated image locally: ${finalUrl}`);
            }
          } catch (dlErr: any) {
            console.warn(`[StyleTest] Could not save locally (${dlErr.message}), using raw Kie URL`);
          }

          results.push({ styleId, styleName: preset.name, styleImageUrl: preset.imageUrl, generatedUrl: finalUrl });
        } catch (err: any) {
          results.push({ styleId, styleName: preset.name, styleImageUrl: preset.imageUrl, error: err.message?.slice(0, 100) });
        }
      }

      res.json({ success: true, results, promptPreview: testPrompt.slice(0, 120) });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // ═══════════════════════════════════════════════════════════════
  // SOUP FACTORY — "Что выберешь?" format
  // ═══════════════════════════════════════════════════════════════

  app.get("/api/soup/projects", async (_req, res) => {
    try {
      const projects = await storage.getSoupProjects();
      res.json(projects);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.get("/api/soup/projects/:id", async (req, res) => {
    try {
      const project = await storage.getSoupProject(Number(req.params.id));
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      res.json(project);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.delete("/api/soup/projects/:id", async (req, res) => {
    try {
      await storage.deleteSoupProject(Number(req.params.id));
      res.json({ success: true });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.post("/api/soup/generate-ideas", async (req, res) => {
    try {
      const { theme, customPrompt, optionsCount } = req.body;
      if (!theme) return res.status(400).json({ message: "theme required" });
      const ideas = await generateSoupIdeas(theme, customPrompt, optionsCount || 7);
      res.json({ success: true, ...ideas });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.post("/api/soup/projects", async (req, res) => {
    try {
      const { hook, theme, cta, options } = req.body;
      if (!hook || !theme) return res.status(400).json({ message: "hook and theme required" });
      const project = await storage.createSoupProject({ hook, theme, cta, options });
      res.json(project);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.patch("/api/soup/projects/:id", async (req, res) => {
    try {
      const id = Number(req.params.id);
      const project = await storage.updateSoupProject(id, req.body);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      res.json(project);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.post("/api/soup/generate-script", async (req, res) => {
    try {
      const { projectId } = req.body;
      const project = await storage.getSoupProject(Number(projectId));
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      const options = (project.options as any[]) || [];
      const result = await generateSoupVoiceoverScript(project.hook, project.cta, options);
      await storage.updateSoupProject(project.id, { voiceoverScript: result.text });
      res.json({ success: true, script: result.text, ssml: result.ssml, timings: result.timings });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.post("/api/soup/generate-images", async (req, res) => {
    try {
      const { projectId } = req.body;
      const project = await storage.getSoupProject(Number(projectId));
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      const options: any[] = (project.options as any[]) || [];
      if (options.length === 0) return res.status(400).json({ message: "Нет вариантов для генерации" });
      if (project.status === "images_generating") return res.status(409).json({ message: "Генерация изображений уже запущена" });
      await storage.updateSoupProject(project.id, { status: "images_generating" });
      let ps = await storage.getSoupProductionStatus(project.id);
      if (!ps) ps = await storage.createSoupProductionStatus({ projectId: project.id, status: "generating" });
      await storage.updateSoupProductionStatus(project.id, { status: "generating", progress: 0, currentStep: "Генерация изображений...", imagesGenerated: 0, imagesDone: false, error: null });
      res.json({ success: true, message: "Генерация запущена" });
      soupGenerateImagesProcess(project.id).catch(e => console.error("[SoupImages] Error:", e));
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.post("/api/soup/regenerate-image", async (req, res) => {
    try {
      const { projectId, optionId } = req.body;
      const project = await storage.getSoupProject(Number(projectId));
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      const options: any[] = (project.options as any[]) || [];
      const option = options.find(o => o.id === optionId);
      if (!option) return res.status(404).json({ message: "Вариант не найден" });
      const imageGenerator = project.imageGenerator || "nano_banana";
      const prompt1 = option.image_prompt_1 || option.image_prompt || "";
      const prompt2 = option.image_prompt_2 || option.image_prompt || "";
      let url1: string, url2: string;
      const persistImg = async (kieaiUrl: string, tag: string): Promise<string> => {
        try {
          const resp = await fetch(kieaiUrl, { signal: AbortSignal.timeout(60000) });
          if (!resp.ok) return kieaiUrl;
          const buf = Buffer.from(await resp.arrayBuffer());
          const fname = `soup_${project.id}_${optionId}_${tag}_${Date.now()}.jpg`;
          const tmp = `/tmp/${fname}`;
          fs.writeFileSync(tmp, buf);
          const gcsUrl = await uploadProjectImage(tmp, fname, "image/jpeg");
          try { fs.unlinkSync(tmp); } catch {}
          return gcsUrl;
        } catch {
          return kieaiUrl;
        }
      };

      if (imageGenerator === "midjourney") {
        const speed = project.mjSpeed || "relaxed";
        const sref = project.selectedSrefCode ? ` --sref ${project.selectedSrefCode}` : "";
        const [r1, r2] = await Promise.all([
          generateImageMidjourneyAll(`${prompt1}${sref} --ar 9:16`, speed),
          generateImageMidjourneyAll(`${prompt2}${sref} --ar 9:16`, speed),
        ]);
        [url1, url2] = await Promise.all([persistImg(r1.images[0], "img1"), persistImg(r2.images[0], "img2")]);
      } else {
        const [raw1, raw2] = await Promise.all([generateImage(prompt1), generateImage(prompt2)]);
        [url1, url2] = await Promise.all([persistImg(raw1, "img1"), persistImg(raw2, "img2")]);
      }
      const updatedOptions = options.map(o => o.id === optionId ? { ...o, image_url_1: url1, image_url_2: url2 } : o);
      const updated = await storage.updateSoupProject(project.id, { options: updatedOptions });
      res.json({ success: true, image_url_1: url1, image_url_2: url2, project: updated });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  const soupAudioUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });
  app.post("/api/soup/upload-audio", soupAudioUpload.single("audio"), async (req, res) => {
    try {
      const projectId = Number(req.body.projectId);
      const project = await storage.getSoupProject(projectId);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      if (!req.file) return res.status(400).json({ message: "Файл не получен" });
      const tmpDir = path.join(process.cwd(), "uploads", "soup");
      fs.mkdirSync(tmpDir, { recursive: true });
      const filename = `soup_audio_${projectId}_${Date.now()}.mp3`;
      const tmpPath = path.join(tmpDir, filename);
      fs.writeFileSync(tmpPath, req.file.buffer);
      const gcsUrl = await uploadProjectAudio(tmpPath, filename);
      try { fs.unlinkSync(tmpPath); } catch {}
      await storage.updateSoupProject(projectId, { audio: gcsUrl });
      res.json({ success: true, audioPath: gcsUrl });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // ── Whisper timing analysis ─────────────────────────────────────────────
  app.post("/api/soup/analyze-timings", async (req, res) => {
    try {
      const { projectId } = req.body;
      const project = await storage.getSoupProject(Number(projectId));
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      if (!project.audio) return res.status(400).json({ message: "Аудио не загружено" });

      let audioBuffer: Buffer;
      const audioRef = project.audio as string;
      if (audioRef.startsWith("/api/project-audio/")) {
        const audioFilename = audioRef.replace("/api/project-audio/", "");
        const tmpPath = path.join(process.cwd(), "uploads", "soup", `whisper_tmp_${Date.now()}.mp3`);
        fs.mkdirSync(path.dirname(tmpPath), { recursive: true });
        await downloadProjectAudio(audioFilename, tmpPath);
        audioBuffer = fs.readFileSync(tmpPath);
        try { fs.unlinkSync(tmpPath); } catch {}
      } else if (fs.existsSync(audioRef)) {
        audioBuffer = fs.readFileSync(audioRef);
      } else {
        await storage.updateSoupProject(Number(projectId), { audio: null });
        return res.status(400).json({ message: "Аудиофайл не найден. Загрузите аудио заново." });
      }
      const audioFile = new File([audioBuffer], "audio.mp3", { type: "audio/mpeg" });

      const transcript = await openai.audio.transcriptions.create({
        file: audioFile,
        model: "whisper-1",
        response_format: "verbose_json",
        timestamp_granularities: ["word"],
        language: "ru",
      });

      const words: Array<{ word: string; start: number; end: number }> = (transcript as any).words || [];
      const options: any[] = (project.options as any[]) || [];

      // Build timing map: for each option, find when its name appears in the transcript
      // Strategy: find word clusters that match each option name (by order of appearance)

      // Levenshtein distance for fuzzy word matching
      const levenshtein = (a: string, b: string): number => {
        const m = a.length, n = b.length;
        const dp = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => i === 0 ? j : j === 0 ? i : 0));
        for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
          dp[i][j] = a[i-1] === b[j-1] ? dp[i-1][j-1] : 1 + Math.min(dp[i-1][j], dp[i][j-1], dp[i-1][j-1]);
        }
        return dp[m][n];
      };

      const wordsMatch = (nameWord: string, transcriptWord: string, loose = false): boolean => {
        if (!transcriptWord) return false;
        if (transcriptWord.includes(nameWord) || nameWord.includes(transcriptWord)) return true;
        const maxDist = loose
          ? Math.max(2, Math.floor(nameWord.length / 3))
          : (nameWord.length <= 4 ? 0 : nameWord.length <= 6 ? 1 : 2);
        return levenshtein(nameWord, transcriptWord) <= maxDist;
      };

      // Try to match all nameWords in order within a transcript window
      const tryMatchWindow = (nameWords: string[], windowWords: string[], loose = false): boolean => {
        let wIdx = 0;
        for (let nIdx = 0; nIdx < nameWords.length; ) {
          if (wIdx >= windowWords.length) return false;
          if (wordsMatch(nameWords[nIdx], windowWords[wIdx], loose)) {
            nIdx++;
          }
          wIdx++;
          if (nIdx === nameWords.length) return true;
        }
        return false;
      };

      const timings: Record<string, { start: number; end: number; wordIndex: number }> = {};
      let searchFrom = 0;
      for (const opt of options) {
        const nameLower = (opt.name || "").toLowerCase().trim();
        const nameWords = nameLower.split(/\s+/).filter(Boolean);
        let found = false;

        // Strategy 1: strict fuzzy match (all words, window size = nameWords.length to +2)
        // Strategy 2: loose fuzzy match (larger edit distance tolerance)
        // Strategy 3: first-word-only match (fallback when second word is unrecognizable)
        // Strategy 4: full-transcript search from 0 (Whisper may have placed word earlier)
        // Strategy 5: first-word prefix match (first 3+ chars) - for foreign loanwords
        const strategies: Array<{ loose: boolean; windowExtra: number; firstWordOnly: boolean; fromZero?: boolean; prefixOnly?: boolean }> = [
          { loose: false, windowExtra: 0, firstWordOnly: false },
          { loose: false, windowExtra: 2, firstWordOnly: false },
          { loose: true,  windowExtra: 2, firstWordOnly: false },
          { loose: true,  windowExtra: 0, firstWordOnly: true  },
          { loose: true,  windowExtra: 2, firstWordOnly: false, fromZero: true },
          { loose: true,  windowExtra: 0, firstWordOnly: true,  fromZero: true },
          { loose: true,  windowExtra: 2, firstWordOnly: false, prefixOnly: true },
        ];

        for (const strat of strategies) {
          if (found) break;
          const checkNameWords = strat.firstWordOnly && nameWords.length > 1
            ? [nameWords[0]]
            : nameWords;
          const maxWindow = checkNameWords.length + strat.windowExtra;
          const startFrom = strat.fromZero ? 0 : searchFrom;

          // prefix-only: check that transcript word starts with first 3+ chars of name word
          const prefixMatch = (nameWord: string, transcriptWord: string): boolean => {
            const pfx = nameWord.slice(0, Math.max(3, Math.floor(nameWord.length * 0.6)));
            return transcriptWord.startsWith(pfx);
          };

          const checkFn = strat.prefixOnly
            ? (nw: string, tw: string) => prefixMatch(nw, tw)
            : (nw: string, tw: string, loose: boolean) => wordsMatch(nw, tw, loose);

          for (let i = startFrom; i < words.length && !found; i++) {
            const windowWords = words.slice(i, i + maxWindow).map(w =>
              w.word.toLowerCase().replace(/[.,!?«»—]/g, "").trim()
            );
            const matchFn = strat.prefixOnly
              ? (nws: string[], wws: string[]) => {
                  let wIdx = 0;
                  for (let nIdx = 0; nIdx < nws.length; ) {
                    if (wIdx >= wws.length) return false;
                    if (prefixMatch(nws[nIdx], wws[wIdx])) nIdx++;
                    wIdx++;
                    if (nIdx === nws.length) return true;
                  }
                  return false;
                }
              : (nws: string[], wws: string[]) => tryMatchWindow(nws, wws, strat.loose);

            if (matchFn(checkNameWords, windowWords)) {
              timings[opt.id] = {
                start: words[i].start,
                end: words[Math.min(i + maxWindow - 1, words.length - 1)].end,
                wordIndex: i,
              };
              if (!strat.fromZero || i >= searchFrom) {
                searchFrom = i + checkNameWords.length;
              }
              found = true;
              const stratLabel = strat.prefixOnly ? "prefix" : strat.firstWordOnly ? "first-word" : strat.fromZero ? "full-scan" : "normal";
              console.log(`[SoupTimings] "${opt.name}" matched by strategy: ${stratLabel} at word ${i} (t=${words[i].start.toFixed(2)}s)`);
            }
          }
        }

        if (!found) {
          console.warn(`[SoupTimings] Could not find timing for option "${opt.name}" (searched from word ${searchFrom}/${words.length})`);
        }
      }

      await storage.updateSoupProject(projectId, { audioTimings: { words, timings } });
      res.json({ success: true, words: words.length, timings });
    } catch (e: any) {
      console.error("[SoupTimings]", e.message);
      res.status(500).json({ message: e.message });
    }
  });

  app.post("/api/soup/generate-videos", async (req, res) => {
    try {
      const { projectId } = req.body;
      const project = await storage.getSoupProject(Number(projectId));
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      const options: any[] = (project.options as any[]) || [];
      const readyOptions = options.filter(o => o.image_url_1 || o.image_url);
      if (readyOptions.length === 0) return res.status(400).json({ message: "Нет изображений для анимации" });
      if (project.status === "videos_generating") return res.status(409).json({ message: "Анимация видео уже запущена" });
      await storage.updateSoupProject(project.id, { status: "videos_generating" });
      let ps = await storage.getSoupProductionStatus(project.id);
      if (!ps) ps = await storage.createSoupProductionStatus({ projectId: project.id, status: "generating" });
      await storage.updateSoupProductionStatus(project.id, { status: "generating", progress: 0, currentStep: "Анимирование...", videosGenerated: 0, videosDone: false, error: null });
      res.json({ success: true, message: "Анимирование запущено" });
      soupGenerateVideosProcess(project.id).catch(e => console.error("[SoupVideos] Error:", e));
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.post("/api/soup/reset-assembly", async (req, res) => {
    try {
      const { projectId } = req.body;
      const project = await storage.getSoupProject(Number(projectId));
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      await storage.updateSoupProject(project.id, { status: "videos_ready" });
      await storage.updateSoupProductionStatus(project.id, { status: "idle", progress: 0, currentStep: null, error: null });
      res.json({ success: true });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.post("/api/soup/assemble-video", async (req, res) => {
    try {
      const { projectId } = req.body;
      const project = await storage.getSoupProject(Number(projectId));
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      if (!project.audio) return res.status(400).json({ message: "Сначала загрузите аудио" });
      // Validate audio is accessible — legacy local paths get lost on server restart
      const audioRef = project.audio as string;
      if (!audioRef.startsWith("/api/project-audio/") && !fs.existsSync(audioRef)) {
        await storage.updateSoupProject(project.id, { audio: null });
        return res.status(400).json({ message: "Аудиофайл не найден на сервере. Загрузите аудио заново." });
      }
      const options: any[] = (project.options as any[]) || [];
      const videosReady = options.filter(o => o.video_url);
      if (videosReady.length === 0) return res.status(400).json({ message: "Нет видео для сборки" });
      await storage.updateSoupProject(project.id, { status: "assembling" });
      let ps = await storage.getSoupProductionStatus(project.id);
      if (!ps) ps = await storage.createSoupProductionStatus({ projectId: project.id, status: "assembling" });
      await storage.updateSoupProductionStatus(project.id, { status: "assembling", progress: 0, currentStep: "Сборка видео...", error: null });
      res.json({ success: true, message: "Сборка запущена" });
      soupAssembleProcess(project.id).catch(e => console.error("[SoupAssemble] Error:", e));
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.get("/api/soup/production-status/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    try {
      const status = await storage.getSoupProductionStatus(Number(req.params.id));
      if (!status) return res.json({ status: "idle", progress: 0 });
      res.json(status);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.get("/api/soup/download/:id/final", async (req, res) => {
    try {
      const project = await storage.getSoupProject(Number(req.params.id));
      if (!project || !project.finalVideo) return res.status(404).json({ message: "Видео не найдено" });
      const videoRef = project.finalVideo;
      if (videoRef.startsWith("/api/project-videos/")) {
        const filename = videoRef.replace("/api/project-videos/", "");
        res.set("Content-Disposition", `attachment; filename="soup_${project.id}_final.mp4"`);
        await streamProjectVideo(filename, res);
      } else if (fs.existsSync(videoRef)) {
        res.download(videoRef, `soup_${project.id}_final.mp4`);
      } else {
        await storage.updateSoupProject(project.id, { status: "videos_ready", finalVideo: null });
        res.status(404).json({ message: "Файл не найден. Запустите сборку заново." });
      }
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.get("/api/soup/themes", (_req, res) => {
    const themes = Object.entries(SOUP_THEMES).map(([id, label]) => ({ id, label }));
    res.json(themes);
  });

  // ============================================================
  // СТРОЙКА ROUTES
  // ============================================================

  app.get("/api/stroyka/topics", async (req, res) => {
    try {
      const previous = (req.query.previous as string || "").split("|").filter(Boolean);
      const topics = await generateStroykaTopics(previous);
      res.json(topics);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.get("/api/stroyka/projects", async (_req, res) => {
    try {
      const projects = await storage.getStroykaProjects();
      res.json(projects);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.post("/api/stroyka/projects", async (req, res) => {
    try {
      const { topic, topicDescription, imageGenerator, mjSpeed } = req.body;
      if (!topic) return res.status(400).json({ message: "topic обязателен" });
      const project = await storage.createStroykaProject({ topic, topicDescription, imageGenerator, mjSpeed });
      res.json(project);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.get("/api/stroyka/projects/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    try {
      const project = await storage.getStroykaProject(Number(req.params.id));
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      res.json(project);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.delete("/api/stroyka/projects/:id", async (req, res) => {
    try {
      await storage.deleteStroykaProject(Number(req.params.id));
      res.json({ success: true });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.post("/api/stroyka/projects/:id/generate-prompts", async (req, res) => {
    try {
      const projectId = Number(req.params.id);
      const project = await storage.getStroykaProject(projectId);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      await storage.updateStroykaProject(projectId, { status: "prompts_generating" });
      res.json({ success: true, message: "Генерация промтов запущена" });
      (async () => {
        try {
          const { imagePrompts, videoPrompts } = await generateStroykaPrompts(
            project.topic,
            project.topicDescription || project.topic,
            "",
            ""
          );
          await storage.updateStroykaProject(projectId, {
            imagePrompts,
            videoPrompts,
            status: "prompts_ready",
          });
        } catch (e: any) {
          console.error("[Stroyka] Prompt gen error:", e.message);
          await storage.updateStroykaProject(projectId, { status: "error" });
        }
      })();
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.post("/api/stroyka/projects/:id/generate-images", async (req, res) => {
    try {
      const projectId = Number(req.params.id);
      const project = await storage.getStroykaProject(projectId);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      const imagePrompts: any[] = (project.imagePrompts as any[]) || [];
      if (imagePrompts.length === 0) return res.status(400).json({ message: "Сначала сгенерируйте промты" });

      const useMidjourney = project.imageGenerator === "midjourney";
      const mjSpeed = (project.mjSpeed || "turbo") as "relaxed" | "fast" | "turbo";
      await storage.updateStroykaProject(projectId, { status: "images_generating", images: [] });
      let ps = await storage.getStroykaProductionStatus(projectId);
      if (!ps) ps = await storage.createStroykaProductionStatus({ projectId, status: "generating" });
      await storage.updateStroykaProductionStatus(projectId, {
        status: "generating", progress: 5, currentStep: `Генерация изображений (0/${imagePrompts.length})...`,
        imagesGenerated: 0, imagesDone: false, error: null,
        estimatedTime: useMidjourney ? Math.ceil(imagePrompts.length / 3) * 4 : Math.ceil(imagePrompts.length * 0.5),
      });
      res.json({ success: true, message: "Генерация изображений запущена" });
      stroykaGenerateImagesProcess(projectId).catch(e => console.error("[StroykaImages] Error:", e));
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.post("/api/stroyka/projects/:id/generate-videos", async (req, res) => {
    try {
      const projectId = Number(req.params.id);
      const project = await storage.getStroykaProject(projectId);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      const images: string[] = (project.images as string[]) || [];
      if (images.filter(Boolean).length < 2) return res.status(400).json({ message: "Нужно минимум 2 изображения" });
      await storage.updateStroykaProject(projectId, { status: "videos_generating", videos: [] });
      let ps = await storage.getStroykaProductionStatus(projectId);
      if (!ps) ps = await storage.createStroykaProductionStatus({ projectId, status: "generating" });
      await storage.updateStroykaProductionStatus(projectId, {
        status: "generating", progress: 0, currentStep: "Анимирование...",
        videosGenerated: 0, videosDone: false, error: null,
      });
      res.json({ success: true, message: "Анимирование запущено" });
      stroykaGenerateVideosProcess(projectId).catch(e => console.error("[StroykaVideos] Error:", e));
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.post("/api/stroyka/projects/:id/cancel-videos", async (req, res) => {
    try {
      const projectId = Number(req.params.id);
      const project = await storage.getStroykaProject(projectId);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      cancelledProjects.add(projectId);
      const hasAnyVideos = ((project.videos as string[]) || []).some(Boolean);
      await storage.updateStroykaProject(projectId, {
        status: hasAnyVideos ? "videos_ready" : "images_ready",
      });
      await storage.updateStroykaProductionStatus(projectId, {
        status: "cancelled", progress: 0, currentStep: "Генерация видео отменена", error: null,
      });
      console.log(`[StroykaVideos] Cancel requested for project ${projectId}`);
      res.json({ success: true });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.post("/api/stroyka/projects/:id/assemble", async (req, res) => {
    try {
      const projectId = Number(req.params.id);
      const project = await storage.getStroykaProject(projectId);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      const videos: string[] = (project.videos as string[]) || [];
      if (videos.filter(Boolean).length === 0) return res.status(400).json({ message: "Нет видео для сборки" });
      await storage.updateStroykaProject(projectId, { status: "assembling" });
      let ps = await storage.getStroykaProductionStatus(projectId);
      if (!ps) ps = await storage.createStroykaProductionStatus({ projectId, status: "assembling" });
      await storage.updateStroykaProductionStatus(projectId, {
        status: "assembling", progress: 0, currentStep: "Сборка видео...", error: null,
      });
      res.json({ success: true, message: "Сборка запущена" });
      stroykaAssembleProcess(projectId).catch(e => console.error("[StroykaAssemble] Error:", e));
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.post("/api/stroyka/projects/:id/cancel-assemble", async (req, res) => {
    const projectId = Number(req.params.id);
    try {
      const existing = runningStroykaAssembles.get(projectId);
      if (existing && existing !== "cancelled") {
        try { existing.kill("SIGKILL"); } catch {}
      }
      runningStroykaAssembles.set(projectId, "cancelled");
      await storage.updateStroykaProject(projectId, { status: "videos_ready" });
      await storage.updateStroykaProductionStatus(projectId, {
        status: "cancelled", progress: 0, currentStep: "Сборка отменена", error: null,
      });
      res.json({ success: true });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.get("/api/stroyka/production-status/:id", async (req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    try {
      const status = await storage.getStroykaProductionStatus(Number(req.params.id));
      if (!status) return res.json({ status: "idle", progress: 0 });
      res.json(status);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.get("/api/stroyka/download/:id/final", async (req, res) => {
    try {
      const project = await storage.getStroykaProject(Number(req.params.id));
      if (!project || !project.finalVideo) return res.status(404).json({ message: "Видео не найдено" });
      const videoRef = project.finalVideo;
      if (videoRef.startsWith("/api/project-videos/")) {
        const filename = videoRef.replace("/api/project-videos/", "");
        res.set("Content-Disposition", `attachment; filename="stroyka_${project.id}_final.mp4"`);
        await streamProjectVideo(filename, res);
      } else if (fs.existsSync(videoRef)) {
        res.download(videoRef, `stroyka_${project.id}_final.mp4`);
      } else {
        res.status(404).json({ message: "Файл не найден" });
      }
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // ══════════════════════════════════════════════════════════════
  //  ЗВЁЗДЫ — Hollywood Celebrity Factory
  // ══════════════════════════════════════════════════════════════

  // POST create project + generate scenario in one step (new project flow)
  app.post("/api/zvezdy/create-project", async (req, res) => {
    let project: any = null;
    try {
      const { topic, celebrityName, celebritySlug, celebrityPhotoUrl: rawPhotoUrl, imageGenerator, mjSpeed } = req.body;
      if (!topic) return res.status(400).json({ message: "topic required" });
      const celebrityPhotoUrl = rawPhotoUrl ? buildCelebrityProxyUrl(rawPhotoUrl) : rawPhotoUrl;

      project = await storage.createZvezdyProject({
        topic,
        celebrityName,
        celebritySlug,
        celebrityPhotoUrl,
        imageGenerator: imageGenerator || "nano_banana",
        mjSpeed: mjSpeed || "relaxed",
        status: "draft",
      });

      const pid = project.id;
      const celeb = celebrityName || "Unknown Celebrity";

      const userMessage = `Создай вирусный документальный ролик о знаменитости.

Тема: "${topic}"
Знаменитость: ${celeb}
${celebritySlug ? `Wikipedia: ${celebritySlug}` : ""}

Длина: 70-90 секунд
Стиль: документальный, кинематографический, с нарративным напряжением

ТРЕБОВАНИЯ:
1. Только РЕАЛЬНЫЕ задокументированные факты. Если не уверен — не пиши.
2. image_prompt: Ты ЗНАЕШЬ как выглядит эта знаменитость. Опиши их КОНКРЕТНУЮ внешность: цвет и длина волос, телосложение, стиль одежды, характерные черты (борода, татуировки, аксессуары и т.д.) — НЕ generic "person/man/woman", а именно их особенности. + СЦЕНУ/ОБСТАНОВКУ. НЕ используй имя знаменитости — только внешность. Фото лица передаётся как reference. Стиль: "cinematic photography, realistic, 4K HDR, dramatic lighting". СТРОГО ЗАПРЕЩЕНЫ слова: prison, jail, courthouse, court, arrest, drug, alcohol, drunk, rehab, nude, gun, weapon, kill, blood — используй нейтральные эвфемизмы.
3. Первые 5 слов voiceover_text первого кадра = крюк-парадокс (не начинай с имени/даты).
4. Верни ТОЛЬКО чистый JSON без markdown. Начни с {.
5. ⚠️ ЛИМИТ: СУММА ВСЕХ voiceover_text = МАКСИМУМ 200 СЛОВ (примерно 20-22 слова на сцену при 80-90 секундах).
6. Каждая сцена должна иметь ЗАКОНЧЕННОЕ предложение — не обрывай текст на середине мысли.

ПРИМЕРЫ image_prompt (КОНКРЕТНАЯ внешность + обстановка, без имени и чувствительных слов):

ЖЕНЩИНЫ:
- ВМЕСТО "Lindsay Lohan at courthouse" → "young woman with auburn-red hair, freckled skin, in elegant black coat, walking out of grand marble building entrance, paparazzi crowd in background, cinematic photography, 4K HDR, dramatic lighting"
- ВМЕСТО "prison cell" → "young woman with red hair, pale complexion, sitting in small dark room with iron bars window, moody shadows, cinematic photography, 4K HDR"
- ВМЕСТО "drug addiction" → "young woman with auburn hair, thin frame, exhausted expression, in dimly lit apartment, scattered personal items, cinematic photography, 4K HDR"
- ВМЕСТО "drunk at party" → "young woman with curly red hair, glamorous sequin outfit, in glittering nightclub interior, neon lights, 2000s aesthetic, cinematic photography, 4K HDR"

МУЖЧИНЫ:
- ВМЕСТО "Johnny Depp on movie set" → "man with dark messy shoulder-length hair, stubble beard, tanned skin, distinctive deep-set eyes, layered bohemian clothing with rings and accessories, standing on a film set with cameras, cinematic photography, 4K HDR, dramatic lighting"
- ВМЕСТО "Kanye West at concert" → "muscular man with shaved head, dark skin, wearing oversized designer hoodie and chunky sneakers, on a massive stage with laser lights, cinematic photography, 4K HDR"
- ВМЕСТО "Brad Pitt in action" → "tall athletic man with short blonde hair, chiseled jawline, fitted leather jacket, running through rain-soaked city street at night, cinematic photography, 4K HDR, dramatic lighting"

Формат JSON — точно как в системном промпте.`;

      const aiResp = await anthropic.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 8000,
        temperature: 0.7,
        system: CLAUDE_MASTER_SYSTEM_PROMPT,
        messages: [{ role: "user", content: userMessage }],
      });

      let content = aiResp.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
      const codeBlock = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (codeBlock) content = codeBlock[1].trim();
      else {
        const start = content.indexOf("{");
        const end = content.lastIndexOf("}");
        if (start !== -1 && end > start) content = content.substring(start, end + 1);
      }

      let scenarioData = JSON.parse(content);
      scenarioData = await compressScenarioToLimit(scenarioData, "ZvezdyScenario");
      // Guarantee celebrity name appears in last 2 scenes
      scenarioData = ensureNameInFinale(scenarioData, project!.celebrityName || celeb || null);

      const totalScenes = scenarioData.scenes?.length || 0;
      const totalDuration = scenarioData.total_duration || scenarioData.scenes?.reduce((s: number, sc: any) => s + (sc.duration || 0), 0) || 0;

      await storage.updateZvezdyProject(pid, {
        scenario: scenarioData,
        status: "scenario_ready",
        totalScenes,
        totalDuration,
      });

      res.json({ success: true, projectId: pid, data: scenarioData });
    } catch (e: any) {
      console.error("[ZvezdyCreate] Error:", e);
      if (project?.id) {
        try { await storage.updateZvezdyProject(project.id, { status: "error" }); } catch {}
      }
      res.status(500).json({ message: e.message });
    }
  });

  // GET list
  app.get("/api/zvezdy/projects", async (_req, res) => {
    try {
      const list = await storage.getZvezdyProjects();
      res.json(list);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // GET one
  app.get("/api/zvezdy/projects/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      res.json(project);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // DELETE
  app.delete("/api/zvezdy/projects/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      await storage.deleteZvezdyProject(id);
      res.json({ success: true });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // GET production status
  app.get("/api/zvezdy/projects/:id/production-status", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const status = await storage.getZvezdyProductionStatus(id);
      if (!status) return res.status(404).json({ message: "Статус не найден" });
      res.json(status);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // PATCH generator settings
  app.patch("/api/zvezdy/projects/:id/generator-settings", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const { imageGenerator, mjSpeed, selectedSrefCode, selectedNbStyleId } = req.body;
      const updated = await storage.updateZvezdyProject(id, { imageGenerator, mjSpeed, selectedSrefCode, selectedNbStyleId });
      res.json(updated);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // GET download timings CSV for zvezdy project
  app.get("/api/zvezdy/projects/:id/download-timings-csv", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const project = await storage.getZvezdyProject(id);
      if (!project || !project.timings) return res.status(404).json({ message: "Тайминги не найдены" });
      const timings = project.timings as any;
      const frames = timings?.frames || [];
      const csv = ["#,Начало,Конец,Длительность,Текст", ...frames.map((f: any, i: number) =>
        `${i + 1},${f.start?.toFixed(2) || 0},${f.end?.toFixed(2) || 0},${f.duration?.toFixed(2) || 0},"${(f.text || "").replace(/"/g, "'")}"`)].join("\n");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename=timings_zvezdy_${id}.csv`);
      res.send("\uFEFF" + csv);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // GET celebrity photo from Wikipedia
  app.get("/api/zvezdy/celebrity-photo", async (req, res) => {
    try {
      const slug = req.query.slug as string;
      if (!slug) return res.status(400).json({ message: "slug required" });
      const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`;
      const response = await fetch(url, {
        headers: { "User-Agent": "ViralVideoFactory/1.0 (contact@example.com)" },
      });
      if (!response.ok) return res.status(404).json({ message: "Wikipedia page not found" });
      const data: any = await response.json();
      const photoUrl = data?.originalimage?.source || data?.thumbnail?.source || null;
      res.json({ photoUrl, title: data?.title, extract: data?.extract?.slice(0, 300) });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  const celebrityPhotoCache = new Map<string, { buffer: Buffer; contentType: string; fetchedAt: number }>();
  const CELEBRITY_PHOTO_CACHE_TTL = 30 * 60 * 1000;

  function buildCelebrityProxyUrl(rawUrl: string): string {
    if (!rawUrl || rawUrl.includes("/api/zvezdy/celebrity-photo-proxy")) return rawUrl;
    try {
      const host = new URL(rawUrl).hostname;
      if (!ALLOWED_PROXY_HOSTS.includes(host)) return rawUrl;
    } catch { return rawUrl; }
    return `${getServerBaseUrl()}/api/zvezdy/celebrity-photo-proxy?url=${encodeURIComponent(rawUrl)}`;
  }

  const ALLOWED_PROXY_HOSTS = [
    "upload.wikimedia.org",
    "commons.wikimedia.org",
    "en.wikipedia.org",
    "ru.wikipedia.org",
  ];

  app.get("/api/zvezdy/celebrity-photo-proxy", async (req, res) => {
    try {
      const url = req.query.url as string;
      if (!url || !url.startsWith("https://")) return res.status(400).json({ message: "https url required" });

      let parsedHost: string;
      try {
        parsedHost = new URL(url).hostname;
      } catch {
        return res.status(400).json({ message: "invalid url" });
      }
      if (!ALLOWED_PROXY_HOSTS.includes(parsedHost)) {
        return res.status(403).json({ message: `Host not allowed: ${parsedHost}` });
      }

      const cached = celebrityPhotoCache.get(url);
      if (cached && Date.now() - cached.fetchedAt < CELEBRITY_PHOTO_CACHE_TTL) {
        res.set("Content-Type", cached.contentType);
        res.set("Cache-Control", "public, max-age=86400");
        return res.send(cached.buffer);
      }

      const response = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Accept": "image/webp,image/apng,image/*,*/*;q=0.8",
        },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) return res.status(response.status).json({ message: `Upstream returned ${response.status}` });

      const contentType = response.headers.get("content-type") || "image/jpeg";
      const arrayBuf = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);

      celebrityPhotoCache.set(url, { buffer, contentType, fetchedAt: Date.now() });

      if (celebrityPhotoCache.size > 50) {
        const oldest = [...celebrityPhotoCache.entries()].sort((a, b) => a[1].fetchedAt - b[1].fetchedAt);
        for (let i = 0; i < oldest.length - 50; i++) celebrityPhotoCache.delete(oldest[i][0]);
      }

      res.set("Content-Type", contentType);
      res.set("Cache-Control", "public, max-age=86400");
      res.send(buffer);
    } catch (e: any) {
      console.error(`[CelebrityPhotoProxy] Error: ${e.message}`);
      res.status(500).json({ message: e.message });
    }
  });

  // POST generate Hollywood celebrity topics (Perplexity + Claude)
  app.post("/api/zvezdy/topics/generate", async (req, res) => {
    try {
      const key = process.env.PERPLEXITY_API_KEY;
      const today = new Date().toISOString().slice(0, 10);

      let perplexityContext = "";
      if (key) {
        const searches: [string, string][] = [
          [
            `Today is ${today}. Find TOP 5 most viral Hollywood celebrity scandals on YouTube Shorts, TikTok, Reddit r/entertainment right now. Focus on: shocking confessions, hidden dark pasts, tragic irony (famous person nobody knew was suffering). NOT generic gossip — specific shocking facts with dates, numbers, names. Each must have a clear paradox or revelation that shocks people.`,
            "СКАНДАЛЫ_ГОЛЛИВУД",
          ],
          [
            `Today is ${today}. Find TOP 5 most viral "dark truth about celebrity" content on YouTube and TikTok. Celebrities who: died under mysterious circumstances, were secretly abused at peak of fame, had shocking double lives, or made decisions that destroyed their careers in a single moment. Real documented facts with dates. Very specific incidents, not generalities.`,
            "ТЁМНАЯ_ПРАВДА",
          ],
          [
            `Today is ${today}. Find TOP 5 most viral celebrity redemption or tragic downfall stories on YouTube Shorts and TikTok. Stories of: stars who lost everything overnight, who fought addiction publicly, who sacrificed careers for a principle, or who died just before achieving their dream. Must be real documented events with strong emotional hook.`,
            "ТРАГЕДИЯ_СУДЬБЫ",
          ],
        ];
        const results = await Promise.all(
          searches.map(([q, l]) => perplexitySearch(key, q, l))
        );
        perplexityContext = results.filter(Boolean).join("\n\n");
        console.log(`[Zvezdy Topics] Perplexity context: ${perplexityContext.length} chars`);
      }

      const systemPrompt = `Ты — редактор вирусного контента о знаменитостях. Создаёшь идеи для коротких видео (60-90 секунд) о реальных судьбах голливудских звёзд.
ПРАВИЛА:
- Только РЕАЛЬНЫЕ задокументированные факты. Никаких выдумок.
- Каждая тема должна содержать ПАРАДОКС: знаменитый/но несчастный, богатый/но трагически погиб, любимый всеми/но...
- Первые 5 слов — крюк-парадокс, никогда не начинай с имени
- celebrity_slug — English Wikipedia slug (e.g. "Heath_Ledger", "Amy_Winehouse", "Robin_Williams")
- celebrity_name — имя на русском (e.g. "Хит Леджер", "Эми Уайнхаус")
- Верни ТОЛЬКО чистый JSON, без markdown`;

      const userMsg = `${perplexityContext ? `Исследование трендов:\n${perplexityContext}\n\n` : ""}Создай 10 идей для вирусных видео о голливудских звёздах. Формат JSON:
{
  "topics": [
    {
      "title": "Крюк-заголовок (5-10 слов, парадокс, без имени в начале)",
      "description": "3-4 предложения: кто, что случилось, парадокс, почему шокирует",
      "celebrity_name": "Имя на русском",
      "celebrity_slug": "English_Wikipedia_Slug",
      "viral_potential": 85,
      "category": "tragedy|scandal|redemption|mystery|irony"
    }
  ]
}
Требования: разнообразие звёзд (не только 21 век), реальные факты, разные категории. 10 тем.`;

      const aiResp = await anthropic.messages.create({
        model: "claude-haiku-4-5",
        max_tokens: 4000,
        temperature: 0.8,
        system: systemPrompt,
        messages: [{ role: "user", content: userMsg }],
      });

      let content = aiResp.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
      const codeBlock = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (codeBlock) content = codeBlock[1].trim();
      else {
        const start = content.indexOf("{");
        const end = content.lastIndexOf("}");
        if (start !== -1 && end > start) content = content.substring(start, end + 1);
      }

      const data = JSON.parse(content);
      res.json({ topics: data.topics || [] });
    } catch (e: any) {
      console.error("[Zvezdy Topics] Error:", e);
      res.status(500).json({ message: e.message });
    }
  });

  // POST generate scenario for a zvezdy project
  app.post("/api/zvezdy/projects/:id/generate-scenario", async (req, res) => {
    const id = parseInt(req.params.id);
    let project: any = null;
    try {
      // create or get existing project
      const { topic, celebrityName, celebritySlug, celebrityPhotoUrl: rawPhotoUrl2, imageGenerator, mjSpeed } = req.body;
      const celebrityPhotoUrl = rawPhotoUrl2 ? buildCelebrityProxyUrl(rawPhotoUrl2) : rawPhotoUrl2;

      if (isNaN(id)) {
        // new project: topic required
        if (!topic) return res.status(400).json({ message: "topic required" });
        project = await storage.createZvezdyProject({
          topic, celebrityName, celebritySlug, celebrityPhotoUrl,
          imageGenerator: imageGenerator || "nano_banana",
          mjSpeed: mjSpeed || "relaxed",
        });
      } else {
        project = await storage.getZvezdyProject(id);
        if (!project) return res.status(404).json({ message: "Проект не найден" });
        if (celebrityName || celebritySlug || celebrityPhotoUrl) {
          project = await storage.updateZvezdyProject(id, { celebrityName, celebritySlug, celebrityPhotoUrl });
        }
      }

      const pid = project!.id;
      const celeb = project!.celebrityName || celebrityName || "Unknown Celebrity";
      const topicStr = project!.topic;

      const userMessage = `Создай вирусный документальный ролик о знаменитости.

Тема: "${topicStr}"
Знаменитость: ${celeb}
${project!.celebritySlug ? `Wikipedia: ${project!.celebritySlug}` : ""}

Длина: 70-90 секунд
Стиль: документальный, кинематографический, с нарративным напряжением

ТРЕБОВАНИЯ:
1. Только РЕАЛЬНЫЕ задокументированные факты. Если не уверен — не пиши.
2. image_prompt: Ты ЗНАЕШЬ как выглядит эта знаменитость. Опиши их КОНКРЕТНУЮ внешность: цвет и длина волос, телосложение, стиль одежды, характерные черты (борода, татуировки, аксессуары и т.д.) — НЕ generic "person/man/woman", а именно их особенности. + СЦЕНУ/ОБСТАНОВКУ. НЕ используй имя знаменитости — только внешность. Фото лица передаётся как reference. Стиль: "cinematic photography, realistic, 4K HDR, dramatic lighting". СТРОГО ЗАПРЕЩЕНЫ слова: prison, jail, courthouse, court, arrest, drug, alcohol, drunk, rehab, nude, gun, weapon, kill, blood — используй нейтральные эвфемизмы.
3. Первые 5 слов voiceover_text первого кадра = крюк-парадокс (не начинай с имени/даты).
4. Верни ТОЛЬКО чистый JSON без markdown. Начни с {.
5. ⚠️ ЛИМИТ: СУММА ВСЕХ voiceover_text = МАКСИМУМ 200 СЛОВ (примерно 20-22 слова на сцену при 80-90 секундах).
6. Каждая сцена должна иметь ЗАКОНЧЕННОЕ предложение — не обрывай текст на середине мысли.

ПРИМЕРЫ image_prompt (КОНКРЕТНАЯ внешность + обстановка, без имени и чувствительных слов):

ЖЕНЩИНЫ:
- ВМЕСТО "Lindsay Lohan at courthouse" → "young woman with auburn-red hair, freckled skin, in elegant black coat, walking out of grand marble building entrance, paparazzi crowd in background, cinematic photography, 4K HDR, dramatic lighting"
- ВМЕСТО "prison cell" → "young woman with red hair, pale complexion, sitting in small dark room with iron bars window, moody shadows, cinematic photography, 4K HDR"
- ВМЕСТО "drug addiction" → "young woman with auburn hair, thin frame, exhausted expression, in dimly lit apartment, scattered personal items, cinematic photography, 4K HDR"
- ВМЕСТО "drunk at party" → "young woman with curly red hair, glamorous sequin outfit, in glittering nightclub interior, neon lights, 2000s aesthetic, cinematic photography, 4K HDR"

МУЖЧИНЫ:
- ВМЕСТО "Johnny Depp on movie set" → "man with dark messy shoulder-length hair, stubble beard, tanned skin, distinctive deep-set eyes, layered bohemian clothing with rings and accessories, standing on a film set with cameras, cinematic photography, 4K HDR, dramatic lighting"
- ВМЕСТО "Kanye West at concert" → "muscular man with shaved head, dark skin, wearing oversized designer hoodie and chunky sneakers, on a massive stage with laser lights, cinematic photography, 4K HDR"
- ВМЕСТО "Brad Pitt in action" → "tall athletic man with short blonde hair, chiseled jawline, fitted leather jacket, running through rain-soaked city street at night, cinematic photography, 4K HDR, dramatic lighting"

Формат JSON — точно как в системном промпте.`;

      const aiResp = await anthropic.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 8000,
        temperature: 0.7,
        system: CLAUDE_MASTER_SYSTEM_PROMPT,
        messages: [{ role: "user", content: userMessage }],
      });

      let content = aiResp.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
      const codeBlock = content.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (codeBlock) content = codeBlock[1].trim();
      else {
        const start = content.indexOf("{");
        const end = content.lastIndexOf("}");
        if (start !== -1 && end > start) content = content.substring(start, end + 1);
      }

      let scenarioData = JSON.parse(content);
      scenarioData = await compressScenarioToLimit(scenarioData, "ZvezdyScenario");
      // Guarantee celebrity name appears in last 2 scenes
      const celebName = project!.celebrityName || celeb || null;
      scenarioData = ensureNameInFinale(scenarioData, celebName);

      const totalScenes = scenarioData.scenes?.length || 0;
      const totalDuration = scenarioData.total_duration || scenarioData.scenes?.reduce((s: number, sc: any) => s + (sc.duration || 0), 0) || 0;

      await storage.updateZvezdyProject(pid, {
        scenario: scenarioData,
        status: "scenario_ready",
        totalScenes,
        totalDuration,
      });

      res.json({ success: true, projectId: pid, data: scenarioData });
    } catch (e: any) {
      console.error("[Zvezdy Scenario] Error:", e);
      if (project?.id) {
        try { await storage.updateZvezdyProject(project.id, { status: "error" }); } catch {}
      }
      res.status(500).json({ message: e.message });
    }
  });

  // PUT update voiceover text for individual scenes (zvezdy)
  app.put("/api/zvezdy/projects/:id/update-scenario", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      const { scenes } = req.body;
      if (!Array.isArray(scenes)) return res.status(400).json({ message: "scenes must be array" });
      const scenario = (project.scenario as any) || {};
      const updatedScenes = (scenario.scenes || []).map((scene: any, idx: number) => {
        const edit = scenes.find((s: any) => s.index === idx);
        if (edit && typeof edit.voiceover_text === "string") return { ...scene, voiceover_text: edit.voiceover_text };
        return scene;
      });
      const updatedScenario = { ...scenario, scenes: updatedScenes };
      await storage.updateZvezdyProject(id, { scenario: updatedScenario });
      res.json({ success: true, scenario: updatedScenario });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // POST paste scenario text (zvezdy) — split paragraphs into scenes
  app.post("/api/zvezdy/projects/:id/paste-scenario", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      const { text } = req.body;
      if (!text || typeof text !== "string") return res.status(400).json({ message: "text is required" });
      const paragraphs = text.split(/\n\s*\n/).map((p: string) => p.replace(/\n/g, " ").trim()).filter((p: string) => p.length > 0);
      if (paragraphs.length === 0) return res.status(400).json({ message: "Текст не содержит абзацев" });
      const scenario = (project.scenario as any) || {};
      const existingScenes: any[] = scenario.scenes || [];
      const updatedScenes = paragraphs.map((voiceover_text: string, idx: number) => {
        const existing = existingScenes[idx];
        if (existing) return { ...existing, voiceover_text };
        return { id: idx + 1, duration: 5, voiceover_text, image_prompt: "", animation_prompt: "" };
      });
      const updatedScenario = { ...scenario, scenes: updatedScenes };
      await storage.updateZvezdyProject(id, { scenario: updatedScenario });
      res.json({ success: true, scenario: updatedScenario, scenesCount: updatedScenes.length });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // POST generate images for zvezdy project (with celebrity photo reference)
  app.post("/api/zvezdy/projects/:id/generate-images", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      if (!project.scenario) return res.status(400).json({ message: "Сценарий не создан" });

      const forceAll = req.body?.forceAll === true;
      if (!forceAll && project.status === "images_generating") return res.status(409).json({ message: "Генерация изображений уже запущена" });

      // If forceAll — clear existing images so gallery resets immediately
      if (forceAll) {
        await storage.updateZvezdyProject(id, { images: [], status: "images_generating" });
      } else {
        await storage.updateZvezdyProject(id, { status: "images_generating" });
      }

      const existing = await storage.getZvezdyProductionStatus(id);
      const statusData = {
        status: "generating_images",
        progress: 0,
        currentStep: forceAll ? "Полная пересоздание кадров..." : "Подготовка к генерации изображений...",
        imagesGenerated: 0,
        imagesDone: false,
        error: null,
      };
      if (existing) {
        await storage.updateZvezdyProductionStatus(id, statusData);
      } else {
        await storage.createZvezdyProductionStatus({ projectId: id, status: "generating_images" });
        await storage.updateZvezdyProductionStatus(id, statusData);
      }

      generateZvezdyImagesProcess(id, forceAll).catch((err) => console.error("[ZvezdyImages] Error:", err));
      res.json({ success: true, message: "Image generation started" });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // POST select one of the 4 MJ variants as the active image for a scene
  app.post("/api/zvezdy/projects/:id/select-mj-variant", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const { sceneIndex, variantIndex } = req.body;
      if (sceneIndex === undefined || variantIndex === undefined) {
        return res.status(400).json({ message: "sceneIndex and variantIndex required" });
      }
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });

      const mjVariants = (project.mjVariants as Record<string, string[]>) || {};
      const variants = mjVariants[String(sceneIndex)];
      if (!variants || !variants[variantIndex]) {
        return res.status(404).json({ message: `Вариант ${variantIndex + 1} не найден для сцены ${sceneIndex + 1}` });
      }

      const images: string[] = (project.images as string[]) || [];
      images[sceneIndex] = variants[variantIndex];
      await storage.updateZvezdyProject(id, { images });
      res.json({ success: true, url: variants[variantIndex], sceneIndex });
    } catch (e: any) {
      res.status(500).json({ message: e.message });
    }
  });

  // POST cancel image generation for zvezdy project
  app.post("/api/zvezdy/projects/:id/cancel-images", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ message: "Invalid project id" });
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      cancelledProjects.add(id);
      await storage.updateZvezdyProject(id, { status: "timings_ready" });
      res.json({ success: true, message: "Генерация отменена" });
    } catch (e: any) {
      res.status(500).json({ message: e.message });
    }
  });

  // POST generate a single image for one zvezdy scene
  app.post("/api/zvezdy/projects/:id/generate-single-image", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const { sceneIndex } = req.body;
      if (typeof sceneIndex !== "number") return res.status(400).json({ message: "sceneIndex required" });

      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      if (!project.scenario) return res.status(400).json({ message: "Сценарий не создан" });

      const scenario = project.scenario as any;
      const allScenes = scenario.scenes || [];
      const timings = project.timings as any;
      const timingFrames = timings?.frames || [];
      const hasFramePrompts = timings?.promptsGenerated && timingFrames.length > 0 && timingFrames[0]?.image_prompt;

      const imageGenerator = project.imageGenerator || "nano_banana";
      const useMidjourney = imageGenerator === "midjourney";
      const mjSpeed = (project.mjSpeed || "relaxed") as "relaxed" | "fast" | "turbo";
      const selectedSrefCode = project.selectedSrefCode || undefined;

      // Build raw prompt for this scene
      let rawPrompt = "";
      if (hasFramePrompts && timingFrames[sceneIndex]?.image_prompt) {
        rawPrompt = timingFrames[sceneIndex].image_prompt;
      } else if (sceneIndex < allScenes.length && allScenes[sceneIndex]?.image_prompt) {
        rawPrompt = allScenes[sceneIndex].image_prompt;
      } else if (timingFrames[sceneIndex]?.text) {
        rawPrompt = `cinematic photography, realistic, 4K HDR, dramatic lighting, STRICTLY 9:16 VERTICAL: ${timingFrames[sceneIndex].text}`;
      } else {
        rawPrompt = "cinematic photography, realistic, 4K HDR, dramatic lighting, noir atmosphere, 9:16 VERTICAL";
      }
      // Enforce format rules
      if (!rawPrompt.toLowerCase().includes("vertical")) rawPrompt += ", STRICTLY 9:16 VERTICAL portrait orientation, taller than wide";
      if (!rawPrompt.toLowerCase().includes("photography") && !rawPrompt.toLowerCase().includes("realistic")) {
        rawPrompt += ", cinematic photography, realistic, 4K HDR";
      }
      const prompt = preFilterPrompt(rawPrompt);

      let celebrityRefStrategiesSingle: Array<{ label: string; ref: string }> = [];

      if (!useMidjourney) {
        let rawPhotoUrl = project.celebrityPhotoUrl;

        if (!rawPhotoUrl && (project.celebritySlug || project.celebrityName)) {
          const slugVariants: string[] = [];
          if (project.celebritySlug) {
            const s = project.celebritySlug.replace(/-/g, "_");
            slugVariants.push(s);
            slugVariants.push(s.split("_").map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join("_"));
          }
          if (project.celebrityName) {
            slugVariants.push(project.celebrityName.replace(/\s+/g, "_"));
          }

          for (const slug of [...new Set(slugVariants)]) {
            try {
              const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`, { signal: AbortSignal.timeout(10000) });
              if (r.ok) {
                const d = await r.json() as any;
                rawPhotoUrl = d?.originalimage?.source || d?.thumbnail?.source || null;
                if (rawPhotoUrl) {
                  console.log(`[ZvezdySingle] Wikipedia photo found via "${slug}"`);
                  break;
                }
              }
            } catch {}
          }

          if (!rawPhotoUrl && project.celebrityName) {
            try {
              const searchRes = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(project.celebrityName)}&format=json&srlimit=3`, { signal: AbortSignal.timeout(10000) });
              if (searchRes.ok) {
                const sd = await searchRes.json() as any;
                for (const r of (sd?.query?.search || [])) {
                  try {
                    const wr = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent((r.title || "").replace(/\s+/g, "_"))}`, { signal: AbortSignal.timeout(10000) });
                    if (wr.ok) {
                      const wd = await wr.json() as any;
                      rawPhotoUrl = wd?.originalimage?.source || wd?.thumbnail?.source || null;
                      if (rawPhotoUrl) {
                        console.log(`[ZvezdySingle] Wikipedia photo found via search "${r.title}"`);
                        break;
                      }
                    }
                  } catch {}
                }
              }
            } catch {}
          }
        }

        if (rawPhotoUrl) {
          let directUrl: string | null = null;
          if (rawPhotoUrl.startsWith("/api/zvezdy/celebrity-photo-proxy")) {
            const urlMatch = rawPhotoUrl.match(/[?&]url=([^&]+)/);
            if (urlMatch) directUrl = decodeURIComponent(urlMatch[1]);
          } else if (rawPhotoUrl.startsWith("http")) {
            directUrl = rawPhotoUrl;
          }

          try {
            const fetchUrl = rawPhotoUrl.startsWith("/api/")
              ? `${getServerBaseUrl()}${rawPhotoUrl}`
              : rawPhotoUrl;
            const resp = await fetch(fetchUrl, { signal: AbortSignal.timeout(15000) });
            if (resp.ok) {
              const contentType = resp.headers.get("content-type") || "image/jpeg";
              const buf = Buffer.from(await resp.arrayBuffer());

              const tmpPath = `/tmp/zvezdy_celeb_single_${id}_${Date.now()}.jpg`;
              fs.writeFileSync(tmpPath, buf);
              const gcsFilename = `zvezdy_${id}_celebrity_ref.jpg`;
              const gcsPath = await uploadProjectImage(tmpPath, gcsFilename, contentType);
              try { fs.unlinkSync(tmpPath); } catch {}

              const appUrl = `${getServerBaseUrl()}${gcsPath}`;
              celebrityRefStrategiesSingle.push({ label: "app-url", ref: appUrl });
              console.log(`[ZvezdySingle] Celebrity ref app URL: ${appUrl}`);

              const gcsUrl = await ensureProjectImagePublic(gcsPath);
              celebrityRefStrategiesSingle.push({ label: "gcs-url", ref: gcsUrl });

              if (!project.celebrityPhotoUrl || project.celebrityPhotoUrl.includes("celebrity-photo-proxy")) {
                await storage.updateZvezdyProject(id, { celebrityPhotoUrl: gcsPath });
              }
            }
          } catch (e: any) {
            console.warn(`[ZvezdySingle] Celebrity photo fetch failed: ${e.message}`);
          }
          if (directUrl) {
            celebrityRefStrategiesSingle.push({ label: "direct-url", ref: directUrl });
          }
        }
      }

      const refPromptPrefix = "the person from the attached reference photo performing the action described below, same face same features same skin tone, ";

      // Determine whether to use celebrity reference for this specific frame.
      // Use the stored include_celebrity flag (set by Claude during prompt generation).
      // Fallback heuristic for old prompts without this flag.
      const currentFrame = timingFrames[sceneIndex];
      let useCelebrityRef = true;
      if (typeof currentFrame?.include_celebrity === "boolean") {
        useCelebrityRef = currentFrame.include_celebrity;
      } else {
        // Heuristic for old prompts: if frame text mentions another person as subject, skip ref
        const frameText = (currentFrame?.text || "").toLowerCase();
        const otherSubjectWords = ["врач", "доктор", "охранник", "судья", "следователь", "полиция", "охрана", "менеджер", "продюсер", "адвокат", "прокурор", "лейбл", "компания", "толпа", "фанаты"];
        useCelebrityRef = !otherSubjectWords.some(w => frameText.includes(w));
      }
      console.log(`[ZvezdySingle] Frame ${sceneIndex + 1} include_celebrity=${useCelebrityRef} (stored=${currentFrame?.include_celebrity})`);

      let imageUrl = "";
      if (useMidjourney) {
        try {
          const mjUrls = await generateImageMidjourneyAll(prompt, mjSpeed, selectedSrefCode);
          imageUrl = mjUrls[0];
        } catch {
          const fallbackRef = (useCelebrityRef && celebrityRefStrategiesSingle.length > 0) ? [celebrityRefStrategiesSingle[0].ref] : [];
          imageUrl = await generateImage(prompt, "9:16", fallbackRef);
        }
      } else {
        // Build strategy list: only include celebrity ref strategies if this frame needs celebrity
        const refStrategies = useCelebrityRef ? celebrityRefStrategiesSingle.map(s => ({ ...s, ref: [s.ref] })) : [];
        const strategies = [...refStrategies, { label: "no-ref", ref: [] as string[] }];
        let done = false;
        for (const strategy of strategies) {
          if (done) break;
          const hasRef = strategy.ref.length > 0;
          const nbPrompt = hasRef ? `${refPromptPrefix}${prompt}` : prompt;
          try {
            imageUrl = await generateImage(nbPrompt, "9:16", strategy.ref);
            console.log(`[ZvezdySingle] Frame ${sceneIndex + 1} ✓ Done (${strategy.label})`);
            done = true;
          } catch (err: any) {
            console.warn(`[ZvezdySingle] Frame ${sceneIndex + 1} ${strategy.label} failed: ${err.message?.slice(0, 120)}`);
            if (strategy.label === "no-ref") {
              imageUrl = await generateImage(prompt, "9:16", []);
            }
          }
        }
      }

      // Update the images array at this index
      const existingImages: string[] = (project.images as string[]) || [];
      const updatedImages = [...existingImages];
      while (updatedImages.length <= sceneIndex) updatedImages.push("");
      updatedImages[sceneIndex] = imageUrl;
      const hasAny = updatedImages.some(u => u && u.startsWith("http"));
      await storage.updateZvezdyProject(id, {
        images: updatedImages,
        status: hasAny ? "images_ready" : project.status,
      });

      res.json({ success: true, imageUrl, sceneIndex });
    } catch (e: any) {
      console.error("[ZvezdySingleImage] Error:", e);
      res.status(500).json({ message: e.message });
    }
  });

  app.post("/api/zvezdy/projects/:id/analyze-images", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });

      const images = (project.images as string[]) || [];
      const timings = project.timings as any;
      const frames = timings?.frames || [];
      const scenario = project.scenario as any;
      const scenes = scenario?.scenes || [];

      const frameSource = frames.length > 0 ? frames : scenes;
      if (images.length === 0 || frameSource.length === 0) {
        return res.status(400).json({ message: "Нужны изображения и кадры/сценарий" });
      }

      const VISION_SYSTEM = `You are a cinematic animation director for Grok image-to-video AI, working on documentary celebrity videos.

CRITICAL RULE: You are bringing an EXISTING photorealistic image to life.
DO NOT invent new characters, new scenes, or new visual content.
Describe ONLY the subtle physical movement of elements ALREADY VISIBLE in this specific image.

Grok will hallucinate entirely new content if you say generic actions like "person walks" or "figure turns".
Instead, name the SPECIFIC elements you actually see and describe how THEY subtly come to life.

═══ STEP 1: IDENTIFY what's in the image ═══
Name the specific visible elements:
- Main subject? (a face, a figure, a building, a crowd, a stage, hands, etc.)
- Clothing/material details? (suit, collar, hair, skin texture)
- Lighting? (studio light, neon, daylight, chiaroscuro, soft bokeh)
- Atmosphere? (smoke, bokeh lights, city haze, concert atmosphere)

═══ STEP 2: WRITE element-specific movement ═══

CLOSE-UP FACE / PORTRAIT (photorealistic):
→ "micro-tension builds in the jaw and brow, eyes shift infinitesimally with subtle emotional weight, warm studio light breathes slowly across the skin, camera inches forward imperceptibly"

FIGURE / PERSON (already in image):
→ "the [specific clothing: suit jacket/collar/fabric] settles with subtle weight, [hair] shifts imperceptibly in still air, soft [warm/cool] light plays across skin and fabric texture, slow cinematic push in"

ARCHITECTURE / URBAN:
→ "slow crane shot rising along [the structure], atmosphere deepens, dust particles suspended in [golden/grey] light, volumetric haze drifts through the scene"

CROWD / CONCERT / STAGE:
→ "slow push in through the scene, foreground figures barely stirring, stage [color] light beams sweep slowly through atmospheric haze, distant crowd sways imperceptibly"

HANDS / OBJECTS:
→ "subtle light plays across [skin/material] texture, fine detail emerges in raking light, slow macro dolly forward revealing [specific object] in detail"

LANDSCAPE / WIDE SHOT:
→ "slow sweeping camera drift [left/right], atmospheric haze drifts across the scene, [golden/silver] light particles suspended, distant elements barely stirring"

═══ STEP 3: SAFETY additions ═══
- Open mouth visible: "mouth sealed, NO lip movement, NO vocalization"
- Hands touching objects: "objects completely fixed in space, NO tracking following hands"
- Hanging light source: "light source rigidly fixed, NO swinging"

═══ OUTPUT FORMAT ═══
2-3 sentences in English. Be SPECIFIC — name what you actually see.
End with: "smooth fluid motion, 9:16 vertical, no scene change, 4 seconds"
NEVER describe new characters appearing. NEVER use [brackets] — replace with what you see.`;

      console.log(`[ZvezdyVision] Starting analysis for ${Math.min(images.length, frameSource.length)} frames, project ${id}`);

      const BATCH_SIZE = 3;
      const updatedFrames = frameSource.map((f: any) => ({ ...f }));

      for (let i = 0; i < Math.min(images.length, updatedFrames.length); i += BATCH_SIZE) {
        const batchPromises: Promise<void>[] = [];

        for (let batchIdx = 0; batchIdx < BATCH_SIZE; batchIdx++) {
          const frameIdx = i + batchIdx;
          if (frameIdx >= updatedFrames.length || frameIdx >= images.length) break;

          const imageUrl = images[frameIdx];
          if (!imageUrl || imageUrl.startsWith("error:")) continue;

          batchPromises.push((async () => {
            try {
              const resolvedImageUrl = imageUrl.startsWith("http") ? imageUrl : `${getServerBaseUrl()}${imageUrl}`;
              const imgFetch = await fetch(resolvedImageUrl);
              if (!imgFetch.ok) throw new Error(`Failed to fetch image: ${imgFetch.status}`);
              const imgBuffer = await imgFetch.arrayBuffer();
              const base64Data = Buffer.from(imgBuffer).toString("base64");
              const mediaType = (imgFetch.headers.get("content-type") || "image/png").split(";")[0].trim() as "image/jpeg" | "image/png" | "image/gif" | "image/webp";

              const response = await anthropic.messages.create({
                model: "claude-haiku-4-5",
                max_tokens: 400,
                system: VISION_SYSTEM,
                messages: [{
                  role: "user",
                  content: [
                    { type: "image", source: { type: "base64", media_type: mediaType, data: base64Data } },
                    { type: "text", text: "Analyze this image carefully. Name the specific visible elements (face, clothing, lighting, atmosphere), then write the Grok animation prompt. Only animate what's already in the image — do not invent new content." },
                  ],
                }],
              });

              const animPrompt = response.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("").trim();
              if (animPrompt) {
                updatedFrames[frameIdx] = { ...updatedFrames[frameIdx], animation_prompt: animPrompt, visionGenerated: true };
              }
              console.log(`[ZvezdyVision] Frame ${frameIdx + 1}/${updatedFrames.length}: OK`);
            } catch (err: any) {
              console.warn(`[ZvezdyVision] Frame ${frameIdx + 1} failed: ${err.message}`);
            }
          })());
        }
        await Promise.all(batchPromises);
      }

      if (frames.length > 0) {
        const updatedTimings = { ...timings, frames: updatedFrames, visionPromptsGenerated: true };
        await storage.updateZvezdyProject(id, { timings: updatedTimings });
      } else {
        const updatedScenario = { ...scenario, scenes: updatedFrames };
        await storage.updateZvezdyProject(id, { scenario: updatedScenario });
      }

      const successCount = updatedFrames.filter((f: any) => f.visionGenerated).length;
      console.log(`[ZvezdyVision] Done: ${successCount}/${updatedFrames.length} frames updated`);
      res.json({ success: true, frameCount: successCount });
    } catch (e: any) {
      console.error("[ZvezdyVision] Error:", e);
      res.status(500).json({ message: e.message });
    }
  });

  // POST generate videos for zvezdy project
  app.post("/api/zvezdy/projects/:id/generate-videos", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      if (!project.images || (project.images as string[]).length === 0) {
        return res.status(400).json({ message: "Сначала сгенерируйте изображения" });
      }
      if (project.status === "videos_generating") return res.status(409).json({ message: "Анимация видео уже запущена" });

      const forceRegenerate = req.body?.forceRegenerate === true;
      const totalImages = (project.images as string[]).length;
      const updateData: any = { status: "videos_generating" };
      if (forceRegenerate) {
        updateData.videos = new Array(totalImages).fill("");
        updateData.videoTaskIds = new Array(totalImages).fill("");
      }
      await storage.updateZvezdyProject(id, updateData);
      const existing = await storage.getZvezdyProductionStatus(id);
      const statusData = {
        status: "generating_videos",
        progress: 0,
        currentStep: "Запуск анимации...",
        videosGenerated: 0,
        videosDone: false,
        error: null,
      };
      if (existing) {
        await storage.updateZvezdyProductionStatus(id, statusData);
      } else {
        await storage.createZvezdyProductionStatus({ projectId: id, status: "generating_videos" });
        await storage.updateZvezdyProductionStatus(id, statusData);
      }

      generateZvezdyVideosProcess(id).catch((err) => console.error("[ZvezdyVideos] Error:", err));
      res.json({ success: true, message: "Video generation started" });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // POST regenerate single video clip for zvezdy project
  app.post("/api/zvezdy/projects/:id/regenerate-video/:sceneIndex", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const sceneIndex = parseInt(req.params.sceneIndex);
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });

      const imageUrls = (project.images as string[]) || [];
      const imageUrl = imageUrls[sceneIndex];
      if (!imageUrl || imageUrl.startsWith("error:")) {
        return res.status(400).json({ message: "Нет изображения для этой сцены" });
      }

      const scenario = project.scenario as any;
      const allScenes = scenario?.scenes || [];
      const timings = project.timings as any;
      const timingFrames = timings?.frames || [];
      const hasFramePrompts = timings?.promptsGenerated && timingFrames.length > 0 && timingFrames[0]?.animation_prompt;

      let animationPrompt = "Slow cinematic push in, atmospheric particles floating, subtle film grain, noir aesthetic, smooth fluid motion, professional color grading";
      if (hasFramePrompts && timingFrames[sceneIndex]?.animation_prompt) animationPrompt = timingFrames[sceneIndex].animation_prompt;
      else if (allScenes[sceneIndex]?.animation_prompt) animationPrompt = allScenes[sceneIndex].animation_prompt;

      const resolveImageUrl = (url: string) => {
        if (url.startsWith("https://") || url.startsWith("http://")) return url;
        return `${getServerBaseUrl()}${url}`;
      };
      const resolvedUrl = resolveImageUrl(imageUrl);
      const videoDuration = 6;

      res.json({ success: true, message: "Regeneration started" });

      // Run generation in background
      (async () => {
        try {
          const currentVideos: string[] = ((await storage.getZvezdyProject(id))?.videos as string[]) || [];
          const videos = currentVideos.length === imageUrls.length ? [...currentVideos] : new Array(imageUrls.length).fill("");
          const safePrompt = "Slow cinematic push in, atmospheric particles floating, subtle ambient light shift, documentary feel";
          const MAX_RETRIES = 4;
          let usedSafe = false;
          for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
            const promptToUse = (attempt === 0 && !usedSafe) ? animationPrompt : safePrompt;
            try {
              const taskId = await createVideoTask([resolvedUrl], promptToUse, videoDuration);
              const kieaiUrl = await pollVideoTask(taskId);
              const url = await persistVideoToGcs(kieaiUrl, id, sceneIndex);
              videos[sceneIndex] = url;
              await storage.updateZvezdyProject(id, { videos: [...videos], status: "videos_ready" });
              console.log(`[ZvezdyRegen] Scene ${sceneIndex + 1} regenerated: ${url}`);
              break;
            } catch (err: any) {
              const isE005 = err.message?.includes("Inappropriate content") || err.message?.includes("CONTENT_FLAGGED") || err.message?.includes("E005");
              console.warn(`[ZvezdyRegen] Scene ${sceneIndex + 1} attempt ${attempt} failed: ${err.message}`);
              if (isE005 && !usedSafe) {
                usedSafe = true;
                console.log(`[ZvezdyRegen] Scene ${sceneIndex + 1} switching to safe prompt`);
              }
              if (attempt === MAX_RETRIES) {
                videos[sceneIndex] = `error:${err.message.slice(0, 80)}`;
                await storage.updateZvezdyProject(id, { videos: [...videos] });
              } else {
                const delay = isE005 ? 3000 : 8000;
                await new Promise(r => setTimeout(r, delay));
              }
            }
          }
        } catch (e: any) {
          console.error(`[ZvezdyRegen] Scene ${sceneIndex + 1} error:`, e);
        }
      })();
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // POST upload video file manually for a zvezdy scene
  app.post("/api/zvezdy/projects/:id/upload-frame-video", frameVideoUpload.single("video"), async (req: any, res) => {
    try {
      const id = parseInt(req.params.id);
      const sceneIndex = parseInt(req.body.sceneIndex);
      if (isNaN(id) || isNaN(sceneIndex) || !req.file) {
        return res.status(400).json({ message: "id, sceneIndex, video file required" });
      }
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });

      const tmpPath = req.file.path;
      const filename = `project_${id}_frame_${sceneIndex}_upload_${Date.now()}.mp4`;
      const gcsUrl = await uploadProjectVideo(tmpPath, filename);
      fs.unlinkSync(tmpPath);

      const videos: string[] = [...((project.videos as string[]) || [])];
      while (videos.length <= sceneIndex) videos.push("");
      videos[sceneIndex] = gcsUrl;

      await storage.updateZvezdyProject(id, { videos });
      console.log(`[ZvezdyUpload] Saved frame ${sceneIndex} for project ${id}: ${gcsUrl.slice(0, 80)}`);
      res.json({ success: true, sceneIndex, videoUrl: gcsUrl });
    } catch (error: any) {
      if (req.file?.path) { try { fs.unlinkSync(req.file.path); } catch {} }
      res.status(500).json({ message: error.message });
    }
  });

  // POST assemble zvezdy video (with uploaded audio)
  app.post("/api/zvezdy/projects/:id/assemble", upload.single("audio"), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      if (!project.videos || (project.videos as string[]).length === 0) {
        return res.status(400).json({ message: "Сначала сгенерируйте видео" });
      }

      let audioPath = "";
      if (req.file) {
        // New audio file uploaded — save to GCS for persistence across server restarts
        const ext = path.extname(req.file.originalname) || ".mp3";
        const localFilename = `zvezdy_${id}_assemble_audio_${Date.now()}${ext}`;
        const uploadsDir = path.join(process.cwd(), "uploads");
        if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
        const localPath = path.join(uploadsDir, localFilename);
        fs.copyFileSync(req.file.path, localPath);
        try { fs.unlinkSync(req.file.path); } catch {}
        audioPath = localPath;
        try {
          const gcsAudioUrl = await uploadProjectAudio(localPath, localFilename);
          await storage.updateZvezdyProject(id, { audio: gcsAudioUrl });
          audioPath = gcsAudioUrl;
          console.log(`[ZvezdyAssemble] New audio saved to GCS: ${gcsAudioUrl}`);
        } catch (gcsErr: any) {
          console.warn(`[ZvezdyAssemble] GCS audio upload failed, using local: ${gcsErr.message}`);
          await storage.updateZvezdyProject(id, { audio: audioPath });
        }
      } else if (req.body.audioPath) {
        audioPath = req.body.audioPath;
      } else if (project.audio) {
        audioPath = project.audio;
        // If local path no longer exists, error early
        if (!audioPath.startsWith("/api/project-audio/") && !fs.existsSync(audioPath)) {
          return res.status(400).json({ message: "Файл аудио не найден. Загрузите аудио заново через шаг 1 или кнопку «Заменить аудио»." });
        }
      } else {
        return res.status(400).json({ message: "Аудио не найдено" });
      }

      await storage.updateZvezdyProject(id, { status: "assembling" });
      const existing = await storage.getZvezdyProductionStatus(id);
      const statusData = {
        status: "assembling",
        progress: 0,
        currentStep: "Начало сборки...",
        error: null,
      };
      if (existing) {
        await storage.updateZvezdyProductionStatus(id, statusData);
      } else {
        await storage.createZvezdyProductionStatus({ projectId: id, status: "assembling" });
        await storage.updateZvezdyProductionStatus(id, statusData);
      }

      assembleZvezdyVideoProcess(id, audioPath).catch((err) => console.error("[ZvezdyAssemble] Error:", err));
      res.json({ success: true, message: "Assembly started" });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // POST reassemble-quick: re-analyze audio timings + assemble with existing clips (no clip regeneration)
  app.post("/api/zvezdy/projects/:id/reassemble-quick", upload.single("audio"), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      if (!project.videos || (project.videos as string[]).filter(v => v && (v.startsWith("http") || v.startsWith("/api/")) && !v.startsWith("error:")).length === 0) {
        return res.status(400).json({ message: "Сначала сгенерируйте видео клипы" });
      }

      let audioPath = "";
      if (req.file) {
        const ext = path.extname(req.file.originalname) || ".mp3";
        const uploadsDir = path.join(process.cwd(), "uploads");
        if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
        const localFilename = `zvezdy_${id}_audio${ext}`;
        const newPath = path.join(uploadsDir, localFilename);
        fs.copyFileSync(req.file.path, newPath);
        try { fs.unlinkSync(req.file.path); } catch {}
        audioPath = newPath;
        try {
          const gcsAudioUrl = await uploadProjectAudio(newPath, localFilename);
          await storage.updateZvezdyProject(id, { audio: gcsAudioUrl });
          audioPath = gcsAudioUrl;
        } catch { await storage.updateZvezdyProject(id, { audio: audioPath }); }
      } else if (project.audio) {
        audioPath = project.audio;
      } else {
        return res.status(400).json({ message: "Загрузите аудио файл" });
      }

      const existing = await storage.getZvezdyProductionStatus(id);
      const initStatus = { status: "assembling", progress: 0, currentStep: "Анализ аудио (тайминги)...", error: null, videosDone: false };
      if (existing) await storage.updateZvezdyProductionStatus(id, initStatus);
      else { await storage.createZvezdyProductionStatus({ projectId: id, status: "assembling" }); await storage.updateZvezdyProductionStatus(id, initStatus); }
      await storage.updateZvezdyProject(id, { status: "assembling" });

      // Background: analyze timings → assemble
      (async () => {
        try {
          if (!process.env.ASSEMBLYAI_API_KEY) throw new Error("ASSEMBLYAI_API_KEY not configured");

          // Resolve audio to local path for AssemblyAI upload
          let localAudioForAnalysis = audioPath;
          if (audioPath.startsWith("/api/project-audio/")) {
            const audioFilename = audioPath.replace("/api/project-audio/", "");
            const tempAudioPath = path.join("/tmp", `zvezdy_rq_${id}_${Date.now()}.mp3`);
            await downloadProjectAudio(audioFilename, tempAudioPath);
            localAudioForAnalysis = tempAudioPath;
          }

          // Upload to AssemblyAI
          const audioBuffer = fs.readFileSync(localAudioForAnalysis);
          const uploadRes = await fetch("https://api.assemblyai.com/v2/upload", {
            method: "POST", headers: { authorization: process.env.ASSEMBLYAI_API_KEY }, body: audioBuffer,
          });
          if (!uploadRes.ok) throw new Error(`AssemblyAI upload failed: ${uploadRes.status}`);
          const { upload_url } = await uploadRes.json() as any;

          // Create transcript job
          const transcriptRes = await fetch("https://api.assemblyai.com/v2/transcript", {
            method: "POST",
            headers: { authorization: process.env.ASSEMBLYAI_API_KEY, "content-type": "application/json" },
            body: JSON.stringify({ audio_url: upload_url, language_code: "ru", speech_models: ["universal-2"] }),
          });
          if (!transcriptRes.ok) throw new Error(`AssemblyAI transcript create failed: ${transcriptRes.status}`);
          const { id: transcriptId } = await transcriptRes.json() as any;

          // Poll until done
          await storage.updateZvezdyProductionStatus(id, { progress: 10, currentStep: "Транскрибирование аудио..." });
          const deadline = Date.now() + 10 * 60 * 1000;
          let transcriptData: any = null;
          while (Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 3000));
            const pollRes = await fetch(`https://api.assemblyai.com/v2/transcript/${transcriptId}`, {
              headers: { authorization: process.env.ASSEMBLYAI_API_KEY },
            });
            const data = await pollRes.json() as any;
            if (data.status === "completed") { transcriptData = data; break; }
            if (data.status === "error") throw new Error(`AssemblyAI error: ${data.error}`);
          }
          if (!transcriptData) throw new Error("AssemblyAI timeout");

          const words = (transcriptData.words || []).map((w: any) => ({
            word: w.text, start: w.start / 1000, end: w.end / 1000,
          }));
          const totalDuration = words.length > 0 ? words[words.length - 1].end : 0;

          await storage.updateZvezdyProductionStatus(id, { progress: 25, currentStep: "Обновление таймингов кадров..." });

          // Re-use current frame structure but re-calculate timings from new audio
          const currentProject = await storage.getZvezdyProject(id);
          const currentTimings = currentProject?.timings as any;
          let frames = currentTimings?.frames || [];

          if (frames.length === 0) {
            // No existing frames — build uniform distribution based on clip count
            const videoCount = (currentProject?.videos as string[]).filter(v => v && v.startsWith("http")).length;
            const segDur = totalDuration / videoCount;
            frames = Array.from({ length: videoCount }, (_, i) => ({
              frameNumber: i + 1, text: "", start: i * segDur, end: Math.min((i + 1) * segDur, totalDuration), duration: segDur,
            }));
          } else {
            // Re-map existing frames to new audio using proportional distribution
            const nWords = words.length;
            const totalWordCount = frames.reduce((s: number, f: any) => s + Math.max(f.text?.trim().split(/\s+/).filter(Boolean).length || 1, 1), 0);
            let cumWords = 0;
            for (const frame of frames) {
              const wc = Math.max(frame.text?.trim().split(/\s+/).filter(Boolean).length || 1, 1);
              const startProp = cumWords / totalWordCount;
              const endProp = (cumWords + wc) / totalWordCount;
              cumWords += wc;
              const wStart = Math.min(Math.floor(startProp * nWords), nWords - 1);
              const wEnd = Math.min(Math.floor(endProp * nWords) - 1, nWords - 1);
              frame.start = parseFloat((words[wStart]?.start ?? (startProp * totalDuration)).toFixed(2));
              frame.end = parseFloat((words[Math.max(wEnd, wStart)]?.end ?? (endProp * totalDuration)).toFixed(2));
              frame.duration = parseFloat((frame.end - frame.start).toFixed(2));
            }
            // Fix durations using neighbour starts
            for (let fi = 0; fi < frames.length; fi++) {
              const nextStart = fi + 1 < frames.length ? frames[fi + 1].start : totalDuration;
              frames[fi].duration = Math.max(nextStart - frames[fi].start, 1.0);
            }
          }

          const timingsData = { ...currentTimings, frames, frameCount: frames.length, totalDuration, words };
          await storage.updateZvezdyProject(id, { timings: timingsData });
          await storage.updateZvezdyProductionStatus(id, { progress: 35, currentStep: `Тайминги обновлены (${frames.length} кадров). Запуск сборки...` });

          // Now assemble with existing clips and updated timings
          await assembleZvezdyVideoProcess(id, audioPath);
        } catch (err: any) {
          console.error("[ZvezdyReassemble] Error:", err);
          await storage.updateZvezdyProject(id, { status: "error" });
          await storage.updateZvezdyProductionStatus(id, { status: "failed", error: err.message, currentStep: "Ошибка пересборки" });
        }
      })();

      res.json({ success: true, message: "Пересборка запущена" });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // POST generate AssemblyAI timings for zvezdy audio
  app.post("/api/zvezdy/projects/:id/generate-timings", upload.single("audio"), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });

      let audioPath = "";
      if (req.file) {
        const ext = path.extname(req.file.originalname) || ".mp3";
        const uploadsDir = path.join(process.cwd(), "uploads");
        if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
        const localFilename = `zvezdy_${id}_audio${ext}`;
        const newPath = path.join(uploadsDir, localFilename);
        fs.copyFileSync(req.file.path, newPath);
        try { fs.unlinkSync(req.file.path); } catch {}
        audioPath = newPath;
        // Upload to GCS so audio persists across server restarts (deployed env has ephemeral local FS)
        try {
          const gcsAudioUrl = await uploadProjectAudio(newPath, localFilename);
          await storage.updateZvezdyProject(id, { audio: gcsAudioUrl });
          console.log(`[ZvezdyTimings] Audio uploaded to GCS: ${gcsAudioUrl}`);
        } catch (gcsErr: any) {
          console.warn(`[ZvezdyTimings] GCS upload failed, using local path: ${gcsErr.message}`);
          await storage.updateZvezdyProject(id, { audio: audioPath });
        }
      } else if (project.audio) {
        // Resolve audio path — if it's a GCS proxy URL, download to local temp file
        if (project.audio.startsWith("/api/project-audio/")) {
          const audioFilename = project.audio.replace("/api/project-audio/", "");
          const uploadsDir = path.join(process.cwd(), "uploads");
          if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
          const localPath = path.join(uploadsDir, `zvezdy_${id}_audio_dl.mp3`);
          await downloadProjectAudio(audioFilename, localPath);
          audioPath = localPath;
        } else {
          audioPath = project.audio;
        }
      } else {
        return res.status(400).json({ message: "Аудио не найдено" });
      }

      const scenario = project.scenario as any;
      // scenario is optional — if absent we build frames from AssemblyAI sentences directly

      if (!process.env.ASSEMBLYAI_API_KEY) {
        return res.status(400).json({ message: "ASSEMBLYAI_API_KEY not configured" });
      }

      // Step 1: Upload audio to AssemblyAI
      const audioBuffer = fs.readFileSync(audioPath);
      const uploadRes = await fetch("https://api.assemblyai.com/v2/upload", {
        method: "POST",
        headers: { authorization: process.env.ASSEMBLYAI_API_KEY },
        body: audioBuffer,
      });
      if (!uploadRes.ok) throw new Error(`AssemblyAI upload failed: ${uploadRes.status} ${await uploadRes.text()}`);
      const { upload_url } = await uploadRes.json() as any;
      console.log(`[ZvezdyTimings] Audio uploaded: ${upload_url}`);

      // Step 2: Create transcription job with word-level timestamps
      const transcriptRes = await fetch("https://api.assemblyai.com/v2/transcript", {
        method: "POST",
        headers: {
          authorization: process.env.ASSEMBLYAI_API_KEY,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          audio_url: upload_url,
          language_code: "ru",
          speech_models: ["universal-2"],
        }),
      });
      if (!transcriptRes.ok) throw new Error(`AssemblyAI transcript create failed: ${transcriptRes.status} ${await transcriptRes.text()}`);
      const { id: transcriptId } = await transcriptRes.json() as any;
      console.log(`[ZvezdyTimings] Transcript job: ${transcriptId}`);

      // Step 3: Poll until completed (timeout 10 min)
      const deadline = Date.now() + 10 * 60 * 1000;
      let transcriptData: any = null;
      while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 3000));
        const pollRes = await fetch(`https://api.assemblyai.com/v2/transcript/${transcriptId}`, {
          headers: { authorization: process.env.ASSEMBLYAI_API_KEY },
        });
        transcriptData = await pollRes.json() as any;
        console.log(`[ZvezdyTimings] Status: ${transcriptData.status}`);
        if (transcriptData.status === "completed") break;
        if (transcriptData.status === "error") throw new Error(`AssemblyAI error: ${transcriptData.error}`);
      }
      if (!transcriptData || transcriptData.status !== "completed") {
        throw new Error("AssemblyAI transcription timed out");
      }

      // Step 4: Normalize words (AssemblyAI uses ms → convert to seconds)
      const words: any[] = (transcriptData.words || []).map((w: any) => ({
        word: w.text,
        start: w.start / 1000,
        end: w.end / 1000,
      }));
      const totalDuration = transcriptData.audio_duration || 0;
      console.log(`[ZvezdyTimings] Got ${words.length} words, duration: ${totalDuration}s`);

      const scenes = scenario?.scenes || [];

      // Build initial frames either from scenario scenes or from word timestamps directly
      let frames: any[];
      if (scenes.length >= 2) {
        // Scenario-based: proportional mapping by voiceover text length (existing logic)
        frames = scenes.map((scene: any, i: number) => ({
          frameNumber: i + 1,
          text: scene.voiceover_text || "",
          image_prompt: scene.image_prompt || "",
          animation_prompt: scene.animation_prompt || "",
          start: 0,
          end: 0,
          duration: scene.duration || 5,
        }));
      } else {
        // No scenario: use Claude AI to split text into visual scenes
        const fullText = scenario?.voiceover_script || scenario?.scenes?.[0]?.voiceover_text || words.map(w => w.word).join(" ");
        console.log(`[ZvezdyTimings] No scenario — using Claude to split text into visual scenes`);

        const claudeSplitResp = await anthropic.messages.create({
          model: "claude-haiku-4-5",
          max_tokens: 4000,
          messages: [{
            role: "user",
            content: `Ты — режиссёр документального видео о знаменитости. Твоя задача — разбить текст озвучки на КАДРЫ (фреймы) для видео.

ТЕКСТ:
"${fullText}"

ПРАВИЛА РАЗБИВКИ:
1. Каждый кадр = ОДНА визуальная сцена. Если предложение описывает ДВА разных образа — раздели на 2 кадра.
2. Идеальная длительность кадра: 3-5 секунд озвучки (примерно 5-12 слов).
3. Максимум 6 секунд на кадр. Если фраза длиннее — разбей по смысловой паузе.
4. Минимум 1.5 секунды на кадр (минимум 3 слова).
5. Каждый кадр должен иметь ЗАКОНЧЕННЫЙ смысловой фрагмент — не обрывай на полуслове.
6. Разбивай ТАМ, ГДЕ МЕНЯЕТСЯ ВИЗУАЛЬНЫЙ ОБРАЗ:
   - "отсутствие BTS обошлось бюджету дороже," → один кадр (экономика/графики)
   - "чем затяжной экономический кризис." → другой кадр (кризис/пустые улицы)
   - "А возвращение этих семерых из армии" → кадр (солдаты/аэропорт)
   - "заставило Сеул мобилизовать тысячи полицейских" → кадр (полиция/толпа)

ФОРМАТ ОТВЕТА — JSON массив строк (каждая строка = текст одного кадра):
["текст кадра 1", "текст кадра 2", ...]

ВАЖНО: Верни ТОЛЬКО JSON массив, без markdown, без объяснений. Начни с [.`,
          }],
        });

        const claudeText = claudeSplitResp.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("").trim();
        let claudeFrameTexts: string[] = [];
        try {
          const jsonMatch = claudeText.match(/\[[\s\S]*\]/);
          if (jsonMatch) claudeFrameTexts = JSON.parse(jsonMatch[0]);
        } catch (parseErr: any) {
          console.warn(`[ZvezdyTimings] Claude split parse failed: ${parseErr.message}, falling back to punctuation split`);
        }

        if (claudeFrameTexts.length >= 3) {
          console.log(`[ZvezdyTimings] Claude split: ${claudeFrameTexts.length} frames`);

          // Map Claude's text chunks to word-level timings
          const rawFrames: any[] = [];
          let wordIdx = 0;
          for (let ci = 0; ci < claudeFrameTexts.length; ci++) {
            const chunkText = claudeFrameTexts[ci].trim();
            if (!chunkText) continue;

            // Count words in this chunk to find the matching word range
            const chunkWordCount = chunkText.split(/\s+/).filter(Boolean).length;
            const startWordIdx = wordIdx;
            const endWordIdx = Math.min(wordIdx + chunkWordCount - 1, words.length - 1);

            // For last chunk, take all remaining words
            const actualEndIdx = ci === claudeFrameTexts.length - 1 ? words.length - 1 : endWordIdx;

            if (startWordIdx < words.length) {
              const frameStart = words[startWordIdx].start;
              const frameEnd = words[Math.min(actualEndIdx, words.length - 1)].end;
              rawFrames.push({
                frameNumber: rawFrames.length + 1,
                text: chunkText,
                image_prompt: "",
                animation_prompt: "",
                start: parseFloat(frameStart.toFixed(2)),
                end: parseFloat(frameEnd.toFixed(2)),
                duration: parseFloat((frameEnd - frameStart).toFixed(2)),
              });
            }
            wordIdx = actualEndIdx + 1;
          }
          frames = rawFrames;
        } else {
          // Fallback: split by punctuation
          console.log(`[ZvezdyTimings] Claude split failed (${claudeFrameTexts.length} chunks), falling back to punctuation`);
          const rawFrames: any[] = [];
          let sentenceWords: typeof words = [];
          for (let wi = 0; wi < words.length; wi++) {
            sentenceWords.push(words[wi]);
            const isLast = wi === words.length - 1;
            const endsPunctuation = /[.!?—…]$/.test((words[wi].word || "").trim());
            if ((endsPunctuation || isLast) && sentenceWords.length > 0) {
              const text = sentenceWords.map(w => w.word).join(" ").trim();
              if (text.length > 2) {
                rawFrames.push({
                  frameNumber: rawFrames.length + 1,
                  text,
                  image_prompt: "",
                  animation_prompt: "",
                  start: parseFloat(sentenceWords[0].start.toFixed(2)),
                  end: parseFloat(sentenceWords[sentenceWords.length - 1].end.toFixed(2)),
                  duration: parseFloat((sentenceWords[sentenceWords.length - 1].end - sentenceWords[0].start).toFixed(2)),
                });
              }
              sentenceWords = [];
            }
          }
          frames = rawFrames;
        }
      }

      // ─────────────────────────────────────────────────────────────────────
      // Robust timing: proportional distribution by voiceover text length
      // Only applies when frames were built from scenario scenes (not from sentences directly)
      // ─────────────────────────────────────────────────────────────────────
      if (scenes.length >= 2) {
        const sceneLengths = frames.map((f: any) => {
          const wc = f.text.trim().split(/\s+/).filter(Boolean).length;
          return Math.max(wc, 1); // minimum 1 word per scene
        });
        const totalWords = sceneLengths.reduce((a: number, b: number) => a + b, 0);
        const nWords = words.length;

        // Build cumulative word-index boundaries per scene
        let cumWords = 0;
        for (let fi = 0; fi < frames.length; fi++) {
          const sceneWords = sceneLengths[fi];
          const startProportion = cumWords / totalWords;
          const endProportion = (cumWords + sceneWords) / totalWords;
          cumWords += sceneWords;

          // Map proportions to actual transcript word indices
          const wStart = Math.min(Math.floor(startProportion * nWords), nWords - 1);
          const wEnd = Math.min(Math.floor(endProportion * nWords) - 1, nWords - 1);
          const wEndClamped = Math.max(wEnd, wStart);

          frames[fi].start = words[wStart]?.start ?? (startProportion * totalDuration);
          frames[fi].end = words[wEndClamped]?.end ?? (endProportion * totalDuration);
          frames[fi].duration = frames[fi].end - frames[fi].start;
        }

        // Fix durations using neighbour starts for better accuracy
        for (let fi = 0; fi < frames.length; fi++) {
          const nextStart = fi + 1 < frames.length ? frames[fi + 1].start : totalDuration;
          frames[fi].duration = Math.max(nextStart - frames[fi].start, 1.0);
        }

        const matchedCount = frames.filter((f: any) => f.start > 0 || f.end > 0).length;
        console.log(`[ZvezdyTimings] Proportional timing: ${matchedCount}/${frames.length} frames have non-zero start. ` +
          `Word distribution: ${frames.map((f: any) => `${f.start.toFixed(1)}s`).join(", ")}`);
      }

      // Split long frames (>6s) at sentence boundaries using word-level timing
      const splitFrames = splitLongFrames(frames, words, 5.0);
      if (splitFrames.length !== frames.length) {
        console.log(`[ZvezdyTimings] splitLongFrames: ${frames.length} → ${splitFrames.length} frames`);
      }

      const timingsData = {
        frames: splitFrames,
        frameCount: splitFrames.length,
        totalDuration,
        promptsGenerated: false,
        words,
      };

      await storage.updateZvezdyProject(id, {
        timings: timingsData,
        status: "timings_ready",
      });

      res.json({ success: true, frames: splitFrames, totalDuration });
    } catch (e: any) {
      console.error("[Zvezdy Timings] Error:", e);
      res.status(500).json({ message: e.message });
    }
  });

  app.put("/api/zvezdy/projects/:id/update-frames", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      if (!project.timings) return res.status(400).json({ message: "Нет таймингов" });

      const { frames: newFrames } = req.body;
      if (!Array.isArray(newFrames) || newFrames.length === 0) {
        return res.status(400).json({ message: "frames must be a non-empty array" });
      }

      const timings = project.timings as any;
      const renumbered = newFrames.map((f: any, i: number) => ({
        ...f,
        frameNumber: i + 1,
      }));

      const updatedTimings = {
        ...timings,
        frames: renumbered,
        frameCount: renumbered.length,
        promptsGenerated: false,
      };

      await storage.updateZvezdyProject(id, { timings: updatedTimings });
      console.log(`[ZvezdyUpdateFrames] Project ${id}: ${renumbered.length} frames saved`);
      res.json({ success: true, frames: renumbered });
    } catch (e: any) {
      console.error("[ZvezdyUpdateFrames] Error:", e);
      res.status(500).json({ message: e.message });
    }
  });

  // POST update celebrity info on existing project
  app.patch("/api/zvezdy/projects/:id/celebrity", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const { celebrityName, celebritySlug, celebrityPhotoUrl: rawPhotoUrl3 } = req.body;
      const celebrityPhotoUrl = rawPhotoUrl3 ? buildCelebrityProxyUrl(rawPhotoUrl3) : rawPhotoUrl3;
      const updated = await storage.updateZvezdyProject(id, { celebrityName, celebritySlug, celebrityPhotoUrl });
      res.json(updated);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // POST generate frame prompts from voiceover text (Звёзды)
  app.post("/api/zvezdy/projects/:id/generate-frame-prompts", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      if (!project.timings) return res.status(400).json({ message: "Нет таймингов — сначала обработайте аудио" });

      const timings = project.timings as any;
      const scenario = project.scenario as any;
      const frameTexts = (timings.frames || []).map((f: any) => ({
        frameNumber: f.frameNumber,
        text: f.text || f.voiceover_text || "",
        duration: f.duration,
      }));
      if (frameTexts.length === 0) return res.status(400).json({ message: "Нет кадров в таймингах" });

      const topic = project.topic || scenario?.topic || "Hollywood celebrity documentary";
      const celebrity = project.celebrityName || "Celebrity";
      const characterDesc = `${celebrity} — see appearance from face reference image`;

      let nbStyleAnalysis: string | null = null;
      if (project.selectedNbStyleId) {
        try {
          const nbPreset = await storage.getNbStylePreset(project.selectedNbStyleId);
          if (nbPreset) {
            const collectionImages = await storage.getNbStyleImages(nbPreset.id);
            const imageUrlsToAnalyze: string[] = [];
            if (nbPreset.imageUrl) imageUrlsToAnalyze.push(nbPreset.imageUrl);
            for (const img of collectionImages.slice(0, 3)) {
              if (img.imageUrl && !imageUrlsToAnalyze.includes(img.imageUrl)) imageUrlsToAnalyze.push(img.imageUrl);
            }
            const visionContent: any[] = [];
            for (const imgUrl of imageUrlsToAnalyze.slice(0, 4)) {
              const result = await downloadNbStyleImageAsBuffer(imgUrl);
              if (result) visionContent.push({ type: "image", source: { type: "base64", media_type: result.mimeType, data: result.buffer.toString("base64") } });
            }
            if (visionContent.length > 0) {
              visionContent.push({ type: "text", text: `Стиль "${nbPreset.name}". Опиши технику, цвета, освещение, и дай 1-2 строки на английском для добавления в конец каждого промпта.` });
              const vr = await anthropic.messages.create({ model: "claude-sonnet-4-6", max_tokens: 600, messages: [{ role: "user", content: visionContent }] });
              nbStyleAnalysis = (vr.content.find((b: any) => b.type === "text") as any)?.text || null;
            }
          }
        } catch (e: any) { console.warn(`[ZvezdyFramePrompts] NB style analysis failed: ${e.message}`); }
      }

      const systemPrompt = getZvezdyFramePromptsSystemPrompt(topic, celebrity, characterDesc, nbStyleAnalysis);

      const SHOT_ROTATION = ["wide", "medium", "close_up", "extreme_close_up", "detail", "medium", "extreme_wide", "close_up", "medium", "detail", "wide", "close_up", "extreme_close_up", "medium", "wide", "detail", "medium", "close_up", "extreme_wide", "close_up"];
      const SUBJECT_ROTATION = ["environment", "character_action", "object", "character_face", "crowd", "architecture", "character_face", "nature_element", "object", "character_action", "environment", "symbolic", "character_face", "object", "crowd", "character_action", "architecture", "character_face", "environment", "detail"];

      const shotPlan = frameTexts.map((f: any, i: number) => ({
        frameNumber: f.frameNumber,
        // Frame 1 (i=0): always celebrity close_up so viewer immediately sees the star
        shot_type: i === 0 ? "close_up" : SHOT_ROTATION[i % SHOT_ROTATION.length],
        subject_focus: i === 0 ? "character_face" : SUBJECT_ROTATION[i % SUBJECT_ROTATION.length],
      }));

      console.log(`[ZvezdyFramePrompts] Generating prompts for ${frameTexts.length} frames, project ${id}`);

      // Batch Claude calls: max 10 frames per request to prevent output truncation
      const BATCH_SIZE = 10;
      const promptsArray: any[] = [];

      // Full voiceover text — narrative context for Claude
      const fullVoiceover = frameTexts.map((f: any) => f.text).join(" ");

      for (let batchStart = 0; batchStart < frameTexts.length; batchStart += BATCH_SIZE) {
        const batchFrames = frameTexts.slice(batchStart, batchStart + BATCH_SIZE);
        const batchShots = shotPlan.slice(batchStart, batchStart + BATCH_SIZE);
        const batchNum = Math.floor(batchStart / BATCH_SIZE) + 1;
        const totalBatches = Math.ceil(frameTexts.length / BATCH_SIZE);

        const userMessage = `Тема: ${topic}
Знаменитость: ${celebrity}

━━━ ПОЛНЫЙ ТЕКСТ ОЗВУЧКИ (для понимания нарратива) ━━━
"${fullVoiceover}"
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Это документальный ролик о реальном человеке. Используй полный текст выше как НАРРАТИВНЫЙ КОНТЕКСТ — чтобы понять общую историю, атмосферу, ключевые события. Короткие фразы часто имеют смысл только в контексте всей истории.

ОБЯЗАТЕЛЬНЫЙ ПЛАН ЧЕРЕДОВАНИЯ:
${batchShots.map((s: any) => `Кадр ${s.frameNumber}: shot_type="${s.shot_type}", subject_focus="${s.subject_focus}"`).join("\n")}

Кадры этого батча (${batchFrames.length} штук, батч ${batchNum}/${totalBatches}):

${batchFrames.map((f: any) => `Кадр ${f.frameNumber} (${f.duration?.toFixed(1)}с): "${f.text}"`).join("\n")}

⚠️ КРИТИЧЕСКИ ВАЖНО:
1. Промпт для КАЖДОГО кадра визуализирует СТРОГО текст ЭТОГО кадра — не соседних!
2. Используй полный текст выше ТОЛЬКО как контекст для понимания нарратива
3. Перед каждым промптом спроси себя: "Какую сцену снял бы документалист именно для ЭТОЙ фразы про ${celebrity}?"
4. Если фраза короткая — найди в контексте что она описывает и визуализируй ЭТО КОНКРЕТНОЕ событие/момент

Верни JSON-массив ТОЛЬКО для этих ${batchFrames.length} кадров (номера ${batchFrames[0].frameNumber}–${batchFrames[batchFrames.length - 1].frameNumber}).`;

        console.log(`[ZvezdyFramePrompts] Batch ${batchNum}/${totalBatches}: frames ${batchFrames[0].frameNumber}–${batchFrames[batchFrames.length - 1].frameNumber}`);

        const response = await anthropic.messages.create({ model: "claude-sonnet-4-6", max_tokens: 8000, system: systemPrompt, messages: [{ role: "user", content: userMessage }] });
        const text = response.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
        const jsonMatch = text.match(/\[[\s\S]*\]/);
        if (!jsonMatch) {
          console.error(`[ZvezdyFramePrompts] Batch ${batchNum} returned no JSON. Raw: ${text.slice(0, 300)}`);
          return res.status(500).json({ message: `Батч ${batchNum}: Claude не вернул JSON` });
        }

        let batchPrompts: any[];
        try { batchPrompts = JSON.parse(jsonMatch[0]); } catch { return res.status(500).json({ message: `Батч ${batchNum}: ошибка парсинга JSON` }); }
        console.log(`[ZvezdyFramePrompts] Batch ${batchNum}: got ${batchPrompts.length}/${batchFrames.length} prompts`);
        if (batchPrompts.length < batchFrames.length) {
          console.warn(`[ZvezdyFramePrompts] Batch ${batchNum} truncated: expected ${batchFrames.length}, got ${batchPrompts.length}`);
        }
        promptsArray.push(...batchPrompts);
      }

      console.log(`[ZvezdyFramePrompts] Total prompts collected: ${promptsArray.length}/${timings.frames.length}`);

      // Update timings.frames with new prompts (including include_celebrity flag)
      const updatedFrames = timings.frames.map((frame: any, i: number) => {
        const prompt = promptsArray[i] || promptsArray.find((p: any) => p.frameNumber === frame.frameNumber);
        if (prompt) return {
          ...frame,
          image_prompt: prompt.image_prompt,
          animation_prompt: prompt.animation_prompt,
          shot_type: prompt.shot_type || "medium",
          subject_focus: prompt.subject_focus || frame.subject_focus,
          include_celebrity: typeof prompt.include_celebrity === "boolean" ? prompt.include_celebrity : true,
        };
        return frame;
      });
      const updatedTimings = { ...timings, frames: updatedFrames, promptsGenerated: true };
      await storage.updateZvezdyProject(id, { timings: updatedTimings });

      // Also update scenario.scenes so prompts show in scenario card
      if (scenario?.scenes) {
        const updatedScenes = scenario.scenes.map((scene: any, i: number) => {
          const prompt = promptsArray[i] || promptsArray.find((p: any) => p.frameNumber === (i + 1));
          if (prompt) return { ...scene, image_prompt: prompt.image_prompt, animation_prompt: prompt.animation_prompt };
          return scene;
        });
        await storage.updateZvezdyProject(id, { scenario: { ...scenario, scenes: updatedScenes } });
      }

      res.json({ success: true, frameCount: updatedFrames.length });
    } catch (error: any) {
      console.error("[ZvezdyFramePrompts] Error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  // POST create project from free-form idea text (simplified "своя идея" mode)
  app.post("/api/zvezdy/create-from-idea", async (req, res) => {
    try {
      const { idea, text: bodyText, imageGenerator, mjSpeed } = req.body;
      const text = (idea || bodyText || "").toString();
      if (!text?.trim()) return res.status(400).json({ message: "idea required" });

      // Step 1: Claude extracts celebrity info from free-form text
      const extractResp = await anthropic.messages.create({
        model: "claude-haiku-4-5",
        max_tokens: 500,
        messages: [{
          role: "user",
          content: `Из этого текста извлеки информацию о знаменитости для создания видео-ролика.

Текст: "${text.trim()}"

Верни ТОЛЬКО JSON (без markdown):
{
  "topic": "заголовок видео в виде вирусного хука на русском",
  "celebrity_name": "Имя Фамилия знаменитости на английском (полное официальное имя для Wikipedia)",
  "celebrity_slug": "wikipedia-slug-через-дефис-на-английском-строчными",
  "category": "tragedy|scandal|redemption|mystery|irony"
}

celebrity_slug — это точный URL-slug страницы Wikipedia на английском (например: "marilyn-monroe", "michael-jackson", "diana-princess-of-wales")`,
        }],
      });
      const extractText = extractResp.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
      const extractJson = extractText.match(/\{[\s\S]*\}/);
      if (!extractJson) return res.status(500).json({ message: "Claude не смог определить знаменитость из текста" });

      let extracted: any;
      try { extracted = JSON.parse(extractJson[0]); } catch { return res.status(500).json({ message: "Ошибка парсинга ответа Claude" }); }
      console.log(`[ZvezdyFromIdea] Extracted: topic="${extracted.topic}", celebrity="${extracted.celebrity_name}", slug="${extracted.celebrity_slug}"`);

      let celebrityPhotoUrl: string | undefined;
      let resolvedSlug = extracted.celebrity_slug;

      const trySlug = async (slug: string): Promise<boolean> => {
        try {
          const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`, { signal: AbortSignal.timeout(10000) });
          if (r.ok) {
            const d = await r.json() as any;
            resolvedSlug = d.title?.replace(/\s+/g, "_") || slug;
            const photo = d?.originalimage?.source || d?.thumbnail?.source || null;
            if (photo) celebrityPhotoUrl = buildCelebrityProxyUrl(photo);
            console.log(`[ZvezdyFromIdea] Wikipedia found via "${slug}": title="${d.title}", photo=${!!photo}`);
            return true;
          }
        } catch {}
        return false;
      };

      let wikiFound = false;
      if (extracted.celebrity_slug) {
        const slug = extracted.celebrity_slug.replace(/-/g, "_");
        wikiFound = await trySlug(slug);
        if (!wikiFound) {
          const capitalized = slug.split("_").map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join("_");
          wikiFound = await trySlug(capitalized);
        }
        if (!wikiFound && extracted.celebrity_name) {
          try {
            const searchRes = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(extracted.celebrity_name)}&format=json&srlimit=3`, { signal: AbortSignal.timeout(10000) });
            if (searchRes.ok) {
              const sd = await searchRes.json() as any;
              for (const r of (sd?.query?.search || [])) {
                if (await trySlug((r.title || "").replace(/\s+/g, "_"))) { wikiFound = true; break; }
              }
            }
          } catch {}
        }
      }
      if (wikiFound) extracted.celebrity_slug = resolvedSlug;

      // Step 3: Create project and generate scenario (same as create-project)
      const project = await storage.createZvezdyProject({
        topic: extracted.topic || text.trim(),
        celebrityName: extracted.celebrity_name,
        celebritySlug: extracted.celebrity_slug,
        celebrityPhotoUrl: celebrityPhotoUrl || null,
        imageGenerator: imageGenerator || "nano_banana",
        mjSpeed: mjSpeed || "relaxed",
        status: "draft",
      });

      // Step 4: Generate scenario synchronously (same prompt as generate-scenario route)
      const celeb = extracted.celebrity_name || "Unknown Celebrity";
      const pid = project.id;
      const topicStr = extracted.topic || text.trim();

      const scenarioUserMessage = `Создай вирусный документальный ролик о знаменитости.

Тема: "${topicStr}"
Знаменитость: ${celeb}
${extracted.celebrity_slug ? `Wikipedia: ${extracted.celebrity_slug}` : ""}
Идея от пользователя: "${text.trim()}"

Длина: 70-90 секунд
Стиль: документальный, кинематографический, с нарративным напряжением

ТРЕБОВАНИЯ:
1. Только РЕАЛЬНЫЕ задокументированные факты. Если не уверен — не пиши.
2. image_prompt: Ты ЗНАЕШЬ как выглядит эта знаменитость. Опиши их КОНКРЕТНУЮ внешность: цвет и длина волос, телосложение, стиль одежды, характерные черты (борода, татуировки, аксессуары и т.д.) — НЕ generic "person/man/woman", а именно их особенности. + СЦЕНУ/ОБСТАНОВКУ. НЕ используй имя знаменитости — только внешность. Фото лица передаётся как reference. Стиль: "cinematic photography, realistic, 4K HDR, dramatic lighting". СТРОГО ЗАПРЕЩЕНЫ слова: prison, jail, courthouse, court, arrest, drug, alcohol, drunk, rehab, nude, gun, weapon, kill, blood — используй нейтральные эвфемизмы.
3. Первые 5 слов voiceover_text первого кадра = крюк-парадокс (не начинай с имени/даты).
4. Верни ТОЛЬКО чистый JSON без markdown. Начни с {.
5. ⚠️ ЛИМИТ: СУММА ВСЕХ voiceover_text = МАКСИМУМ 200 СЛОВ (примерно 20-22 слова на сцену при 80-90 секундах).
6. Каждая сцена должна иметь ЗАКОНЧЕННОЕ предложение — не обрывай текст на середине мысли.

Формат JSON — точно как в системном промпте.`;

      const aiResp = await anthropic.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 8000,
        temperature: 0.7,
        system: CLAUDE_MASTER_SYSTEM_PROMPT,
        messages: [{ role: "user", content: scenarioUserMessage }],
      });

      let rawText = aiResp.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("").trim();
      const codeBlock = rawText.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (codeBlock) rawText = codeBlock[1].trim();
      else {
        const start = rawText.indexOf("{");
        const end = rawText.lastIndexOf("}");
        if (start !== -1 && end > start) rawText = rawText.substring(start, end + 1);
      }

      const parsed = JSON.parse(rawText);
      const scenes = parsed.scenes || [];
      const totalDuration = scenes.reduce((sum: number, s: any) => sum + (s.duration || 5), 0);
      await storage.updateZvezdyProject(pid, {
        scenario: parsed,
        status: "scenario_ready",
        totalDuration: Math.round(totalDuration),
      });
      console.log(`[ZvezdyFromIdea] Scenario generated: ${scenes.length} scenes, ${Math.round(totalDuration)}s`);

      res.json({ projectId: pid, topic: topicStr, celebrity_name: celeb });
    } catch (error: any) {
      console.error("[ZvezdyFromIdea] Error:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/zvezdy/create-from-voiceover", async (req, res) => {
    try {
      const { title, voiceover_text, celebrityName } = req.body;
      if (!title || !voiceover_text) {
        return res.status(400).json({ success: false, message: "Нужны заголовок и текст озвучки" });
      }

      let celebrityPhotoUrl: string | undefined;
      let celebritySlug: string | undefined;
      if (celebrityName) {
        const nameForSearch = celebrityName.trim();
        let foundWiki = false;

        const tryWikiSlug = async (slug: string): Promise<boolean> => {
          try {
            const wikiRes = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`, { signal: AbortSignal.timeout(10000) });
            if (wikiRes.ok) {
              const wikiData = await wikiRes.json() as any;
              celebritySlug = wikiData.title?.replace(/\s+/g, "_") || slug;
              const rawPhotoUrl = wikiData?.originalimage?.source || wikiData?.thumbnail?.source || null;
              if (rawPhotoUrl) celebrityPhotoUrl = buildCelebrityProxyUrl(rawPhotoUrl);
              console.log(`[ZvezdyFromVoiceover] Wikipedia found via slug "${slug}": title="${wikiData.title}", photo=${!!rawPhotoUrl}`);
              return true;
            }
          } catch {}
          return false;
        };

        const tryWikiSearch = async (query: string): Promise<boolean> => {
          try {
            const searchRes = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=3`, { signal: AbortSignal.timeout(10000) });
            if (searchRes.ok) {
              const searchData = await searchRes.json() as any;
              const results = searchData?.query?.search || [];
              for (const r of results) {
                const pageSlug = (r.title || "").replace(/\s+/g, "_");
                if (pageSlug && await tryWikiSlug(pageSlug)) return true;
              }
            }
          } catch {}
          return false;
        };

        const slugDirect = nameForSearch.replace(/\s+/g, "_");
        foundWiki = await tryWikiSlug(slugDirect);
        if (!foundWiki) {
          foundWiki = await tryWikiSearch(nameForSearch);
        }
        if (!foundWiki) {
          celebritySlug = slugDirect;
          console.warn(`[ZvezdyFromVoiceover] Could not find Wikipedia page for "${nameForSearch}"`);
        }
      }

      const project = await storage.createZvezdyProject({
        topic: title.trim(),
        celebrityName: celebrityName?.trim() || null,
        celebritySlug: celebritySlug || null,
        celebrityPhotoUrl: celebrityPhotoUrl || null,
        imageGenerator: "nano_banana",
        status: "scenario_ready",
      });

      const scenario = {
        title: title.trim(),
        total_scenes: 1,
        scenes: [{ scene_number: 1, voiceover_text: voiceover_text.trim(), section: "main", duration: 0 }],
        structure: "custom",
        voiceover_script: voiceover_text.trim(),
      };

      await storage.updateZvezdyProject(project.id, { scenario });

      console.log(`[ZvezdyFromVoiceover] Created project ${project.id}: "${title.trim()}", celebrity: ${celebrityName || "none"}`);
      return res.json({ success: true, projectId: project.id });
    } catch (err: any) {
      console.error("[ZvezdyFromVoiceover] Error:", err);
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  // POST upload a custom image for a specific scene
  app.post("/api/zvezdy/projects/:id/upload-scene-image", imageUpload.single("image"), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      if (!req.file) return res.status(400).json({ message: "Изображение не загружено" });

      const sceneIndex = parseInt(req.body.sceneIndex);
      if (isNaN(sceneIndex) || sceneIndex < 0) {
        try { fs.unlinkSync(req.file.path); } catch {}
        return res.status(400).json({ message: "sceneIndex required" });
      }

      const ext = path.extname(req.file.originalname || ".jpg") || ".jpg";
      const filename = `zvezdy_${id}_scene_${sceneIndex}_${Date.now()}${ext}`;
      const gcsUrl = await uploadProjectImage(req.file.path, filename, req.file.mimetype || "image/jpeg");
      try { fs.unlinkSync(req.file.path); } catch {}

      // Patch the images array at the given index
      const currentImages: string[] = Array.isArray(project.images) ? [...project.images] : [];
      while (currentImages.length <= sceneIndex) currentImages.push("");
      currentImages[sceneIndex] = gcsUrl;

      const updated = await storage.updateZvezdyProject(id, { images: currentImages });
      res.json({ success: true, imageUrl: gcsUrl, project: updated });
    } catch (e: any) {
      if (req.file?.path) { try { fs.unlinkSync(req.file.path); } catch {} }
      res.status(500).json({ message: e.message });
    }
  });

  // Upload a custom celebrity reference photo (replaces Wikipedia thumbnail)
  app.post("/api/zvezdy/projects/:id/upload-celebrity-photo", imageUpload.single("photo"), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const project = await storage.getZvezdyProject(id);
      if (!project) return res.status(404).json({ message: "Проект не найден" });
      if (!req.file) return res.status(400).json({ message: "Фото не загружено" });

      const ext = path.extname(req.file.originalname || ".jpg") || ".jpg";
      const filename = `zvezdy_${id}_celebrity_${Date.now()}${ext}`;
      const gcsUrl = await uploadProjectImage(req.file.path, filename, req.file.mimetype || "image/jpeg");
      try { fs.unlinkSync(req.file.path); } catch {}

      const updated = await storage.updateZvezdyProject(id, { celebrityPhotoUrl: gcsUrl });
      res.json(updated);
    } catch (e: any) {
      if (req.file?.path) { try { fs.unlinkSync(req.file.path); } catch {} }
      res.status(500).json({ message: e.message });
    }
  });

  return httpServer;
}

async function generateImagesProcess(projectId: number) {
  try {
    cancelledProjects.delete(projectId);

    const project = await storage.getProject(projectId);
    if (!project || !project.scenario) return;

    const imageGenerator = project.imageGenerator || "nano_banana";
    const mjSpeed = (project.mjSpeed || "relaxed") as "relaxed" | "fast" | "turbo";
    const selectedSrefCode = project.selectedSrefCode || undefined;
    const useMidjourney = imageGenerator === "midjourney";
    const useGptImage2 = imageGenerator === "gpt_image_2";

    // NB style reference image — resolve to a publicly accessible URL for Kie.ai
    let validatedNbRefImages: string[] = [];
    if (!useMidjourney && !useGptImage2 && project.selectedNbStyleId) {
      const nbStyle = await storage.getNbStylePreset(project.selectedNbStyleId);
      if (nbStyle?.imageUrl) {
        const refUrl = await resolveNbStyleRefUrl(nbStyle.imageUrl, nbStyle.name);
        if (refUrl) {
          validatedNbRefImages = [refUrl];
          console.log(`[Images] NB style ref resolved for "${nbStyle.name}": ${refUrl.slice(0, 80)}`);
        } else {
          console.warn(`[Images] NB style "${nbStyle.name}" ref URL not accessible, generating without reference`);
        }
      }
    }

    const scenario = project.scenario as any;
    const allScenes = scenario.scenes || [];
    const timings = project.timings as any;
    const frameCount = timings?.frameCount || allScenes.length;
    const timingFrames = timings?.frames || [];
    const hasFramePrompts = timings?.promptsGenerated && timingFrames.length > 0 && timingFrames[0]?.image_prompt;

    // Always generate enough images to cover all timing frames (never truncate)
    // If frameCount > scenario scenes, we'll use fallback prompts for extra frames
    const totalScenes = hasFramePrompts ? timingFrames.length : Math.max(frameCount, allScenes.length);

    const generatorLabel = useMidjourney ? `Midjourney (${mjSpeed}${selectedSrefCode ? ", sref=" + selectedSrefCode : ""})` : useGptImage2 ? "GPT Image-2" : "Nano Banana";
    console.log(`[Images] Generating ${totalScenes} images via ${generatorLabel} (source: ${hasFramePrompts ? "frame prompts" : "scenario scenes"}, ${frameCount} timing frames, ${allScenes.length} scenario scenes)`);

    // MJ: ~3.5 min per batch of 3; NB: ~0.5 min per image; GptImage2: ~1 min per image
    const estimatedMinutes = useMidjourney
      ? Math.ceil(totalScenes / 3) * 4
      : useGptImage2
        ? Math.ceil(totalScenes * 1)
        : Math.ceil(totalScenes * 0.5);
    await storage.updateProductionStatus(projectId, {
      currentStep: `Генерация изображений (0/${totalScenes})...`,
      progress: 5,
      estimatedTime: estimatedMinutes,
    });

    // Load existing images (partial run recovery — skip frames already done)
    const existingProject = await storage.getProject(projectId);
    const existingImages: string[] = (existingProject?.images as string[]) || new Array(totalScenes).fill("");
    const existingMjVariants: Record<string, string[]> = (existingProject?.mjVariants as any) || {};
    const images: string[] = existingImages.length === totalScenes ? [...existingImages] : new Array(totalScenes).fill("");
    const mjVariantsArr: (string[] | null)[] = new Array(totalScenes).fill(null);
    Object.entries(existingMjVariants).forEach(([k, v]) => { mjVariantsArr[Number(k)] = v; });

    // Task ID map: frameIndex → { id: string, type: 'nb' | 'mj' }
    // Saved to DB on each task creation so recovery is possible if the process crashes
    const existingTimings = (existingProject?.timings as any) || {};
    const imageTaskIds: Record<string, { id: string; type: "nb" | "mj" }> = existingTimings.imageTaskIds || {};

    const saveTaskId = async (frameIndex: number, taskId: string, type: "nb" | "mj") => {
      imageTaskIds[String(frameIndex)] = { id: taskId, type };
      const currentProject = await storage.getProject(projectId);
      const currentTimings = (currentProject?.timings as any) || {};
      await storage.updateProject(projectId, { timings: { ...currentTimings, imageTaskIds } });
      console.log(`[Images] Saved taskId for frame ${frameIndex + 1}: ${taskId} (${type})`);
    };

    let completedCount = 0;

    const isCancelled = () => cancelledProjects.has(projectId);

    const MAX_RETRIES = 2;

    const prepareGptImage2Prompt = (rawPrompt: string): string => {
      // Strip illustration/cartoon/graphic-novel keywords that clash with photorealism
      let p = rawPrompt
        .replace(/\b(graphic novel|comic book|manga|anime|illustration|illustrated|illustrative|cartoon|animated|painting|painterly|oil paint|watercolor|sketch|drawing|hand-drawn|hand drawn|stylized illustration|digital art|concept art|flat design)\b/gi, "")
        .replace(/\b(ink outlines?|ink style|bold outlines?|near-black shadows|chiaroscuro|woodcut|linocut)\b/gi, "")
        .replace(/\b(no photorealism|non-photorealistic|non photorealistic)\b/gi, "")
        // Strip dark/cinematic style keywords → GPT Image-2 should produce bright realistic photos
        .replace(/\b(cinematic|noir|moody|dark atmosphere|dark lighting|dramatic shadows?|deep shadows?|heavy shadows?|low[- ]key lighting|high[- ]contrast|desaturated|color graded|film grain|gritty|grungy|dystopian lighting|night scene|dimly lit|underexposed)\b/gi, "")
        .replace(/\b(cold blue|deep red lighting|teal.orange|orange.teal)\b/gi, "")
        .replace(/,\s*,/g, ",")
        .replace(/\s{2,}/g, " ")
        .trim()
        .replace(/^,\s*|,\s*$/g, "");
      // Ensure vertical 9:16 framing hint
      if (!p.toLowerCase().includes("vertical") && !p.toLowerCase().includes("portrait")) {
        p += ", vertical portrait orientation 9:16";
      }
      return p;
    };

    const enforcePromptRules = (prompt: string): string => {
      // Replace overhead/bird's-eye compositions that destroy vertical framing
      prompt = prompt
        .replace(/\boverhead\s+(view|shot|perspective|angle)\b/gi, "dramatic close-up view")
        .replace(/\bbird['']?s[-\s]?eye\s+(view|shot|perspective)\b/gi, "dramatic eye-level view")
        .replace(/\btop[-\s]?down\s+(view|shot|perspective|angle)\b/gi, "low-angle perspective")
        .replace(/\btop[-\s]?(view|angle|shot)\b/gi, "eye-level view")
        .replace(/\barial\s+(view|shot|perspective)\b/gi, "ground-level view")
        .replace(/\bfrom\s+above\b/gi, "from eye level");
      // Remove photorealism keywords that fight against stylized look
      prompt = prompt
        .replace(/\bphotorealistic\b/gi, "stylized illustration")
        .replace(/\bultra-detailed photography\b/gi, "graphic novel illustration")
        .replace(/\bhyperrealistic\b/gi, "dramatic illustrated");
      if (!prompt.toLowerCase().includes("vertical")) {
        prompt += ", STRICTLY 9:16 VERTICAL portrait orientation, taller than wide";
      }
      if (!prompt.toLowerCase().includes("no english")) {
        prompt += ", NO caption text overlays, NO subtitle text overlaid on the image, NO decorative title text over the scene";
      }
      if (!prompt.toLowerCase().includes("eye-level") && !prompt.toLowerCase().includes("eye level")) {
        prompt += ", eye-level or low-angle camera perspective, NEVER bird's-eye view, NEVER top-down composition";
      }
      // Enforce dark graphic novel style — always append unless already present
      if (!prompt.toLowerCase().includes("ink outline") && !prompt.toLowerCase().includes("graphic novel")) {
        prompt += ", bold ink outlines, near-black deep shadows, maximum contrast chiaroscuro, graphic novel illustration style, no photorealism";
      }
      return prompt;
    };

    const getImagePrompt = (i: number): string => {
      if (hasFramePrompts && timingFrames[i]?.image_prompt) {
        return enforcePromptRules(timingFrames[i].image_prompt);
      }
      // Use scene prompt if available for this index
      if (i < allScenes.length && allScenes[i]?.image_prompt) {
        return enforcePromptRules(allScenes[i].image_prompt);
      }
      // Extra frames beyond scenario scenes: use timing frame text if available
      if (timingFrames[i]?.text) {
        const baseStyle = `${scenario.visual_style || "dark graphic novel illustration, noir cinematography, dramatic chiaroscuro lighting"}, STRICTLY 9:16 VERTICAL portrait orientation`;
        return enforcePromptRules(`${baseStyle}: cinematic scene depicting — ${timingFrames[i].text}. NO caption text overlays, NO subtitle text`);
      }
      // Last resort: reuse last scenario scene's prompt
      const lastScene = allScenes[allScenes.length - 1];
      if (lastScene?.image_prompt) return enforcePromptRules(lastScene.image_prompt);
      return "dark graphic novel illustration, cinematic noir, 9:16 VERTICAL portrait orientation, NO caption overlays, NO subtitle text, NO decorative title text on the image";
    };

    const generateWithRetry = async (i: number) => {
      // Skip frames that already have a valid image URL (partial run recovery)
      if (images[i] && images[i].startsWith("http") && !images[i].startsWith("error:")) {
        console.log(`[Image ${i + 1}/${totalScenes}] Already generated, skipping`);
        completedCount++;
        return;
      }

      const rawPrompt = getImagePrompt(i);
      // Pre-filter to replace religious/political/sensitive trigger words before any API call
      const prompt = preFilterPrompt(rawPrompt);
      if (prompt !== rawPrompt) {
        console.log(`[Image ${i + 1}/${totalScenes}] Pre-filtered prompt (sensitive content detected)`);
      }

      if (useGptImage2) {
        // GPT Image-2: photorealistic text-to-image, 9:16, 1K resolution
        // Use raw scenario/frame prompt without NB-style enforcement (no illustration keywords)
        const gptBasePrompt = preFilterPrompt(getImagePrompt(i));
        const gptPrompt = prepareGptImage2Prompt(gptBasePrompt);
        let gptDone = false;
        for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
          if (isCancelled()) return;
          try {
            const gptUrl = await generateImageGptImage2(gptPrompt,
              (tid) => saveTaskId(i, tid, "nb").catch(e => console.warn("[saveTaskId]", e.message))
            );
            const persistedUrls = await persistAllMjVariantsToGcs([gptUrl], projectId, i);
            images[i] = persistedUrls[0];
            mjVariantsArr[i] = persistedUrls;
            console.log(`[GptImage2 ${i + 1}/${totalScenes}] ✓ Done — 1 image saved`);
            gptDone = true;
            break;
          } catch (err: any) {
            const isContentFlagged = err.message?.includes("CONTENT_FLAGGED") || err.message?.includes("E005");
            if (isContentFlagged && attempt === 0) {
              console.warn(`[GptImage2 ${i + 1}/${totalScenes}] Content flagged — asking Claude to rewrite`);
              try {
                const safePrompt = await rewritePromptForSafety(gptPrompt, "nb");
                const gptUrl2 = await generateImageGptImage2(prepareGptImage2Prompt(safePrompt),
                  (tid) => saveTaskId(i, tid, "nb").catch(e => console.warn("[saveTaskId]", e.message))
                );
                const persistedUrls2 = await persistAllMjVariantsToGcs([gptUrl2], projectId, i);
                images[i] = persistedUrls2[0];
                mjVariantsArr[i] = persistedUrls2;
                gptDone = true;
                break;
              } catch (rewriteErr: any) {
                console.warn(`[GptImage2 ${i + 1}/${totalScenes}] Claude rewrite also failed: ${rewriteErr.message}`);
              }
            }
            console.warn(`[GptImage2 ${i + 1}/${totalScenes}] Attempt ${attempt + 1} failed: ${err.message}`);
            await new Promise(r => setTimeout(r, 5000));
          }
        }
        if (!gptDone) {
          console.error(`[GptImage2 ${i + 1}/${totalScenes}] All attempts failed`);
          images[i] = `error:gpt-image-2 failed`;
        }
        return;
      }

      if (useMidjourney) {
        // MJ retry strategy: 1) full prompt, 2) simplified prompt — sref always preserved if selected
        const mjStrategies: Array<{ label: string; promptOverride?: string }> = [
          { label: "full" },
          {
            label: "simplified",
            promptOverride: preFilterPrompt(prompt.slice(0, 200).replace(/,\s*$/, "")) +
              ", STRICTLY 9:16 VERTICAL portrait orientation, cinematic illustration, dark atmospheric style, highly detailed",
          },
        ];

        let done = false;
        for (const strategy of mjStrategies) {
          if (isCancelled()) return;
          const usePrompt = strategy.promptOverride || prompt;
          const useSref = selectedSrefCode; // always pass sref if user selected one
          try {
            const mjUrls = await generateImageMidjourneyAll(usePrompt, mjSpeed, useSref,
              (tid) => saveTaskId(i, tid, "mj").catch(e => console.warn("[saveTaskId]", e.message))
            );
            const persistedUrls = await persistAllMjVariantsToGcs(mjUrls, projectId, i);
            images[i] = persistedUrls[0];
            mjVariantsArr[i] = persistedUrls;
            console.log(`[MJ Image ${i + 1}/${totalScenes}] ✓ Done (${strategy.label}) — ${persistedUrls.length} variants saved`);
            done = true;
            break;
          } catch (err: any) {
            console.warn(`[MJ Image ${i + 1}/${totalScenes}] Strategy "${strategy.label}" failed: ${err.message}`);
            await new Promise(r => setTimeout(r, 5000));
          }
        }

        if (!done) {
          // All strategies failed — try Claude prompt rewrite for MJ (no NB fallback)
          console.warn(`[MJ Image ${i + 1}/${totalScenes}] All MJ strategies failed — Claude rewrite attempt`);
          try {
            const safePrompt = await rewritePromptForMjSafety(prompt);
            console.log(`[MJ Image ${i + 1}/${totalScenes}] Claude safe prompt: ${safePrompt.slice(0, 200)}`);
            const mjUrls = await generateImageMidjourneyAll(safePrompt, mjSpeed, selectedSrefCode,
              (tid) => saveTaskId(i, tid, "mj").catch(e => console.warn("[saveTaskId]", e.message))
            );
            const persistedUrls = await persistAllMjVariantsToGcs(mjUrls, projectId, i);
            images[i] = persistedUrls[0];
            mjVariantsArr[i] = persistedUrls;
            console.log(`[MJ Image ${i + 1}/${totalScenes}] ✓ Done (Claude-rewritten) — ${persistedUrls.length} variants saved`);
            done = true;
          } catch (rewriteErr: any) {
            console.warn(`[MJ Image ${i + 1}/${totalScenes}] Claude-rewrite also failed: ${rewriteErr.message}`);
          }
        }

        if (!done) {
          // MJ fully failed — mark as error, user can manually regenerate
          console.error(`[MJ Image ${i + 1}/${totalScenes}] MJ fully failed — marking as error (no NB fallback)`);
          images[i] = `error:mj failed`;
        }
        return;
      }

      // Nano Banana: with Vision quality check
      const VISION_RETRIES = 1;
      let activeRefImages = [...validatedNbRefImages];
      let nbTaskSaved = false;
      const onNbTaskCreated = (tid: string) => {
        if (!nbTaskSaved) { nbTaskSaved = true; saveTaskId(i, tid, "nb").catch(e => console.warn("[saveTaskId]", e.message)); }
      };
      // Pre-filter prompt to replace known content-trigger words (religious figures, sacred texts, etc.)
      let activePrompt = preFilterPrompt(enforcePromptRules(prompt));
      if (activePrompt !== enforcePromptRules(prompt)) {
        console.log(`[Image ${i + 1}/${totalScenes}] Pre-filtered prompt (religious/sensitive content detected)`);
      }
      let contentFlagRewrite = false;
      for (let attempt = 0; attempt <= MAX_RETRIES + VISION_RETRIES; attempt++) {
        if (isCancelled()) return;
        try {
          const url = await generateImage(activePrompt, "9:16", activeRefImages, onNbTaskCreated);

          // Claude Vision quality check
          const review = await reviewImageQuality(url, activePrompt);
          const flags = [
            review.hasCaptionText ? "⚠️ caption text" : null,
            review.isGeneric ? "⚠️ generic scene" : null,
            review.feedback ? `— ${review.feedback}` : null,
          ].filter(Boolean).join(" ");
          console.log(`[Image ${i + 1}/${totalScenes}] Vision score: ${review.score}${flags ? " " + flags : ""}`);

          if (!review.pass && attempt < MAX_RETRIES + VISION_RETRIES) {
            const reason = review.hasCaptionText ? "caption text overlay" : review.isGeneric ? "generic/non-specific scene" : `low quality score ${review.score}/10`;
            console.warn(`[Image ${i + 1}/${totalScenes}] Rejected: ${reason}. Retrying (attempt ${attempt + 2})...`);
            await new Promise(r => setTimeout(r, 3000));
            continue;
          }

          images[i] = url;
          console.log(`[Image ${i + 1}/${totalScenes}] ✓ Done (score: ${review.score})${attempt > 0 ? ` after ${attempt + 1} attempts` : ""}`);
          return;
        } catch (err: any) {
          const isContentFlagged = err.message?.includes("CONTENT_FLAGGED") || err.message?.includes("E005") || err.message?.toLowerCase().includes("flagged as sensitive");
          if (isContentFlagged && !contentFlagRewrite) {
            console.warn(`[Image ${i + 1}/${totalScenes}] NB content flagged (E005) — asking Claude to rewrite prompt`);
            try {
              activePrompt = await rewritePromptForSafety(prompt, "nb");
              console.log(`[Image ${i + 1}/${totalScenes}] Claude-rewritten: ${activePrompt.slice(0, 150)}`);
              contentFlagRewrite = true;
              attempt--;
              continue;
            } catch (rewriteErr: any) {
              console.warn(`[Image ${i + 1}/${totalScenes}] Claude rewrite failed: ${rewriteErr.message}`);
            }
          }
          const isRefDownloadError = activeRefImages.length > 0 &&
            (err.message?.includes("failed to download") || err.message?.includes("get file base64"));
          if (isRefDownloadError) {
            console.warn(`[Image ${i + 1}/${totalScenes}] NB style reference unreachable in Nano Banana, retrying without reference...`);
            activeRefImages = [];
            attempt--;
            continue;
          }
          if (attempt < MAX_RETRIES) {
            console.warn(`[Image ${i + 1}/${totalScenes}] Attempt ${attempt + 1} failed, retrying: ${err.message}`);
            await new Promise(r => setTimeout(r, 5000));
          } else {
            console.error(`[Image ${i + 1}/${totalScenes}] Failed after ${attempt + 1} attempts:`, err.message);
            images[i] = `error:${err.message}`;
          }
        }
      }
    };

    const tasks = Array.from({ length: totalScenes }, (_, i) => async () => {
      await generateWithRetry(i);
      completedCount++;
      if (!isCancelled()) {
        const pct = Math.floor((completedCount / totalScenes) * 90) + 5;
        await storage.updateProductionStatus(projectId, {
          imagesGenerated: completedCount,
          progress: pct,
          currentStep: `Генерация изображений (${completedCount}/${totalScenes})...`,
        });
      }
    });

    // MJ: 3 concurrent, 5s delay; NB: 3 concurrent, 30s delay; GptImage2: 2 concurrent, 15s delay
    const concurrency = useMidjourney ? 3 : useGptImage2 ? 2 : 3;
    const delay = useMidjourney ? 5000 : useGptImage2 ? 15000 : 30000;
    await runConcurrent(tasks, concurrency, delay, () => isCancelled());

    // Build mjVariants object: { frameIndex: [url1, url2, url3, url4] }
    const mjVariantsObj: Record<string, string[]> = {};
    mjVariantsArr.forEach((variants, idx) => {
      if (variants && variants.length > 0) mjVariantsObj[String(idx)] = variants;
    });

    if (isCancelled()) {
      console.log(`[Images] Project ${projectId} was cancelled, saving partial results`);
      const partialImages = images.filter((url) => url && !url.startsWith("error:"));
      if (partialImages.length > 0) {
        const updateData: any = { images };
        if (Object.keys(mjVariantsObj).length > 0) updateData.mjVariants = mjVariantsObj;
        await storage.updateProject(projectId, updateData);
      }
      cancelledProjects.delete(projectId);
      return;
    }

    const successfulImages = images.filter((url) => !url.startsWith("error:") && url !== "");
    const failedCount = totalScenes - successfulImages.length;

    if (successfulImages.length === 0) {
      throw new Error("All image generation tasks failed");
    }

    const finalUpdateData: any = { images, status: "images_ready" };
    if (Object.keys(mjVariantsObj).length > 0) finalUpdateData.mjVariants = mjVariantsObj;

    await storage.updateProject(projectId, finalUpdateData);

    await storage.updateProductionStatus(projectId, {
      imagesDone: true,
      progress: 100,
      currentStep: failedCount > 0
        ? `Готово! ${successfulImages.length} из ${totalScenes} изображений (${failedCount} ошибок)`
        : `Все ${totalScenes} изображений готовы!`,
      status: "images_done",
    });
  } catch (error: any) {
    console.error("Image generation process error:", error);
    await storage.updateProductionStatus(projectId, {
      status: "failed",
      error: error.message || "Image generation failed",
      currentStep: "Ошибка при генерации изображений",
    });
    await storage.updateProject(projectId, { status: "error" });
  }
}

async function kenBurnsVideoFromImage(
  imageUrl: string,
  projectId: number,
  frameIndex: number
): Promise<string> {
  const fullUrl = imageUrl.startsWith("http") ? imageUrl : `${getServerBaseUrl()}${imageUrl}`;

  const tmpDir = os.tmpdir();
  const tmpInput = path.join(tmpDir, `kb_in_${projectId}_${frameIndex}_${Date.now()}.jpg`);
  const tmpOutput = path.join(tmpDir, `kb_out_${projectId}_${frameIndex}_${Date.now()}.mp4`);

  const imgResp = await fetch(fullUrl, { signal: AbortSignal.timeout(30000) });
  if (!imgResp.ok) throw new Error(`Failed to download image for Ken Burns: ${imgResp.status}`);
  fs.writeFileSync(tmpInput, Buffer.from(await imgResp.arrayBuffer()));

  await new Promise<void>((resolve, reject) => {
    ffmpeg()
      .input(tmpInput)
      .inputOptions(["-loop", "1"])
      .videoFilter(
        "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280," +
        "zoompan=z='min(zoom+0.0015,1.3)':d=120:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=720x1280"
      )
      .outputOptions(["-t", "4", "-r", "30", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-an"])
      .output(tmpOutput)
      .on("end", () => resolve())
      .on("error", (err: any) => reject(err))
      .run();
  });

  const filename = `proj_${projectId}_f${frameIndex + 1}_kb_${Date.now()}.mp4`;
  const videoUrl = await uploadProjectVideo(tmpOutput, filename);

  try { fs.unlinkSync(tmpInput); } catch {}
  try { fs.unlinkSync(tmpOutput); } catch {}

  return videoUrl;
}

async function generateVideosProcess(projectId: number) {
  try {
    cancelledProjects.delete(projectId);

    const project = await storage.getProject(projectId);
    if (!project || !project.images) return;

    const scenario = project.scenario as any;
    const allScenes = scenario.scenes || [];
    const imageUrls = project.images || [];
    const timings = project.timings as any;
    const frameCount = timings?.frameCount || allScenes.length;
    const timingFrames = timings?.frames || [];
    const hasFramePrompts = timings?.promptsGenerated && timingFrames.length > 0 && timingFrames[0]?.animation_prompt;

    const totalImages = imageUrls.length;
    const validPairs: { imageUrl: string; animationPrompt: string; index: number }[] = [];

    for (let i = 0; i < totalImages; i++) {
      const imgUrl = imageUrls[i];
      if (imgUrl && !imgUrl.startsWith("error:") && imgUrl !== "") {
        let animPrompt: string;
        if (hasFramePrompts && timingFrames[i]?.animation_prompt) {
          animPrompt = timingFrames[i].animation_prompt;
        } else if (allScenes[i]?.animation_prompt) {
          animPrompt = allScenes[i].animation_prompt;
        } else {
          animPrompt = "Slow cinematic push in, atmospheric particles floating, subtle film grain, noir aesthetic, smooth fluid motion, professional color grading";
        }
        validPairs.push({ imageUrl: imgUrl, animationPrompt: animPrompt, index: i });
      }
    }

    const totalVideos = validPairs.length;
    const videoDuration = 6;

    console.log(`[Videos] Generating ${totalVideos} videos (source: ${hasFramePrompts ? "frame prompts" : "scenario"}, ${totalImages} images)`);

    await storage.updateProductionStatus(projectId, {
      currentStep: `Анимация видео — Grok Imagine (0/${totalVideos})...`,
      progress: 5,
      estimatedTime: Math.ceil(totalVideos * 0.8),
    });

    // Load existing videos from DB — skip frames already done (partial run recovery)
    const existingProject = await storage.getProject(projectId);
    const existingVideos: string[] = (existingProject?.videos as string[]) || [];
    const videos: string[] = existingVideos.length === totalImages
      ? [...existingVideos]
      : new Array(totalImages).fill("");
    const existingTaskIds: string[] = (existingProject?.videoTaskIds as string[]) || [];
    const videoTaskIds: string[] = existingTaskIds.length === totalImages
      ? [...existingTaskIds]
      : new Array(totalImages).fill("");
    let completedCount = 0;

    const isCancelled = () => cancelledProjects.has(projectId);

    const MAX_RETRIES = 2;

    // Resolve any relative/proxy image URL to a direct publicly accessible HTTPS URL for Kie.ai.
    // Use the server's own public URL (the deployed app URL) — this is always accessible from Kie.ai.
    // Do NOT use GCS URLs directly (makePublic() may fail due to bucket-level ACL restrictions).
    const resolveImageUrlForKieAi = (imageUrl: string): string => {
      if (imageUrl.startsWith("https://") || imageUrl.startsWith("http://")) return imageUrl;
      const serverUrl = `${getServerBaseUrl()}${imageUrl}`;
      console.log(`[Video] Resolved proxy URL to server: ${serverUrl.slice(0, 100)}`);
      return serverUrl;
    };

    const generateVideoWithRetry = async (imageUrl: string, animationPrompt: string, index: number) => {
      // Skip if this frame already has a valid GCS video URL (partial run recovery)
      if (videos[index] && videos[index].startsWith("http") && !videos[index].startsWith("error:")) {
        console.log(`[Video ${index + 1}/${totalVideos}] Already generated, skipping`);
        return;
      }

      const resolvedUrl = resolveImageUrlForKieAi(imageUrl);
      const prompts = [
        animationPrompt,
        "Slow cinematic push in, atmospheric particles floating, subtle ambient light shift, smooth fluid motion",
      ];

      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        if (isCancelled()) return;
        const promptToUse = prompts[Math.min(attempt, prompts.length - 1)];
        try {
          // Save taskId to DB BEFORE polling — so if polling fails, we can recover later
          const taskId = await createVideoTask([resolvedUrl], promptToUse, videoDuration);
          videoTaskIds[index] = taskId;
          await storage.updateProject(projectId, { videoTaskIds: [...videoTaskIds] });

          const kieaiUrl = await pollVideoTask(taskId);
          // Persist to GCS immediately — Kie.ai URLs expire in ~24h
          const url = await persistVideoToGcs(kieaiUrl, projectId, index);
          videos[index] = url;
          videoTaskIds[index] = "";
          // Save video immediately to DB — prevents losing progress if server restarts
          await storage.updateProject(projectId, { videos: [...videos], videoTaskIds: [...videoTaskIds] });
          console.log(`[Video ${index + 1}/${totalVideos}] Done${attempt > 0 ? ` (retry ${attempt})` : ""} (Grok Imagine)`);
          return;
        } catch (err: any) {
          const isContentFlagged = err.message?.includes("CONTENT_FLAGGED") || err.message?.includes("E005") || err.message?.toLowerCase().includes("nsfw");

          if (isContentFlagged) {
            console.warn(`[Video ${index + 1}/${totalVideos}] Content flagged (${err.message.slice(0, 60)}) — falling back to Ken Burns zoom effect`);
            videoTaskIds[index] = "";
            await storage.updateProject(projectId, { videoTaskIds: [...videoTaskIds] });
            try {
              const kbUrl = await kenBurnsVideoFromImage(imageUrl, projectId, index);
              videos[index] = kbUrl;
              // Save Ken Burns fallback video immediately to DB
              await storage.updateProject(projectId, { videos: [...videos] });
              console.log(`[Video ${index + 1}/${totalVideos}] Ken Burns fallback success`);
              return;
            } catch (kbErr: any) {
              console.error(`[Video ${index + 1}/${totalVideos}] Ken Burns also failed:`, kbErr.message);
              videos[index] = `error:${err.message}`;
              return;
            }
          }

          if (attempt < MAX_RETRIES) {
            console.warn(`[Video ${index + 1}/${totalVideos}] Attempt ${attempt + 1} failed, retrying in 10s: ${err.message}`);
            await new Promise(r => setTimeout(r, 10000));
          } else {
            console.error(`[Video ${index + 1}/${totalVideos}] Failed after ${MAX_RETRIES + 1} attempts:`, err.message);
            videos[index] = `error:${err.message}`;
            // Keep taskId in DB — Kie.ai may finish the task later, recovery route can fetch result
          }
        }
      }
    };

    const tasks = validPairs.map(({ imageUrl, animationPrompt, index }) => async () => {
      await generateVideoWithRetry(imageUrl, animationPrompt, index);

      completedCount++;
      if (!isCancelled()) {
        const pct = Math.floor((completedCount / totalVideos) * 90) + 5;
        await storage.updateProductionStatus(projectId, {
          videosGenerated: completedCount,
          progress: pct,
          currentStep: `Анимация видео — Grok Imagine (${completedCount}/${totalVideos})...`,
        });
      }
    });

    await runConcurrent(tasks, 2, 30000, isCancelled);

    if (isCancelled()) {
      console.log(`[Videos] Project ${projectId} was cancelled, saving partial results`);
      const partialVideos = videos.filter((url) => url && !url.startsWith("error:"));
      if (partialVideos.length > 0) {
        await storage.updateProject(projectId, { videos });
      }
      cancelledProjects.delete(projectId);
      return;
    }

    const successfulVideos = videos.filter((url) => !url.startsWith("error:") && url !== "");
    const failedCount = totalVideos - successfulVideos.length;

    if (successfulVideos.length === 0) {
      throw new Error("All video generation tasks failed");
    }

    await storage.updateProject(projectId, {
      videos,
      status: "videos_ready",
    });

    await storage.updateProductionStatus(projectId, {
      videosDone: true,
      progress: 100,
      currentStep: failedCount > 0
        ? `Готово! ${successfulVideos.length} из ${totalVideos} видео (${failedCount} не удалось)`
        : `Все ${successfulVideos.length} видео готовы! (Seedance 1.5)`,
      status: "videos_done",
    });
  } catch (error: any) {
    console.error("Video generation process error:", error);
    await storage.updateProductionStatus(projectId, {
      status: "failed",
      error: error.message || "Video generation failed",
      currentStep: "Ошибка при анимации видео",
    });
    await storage.updateProject(projectId, { status: "error" });
  }
}

function buildAtempoFilter(slowFactor: number): string {
  const filters: string[] = [];
  let tempo = 1 / slowFactor;
  while (tempo < 0.5 - 0.001) {
    filters.push("atempo=0.5");
    tempo /= 0.5;
  }
  if (tempo < 0.999) {
    filters.push(`atempo=${tempo.toFixed(4)}`);
  }
  return filters.length > 0 ? filters.join(",") : "atempo=1.0";
}

async function assembleVideoProcess(
  projectId: number,
  audioPath: string,
  assemblyPlan?: Array<{ frameIndex: number; startOffset: number }>
) {
  const tempDir = `/tmp/assembly_${projectId}_${Date.now()}`;
  try {
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const project = await storage.getProject(projectId);
    if (!project || !project.videos || !project.timings) return;

    const timings = project.timings as any;
    const videoUrls = project.videos || [];
    const frames = timings.frames || [];

    console.log(`[Assembly] Project ${projectId}: ${frames.length} timing frames, ${videoUrls.length} videos`);

    const validPairs: { videoUrl: string; duration: number; index: number; frameNumber: number; looped?: boolean }[] = [];
    const skippedFrames: number[] = [];
    let lastValidVideoUrl = "";

    for (let i = 0; i < frames.length; i++) {
      const videoUrl = videoUrls[i];
      const isValid = videoUrl && !videoUrl.startsWith("error:") && videoUrl !== "";
      if (isValid) {
        lastValidVideoUrl = videoUrl;
        validPairs.push({
          videoUrl,
          duration: frames[i].duration,
          index: i,
          frameNumber: frames[i].frameNumber,
        });
      } else if (lastValidVideoUrl) {
        // Loop previous frame's video — never leave a gap in the timeline
        console.warn(`[Assembly] Frame ${frames[i].frameNumber} missing — looping previous frame's video`);
        validPairs.push({
          videoUrl: lastValidVideoUrl,
          duration: frames[i].duration,
          index: i,
          frameNumber: frames[i].frameNumber,
          looped: true,
        });
      } else {
        skippedFrames.push(frames[i].frameNumber);
        console.warn(`[Assembly] Frame ${frames[i].frameNumber} — no video and no previous to loop, skipping`);
      }
    }

    if (skippedFrames.length > 0) {
      console.warn(`[Assembly] ${skippedFrames.length} frames had no video at all: [${skippedFrames.join(", ")}]`);
    }

    if (validPairs.length === 0) {
      throw new Error("No valid video files to assemble");
    }

    console.log(`[Assembly] Assembling ${validPairs.length} out of ${frames.length} frames`);

    // Progress phases:
    //  5-25%  → downloading videos
    // 25-72%  → trimming each clip
    // 72-82%  → concatenating
    // 82-98%  → final FFmpeg audio overlay (tracked by FFmpeg timemark)

    const FADE_DURATION = 0.3;
    const SOURCE_VIDEO_DURATION = 6.0;
    const ANTICIPATORY = 0.0;
    const MIN_SEGMENT = 1.0;
    const MERGE_THRESHOLD = 0.8;
    const OUTPUT_FPS = 30;

    // Get the actual audio file duration via ffprobe — more accurate than Whisper totalDuration
    const audioDuration: number = await new Promise((resolve) => {
      (ffmpeg as any).ffprobe(audioPath, (err: any, meta: any) => {
        const fallback = (timings.totalDuration || frames[frames.length - 1].end) + 1.5;
        if (err || !meta?.format?.duration) {
          console.warn(`[Assembly] ffprobe failed (${err?.message}), using Whisper totalDuration + 1.5s`);
          resolve(fallback);
        } else {
          resolve(meta.format.duration as number);
        }
      });
    });
    console.log(`[Assembly] Audio duration: ${audioDuration.toFixed(2)}s (ffprobe)`);

    // Video covers beyond audio so the last word isn't clipped
    const totalDuration = audioDuration + 1.5;

    // Download all videos in parallel first (deduplicate looped URLs)
    const uniqueUrlsToDownload = new Map<string, string>(); // url → downloadPath
    for (const pair of validPairs) {
      const fullVideoUrl = pair.videoUrl.startsWith("http")
        ? pair.videoUrl
        : `${getServerBaseUrl()}${pair.videoUrl}`;
      if (!uniqueUrlsToDownload.has(fullVideoUrl)) {
        uniqueUrlsToDownload.set(fullVideoUrl, path.join(tempDir, `source_${pair.index}.mp4`));
      }
    }
    console.log(`[Assembly] Downloading ${uniqueUrlsToDownload.size} unique videos in parallel...`);
    await storage.updateProductionStatus(projectId, {
      progress: 5,
      currentStep: `Скачивание видео (0/${uniqueUrlsToDownload.size})...`,
    });
    let downloadedCount = 0;
    await Promise.all(Array.from(uniqueUrlsToDownload.entries()).map(async ([fullVideoUrl, downloadPath]) => {
      console.log(`[Assembly] Downloading: ${fullVideoUrl.slice(0, 80)}`);
      const response = await fetch(fullVideoUrl);
      if (!response.ok) throw new Error(`Failed to download video (HTTP ${response.status})`);
      const buffer = Buffer.from(await response.arrayBuffer());
      fs.writeFileSync(downloadPath, buffer);
      downloadedCount++;
      const dlPct = 5 + Math.floor((downloadedCount / uniqueUrlsToDownload.size) * 20);
      await storage.updateProductionStatus(projectId, {
        progress: dlPct,
        currentStep: `Скачивание видео (${downloadedCount}/${uniqueUrlsToDownload.size})...`,
      });
    }));
    // For looped frames, copy the source file to the expected path
    for (const pair of validPairs) {
      const expectedPath = path.join(tempDir, `source_${pair.index}.mp4`);
      if (!fs.existsSync(expectedPath)) {
        const fullVideoUrl = pair.videoUrl.startsWith("http")
          ? pair.videoUrl
          : `${getServerBaseUrl()}${pair.videoUrl}`;
        // Find the downloaded file for this URL
        const sourcePath = Array.from(uniqueUrlsToDownload.entries())
          .find(([url]) => url === fullVideoUrl)?.[1];
        if (sourcePath && fs.existsSync(sourcePath)) {
          fs.copyFileSync(sourcePath, expectedPath);
        }
      }
    }
    console.log(`[Assembly] All videos downloaded`);

    // Pre-processing: calculate per-clip segment durations
    //
    // ANTICIPATORY CUT: each image appears ANTICIPATORY seconds BEFORE its audio line.
    // Correct formula:
    //   segStart[k] = max(0, frame[k].start - ANTICIPATORY)
    //   segEnd[k]   = nextFrame[k+1].start - ANTICIPATORY   (non-last)
    //   segEnd[last]= totalDuration
    //
    // This makes frame k appear in the video at video-time frame[k].start - ANTICIPATORY,
    // which is exactly ANTICIPATORY seconds before that frame's audio line. No cumulative drift.
    //
    // MERGE rule: if a segment is very short we absorb it into the PREVIOUS segment
    // (extend the previous clip to cover its timeline). We NEVER absorb the LAST frame
    // so that the last image is always visible.
    type ProcessedPair = typeof validPairs[0] & { segStart: number; segEnd: number; segDur: number };
    const processingPairs: ProcessedPair[] = [];
    {
      let j = 0;
      while (j < validPairs.length) {
        const pair = validPairs[j];
        const frame = frames[pair.index];
        const nextPair = j + 1 < validPairs.length ? validPairs[j + 1] : null;
        const nextFrame = nextPair ? frames[nextPair.index] : null;
        const isLastPair = !nextPair;
        const nextIsLastPair = nextPair && (j + 2 >= validPairs.length);

        const segStart = Math.max(0, frame.start - ANTICIPATORY);
        // KEY FIX: segEnd uses nextFrame.start - ANTICIPATORY (not nextFrame.start)
        // This prevents cumulative timing drift across many frames.
        const segEnd = nextFrame
          ? Math.max(segStart + MIN_SEGMENT, nextFrame.start - ANTICIPATORY)
          : Math.max(frame.end, totalDuration);
        const rawDur = segEnd - segStart;

        // Only merge if NEITHER the current nor the next frame is the last one.
        // Merging the last frame would silently drop its video from the assembly.
        const canMerge = rawDur < MERGE_THRESHOLD && nextPair && !isLastPair && !nextIsLastPair;
        if (canMerge) {
          // Merge: use this frame's video but extend its clip to also cover the next frame's slot
          const nextNextPair = j + 2 < validPairs.length ? validPairs[j + 2] : null;
          const nextNextFrame = nextNextPair ? frames[nextNextPair.index] : null;
          const mergedEnd = nextNextFrame
            ? Math.max(segStart + MIN_SEGMENT, nextNextFrame.start - ANTICIPATORY)
            : Math.max(frames[nextPair.index].end, totalDuration);
          const mergedDur = Math.max(MIN_SEGMENT, mergedEnd - segStart);
          console.log(`[Assembly] Merging frame ${pair.frameNumber} (${rawDur.toFixed(1)}s < ${MERGE_THRESHOLD}s) with frame ${nextPair.frameNumber} → ${mergedDur.toFixed(1)}s`);
          processingPairs.push({ ...pair, segStart, segEnd: mergedEnd, segDur: mergedDur });
          j += 2;
        } else {
          processingPairs.push({ ...pair, segStart, segEnd, segDur: Math.max(MIN_SEGMENT, rawDur) });
          j++;
        }
      }
    }
    console.log(`[Assembly] ${processingPairs.length} segments after merge (was ${validPairs.length})`);

    // Frame-accurate duration snapping: snap each segment to exact frame boundaries
    // using error distribution (Bresenham-style) to prevent cumulative timing drift.
    // At 30fps each frame = 33.3ms; without this fix, ~17ms error per clip accumulates
    // to 300-600ms drift over 19 clips.
    {
      let accumulatedError = 0;
      for (const pair of processingPairs) {
        const idealFrames = pair.segDur * OUTPUT_FPS + accumulatedError;
        const roundedFrames = Math.round(idealFrames);
        accumulatedError = idealFrames - roundedFrames;
        const oldDur = pair.segDur;
        pair.segDur = roundedFrames / OUTPUT_FPS;
        (pair as any).exactFrames = roundedFrames;
        if (Math.abs(oldDur - pair.segDur) > 0.001) {
          console.log(`[Assembly] Frame ${pair.index + 1}: ${oldDur.toFixed(3)}s → ${roundedFrames}fr = ${pair.segDur.toFixed(3)}s (drift=${(accumulatedError * 1000 / OUTPUT_FPS).toFixed(1)}ms)`);
        }
      }
      const totalClipDur = processingPairs.reduce((s, p) => s + p.segDur, 0);
      console.log(`[Assembly] Total clip duration after frame-snap: ${totalClipDur.toFixed(3)}s (target: ${totalDuration.toFixed(3)}s, diff: ${((totalClipDur - totalDuration) * 1000).toFixed(1)}ms)`);
    }

    // Helper: run FFmpeg with a hard timeout
    const runFfmpegWithTimeout = (cmd: any, timeoutMs: number): Promise<void> => {
      return new Promise<void>((resolve, reject) => {
        let done = false;
        const timer = setTimeout(() => {
          if (!done) {
            done = true;
            try { cmd.kill("SIGKILL"); } catch {}
            reject(new Error(`FFmpeg timeout after ${timeoutMs / 1000}s`));
          }
        }, timeoutMs);
        cmd
          .on("end", () => { if (!done) { done = true; clearTimeout(timer); resolve(); } })
          .on("error", (err: any) => { if (!done) { done = true; clearTimeout(timer); reject(err); } })
          .run();
      });
    };

    // Probe actual video duration and whether it has an audio track (Grok clips are ~6s but may vary)
    const probeVideoInfo = (filePath: string): Promise<{ duration: number; hasAudio: boolean }> =>
      new Promise((resolve) => {
        (ffmpeg as any).ffprobe(filePath, (err: any, meta: any) => {
          if (err || !meta) {
            resolve({ duration: SOURCE_VIDEO_DURATION, hasAudio: false });
          } else {
            resolve({
              duration: meta.format?.duration || SOURCE_VIDEO_DURATION,
              hasAudio: Array.isArray(meta.streams) && meta.streams.some((s: any) => s.codec_type === "audio"),
            });
          }
        });
      });

    // Process single trim task — always re-encode for frame-accurate cuts (no fades, ultrafast)
    const processTrimTask = async (pair: ProcessedPair): Promise<void> => {
      const { segStart, segEnd, segDur: segmentDuration } = pair;
      const exactFrames = (pair as any).exactFrames as number;
      const exactDur = exactFrames / OUTPUT_FPS;

      const downloadPath = path.join(tempDir, `source_${pair.index}.mp4`);
      const trimmedPath = path.join(tempDir, `trimmed_${pair.index}.mp4`);

      const { duration: actualClipDuration, hasAudio } = await probeVideoInfo(downloadPath);
      const needsSlowMo = exactDur > actualClipDuration;
      const slowFactor = needsSlowMo ? exactDur / actualClipDuration : 1.0;
      console.log(`[Assembly] Frame ${pair.index + 1}: ${segStart.toFixed(2)}s→${segEnd.toFixed(2)}s = ${exactDur.toFixed(3)}s (${exactFrames}fr) clip=${actualClipDuration.toFixed(2)}s${needsSlowMo ? ` [slow x${slowFactor.toFixed(2)}]` : ""}${hasAudio ? " [audio✓]" : " [silent]"}${pair.looped ? " [looped]" : ""}`);

      const planEntry = assemblyPlan?.find(p => p.frameIndex === pair.index);
      const startOffset = (!needsSlowMo && planEntry && planEntry.startOffset > 0)
        ? Math.min(planEntry.startOffset, actualClipDuration - exactDur - 0.1)
        : 0;
      if (startOffset > 0) {
        console.log(`[Assembly] Frame ${pair.index + 1}: startOffset=${startOffset.toFixed(2)}s (Claude plan)`);
      }

      // Build video filter: slow-motion stretch OR simple pts reset
      // Always use (PTS-STARTPTS) to handle source files where PTS doesn't start at 0
      const vFilter = needsSlowMo
        ? `[0:v]setpts=${slowFactor.toFixed(6)}*(PTS-STARTPTS)[outv]`
        : `[0:v]setpts=PTS-STARTPTS[outv]`;

      const cmd = ffmpeg(downloadPath);
      if (startOffset > 0) cmd.inputOptions(["-ss", startOffset.toFixed(2)]);

      // Always strip audio from source clips — voiceover + ambient are added in the final mix step
      // (Grok clips may contain generated audio; we discard it and inject silence for uniform concat)
      cmd
        .input("anullsrc=r=44100:cl=stereo")
        .inputOptions(["-f", "lavfi", "-t", exactDur.toFixed(6)])
        .complexFilter([vFilter, `[1:a]aresample=44100[outa]`])
        .outputOptions([
          "-map", "[outv]", "-map", "[outa]",
          "-c:v", "libx264", "-c:a", "aac",
          "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-r", String(OUTPUT_FPS),
          "-frames:v", String(exactFrames),
        ]);
      cmd.output(trimmedPath);

      try {
        await runFfmpegWithTimeout(cmd, needsSlowMo ? 600000 : 300000);
      } catch (err: any) {
        console.warn(`[Assembly] Frame ${pair.index + 1}: encode failed (${err.message?.slice(0, 80)})`);
        throw err;
      }
    };

    // Run trims in parallel batches of 3 (balance speed vs CPU on shared hosting)
    const TRIM_CONCURRENCY = 3;
    let trimDone = 0;
    for (let batchStart = 0; batchStart < processingPairs.length; batchStart += TRIM_CONCURRENCY) {
      const batch = processingPairs.slice(batchStart, batchStart + TRIM_CONCURRENCY);
      await Promise.all(batch.map(pair => processTrimTask(pair)));
      trimDone += batch.length;
      const trimPct = 25 + Math.floor((trimDone / processingPairs.length) * 47);
      await storage.updateProductionStatus(projectId, {
        progress: trimPct,
        currentStep: `Обрезка и переходы ${trimDone}/${processingPairs.length}...`,
      });
    }

    const fileListContent = processingPairs
      .map(({ index }) => `file '${path.join(tempDir, `trimmed_${index}.mp4`)}'`)
      .join("\n");
    const fileListPath = path.join(tempDir, "filelist.txt");
    fs.writeFileSync(fileListPath, fileListContent);

    const combinedPath = path.join(tempDir, "combined.mp4");
    // Stream copy concat — all trimmed clips are identical format (libx264/aac/30fps/yuv420p)
    // so re-encode is unnecessary here. Saves 20-40s on a 60s video.
    await storage.updateProductionStatus(projectId, {
      progress: 72,
      currentStep: `Склейка ${processingPairs.length} клипов...`,
    });
    await runFfmpegWithTimeout(
      ffmpeg()
        .input(fileListPath)
        .inputOptions(["-f", "concat", "-safe", "0"])
        .outputOptions(["-c", "copy", "-movflags", "+faststart"])
        .output(combinedPath),
      5 * 60 * 1000 // 5 minute timeout for concat
    );
    await storage.updateProductionStatus(projectId, { progress: 82, currentStep: "Склейка всех видео готова..." });

    const outputDir = `/tmp/outputs/project_${projectId}`;
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }
    const finalPath = path.join(outputDir, "final_video.mp4");

    const globalFadeIn = 0.7;
    const globalFadeOut = Math.max(0, audioDuration);
    const videoPostFilter = `fade=in:st=0:d=${globalFadeIn},fade=out:st=${globalFadeOut.toFixed(2)}:d=0.7,vignette=angle=PI/5`;

    await storage.updateProductionStatus(projectId, { progress: 83, currentStep: "Наложение аудио и финальная обработка..." });

    const parseFfmpegTimemark = (timemark: string): number => {
      const parts = timemark.split(":");
      if (parts.length !== 3) return 0;
      return parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
    };

    const makeFfmpegProgressHandler = () => {
      let lastUpdate = Date.now();
      return (prog: any) => {
        const now = Date.now();
        if (now - lastUpdate < 2000 || !prog.timemark) return;
        lastUpdate = now;
        const processed = parseFfmpegTimemark(prog.timemark);
        const ratio = totalDuration > 0 ? Math.min(processed / totalDuration, 0.99) : 0;
        const pct = Math.floor(86 + ratio * 12);
        storage.updateProductionStatus(projectId, {
          progress: pct,
          currentStep: `Финальная обработка... ${Math.floor(ratio * 100)}%`,
        }).catch(() => {});
      };
    };

    try {
      await runFfmpegWithTimeout(
        ffmpeg()
          .input(combinedPath)
          .input(audioPath)
          .outputOptions([
            "-filter_complex", `[0:v]${videoPostFilter}[outv];[0:a]volume=0.5[amb];[1:a]volume=1.0[vo];[amb][vo]amix=inputs=2:duration=first:dropout_transition=1[outa]`,
            "-map", "[outv]",
            "-map", "[outa]",
            "-c:v", "libx264",
            "-preset", "ultrafast",
            "-crf", "23",
            "-c:a", "aac",
            "-b:a", "192k",
            "-t", (audioDuration + 0.5).toFixed(3),
            "-movflags", "+faststart",
          ])
          .output(finalPath)
          .on("progress", makeFfmpegProgressHandler()),
        10 * 60 * 1000 // 10 minute timeout for final mix
      );
      console.log(`[Assembly] Audio mixed: ambient + voiceover, duration capped at ${audioDuration.toFixed(2)}s`);
    } catch {
      console.warn(`[Assembly] Ambient audio mix failed (clips may have no audio), falling back to voiceover only`);
      await runFfmpegWithTimeout(
        ffmpeg()
          .input(combinedPath)
          .input(audioPath)
          .outputOptions([
            "-vf", videoPostFilter,
            "-c:v", "libx264",
            "-preset", "ultrafast",
            "-crf", "23",
            "-c:a", "aac",
            "-b:a", "192k",
            "-t", (audioDuration + 0.5).toFixed(3),
            "-map", "0:v:0",
            "-map", "1:a:0",
            "-movflags", "+faststart",
          ])
          .output(finalPath)
          .on("progress", makeFfmpegProgressHandler()),
        10 * 60 * 1000 // 10 minute timeout for fallback mix
      );
    }
    await storage.updateProductionStatus(projectId, { progress: 96, currentStep: "Аудио наложено, сохранение..." });

    const stats = fs.statSync(finalPath);
    const fileSizeMB = parseFloat((stats.size / (1024 * 1024)).toFixed(1));

    await storage.updateProductionStatus(projectId, { progress: 97, currentStep: "Сохранение видео в хранилище..." });
    let storedPath = finalPath;
    try {
      const storageKey = `videos/project_${projectId}/final_video.mp4`;
      storedPath = await uploadVideoToStorage(finalPath, storageKey);
      console.log(`[Assembly] Uploaded to storage: ${storedPath}`);
    } catch (uploadErr: any) {
      console.warn(`[Assembly] Storage upload failed, using local path: ${uploadErr.message}`);
    }

    await storage.updateProject(projectId, {
      finalVideo: storedPath,
      status: "completed",
    });

    await storage.updateProductionStatus(projectId, {
      progress: 100,
      currentStep: `Финальный ролик готов! (${fileSizeMB} MB)`,
      status: "completed",
    });

    try {
      fs.rmSync(tempDir, { recursive: true });
    } catch {}

    console.log(`[Assembly] Project ${projectId} complete: ${storedPath} (${fileSizeMB} MB)`);
  } catch (error: any) {
    console.error("Assembly process error:", error);
    await storage.updateProductionStatus(projectId, {
      status: "failed",
      error: error.message || "Assembly failed",
      currentStep: "Ошибка при склейке видео",
    });
    await storage.updateProject(projectId, { status: "error" });

    try {
      fs.rmSync(tempDir, { recursive: true });
    } catch {}
  }
}

// Convert CSS/hex color to ASS &HAABBGGRR format
function toAssColor(color: string, defaultAlpha = "00"): string {
  let alpha = defaultAlpha;
  let hex = color.trim().replace("#", "").toUpperCase();

  // Handle "color@opacity" like "black@0.8"
  if (hex.includes("@")) {
    const [c, a] = hex.split("@");
    hex = c.replace("#", "");
    const opacity = parseFloat(a);
    alpha = Math.round((1 - opacity) * 255).toString(16).padStart(2, "0").toUpperCase();
  }

  // Named colors → hex
  const named: Record<string, string> = {
    WHITE: "FFFFFF", BLACK: "000000", YELLOW: "FFFF00",
    RED: "FF0000", CYAN: "00FFFF", ORANGE: "FF6600",
  };
  if (named[hex]) hex = named[hex];

  // 3-digit shorthand
  if (hex.length === 3) hex = hex[0]+hex[0]+hex[1]+hex[1]+hex[2]+hex[2];
  if (hex.length !== 6) hex = "FFFFFF";

  const r = hex.slice(0, 2);
  const g = hex.slice(2, 4);
  const b = hex.slice(4, 6);
  return `&H${alpha}${b}${g}${r}`;
}

// ASS time format: H:MM:SS.cs
function toAssTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const cs = Math.round((seconds % 1) * 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

// Build ASS subtitle file content with correct PlayRes for 9:16 video
function buildAssContent(
  events: Array<{ start: number; end: number; text: string }>,
  style: { fontsize: number; fontcolor: string; outlineColor: string; outline: number; shadow: number; boxEnabled: boolean; boxcolor: string; bold: boolean; italic: boolean }
): string {
  const primary = toAssColor(style.fontcolor);
  const outline = toAssColor(style.outlineColor);
  const back = style.boxEnabled ? toAssColor(style.boxcolor) : "&H80000000";
  const borderStyle = style.boxEnabled ? 3 : 1;
  const boldFlag = style.bold ? -1 : 0;
  const italicFlag = style.italic ? -1 : 0;

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: 720
PlayResY: 1280
WrapStyle: 1
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,${style.fontsize},${primary},&H000000FF,${outline},${back},${boldFlag},${italicFlag},0,0,100,100,0,0,${borderStyle},${style.outline},${style.shadow},8,10,10,150,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;

  const dialogues = events.map(ev =>
    `Dialogue: 0,${toAssTime(ev.start)},${toAssTime(ev.end)},Default,,0,0,0,,${ev.text}`
  );

  return header + "\n" + dialogues.join("\n") + "\n";
}

const SUBTITLE_STYLES_PROCESS: Record<string, { name: string; fontsize: number; fontcolor: string; outlineColor: string; outline: number; shadow: number; boxEnabled: boolean; boxcolor: string; bold: boolean; italic: boolean }> = {
  classic:          { name: "Классический белый",   fontsize: 26, fontcolor: "#FFFFFF", outlineColor: "#000000", outline: 3, shadow: 2, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
  bold_yellow:      { name: "Жёлтый жирный",        fontsize: 30, fontcolor: "#FFFF00", outlineColor: "#000000", outline: 4, shadow: 3, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
  tiktok_bold:      { name: "ТикТок белый",          fontsize: 28, fontcolor: "#FFFFFF", outlineColor: "#000000", outline: 5, shadow: 0, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
  tiktok_yellow:    { name: "ТикТок жёлтый",         fontsize: 30, fontcolor: "#FFE500", outlineColor: "#1A1400", outline: 5, shadow: 0, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
  tiktok_big:       { name: "Крупный ударный",       fontsize: 38, fontcolor: "#FFFF00", outlineColor: "#000000", outline: 6, shadow: 3, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
  box_black:        { name: "Чёрная подложка",       fontsize: 24, fontcolor: "#FFFFFF", outlineColor: "#000000", outline: 0, shadow: 0, boxEnabled: true,  boxcolor: "#000000@0.75",bold: true,  italic: false },
  box_red:          { name: "Красная подложка",      fontsize: 24, fontcolor: "#FFFFFF", outlineColor: "#000000", outline: 0, shadow: 0, boxEnabled: true,  boxcolor: "#CC0000@0.85",bold: true,  italic: false },
  neon_cyan:        { name: "Неон голубой",           fontsize: 28, fontcolor: "#00FFFF", outlineColor: "#003333", outline: 2, shadow: 2, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
  cinema:           { name: "Кино-стиль",             fontsize: 23, fontcolor: "#FFFFFF", outlineColor: "#000000", outline: 1, shadow: 1, boxEnabled: true,  boxcolor: "#000000@0.65",bold: false, italic: false },
  gradient_purple:  { name: "Фиолетовый акцент",     fontsize: 28, fontcolor: "#E0B0FF", outlineColor: "#2D0050", outline: 3, shadow: 2, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
  outline_thick:    { name: "Толстая обводка",        fontsize: 32, fontcolor: "#FFFFFF", outlineColor: "#000000", outline: 7, shadow: 0, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
  fire_orange:      { name: "Огненный оранжевый",    fontsize: 29, fontcolor: "#FF6600", outlineColor: "#1A0A00", outline: 4, shadow: 2, boxEnabled: false, boxcolor: "",            bold: true,  italic: false },
};

async function addSubtitlesProcess(projectId: number, videoPath: string, styleId: string) {
  const tempDir = `/tmp/subtitles_${projectId}_${Date.now()}`;
  try {
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

    const project = await storage.getProject(projectId);
    if (!project || !project.timings) return;

    const timings = project.timings as any;
    const frames = timings.frames || [];

    const style = SUBTITLE_STYLES_PROCESS[styleId] || SUBTITLE_STYLES_PROCESS.classic;
    const isCancelled = () => cancelledProjects.has(projectId);

    if (isCancelled()) {
      console.log(`[Subtitles] Project ${projectId} cancelled before starting`);
      cancelledProjects.delete(projectId);
      return;
    }

    await storage.updateProductionStatus(projectId, {
      status: "subtitles_adding",
      progress: 10,
      currentStep: "Создание субтитров...",
    });

    const subtitleEvents: Array<{ start: number; end: number; text: string }> = [];
    const whisperWords: Array<{ word: string; start: number; end: number }> = (timings.words || []);

    if (whisperWords.length > 0) {
      // Real karaoke mode: accumulate words within each frame using actual Whisper timestamps
      for (const frame of frames) {
        const frameWords = whisperWords.filter(w =>
          w.start >= (frame.start - 0.15) && w.start < frame.end
        );
        if (frameWords.length === 0) continue;

        const accumulated: string[] = [];
        for (let i = 0; i < frameWords.length; i++) {
          const w = frameWords[i];
          const clean = (w.word || "").replace(/[^\wа-яёА-ЯЁ\-]/gu, "").trim();
          if (!clean) continue;
          accumulated.push(clean);
          const nextStart = i + 1 < frameWords.length ? frameWords[i + 1].start : frame.end;
          subtitleEvents.push({
            start: Math.max(0, w.start),
            end: Math.min(nextStart + 0.04, frame.end),
            text: accumulated.join(" "),
          });
        }
      }
      console.log(`[Subtitles] Karaoke mode: ${subtitleEvents.length} events from ${whisperWords.length} Whisper words`);
    } else {
      // Fallback: estimate per-word timing by dividing each frame duration evenly
      const WORDS_PER_GROUP = 3;
      for (const frame of frames) {
        const text = (frame.text || "").replace(/\n/g, " ").trim();
        const frameWordList = text.split(/\s+/).filter((w: string) => w.length > 0);
        if (frameWordList.length === 0) continue;
        const frameDuration = (frame.end || 0) - (frame.start || 0);
        if (frameDuration <= 0) continue;
        const timePerWord = frameDuration / frameWordList.length;
        for (let i = 0; i < frameWordList.length; i += WORDS_PER_GROUP) {
          const groupWords = frameWordList.slice(i, i + WORDS_PER_GROUP);
          const groupStart = frame.start + i * timePerWord;
          const groupEnd = Math.min(frame.start + (i + WORDS_PER_GROUP) * timePerWord, frame.end);
          subtitleEvents.push({
            start: Math.max(0, groupStart),
            end: Math.max(0, groupEnd + 0.05),
            text: groupWords.join(" "),
          });
        }
      }
      console.log(`[Subtitles] Estimated mode: ${subtitleEvents.length} events (no Whisper word data)`);
    }

    const assContent = buildAssContent(subtitleEvents, style);
    const assPath = path.join(tempDir, "subtitles.ass");
    fs.writeFileSync(assPath, assContent, "utf-8");

    if (isCancelled()) {
      console.log(`[Subtitles] Project ${projectId} cancelled before FFmpeg`);
      cancelledProjects.delete(projectId);
      await storage.updateProject(projectId, { status: "completed" });
      await storage.updateProductionStatus(projectId, { status: "cancelled", progress: 0, currentStep: "Генерация отменена", error: null });
      try { fs.rmSync(tempDir, { recursive: true }); } catch {}
      return;
    }

    await storage.updateProductionStatus(projectId, {
      progress: 30,
      currentStep: "Наложение субтитров на видео...",
    });

    const outputDir = `/tmp/outputs/project_${projectId}`;
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
    const subtitledPath = path.join(outputDir, "subtitled_video.mp4");

    // Escape path for FFmpeg filter: backslashes and colons must be escaped
    const escapedAssPath = assPath.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");

    await new Promise<void>((resolve, reject) => {
      ffmpeg(videoPath)
        .videoFilters(`ass='${escapedAssPath}'`)
        .outputOptions(["-c:v", "libx264", "-c:a", "copy", "-preset", "fast", "-pix_fmt", "yuv420p"])
        .output(subtitledPath)
        .on("end", () => resolve())
        .on("error", (err: any) => reject(err))
        .run();
    });

    const stats = fs.statSync(subtitledPath);
    const fileSizeMB = parseFloat((stats.size / (1024 * 1024)).toFixed(1));

    let storedSubtitledPath = subtitledPath;
    try {
      const storageKey = `videos/project_${projectId}/subtitled_video.mp4`;
      storedSubtitledPath = await uploadVideoToStorage(subtitledPath, storageKey);
      console.log(`[Subtitles] Uploaded to storage: ${storedSubtitledPath}`);
    } catch (uploadErr: any) {
      console.warn(`[Subtitles] Storage upload failed, using local path: ${uploadErr.message}`);
    }

    await storage.updateProject(projectId, {
      subtitledVideo: storedSubtitledPath,
      status: "subtitles_ready",
    });

    await storage.updateProductionStatus(projectId, {
      progress: 100,
      currentStep: `Субтитры добавлены! (${fileSizeMB} MB)`,
      status: "subtitles_done",
    });

    try { fs.rmSync(tempDir, { recursive: true }); } catch {}
    console.log(`[Subtitles] Project ${projectId} complete: ${storedSubtitledPath} (${fileSizeMB} MB)`);
  } catch (error: any) {
    console.error("Subtitles process error:", error);
    await storage.updateProductionStatus(projectId, {
      status: "failed",
      error: error.message || "Subtitle processing failed",
      currentStep: "Ошибка при добавлении субтитров",
    });
    await storage.updateProject(projectId, { status: "error" });
    try { fs.rmSync(tempDir, { recursive: true }); } catch {}
  }
}

function ffmpegColor(color: string): string {
  if (color.startsWith("#")) {
    const hex = color.replace("#", "").replace(/@.*$/, "");
    const alpha = color.includes("@") ? Math.round(parseFloat(color.split("@")[1]) * 255) : 255;
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    return `&H${alpha.toString(16).padStart(2, "0").toUpperCase()}${b.toString(16).padStart(2, "0").toUpperCase()}${g.toString(16).padStart(2, "0").toUpperCase()}${r.toString(16).padStart(2, "0").toUpperCase()}`;
  }
  const colorMap: Record<string, string> = {
    "white": "&H00FFFFFF",
    "black": "&H00000000",
    "yellow": "&H0000FFFF",
    "black@0.5": "&H80000000",
    "black@0.7": "&HB3000000",
    "black@0.8": "&HCC000000",
  };
  if (colorMap[color]) return colorMap[color];
  return "&H00FFFFFF";
}

// ═══════════════════════════════════════════════════════════════
// SOUP ASYNC PROCESSES
// ═══════════════════════════════════════════════════════════════

async function soupGenerateImagesProcess(projectId: number) {
  try {
    const project = await storage.getSoupProject(projectId);
    if (!project) return;
    const options: any[] = (project.options as any[]) || [];
    const total = options.length;
    // Each option = 2 images (before + after). Total image count = total * 2.
    let done = 0;
    const totalImages = total * 2;

    const imageGenerator = project.imageGenerator || "nano_banana";

    // Generate BOTH images for one option sequentially (prompt_1 then prompt_2)
    const generateOne = async (option: any) => {
      try {
        const prompt1 = option.image_prompt_1 || option.image_prompt || "";
        const prompt2 = option.image_prompt_2 || option.image_prompt || "";

        let url1: string, url2: string;

        // Helper: persist a Kie.ai URL to GCS so it doesn't expire after 24h
        const persistImg = async (kieaiUrl: string, tag: string): Promise<string> => {
          try {
            const resp = await fetch(kieaiUrl, { signal: AbortSignal.timeout(60000) });
            if (!resp.ok) return kieaiUrl;
            const buf = Buffer.from(await resp.arrayBuffer());
            const fname = `soup_${projectId}_${option.id}_${tag}_${Date.now()}.jpg`;
            const tmp = `/tmp/${fname}`;
            fs.writeFileSync(tmp, buf);
            const gcsUrl = await uploadProjectImage(tmp, fname, "image/jpeg");
            try { fs.unlinkSync(tmp); } catch {}
            return gcsUrl;
          } catch {
            return kieaiUrl; // fallback: keep original URL
          }
        };

        if (imageGenerator === "midjourney") {
          const speed = project.mjSpeed || "relaxed";
          const sref = project.selectedSrefCode ? ` --sref ${project.selectedSrefCode}` : "";
          const r1 = await generateImageMidjourneyAll(`${prompt1}${sref} --ar 9:16`, speed);
          url1 = await persistImg(r1.images[0], "img1");
          done++;
          await storage.updateSoupProductionStatus(projectId, { progress: Math.round((done / totalImages) * 100), imagesGenerated: done, currentStep: `Вариант ${option.id}: фото 1 готово` });
          const r2 = await generateImageMidjourneyAll(`${prompt2}${sref} --ar 9:16`, speed);
          url2 = await persistImg(r2.images[0], "img2");
        } else {
          url1 = await persistImg(await generateImage(prompt1), "img1");
          done++;
          await storage.updateSoupProductionStatus(projectId, { progress: Math.round((done / totalImages) * 100), imagesGenerated: done, currentStep: `Вариант ${option.id}: фото 1 готово` });
          url2 = await persistImg(await generateImage(prompt2), "img2");
        }

        // Patch option in DB (re-read to avoid race)
        const current = await storage.getSoupProject(projectId);
        if (!current) return;
        const currentOptions: any[] = (current.options as any[]) || [];
        const patched = currentOptions.map(o => o.id === option.id ? { ...o, image_url_1: url1, image_url_2: url2 } : o);
        await storage.updateSoupProject(projectId, { options: patched });
        done++;
        await storage.updateSoupProductionStatus(projectId, {
          progress: Math.round((done / totalImages) * 100),
          imagesGenerated: done,
          currentStep: `Вариант ${option.id}: оба фото готовы (GCS)`,
        });
      } catch (e: any) {
        console.error(`[SoupImages] Option ${option.id} failed:`, e.message);
        done += 2;
      }
    };

    // 3 concurrent for NB (generates 2 per option = 6 requests in parallel max), 1 for MJ
    const imageTasks = options.map(option => () => generateOne(option));
    await runConcurrent(imageTasks, imageGenerator === "midjourney" ? 1 : 3, imageGenerator === "midjourney" ? 15000 : 30000);

    const finalProject = await storage.getSoupProject(projectId);
    const finalOptions: any[] = (finalProject?.options as any[]) || [];
    const readyCount = finalOptions.filter(o => o.image_url_1 && o.image_url_2).length;
    await storage.updateSoupProject(projectId, { status: "images_ready" });
    await storage.updateSoupProductionStatus(projectId, {
      status: "done",
      progress: 100,
      imagesDone: true,
      imagesGenerated: readyCount * 2,
      currentStep: `Готово! ${readyCount}/${total} вариантов (по 2 фото)`,
    });
  } catch (e: any) {
    console.error("[SoupImages] Process error:", e);
    await storage.updateSoupProject(projectId, { status: "error" });
    await storage.updateSoupProductionStatus(projectId, { status: "failed", error: e.message, currentStep: "Ошибка генерации изображений" });
  }
}

async function soupGenerateVideosProcess(projectId: number) {
  cancelledProjects.delete(projectId); // clear any stale cancel flag
  const isCancelled = () => cancelledProjects.has(projectId);
  try {
    const project = await storage.getSoupProject(projectId);
    if (!project) return;
    const options: any[] = (project.options as any[]) || [];
    const withImages = options.filter(o => o.image_url_1 || o.image_url);
    const total = withImages.length;
    let done = 0;

    const animateOne = async (option: any) => {
      if (isCancelled()) return;
      try {
        const animPrompt = option.animation_prompt || `Smooth cinematic transition, atmospheric motion, camera drift`;
        // Pass both images: Seedance animates from image_1 (before) to image_2 (after)
        const imgUrls: string[] = [];
        if (option.image_url_1) imgUrls.push(option.image_url_1);
        if (option.image_url_2) imgUrls.push(option.image_url_2);
        if (imgUrls.length === 0 && option.image_url) imgUrls.push(option.image_url); // backward compat
        if (imgUrls.length === 0) { done++; return; }
        const taskId = await createVideoTask(
          imgUrls,
          animPrompt,
          4
        );
        const kieaiVideoUrl = await pollVideoTask(taskId);
        if (isCancelled()) return;
        // Persist to GCS — Kie.ai URLs expire in ~24h
        const videoUrl = await persistVideoToGcs(kieaiVideoUrl, projectId, done);
        const current = await storage.getSoupProject(projectId);
        if (!current) return;
        const currentOptions: any[] = (current.options as any[]) || [];
        const patched = currentOptions.map(o => o.id === option.id ? { ...o, video_url: videoUrl, video_task_id: taskId } : o);
        await storage.updateSoupProject(projectId, { options: patched });
        done++;
        await storage.updateSoupProductionStatus(projectId, {
          progress: Math.round((done / total) * 100),
          videosGenerated: done,
          currentStep: `Видео ${done}/${total} готово`,
        });
      } catch (e: any) {
        console.error(`[SoupVideos] Option ${option.id} failed:`, e.message);
        done++;
      }
    };

    const videoTasks = withImages.map(option => () => animateOne(option));
    await runConcurrent(videoTasks, 2, 30000, isCancelled);

    if (isCancelled()) {
      cancelledProjects.delete(projectId);
      await storage.updateSoupProject(projectId, { status: "videos_ready" });
      await storage.updateSoupProductionStatus(projectId, { status: "idle", progress: 0, currentStep: "Отменено", error: null });
      return;
    }

    const finalProject = await storage.getSoupProject(projectId);
    const finalOptions: any[] = (finalProject?.options as any[]) || [];
    await storage.updateSoupProject(projectId, { status: "videos_ready" });
    await storage.updateSoupProductionStatus(projectId, {
      status: "done",
      progress: 100,
      videosDone: true,
      currentStep: `Анимировано ${finalOptions.filter(o => o.video_url).length}/${total}`,
    });
  } catch (e: any) {
    console.error("[SoupVideos] Process error:", e);
    await storage.updateSoupProject(projectId, { status: "error" });
    await storage.updateSoupProductionStatus(projectId, { status: "failed", error: e.message, currentStep: "Ошибка анимации" });
  }
}

async function soupAssembleProcess(projectId: number) {
  const tempDir = path.join(process.cwd(), "uploads", "soup", `assemble_${projectId}_${Date.now()}`);
  try {
    fs.mkdirSync(tempDir, { recursive: true });
    const ffmpeg = (await import("fluent-ffmpeg")).default;

    const project = await storage.getSoupProject(projectId);
    if (!project || !project.audio) throw new Error("Нет аудио");
    const options: any[] = (project.options as any[]) || [];
    const readyOptions = options.filter(o => o.video_url);
    if (readyOptions.length === 0) throw new Error("Нет видео");

    // Resolve audio to a local temp file (supports both GCS URL and legacy local path)
    let localAudioPath: string;
    const audioRef = project.audio as string;
    if (audioRef.startsWith("/api/project-audio/")) {
      const audioFilename = audioRef.replace("/api/project-audio/", "");
      localAudioPath = path.join(tempDir, "audio.mp3");
      await downloadProjectAudio(audioFilename, localAudioPath);
      console.log(`[SoupAssemble] Downloaded audio from GCS: ${audioFilename}`);
    } else if (fs.existsSync(audioRef)) {
      localAudioPath = audioRef;
    } else {
      // Legacy local path no longer exists — clear it and ask user to re-upload
      await storage.updateSoupProject(projectId, { status: "videos_ready", audio: null });
      throw new Error("Аудиофайл не найден. Пожалуйста, загрузите аудио заново.");
    }

    await storage.updateSoupProductionStatus(projectId, { progress: 5, currentStep: "Скачиваю видео..." });

    const FADE = 0.3;
    const SOURCE_DURATION = 6.0;

    // Download all videos in parallel
    const segmentPaths: string[] = new Array(readyOptions.length);
    let downloadedCount = 0;
    await Promise.all(readyOptions.map(async (opt, i) => {
      const destPath = path.join(tempDir, `seg_${i}.mp4`);
      const absoluteVideoUrl = opt.video_url.startsWith("http") ? opt.video_url : `${getServerBaseUrl()}${opt.video_url}`;
      const response = await fetch(absoluteVideoUrl);
      if (!response.ok) throw new Error(`Failed to download video ${i + 1}: ${response.status}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      fs.writeFileSync(destPath, buffer);
      segmentPaths[i] = destPath;
      downloadedCount++;
      await storage.updateSoupProductionStatus(projectId, {
        progress: 5 + Math.round(downloadedCount / readyOptions.length * 20),
        currentStep: `Скачиваю видео (${downloadedCount}/${readyOptions.length})...`,
      });
    }));

    await storage.updateSoupProductionStatus(projectId, { progress: 25, currentStep: "Подготовка сегментов..." });

    // Compute per-segment durations from Whisper timings if available, fallback to opt.duration
    const audioTimingsData = (project.audioTimings as any) || {};
    const wordTimingMap: Record<string, { start: number; end: number }> = audioTimingsData.timings || {};
    const segmentDurations = readyOptions.map((opt, i) => {
      const hasNext = i < readyOptions.length - 1;
      const thisTime = wordTimingMap[opt.id];
      const nextTime = hasNext ? wordTimingMap[readyOptions[i + 1].id] : null;
      if (thisTime && nextTime) {
        return Math.min(9, Math.max(3, nextTime.start - thisTime.start));
      }
      if (thisTime && !hasNext) {
        return opt.duration || 5;
      }
      return Math.min(7, Math.max(3, opt.duration || 5));
    });

    // Trim/slowmo each segment — parallel batches of 4
    const trimmedPaths: string[] = new Array(readyOptions.length);
    const SOUP_TRIM_CONCURRENCY = 4;
    let trimDone = 0;

    const trimSegment = (i: number): Promise<void> => new Promise<void>((resolve, reject) => {
      const targetDuration = segmentDurations[i];
      const outPath = path.join(tempDir, `trimmed_${i}.mp4`);
      let cmd = ffmpeg(segmentPaths[i]);
      if (targetDuration <= SOURCE_DURATION) {
        cmd = cmd.inputOption("-t", String(targetDuration))
          .videoFilter(`fade=in:0:${Math.round(FADE * 30)},fade=out:st=${Math.max(0, targetDuration - FADE)}:d=${FADE}:color=black`)
          .outputOption("-t", String(targetDuration));
      } else {
        const slowFactor = SOURCE_DURATION / targetDuration;
        cmd = cmd.videoFilter([
          `setpts=${(1 / slowFactor).toFixed(4)}*PTS`,
          `fade=in:0:${Math.round(FADE * 30)}`,
          `fade=out:st=${Math.max(0, targetDuration - FADE)}:d=${FADE}:color=black`,
        ].join(","))
          .outputOption("-t", String(targetDuration));
      }
      cmd.outputOption("-c:v", "libx264")
        .outputOption("-preset", "ultrafast")
        .outputOption("-pix_fmt", "yuv420p")
        .outputOption("-an")
        .output(outPath)
        .on("end", () => { trimmedPaths[i] = outPath; resolve(); })
        .on("error", reject)
        .run();
    });

    for (let batchStart = 0; batchStart < readyOptions.length; batchStart += SOUP_TRIM_CONCURRENCY) {
      const batchIndices = readyOptions
        .slice(batchStart, batchStart + SOUP_TRIM_CONCURRENCY)
        .map((_, j) => batchStart + j);
      await Promise.all(batchIndices.map(i => trimSegment(i)));
      trimDone += batchIndices.length;
      await storage.updateSoupProductionStatus(projectId, {
        progress: 25 + Math.round(trimDone / readyOptions.length * 40),
        currentStep: `Обрабатываю сегменты ${trimDone}/${readyOptions.length}...`,
      });
    }

    await storage.updateSoupProductionStatus(projectId, { progress: 65, currentStep: "Склеиваю видео..." });

    // Concatenate all trimmed segments
    const concatListPath = path.join(tempDir, "concat.txt");
    fs.writeFileSync(concatListPath, trimmedPaths.map(p => `file '${p}'`).join("\n"));
    const concatPath = path.join(tempDir, "concat.mp4");
    await new Promise<void>((resolve, reject) => {
      ffmpeg()
        .input(concatListPath)
        .inputOption("-f", "concat")
        .inputOption("-safe", "0")
        .outputOption("-c:v", "libx264")
        .outputOption("-pix_fmt", "yuv420p")
        .outputOption("-an")
        .output(concatPath)
        .on("end", resolve)
        .on("error", reject)
        .run();
    });

    await storage.updateSoupProductionStatus(projectId, { progress: 80, currentStep: "Добавляю аудио..." });

    // Overlay audio
    const uploadDir = path.join(process.cwd(), "uploads", "soup");
    fs.mkdirSync(uploadDir, { recursive: true });
    const finalPath = path.join(uploadDir, `soup_${projectId}_final_${Date.now()}.mp4`);
    await new Promise<void>((resolve, reject) => {
      ffmpeg()
        .input(concatPath)
        .input(localAudioPath)
        .outputOption("-c:v", "copy")
        .outputOption("-c:a", "aac")
        .outputOption("-shortest")
        .outputOption("-map", "0:v:0")
        .outputOption("-map", "1:a:0")
        .output(finalPath)
        .on("end", resolve)
        .on("error", reject)
        .run();
    });

    const fileSizeMB = (fs.statSync(finalPath).size / (1024 * 1024)).toFixed(1);
    const finalFilename = path.basename(finalPath);
    const gcsVideoUrl = await uploadProjectVideo(finalPath, finalFilename);
    try { fs.unlinkSync(finalPath); } catch {}
    await storage.updateSoupProject(projectId, { status: "completed", finalVideo: gcsVideoUrl });
    await storage.updateSoupProductionStatus(projectId, {
      status: "done",
      progress: 100,
      currentStep: `Готово! ${fileSizeMB} MB`,
    });
  } catch (e: any) {
    console.error("[SoupAssemble] Error:", e);
    await storage.updateSoupProject(projectId, { status: "error" });
    await storage.updateSoupProductionStatus(projectId, { status: "failed", error: e.message, currentStep: "Ошибка сборки" });
  } finally {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  }
}

// ============================================================
// СТРОЙКА BACKGROUND PROCESSES
// ============================================================

async function stroykaGenerateImagesProcess(projectId: number) {
  try {
    const project = await storage.getStroykaProject(projectId);
    if (!project) return;
    const imagePrompts: any[] = (project.imagePrompts as any[]) || [];
    const total = imagePrompts.length;
    const imageGenerator = project.imageGenerator || "nano_banana";
    const mjSpeed = (project.mjSpeed || "turbo") as "relaxed" | "fast" | "turbo";
    const images: string[] = new Array(total).fill("");
    let done = 0;
    console.log(`[StroykaImages] Start: ${total} images, generator=${imageGenerator}`);

    const generateOne = async (prompt: any, index: number) => {
      try {
        console.log(`[StroykaImages] Generating image ${index + 1}/${total}...`);
        let url: string;
        if (imageGenerator === "midjourney") {
          const result = await generateImageMidjourneyAll(`${prompt.prompt} --ar 9:16`, mjSpeed);
          url = result.images[0];
        } else {
          url = await generateImage(prompt.prompt);
        }
        console.log(`[StroykaImages] Image ${index + 1} kieai URL: ${url.substring(0, 60)}...`);
        // Persist to GCS so URL doesn't expire
        try {
          const resp = await fetch(url, { signal: AbortSignal.timeout(60000) });
          if (resp.ok) {
            const imgBuffer = Buffer.from(await resp.arrayBuffer());
            const imgFilename = `stroyka_${projectId}_img_${index + 1}_${Date.now()}.jpg`;
            const imgTmp = `/tmp/${imgFilename}`;
            fs.writeFileSync(imgTmp, imgBuffer);
            url = await uploadProjectImage(imgTmp, imgFilename, "image/jpeg");
            try { fs.unlinkSync(imgTmp); } catch {}
            console.log(`[StroykaImages] Image ${index + 1} persisted to GCS: ${url}`);
          }
        } catch (persErr: any) {
          console.warn(`[StroykaImages] GCS persist failed for image ${index + 1}: ${persErr.message}. Using temp URL.`);
        }
        images[index] = url;
        done++;
        await storage.updateStroykaProject(projectId, { images: [...images] });
        await storage.updateStroykaProductionStatus(projectId, {
          progress: Math.round((done / total) * 90) + 5,
          imagesGenerated: done,
          currentStep: `Изображение ${done}/${total} готово`,
        });
      } catch (e: any) {
        console.error(`[StroykaImages] Prompt ${index + 1} failed:`, e.message);
        done++;
      }
    };

    const tasks = imagePrompts.map((prompt, i) => () => generateOne(prompt, i));
    await runConcurrent(tasks, imageGenerator === "midjourney" ? 2 : 3, imageGenerator === "midjourney" ? 5000 : 2000);

    console.log(`[StroykaImages] All done. Images: ${images.filter(Boolean).length}/${total}. Saving to DB...`);
    await storage.updateStroykaProject(projectId, { status: "images_ready", images });
    console.log(`[StroykaImages] DB saved, status=images_ready`);
    await storage.updateStroykaProductionStatus(projectId, {
      status: "done", progress: 100, imagesDone: true,
      imagesGenerated: images.filter(Boolean).length,
      currentStep: `Готово! ${images.filter(Boolean).length}/${total} изображений`,
    });
  } catch (e: any) {
    console.error("[StroykaImages] Process error:", e);
    await storage.updateStroykaProject(projectId, { status: "error" });
    await storage.updateStroykaProductionStatus(projectId, { status: "failed", error: e.message, currentStep: "Ошибка генерации изображений" });
  }
}

async function stroykaGenerateVideosProcess(projectId: number) {
  cancelledProjects.delete(projectId); // clear any stale cancel flag
  const isCancelled = () => cancelledProjects.has(projectId);
  try {
    const project = await storage.getStroykaProject(projectId);
    if (!project) return;
    const images: string[] = (project.images as string[]) || [];
    const videoPrompts: any[] = (project.videoPrompts as any[]) || [];

    // Resolve all image URLs to absolute public URLs for Seedance
    // GCS public access is blocked by org policy — use our deployed server URL instead
    const baseUrl = getServerBaseUrl();
    const resolveImageUrl = (url: string): string => {
      if (!url) return url;
      if (url.startsWith("http://") || url.startsWith("https://")) return url;
      // /api/project-images/... → https://ourapp.replit.app/api/project-images/...
      return `${baseUrl}${url}`;
    };
    console.log(`[StroykaVideos] Resolving ${images.length} image URLs via server: ${baseUrl}`);
    const publicImages = images.map(resolveImageUrl);
    console.log(`[StroykaVideos] Resolved URLs:`, publicImages.map(u => u.substring(0, 80)));

    // Build transitions: pair consecutive images [0→1, 1→2, 2→3, ...]
    const transitions: Array<{ fromUrl: string; toUrl: string; animPrompt: string; index: number }> = [];
    for (let i = 0; i < publicImages.length - 1; i++) {
      if (publicImages[i] && publicImages[i + 1]) {
        const vp = videoPrompts.find(v => v.from_image === i + 1 && v.to_image === i + 2);
        transitions.push({
          fromUrl: publicImages[i],
          toUrl: publicImages[i + 1],
          animPrompt: vp?.animation_prompt || "Smooth cinematic time-lapse construction transition, atmospheric motion",
          index: i,
        });
      }
    }
    const total = transitions.length;
    const videos: string[] = new Array(images.length - 1).fill("");
    let done = 0;

    await storage.updateStroykaProductionStatus(projectId, {
      progress: 5, currentStep: `Анимирование (0/${total})...`, videosGenerated: 0,
    });

    const animateOne = async (t: typeof transitions[0]) => {
      try {
        console.log(`[StroykaVideos] Starting clip ${t.index + 1}/${total}: ${t.fromUrl.substring(0,50)}... → ${t.toUrl.substring(0,50)}...`);
        const taskId = await createSeedanceVideoTask([t.fromUrl, t.toUrl], t.animPrompt, 8);
        console.log(`[StroykaVideos] Clip ${t.index + 1} task created: ${taskId}`);
        const kieaiUrl = await pollVideoTask(taskId, 720000); // 12 min timeout for Seedance
        console.log(`[StroykaVideos] Clip ${t.index + 1} generated: ${kieaiUrl.substring(0,60)}`);
        const videoUrl = await persistVideoToGcs(kieaiUrl, projectId, t.index);
        videos[t.index] = videoUrl;
        done++;
        await storage.updateStroykaProject(projectId, { videos: [...videos] });
        await storage.updateStroykaProductionStatus(projectId, {
          progress: Math.round((done / total) * 90) + 5,
          videosGenerated: done,
          currentStep: `Клип ${done}/${total} готов`,
        });
      } catch (e: any) {
        console.error(`[StroykaVideos] Clip ${t.index + 1} FAILED:`, e.message, e.stack?.split('\n')[1] || '');
        done++;
        await storage.updateStroykaProductionStatus(projectId, {
          currentStep: `Клип ${t.index + 1} ошибка: ${e.message.substring(0, 80)}`,
        });
      }
    };

    const tasks = transitions.map(t => () => animateOne(t));
    await runConcurrent(tasks, 2, 5000, isCancelled);

    if (isCancelled()) {
      cancelledProjects.delete(projectId);
      const partialCount = videos.filter(Boolean).length;
      console.log(`[StroykaVideos] Cancelled. Saved ${partialCount}/${total} clips.`);
      await storage.updateStroykaProject(projectId, {
        status: partialCount > 0 ? "videos_ready" : "images_ready",
        videos,
      });
      return;
    }

    await storage.updateStroykaProject(projectId, { status: "videos_ready", videos });
    await storage.updateStroykaProductionStatus(projectId, {
      status: "done", progress: 100, videosDone: true,
      videosGenerated: videos.filter(Boolean).length,
      currentStep: `Анимировано ${videos.filter(Boolean).length}/${total} клипов`,
    });
    cancelledProjects.delete(projectId);
  } catch (e: any) {
    console.error("[StroykaVideos] Process error:", e);
    await storage.updateStroykaProject(projectId, { status: "error" });
    await storage.updateStroykaProductionStatus(projectId, { status: "failed", error: e.message, currentStep: "Ошибка анимации" });
  }
}

async function stroykaAssembleProcess(projectId: number) {
  const tempDir = path.join(process.cwd(), "uploads", "stroyka", `assemble_${projectId}_${Date.now()}`);
  const isCancelled = () => runningStroykaAssembles.get(projectId) === "cancelled";
  try {
    fs.mkdirSync(tempDir, { recursive: true });
    const ffmpegLib = (await import("fluent-ffmpeg")).default;

    const project = await storage.getStroykaProject(projectId);
    if (!project) throw new Error("Проект не найден");
    const videos: string[] = ((project.videos as string[]) || []).filter(Boolean);
    if (videos.length === 0) throw new Error("Нет видео для сборки");

    await storage.updateStroykaProductionStatus(projectId, { progress: 10, currentStep: "Загрузка клипов..." });

    // Download all video clips to local temp files
    const localClips: string[] = [];
    for (let i = 0; i < videos.length; i++) {
      if (isCancelled()) throw new Error("CANCELLED");
      const clipPath = path.join(tempDir, `clip_${i}.mp4`);
      const videoRef = videos[i];
      const absoluteUrl = videoRef.startsWith("http") ? videoRef : `${getServerBaseUrl()}${videoRef}`;
      const resp = await fetch(absoluteUrl, { signal: AbortSignal.timeout(120000) });
      if (!resp.ok) throw new Error(`Failed to download clip ${i + 1}: HTTP ${resp.status}`);
      const arrBuf = await resp.arrayBuffer();
      fs.writeFileSync(clipPath, Buffer.from(arrBuf));
      console.log(`[StroykaAssemble] Downloaded clip ${i + 1}: ${clipPath} (${(arrBuf.byteLength / 1024).toFixed(0)}KB)`);
      localClips.push(clipPath);
      await storage.updateStroykaProductionStatus(projectId, {
        progress: 10 + Math.round(((i + 1) / videos.length) * 40),
        currentStep: `Загрузка клипа ${i + 1}/${videos.length}...`,
      });
    }

    if (isCancelled()) throw new Error("CANCELLED");
    await storage.updateStroykaProductionStatus(projectId, { progress: 55, currentStep: "Склейка видео..." });

    const finalPath = path.join(tempDir, `stroyka_${projectId}_final.mp4`);
    const CLIP_DURATION = 8; // seconds per clip
    const FADE = 0.5; // crossfade duration

    if (localClips.length === 1) {
      // Only one clip — just use it directly
      fs.copyFileSync(localClips[0], finalPath);
    } else {
      // Build xfade filter chain for N clips
      // Correct offset formula: each merge output grows by (CLIP_DURATION - FADE)
      // offset_i = i * (CLIP_DURATION - FADE) — time in the accumulated stream where next fade starts
      await new Promise<void>((resolve, reject) => {
        let cmd = ffmpegLib();
        localClips.forEach(c => cmd = cmd.input(c).inputOptions(["-r", "30"]));

        let filterParts: string[] = [];
        let prevLabel = "[0:v]";
        for (let i = 1; i < localClips.length; i++) {
          const offset = (CLIP_DURATION - FADE) * i;  // correct accumulated offset
          const outLabel = i === localClips.length - 1 ? "[vout]" : `[v${i}]`;
          filterParts.push(`${prevLabel}[${i}:v]xfade=transition=fade:duration=${FADE}:offset=${offset.toFixed(2)}${outLabel}`);
          prevLabel = `[v${i}]`;
        }

        const FFMPEG_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes
        let resolved = false;
        const timer = setTimeout(() => {
          if (!resolved) {
            resolved = true;
            reject(new Error("FFmpeg assembly timed out after 10 minutes"));
          }
        }, FFMPEG_TIMEOUT_MS);

        // Store cmd so cancel endpoint can kill it
        runningStroykaAssembles.set(projectId, cmd);

        cmd
          .complexFilter(filterParts.join(";"))
          .outputOptions(["-map", "[vout]", "-c:v", "libx264", "-preset", "fast", "-crf", "23", "-pix_fmt", "yuv420p"])
          .output(finalPath)
          .on("stderr", (line: string) => {
            if (line.includes("time=") || line.includes("Error") || line.includes("error")) {
              console.log(`[StroykaAssemble FFmpeg] ${line.trim().slice(0, 120)}`);
            }
          })
          .on("end", () => { if (!resolved) { resolved = true; clearTimeout(timer); resolve(); } })
          .on("error", (err: Error) => { if (!resolved) { resolved = true; clearTimeout(timer); reject(err); } })
          .run();
      });
    }

    if (isCancelled()) throw new Error("CANCELLED");
    await storage.updateStroykaProductionStatus(projectId, { progress: 85, currentStep: "Загрузка в облако..." });

    const fileSizeMB = (fs.statSync(finalPath).size / (1024 * 1024)).toFixed(1);
    const finalFilename = `stroyka_${projectId}_${Date.now()}_final.mp4`;
    const gcsVideoUrl = await uploadProjectVideo(finalPath, finalFilename);
    try { fs.unlinkSync(finalPath); } catch {}

    runningStroykaAssembles.delete(projectId);
    await storage.updateStroykaProject(projectId, { status: "completed", finalVideo: gcsVideoUrl });
    await storage.updateStroykaProductionStatus(projectId, {
      status: "done", progress: 100,
      currentStep: `Готово! ${fileSizeMB} MB`,
    });
    try { fs.rmSync(tempDir, { recursive: true }); } catch {}
  } catch (e: any) {
    const cancelled = e.message === "CANCELLED";
    runningStroykaAssembles.delete(projectId);
    try { fs.rmSync(tempDir, { recursive: true }); } catch {}
    if (cancelled) {
      console.log(`[StroykaAssemble] Cancelled by user for project ${projectId}`);
      await storage.updateStroykaProject(projectId, { status: "videos_ready" });
      await storage.updateStroykaProductionStatus(projectId, { status: "cancelled", progress: 0, currentStep: "Сборка отменена", error: null });
    } else {
      console.error("[StroykaAssemble] Error:", e);
      await storage.updateStroykaProject(projectId, { status: "error" });
      await storage.updateStroykaProductionStatus(projectId, { status: "failed", error: e.message, currentStep: "Ошибка сборки" });
    }
  }
}

// ══════════════════════════════════════════════════════════════
//  ЗВЁЗДЫ — Async process functions
// ══════════════════════════════════════════════════════════════

async function generateZvezdyImagesProcess(projectId: number, forceAll: boolean = false) {
  try {
    cancelledProjects.delete(projectId);

    const project = await storage.getZvezdyProject(projectId);
    if (!project || !project.scenario) return;

    const imageGenerator = project.imageGenerator || "nano_banana";
    const mjSpeed = (project.mjSpeed || "relaxed") as "relaxed" | "fast" | "turbo";
    const selectedSrefCode = project.selectedSrefCode || undefined;
    const useMidjourney = imageGenerator === "midjourney";

    let celebrityGcsUrl: string | null = null;
    let celebrityAppUrl: string | null = null;
    let celebrityDirectUrl: string | null = null;

    if (!useMidjourney) {
      let rawPhotoUrl = project.celebrityPhotoUrl;

      if (!rawPhotoUrl && (project.celebritySlug || project.celebrityName)) {
        console.log(`[ZvezdyImages] No celebrity photo saved, auto-fetching. slug="${project.celebritySlug}", name="${project.celebrityName}"`);

        const trySlugFetch = async (slug: string): Promise<string | null> => {
          try {
            const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`, { signal: AbortSignal.timeout(10000) });
            if (r.ok) {
              const d = await r.json() as any;
              const photo = d?.originalimage?.source || d?.thumbnail?.source || null;
              if (photo) {
                console.log(`[ZvezdyImages] Wikipedia photo found via "${slug}": ${photo.slice(0, 80)}`);
                if (d.title) {
                  await storage.updateZvezdyProject(projectId, { celebritySlug: d.title.replace(/\s+/g, "_") });
                }
                return photo;
              }
            }
          } catch {}
          return null;
        };

        const slugVariants: string[] = [];
        if (project.celebritySlug) {
          const s = project.celebritySlug.replace(/-/g, "_");
          slugVariants.push(s);
          slugVariants.push(s.split("_").map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join("_"));
        }
        if (project.celebrityName) {
          slugVariants.push(project.celebrityName.replace(/\s+/g, "_"));
        }

        for (const slug of [...new Set(slugVariants)]) {
          const photo = await trySlugFetch(slug);
          if (photo) { rawPhotoUrl = photo; break; }
        }

        if (!rawPhotoUrl && project.celebrityName) {
          try {
            const searchRes = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(project.celebrityName)}&format=json&srlimit=3`, { signal: AbortSignal.timeout(10000) });
            if (searchRes.ok) {
              const sd = await searchRes.json() as any;
              for (const r of (sd?.query?.search || [])) {
                const photo = await trySlugFetch((r.title || "").replace(/\s+/g, "_"));
                if (photo) { rawPhotoUrl = photo; break; }
              }
            }
          } catch {}
        }

        if (!rawPhotoUrl) {
          console.warn(`[ZvezdyImages] Could not find Wikipedia photo for "${project.celebrityName || project.celebritySlug}"`);
        }
      }

      if (rawPhotoUrl) {
        if (rawPhotoUrl.startsWith("/api/zvezdy/celebrity-photo-proxy")) {
          const urlMatch = rawPhotoUrl.match(/[?&]url=([^&]+)/);
          if (urlMatch) celebrityDirectUrl = decodeURIComponent(urlMatch[1]);
        } else if (rawPhotoUrl.startsWith("http")) {
          celebrityDirectUrl = rawPhotoUrl;
        }

        try {
          const fetchUrl = rawPhotoUrl.startsWith("/api/")
            ? `${getServerBaseUrl()}${rawPhotoUrl}`
            : rawPhotoUrl;
          const resp = await fetch(fetchUrl, { signal: AbortSignal.timeout(15000) });
          if (resp.ok) {
            const contentType = resp.headers.get("content-type") || "image/jpeg";
            const buf = Buffer.from(await resp.arrayBuffer());

            const tmpPath = `/tmp/zvezdy_celeb_${projectId}_${Date.now()}.jpg`;
            fs.writeFileSync(tmpPath, buf);
            const gcsFilename = `zvezdy_${projectId}_celebrity_ref.jpg`;
            const gcsPath = await uploadProjectImage(tmpPath, gcsFilename, contentType);
            try { fs.unlinkSync(tmpPath); } catch {}

            celebrityGcsUrl = await ensureProjectImagePublic(gcsPath);

            const appUrl = `${getServerBaseUrl()}${gcsPath}`;
            celebrityAppUrl = appUrl;
            console.log(`[ZvezdyImages] Celebrity ref app URL: ${appUrl}`);
            console.log(`[ZvezdyImages] Celebrity ref GCS URL: ${celebrityGcsUrl}`);

            await storage.updateZvezdyProject(projectId, { celebrityPhotoUrl: gcsPath });
          } else {
            console.warn(`[ZvezdyImages] Could not fetch celebrity photo (${resp.status})`);
          }
        } catch (e: any) {
          console.warn(`[ZvezdyImages] Celebrity photo fetch/upload failed: ${e.message}`);
        }
      }
    }

    const hasCelebrityRef = !!(celebrityAppUrl || celebrityGcsUrl || celebrityDirectUrl);
    const celebrityRefStrategies: Array<{ label: string; ref: string }> = [];
    if (celebrityAppUrl) celebrityRefStrategies.push({ label: "app-url", ref: celebrityAppUrl });
    if (celebrityGcsUrl) celebrityRefStrategies.push({ label: "gcs-url", ref: celebrityGcsUrl });
    if (celebrityDirectUrl) celebrityRefStrategies.push({ label: "direct-url", ref: celebrityDirectUrl });

    let nbStyleRefUrl: string | null = null;
    if (!useMidjourney && project.selectedNbStyleId && !hasCelebrityRef) {
      const nbStyle = await storage.getNbStylePreset(project.selectedNbStyleId);
      if (nbStyle?.imageUrl) {
        const refUrl = await resolveNbStyleRefUrl(nbStyle.imageUrl, nbStyle.name);
        if (refUrl) nbStyleRefUrl = refUrl;
      }
    }

    const scenario = project.scenario as any;
    const allScenes = scenario.scenes || [];
    const timings = project.timings as any;
    const frameCount = timings?.frameCount || allScenes.length;
    const timingFrames = timings?.frames || [];
    const hasFramePrompts = timings?.promptsGenerated && timingFrames.length > 0 && timingFrames[0]?.image_prompt;
    const totalScenes = hasFramePrompts ? timingFrames.length : Math.max(frameCount, allScenes.length);

    console.log(`[ZvezdyImages] Generating ${totalScenes} images via ${useMidjourney ? `MJ (${mjSpeed})` : "NB"}${hasCelebrityRef ? ` + celebrity ref (${celebrityRefStrategies.map(s => s.label).join(",")})` : ""}`);

    const estimatedMinutes = useMidjourney ? Math.ceil(totalScenes / 3) * 4 : Math.ceil(totalScenes * 0.5);
    await storage.updateZvezdyProductionStatus(projectId, {
      currentStep: `Генерация изображений (0/${totalScenes})...`,
      progress: 5,
      estimatedTime: estimatedMinutes,
    });

    const existingProject = await storage.getZvezdyProject(projectId);
    const existingImages: string[] = (existingProject?.images as string[]) || new Array(totalScenes).fill("");
    const existingMjVariants: Record<string, string[]> = (existingProject?.mjVariants as any) || {};
    const images: string[] = existingImages.length === totalScenes ? [...existingImages] : new Array(totalScenes).fill("");
    const mjVariantsArr: (string[] | null)[] = new Array(totalScenes).fill(null);
    Object.entries(existingMjVariants).forEach(([k, v]) => { mjVariantsArr[Number(k)] = v; });

    const existingTimings = (existingProject?.timings as any) || {};
    const imageTaskIds: Record<string, { id: string; type: "nb" | "mj" }> = existingTimings.imageTaskIds || {};

    const saveTaskId = async (frameIndex: number, taskId: string, type: "nb" | "mj") => {
      imageTaskIds[String(frameIndex)] = { id: taskId, type };
      const cur = await storage.getZvezdyProject(projectId);
      const curTimings = (cur?.timings as any) || {};
      await storage.updateZvezdyProject(projectId, { timings: { ...curTimings, imageTaskIds } });
    };

    let completedCount = 0;
    const isCancelled = () => cancelledProjects.has(projectId);

    // Build name variants to strip from prompts (Russian + English from slug)
    const celebNameVariants: RegExp[] = [];
    if (project.celebrityName) {
      // Russian name (e.g. "Линдси Лохан")
      const ruName = project.celebrityName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      celebNameVariants.push(new RegExp(`\\b${ruName}\\b`, "gi"));
      // Each word of Russian name separately (e.g. "Линдси", "Лохан")
      project.celebrityName.split(/\s+/).forEach((w: string) => {
        if (w.length > 2) celebNameVariants.push(new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"));
      });
    }
    if (project.celebritySlug) {
      // English name from slug (e.g. "Lindsay_Lohan" → "Lindsay Lohan")
      const enName = project.celebritySlug.replace(/_/g, " ").trim();
      const enNameEsc = enName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      celebNameVariants.push(new RegExp(`\\b${enNameEsc}\\b`, "gi"));
      // Each word of English name separately (e.g. "Lindsay", "Lohan")
      enName.split(/\s+/).forEach((w: string) => {
        if (w.length > 2) celebNameVariants.push(new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"));
      });
    }

    const enforcePromptRules = (prompt: string): string => {
      // ── 1. Strip celebrity name (triggers Google's real-person policy) ──
      for (const nameRe of celebNameVariants) {
        prompt = prompt.replace(nameRe, "person");
      }
      // Clean up double "person, person" artifacts
      prompt = prompt.replace(/\bperson,?\s+person\b/gi, "person");

      // ── 2. Fix wrong styles (illustration → cinematic photography) ──
      prompt = prompt
        .replace(/\bdark\s+cinematic\s+portrait\s+illustration\b/gi, "cinematic photography")
        .replace(/\bportrait\s+illustration\b/gi, "cinematic portrait photography")
        .replace(/\bgraphic\s+novel\b/gi, "cinematic photography")
        .replace(/\bink\s+outlines?\b/gi, "fine detail")
        .replace(/\bstylized\s+illustration\b/gi, "realistic photography")
        .replace(/\bcomic\s+book\b/gi, "cinematic")
        .replace(/\bchiaroscuro\b/gi, "dramatic lighting")
        // ── 3. Camera angle fixes ──
        .replace(/\boverhead\s+(view|shot|perspective|angle)\b/gi, "dramatic close-up view")
        .replace(/\bbird['']?s[-\s]?eye\s+(view|shot|perspective)\b/gi, "dramatic eye-level view")
        .replace(/\btop[-\s]?down\s+(view|shot|perspective|angle)\b/gi, "low-angle perspective")
        .replace(/\btop[-\s]?(view|angle|shot)\b/gi, "eye-level view")
        .replace(/\barial\s+(view|shot|perspective)\b/gi, "ground-level view")
        .replace(/\bfrom\s+above\b/gi, "from eye level")
        // ── 4. Google AI Prohibited Use Policy filter ──
        .replace(/\bpolice\s+station\b/gi, "formal institutional interior")
        .replace(/\bpolice\b/gi, "official")
        .replace(/\bprison\s*(cell|jumpsuit|bars|yard|sentence)?\b/gi, "formal building interior")
        .replace(/\bjail(house)?\b/gi, "government building")
        .replace(/\bcourthouse?\b/gi, "formal grand interior")
        .replace(/\bcourt(room)?\s*(hearing|scene|appearance)?\b/gi, "formal institutional setting")
        .replace(/\barrest(ed)?\b/gi, "confrontation scene")
        .replace(/\bhandcuff(ed|s)?\b/gi, "formal restraint")
        .replace(/\bdrug(s|ged|use|abuse|addiction|addict)?\b/gi, "personal struggle")
        .replace(/\balcohol(ic|ism)?\b/gi, "social gathering")
        .replace(/\bdrunk(en)?\b/gi, "tired and emotional")
        .replace(/\boverdos(e|ing)\b/gi, "medical emergency")
        .replace(/\brehab(ilitation)?\b/gi, "wellness retreat")
        .replace(/\bnud(e|ity|ist)\b/gi, "portrait")
        .replace(/\bsexual?\b/gi, "intimate")
        .replace(/\bviolent?\b/gi, "dramatic")
        .replace(/\bblood(y|ied)?\b/gi, "intense")
        .replace(/\bweapon(s|ry)?\b/gi, "prop")
        .replace(/\bgun(s|shot|fire)?\b/gi, "prop")
        .replace(/\bkill(ed|ing)?\b/gi, "dramatic scene")
        .replace(/\bdead\s+body\b/gi, "dramatic scene")
        .replace(/\bcorpse\b/gi, "dramatic scene");

      // ── 5. Ensure correct format ──
      if (!prompt.toLowerCase().includes("vertical")) prompt += ", STRICTLY 9:16 VERTICAL portrait orientation, taller than wide";
      if (!prompt.toLowerCase().includes("no english") && !prompt.toLowerCase().includes("no caption")) prompt += ", NO caption text overlays, NO subtitle text overlaid on the image";
      if (!prompt.toLowerCase().includes("eye-level") && !prompt.toLowerCase().includes("eye level")) {
        prompt += ", eye-level or low-angle camera perspective, NEVER bird's-eye view";
      }
      // Enforce REALISTIC cinematic style for Zvezdy (not illustration)
      if (!prompt.toLowerCase().includes("photography") && !prompt.toLowerCase().includes("realistic")) {
        prompt = prompt.replace(/\bcinematic\b/i, "cinematic photography, realistic") || prompt + ", cinematic photography, realistic, 4K HDR";
      }
      return prompt;
    };

    const getImagePrompt = (i: number): string => {
      if (hasFramePrompts && timingFrames[i]?.image_prompt) return enforcePromptRules(timingFrames[i].image_prompt);
      if (i < allScenes.length && allScenes[i]?.image_prompt) return enforcePromptRules(allScenes[i].image_prompt);
      if (timingFrames[i]?.text) {
        return enforcePromptRules(`cinematic photography, realistic, 4K HDR, dramatic lighting, STRICTLY 9:16 VERTICAL: cinematic scene — ${timingFrames[i].text}`);
      }
      const lastScene = allScenes[allScenes.length - 1];
      if (lastScene?.image_prompt) return enforcePromptRules(lastScene.image_prompt);
      return "cinematic photography, realistic, 4K HDR, dramatic lighting, noir atmosphere, 9:16 VERTICAL portrait orientation, NO caption overlays";
    };

    let refLostCount = 0;

    const generateWithRetry = async (i: number) => {
      if (!forceAll && images[i] && images[i].startsWith("http") && !images[i].startsWith("error:")) {
        completedCount++;
        return;
      }

      const rawPrompt = getImagePrompt(i);
      const prompt = preFilterPrompt(rawPrompt);

      if (useMidjourney) {
        const mjStrategies: Array<{ label: string; sref?: string; promptOverride?: string }> = [
          { label: "full+sref" },
          ...(selectedSrefCode ? [{ label: "no-sref", sref: undefined as undefined }] : []),
          { label: "simplified", promptOverride: preFilterPrompt(prompt.slice(0, 200)) + ", STRICTLY 9:16 VERTICAL portrait orientation, cinematic illustration, dark atmospheric style" },
        ];
        let done = false;
        for (const strategy of mjStrategies) {
          if (isCancelled()) return;
          const usePrompt = strategy.promptOverride || prompt;
          const useSref = "sref" in strategy ? strategy.sref : selectedSrefCode;
          try {
            const mjUrls = await generateImageMidjourneyAll(usePrompt, mjSpeed, useSref,
              (tid) => saveTaskId(i, tid, "mj").catch(e => console.warn("[saveTaskId]", e.message))
            );
            const persistedUrls = await persistAllMjVariantsToGcs(mjUrls, projectId, i);
            images[i] = persistedUrls[0];
            mjVariantsArr[i] = persistedUrls;
            done = true;
            break;
          } catch (err: any) {
            console.warn(`[ZvezdyMJ ${i + 1}/${totalScenes}] ${strategy.label} failed: ${err.message}`);
            await new Promise(r => setTimeout(r, 5000));
          }
        }
        if (!done) {
          // Fallback to NB
          try {
            const mjFallbackRef = celebrityGcsUrl ? [celebrityGcsUrl] : (nbStyleRefUrl ? [nbStyleRefUrl] : []);
            const url = await generateImage(prompt, "9:16", mjFallbackRef);
            images[i] = url;
          } catch (nbErr: any) {
            console.warn(`[ZvezdyNB fallback ${i + 1}] failed: ${nbErr.message}`);
            images[i] = `error:all_failed`;
          }
        }
      } else {
        let nbTaskSaved = false;
        const onNbTaskCreated = (tid: string) => {
          if (!nbTaskSaved) { nbTaskSaved = true; saveTaskId(i, tid, "nb").catch(() => {}); }
        };

        const refPromptPrefix = "the person from the attached reference photo performing the action described below, same face same features same skin tone, ";

        // Determine if this frame should use celebrity reference
        const currentFrameData = timingFrames[i];
        let useCelebrityRefBulk = true;
        if (typeof currentFrameData?.include_celebrity === "boolean") {
          useCelebrityRefBulk = currentFrameData.include_celebrity;
        } else {
          const frameText = (currentFrameData?.text || "").toLowerCase();
          const otherSubjectWords = ["врач", "доктор", "охранник", "судья", "следователь", "полиция", "охрана", "менеджер", "продюсер", "адвокат", "прокурор", "лейбл", "компания", "толпа", "фанаты"];
          useCelebrityRefBulk = !otherSubjectWords.some(w => frameText.includes(w));
        }
        if (!useCelebrityRefBulk) console.log(`[ZvezdyNB ${i + 1}/${totalScenes}] include_celebrity=false — skipping ref`);

        const strategies: Array<{ label: string; ref: string[] }> = [];
        if (useCelebrityRefBulk) {
          for (const s of celebrityRefStrategies) {
            strategies.push({ label: s.label, ref: [s.ref] });
          }
        }
        if (nbStyleRefUrl) {
          strategies.push({ label: "nb-style", ref: [nbStyleRefUrl] });
        }
        strategies.push({ label: "no-ref", ref: [] });

        let done = false;
        for (const strategy of strategies) {
          if (done || isCancelled()) break;
          const hasRef = strategy.ref.length > 0 && strategy.label !== "nb-style";
          const nbPrompt = hasRef
            ? `${refPromptPrefix}${prompt}`
            : prompt;
          try {
            const url = await generateImage(nbPrompt, "9:16", strategy.ref, onNbTaskCreated);
            images[i] = url;
            console.log(`[ZvezdyNB ${i + 1}/${totalScenes}] ✓ Done (${strategy.label})`);
            done = true;
          } catch (err: any) {
            console.warn(`[ZvezdyNB ${i + 1}/${totalScenes}] ${strategy.label} failed: ${err.message?.slice(0, 120)}`);
            if (strategy.label !== "no-ref") {
              refLostCount++;
              await new Promise(r => setTimeout(r, 2000));
            } else {
              try {
                const url = await generateImage(prompt, "9:16", [], onNbTaskCreated);
                images[i] = url;
                console.log(`[ZvezdyNB ${i + 1}/${totalScenes}] ✓ Done (no-ref retry)`);
                done = true;
              } catch (fbErr: any) {
                images[i] = `error:${fbErr.message?.slice(0, 80)}`;
              }
            }
          }
        }
        if (!done && !images[i]?.startsWith("error:")) {
          images[i] = `error:all_strategies_failed`;
        }
      }

      completedCount++;
      // Build partial mjVariants for incremental save
      const partialMjVariants: Record<string, string[]> = {};
      mjVariantsArr.forEach((v, idx) => { if (v) partialMjVariants[String(idx)] = v; });
      await storage.updateZvezdyProject(projectId, {
        images: [...images],
        ...(Object.keys(partialMjVariants).length > 0 ? { mjVariants: partialMjVariants } : {}),
      });
      await storage.updateZvezdyProductionStatus(projectId, {
        progress: Math.round((completedCount / totalScenes) * 90) + 5,
        currentStep: `Генерация изображений (${completedCount}/${totalScenes})...`,
        imagesGenerated: completedCount,
      });
    };

    // Generate 3 at a time (parallel batches)
    const BATCH_SIZE = 3;
    for (let i = 0; i < totalScenes; i += BATCH_SIZE) {
      if (isCancelled()) break;
      const batch = Array.from({ length: Math.min(BATCH_SIZE, totalScenes - i) }, (_, j) => generateWithRetry(i + j));
      await Promise.all(batch);
      if (i + BATCH_SIZE < totalScenes) await new Promise(r => setTimeout(r, 2000));
    }

    const successCount = images.filter(u => u && u.startsWith("http")).length;
    const mjVariantsObj: Record<string, string[]> = {};
    mjVariantsArr.forEach((v, idx) => { if (v) mjVariantsObj[String(idx)] = v; });

    await storage.updateZvezdyProject(projectId, {
      images,
      mjVariants: Object.keys(mjVariantsObj).length > 0 ? mjVariantsObj : undefined,
      status: successCount > 0 ? "images_ready" : "error",
    });
    const refWarning = refLostCount > 0 ? ` (⚠ ${refLostCount} без лица)` : "";
    await storage.updateZvezdyProductionStatus(projectId, {
      status: "done",
      progress: 100,
      currentStep: `Готово! ${successCount}/${totalScenes} изображений${refWarning}`,
      imagesGenerated: successCount,
      imagesDone: true,
    });
    console.log(`[ZvezdyImages] Completed: ${successCount}/${totalScenes} images${refLostCount > 0 ? `, ${refLostCount} lost face ref` : ""}`);
  } catch (e: any) {
    console.error("[ZvezdyImages] Error:", e);
    await storage.updateZvezdyProject(projectId, { status: "error" });
    await storage.updateZvezdyProductionStatus(projectId, {
      status: "failed",
      error: e.message,
      currentStep: "Ошибка генерации изображений",
    });
  }
}

async function generateZvezdyVideosProcess(projectId: number) {
  try {
    cancelledProjects.delete(projectId);

    const project = await storage.getZvezdyProject(projectId);
    if (!project || !project.images) return;

    const scenario = project.scenario as any;
    const allScenes = scenario?.scenes || [];
    const imageUrls = (project.images as string[]) || [];
    const timings = project.timings as any;
    const timingFrames = timings?.frames || [];
    const hasFramePrompts = timings?.promptsGenerated && timingFrames.length > 0 && timingFrames[0]?.animation_prompt;

    const totalImages = imageUrls.length;
    const validPairs: { imageUrl: string; animationPrompt: string; index: number }[] = [];

    for (let i = 0; i < totalImages; i++) {
      const imgUrl = imageUrls[i];
      if (imgUrl && !imgUrl.startsWith("error:") && imgUrl !== "") {
        let animPrompt = "Slow cinematic push in, atmospheric particles floating, subtle film grain, noir aesthetic, smooth fluid motion, professional color grading";
        if (hasFramePrompts && timingFrames[i]?.animation_prompt) animPrompt = timingFrames[i].animation_prompt;
        else if (allScenes[i]?.animation_prompt) animPrompt = allScenes[i].animation_prompt;
        validPairs.push({ imageUrl: imgUrl, animationPrompt: animPrompt, index: i });
      } else {
        console.warn(`[ZvezdyVideos] Skipping image ${i}: url="${imgUrl}" (empty/error)`);
      }
    }

    const totalVideos = validPairs.length;
    const videoDuration = 6;
    console.log(`[ZvezdyVideos] Total images: ${totalImages}, valid pairs: ${totalVideos}, timingFrames: ${timingFrames.length}, scenes: ${allScenes.length}`);

    await storage.updateZvezdyProductionStatus(projectId, {
      currentStep: `Анимация видео (0/${totalVideos})...`,
      progress: 5,
      estimatedTime: Math.ceil(totalVideos * 0.8),
    });

    const existingProject = await storage.getZvezdyProject(projectId);
    const existingVideos: string[] = (existingProject?.videos as string[]) || [];
    const videos: string[] = existingVideos.length === totalImages ? [...existingVideos] : new Array(totalImages).fill("");
    const existingTaskIds: string[] = (existingProject?.videoTaskIds as string[]) || [];
    const videoTaskIds: string[] = existingTaskIds.length === totalImages ? [...existingTaskIds] : new Array(totalImages).fill("");

    let completedCount = 0;
    const isCancelled = () => cancelledProjects.has(projectId);
    const MAX_RETRIES = 2;

    const resolveImageUrlForKieAi = (imageUrl: string): string => {
      if (imageUrl.startsWith("https://") || imageUrl.startsWith("http://")) return imageUrl;
      return `${getServerBaseUrl()}${imageUrl}`;
    };

    const generateVideoWithRetry = async (imageUrl: string, animationPrompt: string, index: number) => {
      if (videos[index] && videos[index].startsWith("http") && !videos[index].startsWith("error:")) {
        completedCount++;
        return;
      }

      const resolvedUrl = resolveImageUrlForKieAi(imageUrl);
      const prompts = [animationPrompt, "Slow cinematic push in, atmospheric particles floating, subtle ambient light shift"];

      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        if (isCancelled()) return;
        const promptToUse = prompts[Math.min(attempt, prompts.length - 1)];
        try {
          const taskId = await createVideoTask([resolvedUrl], promptToUse, videoDuration);
          videoTaskIds[index] = taskId;
          await storage.updateZvezdyProject(projectId, { videoTaskIds: [...videoTaskIds] });
          const kieaiUrl = await pollVideoTask(taskId);
          const url = await persistVideoToGcs(kieaiUrl, projectId, index);
          videos[index] = url;
          videoTaskIds[index] = "";
          await storage.updateZvezdyProject(projectId, { videos: [...videos], videoTaskIds: [...videoTaskIds] });
          break;
        } catch (err: any) {
          console.warn(`[ZvezdyVideo ${index + 1}] attempt ${attempt} failed: ${err.message}`);
          if (attempt === MAX_RETRIES) videos[index] = `error:${err.message.slice(0, 80)}`;
          else await new Promise(r => setTimeout(r, 5000));
        }
      }

      completedCount++;
      await storage.updateZvezdyProductionStatus(projectId, {
        progress: Math.round((completedCount / totalVideos) * 90) + 5,
        currentStep: `Анимация видео (${completedCount}/${totalVideos})...`,
        videosGenerated: completedCount,
      });
    };

    const BATCH_SIZE = 3;
    for (let i = 0; i < validPairs.length; i += BATCH_SIZE) {
      if (isCancelled()) break;
      const batch = validPairs.slice(i, i + BATCH_SIZE).map(({ imageUrl, animationPrompt, index }) =>
        generateVideoWithRetry(imageUrl, animationPrompt, index)
      );
      await Promise.all(batch);
      if (i + BATCH_SIZE < validPairs.length) await new Promise(r => setTimeout(r, 2000));
    }

    const successCount = videos.filter(v => v && v.startsWith("http")).length;
    await storage.updateZvezdyProject(projectId, {
      videos,
      videoTaskIds,
      status: successCount > 0 ? "videos_ready" : "error",
    });
    await storage.updateZvezdyProductionStatus(projectId, {
      status: "done",
      progress: 100,
      currentStep: `Готово! ${successCount}/${totalVideos} клипов`,
      videosGenerated: successCount,
      videosDone: true,
    });
    console.log(`[ZvezdyVideos] Completed: ${successCount}/${totalVideos} videos`);
  } catch (e: any) {
    console.error("[ZvezdyVideos] Error:", e);
    await storage.updateZvezdyProject(projectId, { status: "error" });
    await storage.updateZvezdyProductionStatus(projectId, {
      status: "failed",
      error: e.message,
      currentStep: "Ошибка генерации видео",
    });
  }
}

async function assembleZvezdyVideoProcess(projectId: number, audioPathArg: string) {
  let audioPath = audioPathArg;
  const tempDir = `/tmp/zvezdy_assembly_${projectId}_${Date.now()}`;
  try {
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

    const project = await storage.getZvezdyProject(projectId);
    if (!project || !project.videos) {
      const msg = !project ? "Проект не найден" : "Видео не сгенерированы";
      console.error(`[ZvezdyAssemble] Missing data: ${msg}`);
      await storage.updateZvezdyProject(projectId, { status: "error" });
      await storage.updateZvezdyProductionStatus(projectId, { status: "failed", error: msg, currentStep: "Ошибка: " + msg });
      return;
    }

    // Resolve audio path — if it's a GCS proxy URL, download to local temp file
    if (audioPath.startsWith("/api/project-audio/")) {
      const audioFilename = audioPath.replace("/api/project-audio/", "");
      const localAudioPath = path.join(tempDir, `audio_${projectId}.mp3`);
      console.log(`[ZvezdyAssemble] Downloading audio from GCS: ${audioFilename}`);
      await downloadProjectAudio(audioFilename, localAudioPath);
      audioPath = localAudioPath;
    } else if (!fs.existsSync(audioPath)) {
      throw new Error(`Audio file not found: ${audioPath}`);
    }

    const timings = project.timings as any;
    const videoUrls = (project.videos as string[]) || [];
    let frames = timings?.frames || [];

    // Fallback: if no timing frames OR most non-first frames have zero start times → use uniform distribution
    // (frame[0] can legitimately have start=0, so we check frames 1+ only)
    const nonFirstZeroCount = frames.slice(1).filter((f: any) => !f.start || f.start === 0).length;
    const allZero = frames.length > 1 && nonFirstZeroCount >= Math.ceil((frames.length - 1) * 0.6);
    const needsFallbackFrames = frames.length === 0 || allZero;
    if (needsFallbackFrames) {
      console.warn(`[ZvezdyAssemble] ${allZero ? "All frames have zero timestamps" : "No timing frames"} — will use uniform fallback after ffprobe`);
    }

    console.log(`[ZvezdyAssemble] Project ${projectId}: ${frames.length} timing frames, ${videoUrls.length} videos, audio=${audioPath}`);

    const SOURCE_VIDEO_DURATION = 8.0; // Seedance videos are 8s
    const ANTICIPATORY = 0.3; // Cut 0.3s before next audio phrase for natural pacing
    const MIN_SEGMENT = 1.0;
    const MERGE_THRESHOLD = 0.8;
    const OUTPUT_FPS = 30;

    // Get actual audio duration via ffprobe (FIRST — needed for fallback frames)
    const audioDuration: number = await new Promise((resolve) => {
      (ffmpeg as any).ffprobe(audioPath, (err: any, meta: any) => {
        const fallbackDur = (timings?.totalDuration || frames[frames.length - 1]?.end || 60) + 1.5;
        if (err || !meta?.format?.duration) resolve(fallbackDur);
        else resolve(meta.format.duration as number);
      });
    });
    console.log(`[ZvezdyAssemble] Audio duration: ${audioDuration.toFixed(2)}s`);
    const totalDuration = audioDuration + 1.5;

    // Fallback: build uniform frames from video array when no timing data
    if (needsFallbackFrames) {
      const validVideoUrls = videoUrls.filter(u => u && !u.startsWith("error:") && u !== "");
      const nVideos = validVideoUrls.length;
      if (nVideos === 0) throw new Error("Нет видеоклипов для сборки");
      const segDur = audioDuration / nVideos;
      frames = validVideoUrls.map((_, i) => ({
        frameNumber: i + 1,
        text: "",
        start: i * segDur,
        end: Math.min((i + 1) * segDur, audioDuration),
        duration: segDur,
      }));
      // Reindex videoUrls to match validVideoUrls
      const reindexed = [...validVideoUrls];
      videoUrls.length = 0;
      reindexed.forEach(u => videoUrls.push(u));
      console.log(`[ZvezdyAssemble] Fallback: ${nVideos} videos, ${segDur.toFixed(2)}s each`);
    }

    // Build valid pairs with looping fallback (same as Stories)
    const validPairs: { videoUrl: string; duration: number; index: number; frameNumber: number; looped?: boolean }[] = [];
    let lastValidVideoUrl = "";
    for (let i = 0; i < frames.length; i++) {
      const videoUrl = videoUrls[i];
      const isValid = videoUrl && !videoUrl.startsWith("error:") && videoUrl !== "";
      if (isValid) {
        lastValidVideoUrl = videoUrl;
        validPairs.push({ videoUrl, duration: frames[i].duration, index: i, frameNumber: frames[i].frameNumber });
      } else if (lastValidVideoUrl) {
        console.warn(`[ZvezdyAssemble] Frame ${frames[i].frameNumber} missing — looping previous`);
        validPairs.push({ videoUrl: lastValidVideoUrl, duration: frames[i].duration, index: i, frameNumber: frames[i].frameNumber, looped: true });
      } else {
        console.warn(`[ZvezdyAssemble] Frame ${frames[i].frameNumber} — no video and no previous, skipping`);
      }
    }
    if (validPairs.length === 0) throw new Error("No valid video files to assemble");

    // Download all unique videos in parallel
    const uniqueUrlsToDownload = new Map<string, string>();
    for (const pair of validPairs) {
      const fullUrl = pair.videoUrl.startsWith("http") ? pair.videoUrl : `${getServerBaseUrl()}${pair.videoUrl}`;
      if (!uniqueUrlsToDownload.has(fullUrl)) {
        uniqueUrlsToDownload.set(fullUrl, path.join(tempDir, `source_${pair.index}.mp4`));
      }
    }
    await storage.updateZvezdyProductionStatus(projectId, { progress: 5, currentStep: `Скачивание видео (0/${uniqueUrlsToDownload.size})...` });
    let dlCount = 0;
    await Promise.all(Array.from(uniqueUrlsToDownload.entries()).map(async ([fullUrl, dlPath]) => {
      const resp = await fetch(fullUrl);
      if (!resp.ok) throw new Error(`Failed to download ${fullUrl} (HTTP ${resp.status})`);
      fs.writeFileSync(dlPath, Buffer.from(await resp.arrayBuffer()));
      dlCount++;
      await storage.updateZvezdyProductionStatus(projectId, {
        progress: 5 + Math.floor((dlCount / uniqueUrlsToDownload.size) * 20),
        currentStep: `Скачивание видео (${dlCount}/${uniqueUrlsToDownload.size})...`,
      });
    }));
    // Copy for looped frames
    for (const pair of validPairs) {
      const expectedPath = path.join(tempDir, `source_${pair.index}.mp4`);
      if (!fs.existsSync(expectedPath)) {
        const fullUrl = pair.videoUrl.startsWith("http") ? pair.videoUrl : `${getServerBaseUrl()}${pair.videoUrl}`;
        const sourcePath = Array.from(uniqueUrlsToDownload.entries()).find(([u]) => u === fullUrl)?.[1];
        if (sourcePath && fs.existsSync(sourcePath)) fs.copyFileSync(sourcePath, expectedPath);
      }
    }

    // Calculate per-clip segment durations with anticipatory cut + merge logic
    type ProcessedPair = typeof validPairs[0] & { segStart: number; segEnd: number; segDur: number };
    const processingPairs: ProcessedPair[] = [];
    {
      let j = 0;
      while (j < validPairs.length) {
        const pair = validPairs[j];
        const frame = frames[pair.index];
        const nextPair = j + 1 < validPairs.length ? validPairs[j + 1] : null;
        const nextFrame = nextPair ? frames[nextPair.index] : null;
        const isLastPair = !nextPair;
        const nextIsLastPair = nextPair && (j + 2 >= validPairs.length);
        const segStart = Math.max(0, frame.start - ANTICIPATORY);
        const segEnd = nextFrame
          ? Math.max(segStart + MIN_SEGMENT, nextFrame.start - ANTICIPATORY)
          : Math.max(frame.end, totalDuration);
        const rawDur = segEnd - segStart;
        const canMerge = rawDur < MERGE_THRESHOLD && nextPair && !isLastPair && !nextIsLastPair;
        if (canMerge) {
          const nextNextPair = j + 2 < validPairs.length ? validPairs[j + 2] : null;
          const nextNextFrame = nextNextPair ? frames[nextNextPair.index] : null;
          const mergedEnd = nextNextFrame
            ? Math.max(segStart + MIN_SEGMENT, nextNextFrame.start - ANTICIPATORY)
            : Math.max(frames[nextPair.index].end, totalDuration);
          const mergedDur = Math.max(MIN_SEGMENT, mergedEnd - segStart);
          console.log(`[ZvezdyAssemble] Merging frame ${pair.frameNumber} (${rawDur.toFixed(1)}s) with ${nextPair.frameNumber} → ${mergedDur.toFixed(1)}s`);
          processingPairs.push({ ...pair, segStart, segEnd: mergedEnd, segDur: mergedDur });
          j += 2;
        } else {
          processingPairs.push({ ...pair, segStart, segEnd, segDur: Math.max(MIN_SEGMENT, rawDur) });
          j++;
        }
      }
    }

    // Frame-accurate duration snapping (Bresenham-style error distribution)
    {
      let accumulatedError = 0;
      for (const pair of processingPairs) {
        const idealFrames = pair.segDur * OUTPUT_FPS + accumulatedError;
        const roundedFrames = Math.round(idealFrames);
        accumulatedError = idealFrames - roundedFrames;
        const oldDur = pair.segDur;
        pair.segDur = roundedFrames / OUTPUT_FPS;
        (pair as any).exactFrames = roundedFrames;
        if (Math.abs(oldDur - pair.segDur) > 0.001) {
          console.log(`[ZvezdyAssemble] Frame ${pair.index + 1}: ${oldDur.toFixed(3)}s → ${roundedFrames}fr = ${pair.segDur.toFixed(3)}s (drift=${(accumulatedError * 1000 / OUTPUT_FPS).toFixed(1)}ms)`);
        }
      }
      const totalClipDur = processingPairs.reduce((s, p) => s + p.segDur, 0);
      console.log(`[ZvezdyAssemble] Total clip duration after frame-snap: ${totalClipDur.toFixed(3)}s (target: ${totalDuration.toFixed(3)}s, diff: ${((totalClipDur - totalDuration) * 1000).toFixed(1)}ms)`);
    }

    // FFmpeg timeout helper
    const runFfmpegWithTimeout = (cmd: any, timeoutMs: number): Promise<void> =>
      new Promise<void>((resolve, reject) => {
        let done = false;
        const timer = setTimeout(() => { if (!done) { done = true; try { cmd.kill("SIGKILL"); } catch {} reject(new Error(`FFmpeg timeout after ${timeoutMs / 1000}s`)); } }, timeoutMs);
        cmd.on("end", () => { if (!done) { done = true; clearTimeout(timer); resolve(); } })
           .on("error", (err: any) => { if (!done) { done = true; clearTimeout(timer); reject(err); } })
           .run();
      });

    // Probe actual video duration of a downloaded file
    const probeVideoDuration = (filePath: string): Promise<number> =>
      new Promise((resolve) => {
        (ffmpeg as any).ffprobe(filePath, (err: any, meta: any) => {
          if (err || !meta?.format?.duration) {
            console.warn(`[ZvezdyAssemble] ffprobe failed for ${path.basename(filePath)}, using default ${SOURCE_VIDEO_DURATION}s`);
            resolve(SOURCE_VIDEO_DURATION);
          } else {
            resolve(meta.format.duration as number);
          }
        });
      });

    // Trim each clip — slow-mo if segment > actual source duration, else hard cut
    const processTrimTask = async (pair: ProcessedPair): Promise<void> => {
      const { segStart, segDur: segmentDuration } = pair;
      const exactFrames = (pair as any).exactFrames as number;
      const exactDur = exactFrames / OUTPUT_FPS;
      const downloadPath = path.join(tempDir, `source_${pair.index}.mp4`);
      const trimmedPath = path.join(tempDir, `trimmed_${pair.index}.mp4`);

      const actualClipDuration = await probeVideoDuration(downloadPath);
      const needsSlowMo = segmentDuration > actualClipDuration;
      const slowFactor = needsSlowMo ? exactDur / actualClipDuration : 1.0;
      console.log(`[ZvezdyAssemble] Frame ${pair.index + 1}: ${exactDur.toFixed(3)}s (${exactFrames}fr) clip=${actualClipDuration.toFixed(2)}s${needsSlowMo ? ` [slowmo x${slowFactor.toFixed(2)}]` : ""}${pair.looped ? " [looped]" : ""}`);

      const vFilter = needsSlowMo
        ? `[0:v]setpts=${slowFactor.toFixed(6)}*(PTS-STARTPTS)[outv]`
        : `[0:v]setpts=PTS-STARTPTS[outv]`;
      const cmd = ffmpeg(downloadPath)
        .input("anullsrc=r=44100:cl=stereo")
        .inputOptions(["-f", "lavfi", "-t", exactDur.toFixed(6)])
        .complexFilter([vFilter, `[1:a]aresample=44100[outa]`])
        .outputOptions([
          "-map", "[outv]", "-map", "[outa]",
          "-c:v", "libx264", "-c:a", "aac",
          "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-r", String(OUTPUT_FPS),
          "-frames:v", String(exactFrames),
        ])
        .output(trimmedPath);
      await runFfmpegWithTimeout(cmd, needsSlowMo ? 600000 : 300000);
    };

    const TRIM_CONCURRENCY = 3;
    let trimDone = 0;
    for (let batchStart = 0; batchStart < processingPairs.length; batchStart += TRIM_CONCURRENCY) {
      const batch = processingPairs.slice(batchStart, batchStart + TRIM_CONCURRENCY);
      await Promise.all(batch.map(pair => processTrimTask(pair)));
      trimDone += batch.length;
      await storage.updateZvezdyProductionStatus(projectId, {
        progress: 25 + Math.floor((trimDone / processingPairs.length) * 47),
        currentStep: `Обрезка ${trimDone}/${processingPairs.length} клипов...`,
      });
    }

    // Stream-copy concat
    const fileListContent = processingPairs.map(({ index }) => `file '${path.join(tempDir, `trimmed_${index}.mp4`)}'`).join("\n");
    const fileListPath = path.join(tempDir, "filelist.txt");
    fs.writeFileSync(fileListPath, fileListContent);
    const combinedPath = path.join(tempDir, "combined.mp4");
    await storage.updateZvezdyProductionStatus(projectId, { progress: 72, currentStep: `Склейка ${processingPairs.length} клипов...` });
    await runFfmpegWithTimeout(
      ffmpeg().input(fileListPath).inputOptions(["-f", "concat", "-safe", "0"])
        .outputOptions(["-c", "copy", "-movflags", "+faststart"]).output(combinedPath),
      5 * 60 * 1000
    );

    // Final pass: fade-in/out + vignette + audio mix
    const finalPath = path.join(tempDir, "final.mp4");
    const globalFadeIn = 0.7;
    const globalFadeOut = Math.max(0, audioDuration);
    const videoPostFilter = `fade=in:st=0:d=${globalFadeIn},fade=out:st=${globalFadeOut.toFixed(2)}:d=0.7,vignette=angle=PI/5`;
    await storage.updateZvezdyProductionStatus(projectId, { progress: 83, currentStep: "Наложение аудио и финальная обработка..." });

    const parseFfmpegTimemark = (tm: string): number => {
      const p = tm.split(":"); return p.length !== 3 ? 0 : parseFloat(p[0]) * 3600 + parseFloat(p[1]) * 60 + parseFloat(p[2]);
    };
    let lastProgUpdate = Date.now();
    const onProgress = (prog: any) => {
      if (Date.now() - lastProgUpdate < 2000 || !prog.timemark) return;
      lastProgUpdate = Date.now();
      const ratio = Math.min(parseFfmpegTimemark(prog.timemark) / totalDuration, 0.99);
      storage.updateZvezdyProductionStatus(projectId, { progress: Math.floor(86 + ratio * 12), currentStep: `Финальная обработка... ${Math.floor(ratio * 100)}%` }).catch(() => {});
    };

    try {
      await runFfmpegWithTimeout(
        ffmpeg().input(combinedPath).input(audioPath)
          .outputOptions([
            "-filter_complex", `[0:v]${videoPostFilter}[outv];[0:a]volume=0.5[amb];[1:a]volume=1.0[vo];[amb][vo]amix=inputs=2:duration=first:dropout_transition=1[outa]`,
            "-map", "[outv]", "-map", "[outa]",
            "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23",
            "-c:a", "aac", "-b:a", "192k",
            "-t", (audioDuration + 0.5).toFixed(3), "-movflags", "+faststart",
          ])
          .output(finalPath).on("progress", onProgress),
        10 * 60 * 1000
      );
    } catch {
      console.warn("[ZvezdyAssemble] Ambient mix failed, falling back to voiceover only");
      await runFfmpegWithTimeout(
        ffmpeg().input(combinedPath).input(audioPath)
          .outputOptions([
            "-vf", videoPostFilter,
            "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23",
            "-c:a", "aac", "-b:a", "192k",
            "-t", (audioDuration + 0.5).toFixed(3),
            "-map", "0:v:0", "-map", "1:a:0", "-movflags", "+faststart",
          ])
          .output(finalPath).on("progress", onProgress),
        10 * 60 * 1000
      );
    }

    await storage.updateZvezdyProductionStatus(projectId, { progress: 97, currentStep: "Загрузка в облако..." });
    const fileSizeMB = (fs.statSync(finalPath).size / (1024 * 1024)).toFixed(1);
    const finalFilename = `zvezdy_${projectId}_${Date.now()}_final.mp4`;
    const gcsVideoUrl = await uploadProjectVideo(finalPath, finalFilename);
    try { fs.rmSync(tempDir, { recursive: true }); } catch {}

    await storage.updateZvezdyProject(projectId, { status: "completed", finalVideo: gcsVideoUrl });
    await storage.updateZvezdyProductionStatus(projectId, { status: "done", progress: 100, currentStep: `Готово! ${fileSizeMB} MB` });
    console.log(`[ZvezdyAssemble] Done: ${gcsVideoUrl} (${fileSizeMB} MB)`);
  } catch (e: any) {
    try { fs.rmSync(tempDir, { recursive: true }); } catch {}
    console.error("[ZvezdyAssemble] Error:", e);
    await storage.updateZvezdyProject(projectId, { status: "error" });
    await storage.updateZvezdyProductionStatus(projectId, {
      status: "failed",
      error: e.message,
      currentStep: "Ошибка сборки",
    });
  }
}
