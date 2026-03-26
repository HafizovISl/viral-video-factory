import { useState, useRef, useEffect } from "react";
import { useParams } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Star, User, Image as ImageIcon, Video, Music, Download, Loader2,
  ChevronDown, ChevronUp, Play, CheckCircle, AlertCircle, RefreshCw,
  Mic, Copy, Clock, Camera, FileText, X, Upload, Pencil, Save, ClipboardPaste, Check,
  Wand2, CheckCircle2, Table, EyeOff, AlertTriangle
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import type { ZvezdyProject, ZvezdyProductionStatus } from "@shared/schema";

const STATUS_LABELS: Record<string, string> = {
  draft: "Черновик",
  scenario_ready: "Сценарий готов",
  timings_ready: "Тайминги готовы",
  images_generating: "Генерация кадров...",
  images_ready: "Кадры готовы",
  videos_generating: "Анимация клипов...",
  videos_ready: "Клипы готовы",
  assembling: "Сборка...",
  completed: "Готово!",
  error: "Ошибка",
};

function usePollingProductionStatus(projectId: number, enabled: boolean) {
  return useQuery<ZvezdyProductionStatus>({
    queryKey: ["/api/zvezdy/projects", projectId, "production-status"],
    queryFn: async () => {
      const res = await fetch(`/api/zvezdy/projects/${projectId}/production-status`);
      if (res.status === 404) return null as any;
      return res.json();
    },
    refetchInterval: enabled ? 3000 : false,
    enabled,
  });
}

