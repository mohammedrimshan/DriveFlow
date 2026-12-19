import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { Menu, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Logo } from "@/shared/components/brand/vahan-logo";
import { Button } from "@/shared/components/brand/vahan-button";
import { ROUTES } from "@/shared/constants/routes";
import { useAccountNavigationLink } from "@/features/auth/hooks/use-account-navigation-link";
import { NAV_LINKS } from "../constants/content";
export function Navbar() {
  const [open, setOpen] = useState(false);
  const accountLink = useAccountNavigationLink();
  return (
    <header className="sticky top-0 z-50 border-b bg-background/80 backdrop-blur-xl">
      <nav className="mx-auto flex h-20 max-w-7xl items-center justify-between px-5" aria-label="Main">
        <Logo />
        <ul className="hidden items-center gap-8 lg:flex">{NAV_LINKS.map((l) => <li key={l.label}><a href={l.href} className="text-sm font-medium text-muted-foreground transition-colors hover:text-accent">{l.label}</a></li>)}</ul>
        <div className="hidden items-center gap-3 lg:flex">
          <Button asChild variant="ghost"><Link to={accountLink.to}>{accountLink.label}</Link></Button>
          <Button asChild><Link to={ROUTES.register}>Get Started</Link></Button>
        </div>
        <button className="lg:hidden" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls={open ? "mobile-navigation" : undefined} onClick={() => setOpen((visible) => !visible)}>{open ? <X /> : <Menu />}</button>
      </nav>
      <AnimatePresence>{open && (
        <m.div id="mobile-navigation" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-t bg-card lg:hidden">
          <ul className="flex flex-col gap-1 p-5">{NAV_LINKS.map((l) => <li key={l.label}><a onClick={() => setOpen(false)} href={l.href} className="block py-3 text-lg font-medium">{l.label}</a></li>)}</ul>
          <div className="flex gap-3 p-5 pt-0"><Button asChild variant="outline" className="flex-1"><Link to={accountLink.to} onClick={() => setOpen(false)}>{accountLink.label}</Link></Button><Button asChild className="flex-1"><Link to={ROUTES.register} onClick={() => setOpen(false)}>Get Started</Link></Button></div>
        </m.div>)}
      </AnimatePresence>
    </header>);
}
