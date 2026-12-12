import { Link } from "react-router";
import { Button } from "@/shared/components/brand/vahan-button";
import { ROUTES } from "@/shared/constants/routes";

export function UnavailablePage({ title, message }: { title: string; message: string }) {
  return (
    <main className="mx-auto flex min-h-svh max-w-xl flex-col items-start justify-center gap-5 p-6">
      <h1 className="text-4xl font-extrabold">{title}</h1>
      <p className="text-muted-foreground">{message}</p>
      <Button asChild variant="outline"><Link to={ROUTES.home}>Back to Home</Link></Button>
    </main>
  );
}
