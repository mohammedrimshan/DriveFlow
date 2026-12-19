import { Reveal } from "@/shared/animations/reveal";
import { FEATURES } from "../constants/content";

const wrap = "mx-auto max-w-7xl px-5 py-24";

export function WhyVahan() {
  return (
    <section className={wrap}><Reveal><h2 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Why choose VAHAN</h2></Reveal>
      <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-2 lg:grid-cols-3">{FEATURES.map((f, i) => (
        <Reveal key={f.title} delay={(i % 3) * 0.08}><div className="h-full bg-background p-8 transition-colors hover:bg-card"><f.icon className="size-8 text-primary" /><h3 className="mt-4 text-xl font-bold">{f.title}</h3><p className="mt-2 text-muted-foreground">{f.text}</p></div></Reveal>))}</div>
    </section>);
}
