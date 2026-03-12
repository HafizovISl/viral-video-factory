import { useState, useEffect, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { Sparkles, RefreshCw, ArrowRight, Check, Star, Skull, Sword, Laugh, Trophy, Eye, Plus, Hammer, Landmark, ThumbsDown, ThumbsUp, Trash2, Bot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

export interface TopicItem {
  title: string;
  fingerprint?: string;
  hook?: string;
  description: string;
  moral?: string;
  key_facts: string[];
  viral_potential: number;
  structure_type: "russia_dark" | "russia_hero" | "sacred" | "dark_system" | "dark_everyday" | "conspiracy" | "world_hero" | "wonder" | "absurd" | "shock" | "hero" | "mystery" | "dark_power" | "ancient" | "triumph";
  atmosphere: string;
  why_viral?: string;
}

interface FeedbackPattern {
  title: string;
  structure_type: string;
  keywords: string[];
  atmosphere: string;
  why_viral?: string;
  description?: string;
  savedAt: number;
}

interface TopicSelectorProps {
  onSelect: (topic: string, metadata?: Partial<TopicItem>) => void;
  onSelectBatch?: (topics: Array<{ topic: string; metadata: Partial<TopicItem> }>) => void;
}

const DISLIKED_KEY = "vvf_disliked_topics";
const LIKED_KEY = "vvf_liked_topics";
const MAX_STORED = 50;

function loadFromStorage(key: string): FeedbackPattern[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as FeedbackPattern[]) : [];
  } catch { return []; }
}

function saveToStorage(key: string, list: FeedbackPattern[]) {
  try { localStorage.setItem(key, JSON.stringify(list.slice(-MAX_STORED))); } catch {}
}

function topicToPattern(topic: TopicItem): FeedbackPattern {
  const words = topic.title.split(/[\s—–,]+/).filter(w => w.length > 3).slice(0, 4);
  const factWords = topic.key_facts[0]?.split(/[\s,]+/).filter(w => w.length > 3).slice(0, 3) ?? [];
  return {
    title: topic.title,
    structure_type: topic.structure_type,
    keywords: [...new Set([...words, ...factWords])],
    atmosphere: topic.atmosphere,
    why_viral: topic.why_viral,
    description: topic.description,
    savedAt: Date.now(),
  };
}

