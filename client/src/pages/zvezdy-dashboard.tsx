import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { Star, Plus, Trash2, Clock, CheckCircle, Loader2, AlertCircle, Image, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { ZvezdyProject } from "@shared/schema";

const STATUS_LABELS: Record<string, { label: string; color: string; icon: any }> = {
  draft: { label: "Черновик", color: "text-muted-foreground", icon: Clock },
  scenario_ready: { label: "Сценарий готов", color: "text-blue-400", icon: CheckCircle },
  images_generating: { label: "Генерация кадров...", color: "text-orange-400", icon: Loader2 },
  images_ready: { label: "Кадры готовы", color: "text-cyan-400", icon: Image },
  videos_generating: { label: "Анимация...", color: "text-orange-400", icon: Loader2 },
  videos_ready: { label: "Клипы готовы", color: "text-purple-400", icon: Video },
  assembling: { label: "Сборка...", color: "text-orange-400", icon: Loader2 },
  completed: { label: "Готово!", color: "text-green-400", icon: CheckCircle },
  error: { label: "Ошибка", color: "text-red-400", icon: AlertCircle },
};

export default function ZvezdyDashboard() {
  const { toast } = useToast();

  const { data: projects = [], isLoading } = useQuery<ZvezdyProject[]>({
    queryKey: ["/api/zvezdy/projects"],
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/zvezdy/projects/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/zvezdy/projects"] });
      toast({ title: "Проект удалён" });
    },
    onError: () => toast({ title: "Ошибка удаления", variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Star className="h-6 w-6 text-primary" />
            Звёзды
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Hollywood Celebrity Stories — истории настоящих звёзд
          </p>
        </div>
        <Link href="/zvezdy/new">
          <Button data-testid="button-new-zvezdy-project">
            <Plus className="h-4 w-4 mr-2" />
            Новый проект
          </Button>
        </Link>
      </div>

      {projects.length === 0 ? (
        <div className="flex flex-col items-center justify-center min-h-[40vh] gap-4 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 border border-primary/20">
            <Star className="h-8 w-8 text-primary/60" />
          </div>
          <div>
            <h2 className="text-lg font-semibold">Нет проектов</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Создай первый вирусный ролик о голливудской звезде
            </p>
          </div>
          <Link href="/zvezdy/new">
            <Button data-testid="button-create-first-zvezdy">
              <Plus className="h-4 w-4 mr-2" />
              Создать проект
            </Button>
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((project) => {
            const statusInfo = STATUS_LABELS[project.status] || STATUS_LABELS.draft;
            const StatusIcon = statusInfo.icon;
            const isSpinning = ["images_generating", "videos_generating", "assembling"].includes(project.status);

            return (
              <Card key={project.id} className="border-border/60 hover:border-primary/40 transition-colors" data-testid={`card-zvezdy-project-${project.id}`}>
                <CardContent className="p-4">
                  {project.celebrityPhotoUrl && (
                    <div className="mb-3 h-32 rounded-lg overflow-hidden bg-muted/30">
                      <img
                        src={project.celebrityPhotoUrl}
                        alt={project.celebrityName || "Celebrity"}
                        className="w-full h-full object-cover object-top"
                      />
                    </div>
                  )}

                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      {project.celebrityName && (
                        <div className="text-xs text-primary font-medium mb-0.5">{project.celebrityName}</div>
                      )}
                      <h3 className="font-medium text-sm line-clamp-2 leading-snug">{project.topic}</h3>
                    </div>
                    <Badge variant="secondary" className="text-xs shrink-0">
                      #{project.id}
                    </Badge>
                  </div>

                  <div className={`flex items-center gap-1.5 mb-3 ${statusInfo.color}`}>
                    <StatusIcon className={`h-3 w-3 ${isSpinning ? "animate-spin" : ""}`} />
                    <span className="text-xs">{statusInfo.label}</span>
                  </div>

                  {project.totalScenes ? (
                    <div className="text-xs text-muted-foreground mb-3">
                      {project.totalScenes} сцен · {project.totalDuration}с
                    </div>
                  ) : null}

                  <div className="flex gap-2">
                    <Link href={`/zvezdy/project/${project.id}`} className="flex-1">
                      <Button variant="outline" size="sm" className="w-full" data-testid={`button-open-zvezdy-${project.id}`}>
                        Открыть
                      </Button>
                    </Link>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => deleteMutation.mutate(project.id)}
                      disabled={deleteMutation.isPending}
                      data-testid={`button-delete-zvezdy-${project.id}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
