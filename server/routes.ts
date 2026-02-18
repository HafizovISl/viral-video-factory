import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_MASTER_SYSTEM_PROMPT } from "./claude-prompt";
import { scenarioSchema } from "@shared/schema";

const anthropic = new Anthropic({
  apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY,
  baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL,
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
            content: `Create a viral video script on the topic: "${topic}".

Duration: ${duration} seconds
Atmosphere: ${atmosphereMap[atmosphere] || atmosphere}

Return the complete JSON with all scenes.`,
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
