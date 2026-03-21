import { Film, FolderOpen, Plus, Settings, Zap, Palette, BookOpen, Soup, HardHat, Star, Lightbulb } from "lucide-react";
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
  SidebarSeparator,
} from "@/components/ui/sidebar";
import { Badge } from "@/components/ui/badge";

const storiesItems = [
  { title: "Новый проект", url: "/new", icon: Plus, testId: "nav-new-project" },
  { title: "Своя идея", url: "/new-idea", icon: Lightbulb, testId: "nav-new-idea" },
  { title: "Проекты", url: "/", icon: FolderOpen, testId: "nav-projects" },
  { title: "Стили MJ", url: "/styles", icon: Palette, testId: "nav-styles" },
];

const settingsItems = [
  { title: "Настройки", url: "/settings", icon: Settings, testId: "nav-settings" },
];

const soupItems = [
  { title: "Новый проект", url: "/soup/new", icon: Plus, testId: "nav-soup-new-project" },
  { title: "Проекты", url: "/soup", icon: FolderOpen, testId: "nav-soup-projects" },
  { title: "Стили MJ", url: "/soup/styles", icon: Palette, testId: "nav-soup-styles" },
];

const stroykaItems = [
  { title: "Новый проект", url: "/stroyka/new", icon: Plus, testId: "nav-stroyka-new-project" },
  { title: "Проекты", url: "/stroyka", icon: FolderOpen, testId: "nav-stroyka-projects" },
];

const zvezdyItems = [
  { title: "Новый проект", url: "/zvezdy/new", icon: Plus, testId: "nav-zvezdy-new-project" },
  { title: "Своя идея", url: "/zvezdy/new-idea", icon: Lightbulb, testId: "nav-zvezdy-new-idea" },
  { title: "Проекты", url: "/zvezdy", icon: FolderOpen, testId: "nav-zvezdy-projects" },
];

export function AppSidebar() {
  const [location] = useLocation();

  const isActive = (url: string) => {
    if (url === "/") return location === "/";
    return location === url || location.startsWith(url + "/");
  };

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
          <SidebarGroupLabel className="flex items-center gap-1.5">
            <BookOpen className="h-3 w-3" />
            Истории
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {storiesItems.map((item) => (
                <SidebarMenuItem key={item.title + "-stories"}>
                  <SidebarMenuButton
                    asChild
                    data-active={isActive(item.url)}
                    data-testid={item.testId}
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
          <SidebarGroupContent>
            <SidebarMenu>
              {settingsItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    asChild
                    data-active={isActive(item.url)}
                    data-testid={item.testId}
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

        <SidebarSeparator />

        <SidebarGroup>
          <SidebarGroupLabel className="flex items-center gap-1.5">
            <Soup className="h-3 w-3" />
            Суп
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {soupItems.map((item) => (
                <SidebarMenuItem key={item.title + "-soup"}>
                  <SidebarMenuButton
                    asChild
                    data-active={isActive(item.url)}
                    data-testid={item.testId}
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
          <SidebarGroupLabel className="flex items-center gap-1.5">
            <HardHat className="h-3 w-3" />
            Стройка
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {stroykaItems.map((item) => (
                <SidebarMenuItem key={item.title + "-stroyka"}>
                  <SidebarMenuButton
                    asChild
                    data-active={isActive(item.url)}
                    data-testid={item.testId}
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
          <SidebarGroupLabel className="flex items-center gap-1.5">
            <Star className="h-3 w-3" />
            Звёзды
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {zvezdyItems.map((item) => (
                <SidebarMenuItem key={item.title + "-zvezdy"}>
                  <SidebarMenuButton
                    asChild
                    data-active={isActive(item.url)}
                    data-testid={item.testId}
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
