const KIE_API_BASE = "https://api.kie.ai/api/v1";

function getApiKey(): string {
  const key = process.env.KIEAI_API_KEY;
  if (!key) throw new Error("KIEAI_API_KEY is not configured");
  return key;
}

/**
 * Sanitizes animation prompts for Grok image-to-video.
 *
 * Grok has two failure modes:
 *  1. Prompt describes generic new character actions ("figure walks", "physician turns") → Grok
 *     ignores the input image and GENERATES new characters from scratch.
 *  2. Prompt is too abstract → Grok hallucinates unrelated scenes.
 *
 * The fix: if the prompt is Vision-generated (describes specific elements already in the image),
 * trust it and pass through unchanged. If it's text-generated (contains generic character actions),
 * strip to camera motion only to prevent hallucination.
 */
export function toGrokSafePrompt(animationPrompt: string): string {
  // Detect generic character-action phrases produced by the text-based frame prompt system.
  // These are unsafe for Grok because they describe NEW actions, not existing image elements.
  const hasGenericCharacterAction = /\b(figure|person|physician|soldier|woman|man|crowd|character)\s+(?:slowly\s+)?(?:walks?|reaches?|turns?|leans?|moves?|runs?|stands?|sits?|falls?|rises?|steps?|pauses?|stirs?)/i.test(animationPrompt);

  if (!hasGenericCharacterAction) {
    // Trust this prompt — it's Vision-generated (describes what's already in the image)
    // or is already camera/element motion only.
    return animationPrompt;
  }

  // Text-generated Seedance prompt: extract only camera motion part to prevent Grok hallucination
  const cameraPatterns: RegExp[] = [
    /slow cinematic push in/i,
    /slow pull back/i,
    /slow dolly\b[^,]*/i,
    /slow pan\b[^,]*/i,
    /slow tilt\b[^,]*/i,
    /slow crane shot\b[^,]*/i,
    /static camera/i,
    /camera (?:holds?|drifts?|gently drifts?)[^,]*/i,
    /gentle drift[^,]*/i,
    /imperceptibl\w+ drift[^,]*/i,
    /slow sweep\w*[^,]*/i,
  ];

  for (const pattern of cameraPatterns) {
    const match = animationPrompt.match(pattern);
    if (match) {
      return `${match[0].trim()}, smooth cinematic motion, atmospheric lighting`;
    }
  }

  // Ultimate fallback
  return "slow cinematic push in, smooth cinematic motion, atmospheric lighting";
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
        signal: AbortSignal.timeout(30000),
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
      signal: AbortSignal.timeout(30000),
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
  let networkErrorRetries = 0;
  const MAX_NETWORK_RETRIES = 5;

  while (Date.now() - startTime < maxWaitMs) {
    let status: TaskResult;
    try {
      status = await getTaskStatus(taskId);
      networkErrorRetries = 0; // reset on success
    } catch (netErr: any) {
      // Transient network error (AbortSignal timeout, ECONNRESET, etc.) — retry the poll
      networkErrorRetries++;
      if (networkErrorRetries <= MAX_NETWORK_RETRIES) {
        const waitSec = Math.min(15 * networkErrorRetries, 60);
        console.warn(`[Kie.ai] Status check network error (${networkErrorRetries}/${MAX_NETWORK_RETRIES}) for ${taskId}: ${netErr.message} — retrying in ${waitSec}s`);
        await sleep(waitSec * 1000);
        continue;
      }
      throw new Error(`Task ${taskId} status check failed after ${MAX_NETWORK_RETRIES} network retries: ${netErr.message}`);
    }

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

// ─── Midjourney API via useapi.net v3 ──────────────────────────────────────────

const USEAPI_V3_BASE = "https://api.useapi.net/v3/midjourney";

function getUseapiToken(): string {
  const token = process.env.USEAPI_API_KEY;
  if (!token) throw new Error("USEAPI_API_KEY is not configured");
  return token;
}

interface UseMJJobV3 {
  jobid: string;
  status: "created" | "started" | "progress" | "moderated" | "failed" | "completed";
  response?: {
    attachments?: Array<{ id: string; url: string; proxy_url?: string; filename?: string }>;
    buttons?: string[];
    imageUx?: Array<{ id: number; url: string }>; // per v3 docs: array of {id,url}, NOT a string
    videoUx?: Array<{ id: number; url: string }>;
    progress_percent?: number;
    error?: string;
    errorDetails?: string;
  };
  error?: string;
  errorDetails?: string;
  code?: number;
}

async function useMJGetJob(jobid: string): Promise<UseMJJobV3> {
  const response = await fetch(`${USEAPI_V3_BASE}/jobs/${jobid}`, {
    headers: { Authorization: `Bearer ${getUseapiToken()}` },
    signal: AbortSignal.timeout(30000),
  });
  if (response.status === 404 || response.status === 410) {
    throw new Error(`MJ job ${jobid} not found (${response.status})`);
  }
  return response.json();
}

async function useMJImagine(prompt: string): Promise<string> {
  const response = await fetch(`${USEAPI_V3_BASE}/jobs/imagine`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getUseapiToken()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ prompt, stream: false }),
    signal: AbortSignal.timeout(30000),
  });
  const result = await response.json();
  if (!result.jobid) {
    throw new Error(`MJ imagine failed (HTTP ${response.status}): ${result.error || result.errorDetails || JSON.stringify(result).slice(0, 300)}`);
  }
  console.log(`[MJ/v3] Imagine job started: ${result.jobid}`);
  return result.jobid;
}

