import { useState, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Trash2, Loader2, Sparkles, Tag, Upload, Wand2, Plus, CheckCircle2, XCircle, Images, Palette } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { SrefPreset, NbStylePreset } from "@shared/schema";

// ─── Sref Preset Card ─────────────────────────────────────────────────────────

function SrefPresetCard({ preset }: { preset: SrefPreset }) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", `/api/sref-presets/${preset.id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sref-presets"] });
    },
    onError: (err: any) => {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    },
  });

  const handleReplacePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("image", file);
      const res = await fetch(`/api/sref-presets/${preset.id}/upload-preview`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message);
      queryClient.invalidateQueries({ queryKey: ["/api/sref-presets"] });
      toast({ title: "Фото обновлено!" });
    } catch (err: any) {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <Card data-testid={`card-sref-${preset.id}`}>
      <CardContent className="p-4 flex gap-4">
        <div
          className="shrink-0 relative cursor-pointer group"
          onClick={() => fileInputRef.current?.click()}
          title="Нажмите для замены фото"
        >
          {preset.previewUrl ? (
            <>
              <img
                src={preset.previewUrl}
                alt={preset.code}
                className="h-24 w-16 object-cover rounded-md border border-border"
                data-testid={`img-sref-preview-${preset.id}`}
              />
              <div className="absolute inset-0 bg-black/50 rounded-md opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                {uploading ? <Loader2 className="h-4 w-4 text-white animate-spin" /> : <Upload className="h-4 w-4 text-white" />}
              </div>
            </>
          ) : (
            <div className="h-24 w-16 rounded-md border border-dashed border-border flex items-center justify-center bg-muted/30 hover:bg-muted/50 transition-colors">
              {uploading ? <Loader2 className="h-5 w-5 text-muted-foreground animate-spin" /> : <Upload className="h-5 w-5 text-muted-foreground" />}
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleReplacePhoto}
            data-testid={`input-replace-photo-${preset.id}`}
          />
        </div>

        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <code className="text-sm font-mono font-bold" data-testid={`text-sref-code-${preset.id}`}>
            --sref {preset.code}
          </code>
          <p className="text-sm text-foreground/80 line-clamp-2" data-testid={`text-sref-desc-${preset.id}`}>
            {preset.description}
          </p>
          {preset.tags && preset.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-0.5">
              {preset.tags.map(tag => (
                <Badge key={tag} variant="secondary" className="text-xs gap-1">
                  <Tag className="h-2.5 w-2.5" />
                  {tag}
                </Badge>
              ))}
            </div>
          )}
        </div>

        <div className="shrink-0">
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
      </CardContent>
    </Card>
  );
}

// ─── NB Style Card ────────────────────────────────────────────────────────────

