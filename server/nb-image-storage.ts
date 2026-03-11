import { Storage } from "@google-cloud/storage";
import type { Response } from "express";
import fs from "fs";

const REPLIT_SIDECAR_ENDPOINT = "http://127.0.0.1:1106";

const storageClient = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${REPLIT_SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${REPLIT_SIDECAR_ENDPOINT}/credential`,
      format: { type: "json", subject_token_field_name: "access_token" },
    },
    universe_domain: "googleapis.com",
  } as any,
  projectId: "",
});

function getPublicBucketAndBase(): { bucketName: string; basePath: string } {
  const searchPaths = process.env.PUBLIC_OBJECT_SEARCH_PATHS || "";
  const firstPath = searchPaths.split(",")[0]?.trim();
  if (!firstPath) throw new Error("PUBLIC_OBJECT_SEARCH_PATHS not set");
  const parts = firstPath.replace(/^\//, "").split("/");
  return {
    bucketName: parts[0],
    basePath: parts.slice(1).join("/"),
  };
}

export function buildPublicGcsUrl(bucketName: string, objectName: string): string {
  return `https://storage.googleapis.com/${bucketName}/${objectName}`;
}

export function getNbStylePublicGcsUrl(imageUrl: string): string | null {
  const filename = imageUrl.replace(/^\/api\/nb-styles\//, "");
  if (!filename || filename === imageUrl) return null;
  const { bucketName, basePath } = getPublicBucketAndBase();
  return buildPublicGcsUrl(bucketName, `${basePath}/nb-styles/${filename}`);
}

// Attempt to make an existing nb-style file public (for files uploaded before makePublic was added)
export async function tryMakeNbStylePublic(imageUrl: string): Promise<boolean> {
  const filename = imageUrl.replace(/^\/api\/nb-styles\//, "");
  if (!filename || filename === imageUrl) return false;
  try {
    const { bucketName, basePath } = getPublicBucketAndBase();
    const objectName = `${basePath}/nb-styles/${filename}`;
    await storageClient.bucket(bucketName).file(objectName).makePublic();
    console.log(`[NbStorage] Made public on-demand: ${objectName}`);
    return true;
  } catch (e: any) {
    console.warn(`[NbStorage] tryMakeNbStylePublic failed: ${e.message}`);
    return false;
  }
}

export async function uploadNbStyleImage(
  localFilePath: string,
  filename: string,
  mimeType: string
): Promise<string> {
  const { bucketName, basePath } = getPublicBucketAndBase();
  const objectName = `${basePath}/nb-styles/${filename}`;

  const bucket = storageClient.bucket(bucketName);
  await bucket.upload(localFilePath, {
    destination: objectName,
    metadata: { contentType: mimeType },
  });

  // Make publicly accessible so Kie.ai can fetch directly via GCS URL
  try {
    await bucket.file(objectName).makePublic();
    console.log(`[NbStorage] Made public: ${objectName}`);
  } catch (e: any) {
    console.warn(`[NbStorage] makePublic failed (${e.message}) — will serve via proxy`);
  }

  console.log(`[NbStorage] Uploaded to GCS: ${bucketName}/${objectName}`);
  return `/api/nb-styles/${filename}`;
}

export async function deleteNbStyleImage(imageUrl: string): Promise<void> {
  const filename = imageUrl.replace(/^\/api\/nb-styles\//, "");
  if (!filename || filename === imageUrl) return;

  const { bucketName, basePath } = getPublicBucketAndBase();
  const objectName = `${basePath}/nb-styles/${filename}`;

  const bucket = storageClient.bucket(bucketName);
  const file = bucket.file(objectName);

  const [exists] = await file.exists();
  if (exists) {
    await file.delete();
    console.log(`[NbStorage] Deleted from GCS: ${filename}`);
  }
}

export function getProjectImagePublicGcsUrl(imageUrl: string): string | null {
  const filename = imageUrl.replace(/^\/api\/project-images\//, "");
  if (!filename || filename === imageUrl) return null;
  const { bucketName, basePath } = getPublicBucketAndBase();
  return buildPublicGcsUrl(bucketName, `${basePath}/project-images/${filename}`);
}

// Make a stored project image publicly accessible and return its GCS URL
// Call this before passing image URLs to external APIs like Seedance/Kie.ai
export async function ensureProjectImagePublic(imageUrl: string): Promise<string> {
  // Already a full public URL — return as-is
  if (imageUrl.startsWith("https://storage.googleapis.com/")) return imageUrl;
  if (imageUrl.startsWith("http://") || imageUrl.startsWith("https://")) return imageUrl;

  const filename = imageUrl.replace(/^\/api\/project-images\//, "");
  if (!filename || filename === imageUrl) return imageUrl; // not our format

  const { bucketName, basePath } = getPublicBucketAndBase();
  const objectName = `${basePath}/project-images/${filename}`;
  const publicUrl = buildPublicGcsUrl(bucketName, objectName);

  try {
    await storageClient.bucket(bucketName).file(objectName).makePublic();
    console.log(`[NbStorage] ensurePublic OK: ${filename}`);
  } catch (e: any) {
    console.warn(`[NbStorage] ensurePublic failed for ${filename}: ${e.message}`);
  }

  return publicUrl;
}

export async function uploadProjectImage(
  localFilePath: string,
  filename: string,
  mimeType: string
): Promise<string> {
  const { bucketName, basePath } = getPublicBucketAndBase();
  const objectName = `${basePath}/project-images/${filename}`;

  const bucket = storageClient.bucket(bucketName);
  await bucket.upload(localFilePath, {
    destination: objectName,
    metadata: { contentType: mimeType },
  });

  // Make publicly accessible so Seedance/Kie.ai can fetch directly via GCS URL
  try {
    await bucket.file(objectName).makePublic();
    console.log(`[NbStorage] Project image made public: ${objectName}`);
  } catch (e: any) {
    console.warn(`[NbStorage] makePublic failed for project image (${e.message}) — serving via proxy`);
  }

  console.log(`[NbStorage] Project image uploaded to GCS: ${bucketName}/${objectName}`);
  return `/api/project-images/${filename}`;
}

export async function uploadProjectVideo(
  localFilePath: string,
  filename: string
): Promise<string> {
  const { bucketName, basePath } = getPublicBucketAndBase();
  const objectName = `${basePath}/project-videos/${filename}`;

  const bucket = storageClient.bucket(bucketName);
  await bucket.upload(localFilePath, {
    destination: objectName,
    metadata: { contentType: "video/mp4" },
  });

  console.log(`[NbStorage] Uploaded project video to GCS: ${bucketName}/${objectName}`);
  return `/api/project-videos/${filename}`;
}

export async function uploadProjectAudio(
  localFilePath: string,
  filename: string
): Promise<string> {
  const { bucketName, basePath } = getPublicBucketAndBase();
  const objectName = `${basePath}/project-audio/${filename}`;

  const bucket = storageClient.bucket(bucketName);
  await bucket.upload(localFilePath, {
    destination: objectName,
    metadata: { contentType: "audio/mpeg" },
  });

  console.log(`[NbStorage] Uploaded project audio to GCS: ${bucketName}/${objectName}`);
  return `/api/project-audio/${filename}`;
}

export async function downloadProjectAudio(
  filename: string,
  destPath: string
): Promise<void> {
  const { bucketName, basePath } = getPublicBucketAndBase();
  const objectName = `${basePath}/project-audio/${filename}`;
  const bucket = storageClient.bucket(bucketName);
  const file = bucket.file(objectName);
  const [exists] = await file.exists();
  if (!exists) throw new Error(`Audio not found in GCS: ${filename}`);
  await file.download({ destination: destPath });
}

export async function streamProjectAudio(
  filename: string,
  res: Response
): Promise<void> {
  const { bucketName, basePath } = getPublicBucketAndBase();
  const objectName = `${basePath}/project-audio/${filename}`;

  const bucket = storageClient.bucket(bucketName);
  const file = bucket.file(objectName);

  const [exists] = await file.exists();
  if (!exists) {
    res.status(404).json({ message: "Audio not found" });
    return;
  }

  res.set({
    "Content-Type": "audio/mpeg",
    "Cache-Control": "public, max-age=31536000",
  });

  file.createReadStream().pipe(res);
}

export async function streamProjectVideo(
  filename: string,
  res: Response
): Promise<void> {
  const { bucketName, basePath } = getPublicBucketAndBase();
  const objectName = `${basePath}/project-videos/${filename}`;

  const bucket = storageClient.bucket(bucketName);
  const file = bucket.file(objectName);

  const [exists] = await file.exists();
  if (!exists) {
    res.status(404).json({ message: "Video not found" });
    return;
  }

  res.set({
    "Content-Type": "video/mp4",
    "Cache-Control": "public, max-age=31536000",
  });

  file.createReadStream().pipe(res);
}

export async function streamProjectImage(
  filename: string,
  res: Response
): Promise<void> {
  const { bucketName, basePath } = getPublicBucketAndBase();
  const objectName = `${basePath}/project-images/${filename}`;

  const bucket = storageClient.bucket(bucketName);
  const file = bucket.file(objectName);

  const [exists] = await file.exists();
  if (!exists) {
    res.status(404).json({ message: "Image not found" });
    return;
  }

  const [metadata] = await file.getMetadata();
  res.set({
    "Content-Type": (metadata.contentType as string) || "image/jpeg",
    "Cache-Control": "public, max-age=31536000",
  });

  file.createReadStream().pipe(res);
}

export async function downloadNbStyleImageAsDataUrl(imageUrl: string): Promise<string | null> {
  const result = await downloadNbStyleImageAsBuffer(imageUrl);
  if (!result) return null;
  const base64 = result.buffer.toString("base64");
  return `data:${result.mimeType};base64,${base64}`;
}

export async function downloadNbStyleImageAsBuffer(imageUrl: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const filename = imageUrl.replace(/^\/api\/nb-styles\//, "");
  if (!filename || filename === imageUrl) return null;

  const { bucketName, basePath } = getPublicBucketAndBase();
  const objectName = `${basePath}/nb-styles/${filename}`;

  const bucket = storageClient.bucket(bucketName);
  const file = bucket.file(objectName);

  const [exists] = await file.exists();
  if (!exists) return null;

  const [metadata] = await file.getMetadata();
  const mimeType = (metadata.contentType as string) || "image/jpeg";

  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    const stream = file.createReadStream();
    stream.on("data", (chunk: Buffer) => chunks.push(chunk));
    stream.on("end", resolve);
    stream.on("error", reject);
  });

  return { buffer: Buffer.concat(chunks), mimeType };
}

export async function streamNbStyleImage(
  filename: string,
  res: Response
): Promise<void> {
  const { bucketName, basePath } = getPublicBucketAndBase();
  const objectName = `${basePath}/nb-styles/${filename}`;

  const bucket = storageClient.bucket(bucketName);
  const file = bucket.file(objectName);

  const [exists] = await file.exists();
  if (!exists) {
    res.status(404).json({ message: "Image not found" });
    return;
  }

  const [metadata] = await file.getMetadata();
  res.set({
    "Content-Type": (metadata.contentType as string) || "image/jpeg",
    "Cache-Control": "public, max-age=31536000",
  });

  file.createReadStream().pipe(res);
}