async function useMJButton(jobid: string, button: string): Promise<string> {
  const response = await fetch(`${USEAPI_V3_BASE}/jobs/button`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getUseapiToken()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ jobId: jobid, button, stream: false }), // v3 docs: jobId (camelCase), not jobid
    signal: AbortSignal.timeout(30000),
  });
  const result = await response.json();
  if (!result.jobid) {
    throw new Error(`MJ button ${button} failed: ${result.error || result.errorDetails || JSON.stringify(result).slice(0, 300)}`);
  }
  return result.jobid;
}

async function useMJPollJob(jobid: string, maxWaitMs = 900000): Promise<UseMJJobV3> {
  const startTime = Date.now();
  let interval = 5000;

  while (Date.now() - startTime < maxWaitMs) {
    const job = await useMJGetJob(jobid);

    if (job.status === "completed") {
      return job;
    }

    if (job.status === "failed" || job.status === "moderated") {
      const reason = job.response?.error || job.response?.errorDetails || job.error || job.errorDetails || "unknown";
      const errKey = job.status === "moderated" ? "CONTENT_FLAGGED" : "FAILED";
      throw new Error(`${errKey}: MJ job ${jobid} ${job.status}: ${reason}`);
    }

    // v3 statuses: "created", "started", "progress" → still processing
    const progress = job.response?.progress_percent;
    console.log(`[MJ/v3] Job ${jobid} status: ${job.status}${progress !== undefined ? ` (${progress}%)` : ""}, elapsed: ${Math.round((Date.now() - startTime) / 1000)}s`);
    await sleep(interval);

    if (Date.now() - startTime > 60000) interval = 8000;
    if (Date.now() - startTime > 180000) interval = 12000;
  }

  throw new Error(`MJ job ${jobid} timed out after ${maxWaitMs / 1000}s`);
}

// Legacy getMjTaskStatus — used for recovery polling
async function getMjTaskStatus(jobid: string): Promise<{ done: boolean; failed: boolean; urls: string[] }> {
  try {
    const job = await useMJGetJob(jobid);
    if (job.status === "completed") {
      const attachments = job.response?.attachments || [];
      const urls = attachments.map(a => a.url).filter(Boolean);
      if (urls.length === 0) {
        // imageUx is Array<{id,url}> per v3 docs
        const imageUxUrl = job.response?.imageUx?.[0]?.url;
        if (imageUxUrl) urls.push(imageUxUrl);
      }
      return { done: true, failed: false, urls };
    }
    if (job.status === "failed" || job.status === "moderated") {
      return { done: true, failed: true, urls: [] };
    }
    return { done: false, failed: false, urls: [] };
  } catch {
    return { done: false, failed: false, urls: [] };
  }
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

const GPT_IMAGE_2_PHOTOREALISTIC_SUFFIX =
  "photorealistic, bright natural daylight, realistic news-style photo, sharp focus, " +
  "natural colors, professional camera shot, no dark filter, no cinematic moody lighting, " +
  "no illustration, no drawing, no cartoon, no animation, no painted style";

export async function generateImageGptImage2(
  prompt: string,
  onTaskCreated?: (taskId: string) => void
): Promise<string> {
  const fullPrompt = `${prompt}, ${GPT_IMAGE_2_PHOTOREALISTIC_SUFFIX}`;

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    console.log(`[GptImage2] Generating (attempt ${attempt}): ${fullPrompt.slice(0, 100)}`);
    const taskId = await createTask("gpt-image-2-text-to-image", {
      prompt: fullPrompt,
      resolution: "1K",
      aspect_ratio: "9:16",
    });
    console.log(`[GptImage2] Task created: ${taskId}`);
    if (attempt === 1 && onTaskCreated) onTaskCreated(taskId);

    try {
      const urls = await pollUntilDone(taskId, 300000);
      if (urls.length === 0) throw new Error("No image URL returned");
      return urls[0];
    } catch (err: any) {
      const isE005 = err.message?.includes("CONTENT_FLAGGED") || err.message?.includes("E005");
      if (isE005 && attempt < maxAttempts) {
        console.warn(`[GptImage2] E005 on attempt ${attempt}/${maxAttempts}, retrying in 8s...`);
        await sleep(8000);
        continue;
      }
      throw err;
    }
  }

  throw new Error("generateImageGptImage2: max attempts exceeded");
}

