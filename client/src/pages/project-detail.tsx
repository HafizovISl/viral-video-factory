import { useQuery, useMutation } from "@tanstack/react-query";
import { useRoute, useLocation } from "wouter";
import {
  ArrowLeft,
  Film,
  Image,
  Video,
  Volume2,
  Clock,
  Layers,
  Camera,
  Eye,
  Copy,
  CheckCircle2,
  Loader2,
  ChevronDown,
  ChevronRight,
  Sparkles,
  Play,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { Project, Scene, Scenario } from "@shared/schema";
import { useState } from "react";
import { Link } from "wouter";

const sectionColors: Record<string, string> = {
  "HOOK": "bg-red-500/10 text-red-400 border-red-500/20",
  "CONTEXT": "bg-blue-500/10 text-blue-400 border-blue-500/20",
  "DEVELOPMENT": "bg-amber-500/10 text-amber-400 border-amber-500/20",
  "CLIMAX": "bg-purple-500/10 text-purple-400 border-purple-500/20",
  "PLOT-TWIST": "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  "FINALE": "bg-pink-500/10 text-pink-400 border-pink-500/20",
  "HERO": "bg-cyan-500/10 text-cyan-400 border-cyan-500/20",
  "GOAL": "bg-indigo-500/10 text-indigo-400 border-indigo-500/20",
  "CONFLICT": "bg-orange-500/10 text-orange-400 border-orange-500/20",
  "STAKES": "bg-yellow-500/10 text-yellow-400 border-yellow-500/20",
  "TRANSFORMATION": "bg-violet-500/10 text-violet-400 border-violet-500/20",
};

function getSectionColor(section: string) {
  const upper = section.toUpperCase();
  for (const key in sectionColors) {
    if (upper.includes(key)) return sectionColors[key];
  }
  return "bg-muted text-muted-foreground";
}

export default function ProjectDetail() {
  const [, params] = useRoute("/project/:id");
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const projectId = params?.id;

  const { data: project, isLoading } = useQuery<Project>({
    queryKey: ["/api/projects", projectId],
    enabled: !!projectId,
  });

  if (isLoading) {
    return (
      <div className="p-6 flex flex-col gap-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96" />
        <div className="grid grid-cols-4 gap-4 mt-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-96 mt-4" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4">
        <p className="text-muted-foreground">Проект не найден</p>
        <Link href="/">
          <Button variant="outline">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Назад к проектам
          </Button>
        </Link>
      </div>
    );
  }

  const scenario = project.scenario as Scenario | null;
  const scenes = scenario?.scenes || [];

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
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            {scenario?.structure && (
              <Badge variant="outline" className="text-xs">
                {scenario.structure === "HERO" ? "История героя" : "Шок-факты"}
              </Badge>
            )}
            {scenario?.color_palette && (
              <Badge variant="outline" className="text-xs">
                {scenario.color_palette}
              </Badge>
            )}
          </div>
        </div>
      </div>

      {scenario && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-6 pb-0">
          <StatCard
            icon={Layers}
            label="Сцены"
            value={`${scenes.length}`}
            testId="stat-scenes"
          />
          <StatCard
            icon={Clock}
            label="Длительность"
            value={`${scenario.total_duration || project.totalDuration}с`}
            testId="stat-duration"
          />
          <StatCard
            icon={Eye}
            label="Структура"
            value={scenario.structure}
            testId="stat-structure"
          />
          <StatCard
            icon={Camera}
            label="Стиль"
            value={scenario.voice_style || "narrative"}
            testId="stat-voice"
          />
        </div>
      )}

      <div className="flex-1 p-6">
        {scenario ? (
          <Tabs defaultValue="scenes" className="w-full">
            <TabsList className="mb-4">
              <TabsTrigger value="scenes" data-testid="tab-scenes">
                <Layers className="h-3.5 w-3.5 mr-1.5" />
                Сцены
              </TabsTrigger>
              <TabsTrigger value="images" data-testid="tab-images">
                <Image className="h-3.5 w-3.5 mr-1.5" />
                Изображения
              </TabsTrigger>
              <TabsTrigger value="animation" data-testid="tab-animation">
                <Video className="h-3.5 w-3.5 mr-1.5" />
                Анимация
              </TabsTrigger>
              <TabsTrigger value="voice" data-testid="tab-voice">
                <Volume2 className="h-3.5 w-3.5 mr-1.5" />
                Озвучка / SSML
              </TabsTrigger>
            </TabsList>

            <TabsContent value="scenes">
              <ScenesTimeline scenes={scenes} />
            </TabsContent>

            <TabsContent value="images">
              <ImagePromptsView scenes={scenes} visualStyle={scenario.visual_style} />
            </TabsContent>

            <TabsContent value="animation">
              <AnimationPromptsView scenes={scenes} />
            </TabsContent>

            <TabsContent value="voice">
              <VoiceView scenes={scenes} voiceStyle={scenario.voice_style} />
            </TabsContent>
          </Tabs>
        ) : (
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

function StatCard({
  icon: Icon,
  label,
  value,
  testId,
}: {
  icon: any;
  label: string;
  value: string;
  testId: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 p-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10">
          <Icon className="h-4 w-4 text-primary" />
        </div>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="text-sm font-semibold truncate" data-testid={testId}>
            {value}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

function ScenesTimeline({ scenes }: { scenes: Scene[] }) {
  let cumulativeTime = 0;

  return (
    <div className="flex flex-col gap-3">
      {scenes.map((scene, idx) => {
        const startTime = cumulativeTime;
        cumulativeTime += scene.duration;
        return (
          <SceneCard
            key={scene.id}
            scene={scene}
            index={idx}
            startTime={startTime}
          />
        );
      })}
    </div>
  );
}

function SceneCard({
  scene,
  index,
  startTime,
}: {
  scene: Scene;
  index: number;
  startTime: number;
}) {
  const [open, setOpen] = useState(index < 3);
  const sectionClass = getSectionColor(scene.section);

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <Card data-testid={`scene-card-${scene.id}`}>
        <CollapsibleTrigger asChild>
          <CardHeader className="cursor-pointer flex flex-row items-center gap-3 space-y-0 p-4">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold">
              {index + 1}
            </div>
            <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
              <Badge
                variant="outline"
                className={`text-[10px] ${sectionClass}`}
              >
                {scene.section}
              </Badge>
              <span className="text-xs text-muted-foreground">
                {startTime}с — {startTime + scene.duration}с
              </span>
              <Badge variant="secondary" className="text-[10px]">
                {scene.duration}с
              </Badge>
              <Badge variant="secondary" className="text-[10px]">
                {scene.shot_type}
              </Badge>
            </div>
            {open ? (
              <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
            ) : (
              <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
            )}
          </CardHeader>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <CardContent className="pt-0 px-4 pb-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <PromptBlock
                icon={Volume2}
                label="Озвучка"
                content={scene.voiceover_text}
                testId={`voiceover-${scene.id}`}
              />
              <PromptBlock
                icon={Image}
                label="Промпт для изображения"
                content={scene.image_prompt}
                testId={`image-prompt-${scene.id}`}
              />
              <PromptBlock
                icon={Play}
                label="Анимация"
                content={scene.animation_prompt}
                testId={`animation-prompt-${scene.id}`}
              />
              <PromptBlock
                icon={Camera}
                label="Камера"
                content={scene.camera_movement}
                testId={`camera-${scene.id}`}
              />
            </div>
            {scene.word_count && (
              <div className="mt-3 text-xs text-muted-foreground">
                Количество слов: {scene.word_count}
              </div>
            )}
          </CardContent>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  );
}

function PromptBlock({
  icon: Icon,
  label,
  content,
  testId,
}: {
  icon: any;
  label: string;
  content: string;
  testId: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Icon className="h-3 w-3 text-muted-foreground" />
          <span className="text-xs font-medium text-muted-foreground">
            {label}
          </span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          onClick={handleCopy}
          data-testid={`button-copy-${testId}`}
        >
          {copied ? (
            <CheckCircle2 className="h-3 w-3 text-green-500" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
        </Button>
      </div>
      <div
        className="text-xs leading-relaxed bg-muted/50 rounded-md p-2.5"
        data-testid={testId}
      >
        {content}
      </div>
    </div>
  );
}

function ImagePromptsView({
  scenes,
  visualStyle,
}: {
  scenes: Scene[];
  visualStyle?: string;
}) {
  return (
    <div className="flex flex-col gap-4">
      {visualStyle && (
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <PaletteIcon className="h-4 w-4 text-primary" />
              <span className="text-sm font-medium">Базовый визуальный стиль</span>
            </div>
            <p className="text-xs text-muted-foreground bg-muted/50 rounded-md p-2.5">
              {visualStyle}
            </p>
          </CardContent>
        </Card>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {scenes.map((scene, idx) => (
          <Card key={scene.id} data-testid={`image-card-${scene.id}`}>
            <CardContent className="p-4">
              <div className="flex items-center gap-2 mb-2">
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-bold">
                  {idx + 1}
                </div>
                <Badge
                  variant="outline"
                  className={`text-[10px] ${getSectionColor(scene.section)}`}
                >
                  {scene.section}
                </Badge>
                <Badge variant="secondary" className="text-[10px]">
                  {scene.shot_type}
                </Badge>
              </div>
              <CopyableText text={scene.image_prompt} testId={`img-prompt-${scene.id}`} />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function AnimationPromptsView({ scenes }: { scenes: Scene[] }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {scenes.map((scene, idx) => (
        <Card key={scene.id} data-testid={`anim-card-${scene.id}`}>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-bold">
                {idx + 1}
              </div>
              <Badge variant="secondary" className="text-[10px]">
                {scene.duration}с
              </Badge>
              <Badge variant="secondary" className="text-[10px]">
                {scene.camera_movement}
              </Badge>
            </div>
            <CopyableText
              text={scene.animation_prompt}
              testId={`anim-prompt-${scene.id}`}
            />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function VoiceView({
  scenes,
  voiceStyle,
}: {
  scenes: Scene[];
  voiceStyle?: string;
}) {
  const fullScript = scenes.map((s) => s.voiceover_text).join("\n\n");
  const fullSSML = scenes
    .map((s) => s.voiceover_ssml || s.voiceover_text)
    .join('\n<break time="0.5s"/>\n');
  const totalWords = scenes.reduce((sum, s) => sum + (s.word_count || 0), 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card>
          <CardContent className="p-3 text-center">
            <p className="text-xs text-muted-foreground">Стиль голоса</p>
            <p className="text-sm font-semibold">{voiceStyle || "narrative"}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 text-center">
            <p className="text-xs text-muted-foreground">Всего слов</p>
            <p className="text-sm font-semibold">{totalWords}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3 text-center">
            <p className="text-xs text-muted-foreground">Среднее слов/сцена</p>
            <p className="text-sm font-semibold">
              {scenes.length ? Math.round(totalWords / scenes.length) : 0}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Volume2 className="h-4 w-4" />
            Полный скрипт
          </CardTitle>
        </CardHeader>
        <CardContent>
          <CopyableText text={fullScript} testId="full-script" />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Volume2 className="h-4 w-4" />
            Полный SSML
          </CardTitle>
        </CardHeader>
        <CardContent>
          <CopyableText text={fullSSML} testId="full-ssml" />
        </CardContent>
      </Card>

      <div className="flex flex-col gap-3">
        {scenes.map((scene, idx) => (
          <Card key={scene.id}>
            <CardContent className="p-4">
              <div className="flex items-center gap-2 mb-2">
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-bold">
                  {idx + 1}
                </div>
                <Badge
                  variant="outline"
                  className={`text-[10px] ${getSectionColor(scene.section)}`}
                >
                  {scene.section}
                </Badge>
                {scene.word_count && (
                  <span className="text-[10px] text-muted-foreground">
                    {scene.word_count} слов
                  </span>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <div>
                  <span className="text-[10px] text-muted-foreground block mb-1">
                    Текст
                  </span>
                  <p className="text-xs bg-muted/50 rounded-md p-2.5 leading-relaxed">
                    {scene.voiceover_text}
                  </p>
                </div>
                {scene.voiceover_ssml && (
                  <div>
                    <span className="text-[10px] text-muted-foreground block mb-1">
                      SSML
                    </span>
                    <CopyableText
                      text={scene.voiceover_ssml}
                      testId={`ssml-${scene.id}`}
                    />
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function CopyableText({ text, testId }: { text: string; testId: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="relative group">
      <pre
        className="text-xs leading-relaxed bg-muted/50 rounded-md p-2.5 whitespace-pre-wrap font-mono"
        data-testid={testId}
      >
        {text}
      </pre>
      <Button
        variant="ghost"
        size="icon"
        className="absolute top-1 right-1 h-6 w-6 visibility-hidden group-hover:visibility-visible"
        onClick={handleCopy}
        data-testid={`button-copy-${testId}`}
        style={{ visibility: copied ? "visible" : undefined }}
      >
        {copied ? (
          <CheckCircle2 className="h-3 w-3 text-green-500" />
        ) : (
          <Copy className="h-3 w-3" />
        )}
      </Button>
    </div>
  );
}

function PaletteIcon(props: any) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
      <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
      <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
      <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
      <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
    </svg>
  );
}
