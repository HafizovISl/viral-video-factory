// components/TopicSelector.tsx (v3 - УПРОЩЁННАЯ ВЕРСИЯ)
'use client';

import { useState } from 'react';
import { Sparkles, RefreshCw, ArrowRight, ChevronDown } from 'lucide-react';

interface Topic {
  title: string;
  description: string;
  key_facts: string[];
  viral_potential: number;
  structure_type: 'shock' | 'hero';
  atmosphere: string;
  why_viral?: string;
}

interface TopicSelectorProps {
  onSelect: (topic: string, metadata?: Partial<Topic>) => void;
}

export function TopicSelector({ onSelect }: TopicSelectorProps) {
  const [showTopics, setShowTopics] = useState(false);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [selectedMetadata, setSelectedMetadata] = useState<Partial<Topic> | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualInput, setManualInput] = useState('');

  const generateTopics = async () => {
    setIsGenerating(true);
    setShowTopics(false);
    
    try {
      const response = await fetch('/api/generate-topics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: 'mixed', count: 10 })
      });
      
      const data = await response.json();
      
      if (data.success && data.topics) {
        setTopics(data.topics);
        setShowTopics(true);
      } else {
        console.error('Failed to generate topics:', data.error);
        if (data.topics) {
          setTopics(data.topics);
          setShowTopics(true);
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
    if (showTopics && selectedTopic && selectedMetadata) {
      onSelect(selectedTopic, selectedMetadata);
    } else if (showManualInput && manualInput.trim()) {
      onSelect(manualInput.trim());
    }
  };

  // Главный экран: одна большая кнопка
  if (!showTopics && !showManualInput) {
    return (
      <div className="max-w-3xl mx-auto p-8">
        <div className="text-center mb-12">
          <h1 className="text-4xl font-bold mb-3">🎬 Создать вирусный ролик</h1>
          <p className="text-xl text-gray-400">
            AI сам придумает лучшие темы на основе анализа миллионов роликов
          </p>
        </div>

        {/* ГЛАВНАЯ КНОПКА */}
        <button
          onClick={generateTopics}
          disabled={isGenerating}
          className="
            w-full p-8 rounded-2xl
            bg-gradient-to-br from-purple-600 to-blue-600
            hover:from-purple-700 hover:to-blue-700
            disabled:opacity-50 disabled:cursor-not-allowed
            transition-all shadow-2xl shadow-purple-500/30
            group relative overflow-hidden
          "
        >
          {/* Animated background */}
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-1000" />
          
          <div className="relative">
            <div className="flex items-center justify-center gap-4 mb-3">
              {isGenerating ? (
                <RefreshCw className="w-8 h-8 text-white animate-spin" />
              ) : (
                <Sparkles className="w-8 h-8 text-white" />
              )}
              <span className="text-3xl font-bold text-white">
                {isGenerating ? 'Генерирую темы...' : 'Сгенерировать 10 вирусных тем'}
              </span>
            </div>
            
            {!isGenerating && (
              <p className="text-white/80 text-lg">
                Робот сам выберет самые шокирующие исторические события
              </p>
            )}
          </div>
        </button>

        {/* Мелкая опция внизу */}
        {!isGenerating && (
          <div className="mt-8 text-center">
            <button
              onClick={() => setShowManualInput(true)}
              className="text-gray-400 hover:text-white transition text-sm underline"
            >
              или ввести свою тему
            </button>
          </div>
        )}
      </div>
    );
  }

  // Экран с темами
  if (showTopics) {
    return (
      <div className="max-w-5xl mx-auto p-8">
        <div className="mb-6">
          <h1 className="text-3xl font-bold mb-2">🧠 10 готовых вирусных тем</h1>
          <p className="text-gray-400">
            Все темы основаны на реальных исторических событиях
          </p>
        </div>

        <div className="space-y-3 mb-6">
          {topics.map((topic, i) => (
            <div
              key={i}
              onClick={() => handleTopicClick(topic)}
              className={`
                p-5 rounded-xl border-2 cursor-pointer transition-all
                ${selectedTopic === topic.title 
                  ? 'border-purple-500 bg-purple-500/10 shadow-lg shadow-purple-500/20' 
                  : 'border-gray-700 bg-gray-800/30 hover:border-gray-600 hover:bg-gray-800/50'
                }
              `}
            >
              <div className="flex items-start gap-4">
                {/* Checkbox */}
                <div className="flex-shrink-0 mt-1">
                  <div className={`
                    w-6 h-6 rounded border-2 flex items-center justify-center
                    ${selectedTopic === topic.title 
                      ? 'bg-purple-500 border-purple-500' 
                      : 'border-gray-600'
                    }
                  `}>
                    {selectedTopic === topic.title && (
                      <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 20 20">
                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                      </svg>
                    )}
                  </div>
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <h3 className="font-bold text-lg leading-tight">
                      {topic.title}
                    </h3>
                    
                    {/* Badges */}
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span className="px-2 py-1 rounded text-xs font-medium bg-gray-700 text-gray-300 whitespace-nowrap">
                        {topic.structure_type === 'shock' ? 'ШОКОВЫЙ ФАКТ' : 'ИСТОРИЯ ГЕРОЯ'}
                      </span>
                    </div>
                  </div>
                  
                  <p className="text-sm text-gray-400 mb-3 leading-relaxed">
                    {topic.description}
                  </p>
                  
                  {/* Key Facts */}
                  <div className="flex flex-wrap gap-2 mb-3">
                    {topic.key_facts.map((fact, idx) => (
                      <span 
                        key={idx}
                        className="px-2 py-1 rounded text-xs bg-gray-900/50 text-gray-400 border border-gray-700"
                      >
                        {fact}
                      </span>
                    ))}
                  </div>
                  
                  {/* Viral Potential */}
                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-gray-500">Viral potential:</span>
                    <span className="text-yellow-500">
                      {'⭐'.repeat(topic.viral_potential)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Action Buttons */}
        <div className="flex gap-3">
          <button
            onClick={generateTopics}
            disabled={isGenerating}
            className="
              flex-1 py-3 px-4 rounded-lg
              bg-gray-800 border border-gray-700
              hover:bg-gray-700 hover:border-gray-600
              transition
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
              bg-gradient-to-r from-purple-600 to-blue-600
              hover:from-purple-700 hover:to-blue-700
              disabled:opacity-50 disabled:cursor-not-allowed
              transition
              flex items-center justify-center gap-2
              font-semibold text-lg
            "
          >
            Создать ролик
            <ArrowRight className="w-5 h-5" />
          </button>
        </div>
      </div>
    );
  }

  // Экран ручного ввода (мелкий, внизу)
  if (showManualInput) {
    return (
      <div className="max-w-2xl mx-auto p-8">
        <button
          onClick={() => {
            setShowManualInput(false);
            setManualInput('');
          }}
          className="text-gray-400 hover:text-white transition mb-6 text-sm"
        >
          ← Назад к AI генерации
        </button>

        <div className="mb-6">
          <h2 className="text-2xl font-bold mb-2">✍️ Своя тема</h2>
          <p className="text-gray-400">
            Опишите реальное историческое событие
          </p>
        </div>
        
        <div className="space-y-4">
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
            Создать ролик
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return null;
}