const COLUMN_CONFIG: Record<string, {
  label: string; emoji: string; color: string;
  headerBg: string; border: string; selectedBorder: string; cardBg: string;
}> = {
  russia_dark:   { label: "🇷🇺 Тёмные страницы",  emoji: "💀", color: "text-red-400",       headerBg: "bg-red-950/60 border-red-500/40",         border: "border-red-900/40",       selectedBorder: "border-red-400 ring-1 ring-red-400/30 bg-red-950/30",           cardBg: "hover:bg-red-950/20" },
  russia_hero:   { label: "🇷🇺 Герои и победы",  emoji: "⚔️", color: "text-amber-300",     headerBg: "bg-amber-950/60 border-amber-500/40",     border: "border-amber-900/40",     selectedBorder: "border-amber-400 ring-1 ring-amber-400/30 bg-amber-950/30",     cardBg: "hover:bg-amber-950/20" },
  sacred:        { label: "Вера и табу ★",        emoji: "🔥", color: "text-rose-300",      headerBg: "bg-rose-950/60 border-rose-500/40",       border: "border-rose-900/40",      selectedBorder: "border-rose-400 ring-1 ring-rose-400/30 bg-rose-950/30",        cardBg: "hover:bg-rose-950/20" },
  dark_system:   { label: "Системное зло",        emoji: "🏭", color: "text-orange-400",    headerBg: "bg-orange-950/60 border-orange-500/40",   border: "border-orange-900/40",    selectedBorder: "border-orange-400 ring-1 ring-orange-400/30 bg-orange-950/30",  cardBg: "hover:bg-orange-950/20" },
  dark_everyday: { label: "История вещей",        emoji: "🪦", color: "text-violet-400",    headerBg: "bg-violet-950/60 border-violet-500/40",   border: "border-violet-900/40",    selectedBorder: "border-violet-400 ring-1 ring-violet-400/30 bg-violet-950/30",  cardBg: "hover:bg-violet-950/20" },
  conspiracy:    { label: "Тайны и загадки",      emoji: "👁",  color: "text-purple-400",    headerBg: "bg-purple-950/60 border-purple-500/40",   border: "border-purple-900/40",    selectedBorder: "border-purple-400 ring-1 ring-purple-400/30 bg-purple-950/30",  cardBg: "hover:bg-purple-950/20" },
  world_hero:    { label: "Один против мира",     emoji: "⚡", color: "text-blue-400",      headerBg: "bg-blue-950/60 border-blue-500/40",       border: "border-blue-900/40",      selectedBorder: "border-blue-400 ring-1 ring-blue-400/30 bg-blue-950/30",        cardBg: "hover:bg-blue-950/20" },
  wonder:        { label: "Чудо",                 emoji: "🌅", color: "text-sky-300",       headerBg: "bg-sky-950/60 border-sky-400/40",         border: "border-sky-900/40",       selectedBorder: "border-sky-400 ring-1 ring-sky-400/30 bg-sky-950/30",          cardBg: "hover:bg-sky-950/20" },
  absurd:        { label: "Абсурд истории",       emoji: "😂", color: "text-emerald-400",   headerBg: "bg-emerald-950/60 border-emerald-500/40", border: "border-emerald-900/40",   selectedBorder: "border-emerald-400 ring-1 ring-emerald-400/30 bg-emerald-950/30", cardBg: "hover:bg-emerald-950/20" },
  shock:         { label: "Шоковый факт",         emoji: "💀", color: "text-red-400",       headerBg: "bg-red-950/60 border-red-500/40",         border: "border-red-900/40",       selectedBorder: "border-red-400 ring-1 ring-red-400/30 bg-red-950/30",           cardBg: "hover:bg-red-950/20" },
  hero:          { label: "Герой",                emoji: "⚡", color: "text-blue-400",      headerBg: "bg-blue-950/60 border-blue-500/40",       border: "border-blue-900/40",      selectedBorder: "border-blue-400 ring-1 ring-blue-400/30 bg-blue-950/30",        cardBg: "hover:bg-blue-950/20" },
  mystery:       { label: "Загадка",              emoji: "👁",  color: "text-purple-400",    headerBg: "bg-purple-950/60 border-purple-500/40",   border: "border-purple-900/40",    selectedBorder: "border-purple-400 ring-1 ring-purple-400/30 bg-purple-950/30",  cardBg: "hover:bg-purple-950/20" },
  triumph:       { label: "Триумф",               emoji: "🏆", color: "text-amber-400",     headerBg: "bg-amber-950/60 border-amber-500/40",     border: "border-amber-900/40",     selectedBorder: "border-amber-400 ring-1 ring-amber-400/30 bg-amber-950/30",     cardBg: "hover:bg-amber-950/20" },
  dark_power:    { label: "Тёмная власть",        emoji: "👁️", color: "text-orange-400",   headerBg: "bg-orange-950/60 border-orange-500/40",   border: "border-orange-900/40",    selectedBorder: "border-orange-400 ring-1 ring-orange-400/30 bg-orange-950/30",  cardBg: "hover:bg-orange-950/20" },
  ancient:       { label: "Древний мир",          emoji: "🏛",  color: "text-yellow-400",    headerBg: "bg-yellow-950/60 border-yellow-500/40",   border: "border-yellow-900/40",    selectedBorder: "border-yellow-400 ring-1 ring-yellow-400/30 bg-yellow-950/30",  cardBg: "hover:bg-yellow-950/20" },
};

const COLUMN_ORDER = ["russia_dark", "russia_hero", "sacred", "dark_system", "dark_everyday", "conspiracy", "world_hero", "wonder", "absurd"] as const;
const COLUMN_TARGET: Record<string, number> = {
  russia_dark: 4, russia_hero: 4, sacred: 4,
  dark_system: 3, dark_everyday: 3, conspiracy: 3,
  world_hero: 3, wonder: 3, absurd: 3,
};

