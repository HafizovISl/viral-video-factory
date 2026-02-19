# 🎬 REPLIT AGENT PROMPT — PRODUCTION AUTOMATION

## 🎯 ЗАДАЧА

Обновить Project Detail страницу:
- ❌ Убрать всю техническую инфу (промпты, SSML, детали сцен)
- ✅ Добавить ОДНУ большую кнопку "СОЗДАТЬ ВИДЕО"
- ✅ Эта кнопка запускает автоматическую генерацию всех файлов
- ✅ Показать прогресс в реальном времени
- ✅ После завершения — кнопки скачивания

---

## 📋 ЧТО НУЖНО СДЕЛАТЬ

### 1. Обновить UI страницы Project Detail

**Файл:** `app/project/[id]/page.tsx`

**УДАЛИТЬ:**
- Вкладки с промптами (Image Prompts, Animation, Voice/SSML)
- Детальные промпты для каждой сцены
- Техническую информацию

**ДОБАВИТЬ:**
- Большую кнопку "🎬 СОЗДАТЬ ВИДЕО" вверху
- Краткое превью (количество сцен, длительность)
- Секцию со статусом production
- Секцию Download когда готово

**Новая структура:**

```tsx
'use client';

import { useState } from 'react';
import { Sparkles, Download, Loader2 } from 'lucide-react';

export default function ProjectDetail({ params }: { params: { id: string } }) {
  const [project, setProject] = useState(null);
  const [isProducing, setIsProducing] = useState(false);
  const [productionStatus, setProductionStatus] = useState(null);

  // Загрузка проекта
  useEffect(() => {
    fetchProject();
  }, []);

  const fetchProject = async () => {
    const response = await fetch(`/api/projects/${params.id}`);
    const data = await response.json();
    setProject(data);
  };

  // Запуск production
  const startProduction = async () => {
    setIsProducing(true);
    
    const response = await fetch('/api/start-production', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: params.id })
    });

    if (response.ok) {
      // Polling для обновления статуса
      const interval = setInterval(async () => {
        const statusResponse = await fetch(`/api/production-status/${params.id}`);
        const status = await statusResponse.json();
        
        setProductionStatus(status);
        
        if (status.status === 'completed' || status.status === 'failed') {
          clearInterval(interval);
          setIsProducing(false);
          fetchProject(); // Обновить проект
        }
      }, 2000); // Каждые 2 секунды
    }
  };

  if (!project) return <div>Loading...</div>;

  const isCompleted = project.status === 'production_completed';

  return (
    <div className="max-w-6xl mx-auto p-8">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold mb-2">{project.topic}</h1>
        <div className="flex items-center gap-4 text-gray-400">
          <span>{project.scenario.total_scenes} сцены</span>
          <span>•</span>
          <span>{project.scenario.total_duration}s</span>
          <span>•</span>
          <span className="text-purple-400">
            {project.scenario.structure_type === 'shock' ? 'ШОКОВЫЙ ФАКТ' : 'ИСТОРИЯ ГЕРОЯ'}
          </span>
        </div>
      </div>

      {/* Если сценарий готов, но production не запущено */}
      {project.status === 'scenario_ready' && !isProducing && (
        <div className="mb-8">
          <div className="p-6 rounded-xl bg-gradient-to-br from-purple-600/20 to-blue-600/20 border border-purple-500/30 mb-4">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-full bg-green-500/20 flex items-center justify-center">
                <span className="text-2xl">✅</span>
              </div>
              <div>
                <h2 className="text-xl font-bold">Сценарий готов</h2>
                <p className="text-gray-400">Можно запускать создание видео</p>
              </div>
            </div>

            <button
              onClick={startProduction}
              className="
                w-full py-5 px-6 rounded-xl mt-4
                bg-gradient-to-r from-purple-600 to-blue-600
                hover:from-purple-700 hover:to-blue-700
                transition-all shadow-xl shadow-purple-500/30
                font-bold text-xl
                flex items-center justify-center gap-3
              "
            >
              <Sparkles className="w-6 h-6" />
              🎬 СОЗДАТЬ ВИДЕО
            </button>

            <p className="text-center text-sm text-gray-400 mt-3">
              Автоматически сгенерирует изображения, анимацию и озвучку
            </p>
          </div>

          {/* Краткое превью */}
          <div className="grid md:grid-cols-3 gap-4">
            <div className="p-4 rounded-lg bg-gray-800/50 border border-gray-700">
              <div className="text-2xl mb-2">🎨</div>
              <div className="font-semibold">Изображения</div>
              <div className="text-sm text-gray-400">{project.scenario.total_scenes} штук</div>
            </div>
            <div className="p-4 rounded-lg bg-gray-800/50 border border-gray-700">
              <div className="text-2xl mb-2">🎬</div>
              <div className="font-semibold">Видео клипы</div>
              <div className="text-sm text-gray-400">{project.scenario.total_scenes} штук × 4s</div>
            </div>
            <div className="p-4 rounded-lg bg-gray-800/50 border border-gray-700">
              <div className="text-2xl mb-2">🎙️</div>
              <div className="font-semibold">Озвучка</div>
              <div className="text-sm text-gray-400">{project.scenario.total_duration}s</div>
            </div>
          </div>
        </div>
      )}

      {/* Production Progress */}
      {isProducing && productionStatus && (
        <div className="mb-8 p-6 rounded-xl bg-gray-800/50 border border-gray-700">
          <div className="flex items-center gap-3 mb-6">
            <Loader2 className="w-6 h-6 text-purple-400 animate-spin" />
            <h2 className="text-xl font-bold">Создаём ваше видео...</h2>
          </div>

          {/* Progress Bar */}
          <div className="mb-6">
            <div className="flex justify-between items-center mb-2">
              <span className="text-sm text-gray-400">
                {productionStatus.current_step}
              </span>
              <span className="text-sm font-bold text-purple-400">
                {productionStatus.progress}%
              </span>
            </div>
            <div className="w-full h-3 bg-gray-700 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-purple-600 to-blue-600 transition-all duration-500"
                style={{ width: `${productionStatus.progress}%` }}
              />
            </div>
          </div>

          {/* Status Items */}
          <div className="space-y-3">
            <div className={`flex items-center gap-3 ${productionStatus.images_done ? 'text-green-400' : 'text-gray-500'}`}>
              <span className="text-xl">{productionStatus.images_done ? '✅' : '⏳'}</span>
              <span>Изображения: {productionStatus.images_generated}/{project.scenario.total_scenes}</span>
            </div>
            <div className={`flex items-center gap-3 ${productionStatus.videos_done ? 'text-green-400' : 'text-gray-500'}`}>
              <span className="text-xl">{productionStatus.videos_done ? '✅' : '⏳'}</span>
              <span>Видео: {productionStatus.videos_generated}/{project.scenario.total_scenes}</span>
            </div>
            <div className={`flex items-center gap-3 ${productionStatus.voice_done ? 'text-green-400' : 'text-gray-500'}`}>
              <span className="text-xl">{productionStatus.voice_done ? '✅' : '⏳'}</span>
              <span>Озвучка</span>
            </div>
          </div>

          {productionStatus.estimated_time && (
            <div className="mt-4 text-sm text-gray-400">
              ⏱️ Примерно {productionStatus.estimated_time} минут осталось
            </div>
          )}
        </div>
      )}

      {/* Download Section - когда готово */}
      {isCompleted && (
        <div className="mb-8">
          <div className="p-6 rounded-xl bg-gradient-to-br from-green-600/20 to-emerald-600/20 border border-green-500/30 mb-6">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-full bg-green-500/20 flex items-center justify-center">
                <span className="text-2xl">✅</span>
              </div>
              <div>
                <h2 className="text-2xl font-bold">Видео готово!</h2>
                <p className="text-gray-400">Все файлы сгенерированы и готовы к скачиванию</p>
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            {/* Images */}
            <div className="p-6 rounded-xl bg-gray-800/50 border border-gray-700">
              <div className="flex items-center gap-3 mb-4">
                <div className="text-3xl">🎨</div>
                <div>
                  <h3 className="font-bold text-lg">Изображения</h3>
                  <p className="text-sm text-gray-400">{project.images?.length || 0} файлов</p>
                </div>
              </div>
              <button
                onClick={() => downloadZip(project.images, 'images.zip')}
                className="w-full py-3 px-4 rounded-lg bg-purple-600 hover:bg-purple-700 transition flex items-center justify-center gap-2 font-semibold"
              >
                <Download className="w-4 h-4" />
                Скачать ZIP
              </button>
            </div>

            {/* Videos */}
            <div className="p-6 rounded-xl bg-gray-800/50 border border-gray-700">
              <div className="flex items-center gap-3 mb-4">
                <div className="text-3xl">🎬</div>
                <div>
                  <h3 className="font-bold text-lg">Видео клипы</h3>
                  <p className="text-sm text-gray-400">{project.videos?.length || 0} файлов</p>
                </div>
              </div>
              <button
                onClick={() => downloadZip(project.videos, 'videos.zip')}
                className="w-full py-3 px-4 rounded-lg bg-purple-600 hover:bg-purple-700 transition flex items-center justify-center gap-2 font-semibold"
              >
                <Download className="w-4 h-4" />
                Скачать ZIP
              </button>
            </div>

            {/* Voice */}
            <div className="p-6 rounded-xl bg-gray-800/50 border border-gray-700">
              <div className="flex items-center gap-3 mb-4">
                <div className="text-3xl">🎙️</div>
                <div>
                  <h3 className="font-bold text-lg">Озвучка</h3>
                  <p className="text-sm text-gray-400">1 файл MP3</p>
                </div>
              </div>
              <a
                href={project.voiceUrl}
                download
                className="w-full py-3 px-4 rounded-lg bg-purple-600 hover:bg-purple-700 transition flex items-center justify-center gap-2 font-semibold"
              >
                <Download className="w-4 h-4" />
                Скачать MP3
              </a>
            </div>

            {/* JSON */}
            <div className="p-6 rounded-xl bg-gray-800/50 border border-gray-700">
              <div className="flex items-center gap-3 mb-4">
                <div className="text-3xl">📄</div>
                <div>
                  <h3 className="font-bold text-lg">Сценарий JSON</h3>
                  <p className="text-sm text-gray-400">Полные данные</p>
                </div>
              </div>
              <button
                onClick={() => downloadJSON(project.scenario)}
                className="w-full py-3 px-4 rounded-lg bg-purple-600 hover:bg-purple-700 transition flex items-center justify-center gap-2 font-semibold"
              >
                <Download className="w-4 h-4" />
                Скачать JSON
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Опциональный раздел "Посмотреть детали" */}
      {project.status !== 'scenario_ready' && (
        <details className="mt-8">
          <summary className="cursor-pointer text-gray-400 hover:text-white transition">
            Посмотреть детали сценария ▼
          </summary>
          <div className="mt-4 space-y-3">
            {project.scenario.scenes.map((scene, i) => (
              <div key={i} className="p-4 rounded-lg bg-gray-800/30 border border-gray-700">
                <div className="flex items-center gap-3 mb-2">
                  <span className="text-sm font-mono text-gray-500">#{scene.id}</span>
                  <span className="px-2 py-1 rounded text-xs bg-gray-700">{scene.section}</span>
                  <span className="text-sm text-gray-400">{scene.duration}s</span>
                </div>
                <p className="text-sm">{scene.voiceover_text}</p>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

// Helper функции
const downloadZip = async (urls: string[], filename: string) => {
  // Создать ZIP из URLs и скачать
  const zip = new JSZip();
  
  for (let i = 0; i < urls.length; i++) {
    const response = await fetch(urls[i]);
    const blob = await response.blob();
    zip.file(`file_${i + 1}.${getExtension(urls[i])}`, blob);
  }
  
  const content = await zip.generateAsync({ type: 'blob' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(content);
  link.download = filename;
  link.click();
};

const downloadJSON = (data: any) => {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'scenario.json';
  link.click();
};
```

