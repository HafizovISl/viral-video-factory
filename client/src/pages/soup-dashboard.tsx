import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { Plus, Soup, Trash2, Clock, Image, Film, CheckCircle, Loader2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { SoupProject } from "@shared/schema";

const STATUS_MAP: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline"; icon: any }> = {
  draft:              { label: "Черновик",       variant: "outline",     icon: Clock },
  images_generating:  { label: "Генерация картинок...", variant: "secondary", icon: Loader2 },
  images_ready:       { label: "Картинки готовы", variant: "default",    icon: Image },
  videos_generating:  { label: "Анимация...",    variant: "secondary",  icon: Loader2 },
  videos_ready:       { label: "Видео готовы",   variant: "default",    icon: Film },
  assembling:         { label: "Сборка...",      variant: "secondary",  icon: Loader2 },
  completed:          { label: "Готово",         variant: "default",    icon: CheckCircle },
  error:              { label: "Ошибка",         variant: "destructive", icon: AlertCircle },
};

const THEME_LABELS: Record<string, string> = {
  food_russian: "🍲 Русская еда",
  food_world: "🌍 Мировая кухня",
  food_fastfood: "🍔 Фастфуд",
  food_desserts: "🍰 Десерты",
  food_drinks: "🥤 Напитки",
  interior: "🏠 Интерьер",
  beauty: "💅 Красота",
  travel: "✈️ Путешествия",
  humor: "😂 Юмор",
  gadgets: "📱 Гаджеты",
  situations: "🤔 Ситуации",
  custom: "✨ Своя идея",
};

export default function SoupDashboard() {
  const { toast } = useToast();

  const { data: projects = [], isLoading } = useQuery<SoupProject[]>({
    queryKey: ["/api/soup/projects"],
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest("DELETE", `/api/soup/projects/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/soup/projects"] });
      toast({ title: "Проект удалён" });
    },
    onError: () => toast({ title: "Ошибка удаления", variant: "destructive" }),
  });

  const optionsCount = (project: SoupProject) => {
    const opts = (project.options as any[]) || [];
    return opts.length;
  };

  const imagesCount = (project: SoupProject) => {
    const opts = (project.options as any[]) || [];
    return opts.filter(o => o.image_url).length;
  };

  const videosCount = (project: SoupProject) => {
    const opts = (project.options as any[]) || [];
    return opts.filter(o => o.video_url).length;
  };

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
            <Soup className="h-6 w-6 text-primary" />
            Суп — Что ты выберешь?
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Интерактивные видео с вариантами выбора для TikTok / Reels / Shorts
          </p>
        </div>
        <Link href="/soup/new">
          <Button data-testid="button-soup-new-project">
            <Plus className="h-4 w-4 mr-2" />
            Новый проект
          </Button>
        </Link>
      </div>

      {projects.length === 0 ? (
        <div className="flex flex-col items-center justify-center min-h-[40vh] gap-4 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 border border-primary/20">
            <Soup className="h-8 w-8 text-primary/60" />
          </div>
          <div>
            <h2 className="text-lg font-semibold">Пока нет проектов</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Создай первый «Что ты выберешь?» — за 2 минуты
            </p>
          </div>
          <Link href="/soup/new">
            <Button data-testid="button-soup-create-first">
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
            const total = optionsCount(project);
            const imgs = imagesCount(project);
            const vids = videosCount(project);

            return (
              <Card key={project.id} className="hover:border-primary/40 transition-colors" data-testid={`card-soup-project-${project.id}`}>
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
                      data-testid={`button-soup-delete-${project.id}`}
                      onClick={(e) => { e.preventDefault(); deleteMutation.mutate(project.id); }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <CardTitle className="text-sm font-semibold leading-tight mt-2 line-clamp-2">
                    {project.hook}
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0">
                  <div className="flex items-center gap-2 mb-3">
                    <span className="text-xs text-muted-foreground">
                      {THEME_LABELS[project.theme] || project.theme}
                    </span>
                  </div>
                  {total > 0 && (
                    <div className="flex gap-3 text-xs text-muted-foreground mb-3">
                      <span>🎯 {total} вариантов</span>
                      {imgs > 0 && <span>🖼️ {imgs} картинок</span>}
                      {vids > 0 && <span>🎬 {vids} видео</span>}
                    </div>
                  )}
                  <Link href={`/soup/project/${project.id}`}>
                    <Button variant="outline" size="sm" className="w-full" data-testid={`button-soup-open-${project.id}`}>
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
