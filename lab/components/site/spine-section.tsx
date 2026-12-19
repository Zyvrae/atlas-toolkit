"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { useMotionValueEvent, useScroll, useSpring, useVelocity } from "motion/react";

const SpineScene = dynamic(() => import("@/components/site/spine-scene"), {
  ssr: false,
});

export function SpineSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const scrollProgressRef = useRef(0);
  const scrollVelocityRef = useRef(0);
  const [isVisible, setIsVisible] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end end"],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 80,
    damping: 25,
  });

  const scrollVelocity = useVelocity(scrollYProgress);

  useMotionValueEvent(smoothProgress, "change", (latest) => {
    scrollProgressRef.current = latest;
  });

  useMotionValueEvent(scrollVelocity, "change", (latest) => {
    scrollVelocityRef.current = latest;
  });

  useEffect(() => {
    const mqMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const mqMobile = window.matchMedia("(max-width: 767px)");
    const update = () => {
      setReducedMotion(mqMotion.matches);
      setIsMobile(mqMobile.matches);
    };
    update();
    mqMotion.addEventListener("change", update);
    mqMobile.addEventListener("change", update);
    return () => {
      mqMotion.removeEventListener("change", update);
      mqMobile.removeEventListener("change", update);
    };
  }, []);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsVisible(entry.isIntersecting);
      },
      { threshold: 0.01 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  function handlePointerMove(e: React.PointerEvent<HTMLElement>) {
    if (reducedMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    pointerRef.current = {
      x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
      y: ((e.clientY - rect.top) / rect.height) * 2 - 1,
    };
  }

  function handlePointerLeave() {
    pointerRef.current = { x: 0, y: 0 };
  }

  return (
    <section
      ref={sectionRef}
      aria-label="Kōtai spine"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={
        reducedMotion
          ? "relative h-[100svh] w-full bg-transparent"
          : "relative h-[300svh] w-full bg-transparent max-md:h-[240svh]"
      }
    >
      <div
        className="sticky top-0 h-[100svh] w-full overflow-hidden"
        style={{
          maskImage:
            "linear-gradient(to bottom, transparent 0%, black 14%, black 86%, transparent 100%)",
          WebkitMaskImage:
            "linear-gradient(to bottom, transparent 0%, black 14%, black 86%, transparent 100%)",
        }}
      >
        <SpineScene
          isVisible={isVisible}
          reducedMotion={reducedMotion}
          isMobile={isMobile}
          scrollProgressRef={scrollProgressRef}
          scrollVelocityRef={scrollVelocityRef}
          pointerRef={pointerRef}
        />
      </div>
    </section>
  );
}