---

### 2. Создать API Route для Production

**Файл:** `app/api/start-production/route.ts`

```typescript
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function POST(req: NextRequest) {
  try {
    const { projectId } = await req.json();

    // Получаем проект
    const project = await db.project.findUnique({
      where: { id: projectId }
    });

    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    // Обновляем статус
    await db.project.update({
      where: { id: projectId },
      data: { status: 'production_started' }
    });

    // Создаём запись в production status
    await db.productionStatus.create({
      data: {
        projectId,
        status: 'in_progress',
        progress: 0,
        images_generated: 0,
        videos_generated: 0,
        voice_done: false
      }
    });

    // Запускаем асинхронный процесс production
    // (не ждём завершения, возвращаем ответ сразу)
    startProductionProcess(projectId).catch(console.error);

    return NextResponse.json({ success: true, message: 'Production started' });

  } catch (error) {
    console.error('Error starting production:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// Асинхронный процесс production
async function startProductionProcess(projectId: string) {
  try {
    const project = await db.project.findUnique({ where: { id: projectId } });
    const scenes = project.scenario.scenes;

    // ШАГ 1: Генерация изображений (Kie.ai - Nano Banana)
    await updateStatus(projectId, {
      current_step: 'Генерация изображений...',
      progress: 10
    });

    const images = [];
    const firstImage = await generateImage(scenes[0].image_prompt);
    images.push(firstImage.url);

    await updateStatus(projectId, { images_generated: 1, progress: 15 });

    // Остальные изображения с style reference
    for (let i = 1; i < scenes.length; i++) {
      const img = await generateImage(scenes[i].image_prompt, firstImage.url);
      images.push(img.url);
      
      await updateStatus(projectId, {
        images_generated: i + 1,
        progress: 15 + Math.floor((i / scenes.length) * 30)
      });
    }

    await updateStatus(projectId, { images_done: true, progress: 45 });

    // ШАГ 2: Генерация видео (Seaart)
    await updateStatus(projectId, {
      current_step: 'Анимация видео клипов...',
      progress: 50
    });

    const videos = [];
    for (let i = 0; i < scenes.length; i++) {
      const video = await animateVideo(images[i], scenes[i].animation_prompt);
      videos.push(video.url);
      
      await updateStatus(projectId, {
        videos_generated: i + 1,
        progress: 50 + Math.floor((i / scenes.length) * 35)
      });
    }

    await updateStatus(projectId, { videos_done: true, progress: 85 });

    // ШАГ 3: Озвучка (ElevenLabs)
    await updateStatus(projectId, {
      current_step: 'Создание озвучки...',
      progress: 90
    });

    const voiceText = scenes.map(s => s.voiceover_ssml || s.voiceover_text).join('\n');
    const voice = await generateVoice(voiceText);

    await updateStatus(projectId, { voice_done: true, progress: 95 });

    // Сохраняем результаты
    await db.project.update({
      where: { id: projectId },
      data: {
        images,
        videos,
        voiceUrl: voice.url,
        status: 'production_completed'
      }
    });

    await updateStatus(projectId, {
      status: 'completed',
      progress: 100,
      current_step: 'Готово!'
    });

  } catch (error) {
    console.error('Production error:', error);
    await updateStatus(projectId, {
      status: 'failed',
      error: error.message
    });
  }
}

async function updateStatus(projectId: string, data: any) {
  await db.productionStatus.upsert({
    where: { projectId },
    update: data,
    create: { projectId, ...data }
  });
}

// API wrappers (заглушки - нужно реализовать)
async function generateImage(prompt: string, styleRef?: string) {
  const response = await fetch(process.env.KIEAI_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.KIEAI_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      prompt,
      model: 'nano-banana-pro',
      aspect_ratio: '9:16',
      ...(styleRef && { style_reference: styleRef })
    })
  });
  return response.json();
}

async function animateVideo(imageUrl: string, motionPrompt: string) {
  const response = await fetch(process.env.SEAART_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.SEAART_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      image_url: imageUrl,
      motion_prompt: motionPrompt,
      duration: 4
    })
  });
  return response.json();
}

async function generateVoice(text: string) {
  const response = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${process.env.ELEVENLABS_VOICE_ID}`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': process.env.ELEVENLABS_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        text,
        model_id: 'eleven_multilingual_v3',
        voice_settings: {
          stability: 0.70,
          similarity_boost: 0.75,
          speed: 0.95
        }
      })
    }
  );
  const audioBuffer = await response.arrayBuffer();
  // Загрузить в storage и вернуть URL
  return { url: 'uploaded_url' };
}
```

---

### 3. API Route для статуса

**Файл:** `app/api/production-status/[id]/route.ts`

```typescript
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const status = await db.productionStatus.findUnique({
      where: { projectId: params.id }
    });

    if (!status) {
      return NextResponse.json({
        status: 'not_started',
        progress: 0
      });
    }

    return NextResponse.json(status);

  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
