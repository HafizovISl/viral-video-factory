import { useState } from "react";
import { useLocation } from "wouter";
import { useMutation } from "@tanstack/react-query";
import { Star, Sparkles, Loader2, RefreshCw, Check, ChevronRight, Palette, User, AlertCircle, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

interface ZvezdyTopic {
  title: string;
  description: string;
  celebrity_name: string;
  celebrity_slug: string;
  viral_potential: number;
  category: string;
}

type Step = "topics" | "celebrity" | "settings";
type Mode = "ai" | "custom";

const CATEGORY_LABELS: Record<string, string> = {
  tragedy: "Трагедия",
  scandal: "Скандал",
  redemption: "Искупление",
  mystery: "Тайна",
  irony: "Ирония судьбы",
};

const CATEGORY_COLORS: Record<string, string> = {
  tragedy: "text-red-400",
  scandal: "text-orange-400",
  redemption: "text-green-400",
  mystery: "text-purple-400",
  irony: "text-blue-400",
};

const slugify = (name: string) =>
  name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export default function ZvezdyNewProject() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [step, setStep] = useState<Step>("topics");
  const [mode, setMode] = useState<Mode>("ai");
  const [topics, setTopics] = useState<ZvezdyTopic[]>([]);
  const [selectedTopic, setSelectedTopic] = useState<ZvezdyTopic | null>(null);
  const [imageGenerator, setImageGenerator] = useState<"nano_banana" | "midjourney">("nano_banana");
  const [mjSpeed, setMjSpeed] = useState<"relaxed" | "fast" | "turbo">("relaxed");
  const [celebrityPhotoUrl, setCelebrityPhotoUrl] = useState<string | null>(null);
  const [wikiInfo, setWikiInfo] = useState<{ title?: string; extract?: string } | null>(null);
  const [photoError, setPhotoError] = useState(false);

  // Custom idea state
  const [customTitle, setCustomTitle] = useState("");
  const [customCelebrityName, setCustomCelebrityName] = useState("");
  const [customCelebritySlug, setCustomCelebritySlug] = useState("");
  const [customDescription, setCustomDescription] = useState("");
  const [customCategory, setCustomCategory] = useState<string>("scandal");

  const topicsQuery = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/zvezdy/topics/generate", {});
      return res.json();
    },
    onSuccess: (data: any) => {
      setTopics(data.topics || []);
    },
    onError: () => toast({ title: "Ошибка загрузки тем", variant: "destructive" }),
  });

  const photoQuery = useMutation({
    mutationFn: async (slug: string) => {
      const res = await apiRequest("GET", `/api/zvezdy/celebrity-photo?slug=${encodeURIComponent(slug)}`);
      return res.json();
    },
    onSuccess: (data: any) => {
      setCelebrityPhotoUrl(data.photoUrl || null);
      setWikiInfo({ title: data.title, extract: data.extract });
      setPhotoError(!data.photoUrl);
    },
    onError: () => {
      setPhotoError(true);
      setCelebrityPhotoUrl(null);
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/zvezdy/create-project", {
        topic: selectedTopic!.title,
        celebrityName: selectedTopic!.celebrity_name,
        celebritySlug: selectedTopic!.celebrity_slug,
        celebrityPhotoUrl: celebrityPhotoUrl || undefined,
        imageGenerator,
        mjSpeed,
      });
      return res.json();
    },
    onSuccess: (data: any) => navigate(`/zvezdy/project/${data.projectId}`),
    onError: (e: any) => toast({ title: "Ошибка создания проекта", description: e.message, variant: "destructive" }),
  });

  const handleSelectTopic = (topic: ZvezdyTopic) => {
    setSelectedTopic(topic);
    setCelebrityPhotoUrl(null);
    setWikiInfo(null);
    setPhotoError(false);
  };

  const handleNextToCelebrity = () => {
    setStep("celebrity");
    if (selectedTopic) {
      photoQuery.mutate(selectedTopic.celebrity_slug);
    }
  };

  const handleCustomNext = () => {
    if (!customTitle.trim() || !customCelebrityName.trim()) {
      toast({ title: "Заполните тему и имя звезды", variant: "destructive" });
      return;
    }
    const slug = customCelebritySlug.trim() || slugify(customCelebrityName);
    const topic: ZvezdyTopic = {
      title: customTitle.trim(),
      description: customDescription.trim(),
      celebrity_name: customCelebrityName.trim(),
      celebrity_slug: slug,
      viral_potential: 90,
      category: customCategory,
    };
    handleSelectTopic(topic);
    setStep("celebrity");
    photoQuery.mutate(slug);
  };

  if (step === "topics") {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Star className="h-6 w-6 text-primary" />
            Новый проект — Звёзды
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            AI предложит 10 вирусных историй о голливудских звёздах на основе реальных фактов
          </p>
        </div>

        {/* Mode toggle */}
        <div className="flex gap-2 mb-5 p-1 bg-muted/40 rounded-lg w-fit">
          <button
            onClick={() => setMode("ai")}
            data-testid="button-zvezdy-mode-ai"
            className={`flex items-center gap-1.5 px-4 py-2 rounded-md text-sm font-medium transition-all ${
              mode === "ai" ? "bg-background shadow text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            AI подбирает темы
          </button>
          <button
            onClick={() => setMode("custom")}
            data-testid="button-zvezdy-mode-custom"
            className={`flex items-center gap-1.5 px-4 py-2 rounded-md text-sm font-medium transition-all ${
              mode === "custom" ? "bg-background shadow text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <PenLine className="h-3.5 w-3.5" />
            Своя идея
          </button>
        </div>

        {mode === "ai" ? (
          topics.length === 0 ? (
            <div className="flex flex-col items-center justify-center min-h-[40vh] gap-4 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 border border-primary/20">
                <Star className="h-8 w-8 text-primary/60" />
              </div>
              <div>
                <h2 className="text-lg font-semibold">Выбери тему видео</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  AI предложит 10 уникальных историй о голливудских звёздах — только реальные факты
                </p>
              </div>
              <Button
                onClick={() => topicsQuery.mutate()}
                disabled={topicsQuery.isPending}
                size="lg"
                data-testid="button-get-zvezdy-topics"
              >
                {topicsQuery.isPending ? (
                  <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Ищу истории...</>
                ) : (
                  <><Sparkles className="h-4 w-4 mr-2" />Найти 10 историй</>
                )}
              </Button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
                {topics.map((topic, idx) => (
                  <button
                    key={idx}
                    data-testid={`button-zvezdy-topic-${idx}`}
                    onClick={() => handleSelectTopic(topic)}
                    className={`text-left p-4 rounded-lg border transition-all ${
                      selectedTopic?.title === topic.title
                        ? "border-primary bg-primary/10 ring-1 ring-primary"
                        : "border-border hover:border-primary/40"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <span className={`text-xs font-medium ${CATEGORY_COLORS[topic.category] || "text-muted-foreground"}`}>
                        {CATEGORY_LABELS[topic.category] || topic.category}
                      </span>
                      <Badge variant="secondary" className="text-xs shrink-0">
                        🔥 {topic.viral_potential}%
                      </Badge>
                    </div>
                    <div className="font-medium text-sm leading-snug mb-1">{topic.title}</div>
                    <div className="text-xs text-muted-foreground line-clamp-2">{topic.description}</div>
                    <div className="flex items-center gap-1 mt-2">
                      <User className="h-3 w-3 text-muted-foreground/60" />
                      <span className="text-xs text-muted-foreground/70">{topic.celebrity_name}</span>
                    </div>
                  </button>
                ))}
              </div>

              <div className="flex gap-3">
                <Button
                  variant="outline"
                  onClick={() => topicsQuery.mutate()}
                  disabled={topicsQuery.isPending}
                  data-testid="button-refresh-zvezdy-topics"
                >
                  <RefreshCw className={`h-4 w-4 mr-2 ${topicsQuery.isPending ? "animate-spin" : ""}`} />
                  Другие темы
                </Button>
                <Button
                  className="flex-1"
                  disabled={!selectedTopic || topicsQuery.isPending}
                  onClick={handleNextToCelebrity}
                  data-testid="button-zvezdy-next"
                >
                  Далее
                  <ChevronRight className="h-4 w-4 ml-1" />
                </Button>
              </div>
            </>
          )
        ) : (
          /* Custom idea form */
          <div className="space-y-4">
            <Card className="border-border/60">
              <CardContent className="p-5 space-y-4">
                <div>
                  <label className="text-sm font-medium block mb-1.5">Тема / заголовок видео *</label>
                  <input
                    type="text"
                    value={customTitle}
                    onChange={e => setCustomTitle(e.target.value)}
                    placeholder="Например: Как Мэрилин Монро стала жертвой своей же легенды"
                    className="w-full rounded-md border border-border bg-muted/30 px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    data-testid="input-zvezdy-custom-title"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-sm font-medium block mb-1.5">Имя знаменитости *</label>
                    <input
                      type="text"
                      value={customCelebrityName}
                      onChange={e => {
                        setCustomCelebrityName(e.target.value);
                        setCustomCelebritySlug(slugify(e.target.value));
                      }}
                      placeholder="Marilyn Monroe"
                      className="w-full rounded-md border border-border bg-muted/30 px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                      data-testid="input-zvezdy-custom-celebrity"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium block mb-1.5">
                      Wikipedia slug
                      <span className="text-xs text-muted-foreground ml-1">(для поиска фото)</span>
                    </label>
                    <input
                      type="text"
                      value={customCelebritySlug}
                      onChange={e => setCustomCelebritySlug(e.target.value)}
                      placeholder="marilyn-monroe"
                      className="w-full rounded-md border border-border bg-muted/30 px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono"
                      data-testid="input-zvezdy-custom-slug"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      Автозаполняется из имени. Найти slug:{" "}
                      <a
                        href={`https://en.wikipedia.org/wiki/${encodeURIComponent(customCelebritySlug || customCelebrityName)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline"
                      >
                        Wikipedia ↗
                      </a>
                    </p>
                  </div>
                </div>

                <div>
                  <label className="text-sm font-medium block mb-1.5">Описание истории</label>
                  <textarea
                    value={customDescription}
                    onChange={e => setCustomDescription(e.target.value)}
                    placeholder="Кратко опишите суть истории, ключевые события, драму..."
                    rows={3}
                    className="w-full rounded-md border border-border bg-muted/30 px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary resize-none"
                    data-testid="input-zvezdy-custom-description"
                  />
                </div>

                <div>
                  <label className="text-sm font-medium block mb-1.5">Категория</label>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
                      <button
                        key={key}
                        onClick={() => setCustomCategory(key)}
                        data-testid={`button-zvezdy-category-${key}`}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
                          customCategory === key
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border text-muted-foreground hover:border-primary/40"
                        }`}
                      >
                        <span className={customCategory === key ? "" : CATEGORY_COLORS[key]}>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-border/60 bg-muted/20">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">
                  💡 Claude AI создаст сценарий на основе вашей идеи. Если описание подробное — сценарий будет точнее.
                  Wikipedia slug нужен только для поиска фото знаменитости как референса лица.
                </p>
              </CardContent>
            </Card>

            <Button
              className="w-full"
              disabled={!customTitle.trim() || !customCelebrityName.trim()}
              onClick={handleCustomNext}
              data-testid="button-zvezdy-custom-next"
            >
              Далее — поиск фото
              <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          </div>
        )}
      </div>
    );
  }

  if (step === "celebrity") {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <User className="h-6 w-6 text-primary" />
            Фото знаменитости
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Тема: <span className="font-medium text-foreground">{selectedTopic?.title}</span>
          </p>
        </div>

        <div className="space-y-4 mb-6">
          {photoQuery.isPending && (
            <div className="flex items-center gap-3 p-4 rounded-lg border border-border/60 bg-muted/30">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
              <span className="text-sm">Ищу фото {selectedTopic?.celebrity_name} на Wikipedia...</span>
            </div>
          )}

          {!photoQuery.isPending && (
            <div className="flex gap-4 p-4 rounded-lg border border-border/60 bg-muted/20">
              {celebrityPhotoUrl ? (
                <img
                  src={celebrityPhotoUrl}
                  alt={selectedTopic?.celebrity_name}
                  className="w-24 h-24 rounded-lg object-cover shrink-0 border border-border/60"
                />
              ) : (
                <div className="w-24 h-24 rounded-lg bg-muted/60 border border-border/60 flex items-center justify-center shrink-0">
                  <User className="h-10 w-10 text-muted-foreground/40" />
                </div>
              )}
              <div className="min-w-0">
                <h3 className="font-semibold text-sm">{selectedTopic?.celebrity_name}</h3>
                {wikiInfo?.extract ? (
                  <p className="text-xs text-muted-foreground mt-1 line-clamp-4">{wikiInfo.extract}</p>
                ) : (
                  <p className="text-xs text-muted-foreground mt-1">Информация из Wikipedia</p>
                )}
                {photoError && (
                  <div className="flex items-center gap-1 mt-2">
                    <AlertCircle className="h-3 w-3 text-orange-400" />
                    <span className="text-xs text-orange-400">Фото не найдено — будет использоваться без референса</span>
                  </div>
                )}
                {celebrityPhotoUrl && (
                  <div className="flex items-center gap-1 mt-2">
                    <Check className="h-3 w-3 text-green-400" />
                    <span className="text-xs text-green-400">Фото найдено — будет использоваться как референс лица</span>
                  </div>
                )}
              </div>
            </div>
          )}

          <Card className="border-border/60">
            <CardContent className="p-4">
              <h3 className="text-sm font-semibold mb-2">Как работает фото референс?</h3>
              <p className="text-xs text-muted-foreground">
                Фото знаменитости с Wikipedia передаётся в генератор изображений как референс лица.
                Это помогает сохранять узнаваемость персонажа на всех сценах видео.
              </p>
            </CardContent>
          </Card>
        </div>

        <div className="flex gap-3">
          <Button variant="outline" onClick={() => setStep("topics")} data-testid="button-back-to-zvezdy-topics">
            Назад
          </Button>
          <Button
            className="flex-1"
            disabled={photoQuery.isPending}
            onClick={() => setStep("settings")}
            data-testid="button-zvezdy-to-settings"
          >
            Далее
            <ChevronRight className="h-4 w-4 ml-1" />
          </Button>
        </div>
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
          Тема: <span className="font-medium text-foreground">{selectedTopic?.title}</span>
        </p>
      </div>

      <div className="space-y-6 mb-6">
        <div>
          <h2 className="text-sm font-semibold mb-3">Генератор изображений</h2>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setImageGenerator("nano_banana")}
              data-testid="button-zvezdy-generator-nb"
              className={`p-4 rounded-lg border text-left transition-all ${
                imageGenerator === "nano_banana"
                  ? "border-primary bg-primary/10 ring-1 ring-primary"
                  : "border-border hover:border-primary/40"
              }`}
            >
              <div className="font-medium text-sm">⚡ Nano Banana</div>
              <div className="text-xs text-muted-foreground mt-1">Быстро + поддержка фото референса</div>
            </button>
            <button
              onClick={() => setImageGenerator("midjourney")}
              data-testid="button-zvezdy-generator-mj"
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
                  data-testid={`button-zvezdy-mj-speed-${speed}`}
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
              <li>📝 Сценарий 70-90 секунд с реальными фактами</li>
              <li>🖼️ Изображения для каждой сцены (с лицом звезды)</li>
              <li>🎬 Анимированные видеоклипы Grok Imagine</li>
              <li>📹 Финальное видео с вашей аудиодорожкой</li>
            </ul>
          </CardContent>
        </Card>
      </div>

      <div className="flex gap-3">
        <Button variant="outline" onClick={() => setStep("celebrity")} data-testid="button-zvezdy-back-to-celebrity">
          Назад
        </Button>
        <Button
          className="flex-1"
          disabled={createMutation.isPending}
          onClick={() => createMutation.mutate()}
          data-testid="button-create-zvezdy-project"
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
