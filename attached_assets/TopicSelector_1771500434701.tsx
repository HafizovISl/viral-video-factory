// components/TopicSelector.tsx
'use client';

import { useState } from 'react';
import { Sparkles, Edit3, RefreshCw, ArrowRight, ArrowLeft } from 'lucide-react';

interface Topic {
  title: string;
  description: string;
  viral_potential: number;
  structure_type: 'shock' | 'hero';
  atmosphere: string;
  estimated_views?: string;
}

interface TopicSelectorProps {
  onSelect: (topic: string, metadata?: Partial<Topic>) => void;
}

type Mode = 'choose' | 'generate' | 'manual';

export function TopicSelector({ onSelect }: TopicSelectorProps) {
  const [mode, setMode] = useState<Mode>('choose');
  const [topics, setTopics] = useState<Topic[]>([]);
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [selectedMetadata, setSelectedMetadata] = useState<Partial<Topic> | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [manualInput, setManualInput] = useState('');

  const generateTopics = async () => {
    setIsGenerating(true);
    try {
      const response = await fetch('/api/generate-topics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: 'mixed', count: 10 })
      });
      
      const data = await response.json();
      
      if (data.success && data.topics) {
        setTopics(data.topics);
        setMode('generate');
      } else {
        console.error('Failed to generate topics:', data.error);
        // Показываем fallback темы
        if (data.topics) {
          setTopics(data.topics);
          setMode('generate');
        }
      }
    } catch (error) {
      console.error('Error:', error);
      alert('Ошибка генерации тем. Попробуйте ещё раз.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleTopicClick = (topic: Topic) => {
    setSelectedTopic(topic.title);
    setSelectedMetadata({
      structure_type: topic.structure_type,
      atmosphere: topic.atmosphere,
      viral_potential: topic.viral_potential
    });
  };

  const handleContinue = () => {
    if (mode === 'generate' && selectedTopic && selectedMetadata) {
      onSelect(selectedTopic, selectedMetadata);
    } else if (mode === 'manual' && manualInput.trim()) {
      onSelect(manualInput.trim());
    }
  };

  // Режим выбора
  if (mode === 'choose') {
    return (
      <div className="max-w-2xl mx-auto p-8">
        <div className="mb-8">
          <h1 className="text-3xl font-bold mb-2">🎬 Новый проект</h1>
          <p className="text-gray-400">
            Выберите как хотите создать ролик
          </p>
        </div>

        <div className="space-y-4">
          {/* AI Generation */}
          <button
            onClick={generateTopics}
            disabled={isGenerating}
            className="
              w-full p-6 rounded-lg border-2 transition-all
              bg-gradient-to-br from-purple-600/20 to-blue-600/20
              border-purple-500/50 hover:border-purple-400
              disabled:opacity-50 disabled:cursor-not-allowed
              group
            "
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-lg bg-purple-500/20">
                  {isGenerating ? (
                    <RefreshCw className="w-6 h-6 text-purple-400 animate-spin" />
                  ) : (
                    <Sparkles className="w-6 h-6 text-purple-400" />
                  )}
                </div>
                <div className="text-left">
                  <div className="text-lg font-semibold text-white">
                    {isGenerating ? 'Генерирую темы...' : 'AI выберет темы для меня'}
                  </div>
                  <div className="text-sm text-gray-400">
                    10 проверенных идей с высоким потенциалом
                  </div>
                </div>
              </div>
              <ArrowRight className="w-5 h-5 text-gray-400 group-hover:text-white transition" />
            </div>
          </button>

          {/* Divider */}
          <div className="relative py-4">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-gray-700"></div>
            </div>
            <div className="relative flex justify-center">
              <span className="px-4 text-sm text-gray-400 bg-gray-900">или</span>
            </div>
          </div>

          {/* Manual Input */}
          <button
            onClick={() => setMode('manual')}
            className="
              w-full p-6 rounded-lg border-2 transition-all
              bg-gray-800/50 border-gray-700 hover:border-gray-600
              group
            "
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-lg bg-gray-700/50">
                  <Edit3 className="w-6 h-6 text-gray-400" />
                </div>
                <div className="text-left">
                  <div className="text-lg font-semibold text-white">
                    Я сам введу тему
                  </div>
                  <div className="text-sm text-gray-400">
                    Полный контроль над выбором темы
                  </div>
                </div>
              </div>
              <ArrowRight className="w-5 h-5 text-gray-400 group-hover:text-white transition" />
            </div>
          </button>
        </div>
      </div>
    );
  }

  // Режим: AI сгенерил темы
  if (mode === 'generate') {
    return (
      <div className="max-w-4xl mx-auto p-8">
        <div className="mb-6">
          <button
            onClick={() => {
              setMode('choose');
              setSelectedTopic(null);
            }}
            className="flex items-center gap-2 text-gray-400 hover:text-white transition mb-4"
          >
            <ArrowLeft className="w-4 h-4" />
            Назад
          </button>
          
          <h1 className="text-3xl font-bold mb-2">🧠 AI предлагает темы</h1>
          <p className="text-gray-400">
            Выберите тему для вашего вирусного ролика
          </p>
        </div>

        <div className="grid gap-3 mb-6">
          {topics.map((topic, i) => (
            <div
              key={i}
              onClick={() => handleTopicClick(topic)}
              className={`
                p-4 rounded-lg border-2 cursor-pointer transition-all
                ${selectedTopic === topic.title 
                  ? 'border-purple-500 bg-purple-500/10 shadow-lg shadow-purple-500/20' 
                  : 'border-gray-700 bg-gray-800/50 hover:border-gray-600'
                }
              `}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <h3 className="font-semibold text-lg">{topic.title}</h3>
                    <span className="px-2 py-0.5 rounded text-xs bg-gray-700 text-gray-300">
                      {topic.structure_type === 'shock' ? 'ШОКОВЫЙ ФАКТ' : 'ИСТОРИЯ ГЕРОЯ'}
                    </span>
                  </div>
                  <p className="text-sm text-gray-400 mb-3">
                    {topic.description}
                  </p>
                  <div className="flex items-center gap-4 text-xs">
                    <div className="flex items-center gap-1">
                      <span className="text-gray-500">Viral potential:</span>
                      <span className="text-yellow-500">
                        {'⭐'.repeat(topic.viral_potential)}
                      </span>
                    </div>
                    {topic.estimated_views && (
                      <div className="text-gray-500">
                        ~{topic.estimated_views} просмотров
                      </div>
                    )}
                  </div>
                </div>
                
                {selectedTopic === topic.title && (
                  <div className="flex-shrink-0">
                    <div className="w-6 h-6 rounded-full bg-purple-500 flex items-center justify-center">
                      <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                      </svg>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="flex gap-3">
          <button
            onClick={generateTopics}
            disabled={isGenerating}
            className="
              flex-1 py-3 px-4 rounded-lg
              bg-gray-800 border border-gray-700
              hover:bg-gray-700 transition
              disabled:opacity-50 disabled:cursor-not-allowed
              flex items-center justify-center gap-2
            "
          >
            <RefreshCw className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`} />
            {isGenerating ? 'Генерирую...' : 'Другие темы'}
          </button>
          
          <button
            onClick={handleContinue}
            disabled={!selectedTopic}
            className="
              flex-1 py-3 px-4 rounded-lg
              bg-purple-600 hover:bg-purple-700
              disabled:opacity-50 disabled:cursor-not-allowed
              transition flex items-center justify-center gap-2
              font-semibold
            "
          >
            Далее
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  // Режим: ручной ввод
  if (mode === 'manual') {
    const exampleTopics = [
      'Отряд 731',
      'Охота на Эйхмана',
      'Остров Назино',
      'Кольская скважина',
      'MKUltra',
      'Чернобыль'
    ];

    return (
      <div className="max-w-2xl mx-auto p-8">
        <div className="mb-6">
          <button
            onClick={() => {
              setMode('choose');
              setManualInput('');
            }}
            className="flex items-center gap-2 text-gray-400 hover:text-white transition mb-4"
          >
            <ArrowLeft className="w-4 h-4" />
            Назад
          </button>
          
          <h1 className="text-3xl font-bold mb-2">✍️ Введите тему</h1>
          <p className="text-gray-400">
            Опишите тему для вашего вирусного ролика
          </p>
        </div>
        
        <div className="space-y-6">
          <div>
            <label className="block text-sm font-medium mb-2">
              Тема видео
            </label>
            <textarea
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="Например: 'Охота на Адольфа Эйхмана — секретная операция Моссада в Аргентине'"
              className="
                w-full px-4 py-3 rounded-lg
                bg-gray-800 border border-gray-700
                focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20
                outline-none transition
                text-white placeholder-gray-500
              "
              rows={4}
            />
          </div>
          
          <div>
            <p className="text-sm text-gray-400 mb-3">
              💡 Популярные примеры:
            </p>
            <div className="flex flex-wrap gap-2">
              {exampleTopics.map(example => (
                <button
                  key={example}
                  onClick={() => setManualInput(example)}
                  className="
                    px-3 py-1.5 rounded
                    bg-gray-800 border border-gray-700
                    hover:border-gray-600 hover:bg-gray-700
                    text-sm transition
                  "
                >
                  {example}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={handleContinue}
            disabled={!manualInput.trim()}
            className="
              w-full py-3 px-4 rounded-lg
              bg-purple-600 hover:bg-purple-700
              disabled:opacity-50 disabled:cursor-not-allowed
              transition flex items-center justify-center gap-2
              font-semibold
            "
          >
            Далее
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return null;
}