function NbStyleCard({ preset }: { preset: NbStylePreset }) {
  const { toast } = useToast();

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", `/api/nb-style-presets/${preset.id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/nb-style-presets"] });
      toast({ title: "Стиль удалён" });
    },
    onError: (err: any) => {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    },
  });

  return (
    <Card data-testid={`card-nb-style-${preset.id}`}>
      <CardContent className="p-4 flex gap-4">
        <div className="shrink-0">
          <img
            src={preset.imageUrl}
            alt={preset.name}
            className="h-28 w-20 object-cover rounded-md border border-border"
            data-testid={`img-nb-style-${preset.id}`}
          />
        </div>

        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <p className="text-sm font-bold" data-testid={`text-nb-style-name-${preset.id}`}>
            {preset.name}
          </p>
          {preset.colorPalette && (
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <Palette className="h-3 w-3 shrink-0" />
              {preset.colorPalette}
            </p>
          )}
          {preset.atmosphere && (
            <Badge variant="outline" className="text-xs w-fit capitalize">
              {preset.atmosphere}
            </Badge>
          )}
          <p className="text-xs text-foreground/70 line-clamp-2 mt-0.5">
            {preset.description}
          </p>
          {preset.tags && preset.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-0.5">
              {preset.tags.map(tag => (
                <Badge key={tag} variant="secondary" className="text-xs gap-1">
                  <Tag className="h-2.5 w-2.5" />
                  {tag}
                </Badge>
              ))}
            </div>
          )}
        </div>

        <div className="shrink-0">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => deleteMutation.mutate()}
            disabled={deleteMutation.isPending}
            className="text-destructive hover:text-destructive hover:bg-destructive/10"
            data-testid={`button-delete-nb-style-${preset.id}`}
          >
            {deleteMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Batch result type ────────────────────────────────────────────────────────

type BatchResult = { file: string; ok: boolean; code?: string; error?: string };

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function StylesPage() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<"midjourney" | "nb">("midjourney");

  // ── Midjourney state ──
  const analyzeInputRef = useRef<HTMLInputElement>(null);
  const [batchActive, setBatchActive] = useState(false);
  const [batchTotal, setBatchTotal] = useState(0);
  const [batchDone, setBatchDone] = useState(0);
  const [batchResults, setBatchResults] = useState<BatchResult[]>([]);
  const [showManual, setShowManual] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newTags, setNewTags] = useState("");

  // ── NB style state ──
  const nbUploadRef = useRef<HTMLInputElement>(null);
  const [nbBatchActive, setNbBatchActive] = useState(false);
  const [nbBatchTotal, setNbBatchTotal] = useState(0);
  const [nbBatchDone, setNbBatchDone] = useState(0);
  const [nbBatchResults, setNbBatchResults] = useState<BatchResult[]>([]);

  const { data: srefPresets = [], isLoading: srefLoading } = useQuery<SrefPreset[]>({
    queryKey: ["/api/sref-presets"],
    enabled: activeTab === "midjourney",
  });

  const { data: nbPresets = [], isLoading: nbLoading } = useQuery<NbStylePreset[]>({
    queryKey: ["/api/nb-style-presets"],
    enabled: activeTab === "nb",
  });

  const createSrefMutation = useMutation({
    mutationFn: async (data: { code: string; description: string; tags: string[] }) => {
      const res = await apiRequest("POST", "/api/sref-presets", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/sref-presets"] });
      setNewCode(""); setNewDesc(""); setNewTags("");
      setShowManual(false);
      toast({ title: "Стиль добавлен!" });
    },
    onError: (err: any) => {
      toast({ title: "Ошибка", description: err.message, variant: "destructive" });
    },
  });

  const analyzeSingleFile = async (file: File): Promise<BatchResult> => {
    const formData = new FormData();
    formData.append("image", file);
    try {
      const res = await fetch("/api/sref-presets/analyze-image", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Ошибка анализа");
      return { file: file.name, ok: true, code: data.code };
    } catch (err: any) {
      return { file: file.name, ok: false, error: err.message };
    }
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    setBatchActive(true);
    setBatchTotal(files.length);
    setBatchDone(0);
    setBatchResults([]);

    const results: BatchResult[] = [];

    for (const file of files) {
      const result = await analyzeSingleFile(file);
      results.push(result);
      setBatchDone(prev => prev + 1);
      setBatchResults([...results]);
      if (result.ok) queryClient.invalidateQueries({ queryKey: ["/api/sref-presets"] });
      if (files.indexOf(file) < files.length - 1) {
        await new Promise(r => setTimeout(r, 800));
      }
    }

    const successCount = results.filter(r => r.ok).length;
    const failCount = results.filter(r => !r.ok).length;
    toast({
      title: successCount > 0 ? `Добавлено ${successCount} стилей` : "Ни один стиль не добавлен",
      description: failCount > 0 ? `${failCount} файлов не удалось распознать` : undefined,
      variant: failCount === results.length ? "destructive" : "default",
    });

    if (analyzeInputRef.current) analyzeInputRef.current.value = "";
  };

  const handleNbFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    setNbBatchActive(true);
    setNbBatchTotal(files.length);
    setNbBatchDone(0);
    setNbBatchResults([]);

    const results: BatchResult[] = [];

    for (const file of files) {
      try {
        const formData = new FormData();
        formData.append("image", file);
        const res = await fetch("/api/nb-style-presets/analyze-image", { method: "POST", body: formData });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || "Ошибка анализа");
        results.push({ file: file.name, ok: true });
        queryClient.invalidateQueries({ queryKey: ["/api/nb-style-presets"] });
      } catch (err: any) {
        results.push({ file: file.name, ok: false, error: err.message });
      }
      setNbBatchDone(prev => prev + 1);
      setNbBatchResults([...results]);
      if (files.indexOf(file) < files.length - 1) {
        await new Promise(r => setTimeout(r, 500));
      }
    }

    const successCount = results.filter(r => r.ok).length;
    const failCount = results.filter(r => !r.ok).length;
    toast({
      title: successCount > 0 ? `Добавлено ${successCount} стилей` : "Ни один стиль не добавлен",
      description: failCount > 0 ? `${failCount} файлов не удалось распознать` : undefined,
      variant: failCount === results.length ? "destructive" : "default",
    });

    if (nbUploadRef.current) nbUploadRef.current.value = "";
  };

  const handleManualCreate = () => {
    const code = newCode.trim();
    const desc = newDesc.trim();
    if (!code || !desc) { toast({ title: "Заполните код и описание", variant: "destructive" }); return; }
    const tags = newTags.split(",").map(t => t.trim()).filter(Boolean);
    createSrefMutation.mutate({ code, description: desc, tags });
  };

  const isProcessing = batchActive && batchDone < batchTotal;
  const progressPct = batchTotal > 0 ? Math.round((batchDone / batchTotal) * 100) : 0;

  return (
    <div className="p-6 max-w-3xl mx-auto flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Стили генерации</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Управление стилями для Midjourney (sref-коды) и Nano Banana (визуальные референсы)
        </p>
      </div>

      {/* Tab switcher */}
      <div className="flex gap-2 border-b border-border">
        <button
          onClick={() => setActiveTab("midjourney")}
          className={`pb-3 px-1 text-sm font-medium border-b-2 transition-colors ${activeTab === "midjourney" ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          data-testid="tab-midjourney"
        >
          Midjourney (sref)
        </button>
        <button
          onClick={() => setActiveTab("nb")}
          className={`pb-3 px-1 text-sm font-medium border-b-2 transition-colors ${activeTab === "nb" ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          data-testid="tab-nb-styles"
        >
          Nano Banana (референсы)
        </button>
      </div>

      {/* ── Midjourney Tab ── */}
      {activeTab === "midjourney" && (
        <>
          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="p-6 flex flex-col items-center gap-4 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/20">
                {isProcessing ? <Loader2 className="h-7 w-7 text-primary animate-spin" /> : <Wand2 className="h-7 w-7 text-primary" />}
              </div>
              <div>
                <h2 className="text-base font-semibold">
                  {isProcessing ? `Обрабатываю ${batchDone} из ${batchTotal}...` : "Загрузить скриншоты стилей"}
                </h2>
                <p className="text-sm text-muted-foreground mt-1">
                  {isProcessing
                    ? "GPT-4o Vision анализирует каждый скриншот и извлекает sref-код"
                    : "Выбери один или несколько скриншотов сразу. Остальное сделает ИИ."}
                </p>
              </div>
              {isProcessing && (
                <div className="w-full max-w-xs flex flex-col gap-2">
                  <Progress value={progressPct} className="h-2" />
                  <p className="text-xs text-muted-foreground">{progressPct}% завершено</p>
                </div>
              )}
              <Button
                size="lg"
                onClick={() => analyzeInputRef.current?.click()}
                disabled={isProcessing}
                className="w-full max-w-xs"
                data-testid="button-analyze-screenshot"
              >
                {isProcessing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Images className="h-4 w-4 mr-2" />}
                {isProcessing ? "Обрабатываю..." : "Выбрать скриншоты"}
              </Button>
              <input ref={analyzeInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleFilesSelected} data-testid="input-analyze-image" />
              <p className="text-xs text-muted-foreground max-w-sm">
                Можно выбрать сразу много файлов. Скриншот должен содержать строку{" "}
                <code className="bg-muted px-1 rounded">--sref 2111397844</code>.
              </p>
            </CardContent>
          </Card>

          {batchResults.length > 0 && (
            <Card>
              <CardContent className="p-4 flex flex-col gap-2">
                <p className="text-sm font-medium mb-1">Результаты обработки:</p>
                {batchResults.map((r, i) => (
                  <div key={i} className="flex items-center gap-2 text-sm">
                    {r.ok ? <CheckCircle2 className="h-4 w-4 text-green-500 shrink-0" /> : <XCircle className="h-4 w-4 text-destructive shrink-0" />}
                    <span className="text-muted-foreground truncate max-w-[200px]" title={r.file}>{r.file}</span>
                    {r.ok && r.code && <code className="text-xs text-primary">--sref {r.code}</code>}
                    {!r.ok && r.error && <span className="text-destructive text-xs truncate">{r.error}</span>}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <div>
            <button
              onClick={() => setShowManual(v => !v)}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
              data-testid="button-toggle-manual"
            >
              <Plus className="h-3.5 w-3.5" />
              Добавить вручную (ввести код и описание самостоятельно)
            </button>
            {showManual && (
              <Card className="mt-3">
                <CardContent className="p-4 flex flex-col gap-3">
                  <div className="flex gap-2">
                    <input value={newCode} onChange={e => setNewCode(e.target.value)} placeholder="Sref код (напр. 2111397844)"
                      className="flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50" data-testid="input-sref-code" />
                    <Button onClick={handleManualCreate} disabled={createSrefMutation.isPending} data-testid="button-add-sref">
                      {createSrefMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                    </Button>
                  </div>
                  <input value={newDesc} onChange={e => setNewDesc(e.target.value)} placeholder="Описание стиля"
                    className="rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50" data-testid="input-sref-description" />
                  <input value={newTags} onChange={e => setNewTags(e.target.value)} placeholder="Теги через запятую"
                    className="rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50" data-testid="input-sref-tags" />
                </CardContent>
              </Card>
            )}
          </div>

          {srefLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />Загрузка...
            </div>
          ) : srefPresets.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground gap-3">
              <Sparkles className="h-10 w-10 opacity-30" />
              <p className="text-sm">Нет стилей. Загрузи первый скриншот выше.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p className="text-xs text-muted-foreground">{srefPresets.length} стилей сохранено</p>
              {srefPresets.map(preset => <SrefPresetCard key={preset.id} preset={preset} />)}
            </div>
          )}
        </>
      )}

      {/* ── Nano Banana Tab ── */}
      {activeTab === "nb" && (
        <>
          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="p-6 flex flex-col items-center gap-4 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/20">
                {nbBatchActive && nbBatchDone < nbBatchTotal
                  ? <Loader2 className="h-7 w-7 text-primary animate-spin" />
                  : <Palette className="h-7 w-7 text-primary" />}
              </div>
              <div>
                <h2 className="text-base font-semibold">
                  {nbBatchActive && nbBatchDone < nbBatchTotal
                    ? `Анализирую ${nbBatchDone + 1} из ${nbBatchTotal}...`
                    : "Загрузить мудборды / референсы"}
                </h2>
                <p className="text-sm text-muted-foreground mt-1">
                  {nbBatchActive && nbBatchDone < nbBatchTotal
                    ? "GPT-4o Vision определяет палитру, атмосферу и теги"
                    : "Выбери одно или несколько изображений — ИИ определит стиль каждого"}
                </p>
              </div>

              {nbBatchActive && nbBatchTotal > 0 && (
                <div className="w-full max-w-xs flex flex-col gap-1.5">
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>{nbBatchDone} из {nbBatchTotal} обработано</span>
                    <span>{Math.round((nbBatchDone / nbBatchTotal) * 100)}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full bg-primary transition-all duration-300 rounded-full"
                      style={{ width: `${Math.round((nbBatchDone / nbBatchTotal) * 100)}%` }}
                    />
                  </div>
                  <div className="flex flex-col gap-0.5 mt-1 text-left max-h-24 overflow-y-auto">
                    {nbBatchResults.map((r, i) => (
                      <div key={i} className="flex items-center gap-1.5 text-xs">
                        {r.ok
                          ? <CheckCircle2 className="h-3 w-3 text-green-500 shrink-0" />
                          : <XCircle className="h-3 w-3 text-red-500 shrink-0" />}
                        <span className="truncate text-muted-foreground">{r.file}</span>
                        {!r.ok && r.error && <span className="text-red-400 shrink-0">— {r.error}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <Button
                size="lg"
                onClick={() => nbUploadRef.current?.click()}
                disabled={nbBatchActive && nbBatchDone < nbBatchTotal}
                className="w-full max-w-xs"
                data-testid="button-upload-nb-style"
              >
                {nbBatchActive && nbBatchDone < nbBatchTotal
                  ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Анализирую...</>
                  : <><Upload className="h-4 w-4 mr-2" />Выбрать изображения</>}
              </Button>
              <input ref={nbUploadRef} type="file" accept="image/*" multiple className="hidden" onChange={handleNbFileSelected} data-testid="input-nb-style-image" />

              <p className="text-xs text-muted-foreground max-w-sm">
                Подойдёт любой мудборд, арт-референс или стильное изображение. Можно выбрать сразу несколько файлов.
              </p>
            </CardContent>
          </Card>

          {nbLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />Загрузка...
            </div>
          ) : nbPresets.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground gap-3">
              <Palette className="h-10 w-10 opacity-30" />
              <p className="text-sm">Нет стилей. Загрузи первый референс выше.</p>
              <p className="text-xs opacity-60 max-w-xs">
                Выбранный стиль будет передан в Nano Banana как визуальный референс — ИИ постарается сохранить палитру и настроение.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p className="text-xs text-muted-foreground">{nbPresets.length} стилей сохранено</p>
              {nbPresets.map(preset => <NbStyleCard key={preset.id} preset={preset} />)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
