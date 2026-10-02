import Hero from "@/components/Hero";
import Features from "@/components/Features";
import Captions from "@/components/Captions";
import HowItWorks from "@/components/HowItWorks";
import Faq from "@/components/Faq"; 
import FinalCTA from "@/components/FinalCTA";

export default function Home() {
  return (
    <>
      <Hero />
      <Captions />
      <Features />
      <HowItWorks />
      <Faq />
      <FinalCTA />
    </>
  );
}