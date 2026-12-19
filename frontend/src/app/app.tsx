import { domAnimation, LazyMotion, MotionConfig } from "motion/react";
import { Suspense } from "react";
import { BrowserRouter } from "react-router";
import { AppRoutes } from "./router/app-routes";

function PageLoading() {
  return (
    <main className="grid min-h-svh place-items-center px-5 text-muted-foreground">
      <p role="status">Loading page…</p>
    </main>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation} strict>
        <BrowserRouter>
          <div className="vahan-public min-h-svh bg-background text-foreground">
            <Suspense fallback={<PageLoading />}>
              <AppRoutes />
            </Suspense>
          </div>
        </BrowserRouter>
      </LazyMotion>
    </MotionConfig>
  );
}
