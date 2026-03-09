import { Soup, Zap } from "lucide-react";

export default function SoupPlaceholder({ section }: { section: "projects" | "new" | "styles" }) {
  const titles: Record<string, string> = {
    projects: "Проекты — Суп",
    new: "Новый проект — Суп",
    styles: "Стили MJ — Суп",
  };

  return (
    <div className="flex flex-col items-center justify-center h-full min-h-[60vh] gap-6 text-center px-4">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 border border-primary/20">
        <Soup className="h-8 w-8 text-primary/60" />
      </div>
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold text-foreground">{titles[section]}</h1>
        <p className="text-sm text-muted-foreground max-w-xs">
          Конвейер «Суп» в разработке. Скоро здесь появятся инструменты для нового типа контента.
        </p>
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground border border-dashed border-muted-foreground/30 rounded-lg px-4 py-2">
        <Zap className="h-3 w-3" />
        <span>Скоро</span>
      </div>
    </div>
  );
}
