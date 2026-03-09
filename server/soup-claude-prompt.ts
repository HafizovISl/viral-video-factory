import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic({ apiKey: process.env.CLAUDE_API_KEY });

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

const THEME_VISUAL_STYLE: Record<string, string> = {
  food_russian: `ВИЗУАЛЬНЫЙ СТИЛЬ — «ТАБЛЕТКА С ЕДОЙ»:
Каждое изображение: элегантная рука в кадре держит прозрачную глянцевую капсулу-таблетку.
Внутри капсулы — миниатюрная гиперреалистичная еда (борщ, пельмени и т.д.).
Фон: слегка расфокусированная кипящая кастрюля на плите внизу кадра.
Освещение: студийное, мягкое, тёплое. Съёмка крупным планом, вертикаль 9:16.`,

  food_world: `ВИЗУАЛЬНЫЙ СТИЛЬ — «ТАБЛЕТКА С ЕДОЙ»:
Элегантная рука держит прозрачную глянцевую капсулу — внутри миниатюрное блюдо кухни мира.
Фон: размытые огни ресторана соответствующей страны.
Студийное освещение, вертикаль 9:16, крупный план.`,

  food_fastfood: `ВИЗУАЛЬНЫЙ СТИЛЬ — «ТЮБИК С ЕДЙ»:
Каждое изображение: белый минималистичный тюбик как зубная паста, из него выдавливается еда.
На тюбике логотип бренда. Белая тарелка снизу. Тёмный деревянный фон, студийный свет.
Вертикаль 9:16, крупный план, сюрреалистично-аппетитно.`,

  food_desserts: `ВИЗУАЛЬНЫЙ СТИЛЬ — «ТАБЛЕТКА-ДЕСЕРТ»:
Прозрачная капсула из хрусталя — внутри миниатюрный десерт, идеально сделанный.
Фон: пастельный, элегантный. Студийный свет с блёстками.
Вертикаль 9:16, люксовая съёмка, крупный план.`,

  food_drinks: `ВИЗУАЛЬНЫЙ СТИЛЬ — «АМПУЛА-НАПИТОК»:
Стеклянная медицинская ампула — внутри соответствующий напиток (кофе, сок и т.д.), насыщенный цвет.
Рука держит ампулу на белом фоне, капли конденсата. Вертикаль 9:16.`,

  travel: `ВИЗУАЛЬНЫЙ СТИЛЬ — «ДВЕРЬ В МИР»:
Каждое изображение: старинная деревянная дверь в каменной стене, чуть приоткрытая.
В щели двери — яркий, солнечный вид на город/место (Токио, Париж, и т.д.).
Контраст тёмной двери и яркого пейзажа. Вертикаль 9:16, кинематографично.`,

  beauty: `ВИЗУАЛЬНЫЙ СТИЛЬ — «ТЮБИК КРАСОТЫ»:
Минималистичный белый тюбик — из него выходит продукт (помада, крем, блеск).
Мраморная поверхность, нежное освещение, пастельный фон.
Сюрреалистично-роскошно. Вертикаль 9:16.`,

  interior: `ВИЗУАЛЬНЫЙ СТИЛЬ — «ЗАМОЧНАЯ СКВАЖИНА»:
Старинная замочная скважина в деревянной двери. Сквозь неё виден интерьер в определённом стиле.
Тёмная дверь, яркий интерьер за ней. Вертикаль 9:16, кинематографично.`,

  humor: `ВИЗУАЛЬНЫЙ СТИЛЬ — «СЮРРЕАЛИСТИЧНАЯ СЦЕНА»:
Абсурдная, неожиданная ситуация — гиперреалистичная съёмка абсурдного момента.
Человек + невозможное действие. Студийный свет или натура. Вертикаль 9:16, юмористично.`,

  gadgets: `ВИЗУАЛЬНЫЙ СТИЛЬ — «ВИТРИНА-КАПСУЛА»:
Прозрачный стеклянный куб-витрина — внутри гаджет в идеальном состоянии.
Минималистичный тёмный фон, неоновая подсветка. Как Apple Store.
Вертикаль 9:16, продуктовая люкс-съёмка.`,

  situations: `ВИЗУАЛЬНЫЙ СТИЛЬ — «ДВЕРЬ К СИТУАЦИИ»:
Дверь с табличкой или стекло с надписью — за ней видна сцена ситуации.
Контраст обыденной двери и яркой/абсурдной сцены за ней. Вертикаль 9:16.`,

  custom: `ВИЗУАЛЬНЫЙ СТИЛЬ — «СЮРРЕАЛИСТИЧНЫЙ КОНЦЕПТ»:
Для каждого варианта выбери наиболее подходящий концепт: капсула, дверь, тюбик или витрина.
Главное: предмет/еда/объект показан через сюрреалистичную «упаковку» или «проём».
Вертикаль 9:16, кинематографичное освещение.`,
};

