import { db, withDbRetry } from "./db";
import { projects, productionStatus, srefPresets, nbStylePresets, nbStyleImages, topicHistory, soupProjects, soupProductionStatus, stroykaProjects, stroykaProductionStatus, zvezdyProjects, zvezdyProductionStatus, type Project, type ProductionStatus, type SrefPreset, type InsertSrefPreset, type NbStylePreset, type InsertNbStylePreset, type NbStyleImage, type InsertNbStyleImage, type TopicHistory, type InsertTopicHistory, type SoupProject, type SoupProductionStatus, type StroykaProject, type StroykaProductionStatus, type ZvezdyProject, type ZvezdyProductionStatus } from "@shared/schema";
import { eq, desc, asc } from "drizzle-orm";

export interface IStorage {
  getProjects(): Promise<Project[]>;
  getProject(id: number): Promise<Project | undefined>;
  createProject(data: { topic: string; status?: string }): Promise<Project>;
  updateProject(id: number, data: Record<string, any>): Promise<Project | undefined>;
  deleteProject(id: number): Promise<void>;
  getProductionStatus(projectId: number): Promise<ProductionStatus | undefined>;
  createProductionStatus(data: { projectId: number; status: string }): Promise<ProductionStatus>;
  updateProductionStatus(projectId: number, data: Record<string, any>): Promise<ProductionStatus | undefined>;
  getSrefPresets(): Promise<SrefPreset[]>;
  getSrefPreset(id: number): Promise<SrefPreset | undefined>;
  createSrefPreset(data: InsertSrefPreset): Promise<SrefPreset>;
  updateSrefPreset(id: number, data: Partial<InsertSrefPreset>): Promise<SrefPreset | undefined>;
  deleteSrefPreset(id: number): Promise<void>;
  getNbStylePresets(): Promise<NbStylePreset[]>;
  getNbStylePreset(id: number): Promise<NbStylePreset | undefined>;
  createNbStylePreset(data: InsertNbStylePreset): Promise<NbStylePreset>;
  updateNbStylePreset(id: number, data: Partial<InsertNbStylePreset>): Promise<NbStylePreset | undefined>;
  deleteNbStylePreset(id: number): Promise<void>;
  getNbStyleImages(presetId: number): Promise<NbStyleImage[]>;
  createNbStyleImage(data: InsertNbStyleImage): Promise<NbStyleImage>;
  deleteNbStyleImage(id: number): Promise<void>;
  getTopicFingerprints(): Promise<{ title: string; fingerprint: string }[]>;
  saveTopicHistory(items: InsertTopicHistory[]): Promise<void>;
  clearTopicHistory(): Promise<void>;
  getSoupProjects(): Promise<SoupProject[]>;
  getSoupProject(id: number): Promise<SoupProject | undefined>;
  createSoupProject(data: { hook: string; theme: string; cta?: string; options?: any }): Promise<SoupProject>;
  updateSoupProject(id: number, data: Record<string, any>): Promise<SoupProject | undefined>;
  deleteSoupProject(id: number): Promise<void>;
  getSoupProductionStatus(projectId: number): Promise<SoupProductionStatus | undefined>;
  createSoupProductionStatus(data: { projectId: number; status: string }): Promise<SoupProductionStatus>;
  updateSoupProductionStatus(projectId: number, data: Record<string, any>): Promise<SoupProductionStatus | undefined>;
  getStroykaProjects(): Promise<StroykaProject[]>;
  getStroykaProject(id: number): Promise<StroykaProject | undefined>;
  createStroykaProject(data: { topic: string; topicDescription?: string; imageGenerator?: string; mjSpeed?: string }): Promise<StroykaProject>;
  updateStroykaProject(id: number, data: Record<string, any>): Promise<StroykaProject | undefined>;
  deleteStroykaProject(id: number): Promise<void>;
  getStroykaProductionStatus(projectId: number): Promise<StroykaProductionStatus | undefined>;
  createStroykaProductionStatus(data: { projectId: number; status: string }): Promise<StroykaProductionStatus>;
  updateStroykaProductionStatus(projectId: number, data: Record<string, any>): Promise<StroykaProductionStatus | undefined>;
  // Звёзды
  getZvezdyProjects(): Promise<ZvezdyProject[]>;
  getZvezdyProject(id: number): Promise<ZvezdyProject | undefined>;
  createZvezdyProject(data: { topic: string; status?: string; celebritySlug?: string; celebrityName?: string; celebrityPhotoUrl?: string; imageGenerator?: string; mjSpeed?: string }): Promise<ZvezdyProject>;
  updateZvezdyProject(id: number, data: Record<string, any>): Promise<ZvezdyProject | undefined>;
  deleteZvezdyProject(id: number): Promise<void>;
  getZvezdyProductionStatus(projectId: number): Promise<ZvezdyProductionStatus | undefined>;
  createZvezdyProductionStatus(data: { projectId: number; status: string }): Promise<ZvezdyProductionStatus>;
  updateZvezdyProductionStatus(projectId: number, data: Record<string, any>): Promise<ZvezdyProductionStatus | undefined>;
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
    return withDbRetry(async () => {
      const [created] = await db.insert(projects).values({
        topic: data.topic,
        status: data.status || "draft",
      }).returning();
      return created;
    });
  }

  async updateProject(id: number, data: Record<string, any>): Promise<Project | undefined> {
    return withDbRetry(async () => {
      const [updated] = await db
        .update(projects)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(projects.id, id))
        .returning();
      return updated;
    });
  }

  async deleteProject(id: number): Promise<void> {
    return withDbRetry(() => db.delete(projects).where(eq(projects.id, id)));
  }

  async getProductionStatus(projectId: number): Promise<ProductionStatus | undefined> {
    return withDbRetry(async () => {
      const [status] = await db.select().from(productionStatus).where(eq(productionStatus.projectId, projectId));
      return status;
    });
  }

  async createProductionStatus(data: { projectId: number; status: string }): Promise<ProductionStatus> {
    return withDbRetry(async () => {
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
    });
  }

  async updateProductionStatus(projectId: number, data: Record<string, any>): Promise<ProductionStatus | undefined> {
    return withDbRetry(async () => {
      const [updated] = await db
        .update(productionStatus)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(productionStatus.projectId, projectId))
        .returning();
      return updated;
    });
  }

  async getSrefPresets(): Promise<SrefPreset[]> {
    return db.select().from(srefPresets).orderBy(desc(srefPresets.createdAt));
  }

  async getSrefPreset(id: number): Promise<SrefPreset | undefined> {
    const [preset] = await db.select().from(srefPresets).where(eq(srefPresets.id, id));
    return preset;
  }

  async createSrefPreset(data: InsertSrefPreset): Promise<SrefPreset> {
    const [created] = await db.insert(srefPresets).values(data).returning();
    return created;
  }

  async updateSrefPreset(id: number, data: Partial<InsertSrefPreset>): Promise<SrefPreset | undefined> {
    const [updated] = await db
      .update(srefPresets)
      .set(data)
      .where(eq(srefPresets.id, id))
      .returning();
    return updated;
  }

  async deleteSrefPreset(id: number): Promise<void> {
    await db.delete(srefPresets).where(eq(srefPresets.id, id));
  }

  async getNbStylePresets(): Promise<NbStylePreset[]> {
    return db.select().from(nbStylePresets).orderBy(desc(nbStylePresets.createdAt));
  }

  async getNbStylePreset(id: number): Promise<NbStylePreset | undefined> {
    const [preset] = await db.select().from(nbStylePresets).where(eq(nbStylePresets.id, id));
    return preset;
  }

  async createNbStylePreset(data: InsertNbStylePreset): Promise<NbStylePreset> {
    const [created] = await db.insert(nbStylePresets).values(data).returning();
    return created;
  }

  async updateNbStylePreset(id: number, data: Partial<InsertNbStylePreset>): Promise<NbStylePreset | undefined> {
    const [updated] = await db
      .update(nbStylePresets)
      .set(data)
      .where(eq(nbStylePresets.id, id))
      .returning();
    return updated;
  }

  async deleteNbStylePreset(id: number): Promise<void> {
    await db.delete(nbStylePresets).where(eq(nbStylePresets.id, id));
  }

  async getNbStyleImages(presetId: number): Promise<NbStyleImage[]> {
    return db.select().from(nbStyleImages)
      .where(eq(nbStyleImages.presetId, presetId))
      .orderBy(asc(nbStyleImages.order), asc(nbStyleImages.createdAt));
  }

  async createNbStyleImage(data: InsertNbStyleImage): Promise<NbStyleImage> {
    const [created] = await db.insert(nbStyleImages).values(data).returning();
    return created;
  }

  async deleteNbStyleImage(id: number): Promise<void> {
    await db.delete(nbStyleImages).where(eq(nbStyleImages.id, id));
  }

  async getTopicFingerprints(): Promise<{ title: string; fingerprint: string }[]> {
    const rows = await db.select({
      title: topicHistory.title,
      fingerprint: topicHistory.fingerprint,
    }).from(topicHistory).orderBy(asc(topicHistory.createdAt));
    return rows;
  }

  async saveTopicHistory(items: InsertTopicHistory[]): Promise<void> {
    if (items.length === 0) return;
    await db.insert(topicHistory).values(items).onConflictDoNothing();
  }

  async clearTopicHistory(): Promise<void> {
    await db.delete(topicHistory);
  }

  async getSoupProjects(): Promise<SoupProject[]> {
    return db.select().from(soupProjects).orderBy(desc(soupProjects.createdAt));
  }

  async getSoupProject(id: number): Promise<SoupProject | undefined> {
    const [project] = await db.select().from(soupProjects).where(eq(soupProjects.id, id));
    return project;
  }

  async createSoupProject(data: { hook: string; theme: string; cta?: string; options?: any }): Promise<SoupProject> {
    const [created] = await db.insert(soupProjects).values({
      hook: data.hook,
      theme: data.theme,
      cta: data.cta || "Пиши в комментариях свой выбор!",
      options: data.options || [],
      status: "draft",
    }).returning();
    return created;
  }

  async updateSoupProject(id: number, data: Record<string, any>): Promise<SoupProject | undefined> {
    return withDbRetry(async () => {
      const [updated] = await db
        .update(soupProjects)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(soupProjects.id, id))
        .returning();
      return updated;
    });
  }

  async deleteSoupProject(id: number): Promise<void> {
    return withDbRetry(() => db.delete(soupProjects).where(eq(soupProjects.id, id)));
  }

  async getSoupProductionStatus(projectId: number): Promise<SoupProductionStatus | undefined> {
    return withDbRetry(async () => {
      const [status] = await db.select().from(soupProductionStatus).where(eq(soupProductionStatus.projectId, projectId));
      return status;
    });
  }

  async createSoupProductionStatus(data: { projectId: number; status: string }): Promise<SoupProductionStatus> {
    return withDbRetry(async () => {
      const [created] = await db.insert(soupProductionStatus).values({
        projectId: data.projectId,
        status: data.status,
        progress: 0,
        imagesGenerated: 0,
        imagesDone: false,
        videosGenerated: 0,
        videosDone: false,
      }).returning();
      return created;
    });
  }

  async updateSoupProductionStatus(projectId: number, data: Record<string, any>): Promise<SoupProductionStatus | undefined> {
    return withDbRetry(async () => {
      const [updated] = await db
        .update(soupProductionStatus)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(soupProductionStatus.projectId, projectId))
        .returning();
      return updated;
    });
  }

  async getStroykaProjects(): Promise<StroykaProject[]> {
    return db.select().from(stroykaProjects).orderBy(desc(stroykaProjects.createdAt));
  }

  async getStroykaProject(id: number): Promise<StroykaProject | undefined> {
    const [project] = await db.select().from(stroykaProjects).where(eq(stroykaProjects.id, id));
    return project;
  }

  async createStroykaProject(data: { topic: string; topicDescription?: string; imageGenerator?: string; mjSpeed?: string }): Promise<StroykaProject> {
    return withDbRetry(async () => {
      const [created] = await db.insert(stroykaProjects).values({
        topic: data.topic,
        topicDescription: data.topicDescription,
        imageGenerator: data.imageGenerator || "nano_banana",
        mjSpeed: data.mjSpeed || "turbo",
        status: "draft",
      }).returning();
      return created;
    });
  }

  async updateStroykaProject(id: number, data: Record<string, any>): Promise<StroykaProject | undefined> {
    return withDbRetry(async () => {
      const [updated] = await db
        .update(stroykaProjects)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(stroykaProjects.id, id))
        .returning();
      return updated;
    });
  }

  async deleteStroykaProject(id: number): Promise<void> {
    return withDbRetry(() => db.delete(stroykaProjects).where(eq(stroykaProjects.id, id)));
  }

  async getStroykaProductionStatus(projectId: number): Promise<StroykaProductionStatus | undefined> {
    return withDbRetry(async () => {
      const [status] = await db.select().from(stroykaProductionStatus).where(eq(stroykaProductionStatus.projectId, projectId));
      return status;
    });
  }

  async createStroykaProductionStatus(data: { projectId: number; status: string }): Promise<StroykaProductionStatus> {
    return withDbRetry(async () => {
      const [created] = await db.insert(stroykaProductionStatus).values({
        projectId: data.projectId,
        status: data.status,
        progress: 0,
        imagesGenerated: 0,
        imagesDone: false,
        videosGenerated: 0,
        videosDone: false,
      }).returning();
      return created;
    });
  }

  async updateStroykaProductionStatus(projectId: number, data: Record<string, any>): Promise<StroykaProductionStatus | undefined> {
    return withDbRetry(async () => {
      const [updated] = await db
        .update(stroykaProductionStatus)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(stroykaProductionStatus.projectId, projectId))
        .returning();
      return updated;
    });
  }

  // ── Звёзды ──────────────────────────────────────────────────────
  async getZvezdyProjects(): Promise<ZvezdyProject[]> {
    return db.select().from(zvezdyProjects).orderBy(desc(zvezdyProjects.createdAt));
  }

  async getZvezdyProject(id: number): Promise<ZvezdyProject | undefined> {
    const [project] = await db.select().from(zvezdyProjects).where(eq(zvezdyProjects.id, id));
    return project;
  }

  async createZvezdyProject(data: { topic: string; status?: string; celebritySlug?: string; celebrityName?: string; celebrityPhotoUrl?: string; imageGenerator?: string; mjSpeed?: string }): Promise<ZvezdyProject> {
    return withDbRetry(async () => {
      const [created] = await db.insert(zvezdyProjects).values({
        topic: data.topic,
        status: data.status || "draft",
        celebritySlug: data.celebritySlug,
        celebrityName: data.celebrityName,
        celebrityPhotoUrl: data.celebrityPhotoUrl,
        imageGenerator: data.imageGenerator || "nano_banana",
        mjSpeed: data.mjSpeed || "relaxed",
      }).returning();
      return created;
    });
  }

  async updateZvezdyProject(id: number, data: Record<string, any>): Promise<ZvezdyProject | undefined> {
    return withDbRetry(async () => {
      const [updated] = await db
        .update(zvezdyProjects)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(zvezdyProjects.id, id))
        .returning();
      return updated;
    });
  }

  async deleteZvezdyProject(id: number): Promise<void> {
    return withDbRetry(() => db.delete(zvezdyProjects).where(eq(zvezdyProjects.id, id)));
  }

  async getZvezdyProductionStatus(projectId: number): Promise<ZvezdyProductionStatus | undefined> {
    return withDbRetry(async () => {
      const [status] = await db.select().from(zvezdyProductionStatus).where(eq(zvezdyProductionStatus.projectId, projectId));
      return status;
    });
  }

  async createZvezdyProductionStatus(data: { projectId: number; status: string }): Promise<ZvezdyProductionStatus> {
    return withDbRetry(async () => {
      const [created] = await db.insert(zvezdyProductionStatus).values({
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
    });
  }

  async updateZvezdyProductionStatus(projectId: number, data: Record<string, any>): Promise<ZvezdyProductionStatus | undefined> {
    return withDbRetry(async () => {
      const [updated] = await db
        .update(zvezdyProductionStatus)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(zvezdyProductionStatus.projectId, projectId))
        .returning();
      return updated;
    });
  }
}

export const storage = new DatabaseStorage();
