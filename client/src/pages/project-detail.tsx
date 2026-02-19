import { useQuery, useMutation } from "@tanstack/react-query";
import { useRoute, useLocation } from "wouter";
import { useState, useEffect, useRef } from "react";
import {
  ArrowLeft,
  Sparkles,
  Download,
  Loader2,
  Image,
  Video,
  Mic,
  FileText,
  CheckCircle2,
  Timer,
  ChevronDown,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { Project, Scenario } from "@shared/schema";
import { Link } from "wouter";

export default function ProjectDetail() {
  const [, params] = useRoute("/project/:id");
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const projectId = params?.id;
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const { data: project, isLoading, refetch } = useQuery<Project>({
    queryKey: ["/api/projects", projectId],
    enabled: !!projectId,
  });

  const { data: productionStatus, refetch: refetchStatus } = useQuery<any>({
    queryKey: ["/api/production-status", projectId],
    enabled: !!projectId,
  });

  const isProducing =
    productionStatus?.status === "in_progress" ||
    project?.status === "production_started";

  useEffect(() => {
    if (isProducing && !pollingRef.current) {
      pollingRef.current = setInterval(() => {
        refetchStatus();
        refetch();
      }, 2000);
    }

    if (!isProducing && pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }

    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [isProducing, refetchStatus, refetch]);

  const startProductionMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/start-production", {
        projectId: projectId,
      });
      return res.json();
    },
    onSuccess: () => {
      refetchStatus();
      refetch();
    },
    onError: (error: any) => {
      toast({
        title: "Ошибка",
        description: error.message || "Не удалось запустить создание видео",
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <div className="p-6 flex flex-col gap-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96" />
        <div className="grid grid-cols-3 gap-4 mt-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-48 mt-4" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <p className="text-muted-foreground">Проект не найден</p>
        <Link href="/">
          <Button variant="outline" data-testid="button-back-home">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Назад к проектам
          </Button>
        </Link>
      </div>
    );
  }

  const scenario = project.scenario as Scenario | null;
  const scenes = scenario?.scenes || [];
  const isCompleted = project.status === "production_completed";
  const isScenarioReady =
    project.status === "scenario_ready" || project.status === "draft";
  const isFailed = productionStatus?.status === "failed";

  const downloadJSON = () => {
    const blob = new Blob([JSON.stringify(scenario, null, 2)], {
      type: "application/json",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `scenario_${projectId}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div className="flex flex-col h-full overflow-auto">
      <div className="flex items-center gap-3 flex-wrap p-6 pb-0">
        <Link href="/">
          <Button variant="ghost" size="icon" data-testid="button-back">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div className="flex-1 min-w-0">
          <h1
            className="text-xl font-bold truncate"
            data-testid="text-project-topic"
          >
            {project.topic}
          </h1>
          {scenario && (
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <span className="text-sm text-muted-foreground" data-testid="text-scene-count">
                {scenes.length} сцен
              </span>
              <span className="text-sm text-muted-foreground">·</span>
              <span className="text-sm text-muted-foreground" data-testid="text-duration">
                {scenario.total_duration || project.totalDuration}с
              </span>
              <span className="text-sm text-muted-foreground">·</span>
              <Badge variant="outline" className="text-xs" data-testid="badge-structure">
                {scenario.structure === "HERO"
                  ? "История героя"
                  : "Шок-факты"}
              </Badge>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 p-6 flex flex-col gap-6">
        {scenario && isScenarioReady && !isProducing && (
          <ScenarioReadySection
            scenario={scenario}
            scenesCount={scenes.length}
            onStartProduction={() => startProductionMutation.mutate()}
            isPending={startProductionMutation.isPending}
          />
        )}

        {isProducing && productionStatus && (
          <ProductionProgressSection
            productionStatus={productionStatus}
            totalScenes={scenes.length}
          />
        )}

        {isFailed && !isProducing && (
          <ProductionFailedSection
            error={productionStatus?.error}
            onRetry={() => startProductionMutation.mutate()}
            isPending={startProductionMutation.isPending}
          />
        )}

        {isCompleted && (
          <ProductionCompletedSection
            project={project}
            scenesCount={scenes.length}
            onDownloadJSON={downloadJSON}
          />
        )}

        {scenario && !isProducing && (
          <ScenarioDetailsCollapsible scenes={scenes} />
        )}

        {!scenario && (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-16 gap-4">
              <Sparkles className="h-10 w-10 text-muted-foreground" />
              <p className="text-muted-foreground">
                Сценарий для этого проекта ещё не сгенерирован.
              </p>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

function ScenarioReadySection({
  scenario,
  scenesCount,
  onStartProduction,
  isPending,
}: {
  scenario: Scenario;
  scenesCount: number;
  onStartProduction: () => void;
  isPending: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Card className="border-primary/30 bg-primary/5">
        <CardContent className="p-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-500/20">
              <CheckCircle2 className="h-5 w-5 text-green-500" />
            </div>
            <div>
              <h2 className="text-lg font-bold" data-testid="text-scenario-ready">
                Сценарий готов
              </h2>
              <p className="text-sm text-muted-foreground">
                Можно запускать создание видео
              </p>
            </div>
          </div>

          <Button
            onClick={onStartProduction}
            disabled={isPending}
            className="w-full py-6 text-lg font-bold bg-gradient-to-r from-primary to-blue-600 border-0"
            data-testid="button-start-production"
          >
            {isPending ? (
              <Loader2 className="h-5 w-5 mr-2 animate-spin" />
            ) : (
              <Sparkles className="h-5 w-5 mr-2" />
            )}
            {isPending ? "Запускаем..." : "Создать видео"}
          </Button>

          <p className="text-center text-xs text-muted-foreground mt-3">
            Автоматически сгенерирует изображения, анимацию и озвучку
          </p>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10">
              <Image className="h-4 w-4 text-primary" />
            </div>
            <div>
              <p className="text-sm font-semibold" data-testid="text-images-count">
                Изображения
              </p>
              <p className="text-xs text-muted-foreground">
                {scenesCount} штук
              </p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10">
              <Video className="h-4 w-4 text-primary" />
            </div>
            <div>
              <p className="text-sm font-semibold" data-testid="text-videos-count">
                Видео клипы
              </p>
              <p className="text-xs text-muted-foreground">
                {scenesCount} шт. x 4с
              </p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10">
              <Mic className="h-4 w-4 text-primary" />
            </div>
            <div>
              <p className="text-sm font-semibold" data-testid="text-voice-info">
                Озвучка
              </p>
              <p className="text-xs text-muted-foreground">
                {scenario.total_duration}с
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function ProductionProgressSection({
  productionStatus,
  totalScenes,
}: {
  productionStatus: any;
  totalScenes: number;
}) {
  return (
    <Card>
      <CardContent className="p-6">
        <div className="flex items-center gap-3 mb-6">
          <Loader2 className="h-5 w-5 text-primary animate-spin" />
          <h2 className="text-lg font-bold" data-testid="text-producing">
            Создаём ваше видео...
          </h2>
        </div>

        <div className="mb-6">
          <div className="flex justify-between items-center gap-2 mb-2">
            <span className="text-sm text-muted-foreground" data-testid="text-current-step">
              {productionStatus.currentStep || productionStatus.current_step || "Обработка..."}
            </span>
            <span className="text-sm font-bold text-primary" data-testid="text-progress-pct">
              {productionStatus.progress || 0}%
            </span>
          </div>
          <div className="relative w-full h-3 bg-muted rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-primary to-blue-600 transition-all duration-500 rounded-full"
              style={{ width: `${productionStatus.progress || 0}%` }}
              data-testid="progress-bar"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent animate-shimmer" />
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <ProductionStatusItem
            done={productionStatus.imagesDone || productionStatus.images_done}
            label={`Изображения: ${productionStatus.imagesGenerated || productionStatus.images_generated || 0}/${totalScenes}`}
            testId="status-images"
          />
          <ProductionStatusItem
            done={productionStatus.videosDone || productionStatus.videos_done}
            label={`Видео: ${productionStatus.videosGenerated || productionStatus.videos_generated || 0}/${totalScenes}`}
            testId="status-videos"
          />
          <ProductionStatusItem
            done={productionStatus.voiceDone || productionStatus.voice_done}
            label="Озвучка"
            testId="status-voice"
          />
        </div>

        {(productionStatus.estimatedTime || productionStatus.estimated_time) && (productionStatus.estimatedTime || productionStatus.estimated_time) > 0 && (
          <div className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
            <Timer className="h-3.5 w-3.5" />
            <span data-testid="text-estimated-time">
              Примерно {productionStatus.estimatedTime || productionStatus.estimated_time} мин. осталось
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ProductionStatusItem({
  done,
  label,
  testId,
}: {
  done: boolean;
  label: string;
  testId: string;
}) {
  return (
    <div
      className={`flex items-center gap-3 ${done ? "text-green-500" : "text-muted-foreground"}`}
      data-testid={testId}
    >
      {done ? (
        <CheckCircle2 className="h-4 w-4 shrink-0" />
      ) : (
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
      )}
      <span className="text-sm">{label}</span>
    </div>
  );
}

function ProductionFailedSection({
  error,
  onRetry,
  isPending,
}: {
  error?: string;
  onRetry: () => void;
  isPending: boolean;
}) {
  return (
    <Card className="border-destructive/30 bg-destructive/5">
      <CardContent className="p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-destructive/20">
            <AlertCircle className="h-5 w-5 text-destructive" />
          </div>
          <div>
            <h2 className="text-lg font-bold" data-testid="text-production-failed">
              Ошибка при создании
            </h2>
            <p className="text-sm text-muted-foreground">
              {error || "Произошла ошибка при создании видео"}
            </p>
          </div>
        </div>

        <Button
          onClick={onRetry}
          disabled={isPending}
          variant="outline"
          className="w-full"
          data-testid="button-retry-production"
        >
          {isPending ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4 mr-2" />
          )}
          Попробовать снова
        </Button>
      </CardContent>
    </Card>
  );
}

function ProductionCompletedSection({
  project,
  scenesCount,
  onDownloadJSON,
}: {
  project: Project;
  scenesCount: number;
  onDownloadJSON: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Card className="border-green-500/30 bg-green-500/5">
        <CardContent className="p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-500/20">
              <CheckCircle2 className="h-5 w-5 text-green-500" />
            </div>
            <div>
              <h2 className="text-lg font-bold" data-testid="text-production-complete">
                Видео готово!
              </h2>
              <p className="text-sm text-muted-foreground">
                Все файлы сгенерированы и готовы к скачиванию
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <DownloadCard
          icon={Image}
          title="Изображения"
          subtitle={`${project.images?.length || scenesCount} файлов`}
          buttonText="Скачать все"
          testId="download-images"
          onClick={() => {
            if (project.images && project.images.length > 0) {
              const text = project.images.join("\n");
              const blob = new Blob([text], { type: "text/plain" });
              const link = document.createElement("a");
              link.href = URL.createObjectURL(blob);
              link.download = `images_${project.id}.txt`;
              link.click();
              URL.revokeObjectURL(link.href);
            }
          }}
        />
        <DownloadCard
          icon={Video}
          title="Видео клипы"
          subtitle={`${project.videos?.length || scenesCount} файлов`}
          buttonText="Скачать все"
          testId="download-videos"
          onClick={() => {
            if (project.videos && project.videos.length > 0) {
              const text = project.videos.join("\n");
              const blob = new Blob([text], { type: "text/plain" });
              const link = document.createElement("a");
              link.href = URL.createObjectURL(blob);
              link.download = `videos_${project.id}.txt`;
              link.click();
              URL.revokeObjectURL(link.href);
            }
          }}
        />
        <DownloadCard
          icon={Mic}
          title="Озвучка"
          subtitle="1 файл MP3"
          buttonText="Скачать MP3"
          testId="download-voice"
          onClick={() => {
            if (project.audio) {
              const link = document.createElement("a");
              link.href = project.audio;
              link.download = `voice_${project.id}.mp3`;
              link.click();
            }
          }}
        />
        <DownloadCard
          icon={FileText}
          title="Сценарий JSON"
          subtitle="Полные данные"
          buttonText="Скачать JSON"
          testId="download-json"
          onClick={onDownloadJSON}
        />
      </div>
    </div>
  );
}

function DownloadCard({
  icon: Icon,
  title,
  subtitle,
  buttonText,
  testId,
  onClick,
}: {
  icon: any;
  title: string;
  subtitle: string;
  buttonText: string;
  testId: string;
  onClick: () => void;
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10">
            <Icon className="h-4 w-4 text-primary" />
          </div>
          <div>
            <p className="text-sm font-semibold">{title}</p>
            <p className="text-xs text-muted-foreground">{subtitle}</p>
          </div>
        </div>
        <Button
          variant="outline"
          className="w-full"
          onClick={onClick}
          data-testid={`button-${testId}`}
        >
          <Download className="h-4 w-4 mr-2" />
          {buttonText}
        </Button>
      </CardContent>
    </Card>
  );
}

function ScenarioDetailsCollapsible({ scenes }: { scenes: any[] }) {
  const [open, setOpen] = useState(false);

  if (scenes.length === 0) return null;

  return (
    <div>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 text-sm text-muted-foreground transition-colors"
        data-testid="button-toggle-details"
      >
        <ChevronDown
          className={`h-4 w-4 transition-transform ${open ? "rotate-0" : "-rotate-90"}`}
        />
        Посмотреть текст озвучки
      </button>

      {open && (
        <Card className="mt-4">
          <CardContent className="p-4 flex flex-col gap-4">
            {scenes.map((scene: any, i: number) => (
              <div key={i} className="flex gap-3">
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-bold mt-0.5">
                  {i + 1}
                </div>
                <p className="text-sm leading-relaxed" data-testid={`text-scene-voiceover-${i}`}>
                  {scene.voiceover_text}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
