import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic({
  apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY,
  baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL || undefined,
});

export const SOUP_THEMES: Record<string, string> = {
  food_russian: "Русская еда и блюда",
  food_world: "Мировая кухня",
  food_fastfood: "Фастфуд и снэки",
  food_desserts: "Десерты и сладости",
  food_drinks: "Напитки",
  interior: "Интерьер и дом",
  beauty: "Красота и стиль",
  travel: "Путешествия и места",
  humor: "Шок и юмор",
  gadgets: "Гаджеты и технологии",
  situations: "Жизненные ситуации",
  custom: "Своя идея",
};

// Per-theme visual concept: BEFORE image (image_1) → AFTER image (image_2)
// image_1 = setup/teaser. image_2 = reveal/result.
// Seedance animates the transition between them.
const THEME_VISUAL_CONCEPT: Record<string, { intro: string; before: string; after: string }> = {
  food_russian: {
    intro: `ФОРМАТ — «КАПСУЛА→СУП»: Рука держит прозрачную капсулу с едой над пустой кипящей кастрюлей → рука отпускает → кастрюля заполняется блюдом.`,
    before: `image_prompt_1 (ФОТО ДО): Элегантная женская рука держит прозрачную глянцевую капсулу-таблетку на уровне глаза. Внутри капсулы — миниатюрная [ЕДА]. Фон внизу кадра: пустая стальная кастрюля с кипящей водой на газовой плите, пар. Вертикаль 9:16, мягкое тёплое студийное освещение, крупный план, 4K.`,
    after: `image_prompt_2 (ФОТО ПОСЛЕ): Та же стальная кастрюля крупным планом, теперь заполненная [ЕДА] — красиво, аппетитно, с паром. Рядом ничего, только кастрюля с едой на плите. Гиперреалистичная съёмка сверху или сбоку. Вертикаль 9:16, тёплый свет, 4K.`,
  },
  food_world: {
    intro: `ФОРМАТ — «КАПСУЛА→БЛЮДО»: Капсула с миниатюрной едой кухни мира → кастрюля или тарелка с готовым блюдом.`,
    before: `image_prompt_1 (ФОТО ДО): Элегантная рука держит прозрачную капсулу. Внутри: миниатюрный [ЕДА]. Фон: ресторанный стол с видом на страну-происхождение блюда. Вертикаль 9:16, студийный свет.`,
    after: `image_prompt_2 (ФОТО ПОСЛЕ): [ЕДА] в красивой сервировке на ресторанной тарелке, с гарниром, стилизовано под кухню страны. Гиперреалистично, аппетитно, сверху. Вертикаль 9:16.`,
  },
  food_fastfood: {
    intro: `ФОРМАТ — «ТЮБИК→ЕДА»: Белый тюбик над пустой тарелкой → из тюбика выдавливается конкретная еда.`,
    before: `image_prompt_1 (ФОТО ДО): Белый минималистичный тюбик (как тюбик зубной пасты) держится над пустой белой тарелкой. Колпачок снят, кончик тюбика у тарелки. Тёмный деревянный фон, студийный свет. Вертикаль 9:16, крупный план.`,
    after: `image_prompt_2 (ФОТО ПОСЛЕ): Тот же тюбик выдавливает [ЕДА] на белую тарелку — еда лежит красиво и аппетитно. Яркий свет, детализировано, нотка сюрреализма. Вертикаль 9:16, крупный план.`,
  },
  food_desserts: {
    intro: `ФОРМАТ — «КАПСУЛА→ДЕСЕРТ»: Прозрачная капсула с десертом → роскошный десерт на тарелке.`,
    before: `image_prompt_1 (ФОТО ДО): Рука держит прозрачную хрустальную капсулу. Внутри: миниатюрный [ЕДА]. Пастельный фон с мягким студийным светом. Вертикаль 9:16, крупный план.`,
    after: `image_prompt_2 (ФОТО ПОСЛЕ): [ЕДА] в идеальной подаче на элегантной тарелке или подставке. Роскошная кондитерская съёмка. Блёстки, мягкий свет. Вертикаль 9:16.`,
  },
  food_drinks: {
    intro: `ФОРМАТ — «АМПУЛА→НАПИТОК»: Рука держит стеклянную ампулу над пустым стаканом, ампула наклоняется, напиток вливается в стакан.`,
    before: `image_prompt_1 (ФОТО ДО): Рука держит стеклянную медицинскую ампулу с насыщенной [ЦВЕТ_НАПИТКА] жидкостью над пустым высоким стаканом/бокалом со льдом. Стакан стоит на барной стойке из тёмного дерева. Бар-стиль, мягкий контровой свет. Ампула чуть наклонена над стаканом. Вертикаль 9:16, крупный план.`,
    after: `image_prompt_2 (ФОТО ПОСЛЕ): Та же барная стойка — тот же высокий стакан/бокал теперь полон: [ЕДА] с украшениями, конденсатом на стекле. Красиво, аппетитно. Бар-стиль, мягкий контровой свет. Вертикаль 9:16.`,
  },
  travel: {
    intro: `ФОРМАТ — «ДВЕРЬ»: Старинная закрытая дверь в каменной стене → та же дверь открыта, видно место назначения.`,
    before: `image_prompt_1 (ФОТО ДО): Массивная старинная деревянная дверь в тёмной каменной стене, слегка приоткрытая. Сквозь щель — яркий свет. Атмосферно, тёмная текстура камня. Вертикаль 9:16, кинематографично.`,
    after: `image_prompt_2 (ФОТО ПОСЛЕ): Та же дверь полностью открыта. За ней — [ЕДА] (конкретное место: Токио, Париж, пляж и т.д.). Яркий солнечный день, контраст тёмной двери и яркого места. Вертикаль 9:16.`,
  },
  beauty: {
    intro: `ФОРМАТ — «ДО/ПОСЛЕ»: Чистый ноготь/лицо/поверхность → после нанесения косметики.`,
    before: `image_prompt_1 (ФОТО ДО): [ЧТО ИМЕННО] в натуральном состоянии — чистые ногти / чистое лицо / пустая поверхность. Минималистично, мягкий свет. Вертикаль 9:16.`,
    after: `image_prompt_2 (ФОТО ПОСЛЕ): [ЧТО ИМЕННО] после: [ЕДА] — ногти с конкретным дизайном / макияж / продукт нанесён. Роскошно, модно, студийная съёмка. Вертикаль 9:16.`,
  },
  gadgets: {
    intro: `ФОРМАТ — «ВИТРИНА»: Пустая витрина → гаджет появляется внутри.`,
    before: `image_prompt_1 (ФОТО ДО): Пустой прозрачный стеклянный куб-витрина на тёмном фоне с неоновой подсветкой. Как витрина Apple Store. Нет ничего внутри. Вертикаль 9:16, минималистично.`,
    after: `image_prompt_2 (ФОТО ПОСЛЕ): Тот же куб, внутри — [ЕДА] в идеальном состоянии, подсвечен снизу. Продуктовая люкс-фотография. Вертикаль 9:16.`,
  },
  interior: {
    intro: `ФОРМАТ — «ЗАМОЧНАЯ СКВАЖИНА/ДВЕРЬ»: Закрытая дверь или стена → через проём видна комната в конкретном стиле.`,
    before: `image_prompt_1 (ФОТО ДО): Массивная деревянная дверь с замочной скважиной. Тёмный коридор. Сквозь скважину — яркий свет. Вертикаль 9:16, кинематографично.`,
    after: `image_prompt_2 (ФОТО ПОСЛЕ): Дверь открыта — за ней комната в стиле [ЕДА] (минимализм / бохо / лофт / хайтек). Идеальный интерьер, тёплый свет. Вертикаль 9:16.`,
  },
  humor: {
    intro: `ФОРМАТ — «ДО/ПОСЛЕ СЮРПРИЗА»: Обычная сцена → неожиданный сюрреалистичный поворот.`,
    before: `image_prompt_1 (ФОТО ДО): Обычная будничная сцена — [ОПИСАНИЕ СИТУАЦИИ ДО]. Реалистично, нейтральный фон. Вертикаль 9:16.`,
    after: `image_prompt_2 (ФОТО ПОСЛЕ): Та же сцена но с абсурдным поворотом — [ЕДА] произошло что-то неожиданное/смешное. Гиперреалистично. Вертикаль 9:16.`,
  },
  situations: {
    intro: `ФОРМАТ — «ДВЕРЬ К СИТУАЦИИ»: Нейтральная дверь/стена → за ней конкретная жизненная ситуация.`,
    before: `image_prompt_1 (ФОТО ДО): Обычная белая дверь в офисном коридоре. Нейтральный, реалистичный фон. Вертикаль 9:16.`,
    after: `image_prompt_2 (ФОТО ПОСЛЕ): Та же дверь открыта, за ней — [ЕДА] (конкретная жизненная ситуация). Реалистично, нотка сюрреализма. Вертикаль 9:16.`,
  },
  custom: {
    intro: `ФОРМАТ — «ДО/ПОСЛЕ»: Придумай наиболее подходящий переход для этой темы: капсула, дверь, тюбик или витрина.`,
    before: `image_prompt_1 (ФОТО ДО): Начальное состояние — [ОПИСАНИЕ ПРЕДМЕТА/ОБЪЕКТА] в нейтральном или загадочном состоянии. Вертикаль 9:16, студийный свет.`,
    after: `image_prompt_2 (ФОТО ПОСЛЕ): Конечное состояние — [ЕДА] раскрылось, появилось, трансформировалось. Вертикаль 9:16.`,
  },
};

