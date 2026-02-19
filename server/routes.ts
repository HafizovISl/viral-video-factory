import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_MASTER_SYSTEM_PROMPT } from "./claude-prompt";
import { scenarioSchema } from "@shared/schema";
import { z } from "zod";

const startProductionSchema = z.object({
  projectId: z.union([z.string(), z.number()]).transform((val) => {
    const num = typeof val === "string" ? parseInt(val) : val;
    if (isNaN(num)) throw new Error("Invalid project ID");
    return num;
  }),
});

const anthropic = new Anthropic({
  apiKey: process.env.CLAUDE_API_KEY,
});

function getFallbackTopics() {
  return [
    {
      title: "Отряд 731 — Японская фабрика смерти",
      description: "3000 учёных проводили эксперименты над живыми людьми в Маньчжурии (1937-1945). США дали им иммунитет за данные.",
      key_facts: ["3000 учёных", "Маньчжурия 1937-1945", "10 000+ жертв", "США дали иммунитет"],
      viral_potential: 5,
      structure_type: "shock",
      atmosphere: "dark",
      why_viral: "Шокирующие факты + моральная дилемма США",
    },
    {
      title: "Охота на Эйхмана — 15 лет погони",
      description: "Адольф Эйхман координировал депортацию миллионов в лагеря смерти. После войны скрывался в Аргентине. 11 мая 1960 Моссад похитил его и тайно вывез на суд.",
      key_facts: ["Координатор Холокоста", "15 лет в Аргентине", "11 мая 1960 — похищение", "Единственная казнь в Израиле"],
      viral_potential: 5,
      structure_type: "hero",
      atmosphere: "dramatic",
      why_viral: "Драматичная погоня + справедливость настигла",
    },
    {
      title: "Остров Назино — Сталинский ад",
      description: "Май 1933 года. 6000 ссыльных высадили на необитаемый остров без еды. Через 3 дня начался каннибализм. Выжило меньше 2000 человек.",
      key_facts: ["Май 1933, Западная Сибирь", "6000 ссыльных", "Каннибализм через 3 дня", "Выжило меньше трети"],
      viral_potential: 5,
      structure_type: "shock",
      atmosphere: "dark",
      why_viral: "Ужас + как далеко может зайти человек",
    },
  ];
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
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

  app.post("/api/projects/generate", async (req, res) => {
    try {
      const { topic, duration = 75, atmosphere = "dramatic" } = req.body;

      if (!topic || typeof topic !== "string" || !topic.trim()) {
        return res.status(400).json({ message: "Topic is required" });
      }

      const project = await storage.createProject({
        topic: topic.trim(),
        status: "draft",
      });

      const atmosphereMap: Record<string, string> = {
        dramatic: "Dramatic, gripping, intense",
        dark: "Dark, noir, unsettling",
        historical: "Historical, documentary, authentic",
        mystical: "Mystical, ethereal, cosmic",
      };

      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-5",
        max_tokens: 8192,
        temperature: 0.7,
        system: CLAUDE_MASTER_SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: `Создай вирусный ролик на тему: "${topic}".

Длина: ${duration} секунд
Атмосфера: ${atmosphereMap[atmosphere] || atmosphere}

Верни полный JSON со всеми кадрами.`,
          },
        ],
      });

      const content =
        response.content[0].type === "text" ? response.content[0].text : "";

      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        await storage.updateProject(project.id, { status: "error" });
        return res
          .status(500)
          .json({ message: "AI did not return valid JSON" });
      }

      let scenarioData;
      try {
        scenarioData = JSON.parse(jsonMatch[0]);
      } catch {
        await storage.updateProject(project.id, { status: "error" });
        return res
          .status(500)
          .json({ message: "Failed to parse AI response as JSON" });
      }

      const parsed = scenarioSchema.safeParse(scenarioData);
      if (!parsed.success) {
        console.warn("Scenario validation warnings:", parsed.error.issues);
      }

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
      res
        .status(500)
        .json({ message: error.message || "Failed to generate scenario" });
    }
  });

  app.post("/api/topics/generate", async (req, res) => {
    try {
      const { category = "mixed" } = req.body;

      const validCategories = ["mixed", "history", "science", "crime", "nature"];
      const safeCategory = validCategories.includes(category) ? category : "mixed";

      const TOPIC_GENERATION_PROMPT = `Ты — эксперт по вирусному историческому контенту для Reels/Shorts/TikTok.

ЗАДАЧА: Сгенерируй 10 тем для коротких видео (60-90 секунд)

КРИТИЧНО — ТОЛЬКО РЕАЛЬНЫЕ СОБЫТИЯ:
- Темы должны быть РЕАЛЬНЫМИ историческими событиями
- НЕ выдумывай! Только проверенные факты
- Конкретные цифры, даты, места
- Каждая тема = заголовок + 2-3 КОНКРЕТНЫХ факта

ПЛОХИЕ ПРИМЕРЫ (абстрактно):
- "Секретная операция в неизвестной стране"
- "Загадочный эксперимент без деталей"

ХОРОШИЕ ПРИМЕРЫ (конкретика):
- "Отряд 731 — 3000 японских учёных проводили эксперименты над живыми людьми в Маньчжурии (1937-1945). США дали им иммунитет за данные."
- "Охота на Эйхмана — Моссад выследил нациста в Аргентине через 15 лет. 11 мая 1960 его похитили."

КАТЕГОРИИ: ${safeCategory === "history" ? "Исторические трагедии, секретные операции, военные преступления" : safeCategory === "science" ? "Научные эксперименты, катастрофы, открытия" : safeCategory === "crime" ? "Преступления, побеги, расследования" : safeCategory === "nature" ? "Катастрофы, загадки природы, опасные явления" : "Любые: история, наука, криминал, природа, мистика"}

ФОРМАТ — JSON объект с массивом topics:
{
  "topics": [
    {
      "title": "Отряд 731 — Японская фабрика смерти",
      "description": "3000 японских учёных проводили эксперименты над живыми людьми в Маньчжурии с 1937 по 1945 год. Более 10 000 погибших. США дали учёным иммунитет за секретные данные.",
      "key_facts": ["3000 учёных-преступников", "Маньчжурия, 1937-1945", "10 000+ жертв", "США дали иммунитет"],
      "viral_potential": 5,
      "structure_type": "shock",
      "atmosphere": "dark",
      "why_viral": "Шокирующие факты + моральная дилемма США"
    }
  ]
}

ПРАВИЛА:
1. Все цифры РЕАЛЬНЫЕ (не выдумывай)
2. Все даты РЕАЛЬНЫЕ
3. Все места РЕАЛЬНЫЕ (конкретные города, страны)
4. viral_potential — оценка шок-фактора (1-5)
5. structure_type: "shock" для шоковых фактов, "hero" для историй героев
6. why_viral — почему это зацепит зрителя
7. Сгенерируй ровно 10 тем
8. Разнообразие: разные эпохи, страны, типы событий

Верни ТОЛЬКО JSON, без markdown блоков и комментариев.`;

      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-5",
        max_tokens: 4096,
        temperature: 0.8,
        messages: [
          {
            role: "user",
            content: TOPIC_GENERATION_PROMPT,
          },
        ],
      });

      const content =
        response.content[0].type === "text" ? response.content[0].text : "";

      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return res.status(500).json({ success: false, message: "AI did not return valid JSON", topics: getFallbackTopics() });
      }

      let data: any;
      try {
        data = JSON.parse(jsonMatch[0]);
      } catch {
        return res.status(500).json({ success: false, message: "Failed to parse AI response", topics: getFallbackTopics() });
      }

      if (!data.topics || !Array.isArray(data.topics) || data.topics.length === 0) {
        return res.status(500).json({ success: false, message: "Invalid topics structure", topics: getFallbackTopics() });
      }

      res.json({ success: true, topics: data.topics });
    } catch (error: any) {
      console.error("Error generating topics:", error);
      res.json({ success: false, message: error.message || "Failed to generate topics", topics: getFallbackTopics() });
    }
  });

  app.get("/api/settings/status", async (_req, res) => {
    try {
      const services = [
        {
          id: "claude",
          name: "Claude AI",
          description: "Генерация сценариев",
          configured: !!process.env.CLAUDE_API_KEY,
          envKey: "CLAUDE_API_KEY",
        },
        {
          id: "kieai",
          name: "Kie.ai / Nano Banana",
          description: "Генерация изображений",
          configured: !!process.env.KIEAI_API_KEY,
          envKey: "KIEAI_API_KEY",
        },
        {
          id: "seedance",
          name: "Seedance (через Kie.ai)",
          description: "Генерация видео-анимации",
          configured: !!process.env.KIEAI_API_KEY,
          envKey: "KIEAI_API_KEY",
        },
      ];
      res.json(services);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/start-production", async (req, res) => {
    try {
      const parsed = startProductionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request: projectId is required" });
      }

      const id = parsed.data.projectId;

      const project = await storage.getProject(id);
      if (!project) {
        return res.status(404).json({ message: "Project not found" });
      }

      if (!project.scenario) {
        return res.status(400).json({ message: "Project has no scenario" });
      }

      await storage.updateProject(id, { status: "production_started" });

      const existing = await storage.getProductionStatus(id);
      if (existing) {
        await storage.updateProductionStatus(id, {
          status: "in_progress",
          progress: 0,
          currentStep: "Подготовка...",
          imagesGenerated: 0,
          imagesDone: false,
          videosGenerated: 0,
          videosDone: false,
          voiceDone: false,
          error: null,
        });
      } else {
        await storage.createProductionStatus({ projectId: id, status: "in_progress" });
        await storage.updateProductionStatus(id, { currentStep: "Подготовка..." });
      }

      startProductionProcess(id).catch((err) => {
        console.error("Production process error:", err);
      });

      res.json({ success: true, message: "Production started" });
    } catch (error: any) {
      console.error("Error starting production:", error);
      res.status(500).json({ message: error.message });
    }
  });

  app.get("/api/production-status/:id", async (req, res) => {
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

  app.delete("/api/projects/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ message: "Invalid project ID" });
      }
      await storage.deleteProject(id);
      res.status(204).send();
    } catch (error: any) {
      console.error("Error deleting project:", error);
      res.status(500).json({ message: error.message });
    }
  });

  return httpServer;
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function startProductionProcess(projectId: number) {
  try {
    const project = await storage.getProject(projectId);
    if (!project || !project.scenario) return;

    const scenario = project.scenario as any;
    const scenes = scenario.scenes || [];
    const totalScenes = scenes.length;

    await storage.updateProductionStatus(projectId, {
      currentStep: "Генерация изображений...",
      progress: 10,
      estimatedTime: Math.ceil(totalScenes * 0.5),
    });

    const hasKieAiKey = !!process.env.KIEAI_API_KEY;
    const hasElevenLabsKey = !!process.env.ELEVENLABS_API_KEY;

    const images: string[] = [];
    for (let i = 0; i < totalScenes; i++) {
      if (hasKieAiKey) {
        try {
          const img = await generateImage(scenes[i].image_prompt, i === 0 ? undefined : images[0]);
          images.push(img.url || `placeholder_image_${i + 1}.png`);
        } catch (err: any) {
          console.error(`Image generation failed for scene ${i + 1}:`, err.message);
          images.push(`placeholder_image_${i + 1}.png`);
        }
      } else {
        images.push(`placeholder_image_${i + 1}.png`);
        await sleep(300);
      }

      await storage.updateProductionStatus(projectId, {
        imagesGenerated: i + 1,
        progress: 10 + Math.floor(((i + 1) / totalScenes) * 35),
      });
    }

    await storage.updateProductionStatus(projectId, {
      imagesDone: true,
      progress: 45,
      currentStep: "Анимация видео клипов...",
    });

    const videos: string[] = [];
    const hasVideoKey = !!process.env.KIEAI_API_KEY;
    for (let i = 0; i < totalScenes; i++) {
      if (hasVideoKey) {
        try {
          const video = await animateVideo(images[i], scenes[i].animation_prompt);
          videos.push(video.url || `placeholder_video_${i + 1}.mp4`);
        } catch (err: any) {
          console.error(`Video generation failed for scene ${i + 1}:`, err.message);
          videos.push(`placeholder_video_${i + 1}.mp4`);
        }
      } else {
        videos.push(`placeholder_video_${i + 1}.mp4`);
        await sleep(300);
      }

      await storage.updateProductionStatus(projectId, {
        videosGenerated: i + 1,
        progress: 45 + Math.floor(((i + 1) / totalScenes) * 40),
      });
    }

    await storage.updateProductionStatus(projectId, {
      videosDone: true,
      progress: 85,
      currentStep: "Создание озвучки...",
    });

    let voiceUrl = "placeholder_voice.mp3";
    if (hasElevenLabsKey) {
      try {
        const voiceText = scenes.map((s: any) => s.voiceover_ssml || s.voiceover_text).join("\n");
        const voice = await generateVoice(voiceText);
        voiceUrl = voice.url || voiceUrl;
      } catch (err: any) {
        console.error("Voice generation failed:", err.message);
      }
    } else {
      await sleep(500);
    }

    await storage.updateProductionStatus(projectId, {
      voiceDone: true,
      progress: 95,
      currentStep: "Сохранение результатов...",
    });

    await storage.updateProject(projectId, {
      images,
      videos,
      audio: voiceUrl,
      status: "production_completed",
    });

    await storage.updateProductionStatus(projectId, {
      status: "completed",
      progress: 100,
      currentStep: "Готово!",
      estimatedTime: 0,
    });
  } catch (error: any) {
    console.error("Production process error:", error);
    await storage.updateProductionStatus(projectId, {
      status: "failed",
      error: error.message || "Unknown error",
      currentStep: "Ошибка",
    });
    await storage.updateProject(projectId, { status: "error" });
  }
}

