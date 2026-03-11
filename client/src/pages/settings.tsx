import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Settings as SettingsIcon, CheckCircle, XCircle, Key, ExternalLink } from "lucide-react";

interface ServiceStatus {
  id: string;
  name: string;
  description: string;
  configured: boolean;
  envKey: string;
}

export default function Settings() {
  const { data, isLoading } = useQuery<{ services: ServiceStatus[]; credits: number | null }>({
    queryKey: ["/api/settings/status"],
  });

  const services = data?.services;
  const credits = data?.credits ?? null;
  const configuredCount = services?.filter((s) => s.configured).length ?? 0;
  const totalCount = services?.length ?? 0;

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-2xl mx-auto space-y-6">
        <div>
          <h1
            className="text-2xl font-bold flex items-center gap-2"
            data-testid="text-settings-title"
          >
            <SettingsIcon className="h-6 w-6" />
            Настройки
          </h1>
          <p className="text-muted-foreground mt-1">
            Статус подключённых сервисов и API-ключей
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Key className="h-5 w-5" />
                API-ключи
              </div>
              {!isLoading && (
                <Badge variant={configuredCount === totalCount ? "default" : "secondary"}>
                  {configuredCount} / {totalCount} подключено
                </Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-16 rounded-md bg-muted animate-pulse"
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                {services?.map((service) => (
                  <div
                    key={service.id}
                    className="flex items-center justify-between gap-4 p-3 rounded-md border flex-wrap"
                    data-testid={`service-status-${service.id}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {service.configured ? (
                        <CheckCircle className="h-5 w-5 text-green-500 shrink-0" />
                      ) : (
                        <XCircle className="h-5 w-5 text-destructive shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-medium text-sm" data-testid={`text-service-name-${service.id}`}>
                          {service.name}
                        </div>
                        <div className="text-xs text-muted-foreground" data-testid={`text-service-desc-${service.id}`}>
                          {service.description}
                        </div>
                      </div>
                    </div>
                    <Badge
                      variant={service.configured ? "default" : "outline"}
                      data-testid={`badge-status-${service.id}`}
                    >
                      {service.configured ? "Подключён" : "Не настроен"}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Как добавить ключи</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              API-ключи хранятся безопасно в Secrets проекта. Чтобы добавить
              или изменить ключ:
            </p>
            <ol className="list-decimal list-inside space-y-1.5">
              <li>
                Откройте вкладку <strong>Secrets</strong> в боковой панели Replit
              </li>
              <li>
                Добавьте переменную с нужным именем (например{" "}
                <code className="bg-muted px-1 py-0.5 rounded text-xs">
                  CLAUDE_API_KEY
                </code>
                )
              </li>
              <li>Вставьте ваш ключ как значение</li>
              <li>Перезапустите приложение</li>
            </ol>
            <div className="pt-2 space-y-2">
              <p className="font-medium text-foreground">Где получить ключи:</p>
              <div className="flex flex-col gap-1.5">
                <a
                  href="https://console.anthropic.com/settings/keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                  data-testid="link-claude-keys"
                >
                  Claude API (Anthropic)
                  <ExternalLink className="h-3 w-3" />
                </a>
                <a
                  href="https://kie.ai"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                  data-testid="link-kieai-keys"
                >
                  Kie.ai (Nano Banana + Grok Imagine)
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
