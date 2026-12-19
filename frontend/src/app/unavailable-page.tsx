import { Link } from "react-router";
import { Button } from "@/shared/components/brand/vahan-button";
import { ROUTES, type RoutePath } from "@/shared/constants/routes";

export function UnavailablePage({ title, message, action = { to: ROUTES.home, label: "Back to Home" } }: {
  title: string; message: string; action?: { to: RoutePath; label: string };
}) {
  return (
    <main className="mx-auto flex min-h-svh max-w-xl flex-col items-start justify-center gap-5 p-6">
      <h1 className="text-4xl font-extrabold">{title}</h1>
      <p className="text-muted-foreground">{message}</p>
      <Button asChild variant="outline"><Link to={action.to}>{action.label}</Link></Button>
    </main>
  );
}
