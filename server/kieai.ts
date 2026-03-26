const KIE_API_BASE = "https://api.kie.ai/api/v1";

function getApiKey(): string {
  const key = process.env.KIEAI_API_KEY;
  if (!key) throw new Error("KIEAI_API_KEY is not configured");
  return key;
}

async function createTask(model: string, input: Record<string, any>, maxRetries = 3): Promise<string> {
  const body = JSON.stringify({ model, input });
  console.log(`[Kie.ai] createTask request: model=${model}, input keys=${Object.keys(input).join(",")}`);

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(`${KIE_API_BASE}/jobs/createTask`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${getApiKey()}`,
          "Content-Type": "application/json",
        },
        body,
      });

      const result = await response.json();

      if (result.code === 200) {
        console.log(`[Kie.ai] Task created: ${result.data.taskId}`);
        return result.data.taskId;
      }

      if (result.code === 500 || result.code === 429) {
        const waitTime = result.code === 429 ? 10000 : 5000;
        console.warn(`[Kie.ai] createTask error (${result.code}), attempt ${attempt}/${maxRetries}, retrying in ${waitTime / 1000}s...`);
        if (attempt < maxRetries) {
          await sleep(waitTime * attempt);
          continue;
        }
      }

      console.error(`[Kie.ai] createTask error:`, JSON.stringify(result));
      throw new Error(`Kie.ai createTask error (${result.code}): ${result.msg || JSON.stringify(result)}`);
    } catch (err: any) {
      if (err.message?.includes("Kie.ai createTask error") && attempt === maxRetries) {
        throw err;
      }
      if (attempt < maxRetries && !err.message?.includes("Kie.ai createTask error")) {
        console.warn(`[Kie.ai] Network error attempt ${attempt}/${maxRetries}:`, err.message);
        await sleep(5000 * attempt);
        continue;
      }
      throw err;
    }
  }

  throw new Error("createTask: max retries exceeded");
}

interface TaskResult {
  state: string;
  resultUrls: string[];
  failMsg?: string;
  failCode?: string;
}

async function getTaskStatus(taskId: string): Promise<TaskResult> {
  const response = await fetch(
    `${KIE_API_BASE}/jobs/recordInfo?taskId=${taskId}`,
    {
      headers: { Authorization: `Bearer ${getApiKey()}` },
    }
  );

  const result = await response.json();

  if (result.code !== 200) {
    throw new Error(`Kie.ai recordInfo error (${result.code}): ${result.msg || result.message}`);
  }

  const data = result.data;
  let resultUrls: string[] = [];

  if (data.state === "success" && data.resultJson) {
    try {
      const parsed = typeof data.resultJson === "string" ? JSON.parse(data.resultJson) : data.resultJson;
      resultUrls = parsed.resultUrls || [];
    } catch {
      console.warn("[Kie.ai] Failed to parse resultJson:", data.resultJson);
    }
  }

  return {
    state: data.state,
    resultUrls,
    failMsg: data.failMsg || undefined,
    failCode: data.failCode || undefined,
  };
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function pollUntilDone(taskId: string, maxWaitMs = 600000): Promise<string[]> {
  const startTime = Date.now();
  let interval = 3000;
  let authTimeoutRetries = 0;

  while (Date.now() - startTime < maxWaitMs) {
    const status = await getTaskStatus(taskId);

    if (status.state === "success") {
      return status.resultUrls;
    }

    if (status.state === "fail") {
      const failMsg = status.failMsg || status.failCode || "unknown error";
      if (failMsg.includes("E005") || failMsg.toLowerCase().includes("flagged as sensitive")) {
        throw new Error(`CONTENT_FLAGGED: Kie.ai заблокировал контент (E005). Промпт заблокирован модерацией.`);
      }
      // "Authentication timed out" is a transient Kie.ai server error — retry up to 3 times
      if (
        (failMsg.toLowerCase().includes("authentication") || failMsg.toLowerCase().includes("auth")) &&
        failMsg.toLowerCase().includes("timed out") &&
        authTimeoutRetries < 3
      ) {
        authTimeoutRetries++;
        console.warn(`[Kie.ai] Task ${taskId} auth timeout (attempt ${authTimeoutRetries}/3), retrying in 15s...`);
        await sleep(15000);
        continue;
      }
      throw new Error(`Task ${taskId} failed: ${failMsg}`);
    }

    console.log(`[Kie.ai] Task ${taskId} state: ${status.state}, elapsed: ${Math.round((Date.now() - startTime) / 1000)}s`);
    await sleep(interval);

    if (Date.now() - startTime > 30000) interval = 5000;
    if (Date.now() - startTime > 120000) interval = 10000;
  }

  throw new Error(`Task ${taskId} timed out after ${maxWaitMs / 1000}s`);
}

// ── Task status check (for recovery) ─────────────────────────────────────────
export async function checkNbTaskStatus(taskId: string): Promise<{ done: boolean; urls: string[]; failed: boolean; failMsg?: string }> {
  try {
    const status = await getTaskStatus(taskId);
    return {
      done: status.state === "success" || status.state === "fail",
      urls: status.state === "success" ? status.resultUrls : [],
      failed: status.state === "fail",
      failMsg: status.failMsg,
    };
  } catch {
    return { done: false, urls: [], failed: false };
  }
}

export async function checkMjTaskStatus(taskId: string): Promise<{ done: boolean; urls: string[]; failed: boolean }> {
  try {
    const status = await getMjTaskStatus(taskId);
    return { done: status.done || status.failed, urls: status.urls || [], failed: status.failed };
  } catch {
    return { done: false, urls: [], failed: false };
  }
}

// ─── Midjourney API (separate endpoints) ──────────────────────────────────────

async function createMjTask(params: Record<string, any>, maxRetries = 3): Promise<string> {
  const body = JSON.stringify(params);
  console.log(`[MJ] createTask: taskType=${params.taskType}, speed=${params.speed}`);

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(`${KIE_API_BASE}/mj/generate`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${getApiKey()}`,
          "Content-Type": "application/json",
        },
        body,
      });

      const result = await response.json();

      if (result.code === 200) {
        console.log(`[MJ] Task created: ${result.data.taskId}`);
        return result.data.taskId;
      }

      if (result.code === 500 || result.code === 429) {
        const waitTime = result.code === 429 ? 10000 : 5000;
        console.warn(`[MJ] createTask error (${result.code}), attempt ${attempt}/${maxRetries}, retrying...`);
        if (attempt < maxRetries) {
          await sleep(waitTime * attempt);
          continue;
        }
      }

      throw new Error(`MJ createTask error (${result.code}): ${result.msg || JSON.stringify(result)}`);
    } catch (err: any) {
      if (err.message?.includes("MJ createTask error") && attempt === maxRetries) throw err;
      if (attempt < maxRetries && !err.message?.includes("MJ createTask error")) {
        console.warn(`[MJ] Network error attempt ${attempt}:`, err.message);
        await sleep(5000 * attempt);
        continue;
      }
      throw err;
    }
  }

  throw new Error("MJ createTask: max retries exceeded");
}

