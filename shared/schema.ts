import { sql } from "drizzle-orm";
import { pgTable, text, varchar, serial, jsonb, timestamp, integer, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const projects = pgTable("projects", {
  id: serial("id").primaryKey(),
  topic: text("topic").notNull(),
  status: text("status").notNull().default("draft"),
  scenario: jsonb("scenario"),
  timings: jsonb("timings"),
  images: text("images").array(),
  videos: text("videos").array(),
  audio: text("audio"),
  finalVideo: text("final_video"),
  subtitledVideo: text("subtitled_video"),
  sfxVideo: text("sfx_video"),
  sfxData: jsonb("sfx_data"),
  totalScenes: integer("total_scenes").default(0),
  totalDuration: integer("total_duration").default(0),
  imageGenerator: text("image_generator").default("nano_banana"),
  mjSpeed: text("mj_speed").default("relaxed"),
  selectedSrefCode: text("selected_sref_code"),
  selectedNbStyleId: integer("selected_nb_style_id"),
  videoTaskIds: text("video_task_ids").array(),
  mjVariants: jsonb("mj_variants"),
  review: text("review"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertProjectSchema = createInsertSchema(projects).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertProject = z.infer<typeof insertProjectSchema>;
export type Project = typeof projects.$inferSelect;

export const sceneSchema = z.object({
  id: z.number(),
  section: z.string(),
  duration: z.number(),
  voiceover_text: z.string(),
  voiceover_ssml: z.string().optional(),
  image_prompt: z.string(),
  animation_prompt: z.string(),
  camera_movement: z.string(),
  shot_type: z.string(),
  word_count: z.number().optional(),
});

export const scenarioSchema = z.object({
  topic: z.string(),
  structure: z.string(),
  structure_type: z.string().optional(),
  total_duration: z.number(),
  total_scenes: z.number(),
  color_palette: z.string().optional(),
  color_accent: z.string().optional(),
  visual_style: z.string(),
  texture: z.string().optional(),
  voice_style: z.string().optional(),
  use_style_reference: z.boolean().optional(),
  character: z.object({
    name: z.string(),
    description: z.string(),
    first_appearance_scene_id: z.number(),
  }).nullable().optional(),
  scenes: z.array(sceneSchema),
  final_cta: z.string().optional(),
});

export type Scene = z.infer<typeof sceneSchema>;
export type Scenario = z.infer<typeof scenarioSchema>;

export const productionStatus = pgTable("production_status", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull(),
  status: text("status").notNull().default("pending"),
  progress: integer("progress").default(0),
  currentStep: text("current_step"),
  imagesGenerated: integer("images_generated").default(0),
  imagesDone: boolean("images_done").default(false),
  videosGenerated: integer("videos_generated").default(0),
  videosDone: boolean("videos_done").default(false),
  voiceDone: boolean("voice_done").default(false),
  estimatedTime: integer("estimated_time"),
  error: text("error"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertProductionStatusSchema = createInsertSchema(productionStatus).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertProductionStatus = z.infer<typeof insertProductionStatusSchema>;
export type ProductionStatus = typeof productionStatus.$inferSelect;

export const nbStylePresets = pgTable("nb_style_presets", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  tags: text("tags").array().default(sql`'{}'::text[]`),
  imageUrl: text("image_url").notNull().default(""),
  colorPalette: text("color_palette"),
  atmosphere: text("atmosphere"),
  viewsCount: integer("views_count").default(0),
  likesCount: integer("likes_count").default(0),
  sourceUrl: text("source_url"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertNbStylePresetSchema = createInsertSchema(nbStylePresets).omit({
  id: true,
  createdAt: true,
});

export type InsertNbStylePreset = z.infer<typeof insertNbStylePresetSchema>;
export type NbStylePreset = typeof nbStylePresets.$inferSelect;

export const nbStyleImages = pgTable("nb_style_images", {
  id: serial("id").primaryKey(),
  presetId: integer("preset_id").notNull(),
  imageUrl: text("image_url").notNull(),
  order: integer("order").default(0),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertNbStyleImageSchema = createInsertSchema(nbStyleImages).omit({
  id: true,
  createdAt: true,
});

export type InsertNbStyleImage = z.infer<typeof insertNbStyleImageSchema>;
export type NbStyleImage = typeof nbStyleImages.$inferSelect;

export const srefPresets = pgTable("sref_presets", {
  id: serial("id").primaryKey(),
  code: text("code").notNull(),
  description: text("description").notNull(),
  tags: text("tags").array().default(sql`'{}'::text[]`),
  previewUrl: text("preview_url"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertSrefPresetSchema = createInsertSchema(srefPresets).omit({
  id: true,
  createdAt: true,
});

export type InsertSrefPreset = z.infer<typeof insertSrefPresetSchema>;
export type SrefPreset = typeof srefPresets.$inferSelect;

// Soup factory — "Что выберешь?" format
export const soupProjects = pgTable("soup_projects", {
  id: serial("id").primaryKey(),
  hook: text("hook").notNull(),
  theme: text("theme").notNull().default("food_russian"),
  cta: text("cta").notNull().default("Пиши в комментариях свой выбор!"),
  status: text("status").notNull().default("draft"),
  options: jsonb("options"),
  voiceoverScript: text("voiceover_script"),
  audio: text("audio"),
  audioTimings: jsonb("audio_timings"),
  finalVideo: text("final_video"),
  subtitledVideo: text("subtitled_video"),
  imageGenerator: text("image_generator").default("nano_banana"),
  mjSpeed: text("mj_speed").default("relaxed"),
  selectedSrefCode: text("selected_sref_code"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertSoupProjectSchema = createInsertSchema(soupProjects).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertSoupProject = z.infer<typeof insertSoupProjectSchema>;
export type SoupProject = typeof soupProjects.$inferSelect;

export const soupProductionStatus = pgTable("soup_production_status", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull(),
  status: text("status").notNull().default("pending"),
  progress: integer("progress").default(0),
  currentStep: text("current_step"),
  imagesGenerated: integer("images_generated").default(0),
  imagesDone: boolean("images_done").default(false),
  videosGenerated: integer("videos_generated").default(0),
  videosDone: boolean("videos_done").default(false),
  error: text("error"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertSoupProductionStatusSchema = createInsertSchema(soupProductionStatus).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertSoupProductionStatus = z.infer<typeof insertSoupProductionStatusSchema>;
export type SoupProductionStatus = typeof soupProductionStatus.$inferSelect;

// Стройка factory — construction timelapse videos
export const stroykaProjects = pgTable("stroyka_projects", {
  id: serial("id").primaryKey(),
  topic: text("topic").notNull(),
  topicDescription: text("topic_description"),
  status: text("status").notNull().default("draft"),
  imagePrompts: jsonb("image_prompts"),
  videoPrompts: jsonb("video_prompts"),
  images: text("images").array(),
  videos: text("videos").array(),
  videoTaskIds: text("video_task_ids").array(),
  finalVideo: text("final_video"),
  imageGenerator: text("image_generator").default("nano_banana"),
  mjSpeed: text("mj_speed").default("turbo"),
  selectedSrefCode: text("selected_sref_code"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertStroykaProjectSchema = createInsertSchema(stroykaProjects).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertStroykaProject = z.infer<typeof insertStroykaProjectSchema>;
export type StroykaProject = typeof stroykaProjects.$inferSelect;

export const stroykaProductionStatus = pgTable("stroyka_production_status", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull(),
  status: text("status").notNull().default("pending"),
  progress: integer("progress").default(0),
  currentStep: text("current_step"),
  imagesGenerated: integer("images_generated").default(0),
  imagesDone: boolean("images_done").default(false),
  videosGenerated: integer("videos_generated").default(0),
  videosDone: boolean("videos_done").default(false),
  estimatedTime: integer("estimated_time"),
  error: text("error"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertStroykaProductionStatusSchema = createInsertSchema(stroykaProductionStatus).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertStroykaProductionStatus = z.infer<typeof insertStroykaProductionStatusSchema>;
export type StroykaProductionStatus = typeof stroykaProductionStatus.$inferSelect;

// Звёзды factory — Hollywood celebrity stories
export const zvezdyProjects = pgTable("zvezdy_projects", {
  id: serial("id").primaryKey(),
  topic: text("topic").notNull(),
  status: text("status").notNull().default("draft"),
  scenario: jsonb("scenario"),
  timings: jsonb("timings"),
  images: text("images").array(),
  videos: text("videos").array(),
  audio: text("audio"),
  finalVideo: text("final_video"),
  subtitledVideo: text("subtitled_video"),
  totalScenes: integer("total_scenes").default(0),
  totalDuration: integer("total_duration").default(0),
  imageGenerator: text("image_generator").default("nano_banana"),
  mjSpeed: text("mj_speed").default("relaxed"),
  selectedSrefCode: text("selected_sref_code"),
  selectedNbStyleId: integer("selected_nb_style_id"),
  videoTaskIds: text("video_task_ids").array(),
  mjVariants: jsonb("mj_variants"),
  review: text("review"),
  // Celebrity-specific fields
  celebritySlug: text("celebrity_slug"),       // Wikipedia slug e.g. "Will_Smith"
  celebrityName: text("celebrity_name"),        // Display name e.g. "Уилл Смит"
  celebrityPhotoUrl: text("celebrity_photo_url"), // Wikipedia thumbnail URL
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertZvezdyProjectSchema = createInsertSchema(zvezdyProjects).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertZvezdyProject = z.infer<typeof insertZvezdyProjectSchema>;
export type ZvezdyProject = typeof zvezdyProjects.$inferSelect;

export const zvezdyProductionStatus = pgTable("zvezdy_production_status", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull(),
  status: text("status").notNull().default("pending"),
  progress: integer("progress").default(0),
  currentStep: text("current_step"),
  imagesGenerated: integer("images_generated").default(0),
  imagesDone: boolean("images_done").default(false),
  videosGenerated: integer("videos_generated").default(0),
  videosDone: boolean("videos_done").default(false),
  voiceDone: boolean("voice_done").default(false),
  estimatedTime: integer("estimated_time"),
  error: text("error"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  updatedAt: timestamp("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertZvezdyProductionStatusSchema = createInsertSchema(zvezdyProductionStatus).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertZvezdyProductionStatus = z.infer<typeof insertZvezdyProductionStatusSchema>;
export type ZvezdyProductionStatus = typeof zvezdyProductionStatus.$inferSelect;

// Topic history — server-side storage of all shown topics (replaces localStorage)
export const topicHistory = pgTable("topic_history", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  fingerprint: text("fingerprint").notNull(), // "region, period, core_event" — used for exclusion
  structureType: text("structure_type").notNull().default("shock"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

export const insertTopicHistorySchema = createInsertSchema(topicHistory).omit({
  id: true,
  createdAt: true,
});

export type InsertTopicHistory = z.infer<typeof insertTopicHistorySchema>;
export type TopicHistory = typeof topicHistory.$inferSelect;