```

---

### 4. Database Schema Update

**Добавить в Prisma schema:**

```prisma
model ProductionStatus {
  id                String   @id @default(uuid())
  projectId         String   @unique
  project           Project  @relation(fields: [projectId], references: [id])
  
  status            String   // 'in_progress', 'completed', 'failed'
  progress          Int      @default(0)
  current_step      String?
  
  images_generated  Int      @default(0)
  images_done       Boolean  @default(false)
  
  videos_generated  Int      @default(0)
  videos_done       Boolean  @default(false)
  
  voice_done        Boolean  @default(false)
  
  estimated_time    Int?     // в минутах
  error             String?
  
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt
}
```

Запустить:
```bash
npx prisma db push
```

---

### 5. Добавить jszip для скачивания

```bash
npm install jszip
```

---

## ✅ ЧЕКЛИСТ РЕАЛИЗАЦИИ

- [ ] Обновить `app/project/[id]/page.tsx` с новым UI
- [ ] Создать `app/api/start-production/route.ts`
- [ ] Создать `app/api/production-status/[id]/route.ts`
- [ ] Обновить Prisma schema (добавить ProductionStatus)
- [ ] Установить `jszip` для скачивания
- [ ] Добавить API ключи в Secrets:
  - KIEAI_API_KEY
  - KIEAI_API_URL
  - SEAART_API_KEY
  - SEAART_API_URL
  - ELEVENLABS_API_KEY
  - ELEVENLABS_VOICE_ID

---

## 🎯 РЕЗУЛЬТАТ

После внедрения:

```
1. Пользователь открывает Project Detail
   ↓
2. Видит: ✅ Сценарий готов
   ↓
3. Видит большую кнопку: 🎬 СОЗДАТЬ ВИДЕО
   ↓
4. Нажимает → Запускается production
   ↓
5. Видит прогресс в реальном времени:
   - Изображения: 15/23
   - Видео: 8/23
   - Озвучка: в очереди
   ↓
6. Через 15-20 минут → ✅ Видео готово!
   ↓
7. Скачивает ZIP файлы:
   - Images.zip (23 файла)
   - Videos.zip (23 файла)
   - Voice.mp3 (1 файл)
   - Scenario.json
```

---

## 📝 NOTES

- Production работает асинхронно (не блокирует UI)
- Polling каждые 2 секунды для обновления статуса
- Все API keys нужно добавить в Replit Secrets
- jszip используется для создания ZIP архивов на клиенте
- Можно добавить оценку времени (estimated_time)

---

**ВСЁ ГОТОВО ДЛЯ REPLIT AGENT!**

Скопируй этот файл в Replit и попроси Agent реализовать.