async function getMjTaskStatus(taskId: string): Promise<{ done: boolean; failed: boolean; urls: string[] }> {
  const response = await fetch(`${KIE_API_BASE}/mj/record-info?taskId=${taskId}`, {
    headers: { Authorization: `Bearer ${getApiKey()}` },
  });

  const result = await response.json();
  if (result.code !== 200) {
    throw new Error(`MJ record-info error (${result.code}): ${result.msg}`);
  }

  const data = result.data;
  // successFlag: 0=generating, 1=success, 2=failed, 3=generation failed
  const successFlag = data.successFlag;

  if (successFlag === 1) {
    let urls: string[] = [];
    try {
      const info = typeof data.resultInfoJson === "string"
        ? JSON.parse(data.resultInfoJson)
        : data.resultInfoJson;
      urls = (info?.resultUrls || []).map((r: any) => r.resultUrl || r).filter(Boolean);
    } catch {
      console.warn("[MJ] Failed to parse resultInfoJson:", data.resultInfoJson);
    }
    return { done: true, failed: false, urls };
  }

  if (successFlag === 2 || successFlag === 3) {
    return { done: true, failed: true, urls: [] };
  }

  return { done: false, failed: false, urls: [] };
}

async function pollMjUntilDone(taskId: string, maxWaitMs = 600000): Promise<string[]> {
  const startTime = Date.now();
  let interval = 5000;

  while (Date.now() - startTime < maxWaitMs) {
    const status = await getMjTaskStatus(taskId);

    if (status.done && !status.failed) {
      return status.urls;
    }

    if (status.done && status.failed) {
      throw new Error(`MJ task ${taskId} failed`);
    }

    console.log(`[MJ] Task ${taskId} still generating... elapsed: ${Math.round((Date.now() - startTime) / 1000)}s`);
    await sleep(interval);

    if (Date.now() - startTime > 60000) interval = 8000;
    if (Date.now() - startTime > 180000) interval = 12000;
  }

  throw new Error(`MJ task ${taskId} timed out after ${maxWaitMs / 1000}s`);
}

