import { Film, FolderOpen, Plus, Settings, Zap, Palette } from "lucide-react";
import { useLocation, Link } from "wouter";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  SidebarFooter,
} from "@/components/ui/sidebar";
import { Badge } from "@/components/ui/badge";

const menuItems = [
  { title: "Новый проект", url: "/new", icon: Plus },
  { title: "Проекты", url: "/", icon: FolderOpen },
  { title: "Стили MJ", url: "/styles", icon: Palette },
  { title: "Настройки", url: "/settings", icon: Settings },
];

export function AppSidebar() {
  const [location] = useLocation();

  return (
    <Sidebar>
      <SidebarHeader className="p-4">
        <Link href="/">
          <div className="flex items-center gap-2 cursor-pointer">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary">
              <Zap className="h-4 w-4 text-primary-foreground" />
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-semibold" data-testid="text-app-title">
                Viral Video Factory
              </span>
              <span className="text-xs text-muted-foreground">AI-конвейер</span>
            </div>
          </div>
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Конвейер</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {menuItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    asChild
                    data-active={location === item.url}
                    data-testid={`nav-${item.url === "/new" ? "new-project" : item.url === "/settings" ? "settings" : item.url === "/styles" ? "styles" : "projects"}`}
                  >
                    <Link href={item.url}>
                      <item.icon className="h-4 w-4" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Этапы конвейера</SidebarGroupLabel>
          <SidebarGroupContent>
            <div className="flex flex-col gap-2 px-2">
              <PipelineStep number={1} label="Сценарий" icon={Film} />
              <PipelineStep number={2} label="Промпты для изображений" icon={Film} />
              <PipelineStep number={3} label="Промпты для анимации" icon={Film} />
              <PipelineStep number={4} label="Озвучка / SSML" icon={Film} />
            </div>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="p-4">
        <div className="flex items-center gap-2">
          <Badge variant="secondary" className="text-xs">v2.0</Badge>
          <span className="text-xs text-muted-foreground">Reels / Shorts / TikTok</span>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}

function PipelineStep({ number, label, icon: Icon }: { number: number; label: string; icon: any }) {
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <div className="flex h-5 w-5 items-center justify-center rounded-full bg-muted text-[10px] font-bold">
        {number}
      </div>
      <span>{label}</span>
    </div>
  );
}
