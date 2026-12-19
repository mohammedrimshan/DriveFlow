import { Link } from "react-router";
import { Reveal } from "@/shared/animations/reveal";
import { Button } from "@/shared/components/brand/vahan-button";
import { RoadLottie } from "@/shared/animations/road-lottie";
import { ROUTES } from "@/shared/constants/routes";

export function FinalCta() {
  return (
    <section className="relative overflow-hidden bg-primary"><div className="mx-auto max-w-7xl px-5 py-24 text-center">
      <Reveal><h2 className="text-4xl font-black tracking-tight sm:text-6xl">Your Road to Freedom Starts Here.</h2>
        <Button asChild size="lg" variant="accent" className="mt-10"><Link to={ROUTES.register}>Register now</Link></Button></Reveal>
      <RoadLottie className="mx-auto mt-12 max-w-xl" /></div></section>);
}
