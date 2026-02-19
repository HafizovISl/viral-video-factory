import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Sparkles,
  ArrowRight,
  Loader2,
  Film,
  Clock,
  Layers,
  Palette,
  Volume2,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const defaultTopics = [
  "Отряд 731 — секретные эксперименты над людьми в Японии",
  "Охота на Адольфа Эйхмана — секретная операция Моссада в Аргентине",
  "Остров Назино — каннибальский эксперимент Сталина",
  "Кольская сверхглубокая скважина — что нашли учёные на глубине 12 км",
  "Штурм Зимнего дворца — последние часы Российской империи",
];

const categories = [
  { value: "mixed", label: "Все категории" },
  { value: "history", label: "История" },
  { value: "science", label: "Наука" },
  { value: "crime", label: "Криминал" },
  { value: "nature", label: "Природа" },
];

export default function NewProject() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [topic, setTopic] = useState("");
  const [duration, setDuration] = useState([75]);
  const [atmosphere, setAtmosphere] = useState("dramatic");
  const [topics, setTopics] = useState<string[]>(defaultTopics);
  const [topicCategory, setTopicCategory] = useState("mixed");

  const generateTopicsMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/topics/generate", {
        category: topicCategory,
      });
      return res.json();
    },
    onSuccess: (data: { topics: string[] }) => {
      setTopics(data.topics);
      toast({
        title: "Темы сгенерированы",
        description: `${data.topics.length} новых тем готовы к выбору.`,
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Ошибка генерации тем",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const generateMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/projects/generate", {
        topic,
        duration: duration[0],
        atmosphere,
      });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      toast({
        title: "Сценарий сгенерирован",
        description: "Ваш сценарий вирусного видео готов к просмотру.",
      });
      navigate(`/project/${data.projectId}`);
    },
    onError: (error: Error) => {
      toast({
        title: "Ошибка генерации",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleGenerate = () => {
    if (!topic.trim()) {
      toast({
        title: "Нужна тема",
        description: "Пожалуйста, введите тему для вашего видео.",
        variant: "destructive",
      });
      return;
    }
    generateMutation.mutate();
  };

  return (
    <div className="flex flex-col h-full overflow-auto">
      <div className="p-6 pb-0">
        <h1 className="text-2xl font-bold" data-testid="text-new-project-title">
          Новый проект
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Введите тему и AI сгенерирует полный сценарий вирусного видео
        </p>
      </div>

      <div className="flex-1 p-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 flex flex-col gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Film className="h-4 w-4" />
                  Тема видео
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <Textarea
                  placeholder="Опишите тему для вирусного видео... например 'Охота на Адольфа Эйхмана — секретная операция Моссада в Аргентине'"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="min-h-[120px] text-base resize-none"
                  data-testid="input-topic"
                />

                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <Label className="text-sm text-muted-foreground" data-testid="text-topics-label">
                      Идеи для вдохновения
                    </Label>
                    <div className="flex items-center gap-2">
                      <Select value={topicCategory} onValueChange={setTopicCategory}>
                        <SelectTrigger className="w-[160px]" data-testid="select-topic-category">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {categories.map((cat) => (
                            <SelectItem key={cat.value} value={cat.value} data-testid={`option-category-${cat.value}`}>
                              {cat.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => generateTopicsMutation.mutate()}
                        disabled={generateTopicsMutation.isPending}
                        data-testid="button-generate-topics"
                      >
                        {generateTopicsMutation.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        <span className="ml-1.5">
                          {generateTopicsMutation.isPending ? "Генерация..." : "Сгенерировать"}
                        </span>
                      </Button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {topics.map((t, i) => (
                      <Badge
                        key={`${t}-${i}`}
                        variant="outline"
                        className="cursor-pointer text-xs"
                        onClick={() => setTopic(t)}
                        data-testid={`badge-topic-${i}`}
                      >
                        {t.length > 60 ? t.substring(0, 60) + "..." : t}
                      </Badge>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Palette className="h-4 w-4" />
                  Настройки
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-5">
                <div className="flex flex-col gap-2">
                  <Label className="text-sm" data-testid="text-duration-label">
                    Целевая длительность: {duration[0]}с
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
                    <span>60с</span>
                    <span>75с оптимально</span>
                    <span>90с</span>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <Label className="text-sm" data-testid="text-atmosphere-label">Атмосфера</Label>
                  <Select value={atmosphere} onValueChange={setAtmosphere}>
                    <SelectTrigger data-testid="select-atmosphere">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="dramatic">Драматичная и напряжённая</SelectItem>
                      <SelectItem value="dark">Тёмная и нуарная</SelectItem>
                      <SelectItem value="historical">Историческая и документальная</SelectItem>
                      <SelectItem value="mystical">Мистическая и эфирная</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-col gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="h-4 w-4" />
                  AI-конвейер
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-3">
                  <PipelineInfo
                    icon={Layers}
                    label="Сценарий"
                    desc="22-25 сцен с таймингом"
                  />
                  <PipelineInfo
                    icon={Palette}
                    label="Промпты для изображений"
                    desc="Кинематографичные иллюстрации 9:16"
                  />
                  <PipelineInfo
                    icon={Film}
                    label="Промпты для анимации"
                    desc="Клипы по 4с с движением камеры"
                  />
                  <PipelineInfo
                    icon={Volume2}
                    label="Озвучка / SSML"
                    desc="Эмоциональные маркеры повествования"
                  />
                  <PipelineInfo
                    icon={Clock}
                    label="Время генерации"
                    desc="~30 секунд"
                  />
                </div>
              </CardContent>
            </Card>

            <Button
              size="lg"
              className="w-full"
              onClick={handleGenerate}
              disabled={generateMutation.isPending || !topic.trim()}
              data-testid="button-generate"
            >
              {generateMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Генерация сценария...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4 mr-2" />
                  Сгенерировать сценарий
                  <ArrowRight className="h-4 w-4 ml-2" />
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PipelineInfo({
  icon: Icon,
  label,
  desc,
}: {
  icon: any;
  label: string;
  desc: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted">
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
      </div>
      <div>
        <p className="text-sm font-medium" data-testid={`text-pipeline-${label}`}>{label}</p>
        <p className="text-xs text-muted-foreground">{desc}</p>
      </div>
    </div>
  );
}
