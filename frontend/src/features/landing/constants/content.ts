import { Bike, Car, Gauge, ShieldCheck, ListChecks, Route, FileCheck2, Smile, CalendarCheck, type LucideIcon } from "lucide-react";
import { SECTION_IDS } from "@/shared/constants/routes";
export const NAV_LINKS = [
  { label: "Home", href: "/#" }, { label: "About Us", href: `/#${SECTION_IDS.about}` }, { label: "Courses", href: `/#${SECTION_IDS.courses}` },
  { label: "How It Works", href: `/#${SECTION_IDS.how}` }, { label: "Contact", href: `/#${SECTION_IDS.contact}` },
];
export interface Course { code: string; title: string; description: string; icon: LucideIcon }
export const COURSES: Course[] = [
  { code: "LMV", title: "Car Driving", description: "Learn clutch, steering, parking and traffic handling in a light motor vehicle.", icon: Car },
  { code: "MCWG", title: "Motorcycle with Gear", description: "Master balance, gear shifts and braking on a geared motorcycle.", icon: Gauge },
  { code: "MCWOG", title: "Motorcycle without Gear", description: "Build control and road sense on a scooter or gearless motorcycle.", icon: Bike },
];
export const FEATURES: { title: string; text: string; icon: LucideIcon }[] = [
  { title: "Road safety first", text: "Every lesson builds safe habits before speed.", icon: ShieldCheck },
  { title: "Structured lessons", text: "A clear plan from basics to test readiness.", icon: ListChecks },
  { title: "Practical experience", text: "Time behind the wheel, not just theory.", icon: Route },
  { title: "Driving confidence", text: "Practise until the controls feel natural.", icon: Smile },
  { title: "Licence guidance", text: "Help understanding the licence process.", icon: FileCheck2 },
  { title: "Convenient learning", text: "Register online and plan your sessions.", icon: CalendarCheck },
];
export const STEPS = ["Register Online", "Choose Your Course", "Learn and Practice", "Prepare for Your Driving Test"];
export const FAQS = [
  { q: "Who can join VAHAN?", a: "Anyone who wants to learn to drive. Start by registering online." },
  { q: "Which courses are offered?", a: "Car (LMV), motorcycle with gear (MCWG) and motorcycle without gear (MCWOG)." },
  { q: "Do you help with the licence process?", a: "Yes. We guide you through the steps toward your driving test." },
  { q: "How do I get started?", a: "Select Get Started and complete the registration form." },
];
export const FOOTER_CONTACT = { address: "Address — coming soon", phone: "Phone — coming soon", email: "Email — coming soon" };
export const SOCIALS = ["Facebook", "Instagram", "YouTube"];
