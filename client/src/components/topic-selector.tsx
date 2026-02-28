import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Sparkles, RefreshCw, ArrowRight, Check, Zap, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

export interface TopicItem {
  title: string;
  description: string;
  key_facts: string[];
  viral_potential: number;
  structure_type: "shock" | "hero" | "absurd" | "triumph" | "mystery";
  atmosphere: string;
  why_viral?: string;
}

interface TopicSelectorProps {
  onSelect: (topic: string, metadata?: Partial<TopicItem>) => void;
}

export function TopicSelector({ onSelect }: TopicSelectorProps) {
  const { toast } = useToast();
  const [showTopics, setShowTopics] = useState(false);
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [selectedMetadata, setSelectedMetadata] = useState<Partial<TopicItem> | null>(null);
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualInput, setManualInput] = useState("");
  const [rejectedTopics, setRejectedTopics] = useState<string[]>([]);

  const generateMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/topics/generate", {
        category: "mixed",
        excludeTopics: rejectedTopics,
      });
      return res.json();
    },
    onSuccess: (data: { success: boolean; topics: TopicItem[] }) => {
      if (data.topics && data.topics.length > 0) {
        setRejectedTopics(prev => [
          ...prev,
          ...topics.map(t => t.title),
        ]);
        setTopics(data.topics);
        setShowTopics(true);
        setSelectedTopic(null);
        setSelectedMetadata(null);
      }
    },
    onError: (error: Error) => {
      toast({
        title: "Ошибка генерации тем",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleTopicClick = (topic: TopicItem) => {
    setSelectedTopic(topic.title);
    setSelectedMetadata({
      structure_type: topic.structure_type,
      atmosphere: topic.atmosphere,
      viral_potential: topic.viral_potential,
    });
  };

  const handleContinue = () => {
    if (showTopics && selectedTopic && selectedMetadata) {
      onSelect(selectedTopic, selectedMetadata);
    } else if (showManualInput && manualInput.trim()) {
      onSelect(manualInput.trim());
    }
  };

  if (!showTopics && !showManualInput) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-6">
        <div className="max-w-2xl w-full text-center space-y-8">
          <div>
            <h1 className="text-3xl font-bold mb-3" data-testid="text-topic-title">
              Создать вирусный ролик
            </h1>
            <p className="text-muted-foreground text-lg" data-testid="text-topic-subtitle">
              AI сам придумает лучшие темы на основе анализа миллионов роликов
            </p>
          </div>

          <Card
            className="cursor-pointer overflow-visible hover-elevate active-elevate-2 border-primary/30 bg-gradient-to-br from-primary/5 to-primary/10"
            onClick={() => generateMutation.mutate()}
            data-testid="card-generate-topics"
          >
            <CardContent className="p-8 flex flex-col items-center gap-4">
              {generateMutation.isPending ? (
                <RefreshCw className="w-10 h-10 text-primary animate-spin" />
              ) : (
                <Sparkles className="w-10 h-10 text-primary" />
              )}
              <div>
                <p className="text-xl font-bold" data-testid="text-generate-label">
                  {generateMutation.isPending ? "Генерирую темы..." : "Сгенерировать 10 вирусных тем"}
                </p>
                {!generateMutation.isPending && (
                  <p className="text-muted-foreground mt-1">
                    Робот сам выберет самые шокирующие исторические события
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          {!generateMutation.isPending && (
            <button
              onClick={() => setShowManualInput(true)}
              className="text-muted-foreground hover:text-foreground transition text-sm underline underline-offset-4"
              data-testid="button-manual-input"
            >
              или ввести свою тему
            </button>
          )}
        </div>
      </div>
    );
  }

  if (showTopics) {
    return (
      <div className="h-full overflow-y-auto p-6">
        <div className="max-w-4xl mx-auto">
          <div className="mb-6">
            <h1 className="text-2xl font-bold mb-1" data-testid="text-topics-list-title">
              10 готовых вирусных тем
            </h1>
            <p className="text-muted-foreground text-sm">
              Все темы основаны на реальных исторических событиях
            </p>
          </div>

          <div className="space-y-3 mb-6">
            {topics.map((topic, i) => (
              <Card
                key={i}
                className={`cursor-pointer overflow-visible transition-all ${
                  selectedTopic === topic.title
                    ? "border-primary ring-1 ring-primary/30"
                    : "hover-elevate"
                }`}
                onClick={() => handleTopicClick(topic)}
                data-testid={`card-topic-${i}`}
              >
                <CardContent className="p-4">
                  <div className="flex items-start gap-3">
                    <div className="flex-shrink-0 mt-1">
                      <div
                        className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-colors ${
                          selectedTopic === topic.title
                            ? "bg-primary border-primary"
                            : "border-muted-foreground/30"
                        }`}
                      >
                        {selectedTopic === topic.title && (
                          <Check className="w-3 h-3 text-primary-foreground" />
                        )}
                      </div>
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-3 mb-1.5 flex-wrap">
                        <h3 className="font-bold text-sm leading-tight" data-testid={`text-topic-title-${i}`}>
                          {topic.title}
                        </h3>
                        <Badge variant="secondary" className="shrink-0 text-xs" data-testid={`badge-type-${i}`}>
                          {topic.structure_type === "shock" ? "ШОКОВЫЙ ФАКТ" :
                           topic.structure_type === "hero" ? "ИСТОРИЯ ГЕРОЯ" :
                           topic.structure_type === "absurd" ? "АБСУРД" :
                           topic.structure_type === "triumph" ? "ТРИУМФ" :
                           topic.structure_type === "mystery" ? "ЗАГАДКА" :
                           "ШОКОВЫЙ ФАКТ"}
                        </Badge>
                      </div>

                      <p className="text-xs text-muted-foreground mb-2.5 leading-relaxed" data-testid={`text-topic-desc-${i}`}>
                        {topic.description}
                      </p>

                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {topic.key_facts.map((fact, idx) => (
                          <Badge key={idx} variant="outline" className="text-xs font-normal" data-testid={`badge-fact-${i}-${idx}`}>
                            {fact}
                          </Badge>
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span>Viral:</span>
                        <span className="flex items-center gap-0.5">
                          {Array.from({ length: topic.viral_potential }).map((_, idx) => (
                            <Star key={idx} className="w-3 h-3 fill-yellow-500 text-yellow-500" />
                          ))}
                        </span>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="flex gap-3 sticky bottom-0 pb-4 pt-2 bg-background/80 backdrop-blur-sm">
            <Button
              variant="outline"
              onClick={() => generateMutation.mutate()}
              disabled={generateMutation.isPending}
              className="flex-1"
              data-testid="button-refresh-topics"
            >
              <RefreshCw className={`w-4 h-4 mr-2 ${generateMutation.isPending ? "animate-spin" : ""}`} />
              {generateMutation.isPending ? "Генерирую..." : "Другие темы"}
            </Button>
            <Button
              onClick={handleContinue}
              disabled={!selectedTopic}
              className="flex-1"
              data-testid="button-continue-topic"
            >
              Создать ролик
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (showManualInput) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-6">
        <div className="max-w-xl w-full space-y-6">
          <button
            onClick={() => {
              setShowManualInput(false);
              setManualInput("");
            }}
            className="text-muted-foreground hover:text-foreground transition text-sm"
            data-testid="button-back-to-ai"
          >
            &larr; Назад к AI генерации
          </button>

          <div>
            <h2 className="text-2xl font-bold mb-1" data-testid="text-manual-title">
              Своя тема
            </h2>
            <p className="text-muted-foreground text-sm">
              Опишите реальное историческое событие
            </p>
          </div>

          <Textarea
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder="Например: 'Охота на Адольфа Эйхмана — секретная операция Моссада в Аргентине'"
            className="min-h-[120px] text-base resize-none"
            data-testid="input-manual-topic"
          />

          <Button
            onClick={handleContinue}
            disabled={!manualInput.trim()}
            className="w-full"
            data-testid="button-continue-manual"
          >
            Создать ролик
            <ArrowRight className="w-4 h-4 ml-2" />
          </Button>
        </div>
      </div>
    );
  }

  return null;
}
