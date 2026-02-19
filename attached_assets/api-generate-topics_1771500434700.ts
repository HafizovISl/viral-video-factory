// app/api/generate-topics/route.ts
import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY
});

const TOPIC_GENERATION_PROMPT = `Ты — эксперт по вирусному контенту для Reels/Shorts/TikTok.

ЗАДАЧА: Сгенерируй 10 тем для коротких видео (60-90 секунд), которые ГАРАНТИРОВАННО наберут миллионы просмотров.

ПРАВИЛА:
1. Темы должны быть ШОКИРУЮЩИМИ, ИНТРИГУЮЩИМИ или ПРОВОКАЦИОННЫМИ
2. Используй: исторические трагедии, секретные операции, конспирологии, социальные скандалы, научные открытия
3. Каждая тема = заголовок + краткое описание (1-2 предложения)
4. Viral potential (1-5 звезд) на основе: шок-фактора, эмоционального воздействия, shareability

КАТЕГОРИИ (микс из всех):
- Исторические трагедии (Отряд 731, Назино)
- Секретные операции (Охота на Эйхмана, MKUltra)
- Конспирологии (Кольская скважина, Филадельфийский эксперимент)
- Социальные проблемы (Ташкент смог, Фукусима)
- Мистика (Судный день, Бермудский треугольник)

ФОРМАТ ВЫВОДА — JSON:
{
  "topics": [
    {
      "title": "Отряд 731 — Японская фабрика смерти",
      "description": "3000 учёных проводили эксперименты над живыми людьми в Маньчжурии. США дали им иммунитет за данные.",
      "viral_potential": 5,
      "structure_type": "shock",
      "atmosphere": "dark",
      "estimated_views": "2-5M"
    },
    {
      "title": "Охота на Эйхмана — 15 лет погони",
      "description": "Моссад выследил нациста в Аргентине и тайно вывез на суд. Единственная смертная казнь в истории Израиля.",
      "viral_potential": 5,
      "structure_type": "hero",
      "atmosphere": "dramatic",
      "estimated_views": "1-3M"
    }
  ]
}

ВАЖНО:
- structure_type: "shock" (трагедии, шок) или "hero" (истории с персонажем)
- atmosphere: "dark", "dramatic", "mysterious", "documentary"
- Темы НЕ должны повторяться

Верни ТОЛЬКО JSON, без markdown блоков и пояснений.`;

export async function POST(req: NextRequest) {
  try {
    const { category, count } = await req.json();

    console.log('🧠 Generating topics via Claude...');

    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 3072,
      temperature: 0.9, // Больше креативности
      messages: [{
        role: "user",
        content: TOPIC_GENERATION_PROMPT
      }]
    });

    const content = response.content[0].text;
    console.log('📝 Claude response:', content.substring(0, 200) + '...');

    // Извлекаем JSON
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    
    if (!jsonMatch) {
      console.error('❌ No JSON found in response');
      throw new Error('Claude did not return valid JSON');
    }

    const data = JSON.parse(jsonMatch[0]);

    // Валидация
    if (!data.topics || !Array.isArray(data.topics)) {
      throw new Error('Invalid topics structure');
    }

    console.log(`✅ Generated ${data.topics.length} topics`);

    return NextResponse.json({
      success: true,
      topics: data.topics,
      generated_at: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Error generating topics:', error);
    
    return NextResponse.json(
      {
        success: false,
        error: error.message,
        // Fallback темы на случай ошибки
        topics: [
          {
            title: "Отряд 731 — Японская лаборатория ужаса",
            description: "3000 учёных проводили эксперименты над живыми людьми. США дали им иммунитет за данные.",
            viral_potential: 5,
            structure_type: "shock",
            atmosphere: "dark"
          },
          {
            title: "Охота на Эйхмана",
            description: "Моссад выследил нациста в Аргентине через 15 лет. Тайный вывоз и суд.",
            viral_potential: 5,
            structure_type: "hero",
            atmosphere: "dramatic"
          }
        ]
      },
      { status: 500 }
    );
  }
}

// GET endpoint для тестирования
export async function GET() {
  return NextResponse.json({
    message: 'POST to this endpoint with { category?: string, count?: number }',
    example: {
      category: 'historical',
      count: 10
    }
  });
}