export interface SoupOption {
  id: number;
  name: string;
  description: string;
  duration: number;
  image_prompt: string;
  animation_prompt: string;
  image_url: string | null;
  video_url: string | null;
  video_task_id: string | null;
}

export async function generateSoupIdeas(
  theme: string,
  customPrompt?: string,
  optionsCount: number = 7
): Promise<{ hook: string; cta: string; options: SoupOption[] }> {
  const themeLabel = SOUP_THEMES[theme] || theme;
  const visualStyle = THEME_VISUAL_STYLE[theme] || THEME_VISUAL_STYLE.custom;
  const customNote = customPrompt ? `\nДополнительное условие: ${customPrompt}` : "";

  const prompt = `Ты — эксперт по вирусному TikTok/Reels контенту формата «Что ты выберешь?».

Тема: ${themeLabel}${customNote}

Формат видео:
- Хук (3 сек): провокационный вопрос — сразу захватывает внимание
- Тело: ${optionsCount} вариантов, каждый 4–6 сек, AI-картинка + озвучка только названия
- Конец: короткий CTA

ВАЖНО ПО ОЗВУЧКЕ:
description — это ТОЛЬКО НАЗВАНИЕ варианта, максимум 3–5 слов. Диктор произносит только название.
Никаких описаний, историй, прилагательных. Просто: «Борщ», «Солянка», «Щи», «Уха».

${visualStyle}

ПРАВИЛА ПРОМПТОВ ДЛЯ ИЗОБРАЖЕНИЙ:
Каждый image_prompt должен строго следовать визуальному стилю темы выше.
На английском. Вертикальный формат 9:16. Гиперреалистичный рендер.
Описывай КОНКРЕТНЫЙ предмет/еду/объект внутри концепт-контейнера (капсула, дверь, тюбик и т.д.).

animation_prompt — одна фраза на английском, описывает движение в видео (что происходит с контейнером):
- Для капсулы: "Hand releases capsule, it falls slowly into boiling water below, steam rises"
- Для двери: "Door slowly swings open revealing the destination, warm light floods in"
- Для тюбика: "Hand squeezes tube, food material flows onto plate below"
- Для витрины: "Glass case slowly rotates, neon light pulses around gadget"

Требования к вариантам:
- Контрастные пары (дорогое/дешёвое, культовое/нишевое)
- Последний вариант — неожиданный/юмористический для вирусности
- Порядок: от знакомого к неожиданному

Верни ТОЛЬКО JSON объект (без markdown блоков):
{
  "hook": "Провокационный вопрос максимум 8 слов?",
  "cta": "Короткий призыв 6–10 слов",
  "options": [
    {
      "id": 1,
      "name": "Название",
      "description": "Название (для озвучки, 1–5 слов)",
      "duration": 5,
      "image_prompt": "Hyperrealistic vertical 9:16. [Концепт-контейнер] with [конкретный предмет] inside. [Детали фона и света]. Ultra-sharp 4K render.",
      "animation_prompt": "Brief action description in English for Seedance video animation",
      "image_url": null,
      "video_url": null,
      "video_task_id": null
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
    image_prompt: String(opt.image_prompt || "").slice(0, 800),
    animation_prompt: String(opt.animation_prompt || "Subtle camera drift, atmospheric motion, cinematic quality").slice(0, 400),
    image_url: null,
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
): Promise<string> {
  const names = options.map((o) => o.description || o.name).join("\n");

  const prompt = `Напиши текст озвучки для видео «Что ты выберешь?».

Структура строгая:
1. Хук: ${hook}
2. Перечисление вариантов — каждый просто его название/короткое описание:
${names}
3. CTA: ${cta}

Формат: диктор произносит хук, затем каждое название с паузой, затем CTA.
Никаких лишних слов между названиями. Никаких описаний.
Пример: "Какой суп ел бы год? Борщ. Солянка. Щи. Уха. Пиши в комментах!"

Верни только готовый текст.`;

  const response = await anthropic.messages.create({
    model: "claude-haiku-4-5",
    max_tokens: 500,
    messages: [{ role: "user", content: prompt }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  return text.trim();
}