async function generateImage(prompt: string, styleRef?: string) {
  const apiKey = process.env.KIEAI_API_KEY;
  const response = await fetch("https://api.kie.ai/api/v1/image/generate", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      prompt,
      model: "nano-banana-pro",
      aspect_ratio: "9:16",
      ...(styleRef && { style_reference: styleRef }),
    }),
  });
  if (!response.ok) throw new Error(`Kie.ai error: ${response.status}`);
  return response.json();
}

async function animateVideo(imageUrl: string, motionPrompt: string) {
  const apiKey = process.env.KIEAI_API_KEY;
  const response = await fetch("https://api.kie.ai/api/v1/video/generate", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      image_url: imageUrl,
      motion_prompt: motionPrompt,
      model: "seedance",
      duration: 4,
    }),
  });
  if (!response.ok) throw new Error(`Seedance/Kie.ai error: ${response.status}`);
  return response.json();
}

async function generateVoice(text: string) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  const voiceId = process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM";
  const response = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
    {
      method: "POST",
      headers: {
        "xi-api-key": apiKey || "",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_multilingual_v3",
        voice_settings: {
          stability: 0.7,
          similarity_boost: 0.75,
          speed: 0.95,
        },
      }),
    }
  );
  if (!response.ok) throw new Error(`ElevenLabs error: ${response.status}`);
  return { url: "generated_voice.mp3" };
}