export function TopicSelector({ onSelect, onSelectBatch }: TopicSelectorProps) {
  const { toast } = useToast();
  const [showTopics, setShowTopics] = useState(false);
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [hiddenTitles, setHiddenTitles] = useState<Set<string>>(new Set());
  const [selectedTopics, setSelectedTopics] = useState<Map<string, Partial<TopicItem>>>(new Map());
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualInput, setManualInput] = useState("");
  const [disliked, setDisliked] = useState<FeedbackPattern[]>([]);
  const [liked, setLiked] = useState<FeedbackPattern[]>([]);
  const [panel, setPanel] = useState<"disliked" | "liked" | null>(null);

  useEffect(() => {
    setDisliked(loadFromStorage(DISLIKED_KEY));
    setLiked(loadFromStorage(LIKED_KEY));
  }, []);

  const pendingProviderRef = useRef<"claude" | "openai">("claude");

  const generateMutation = useMutation({
    mutationFn: async (provider: "claude" | "openai" = "claude") => {
      pendingProviderRef.current = provider;
      const startRes = await apiRequest("POST", "/api/topics/generate", {
        category: "mixed",
        dislikedPatterns: disliked,
        preferredPatterns: liked,
        provider,
      });
      const startData = await startRes.json();

      // Server returns jobId immediately — poll until done
      if (startData.jobId) {
        const jobId: string = startData.jobId;
        const MAX_POLLS = 120; // 120 × 2.5s = 5 min max
        for (let i = 0; i < MAX_POLLS; i++) {
          await new Promise(r => setTimeout(r, 2500));
          const pollRes = await fetch(`/api/topics/poll/${jobId}`);
          const pollData = await pollRes.json();
          if (pollData.status === "done" || pollData.status === "error") {
            if (pollData.status === "error") throw new Error(pollData.error || "Generation failed");
            return pollData;
          }
          if (pollData.status === "not_found") throw new Error("SERVER_RESTARTED");
        }
        throw new Error("TIMEOUT");
      }
      // Fallback: old-style direct response
      return startData;
    },
    onSuccess: (data: { success: boolean; topics: TopicItem[]; message?: string }) => {
      if (data.topics && Array.isArray(data.topics) && data.topics.length > 0) {
        // Server already auto-saved topics to DB history — no localStorage needed
        setTopics(data.topics);
        setHiddenTitles(new Set());
        setShowTopics(true);
        setSelectedTopics(new Map());
        if (!data.success) {
          toast({ title: "AI недоступен — показываем резервные темы", duration: 3000 });
        }
      } else {
        toast({ title: "Не удалось получить темы", description: "Попробуй ещё раз", variant: "destructive", duration: 3000 });
      }
    },
    onError: (error: Error) => {
      if (error.message === "SERVER_RESTARTED") {
        toast({ title: "Сервер обновился во время генерации", description: "Нажми «Создать» ещё раз — теперь будет быстрее", variant: "destructive", duration: 6000 });
      } else if (error.message === "TIMEOUT") {
        toast({ title: "Генерация заняла слишком долго", description: "Нажми «Создать» ещё раз", variant: "destructive", duration: 5000 });
      } else {
        toast({ title: "Ошибка подключения", description: "Попробуй ещё раз", variant: "destructive", duration: 3000 });
      }
      console.error("Topic generation error:", error.message.slice(0, 200));
    },
  });

  const handleDislike = (topic: TopicItem, e: React.MouseEvent) => {
    e.stopPropagation();
    const pattern = topicToPattern(topic);
    const updated = [...disliked.filter(d => d.title !== topic.title), pattern];
    setDisliked(updated);
    saveToStorage(DISLIKED_KEY, updated);
    const updatedLiked = liked.filter(l => l.title !== topic.title);
    setLiked(updatedLiked);
    saveToStorage(LIKED_KEY, updatedLiked);
    setHiddenTitles(prev => new Set([...prev, topic.title]));
    setSelectedTopics(prev => { const next = new Map(prev); next.delete(topic.title); return next; });
    toast({ title: "👎 Тема скрыта", description: "Claude запомнил — больше таких не предложит", duration: 2000 });
  };

  const handleLike = (topic: TopicItem, e: React.MouseEvent) => {
    e.stopPropagation();
    const isAlreadyLiked = liked.some(l => l.title === topic.title);
    if (isAlreadyLiked) {
      const updated = liked.filter(l => l.title !== topic.title);
      setLiked(updated);
      saveToStorage(LIKED_KEY, updated);
      toast({ title: "Лайк снят", duration: 1500 });
    } else {
      const pattern = topicToPattern(topic);
      const updated = [...liked.filter(l => l.title !== topic.title), pattern];
      setLiked(updated);
      saveToStorage(LIKED_KEY, updated);
      const updatedDisliked = disliked.filter(d => d.title !== topic.title);
      setDisliked(updatedDisliked);
      saveToStorage(DISLIKED_KEY, updatedDisliked);
      toast({ title: "👍 Запомнил!", description: "Claude предложит похожие темы при следующей генерации", duration: 2000 });
    }
  };

  const handleRemoveDislike = (title: string) => {
    const updated = disliked.filter(d => d.title !== title);
    setDisliked(updated); saveToStorage(DISLIKED_KEY, updated);
  };

  const handleRemoveLike = (title: string) => {
    const updated = liked.filter(l => l.title !== title);
    setLiked(updated); saveToStorage(LIKED_KEY, updated);
  };

  const handleClearAll = (type: "disliked" | "liked") => {
    if (type === "disliked") { setDisliked([]); saveToStorage(DISLIKED_KEY, []); }
    else { setLiked([]); saveToStorage(LIKED_KEY, []); }
    setPanel(null);
    toast({ title: type === "disliked" ? "Чёрный список очищен" : "Список понравившихся очищен", duration: 2000 });
  };

  const handleRestoreColumn = (structureType: string) => {
    const topicTitlesInCol = topics.filter(t => t.structure_type === structureType).map(t => t.title);
    const updated = disliked.filter(d => !topicTitlesInCol.includes(d.title));
    setDisliked(updated); saveToStorage(DISLIKED_KEY, updated);
    toast({ title: "Темы восстановлены", duration: 1500 });
  };

  const handleResetHistory = () => {
    fetch("/api/topic-history", { method: "DELETE" }).catch(() => {});
    toast({ title: `История сброшена — темы могут повторяться`, duration: 2000 });
  };

  const handleRefreshTopics = () => {
    const visibleTopics = topics.filter(t => !hiddenTitles.has(t.title));
    if (visibleTopics.length > 0) {
      const newDisliked = [...disliked];
      visibleTopics.forEach(topic => {
        if (!newDisliked.some(d => d.title === topic.title)) {
          newDisliked.push(topicToPattern(topic));
        }
      });
      const trimmed = newDisliked.slice(-MAX_STORED);
      setDisliked(trimmed);
      saveToStorage(DISLIKED_KEY, trimmed);
    }
    generateMutation.mutate(pendingProviderRef.current);
  };

  const handleTopicClick = (topic: TopicItem) => {
    const meta: Partial<TopicItem> = { structure_type: topic.structure_type, atmosphere: topic.atmosphere, viral_potential: topic.viral_potential };
    setSelectedTopics(prev => {
      const next = new Map(prev);
      if (next.has(topic.title)) next.delete(topic.title);
      else next.set(topic.title, meta);
      return next;
    });
  };

  const handleContinue = () => {
    if (showTopics && selectedTopics.size > 0) {
      const entries = Array.from(selectedTopics.entries()).map(([topic, metadata]) => ({
        topic,
        metadata: { ...metadata, provider: pendingProviderRef.current },
      }));
      if (entries.length === 1) {
        onSelect(entries[0].topic, entries[0].metadata);
      } else if (onSelectBatch) {
        onSelectBatch(entries);
      }
    } else if (showManualInput && manualInput.trim()) {
      onSelect(manualInput.trim());
    }
  };

  const FeedbackPanel = ({ type }: { type: "disliked" | "liked" }) => {
    const list = type === "disliked" ? disliked : liked;
    const icon = type === "disliked" ? <ThumbsDown className="w-4 h-4 text-muted-foreground" /> : <ThumbsUp className="w-4 h-4 text-emerald-400" />;
    const title = type === "disliked" ? "Скрытые темы" : "Понравившиеся темы";
    const subtitle = type === "disliked" ? "Claude избегает похожих." : "Claude генерирует больше похожих.";
    const remove = type === "disliked" ? handleRemoveDislike : handleRemoveLike;
    return (
      <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => setPanel(null)}>
        <div className="bg-card border border-border rounded-xl max-w-lg w-full max-h-[80vh] flex flex-col shadow-2xl" onClick={e => e.stopPropagation()}>
          <div className="flex items-center justify-between p-4 border-b border-border">
            <div>
              <h3 className="font-bold flex items-center gap-2">{icon}{title}</h3>
              <p className="text-xs text-muted-foreground mt-0.5">{subtitle} Удали чтобы сбросить.</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setPanel(null)}>✕</Button>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {list.length === 0 && <p className="text-center text-sm text-muted-foreground py-8">Пусто</p>}
            {list.map((item, i) => (
              <div key={i} className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-muted/30 border border-border/50 group">
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium truncate">{item.title}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">{COLUMN_CONFIG[item.structure_type]?.emoji} {COLUMN_CONFIG[item.structure_type]?.label}</p>
                </div>
                <button onClick={() => remove(item.title)} className="opacity-0 group-hover:opacity-100 transition text-muted-foreground hover:text-destructive" data-testid={`button-remove-${type}-${i}`}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="p-3 border-t border-border">
            <Button variant="outline" size="sm" className="w-full text-destructive hover:text-destructive" onClick={() => handleClearAll(type)} data-testid={`button-clear-${type}`}>
              Очистить всё
            </Button>
          </div>
        </div>
      </div>
    );
  };

  if (!showTopics && !showManualInput) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-6">
        <div className="max-w-2xl w-full text-center space-y-8">
          <div>
            <h1 className="text-3xl font-bold mb-3" data-testid="text-topic-title">Создать вирусный ролик</h1>
            <p className="text-muted-foreground text-lg" data-testid="text-topic-subtitle">AI генерирует 27 тем — по 3 в каждой из 9 категорий</p>
          </div>
          <div className="grid grid-cols-4 gap-2 max-w-lg mx-auto">
            {COLUMN_ORDER.map(type => {
              const cfg = COLUMN_CONFIG[type];
              return (
                <div key={type} className={`rounded-lg border ${cfg.headerBg} p-2.5 flex flex-col items-center gap-1.5 text-center`}>
                  <span className="text-lg">{cfg.emoji}</span>
                  <span className="text-[10px] font-medium leading-tight text-muted-foreground">{cfg.label}</span>
                </div>
              );
            })}
          </div>
          {generateMutation.isPending ? (
            <Card className="border-primary/30 bg-gradient-to-br from-primary/5 to-primary/10">
              <CardContent className="p-8 flex flex-col items-center gap-4">
                <RefreshCw className="w-10 h-10 text-primary animate-spin" />
                <p className="text-xl font-bold" data-testid="text-generate-label">
                  {pendingProviderRef.current === "openai" ? "ChatGPT генерирует 27 тем..." : "Claude генерирует 27 тем..."}
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-2 gap-3" data-testid="card-generate-topics">
              <Card
                className="cursor-pointer hover:border-purple-400/60 transition-all border-purple-500/30 bg-gradient-to-br from-purple-950/20 to-purple-900/10 hover:bg-purple-950/30"
                onClick={() => generateMutation.mutate("claude")}
                data-testid="button-generate-claude"
              >
                <CardContent className="p-6 flex flex-col items-center gap-3 text-center">
                  <Sparkles className="w-8 h-8 text-purple-400" />
                  <div>
                    <p className="font-bold text-purple-300">Claude</p>
                    <p className="text-muted-foreground text-xs mt-0.5">Anthropic Haiku / Sonnet</p>
                  </div>
                </CardContent>
              </Card>
              <Card
                className="cursor-pointer hover:border-emerald-400/60 transition-all border-emerald-500/30 bg-gradient-to-br from-emerald-950/20 to-emerald-900/10 hover:bg-emerald-950/30"
                onClick={() => generateMutation.mutate("openai")}
                data-testid="button-generate-openai"
              >
                <CardContent className="p-6 flex flex-col items-center gap-3 text-center">
                  <Bot className="w-8 h-8 text-emerald-400" />
                  <div>
                    <p className="font-bold text-emerald-300">ChatGPT</p>
                    <p className="text-muted-foreground text-xs mt-0.5">OpenAI GPT-4o</p>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
          <div className="flex items-center justify-center flex-wrap gap-4">
            {!generateMutation.isPending && (
              <button onClick={() => setShowManualInput(true)} className="text-muted-foreground hover:text-foreground transition text-sm underline underline-offset-4" data-testid="button-manual-input">
                или ввести свою тему
              </button>
            )}
            {disliked.length > 0 && (
              <button onClick={() => setPanel("disliked")} className="text-muted-foreground/60 hover:text-muted-foreground transition text-xs flex items-center gap-1" data-testid="button-show-disliked">
                <ThumbsDown className="w-3 h-3" />{disliked.length} скрытых
              </button>
            )}
            {liked.length > 0 && (
              <button onClick={() => setPanel("liked")} className="text-emerald-600/70 hover:text-emerald-500 transition text-xs flex items-center gap-1" data-testid="button-show-liked">
                <ThumbsUp className="w-3 h-3" />{liked.length} понравившихся
              </button>
            )}
          </div>
        </div>
        {panel && <FeedbackPanel type={panel} />}
      </div>
    );
  }

  if (showTopics) {
    const grouped = COLUMN_ORDER.reduce<Record<string, TopicItem[]>>((acc, type) => {
      acc[type] = topics.filter(t => t.structure_type === type && !hiddenTitles.has(t.title));
      return acc;
    }, {});
    const visibleCount = topics.filter(t => !hiddenTitles.has(t.title)).length;

    return (
      <div className="flex flex-col pb-20">
        <div className="px-4 pt-4 pb-2 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold" data-testid="text-topics-list-title">{visibleCount} вирусных тем</h1>
            <p className="text-muted-foreground text-xs mt-0.5 flex items-center gap-2 flex-wrap">
              Нажми темы чтобы выбрать (можно несколько)
              {disliked.length > 0 && (
                <button onClick={() => setPanel("disliked")} className="text-muted-foreground/50 hover:text-muted-foreground transition flex items-center gap-0.5 text-[10px]" data-testid="button-show-disliked-board">
                  <ThumbsDown className="w-2.5 h-2.5" />{disliked.length} скрытых
                </button>
              )}
              {liked.length > 0 && (
                <button onClick={() => setPanel("liked")} className="text-emerald-600/70 hover:text-emerald-500 transition flex items-center gap-0.5 text-[10px]" data-testid="button-show-liked-board">
                  <ThumbsUp className="w-2.5 h-2.5" />{liked.length} 👍
                </button>
              )}
              <button onClick={handleResetHistory} className="text-muted-foreground/30 hover:text-muted-foreground/70 transition flex items-center gap-0.5 text-[10px]" title="Сбросить историю показанных тем" data-testid="button-reset-history">
                <RefreshCw className="w-2.5 h-2.5" />сброс истории
              </button>
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowManualInput(true)} data-testid="button-manual-col-top">
              <Plus className="w-3.5 h-3.5 mr-1" />Своя тема
            </Button>
            <Button variant="outline" size="sm" onClick={handleRefreshTopics} disabled={generateMutation.isPending} data-testid="button-refresh-topics">
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${generateMutation.isPending ? "animate-spin" : ""}`} />
              {generateMutation.isPending ? "Генерирую..." : "Другие темы"}
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto px-4 pb-2">
          <div className="flex gap-2.5 pb-1" style={{ minWidth: `${COLUMN_ORDER.length * 230}px` }}>
            {COLUMN_ORDER.map(type => {
              const cfg = COLUMN_CONFIG[type];
              const colTopics = grouped[type] || [];
              const hiddenInCol = topics.filter(t => t.structure_type === type && hiddenTitles.has(t.title)).length;
              return (
                <div key={type} className="flex flex-col gap-2 flex-shrink-0" style={{ width: 225 }}>
                  <div className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${cfg.headerBg}`}>
                    <span className="text-base">{cfg.emoji}</span>
                    <span className={`text-xs font-bold uppercase tracking-wide ${cfg.color}`}>{cfg.label}</span>
                    <span className={`ml-auto text-xs font-medium ${colTopics.length > 0 ? cfg.color : "text-muted-foreground/50"}`}>
                      {colTopics.length}/{COLUMN_TARGET[type] || 3}{hiddenInCol > 0 && <span className="text-muted-foreground/40 ml-1">(-{hiddenInCol})</span>}
                    </span>
                  </div>
                  <div className="flex flex-col gap-2 pr-0.5">
                    {colTopics.map((topic, i) => {
                      const globalIdx = topics.indexOf(topic);
                      const isSelected = selectedTopics.has(topic.title);
                      const isLiked = liked.some(l => l.title === topic.title);
                      return (
                        <Card
                          key={i}
                          className={`cursor-pointer transition-all border group/card ${isSelected ? cfg.selectedBorder : `${cfg.border} ${cfg.cardBg}`}`}
                          onClick={() => handleTopicClick(topic)}
                          data-testid={`card-topic-${globalIdx}`}
                        >
                          <CardContent className="p-3">
                            <div className="flex items-start gap-1.5 mb-2">
                              <div className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 mt-0.5 transition-colors ${isSelected ? "bg-primary border-primary" : "border-muted-foreground/40"}`}>
                                {isSelected && <Check className="w-2.5 h-2.5 text-primary-foreground" />}
                              </div>
                              <h3 className="font-semibold text-xs leading-snug flex-1" data-testid={`text-topic-title-${globalIdx}`}>{topic.title}</h3>
                              <div className="flex gap-0.5 flex-shrink-0 opacity-0 group-hover/card:opacity-100 transition-opacity">
                                <button
                                  onClick={e => handleLike(topic, e)}
                                  className={`p-0.5 rounded transition-colors ${isLiked ? "text-emerald-400" : "text-muted-foreground/50 hover:text-emerald-400 hover:bg-emerald-950/30"}`}
                                  title={isLiked ? "Снять лайк" : "Нравится — Claude предложит похожие"}
                                  data-testid={`button-like-${globalIdx}`}
                                >
                                  <ThumbsUp className="w-3 h-3" />
                                </button>
                                <button
                                  onClick={e => handleDislike(topic, e)}
                                  className="p-0.5 rounded text-muted-foreground/50 hover:text-red-400 hover:bg-red-950/30 transition-colors"
                                  title="Не нравится — Claude больше не предложит похожие"
                                  data-testid={`button-dislike-${globalIdx}`}
                                >
                                  <ThumbsDown className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                            {topic.hook && (
                              <div className={`rounded px-2 py-1.5 mb-2 border-l-2 ${cfg.border} bg-muted/20`} data-testid={`text-topic-hook-${globalIdx}`}>
                                <p className="text-[10px] text-foreground/80 leading-snug italic">🎣 {topic.hook.length > 120 ? topic.hook.slice(0, 120) + "…" : topic.hook}</p>
                              </div>
                            )}
                            <p className="text-[11px] text-muted-foreground mb-2 leading-relaxed line-clamp-2" data-testid={`text-topic-desc-${globalIdx}`}>{topic.description}</p>
                            <div className="flex flex-wrap gap-1 mb-2">
                              {topic.key_facts.slice(0, 2).map((fact, idx) => (
                                <span key={idx} className="text-[10px] text-muted-foreground bg-muted/40 rounded px-1.5 py-0.5 leading-tight" data-testid={`badge-fact-${globalIdx}-${idx}`}>{fact}</span>
                              ))}
                            </div>
                            {topic.moral && (
                              <p className="text-[10px] text-muted-foreground/60 italic leading-snug mb-2 border-t border-border/30 pt-1.5" data-testid={`text-topic-moral-${globalIdx}`}>
                                «{topic.moral.length > 100 ? topic.moral.slice(0, 100) + "…" : topic.moral}»
                              </p>
                            )}
                            <div className="flex items-center justify-between">
                              <div className="flex gap-0.5">
                                {Array.from({ length: 5 }).map((_, idx) => (
                                  <Star key={idx} className={`w-2.5 h-2.5 ${idx < topic.viral_potential ? "fill-yellow-500 text-yellow-500" : "text-muted-foreground/20"}`} />
                                ))}
                              </div>
                              {isLiked && <span className="text-[10px] text-emerald-400/80 flex items-center gap-0.5"><ThumbsUp className="w-2.5 h-2.5" />понравилось</span>}
                              {!isLiked && topic.why_viral && (
                                <span className="text-[10px] text-muted-foreground/70 italic leading-tight text-right max-w-[110px]">
                                  {topic.why_viral.length > 35 ? topic.why_viral.slice(0, 35) + "…" : topic.why_viral}
                                </span>
                              )}
                            </div>
                          </CardContent>
                        </Card>
                      );
                    })}
                    {colTopics.length === 0 && (
                      <div className="flex flex-col items-center justify-center h-20 rounded-lg border border-dashed border-muted-foreground/20 gap-1">
                        <span className="text-[11px] text-muted-foreground/50">{hiddenInCol} 👎 скрыто</span>
                        <button
                          onClick={() => handleRestoreColumn(type)}
                          className="text-[10px] text-primary/60 hover:text-primary transition-colors underline underline-offset-2"
                          data-testid={`button-restore-col-${type}`}
                        >восстановить</button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="sticky bottom-0 px-4 pb-4 pt-2 border-t border-border/50 bg-background/95 backdrop-blur-sm">
          {selectedTopics.size === 0 && (
            <Button disabled className="w-full" size="lg" data-testid="button-continue-topic">
              Выбери темы выше
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>
          )}
          {selectedTopics.size === 1 && (() => {
            const [title] = Array.from(selectedTopics.keys());
            return (
              <Button onClick={handleContinue} className="w-full" size="lg" data-testid="button-continue-topic">
                Создать ролик → {title.length > 45 ? title.slice(0, 45) + "…" : title}
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            );
          })()}
          {selectedTopics.size >= 2 && (
            <div className="flex flex-col gap-1.5">
              <Button onClick={handleContinue} className="w-full bg-emerald-600 hover:bg-emerald-700 text-white" size="lg" data-testid="button-continue-batch">
                <Sparkles className="w-4 h-4 mr-2" />
                Создать {selectedTopics.size} ролика пачкой — одновременно
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
              <p className="text-center text-xs text-muted-foreground">
                {Array.from(selectedTopics.keys()).map(t => t.length > 30 ? t.slice(0, 30) + "…" : t).join(" · ")}
              </p>
            </div>
          )}
        </div>
        {panel && <FeedbackPanel type={panel} />}
      </div>
    );
  }

  if (showManualInput) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-6">
        <div className="max-w-xl w-full space-y-6">
          <button onClick={() => { setShowManualInput(false); setManualInput(""); }} className="text-muted-foreground hover:text-foreground transition text-sm" data-testid="button-back-to-ai">
            ← Назад к AI генерации
          </button>
          <div>
            <h2 className="text-2xl font-bold mb-1" data-testid="text-manual-title">Своя тема</h2>
            <p className="text-muted-foreground text-sm">Опишите реальное историческое событие</p>
          </div>
          <Textarea value={manualInput} onChange={(e) => setManualInput(e.target.value)} placeholder="Например: 'Кольская сверхглубокая скважина — СССР пробурил 12 км и услышал крики'" className="min-h-[120px] text-base resize-none" data-testid="input-manual-topic" />
          <Button onClick={handleContinue} disabled={!manualInput.trim()} className="w-full" data-testid="button-continue-manual">
            Создать ролик<ArrowRight className="w-4 h-4 ml-2" />
          </Button>
        </div>
      </div>
    );
  }

  return null;
}