// ─── Public exports ────────────────────────────────────────────────────────────

const IMAGE_NEGATIVE_PROMPT =
  "blurry, low quality, distorted, deformed, artifacts, watermark, signature, " +
  "caption text overlay, subtitle text overlay, movie title overlay, decorative text overlay, " +
  "centered large text, words overlaid on image, text banner, text at bottom of image as overlay, " +
  "horizontal orientation, landscape format, extra limbs, disfigured, bad anatomy, " +
  "photorealistic, hyperrealistic, 3D render, CGI, digital photography, stock photo, bright background, white background, light background";

export async function generateImage(
  prompt: string,
  aspectRatio = "9:16",
  referenceImages: string[] = [],
  onTaskCreated?: (taskId: string) => void
): Promise<string> {
  // Kie.ai image_input expects an ARRAY of URLs (not base64, not a plain string)
  // Per OpenAPI spec: "File URL after upload, not file content"
  const validRefs = referenceImages.filter(r => r.startsWith("http"));
  const imageInputArr = validRefs.length > 0 ? validRefs.slice(0, 14) : undefined;

  const taskInput = {
    prompt,
    negative_prompt: IMAGE_NEGATIVE_PROMPT,
    ...(imageInputArr ? { image_input: imageInputArr } : {}),
    aspect_ratio: aspectRatio,
    resolution: "1K",
    output_format: "png",
  };

  // E005 from Kie.ai can be a transient false-positive — retry the full task up to 2 extra times
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (imageInputArr) {
      console.log(`[Kie.ai] generateImage with image_input[] (attempt ${attempt}): ${imageInputArr[0].slice(0, 80)}`);
    } else {
      console.log(`[Kie.ai] generateImage without reference image (attempt ${attempt})`);
    }

    const taskId = await createTask("nano-banana-2", taskInput);
    console.log(`[Kie.ai] Image task created: ${taskId}`);
    if (attempt === 1 && onTaskCreated) onTaskCreated(taskId);

    try {
      const urls = await pollUntilDone(taskId, 300000);
      if (urls.length === 0) throw new Error("No image URL returned");
      return urls[0];
    } catch (err: any) {
      const isE005 = err.message?.includes("CONTENT_FLAGGED") || err.message?.includes("E005");
      if (isE005 && attempt < maxAttempts) {
        console.warn(`[Kie.ai] E005 on attempt ${attempt}/${maxAttempts} — possible transient false-positive, retrying in 8s...`);
        await sleep(8000);
        continue;
      }
      throw err;
    }
  }

  throw new Error("generateImage: max attempts exceeded");
}

export async function generateImageNanoBananaAll(
  prompt: string,
  aspectRatio = "9:16",
  referenceImages: string[] = [],
  onTaskCreated?: (taskId: string) => void
): Promise<string[]> {
  // image_input is an ARRAY per Kie.ai OpenAPI spec; only URL refs (no base64)
  const validRefs = referenceImages.filter(r => r.startsWith("http"));
  const imageInputArr = validRefs.length > 0 ? validRefs.slice(0, 14) : undefined;
  console.log(`[NB] Generating 4 variants in parallel${imageInputArr ? ` with ref: ${imageInputArr[0].slice(0, 60)}` : ""}`);

  const makeTask = async (): Promise<string | null> => {
    try {
      const taskId = await createTask("nano-banana-2", {
        prompt,
        negative_prompt: IMAGE_NEGATIVE_PROMPT,
        ...(imageInputArr ? { image_input: imageInputArr } : {}),
        aspect_ratio: aspectRatio,
        resolution: "1K",
        output_format: "png",
      });
      const urls = await pollUntilDone(taskId, 300000);
      return urls[0] || null;
    } catch (err: any) {
      if (err.message?.includes("CONTENT_FLAGGED") || err.message?.includes("E005")) throw err;
      console.warn(`[NB] Variant task failed: ${err.message}`);
      return null;
    }
  };

  const results = await Promise.all([makeTask(), makeTask(), makeTask(), makeTask()]);
  const urls = results.filter((u): u is string => !!u);

  if (urls.length === 0) {
    throw new Error("CONTENT_FLAGGED: все 4 NB варианта вернули ошибку контента");
  }

  if (onTaskCreated) onTaskCreated("nb-batch");
  console.log(`[NB] Got ${urls.length}/4 variants`);
  return urls;
}

