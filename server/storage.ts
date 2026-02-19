import { db } from "./db";
import { projects, productionStatus, type Project, type ProductionStatus } from "@shared/schema";
import { eq, desc } from "drizzle-orm";

export interface IStorage {
  getProjects(): Promise<Project[]>;
  getProject(id: number): Promise<Project | undefined>;
  createProject(data: { topic: string; status?: string }): Promise<Project>;
  updateProject(id: number, data: Record<string, any>): Promise<Project | undefined>;
  deleteProject(id: number): Promise<void>;
  getProductionStatus(projectId: number): Promise<ProductionStatus | undefined>;
  createProductionStatus(data: { projectId: number; status: string }): Promise<ProductionStatus>;
  updateProductionStatus(projectId: number, data: Record<string, any>): Promise<ProductionStatus | undefined>;
}

export class DatabaseStorage implements IStorage {
  async getProjects(): Promise<Project[]> {
    return db.select().from(projects).orderBy(desc(projects.createdAt));
  }

  async getProject(id: number): Promise<Project | undefined> {
    const [project] = await db.select().from(projects).where(eq(projects.id, id));
    return project;
  }

  async createProject(data: { topic: string; status?: string }): Promise<Project> {
    const [created] = await db.insert(projects).values({
      topic: data.topic,
      status: data.status || "draft",
    }).returning();
    return created;
  }

  async updateProject(id: number, data: Record<string, any>): Promise<Project | undefined> {
    const [updated] = await db
      .update(projects)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(projects.id, id))
      .returning();
    return updated;
  }

  async deleteProject(id: number): Promise<void> {
    await db.delete(projects).where(eq(projects.id, id));
  }

  async getProductionStatus(projectId: number): Promise<ProductionStatus | undefined> {
    const [status] = await db.select().from(productionStatus).where(eq(productionStatus.projectId, projectId));
    return status;
  }

  async createProductionStatus(data: { projectId: number; status: string }): Promise<ProductionStatus> {
    const [created] = await db.insert(productionStatus).values({
      projectId: data.projectId,
      status: data.status,
      progress: 0,
      imagesGenerated: 0,
      imagesDone: false,
      videosGenerated: 0,
      videosDone: false,
      voiceDone: false,
    }).returning();
    return created;
  }

  async updateProductionStatus(projectId: number, data: Record<string, any>): Promise<ProductionStatus | undefined> {
    const [updated] = await db
      .update(productionStatus)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(productionStatus.projectId, projectId))
      .returning();
    return updated;
  }
}

export const storage = new DatabaseStorage();