export async function generateImageGptImage2All(
  prompt: string,
  onTaskCreated?: (taskId: string) => void
): Promise<string[]> {
  const fullPrompt = `${prompt}, ${GPT_IMAGE_2_PHOTOREALISTIC_SUFFIX}`;
  console.log(`[GptImage2] Generating 4 variants in parallel`);

  const makeTask = async (): Promise<string | null> => {
    try {
      const taskId = await createTask("gpt-image-2-text-to-image", {
        prompt: fullPrompt,
        resolution: "1K",
        aspect_ratio: "9:16",
      });
      const urls = await pollUntilDone(taskId, 300000);
      return urls[0] || null;
    } catch (err: any) {
      if (err.message?.includes("CONTENT_FLAGGED") || err.message?.includes("E005")) throw err;
      console.warn(`[GptImage2] Variant task failed: ${err.message}`);
      return null;
    }
  };

  const results = await Promise.all([makeTask(), makeTask(), makeTask(), makeTask()]);
  const urls = results.filter((u): u is string => !!u);

  if (urls.length === 0) {
    throw new Error("CONTENT_FLAGGED: все 4 GptImage2 варианта вернули ошибку контента");
  }

  if (onTaskCreated) onTaskCreated("gpt-image-2-batch");
  console.log(`[GptImage2] Got ${urls.length}/4 variants`);
  return urls;
}

// Strip NB-specific style suffix that causes MJ "Internal error" (prompt too long / conflicting instructions)
function cleanPromptForMJ(prompt: string): string {
  // These patterns mark the start of the NB style suffix — cut everything from here on
  const cutPatterns = [
    /,?\s*STRICTLY 9:16 VERTICAL portrait orientation[, ]/i,
    /,?\s*bold ink outlines[, ]/i,
    /,?\s*NO caption text overlays[, ]/i,
    /,?\s*eye-level or low-angle camera perspective[, ]/i,
    /,?\s*cinematic documentary photography, photorealistic[, ]/i,
  ];
  let clean = prompt;
  for (const pat of cutPatterns) {
    const match = clean.search(pat);
    if (match > 80) { // never cut before 80 chars (scene description must remain)
      clean = clean.slice(0, match).replace(/,\s*$/, "").trim();
      break;
    }
  }
  // Hard cap at 450 chars — MJ DM mode crashes on very long prompts
  if (clean.length > 450) {
    clean = clean.slice(0, 450).replace(/,\s*$/, "").trim();
  }
  return clean;
}

// Build full prompt with --ar 9:16, optional --sref, and speed mode flag
function buildMJPrompt(prompt: string, speed: "relaxed" | "fast" | "turbo", srefCode?: string): string {
  let p = cleanPromptForMJ(prompt); // strip NB-specific suffix before sending to MJ
  if (!p.includes("--ar")) p += " --ar 9:16";
  if (srefCode) p += ` --sref ${srefCode}`;
  if (speed === "fast") p += " --fast";
  else if (speed === "turbo") p += " --turbo";
  return p;
}

export async function generateImageMidjourney(
  prompt: string,
  speed: "relaxed" | "fast" | "turbo" = "relaxed",
  srefCode?: string
): Promise<string> {
  const urls = await generateImageMidjourneyAll(prompt, speed, srefCode);
  return urls[0];
}

