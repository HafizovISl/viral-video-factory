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

export interface SoupOption {
  id: number;
  name: string;
  description: string;
  duration: number;
  image_prompt: string;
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
  const customNote = customPrompt ? `\nДополнительное условие от пользователя: ${customPrompt}` : "";

  const prompt = `Ты — эксперт по вирусному TikTok/Reels контенту формата «Что ты выберешь?».

Формат видео:
- Хук (0–3 сек): провокационный вопрос — сразу захватывает внимание
- Тело: ${optionsCount} вариантов, каждый 4–6 сек на экране, AI-картинка + озвучка + название
- Конец: призыв писать ответ в комментариях (CTA)

Тема: ${themeLabel}${customNote}

Сгенерируй вирусное видео для этой темы. Требования:
1. Хук — провокационный вопрос максимум 10 слов. Создаёт незакрытую петлю в голове.
2. Ровно ${optionsCount} вариантов. Чередуй контрастные (дорогое/дешёвое, изысканное/абсурдное).
3. Последний вариант — неожиданный/юмористический, усиливает вирусность.
4. description — 1–2 предложения озвучки для этого варианта (говорит диктор во время кадра).
5. image_prompt — на английском, гиперреалистичная 9:16 вертикальная фотография, профессиональная съёмка.
   Стиль: hyperrealistic food photography / product photography, soft studio lighting, 4K, shallow depth of field.
   Пример: "Hyperrealistic vertical 9:16 food photo. Margherita pizza with fresh basil and melting mozzarella, close-up, studio lighting, 4K, appetite appeal, white background"
6. CTA — одна призывная фраза для конца (10–15 слов), побуждает писать ответ в комментариях.

Верни ТОЛЬКО JSON объект (без markdown блоков):
{
  "hook": "Хук-вопрос",
  "cta": "Призыв к комментариям",
  "options": [
    {
      "id": 1,
      "name": "Название варианта",
      "description": "Текст озвучки для этого варианта. 1–2 предложения.",
      "duration": 5,
      "image_prompt": "Hyperrealistic vertical 9:16 ...",
      "image_url": null,
      "video_url": null,
      "video_task_id": null
    }
  ]
}`;

  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 3000,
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
    description: String(opt.description || "").slice(0, 500),
    duration: Math.min(7, Math.max(3, Number(opt.duration) || 5)),
    image_prompt: String(opt.image_prompt || "").slice(0, 800),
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
  const optionsList = options.map((o, i) => `${i + 1}. ${o.name}: ${o.description}`).join("\n");

  const prompt = `Напиши полный текст озвучки для видео формата «Что ты выберешь?».

Структура:
- Хук: ${hook}
- ${options.length} вариантов
- CTA: ${cta}

Варианты и их тексты:
${optionsList}

Напиши ГОТОВЫЙ ТЕКСТ для диктора (всё подряд, без заголовков разделов):
1. Начни с хука — эмоционально, с интонацией вопроса
2. Для каждого варианта: название + описание (из списка выше, можно немного адаптировать)
3. Закончи CTA-фразой

Только текст для чтения, без ремарок типа "вариант 1" или "слайд". 
Стиль: дружелюбный, энергичный, без пауз-заполнителей.
Верни только готовый текст.`;

  const response = await anthropic.messages.create({
    model: "claude-haiku-4-5",
    max_tokens: 2000,
    messages: [{ role: "user", content: prompt }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  return text.trim();
}
