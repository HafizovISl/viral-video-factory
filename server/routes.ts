import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_MASTER_SYSTEM_PROMPT } from "./claude-prompt";
import { scenarioSchema } from "@shared/schema";

const anthropic = new Anthropic({
  apiKey: process.env.CLAUDE_API_KEY,
});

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

      const categoryPrompts: Record<string, string> = {
        history: "исторические шокирующие факты, забытые эпизоды истории, секретные операции, малоизвестные трагедии",
        science: "шокирующие научные открытия, тёмные эксперименты, космические загадки, технологические катастрофы",
        crime: "загадочные преступления, серийные убийцы, ограбления века, нераскрытые дела",
        nature: "опасные явления природы, шокирующие факты о животных, загадки океана, катастрофы",
        mixed: "любые шокирующие темы: история, наука, криминал, природа, мистика, конспирология",
      };

      const response = await anthropic.messages.create({
        model: "claude-sonnet-4-5",
        max_tokens: 2048,
        temperature: 0.9,
        messages: [
          {
            role: "user",
            content: `Ты — эксперт по вирусному контенту для коротких видео (Instagram Reels, YouTube Shorts, TikTok).

Сгенерируй 8 захватывающих тем для вирусных видео.

Категория: ${categoryPrompts[category] || categoryPrompts.mixed}

ТРЕБОВАНИЯ к темам:
- Каждая тема должна быть конкретной (не размытой)
- Тема должна вызывать мгновенное любопытство — "Я ОБЯЗАН досмотреть"
- Используй формулу: [Конкретное событие/факт] — [интригующий подзаголовок]
- Темы на русском языке
- Разнообразие: не повторяй один шаблон

Верни JSON-массив строк, каждая строка — одна тема.
Формат ответа — ТОЛЬКО JSON-массив, без объяснений:
["тема 1", "тема 2", ...]`,
          },
        ],
      });

      const content =
        response.content[0].type === "text" ? response.content[0].text : "";

      const jsonMatch = content.match(/\[[\s\S]*\]/);
      if (!jsonMatch) {
        return res.status(500).json({ message: "AI did not return valid JSON" });
      }

      let topics: string[];
      try {
        topics = JSON.parse(jsonMatch[0]);
      } catch {
        return res.status(500).json({ message: "Failed to parse AI response" });
      }

      if (!Array.isArray(topics) || topics.length === 0) {
        return res.status(500).json({ message: "Invalid topics response" });
      }

      res.json({ topics });
    } catch (error: any) {
      console.error("Error generating topics:", error);
      res.status(500).json({ message: error.message || "Failed to generate topics" });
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
