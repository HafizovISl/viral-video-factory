import { useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { HardHat, Sparkles, Loader2, RefreshCw, Check, ChevronRight, Palette } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

interface StroykaTopic {
  id: number;
  title: string;
  emoji: string;
  description: string;
  location: string;
  atmosphere: string;
}

type Step = "topics" | "settings";

export default function StroykaNewProject() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [step, setStep] = useState<Step>("topics");
  const [topics, setTopics] = useState<StroykaTopic[]>([]);
  const [selectedTopic, setSelectedTopic] = useState<StroykaTopic | null>(null);
  const [previousTitles, setPreviousTitles] = useState<string[]>([]);
  const [imageGenerator, setImageGenerator] = useState<"nano_banana" | "midjourney">("nano_banana");
  const [mjSpeed, setMjSpeed] = useState<"relaxed" | "fast" | "turbo">("turbo");

  const topicsQuery = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("GET", `/api/stroyka/topics?previous=${previousTitles.join("|")}`);
      return res.json();
    },
    onSuccess: (data: StroykaTopic[]) => {
      setTopics(data);
      setPreviousTitles(prev => [...prev, ...data.map(t => t.title)]);
    },
    onError: () => toast({ title: "Ошибка загрузки тем", variant: "destructive" }),
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/stroyka/projects", {
        topic: selectedTopic!.title,
        topicDescription: selectedTopic!.description,
        imageGenerator,
        mjSpeed,
      });
      return res.json();
    },
    onSuccess: (data: any) => navigate(`/stroyka/project/${data.id}`),
    onError: () => toast({ title: "Ошибка создания проекта", variant: "destructive" }),
  });

  if (step === "topics") {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <HardHat className="h-6 w-6 text-primary" />
            Новый проект — Стройка
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            AI предложит 10 вирусных идей для строительного таймлапса
          </p>
        </div>

        {topics.length === 0 ? (
          <div className="flex flex-col items-center justify-center min-h-[40vh] gap-4 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 border border-primary/20">
              <HardHat className="h-8 w-8 text-primary/60" />
            </div>
            <div>
              <h2 className="text-lg font-semibold">Выбери тему проекта</h2>
              <p className="text-sm text-muted-foreground mt-1">
                Нажми кнопку — AI придумает 10 уникальных идей для вирусного таймлапса
              </p>
            </div>
            <Button
              onClick={() => topicsQuery.mutate()}
              disabled={topicsQuery.isPending}
              size="lg"
              data-testid="button-get-topics"
            >
              {topicsQuery.isPending ? (
                <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Придумываю идеи...</>
              ) : (
                <><Sparkles className="h-4 w-4 mr-2" />Получить 10 тем</>
              )}
            </Button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
              {topics.map(topic => (
                <button
                  key={topic.id}
                  data-testid={`button-topic-${topic.id}`}
                  onClick={() => setSelectedTopic(topic)}
                  className={`text-left p-4 rounded-lg border transition-all ${
                    selectedTopic?.id === topic.id
                      ? "border-primary bg-primary/10 ring-1 ring-primary"
                      : "border-border hover:border-primary/40"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <span className="text-xl shrink-0">{topic.emoji}</span>
                    <div className="min-w-0">
                      <div className="font-medium text-sm leading-snug">{topic.title}</div>
                      <div className="text-xs text-muted-foreground mt-1 line-clamp-2">{topic.description}</div>
                      <div className="text-xs text-muted-foreground/60 mt-1">📍 {topic.location}</div>
                    </div>
                  </div>
                </button>
              ))}
            </div>

            <div className="flex gap-3">
              <Button
                variant="outline"
                onClick={() => topicsQuery.mutate()}
                disabled={topicsQuery.isPending}
                data-testid="button-refresh-topics"
              >
                <RefreshCw className={`h-4 w-4 mr-2 ${topicsQuery.isPending ? "animate-spin" : ""}`} />
                Другие темы
              </Button>
              <Button
                className="flex-1"
                disabled={!selectedTopic || topicsQuery.isPending}
                onClick={() => setStep("settings")}
                data-testid="button-next-to-settings"
              >
                Далее
                <ChevronRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Palette className="h-6 w-6 text-primary" />
          Настройки генерации
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Тема: <span className="font-medium text-foreground">{selectedTopic?.emoji} {selectedTopic?.title}</span>
        </p>
      </div>

      <div className="space-y-6 mb-6">
        <div>
          <h2 className="text-sm font-semibold mb-3">Генератор изображений</h2>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setImageGenerator("nano_banana")}
              data-testid="button-generator-nb"
              className={`p-4 rounded-lg border text-left transition-all ${
                imageGenerator === "nano_banana"
                  ? "border-primary bg-primary/10 ring-1 ring-primary"
                  : "border-border hover:border-primary/40"
              }`}
            >
              <div className="font-medium text-sm">⚡ Nano Banana</div>
              <div className="text-xs text-muted-foreground mt-1">Быстро, ~30с на кадр</div>
            </button>
            <button
              onClick={() => setImageGenerator("midjourney")}
              data-testid="button-generator-mj"
              className={`p-4 rounded-lg border text-left transition-all ${
                imageGenerator === "midjourney"
                  ? "border-primary bg-primary/10 ring-1 ring-primary"
                  : "border-border hover:border-primary/40"
              }`}
            >
              <div className="font-medium text-sm">✨ Midjourney</div>
              <div className="text-xs text-muted-foreground mt-1">Высокое качество, ~3 мин/кадр</div>
            </button>
          </div>
        </div>

        {imageGenerator === "midjourney" && (
          <div>
            <h2 className="text-sm font-semibold mb-3">Скорость Midjourney</h2>
            <div className="flex gap-2">
              {(["relaxed", "fast", "turbo"] as const).map(speed => (
                <button
                  key={speed}
                  onClick={() => setMjSpeed(speed)}
                  data-testid={`button-mj-speed-${speed}`}
                  className={`flex-1 py-2 px-3 rounded-lg border text-sm transition-all ${
                    mjSpeed === speed
                      ? "border-primary bg-primary/10 ring-1 ring-primary font-medium"
                      : "border-border hover:border-primary/40"
                  }`}
                >
                  {speed === "relaxed" ? "🐢 Relaxed" : speed === "fast" ? "🚀 Fast" : "⚡ Turbo"}
                </button>
              ))}
            </div>
          </div>
        )}

        <Card className="border-border/60">
          <CardContent className="p-4">
            <h3 className="text-sm font-semibold mb-2">Что будет создано</h3>
            <ul className="text-sm text-muted-foreground space-y-1">
              <li>🖼️ 8 изображений: 5 снаружи (таймлапс) + 2 внутри + 1 герой</li>
              <li>🎬 7 видеоклипов Seedance по 8 секунд (с 2 кадрами переход)</li>
              <li>📹 Финальное видео ~53 секунды с плавными кроссфейдами</li>
            </ul>
          </CardContent>
        </Card>
      </div>

      <div className="flex gap-3">
        <Button variant="outline" onClick={() => setStep("topics")} data-testid="button-back-to-topics">
          Назад
        </Button>
        <Button
          className="flex-1"
          disabled={createMutation.isPending}
          onClick={() => createMutation.mutate()}
          data-testid="button-create-stroyka-project"
        >
          {createMutation.isPending ? (
            <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Создаю...</>
          ) : (
            <><Check className="h-4 w-4 mr-2" />Создать проект</>
          )}
        </Button>
      </div>
    </div>
  );
}
