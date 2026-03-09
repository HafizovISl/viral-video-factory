import { useState, useEffect, useRef } from "react";
import { useParams, useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  Soup, Image, Film, Music, Scissors, Download, RefreshCw, Upload,
  Loader2, CheckCircle, AlertCircle, ChevronDown, ChevronUp, Zap,
  ArrowLeft, Clock, FileText
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Link } from "wouter";
import type { SoupProject } from "@shared/schema";

interface ProductionStatus {
  status: string;
  progress: number;
  currentStep?: string;
  error?: string;
  imagesGenerated?: number;
  imagesDone?: boolean;
  videosGenerated?: number;
  videosDone?: boolean;
}

const THEME_LABELS: Record<string, string> = {
  food_russian: "🍲 Русская еда", food_world: "🌍 Мировая кухня",
  food_fastfood: "🍔 Фастфуд", food_desserts: "🍰 Десерты",
  food_drinks: "🥤 Напитки", interior: "🏠 Интерьер",
  beauty: "💅 Красота", travel: "✈️ Путешествия",
  humor: "😂 Юмор", gadgets: "📱 Гаджеты",
  situations: "🤔 Ситуации", custom: "✨ Своя идея",
};

export default function SoupProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const projectId = Number(id);
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [imagesOpen, setImagesOpen] = useState(true);
  const [videosOpen, setVideosOpen] = useState(false);
  const [polling, setPolling] = useState(false);

  const { data: project, isLoading } = useQuery<SoupProject>({
    queryKey: ["/api/soup/projects", projectId],
    queryFn: () => fetch(`/api/soup/projects/${projectId}`).then(r => r.json()),
    refetchInterval: polling ? 5000 : false,
  });

  const { data: prodStatus } = useQuery<ProductionStatus>({
    queryKey: ["/api/soup/production-status", projectId],
    queryFn: () => fetch(`/api/soup/production-status/${projectId}`).then(r => r.json()),
    refetchInterval: polling ? 3000 : false,
  });

  useEffect(() => {
    const status = project?.status || "";
    const isActive = ["images_generating", "videos_generating", "assembling"].includes(status);
    setPolling(isActive);
  }, [project?.status]);

  const generateImagesMutation = useMutation({
    mutationFn: async () => { const r = await apiRequest("POST", "/api/soup/generate-images", { projectId }); return r.json(); },
    onSuccess: () => {
      setPolling(true);
      queryClient.invalidateQueries({ queryKey: ["/api/soup/projects", projectId] });
      toast({ title: "Генерация изображений запущена" });
    },
    onError: (e: any) => toast({ title: e.message || "Ошибка", variant: "destructive" }),
  });

  const generateVideosMutation = useMutation({
    mutationFn: async () => { const r = await apiRequest("POST", "/api/soup/generate-videos", { projectId }); return r.json(); },
    onSuccess: () => {
      setPolling(true);
      queryClient.invalidateQueries({ queryKey: ["/api/soup/projects", projectId] });
      toast({ title: "Анимирование запущено" });
    },
    onError: (e: any) => toast({ title: e.message || "Ошибка", variant: "destructive" }),
  });

  const generateScriptMutation = useMutation({
    mutationFn: async () => { const r = await apiRequest("POST", "/api/soup/generate-script", { projectId }); return r.json(); },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/soup/projects", projectId] });
      toast({ title: "Скрипт озвучки готов" });
    },
    onError: (e: any) => toast({ title: e.message || "Ошибка", variant: "destructive" }),
  });

  const assembleMutation = useMutation({
    mutationFn: async () => { const r = await apiRequest("POST", "/api/soup/assemble-video", { projectId }); return r.json(); },
    onSuccess: () => {
      setPolling(true);
      queryClient.invalidateQueries({ queryKey: ["/api/soup/projects", projectId] });
      toast({ title: "Сборка запущена" });
    },
    onError: (e: any) => toast({ title: e.message || "Ошибка", variant: "destructive" }),
  });

  const regenerateImageMutation = useMutation({
    mutationFn: async ({ optionId }: { optionId: number }) => {
      const r = await apiRequest("POST", "/api/soup/regenerate-image", { projectId, optionId });
      return r.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/soup/projects", projectId] });
      toast({ title: "Изображение перегенерировано" });
    },
    onError: (e: any) => toast({ title: e.message || "Ошибка", variant: "destructive" }),
  });

  const uploadAudioMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("audio", file);
      formData.append("projectId", String(projectId));
      const resp = await fetch("/api/soup/upload-audio", { method: "POST", body: formData });
      if (!resp.ok) throw new Error(await resp.text());
      return resp.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/soup/projects", projectId] });
      toast({ title: "Аудио загружено" });
    },
    onError: (e: any) => toast({ title: e.message || "Ошибка загрузки аудио", variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[60vh]">
        <Loader2 className="h-8 w-8 animate-spin text-primary/50" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex flex-col items-center justify-center h-full min-h-[60vh] gap-3">
        <AlertCircle className="h-8 w-8 text-destructive/50" />
        <p className="text-muted-foreground">Проект не найден</p>
        <Link href="/soup"><Button variant="outline">Назад</Button></Link>
      </div>
    );
  }

  const options: any[] = (project.options as any[]) || [];
  const imagesReady = options.filter(o => o.image_url).length;
  const videosReady = options.filter(o => o.video_url).length;
  const totalOptions = options.length;
  const totalDuration = options.reduce((s, o) => s + (o.duration || 5), 0) + 6;

  const isGeneratingImages = project.status === "images_generating";
  const isGeneratingVideos = project.status === "videos_generating";
  const isAssembling = project.status === "assembling";
  const isCompleted = project.status === "completed";
  const isError = project.status === "error";
  const isActive = isGeneratingImages || isGeneratingVideos || isAssembling;

  const canGenerateImages = !isActive && totalOptions > 0;
  const canGenerateVideos = !isActive && imagesReady > 0;
  const canAssemble = !isActive && videosReady > 0 && !!project.audio;
  const canDownload = isCompleted && !!project.finalVideo;

  return (
    <div className="p-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-start gap-3 mb-6">
        <Link href="/soup">
          <Button variant="ghost" size="icon" className="h-8 w-8 mt-0.5" data-testid="button-back-to-soup">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-bold line-clamp-2">{project.hook}</h1>
          </div>
          <div className="flex items-center gap-3 mt-1 flex-wrap">
            <span className="text-xs text-muted-foreground">{THEME_LABELS[project.theme] || project.theme}</span>
            <span className="text-xs text-muted-foreground">· {totalOptions} вариантов</span>
            <span className="text-xs text-muted-foreground">· ~{totalDuration} сек</span>
            <Badge variant={isError ? "destructive" : isCompleted ? "default" : "secondary"} className="text-xs">
              {isError ? "Ошибка" : isCompleted ? "Готово" : isActive ? "В процессе..." : "Черновик"}
            </Badge>
          </div>
        </div>
      </div>

      {/* Progress bar when active */}
      {isActive && prodStatus && (
        <Card className="mb-4 border-primary/30 bg-primary/5">
          <CardContent className="p-4">
            <div className="flex items-center gap-3 mb-2">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              <span className="text-sm font-medium">{prodStatus.currentStep || "Обработка..."}</span>
              <span className="ml-auto text-sm font-bold text-primary">{prodStatus.progress || 0}%</span>
            </div>
            <Progress value={prodStatus.progress || 0} className="h-2" />
          </CardContent>
        </Card>
      )}

      {isError && prodStatus?.error && (
        <Card className="mb-4 border-destructive/30 bg-destructive/5">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 text-destructive">
              <AlertCircle className="h-4 w-4" />
              <span className="text-sm">{prodStatus.error}</span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 1 — Script */}
      <Card className="mb-4">
        <CardHeader className="cursor-pointer" onClick={() => setScriptOpen(!scriptOpen)}>
          <CardTitle className="flex items-center justify-between text-base">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-primary" />
              <span>Скрипт озвучки</span>
              {project.voiceoverScript && <CheckCircle className="h-4 w-4 text-green-500" />}
            </div>
            {scriptOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </CardTitle>
        </CardHeader>
        {scriptOpen && (
          <CardContent className="pt-0 space-y-3">
            <Button
              onClick={() => generateScriptMutation.mutate()}
              disabled={generateScriptMutation.isPending}
              size="sm"
              variant="outline"
              data-testid="button-generate-script"
            >
              {generateScriptMutation.isPending ? (
                <><Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />Генерирую...</>
              ) : (
                <><Zap className="h-3.5 w-3.5 mr-2" />Сгенерировать скрипт AI</>
              )}
            </Button>
            {project.voiceoverScript && (
              <Textarea
                value={project.voiceoverScript}
                readOnly
                className="resize-none text-sm min-h-[200px]"
                data-testid="textarea-voiceover-script"
              />
            )}
            {!project.voiceoverScript && (
              <p className="text-xs text-muted-foreground">
                Нажми «Сгенерировать скрипт» — получишь готовый текст для записи в ElevenLabs
              </p>
            )}
          </CardContent>
        )}
      </Card>

      {/* Step 2 — Images */}
      <Card className="mb-4">
        <CardHeader className="cursor-pointer" onClick={() => setImagesOpen(!imagesOpen)}>
          <CardTitle className="flex items-center justify-between text-base">
            <div className="flex items-center gap-2">
              <Image className="h-4 w-4 text-primary" />
              <span>Изображения</span>
              <span className="text-sm font-normal text-muted-foreground">{imagesReady}/{totalOptions}</span>
              {imagesReady === totalOptions && totalOptions > 0 && <CheckCircle className="h-4 w-4 text-green-500" />}
            </div>
            {imagesOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </CardTitle>
        </CardHeader>
        {imagesOpen && (
          <CardContent className="pt-0 space-y-4">
            <Button
              onClick={() => generateImagesMutation.mutate()}
              disabled={!canGenerateImages || generateImagesMutation.isPending || isGeneratingImages}
              data-testid="button-generate-images"
            >
              {isGeneratingImages ? (
                <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Генерация...</>
              ) : imagesReady > 0 ? (
                <><RefreshCw className="h-4 w-4 mr-2" />Перегенерировать все</>
              ) : (
                <><Zap className="h-4 w-4 mr-2" />Сгенерировать изображения</>
              )}
            </Button>

            {isGeneratingImages && prodStatus && (
              <div className="text-sm text-muted-foreground">
                {prodStatus.currentStep} · {prodStatus.progress}%
              </div>
            )}

            {/* Gallery */}
            {options.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {options.map(opt => (
                  <div key={opt.id} className="relative group" data-testid={`card-option-image-${opt.id}`}>
                    {opt.image_url ? (
                      <div className="relative aspect-[9/16] rounded-lg overflow-hidden bg-muted">
                        <img
                          src={opt.image_url}
                          alt={opt.name}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-end gap-2 p-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            className="w-full text-xs"
                            onClick={() => regenerateImageMutation.mutate({ optionId: opt.id })}
                            disabled={regenerateImageMutation.isPending}
                            data-testid={`button-regen-image-${opt.id}`}
                          >
                            <RefreshCw className="h-3 w-3 mr-1" />
                            Заново
                          </Button>
                        </div>
                        <div className="absolute bottom-0 left-0 right-0 bg-black/70 px-2 py-1">
                          <span className="text-white text-xs font-medium truncate block">{opt.name}</span>
                        </div>
                      </div>
                    ) : (
                      <div className="aspect-[9/16] rounded-lg bg-muted/50 border-2 border-dashed border-muted-foreground/20 flex flex-col items-center justify-center gap-2 p-2">
                        <Image className="h-6 w-6 text-muted-foreground/30" />
                        <span className="text-xs text-muted-foreground text-center line-clamp-2">{opt.name}</span>
                        <span className="text-xs text-muted-foreground/50">{opt.duration}с</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        )}
      </Card>

      {/* Step 3 — Audio */}
      <Card className="mb-4">
        <CardContent className="p-4">
          <div className="flex items-center gap-3">
            <Music className="h-4 w-4 text-primary shrink-0" />
            <div className="flex-1">
              <div className="text-sm font-medium">Аудио (MP3)</div>
              {project.audio ? (
                <div className="flex items-center gap-2 mt-1">
                  <CheckCircle className="h-3.5 w-3.5 text-green-500" />
                  <span className="text-xs text-muted-foreground">Загружено</span>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground mt-0.5">
                  Запиши в ElevenLabs и загрузи MP3
                </p>
              )}
            </div>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".mp3,audio/*"
                className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) uploadAudioMutation.mutate(file);
                }}
                data-testid="input-audio-file"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadAudioMutation.isPending}
                data-testid="button-upload-audio"
              >
                {uploadAudioMutation.isPending ? (
                  <><Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />Загрузка...</>
                ) : (
                  <><Upload className="h-3.5 w-3.5 mr-2" />{project.audio ? "Заменить" : "Загрузить"}</>
                )}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Step 4 — Videos */}
      <Card className="mb-4">
        <CardHeader className="cursor-pointer" onClick={() => setVideosOpen(!videosOpen)}>
          <CardTitle className="flex items-center justify-between text-base">
            <div className="flex items-center gap-2">
              <Film className="h-4 w-4 text-primary" />
              <span>Анимация (Seedance)</span>
              <span className="text-sm font-normal text-muted-foreground">{videosReady}/{totalOptions}</span>
              {videosReady === totalOptions && totalOptions > 0 && <CheckCircle className="h-4 w-4 text-green-500" />}
            </div>
            {videosOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </CardTitle>
        </CardHeader>
        {videosOpen && (
          <CardContent className="pt-0 space-y-3">
            <Button
              onClick={() => generateVideosMutation.mutate()}
              disabled={!canGenerateVideos || generateVideosMutation.isPending || isGeneratingVideos}
              data-testid="button-generate-videos"
            >
              {isGeneratingVideos ? (
                <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Анимирование...</>
              ) : (
                <><Zap className="h-4 w-4 mr-2" />Анимировать изображения</>
              )}
            </Button>

            {isGeneratingVideos && prodStatus && (
              <div className="text-sm text-muted-foreground">
                {prodStatus.currentStep} · {prodStatus.progress}%
              </div>
            )}

            {videosReady > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {options.filter(o => o.video_url).map(opt => (
                  <div key={opt.id} className="relative aspect-[9/16] rounded-lg overflow-hidden bg-muted" data-testid={`card-option-video-${opt.id}`}>
                    <video
                      src={opt.video_url}
                      className="w-full h-full object-cover"
                      muted
                      loop
                      onMouseEnter={e => (e.target as HTMLVideoElement).play()}
                      onMouseLeave={e => (e.target as HTMLVideoElement).pause()}
                    />
                    <div className="absolute bottom-0 left-0 right-0 bg-black/70 px-2 py-1">
                      <span className="text-white text-xs font-medium truncate block">{opt.name} · {opt.duration}с</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        )}
      </Card>

      {/* Step 5 — Assemble */}
      <Card className="mb-4">
        <CardContent className="p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Scissors className="h-4 w-4 text-primary shrink-0" />
              <div>
                <div className="text-sm font-medium">Финальная сборка</div>
                <div className="text-xs text-muted-foreground">
                  {videosReady} видео + аудио → готовый ролик
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                onClick={() => assembleMutation.mutate()}
                disabled={!canAssemble || assembleMutation.isPending || isAssembling}
                data-testid="button-assemble"
              >
                {isAssembling ? (
                  <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Сборка...</>
                ) : (
                  <><Scissors className="h-4 w-4 mr-2" />Собрать видео</>
                )}
              </Button>
              {canDownload && (
                <Button
                  variant="outline"
                  onClick={() => window.open(`/api/soup/download/${projectId}/final`, "_blank")}
                  data-testid="button-download-final"
                >
                  <Download className="h-4 w-4 mr-2" />
                  Скачать
                </Button>
              )}
            </div>
          </div>
          {!project.audio && videosReady > 0 && (
            <p className="text-xs text-amber-500 mt-2">
              ⚠️ Сначала загрузите MP3 аудио
            </p>
          )}
          {videosReady === 0 && (
            <p className="text-xs text-muted-foreground mt-2">
              Сначала сгенерируйте изображения → анимацию
            </p>
          )}
        </CardContent>
      </Card>

      {/* Completed */}
      {isCompleted && (
        <Card className="border-green-500/30 bg-green-500/5">
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <CheckCircle className="h-6 w-6 text-green-500" />
              <div>
                <div className="font-semibold">Видео готово!</div>
                <div className="text-xs text-muted-foreground">Скачай финальный ролик</div>
              </div>
              <Button
                className="ml-auto"
                onClick={() => window.open(`/api/soup/download/${projectId}/final`, "_blank")}
                data-testid="button-download-completed"
              >
                <Download className="h-4 w-4 mr-2" />
                Скачать
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
