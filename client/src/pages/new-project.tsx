import { useState, useEffect, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Sparkles,
  ArrowLeft,
  Settings2,
  Zap,
  Check,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { TopicSelector, type TopicItem } from "@/components/topic-selector";

type Step = "topic" | "settings" | "generating";

interface TopicMetadata {
  structure_type?: "shock" | "hero";
  atmosphere?: string;
  viral_potential?: number;
}

const progressStatuses = [
  { at: 15, text: "Анализирую тему..." },
  { at: 30, text: "Выбираю структуру сценария..." },
  { at: 50, text: "Создаю сцены..." },
  { at: 70, text: "Генерирую промпты для изображений..." },
  { at: 85, text: "Добавляю движение камеры..." },
  { at: 95, text: "Создаю озвучку..." },
];

export default function NewProject() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [step, setStep] = useState<Step>("topic");
  const [selectedTopic, setSelectedTopic] = useState("");
  const [topicMetadata, setTopicMetadata] = useState<TopicMetadata>({});
  const [duration, setDuration] = useState([75]);
  const [progress, setProgress] = useState(0);
  const [currentStatus, setCurrentStatus] = useState("");
  const progressInterval = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (progressInterval.current) clearInterval(progressInterval.current);
    };
  }, []);

  const handleTopicSelect = (topic: string, metadata?: Partial<TopicItem>) => {
    setSelectedTopic(topic);
    if (metadata) {
      setTopicMetadata(metadata as TopicMetadata);
    }
    setStep("settings");
  };

  const generateMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/projects/generate", {
        topic: selectedTopic,
        duration: duration[0],
        atmosphere: topicMetadata.atmosphere || "dramatic",
      });
      return res.json();
    },
    onSuccess: (data) => {
      if (progressInterval.current) clearInterval(progressInterval.current);
      setProgress(100);
      setCurrentStatus("Готово!");
      queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      setTimeout(() => {
        navigate(`/project/${data.projectId}`);
      }, 600);
    },
    onError: (error: Error) => {
      if (progressInterval.current) clearInterval(progressInterval.current);
      toast({
        title: "Ошибка генерации",
        description: error.message,
        variant: "destructive",
      });
      setStep("settings");
    },
  });

  const handleGenerate = () => {
    setStep("generating");
    setProgress(0);
    setCurrentStatus("Анализирую тему...");

    let idx = 0;
    progressInterval.current = setInterval(() => {
      if (idx < progressStatuses.length) {
        setProgress(progressStatuses[idx].at);
        setCurrentStatus(progressStatuses[idx].text);
        idx++;
      }
    }, 800);

    generateMutation.mutate();
  };

  if (step === "topic") {
    return <TopicSelector onSelect={handleTopicSelect} />;
  }

  if (step === "settings") {
    return (
      <div className="h-full overflow-y-auto p-6">
        <div className="max-w-3xl mx-auto space-y-6">
          <button
            onClick={() => setStep("topic")}
            className="text-muted-foreground hover:text-foreground transition text-sm flex items-center gap-1"
            data-testid="button-back-to-topics"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Изменить тему
          </button>

          <div>
            <Badge variant="default" className="mb-3" data-testid="badge-topic-selected">
              Тема выбрана
            </Badge>
            <h1 className="text-2xl font-bold mb-1" data-testid="text-selected-topic">
              {selectedTopic}
            </h1>
            {topicMetadata.structure_type && (
              <div className="flex items-center gap-2 mt-2 flex-wrap">
                <Badge variant="secondary" data-testid="badge-structure-type">
                  {topicMetadata.structure_type === "shock"
                    ? "ШОКОВЫЙ ФАКТ"
                    : "ИСТОРИЯ ГЕРОЯ"}
                </Badge>
              </div>
            )}
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Settings2 className="w-4 h-4" />
                  Настройки
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-2">
                  <Label className="text-sm" data-testid="text-duration-label">
                    Длительность: <span className="text-primary">{duration[0]}с</span>
                  </Label>
                  <Slider
                    value={duration}
                    onValueChange={setDuration}
                    min={60}
                    max={90}
                    step={5}
                    data-testid="slider-duration"
                  />
                  <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                    <span>Быстро (60с)</span>
                    <span className="text-primary">Оптимально (75с)</span>
                    <span>Детально (90с)</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-primary/20 bg-gradient-to-br from-primary/5 to-primary/10">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Zap className="w-4 h-4" />
                  Что получите
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-3">
                  <ResultItem
                    label="Готовый сценарий"
                    desc="С полным текстом озвучки"
                  />
                  <ResultItem
                    label="Промпты для изображений"
                    desc="Готовые для Kie.ai"
                  />
                  <ResultItem
                    label="Промпты для анимации"
                    desc="С движением камеры"
                  />
                  <ResultItem
                    label="SSML для озвучки"
                    desc="С эмоциональными тегами"
                  />
                </div>
                <div className="mt-4 pt-4 border-t text-xs text-muted-foreground" data-testid="text-generation-time">
                  Генерация: ~30 секунд
                </div>
              </CardContent>
            </Card>
          </div>

          <Button
            size="lg"
            className="w-full"
            onClick={handleGenerate}
            data-testid="button-create-video"
          >
            <Sparkles className="w-5 h-5 mr-2" />
            Создать вирусный ролик
          </Button>
        </div>
      </div>
    );
  }

  if (step === "generating") {
    return (
      <div className="flex items-center justify-center h-full p-6">
        <div className="max-w-lg w-full space-y-8">
          <div className="text-center">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/10 mb-4 relative">
              <Sparkles className="w-8 h-8 text-primary animate-pulse" />
              <div className="absolute inset-0 rounded-full bg-primary/20 animate-ping" />
            </div>
            <h1 className="text-2xl font-bold mb-2" data-testid="text-generating-title">
              AI создаёт ваш ролик...
            </h1>
            <p className="text-muted-foreground text-sm" data-testid="text-generating-topic">
              {selectedTopic}
            </p>
          </div>

          <div>
            <div className="flex justify-between items-center mb-2">
              <span className="text-sm text-muted-foreground" data-testid="text-progress-status">
                {currentStatus}
              </span>
              <span className="text-sm font-bold text-primary" data-testid="text-progress-percent">
                {progress}%
              </span>
            </div>
            <div className="w-full h-2.5 bg-muted rounded-full overflow-hidden">
              <div
                className="h-full bg-primary rounded-full transition-all duration-500 ease-out relative overflow-hidden"
                style={{ width: `${progress}%` }}
                data-testid="progress-bar"
              >
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent animate-shimmer" />
              </div>
            </div>
          </div>

          <Card>
            <CardContent className="p-4 space-y-2.5">
              <ProgressStep done={progress >= 15} label="Анализ темы" />
              <ProgressStep
                done={progress >= 30}
                label={`Выбор структуры (${
                  topicMetadata.structure_type === "hero"
                    ? "ИСТОРИЯ ГЕРОЯ"
                    : "ШОКОВЫЙ ФАКТ"
                })`}
              />
              <ProgressStep done={progress >= 50} label="Создание сцен" />
              <ProgressStep done={progress >= 70} label="Генерация промптов" />
              <ProgressStep done={progress >= 100} label="Финализация" />
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return null;
}

function ResultItem({ label, desc }: { label: string; desc: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <div className="flex-shrink-0 w-5 h-5 rounded-full bg-primary/20 flex items-center justify-center mt-0.5">
        <Check className="w-3 h-3 text-primary" />
      </div>
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{desc}</p>
      </div>
    </div>
  );
}

function ProgressStep({ done, label }: { done: boolean; label: string }) {
  return (
    <div className={`flex items-center gap-2.5 transition-colors ${done ? "text-foreground" : "text-muted-foreground/50"}`}>
      {done ? (
        <div className="w-5 h-5 rounded-full bg-green-500/20 flex items-center justify-center flex-shrink-0">
          <Check className="w-3 h-3 text-green-500" />
        </div>
      ) : (
        <Loader2 className="w-5 h-5 animate-spin flex-shrink-0 text-muted-foreground/30" />
      )}
      <span className="text-sm">{label}</span>
    </div>
  );
}