export default function ZvezdyProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const projectId = parseInt(id);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const timingsAudioRef = useRef<HTMLInputElement>(null);
  const assembleAudioRef = useRef<HTMLInputElement>(null);
  const reassembleAudioRef = useRef<HTMLInputElement>(null);
  const photoUploadRef = useRef<HTMLInputElement>(null);
  const [timingsAudioFile, setTimingsAudioFile] = useState<File | null>(null);
  const [assembleAudioFile, setAssembleAudioFile] = useState<File | null>(null);
  const [reassembleAudioFile, setReassembleAudioFile] = useState<File | null>(null);
  const [scenarioExpanded, setScenarioExpanded] = useState(false);
  const [timingsExpanded, setTimingsExpanded] = useState(false);
  const [showPrompts, setShowPrompts] = useState(false);
  const [scenarioEditMode, setScenarioEditMode] = useState(false);
  const [scenarioPasteMode, setScenarioPasteMode] = useState(false);
  const [scenarioDrafts, setScenarioDrafts] = useState<Record<number, string>>({});
  const [scenarioPasteText, setScenarioPasteText] = useState("");
  const [showImagePrompts, setShowImagePrompts] = useState(false);
  const [showTimingsTable, setShowTimingsTable] = useState(false);
  const [generatingPrompts, setGeneratingPrompts] = useState(false);
  const [generatingSingleIdx, setGeneratingSingleIdx] = useState<number | null>(null);
  const [uploadingSceneIdx, setUploadingSceneIdx] = useState<number | null>(null);
  const sceneFileInputRef = useRef<HTMLInputElement>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [editingFrames, setEditingFrames] = useState(false);
  const [editedFrames, setEditedFrames] = useState<any[]>([]);
  const handleDownloadAllVideos = () => {
    if (!projectId) return;
    window.location.href = `/api/zvezdy/projects/${projectId}/download-videos-zip`;
    toast({ title: "Скачивание началось", description: "ZIP со всеми клипами" });
  };

  const { data: project, isLoading, refetch: refetchProject } = useQuery<ZvezdyProject>({
    queryKey: ["/api/zvezdy/projects", projectId],
    queryFn: async () => {
      const res = await fetch(`/api/zvezdy/projects/${projectId}`);
      return res.json();
    },
    refetchInterval: (query) => {
      const status = (query.state.data as ZvezdyProject)?.status;
      const scenario = (query.state.data as ZvezdyProject)?.scenario;
      if (status === "draft" && !scenario) return 2000; // poll until scenario arrives
      return ["images_generating", "videos_generating", "assembling"].includes(status) ? 3000 : false;
    },
    refetchIntervalInBackground: true,
  });

  const isGenerating = ["images_generating", "videos_generating", "assembling"].includes(project?.status || "");

  const { data: prodStatus } = usePollingProductionStatus(projectId, isGenerating);

  useEffect(() => {
    if (!isGenerating) {
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects", projectId] });
    }
  }, [isGenerating, projectId, queryClient]);

  const timingsMutation = useMutation({
    mutationFn: async () => {
      if (!timingsAudioFile) throw new Error("Аудио не выбрано");
      const formData = new FormData();
      formData.append("audio", timingsAudioFile);
      const res = await fetch(`/api/zvezdy/projects/${projectId}/generate-timings`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Ошибка анализа таймингов");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Тайминги получены — теперь генерируйте кадры" });
      refetchProject();
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects", projectId] });
    },
    onError: (e: any) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  // Separate mutation for re-analyzing with already-stored audio (no file upload needed)
  const reanalyzeMutation = useMutation({
    mutationFn: async () => {
      const formData = new FormData();
      if (timingsAudioFile) formData.append("audio", timingsAudioFile);
      const res = await fetch(`/api/zvezdy/projects/${projectId}/generate-timings`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Ошибка анализа таймингов");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Тайминги обновлены" });
      refetchProject();
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects", projectId] });
    },
    onError: (e: any) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  const saveFramesMutation = useMutation({
    mutationFn: async (frames: any[]) => {
      const res = await apiRequest("PUT", `/api/zvezdy/projects/${projectId}/update-frames`, { frames });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Кадры сохранены" });
      setEditingFrames(false);
      setEditedFrames([]);
      refetchProject();
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects", projectId] });
    },
    onError: (e: any) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  const generateImagesMutation = useMutation({
    mutationFn: async (forceAll: boolean = false) => {
      const res = await apiRequest("POST", `/api/zvezdy/projects/${projectId}/generate-images`, { forceAll });
      return res.json();
    },
    onSuccess: (_, forceAll) => {
      toast({ title: forceAll ? "Полная пересоздание кадров начата" : "Генерация изображений начата" });
      refetchProject();
    },
    onError: (e: any) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  const cancelImagesMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/zvezdy/projects/${projectId}/cancel-images`, {});
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Генерация остановлена", duration: 2000 });
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects", projectId] });
      refetchProject();
    },
    onError: (e: any) => toast({ title: "Ошибка отмены", description: e.message, variant: "destructive" }),
  });

  const selectVariantMutation = useMutation({
    mutationFn: async ({ sceneIndex, variantIndex }: { sceneIndex: number; variantIndex: number }) => {
      const res = await apiRequest("POST", `/api/zvezdy/projects/${projectId}/select-mj-variant`, { sceneIndex, variantIndex });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects", projectId] });
      refetchProject();
    },
    onError: (e: any) => toast({ title: "Ошибка выбора варианта", description: e.message, variant: "destructive" }),
  });

  const analyzeImagesMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/zvezdy/projects/${projectId}/analyze-images`);
      return res.json();
    },
    onSuccess: (data: any) => {
      toast({ title: "Анализ завершён", description: `${data.frameCount} кадров обновлены` });
      refetchProject();
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects", projectId] });
    },
    onError: (e: any) => toast({ title: "Ошибка анализа", description: e.message, variant: "destructive" }),
  });

  const generateVideosMutation = useMutation({
    mutationFn: async (forceRegenerate?: boolean) => {
      const res = await apiRequest("POST", `/api/zvezdy/projects/${projectId}/generate-videos`, { forceRegenerate: forceRegenerate || false });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Анимация начата" });
      refetchProject();
    },
    onError: (e: any) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  const [regenVideoScenes, setRegenVideoScenes] = useState<Set<number>>(new Set());
  const [regenAllVideosLoading, setRegenAllVideosLoading] = useState(false);
  const [uploadingVideoFrames, setUploadingVideoFrames] = useState<Set<number>>(new Set());

  const handleUploadZvezdyVideo = async (sceneIndex: number, file?: File) => {
    if (!projectId || !file) return;
    setUploadingVideoFrames(prev => new Set(prev).add(sceneIndex));
    try {
      const formData = new FormData();
      formData.append("sceneIndex", String(sceneIndex));
      formData.append("video", file);
      const res = await fetch(`/api/zvezdy/projects/${projectId}/upload-frame-video`, { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Ошибка загрузки");
      await refetchProject();
      toast({ title: `Видео сцены ${sceneIndex + 1} загружено` });
    } catch (err: any) {
      toast({ title: "Ошибка загрузки видео", description: err.message, variant: "destructive" });
    } finally {
      setUploadingVideoFrames(prev => { const n = new Set(prev); n.delete(sceneIndex); return n; });
    }
  };

  const regenAllFailedVideos = async () => {
    if (!projectId || regenAllVideosLoading) return;
    const vids = ((project?.videos as string[]) || []);
    const failedIndices = vids.map((url, i) => ({ url, i })).filter(({ url }) => !url || url.startsWith("error:")).map(f => f.i);
    if (failedIndices.length === 0) return;
    setRegenAllVideosLoading(true);
    setRegenVideoScenes(new Set(failedIndices));
    let done = 0;
    for (const i of failedIndices) {
      try {
        const res = await fetch(`/api/zvezdy/projects/${projectId}/regenerate-video/${i}`, { method: "POST" });
        if (res.ok) done++;
      } catch {}
      setRegenVideoScenes(prev => { const s = new Set(prev); s.delete(i); return s; });
    }
    await refetchProject();
    toast({ title: `Готово: ${done}/${failedIndices.length} видео перегенерировано` });
    setRegenAllVideosLoading(false);
  };

  const regenSingleVideo = async (sceneIndex: number) => {
    setRegenVideoScenes(prev => new Set(prev).add(sceneIndex));
    const stopRegen = () => setRegenVideoScenes(prev => { const s = new Set(prev); s.delete(sceneIndex); return s; });
    try {
      const res = await fetch(`/api/zvezdy/projects/${projectId}/regenerate-video/${sceneIndex}`, { method: "POST" });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Ошибка");
      }
      toast({ title: `Сцена ${sceneIndex + 1}: переген запущен` });
      const originalUrl = ((project?.videos as string[]) || [])[sceneIndex] || "";
      const start = Date.now();
      const interval = setInterval(async () => {
        const result = await refetchProject();
        const newVideos = (result?.data as any)?.videos as string[] || [];
        const newUrl = newVideos[sceneIndex] || "";
        const isDone = newUrl !== originalUrl && newUrl && !newUrl.startsWith("error:");
        const isFailed = newUrl !== originalUrl && newUrl.startsWith("error:");
        const timedOut = Date.now() - start > 5 * 60 * 1000;
        if (isDone || isFailed || timedOut) {
          clearInterval(interval);
          stopRegen();
          if (isDone) toast({ title: `Сцена ${sceneIndex + 1} перегенерирована` });
          else if (isFailed) toast({ title: `Сцена ${sceneIndex + 1}: ошибка`, variant: "destructive" });
        }
      }, 4000);
    } catch (e: any) {
      toast({ title: "Ошибка", description: e.message, variant: "destructive" });
      stopRegen();
    }
  };

  const assembleMutation = useMutation({
    mutationFn: async () => {
      const formData = new FormData();
      if (assembleAudioFile) formData.append("audio", assembleAudioFile);
      const res = await fetch(`/api/zvezdy/projects/${projectId}/assemble`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Ошибка сборки");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Сборка видео начата" });
      refetchProject();
    },
    onError: (e: any) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  const reassembleQuickMutation = useMutation({
    mutationFn: async () => {
      const formData = new FormData();
      if (reassembleAudioFile) formData.append("audio", reassembleAudioFile);
      const res = await fetch(`/api/zvezdy/projects/${projectId}/reassemble-quick`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Ошибка пересборки");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Пересборка запущена", description: "Анализ таймингов + сборка без перегенерации клипов" });
      setReassembleAudioFile(null);
      refetchProject();
    },
    onError: (e: any) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  const regenerateScenarioMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/zvezdy/projects/${projectId}/generate-scenario`, {});
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Сценарий обновлён" });
      refetchProject();
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects", projectId] });
    },
    onError: (e: any) => toast({ title: "Ошибка", description: e.message, variant: "destructive" }),
  });

  const saveScenarioMutation = useMutation({
    mutationFn: async () => {
      const edits = Object.entries(scenarioDrafts).map(([idx, text]) => ({ index: parseInt(idx), voiceover_text: text }));
      const res = await apiRequest("PUT", `/api/zvezdy/projects/${projectId}/update-scenario`, { scenes: edits });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects", projectId] });
      setScenarioEditMode(false);
      setScenarioDrafts({});
      toast({ title: "Текст озвучки сохранён", duration: 2000 });
    },
    onError: (e: any) => toast({ title: "Ошибка сохранения", description: e.message, variant: "destructive" }),
  });

  const pasteScenarioMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/zvezdy/projects/${projectId}/paste-scenario`, { text: scenarioPasteText });
      return res.json();
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects", projectId] });
      setScenarioPasteMode(false);
      setScenarioPasteText("");
      toast({ title: `Текст разбит на ${data.scenesCount} сцен`, duration: 2000 });
    },
    onError: (e: any) => toast({ title: "Ошибка вставки", description: e.message, variant: "destructive" }),
  });

  const handleGeneratePrompts = async () => {
    setGeneratingPrompts(true);
    try {
      const res = await apiRequest("POST", `/api/zvezdy/projects/${projectId}/generate-frame-prompts`, {});
      const data = await res.json();
      if (!data.success) throw new Error(data.message);
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects", projectId] });
      toast({ title: "Промпты по озвучке созданы!", description: `${data.frameCount} кадров обновлены` });
    } catch (err: any) {
      toast({ title: "Ошибка генерации промптов", description: err.message, variant: "destructive" });
    } finally {
      setGeneratingPrompts(false);
    }
  };

  const uploadPhotoMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("photo", file);
      const res = await fetch(`/api/zvezdy/projects/${projectId}/upload-celebrity-photo`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Ошибка загрузки");
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Фото обновлено — теперь оно будет референсом при генерации кадров" });
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects", projectId] });
      refetchProject();
    },
    onError: (e: any) => toast({ title: "Ошибка загрузки фото", description: e.message, variant: "destructive" }),
  });

  const generateSingleImage = async (sceneIndex: number) => {
    setGeneratingSingleIdx(sceneIndex);
    try {
      const res = await apiRequest("POST", `/api/zvezdy/projects/${projectId}/generate-single-image`, { sceneIndex });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Ошибка генерации");
      toast({ title: `Кадр ${sceneIndex + 1} сгенерирован`, duration: 2000 });
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects", projectId] });
      refetchProject();
    } catch (e: any) {
      toast({ title: "Ошибка", description: e.message, variant: "destructive" });
    } finally {
      setGeneratingSingleIdx(null);
    }
  };

  const uploadSceneImage = async (sceneIndex: number, file: File) => {
    setUploadingSceneIdx(sceneIndex);
    try {
      const formData = new FormData();
      formData.append("image", file);
      formData.append("sceneIndex", String(sceneIndex));
      const res = await fetch(`/api/zvezdy/projects/${projectId}/upload-scene-image`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Ошибка загрузки");
      toast({ title: `Кадр ${sceneIndex + 1} загружен`, duration: 2000 });
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects", projectId] });
      refetchProject();
    } catch (e: any) {
      toast({ title: "Ошибка загрузки", description: e.message, variant: "destructive" });
    } finally {
      setUploadingSceneIdx(null);
      if (sceneFileInputRef.current) sceneFileInputRef.current.value = "";
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="p-6 text-center">
        <AlertCircle className="h-12 w-12 text-muted-foreground mx-auto mb-3" />
        <h2 className="text-lg font-semibold">Проект не найден</h2>
      </div>
    );
  }

  const scenario = project.scenario as any;
  const scenes = scenario?.scenes || [];
  const timings = project.timings as any;
  const timingFrames = timings?.frames || [];
  const images = (project.images as string[]) || [];
  const mjVariants = (project.mjVariants as Record<string, string[]>) || {};
  const videos = (project.videos as string[]) || [];
  const hasTimings = project.status !== "scenario_ready" && project.status !== "draft";
  const promptsGenerated = !!(timings?.promptsGenerated && timingFrames.length > 0 && timingFrames[0]?.image_prompt);
  // Total images = max of timing frames (AssemblyAI sentences) and scenario scenes
  const totalImagesCount = timingFrames.length > 0
    ? Math.max(timingFrames.length, scenes.length)
    : scenes.length;
  const isValidUrl = (u: string | null | undefined) => !!(u && (u.startsWith("http") || u.startsWith("/api/")));
  const hasImages = images.some(isValidUrl);
  const hasVideos = videos.some(isValidUrl);
  const hasAudioSaved = !!project.audio;
  const statusLabel = STATUS_LABELS[project.status] || project.status;

  // Full voiceover text for copying to ElevenLabs
  const voiceoverText = scenes.map((s: any) => s.voiceover_text || "").filter(Boolean).join(" ");

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <Star className="h-5 w-5 text-primary shrink-0" />
            <span className="text-xs text-muted-foreground">Проект #{project.id}</span>
            <Badge variant="secondary" className="text-xs">{statusLabel}</Badge>
          </div>
          <h1 className="text-xl font-bold leading-tight">{project.topic}</h1>
          {project.celebrityName && (
            <div className="flex items-center gap-1.5 mt-1">
              <User className="h-3.5 w-3.5 text-primary" />
              <span className="text-sm text-primary font-medium">{project.celebrityName}</span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="relative group">
            {project.celebrityPhotoUrl ? (
              <img
                src={project.celebrityPhotoUrl}
                alt={project.celebrityName || "Celebrity"}
                className="w-20 h-20 rounded-xl object-cover object-top border border-border/60"
              />
            ) : (
              <div className="w-20 h-20 rounded-xl bg-muted/40 border border-border/60 flex items-center justify-center">
                <User className="h-8 w-8 text-muted-foreground" />
              </div>
            )}
            <button
              className="absolute inset-0 rounded-xl bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer"
              onClick={() => photoUploadRef.current?.click()}
              title="Загрузить своё фото"
              data-testid="button-zvezdy-upload-photo-overlay"
            >
              {uploadPhotoMutation.isPending ? (
                <Loader2 className="h-5 w-5 text-white animate-spin" />
              ) : (
                <Camera className="h-5 w-5 text-white" />
              )}
            </button>
          </div>
          <Button
            variant={project.celebrityPhotoUrl ? "outline" : "default"}
            size="sm"
            className={project.celebrityPhotoUrl ? "h-8 text-xs" : "h-9 text-xs bg-primary"}
            onClick={() => photoUploadRef.current?.click()}
            disabled={uploadPhotoMutation.isPending}
            data-testid="button-zvezdy-upload-photo"
          >
            {uploadPhotoMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5 mr-1.5" />
            )}
            {project.celebrityPhotoUrl ? "Заменить фото" : "Загрузить фото"}
          </Button>
          <input
            ref={photoUploadRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={e => {
              const file = e.target.files?.[0];
              if (file) uploadPhotoMutation.mutate(file);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {/* Progress indicator when generating */}
      {isGenerating && prodStatus && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              <span className="text-sm font-medium">{prodStatus.currentStep || "Работает..."}</span>
            </div>
            <Progress value={prodStatus.progress || 0} className="h-2" />
            <div className="text-xs text-muted-foreground mt-1">
              {prodStatus.progress || 0}%
              {prodStatus.estimatedTime ? ` · ~${prodStatus.estimatedTime} мин` : ""}
            </div>
            {prodStatus.error && (
              <div className="text-xs text-red-400 mt-2">{prodStatus.error}</div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Scenario generating / error banner */}
      {!scenario && project.status === "draft" && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="p-4 flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-primary shrink-0" />
            <div>
              <p className="text-sm font-medium">Claude генерирует сценарий...</p>
              <p className="text-xs text-muted-foreground mt-0.5">Обычно 20–40 секунд. Страница обновится автоматически.</p>
            </div>
          </CardContent>
        </Card>
      )}
      {!scenario && project.status === "error" && (
        <Card className="border-red-500/30 bg-red-500/5">
          <CardContent className="p-4 flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-red-400 shrink-0" />
            <div className="flex-1">
              <p className="text-sm font-medium text-red-400">Ошибка генерации сценария</p>
              <p className="text-xs text-muted-foreground mt-0.5">Claude не смог создать сценарий. Попробуйте ещё раз.</p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => regenerateScenarioMutation.mutate()}
              disabled={regenerateScenarioMutation.isPending}
              data-testid="button-zvezdy-retry-scenario"
            >
              {regenerateScenarioMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3 mr-1" />}
              {regenerateScenarioMutation.isPending ? "Генерирую..." : "Попробовать снова"}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Scenario */}
      {scenario && (
        <Card className="border-border/60">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold flex items-center justify-between">
              <button
                className="flex items-center gap-1.5 hover:text-primary transition-colors"
                onClick={() => { setScenarioExpanded(!scenarioExpanded); setScenarioEditMode(false); setScenarioPasteMode(false); }}
                data-testid="button-zvezdy-toggle-scenario"
              >
                <ChevronDown className={`h-4 w-4 transition-transform ${scenarioExpanded ? "rotate-0" : "-rotate-90"}`} />
                Текст озвучки ({scenes.length} сцен)
              </button>
              <div className="flex items-center gap-2">
                {scenarioExpanded && !scenarioEditMode && !scenarioPasteMode && (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => setShowPrompts(!showPrompts)} title={showPrompts ? "Скрыть промпты" : "Показать промпты"} data-testid="button-zvezdy-toggle-prompts">
                      <FileText className="h-3.5 w-3.5" />
                    </Button>
                    <button
                      onClick={() => regenerateScenarioMutation.mutate()}
                      disabled={regenerateScenarioMutation.isPending || isGenerating}
                      className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors disabled:opacity-40"
                      data-testid="button-zvezdy-regenerate-scenario"
                    >
                      <RefreshCw className={`h-3 w-3 ${regenerateScenarioMutation.isPending ? "animate-spin" : ""}`} />
                      {regenerateScenarioMutation.isPending ? "Генерирую..." : "Перегенерировать"}
                    </button>
                    <button
                      onClick={() => { setScenarioPasteMode(true); setScenarioExpanded(true); }}
                      className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors"
                      data-testid="button-zvezdy-paste-scenario"
                    >
                      <ClipboardPaste className="h-3 w-3" />
                      Вставить текст
                    </button>
                    <button
                      onClick={() => {
                        const init: Record<number, string> = {};
                        scenes.forEach((s: any, i: number) => { init[i] = s.voiceover_text || ""; });
                        setScenarioDrafts(init);
                        setScenarioEditMode(true);
                        setScenarioExpanded(true);
                      }}
                      className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors"
                      data-testid="button-zvezdy-edit-scenario"
                    >
                      <Pencil className="h-3 w-3" />
                      Редактировать
                    </button>
                  </>
                )}
                {scenarioExpanded && scenarioEditMode && (
                  <div className="flex items-center gap-2">
                    <button onClick={() => { setScenarioEditMode(false); setScenarioDrafts({}); }} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors" data-testid="button-zvezdy-cancel-edit">
                      <X className="h-3 w-3" />Отмена
                    </button>
                    <button
                      onClick={() => saveScenarioMutation.mutate()}
                      disabled={saveScenarioMutation.isPending}
                      className="flex items-center gap-1 text-xs text-primary hover:text-primary/80 font-medium transition-colors"
                      data-testid="button-zvezdy-save-scenario"
                    >
                      <Save className="h-3 w-3" />
                      {saveScenarioMutation.isPending ? "Сохраняю..." : "Сохранить"}
                    </button>
                  </div>
                )}
                {scenarioExpanded && scenarioPasteMode && (
                  <div className="flex items-center gap-2">
                    <button onClick={() => { setScenarioPasteMode(false); setScenarioPasteText(""); }} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors" data-testid="button-zvezdy-cancel-paste">
                      <X className="h-3 w-3" />Отмена
                    </button>
                    <button
                      onClick={() => pasteScenarioMutation.mutate()}
                      disabled={pasteScenarioMutation.isPending || scenarioPasteText.split(/\n\s*\n/).filter(p => p.trim()).length === 0}
                      className="flex items-center gap-1 text-xs text-primary hover:text-primary/80 font-medium transition-colors disabled:opacity-40"
                      data-testid="button-zvezdy-apply-paste"
                    >
                      <Check className="h-3 w-3" />
                      {pasteScenarioMutation.isPending ? "Применяю..." : `Применить${scenarioPasteText.split(/\n\s*\n/).filter(p => p.trim()).length > 0 ? ` (${scenarioPasteText.split(/\n\s*\n/).filter(p => p.trim()).length} сцен)` : ""}`}
                    </button>
                  </div>
                )}
              </div>
            </CardTitle>
          </CardHeader>

          {scenarioExpanded && scenarioPasteMode && (
            <CardContent className="pt-0">
              <div className="flex flex-col gap-3">
                <p className="text-xs text-muted-foreground">
                  Вставь текст целиком. Каждый абзац (разделённый пустой строкой) станет отдельной сценой.
                </p>
                <textarea
                  className="w-full text-sm leading-relaxed bg-muted/30 border border-border rounded-md px-3 py-2 resize-none focus:outline-none focus:ring-1 focus:ring-primary min-h-[200px] font-mono"
                  placeholder={"Первый абзац — первая сцена.\n\nВторой абзац — вторая сцена.\n\nТретий абзац — третья сцена."}
                  value={scenarioPasteText}
                  onChange={e => setScenarioPasteText(e.target.value)}
                  data-testid="textarea-zvezdy-paste-scenario"
                />
                {(() => {
                  const preview = scenarioPasteText.split(/\n\s*\n/).map(p => p.replace(/\n/g, " ").trim()).filter(p => p.length > 0);
                  return preview.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      <p className="text-xs text-muted-foreground font-medium">Предпросмотр ({preview.length} сцен):</p>
                      {preview.map((p, i) => (
                        <div key={i} className="flex gap-2 items-start">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/20 text-[9px] font-bold text-primary mt-0.5">{i + 1}</span>
                          <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">{p}</p>
                        </div>
                      ))}
                    </div>
                  ) : null;
                })()}
              </div>
            </CardContent>
          )}

          {scenarioExpanded && !scenarioPasteMode && (
            <CardContent className="pt-0">
              <div className="space-y-3">
                {scenes.map((scene: any, i: number) => (
                  <div key={i} className="p-3 rounded-lg bg-muted/30 border border-border/40">
                    <div className="flex items-center gap-2 mb-1.5">
                      <Badge variant="outline" className="text-xs">Кадр {i + 1}</Badge>
                      <span className="text-xs text-muted-foreground">{scene.duration}с</span>
                      {timingFrames[i] && (
                        <span className="text-xs text-primary">→ {timingFrames[i].duration?.toFixed(1)}с (AssemblyAI)</span>
                      )}
                    </div>
                    {scenarioEditMode ? (
                      <textarea
                        className="w-full text-sm leading-relaxed bg-muted/30 border border-border rounded-md px-2 py-1 resize-none focus:outline-none focus:ring-1 focus:ring-primary min-h-[60px]"
                        value={scenarioDrafts[i] ?? scene.voiceover_text}
                        onChange={e => setScenarioDrafts(prev => ({ ...prev, [i]: e.target.value }))}
                        data-testid={`textarea-zvezdy-scene-${i}`}
                      />
                    ) : (
                      <p className="text-sm">{scene.voiceover_text}</p>
                    )}
                    {!scenarioEditMode && showPrompts && (
                      <div className="mt-2 space-y-1.5">
                        {scene.image_prompt && (
                          <div className="rounded bg-primary/5 border border-primary/20 p-2">
                            <div className="text-xs font-medium text-primary mb-0.5">Промпт изображения</div>
                            <p className="text-xs text-muted-foreground leading-relaxed">{scene.image_prompt}</p>
                          </div>
                        )}
                        {scene.animation_prompt && (
                          <div className="rounded bg-violet-500/5 border border-violet-500/20 p-2">
                            <div className="text-xs font-medium text-violet-400 mb-0.5">Промпт анимации</div>
                            <p className="text-xs text-muted-foreground leading-relaxed">{scene.animation_prompt}</p>
                          </div>
                        )}
                      </div>
                    )}
                    {!scenarioEditMode && !showPrompts && scene.image_prompt && (
                      <p className="text-xs text-muted-foreground mt-1 line-clamp-1 italic">{scene.image_prompt}</p>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          )}
        </Card>
      )}

      {/* Timings — upload audio */}
      <Card className={`border-border/60 ${project.status === "scenario_ready" ? "border-primary/40" : ""}`}>
        <CardContent className="p-4">
          {/* Header */}
          <div className="flex items-center gap-3 mb-4">
            <div className={`flex h-10 w-10 items-center justify-center rounded-full ${hasTimings ? "bg-green-500/20" : "bg-primary/10"}`}>
              <Mic className={`h-5 w-5 ${hasTimings ? "text-green-400" : "text-primary"}`} />
            </div>
            <div>
              <p className="text-sm font-semibold">Обработка таймингов</p>
              <p className="text-xs text-muted-foreground">
                {hasTimings ? "Аудио проанализировано — тайминги готовы" : "Озвучьте сценарий в 11Labs, скачайте MP3 и загрузите сюда"}
              </p>
            </div>
          </div>

          {/* Upload section (no audio yet) */}
          {!hasAudioSaved && !timingsAudioFile && (
            <div className="space-y-3">
              <div className="rounded-lg bg-muted/30 border border-border/40 p-3 text-xs text-muted-foreground space-y-1">
                <p className="font-medium text-foreground">Инструкция:</p>
                <p>1. Скопируйте текст озвучки из сценария ниже</p>
                <p>2. Озвучьте в ElevenLabs своим голосом</p>
                <p>3. Скачайте MP3 файл</p>
                <p>4. Загрузите сюда для анализа таймингов</p>
              </div>
              <input ref={timingsAudioRef} type="file" accept="audio/*" className="hidden" onChange={e => setTimingsAudioFile(e.target.files?.[0] || null)} />
              <Button variant="outline" className="w-full" onClick={() => timingsAudioRef.current?.click()} data-testid="button-zvezdy-select-timings-audio">
                <Upload className="h-4 w-4 mr-2" />
                Загрузить MP3 из ElevenLabs
              </Button>
            </div>
          )}

          {/* Audio selected but not yet processed */}
          {(hasAudioSaved || timingsAudioFile) && !hasTimings && (
            <div className="space-y-3">
              <input ref={timingsAudioRef} type="file" accept="audio/*" className="hidden" onChange={e => setTimingsAudioFile(e.target.files?.[0] || null)} />
              <div className="flex items-center gap-2">
                <CheckCircle className="h-4 w-4 text-green-400 shrink-0" />
                <span className="text-sm text-green-400 truncate flex-1">
                  {timingsAudioFile ? timingsAudioFile.name : (project.audio ? project.audio.split("/").pop() : "Аудио загружено")}
                </span>
                <button onClick={() => timingsAudioRef.current?.click()} className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1" data-testid="button-zvezdy-reselect-audio">
                  <RefreshCw className="h-3 w-3" /> Заменить
                </button>
              </div>
              <Button
                className="w-full"
                onClick={() => timingsMutation.mutate()}
                disabled={timingsMutation.isPending}
                data-testid="button-zvezdy-analyze-timings"
              >
                {timingsMutation.isPending ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Анализирую...</> : <><Clock className="h-4 w-4 mr-2" />Обработать через AssemblyAI</>}
              </Button>
            </div>
          )}

          {/* Timings ready — summary */}
          {hasTimings && (
            <div className="space-y-4">
              <div className="rounded-lg bg-green-500/10 border border-green-500/30 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <CheckCircle2 className="h-5 w-5 text-green-500" />
                  <span className="text-sm font-semibold text-green-400">Тайминги готовы!</span>
                </div>
                <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                  <div>
                    <p className="text-xs text-muted-foreground">Общая длина</p>
                    <p className="font-semibold">{timings?.totalDuration ? `${Math.round(timings.totalDuration)} сек` : `${project.totalDuration || "?"} сек`}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Кадров</p>
                    <p className="font-semibold">{timingFrames.length}</p>
                  </div>
                  {timingFrames.length > 0 && (
                    <div>
                      <p className="text-xs text-muted-foreground">Сред. длина кадра</p>
                      <p className="font-semibold">
                        {(timingFrames.reduce((s: number, f: any) => s + (f.duration || 0), 0) / timingFrames.length).toFixed(2)} сек
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Table toggle + reanalyze + edit + replace audio */}
              <div className="flex items-center gap-3 flex-wrap">
                <input ref={timingsAudioRef} type="file" accept="audio/*" className="hidden" onChange={e => setTimingsAudioFile(e.target.files?.[0] || null)} />
                <button
                  onClick={() => setShowTimingsTable(!showTimingsTable)}
                  className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
                  data-testid="button-zvezdy-toggle-timings-table"
                >
                  {showTimingsTable ? <EyeOff className="h-4 w-4" /> : <Table className="h-4 w-4" />}
                  {showTimingsTable ? "Скрыть таблицу" : "Показать таблицу таймингов"}
                </button>
                <a href={`/api/zvezdy/projects/${projectId}/download-timings-csv`} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground" data-testid="link-zvezdy-download-csv">
                  <Download className="h-4 w-4" />
                  Скачать CSV
                </a>
                {!editingFrames ? (
                  <button
                    onClick={() => {
                      setEditedFrames(timingFrames.map((f: any) => ({ ...f })));
                      setEditingFrames(true);
                      setShowTimingsTable(true);
                    }}
                    className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
                    data-testid="button-zvezdy-edit-frames"
                  >
                    <Pencil className="h-4 w-4" />
                    Редактировать кадры
                  </button>
                ) : (
                  <>
                    <button
                      onClick={() => saveFramesMutation.mutate(editedFrames)}
                      disabled={saveFramesMutation.isPending}
                      className="flex items-center gap-2 text-sm text-green-400 hover:text-green-300 disabled:opacity-40"
                      data-testid="button-zvezdy-save-frames"
                    >
                      <Save className="h-4 w-4" />
                      {saveFramesMutation.isPending ? "Сохраняю..." : "Сохранить"}
                    </button>
                    <button
                      onClick={() => { setEditingFrames(false); setEditedFrames([]); }}
                      className="flex items-center gap-2 text-sm text-red-400 hover:text-red-300"
                      data-testid="button-zvezdy-cancel-edit"
                    >
                      <X className="h-4 w-4" />
                      Отмена
                    </button>
                  </>
                )}
                <button
                  onClick={() => reanalyzeMutation.mutate()}
                  disabled={reanalyzeMutation.isPending}
                  className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground ml-auto disabled:opacity-40"
                  data-testid="button-zvezdy-reanalyze-timings"
                >
                  <RefreshCw className={`h-4 w-4 ${reanalyzeMutation.isPending ? "animate-spin" : ""}`} />
                  Перепроверить
                </button>
              </div>

              {/* Timings table — view or edit mode */}
              {showTimingsTable && timingFrames.length > 0 && !editingFrames && (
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
                        {timingFrames.map((frame: any, i: number) => (
                          <tr key={i} className="border-b border-muted">
                            <td className="p-2 font-mono">{frame.frameNumber || i + 1}</td>
                            <td className="p-2 font-mono">{frame.start?.toFixed(1)}с</td>
                            <td className="p-2 font-mono">{frame.end?.toFixed(1)}с</td>
                            <td className="p-2 font-mono">{frame.duration?.toFixed(1)}с</td>
                            <td className="p-2 max-w-[280px] truncate">{frame.text}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </CardContent>
                </Card>
              )}

              {/* Edit mode table */}
              {showTimingsTable && editingFrames && editedFrames.length > 0 && (
                <Card className="border-primary/30">
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
                      <Pencil className="h-3 w-3" />
                      <span>Редактирование кадров — измени текст, объедини или раздели кадры</span>
                    </div>
                    <div className="space-y-2">
                      {editedFrames.map((frame: any, i: number) => (
                        <div key={i} className="flex items-start gap-2 group">
                          <span className="text-xs font-mono text-muted-foreground mt-2 w-5 shrink-0">{i + 1}</span>
                          <span className="text-xs font-mono text-muted-foreground mt-2 w-12 shrink-0">{frame.duration?.toFixed(1)}с</span>
                          <textarea
                            value={frame.text}
                            onChange={(e) => {
                              const updated = [...editedFrames];
                              updated[i] = { ...updated[i], text: e.target.value };
                              setEditedFrames(updated);
                            }}
                            className="flex-1 bg-muted/30 border border-border rounded px-2 py-1 text-xs resize-none min-h-[36px]"
                            rows={1}
                            data-testid={`input-frame-text-${i}`}
                          />
                          <div className="flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            {i < editedFrames.length - 1 && (
                              <button
                                onClick={() => {
                                  const updated = [...editedFrames];
                                  const merged = {
                                    ...updated[i],
                                    text: updated[i].text + " " + updated[i + 1].text,
                                    end: updated[i + 1].end,
                                    duration: parseFloat(((updated[i + 1].end || 0) - (updated[i].start || 0)).toFixed(2)),
                                  };
                                  updated.splice(i, 2, merged);
                                  setEditedFrames(updated);
                                }}
                                className="text-[10px] text-amber-400 hover:text-amber-300 whitespace-nowrap"
                                title="Объединить со следующим"
                                data-testid={`button-merge-frame-${i}`}
                              >
                                ↓ Склеить
                              </button>
                            )}
                            {frame.text.includes(",") || frame.text.includes(".") || frame.text.includes("—") ? (
                              <button
                                onClick={() => {
                                  const txt = frame.text;
                                  const splitMatch = txt.match(/^(.+?[,.:;—–])\s+(.+)$/);
                                  if (!splitMatch) return;
                                  const [, part1, part2] = splitMatch;
                                  const ratio = part1.split(/\s+/).length / txt.split(/\s+/).length;
                                  const midTime = (frame.start || 0) + (frame.duration || 0) * ratio;
                                  const updated = [...editedFrames];
                                  const f1 = { ...frame, text: part1, end: parseFloat(midTime.toFixed(2)), duration: parseFloat((midTime - (frame.start || 0)).toFixed(2)) };
                                  const f2 = { ...frame, text: part2, start: parseFloat(midTime.toFixed(2)), duration: parseFloat(((frame.end || 0) - midTime).toFixed(2)) };
                                  updated.splice(i, 1, f1, f2);
                                  setEditedFrames(updated);
                                }}
                                className="text-[10px] text-blue-400 hover:text-blue-300 whitespace-nowrap"
                                title="Разделить на два кадра"
                                data-testid={`button-split-frame-${i}`}
                              >
                                ✂ Разрезать
                              </button>
                            ) : null}
                            {editedFrames.length > 2 && (
                              <button
                                onClick={() => {
                                  const updated = editedFrames.filter((_: any, fi: number) => fi !== i);
                                  setEditedFrames(updated);
                                }}
                                className="text-[10px] text-red-400 hover:text-red-300 whitespace-nowrap"
                                title="Удалить кадр"
                                data-testid={`button-delete-frame-${i}`}
                              >
                                ✕ Удалить
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {editedFrames.length} кадров | Сред. длина: {(editedFrames.reduce((s: number, f: any) => s + (f.duration || 0), 0) / editedFrames.length).toFixed(1)}с
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Generate prompts from voiceover */}
              <Card className={promptsGenerated ? "border-green-500/30 bg-green-500/5" : ""}>
                <CardContent className="p-4 flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    {promptsGenerated ? <CheckCircle2 className="h-4 w-4 text-green-500" /> : <Wand2 className="h-4 w-4 text-primary" />}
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
                      data-testid="button-zvezdy-generate-prompts"
                    >
                      {generatingPrompts ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Генерирую промпты...</> : <><Wand2 className="h-4 w-4 mr-2" />Создать промпты по озвучке (Claude AI)</>}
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
                    Без этого шага изображения генерируются по сценарию, а не по реальному тексту аудио — кадры могут не совпасть с тем, что звучит на записи.
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Step 2: Generate Images */}
      <Card className={`border-border/60 ${project.status === "timings_ready" ? "border-primary/40" : ""}`}>
        <CardContent className="p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                hasImages ? "bg-green-500/20 text-green-400" : "bg-muted/40 text-muted-foreground"
              }`}>
                {hasImages ? <CheckCircle className="h-4 w-4" /> : "2"}
              </div>
              <div>
                <span className="text-sm font-medium">Генерация изображений</span>
                {project.imageGenerator === "nano_banana" && project.celebrityPhotoUrl && (
                  <div className="text-xs text-muted-foreground">С фото {project.celebrityName} как референс</div>
                )}
              </div>
            </div>
            <div className="flex gap-2 items-center">
              {(hasTimings || hasImages) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs h-7 px-2"
                  onClick={() => setShowImagePrompts(p => !p)}
                  data-testid="button-zvezdy-toggle-image-prompts"
                >
                  {showImagePrompts ? "Скрыть промпты" : "Показать промпты"}
                </Button>
              )}
              {hasImages && project.status !== "images_generating" && (
                <Button
                  onClick={() => generateImagesMutation.mutate(true)}
                  disabled={generateImagesMutation.isPending || isGenerating}
                  size="sm"
                  variant="outline"
                  data-testid="button-zvezdy-regenerate-all-images"
                  title="Удалить все кадры и пересоздать с нуля"
                >
                  <RefreshCw className="h-3 w-3 mr-1.5" />Все заново
                </Button>
              )}
              {project.status === "images_generating" ? (
                <>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => cancelImagesMutation.mutate()}
                    disabled={cancelImagesMutation.isPending}
                    data-testid="button-zvezdy-cancel-images"
                  >
                    {cancelImagesMutation.isPending ? (
                      <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                    ) : (
                      <X className="h-3 w-3 mr-1.5" />
                    )}
                    Остановить
                  </Button>
                  <Button size="sm" disabled data-testid="button-zvezdy-generate-images">
                    <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />Генерирую...
                  </Button>
                </>
              ) : (
                <Button
                  onClick={() => generateImagesMutation.mutate(false)}
                  disabled={generateImagesMutation.isPending || isGenerating || !scenario || !hasTimings}
                  size="sm"
                  data-testid="button-zvezdy-generate-images"
                >
                  {hasImages ? (
                    <><RefreshCw className="h-3 w-3 mr-1.5" />Заново (сбои)</>
                  ) : (
                    <><ImageIcon className="h-3 w-3 mr-1.5" />Сгенерировать все</>
                  )}
                </Button>
              )}
            </div>
          </div>

          {!hasTimings && !hasImages && (
            <p className="text-xs text-muted-foreground">Сначала выполните анализ таймингов (шаг 1)</p>
          )}

          {/* Scene list with prompts and per-scene generation */}
          {showImagePrompts && (hasTimings || hasImages) && (
            <div className="flex flex-col gap-3 mb-4">
              {/* Hidden shared file input for scene uploads */}
              <input
                ref={sceneFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                data-testid="input-zvezdy-scene-upload"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  const idx = sceneFileInputRef.current?.dataset?.sceneIdx;
                  if (file && idx !== undefined) {
                    uploadSceneImage(parseInt(idx), file);
                  }
                }}
              />
              {Array.from({ length: totalImagesCount }, (_, i) => {
                const scene = scenes[i];
                const timingFrame = timingFrames[i];
                const imageUrl = images[i];
                const hasImg = isValidUrl(imageUrl);
                const hasErr = imageUrl?.startsWith("error:");
                const isGeneratingThis = generatingSingleIdx === i;
                const isUploadingThis = uploadingSceneIdx === i;
                // Use timing frame prompt if prompts have been generated, else scenario scene prompt
                const prompt = (promptsGenerated && timingFrame?.image_prompt)
                  ? timingFrame.image_prompt
                  : (scene?.image_prompt || "");
                // Voiceover: prefer AssemblyAI sentence text, fall back to scenario text
                const voiceText = timingFrame?.text || scene?.voiceover_text || "";
                return (
                  <div key={i} className="flex gap-3 p-3 rounded-lg bg-muted/20 border border-border/40">
                    {/* Thumbnail */}
                    <div className="shrink-0 w-12 aspect-[9/16] rounded overflow-hidden bg-muted/40 border border-border/40 flex items-center justify-center">
                      {hasImg ? (
                        <img src={imageUrl} alt={`Scene ${i + 1}`} className="w-full h-full object-cover" />
                      ) : hasErr ? (
                        <AlertCircle className="h-4 w-4 text-red-400" />
                      ) : isGeneratingThis || isUploadingThis ? (
                        <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
                      ) : (
                        <span className="text-[10px] text-muted-foreground font-bold">{i + 1}</span>
                      )}
                    </div>
                    {/* Prompt + action */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground mb-1">Кадр {i + 1}</span>
                        <div className="flex gap-1 shrink-0">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-xs"
                            title="Загрузить своё изображение"
                            onClick={() => {
                              if (sceneFileInputRef.current) {
                                sceneFileInputRef.current.dataset.sceneIdx = String(i);
                                sceneFileInputRef.current.click();
                              }
                            }}
                            disabled={isUploadingThis || uploadingSceneIdx !== null || generatingSingleIdx !== null || isGenerating}
                            data-testid={`button-zvezdy-upload-scene-${i}`}
                          >
                            {isUploadingThis ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
                          </Button>
                          <Button
                            size="sm"
                            variant={hasImg ? "outline" : "default"}
                            className="h-6 px-2 text-xs"
                            onClick={() => generateSingleImage(i)}
                            disabled={isGeneratingThis || generatingSingleIdx !== null || uploadingSceneIdx !== null || isGenerating}
                            data-testid={`button-zvezdy-gen-single-${i}`}
                          >
                            {isGeneratingThis ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <><ImageIcon className="h-3 w-3 mr-1" />{hasImg ? "Перегенерировать" : "Генерировать"}</>
                            )}
                          </Button>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed break-words">{prompt || <span className="italic opacity-50">промпт не задан</span>}</p>
                      {voiceText && (
                        <p className="text-xs text-foreground/60 mt-1 line-clamp-1">"{voiceText}"</p>
                      )}
                      {/* MJ variant picker */}
                      {mjVariants[String(i)] && mjVariants[String(i)].length > 1 && (
                        <div className="mt-2">
                          <p className="text-[10px] text-muted-foreground mb-1">Варианты Midjourney — выберите лучший:</p>
                          <div className="flex gap-1">
                            {mjVariants[String(i)].map((varUrl: string, vi: number) => {
                              const isSelected = images[i] === varUrl;
                              return (
                                <button
                                  key={vi}
                                  onClick={() => selectVariantMutation.mutate({ sceneIndex: i, variantIndex: vi })}
                                  disabled={selectVariantMutation.isPending}
                                  data-testid={`button-zvezdy-mj-variant-${i}-${vi}`}
                                  className={`relative w-10 aspect-[9/16] rounded overflow-hidden border-2 transition-all ${
                                    isSelected
                                      ? "border-purple-500 ring-1 ring-purple-500"
                                      : "border-border/40 hover:border-purple-400 opacity-70 hover:opacity-100"
                                  }`}
                                  title={`Вариант ${vi + 1}${isSelected ? " (выбран)" : ""}`}
                                >
                                  <img src={varUrl} alt={`Вариант ${vi + 1}`} className="w-full h-full object-cover" />
                                  {isSelected && (
                                    <div className="absolute inset-0 flex items-center justify-center bg-purple-500/20">
                                      <span className="text-[8px] text-white font-bold bg-purple-500 rounded px-0.5">✓</span>
                                    </div>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {hasImages && !showImagePrompts && (
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
              {images.map((url, i) => (
                isValidUrl(url) ? (
                  <div key={i} className="relative aspect-[9/16] rounded overflow-hidden bg-muted/30 group">
                    <img src={url} alt={`Scene ${i + 1}`} className="w-full h-full object-cover" />
                    <div className="absolute bottom-0 left-0 right-0 bg-black/60 text-white text-xs text-center py-0.5">
                      {i + 1}
                    </div>
                    <button
                      className="absolute inset-0 opacity-0 group-hover:opacity-100 bg-black/40 flex items-center justify-center transition-opacity"
                      onClick={() => { setShowImagePrompts(true); }}
                      title="Показать промпты и перегенерировать"
                    >
                      <RefreshCw className="h-5 w-5 text-white" />
                    </button>
                  </div>
                ) : (
                  <div key={i} className="aspect-[9/16] rounded bg-muted/30 flex items-center justify-center">
                    {url?.startsWith("error:") ? (
                      <AlertCircle className="h-4 w-4 text-red-400" />
                    ) : (
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    )}
                  </div>
                )
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Image Gallery between step 2 and step 3 */}
      {hasImages && (
        <Card className="border-border/60">
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-muted-foreground">Просмотр изображений ({images.filter(isValidUrl).length}/{images.length})</span>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
              {images.map((url, i) => (
                isValidUrl(url) ? (
                  <button
                    key={i}
                    className="relative aspect-[9/16] rounded overflow-hidden bg-muted/30 group cursor-pointer focus:outline-none"
                    onClick={() => setLightboxIdx(i)}
                    data-testid={`img-gallery-zvezdy-${i}`}
                    title={`Сцена ${i + 1}${mjVariants[String(i)]?.length > 1 ? " — есть 4 варианта MJ, нажмите выбрать" : " — нажмите для просмотра"}`}
                  >
                    <img src={url} alt={`Scene ${i + 1}`} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200" />
                    <div className="absolute bottom-0 left-0 right-0 bg-black/70 text-white text-[10px] text-center py-0.5 font-bold">{i + 1}</div>
                    {mjVariants[String(i)]?.length > 1 && (
                      <div className="absolute top-1 right-1 bg-purple-600/90 text-white text-[8px] font-bold px-1 py-0.5 rounded">MJ×4</div>
                    )}
                    <div className="absolute inset-0 opacity-0 group-hover:opacity-100 bg-black/30 flex items-center justify-center transition-opacity">
                      <span className="text-white text-xs bg-black/60 px-1.5 py-0.5 rounded">
                        {mjVariants[String(i)]?.length > 1 ? "выбрать вариант" : "🔍"}
                      </span>
                    </div>
                  </button>
                ) : (
                  <div key={i} className="aspect-[9/16] rounded bg-muted/20 flex items-center justify-center border border-border/30">
                    {url?.startsWith("error:") ? (
                      <AlertCircle className="h-4 w-4 text-red-400/50" />
                    ) : (
                      <span className="text-[10px] text-muted-foreground/50">{i + 1}</span>
                    )}
                  </div>
                )
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Lightbox overlay */}
      {lightboxIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center"
          onClick={() => setLightboxIdx(null)}
          data-testid="lightbox-overlay"
        >
          <button
            className="absolute top-4 right-4 text-white/80 hover:text-white bg-black/40 rounded-full p-2"
            onClick={() => setLightboxIdx(null)}
            data-testid="button-lightbox-close"
          >
            <X className="h-6 w-6" />
          </button>
          {lightboxIdx > 0 && (
            <button
              className="absolute left-4 top-1/2 -translate-y-1/2 text-white/80 hover:text-white bg-black/40 rounded-full p-2"
              onClick={(e) => { e.stopPropagation(); setLightboxIdx(i => i !== null ? Math.max(0, i - 1) : null); }}
              data-testid="button-lightbox-prev"
            >
              <ChevronUp className="h-6 w-6 rotate-[-90deg]" />
            </button>
          )}
          {lightboxIdx < images.length - 1 && (
            <button
              className="absolute right-4 top-1/2 -translate-y-1/2 text-white/80 hover:text-white bg-black/40 rounded-full p-2"
              onClick={(e) => { e.stopPropagation(); setLightboxIdx(i => i !== null ? Math.min(images.length - 1, i + 1) : null); }}
              data-testid="button-lightbox-next"
            >
              <ChevronUp className="h-6 w-6 rotate-90" />
            </button>
          )}
          <div className="flex flex-col items-center gap-3 max-h-screen p-4 overflow-y-auto" onClick={e => e.stopPropagation()}>
            <img
              src={images[lightboxIdx]}
              alt={`Scene ${lightboxIdx + 1}`}
              className="max-h-[72vh] max-w-[90vw] object-contain rounded-lg shadow-2xl"
            />
            <div className="text-white/70 text-sm text-center">
              Сцена {lightboxIdx + 1} из {images.length}
              {scenes[lightboxIdx]?.voiceover_text && (
                <span className="block text-center text-white/50 text-xs mt-1 max-w-md">"{scenes[lightboxIdx].voiceover_text}"</span>
              )}
            </div>
            {/* MJ variant picker inside lightbox */}
            {mjVariants[String(lightboxIdx)] && mjVariants[String(lightboxIdx)].length > 1 && (
              <div className="flex flex-col items-center gap-2" data-testid="lightbox-mj-variants">
                <p className="text-white/50 text-xs">Варианты Midjourney — выберите лучший:</p>
                <div className="flex gap-2">
                  {mjVariants[String(lightboxIdx)].map((varUrl: string, vi: number) => {
                    const isSelected = images[lightboxIdx] === varUrl;
                    return (
                      <button
                        key={vi}
                        onClick={() => selectVariantMutation.mutate({ sceneIndex: lightboxIdx, variantIndex: vi })}
                        disabled={selectVariantMutation.isPending}
                        data-testid={`button-lightbox-mj-variant-${vi}`}
                        className={`relative w-16 aspect-[9/16] rounded overflow-hidden border-2 transition-all ${
                          isSelected
                            ? "border-purple-400 ring-2 ring-purple-500 scale-105"
                            : "border-white/20 hover:border-purple-400 opacity-60 hover:opacity-100"
                        }`}
                        title={`Вариант ${vi + 1}${isSelected ? " (выбран)" : ""}`}
                      >
                        <img src={varUrl} alt={`Вариант ${vi + 1}`} className="w-full h-full object-cover" />
                        <div className="absolute bottom-0 inset-x-0 text-center text-[9px] text-white bg-black/60 py-0.5">
                          {isSelected ? "✓" : vi + 1}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Step 2.5: Analyze images with Claude Vision */}
      {hasImages && (
        <Card className={`border-border/60 ${hasImages && !hasVideos ? "border-primary/40" : ""}`}>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                  analyzeImagesMutation.isSuccess ? "bg-green-500/20 text-green-400" : "bg-muted/40 text-muted-foreground"
                }`}>
                  {analyzeImagesMutation.isSuccess ? <CheckCircle className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                </div>
                <div>
                  <span className="text-sm font-medium">Анализ фотографий (Claude Vision)</span>
                  <p className="text-xs text-muted-foreground">Claude проанализирует каждое изображение и создаст оптимальные промпты для анимации</p>
                </div>
              </div>
              <Button
                onClick={() => analyzeImagesMutation.mutate()}
                disabled={analyzeImagesMutation.isPending || isGenerating}
                size="sm"
                variant={analyzeImagesMutation.isSuccess ? "outline" : "default"}
                data-testid="button-zvezdy-analyze-images"
              >
                {analyzeImagesMutation.isPending ? (
                  <><Loader2 className="h-3 w-3 mr-1.5 animate-spin" />Анализирую...</>
                ) : analyzeImagesMutation.isSuccess ? (
                  <><RefreshCw className="h-3 w-3 mr-1.5" />Повторить анализ</>
                ) : (
                  <><Camera className="h-3 w-3 mr-1.5" />Анализировать фото</>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 3: Generate Videos */}
      <Card className={`border-border/60 ${project.status === "images_ready" ? "border-primary/40" : ""}`}>
        <CardContent className="p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                hasVideos ? "bg-green-500/20 text-green-400" : "bg-muted/40 text-muted-foreground"
              }`}>
                {hasVideos ? <CheckCircle className="h-4 w-4" /> : "3"}
              </div>
              <span className="text-sm font-medium">Анимация клипов</span>
            </div>
            <Button
              onClick={() => generateVideosMutation.mutate(hasVideos ? true : false)}
              disabled={generateVideosMutation.isPending || isGenerating || !hasImages}
              size="sm"
              data-testid="button-zvezdy-generate-videos"
            >
              {project.status === "videos_generating" ? (
                <><Loader2 className="h-3 w-3 mr-1.5 animate-spin" />Анимирую...</>
              ) : hasVideos ? (
                <><RefreshCw className="h-3 w-3 mr-1.5" />Заново</>
              ) : (
                <><Video className="h-3 w-3 mr-1.5" />Анимировать</>
              )}
            </Button>
          </div>

          {hasVideos && (
            <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
              <button
                onClick={handleDownloadAllVideos}
                className="flex items-center gap-1.5 text-xs text-primary hover:text-primary/80 transition-colors"
                data-testid="button-zvezdy-download-all-videos"
                title={`Скачать все клипы ZIP-архивом`}
              >
                <Download className="h-3 w-3" />
                {`Скачать все клипы (${videos.filter(u => u && !u.startsWith("error:")).length})`}
              </button>
              {videos.some(u => !u || u.startsWith("error:")) && (
                <button
                  onClick={regenAllFailedVideos}
                  disabled={regenAllVideosLoading || regenVideoScenes.size > 0}
                  className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md bg-primary/15 hover:bg-primary/25 text-primary disabled:opacity-50 transition-colors font-medium border border-primary/20"
                  data-testid="button-zvezdy-regen-all-failed-videos"
                  title="Перегенерировать все клипы с ошибками"
                >
                  {regenAllVideosLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                  {regenAllVideosLoading
                    ? "Генерация..."
                    : `Перегенерировать ошибки (${videos.filter(u => !u || u.startsWith("error:")).length})`}
                </button>
              )}
            </div>
          )}

          {hasVideos && (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {videos.map((url, i) => {
                const isRegen = regenVideoScenes.has(i);
                const isUploading = uploadingVideoFrames.has(i);
                return isValidUrl(url) ? (
                  <div key={i} className="group relative aspect-[9/16] rounded overflow-hidden bg-muted/30">
                    <video
                      src={url}
                      className="w-full h-full object-cover"
                      muted
                      loop
                      playsInline
                      onMouseEnter={e => (e.target as HTMLVideoElement).play()}
                      onMouseLeave={e => { (e.target as HTMLVideoElement).pause(); (e.target as HTMLVideoElement).currentTime = 0; }}
                    />
                    <div className="absolute bottom-0 left-0 right-0 bg-black/60 text-white text-xs text-center py-0.5">
                      {i + 1}
                    </div>
                    {isRegen || isUploading ? (
                      <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-1">
                        <Loader2 className="h-5 w-5 animate-spin text-white" />
                        <span className="text-white text-xs">{isUploading ? "Загрузка..." : "Генерирую..."}</span>
                      </div>
                    ) : (
                      <div className="absolute top-1 right-1 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          className="bg-black/70 hover:bg-primary/80 rounded p-1"
                          title={`Перегенерировать клип ${i + 1}`}
                          onClick={() => regenSingleVideo(i)}
                          data-testid={`button-zvezdy-regen-video-${i}`}
                        >
                          <RefreshCw className="h-3 w-3 text-white" />
                        </button>
                        <label className="bg-black/70 hover:bg-primary/80 rounded p-1 cursor-pointer" title={`Заменить клип ${i + 1} файлом`} data-testid={`label-zvezdy-upload-video-${i}`}>
                          <input type="file" accept="video/mp4,video/mov,video/*" className="hidden" onChange={e => handleUploadZvezdyVideo(i, e.target.files?.[0])} />
                          <Upload className="h-3 w-3 text-white" />
                        </label>
                      </div>
                    )}
                  </div>
                ) : (
                  <div key={i} className="relative aspect-[9/16] rounded bg-muted/30 flex items-center justify-center">
                    {isRegen || isUploading ? (
                      <div className="flex flex-col items-center gap-1">
                        <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        <span className="text-xs text-muted-foreground">{isUploading ? "Загрузка..." : "Генерирую..."}</span>
                      </div>
                    ) : url?.startsWith("error:") ? (
                      <div className="flex flex-col items-center gap-1 p-1">
                        <AlertCircle className="h-4 w-4 text-red-400" />
                        <button
                          className="text-xs text-primary hover:underline"
                          onClick={() => regenSingleVideo(i)}
                          data-testid={`button-zvezdy-regen-video-error-${i}`}
                        >
                          Повтор
                        </button>
                        <label className="flex items-center gap-0.5 text-xs text-muted-foreground hover:text-primary cursor-pointer" title="Загрузить видео вручную" data-testid={`label-zvezdy-upload-video-error-${i}`}>
                          <input type="file" accept="video/mp4,video/mov,video/*" className="hidden" onChange={e => handleUploadZvezdyVideo(i, e.target.files?.[0])} />
                          <Upload className="h-3 w-3" />
                          <span>Загрузить</span>
                        </label>
                      </div>
                    ) : (
                      <label className="flex flex-col items-center justify-center gap-1 cursor-pointer hover:bg-muted/20 transition-colors w-full h-full p-2" title={`Загрузить видео для сцены ${i + 1}`} data-testid={`label-zvezdy-upload-video-empty-${i}`}>
                        <input type="file" accept="video/mp4,video/mov,video/*" className="hidden" onChange={e => handleUploadZvezdyVideo(i, e.target.files?.[0])} />
                        <div className="h-8 w-8 rounded-full border-2 border-dashed border-muted-foreground/30 flex items-center justify-center">
                          <Upload className="h-3 w-3 text-muted-foreground/50" />
                        </div>
                        <span className="text-[9px] text-muted-foreground text-center leading-tight">{i + 1}</span>
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Step 4: Assemble */}
      <Card className={`border-border/60 ${project.status === "videos_ready" ? "border-primary/40" : ""}`}>
        <CardContent className="p-4">
          <div className="flex items-center gap-2 mb-3">
            <div className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
              project.status === "completed" ? "bg-green-500/20 text-green-400" : "bg-muted/40 text-muted-foreground"
            }`}>
              {project.status === "completed" ? <CheckCircle className="h-4 w-4" /> : "4"}
            </div>
            <div>
              <span className="text-sm font-medium">Сборка видео с аудио</span>
              {hasAudioSaved && (
                <div className="text-xs text-green-400">Аудио из шага 1 сохранено</div>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {!hasAudioSaved && (
              <div className="text-xs text-amber-400">
                Аудио не сохранено — загрузите MP3 здесь или повторите шаг 1
              </div>
            )}
            <div className="flex items-center gap-2">
              <input
                ref={assembleAudioRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={e => setAssembleAudioFile(e.target.files?.[0] || null)}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => assembleAudioRef.current?.click()}
                data-testid="button-zvezdy-select-audio"
              >
                <Music className="h-3.5 w-3.5 mr-1.5" />
                {assembleAudioFile ? assembleAudioFile.name : hasAudioSaved ? "Заменить аудио (опционально)" : "Выбрать аудио (MP3)"}
              </Button>
            </div>

            <Button
              onClick={() => assembleMutation.mutate()}
              disabled={assembleMutation.isPending || isGenerating || !hasVideos || (!hasAudioSaved && !assembleAudioFile)}
              size="sm"
              data-testid="button-zvezdy-assemble"
            >
              {project.status === "assembling" ? (
                <><Loader2 className="h-3 w-3 mr-1.5 animate-spin" />Собираю...</>
              ) : (
                <><Play className="h-3 w-3 mr-1.5" />Собрать видео</>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Quick Reassemble: available when clips are ready, lets user re-analyze + reassemble without regenerating clips */}
      {hasVideos && (
        <Card className="border-border/60 border-dashed">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-3">
              <RefreshCw className="h-4 w-4 text-muted-foreground" />
              <div>
                <span className="text-sm font-medium text-muted-foreground">Пересобрать видео</span>
                <p className="text-xs text-muted-foreground">Анализ таймингов + сборка без перегенерации {videos.filter(isValidUrl).length} клипов</p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <input
                ref={reassembleAudioRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={e => setReassembleAudioFile(e.target.files?.[0] || null)}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => reassembleAudioRef.current?.click()}
                data-testid="button-zvezdy-reassemble-select-audio"
              >
                <Music className="h-3.5 w-3.5 mr-1.5" />
                {reassembleAudioFile ? reassembleAudioFile.name : hasAudioSaved ? "Заменить аудио (опционально)" : "Выбрать аудио (MP3)"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => reassembleQuickMutation.mutate()}
                disabled={reassembleQuickMutation.isPending || isGenerating || (!hasAudioSaved && !reassembleAudioFile)}
                data-testid="button-zvezdy-reassemble-quick"
              >
                {reassembleQuickMutation.isPending ? (
                  <><Loader2 className="h-3 w-3 mr-1.5 animate-spin" />Пересобираю...</>
                ) : (
                  <><RefreshCw className="h-3 w-3 mr-1.5" />Пересобрать</>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Final Video */}
      {project.finalVideo && (
        <Card className="border-green-500/30 bg-green-500/5">
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-3">
              <CheckCircle className="h-5 w-5 text-green-400" />
              <h3 className="font-semibold text-green-400">Финальное видео готово!</h3>
            </div>
            <div className="rounded-lg overflow-hidden bg-black aspect-[9/16] max-w-xs mx-auto mb-3">
              <video
                src={project.finalVideo}
                controls
                className="w-full h-full object-contain"
                data-testid="video-zvezdy-final"
              />
            </div>
            <div className="flex justify-center">
              <a href={project.finalVideo} download data-testid="button-zvezdy-download-final">
                <Button>
                  <Download className="h-4 w-4 mr-2" />
                  Скачать видео
                </Button>
              </a>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
