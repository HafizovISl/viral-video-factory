import { useState, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Loader2,
  Upload,
  CheckCircle2,
  FileAudio,
  Lightbulb,
  ChevronRight,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

export default function NewProjectIdea() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const audioRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [imageGenerator, setImageGenerator] = useState<"nano_banana" | "midjourney" | "gpt_image_2">("nano_banana");
  const [stage, setStage] = useState<"form" | "processing">("form");
  const [stageText, setStageText] = useState("");

  const handleAudioChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) setAudioFile(file);
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!title.trim() || !text.trim()) {
        throw new Error("Нужны заголовок и текст озвучки");
      }

      setStage("processing");
      setStageText("Создаю проект...");

      const res = await apiRequest("POST", "/api/projects/create-from-voiceover", {
        title: title.trim(),
        voiceover_text: text.trim(),
        imageGenerator,
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.message);
      const projectId = data.projectId;

      if (audioFile) {
        setStageText("Загружаю аудио...");
        const formData = new FormData();
        formData.append("audio", audioFile);
        formData.append("projectId", String(projectId));

        const uploadRes = await fetch("/api/upload-audio", {
          method: "POST",
          body: formData,
        });
        const uploadData = await uploadRes.json();
        if (!uploadRes.ok) throw new Error(uploadData.message || "Ошибка загрузки аудио");

        setStageText("Анализирую тайминги (AssemblyAI)...");
        const processRes = await apiRequest("POST", "/api/process-whisper", {
          projectId,
          provider: "assemblyai",
        });
        const processData = await processRes.json();
        if (!processData.success) throw new Error(processData.message || "Ошибка анализа");
      }

      return projectId;
    },
    onSuccess: (projectId) => {
      navigate(`/project/${projectId}`);
    },
    onError: (err: Error) => {
      setStage("form");
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    },
  });

  if (stage === "processing") {
    return (
      <div className="flex items-center justify-center h-full p-6">
        <div className="max-w-md w-full text-center space-y-6">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/10">
            <Loader2 className="w-8 h-8 text-primary animate-spin" />
          </div>
          <div>
            <h1 className="text-2xl font-bold mb-2">Создаю проект...</h1>
            <p className="text-muted-foreground text-sm" data-testid="text-stage">{stageText}</p>
          </div>
        </div>
      </div>
    );
  }

  const canSubmit = title.trim().length > 0 && text.trim().length > 0;

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-6">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-5 w-5 text-primary" />
          <h1 className="text-2xl font-bold">Своя идея</h1>
        </div>
        <p className="text-muted-foreground text-sm">
          Загрузи готовый текст озвучки и аудио — AI сам разобьёт на кадры и создаст промпты
        </p>
      </div>

      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="title">Заголовок темы</Label>
          <Input
            id="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Например: Как Michelin Guide стал самым влиятельным гидом мира"
            data-testid="input-title"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="voiceover-text">Текст озвучки</Label>
          <Textarea
            id="voiceover-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Вставь полный текст, который будет озвучен. AssemblyAI разобьёт его на кадры по паузам в аудио."
            className="min-h-[200px] resize-none text-sm"
            data-testid="textarea-voiceover"
          />
          {text.trim() && (
            <p className="text-xs text-muted-foreground">
              ~{text.trim().split(/\s+/).length} слов
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label>Аудиофайл (необязательно)</Label>
          <p className="text-xs text-muted-foreground">
            Загрузи сейчас — тайминги определятся автоматически. Или загрузи позже на странице проекта.
          </p>
          <input
            ref={audioRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a"
            className="hidden"
            onChange={handleAudioChange}
            data-testid="input-audio"
          />
          {!audioFile ? (
            <Button
              variant="outline"
              onClick={() => audioRef.current?.click()}
              className="w-full"
              data-testid="button-upload-audio"
            >
              <Upload className="h-4 w-4 mr-2" />
              Загрузить MP3 / WAV / M4A
            </Button>
          ) : (
            <Card>
              <CardContent className="p-3 flex items-center gap-3">
                <FileAudio className="h-5 w-5 text-primary shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate" data-testid="text-audio-name">{audioFile.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {(audioFile.size / 1024 / 1024).toFixed(1)} МБ
                  </p>
                </div>
                <CheckCircle2 className="h-4 w-4 text-green-500 shrink-0" />
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => audioRef.current?.click()}
                  data-testid="button-change-audio"
                >
                  Заменить
                </Button>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-2">
          <Label>Генератор изображений</Label>
          <div className="flex gap-3 flex-wrap">
            {[
              { id: "nano_banana", label: "Nano Banana", desc: "Быстрый" },
              { id: "midjourney", label: "Midjourney v7", desc: "Качественный" },
              { id: "gpt_image_2", label: "GPT Image-2", desc: "Фотореализм" },
            ].map((g) => (
              <button
                key={g.id}
                onClick={() => setImageGenerator(g.id as any)}
                className={`flex-1 min-w-[120px] rounded-lg border p-3 text-left transition-colors ${
                  imageGenerator === g.id
                    ? "border-primary bg-primary/10"
                    : "border-border hover:border-muted-foreground"
                }`}
                data-testid={`button-generator-${g.id}`}
              >
                <p className="font-medium text-sm">{g.label}</p>
                <p className="text-xs text-muted-foreground">{g.desc}</p>
              </button>
            ))}
          </div>
        </div>
      </div>

      <Card className="bg-muted/30">
        <CardContent className="p-4 text-sm space-y-2 text-muted-foreground">
          <p className="font-medium text-foreground">Что произойдёт дальше:</p>
          <div className="space-y-1">
            {[
              "Проект создаётся мгновенно",
              audioFile ? "AssemblyAI анализирует аудио и разбивает на кадры" : "Загружаешь аудио на странице проекта",
              "Нажимаешь «Создать промпты» — Claude создаёт промпты для каждого кадра",
              "Генерируешь изображения (авто или вручную)",
              "Claude анализирует фото и создаёт промпты для анимации",
              "Склейка по таймингам AssemblyAI",
            ].map((step, i) => (
              <div key={i} className="flex items-start gap-2">
                <ChevronRight className="h-3.5 w-3.5 mt-0.5 shrink-0 text-primary" />
                <span>{step}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Button
        onClick={() => createMutation.mutate()}
        disabled={!canSubmit || createMutation.isPending}
        className="w-full"
        size="lg"
        data-testid="button-create-project"
      >
        {createMutation.isPending ? (
          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
        ) : null}
        {audioFile ? "Создать проект и загрузить аудио" : "Создать проект"}
      </Button>
    </div>
  );
}
