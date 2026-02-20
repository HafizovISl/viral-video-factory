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
  ChevronDown,
  AlertCircle,
  ImageIcon,
  PlayCircle,
  Eye,
  EyeOff,
  XCircle,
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
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const projectId = params?.id ? parseInt(params.id) : null;
  const [videoModel, setVideoModel] = useState<"kling" | "seedance">("kling");

  const { data: project, isLoading } = useQuery<Project>({
    queryKey: ["/api/projects", projectId],
    queryFn: async () => {
      const res = await fetch(`/api/projects/${projectId}`);
      if (!res.ok) throw new Error("Failed to load project");
      return res.json();
    },
    enabled: !!projectId,
    refetchInterval: (query) => {
      const p = query.state.data;
      if (
        p?.status === "images_generating" ||
        p?.status === "videos_generating"
      ) {
        return 3000;
      }
      return false;
    },
  });

  const { data: productionStatus } = useQuery<any>({
    queryKey: ["/api/production-status", projectId],
    queryFn: async () => {
      const res = await fetch(`/api/production-status/${projectId}`);
      if (!res.ok) throw new Error("Failed to load status");
      return res.json();
    },
    enabled: !!projectId,
    refetchInterval: (query) => {
      const s = query.state.data;
      if (
        s?.status === "generating_images" ||
        s?.status === "generating_videos"
      ) {
        return 2000;
      }
      return false;
    },
  });

  const generateImagesMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/generate-images", {
        projectId,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      queryClient.invalidateQueries({
        queryKey: ["/api/production-status", projectId],
      });
    },
    onError: (err: any) => {
      toast({
        title: "Ошибка",
        description: err.message || "Не удалось запустить генерацию изображений",
        variant: "destructive",
      });
    },
  });

  const generateVideosMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/generate-videos", {
        projectId,
        videoModel,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      queryClient.invalidateQueries({
        queryKey: ["/api/production-status", projectId],
      });
    },
    onError: (err: any) => {
      toast({
        title: "Ошибка",
        description: err.message || "Не удалось запустить генерацию видео",
        variant: "destructive",
      });
    },
  });

  const cancelGenerationMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/cancel-generation", {
        projectId,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      queryClient.invalidateQueries({
        queryKey: ["/api/production-status", projectId],
      });
      toast({
        title: "Отменено",
        description: "Генерация остановлена",
      });
    },
    onError: (err: any) => {
      toast({
        title: "Ошибка",
        description: err.message || "Не удалось отменить генерацию",
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <Skeleton className="h-8 w-64 mb-4" />
        <Skeleton className="h-40 w-full mb-4" />
        <Skeleton className="h-20 w-full" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="p-6 max-w-3xl mx-auto text-center">
        <p className="text-muted-foreground" data-testid="text-not-found">
          Проект не найден
        </p>
        <Button variant="outline" className="mt-4" onClick={() => setLocation("/")}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          На главную
        </Button>
      </div>
    );
  }

  const scenario = project.scenario as Scenario | null;
  const scenes = scenario?.scenes || [];
  const status = project.status;

  function handleDownloadJSON() {
    const blob = new Blob([JSON.stringify(scenario, null, 2)], {
      type: "application/json",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `scenario_${project!.id}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  return (
    <div className="p-6 max-w-3xl mx-auto flex flex-col gap-6">
      <div className="flex items-center gap-3 flex-wrap">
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
          <div className="flex items-center gap-3 flex-wrap mt-1">
            {scenes.length > 0 && (
              <span className="text-sm text-muted-foreground">
                {scenes.length} сцен
              </span>
            )}
            {project.totalDuration ? (
              <span className="text-sm text-muted-foreground">
                {project.totalDuration}с
              </span>
            ) : null}
            {scenario?.structure && (
              <Badge variant="secondary">{scenario.structure}</Badge>
            )}
          </div>
        </div>
      </div>

      <StepProgress status={status} />

      {status === "scenario_ready" && (
        <ScenarioReadySection
          scenesCount={scenes.length}
          onGenerate={() => generateImagesMutation.mutate()}
          isPending={generateImagesMutation.isPending}
        />
      )}

      {status === "images_generating" && productionStatus && (
        <GeneratingSection
          title="Генерация изображений"
          icon={<ImageIcon className="h-5 w-5 text-primary" />}
          progress={productionStatus.progress || 0}
          currentStep={productionStatus.currentStep || productionStatus.current_step || "Подготовка..."}
          generated={productionStatus.imagesGenerated || productionStatus.images_generated || 0}
          total={scenes.length}
          onCancel={() => cancelGenerationMutation.mutate()}
          isCancelling={cancelGenerationMutation.isPending}
        />
      )}

      {status === "images_ready" && (
        <ImagesReadySection
          images={project.images || []}
          scenesCount={scenes.length}
          onGenerateVideos={() => generateVideosMutation.mutate()}
          isPending={generateVideosMutation.isPending}
          videoModel={videoModel}
          onVideoModelChange={setVideoModel}
        />
      )}

      {status === "videos_generating" && productionStatus && (
        <>
          <ImagesGalleryCollapsible images={project.images || []} />
          <GeneratingSection
            title="Анимация видео"
            icon={<PlayCircle className="h-5 w-5 text-primary" />}
            progress={productionStatus.progress || 0}
            currentStep={productionStatus.currentStep || productionStatus.current_step || "Подготовка..."}
            generated={productionStatus.videosGenerated || productionStatus.videos_generated || 0}
            total={(project.images || []).filter((u: string) => u && !u.startsWith("error:")).length}
            onCancel={() => cancelGenerationMutation.mutate()}
            isCancelling={cancelGenerationMutation.isPending}
          />
        </>
      )}

      {status === "videos_ready" && (
        <AllDoneSection
          project={project}
          scenesCount={scenes.length}
          onDownloadJSON={handleDownloadJSON}
        />
      )}

      {status === "error" && (
        <ErrorSection
          error={productionStatus?.error}
          onRetryImages={() => generateImagesMutation.mutate()}
          onRetryVideos={() => generateVideosMutation.mutate()}
          hasImages={!!project.images && project.images.length > 0}
          isPending={generateImagesMutation.isPending || generateVideosMutation.isPending}
        />
      )}

      {scenes.length > 0 && (
        <ScenarioDetailsCollapsible scenes={scenes} />
      )}
    </div>
  );
}

function StepProgress({ status }: { status: string }) {
  const steps = [
    { key: "scenario", label: "Сценарий", done: true },
    {
      key: "images",
      label: "Изображения",
      done: ["images_ready", "videos_generating", "videos_ready"].includes(status),
      active: status === "images_generating",
    },
    {
      key: "videos",
      label: "Видео",
      done: status === "videos_ready",
      active: status === "videos_generating",
    },
  ];

  return (
    <div className="flex items-center gap-2" data-testid="step-progress">
      {steps.map((step, i) => (
        <div key={step.key} className="flex items-center gap-2">
          {i > 0 && (
            <div
              className={`h-0.5 w-8 ${
                step.done ? "bg-green-500" : step.active ? "bg-primary" : "bg-muted"
              }`}
            />
          )}
          <div
            className={`flex items-center gap-1.5 text-sm ${
              step.done
                ? "text-green-500 font-medium"
                : step.active
                ? "text-primary font-medium"
                : "text-muted-foreground"
            }`}
            data-testid={`step-${step.key}`}
          >
            {step.done ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : step.active ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            ) : (
              <div className="h-4 w-4 shrink-0 rounded-full border-2 border-muted-foreground/30" />
            )}
            <span className="hidden sm:inline">{step.label}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function ScenarioReadySection({
  scenesCount,
  onGenerate,
  isPending,
}: {
  scenesCount: number;
  onGenerate: () => void;
  isPending: boolean;
}) {
  return (
    <Card>
      <CardContent className="p-6 flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-500/20">
            <CheckCircle2 className="h-5 w-5 text-green-500" />
          </div>
          <div>
            <h2 className="text-lg font-bold" data-testid="text-scenario-ready">
              Сценарий готов
            </h2>
            <p className="text-sm text-muted-foreground">
              {scenesCount} сцен готовы к генерации
            </p>
          </div>
        </div>

        <Button
          onClick={onGenerate}
          disabled={isPending}
          className="w-full"
          data-testid="button-generate-images"
        >
          {isPending ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <ImageIcon className="h-4 w-4 mr-2" />
          )}
          Сгенерировать изображения
        </Button>

        <div className="text-sm text-muted-foreground flex flex-col gap-1">
          <span>{scenesCount} изображений (9:16)</span>
          <span>Единый визуальный стиль</span>
          <span>~3-5 минут генерации</span>
        </div>
      </CardContent>
    </Card>
  );
}

function GeneratingSection({
  title,
  icon,
  progress,
  currentStep,
  generated,
  total,
  onCancel,
  isCancelling,
}: {
  title: string;
  icon: React.ReactNode;
  progress: number;
  currentStep: string;
  generated: number;
  total: number;
  onCancel?: () => void;
  isCancelling?: boolean;
}) {
  return (
    <Card>
      <CardContent className="p-6 flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/20">
            <Loader2 className="h-5 w-5 text-primary animate-spin" />
          </div>
          <div className="flex-1">
            <h2 className="text-lg font-bold" data-testid="text-generating">
              {title}...
            </h2>
            <p className="text-sm text-muted-foreground" data-testid="text-current-step">
              {currentStep}
            </p>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-sm mb-2">
            <span className="text-muted-foreground">
              {generated}/{total}
            </span>
            <span className="font-medium" data-testid="text-progress-pct">
              {progress}%
            </span>
          </div>
          <div className="h-2 rounded-full bg-muted overflow-hidden" data-testid="progress-bar">
            <div
              className="h-full bg-primary rounded-full transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        {onCancel && (
          <Button
            variant="outline"
            size="sm"
            onClick={onCancel}
            disabled={isCancelling}
            className="self-center text-destructive hover:text-destructive border-destructive/30 hover:border-destructive/50 hover:bg-destructive/5"
            data-testid="button-cancel-generation"
          >
            {isCancelling ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <XCircle className="h-4 w-4 mr-2" />
            )}
            Отменить генерацию
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function ImagesReadySection({
  images,
  scenesCount,
  onGenerateVideos,
  isPending,
  videoModel,
  onVideoModelChange,
}: {
  images: string[];
  scenesCount: number;
  onGenerateVideos: () => void;
  isPending: boolean;
  videoModel: "kling" | "seedance";
  onVideoModelChange: (model: "kling" | "seedance") => void;
}) {
  const validImages = images.filter((u) => u && !u.startsWith("error:"));
  const failedCount = images.length - validImages.length;

  return (
    <div className="flex flex-col gap-4">
      <Card className="border-green-500/30 bg-green-500/5">
        <CardContent className="p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-500/20">
              <CheckCircle2 className="h-5 w-5 text-green-500" />
            </div>
            <div>
              <h2 className="text-lg font-bold" data-testid="text-images-ready">
                Изображения готовы ({validImages.length})
              </h2>
              {failedCount > 0 && (
                <p className="text-sm text-muted-foreground">
                  {failedCount} изображений не удалось сгенерировать
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <ImagesGalleryCollapsible images={images} />

      <Card>
        <CardContent className="p-4 flex flex-col gap-3">
          <p className="text-sm font-medium">Видео-модель</p>
          <div className="grid grid-cols-2 gap-2" data-testid="video-model-selector">
            <button
              onClick={() => onVideoModelChange("kling")}
              className={`flex flex-col items-center gap-1.5 rounded-lg border-2 p-3 transition-all ${
                videoModel === "kling"
                  ? "border-primary bg-primary/10"
                  : "border-muted hover:border-muted-foreground/30"
              }`}
              data-testid="button-select-kling"
            >
              <Video className="h-5 w-5" />
              <span className="text-sm font-semibold">Kling 2.6</span>
              <span className="text-xs text-muted-foreground text-center">5с на кадр, экономичный</span>
            </button>
            <button
              onClick={() => onVideoModelChange("seedance")}
              className={`flex flex-col items-center gap-1.5 rounded-lg border-2 p-3 transition-all ${
                videoModel === "seedance"
                  ? "border-primary bg-primary/10"
                  : "border-muted hover:border-muted-foreground/30"
              }`}
              data-testid="button-select-seedance"
            >
              <Video className="h-5 w-5" />
              <span className="text-sm font-semibold">Seedance 1.5</span>
              <span className="text-xs text-muted-foreground text-center">5с на кадр, плавная анимация</span>
            </button>
          </div>
        </CardContent>
      </Card>

      <Button
        onClick={onGenerateVideos}
        disabled={isPending}
        className="w-full"
        data-testid="button-generate-videos"
      >
        {isPending ? (
          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
        ) : (
          <PlayCircle className="h-4 w-4 mr-2" />
        )}
        Сгенерировать видео ({videoModel === "kling" ? "Kling 2.6" : "Seedance 1.5"})
      </Button>
    </div>
  );
}

function ImagesGalleryCollapsible({ images }: { images: string[] }) {
  const [open, setOpen] = useState(false);
  const validImages = images.filter((u) => u && !u.startsWith("error:"));

  if (validImages.length === 0) return null;

  return (
    <div>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 text-sm text-muted-foreground transition-colors"
        data-testid="button-toggle-gallery"
      >
        {open ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        {open ? "Скрыть галерею" : `Показать галерею (${validImages.length})`}
      </button>

      {open && (
        <div className="mt-3 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
          {validImages.map((url, i) => (
            <a
              key={i}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="block aspect-[9/16] rounded-md overflow-hidden bg-muted hover-elevate"
              data-testid={`gallery-image-${i}`}
            >
              <img
                src={url}
                alt={`Scene ${i + 1}`}
                className="w-full h-full object-cover"
                loading="lazy"
              />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function VideosGalleryCollapsible({ videos }: { videos: string[] }) {
  const [open, setOpen] = useState(false);
  const validVideos = videos.filter((u) => u && !u.startsWith("error:"));

  if (validVideos.length === 0) return null;

  return (
    <div>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 text-sm text-muted-foreground transition-colors"
        data-testid="button-toggle-video-gallery"
      >
        {open ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        {open ? "Скрыть видео" : `Показать видео (${validVideos.length})`}
      </button>

      {open && (
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3">
          {validVideos.map((url, i) => (
            <div
              key={i}
              className="aspect-[9/16] rounded-md overflow-hidden bg-muted"
              data-testid={`gallery-video-${i}`}
            >
              <video
                src={url}
                controls
                className="w-full h-full object-cover"
                preload="metadata"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AllDoneSection({
  project,
  scenesCount,
  onDownloadJSON,
}: {
  project: Project;
  scenesCount: number;
  onDownloadJSON: () => void;
}) {
  const validImages = (project.images || []).filter(
    (u: string) => u && !u.startsWith("error:")
  );
  const validVideos = (project.videos || []).filter(
    (u: string) => u && !u.startsWith("error:")
  );

  return (
    <div className="flex flex-col gap-4">
      <Card className="border-green-500/30 bg-green-500/5">
        <CardContent className="p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-500/20">
              <CheckCircle2 className="h-5 w-5 text-green-500" />
            </div>
            <div>
              <h2 className="text-lg font-bold" data-testid="text-all-done">
                Всё готово!
              </h2>
              <p className="text-sm text-muted-foreground">
                {validImages.length} изображений, {validVideos.length} видео
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <ImagesGalleryCollapsible images={project.images || []} />
      <VideosGalleryCollapsible videos={project.videos || []} />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <DownloadCard
          icon={Image}
          title="Изображения"
          subtitle={`${validImages.length} файлов`}
          buttonText="Скачать ссылки"
          testId="download-images"
          onClick={() => {
            if (validImages.length > 0) {
              const text = validImages.join("\n");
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
          title="Видео"
          subtitle={`${validVideos.length} файлов`}
          buttonText="Скачать ссылки"
          testId="download-videos"
          onClick={() => {
            if (validVideos.length > 0) {
              const text = validVideos.join("\n");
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
          icon={FileText}
          title="Сценарий"
          subtitle="JSON файл"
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

function ErrorSection({
  error,
  onRetryImages,
  onRetryVideos,
  hasImages,
  isPending,
}: {
  error?: string;
  onRetryImages: () => void;
  onRetryVideos: () => void;
  hasImages: boolean;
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
            <h2 className="text-lg font-bold" data-testid="text-error">
              Ошибка
            </h2>
            <p className="text-sm text-muted-foreground">
              {error || "Произошла ошибка при генерации"}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {hasImages ? (
            <Button
              onClick={onRetryVideos}
              disabled={isPending}
              variant="outline"
              className="w-full"
              data-testid="button-retry-videos"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <PlayCircle className="h-4 w-4 mr-2" />
              )}
              Повторить генерацию видео
            </Button>
          ) : (
            <Button
              onClick={onRetryImages}
              disabled={isPending}
              variant="outline"
              className="w-full"
              data-testid="button-retry-images"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <ImageIcon className="h-4 w-4 mr-2" />
              )}
              Повторить генерацию изображений
            </Button>
          )}
        </div>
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
