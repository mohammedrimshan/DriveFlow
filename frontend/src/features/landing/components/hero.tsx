import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { Link } from "react-router";
import vahanLogo from "@/assets/logos/vahan-reference.webp";
import { Button } from "@/shared/components/brand/vahan-button";
import { RoadLottie } from "@/shared/animations/road-lottie";
import { ROUTES, SECTION_IDS } from "@/shared/constants/routes";
const line = { hidden: { opacity: 0, y: 40 }, show: { opacity: 1, y: 0, transition: { duration: 0.8, ease: [0.22, 1, 0.36, 1] as const } } };
export function Hero() {
  const reduced = useReducedMotion();
  return (
    <section className="relative isolate overflow-hidden">
      <div className="grid-bg absolute inset-0 -z-10" />
      <div className="absolute -right-40 top-0 -z-10 size-[560px] rounded-full bg-primary/25 blur-[140px]" />
      <div className="mx-auto grid min-h-[calc(100svh-5rem)] max-w-7xl items-center gap-10 px-5 py-16 lg:grid-cols-2">
        <m.div initial="hidden" animate="show" transition={{ staggerChildren: 0.15 }}>
          <m.h1 variants={line} className="text-5xl font-black leading-[1.02] tracking-tight sm:text-7xl">Learn to Drive.<br /><span className="text-primary">Drive to Thrive.</span></m.h1>
          <m.p variants={line} className="mt-6 max-w-md text-lg text-muted-foreground">Your journey to confident and responsible driving starts here.</m.p>
          <m.div variants={line} className="mt-9 flex flex-wrap gap-4">
            <Button asChild size="lg"><Link to={ROUTES.register}>Get Started</Link></Button>
            <Button asChild size="lg" variant="outline"><a href={`#${SECTION_IDS.courses}`}>Explore Courses</a></Button>
          </m.div>
        </m.div>
        <m.div initial={{ opacity: 0, x: 80, scale: 0.95 }} animate={{ opacity: 1, x: 0, scale: 1 }} transition={{ duration: 1, delay: 0.3, ease: [0.22, 1, 0.36, 1] }} className="relative">
          <m.img src={vahanLogo} alt="VAHAN Driving School emblem" width={1536} height={1024} className="h-auto w-full mix-blend-screen" animate={reduced ? undefined : { y: [0, -10, 0] }} transition={reduced ? undefined : { duration: 6, repeat: Infinity, ease: "easeInOut" }} />
          <RoadLottie className="absolute inset-x-0 -bottom-2" />
        </m.div>
      </div>
      <div className="lane" aria-hidden />
    </section>);
}