export async function generateImageMidjourney(
  prompt: string,
  speed: "relaxed" | "fast" | "turbo" = "relaxed",
  srefCode?: string
): Promise<string> {
  const fullPrompt = srefCode ? `${prompt} --sref ${srefCode}` : prompt;
  console.log(`[MJ] Generating image: speed=${speed}, sref=${srefCode || "none"}`);

  const taskId = await createMjTask({
    taskType: "mj_txt2img",
    prompt: fullPrompt,
    speed,
    aspectRatio: "9:16",
    version: "7",
  });

  const urls = await pollMjUntilDone(taskId, 180000);

  if (urls.length === 0) {
    throw new Error("MJ: No image URLs returned");
  }

  // MJ returns 4 images — take the first one
  console.log(`[MJ] Got ${urls.length} images, using first`);
  return urls[0];
}

export async function generateImageMidjourneyAll(
  prompt: string,
  speed: "relaxed" | "fast" | "turbo" = "relaxed",
  srefCode?: string,
  onTaskCreated?: (taskId: string) => void
): Promise<string[]> {
  const fullPrompt = srefCode ? `${prompt} --sref ${srefCode}` : prompt;
  console.log(`[MJ] Generating all variants: speed=${speed}, sref=${srefCode || "none"}`);

  const taskId = await createMjTask({
    taskType: "mj_txt2img",
    prompt: fullPrompt,
    speed,
    aspectRatio: "9:16",
    version: "7",
  });

  console.log(`[MJ] Task created: ${taskId}`);
  if (onTaskCreated) onTaskCreated(taskId);

  const urls = await pollMjUntilDone(taskId, 180000);

  if (urls.length === 0) {
    throw new Error("MJ: No image URLs returned");
  }

  console.log(`[MJ] Got ${urls.length} image variants`);
  return urls;
}

export async function createVideoTask(
  imageUrls: string[],
  prompt: string,
  duration: number = 6
): Promise<string> {
  // Grok Imagine: 20 tokens / 6s @ 720p (vs Seedance 60 tokens / 8s @ 1080p)
  const model = "grok-imagine/image-to-video";
  const input: Record<string, any> = {
    image_urls: imageUrls.slice(0, 1), // Grok supports only 1 image
    prompt,
    mode: "normal",
    duration: "6",
    resolution: "720p",
  };
  const taskId = await createTask(model, input);
  console.log(`[Kie.ai] Grok video task created: ${taskId}`);
  return taskId;
}

// Seedance with start+end frame images — used for Стройка transitions
// Supports 1 image (start frame) or 2 images (start+end frame)
export async function createSeedanceVideoTask(
  imageUrls: string[],
  prompt: string,
  duration: number = 8
): Promise<string> {
  const model = "bytedance/seedance-1.5-pro";
  const input: Record<string, any> = {
    prompt,
    input_urls: imageUrls.slice(0, 2), // Seedance: [startFrame] or [startFrame, endFrame]
    aspect_ratio: "9:16",
    resolution: "1080p",
    duration: String(duration),
    fixed_lens: true, // locked camera for timelapse effect
    generate_audio: false,
  };
  const taskId = await createTask(model, input);
  console.log(`[Kie.ai] Seedance video task created: ${taskId} (${imageUrls.length} image(s), ${duration}s)`);
  return taskId;
}

export async function pollVideoTask(taskId: string, maxWaitMs = 600000): Promise<string> {
  const urls = await pollUntilDone(taskId, maxWaitMs);
  if (urls.length === 0) throw new Error("No video URL returned");
  return urls[0];
}

