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
  Upload,
  Clock,
  Film,
  Table,
  Type,
  Wand2,
  RefreshCw,
  AlertTriangle,
  Pencil,
  Save,
  X,
  Check,
  ClipboardPaste,
  Palette,
  Brain,
  Sliders,
  ChevronRight,
  Link2,
  Copy,
  Newspaper,
  Clapperboard,
  Trash2,
  Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { Project, Scenario, SrefPreset, NbStylePreset } from "@shared/schema";
import { Link } from "wouter";

type AssemblyFramePlan = {
  frameIndex: number;
  frameNumber: number;
  text: string;
  segmentDuration: number;
  mode: "trim" | "slow-motion";
  startOffset: number;
  note: string;
  imagePromptSnippet?: string;
};

export default function ProjectDetail() {
  const [, params] = useRoute("/project/:id");
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const projectId = params?.id ? parseInt(params.id) : null;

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
        p?.status === "videos_generating" ||
        p?.status === "assembling" ||
        p?.status === "subtitles_adding"
      ) {
        return 3000;
      }
      return false;
    },
    refetchIntervalInBackground: true,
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
        s?.status === "generating_videos" ||
        s?.status === "assembling" ||
        s?.status === "subtitles_adding"
      ) {
        return 2000;
      }
      return false;
    },
    refetchIntervalInBackground: true,
  });

  const generateImagesMutation = useMutation({
    mutationFn: async (opts?: { forceRegenerate?: boolean }) => {
      const res = await apiRequest("POST", "/api/generate-images", {
        projectId,
        ...(opts?.forceRegenerate ? { forceRegenerate: true } : {}),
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

  const resumeWithNbMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/resume-with-nb`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      queryClient.invalidateQueries({ queryKey: ["/api/production-status", projectId] });
      toast({ title: "Переключено на Nano Banana 2", description: "Генерация продолжается..." });
    },
    onError: (err: any) => {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    },
  });

  const resetImagesMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/reset-images`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      toast({ title: "Изображения сброшены", description: "Теперь можно загрузить их вручную." });
    },
    onError: (err: any) => {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    },
  });

  const retryWithMjMutation = useMutation({
    mutationFn: async () => {
      // Reset status back to images_generating and restart MJ generation
      const res = await apiRequest("PATCH", `/api/projects/${projectId}/generator-settings`, {
        imageGenerator: "midjourney",
      });
      await res.json();
      const res2 = await apiRequest("POST", "/api/generate-images", { projectId });
      return res2.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      queryClient.invalidateQueries({ queryKey: ["/api/production-status", projectId] });
      toast({ title: "Повтор с Midjourney", description: "Генерация перезапущена..." });
    },
    onError: (err: any) => {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    },
  });

  const generateVideosMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/generate-videos", {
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
        description: err.message || "Не удалось запустить генерацию видео",
        variant: "destructive",
      });
    },
  });

  const recoverImagesMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/recover-images", { projectId });
      return res.json();
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      toast({
        title: data.recovered > 0 ? `Восстановлено ${data.recovered} изображений` : "Ничего не восстановлено",
        description: data.message,
        variant: data.recovered > 0 ? "default" : "destructive",
      });
    },
    onError: (err: any) => toast({ title: "Ошибка восстановления", description: err.message, variant: "destructive" }),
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

  const regenerateScenarioMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/regenerate-scenario`, {});
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Ошибка перегенерации");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      toast({ title: "Готово", description: "Сценарий перегенерирован" });
    },
    onError: (err: any) => {
      toast({ title: "Ошибка", description: err.message || "Не удалось перегенерировать", variant: "destructive" });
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
  const timings = project.timings as any;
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
            {scenes.length > 0 && scenario?.structure !== "custom" && (
              <span className="text-sm text-muted-foreground">
                {scenes.length} сцен
              </span>
            )}
            {project.totalDuration ? (
              <span className="text-sm text-muted-foreground">
                {project.totalDuration}с
              </span>
            ) : null}
            {scenario?.structure === "custom" ? (
              <Badge variant="secondary">Своя идея</Badge>
            ) : scenario?.structure ? (
              <Badge variant="secondary">{scenario.structure}</Badge>
            ) : null}
          </div>
        </div>
        {(status === "scenario_ready" || status === "timings_ready" || status === "draft" || status === "error") && scenario?.structure !== "custom" && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => regenerateScenarioMutation.mutate()}
            disabled={regenerateScenarioMutation.isPending}
            data-testid="button-regenerate-scenario"
            className="shrink-0"
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${regenerateScenarioMutation.isPending ? "animate-spin" : ""}`} />
            {regenerateScenarioMutation.isPending ? "Генерация..." : "Перегенерировать"}
          </Button>
        )}
      </div>

      <Tabs defaultValue="production">
        <TabsList>
          <TabsTrigger value="production" data-testid="tab-production">
            <Clapperboard className="h-4 w-4 mr-1.5" />
            Производство
          </TabsTrigger>
          <TabsTrigger value="review" data-testid="tab-review">
            <Newspaper className="h-4 w-4 mr-1.5" />
            Рецензия
          </TabsTrigger>
        </TabsList>

        <TabsContent value="production" className="flex flex-col gap-4 mt-4">
          <StepProgress status={status} />

      {status === "scenario_ready" && (
        <WhisperUploadSection projectId={projectId!} isCustom={scenario?.structure === "custom"} />
      )}

      {status === "timings_ready" && (
        <>
          <TimingsReadySection
            timings={timings}
            scenesCount={timings?.frameCount || scenes.length}
            projectId={projectId!}
            project={project}
            onGenerateImages={() => generateImagesMutation.mutate()}
            isPending={generateImagesMutation.isPending}
          />
          <ManualUploadSection
            projectId={projectId!}
            project={project}
            collapsed
            onAllFilled={async () => {
              await apiRequest("POST", `/api/projects/${projectId}/mark-images-ready`, {});
              queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
            }}
          />
        </>
      )}

      {status === "images_generating" && productionStatus && (
        <GeneratingSection
          title="Генерация изображений"
          icon={<ImageIcon className="h-5 w-5 text-primary" />}
          progress={productionStatus.progress || 0}
          currentStep={productionStatus.currentStep || productionStatus.current_step || "Подготовка..."}
          generated={productionStatus.imagesGenerated || productionStatus.images_generated || 0}
          total={timings?.frameCount || scenes.length}
          estimatedTime={productionStatus.estimatedTime}
          onCancel={() => cancelGenerationMutation.mutate()}
          isCancelling={cancelGenerationMutation.isPending}
        />
      )}

      {status === "mj_unavailable" && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-6 space-y-4" data-testid="mj-unavailable-card">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-6 w-6 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-semibold text-amber-300 text-lg">Midjourney недоступен</h3>
              <p className="text-sm text-muted-foreground mt-1">
                {productionStatus?.currentStep ||
                  `Midjourney не ответил 2 раза подряд. Уже сгенерировано: ${(project.images || []).filter((u: string) => u && !u.startsWith("error:")).length} из ${timings?.frameCount || scenes.length} кадров.`}
              </p>
              <p className="text-sm text-muted-foreground mt-1">
                Переключиться на <strong>Nano Banana 2</strong> и продолжить остальные кадры? Или попробовать Midjourney снова?
              </p>
            </div>
          </div>
          <div className="flex gap-3">
            <button
              data-testid="btn-resume-with-nb"
              onClick={() => resumeWithNbMutation.mutate()}
              disabled={resumeWithNbMutation.isPending || retryWithMjMutation.isPending}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
            >
              {resumeWithNbMutation.isPending ? "Переключаем..." : "Переключить на Nano Banana 2"}
            </button>
            <button
              data-testid="btn-retry-with-mj"
              onClick={() => retryWithMjMutation.mutate()}
              disabled={resumeWithNbMutation.isPending || retryWithMjMutation.isPending}
              className="flex items-center gap-2 px-4 py-2 rounded-lg border border-border text-sm font-medium hover:bg-muted/50 disabled:opacity-50 transition-colors"
            >
              {retryWithMjMutation.isPending ? "Перезапускаем..." : "Попробовать MJ снова"}
            </button>
          </div>
          <ManualUploadSection
            projectId={projectId!}
            project={project}
            onAllFilled={async () => {
              await apiRequest("POST", `/api/projects/${projectId}/mark-images-ready`, {});
              queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
            }}
          />
          {(project.images || []).filter((u: string) => u && !u.startsWith("error:")).length > 0 && (
            <ImagesGalleryCollapsible
              images={project.images || []}
              projectId={projectId!}
              timings={project.timings}
              scenario={project.scenario}
              mjVariants={(project.mjVariants as Record<string, string[]>) || undefined}
              videos={[]}
            />
          )}
        </div>
      )}

      {status === "images_ready" && (
        <>
          <ImagesReadySection
            images={project.images || []}
            scenesCount={timings?.frameCount || scenes.length}
            projectId={projectId!}
            onGenerateVideos={() => generateVideosMutation.mutate()}
            onRegenerateImages={() => {
              const validCount = (project.images || []).filter((u: string) => u && !u.startsWith("error:")).length;
              if (validCount > 0 && !window.confirm(`Это удалит все ${validCount} изображений и сгенерирует заново. Продолжить?`)) return;
              generateImagesMutation.mutate({ forceRegenerate: true });
            }}
            onResetImages={() => {
              const validCount = (project.images || []).filter((u: string) => u && !u.startsWith("error:")).length;
              if (!window.confirm(`Сбросить все ${validCount} изображений? Они будут удалены — вы сможете загрузить новые вручную.`)) return;
              resetImagesMutation.mutate();
            }}
            isPending={generateVideosMutation.isPending || generateImagesMutation.isPending || resetImagesMutation.isPending}
          />
          <ManualUploadSection
            projectId={projectId!}
            project={project}
            collapsed
            onAllFilled={() => queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] })}
          />
        </>
      )}

      {status === "videos_generating" && productionStatus && (
        <>
          <ImagesGalleryCollapsible images={project.images || []} projectId={projectId!} timings={project.timings} scenario={project.scenario} mjVariants={(project.mjVariants as Record<string, string[]>) || undefined} videos={(project.videos as string[]) || []} />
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
        <AssemblySection
          project={project}
          projectId={projectId!}
        />
      )}

      {status === "assembling" && productionStatus && (
        <>
          <ImagesGalleryCollapsible images={project.images || []} projectId={projectId!} timings={project.timings} scenario={project.scenario} mjVariants={(project.mjVariants as Record<string, string[]>) || undefined} videos={(project.videos as string[]) || []} />
          <VideosGalleryCollapsible videos={project.videos || []} projectId={projectId!} timings={project.timings} scenario={project.scenario} images={project.images as string[] || []} />
          <GeneratingSection
            title="Финальная склейка"
            icon={<Film className="h-5 w-5 text-primary" />}
            progress={productionStatus.progress || 0}
            currentStep={productionStatus.currentStep || productionStatus.current_step || "Подготовка..."}
            generated={0}
            total={0}
            onCancel={() => cancelGenerationMutation.mutate()}
            isCancelling={cancelGenerationMutation.isPending}
          />
        </>
      )}

      {status === "completed" && (
        <CompletedSection
          project={project}
          scenesCount={timings?.frameCount || scenes.length}
          onDownloadJSON={handleDownloadJSON}
          projectId={projectId!}
        />
      )}

      {status === "subtitles_adding" && productionStatus && (
        <GeneratingSection
          title="Добавление субтитров"
          icon={<Type className="h-5 w-5 text-primary" />}
          progress={productionStatus.progress || 0}
          currentStep={productionStatus.currentStep || productionStatus.current_step || "Подготовка..."}
          generated={0}
          total={0}
          onCancel={() => cancelGenerationMutation.mutate()}
          isCancelling={cancelGenerationMutation.isPending}
        />
      )}

      {status === "subtitles_ready" && (
        <SubtitlesReadySection project={project} projectId={projectId!} onDownloadJSON={handleDownloadJSON} />
      )}

      {status === "error" && (
        <ErrorSection
          error={productionStatus?.error}
          onRetryImages={() => generateImagesMutation.mutate()}
          onRetryVideos={() => generateVideosMutation.mutate()}
          onRecoverImages={() => recoverImagesMutation.mutate()}
          onRetryAssembly={async () => {
            await apiRequest("POST", "/api/reset-to-assembly", { projectId });
            queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
          }}
          hasImages={!!project.images && project.images.length > 0}
          hasVideos={(project.videos as string[] || []).some(v => v && v.startsWith("http"))}
          isPending={generateImagesMutation.isPending || generateVideosMutation.isPending}
          isRecovering={recoverImagesMutation.isPending}
        />
      )}

          {scenes.length > 0 && scenario?.structure !== "custom" && (
            <ScenarioDetailsCollapsible scenes={scenes} projectId={projectId!} />
          )}
        </TabsContent>

        <TabsContent value="review" className="mt-4">
          <ReviewTab project={project} projectId={projectId!} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function StepProgress({ status }: { status: string }) {
  const doneAfterTimings = ["timings_ready", "images_generating", "images_ready", "videos_generating", "videos_ready", "assembling", "completed", "subtitles_adding", "subtitles_ready"];
  const doneAfterImages = ["images_ready", "videos_generating", "videos_ready", "assembling", "completed", "subtitles_adding", "subtitles_ready"];
  const doneAfterVideos = ["videos_ready", "assembling", "completed", "subtitles_adding", "subtitles_ready"];
  const doneAfterAssembly = ["completed", "subtitles_adding", "subtitles_ready"];
  const steps = [
    { key: "scenario", label: "Сценарий", done: true },
    {
      key: "timings",
      label: "Тайминги",
      done: doneAfterTimings.includes(status),
      active: status === "scenario_ready",
    },
    {
      key: "images",
      label: "Изображения",
      done: doneAfterImages.includes(status),
      active: status === "images_generating",
    },
    {
      key: "videos",
      label: "Видео",
      done: doneAfterVideos.includes(status),
      active: status === "videos_generating",
    },
    {
      key: "assembly",
      label: "Склейка",
      done: doneAfterAssembly.includes(status),
      active: status === "assembling",
    },
    {
      key: "subtitles",
      label: "Субтитры",
      done: status === "subtitles_ready",
      active: status === "subtitles_adding" || status === "completed",
    },
  ];

  return (
    <div className="flex items-center gap-1.5 flex-wrap" data-testid="step-progress">
      {steps.map((step, i) => (
        <div key={step.key} className="flex items-center gap-1.5">
          {i > 0 && (
            <div
              className={`h-0.5 w-5 ${
                step.done ? "bg-green-500" : step.active ? "bg-primary" : "bg-muted"
              }`}
            />
          )}
          <div
            className={`flex items-center gap-1 text-xs ${
              step.done
                ? "text-green-500 font-medium"
                : step.active
                ? "text-primary font-medium"
                : "text-muted-foreground"
            }`}
            data-testid={`step-${step.key}`}
          >
            {step.done ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : step.active ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
            ) : (
              <div className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-muted-foreground/30" />
            )}
            <span className="hidden sm:inline">{step.label}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function WhisperUploadSection({ projectId, isCustom }: { projectId: number; isCustom?: boolean }) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [uploaded, setUploaded] = useState(false);
  const [fileName, setFileName] = useState("");
  const [transcriptionProvider, setTranscriptionProvider] = useState<"whisper" | "assemblyai">("assemblyai");

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("audio", file);
      formData.append("projectId", String(projectId));

      const res = await fetch("/api/upload-audio", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);

      setUploaded(true);
      setFileName(file.name);
      toast({ title: "Файл загружен", description: file.name });
    } catch (err: any) {
      toast({
        title: "Ошибка загрузки",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleProcess = async () => {
    setProcessing(true);
    try {
      const res = await apiRequest("POST", "/api/process-whisper", { projectId, provider: transcriptionProvider });
      const data = await res.json();
      if (!data.success) throw new Error(data.message);

      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      toast({ title: "Тайминги готовы!" });
    } catch (err: any) {
      toast({
        title: "Ошибка Whisper",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setProcessing(false);
    }
  };

  return (
    <Card>
      <CardContent className="p-6 flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/20">
            <Mic className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h2 className="text-lg font-bold" data-testid="text-whisper-step">
              {isCustom ? "Загрузите вашу озвучку" : "Обработка таймингов"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {isCustom
                ? "AssemblyAI разобьёт аудио на кадры по паузам"
                : "Озвучьте сценарий в 11Labs, скачайте MP3 и загрузите сюда"}
            </p>
          </div>
        </div>

        {isCustom ? (
          <div className="bg-muted/50 rounded-lg p-4 text-sm flex flex-col gap-2">
            <p className="font-medium">Инструкция:</p>
            <p>1. Загрузите ваш MP3 / WAV файл с озвучкой</p>
            <p>2. Нажмите «Проанализировать» — AssemblyAI разобьёт на кадры</p>
            <p>3. Проверьте кадры и нажмите «Создать промпты»</p>
          </div>
        ) : (
          <div className="bg-muted/50 rounded-lg p-4 text-sm flex flex-col gap-2">
            <p className="font-medium">Инструкция:</p>
            <p>1. Скопируйте текст озвучки из сценария ниже</p>
            <p>2. Озвучьте в ElevenLabs своим голосом</p>
            <p>3. Скачайте MP3 файл</p>
            <p>4. Загрузите сюда для анализа таймингов</p>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a"
          className="hidden"
          onChange={handleUpload}
          onClick={(e) => { (e.target as HTMLInputElement).value = ""; }}
          data-testid="input-audio-upload"
        />

        {!uploaded ? (
          <Button
            variant="outline"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="w-full"
            data-testid="button-upload-audio"
          >
            {uploading ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Upload className="h-4 w-4 mr-2" />
            )}
            Загрузить MP3 из ElevenLabs
          </Button>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm">
              <CheckCircle2 className="h-4 w-4 text-green-500 shrink-0" />
              <span data-testid="text-file-uploaded" className="text-green-500 truncate flex-1">{fileName}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || processing}
                className="text-xs text-muted-foreground hover:text-foreground shrink-0 h-7 px-2"
                data-testid="button-replace-audio"
              >
                <RefreshCw className="h-3 w-3 mr-1" />
                Заменить
              </Button>
            </div>
            <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/30 p-3" data-testid="provider-selector">
              <p className="text-xs font-medium text-muted-foreground mb-1">Провайдер транскрипции:</p>
              <label className="flex items-center gap-2.5 cursor-pointer group" data-testid="label-provider-assemblyai">
                <input
                  type="radio"
                  name="transcriptionProvider"
                  value="assemblyai"
                  checked={transcriptionProvider === "assemblyai"}
                  onChange={() => setTranscriptionProvider("assemblyai")}
                  className="accent-primary"
                  data-testid="radio-assemblyai"
                />
                <span className="text-sm group-hover:text-foreground transition-colors">
                  <span className="font-medium">AssemblyAI</span>
                  <span className="text-muted-foreground ml-1.5 text-xs">(точнее, рекомендуется)</span>
                </span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer group" data-testid="label-provider-whisper">
                <input
                  type="radio"
                  name="transcriptionProvider"
                  value="whisper"
                  checked={transcriptionProvider === "whisper"}
                  onChange={() => setTranscriptionProvider("whisper")}
                  className="accent-primary"
                  data-testid="radio-whisper"
                />
                <span className="text-sm group-hover:text-foreground transition-colors">
                  <span className="font-medium">Whisper</span>
                  <span className="text-muted-foreground ml-1.5 text-xs">(быстрее, дешевле)</span>
                </span>
              </label>
            </div>
            <Button
              onClick={handleProcess}
              disabled={processing}
              className="w-full"
              data-testid="button-process-whisper"
            >
              {processing ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Clock className="h-4 w-4 mr-2" />
              )}
              {processing
                ? "Обработка..."
                : transcriptionProvider === "assemblyai"
                  ? "Обработать через AssemblyAI"
                  : "Обработать через Whisper"}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function TimingsReadySection({
  timings,
  scenesCount,
  projectId,
  project,
  onGenerateImages,
  isPending,
}: {
  timings: any;
  scenesCount: number;
  projectId: number;
  project: Project;
  onGenerateImages: () => void;
  isPending: boolean;
}) {
  const { toast } = useToast();
  const [showTable, setShowTable] = useState(false);
  const [generatingPrompts, setGeneratingPrompts] = useState(false);
  const promptsGenerated = timings?.promptsGenerated === true;

  const [imageGenerator, setImageGeneratorState] = useState(project.imageGenerator || "nano_banana");
  const [mjSpeed, setMjSpeedState] = useState(project.mjSpeed || "relaxed");
  const [selectedSrefCode, setSelectedSrefCodeState] = useState<string | null>(project.selectedSrefCode || null);
  const [autoSelectLoading, setAutoSelectLoading] = useState(false);
  const [autoSelectedPreset, setAutoSelectedPreset] = useState<{ code: string; description: string } | null>(null);
  const [selectedNbStyleId, setSelectedNbStyleId] = useState<number | null>(project.selectedNbStyleId || null);
  const [nbAutoSelectLoading, setNbAutoSelectLoading] = useState(false);
  const [nbAutoSelectedPreset, setNbAutoSelectedPreset] = useState<NbStylePreset | null>(null);

  // Style test feature
  const [showStyleTest, setShowStyleTest] = useState(false);
  const [styleTestSelected, setStyleTestSelected] = useState<Set<number>>(new Set());
  const [styleTestRunning, setStyleTestRunning] = useState(false);
  const [styleTestResults, setStyleTestResults] = useState<Array<{ styleId: number; styleName: string; styleImageUrl: string; generatedUrl?: string; error?: string }>>([]);

  const runStyleTest = async () => {
    if (styleTestSelected.size === 0 || !projectId) return;
    setStyleTestRunning(true);
    setStyleTestResults([]);
    try {
      const res = await apiRequest("POST", "/api/test-style-images", {
        projectId,
        nbStyleIds: Array.from(styleTestSelected),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.message || "Ошибка");
      setStyleTestResults(data.results || []);
    } catch (err: any) {
      toast({ title: "Ошибка теста стилей", description: err.message, variant: "destructive" });
    } finally {
      setStyleTestRunning(false);
    }
  };

  const { data: srefPresets = [] } = useQuery<SrefPreset[]>({
    queryKey: ["/api/sref-presets"],
    enabled: imageGenerator === "midjourney",
  });

  const { data: nbStylePresets = [] } = useQuery<NbStylePreset[]>({
    queryKey: ["/api/nb-style-presets"],
    enabled: imageGenerator === "nano_banana",
  });

  const saveGeneratorSettings = async (updates: { imageGenerator?: string; mjSpeed?: string; selectedSrefCode?: string | null; selectedNbStyleId?: number | null }) => {
    try {
      await apiRequest("PATCH", `/api/projects/${projectId}/generator-settings`, updates);
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
    } catch (err: any) {
      toast({ title: "Ошибка сохранения настроек", description: err.message, variant: "destructive" });
    }
  };

  const handleGeneratorChange = (val: string) => {
    setImageGeneratorState(val);
    saveGeneratorSettings({ imageGenerator: val });
  };

  const handleSpeedChange = (val: string) => {
    setMjSpeedState(val);
    saveGeneratorSettings({ mjSpeed: val });
  };

  const handleSrefChange = (val: string) => {
    const code = val === "__none__" ? null : val;
    setSelectedSrefCodeState(code);
    setAutoSelectedPreset(null);
    saveGeneratorSettings({ selectedSrefCode: code });
  };

  const handleAutoSelect = async () => {
    setAutoSelectLoading(true);
    try {
      const res = await apiRequest("POST", "/api/sref-auto-select", { projectId });
      const data = await res.json();
      if (data.code) {
        setSelectedSrefCodeState(data.code);
        setAutoSelectedPreset({ code: data.code, description: data.description });
        saveGeneratorSettings({ selectedSrefCode: data.code });
        toast({ title: "Стиль подобран!", description: `Sref: ${data.code}${data.description ? " — " + data.description : ""}` });
      } else {
        toast({ title: "Стиль не найден", description: data.message, variant: "destructive" });
      }
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    } finally {
      setAutoSelectLoading(false);
    }
  };

  const handleNbStyleChange = (val: string) => {
    const id = val === "__none__" ? null : Number(val);
    setSelectedNbStyleId(id);
    setNbAutoSelectedPreset(null);
    saveGeneratorSettings({ selectedNbStyleId: id });
  };

  const handleNbAutoSelect = async () => {
    setNbAutoSelectLoading(true);
    try {
      const res = await apiRequest("POST", "/api/nb-style-auto-select", { projectId });
      const data = await res.json();
      if (data.preset) {
        setSelectedNbStyleId(data.preset.id);
        setNbAutoSelectedPreset(data.preset);
        saveGeneratorSettings({ selectedNbStyleId: data.preset.id });
        toast({ title: "Стиль подобран!", description: `${data.preset.name}${data.reason ? " — " + data.reason : ""}` });
      } else {
        toast({ title: "Стиль не найден", description: data.message, variant: "destructive" });
      }
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    } finally {
      setNbAutoSelectLoading(false);
    }
  };

  const handleGeneratePrompts = async () => {
    setGeneratingPrompts(true);
    try {
      const res = await apiRequest("POST", "/api/generate-frame-prompts", { projectId });
      const data = await res.json();
      if (!data.success) throw new Error(data.message);
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      toast({ title: "Промпты созданы!", description: `${data.frameCount} промптов по тексту озвучки` });
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    } finally {
      setGeneratingPrompts(false);
    }
  };

  const selectedPresetInfo = srefPresets.find(p => p.code === selectedSrefCode);

  return (
    <div className="flex flex-col gap-4">
      <Card className="border-green-500/30 bg-green-500/5">
        <CardContent className="p-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-500/20">
              <CheckCircle2 className="h-5 w-5 text-green-500" />
            </div>
            <div>
              <h2 className="text-lg font-bold" data-testid="text-timings-ready">
                Тайминги готовы!
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="bg-background/50 rounded-lg p-3">
              <p className="text-muted-foreground">Общая длина</p>
              <p className="font-bold text-lg" data-testid="text-total-duration">{timings?.totalDuration || 0} сек</p>
            </div>
            <div className="bg-background/50 rounded-lg p-3">
              <p className="text-muted-foreground">Предложений</p>
              <p className="font-bold text-lg" data-testid="text-sentence-count">{timings?.sentenceCount || 0}</p>
            </div>
            <div className="bg-background/50 rounded-lg p-3">
              <p className="text-muted-foreground">Кадров</p>
              <p className="font-bold text-lg" data-testid="text-frame-count">{timings?.frameCount || 0}</p>
            </div>
            <div className="bg-background/50 rounded-lg p-3">
              <p className="text-muted-foreground">Сред. длина кадра</p>
              <p className="font-bold text-lg" data-testid="text-avg-duration">{timings?.avgFrameDuration || 0} сек</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex gap-2">
        <button
          onClick={() => setShowTable(!showTable)}
          className="flex items-center gap-2 text-sm text-muted-foreground"
          data-testid="button-toggle-timings"
        >
          {showTable ? <EyeOff className="h-4 w-4" /> : <Table className="h-4 w-4" />}
          {showTable ? "Скрыть таблицу" : "Показать таблицу таймингов"}
        </button>
        <a
          href={`/api/download/${projectId}/timings`}
          className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
          data-testid="link-download-csv"
        >
          <Download className="h-4 w-4" />
          Скачать CSV
        </a>
      </div>

      {showTable && timings?.frames && (
        <Card>
          <CardContent className="p-4 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b">
                  <th className="text-left p-2">#</th>
                  <th className="text-left p-2">Начало</th>
                  <th className="text-left p-2">Конец</th>
                  <th className="text-left p-2">Длит.</th>
                  <th className="text-left p-2">Текст</th>
                </tr>
              </thead>
              <tbody>
                {timings.frames.map((frame: any) => (
                  <tr key={frame.frameNumber} className="border-b border-muted">
                    <td className="p-2 font-mono">{frame.frameNumber}</td>
                    <td className="p-2 font-mono">{frame.start.toFixed(1)}с</td>
                    <td className="p-2 font-mono">{frame.end.toFixed(1)}с</td>
                    <td className="p-2 font-mono">{frame.duration.toFixed(1)}с</td>
                    <td className="p-2 max-w-[300px] truncate">{frame.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <Card className={promptsGenerated ? "border-green-500/30 bg-green-500/5" : ""}>
        <CardContent className="p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            {promptsGenerated ? (
              <CheckCircle2 className="h-4 w-4 text-green-500" />
            ) : (
              <Wand2 className="h-4 w-4 text-primary" />
            )}
            <span className="text-sm font-medium">
              {promptsGenerated ? "Промпты по тексту озвучки созданы" : "Создать промпты по тексту озвучки"}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Claude проанализирует текст каждого кадра и создаст изображения, точно соответствующие озвучке
          </p>
          {!promptsGenerated && (
            <Button
              variant="outline"
              onClick={handleGeneratePrompts}
              disabled={generatingPrompts}
              className="w-full"
              data-testid="button-generate-prompts"
            >
              {generatingPrompts ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Wand2 className="h-4 w-4 mr-2" />
              )}
              Создать промпты по озвучке (Claude AI)
            </Button>
          )}
        </CardContent>
      </Card>

      {!promptsGenerated && (
        <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-300">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-400" />
          <div>
            <span className="font-semibold">Рекомендуется создать промпты по озвучке</span>
            <br />
            Без этого шага изображения генерируются по сценарию, а не по реальному тексту аудио — порядок кадров может не совпасть с тем, что звучит на записи.
          </div>
        </div>
      )}

      <Card>
        <CardContent className="p-4 flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-primary" />
            <span className="text-sm font-medium">Генератор изображений</span>
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => handleGeneratorChange("nano_banana")}
              className={`flex-1 rounded-md border px-3 py-2 text-sm font-medium transition-colors ${imageGenerator === "nano_banana" ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:border-primary/50"}`}
              data-testid="button-generator-nano"
            >
              Nano Banana Pro
            </button>
            <button
              onClick={() => handleGeneratorChange("midjourney")}
              className={`flex-1 rounded-md border px-3 py-2 text-sm font-medium transition-colors ${imageGenerator === "midjourney" ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:border-primary/50"}`}
              data-testid="button-generator-midjourney"
            >
              Midjourney
            </button>
          </div>

          {imageGenerator === "nano_banana" && (
            <div className="flex flex-col gap-3">
              <p className="text-xs text-muted-foreground">Быстро, дёшево. Хорошее качество для большинства тем.</p>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs text-muted-foreground">Визуальный стиль (референс)</label>
                  <Link href="/styles">
                    <button className="text-xs text-primary hover:underline">Управление стилями →</button>
                  </Link>
                </div>

                <div className="flex gap-2">
                  <Select
                    value={selectedNbStyleId ? String(selectedNbStyleId) : "__none__"}
                    onValueChange={handleNbStyleChange}
                  >
                    <SelectTrigger className="flex-1 h-9 text-sm" data-testid="select-nb-style">
                      <SelectValue placeholder="Без стиля (только текстовый промпт)" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Без стиля (текстовый промпт)</SelectItem>
                      {nbStylePresets.map(p => (
                        <SelectItem key={p.id} value={String(p.id)}>
                          {p.name}{p.atmosphere ? ` — ${p.atmosphere}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleNbAutoSelect}
                    disabled={nbAutoSelectLoading || nbStylePresets.length === 0}
                    data-testid="button-nb-style-auto-select"
                    className="shrink-0"
                    title="Claude подберёт стиль по теме проекта"
                  >
                    {nbAutoSelectLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                  </Button>
                </div>

                {nbAutoSelectedPreset && (
                  <p className="text-xs text-green-400">
                    Клод выбрал: {nbAutoSelectedPreset.name}
                    {nbAutoSelectedPreset.atmosphere ? ` — ${nbAutoSelectedPreset.atmosphere}` : ""}
                  </p>
                )}

                {selectedNbStyleId && (() => {
                  const preset = nbStylePresets.find(p => p.id === selectedNbStyleId);
                  if (!preset) return null;
                  return (
                    <div className="flex items-start gap-3 p-2 rounded-md bg-muted/30">
                      <img
                        src={preset.imageUrl}
                        alt={preset.name}
                        className="h-14 w-10 object-cover rounded shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium">{preset.name}</p>
                        {preset.colorPalette && <p className="text-xs text-muted-foreground mt-0.5">{preset.colorPalette}</p>}
                        <div className="flex flex-wrap gap-1 mt-1">
                          {(preset.tags || []).slice(0, 3).map(tag => (
                            <span key={tag} className="text-xs bg-muted px-1.5 py-0.5 rounded">{tag}</span>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {nbStylePresets.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    Нет стилей. <Link href="/styles"><span className="text-primary cursor-pointer hover:underline">Добавьте референсы</span></Link> на странице Стили.
                  </p>
                )}
              </div>

              {/* Style Test Panel */}
              {nbStylePresets.length > 0 && (
                <div className="border border-border/50 rounded-lg overflow-hidden">
                  <button
                    onClick={() => {
                      setShowStyleTest(v => !v);
                      if (showStyleTest) { setStyleTestResults([]); setStyleTestSelected(new Set()); }
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-muted/20 transition-colors text-left"
                    data-testid="button-toggle-style-test"
                  >
                    <div className="flex items-center gap-2">
                      <Palette className="w-3.5 h-3.5 text-primary" />
                      <span className="text-xs font-medium">Сравнить стили</span>
                      <span className="text-[10px] text-muted-foreground hidden sm:inline">— 1 кадр по нескольким стилям</span>
                    </div>
                    <ChevronDown className={`w-3.5 h-3.5 text-muted-foreground transition-transform ${showStyleTest ? "rotate-180" : ""}`} />
                  </button>

                  {showStyleTest && (
                    <div className="p-3 border-t border-border/50 space-y-3">
                      {styleTestResults.length === 0 ? (
                        <>
                          <p className="text-xs text-muted-foreground">Выбери до 5 стилей для сравнения:</p>
                          <div className="grid grid-cols-2 gap-1.5 max-h-72 overflow-y-auto pr-0.5">
                            {nbStylePresets.map(preset => {
                              const isSelected = styleTestSelected.has(preset.id);
                              return (
                                <button
                                  key={preset.id}
                                  onClick={() => {
                                    setStyleTestSelected(prev => {
                                      const next = new Set(prev);
                                      if (next.has(preset.id)) next.delete(preset.id);
                                      else if (next.size < 5) next.add(preset.id);
                                      return next;
                                    });
                                  }}
                                  className={`flex items-center gap-2 p-2 rounded border text-left transition-all ${isSelected ? "border-primary bg-primary/10" : "border-border hover:border-primary/40"}`}
                                  data-testid={`button-style-test-select-${preset.id}`}
                                >
                                  {preset.imageUrl && (
                                    <img src={preset.imageUrl} alt="" className="h-10 w-7 object-cover rounded shrink-0" />
                                  )}
                                  <div className="flex-1 min-w-0">
                                    <p className="text-[11px] font-medium leading-tight line-clamp-2">{preset.name}</p>
                                    {preset.atmosphere && <p className="text-[10px] text-muted-foreground mt-0.5">{preset.atmosphere}</p>}
                                  </div>
                                  <div className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition-colors ${isSelected ? "bg-primary border-primary" : "border-muted-foreground/40"}`}>
                                    {isSelected && <Check className="w-2.5 h-2.5 text-primary-foreground" />}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                          <Button
                            size="sm"
                            className="w-full"
                            disabled={styleTestSelected.size === 0 || styleTestRunning}
                            onClick={runStyleTest}
                            data-testid="button-run-style-test"
                          >
                            {styleTestRunning ? (
                              <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />Генерирую... (~{styleTestSelected.size * 15}с)</>
                            ) : (
                              <><Palette className="w-3.5 h-3.5 mr-2" />Запустить тест {styleTestSelected.size > 0 ? `(${styleTestSelected.size})` : ""}</>
                            )}
                          </Button>
                        </>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <p className="text-xs font-medium text-muted-foreground">Результаты — выбери понравившийся:</p>
                            <button
                              onClick={() => { setStyleTestResults([]); setStyleTestSelected(new Set()); }}
                              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                            >
                              ← Заново
                            </button>
                          </div>
                          <div className="grid grid-cols-2 gap-3">
                            {styleTestResults.map(r => (
                              <div key={r.styleId} className="space-y-1.5">
                                <p className="text-[11px] font-medium truncate">{r.styleName}</p>
                                {r.generatedUrl ? (
                                  <>
                                    <img
                                      src={r.generatedUrl}
                                      alt={r.styleName}
                                      className="w-full aspect-[9/16] object-cover rounded-md border border-border/50"
                                    />
                                    <Button
                                      size="sm"
                                      variant={selectedNbStyleId === r.styleId ? "default" : "outline"}
                                      className="w-full h-7 text-xs"
                                      onClick={() => {
                                        setSelectedNbStyleId(r.styleId);
                                        saveGeneratorSettings({ selectedNbStyleId: r.styleId });
                                        toast({ title: `✓ Выбран стиль: ${r.styleName}`, duration: 2000 });
                                      }}
                                      data-testid={`button-select-test-style-${r.styleId}`}
                                    >
                                      {selectedNbStyleId === r.styleId
                                        ? <><CheckCircle2 className="w-3 h-3 mr-1" />Выбран</>
                                        : "Выбрать этот стиль"}
                                    </Button>
                                  </>
                                ) : (
                                  <div className="w-full aspect-[9/16] bg-muted/20 rounded-md border border-border/50 flex items-center justify-center p-2">
                                    <p className="text-[10px] text-muted-foreground text-center">{r.error || "Ошибка генерации"}</p>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {imageGenerator === "midjourney" && (
            <div className="flex flex-col gap-3">
              <p className="text-xs text-muted-foreground">Более высокое качество, фотореализм. Медленнее.</p>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs text-muted-foreground">Скорость</label>
                <Select value={mjSpeed} onValueChange={handleSpeedChange}>
                  <SelectTrigger className="h-9 text-sm" data-testid="select-mj-speed">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="relaxed">Relaxed ($0.014/кадр)</SelectItem>
                    <SelectItem value="fast">Fast ($0.036/кадр)</SelectItem>
                    <SelectItem value="turbo">Turbo ($0.072/кадр)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs text-muted-foreground">Стиль (--sref)</label>
                  <Link href="/styles">
                    <button className="text-xs text-primary hover:underline">Управление стилями →</button>
                  </Link>
                </div>

                <div className="flex gap-2">
                  <Select value={selectedSrefCode || "__none__"} onValueChange={handleSrefChange}>
                    <SelectTrigger className="flex-1 h-9 text-sm" data-testid="select-sref">
                      <SelectValue placeholder="Без стиля" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Без стиля</SelectItem>
                      {srefPresets.map(p => (
                        <SelectItem key={p.id} value={p.code}>
                          {p.code}{p.description ? ` — ${p.description.slice(0, 30)}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleAutoSelect}
                    disabled={autoSelectLoading || srefPresets.length === 0}
                    data-testid="button-sref-auto-select"
                    className="shrink-0"
                  >
                    {autoSelectLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                  </Button>
                </div>

                {autoSelectedPreset && (
                  <p className="text-xs text-green-400">
                    Клод выбрал: {autoSelectedPreset.code}
                    {autoSelectedPreset.description ? ` — ${autoSelectedPreset.description}` : ""}
                  </p>
                )}

                {selectedPresetInfo && (
                  <div className="flex items-start gap-2">
                    {selectedPresetInfo.previewUrl && (
                      <img
                        src={selectedPresetInfo.previewUrl}
                        alt="preview"
                        className="h-12 w-7 object-cover rounded shrink-0"
                      />
                    )}
                    <p className="text-xs text-muted-foreground line-clamp-2">{selectedPresetInfo.description}</p>
                  </div>
                )}

                {srefPresets.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    Нет стилей. <Link href="/styles"><span className="text-primary cursor-pointer hover:underline">Добавьте пресеты</span></Link> на странице Стили.
                  </p>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Button
        onClick={onGenerateImages}
        disabled={isPending}
        className="w-full"
        data-testid="button-generate-images"
      >
        {isPending ? (
          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
        ) : (
          <ImageIcon className="h-4 w-4 mr-2" />
        )}
        Сгенерировать {imageGenerator === "midjourney" ? "через Midjourney" : "изображения"} ({scenesCount} кадров)
      </Button>

      <div className="text-sm text-muted-foreground flex flex-col gap-1">
        <span>{scenesCount} изображений (9:16 вертикальный формат)</span>
        {imageGenerator === "midjourney" ? (
          <>
            <span>Midjourney v7 · {mjSpeed}</span>
            <span>~{Math.round(scenesCount * (mjSpeed === "relaxed" ? 3 : mjSpeed === "fast" ? 1.5 : 0.75))} мин генерации</span>
          </>
        ) : (
          <>
            <span>Единый визуальный стиль</span>
            <span>~3-5 минут генерации</span>
          </>
        )}
      </div>
    </div>
  );
}

function GeneratingSection({
  title,
  icon,
  progress,
  currentStep,
  generated,
  total,
  estimatedTime,
  onCancel,
  isCancelling,
}: {
  title: string;
  icon: React.ReactNode;
  progress: number;
  currentStep: string;
  generated: number;
  total: number;
  estimatedTime?: number;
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
          {estimatedTime && estimatedTime > 0 && progress < 95 && (
            <div className="shrink-0 text-right">
              <p className="text-xs text-muted-foreground">~{estimatedTime} мин</p>
            </div>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between text-sm mb-2">
            {total > 0 && (
              <span className="text-muted-foreground">
                {generated}/{total}
              </span>
            )}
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
  projectId,
  onGenerateVideos,
  onRegenerateImages,
  onResetImages,
  isPending,
}: {
  images: string[];
  scenesCount: number;
  projectId: number;
  onGenerateVideos: () => void;
  onRegenerateImages: () => void;
  onResetImages: () => void;
  isPending: boolean;
}) {
  const { toast } = useToast();
  const [visionLoading, setVisionLoading] = useState(false);
  const [visionDone, setVisionDone] = useState(false);

  const validImages = images.filter((u) => u && !u.startsWith("error:"));
  const failedCount = images.length - validImages.length;

  const runVisionPrompts = async () => {
    setVisionLoading(true);
    try {
      const res = await apiRequest("POST", "/api/generate-animation-prompts-from-images", { projectId });
      const data = await res.json();
      setVisionDone(true);
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      toast({
        title: "Claude Vision завершил анализ",
        description: `Промты анимации обновлены для ${data.frameCount} кадров на основе реальных изображений`,
      });
    } catch (err: any) {
      toast({ title: "Ошибка Vision", description: err.message, variant: "destructive" });
    } finally {
      setVisionLoading(false);
    }
  };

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

      <ImagesGalleryCollapsible images={images} projectId={projectId} videos={[]} />

      <Card className="border-blue-500/30 bg-blue-500/5">
        <CardContent className="p-4 flex flex-col gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-500/20 mt-0.5">
              <Eye className="h-4 w-4 text-blue-400" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-semibold text-blue-300">Анализ фото через Claude Vision</p>
              <p className="text-xs text-muted-foreground mt-1">
                Claude посмотрит на каждое готовое изображение и напишет точный промт для Grok Imagine — учитывая реальный контент: фонари, руки рядом с объектами, открытые рты. Это снижает вероятность артефактов анимации.
              </p>
              {visionDone && (
                <p className="text-xs text-green-400 mt-1 flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3" /> Промты обновлены — теперь можно генерировать видео
                </p>
              )}
            </div>
          </div>
          <Button
            onClick={runVisionPrompts}
            disabled={visionLoading || isPending}
            variant="outline"
            className="w-full border-blue-500/40 text-blue-300 hover:bg-blue-500/10"
            data-testid="button-vision-prompts"
          >
            {visionLoading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Claude анализирует фото... ({validImages.length} кадров)
              </>
            ) : visionDone ? (
              <>
                <RefreshCw className="h-4 w-4 mr-2" />
                Обновить промты по фото
              </>
            ) : (
              <>
                <Eye className="h-4 w-4 mr-2" />
                Улучшить промты по фото (Claude Vision)
              </>
            )}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4 flex flex-col gap-2">
          <p className="text-sm font-medium">Генерация видео</p>
          <div className="text-sm text-muted-foreground flex flex-col gap-1">
            <span>Модель: Grok Imagine (720p)</span>
            <span>Длительность: 6 сек на кадр</span>
            <span>Количество кадров: {validImages.length}</span>
            <span>Стоимость: ~$0.02 × {validImages.length} = ~${(0.02 * validImages.length).toFixed(2)}</span>
          </div>
        </CardContent>
      </Card>

      <Button
        onClick={onRegenerateImages}
        disabled={isPending}
        variant="outline"
        className="w-full"
        data-testid="button-regenerate-all-images"
      >
        {isPending ? (
          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
        ) : (
          <ImageIcon className="h-4 w-4 mr-2" />
        )}
        Перегенерировать все изображения
      </Button>

      <Button
        onClick={onResetImages}
        disabled={isPending}
        variant="ghost"
        className="w-full text-muted-foreground hover:text-destructive"
        data-testid="button-reset-images"
      >
        {isPending ? (
          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
        ) : (
          <Trash2 className="h-4 w-4 mr-2" />
        )}
        Сбросить изображения (загрузить вручную)
      </Button>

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
        Сгенерировать видео (Grok Imagine)
      </Button>
    </div>
  );
}

function AssemblySection({
  project,
  projectId,
}: {
  project: Project;
  projectId: number;
}) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [assembling, setAssembling] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [assemblyPlan, setAssemblyPlan] = useState<AssemblyFramePlan[] | null>(null);
  const [resettingToImages, setResettingToImages] = useState(false);
  const timings = project.timings as any;
  const validImages = (project.images || []).filter((u: string) => u && !u.startsWith("error:"));
  const validVideos = (project.videos || []).filter((u: string) => u && !u.startsWith("error:"));
  const hasAudio = !!project.audio;

  const handleResetToImages = async () => {
    if (!confirm("Сбросить все изображения и видео? Тайминги сохранятся, можно будет сгенерировать новый дизайн.")) return;
    setResettingToImages(true);
    try {
      await apiRequest("POST", "/api/reset-to-images", { projectId });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      queryClient.invalidateQueries({ queryKey: ["/api/production-status", projectId] });
      toast({ title: "Сброс выполнен", description: "Теперь можно сгенерировать новый дизайн" });
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    } finally {
      setResettingToImages(false);
    }
  };

  const handleAnalyze = async () => {
    setAnalyzing(true);
    try {
      const res = await fetch("/api/analyze-assembly", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      setAssemblyPlan(data.frames);
      toast({ title: "Анализ готов!", description: `Claude проанализировал ${data.frames.length} кадров` });
    } catch (err: any) {
      toast({ title: "Ошибка анализа", description: err.message, variant: "destructive" });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleAssemble = async (file?: File, withPlan = false) => {
    setAssembling(true);
    try {
      const formData = new FormData();
      formData.append("projectId", String(projectId));
      if (file) formData.append("audio", file);
      if (withPlan && assemblyPlan) {
        formData.append("assemblyPlan", JSON.stringify(
          assemblyPlan.map(f => ({ frameIndex: f.frameIndex, startOffset: f.startOffset }))
        ));
      }

      const res = await fetch("/api/assemble-video", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);

      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      queryClient.invalidateQueries({ queryKey: ["/api/production-status", projectId] });
      toast({ title: withPlan ? "Адаптивная склейка запущена!" : "Склейка запущена!" });
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    } finally {
      setAssembling(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleAssemble(file);
  };

  return (
    <div className="flex flex-col gap-4">
      <ImagesGalleryCollapsible images={project.images || []} projectId={projectId} timings={project.timings} scenario={project.scenario} mjVariants={(project.mjVariants as Record<string, string[]>) || undefined} videos={(project.videos as string[]) || []} />
      <VideosGalleryCollapsible videos={project.videos || []} projectId={projectId!} timings={project.timings} scenario={project.scenario} images={project.images as string[] || []} />

      <div className="flex justify-end">
        <button
          onClick={handleResetToImages}
          disabled={resettingToImages || assembling}
          className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md border border-border hover:bg-muted text-muted-foreground disabled:opacity-50 transition-colors"
          data-testid="button-reset-to-images-assembly"
          title="Сбросить дизайн и сгенерировать изображения заново"
        >
          {resettingToImages ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Image className="h-3.5 w-3.5" />}
          Новый дизайн
        </button>
      </div>

      <Card>
        <CardContent className="p-6 flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/20">
              <Film className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h2 className="text-lg font-bold" data-testid="text-assembly-step">
                Финальная склейка
              </h2>
              <p className="text-xs text-muted-foreground">FFmpeg обрежет видео под тайминги, добавит переходы и наложит аудио</p>
            </div>
          </div>

          <div className="flex flex-col gap-2 text-sm">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-green-500 shrink-0" />
              <span>Тайминги: {timings?.frameCount || "—"} кадров по ~{timings?.avgFrameDuration || "—"} сек</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-green-500 shrink-0" />
              <span>Изображения: {validImages.length} · Видео: {validVideos.length} готовы</span>
            </div>
            <div className="flex items-center gap-2">
              {hasAudio ? (
                <CheckCircle2 className="h-4 w-4 text-green-500 shrink-0" />
              ) : (
                <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
              )}
              <span>Аудио: {hasAudio ? "загружено" : "нужно загрузить"}</span>
            </div>
          </div>

          {/* AI Assembly Analysis */}
          <div className="border border-dashed border-primary/30 rounded-lg p-4 flex flex-col gap-3 bg-primary/5">
            <div className="flex items-center gap-2">
              <Brain className="h-4 w-4 text-primary" />
              <span className="text-sm font-medium">Адаптивный AI-монтаж</span>
              <Badge variant="outline" className="text-xs">Claude Haiku</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Claude проанализирует каждый кадр и порекомендует точку входа в видео — какую часть 4-секундного клипа использовать для каждого сегмента.
            </p>
            <Button
              variant="outline"
              onClick={handleAnalyze}
              disabled={analyzing || assembling}
              className="w-full"
              data-testid="button-analyze-assembly"
            >
              {analyzing ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Brain className="h-4 w-4 mr-2" />
              )}
              {analyzing ? "Анализирую кадры..." : assemblyPlan ? "Перeanализировать" : "Анализировать монтаж"}
            </Button>
          </div>

          {/* Assembly Plan Results */}
          {assemblyPlan && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-primary" />
                <span className="text-sm font-semibold">План монтажа — {assemblyPlan.length} кадров</span>
              </div>
              <div className="flex gap-3 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <span className="inline-block w-2 h-2 rounded-full bg-blue-500"></span>
                  slow-motion: {assemblyPlan.filter(f => f.mode === "slow-motion").length}
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block w-2 h-2 rounded-full bg-green-500"></span>
                  trim: {assemblyPlan.filter(f => f.mode === "trim").length}
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block w-2 h-2 rounded-full bg-orange-500"></span>
                  со смещением: {assemblyPlan.filter(f => f.startOffset > 0).length}
                </span>
              </div>
              <div className="max-h-64 overflow-y-auto rounded-lg border border-border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted/80 backdrop-blur">
                    <tr>
                      <th className="text-left p-2 font-medium text-muted-foreground">#</th>
                      <th className="text-left p-2 font-medium text-muted-foreground">Длит.</th>
                      <th className="text-left p-2 font-medium text-muted-foreground">Режим</th>
                      <th className="text-left p-2 font-medium text-muted-foreground">Смещ.</th>
                      <th className="text-left p-2 font-medium text-muted-foreground">Пояснение</th>
                    </tr>
                  </thead>
                  <tbody>
                    {assemblyPlan.map((f, i) => (
                      <tr key={f.frameIndex} className={i % 2 === 0 ? "bg-background" : "bg-muted/20"}>
                        <td className="p-2 font-mono text-primary">{f.frameNumber}</td>
                        <td className="p-2 font-mono">{f.segmentDuration}s</td>
                        <td className="p-2">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                            f.mode === "slow-motion"
                              ? "bg-blue-500/20 text-blue-400"
                              : "bg-green-500/20 text-green-400"
                          }`}>
                            {f.mode === "slow-motion" ? "замедл." : "обрезка"}
                          </span>
                        </td>
                        <td className="p-2 font-mono">
                          {f.startOffset > 0 ? (
                            <span className="text-orange-400">+{f.startOffset}s</span>
                          ) : (
                            <span className="text-muted-foreground">0s</span>
                          )}
                        </td>
                        <td className="p-2 text-muted-foreground max-w-[180px] truncate" title={f.note}>{f.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {hasAudio && (
                <Button
                  onClick={() => handleAssemble(undefined, true)}
                  disabled={assembling}
                  className="w-full"
                  data-testid="button-assemble-with-plan"
                >
                  {assembling ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <ChevronRight className="h-4 w-4 mr-2" />
                  )}
                  Собрать с планом Claude
                </Button>
              )}
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a"
            className="hidden"
            onChange={handleFileSelect}
            data-testid="input-assembly-audio"
          />

          <div className="flex flex-col gap-2">
            {hasAudio && (
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-green-500 shrink-0" />
                Используется аудио из шага Тайминги
              </p>
            )}

            <Button
              onClick={() => handleAssemble()}
              disabled={assembling}
              variant={assemblyPlan ? "outline" : "default"}
              className="w-full"
              data-testid="button-assemble-existing-audio"
            >
              {assembling ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Film className="h-4 w-4 mr-2" />
              )}
              {assemblyPlan ? "Собрать без плана (обычный режим)" : "Собрать видео"}
            </Button>

            <Button
              onClick={() => fileInputRef.current?.click()}
              disabled={assembling}
              variant="outline"
              className="w-full text-muted-foreground"
              data-testid="button-upload-assembly-audio"
            >
              {assembling ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Upload className="h-4 w-4 mr-2" />
              )}
              {hasAudio ? "Загрузить другой MP3 (опционально)" : "Загрузить MP3"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function SfxSection({ project, projectId }: { project: Project; projectId: number }) {
  const { toast } = useToast();
  const [sfxRunning, setSfxRunning] = useState(false);
  const [sfxVolume, setSfxVolume] = useState(12);
  const [sfxStartedAt, setSfxStartedAt] = useState(0);
  const sfxData = project.sfxData as any;
  const hasSfx = !!project.sfxVideo;

  const { data: sfxStatus } = useQuery<any>({
    queryKey: ["/api/production-status", projectId, "sfx"],
    queryFn: async () => {
      const res = await fetch(`/api/production-status/${projectId}`);
      if (!res.ok) return null;
      return res.json();
    },
    enabled: sfxRunning,
    refetchInterval: sfxRunning ? 2000 : false,
    refetchIntervalInBackground: true,
  });

  useEffect(() => {
    if (sfxRunning && sfxStatus) {
      const elapsed = Date.now() - sfxStartedAt;
      if (elapsed < 3000) return;

      if (sfxStatus.progress >= 100 || sfxStatus.error) {
        setSfxRunning(false);
        queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
        if (sfxStatus.error) {
          toast({ title: "Ошибка SFX", description: sfxStatus.error, variant: "destructive" });
        } else {
          toast({ title: "SFX готов!", description: sfxStatus.currentStep || sfxStatus.current_step });
        }
      }
    }
  }, [sfxStatus, sfxRunning, sfxStartedAt]);

  const handleGenerateSfx = async () => {
    setSfxStartedAt(Date.now());
    setSfxRunning(true);
    try {
      const res = await apiRequest("POST", `/api/projects/${projectId}/generate-sfx`, { volume: sfxVolume / 100 });
      const data = await res.json();
      if (!data.success) {
        setSfxRunning(false);
        throw new Error(data.message);
      }
    } catch (err: any) {
      setSfxRunning(false);
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    }
  };

  if (!project.finalVideo) return null;

  const sfxProgress = sfxStatus?.progress || 0;
  const sfxStep = sfxStatus?.currentStep || sfxStatus?.current_step || "";

  return (
    <Card className="border-primary/30">
      <CardContent className="p-6 flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-orange-500/20">
            <Volume2 className="h-5 w-5 text-orange-500" />
          </div>
          <div>
            <h2 className="text-lg font-bold" data-testid="text-sfx-step">
              Звуковые эффекты (SFX)
            </h2>
            <p className="text-sm text-muted-foreground">
              AI подберёт атмосферные звуки для каждого кадра
            </p>
          </div>
        </div>

        {sfxRunning && (
          <div className="flex flex-col gap-2 rounded-lg border border-orange-500/30 bg-orange-500/5 p-4">
            <div className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-orange-500" />
              <span className="text-sm font-medium">{sfxStep || "Запуск генерации SFX..."}</span>
            </div>
            <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
              <div
                className="bg-orange-500 h-2 rounded-full transition-all duration-500"
                style={{ width: `${sfxProgress}%` }}
              />
            </div>
            <span className="text-xs text-muted-foreground text-right">{sfxProgress}%</span>
          </div>
        )}

        {!sfxRunning && (
          <div className="border border-dashed border-orange-500/30 rounded-lg p-4 flex flex-col gap-3 bg-orange-500/5">
            <p className="text-xs text-muted-foreground">
              Claude анализирует каждый кадр и подбирает звуковой эффект (кипящее масло, шум толпы, ветер и т.д.). ElevenLabs генерирует уникальные звуки. FFmpeg микширует их поверх видео на выбранной громкости.
            </p>
            <div className="flex items-center gap-3">
              <span className="text-xs text-muted-foreground whitespace-nowrap">Громкость SFX:</span>
              <input
                type="range"
                min={5}
                max={30}
                value={sfxVolume}
                onChange={(e) => setSfxVolume(parseInt(e.target.value))}
                className="flex-1 h-2 accent-orange-500"
                data-testid="input-sfx-volume"
              />
              <span className="text-xs font-mono text-orange-400 w-8">{sfxVolume}%</span>
            </div>
          </div>
        )}

        {!sfxRunning && (
          <Button
            onClick={handleGenerateSfx}
            variant={hasSfx ? "outline" : "default"}
            className="w-full"
            data-testid="button-generate-sfx"
          >
            <Volume2 className="h-4 w-4 mr-2" />
            {hasSfx ? "Перегенерировать SFX" : "Добавить звуковые эффекты"}
          </Button>
        )}

        {hasSfx && !sfxRunning && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-sm text-green-400">
              <CheckCircle2 className="h-4 w-4" />
              <span>SFX готов! {sfxData?.totalEffects || "?"} эффектов добавлено</span>
            </div>
            <a
              href={`/api/projects/${projectId}/download-sfx`}
              data-testid="button-download-sfx"
            >
              <Button variant="outline" className="w-full">
                <Download className="h-4 w-4 mr-2" />
                Скачать видео с SFX
              </Button>
            </a>
            {sfxData?.descriptions && (
              <details className="text-xs">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                  Список эффектов ({sfxData.descriptions.length})
                </summary>
                <div className="mt-2 max-h-48 overflow-y-auto rounded border border-border p-2 space-y-1">
                  {sfxData.descriptions.map((d: any, i: number) => (
                    <div key={i} className="flex gap-2">
                      <span className="text-primary font-mono">#{d.frameNumber}</span>
                      <span className="text-muted-foreground">{d.sfx_prompt}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CompletedSection({
  project,
  scenesCount,
  onDownloadJSON,
  projectId,
}: {
  project: Project;
  scenesCount: number;
  onDownloadJSON: () => void;
  projectId: number;
}) {
  const { toast } = useToast();
  const [selectedStyle, setSelectedStyle] = useState("classic");
  const [addingSubtitles, setAddingSubtitles] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resettingToImages, setResettingToImages] = useState(false);

  const handleResetToImages = async () => {
    if (!confirm("Сбросить все изображения и видео? Тайминги сохранятся, можно будет сгенерировать новый дизайн.")) return;
    setResettingToImages(true);
    try {
      await apiRequest("POST", "/api/reset-to-images", { projectId });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      queryClient.invalidateQueries({ queryKey: ["/api/production-status", projectId] });
      toast({ title: "Сброс выполнен", description: "Теперь можно сгенерировать новый дизайн" });
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    } finally {
      setResettingToImages(false);
    }
  };

  const handleReassemble = async () => {
    setResetting(true);
    try {
      const resetRes = await apiRequest("POST", "/api/reset-to-assembly", { projectId });
      const resetData = await resetRes.json();
      // Use server's confirmation that audio file exists on disk (not just DB path)
      if (resetData.audioAvailable) {
        const formData = new FormData();
        formData.append("projectId", String(projectId));
        const res = await fetch("/api/assemble-video", { method: "POST", body: formData });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message);
        toast({ title: "Пересборка запущена!", description: "Используем ранее загруженный MP3" });
      } else {
        toast({ title: "Загрузи MP3 заново", description: "Аудиофайл не сохранился после перезапуска — загрузи его снова" });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      queryClient.invalidateQueries({ queryKey: ["/api/production-status", projectId] });
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    } finally {
      setResetting(false);
    }
  };

  const { data: subtitleStyles } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["/api/subtitle-styles"],
  });

  const validImages = (project.images || []).filter(
    (u: string) => u && !u.startsWith("error:")
  );
  const validVideos = (project.videos || []).filter(
    (u: string) => u && !u.startsWith("error:")
  );

  const handleAddSubtitles = async () => {
    setAddingSubtitles(true);
    try {
      const formData = new FormData();
      formData.append("projectId", String(projectId));
      formData.append("style", selectedStyle);

      const res = await fetch("/api/add-subtitles", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);

      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      queryClient.invalidateQueries({ queryKey: ["/api/production-status", projectId] });
      toast({ title: "Добавление субтитров запущено!" });
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    } finally {
      setAddingSubtitles(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="border-green-500/30 bg-green-500/5">
        <CardContent className="p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-500/20">
              <CheckCircle2 className="h-5 w-5 text-green-500" />
            </div>
            <div className="flex-1">
              <h2 className="text-lg font-bold" data-testid="text-completed">
                Ролик собран!
              </h2>
              <p className="text-sm text-muted-foreground">
                {validImages.length} изображений, {validVideos.length} видео
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleReassemble}
                disabled={resetting || resettingToImages}
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md border border-border hover:bg-muted text-muted-foreground disabled:opacity-50 transition-colors"
                data-testid="button-reassemble"
                title="Пересобрать видео с текущими файлами"
              >
                {resetting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                Пересобрать
              </button>
              <button
                onClick={handleResetToImages}
                disabled={resetting || resettingToImages}
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md border border-border hover:bg-muted text-muted-foreground disabled:opacity-50 transition-colors"
                data-testid="button-reset-to-images"
                title="Сбросить дизайн и сгенерировать изображения заново"
              >
                {resettingToImages ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Image className="h-3.5 w-3.5" />}
                Новый дизайн
              </button>
            </div>
          </div>
        </CardContent>
      </Card>

      {project.finalVideo && (
        <Card className="border-primary/30">
          <CardContent className="p-6 flex flex-col gap-3 items-center">
            <Film className="h-8 w-8 text-primary" />
            <h3 className="font-bold">Финальный ролик (без субтитров)</h3>
            <a href={`/api/download/${project.id}/final`} data-testid="button-download-final">
              <Button variant="outline">
                <Download className="h-4 w-4 mr-2" />
                Скачать final_video.mp4
              </Button>
            </a>
          </CardContent>
        </Card>
      )}

      <SfxSection project={project} projectId={projectId} />

      <Card>
        <CardContent className="p-6 flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/20">
              <Type className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h2 className="text-lg font-bold" data-testid="text-subtitles-step">
                Добавить субтитры
              </h2>
              <p className="text-sm text-muted-foreground">
                Выберите стиль субтитров для финального ролика
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(subtitleStyles || [
              { id: "classic", name: "Классический белый" },
              { id: "bold_yellow", name: "Жёлтый жирный" },
              { id: "box_black", name: "С чёрной подложкой" },
              { id: "box_red", name: "Красная подложка" },
              { id: "neon_cyan", name: "Неон голубой" },
              { id: "minimal_gray", name: "Минимализм серый" },
              { id: "gradient_purple", name: "Фиолетовый акцент" },
              { id: "outline_thick", name: "Толстая обводка" },
              { id: "box_gradient", name: "Градиентная подложка" },
              { id: "fire_orange", name: "Огненный оранжевый" },
            ]).map((style) => (
              <button
                key={style.id}
                onClick={() => setSelectedStyle(style.id)}
                className={`p-3 rounded-lg text-sm text-left transition-all border ${
                  selectedStyle === style.id
                    ? "border-primary bg-primary/10 font-medium"
                    : "border-muted bg-muted/30 hover:bg-muted/50"
                }`}
                data-testid={`button-style-${style.id}`}
              >
                {style.name}
              </button>
            ))}
          </div>

          <Button
            onClick={handleAddSubtitles}
            disabled={addingSubtitles}
            className="w-full"
            data-testid="button-add-subtitles"
          >
            {addingSubtitles ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Type className="h-4 w-4 mr-2" />
            )}
            Добавить субтитры ({(subtitleStyles || []).find(s => s.id === selectedStyle)?.name || selectedStyle})
          </Button>
        </CardContent>
      </Card>

      <ImagesGalleryCollapsible images={project.images || []} projectId={projectId} timings={project.timings} scenario={project.scenario} mjVariants={(project.mjVariants as Record<string, string[]>) || undefined} videos={(project.videos as string[]) || []} />
      <VideosGalleryCollapsible videos={project.videos || []} projectId={projectId!} timings={project.timings} scenario={project.scenario} images={project.images as string[] || []} />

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

function SubtitlesReadySection({ project, projectId, onDownloadJSON }: { project: Project; projectId: number; onDownloadJSON: () => void }) {
  const { toast } = useToast();
  const [resetting, setResetting] = useState(false);
  const validImages = (project.images || []).filter((u: string) => u && !u.startsWith("error:"));
  const validVideos = (project.videos || []).filter((u: string) => u && !u.startsWith("error:"));

  const handleReassemble = async () => {
    setResetting(true);
    try {
      const resetRes = await apiRequest("POST", "/api/reset-to-assembly", { projectId });
      const resetData = await resetRes.json();
      if (resetData.audioAvailable) {
        const formData = new FormData();
        formData.append("projectId", String(projectId));
        const res = await fetch("/api/assemble-video", { method: "POST", body: formData });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message);
        toast({ title: "Пересборка запущена!", description: "Используем ранее загруженный MP3" });
      } else {
        toast({ title: "Загрузи MP3 заново", description: "Аудиофайл не сохранился после перезапуска — загрузи его снова" });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      queryClient.invalidateQueries({ queryKey: ["/api/production-status", projectId] });
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="border-green-500/30 bg-green-500/5">
        <CardContent className="p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-500/20">
              <CheckCircle2 className="h-5 w-5 text-green-500" />
            </div>
            <div className="flex-1">
              <h2 className="text-lg font-bold" data-testid="text-subtitles-done">
                Всё готово!
              </h2>
              <p className="text-sm text-muted-foreground">
                Финальный ролик с субтитрами готов к скачиванию
              </p>
            </div>
            <button
              onClick={handleReassemble}
              disabled={resetting}
              className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md border border-border hover:bg-muted text-muted-foreground disabled:opacity-50 transition-colors"
              data-testid="button-reassemble-from-subtitles"
              title="Пересобрать видео с текущими файлами"
            >
              {resetting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Пересобрать
            </button>
          </div>
        </CardContent>
      </Card>

      {(project as any).subtitledVideo && (
        <Card className="border-primary/30">
          <CardContent className="p-6 flex flex-col gap-3 items-center">
            <Type className="h-8 w-8 text-primary" />
            <h3 className="font-bold">Ролик с субтитрами</h3>
            <a href={`/api/download/${project.id}/subtitled`} data-testid="button-download-subtitled">
              <Button>
                <Download className="h-4 w-4 mr-2" />
                Скачать subtitled_video.mp4
              </Button>
            </a>
          </CardContent>
        </Card>
      )}

      {project.finalVideo && (
        <Card>
          <CardContent className="p-4 flex flex-col gap-2 items-center">
            <h3 className="text-sm font-medium">Версия без субтитров</h3>
            <a href={`/api/download/${project.id}/final`} data-testid="button-download-final-nosub">
              <Button variant="outline" size="sm">
                <Download className="h-4 w-4 mr-2" />
                Скачать final_video.mp4
              </Button>
            </a>
          </CardContent>
        </Card>
      )}

      <ImagesGalleryCollapsible images={project.images || []} projectId={projectId} timings={project.timings} scenario={project.scenario} mjVariants={(project.mjVariants as Record<string, string[]>) || undefined} videos={(project.videos as string[]) || []} />
      <VideosGalleryCollapsible videos={project.videos || []} projectId={projectId!} timings={project.timings} scenario={project.scenario} images={project.images as string[] || []} />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <DownloadCard icon={Image} title="Изображения" subtitle={`${validImages.length} файлов`} buttonText="Скачать ссылки" testId="download-images" onClick={() => {
          if (validImages.length > 0) { const text = validImages.join("\n"); const blob = new Blob([text], { type: "text/plain" }); const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = `images_${project.id}.txt`; link.click(); URL.revokeObjectURL(link.href); }
        }} />
        <DownloadCard icon={Video} title="Видео" subtitle={`${validVideos.length} файлов`} buttonText="Скачать ссылки" testId="download-videos" onClick={() => {
          if (validVideos.length > 0) { const text = validVideos.join("\n"); const blob = new Blob([text], { type: "text/plain" }); const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = `videos_${project.id}.txt`; link.click(); URL.revokeObjectURL(link.href); }
        }} />
        <DownloadCard icon={FileText} title="Сценарий" subtitle="JSON файл" buttonText="Скачать JSON" testId="download-json" onClick={onDownloadJSON} />
      </div>
    </div>
  );
}

function ManualUploadSection({
  projectId,
  project,
  onAllFilled,
  collapsed = false,
}: {
  projectId: number;
  project: Project;
  onAllFilled?: () => void;
  collapsed?: boolean;
}) {
  const { toast } = useToast();
  const scenario = project.scenario as Scenario | null;
  const timings = project.timings as any;
  const scenes = scenario?.scenes || [];
  const timingFrames = timings?.frames || [];
  const hasTimingPrompts = timings?.promptsGenerated && timingFrames.length > 0 && timingFrames[0]?.image_prompt;
  // Always use the maximum of timing frames and scenario scenes so split frames aren't lost
  const totalScenes = timingFrames.length > 0
    ? Math.max(timingFrames.length, scenes.length)
    : scenes.length;
  const images: string[] = (project.images as string[]) || [];
  const [uploadingFrames, setUploadingFrames] = useState<Set<number>>(new Set());
  const [localImages, setLocalImages] = useState<Map<number, string>>(new Map());
  const [open, setOpen] = useState(!collapsed);

  const getPrompt = (i: number) => {
    // Priority: 1) timing frame image_prompt (after prompts generated)
    // 2) scenario scene image_prompt, 3) empty string
    if (hasTimingPrompts && timingFrames[i]?.image_prompt) return timingFrames[i].image_prompt;
    if (scenes[i]?.image_prompt) return scenes[i].image_prompt;
    return "";
  };

  const getSceneTitle = (i: number) => {
    const scene = scenes[i];
    if (!scene) {
      const frameText = timingFrames[i]?.text || timingFrames[i]?.sentences?.[0] || "";
      return frameText ? frameText.slice(0, 50) : `Кадр ${i + 1}`;
    }
    return scene.scene_title || scene.title || `Кадр ${i + 1}`;
  };

  const getImageUrl = (i: number) => {
    if (localImages.has(i)) return localImages.get(i)!;
    const url = images[i];
    return url && !url.startsWith("error:") ? url : "";
  };

  const filledCount = Array.from({ length: totalScenes }, (_, i) => getImageUrl(i)).filter(Boolean).length;

  const handleUpload = async (frameIndex: number, file: File) => {
    setUploadingFrames(prev => new Set(prev).add(frameIndex));
    try {
      const formData = new FormData();
      formData.append("frameIndex", String(frameIndex));
      formData.append("image", file);
      const res = await fetch(`/api/projects/${projectId}/upload-frame-image`, { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Ошибка загрузки");
      setLocalImages(prev => new Map(prev).set(frameIndex, data.imageUrl));
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      toast({ title: `Кадр ${frameIndex + 1} загружен` });
      if (data.allFilled) onAllFilled?.();
    } catch (err: any) {
      toast({ title: "Ошибка загрузки", description: err.message, variant: "destructive" });
    } finally {
      setUploadingFrames(prev => { const n = new Set(prev); n.delete(frameIndex); return n; });
    }
  };

  const copyPrompt = (prompt: string) => {
    navigator.clipboard.writeText(prompt);
    toast({ title: "Промпт скопирован" });
  };

  if (totalScenes === 0) return null;

  const content = (
    <div className="space-y-3" data-testid="manual-upload-frames-list">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm text-muted-foreground">
          Загружено: <strong>{filledCount}</strong> из <strong>{totalScenes}</strong> кадров
        </span>
        {filledCount >= totalScenes && (
          <div className="flex items-center gap-2">
            <Badge variant="default" className="bg-green-600">Все кадры загружены</Badge>
            {(project.status === "timings_ready" || project.status === "mj_unavailable") && (
              <button
                data-testid="btn-go-to-animation"
                onClick={() => onAllFilled?.()}
                className="px-3 py-1 text-xs font-medium rounded-md bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                {(project.videos as string[] || []).some((v: string) => v && (v.startsWith("http") || v.startsWith("/api/")) && !v.startsWith("error:"))
                  ? "Перейти к сборке видео →"
                  : "Перейти к анимации видео →"}
              </button>
            )}
          </div>
        )}
      </div>
      {Array.from({ length: totalScenes }, (_, i) => {
        const prompt = getPrompt(i);
        const imgUrl = getImageUrl(i);
        const isUploading = uploadingFrames.has(i);
        return (
          <div key={i} className="flex gap-3 p-3 rounded-lg border border-border/50 bg-card/50" data-testid={`manual-upload-frame-${i}`}>
            <div className="shrink-0 w-20 h-28 rounded-md overflow-hidden bg-muted/30 flex items-center justify-center border border-border/30">
              {imgUrl ? (
                <img src={imgUrl} alt={`Кадр ${i + 1}`} className="w-full h-full object-cover" />
              ) : (
                <ImageIcon className="h-6 w-6 text-muted-foreground/40" />
              )}
            </div>
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-primary">#{i + 1}</span>
                <span className="text-sm font-medium truncate">{getSceneTitle(i)}</span>
                {imgUrl && <CheckCircle2 className="h-3.5 w-3.5 text-green-500 shrink-0" />}
              </div>
              {prompt && (
                <div className="flex items-start gap-1.5">
                  <p className="text-xs text-muted-foreground line-clamp-3 flex-1">{prompt}</p>
                  <button
                    onClick={() => copyPrompt(prompt)}
                    className="shrink-0 p-1 rounded hover:bg-muted/50 transition-colors"
                    title="Копировать промпт"
                    data-testid={`copy-prompt-${i}`}
                  >
                    <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                </div>
              )}
              <div className="flex items-center gap-2">
                <label
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                    isUploading ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary hover:bg-primary/20"
                  }`}
                  data-testid={`upload-btn-${i}`}
                >
                  {isUploading ? (
                    <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Загрузка...</>
                  ) : (
                    <><Upload className="h-3.5 w-3.5" /> {imgUrl ? "Заменить" : "Загрузить"}</>
                  )}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={isUploading}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUpload(i, f);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  if (collapsed) {
    return (
      <div className="rounded-xl border border-border/50 bg-card/30 overflow-hidden" data-testid="manual-upload-section">
        <button
          onClick={() => setOpen(!open)}
          className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium hover:bg-muted/30 transition-colors"
          data-testid="manual-upload-toggle"
        >
          <span className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-primary" />
            Загрузить / заменить кадры вручную ({filledCount}/{totalScenes})
          </span>
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {open && <div className="px-4 pb-4">{content}</div>}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border/50 bg-card/30 p-5 space-y-3" data-testid="manual-upload-section">
      <div className="flex items-center gap-2 mb-1">
        <Upload className="h-5 w-5 text-primary" />
        <h3 className="font-semibold text-base">Загрузить изображения вручную</h3>
      </div>
      <p className="text-sm text-muted-foreground">
        Скопируйте промпт, сгенерируйте изображение в любом генераторе (Midjourney, Flux, Firefly и др.) и загрузите результат.
      </p>
      {content}
    </div>
  );
}

function ImagesGalleryCollapsible({ images, projectId, timings, scenario, mjVariants, videos }: { images: string[]; projectId?: number; timings?: any; scenario?: any; mjVariants?: Record<string, string[]>; videos?: string[] }) {
  const [open, setOpen] = useState(false);
  const [regeneratingSet, setRegeneratingSet] = useState<Set<number>>(new Set());
  const [softeningSet, setSofteningSet] = useState<Set<number>>(new Set());
  const [overrides, setOverrides] = useState<Map<number, string>>(new Map());
  const [imagePromptEdits, setImagePromptEdits] = useState<Record<number, string>>({});
  const [variantPickerOpenSet, setVariantPickerOpenSet] = useState<Set<number>>(new Set());
  const [variantSelectingSet, setVariantSelectingSet] = useState<Set<number>>(new Set());
  const [uploadingFrames, setUploadingFrames] = useState<Set<number>>(new Set());
  const [videoOverrides, setVideoOverrides] = useState<Map<number, string>>(new Map());
  const { toast } = useToast();

  const handleUploadVideo = async (frameIndex: number, file?: File) => {
    if (!projectId || !file) return;
    setUploadingFrames(prev => new Set(prev).add(frameIndex));
    try {
      const formData = new FormData();
      formData.append("projectId", String(projectId));
      formData.append("frameIndex", String(frameIndex));
      formData.append("video", file);
      const res = await fetch("/api/upload-frame-video", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Ошибка загрузки");
      setVideoOverrides(prev => new Map(prev).set(frameIndex, data.videoUrl));
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      toast({ title: `Видео кадра ${frameIndex + 1} загружено` });
    } catch (err: any) {
      toast({ title: "Ошибка загрузки видео", description: err.message, variant: "destructive" });
    } finally {
      setUploadingFrames(prev => { const n = new Set(prev); n.delete(frameIndex); return n; });
    }
  };

  const getDefaultImagePrompt = (i: number) => {
    const timingFrames = timings?.frames || [];
    const allScenes = scenario?.scenes || [];
    const hasFramePrompts = timings?.promptsGenerated && timingFrames[i]?.image_prompt;
    return hasFramePrompts
      ? timingFrames[i].image_prompt
      : (allScenes[i]?.image_prompt || "Cinematic scene, dark dramatic lighting, 9:16 VERTICAL portrait");
  };

  useEffect(() => {
    if (overrides.size > 0) {
      const newOverrides = new Map(overrides);
      let changed = false;
      for (const [idx, url] of overrides) {
        if (images[idx] === url) {
          newOverrides.delete(idx);
          changed = true;
        }
      }
      if (changed) setOverrides(newOverrides);
    }
  }, [images]);

  const mergedImages = images.map((url, i) => overrides.has(i) ? overrides.get(i)! : url);
  const validCount = mergedImages.filter((u) => u && !u.startsWith("error:")).length;
  const failedCount = mergedImages.filter((u) => !u || u.startsWith("error:")).length;

  if (validCount === 0 && failedCount === 0) return null;

  const handleRegenerate = async (originalIndex: number, customPrompt?: string) => {
    if (!projectId || regeneratingSet.has(originalIndex)) return;
    setRegeneratingSet(prev => new Set(prev).add(originalIndex));
    try {
      const response = await apiRequest("POST", "/api/regenerate-image", {
        projectId,
        frameIndex: originalIndex,
        ...(customPrompt ? { imagePrompt: customPrompt } : {}),
      });
      const data = await response.json();
      if (data.success && data.url) {
        setOverrides(prev => new Map(prev).set(originalIndex, data.url));
        await queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
        toast({ title: `Кадр ${originalIndex + 1} перегенерирован` });
      }
    } catch (err: any) {
      toast({ title: `Ошибка кадра ${originalIndex + 1}`, description: err.message, variant: "destructive" });
    } finally {
      setRegeneratingSet(prev => {
        const next = new Set(prev);
        next.delete(originalIndex);
        return next;
      });
    }
  };

  const handleSelectVariant = async (frameIndex: number, variantIndex: number) => {
    if (!projectId || variantSelectingSet.has(frameIndex)) return;
    setVariantSelectingSet(prev => new Set(prev).add(frameIndex));
    try {
      const res = await apiRequest("POST", "/api/select-mj-variant", { projectId, frameIndex, variantIndex });
      const data = await res.json();
      if (data.success && data.url) {
        setOverrides(prev => new Map(prev).set(frameIndex, data.url));
        await queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
        toast({ title: `Вариант ${variantIndex + 1} выбран для кадра ${frameIndex + 1}` });
      }
    } catch (err: any) {
      toast({ title: "Ошибка выбора варианта", description: err.message, variant: "destructive" });
    } finally {
      setVariantSelectingSet(prev => { const n = new Set(prev); n.delete(frameIndex); return n; });
    }
  };

  const handleSoftenAndRegenerate = async (originalIndex: number) => {
    if (!projectId || softeningSet.has(originalIndex) || regeneratingSet.has(originalIndex)) return;
    setSofteningSet(prev => new Set(prev).add(originalIndex));
    try {
      const currentPrompt = imagePromptEdits[originalIndex] ?? getDefaultImagePrompt(originalIndex);
      const timingFrames = timings?.frames || [];
      const frameText = timingFrames[originalIndex]?.text || timingFrames[originalIndex]?.sentences?.join(" ");
      const res = await apiRequest("POST", "/api/soften-image-prompt", { prompt: currentPrompt, frameText });
      const data = await res.json();
      const softened = data.prompt;
      setImagePromptEdits(prev => ({ ...prev, [originalIndex]: softened }));
      toast({ title: "Промпт переписан Claude", description: "Запускаю генерацию..." });
      setSofteningSet(prev => { const n = new Set(prev); n.delete(originalIndex); return n; });
      await handleRegenerate(originalIndex, softened);
    } catch (err: any) {
      toast({ title: "Ошибка смягчения промпта", description: err.message, variant: "destructive" });
      setSofteningSet(prev => { const n = new Set(prev); n.delete(originalIndex); return n; });
    }
  };

  return (
    <div>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 text-sm text-muted-foreground transition-colors"
        data-testid="button-toggle-gallery"
      >
        {open ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        {open ? "Скрыть галерею" : `Показать галерею (${validCount}${failedCount > 0 ? ` + ${failedCount} ошибок` : ""})`}
      </button>

      {open && (
        <>
          {regeneratingSet.size > 0 && (
            <div className="mt-2 text-xs text-muted-foreground">
              Перегенерация: {regeneratingSet.size} кадр(ов)...
            </div>
          )}
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {mergedImages.map((url, i) => {
              const isFailed = !url || url.startsWith("error:");
              const isRegenerating = regeneratingSet.has(i);
              const isUploading = uploadingFrames.has(i);
              const videoUrl = videoOverrides.get(i) ?? videos?.[i];
              const hasVideo = !!(videoUrl && !videoUrl.startsWith("error:"));
              const frameVariants = mjVariants?.[String(i)];
              const hasVariants = !isFailed && frameVariants && frameVariants.length > 1;
              const isVariantPickerOpen = variantPickerOpenSet.has(i);
              const isSelectingVariant = variantSelectingSet.has(i);
              const activeVariantIndex = hasVariants ? frameVariants!.indexOf(mergedImages[i]) : -1;
              const isSoftening = softeningSet.has(i);
              const isBusy = isRegenerating || isSoftening;

              return (
                <div key={i} className="rounded-lg border border-border/50 bg-card/20 overflow-hidden group">
                  <div className="flex">
                    {/* Image — left side */}
                    <div className="w-[40%] flex-shrink-0 relative">
                      {isFailed ? (
                        <div className="aspect-[9/16] bg-muted/50 border-r border-border/40 flex flex-col items-center justify-center gap-1.5 p-1.5">
                          <XCircle className="h-4 w-4 text-destructive/60" />
                          <span className="text-[9px] text-muted-foreground text-center leading-tight">Ошибка</span>
                          {projectId && (
                            <>
                              <button
                                onClick={() => handleRegenerate(i)}
                                disabled={isBusy}
                                className="flex items-center gap-1 px-1.5 py-1 rounded bg-primary/20 hover:bg-primary/30 text-primary text-[9px] font-medium disabled:opacity-50 w-full justify-center"
                                data-testid={`button-regenerate-failed-image-${i}`}
                              >
                                {isRegenerating ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                                {isRegenerating ? "..." : "Повторить"}
                              </button>
                              {(timings || scenario) && (
                                <button
                                  onClick={() => handleSoftenAndRegenerate(i)}
                                  disabled={isBusy}
                                  className="flex items-center gap-1 px-1.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 text-[9px] font-medium disabled:opacity-50 w-full justify-center"
                                  data-testid={`button-soften-failed-image-${i}`}
                                >
                                  {isSoftening ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                                  {isSoftening ? "Пишу..." : "Смягчить"}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      ) : (
                        <div className="relative aspect-[9/16] border-r border-border/40 overflow-hidden">
                          <a href={url} target="_blank" rel="noopener noreferrer" className="block w-full h-full" data-testid={`gallery-image-${i}`}>
                            <img src={url} alt={`Кадр ${i + 1}`} className={`w-full h-full object-cover ${isRegenerating ? "opacity-30" : ""}`} loading="lazy" />
                          </a>
                          {isRegenerating && (
                            <div className="absolute inset-0 flex items-center justify-center">
                              <Loader2 className="h-5 w-5 animate-spin text-primary" />
                            </div>
                          )}
                          {projectId && (
                            <button
                              onClick={(e) => { e.preventDefault(); handleRegenerate(i); }}
                              disabled={isRegenerating}
                              className="absolute top-1 right-1 p-1 rounded-full bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity hover:bg-black/80 disabled:opacity-50"
                              title="Перегенерировать"
                              data-testid={`button-regenerate-image-${i}`}
                            >
                              <RefreshCw className={`h-3 w-3 ${isRegenerating ? "animate-spin" : ""}`} />
                            </button>
                          )}
                          {hasVariants && projectId && (
                            <button
                              onClick={(e) => { e.preventDefault(); setVariantPickerOpenSet(prev => { const n = new Set(prev); if (n.has(i)) n.delete(i); else n.add(i); return n; }); }}
                              className="absolute top-1 left-1 px-1 py-0.5 rounded bg-purple-600/80 text-white text-[8px] font-bold transition-opacity hover:bg-purple-600"
                              data-testid={`button-variant-picker-${i}`}
                            >
                              {activeVariantIndex >= 0 ? `${activeVariantIndex + 1}/4` : "4в"}
                            </button>
                          )}
                          {isVariantPickerOpen && hasVariants && (
                            <div className="absolute inset-0 bg-black/90 rounded p-1 flex flex-col gap-1 z-10">
                              <div className="text-[8px] text-white/70 text-center">Вариант</div>
                              <div className="grid grid-cols-2 gap-0.5 flex-1">
                                {frameVariants!.map((variantUrl, vi) => {
                                  const isActive = vi === activeVariantIndex || (activeVariantIndex === -1 && vi === 0);
                                  return (
                                    <button key={vi} onClick={() => { handleSelectVariant(i, vi); setVariantPickerOpenSet(prev => { const n = new Set(prev); n.delete(i); return n; }); }} disabled={isSelectingVariant} className={`relative rounded overflow-hidden border-2 ${isActive ? "border-purple-400" : "border-transparent hover:border-white/50"}`} data-testid={`button-variant-${i}-${vi}`}>
                                      <img src={variantUrl} alt="" className="w-full h-full object-cover aspect-[9/16]" loading="lazy" />
                                      <span className="absolute bottom-0.5 left-0.5 text-[7px] bg-black/60 text-white px-0.5 rounded">{vi + 1}</span>
                                    </button>
                                  );
                                })}
                              </div>
                              <button onClick={() => setVariantPickerOpenSet(prev => { const n = new Set(prev); n.delete(i); return n; })} className="text-[8px] text-white/50">✕</button>
                            </div>
                          )}
                        </div>
                      )}
                      <span className="absolute bottom-1 left-1 text-[9px] bg-black/60 text-white px-1 rounded z-10">{i + 1}</span>
                    </div>

                    {/* Video slot — right side */}
                    <div className="flex-1 relative flex flex-col">
                      {hasVideo ? (
                        <>
                          <video src={videoUrl} controls className="w-full h-full object-cover aspect-[9/16]" preload="metadata" />
                          {projectId && (
                            <label className="absolute top-1 right-1 p-1 rounded-full bg-black/60 cursor-pointer hover:bg-black/80 z-10 opacity-0 group-hover:opacity-100 transition-opacity" title="Заменить видео" data-testid={`button-replace-video-${i}`}>
                              <input type="file" accept="video/mp4,video/mov,video/*" className="hidden" onChange={e => handleUploadVideo(i, e.target.files?.[0])} />
                              <Upload className="h-3 w-3 text-white" />
                            </label>
                          )}
                          <span className="absolute bottom-1 left-1 text-[9px] bg-black/60 text-white px-1 rounded z-10">видео</span>
                        </>
                      ) : (
                        <label className="flex-1 flex flex-col items-center justify-center gap-2 cursor-pointer hover:bg-muted/20 transition-colors p-3 aspect-[9/16]" data-testid={`label-upload-video-${i}`}>
                          <input type="file" accept="video/mp4,video/mov,video/*" className="hidden" onChange={e => handleUploadVideo(i, e.target.files?.[0])} disabled={isUploading || !projectId} />
                          {isUploading ? (
                            <>
                              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                              <span className="text-[10px] text-muted-foreground text-center">Загрузка...</span>
                            </>
                          ) : (
                            <>
                              <div className="h-10 w-10 rounded-full border-2 border-dashed border-muted-foreground/30 flex items-center justify-center">
                                <Upload className="h-4 w-4 text-muted-foreground/50" />
                              </div>
                              <span className="text-[10px] text-muted-foreground text-center leading-tight">
                                {projectId ? "Загрузить видео" : ""}
                              </span>
                            </>
                          )}
                        </label>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function VideosGalleryCollapsible({
  videos,
  projectId,
  timings,
  scenario,
  images,
}: {
  videos: string[];
  projectId?: number;
  timings?: any;
  scenario?: any;
  images?: string[];
}) {
  const [open, setOpen] = useState(false);
  const [videoRegeneratingSet, setVideoRegeneratingSet] = useState<Set<number>>(new Set());
  const [imageRegeneratingSet, setImageRegeneratingSet] = useState<Set<number>>(new Set());
  const [imageSofteningSet, setImageSofteningSet] = useState<Set<number>>(new Set());
  const [imagePromptEdits, setImagePromptEdits] = useState<Record<number, string>>({});
  const [recoverLoading, setRecoverLoading] = useState(false);
  const [manualUrlFrame, setManualUrlFrame] = useState<number | null>(null);
  const [manualUrlInput, setManualUrlInput] = useState("");
  const [manualUrlSaving, setManualUrlSaving] = useState(false);
  const { toast } = useToast();

  const handleDownloadAllVideos = () => {
    if (!projectId) return;
    window.location.href = `/api/projects/${projectId}/download-videos-zip`;
    toast({ title: "Скачивание началось", description: `ZIP с ${validCount} клипами` });
  };

  const handleSetVideoUrl = async (frameIndex: number) => {
    if (!projectId || !manualUrlInput.trim()) return;
    setManualUrlSaving(true);
    try {
      await apiRequest("POST", "/api/set-video-url", { projectId, frameIndex, videoUrl: manualUrlInput.trim() });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      toast({ title: `URL видео кадра ${frameIndex + 1} сохранён` });
      setManualUrlFrame(null);
      setManualUrlInput("");
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    } finally {
      setManualUrlSaving(false);
    }
  };

  const validCount = videos.filter((u) => u && !u.startsWith("error:")).length;
  const failedCount = videos.filter((u) => !u || u.startsWith("error:")).length;

  const handleRecoverTasks = async () => {
    if (!projectId) return;
    setRecoverLoading(true);
    try {
      const res = await apiRequest("POST", `/api/recover-video-tasks/${projectId}`);
      const data = await res.json();
      if (data.recovered?.length > 0) {
        toast({ title: `Восстановлено ${data.recovered.length} видео из Kie.ai`, description: "Страница обновится автоматически" });
        queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      } else {
        toast({ title: "Нет готовых задач", description: `Задач в очереди: ${data.total}. Попробуйте позже или перегенерируйте кадры вручную.` });
      }
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    } finally {
      setRecoverLoading(false);
    }
  };

  if (videos.length === 0) return null;

  const getDefaultImagePrompt = (i: number) => {
    const timingFrames = timings?.frames || [];
    const allScenes = scenario?.scenes || [];
    const hasFramePrompts = timings?.promptsGenerated && timingFrames[i]?.image_prompt;
    return hasFramePrompts
      ? timingFrames[i].image_prompt
      : (allScenes[i]?.image_prompt || "Cinematic scene, dark dramatic lighting, 9:16 VERTICAL portrait");
  };

  const getFrameText = (i: number): string | undefined => {
    const timingFrames = timings?.frames || [];
    return timingFrames[i]?.text || timingFrames[i]?.sentences?.join(" ");
  };

  const handleSoftenImagePrompt = async (frameIndex: number) => {
    setImageSofteningSet((prev) => new Set([...prev, frameIndex]));
    try {
      const currentPrompt = imagePromptEdits[frameIndex] ?? getDefaultImagePrompt(frameIndex);
      const frameText = getFrameText(frameIndex);
      const res = await apiRequest("POST", "/api/soften-image-prompt", { prompt: currentPrompt, frameText });
      const data = await res.json();
      setImagePromptEdits((prev) => ({ ...prev, [frameIndex]: data.prompt }));
      toast({ title: "Промт изображения переписан", description: "Нажмите «Перегенерировать изображение»" });
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message || "Не удалось переписать промт", variant: "destructive" });
    } finally {
      setImageSofteningSet((prev) => { const n = new Set(prev); n.delete(frameIndex); return n; });
    }
  };

  const handleRegenerateImage = async (frameIndex: number) => {
    if (!projectId) return;
    setImageRegeneratingSet((prev) => new Set([...prev, frameIndex]));
    try {
      const imagePrompt = imagePromptEdits[frameIndex] || undefined;
      await apiRequest("POST", "/api/regenerate-image", { projectId, frameIndex, imagePrompt });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      toast({ title: `Изображение кадра ${frameIndex + 1} перегенерировано`, description: "Теперь перегенерируйте видео" });
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message || "Не удалось перегенерировать изображение", variant: "destructive" });
    } finally {
      setImageRegeneratingSet((prev) => { const n = new Set(prev); n.delete(frameIndex); return n; });
    }
  };

  const handleRegenerateVideo = async (frameIndex: number) => {
    if (!projectId) return;
    setVideoRegeneratingSet((prev) => new Set([...prev, frameIndex]));
    try {
      await apiRequest("POST", "/api/regenerate-video", { projectId, frameIndex });
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      queryClient.invalidateQueries({ queryKey: ["/api/production-status", projectId] });
      toast({ title: `Видео кадра ${frameIndex + 1} перегенерировано` });
    } catch (err: any) {
      const msg = err.message || "Не удалось перегенерировать";
      const isE005 = msg.includes("CONTENT_FLAGGED") || msg.includes("E005");
      toast({
        title: isE005 ? "Контент заблокирован Kie.ai (E005)" : "Ошибка",
        description: isE005 ? "Переписать промт изображения выше и перегенерировать изображение, затем повторить." : msg,
        variant: "destructive",
      });
    } finally {
      setVideoRegeneratingSet((prev) => { const n = new Set(prev); n.delete(frameIndex); return n; });
    }
  };

  const [regenAllFailedLoading, setRegenAllFailedLoading] = useState(false);

  const handleRegenerateAllFailedVideos = async () => {
    if (!projectId || regenAllFailedLoading) return;
    const toRegen = videos.map((url, i) => ({ url, i })).filter(({ url }) => !url || url.startsWith("error:")).map(f => f.i);
    if (toRegen.length === 0) return;
    setRegenAllFailedLoading(true);
    setVideoRegeneratingSet(new Set(toRegen));
    let done = 0;

    // Run 3 regenerations at a time
    const CONCURRENCY = 3;
    const queue = [...toRegen];
    const runBatch = async () => {
      while (queue.length > 0) {
        const i = queue.shift()!;
        try {
          await apiRequest("POST", "/api/regenerate-video", { projectId, frameIndex: i });
          done++;
        } catch {
          // continue with others
        } finally {
          setVideoRegeneratingSet((prev) => { const n = new Set(prev); n.delete(i); return n; });
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, () => runBatch()));

    queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
    queryClient.invalidateQueries({ queryKey: ["/api/production-status", projectId] });
    toast({ title: `Готово: ${done}/${toRegen.length} видео перегенерировано` });
    setRegenAllFailedLoading(false);
  };

  const failedFrames = videos.map((url, i) => ({ url, i })).filter(({ url }) => !url || url.startsWith("error:"));
  const validFrames = videos.map((url, i) => ({ url, i })).filter(({ url }) => url && !url.startsWith("error:"));

  return (
    <div>
      <div className="flex items-center gap-3">
        <button
          onClick={() => setOpen(!open)}
          className="flex items-center gap-2 text-sm text-muted-foreground transition-colors"
          data-testid="button-toggle-video-gallery"
        >
          {open ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          {open ? "Скрыть видео" : `Показать видео (${validCount}/${videos.length}${failedCount > 0 ? ` · ⚠️ ${failedCount} с ошибкой` : ""})`}
        </button>
        {validCount > 0 && (
          <button
            onClick={handleDownloadAllVideos}
            className="flex items-center gap-1.5 text-xs text-primary hover:text-primary/80 transition-colors"
            data-testid="button-download-all-videos"
            title={`Скачать все ${validCount} клипов ZIP-архивом`}
          >
            <Download className="h-3 w-3" />
            {`Скачать все (${validCount})`}
          </button>
        )}
      </div>

      {open && (
        <div className="mt-3 space-y-4">

          {failedFrames.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <p className="text-xs font-medium text-destructive/80 uppercase tracking-wide">
                  Кадры с ошибкой ({failedFrames.length})
                </p>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    onClick={handleRegenerateAllFailedVideos}
                    disabled={regenAllFailedLoading || videoRegeneratingSet.size > 0}
                    className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md bg-primary/15 hover:bg-primary/25 text-primary disabled:opacity-50 transition-colors font-medium border border-primary/20"
                    data-testid="button-regen-all-failed-videos"
                    title={`Перегенерировать все ${failedFrames.length} видео с ошибками`}
                  >
                    {regenAllFailedLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                    {regenAllFailedLoading ? `Генерация...` : `Перегенерировать все (${failedFrames.length})`}
                  </button>
                  <button
                    onClick={handleRecoverTasks}
                    disabled={recoverLoading}
                    className="flex items-center gap-1.5 text-xs text-primary hover:text-primary/80 disabled:opacity-50 transition-colors"
                    data-testid="button-recover-video-tasks"
                    title="Проверить: вдруг Kie.ai уже сгенерировал видео после отказа"
                  >
                    {recoverLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                    Проверить незавершённые задачи в Kie.ai
                  </button>
                </div>
              </div>
              {failedFrames.map(({ i }) => {
                const isVideoRegen = videoRegeneratingSet.has(i);
                const isImageRegen = imageRegeneratingSet.has(i);
                const isImageSoftening = imageSofteningSet.has(i);
                const isBusy = isVideoRegen || isImageRegen || isImageSoftening;
                const currentImagePrompt = imagePromptEdits[i] ?? getDefaultImagePrompt(i);
                const isImagePromptEdited = imagePromptEdits[i] !== undefined;
                const frameImage = images?.[i];
                const hasValidImage = frameImage && !frameImage.startsWith("error:");
                return (
                  <div key={i} className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 space-y-3" data-testid={`gallery-video-failed-${i}`}>

                    <div className="flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 text-destructive/70 shrink-0" />
                      <span className="text-sm font-medium">Кадр {i + 1}</span>
                      {isImagePromptEdited && <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 ml-1">промт изменён</span>}
                    </div>

                    <div className="flex gap-3">
                      {hasValidImage && (
                        <div className="shrink-0 w-14 aspect-[9/16] rounded overflow-hidden border border-border">
                          <img src={frameImage} alt={`Кадр ${i + 1}`} className="w-full h-full object-cover" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-[11px] text-amber-400/90 font-medium mb-1">
                          Промт изображения — именно его блокирует Kie.ai (E005):
                        </p>
                        <textarea
                          className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground resize-none focus:outline-none focus:ring-1 focus:ring-primary"
                          rows={3}
                          value={currentImagePrompt}
                          onChange={(e) => setImagePromptEdits((prev) => ({ ...prev, [i]: e.target.value }))}
                          placeholder="Промт изображения..."
                          data-testid={`input-image-prompt-${i}`}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => handleSoftenImagePrompt(i)}
                        disabled={isBusy}
                        className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 disabled:opacity-50 transition-colors font-medium border border-amber-500/20"
                        data-testid={`button-soften-image-${i}`}
                      >
                        {isImageSoftening ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                        {isImageSoftening ? "Claude переписывает..." : "Переписать промт (Claude AI)"}
                      </button>

                      {projectId && (
                        <button
                          onClick={() => handleRegenerateImage(i)}
                          disabled={isBusy}
                          className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 disabled:opacity-50 transition-colors font-medium border border-blue-500/20"
                          data-testid={`button-regen-image-${i}`}
                        >
                          {isImageRegen ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageIcon className="h-3.5 w-3.5" />}
                          {isImageRegen ? "Генерация изображения..." : "Перегенерировать изображение"}
                        </button>
                      )}

                      {projectId && (
                        <button
                          onClick={() => handleRegenerateVideo(i)}
                          disabled={isBusy}
                          className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md bg-primary/15 hover:bg-primary/25 text-primary disabled:opacity-50 transition-colors font-medium border border-primary/20"
                          data-testid={`button-regen-video-${i}`}
                        >
                          {isVideoRegen ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                          {isVideoRegen ? "Генерация видео (~2 мин)..." : "Регенерировать видео"}
                        </button>
                      )}

                      {projectId && manualUrlFrame !== i && (
                        <button
                          onClick={() => { setManualUrlFrame(i); setManualUrlInput(""); }}
                          className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md bg-orange-500/15 hover:bg-orange-500/25 text-orange-400 transition-colors font-medium border border-orange-500/20"
                          data-testid={`button-paste-url-${i}`}
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          Вставить URL
                        </button>
                      )}

                      {manualUrlFrame === i && (
                        <div className="flex gap-2 w-full mt-1">
                          <input
                            autoFocus
                            type="url"
                            value={manualUrlInput}
                            onChange={(e) => setManualUrlInput(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter") handleSetVideoUrl(i); if (e.key === "Escape") { setManualUrlFrame(null); setManualUrlInput(""); } }}
                            placeholder="Вставьте URL видео из Kie.ai..."
                            className="flex-1 text-xs px-2 py-1.5 rounded-md bg-background border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                            data-testid={`input-manual-url-${i}`}
                          />
                          <button
                            onClick={() => handleSetVideoUrl(i)}
                            disabled={manualUrlSaving || !manualUrlInput.trim()}
                            className="text-xs px-2 py-1.5 rounded-md bg-green-500/20 hover:bg-green-500/30 text-green-400 border border-green-500/30 disabled:opacity-50"
                            data-testid={`button-save-url-${i}`}
                          >
                            {manualUrlSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            onClick={() => { setManualUrlFrame(null); setManualUrlInput(""); }}
                            className="text-xs px-2 py-1.5 rounded-md bg-muted hover:bg-muted/70 text-muted-foreground border border-border"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {validFrames.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {validFrames.map(({ url, i }) => {
                const isRegenerating = videoRegeneratingSet.has(i);
                return (
                  <div key={i} className="relative group aspect-[9/16] rounded-md overflow-hidden bg-muted" data-testid={`gallery-video-${i}`}>
                    {isRegenerating && (
                      <div className="absolute inset-0 z-10 bg-black/60 flex items-center justify-center">
                        <Loader2 className="h-6 w-6 animate-spin text-white" />
                      </div>
                    )}
                    <video src={url} controls className={`w-full h-full object-cover ${isRegenerating ? "opacity-30" : ""}`} preload="metadata" />
                    {projectId && (
                      <div className="absolute top-1 right-1 flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-10">
                        <button
                          onClick={() => handleRegenerateVideo(i)}
                          disabled={isRegenerating}
                          className="p-1 rounded-full bg-black/60 text-white hover:bg-black/80 disabled:opacity-50"
                          title="Перегенерировать видео"
                          data-testid={`button-regen-video-valid-${i}`}
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${isRegenerating ? "animate-spin" : ""}`} />
                        </button>
                        <button
                          onClick={() => { setManualUrlFrame(i); setManualUrlInput(""); setOpen(true); }}
                          className="p-1 rounded-full bg-orange-600/80 text-white hover:bg-orange-600"
                          title="Вставить URL вручную"
                          data-testid={`button-paste-url-valid-${i}`}
                        >
                          <Link2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                    {manualUrlFrame === i && (
                      <div className="absolute inset-x-0 bottom-0 p-2 bg-black/80 z-20 flex flex-col gap-1.5">
                        <input
                          autoFocus
                          type="url"
                          value={manualUrlInput}
                          onChange={(e) => setManualUrlInput(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter") handleSetVideoUrl(i); if (e.key === "Escape") { setManualUrlFrame(null); setManualUrlInput(""); } }}
                          placeholder="URL видео..."
                          className="w-full text-xs px-2 py-1 rounded bg-background/90 border border-border text-foreground placeholder:text-muted-foreground focus:outline-none"
                          data-testid={`input-manual-url-valid-${i}`}
                        />
                        <div className="flex gap-1.5">
                          <button onClick={() => handleSetVideoUrl(i)} disabled={manualUrlSaving || !manualUrlInput.trim()} className="flex-1 text-xs py-1 rounded bg-green-600/80 hover:bg-green-600 text-white disabled:opacity-50">
                            {manualUrlSaving ? <Loader2 className="h-3 w-3 animate-spin mx-auto" /> : "Сохранить"}
                          </button>
                          <button onClick={() => { setManualUrlFrame(null); setManualUrlInput(""); }} className="text-xs px-2 py-1 rounded bg-muted text-muted-foreground">Отмена</button>
                        </div>
                      </div>
                    )}
                    <span className="absolute bottom-1 left-1 text-[10px] bg-black/60 text-white px-1 rounded z-10">{i + 1}</span>
                  </div>
                );
              })}
            </div>
          )}

        </div>
      )}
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
  onRecoverImages,
  onRetryAssembly,
  hasImages,
  hasVideos,
  isPending,
  isRecovering,
}: {
  error?: string;
  onRetryImages: () => void;
  onRetryVideos: () => void;
  onRecoverImages?: () => void;
  onRetryAssembly?: () => void;
  hasImages: boolean;
  hasVideos?: boolean;
  isPending: boolean;
  isRecovering?: boolean;
}) {
  const isAuthTimeout = error?.toLowerCase().includes("authentication") || error?.toLowerCase().includes("timed out");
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
          {hasVideos && onRetryAssembly ? (
            // Videos already exist → error happened during assembly, not video generation
            <Button
              onClick={onRetryAssembly}
              disabled={isPending}
              className="w-full"
              data-testid="button-retry-assembly"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Film className="h-4 w-4 mr-2" />
              )}
              Повторить склейку
            </Button>
          ) : hasImages ? (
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
            <>
              {onRecoverImages && (
                <Button
                  onClick={onRecoverImages}
                  disabled={isRecovering || isPending}
                  variant="outline"
                  className="w-full border-amber-500/40 text-amber-400 hover:bg-amber-500/10"
                  data-testid="button-recover-images"
                >
                  {isRecovering ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <RefreshCw className="h-4 w-4 mr-2" />
                  )}
                  Восстановить из Kie.ai
                </Button>
              )}
              <Button
                onClick={onRetryImages}
                disabled={isPending || isRecovering}
                variant="outline"
                className="w-full"
                data-testid="button-retry-images"
              >
                {isPending ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <ImageIcon className="h-4 w-4 mr-2" />
                )}
                Перегенерировать заново
              </Button>
            </>
          )}
          {isAuthTimeout && !hasImages && (
            <p className="text-xs text-amber-400/80 mt-1">
              Kie.ai временно недоступен. Попробуй восстановить уже отправленные задачи — они могут быть готовы.
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function ScenarioDetailsCollapsible({ scenes, projectId }: { scenes: any[]; projectId: number }) {
  const [open, setOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [pasteMode, setPasteMode] = useState(false);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [pasteText, setPasteText] = useState("");
  const { toast } = useToast();

  const saveMutation = useMutation({
    mutationFn: async () => {
      const edits = Object.entries(drafts).map(([idx, text]) => ({ index: parseInt(idx), voiceover_text: text }));
      const res = await apiRequest("PUT", `/api/projects/${projectId}/update-scenario`, { scenes: edits });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      setEditMode(false);
      setDrafts({});
      toast({ title: "Текст озвучки сохранён", duration: 2000 });
    },
    onError: (err: Error) => {
      toast({ title: "Ошибка сохранения", description: err.message, variant: "destructive" });
    },
  });

  const pasteMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/paste-scenario`, { text: pasteText });
      return res.json();
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      setPasteMode(false);
      setPasteText("");
      toast({ title: `Текст разбит на ${data.scenesCount} сцен`, duration: 2000 });
    },
    onError: (err: Error) => {
      toast({ title: "Ошибка вставки", description: err.message, variant: "destructive" });
    },
  });

  const regenMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/projects/${projectId}/regenerate-scenario`, {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      toast({ title: "Сценарий перегенерирован", duration: 2000 });
    },
    onError: (err: Error) => {
      toast({ title: "Ошибка перегенерации", description: err.message, variant: "destructive" });
    },
  });

  const handleEnterEdit = () => {
    const init: Record<number, string> = {};
    scenes.forEach((s, i) => { init[i] = s.voiceover_text || ""; });
    setDrafts(init);
    setEditMode(true);
  };

  const handleCancel = () => {
    setEditMode(false);
    setDrafts({});
  };

  const handleCancelPaste = () => {
    setPasteMode(false);
    setPasteText("");
  };

  const pastePreview = pasteText
    .split(/\n\s*\n/)
    .map(p => p.replace(/\n/g, " ").trim())
    .filter(p => p.length > 0);

  if (scenes.length === 0) return null;

  return (
    <div>
      <div className="flex items-center justify-between">
        <button
          onClick={() => setOpen(!open)}
          className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
          data-testid="button-toggle-details"
        >
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-0" : "-rotate-90"}`} />
          Текст озвучки ({scenes.length} сцен)
        </button>
        {open && !editMode && !pasteMode && (
          <div className="flex items-center gap-3">
            <button
              onClick={() => regenMutation.mutate()}
              disabled={regenMutation.isPending}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors disabled:opacity-50"
              data-testid="button-regen-scenario"
              title="Перегенерировать сценарий через Claude"
            >
              <RefreshCw className={`h-3 w-3 ${regenMutation.isPending ? "animate-spin" : ""}`} />
              {regenMutation.isPending ? "Генерирую..." : "Перегенерировать"}
            </button>
            <button
              onClick={() => setPasteMode(true)}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors"
              data-testid="button-paste-scenario"
            >
              <ClipboardPaste className="h-3 w-3" />
              Вставить текст
            </button>
            <button
              onClick={handleEnterEdit}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors"
              data-testid="button-edit-scenario"
            >
              <Pencil className="h-3 w-3" />
              Редактировать
            </button>
          </div>
        )}
        {open && editMode && (
          <div className="flex items-center gap-2">
            <button onClick={handleCancel} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors" data-testid="button-cancel-edit">
              <X className="h-3 w-3" />Отмена
            </button>
            <button
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
              className="flex items-center gap-1 text-xs text-primary hover:text-primary/80 font-medium transition-colors"
              data-testid="button-save-scenario"
            >
              <Save className="h-3 w-3" />
              {saveMutation.isPending ? "Сохраняю..." : "Сохранить"}
            </button>
          </div>
        )}
        {open && pasteMode && (
          <div className="flex items-center gap-2">
            <button onClick={handleCancelPaste} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors" data-testid="button-cancel-paste">
              <X className="h-3 w-3" />Отмена
            </button>
            <button
              onClick={() => pasteMutation.mutate()}
              disabled={pasteMutation.isPending || pastePreview.length === 0}
              className="flex items-center gap-1 text-xs text-primary hover:text-primary/80 font-medium transition-colors disabled:opacity-40"
              data-testid="button-apply-paste"
            >
              <Check className="h-3 w-3" />
              {pasteMutation.isPending ? "Применяю..." : `Применить${pastePreview.length > 0 ? ` (${pastePreview.length} сцен)` : ""}`}
            </button>
          </div>
        )}
      </div>

      {open && pasteMode && (
        <Card className="mt-4">
          <CardContent className="p-4 flex flex-col gap-3">
            <p className="text-xs text-muted-foreground">
              Вставь текст целиком. Каждый абзац (разделённый пустой строкой) станет отдельной сценой.
            </p>
            <textarea
              className="w-full text-sm leading-relaxed bg-muted/30 border border-border rounded-md px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-primary min-h-[200px] font-mono"
              placeholder={"Первый абзац — первая сцена.\n\nВторой абзац — вторая сцена.\n\nТретий абзац — третья сцена."}
              value={pasteText}
              onChange={e => setPasteText(e.target.value)}
              data-testid="textarea-paste-scenario"
            />
            {pastePreview.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <p className="text-xs text-muted-foreground font-medium">Предпросмотр ({pastePreview.length} сцен):</p>
                {pastePreview.map((p, i) => (
                  <div key={i} className="flex gap-2 items-start">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/20 text-[9px] font-bold text-primary mt-0.5">
                      {i + 1}
                    </span>
                    <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">{p}</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {open && !pasteMode && (
        <Card className="mt-4">
          <CardContent className="p-4 flex flex-col gap-4">
            {scenes.map((scene: any, i: number) => (
              <div key={i} className="flex gap-3">
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-bold mt-0.5">
                  {i + 1}
                </div>
                {editMode ? (
                  <textarea
                    className="flex-1 text-sm leading-relaxed bg-muted/30 border border-border rounded-md px-2 py-1 resize-none focus:outline-none focus:ring-1 focus:ring-primary min-h-[60px]"
                    value={drafts[i] ?? scene.voiceover_text}
                    onChange={e => setDrafts(prev => ({ ...prev, [i]: e.target.value }))}
                    data-testid={`textarea-scene-${i}`}
                  />
                ) : (
                  <p className="text-sm leading-relaxed" data-testid={`text-scene-voiceover-${i}`}>
                    {scene.voiceover_text}
                  </p>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ReviewTab({ project, projectId }: { project: Project; projectId: number }) {
  const { toast } = useToast();
  const [generating, setGenerating] = useState(false);
  const scenario = project.scenario as any;
  const hasScenario = !!scenario?.scenes?.length;
  const review = project.review || "";

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await apiRequest("POST", "/api/generate-review", { projectId });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      queryClient.invalidateQueries({ queryKey: ["/api/projects", projectId] });
      toast({ title: "Рецензия готова!" });
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(review);
    toast({ title: "Скопировано!" });
  };

  const lines = review.split("\n");
  const title = lines[0] || "";
  const body = lines.slice(2).join("\n");

  return (
    <div className="flex flex-col gap-4">
      {!hasScenario ? (
        <Card>
          <CardContent className="p-6 text-center text-muted-foreground">
            <Newspaper className="h-8 w-8 mx-auto mb-3 opacity-40" />
            <p className="text-sm">Сначала сгенерируй сценарий, потом можно будет написать рецензию</p>
          </CardContent>
        </Card>
      ) : (
        <>
          {review ? (
            <Card className="border-primary/20">
              <CardContent className="p-6 flex flex-col gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-col gap-2 flex-1">
                    <h3 className="text-base font-bold leading-snug" data-testid="text-review-title">{title}</h3>
                    <p className="text-sm text-muted-foreground leading-relaxed" data-testid="text-review-body">{body}</p>
                  </div>
                  <button
                    onClick={handleCopy}
                    className="shrink-0 flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md border border-border hover:bg-muted text-muted-foreground transition-colors"
                    data-testid="button-copy-review"
                    title="Скопировать в буфер обмена"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Копировать
                  </button>
                </div>

                <div className="border-t border-border pt-3 flex justify-between items-center">
                  <p className="text-xs text-muted-foreground">Готово для публикации в Instagram, TikTok, YouTube</p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleGenerate}
                    disabled={generating}
                    data-testid="button-regenerate-review"
                  >
                    {generating ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
                    Перегенерировать
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="border-dashed border-border">
              <CardContent className="p-8 text-center flex flex-col items-center gap-4">
                <Newspaper className="h-10 w-10 text-muted-foreground opacity-40" />
                <div>
                  <h3 className="font-semibold mb-1">Рецензия ещё не написана</h3>
                  <p className="text-sm text-muted-foreground">
                    Claude напишет яркое описание для Instagram и TikTok на основе текста озвучки
                  </p>
                </div>
                <Button
                  onClick={handleGenerate}
                  disabled={generating}
                  data-testid="button-generate-review"
                >
                  {generating ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4 mr-2" />
                  )}
                  {generating ? "Claude пишет..." : "Написать рецензию"}
                </Button>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
