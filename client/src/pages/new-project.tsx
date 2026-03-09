import { useState, useEffect, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Sparkles,
  Check,
  Loader2,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { TopicSelector, type TopicItem } from "@/components/topic-selector";

type Step = "topic" | "generating" | "batch";

interface TopicMetadata {
  structure_type?: "shock" | "hero" | "absurd" | "triumph" | "mystery" | "russia" | "ancient" | "wonder";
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

interface BatchTopicState {
  topic: string;
  status: "pending" | "generating" | "done" | "error";
  projectId?: number;
}

export default function NewProject() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [step, setStep] = useState<Step>("topic");
  const [selectedTopic, setSelectedTopic] = useState("");
  const [topicMetadata, setTopicMetadata] = useState<TopicMetadata>({});
  const [progress, setProgress] = useState(0);
  const [currentStatus, setCurrentStatus] = useState("");
  const progressInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const [batchTopics, setBatchTopics] = useState<BatchTopicState[]>([]);

  useEffect(() => {
    return () => {
      if (progressInterval.current) clearInterval(progressInterval.current);
    };
  }, []);

  const generateMutation = useMutation({
    mutationFn: async (params: { topic: string; atmosphere: string; provider?: string }) => {
      const res = await apiRequest("POST", "/api/projects/generate", {
        topic: params.topic,
        atmosphere: params.atmosphere,
        provider: params.provider || "claude",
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
      setStep("topic");
    },
  });

  const handleTopicSelect = (topic: string, metadata?: Partial<TopicItem>) => {
    setSelectedTopic(topic);
    const meta = metadata as TopicMetadata || {};
    setTopicMetadata(meta);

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

    generateMutation.mutate({
      topic,
      atmosphere: meta.atmosphere || "dramatic",
      provider: (metadata as any)?.provider || "claude",
    });
  };

  const handleBatchSelect = async (topics: Array<{ topic: string; metadata: Partial<TopicItem> }>) => {
    const initial: BatchTopicState[] = topics.map(t => ({ topic: t.topic, status: "pending" }));
    setBatchTopics(initial);
    setStep("batch");

    await Promise.all(
      topics.map(async ({ topic, metadata }, idx) => {
        setBatchTopics(prev => prev.map((b, i) => i === idx ? { ...b, status: "generating" } : b));
        try {
          const res = await apiRequest("POST", "/api/projects/generate", {
            topic,
            atmosphere: (metadata as TopicMetadata).atmosphere || "dramatic",
            provider: (metadata as any)?.provider || "claude",
          });
          const data = await res.json();
          setBatchTopics(prev => prev.map((b, i) => i === idx ? { ...b, status: "done", projectId: data.projectId } : b));
        } catch {
          setBatchTopics(prev => prev.map((b, i) => i === idx ? { ...b, status: "error" } : b));
        }
      })
    );

    queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
    toast({ title: `Готово! ${topics.length} роликов созданы`, description: "Переходим в дашборд" });
    setTimeout(() => navigate("/"), 1200);
  };

  if (step === "topic") {
    return <TopicSelector onSelect={handleTopicSelect} onSelectBatch={handleBatchSelect} />;
  }

  if (step === "batch") {
    const done = batchTopics.filter(b => b.status === "done").length;
    const total = batchTopics.length;
    const allFinished = batchTopics.every(b => b.status === "done" || b.status === "error");
    return (
      <div className="flex items-center justify-center h-full p-6">
        <div className="max-w-lg w-full space-y-6">
          <div className="text-center">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-emerald-500/10 mb-4">
              <Sparkles className="w-8 h-8 text-emerald-500 animate-pulse" />
            </div>
            <h1 className="text-2xl font-bold mb-1" data-testid="text-batch-title">
              Пакетная генерация {total} роликов
            </h1>
            <p className="text-muted-foreground text-sm">
              {allFinished ? `Готово ${done} из ${total}` : `Генерирую параллельно... ${done}/${total} готово`}
            </p>
          </div>
          <Card>
            <CardContent className="p-4 space-y-3">
              {batchTopics.map((b, i) => (
                <div key={i} className="flex items-start gap-3" data-testid={`batch-item-${i}`}>
                  <div className="flex-shrink-0 mt-0.5">
                    {b.status === "pending" && <Loader2 className="w-4 h-4 text-muted-foreground/30" />}
                    {b.status === "generating" && <Loader2 className="w-4 h-4 text-primary animate-spin" />}
                    {b.status === "done" && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                    {b.status === "error" && <XCircle className="w-4 h-4 text-destructive" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium leading-snug truncate">{b.topic}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {b.status === "pending" && "Ожидает..."}
                      {b.status === "generating" && "Генерирую сценарий..."}
                      {b.status === "done" && "Сценарий готов"}
                      {b.status === "error" && "Ошибка генерации"}
                    </p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
          {!allFinished && (
            <p className="text-center text-xs text-muted-foreground">
              Claude работает параллельно над всеми темами
            </p>
          )}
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
                  topicMetadata.structure_type === "hero" ? "ИСТОРИЯ ГЕРОЯ" :
                  topicMetadata.structure_type === "absurd" ? "АБСУРД" :
                  topicMetadata.structure_type === "triumph" ? "ТРИУМФ" :
                  topicMetadata.structure_type === "mystery" ? "ЗАГАДКА" :
                  topicMetadata.structure_type === "russia" ? "РОССИЯ / СССР" :
                  topicMetadata.structure_type === "ancient" ? "ДРЕВНИЙ МИР" :
                  topicMetadata.structure_type === "wonder" ? "ЧУДО" :
                  "ШОКОВЫЙ ФАКТ"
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
