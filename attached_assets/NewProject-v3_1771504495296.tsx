// app/new-project/page.tsx (v3 - УПРОЩЁННАЯ ВЕРСИЯ)
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { TopicSelector } from '@/components/TopicSelector';
import { Sparkles, Settings2, Zap } from 'lucide-react';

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
  
  // Настройки (упрощённые)
  const [duration, setDuration] = useState(75);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentStatus, setCurrentStatus] = useState('');

  const handleTopicSelect = (topic: string, metadata?: Partial<TopicMetadata>) => {
    setSelectedTopic(topic);
    if (metadata) {
      setTopicMetadata(metadata);
    }
    setStep('settings');
  };

  const generateScenario = async () => {
    setIsGenerating(true);
    setStep('generating');
    setProgress(0);
    setCurrentStatus('Анализирую тему...');

    try {
      // Симуляция прогресса с обновлением статусов
      const statuses = [
        { progress: 15, text: 'Анализирую тему...' },
        { progress: 30, text: `Выбрана структура: ${topicMetadata.structure_type === 'shock' ? 'ШОКОВЫЙ ФАКТ' : 'ИСТОРИЯ ГЕРОЯ'}` },
        { progress: 50, text: 'Создаю сцены...' },
        { progress: 70, text: 'Генерирую промпты для изображений...' },
        { progress: 85, text: 'Добавляю движение камеры...' },
        { progress: 95, text: 'Создаю озвучку...' },
      ];

      let currentIndex = 0;
      const progressInterval = setInterval(() => {
        if (currentIndex < statuses.length) {
          setProgress(statuses[currentIndex].progress);
          setCurrentStatus(statuses[currentIndex].text);
          currentIndex++;
        }
      }, 800);

      const response = await fetch('/api/generate-scenario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: selectedTopic,
          duration,
          atmosphere: topicMetadata.atmosphere || 'dramatic',
          structure_type: topicMetadata.structure_type || 'shock'
        })
      });

      clearInterval(progressInterval);
      setProgress(100);
      setCurrentStatus('Готово!');

      if (response.ok) {
        const data = await response.json();
        
        setTimeout(() => {
          router.push(`/project/${data.projectId}`);
        }, 500);
      } else {
        throw new Error('Failed to generate scenario');
      }

    } catch (error) {
      console.error('Error:', error);
      alert('Ошибка генерации. Попробуйте ещё раз.');
      setIsGenerating(false);
      setStep('settings');
    }
  };

  // Шаг 1: Выбор темы
  if (step === 'topic') {
    return <TopicSelector onSelect={handleTopicSelect} />;
  }

  // Шаг 2: Настройки (упрощённые)
  if (step === 'settings') {
    return (
      <div className="max-w-4xl mx-auto p-8">
        <button
          onClick={() => setStep('topic')}
          className="text-gray-400 hover:text-white transition mb-6"
        >
          ← Изменить тему
        </button>

        <div className="mb-8">
          <div className="inline-flex items-center gap-3 mb-4 px-4 py-2 rounded-lg bg-green-500/10 border border-green-500/30">
            <Sparkles className="w-5 h-5 text-green-400" />
            <span className="text-green-400 font-medium">Тема выбрана</span>
          </div>
          
          <h1 className="text-3xl font-bold mb-2">{selectedTopic}</h1>
          
          {topicMetadata.structure_type && (
            <div className="flex items-center gap-3 mt-3">
              <span className="px-3 py-1 rounded-full text-sm bg-purple-500/20 text-purple-400 border border-purple-500/30">
                {topicMetadata.structure_type === 'shock' ? '⚡ ШОКОВЫЙ ФАКТ' : '🎭 ИСТОРИЯ ГЕРОЯ'}
              </span>
              {topicMetadata.viral_potential && (
                <span className="text-yellow-500">
                  {'⭐'.repeat(topicMetadata.viral_potential)}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="grid md:grid-cols-2 gap-8 mb-8">
          {/* Настройки */}
          <div>
            <div className="p-6 rounded-xl bg-gray-800/50 border border-gray-700">
              <div className="flex items-center gap-3 mb-6">
                <Settings2 className="w-5 h-5 text-purple-400" />
                <h2 className="text-xl font-semibold">Настройки</h2>
              </div>

              <div>
                <label className="block text-sm font-medium mb-3">
                  Длительность: <span className="text-purple-400">{duration}s</span>
                </label>
                <input
                  type="range"
                  min={60}
                  max={90}
                  value={duration}
                  onChange={(e) => setDuration(Number(e.target.value))}
                  className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer slider"
                />
                <div className="flex justify-between text-xs text-gray-500 mt-2">
                  <span>Быстро (60s)</span>
                  <span className="text-purple-400">Оптимально (75s)</span>
                  <span>Детально (90s)</span>
                </div>
              </div>
            </div>
          </div>

          {/* Что получите */}
          <div>
            <div className="p-6 rounded-xl bg-gradient-to-br from-purple-600/10 to-blue-600/10 border border-purple-500/30">
              <div className="flex items-center gap-3 mb-6">
                <Zap className="w-5 h-5 text-purple-400" />
                <h2 className="text-xl font-semibold">Что получите</h2>
              </div>

              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <div className="flex-shrink-0 w-6 h-6 rounded-full bg-purple-500/20 flex items-center justify-center text-xs font-semibold text-purple-400">
                    ✓
                  </div>
                  <div>
                    <div className="font-medium">Готовый сценарий</div>
                    <div className="text-sm text-gray-400">С полным текстом озвучки</div>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="flex-shrink-0 w-6 h-6 rounded-full bg-purple-500/20 flex items-center justify-center text-xs font-semibold text-purple-400">
                    ✓
                  </div>
                  <div>
                    <div className="font-medium">Промпты для изображений</div>
                    <div className="text-sm text-gray-400">Готовые для Kie.ai</div>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="flex-shrink-0 w-6 h-6 rounded-full bg-purple-500/20 flex items-center justify-center text-xs font-semibold text-purple-400">
                    ✓
                  </div>
                  <div>
                    <div className="font-medium">Промпты для анимации</div>
                    <div className="text-sm text-gray-400">С движением камеры</div>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="flex-shrink-0 w-6 h-6 rounded-full bg-purple-500/20 flex items-center justify-center text-xs font-semibold text-purple-400">
                    ✓
                  </div>
                  <div>
                    <div className="font-medium">SSML для озвучки</div>
                    <div className="text-sm text-gray-400">С эмоциональными тегами</div>
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-6 border-t border-purple-500/20">
                <div className="text-sm text-gray-400">
                  ⏱️ Генерация: ~30 секунд
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Generate Button */}
        <button
          onClick={generateScenario}
          disabled={isGenerating}
          className="
            w-full py-5 px-6 rounded-xl
            bg-gradient-to-r from-purple-600 to-blue-600
            hover:from-purple-700 hover:to-blue-700
            disabled:opacity-50 disabled:cursor-not-allowed
            transition-all shadow-xl shadow-purple-500/30
            font-bold text-xl
            flex items-center justify-center gap-3
          "
        >
          <Sparkles className="w-6 h-6" />
          Создать вирусный ролик
        </button>
      </div>
    );
  }

  // Шаг 3: Генерация
  if (step === 'generating') {
    return (
      <div className="max-w-2xl mx-auto p-8 flex items-center justify-center min-h-[70vh]">
        <div className="w-full">
          <div className="text-center mb-12">
            <div className="inline-block p-6 rounded-full bg-purple-500/20 mb-6 relative">
              <Sparkles className="w-12 h-12 text-purple-400 animate-pulse" />
              <div className="absolute inset-0 rounded-full bg-purple-500/30 animate-ping" />
            </div>
            <h1 className="text-3xl font-bold mb-3">🧠 AI создаёт ваш ролик...</h1>
            <p className="text-xl text-gray-400">{selectedTopic}</p>
          </div>

          {/* Progress Bar */}
          <div className="mb-8">
            <div className="flex justify-between items-center mb-3">
              <span className="text-sm font-medium text-gray-400">{currentStatus}</span>
              <span className="text-sm font-bold text-purple-400">{progress}%</span>
            </div>
            <div className="w-full h-3 bg-gray-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-purple-600 via-purple-500 to-blue-600 transition-all duration-500 ease-out relative overflow-hidden"
                style={{ width: `${progress}%` }}
              >
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent animate-shimmer" />
              </div>
            </div>
          </div>

          {/* Status Checklist */}
          <div className="space-y-3 bg-gray-800/30 rounded-xl p-6 border border-gray-700">
            <div className={`flex items-center gap-3 transition-all ${progress >= 15 ? 'text-green-400' : 'text-gray-500'}`}>
              <span className="text-xl">{progress >= 15 ? '✅' : '⏳'}</span>
              <span>Анализ темы</span>
            </div>
            <div className={`flex items-center gap-3 transition-all ${progress >= 30 ? 'text-green-400' : 'text-gray-500'}`}>
              <span className="text-xl">{progress >= 30 ? '✅' : '⏳'}</span>
              <span>Выбор структуры ({topicMetadata.structure_type?.toUpperCase()})</span>
            </div>
            <div className={`flex items-center gap-3 transition-all ${progress >= 50 ? 'text-green-400' : 'text-gray-500'}`}>
              <span className="text-xl">{progress >= 50 ? '✅' : '⏳'}</span>
              <span>Создание сцен</span>
            </div>
            <div className={`flex items-center gap-3 transition-all ${progress >= 70 ? 'text-green-400' : 'text-gray-500'}`}>
              <span className="text-xl">{progress >= 70 ? '✅' : '⏳'}</span>
              <span>Генерация промптов</span>
            </div>
            <div className={`flex items-center gap-3 transition-all ${progress >= 100 ? 'text-green-400' : 'text-gray-500'}`}>
              <span className="text-xl">{progress >= 100 ? '✅' : '⏳'}</span>
              <span>Финализация</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
