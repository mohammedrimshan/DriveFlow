import { useInView, useReducedMotion } from "motion/react";
import { lazy, Suspense, useRef } from "react";

const RoadLottiePlayer = lazy(() => import("./road-lottie-player"));
const laneMarks = [20, 100, 180, 260, 340, 420];

function RoadLanePoster() {
  return (
    <svg className="absolute inset-0 size-full" viewBox="0 0 480 40" fill="#facc14" aria-hidden="true">
      {laneMarks.map((x) => <rect key={x} x={x} y={17} width={40} height={6} rx={3} />)}
    </svg>
  );
}

export function RoadLottie({ className }: { className?: string }) {
  const reduced = useReducedMotion();
  const lane = useRef<HTMLDivElement>(null);
  const visible = useInView(lane, { once: true });
  return (
    <div className={className} aria-hidden="true">
      <div ref={lane} className="relative aspect-[12/1]">
        <Suspense fallback={<RoadLanePoster />}>
          {visible && !reduced ? <RoadLottiePlayer /> : <RoadLanePoster />}
        </Suspense>
      </div>
    </div>
  );
}