export async function generateVideo(
  imageUrls: string[],
  prompt: string,
  duration: number = 6
): Promise<string> {
  // Grok Imagine: 20 tokens / 6s @ 720p
  const model = "grok-imagine/image-to-video";
  const input: Record<string, any> = {
    image_urls: imageUrls.slice(0, 1), // Grok supports only 1 image
    prompt,
    mode: "normal",
    duration: "6",
    resolution: "720p",
  };
  console.log(`[Kie.ai] Grok Imagine image-to-video: 1 image, 6s`);

  for (let attempt = 1; attempt <= 3; attempt++) {
    const taskId = await createTask(model, input);
    console.log(`[Kie.ai] Video task created: ${taskId} (attempt ${attempt})`);

    try {
      const urls = await pollUntilDone(taskId, 600000);
      if (urls.length === 0) {
        throw new Error("No video URL returned");
      }
      return urls[0];
    } catch (err: any) {
      const isContentFlagged = err.message?.includes("CONTENT_FLAGGED");
      const isRetryable = !isContentFlagged && (err.message?.includes("internal error") || err.message?.includes("timeout") || err.message?.includes("timed out"));
      if (attempt < 3 && isRetryable) {
        console.warn(`[Kie.ai] Video task failed (${err.message}), retrying in ${5 * attempt}s...`);
        await sleep(5000 * attempt);
        continue;
      }
      throw err;
    }
  }

  throw new Error("Video generation failed after retries");
}

export async function generateVideoTextOnly(
  prompt: string,
  duration: number = 4
): Promise<string> {
  const model = "bytedance/seedance-1.5-pro";
  const input: Record<string, any> = {
    prompt,
    input_urls: [],
    aspect_ratio: "9:16",
    resolution: "1080p",
    duration: String(duration),
    fixed_lens: false,
    generate_audio: true,
  };
  console.log(`[Kie.ai] Seedance text-to-video (no image), ${duration}s`);

  for (let attempt = 1; attempt <= 2; attempt++) {
    const taskId = await createTask(model, input);
    console.log(`[Kie.ai] Text-to-video task created: ${taskId} (attempt ${attempt})`);
    try {
      const urls = await pollUntilDone(taskId, 300000);
      if (urls.length === 0) throw new Error("No video URL returned");
      return urls[0];
    } catch (err: any) {
      if (attempt < 2 && !err.message?.includes("CONTENT_FLAGGED")) {
        await sleep(5000);
        continue;
      }
      throw err;
    }
  }
  throw new Error("Text-to-video failed after retries");
}

export async function generateVoiceover(
  text: string,
  voice = "Rachel",
  speed = 1
): Promise<string> {
  const taskId = await createTask("elevenlabs/text-to-speech-turbo-2-5", {
    text,
    voice,
    stability: 0.5,
    similarity_boost: 0.75,
    style: 0,
    speed,
    timestamps: false,
    previous_text: "",
    next_text: "",
    language_code: "",
  });

  console.log(`[Kie.ai] Voice task created: ${taskId}`);
  const urls = await pollUntilDone(taskId, 300000);

  if (urls.length === 0) {
    throw new Error("No voice URL returned");
  }

  return urls[0];
}

export async function checkCredits(): Promise<number> {
  const response = await fetch(`${KIE_API_BASE}/chat/credit`, {
    headers: { Authorization: `Bearer ${getApiKey()}` },
  });

  const result = await response.json();
  if (result.code !== 200) {
    throw new Error(`Failed to check credits: ${result.msg}`);
  }

  return result.data;
}

export async function runConcurrent<T>(
  tasks: (() => Promise<T>)[],
  concurrency: number,
  delayBetweenMs = 30000,
  isCancelled?: () => boolean
): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < tasks.length) {
      if (isCancelled?.()) {
        console.log("[runConcurrent] Cancelled, stopping worker");
        return;
      }
      const index = nextIndex++;
      if (index > 0) {
        await sleep(delayBetweenMs);
      }
      if (isCancelled?.()) {
        console.log("[runConcurrent] Cancelled after delay, stopping worker");
        return;
      }
      results[index] = await tasks[index]();
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, tasks.length) },
    () => worker()
  );
  await Promise.all(workers);

  return results;
}
