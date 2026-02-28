import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Sparkles, RefreshCw, ArrowRight, Check, Star, Skull, Sword, Laugh, Trophy, Eye, Plus } from "lucide-react";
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

const COLUMN_CONFIG: Record<string, {
  label: string;
  icon: React.ReactNode;
  color: string;
  headerBg: string;
  border: string;
  selectedBorder: string;
  badgeClass: string;
}> = {
  shock: {
    label: "Шоковый факт",
    icon: <Skull className="w-4 h-4" />,
    color: "text-red-400",
    headerBg: "bg-red-500/10 border-red-500/30",
    border: "border-red-500/20",
    selectedBorder: "border-red-400 ring-1 ring-red-400/30",
    badgeClass: "bg-red-500/15 text-red-300 border-red-500/30",
  },
  hero: {
    label: "История героя",
    icon: <Sword className="w-4 h-4" />,
    color: "text-blue-400",
    headerBg: "bg-blue-500/10 border-blue-500/30",
    border: "border-blue-500/20",
    selectedBorder: "border-blue-400 ring-1 ring-blue-400/30",
    badgeClass: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  },
  absurd: {
    label: "Абсурд и нелепость",
    icon: <Laugh className="w-4 h-4" />,
    color: "text-amber-400",
    headerBg: "bg-amber-500/10 border-amber-500/30",
    border: "border-amber-500/20",
    selectedBorder: "border-amber-400 ring-1 ring-amber-400/30",
    badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  },
  triumph: {
    label: "Триумф",
    icon: <Trophy className="w-4 h-4" />,
    color: "text-emerald-400",
    headerBg: "bg-emerald-500/10 border-emerald-500/30",
    border: "border-emerald-500/20",
    selectedBorder: "border-emerald-400 ring-1 ring-emerald-400/30",
    badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  },
  mystery: {
    label: "Загадка",
    icon: <Eye className="w-4 h-4" />,
    color: "text-purple-400",
    headerBg: "bg-purple-500/10 border-purple-500/30",
    border: "border-purple-500/20",
    selectedBorder: "border-purple-400 ring-1 ring-purple-400/30",
    badgeClass: "bg-purple-500/15 text-purple-300 border-purple-500/30",
  },
};

