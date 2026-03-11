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
Каждая идея — это проект «с нуля до финала», который снимается с одной точки камеры снаружи + один ракурс изнутри.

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

ЗАДАЧА: Создай промты для 5 изображений и 4 видео-переходов.
Итоговое видео: ~30 секунд (4 клипа × 8с с кроссфейдами).

СТРУКТУРА 5 ИЗОБРАЖЕНИЙ — нарративная дуга «снаружи + внутри»:

IMAGE 1 — «До»: Совершенно пустое, нетронутое место. Ни одного инструмента, ни одного человека.
IMAGE 2 — «Стройка»: Активный строительный процесс снаружи. Грубые материалы, незавершённость.
IMAGE 3 — «Снаружи готово»: Законченный внешний вид объекта. Чисто, финально, без людей.
IMAGE 4 — «Внутри»: ПОЛНОСТЬЮ ДРУГОЙ ракурс — внутреннее пространство объекта. Обстановка, свет.
IMAGE 5 — «Герой»: Человек стоит у входа снаружи рядом с готовым объектом. Гордая поза.

ПРАВИЛА ДЛЯ ИЗОБРАЖЕНИЙ 1–3 (SCENE LOCK — снаружи):
Камера зафиксирована в ОДНОЙ точке все 3 кадра: один штатив, одна высота, один угол, одинаковый фон.
Это создаёт таймлапс-эффект: только объект меняется, фон идентичен.
Фотореалистичный стиль, съёмка на натуре.

ПРАВИЛА ДЛЯ ИЗОБРАЖЕНИЯ 4 (INTERIOR):
Полностью новый ракурс — съёмка ИЗНУТРИ объекта.
Показывает внутреннее пространство построенного объекта: стены, потолок, пол, освещение.
Тёплый свет, уютная атмосфера, детали интерьера.

ПРАВИЛА ДЛЯ ИЗОБРАЖЕНИЯ 5 (HERO):
Человек стоит у входа снаружи с гордым видом.
Готовый объект виден позади/рядом с ним.
Широкий план, золотой час или мягкий свет.

ФОРМАТИРОВАНИЕ ПРОМТОВ (все на английском, фотореалистичный стиль):
Для IMAGE 1–3: "SCENE LOCK: [точная позиция камеры — высота штатива, угол обзора, расстояние от объекта, ориентация, фоновые ориентиры которые должны быть идентичны во всех 3 кадрах]. STAGE: [что конкретно показывает этот кадр]. DETAILS: [конкретные детали — материалы, инструменты, состояние земли, освещение]. Style: photorealistic outdoor construction photography, natural lighting, no text, no logos"
Для IMAGE 4: "INTERIOR VIEW of [название объекта]: [описание внутреннего пространства — стены, потолок, пол, мебель/оборудование]. LIGHTING: [источники света, атмосфера]. Style: photorealistic interior photography, warm inviting light, no text, no logos"
Для IMAGE 5: "WIDE HERO SHOT: proud person standing at entrance of completed [название объекта], [поза, выражение лица]. Completed structure clearly visible. [Описание готового объекта рядом]. Style: photorealistic portrait photography, golden hour light, no text, no logos"

ВЕРНИ ТОЛЬКО JSON (без markdown, без комментариев):
{
  "image_prompts": [
    {"id": 1, "title": "Нетронутый участок", "emoji": "🌿", "prompt": "SCENE LOCK: [...]..."},
    {"id": 2, "title": "Активная стройка", "emoji": "🏗️", "prompt": "SCENE LOCK: [...]..."},
    {"id": 3, "title": "Снаружи готово", "emoji": "✅", "prompt": "SCENE LOCK: [...]..."},
    {"id": 4, "title": "Внутри", "emoji": "💡", "prompt": "INTERIOR VIEW: [...]..."},
    {"id": 5, "title": "Финальный кадр", "emoji": "🏆", "prompt": "WIDE HERO SHOT: [...]..."}
  ],
  "video_prompts": [
    {
      "id": 1,
      "title": "Подготовка участка",
      "from_image": 1,
      "to_image": 2,
      "animation_prompt": "Time-lapse construction begins: tools appearing, ground being marked and disturbed, first materials arriving. Static locked camera. Subtle natural movement — grass swaying, clouds drifting. Workers briefly visible mid-clip. Overcast natural daylight."
    },
    {
      "id": 2,
      "title": "Строительство",
      "from_image": 2,
      "to_image": 3,
      "animation_prompt": "Time-lapse construction progress: structure taking shape rapidly, layers and materials being added, workers moving with purpose. Debris and tools gradually disappearing as structure nears completion. Same locked camera angle throughout."
    },
    {
      "id": 3,
      "title": "Открытие изнутри",
      "from_image": 3,
      "to_image": 4,
      "animation_prompt": "Slow cinematic push-in through entrance, transitioning from bright exterior daylight into the interior space. Warm interior light gradually reveals the finished inside. Dust particles floating in light beams."
    },
    {
      "id": 4,
      "title": "Выход хозяина",
      "from_image": 4,
      "to_image": 5,
      "animation_prompt": "Cinematic pull-back from interior toward entrance, hero figure appears in doorway backlit by golden exterior light, steps forward with confident proud stance. Slow smooth camera movement."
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
    animation_prompt: String(v.animation_prompt || "Smooth cinematic time-lapse construction transition, atmospheric motion"),
  }));

  return { imagePrompts, videoPrompts };
}
