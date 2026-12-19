import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet } from "react-router";
import { Dialog } from "radix-ui";
import { LogOut, Menu, X } from "lucide-react";
import { Button } from "@/shared/components/brand/vahan-button";
import { Logo } from "@/shared/components/brand/vahan-logo";
import { accountCacheBoundary } from "@/shared/api/session/cache-boundary";
import { useAuthenticatedUser } from "@/features/auth/hooks/use-authenticated-user";
import { signOut } from "@/features/auth/services/logout-service";
import type { AuthUser } from "@/features/auth/schemas/auth-user-schema";
import type { DashboardNavigation } from "./dashboard-navigation";

const DESKTOP_MEDIA_QUERY = "(min-width: 64rem)";

function DashboardLinks({ navigation, mobile = false }: { navigation: DashboardNavigation; mobile?: boolean }) {
  return (
    <nav aria-label={mobile ? "Mobile dashboard navigation" : "Dashboard navigation"} className="space-y-1 p-4">
      {navigation.links.map(({ to, label, icon: Icon }) => {
        const link = (
          <NavLink to={to} end className={({ isActive }) =>
            `flex min-h-11 items-center gap-3 rounded-md border-l-2 px-3 py-2 text-sm font-medium ${isActive ? "border-primary bg-muted text-accent" : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"}`}>
            <Icon className="size-5 shrink-0" aria-hidden="true" />
            {label}
          </NavLink>
        );
        return mobile ? <Dialog.Close asChild key={to}>{link}</Dialog.Close> : <div key={to}>{link}</div>;
      })}
    </nav>
  );
}

function DashboardFrame({ navigation, user, generation }: { navigation: DashboardNavigation; user: AuthUser; generation: number }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const desktop = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const closeOnDesktop = () => { if (desktop.matches) setDrawerOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  const identifier = user.email ?? user.phone;

  return (
    <div className="min-h-svh bg-background text-foreground lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <a href="#dashboard-content" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-accent focus:px-4 focus:py-2 focus:text-accent-foreground">Skip to content</a>
      <aside className="hidden h-svh flex-col border-r bg-card lg:sticky lg:top-0 lg:flex">
        <div className="border-b px-6 py-6"><Logo className="h-12" /></div>
        <DashboardLinks navigation={navigation} />
      </aside>

      <div className="min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
              <Dialog.Trigger asChild>
                <Button type="button" variant="ghost" className="min-h-11 min-w-11 px-2 lg:hidden" aria-label="Open dashboard navigation">
                  <Menu className="size-6" aria-hidden="true" />
                </Button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-40 bg-black/70" />
                <Dialog.Content className="vahan-public fixed inset-y-0 left-0 z-50 flex w-[min(20rem,100vw)] flex-col overflow-y-auto border-r bg-card text-foreground" onCloseAutoFocus={event => {
                  if (window.matchMedia(DESKTOP_MEDIA_QUERY).matches) {
                    event.preventDefault();
                    mainRef.current?.focus();
                  }
                }}>
                  <Dialog.Title className="sr-only">Dashboard navigation</Dialog.Title>
                  <Dialog.Description className="sr-only">Navigate your {navigation.roleLabel} account.</Dialog.Description>
                  <div className="flex items-center justify-between gap-4 border-b p-4">
                    <Logo className="h-12" />
                    <Dialog.Close asChild>
                      <Button type="button" variant="ghost" className="min-h-11 min-w-11 px-2" aria-label="Close dashboard navigation"><X className="size-5" aria-hidden="true" /></Button>
                    </Dialog.Close>
                  </div>
                  <DashboardLinks navigation={navigation} mobile />
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
            <span className="text-sm font-semibold sm:text-base">{navigation.roleLabel}</span>
          </div>

          <div className="flex min-w-0 items-center gap-3 sm:gap-5">
            {identifier && <span className="min-w-0 max-w-48 break-all text-sm text-muted-foreground sm:max-w-64">{identifier}</span>}
            <Button type="button" variant="outline" className="min-h-11 shrink-0" onClick={() => {
              if (accountCacheBoundary.isCurrent(generation)) void signOut();
            }}>
              <LogOut className="size-4" aria-hidden="true" /> Sign Out
            </Button>
          </div>
        </header>

        <main id="dashboard-content" ref={mainRef} tabIndex={-1} className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
          <Outlet context={user} />
        </main>
      </div>
    </div>
  );
}

export function DashboardShell({ navigation }: { navigation: DashboardNavigation }) {
  const auth = useAuthenticatedUser();
  if (auth.status !== "authenticated" || auth.user.role !== navigation.role) return null;
  return <DashboardFrame key={auth.generation} navigation={navigation} user={auth.user} generation={auth.generation} />;
}
