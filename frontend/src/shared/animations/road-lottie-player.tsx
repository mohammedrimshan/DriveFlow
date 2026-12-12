import Lottie from "lottie-react";
import road from "@/assets/animations/vahan-lane.json";

export default function RoadLottiePlayer() {
  return <Lottie animationData={road} loop autoplay className="absolute inset-0" />;
}
