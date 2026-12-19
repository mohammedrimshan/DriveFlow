import { zodResolver } from "@hookform/resolvers/zod";
import * as m from "motion/react-m";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { Logo } from "@/shared/components/brand/vahan-logo";
import { RoadLottie } from "@/shared/animations/road-lottie";
import { Button } from "@/shared/components/brand/vahan-button";
import { ROUTES } from "@/shared/constants/routes";
import { LOGIN_MESSAGES, SESSION_MESSAGES } from "@/shared/constants/messages";
import { useAppSelector } from "@/app/store/hooks";
import { currentUserApi } from "../api/current-user-api";
import { signIn } from "../services/login-service";
import { signOut } from "../services/logout-service";
import { useAuthLifecycle } from "../hooks/use-auth-lifecycle";
  import { acknowledgeInterruptedSignIn, retryAuthentication } from "../session/auth-lifecycle";
import { loginSchema, type LoginValues } from "../schemas/login-schema";
const field = "h-12 w-full rounded-md border bg-card px-4 outline-none transition-colors focus:border-accent aria-[invalid=true]:border-primary";
const selectCurrentUser = currentUserApi.endpoints.currentUser.select(undefined);
export default function LoginPage() {
  const [show, setShow] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const submitting = useRef(false);
  const currentUser = useAppSelector(selectCurrentUser);
  const lifecycle = useAuthLifecycle();
  const { register, handleSubmit, resetField, formState: { errors, isSubmitting } } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });
  const onSubmit = async (values: LoginValues) => {
    setFormError(null);
    setSignedOut(false);
    try {
      const result = await signIn(values);
      if (!result.success) setFormError(result.message);
    } catch {
      setFormError(LOGIN_MESSAGES.unavailable);
    } finally {
      resetField("password");
      setShow(false);
    }
  };
  const handleSignOut = async () => {
    setSignedOut(false);
    if (await signOut()) setSignedOut(true);
  };
  const handleFormSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    try {
      await handleSubmit(onSubmit)(event);
    } finally {
      submitting.current = false;
    }
  };
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <aside className="relative isolate hidden flex-col justify-between overflow-hidden border-r p-12 lg:flex">
        <div className="grid-bg absolute inset-0 -z-10" /><div className="absolute -left-32 top-1/3 -z-10 size-[480px] rounded-full bg-primary/30 blur-[130px]" /><div className="absolute -bottom-32 right-0 -z-10 size-96 rounded-full bg-accent/15 blur-[120px]" />
        <Logo className="h-16" />
        <div><m.h1 initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8 }} className="text-5xl font-black leading-tight">Your Journey<br /><span className="text-primary">Continues Here.</span></m.h1><RoadLottie className="mt-10" /></div>
        <div className="lane" aria-hidden />
      </aside>
      <main className="flex items-center justify-center p-6 sm:p-12">
        <m.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md">
          <div className="mb-8 lg:hidden"><Logo /></div>
          <h2 className="text-4xl font-extrabold">Welcome Back</h2>
          {lifecycle.status === "authenticated" && currentUser.data && !isSubmitting ? (
            <div className="mt-8 space-y-5">
              <p role="status" className="rounded-md border border-accent/40 p-4 text-sm">{LOGIN_MESSAGES.confirmed}</p>
              <Button type="button" size="lg" className="w-full" onClick={handleSignOut}>Sign Out</Button>
            </div>
          ) : lifecycle.status === "recoverable-failure" ? (
            <div className="mt-8 space-y-5">
              <p role="alert" className="rounded-md border border-primary/40 bg-primary/10 p-3 text-sm">{lifecycle.message}</p>
               <Button type="button" size="lg" className="w-full" onClick={lifecycle.operation === "logout" ? handleSignOut : lifecycle.operation === "sign-in" ? acknowledgeInterruptedSignIn : retryAuthentication}>
                {lifecycle.operation === "logout" ? "Retry Sign Out" : lifecycle.operation === "sign-in" ? "Sign In Again" : "Try Again"}
              </Button>
            </div>
          ) : lifecycle.status === "initializing" && !isSubmitting ? (
            <p role="status" className="mt-8 text-sm text-muted-foreground">
              {lifecycle.operation === "transition" ? SESSION_MESSAGES.signingOut : SESSION_MESSAGES.initializing}
            </p>
          ) : (
          <form noValidate onSubmit={handleFormSubmit} className="mt-8 space-y-5" aria-busy={isSubmitting}>
            {signedOut && <p role="status" className="text-sm">{SESSION_MESSAGES.signedOut}</p>}
            <div><label htmlFor="identifier" className="mb-2 block text-sm font-medium">Email or mobile number</label>
              <input id="identifier" autoComplete="username" readOnly={isSubmitting} className={field} aria-invalid={!!errors.identifier} aria-describedby={errors.identifier ? "identifier-err" : undefined} {...register("identifier")} />
              {errors.identifier && <p id="identifier-err" role="alert" className="mt-1.5 text-sm text-vahan-error">{errors.identifier.message}</p>}</div>
            <div><div className="mb-2 flex justify-between text-sm"><label htmlFor="password" className="font-medium">Password</label><Link to={ROUTES.forgotPassword} className="text-accent hover:underline">Forgot Password?</Link></div>
              <div className="relative"><input id="password" type={show ? "text" : "password"} autoComplete="current-password" readOnly={isSubmitting} className={`${field} pr-12`} aria-invalid={!!errors.password} aria-describedby={errors.password ? "password-err" : undefined} {...register("password")} />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">{show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}</button></div>
              {errors.password && <p id="password-err" role="alert" className="mt-1.5 text-sm text-vahan-error">{errors.password.message}</p>}</div>
            {formError && <p role="alert" className="rounded-md border border-primary/40 bg-primary/10 p-3 text-sm">{formError}</p>}
            <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>{isSubmitting ? "Signing in…" : "Sign In"}</Button>
          </form>
          )}
          <p className="mt-6 text-center text-sm text-muted-foreground">Don’t have an account? <Link to={ROUTES.register} className="font-semibold text-accent hover:underline">Register Now</Link></p>
          <Link to={ROUTES.home} className="mt-8 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Back to Home</Link>
        </m.div>
      </main>
    </div>);
}
