import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_MASTER_SYSTEM_PROMPT } from "./claude-prompt";
import { scenarioSchema } from "@shared/schema";
import { z } from "zod";
import {
  generateImage,
  generateVideo,
  generateVoiceover,
  checkCredits,
  runConcurrent,
  type VideoModel,
} from "./kieai";

const cancelledProjects = new Set<number>();

const projectIdSchema = z.object({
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
        max_tokens: 16384,
        temperature: 0.7,
        system: CLAUDE_MASTER_SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: `Создай вирусный ролик на тему: "${topic}".

Длина: ${duration} секунд
Атмосфера: ${atmosphereMap[atmosphere] || atmosphere}

ВАЖНО: Верни ТОЛЬКО чистый JSON без markdown, без \`\`\`json, без комментариев. Начни сразу с { и закончи }.`,
          },
        ],
      });

      const content =
        response.content[0].type === "text" ? response.content[0].text : "";

      console.log(`[Scenario] Claude response length: ${content.length} chars, stop_reason: ${response.stop_reason}`);

      if (response.stop_reason === "end_turn" && content.length === 0) {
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
        console.error("[Scenario] Truncated response? stop_reason:", response.stop_reason);
        if (response.stop_reason === "max_tokens") {
          console.error("[Scenario] Response was truncated by max_tokens limit!");
        }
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

      const existingProjects = await storage.getProjects();
      const usedTopics = existingProjects
        .map((p) => p.topic)
        .filter(Boolean);
      const usedTopicsBlock = usedTopics.length > 0
        ? `\n\nЗАПРЕЩЁННЫЕ ТЕМЫ (уже использованы, НЕ предлагай их и похожие):\n${usedTopics.map((t) => `- "${t}"`).join("\n")}`
        : "";

      const eraPool = [
        "Древний мир (до 500 н.э.): Египет, Рим, Греция, Персия, Китай, Индия",
        "Средневековье (500-1500): Крестовые походы, чума, Византия, викинги, монголы",
        "Новое время (1500-1800): Великие географические открытия, колонизация, революции, пиратство",
        "XIX век (1800-1900): Наполеон, промышленная революция, Гражданская война в США, колониализм",
        "Начало XX века (1900-1945): Мировые войны, революции, эпидемии, тоталитаризм",
        "Холодная война (1945-1991): Шпионаж, космическая гонка, секретные операции, ядерные инциденты",
        "Современность (1991-наши дни): Техногенные катастрофы, преступления, научные открытия",
      ];

      const regionPool = [
        "Россия и СССР", "Европа", "США и Америка", "Азия и Ближний Восток",
        "Африка", "Океания и Австралия", "Латинская Америка", "Арктика и Антарктика",
      ];

      const themePool = [
        "секретные эксперименты над людьми", "загадочные исчезновения", "невероятные побеги",
        "катастрофы по вине человека", "массовые отравления", "подземные города и бункеры",
        "забытые геноциды", "аномальные природные явления", "серийные убийцы",
        "радиационные инциденты", "подводные катастрофы", "авиакатастрофы с загадками",
        "эпидемии и пандемии", "пиратство и морские битвы", "секретное оружие",
        "промышленные катастрофы", "провалы спецслужб", "культы и секты",
        "каннибализм и выживание", "фальсификации и подделки", "вулканы и землетрясения",
        "тюремные бунты", "дети-маугли и изоляция", "ядерные аварии",
        "медицинские ужасы прошлого", "необъяснимые массовые смерти", "секретные тюрьмы",
        "животные-убийцы", "космические инциденты", "отравители и яды в истории",
        "затонувшие корабли", "осады и блокады", "массовая паника и истерия",
        "биологическое оружие", "заброшенные города", "экстремальный каннибализм при выживании",
      ];

      const shuffled = <T>(arr: T[]): T[] => {
        const copy = [...arr];
        for (let i = copy.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
      };

      const selectedEras = shuffled(eraPool).slice(0, 3);
      const selectedRegions = shuffled(regionPool).slice(0, 4);
      const selectedThemes = shuffled(themePool).slice(0, 6);
      const randomSeed = Math.floor(Math.random() * 1000000);

      const TOPIC_GENERATION_PROMPT = `Ты — эксперт по вирусному историческому контенту для Reels/Shorts/TikTok.

ЗАДАЧА: Сгенерируй 10 УНИКАЛЬНЫХ тем для коротких видео (60-90 секунд)

Seed: ${randomSeed}

ФОКУС НА ЭПОХИ (выбери минимум по 2 темы из каждой):
${selectedEras.map((e) => `- ${e}`).join("\n")}

ФОКУС НА РЕГИОНЫ (задействуй минимум 3):
${selectedRegions.map((r) => `- ${r}`).join("\n")}

ТЕМАТИЧЕСКИЕ НАПРАВЛЕНИЯ (используй как вдохновение):
${selectedThemes.map((t) => `- ${t}`).join("\n")}

КРИТИЧНО — ТОЛЬКО РЕАЛЬНЫЕ СОБЫТИЯ:
- Темы должны быть РЕАЛЬНЫМИ историческими событиями
- НЕ выдумывай! Только проверенные факты
- Конкретные цифры, даты, места
- Каждая тема = заголовок + 2-3 КОНКРЕТНЫХ факта
- МАЛОИЗВЕСТНЫЕ факты ценятся выше! Избегай банальных и часто упоминаемых тем
- НИКАКОГО повторения: Тунгусский метеорит, Титаник, Чернобыль, перевал Дятлова — это слишком популярно, ищи редкие темы

ПЛОХИЕ ПРИМЕРЫ (абстрактно, банально):
- "Секретная операция в неизвестной стране"
- "Загадочный эксперимент без деталей"
- "Титаник — крушение корабля" (слишком избито)

КАТЕГОРИИ: ${safeCategory === "history" ? "Исторические трагедии, секретные операции, военные преступления" : safeCategory === "science" ? "Научные эксперименты, катастрофы, открытия" : safeCategory === "crime" ? "Преступления, побеги, расследования" : safeCategory === "nature" ? "Катастрофы, загадки природы, опасные явления" : "Любые: история, наука, криминал, природа, мистика"}
${usedTopicsBlock}

ФОРМАТ — JSON объект с массивом topics:
{
  "topics": [
    {
      "title": "Краткий цепляющий заголовок",
      "description": "2-3 предложения с конкретными фактами, цифрами, датами",
      "key_facts": ["факт 1 с цифрой", "факт 2 с датой", "факт 3 с местом", "шокирующий факт"],
      "viral_potential": 5,
      "structure_type": "shock",
      "atmosphere": "dark",
      "why_viral": "Почему это зацепит зрителя"
    }
  ]
}

ПРАВИЛА:
1. Все цифры РЕАЛЬНЫЕ (не выдумывай)
2. Все даты РЕАЛЬНЫЕ
3. Все места РЕАЛЬНЫЕ (конкретные города, страны)
4. viral_potential — оценка шок-фактора (1-5)
5. structure_type: "shock" для шоковых фактов, "hero" для историй героев
6. atmosphere: "dark", "mysterious", "tense", "inspiring", "absurd"
7. why_viral — почему это зацепит зрителя
8. Сгенерируй ровно 10 тем
9. МАКСИМАЛЬНОЕ разнообразие: разные эпохи, страны, типы событий
10. Предпочитай МАЛОИЗВЕСТНЫЕ, но реальные и шокирующие события

Верни ТОЛЬКО JSON, без markdown блоков и комментариев.`;

      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-5",
        max_tokens: 4096,
        temperature: 1.0,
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
          id: "kieai",
          name: "Kie.ai (Nano Banana)",
          description: "Генерация изображений",
          configured: hasKieKey,
          envKey: "KIEAI_API_KEY",
        },
        {
          id: "kling",
          name: "Kie.ai (Kling 2.6)",
          description: "Анимация видео — высокое качество",
          configured: hasKieKey,
          envKey: "KIEAI_API_KEY",
        },
        {
          id: "seedance",
          name: "Kie.ai (Seedance 1.5)",
          description: "Анимация видео — плавная анимация",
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
      const project = await storage.getProject(id);

      if (!project) {
        return res.status(404).json({ message: "Project not found" });
      }

      if (!project.scenario) {
        return res.status(400).json({ message: "Project has no scenario" });
      }

      if (!process.env.KIEAI_API_KEY) {
        return res.status(400).json({ message: "KIEAI_API_KEY not configured" });
      }

      await storage.updateProject(id, { status: "images_generating" });

      const existing = await storage.getProductionStatus(id);
      if (existing) {
        await storage.updateProductionStatus(id, {
          status: "generating_images",
          progress: 0,
          currentStep: "Подготовка к генерации изображений...",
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

  app.post("/api/generate-videos", async (req, res) => {
    try {
      const parsed = projectIdSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request: projectId is required" });
      }

      const id = parsed.data.projectId;
      const videoModel: VideoModel = req.body.videoModel === "seedance" ? "seedance" : "kling";
      const project = await storage.getProject(id);

      if (!project) {
        return res.status(404).json({ message: "Project not found" });
      }

      if (!project.images || project.images.length === 0) {
        return res.status(400).json({ message: "Project has no images - generate images first" });
      }

      if (!process.env.KIEAI_API_KEY) {
        return res.status(400).json({ message: "KIEAI_API_KEY not configured" });
      }

      const modelLabel = videoModel === "kling" ? "Kling 2.6" : "Seedance 1.5";
      await storage.updateProject(id, { status: "videos_generating" });

      await storage.updateProductionStatus(id, {
        status: "generating_videos",
        progress: 0,
        currentStep: `Подготовка к анимации видео (${modelLabel})...`,
        videosGenerated: 0,
        videosDone: false,
        error: null,
      });

      generateVideosProcess(id, videoModel).catch((err) => {
        console.error("Video generation process error:", err);
      });

      res.json({ success: true, message: "Video generation started", model: videoModel });
    } catch (error: any) {
      console.error("Error starting video generation:", error);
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
      let newStatus = "scenario_ready";
      if (previousStatus === "videos_generating" && project.images && project.images.length > 0) {
        newStatus = "images_ready";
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

async function generateImagesProcess(projectId: number) {
  try {
    cancelledProjects.delete(projectId);

    const project = await storage.getProject(projectId);
    if (!project || !project.scenario) return;

    const scenario = project.scenario as any;
    const scenes = scenario.scenes || [];
    const totalScenes = scenes.length;

    await storage.updateProductionStatus(projectId, {
      currentStep: `Генерация изображений (0/${totalScenes})...`,
      progress: 5,
      estimatedTime: Math.ceil(totalScenes * 0.3),
    });

    const images: string[] = new Array(totalScenes).fill("");
    let completedCount = 0;

    const isCancelled = () => cancelledProjects.has(projectId);

    const tasks = scenes.map((scene: any, i: number) => async () => {
      if (isCancelled()) return;
      try {
        const url = await generateImage(scene.image_prompt, "9:16");
        images[i] = url;
        console.log(`[Image ${i + 1}/${totalScenes}] Done: ${url.substring(0, 60)}...`);
      } catch (err: any) {
        console.error(`[Image ${i + 1}/${totalScenes}] Failed:`, err.message);
        images[i] = `error:${err.message}`;
      }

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

    await runConcurrent(tasks, 3, 30000, isCancelled);

    if (isCancelled()) {
      console.log(`[Images] Project ${projectId} was cancelled, saving partial results`);
      const partialImages = images.filter((url) => url && !url.startsWith("error:"));
      if (partialImages.length > 0) {
        await storage.updateProject(projectId, { images });
      }
      cancelledProjects.delete(projectId);
      return;
    }

    const successfulImages = images.filter((url) => !url.startsWith("error:") && url !== "");
    const failedCount = totalScenes - successfulImages.length;

    if (successfulImages.length === 0) {
      throw new Error("All image generation tasks failed");
    }

    await storage.updateProject(projectId, {
      images,
      status: "images_ready",
    });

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

async function generateVideosProcess(projectId: number, videoModel: VideoModel = "kling") {
  try {
    cancelledProjects.delete(projectId);

    const project = await storage.getProject(projectId);
    if (!project || !project.images) return;

    const scenario = project.scenario as any;
    const scenes = scenario.scenes || [];
    const imageUrls = project.images || [];
    const validPairs: { imageUrl: string; scene: any; index: number }[] = [];

    for (let i = 0; i < scenes.length; i++) {
      const imgUrl = imageUrls[i];
      if (imgUrl && !imgUrl.startsWith("error:") && imgUrl !== "") {
        validPairs.push({ imageUrl: imgUrl, scene: scenes[i], index: i });
      }
    }

    const totalVideos = validPairs.length;
    const modelLabel = videoModel === "kling" ? "Kling 2.6" : "Seedance 1.5";
    const videoDuration = 5;
    const videoMode = videoModel === "kling" ? "std" : "std";

    await storage.updateProductionStatus(projectId, {
      currentStep: `Анимация видео — ${modelLabel} (0/${totalVideos})...`,
      progress: 5,
      estimatedTime: Math.ceil(totalVideos * 0.8),
    });

    const videos: string[] = new Array(scenes.length).fill("");
    let completedCount = 0;

    const isCancelled = () => cancelledProjects.has(projectId);

    const tasks = validPairs.map(({ imageUrl, scene, index }) => async () => {
      if (isCancelled()) return;
      try {
        const url = await generateVideo([imageUrl], scene.animation_prompt, videoModel, videoDuration, videoMode);
        videos[index] = url;
        console.log(`[Video ${index + 1}/${totalVideos}] Done (${modelLabel}): ${url.substring(0, 60)}...`);
      } catch (err: any) {
        console.error(`[Video ${index + 1}/${totalVideos}] Failed (${modelLabel}):`, err.message);
        videos[index] = `error:${err.message}`;
      }

      completedCount++;
      if (!isCancelled()) {
        const pct = Math.floor((completedCount / totalVideos) * 90) + 5;
        await storage.updateProductionStatus(projectId, {
          videosGenerated: completedCount,
          progress: pct,
          currentStep: `Анимация видео — ${modelLabel} (${completedCount}/${totalVideos})...`,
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
      currentStep: `Все ${successfulVideos.length} видео готовы! (${modelLabel})`,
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
