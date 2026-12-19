import { Reveal } from "@/shared/animations/reveal";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/shared/components/ui/accordion";
import { FAQS } from "../constants/content";

export function Faq() {
  return (
    <section className="mx-auto max-w-3xl px-5 py-24"><Reveal><h2 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Questions, answered.</h2></Reveal>
      <Accordion type="single" collapsible className="mt-10">{FAQS.map((f) => <AccordionItem key={f.q} value={f.q}><AccordionTrigger>{f.q}</AccordionTrigger><AccordionContent>{f.a}</AccordionContent></AccordionItem>)}</Accordion></section>);
}
