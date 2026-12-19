import { cva } from "class-variance-authority";

export const vahanButtonVariants = cva("inline-flex items-center justify-center gap-2 rounded-md font-semibold transition-all disabled:opacity-60 disabled:pointer-events-none cursor-pointer", {
  variants: {
    variant: { default: "bg-primary text-primary-foreground shadow-[0_0_30px_-8px_var(--primary)] hover:brightness-110 active:scale-[.98]", outline: "border border-foreground/25 hover:border-accent hover:text-accent", ghost: "hover:bg-muted", accent: "bg-accent text-accent-foreground hover:brightness-95" },
    size: { default: "h-11 px-6", sm: "h-9 px-4 text-sm", lg: "h-14 px-8 text-base" },
  }, defaultVariants: { variant: "default", size: "default" },
});