const COLUMN_ORDER: (keyof typeof COLUMN_CONFIG)[] = ["shock", "hero", "mystery", "absurd", "triumph"];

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
        setRejectedTopics(prev => [...prev, ...topics.map(t => t.title)]);
        setTopics(data.topics);
        setShowTopics(true);
        setSelectedTopic(null);
        setSelectedMetadata(null);
      }
    },
    onError: (error: Error) => {
      toast({ title: "Ошибка генерации тем", description: error.message, variant: "destructive" });
    },
  });

  const handleTopicClick = (topic: TopicItem) => {
    setSelectedTopic(topic.title);
    setSelectedMetadata({ structure_type: topic.structure_type, atmosphere: topic.atmosphere, viral_potential: topic.viral_potential });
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

          <div className="grid grid-cols-5 gap-2 max-w-lg mx-auto">
            {COLUMN_ORDER.map(type => {
              const cfg = COLUMN_CONFIG[type];
              return (
                <div key={type} className={`rounded-lg border ${cfg.headerBg} p-2.5 flex flex-col items-center gap-1.5 text-center`}>
                  <span className={cfg.color}>{cfg.icon}</span>
                  <span className="text-[10px] font-medium leading-tight text-muted-foreground">{cfg.label}</span>
                </div>
              );
            })}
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
                  <p className="text-muted-foreground mt-1 text-sm">
                    Шоки, загадки, абсурд, триумфы — разные эмоции, разные форматы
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
    const grouped = COLUMN_ORDER.reduce<Record<string, TopicItem[]>>((acc, type) => {
      acc[type] = topics.filter(t => t.structure_type === type);
      return acc;
    }, {});
    const presentColumns = COLUMN_ORDER.filter(type => grouped[type].length > 0);

    return (
      <div className="h-full flex flex-col">
        <div className="flex-shrink-0 px-4 pt-4 pb-2">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-xl font-bold" data-testid="text-topics-list-title">10 вирусных тем</h1>
              <p className="text-muted-foreground text-xs mt-0.5">Выбери тему → Создать ролик</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => generateMutation.mutate()}
              disabled={generateMutation.isPending}
              data-testid="button-refresh-topics"
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${generateMutation.isPending ? "animate-spin" : ""}`} />
              {generateMutation.isPending ? "Генерирую..." : "Другие темы"}
            </Button>
          </div>
        </div>

        <div className="flex-1 overflow-x-auto px-4 pb-2">
          <div
            className="flex gap-3 h-full"
            style={{ minWidth: `${presentColumns.length * 260}px` }}
          >
            {presentColumns.map(type => {
              const cfg = COLUMN_CONFIG[type];
              const colTopics = grouped[type];
              return (
                <div key={type} className="flex flex-col gap-2" style={{ width: 250, minWidth: 250 }}>
                  <div className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${cfg.headerBg}`}>
                    <span className={cfg.color}>{cfg.icon}</span>
                    <span className={`text-xs font-semibold uppercase tracking-wide ${cfg.color}`}>{cfg.label}</span>
                    <span className="ml-auto text-xs text-muted-foreground">{colTopics.length}</span>
                  </div>

                  <div className="flex flex-col gap-2 overflow-y-auto flex-1 pb-1">
                    {colTopics.map((topic, i) => {
                      const globalIdx = topics.indexOf(topic);
                      const isSelected = selectedTopic === topic.title;
                      return (
                        <Card
                          key={i}
                          className={`cursor-pointer overflow-visible transition-all border ${isSelected ? cfg.selectedBorder : `${cfg.border} hover-elevate`}`}
                          onClick={() => handleTopicClick(topic)}
                          data-testid={`card-topic-${globalIdx}`}
                        >
                          <CardContent className="p-3">
                            <div className="flex items-start gap-2 mb-2">
                              <div
                                className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 mt-0.5 transition-colors ${
                                  isSelected ? "bg-primary border-primary" : "border-muted-foreground/40"
                                }`}
                              >
                                {isSelected && <Check className="w-2.5 h-2.5 text-primary-foreground" />}
                              </div>
                              <h3 className="font-semibold text-xs leading-tight" data-testid={`text-topic-title-${globalIdx}`}>
                                {topic.title}
                              </h3>
                            </div>

                            <p className="text-[11px] text-muted-foreground mb-2 leading-relaxed line-clamp-3" data-testid={`text-topic-desc-${globalIdx}`}>
                              {topic.description}
                            </p>

                            <div className="flex flex-wrap gap-1 mb-2">
                              {topic.key_facts.slice(0, 2).map((fact, idx) => (
                                <span key={idx} className="text-[10px] text-muted-foreground bg-muted/50 rounded px-1.5 py-0.5 leading-tight" data-testid={`badge-fact-${globalIdx}-${idx}`}>
                                  {fact}
                                </span>
                              ))}
                            </div>

                            <div className="flex items-center justify-between">
                              <div className="flex gap-0.5">
                                {Array.from({ length: 5 }).map((_, idx) => (
                                  <Star
                                    key={idx}
                                    className={`w-2.5 h-2.5 ${idx < topic.viral_potential ? "fill-yellow-500 text-yellow-500" : "text-muted-foreground/20"}`}
                                  />
                                ))}
                              </div>
                              {topic.why_viral && (
                                <span className="text-[10px] text-muted-foreground italic truncate max-w-[120px]" title={topic.why_viral}>
                                  {topic.why_viral.slice(0, 40)}{topic.why_viral.length > 40 ? "…" : ""}
                                </span>
                              )}
                            </div>
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            <div className="flex flex-col items-center justify-center" style={{ width: 200, minWidth: 200 }}>
              <button
                onClick={() => setShowManualInput(true)}
                className="flex flex-col items-center gap-2 text-muted-foreground hover:text-foreground transition border border-dashed border-muted-foreground/30 hover:border-muted-foreground/60 rounded-lg p-6 w-full"
                data-testid="button-manual-col"
              >
                <Plus className="w-6 h-6" />
                <span className="text-xs text-center">Своя тема</span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex-shrink-0 px-4 pb-4 pt-2 bg-background/80 backdrop-blur-sm border-t border-border/50">
          <Button
            onClick={handleContinue}
            disabled={!selectedTopic}
            className="w-full"
            data-testid="button-continue-topic"
          >
            {selectedTopic ? `Создать ролик: "${selectedTopic.slice(0, 40)}${selectedTopic.length > 40 ? "…" : ""}"` : "Выбери тему выше"}
            <ArrowRight className="w-4 h-4 ml-2" />
          </Button>
        </div>
      </div>
    );
  }

  if (showManualInput) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-6">
        <div className="max-w-xl w-full space-y-6">
          <button
            onClick={() => { setShowManualInput(false); setManualInput(""); }}
            className="text-muted-foreground hover:text-foreground transition text-sm"
            data-testid="button-back-to-ai"
          >
            &larr; Назад к AI генерации
          </button>

          <div>
            <h2 className="text-2xl font-bold mb-1" data-testid="text-manual-title">Своя тема</h2>
            <p className="text-muted-foreground text-sm">Опишите реальное историческое событие</p>
          </div>

          <Textarea
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder="Например: 'Кольская сверхглубокая скважина — крики из ада'"
            className="min-h-[120px] text-base resize-none"
            data-testid="input-manual-topic"
          />

          <Button onClick={handleContinue} disabled={!manualInput.trim()} className="w-full" data-testid="button-continue-manual">
            Создать ролик
            <ArrowRight className="w-4 h-4 ml-2" />
          </Button>
        </div>
      </div>
    );
  }

  return null;
}
