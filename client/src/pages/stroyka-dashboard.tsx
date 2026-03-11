import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { Plus, Trash2, Clock, Image, Film, CheckCircle, Loader2, AlertCircle, HardHat } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { StroykaProject } from "@shared/schema";

const STATUS_MAP: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline"; icon: any }> = {
  draft:              { label: "Черновик",          variant: "outline",     icon: Clock },
  prompts_ready:      { label: "Промты готовы",     variant: "default",     icon: CheckCircle },
  images_generating:  { label: "Генерация картинок...", variant: "secondary", icon: Loader2 },
  images_ready:       { label: "Картинки готовы",   variant: "default",     icon: Image },
  videos_generating:  { label: "Анимация...",       variant: "secondary",   icon: Loader2 },
  videos_ready:       { label: "Видео готовы",      variant: "default",     icon: Film },
  assembling:         { label: "Сборка...",         variant: "secondary",   icon: Loader2 },
  completed:          { label: "Готово",            variant: "default",     icon: CheckCircle },
  error:              { label: "Ошибка",            variant: "destructive", icon: AlertCircle },
};

export default function StroykaDashboard() {
  const { toast } = useToast();

  const { data: projects = [], isLoading } = useQuery<StroykaProject[]>({
    queryKey: ["/api/stroyka/projects"],
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest("DELETE", `/api/stroyka/projects/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/stroyka/projects"] });
      toast({ title: "Проект удалён" });
    },
    onError: () => toast({ title: "Ошибка удаления", variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[60vh]">
        <Loader2 className="h-8 w-8 animate-spin text-primary/50" />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <HardHat className="h-6 w-6 text-primary" />
            Стройка — Таймлапс строительства
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Вирусные видео «с нуля до финала» для TikTok / Reels / Shorts
          </p>
        </div>
        <Link href="/stroyka/new">
          <Button data-testid="button-stroyka-new-project">
            <Plus className="h-4 w-4 mr-2" />
            Новый проект
          </Button>
        </Link>
      </div>

      {projects.length === 0 ? (
        <div className="flex flex-col items-center justify-center min-h-[40vh] gap-4 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 border border-primary/20">
            <HardHat className="h-8 w-8 text-primary/60" />
          </div>
          <div>
            <h2 className="text-lg font-semibold">Пока нет проектов</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Создай первый строительный таймлапс — AI сделает всё сам
            </p>
          </div>
          <Link href="/stroyka/new">
            <Button data-testid="button-stroyka-create-first">
              <Plus className="h-4 w-4 mr-2" />
              Создать первый проект
            </Button>
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((project) => {
            const statusInfo = STATUS_MAP[project.status] || { label: project.status, variant: "outline" as const, icon: Clock };
            const StatusIcon = statusInfo.icon;
            const images = (project.images as string[]) || [];
            const videos = (project.videos as string[]) || [];

            return (
              <Card key={project.id} className="hover:border-primary/40 transition-colors" data-testid={`card-stroyka-project-${project.id}`}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <Badge variant={statusInfo.variant} className="text-xs flex items-center gap-1 shrink-0">
                      <StatusIcon className={`h-3 w-3 ${project.status.includes("ing") ? "animate-spin" : ""}`} />
                      {statusInfo.label}
                    </Badge>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
                      data-testid={`button-stroyka-delete-${project.id}`}
                      onClick={(e) => { e.preventDefault(); deleteMutation.mutate(project.id); }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <CardTitle className="text-sm font-semibold leading-tight mt-2 line-clamp-2">
                    {project.topic}
                  </CardTitle>
                  {project.topicDescription && (
                    <p className="text-xs text-muted-foreground line-clamp-2 mt-1">{project.topicDescription}</p>
                  )}
                </CardHeader>
                <CardContent className="pt-0">
                  <div className="flex gap-3 text-xs text-muted-foreground mb-3">
                    {images.filter(Boolean).length > 0 && <span>🖼️ {images.filter(Boolean).length} картинок</span>}
                    {videos.filter(Boolean).length > 0 && <span>🎬 {videos.filter(Boolean).length} клипов</span>}
                    <span className="text-muted-foreground/60">{project.imageGenerator === "midjourney" ? "MJ" : "NB"}</span>
                  </div>
                  <Link href={`/stroyka/project/${project.id}`}>
                    <Button variant="outline" size="sm" className="w-full" data-testid={`button-stroyka-open-${project.id}`}>
                      Открыть
                    </Button>
                  </Link>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
