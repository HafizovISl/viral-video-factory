import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Sparkles,
  ArrowRight,
  Loader2,
  Film,
  Clock,
  Layers,
  Palette,
  Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const exampleTopics = [
  "Unit 731 — Japan's secret human experiments during WWII",
  "The hunt for Adolf Eichmann — Mossad's secret capture in Argentina",
  "Nazino Island — Stalin's cannibal island experiment",
  "The Kola Superdeep Borehole — what scientists found 12km underground",
  "The fall of the Winter Palace — last hours of the Russian Empire",
];

export default function NewProject() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const [topic, setTopic] = useState("");
  const [duration, setDuration] = useState([75]);
  const [atmosphere, setAtmosphere] = useState("dramatic");

  const generateMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/projects/generate", {
        topic,
        duration: duration[0],
        atmosphere,
      });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/projects"] });
      toast({
        title: "Scenario generated",
        description: "Your viral video scenario is ready for review.",
      });
      navigate(`/project/${data.projectId}`);
    },
    onError: (error: Error) => {
      toast({
        title: "Generation failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleGenerate = () => {
    if (!topic.trim()) {
      toast({
        title: "Topic required",
        description: "Please enter a topic for your video.",
        variant: "destructive",
      });
      return;
    }
    generateMutation.mutate();
  };

  return (
    <div className="flex flex-col h-full overflow-auto">
      <div className="p-6 pb-0">
        <h1 className="text-2xl font-bold" data-testid="text-new-project-title">
          New Project
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Enter a topic and AI will generate a complete viral video scenario
        </p>
      </div>

      <div className="flex-1 p-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 flex flex-col gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Film className="h-4 w-4" />
                  Video Topic
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <Textarea
                  placeholder="Describe the topic for your viral video... e.g. 'The hunt for Adolf Eichmann — Mossad's secret capture in Argentina'"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="min-h-[120px] text-base resize-none"
                  data-testid="input-topic"
                />
                <div className="flex flex-wrap gap-2">
                  {exampleTopics.map((t, i) => (
                    <Badge
                      key={i}
                      variant="outline"
                      className="cursor-pointer text-xs"
                      onClick={() => setTopic(t)}
                      data-testid={`badge-example-${i}`}
                    >
                      {t.length > 50 ? t.substring(0, 50) + "..." : t}
                    </Badge>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Palette className="h-4 w-4" />
                  Settings
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-5">
                <div className="flex flex-col gap-2">
                  <Label className="text-sm">Target Duration: {duration[0]}s</Label>
                  <Slider
                    value={duration}
                    onValueChange={setDuration}
                    min={60}
                    max={90}
                    step={5}
                    data-testid="slider-duration"
                  />
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>60s</span>
                    <span>75s optimal</span>
                    <span>90s</span>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <Label className="text-sm">Atmosphere</Label>
                  <Select value={atmosphere} onValueChange={setAtmosphere}>
                    <SelectTrigger data-testid="select-atmosphere">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="dramatic">Dramatic & Intense</SelectItem>
                      <SelectItem value="dark">Dark & Noir</SelectItem>
                      <SelectItem value="historical">Historical & Documentary</SelectItem>
                      <SelectItem value="mystical">Mystical & Ethereal</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-col gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="h-4 w-4" />
                  AI Pipeline
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-3">
                  <PipelineInfo
                    icon={Layers}
                    label="Scenario"
                    desc="22-25 scenes with timing"
                  />
                  <PipelineInfo
                    icon={Palette}
                    label="Image Prompts"
                    desc="Cinematic 9:16 illustrations"
                  />
                  <PipelineInfo
                    icon={Film}
                    label="Animation Prompts"
                    desc="4s clips with camera motion"
                  />
                  <PipelineInfo
                    icon={Volume2}
                    label="Voice / SSML"
                    desc="Emotional narration markers"
                  />
                  <PipelineInfo
                    icon={Clock}
                    label="Estimated time"
                    desc="~30 seconds to generate"
                  />
                </div>
              </CardContent>
            </Card>

            <Button
              size="lg"
              className="w-full"
              onClick={handleGenerate}
              disabled={generateMutation.isPending || !topic.trim()}
              data-testid="button-generate"
            >
              {generateMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Generating Scenario...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4 mr-2" />
                  Generate Scenario
                  <ArrowRight className="h-4 w-4 ml-2" />
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PipelineInfo({
  icon: Icon,
  label,
  desc,
}: {
  icon: any;
  label: string;
  desc: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted">
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
      </div>
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{desc}</p>
      </div>
    </div>
  );
}
