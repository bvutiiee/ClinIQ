import { Card, CardContent } from "@/components/ui/card";
import { AlertCircle } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="min-h-[calc(100vh-100px)] w-full flex items-center justify-center">
      <Card className="w-full max-w-md mx-4 shadow-lg border-primary/20">
        <CardContent className="pt-8 pb-8 flex flex-col items-center text-center">
          <div className="h-16 w-16 bg-destructive/10 text-destructive rounded-full flex items-center justify-center mb-6">
            <AlertCircle className="h-8 w-8" />
          </div>
          <h1 className="text-3xl font-bold text-foreground mb-2">Page Not Found</h1>
          
          <p className="text-muted-foreground mb-8">
            The clinical record or page you are looking for does not exist or has been removed.
          </p>
          
          <Button asChild size="lg">
            <Link href="/">Return to Dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
