import { Logo } from "@/shared/components/brand/vahan-logo";
import { Link } from "react-router";
import { useAccountNavigationLink } from "@/features/auth/hooks/use-account-navigation-link";
import { COURSES, FOOTER_CONTACT, NAV_LINKS, SOCIALS } from "../constants/content";
import { SECTION_IDS } from "@/shared/constants/routes";
export function Footer() {
  const accountLink = useAccountNavigationLink();
  const h = "mb-4 font-bold";
  return (
    <footer id={SECTION_IDS.contact} className="border-t"><div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 sm:grid-cols-2 lg:grid-cols-4">
      <div><Logo className="h-14" /><p className="mt-4 text-sm text-muted-foreground">Learn to Drive. Drive to Thrive.</p></div>
      <div><h3 className={h}>Quick links</h3><ul className="space-y-2 text-sm text-muted-foreground">{NAV_LINKS.map((l) => <li key={l.label}><a className="hover:text-accent" href={l.href}>{l.label}</a></li>)}<li><Link className="hover:text-accent" to={accountLink.to}>{accountLink.label}</Link></li></ul></div>
      <div><h3 className={h}>Courses</h3><ul className="space-y-2 text-sm text-muted-foreground">{COURSES.map((c) => <li key={c.code}>{c.title} ({c.code})</li>)}</ul></div>
      <div><h3 className={h}>Contact</h3><ul className="space-y-2 text-sm text-muted-foreground">{Object.values(FOOTER_CONTACT).map((v) => <li key={v}>{v}</li>)}</ul><ul className="mt-4 flex gap-4 text-sm">{SOCIALS.map((s) => <li key={s}><a href="#" className="text-muted-foreground hover:text-accent" aria-label={`${s} (link coming soon)`}>{s}</a></li>)}</ul></div>
    </div><p className="border-t py-6 text-center text-sm text-muted-foreground">© {new Date().getFullYear()} VAHAN Driving School</p></footer>);
}
