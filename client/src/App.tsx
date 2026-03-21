import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { ThemeProvider } from "@/lib/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/dashboard";
import NewProject from "@/pages/new-project";
import NewProjectIdea from "@/pages/new-project-idea";
import ProjectDetail from "@/pages/project-detail";
import Settings from "@/pages/settings";
import StylesPage from "@/pages/styles-page";
import SoupDashboard from "@/pages/soup-dashboard";
import SoupNewProject from "@/pages/soup-new-project";
import SoupProjectDetail from "@/pages/soup-project-detail";
import StroykaDashboard from "@/pages/stroyka-dashboard";
import StroykaNewProject from "@/pages/stroyka-new-project";
import StroykaProjectDetail from "@/pages/stroyka-project-detail";
import ZvezdyDashboard from "@/pages/zvezdy-dashboard";
import ZvezdyNewProject from "@/pages/zvezdy-new-project";
import ZvezdyProjectDetail from "@/pages/zvezdy-project-detail";
import ZvezdyNewIdea from "@/pages/zvezdy-new-idea";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Dashboard} />
      <Route path="/new" component={NewProject} />
      <Route path="/new-idea" component={NewProjectIdea} />
      <Route path="/project/:id" component={ProjectDetail} />
      <Route path="/settings" component={Settings} />
      <Route path="/styles" component={StylesPage} />
      <Route path="/soup" component={SoupDashboard} />
      <Route path="/soup/new" component={SoupNewProject} />
      <Route path="/soup/project/:id" component={SoupProjectDetail} />
      <Route path="/soup/styles" component={StylesPage} />
      <Route path="/stroyka" component={StroykaDashboard} />
      <Route path="/stroyka/new" component={StroykaNewProject} />
      <Route path="/stroyka/project/:id" component={StroykaProjectDetail} />
      <Route path="/zvezdy" component={ZvezdyDashboard} />
      <Route path="/zvezdy/new" component={ZvezdyNewProject} />
      <Route path="/zvezdy/new-idea" component={ZvezdyNewIdea} />
      <Route path="/zvezdy/project/:id" component={ZvezdyProjectDetail} />
      <Route component={NotFound} />
    </Switch>
  );
}

export default function App() {
  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  };

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider>
          <SidebarProvider style={style as React.CSSProperties}>
            <div className="flex h-screen w-full">
              <AppSidebar />
              <div className="flex flex-col flex-1 min-w-0">
                <header className="flex items-center justify-between gap-2 p-2 border-b sticky top-0 z-50 bg-background">
                  <SidebarTrigger data-testid="button-sidebar-toggle" />
                  <ThemeToggle />
                </header>
                <main className="flex-1 overflow-y-auto h-full">
                  <Router />
                </main>
              </div>
            </div>
          </SidebarProvider>
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
