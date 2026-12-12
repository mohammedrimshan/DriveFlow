import { Navbar } from "../components/navbar";
import { Hero } from "../components/hero";
import { About } from "../components/about";
import { Courses } from "../components/courses";
import { WhyVahan } from "../components/why-vahan";
import { HowItWorks } from "../components/how-it-works";
import { Faq } from "../components/faq";
import { FinalCta } from "../components/final-cta";
import { Footer } from "../components/footer";
export default function LandingPage() {
  return <><Navbar /><main><Hero /><About /><Courses /><WhyVahan /><HowItWorks /><Faq /><FinalCta /></main><Footer /></>;
}
