// app/new-project/page.tsx (ОБНОВЛЁННАЯ ВЕРСИЯ)
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { TopicSelector } from '@/components/TopicSelector';
import { Sparkles, Settings, Clock } from 'lucide-react';

type Step = 'topic' | 'settings' | 'generating';

interface TopicMetadata {
  structure_type?: 'shock' | 'hero';
  atmosphere?: string;
  viral_potential?: number;
}

export default function NewProject() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('topic');
  const [selectedTopic, setSelectedTopic] = useState('');
  const [topicMetadata, setTopicMetadata] = useState<TopicMetadata>({});
  
  // Settings
  const [duration, setDuration] = useState(75);
  const [atmosphere, setAtmosphere] = useState('dramatic');
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);

  const handleTopicSelect = (topic: string, metadata?: Partial<TopicMetadata>) => {
    setSelectedTopic(topic);
    if (metadata) {
      setTopicMetadata(metadata);
      // Автоматически выставляем atmosphere из metadata
      if (metadata.atmosphere) {
        setAtmosphere(metadata.atmosphere);
      }
    }
    setStep('settings');
  };

  const generateScenario = async () => {
    setIsGenerating(true);
    setStep('generating');
    setProgress(0);

    try {
      // Симуляция прогресса
      const progressInterval = setInterval(() => {
        setProgress(prev => Math.min(prev + 10, 90));
      }, 300);

      const response = await fetch('/api/generate-scenario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: selectedTopic,
          duration,
          atmosphere,
          structure_type: topicMetadata.structure_type || 'shock'
        })
      });

      clearInterval(progressInterval);
      setProgress(100);

      if (response.ok) {
        const data = await response.json();
        
        // Переход к странице проекта
        setTimeout(() => {
          router.push(`/project/${data.projectId}`);
        }, 500);
      } else {
        throw new Error('Failed to generate scenario');
      }

    } catch (error) {
      console.error('Error:', error);
      alert('Ошибка генерации сценария. Попробуйте ещё раз.');
      setIsGenerating(false);
      setStep('settings');
    }
  };

  // Шаг 1: Выбор темы
  if (step === 'topic') {
    return <TopicSelector onSelect={handleTopicSelect} />;
  }

  // Шаг 2: Настройки
  if (step === 'settings') {
    return (
      <div className="max-w-4xl mx-auto p-8">
        <div className="mb-8">
          <button
            onClick={() => setStep('topic')}
            className="text-gray-400 hover:text-white transition mb-4"
          >
            ← Назад к выбору темы
          </button>
          
          <div className="flex items-start gap-4 mb-4">
            <div className="p-3 rounded-lg bg-green-500/20">
              <Sparkles className="w-6 h-6 text-green-400" />
            </div>
            <div>
              <h1 className="text-2xl font-bold mb-1">✅ Тема выбрана</h1>
              <p className="text-xl text-gray-300">{selectedTopic}</p>
              {topicMetadata.structure_type && (
                <span className="inline-block mt-2 px-2 py-1 rounded text-xs bg-purple-500/20 text-purple-400">
                  {topicMetadata.structure_type === 'shock' ? 'ШОКОВЫЙ ФАКТ' : 'ИСТОРИЯ ГЕРОЯ'}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-8">
          {/* Settings Panel */}
          <div className="space-y-6">
            <div className="p-6 rounded-lg bg-gray-800/50 border border-gray-700">
              <div className="flex items-center gap-3 mb-6">
                <Settings className="w-5 h-5 text-purple-400" />
                <h2 className="text-lg font-semibold">Настройки</h2>
              </div>

              {/* Duration */}
              <div className="mb-6">
                <label className="block text-sm font-medium mb-3">
                  Целевая длительность: {duration}s
                </label>
                <input
                  type="range"
                  min={60}
                  max={90}
                  value={duration}
                  onChange={(e) => setDuration(Number(e.target.value))}
                  className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer slider"
                />
                <div className="flex justify-between text-xs text-gray-500 mt-1">
                  <span>60s</span>
                  <span className="text-purple-400">75s оптимально</span>
                  <span>90s</span>
                </div>
              </div>

              {/* Atmosphere */}
              <div>
                <label className="block text-sm font-medium mb-3">
                  Атмосфера
                </label>
                <select
                  value={atmosphere}
                  onChange={(e) => setAtmosphere(e.target.value)}
                  className="
                    w-full px-4 py-2 rounded-lg
                    bg-gray-900 border border-gray-700
                    focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20
                    outline-none transition
                  "
                >
                  <option value="dramatic">Драматичная и напряжённая</option>
                  <option value="dark">Мрачная и жуткая</option>
                  <option value="historical">Историческая и документальная</option>
                  <option value="mysterious">Мистическая и загадочная</option>
                </select>
              </div>
            </div>
          </div>

          {/* AI Pipeline Preview */}
          <div className="space-y-6">
            <div className="p-6 rounded-lg bg-gradient-to-br from-purple-600/10 to-blue-600/10 border border-purple-500/30">
              <div className="flex items-center gap-3 mb-6">
                <Sparkles className="w-5 h-5 text-purple-400" />
                <h2 className="text-lg font-semibold">AI-конвейер</h2>
              </div>

              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-purple-500/20 flex items-center justify-center text-sm font-semibold text-purple-400">
                    1
                  </div>
                  <div>
                    <div className="font-medium">Сценарий</div>
                    <div className="text-sm text-gray-400">22-25 сцен с таймингом</div>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-purple-500/20 flex items-center justify-center text-sm font-semibold text-purple-400">
                    2
                  </div>
                  <div>
                    <div className="font-medium">Промпты для изображений</div>
                    <div className="text-sm text-gray-400">Кинематографичные иллюстрации 9:16</div>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-purple-500/20 flex items-center justify-center text-sm font-semibold text-purple-400">
                    3
                  </div>
                  <div>
                    <div className="font-medium">Промпты для анимации</div>
                    <div className="text-sm text-gray-400">4-сек клипы с движением камеры</div>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-purple-500/20 flex items-center justify-center text-sm font-semibold text-purple-400">
                    4
                  </div>
                  <div>
                    <div className="font-medium">Озвучка / SSML</div>
                    <div className="text-sm text-gray-400">Эмоциональная разметка повествования</div>
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-6 border-t border-purple-500/20">
                <div className="flex items-center gap-2 text-sm text-gray-400">
                  <Clock className="w-4 h-4" />
                  <span>Время генерации: ~30 секунд</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Generate Button */}
        <div className="mt-8">
          <button
            onClick={generateScenario}
            disabled={isGenerating}
            className="
              w-full py-4 px-6 rounded-lg
              bg-gradient-to-r from-purple-600 to-blue-600
              hover:from-purple-700 hover:to-blue-700
              disabled:opacity-50 disabled:cursor-not-allowed
              transition-all shadow-lg shadow-purple-500/25
              font-semibold text-lg
              flex items-center justify-center gap-3
            "
          >
            <Sparkles className="w-5 h-5" />
            Сгенерировать сценарий
          </button>
        </div>
      </div>
    );
  }

  // Шаг 3: Генерация
  if (step === 'generating') {
    return (
      <div className="max-w-2xl mx-auto p-8 flex items-center justify-center min-h-[60vh]">
        <div className="w-full">
          <div className="text-center mb-8">
            <div className="inline-block p-4 rounded-full bg-purple-500/20 mb-4">
              <Sparkles className="w-8 h-8 text-purple-400 animate-pulse" />
            </div>
            <h1 className="text-2xl font-bold mb-2">🧠 AI создаёт ваш ролик...</h1>
            <p className="text-gray-400">Тема: {selectedTopic}</p>
          </div>

          {/* Progress Bar */}
          <div className="mb-8">
            <div className="w-full h-3 bg-gray-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-purple-600 to-blue-600 transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="text-center text-sm text-gray-400 mt-2">
              {progress}%
            </div>
          </div>

          {/* Status Messages */}
          <div className="space-y-3">
            <div className={`flex items-center gap-3 ${progress >= 20 ? 'text-green-400' : 'text-gray-500'}`}>
              {progress >= 20 ? '✅' : '⏳'} Анализ темы
            </div>
            <div className={`flex items-center gap-3 ${progress >= 40 ? 'text-green-400' : 'text-gray-500'}`}>
              {progress >= 40 ? '✅' : '⏳'} Выбор структуры ({topicMetadata.structure_type?.toUpperCase()})
            </div>
            <div className={`flex items-center gap-3 ${progress >= 60 ? 'text-green-400' : 'text-gray-500'}`}>
              {progress >= 60 ? '✅' : '⏳'} Создание 22-25 сцен...
            </div>
            <div className={`flex items-center gap-3 ${progress >= 80 ? 'text-green-400' : 'text-gray-500'}`}>
              {progress >= 80 ? '✅' : '⏳'} Генерация промптов...
            </div>
            <div className={`flex items-center gap-3 ${progress >= 100 ? 'text-green-400' : 'text-gray-500'}`}>
              {progress >= 100 ? '✅' : '⏳'} Финализация...
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
