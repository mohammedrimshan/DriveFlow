import { Link } from "react-router";
import { Reveal } from "@/shared/animations/reveal";
import { Button } from "@/shared/components/brand/vahan-button";
import { ROUTES, SECTION_IDS } from "@/shared/constants/routes";
import { COURSES } from "../constants/content";

const wrap = "mx-auto max-w-7xl px-5 py-24";

export function Courses() {
  return (
    <section id={SECTION_IDS.courses} className="border-y bg-card/40"><div className={wrap}>
      <Reveal><h2 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Pick your vehicle.</h2></Reveal>
      <div className="mt-12 grid gap-6 md:grid-cols-3">{COURSES.map((c, i) => (
        <Reveal key={c.code} delay={i * 0.1}><article className="group flex h-full flex-col rounded-2xl border bg-card p-8 transition-all duration-300 hover:-translate-y-2 hover:border-primary hover:shadow-[0_20px_60px_-20px_var(--primary)]">
          <c.icon className="size-12 text-accent transition-transform group-hover:scale-110" strokeWidth={1.5} />
          <p className="mt-6 text-sm font-bold text-primary">{c.code}</p><h3 className="mt-1 text-2xl font-bold">{c.title}</h3>
          <p className="mt-3 flex-1 text-muted-foreground">{c.description}</p>
          <Button asChild className="mt-8"><Link to={ROUTES.register}>Enrol in {c.code}</Link></Button></article></Reveal>))}</div>
    </div></section>);
}
