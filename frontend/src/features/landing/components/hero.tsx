import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { Link } from "react-router";
import { LANDING_HERO_IMAGE } from "@/features/landing/constants/media";
import { Button } from "@/shared/components/brand/vahan-button";
import { CloudinaryImage } from "@/shared/components/media/cloudinary-image";
import { ROUTES, SECTION_IDS } from "@/shared/constants/routes";

const entrance = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.3 } },
};

export function Hero() {
  const reducedMotion = useReducedMotion();

  return (
    <section className="relative isolate overflow-hidden bg-background">
      <div className="relative z-0 h-[58vw] overflow-hidden lg:absolute lg:inset-0 lg:h-auto">
        <CloudinaryImage
          asset={LANDING_HERO_IMAGE}
          alt=""
          sizes="(min-width: 1024px) max(100vw, 1228px), 174vw"
          loading="eager"
          fetchPriority="high"
          className="absolute inset-0 size-full object-cover object-right"
        />
        <div aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-background to-transparent to-35% lg:bg-linear-to-r lg:from-background lg:via-background/35 lg:to-transparent lg:to-75% xl:via-background/10" />
        <div aria-hidden="true" className="absolute inset-0 hidden bg-linear-to-t from-background to-transparent to-35% lg:block" />
      </div>
      <div className="relative mx-auto flex max-w-7xl items-center px-5 pt-3 pb-14 sm:px-8 lg:min-h-[410px] lg:py-14 xl:min-h-[33.41vw]">
        <m.div
          className="lg:max-w-[46%]"
          initial={reducedMotion ? false : "hidden"}
          animate="visible"
          transition={{ staggerChildren: reducedMotion ? 0 : 0.06 }}
        >
          <m.h1 variants={entrance} className="text-[clamp(2.65rem,6vw,4.5rem)] leading-[1.02] font-black tracking-tight lg:text-[clamp(3rem,5vw,4.5rem)]">
            Learn to Drive.<br />
            <span className="text-accent">Drive to Thrive.</span>
          </m.h1>
          <m.p variants={entrance} className="mt-5 max-w-sm text-lg text-foreground/90">
            Your journey to confident and responsible driving starts here.
          </m.p>
          <m.div variants={entrance} className="mt-7 flex flex-wrap gap-4">
            <Button asChild size="lg" className="min-h-11"><Link to={ROUTES.register}>Get Started</Link></Button>
            <Button asChild size="lg" variant="outline" className="min-h-11">
              <a href={`#${SECTION_IDS.courses}`}>Explore Courses</a>
            </Button>
          </m.div>
        </m.div>
      </div>
    </section>
  );
}
