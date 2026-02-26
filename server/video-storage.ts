import { Storage } from "@google-cloud/storage";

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

export async function getSignedDownloadUrl(
  storagePath: string,
  ttlSeconds: number = 1800
): Promise<string> {
  const { bucketName, objectName } = getBucketAndPath(storagePath);

  const response = await fetch(
    `${REPLIT_SIDECAR_ENDPOINT}/object-storage/signed-object-url`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bucket_name: bucketName,
        object_name: objectName,
        method: "GET",
        expires_at: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
      }),
    }
  );

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Failed to sign URL: ${response.status} ${text}`);
  }

  const data = await response.json();
  return data.signed_url;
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
