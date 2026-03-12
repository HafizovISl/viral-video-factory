import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic({
  apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY,
  baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL || undefined,
});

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

ЗАДАЧА: Создай промты для 8 изображений и 7 видео-переходов.
Итоговое видео: ~53 секунды (7 клипов × 8с с кроссфейдами 0.5с).

СТРУКТУРА 8 ИЗОБРАЖЕНИЙ — подробная нарративная дуга:

ГРУППА А — СНАРУЖИ (изображения 1–5, SCENE LOCK — камера не двигается):
  IMAGE 1 — «Нетронутое место»: Пустой участок ДО строительства. Природа, ни инструментов, ни людей.
  IMAGE 2 — «Разметка и раскопка»: Колышки/верёвки разметки, свежая земля, начало котлована.
  IMAGE 3 — «Сырая конструкция»: Фундамент готов или стены наполовину. Черновой материал, активные работы.
  IMAGE 4 — «Основная структура»: Стены/форма объекта видны полностью, финишная отделка не закончена.
  IMAGE 5 — «Снаружи завершено»: Идеально готовый внешний вид. Чисто, без людей, без инструментов.

ГРУППА Б — ВНУТРИ (изображения 6–7, новые ракурсы):
  IMAGE 6 — «Вход/порог»: Снято из дверного проёма — половина снаружи, половина внутри. Интрига.
  IMAGE 7 — «Внутреннее пространство»: Полностью внутри — финальный интерьер с освещением и деталями.

ФИНАЛ:
  IMAGE 8 — «Герой»: Человек стоит у входа снаружи, гордая поза, завершённый объект за ним.

SCENE LOCK правило (изображения 1–5):
Камера на штативе в ОДНОЙ точке. Один угол, одна высота, один фон — всё идентично.
Только объект меняется между кадрами — это создаёт эффект настоящего таймлапса.

ФОРМАТИРОВАНИЕ ПРОМТОВ (английский, фотореалистично):

Для IMAGE 1–5 (SCENE LOCK):
"SCENE LOCK: [точная позиция камеры — высота, угол, расстояние, ориентация, фоновые элементы одинаковые во всех 5 кадрах]. STAGE: [что конкретно в этом кадре]. DETAILS: [детали — материалы, инструменты, люди, состояние земли]. Style: photorealistic outdoor construction photography, natural ${atmosphere} lighting, no text, no logos, no watermarks"

Для IMAGE 6 (порог):
"THRESHOLD VIEW: standing in doorway of completed [объект], one foot inside one outside. Interior warmth contrasting with exterior light. [Детали дверного проёма, материалы]. Style: photorealistic architectural photography, no text, no logos"

Для IMAGE 7 (интерьер):
"INTERIOR VIEW of completed [объект]: [стены, потолок, пол, мебель/оборудование, освещение]. [Атмосфера и настроение]. Style: photorealistic interior photography, warm ambient light, no text, no logos"

Для IMAGE 8 (герой):
"WIDE HERO SHOT: proud person standing at entrance of completed [объект], relaxed confident pose, slight smile. [Описание готового объекта на заднем плане]. Golden hour light. Style: photorealistic portrait photography, no text, no logos"

ВЕРНИ ТОЛЬКО JSON (без markdown, без комментариев):
{
  "image_prompts": [
    {"id": 1, "title": "Нетронутое место", "emoji": "🌿", "prompt": "..."},
    {"id": 2, "title": "Разметка и раскопка", "emoji": "🚧", "prompt": "..."},
    {"id": 3, "title": "Сырая конструкция", "emoji": "🏗️", "prompt": "..."},
    {"id": 4, "title": "Основная структура", "emoji": "🧱", "prompt": "..."},
    {"id": 5, "title": "Снаружи готово", "emoji": "✅", "prompt": "..."},
    {"id": 6, "title": "Порог", "emoji": "🚪", "prompt": "..."},
    {"id": 7, "title": "Интерьер", "emoji": "💡", "prompt": "..."},
    {"id": 8, "title": "Финальный герой", "emoji": "🏆", "prompt": "..."}
  ],
  "video_prompts": [
    {
      "id": 1, "title": "До начала", "from_image": 1, "to_image": 2,
      "animation_prompt": "Time-lapse: empty site transforms, surveying stakes appear, ground markings drawn, first soil disturbed. Locked camera. Grass and weeds still visible. Natural ${atmosphere} light, clouds drifting overhead."
    },
    {
      "id": 2, "title": "Раскопка", "from_image": 2, "to_image": 3,
      "animation_prompt": "Time-lapse excavation and foundation work: earth moving, hole deepening, forms being placed. Workers in hi-vis vests moving with purpose. Dirt mounds accumulating. Locked static camera throughout."
    },
    {
      "id": 3, "title": "Возведение", "from_image": 3, "to_image": 4,
      "animation_prompt": "Time-lapse construction progress: walls and structure rising from foundation. Materials being stacked and assembled. Scaffolding appearing. Same locked camera angle, background unchanged."
    },
    {
      "id": 4, "title": "Финишная отделка", "from_image": 4, "to_image": 5,
      "animation_prompt": "Time-lapse finishing: cladding going on, roof completing, debris disappearing, site cleaning up. Structure becomes clean and finished. Workers doing final touches then leaving. Locked camera."
    },
    {
      "id": 5, "title": "Первый шаг внутрь", "from_image": 5, "to_image": 6,
      "animation_prompt": "Slow cinematic push forward toward the entrance door. Camera approaches from outside, door opens revealing threshold. Exterior to interior transition. Warm interior glow visible through doorway."
    },
    {
      "id": 6, "title": "Изучение изнутри", "from_image": 6, "to_image": 7,
      "animation_prompt": "Gentle interior exploration: camera moves from doorway threshold deeper into the space. Warm ambient light fills the room. Interior details reveal themselves — walls, ceiling, floor, fixtures."
    },
    {
      "id": 7, "title": "Выход хозяина", "from_image": 7, "to_image": 8,
      "animation_prompt": "Cinematic pull-back through entrance to exterior reveal. Hero figure appears at doorway, steps out into golden light with proud stance. Completed structure and landscape visible in background."
    }
  ]
}`;

  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 6000,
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
