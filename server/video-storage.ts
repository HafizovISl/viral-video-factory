import { Storage } from "@google-cloud/storage";
import fs from "fs";
import { Response } from "express";

const REPLIT_SIDECAR_ENDPOINT = "http://127.0.0.1:1106";

const storageClient = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${REPLIT_SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${REPLIT_SIDECAR_ENDPOINT}/credential`,
      format: {
        type: "json",
        subject_token_field_name: "access_token",
      },
    },
    universe_domain: "googleapis.com",
  } as any,
  projectId: "",
});

function getBucketAndPath(objectPath: string): { bucketName: string; objectName: string } {
  const path = objectPath.startsWith("/") ? objectPath : `/${objectPath}`;
  const parts = path.split("/");
  return {
    bucketName: parts[1],
    objectName: parts.slice(2).join("/"),
  };
}

function getPrivateDir(): string {
  const dir = process.env.PRIVATE_OBJECT_DIR;
  if (!dir) throw new Error("PRIVATE_OBJECT_DIR not set");
  return dir;
}

export async function uploadVideoToStorage(
  localFilePath: string,
  storageKey: string
): Promise<string> {
  const privateDir = getPrivateDir();
  const fullPath = `${privateDir}/${storageKey}`;
  const { bucketName, objectName } = getBucketAndPath(fullPath);

  const bucket = storageClient.bucket(bucketName);
  await bucket.upload(localFilePath, {
    destination: objectName,
    metadata: { contentType: "video/mp4" },
  });

  return fullPath;
}

export async function streamVideoFromStorage(
  storagePath: string,
  res: Response,
  filename: string
): Promise<void> {
  const { bucketName, objectName } = getBucketAndPath(storagePath);
  const file = storageClient.bucket(bucketName).file(objectName);

  const [exists] = await file.exists();
  if (!exists) {
    res.status(404).json({ message: "Video file not found in storage" });
    return;
  }

  const [metadata] = await file.getMetadata();
  res.setHeader("Content-Type", "video/mp4");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  if (metadata.size) {
    res.setHeader("Content-Length", String(metadata.size));
  }

  file.createReadStream()
    .on("error", (err) => {
      console.error("[Storage] Stream error:", err);
      if (!res.headersSent) {
        res.status(500).json({ message: "Error streaming video" });
      }
    })
    .pipe(res);
}

export async function videoExistsInStorage(storagePath: string): Promise<boolean> {
  try {
    const { bucketName, objectName } = getBucketAndPath(storagePath);
    const [exists] = await storageClient.bucket(bucketName).file(objectName).exists();
    return exists;
  } catch {
    return false;
  }
}
