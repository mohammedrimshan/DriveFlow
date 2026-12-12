import vahanLogo from "@/assets/logos/vahan-reference.webp";
import { Link } from "react-router";
import { ROUTES } from "@/shared/constants/routes";
export function Logo({ className = "h-12" }: { className?: string }) {
  return <Link to={ROUTES.home} aria-label="VAHAN Driving School home"><img src={vahanLogo} alt="VAHAN Driving School" className={`${className} w-auto object-contain mix-blend-screen`} /></Link>;
}
