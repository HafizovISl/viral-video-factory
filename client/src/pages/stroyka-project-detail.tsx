import { useQuery, useMutation } from "@tanstack/react-query";
import { useParams } from "wouter";
import { HardHat, Sparkles, Image as ImageIcon, Film, Download, Loader2, RefreshCw, CheckCircle, Play, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { StroykaProject, StroykaProductionStatus } from "@shared/schema";

const STEP_ORDER = [
  "draft",
  "prompts_generating",
  "prompts_ready",
  "images_generating",
  "images_ready",
  "videos_generating",
  "videos_ready",
  "assembling",
  "completed",
];

function stepIndex(status: string) {
  const idx = STEP_ORDER.indexOf(status);
  return idx === -1 ? 0 : idx;
}

const ACTIVE_STATUSES = ["prompts_generating", "images_generating", "videos_generating", "assembling"];

interface ImagePrompt { id: number; title: string; emoji: string; prompt: string; }
interface VideoPrompt { id: number; title: string; from_image: number; to_image: number; animation_prompt: string; }

function AnimatedProgressBar({ label, progress, sub }: { label: string; progress?: number; sub?: string }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm">
        <Loader2 className="h-4 w-4 animate-spin shrink-0 text-primary" />
        <span className="text-foreground font-medium">{label}</span>
        {progress !== undefined && progress > 0 && (
          <span className="ml-auto text-muted-foreground text-xs">{progress}%</span>
        )}
      </div>
      <div className="h-2 rounded-full bg-muted overflow-hidden">
        {progress !== undefined && progress > 0 ? (
          <div
            className="h-full bg-primary rounded-full transition-all duration-700"
            style={{ width: `${progress}%` }}
          />
        ) : (
          <div className="h-full bg-primary rounded-full animate-pulse" style={{ width: "40%" }} />
        )}
      </div>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

export default function StroykaProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const projectId = Number(id);
  const { toast } = useToast();

  const { data: project, isLoading } = useQuery<StroykaProject>({
    queryKey: ["/api/stroyka/projects", projectId],
    queryFn: () => fetch(`/api/stroyka/projects/${projectId}`).then(r => r.json()),
    refetchInterval: (q) => {
      const status = q.state.data?.status;
      return status && ACTIVE_STATUSES.includes(status) ? 2000 : false;
    },
    refetchIntervalInBackground: true,
  });

  const { data: productionStatus } = useQuery<StroykaProductionStatus>({
    queryKey: ["/api/stroyka/production-status", projectId],
    queryFn: () => fetch(`/api/stroyka/production-status/${projectId}`).then(r => r.json()),
    refetchInterval: (q) => {
      const ps = q.state.data as any;
      return ps && ["generating", "assembling"].includes(ps.status) ? 2000 : false;
    },
    refetchIntervalInBackground: true,
  });

  const generatePromptsMutation = useMutation({
    mutationFn: () => apiRequest("POST", `/api/stroyka/projects/${projectId}/generate-prompts`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/stroyka/projects", projectId] });
    },
    onError: (e: any) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  const generateImagesMutation = useMutation({
    mutationFn: () => apiRequest("POST", `/api/stroyka/projects/${projectId}/generate-images`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/stroyka/projects", projectId] });
      queryClient.invalidateQueries({ queryKey: ["/api/stroyka/production-status", projectId] });
    },
    onError: (e: any) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  const generateVideosMutation = useMutation({
    mutationFn: () => apiRequest("POST", `/api/stroyka/projects/${projectId}/generate-videos`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/stroyka/projects", projectId] });
      queryClient.invalidateQueries({ queryKey: ["/api/stroyka/production-status", projectId] });
    },
    onError: (e: any) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  const assembleMutation = useMutation({
    mutationFn: () => apiRequest("POST", `/api/stroyka/projects/${projectId}/assemble`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/stroyka/projects", projectId] });
    },
    onError: (e: any) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  const cancelAssembleMutation = useMutation({
    mutationFn: () => apiRequest("POST", `/api/stroyka/projects/${projectId}/cancel-assemble`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/stroyka/projects", projectId] });
      queryClient.invalidateQueries({ queryKey: ["/api/stroyka/production-status", projectId] });
      toast({ title: "Отменено", description: "Сборка остановлена." });
    },
    onError: (e: any) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  const cancelVideosMutation = useMutation({
    mutationFn: () => apiRequest("POST", `/api/stroyka/projects/${projectId}/cancel-videos`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/stroyka/projects", projectId] });
      queryClient.invalidateQueries({ queryKey: ["/api/stroyka/production-status", projectId] });
      toast({ title: "Отменено", description: "Генерация видео остановлена. Уже готовые клипы сохранены." });
    },
    onError: (e: any) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[60vh]">
        <Loader2 className="h-8 w-8 animate-spin text-primary/50" />
      </div>
    );
  }

  if (!project) {
    return <div className="p-6 text-center text-muted-foreground">Проект не найден</div>;
  }

  const status = project.status;
  const imagePrompts: ImagePrompt[] = (project.imagePrompts as any[]) || [];
  const videoPrompts: VideoPrompt[] = (project.videoPrompts as any[]) || [];
  const images: string[] = (project.images as string[]) || [];
  const videos: string[] = (project.videos as string[]) || [];
  const ps = productionStatus as any;

  // When status is "error", compute effective step from what data exists
  function effectiveStepIndex(): number {
    if (status === "error" || status === "prompts_generating") {
      if (project.finalVideo) return stepIndex("completed");
      if (videos.filter(Boolean).length > 0) return stepIndex("videos_ready");
      if (images.filter(Boolean).length > 0) return stepIndex("images_ready");
      if (imagePrompts.length > 0) return stepIndex("prompts_ready");
      return 0;
    }
    return stepIndex(status);
  }
  const stepIdx = effectiveStepIndex();
  const isGeneratingPrompts = status === "prompts_generating";
  const isGeneratingImages = status === "images_generating";
  const isGeneratingVideos = status === "videos_generating";
  const isAssembling = status === "assembling";

  const stepDone = (needed: number) => stepIdx >= needed;
  const imagesReady = images.filter(Boolean).length;
  const videosReady = videos.filter(Boolean).length;

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/20 shrink-0">
            <HardHat className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-bold leading-tight">{project.topic}</h1>
            {project.topicDescription && (
              <p className="text-sm text-muted-foreground mt-0.5 line-clamp-2">{project.topicDescription}</p>
            )}
          </div>
        </div>
        <Badge variant={status === "completed" ? "default" : status === "error" ? "destructive" : "secondary"} className="shrink-0">
          {status}
        </Badge>
      </div>

      {/* ─── Step 1: Generate Prompts ─── */}
      <Card className={stepDone(2) ? "border-primary/30" : ""}>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <StepNum num={1} done={stepDone(2)} />
            Генерация промтов
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isGeneratingPrompts ? (
            <AnimatedProgressBar
              label="Claude пишет промты — подождите ~30с..."
              sub="Создаёт 4 кадра + 3 видео-перехода"
            />
          ) : imagePrompts.length === 0 ? (
            <Button
              onClick={() => generatePromptsMutation.mutate()}
              disabled={generatePromptsMutation.isPending}
              data-testid="button-generate-prompts"
            >
              {generatePromptsMutation.isPending ? (
                <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Запуск...</>
              ) : (
                <><Sparkles className="h-4 w-4 mr-2" />Сгенерировать промты</>
              )}
            </Button>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {imagePrompts.map((p) => (
                  <div key={p.id} className="rounded-lg border border-border/60 bg-muted/20 p-3">
                    <div className="text-sm font-medium mb-1">{p.emoji} {p.title}</div>
                    <p className="text-xs text-muted-foreground line-clamp-3 whitespace-pre-line">{p.prompt}</p>
                  </div>
                ))}
              </div>
              {videoPrompts.length > 0 && (
                <div className="text-xs text-muted-foreground border border-border/40 rounded-md px-3 py-2 bg-muted/10">
                  🎬 {videoPrompts.length} видео-перехода: {videoPrompts.map(v => v.title).join(" → ")}
                </div>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => generatePromptsMutation.mutate()}
                disabled={generatePromptsMutation.isPending || isGeneratingImages || isGeneratingVideos || isAssembling}
                data-testid="button-regenerate-prompts"
              >
                <RefreshCw className={`h-3.5 w-3.5 mr-1 ${generatePromptsMutation.isPending ? "animate-spin" : ""}`} />
                Перегенерировать
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ─── Step 2: Generate Images ─── */}
      {stepDone(2) && (
        <Card className={stepDone(4) ? "border-primary/30" : ""}>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <StepNum num={2} done={stepDone(4)} />
              Генерация изображений
              <Badge variant="outline" className="text-xs ml-auto">
                {project.imageGenerator === "midjourney" ? `MJ ${project.mjSpeed}` : "Nano Banana"}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isGeneratingImages ? (
              <AnimatedProgressBar
                label={ps?.currentStep || `Генерация изображений...`}
                progress={ps?.progress ?? undefined}
                sub={`${ps?.imagesGenerated ?? 0}/${imagePrompts.length} готово${ps?.estimatedTime ? ` · ~${ps.estimatedTime} мин` : ""}`}
              />
            ) : imagesReady > 0 ? (
              <div className="space-y-3">
                <div className="grid grid-cols-4 gap-2">
                  {imagePrompts.map((p, i) => (
                    <div key={p.id} className="space-y-1">
                      <div className="text-xs text-muted-foreground truncate leading-tight">{p.emoji} {p.title}</div>
                      {images[i] ? (
                        <img
                          src={images[i]}
                          alt={p.title}
                          className="w-full aspect-[9/16] object-cover rounded-md border border-border/60"
                          data-testid={`img-stroyka-${i}`}
                        />
                      ) : (
                        <div className="w-full aspect-[9/16] rounded-md bg-muted flex items-center justify-center">
                          <ImageIcon className="h-5 w-5 text-muted-foreground/40" />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => generateImagesMutation.mutate()}
                  disabled={generateImagesMutation.isPending || isGeneratingVideos || isAssembling}
                  data-testid="button-regenerate-images"
                >
                  <RefreshCw className={`h-3.5 w-3.5 mr-1 ${generateImagesMutation.isPending ? "animate-spin" : ""}`} />
                  Перегенерировать
                </Button>
              </div>
            ) : (
              <Button
                onClick={() => generateImagesMutation.mutate()}
                disabled={generateImagesMutation.isPending || imagePrompts.length === 0}
                data-testid="button-generate-images"
              >
                {generateImagesMutation.isPending ? (
                  <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Запуск...</>
                ) : (
                  <><ImageIcon className="h-4 w-4 mr-2" />Сгенерировать {imagePrompts.length} изображений</>
                )}
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* ─── Step 3: Animate ─── */}
      {stepDone(4) && (
        <Card className={stepDone(6) ? "border-primary/30" : ""}>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <StepNum num={3} done={stepDone(6)} />
              Анимирование переходов (Seedance 8с)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isGeneratingVideos ? (
              <div className="space-y-3">
                <AnimatedProgressBar
                  label={ps?.currentStep || "Анимирование..."}
                  progress={ps?.progress ?? undefined}
                  sub={`${ps?.videosGenerated ?? 0}/${videoPrompts.length} клипов готово · ~20–30 мин`}
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => cancelVideosMutation.mutate()}
                  disabled={cancelVideosMutation.isPending}
                  data-testid="button-cancel-videos"
                  className="text-destructive border-destructive/40 hover:bg-destructive/10"
                >
                  {cancelVideosMutation.isPending
                    ? <><Loader2 className="h-3 w-3 mr-2 animate-spin" />Отмена...</>
                    : <><X className="h-3 w-3 mr-2" />Остановить генерацию</>
                  }
                </Button>
              </div>
            ) : videosReady > 0 ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {videoPrompts.map((vp, i) => (
                    <div key={vp.id} className="space-y-1">
                      <div className="text-xs text-muted-foreground leading-tight">{vp.title}</div>
                      {videos[i] ? (
                        <video
                          src={videos[i]}
                          controls
                          preload="metadata"
                          className="w-full aspect-[9/16] object-cover rounded-md border border-border/60"
                          data-testid={`video-stroyka-${i}`}
                        />
                      ) : (
                        <div className="w-full aspect-[9/16] rounded-md bg-muted flex items-center justify-center">
                          <Film className="h-5 w-5 text-muted-foreground/40" />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => generateVideosMutation.mutate()}
                  disabled={generateVideosMutation.isPending || isAssembling}
                  data-testid="button-regenerate-videos"
                >
                  <RefreshCw className={`h-3.5 w-3.5 mr-1 ${generateVideosMutation.isPending ? "animate-spin" : ""}`} />
                  Перегенерировать
                </Button>
              </div>
            ) : (
              <Button
                onClick={() => generateVideosMutation.mutate()}
                disabled={generateVideosMutation.isPending}
                data-testid="button-generate-videos"
              >
                {generateVideosMutation.isPending ? (
                  <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Запуск...</>
                ) : (
                  <><Play className="h-4 w-4 mr-2" />Анимировать (Seedance 8с)</>
                )}
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* ─── Step 4: Assemble ─── */}
      {stepDone(6) && (
        <Card className={status === "completed" ? "border-primary/30" : ""}>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <StepNum num={4} done={status === "completed"} />
              Сборка финального видео (~24с)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isAssembling ? (
              <div className="space-y-3">
                <AnimatedProgressBar
                  label={ps?.currentStep || "Сборка с кроссфейдами..."}
                  progress={ps?.progress ?? undefined}
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => cancelAssembleMutation.mutate()}
                  disabled={cancelAssembleMutation.isPending}
                  data-testid="button-cancel-assemble"
                  className="border-red-500/40 text-red-400 hover:bg-red-500/10 hover:text-red-300"
                >
                  {cancelAssembleMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                  ) : (
                    <X className="h-3.5 w-3.5 mr-1" />
                  )}
                  Отменить сборку
                </Button>
              </div>
            ) : status === "completed" && project.finalVideo ? (
              <div className="space-y-4">
                <div className="text-sm font-medium text-green-600 dark:text-green-400 flex items-center gap-2">
                  <CheckCircle className="h-4 w-4" />
                  Видео готово!
                </div>
                <video
                  src={project.finalVideo}
                  controls
                  className="max-w-xs aspect-[9/16] object-cover rounded-lg border border-border"
                  data-testid="video-stroyka-final"
                />
                <div className="flex gap-2 flex-wrap">
                  <a href={`/api/stroyka/download/${projectId}/final`} download>
                    <Button data-testid="button-download-final">
                      <Download className="h-4 w-4 mr-2" />
                      Скачать видео
                    </Button>
                  </a>
                  <Button
                    variant="outline"
                    onClick={() => assembleMutation.mutate()}
                    disabled={assembleMutation.isPending}
                    data-testid="button-reassemble"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 mr-1 ${assembleMutation.isPending ? "animate-spin" : ""}`} />
                    Пересобрать
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                onClick={() => assembleMutation.mutate()}
                disabled={assembleMutation.isPending || videosReady === 0}
                data-testid="button-assemble"
              >
                {assembleMutation.isPending ? (
                  <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Запуск...</>
                ) : (
                  <><Film className="h-4 w-4 mr-2" />Собрать финальное видео</>
                )}
              </Button>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function StepNum({ num, done }: { num: number; done: boolean }) {
  return (
    <div className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
      done ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
    }`}>
      {done ? <CheckCircle className="h-4 w-4" /> : num}
    </div>
  );
}
