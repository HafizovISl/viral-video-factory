import { useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Soup, Sparkles, ChevronRight, Loader2, Edit2, Plus, Minus, RefreshCw, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

interface SoupOption {
  id: number;
  name: string;
  description: string;
  duration: number;
  image_prompt_1: string;
  image_prompt_2: string;
  animation_prompt?: string;
  image_url_1?: null;
  image_url_2?: null;
  video_url?: null;
  video_task_id?: null;
}

const THEMES = [
  { id: "food_russian", label: "🍲 Русская еда", example: "Какой суп выберешь навсегда?" },
  { id: "food_world", label: "🌍 Мировая кухня", example: "Одна мировая кухня на всю жизнь?" },
  { id: "food_fastfood", label: "🍔 Фастфуд", example: "Один фастфуд на год?" },
  { id: "food_desserts", label: "🍰 Десерты", example: "Бесконечный десерт — какой?" },
  { id: "food_drinks", label: "🥤 Напитки", example: "Один напиток навсегда?" },
  { id: "interior", label: "🏠 Интерьер", example: "Какую кухню выберешь?" },
  { id: "beauty", label: "💅 Красота", example: "Причёска на всю жизнь?" },
  { id: "travel", label: "✈️ Путешествия", example: "Один город на всю жизнь?" },
  { id: "humor", label: "😂 Шок-юмор", example: "Что выберешь вместо туалетной бумаги?" },
  { id: "gadgets", label: "📱 Гаджеты", example: "Один гаджет навсегда?" },
  { id: "situations", label: "🤔 Ситуации", example: "Просыпаешься голодным — что съешь?" },
  { id: "custom", label: "✨ Своя идея", example: "Введи свою тему" },
];

type Step = "theme" | "generate" | "edit";

export default function SoupNewProject() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [step, setStep] = useState<Step>("theme");
  const [selectedTheme, setSelectedTheme] = useState<string>("");
  const [customPrompt, setCustomPrompt] = useState("");
  const [optionsCount, setOptionsCount] = useState(7);
  const [hook, setHook] = useState("");
  const [cta, setCta] = useState("Пиши в комментариях свой выбор!");
  const [options, setOptions] = useState<SoupOption[]>([]);

  const generateMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/soup/generate-ideas", {
        theme: selectedTheme,
        customPrompt: customPrompt || undefined,
        optionsCount,
      });
      return res.json();
    },
    onSuccess: (data: any) => {
      setHook(data.hook || "");
      setCta(data.cta || "Пиши в комментариях свой выбор!");
      setOptions(data.options || []);
      setStep("edit");
    },
    onError: () => toast({ title: "Ошибка генерации", variant: "destructive" }),
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/soup/projects", {
        hook,
        theme: selectedTheme,
        cta,
        options,
      });
      return res.json();
    },
    onSuccess: (data: any) => {
      navigate(`/soup/project/${data.id}`);
    },
    onError: () => toast({ title: "Ошибка создания проекта", variant: "destructive" }),
  });

  const updateOption = (id: number, field: keyof SoupOption, value: any) => {
    setOptions(prev => prev.map(o => o.id === id ? { ...o, [field]: value } : o));
  };

  const removeOption = (id: number) => {
    setOptions(prev => prev.filter(o => o.id !== id));
  };

  const addOption = () => {
    const newId = Math.max(0, ...options.map(o => o.id)) + 1;
    setOptions(prev => [...prev, {
      id: newId,
      name: `Вариант ${newId}`,
      description: "",
      duration: 5,
      image_prompt_1: "Hyperrealistic vertical 9:16 photo. Before state — object in closed/initial form. Studio lighting, 4K.",
      image_prompt_2: "Hyperrealistic vertical 9:16 photo. After state — object transformed/revealed. Studio lighting, 4K.",
      image_url_1: null,
      image_url_2: null,
      video_url: null,
      video_task_id: null,
    }]);
  };

  const totalDuration = options.reduce((sum, o) => sum + (o.duration || 5), 0);

  if (step === "theme") {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <div className="mb-6">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Soup className="h-6 w-6 text-primary" />
            Новый проект — Суп
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Выбери тему — AI сгенерирует вирусный хук и варианты
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-6">
          {THEMES.map(theme => (
            <button
              key={theme.id}
              data-testid={`button-theme-${theme.id}`}
              onClick={() => setSelectedTheme(theme.id)}
              className={`text-left p-3 rounded-lg border transition-all ${
                selectedTheme === theme.id
                  ? "border-primary bg-primary/10 ring-1 ring-primary"
                  : "border-border hover:border-primary/40"
              }`}
            >
              <div className="font-medium text-sm">{theme.label}</div>
              <div className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{theme.example}</div>
            </button>
          ))}
        </div>

        {selectedTheme === "custom" && (
          <div className="mb-4">
            <Textarea
              placeholder="Опиши свою идею для видео..."
              value={customPrompt}
              onChange={e => setCustomPrompt(e.target.value)}
              className="resize-none"
              rows={3}
              data-testid="textarea-custom-prompt"
            />
          </div>
        )}

        <div className="flex items-center gap-4 mb-6">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">Вариантов:</span>
            <Button
              variant="outline" size="icon"
              className="h-8 w-8"
              onClick={() => setOptionsCount(Math.max(5, optionsCount - 1))}
              data-testid="button-options-minus"
            >
              <Minus className="h-3 w-3" />
            </Button>
            <span className="text-lg font-bold w-6 text-center" data-testid="text-options-count">{optionsCount}</span>
            <Button
              variant="outline" size="icon"
              className="h-8 w-8"
              onClick={() => setOptionsCount(Math.min(10, optionsCount + 1))}
              data-testid="button-options-plus"
            >
              <Plus className="h-3 w-3" />
            </Button>
          </div>
          <span className="text-xs text-muted-foreground">~{optionsCount * 5 + 6} сек видео</span>
        </div>

        <Button
          className="w-full"
          disabled={!selectedTheme || (selectedTheme === "custom" && !customPrompt.trim()) || generateMutation.isPending}
          onClick={() => generateMutation.mutate()}
          data-testid="button-generate-ideas"
        >
          {generateMutation.isPending ? (
            <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Генерирую идеи...</>
          ) : (
            <><Sparkles className="h-4 w-4 mr-2" />Сгенерировать идеи AI</>
          )}
        </Button>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Edit2 className="h-5 w-5 text-primary" />
            Редактировать видео
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            ~{totalDuration + 6} сек · {options.length} вариантов
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline" size="sm"
            onClick={() => generateMutation.mutate()}
            disabled={generateMutation.isPending}
            data-testid="button-regenerate-ideas"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1 ${generateMutation.isPending ? "animate-spin" : ""}`} />
            Другие идеи
          </Button>
        </div>
      </div>

      <div className="space-y-4 mb-6">
        <div>
          <label className="text-sm font-medium mb-1.5 block">Хук (вопрос)</label>
          <Input
            value={hook}
            onChange={e => setHook(e.target.value)}
            placeholder="Какую пиццу выберешь навсегда?"
            data-testid="input-hook"
          />
        </div>
        <div>
          <label className="text-sm font-medium mb-1.5 block">CTA (конец видео)</label>
          <Input
            value={cta}
            onChange={e => setCta(e.target.value)}
            data-testid="input-cta"
          />
        </div>
      </div>

      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-base font-semibold">Варианты ({options.length})</h2>
        <Button variant="ghost" size="sm" onClick={addOption} data-testid="button-add-option">
          <Plus className="h-3.5 w-3.5 mr-1" />
          Добавить
        </Button>
      </div>

      <div className="space-y-3 mb-6">
        {options.map((opt, idx) => (
          <Card key={opt.id} className="border-border/60" data-testid={`card-option-${opt.id}`}>
            <CardContent className="p-4">
              <div className="flex items-start gap-3">
                <Badge variant="secondary" className="text-xs shrink-0 mt-0.5">
                  {idx + 1}
                </Badge>
                <div className="flex-1 space-y-2">
                  <div className="flex gap-2">
                    <Input
                      value={opt.name}
                      onChange={e => updateOption(opt.id, "name", e.target.value)}
                      placeholder="Название варианта"
                      className="font-medium"
                      data-testid={`input-option-name-${opt.id}`}
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      <Button variant="ghost" size="icon" className="h-9 w-9"
                        onClick={() => updateOption(opt.id, "duration", Math.max(3, opt.duration - 1))}
                        data-testid={`button-duration-minus-${opt.id}`}>
                        <Minus className="h-3 w-3" />
                      </Button>
                      <span className="text-sm w-6 text-center font-medium">{opt.duration}с</span>
                      <Button variant="ghost" size="icon" className="h-9 w-9"
                        onClick={() => updateOption(opt.id, "duration", Math.min(7, opt.duration + 1))}
                        data-testid={`button-duration-plus-${opt.id}`}>
                        <Plus className="h-3 w-3" />
                      </Button>
                    </div>
                    <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-destructive"
                      onClick={() => removeOption(opt.id)}
                      data-testid={`button-remove-option-${opt.id}`}>
                      <Minus className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <Textarea
                    value={opt.description}
                    onChange={e => updateOption(opt.id, "description", e.target.value)}
                    placeholder="Текст озвучки для этого варианта..."
                    className="resize-none text-sm"
                    rows={2}
                    data-testid={`textarea-option-desc-${opt.id}`}
                  />
                  <div className="space-y-1">
                    <Textarea
                      value={opt.image_prompt_1 || ""}
                      onChange={e => updateOption(opt.id, "image_prompt_1", e.target.value)}
                      placeholder="Кадр ДО (до трансформации)..."
                      className="resize-none text-xs text-muted-foreground"
                      rows={2}
                      data-testid={`textarea-option-prompt1-${opt.id}`}
                    />
                    <Textarea
                      value={opt.image_prompt_2 || ""}
                      onChange={e => updateOption(opt.id, "image_prompt_2", e.target.value)}
                      placeholder="Кадр ПОСЛЕ (после трансформации)..."
                      className="resize-none text-xs text-muted-foreground"
                      rows={2}
                      data-testid={`textarea-option-prompt2-${opt.id}`}
                    />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex gap-3">
        <Button variant="outline" className="flex-1" onClick={() => setStep("theme")} data-testid="button-back-to-theme">
          Назад
        </Button>
        <Button
          className="flex-1"
          disabled={!hook.trim() || options.length === 0 || createMutation.isPending}
          onClick={() => createMutation.mutate()}
          data-testid="button-create-soup-project"
        >
          {createMutation.isPending ? (
            <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Создаю...</>
          ) : (
            <><Check className="h-4 w-4 mr-2" />Создать проект<ChevronRight className="h-4 w-4 ml-1" /></>
          )}
        </Button>
      </div>
    </div>
  );
}
