import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic({ apiKey: process.env.CLAUDE_API_KEY });

export interface StroykaTopic {
  id: number;
  title: string;
  emoji: string;
  description: string;
  location: string;
  atmosphere: string;
}

export interface StroykaImagePrompt {
  id: number;
  title: string;
  emoji: string;
  prompt: string;
}

export interface StroykaVideoPrompt {
  id: number;
  title: string;
  from_image: number;
  to_image: number;
  animation_prompt: string;
}

export async function generateStroykaTopics(previousTopics: string[] = []): Promise<StroykaTopic[]> {
  const excludeNote = previousTopics.length > 0
    ? `\nИСКЛЮЧИ темы похожие на: ${previousTopics.slice(-20).join("; ")}`
    : "";

  const prompt = `Ты — эксперт по вирусному TikTok/Reels контенту формата «строительный таймлапс».

Сгенерируй 10 разных идей для вирусного строительного таймлапс-видео.
Каждая идея — это проект «с нуля до финала», который снимается с одной точки камеры.

КАТЕГОРИИ (используй разные):
- Выживание/препперство: бункеры, убежища, схроны
- Усадьба: курятники, теплицы, огороды, сады
- Ландшафт: пруды, водопады, каменные стены, японские сады, патио
- Постройки: деревянные домики, бани, амбары, беседки, навесы, хижины
- Интенсивные: бассейны, террасы, заборы, мощение, брусчатка
- Нестандартное: тайные комнаты, подземные погреба, домики на дереве

ВИРУСНЫЙ КРИТЕРИЙ: проект должен вызывать реакцию «вау, как это сделано!» или «я хочу такое же!»${excludeNote}

Верни ТОЛЬКО JSON массив (без markdown):
[
  {
    "id": 1,
    "title": "Название на русском (5-8 слов)",
    "emoji": "🏗️",
    "description": "Короткое описание что строится (1 предложение)",
    "location": "где снимается (лес/участок/сад/огород...)",
    "atmosphere": "освещение и атмосфера (напр: туманное утро, золотой закат, пасмурный день)"
  }
]`;

  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 2000,
    messages: [{ role: "user", content: prompt }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const jsonMatch = text.match(/\[[\s\S]*\]/);
  if (!jsonMatch) throw new Error("Claude не вернул JSON для тем Стройки");

  const parsed = JSON.parse(jsonMatch[0]);
  return parsed.map((t: any, i: number) => ({
    id: i + 1,
    title: String(t.title || `Тема ${i + 1}`),
    emoji: String(t.emoji || "🏗️"),
    description: String(t.description || ""),
    location: String(t.location || ""),
    atmosphere: String(t.atmosphere || ""),
  }));
}

export async function generateStroykaPrompts(
  topic: string,
  topicDescription: string,
  location: string,
  atmosphere: string
): Promise<{ imagePrompts: StroykaImagePrompt[]; videoPrompts: StroykaVideoPrompt[] }> {

  const prompt = `Ты — эксперт по созданию промтов для вирусных строительных таймлапс-видео.

ТЕМА: ${topic}
ОПИСАНИЕ: ${topicDescription}
ЛОКАЦИЯ: ${location}
АТМОСФЕРА: ${atmosphere}

ЗАДАЧА: Создай промты для 4 изображений и 3 видео-переходов.

СТРУКТУРА 4 ИЗОБРАЖЕНИЙ:
- IMAGE 1: Нетронутое место — пустой участок ДО начала строительства
- IMAGE 2: Активная стройка — рабочий процесс, инструменты, незавершённость
- IMAGE 3: Готовая постройка — чистый финальный результат, никого нет
- IMAGE 4: Героический финальный кадр — человек стоит рядом с готовой постройкой

ВАЖНО ДЛЯ SCENE LOCK:
Камера НЕ ДВИЖЕТСЯ между кадрами. Один штатив, одно место, одна высота.
Это создаёт эффект таймлапса — только объект меняется, фон тот же.

ФОРМАТ КАЖДОГО ПРОМТА (на английском):
SCENE LOCK: [описание позиции камеры, которая не меняется во всех 4 кадрах — штатив, угол, высота, освещение, фон]
STAGE: [что происходит в этом конкретном кадре]
DETAILS: [конкретные детали — инструменты, материалы, люди, состояние земли]
NEGATIVE: no text, logos, watermarks, no warped geometry, no floating objects, no impossible lighting

ФОРМАТ 3 ВИДЕО-ПРОМТОВ:
Каждый видеопромт описывает анимацию таймлапса между двумя кадрами для Seedance AI.
Один промт = 1-2 предложения на английском: что происходит при переходе от кадра N к кадру N+1.
Пример: "Time-lapse construction sequence: workers arrive and excavate the site, soil piles grow, temporary supports appear, rapid building activity with breathing condensation in cold air, seamless transition to active build phase"

Верни ТОЛЬКО JSON (без markdown):
{
  "scene_lock_base": "Static tripod camera locked at [позиция], [высота], [фон], [освещение] — preserved across all 4 images",
  "image_prompts": [
    {
      "id": 1,
      "title": "Нетронутый участок",
      "emoji": "🌲",
      "prompt": "SCENE LOCK: ...\\nSTAGE: ...\\nDETAILS: ...\\nNEGATIVE: no text, logos, watermarks, no warped geometry, no floating objects"
    },
    {
      "id": 2,
      "title": "Активная стройка",
      "emoji": "🏗️",
      "prompt": "SCENE LOCK: ...\\nSTAGE: ...\\nDETAILS: ...\\nNEGATIVE: no text, logos, watermarks, no warped geometry, no floating objects"
    },
    {
      "id": 3,
      "title": "Готовая постройка",
      "emoji": "✅",
      "prompt": "SCENE LOCK: ...\\nSTAGE: ...\\nDETAILS: ...\\nNEGATIVE: no text, logos, watermarks, no warped geometry, no floating objects"
    },
    {
      "id": 4,
      "title": "Финальный кадр с героем",
      "emoji": "🎬",
      "prompt": "SCENE LOCK: ...\\nSTAGE: ...\\nDETAILS: ...\\nNEGATIVE: no text, logos, watermarks, no warped geometry, no floating objects"
    }
  ],
  "video_prompts": [
    {
      "id": 1,
      "title": "Подготовка участка",
      "from_image": 1,
      "to_image": 2,
      "animation_prompt": "Time-lapse transition: [описание 1-2 предложения]"
    },
    {
      "id": 2,
      "title": "Строительство и отделка",
      "from_image": 2,
      "to_image": 3,
      "animation_prompt": "Time-lapse transition: [описание 1-2 предложения]"
    },
    {
      "id": 3,
      "title": "Финальный выход",
      "from_image": 3,
      "to_image": 4,
      "animation_prompt": "Cinematic reveal: [описание 1-2 предложения]"
    }
  ]
}`;

  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 4000,
    messages: [{ role: "user", content: prompt }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("Claude не вернул JSON для промтов Стройки");

  const parsed = JSON.parse(jsonMatch[0]);

  const imagePrompts: StroykaImagePrompt[] = (parsed.image_prompts || []).map((p: any) => ({
    id: Number(p.id),
    title: String(p.title || `Кадр ${p.id}`),
    emoji: String(p.emoji || "🏗️"),
    prompt: String(p.prompt || ""),
  }));

  const videoPrompts: StroykaVideoPrompt[] = (parsed.video_prompts || []).map((v: any) => ({
    id: Number(v.id),
    title: String(v.title || `Переход ${v.id}`),
    from_image: Number(v.from_image),
    to_image: Number(v.to_image),
    animation_prompt: String(v.animation_prompt || "Smooth cinematic time-lapse transition, atmospheric motion"),
  }));

  return { imagePrompts, videoPrompts };
}
