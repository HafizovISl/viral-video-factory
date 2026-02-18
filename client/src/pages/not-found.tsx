import { Card, CardContent } from "@/components/ui/card";
import { AlertCircle } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="min-h-full w-full flex items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardContent className="pt-6">
          <div className="flex mb-4 gap-2 items-center">
            <AlertCircle className="h-8 w-8 text-destructive" />
            <h1 className="text-2xl font-bold">404 Страница не найдена</h1>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            Запрашиваемая страница не существует.
          </p>
          <Link href="/">
            <Button variant="outline" className="mt-4" data-testid="button-back-home">
              Вернуться на главную
            </Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
