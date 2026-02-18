import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Plus, Film, Clock, CheckCircle2, Loader2, AlertCircle, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { Project } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";

const statusConfig: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline"; icon: any }> = {
  draft: { label: "Draft", variant: "secondary", icon: Clock },
  scenario_ready: { label: "Scenario Ready", variant: "default", icon: CheckCircle2 },
  generating_images: { label: "Generating Images", variant: "outline", icon: Loader2 },
  images_ready: { label: "Images Ready", variant: "default", icon: CheckCircle2 },
  generating_videos: { label: "Generating Videos", variant: "outline", icon: Loader2 },
  videos_ready: { label: "Videos Ready", variant: "default", icon: CheckCircle2 },
  generating_voice: { label: "Generating Voice", variant: "outline", icon: Loader2 },
  done: { label: "Complete", variant: "default", icon: CheckCircle2 },
  error: { label: "Error", variant: "destructive", icon: AlertCircle },
};

export default function Dashboard() {
  const { data: projects, isLoading } = useQuery<Project[]>({
    queryKey: ["/api/projects"],
  });

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between flex-wrap gap-3 p-6 pb-0">
        <div>
          <h1 className="text-2xl font-bold" data-testid="text-dashboard-title">Projects</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage your viral video production pipeline
          </p>
        </div>
        <Link href="/new">
          <Button data-testid="button-new-project">
            <Plus className="h-4 w-4 mr-2" />
            New Project
          </Button>
        </Link>
      </div>

      <div className="flex-1 overflow-auto p-6">
        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <Card key={i}>
                <CardHeader>
                  <Skeleton className="h-5 w-3/4" />
                </CardHeader>
                <CardContent>
                  <Skeleton className="h-4 w-full mb-2" />
                  <Skeleton className="h-4 w-1/2" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : !projects || projects.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full min-h-[400px] gap-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted">
              <Sparkles className="h-8 w-8 text-muted-foreground" />
            </div>
            <div className="text-center">
              <h3 className="text-lg font-semibold">No projects yet</h3>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm">
                Create your first viral video project. Enter a topic and let AI generate a complete scenario with prompts.
              </p>
            </div>
            <Link href="/new">
              <Button data-testid="button-empty-new-project">
                <Plus className="h-4 w-4 mr-2" />
                Create First Project
              </Button>
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {projects.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ProjectCard({ project }: { project: Project }) {
  const config = statusConfig[project.status] || statusConfig.draft;
  const StatusIcon = config.icon;
  const scenario = project.scenario as any;

  return (
    <Link href={`/project/${project.id}`}>
      <Card className="cursor-pointer hover-elevate transition-colors" data-testid={`card-project-${project.id}`}>
        <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 pb-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10">
              <Film className="h-4 w-4 text-primary" />
            </div>
            <CardTitle className="text-sm font-medium truncate">{project.topic}</CardTitle>
          </div>
          <Badge variant={config.variant} className="shrink-0">
            <StatusIcon className={`h-3 w-3 mr-1 ${config.icon === Loader2 ? "animate-spin" : ""}`} />
            {config.label}
          </Badge>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            {project.totalScenes > 0 && (
              <span data-testid={`text-scenes-${project.id}`}>{project.totalScenes} scenes</span>
            )}
            {project.totalDuration > 0 && (
              <span data-testid={`text-duration-${project.id}`}>{project.totalDuration}s</span>
            )}
            <span className="ml-auto">
              {formatDistanceToNow(new Date(project.createdAt), { addSuffix: true })}
            </span>
          </div>
          {scenario?.structure && (
            <div className="mt-2">
              <Badge variant="outline" className="text-[10px]">
                {scenario.structure === "HERO" ? "Hero Story" : "Shock Facts"}
              </Badge>
            </div>
          )}
        </CardContent>
      </Card>
    </Link>
  );
}
