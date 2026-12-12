import { Reveal } from "@/shared/animations/reveal";
import { SECTION_IDS } from "@/shared/constants/routes";
import { STEPS } from "../constants/content";

const wrap = "mx-auto max-w-7xl px-5 py-24";

export function HowItWorks() {
  return (
    <section id={SECTION_IDS.how} className="border-y bg-card/40"><div className={wrap}>
      <Reveal><h2 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Your route to the licence.</h2></Reveal>
      <ol className="relative mt-14 grid gap-10 md:grid-cols-4">
        <li className="absolute left-6 top-6 hidden h-1 w-[calc(100%-3rem)] bg-[repeating-linear-gradient(90deg,var(--accent)_0_24px,transparent_24px_44px)] md:block" aria-hidden />
        {STEPS.map((s, i) => (<li key={s} className="relative"><Reveal delay={i * 0.12}><span className="relative z-10 grid size-12 place-items-center rounded-full bg-primary text-lg font-black shadow-[0_0_30px_-5px_var(--primary)]">{i + 1}</span><h3 className="mt-5 text-xl font-bold">{s}</h3></Reveal></li>))}
      </ol></div></section>);
}
