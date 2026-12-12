import { Accordion as A } from "radix-ui";
import { Plus } from "lucide-react";
import * as React from "react";
import { cn } from "@/shared/lib/utils";
export const Accordion = A.Root;
export const AccordionItem = ({ className, ...p }: React.ComponentProps<typeof A.Item>) => <A.Item className={cn("border-b", className)} {...p} />;
export const AccordionTrigger = ({ className, children, ...p }: React.ComponentProps<typeof A.Trigger>) => (
  <A.Header className="flex"><A.Trigger className={cn("flex flex-1 items-center justify-between gap-4 py-5 text-left text-lg font-semibold transition-colors hover:text-accent [&[data-state=open]>svg]:rotate-45", className)} {...p}>{children}<Plus aria-hidden="true" className="size-5 shrink-0 text-primary transition-transform duration-200" /></A.Trigger></A.Header>);
export const AccordionContent = ({ className, children, ...p }: React.ComponentProps<typeof A.Content>) => (
  <A.Content className="overflow-hidden data-[state=open]:animate-accordion-down data-[state=closed]:animate-accordion-up" {...p}><div className={cn("pb-5 text-muted-foreground", className)}>{children}</div></A.Content>);
