import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import video from "@/assets/hero-buffet.mp4";
import poster from "@/assets/hero-buffet-poster.jpg";

export function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null);

  // The poster renders first; the video is fetched only once the page has loaded,
  // and never for visitors who prefer reduced motion or have data saver on.
  useEffect(() => {
    const el = ref.current;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      ?.saveData;
    if (!el || saveData || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = () => {
      el.muted = true;
      el.src = video;
      el.play().catch(() => {}); // autoplay blocked: the poster stays visible
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => window.removeEventListener("load", start);
  }, []);

  return (
    <motion.video
      ref={ref}
      poster={poster}
      muted
      loop
      playsInline
      preload="none"
      aria-hidden="true"
      initial={{ scale: 1.12 }}
      animate={{ scale: 1 }}
      transition={{ duration: 1.6, ease: "easeOut" }}
      className="absolute inset-0 h-full w-full object-cover"
    />
  );
}