export async function generateImageMidjourneyAll(
  prompt: string,
  speed: "relaxed" | "fast" | "turbo" = "relaxed",
  srefCode?: string,
  onTaskCreated?: (taskId: string) => void
): Promise<string[]> {
  const fullPrompt = buildMJPrompt(prompt, speed, srefCode);
  console.log(`[MJ/useapi] Generating: speed=${speed}, sref=${srefCode || "none"}, prompt snippet: ${fullPrompt.slice(0, 120)}`);

  // Step 1: Submit imagine job
  const imagineJobId = await useMJImagine(fullPrompt);
  if (onTaskCreated) onTaskCreated(imagineJobId);

  // Step 2: Wait for the 2×2 grid to be ready
  console.log(`[MJ/v3] Waiting for grid (jobid=${imagineJobId})...`);
  const imagineJob = await useMJPollJob(imagineJobId, 900000);

  const availableButtons = imagineJob.response?.buttons || [];
  const upscaleButtons = ["U1", "U2", "U3", "U4"].filter(b => availableButtons.includes(b));
  console.log(`[MJ/v3] Grid ready. Available buttons: ${availableButtons.join(", ")}`);

  // Step 3: If no U buttons — return imageUx individual images or the grid attachment
  if (upscaleButtons.length === 0) {
    // imageUx is Array<{id,url}> — 4 individual cell images (v3 docs)
    const imageUxUrls = (imagineJob.response?.imageUx || []).map(x => x.url).filter(Boolean);
    if (imageUxUrls.length > 0) {
      console.log(`[MJ/v3] No upscale buttons — returning ${imageUxUrls.length} imageUx URLs`);
      return imageUxUrls;
    }
    const gridUrl = imagineJob.response?.attachments?.[0]?.url;
    if (!gridUrl) throw new Error("MJ: no grid image URL returned");
    console.log(`[MJ/v3] No upscale buttons — returning grid attachment URL`);
    return [gridUrl];
  }

  // Step 4: Upscale all available variants in parallel
  console.log(`[MJ/v3] Upscaling ${upscaleButtons.length} variants in parallel...`);
  const upscaleJobIds = await Promise.all(
    upscaleButtons.map(btn => useMJButton(imagineJobId, btn))
  );

  // Step 5: Poll all upscale jobs in parallel (15 min timeout each)
  const upscaleResults = await Promise.allSettled(
    upscaleJobIds.map(jobId => useMJPollJob(jobId, 900000))
  );

  // Step 6: Collect successful upscale URLs (v3: attachments[0].url for upscaled single image)
  const urls: string[] = [];
  for (let i = 0; i < upscaleResults.length; i++) {
    const res = upscaleResults[i];
    if (res.status === "fulfilled") {
      // For upscale jobs: attachments[0].url is the full upscaled image
      const url = res.value.response?.attachments?.[0]?.url
        || res.value.response?.imageUx?.[0]?.url; // fallback: first imageUx entry
      if (url) urls.push(url);
      else console.warn(`[MJ/v3] Upscale ${upscaleButtons[i]}: no attachment URL`);
    } else {
      console.warn(`[MJ/v3] Upscale ${upscaleButtons[i]} failed: ${res.reason?.message}`);
    }
  }

  if (urls.length === 0) throw new Error("MJ: No upscaled image URLs returned");

  console.log(`[MJ/v3] Done — ${urls.length}/${upscaleButtons.length} variants upscaled`);
  return urls;
}

export async function createVideoTask(
  imageUrls: string[],
  prompt: string,
  duration: number = 6
): Promise<string> {
  // Grok Imagine: 20 tokens / 6s @ 720p (vs Seedance 60 tokens / 8s @ 1080p)
  // IMPORTANT: Grok generates NEW content based on prompt text — strip to camera motion only
  const model = "grok-imagine/image-to-video";
  const safePrompt = toGrokSafePrompt(prompt);
  console.log(`[Kie.ai] Grok prompt sanitized: "${prompt.slice(0, 60)}" → "${safePrompt}"`);
  const input: Record<string, any> = {
    image_urls: imageUrls.slice(0, 1), // Grok supports only 1 image
    prompt: safePrompt,
    mode: "normal",
    duration: "6",
    resolution: "720p",
    generate_audio: false,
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

export async function pollVideoTask(taskId: string, maxWaitMs = 900000): Promise<string> {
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
  // IMPORTANT: Grok generates NEW content based on prompt text — strip to camera motion only
  const model = "grok-imagine/image-to-video";
  const safePrompt = toGrokSafePrompt(prompt);
  console.log(`[Kie.ai] Grok Imagine image-to-video: 1 image, 6s — prompt: "${safePrompt}"`);
  const input: Record<string, any> = {
    image_urls: imageUrls.slice(0, 1), // Grok supports only 1 image
    prompt: safePrompt,
    mode: "normal",
    duration: "6",
    resolution: "720p",
    generate_audio: false,
  };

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
    signal: AbortSignal.timeout(15000),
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
