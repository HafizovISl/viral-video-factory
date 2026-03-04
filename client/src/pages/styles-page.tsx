import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Plus, Trash2, Image, Loader2, Sparkles, Tag, ExternalLink, Link2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { SrefPreset } from "@shared/schema";

function PresetCard({ preset }: { preset: SrefPreset }) {
  const { toast } = useToast();
  const [generatingPreview, setGeneratingPreview] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [urlInput, setUrlInput] = useState("");

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", `/api/sref-presets/${preset.id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sref-presets"] });
      toast({ title: "Стиль удалён" });
    },
    onError: (err: any) => {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    },
  });

  const handleGeneratePreview = async () => {
    setGeneratingPreview(true);
    try {
      const res = await apiRequest("POST", `/api/sref-presets/${preset.id}/generate-preview`, {});
      const data = await res.json();
      if (!data.id) throw new Error(data.message || "Ошибка генерации");
      queryClient.invalidateQueries({ queryKey: ["/api/sref-presets"] });
      toast({ title: "Превью готово!" });
    } catch (err: any) {
      toast({ title: "Ошибка генерации превью", description: err.message, variant: "destructive" });
    } finally {
      setGeneratingPreview(false);
    }
  };

  const handleSaveUrl = async () => {
    const url = urlInput.trim();
    if (!url) return;
    try {
      await apiRequest("PATCH", `/api/sref-presets/${preset.id}`, { previewUrl: url });
      queryClient.invalidateQueries({ queryKey: ["/api/sref-presets"] });
      setShowUrlInput(false);
      setUrlInput("");
      toast({ title: "Превью сохранено!" });
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    }
  };

  return (
    <Card data-testid={`card-sref-${preset.id}`}>
      <CardContent className="p-4 flex flex-col gap-3">
        <div className="flex gap-4">
          <div className="shrink-0">
            {preset.previewUrl ? (
              <img
                src={preset.previewUrl}
                alt={preset.code}
                className="h-24 w-14 object-cover rounded-md border border-border"
                data-testid={`img-sref-preview-${preset.id}`}
              />
            ) : (
              <div className="h-24 w-14 rounded-md border border-dashed border-border flex items-center justify-center bg-muted/30">
                <Image className="h-5 w-5 text-muted-foreground" />
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <code className="text-sm font-mono font-bold" data-testid={`text-sref-code-${preset.id}`}>
                {preset.code}
              </code>
              <Badge variant="outline" className="text-xs">--sref</Badge>
            </div>

            <p className="text-sm text-muted-foreground line-clamp-2" data-testid={`text-sref-desc-${preset.id}`}>
              {preset.description}
            </p>

            {preset.tags && preset.tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {preset.tags.map(tag => (
                  <Badge key={tag} variant="secondary" className="text-xs gap-1">
                    <Tag className="h-2.5 w-2.5" />
                    {tag}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          <div className="shrink-0 flex flex-col gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowUrlInput(v => !v)}
              title="Вставить URL превью"
              data-testid={`button-url-preview-${preset.id}`}
            >
              <Link2 className="h-3.5 w-3.5" />
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handleGeneratePreview}
              disabled={generatingPreview}
              data-testid={`button-preview-${preset.id}`}
              title="Сгенерировать превью через Midjourney"
            >
              {generatingPreview ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
              className="text-destructive hover:text-destructive hover:bg-destructive/10"
              data-testid={`button-delete-sref-${preset.id}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {showUrlInput && (
          <div className="flex gap-2">
            <input
              value={urlInput}
              onChange={e => setUrlInput(e.target.value)}
              placeholder="Вставьте URL изображения..."
              className="flex-1 rounded-md border border-border bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
              data-testid={`input-preview-url-${preset.id}`}
              onKeyDown={e => e.key === "Enter" && handleSaveUrl()}
              autoFocus
            />
            <Button size="sm" onClick={handleSaveUrl} disabled={!urlInput.trim()} data-testid={`button-save-url-${preset.id}`}>
              <Check className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function StylesPage() {
  const { toast } = useToast();
  const [newCode, setNewCode] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newTags, setNewTags] = useState("");
  const [newPreviewUrl, setNewPreviewUrl] = useState("");

  const { data: presets = [], isLoading } = useQuery<SrefPreset[]>({
    queryKey: ["/api/sref-presets"],
  });

  const createMutation = useMutation({
    mutationFn: async (data: { code: string; description: string; tags: string[]; previewUrl?: string }) => {
      const res = await apiRequest("POST", "/api/sref-presets", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sref-presets"] });
      setNewCode("");
      setNewDesc("");
      setNewTags("");
      setNewPreviewUrl("");
      toast({ title: "Стиль добавлен!" });
    },
    onError: (err: any) => {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    },
  });

  const handleCreate = () => {
    const code = newCode.trim();
    const desc = newDesc.trim();
    if (!code) {
      toast({ title: "Введите код sref", variant: "destructive" });
      return;
    }
    if (!desc) {
      toast({ title: "Введите описание стиля", variant: "destructive" });
      return;
    }
    const tags = newTags.split(",").map(t => t.trim()).filter(Boolean);
    const payload: any = { code, description: desc, tags };
    if (newPreviewUrl.trim()) payload.previewUrl = newPreviewUrl.trim();
    createMutation.mutate(payload);
  };

  return (
    <div className="p-6 max-w-3xl mx-auto flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Стили Midjourney (sref)</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Управляйте пресетами стилей —{" "}
          <code className="text-xs bg-muted px-1 rounded">--sref</code> кодами для Midjourney.
          Claude автоматически подберёт лучший стиль по теме проекта.
        </p>
      </div>

      <Card>
        <CardContent className="p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2 mb-1">
            <Plus className="h-4 w-4 text-primary" />
            <span className="text-sm font-medium">Добавить стиль</span>
          </div>

          <div className="flex gap-2">
            <input
              value={newCode}
              onChange={e => setNewCode(e.target.value)}
              placeholder="Sref код (напр. 2111397844)"
              className="flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
              data-testid="input-sref-code"
            />
            <Button
              onClick={handleCreate}
              disabled={createMutation.isPending}
              data-testid="button-add-sref"
            >
              {createMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            </Button>
          </div>

          <input
            value={newDesc}
            onChange={e => setNewDesc(e.target.value)}
            placeholder="Описание стиля (напр. Morning Monsters — animated red/green/black style)"
            className="rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
            data-testid="input-sref-description"
          />

          <input
            value={newTags}
            onChange={e => setNewTags(e.target.value)}
            placeholder="Теги через запятую (напр. dark, animated, monsters)"
            className="rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
            data-testid="input-sref-tags"
          />

          <input
            value={newPreviewUrl}
            onChange={e => setNewPreviewUrl(e.target.value)}
            placeholder="URL превью (необязательно — вставьте ссылку на изображение)"
            className="rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
            data-testid="input-sref-preview-url"
          />

          <p className="text-xs text-muted-foreground">
            Найти коды можно на{" "}
            <a
              href="https://www.midjourney.com/explore"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary hover:underline inline-flex items-center gap-0.5"
            >
              Midjourney Explore <ExternalLink className="h-3 w-3" />
            </a>. Правый клик по картинке → "Копировать адрес изображения" — вставьте в поле URL.
          </p>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin mr-2" />
          Загрузка...
        </div>
      ) : presets.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground gap-3">
          <Sparkles className="h-10 w-10 opacity-30" />
          <p className="text-sm">Нет стилей. Добавьте первый sref-пресет выше.</p>
          <p className="text-xs max-w-sm">
            Sref-коды задают уникальный визуальный стиль для всех изображений проекта.
            Claude автоматически подберёт лучший код по теме видео.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {presets.map(preset => (
            <PresetCard key={preset.id} preset={preset} />
          ))}
        </div>
      )}
    </div>
  );
}
