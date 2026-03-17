import fs from "fs";
import path from "path";
import os from "os";

const ELEVENLABS_API_URL = "https://api.elevenlabs.io/v1/sound-generation";

export interface SfxFrameDescription {
  frameNumber: number;
  sfxPrompt: string;
  duration: number;
  start: number;
  end: number;
}

export async function generateSoundEffect(
  prompt: string,
  durationSeconds: number,
  outputPath: string
): Promise<string> {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    throw new Error("ELEVENLABS_API_KEY not configured");
  }

  const safeDuration = Math.max(0.5, Math.min(durationSeconds, 22));

  console.log(`[ElevenLabs SFX] Generating: "${prompt.slice(0, 60)}..." (${safeDuration}s)`);

  const response = await fetch(ELEVENLABS_API_URL, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      text: prompt,
      duration_seconds: safeDuration,
      prompt_influence: 0.5,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`ElevenLabs SFX error ${response.status}: ${errorText}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  fs.writeFileSync(outputPath, buffer);
  console.log(`[ElevenLabs SFX] Saved: ${outputPath} (${(buffer.length / 1024).toFixed(1)}KB)`);
  return outputPath;
}

export async function generateAllSfx(
  frames: SfxFrameDescription[],
  projectId: number,
  onProgress?: (done: number, total: number) => void
): Promise<Array<{ frameNumber: number; sfxPath: string; start: number; duration: number }>> {
  const sfxDir = path.join(os.tmpdir(), `sfx_project_${projectId}`);
  if (!fs.existsSync(sfxDir)) {
    fs.mkdirSync(sfxDir, { recursive: true });
  }

  const results: Array<{ frameNumber: number; sfxPath: string; start: number; duration: number }> = [];
  const CONCURRENCY = 3;

  for (let i = 0; i < frames.length; i += CONCURRENCY) {
    const batch = frames.slice(i, i + CONCURRENCY);
    const batchResults = await Promise.all(
      batch.map(async (frame) => {
        const outputPath = path.join(sfxDir, `sfx_frame_${frame.frameNumber}.mp3`);
        try {
          await generateSoundEffect(frame.sfxPrompt, frame.duration, outputPath);
          return {
            frameNumber: frame.frameNumber,
            sfxPath: outputPath,
            start: frame.start,
            duration: frame.duration,
          };
        } catch (err: any) {
          console.error(`[ElevenLabs SFX] Frame ${frame.frameNumber} failed: ${err.message}`);
          return null;
        }
      })
    );
    for (const r of batchResults) {
      if (r) results.push(r);
    }
    if (onProgress) {
      onProgress(Math.min(i + CONCURRENCY, frames.length), frames.length);
    }
  }

  return results;
}

export function buildSfxMixCommand(
  inputVideoPath: string,
  sfxFiles: Array<{ sfxPath: string; start: number; duration: number }>,
  outputPath: string,
  sfxVolume: number = 0.12
): { cmd: string; args: string[] } {
  const inputs: string[] = ["-i", inputVideoPath];
  const filterParts: string[] = [];
  const validSfx = sfxFiles.filter(s => fs.existsSync(s.sfxPath));

  if (validSfx.length === 0) {
    return { cmd: "cp", args: [inputVideoPath, outputPath] };
  }

  for (let i = 0; i < validSfx.length; i++) {
    inputs.push("-i", validSfx[i].sfxPath);
  }

  for (let i = 0; i < validSfx.length; i++) {
    const delayMs = Math.round(validSfx[i].start * 1000);
    const inputIdx = i + 1;
    filterParts.push(
      `[${inputIdx}:a]adelay=${delayMs}|${delayMs},volume=${sfxVolume}[sfx${i}]`
    );
  }

  let mixInputs = "[0:a]";
  for (let i = 0; i < validSfx.length; i++) {
    mixInputs += `[sfx${i}]`;
  }
  const totalInputs = validSfx.length + 1;
  filterParts.push(`${mixInputs}amix=inputs=${totalInputs}:duration=first:dropout_transition=0[aout]`);

  const filterComplex = filterParts.join(";");

  const args = [
    ...inputs,
    "-filter_complex", filterComplex,
    "-map", "0:v",
    "-map", "[aout]",
    "-c:v", "copy",
    "-c:a", "aac",
    "-b:a", "192k",
    "-shortest",
    "-y",
    outputPath,
  ];

  return { cmd: "ffmpeg", args };
}
