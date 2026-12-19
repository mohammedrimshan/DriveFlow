import { Reveal } from "@/shared/animations/reveal";
import { SECTION_IDS } from "@/shared/constants/routes";

const wrap = "mx-auto max-w-7xl px-5 py-24";

export function About() {
  return (
    <section id={SECTION_IDS.about} className={`${wrap} grid items-center gap-12 lg:grid-cols-2`}>
      <Reveal><h2 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Driving taught with patience and purpose.</h2></Reveal>
      <Reveal delay={0.1}><p className="text-lg text-muted-foreground">VAHAN Driving School trains new drivers to handle the road responsibly. Our lessons move step by step, so you understand each skill before you rely on it.</p><div className="lane mt-8 w-40 rounded-full" aria-hidden /></Reveal>
    </section>);
}
