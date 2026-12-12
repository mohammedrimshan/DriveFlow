import { domAnimation, LazyMotion, MotionConfig } from "motion/react";
import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { ROUTES } from "@/shared/constants/routes";
import { UnavailablePage } from "./unavailable-page";

const LandingPage = lazy(() => import("@/features/landing/pages/landing-page"));
const LoginPage = lazy(() => import("@/features/auth/pages/login-page"));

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
              <Routes>
                <Route path={ROUTES.home} element={<LandingPage />} />
                <Route path={ROUTES.login} element={<LoginPage />} />
                <Route path={ROUTES.register} element={<UnavailablePage title="Student registration" message="Online registration is not available yet." />} />
                <Route path={ROUTES.forgotPassword} element={<UnavailablePage title="Password recovery" message="Online password recovery is not available yet." />} />
                <Route path="*" element={<UnavailablePage title="Page not found" message="This page could not be found." />} />
              </Routes>
            </Suspense>
          </div>
        </BrowserRouter>
      </LazyMotion>
    </MotionConfig>
  );
}