export interface SoupOption {
  id: number;
  name: string;
  description: string;
  duration: number;
  image_prompt_1: string;
  image_prompt_2: string;
  animation_prompt: string;
  image_url_1: string | null;
  image_url_2: string | null;
  video_url: string | null;
  video_task_id: string | null;
}

export async function generateSoupIdeas(
  theme: string,
  customPrompt?: string,
  optionsCount: number = 7
): Promise<{ hook: string; cta: string; options: SoupOption[] }> {
  const themeLabel = SOUP_THEMES[theme] || theme;
  const concept = THEME_VISUAL_CONCEPT[theme] || THEME_VISUAL_CONCEPT.custom;
  const customNote = customPrompt ? `\nДополнительное условие: ${customPrompt}` : "";

  const prompt = `Ты — эксперт по вирусному TikTok/Reels контенту формата «Что ты выберешь?».

Тема: ${themeLabel}${customNote}

${concept.intro}

ВИЗУАЛЬНЫЙ ФОРМАТ ДЛЯ КАЖДОГО ВАРИАНТА:
Каждый вариант = 2 фотографии, которые Seedance анимирует как переход:
- Фото 1 (до): ${concept.before}
- Фото 2 (после): ${concept.after}

В каждом промпте замени [ЕДА] на конкретный предмет варианта.
Промпты — на английском, конкретные и детализированные.
Оба промпта — вертикаль 9:16, гиперреалистичный рендер.

ОЗВУЧКА:
description — ТОЛЬКО НАЗВАНИЕ варианта (1–4 слова). Это то, что произносит диктор.
Пример: "Борщ", "Солянка", "Щи", "Хлеб с маслом".

АНИМАЦИЯ:
animation_prompt — одна фраза на английском для Seedance: что происходит при переходе от фото1 к фото2.
Примеры:
- "Hand releases capsule, it drops into boiling pot, water transforms into borscht, steam rises"
- "Old wooden door slowly swings open, warm Paris light floods through, Eiffel Tower visible"
- "White tube slowly squeezes, Big Mac materializes on white plate in a surreal flow"

СТРУКТУРА ВИДЕО:
- Хук (3 сек): провокационный вопрос максимум 8 слов
- ${optionsCount} вариантов: каждый показывает переход фото1→фото2, 4–6 сек
- CTA: короткий призыв к комментариям

ТРЕБОВАНИЯ К ВАРИАНТАМ:
- Контрастируй: дорогое/дешёвое, культовое/неожиданное
- Последний вариант — неожиданный/юмористический

Верни ТОЛЬКО JSON (без markdown):
{
  "hook": "Вопрос максимум 8 слов?",
  "cta": "Призыв 6–10 слов",
  "options": [
    {
      "id": 1,
      "name": "Название",
      "description": "Название (для озвучки, 1–4 слова)",
      "duration": 5,
      "image_prompt_1": "Hyperrealistic vertical 9:16. [ДО состояние с конкретным предметом]...",
      "image_prompt_2": "Hyperrealistic vertical 9:16. [ПОСЛЕ состояние с конкретным предметом]...",
      "animation_prompt": "Specific transition animation description in English",
      "image_url_1": null,
      "image_url_2": null,
      "video_url": null,
      "video_task_id": null
    }
  ]
}`;

  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 5000,
    messages: [{ role: "user", content: prompt }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("Claude не вернул JSON для идей Суп");

  const parsed = JSON.parse(jsonMatch[0]);
  if (!parsed.hook || !Array.isArray(parsed.options)) {
    throw new Error("Неверный формат ответа Claude");
  }

  const options: SoupOption[] = parsed.options.map((opt: any, i: number) => ({
    id: i + 1,
    name: String(opt.name || `Вариант ${i + 1}`).slice(0, 100),
    description: String(opt.description || opt.name || `Вариант ${i + 1}`).slice(0, 200),
    duration: Math.min(7, Math.max(3, Number(opt.duration) || 5)),
    image_prompt_1: String(opt.image_prompt_1 || "").slice(0, 800),
    image_prompt_2: String(opt.image_prompt_2 || "").slice(0, 800),
    animation_prompt: String(opt.animation_prompt || "Smooth cinematic transition, camera drift").slice(0, 400),
    image_url_1: null,
    image_url_2: null,
    video_url: null,
    video_task_id: null,
  }));

  return {
    hook: String(parsed.hook).slice(0, 200),
    cta: String(parsed.cta || "Пиши в комментариях свой выбор!").slice(0, 200),
    options,
  };
}

export async function generateSoupVoiceoverScript(
  hook: string,
  cta: string,
  options: SoupOption[]
): Promise<{ text: string; ssml: string; timings: Array<{ name: string; duration: number }> }> {
  const timings = options.map(o => ({ name: o.description || o.name, duration: o.duration }));

  // Plain text version (for display)
  const plainText = [
    hook,
    "",
    ...timings.map(t => t.name + "."),
    "",
    cta,
  ].join("\n");

  // SSML version (for ElevenLabs with proper pauses)
  // Each option name gets silence padding = (duration - ~0.8s estimated speech time)
  const ssmlParts = [
    `<speak>`,
    `${hook}`,
    `<break time="0.5s"/>`,
    ...timings.map(t => {
      const speechTime = 0.8; // estimated seconds to say the name
      const pauseTime = Math.max(0.5, t.duration - speechTime);
      return `${t.name}.<break time="${pauseTime.toFixed(1)}s"/>`;
    }),
    `<break time="0.3s"/>${cta}`,
    `</speak>`,
  ].join("\n");

  return { text: plainText, ssml: ssmlParts, timings };
}
