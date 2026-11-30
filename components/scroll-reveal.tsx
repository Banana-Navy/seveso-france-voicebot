"use client";

import { useEffect } from "react";

export function ScrollReveal() {
  useEffect(() => {
    const root = document.documentElement;
    const sections = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
    const revealItems = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal-item]"));
    const revealElements = [...sections, ...revealItems];
    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const mobileViewport = window.matchMedia("(max-width: 680px)");
    let observer: IntersectionObserver | null = null;

    const revealEverything = () => {
      observer?.disconnect();
      observer = null;
      root.classList.remove("reveal-ready", "reveal-mobile");
      revealElements.forEach((element) => element.classList.add("is-visible"));
    };

    const syncViewport = () => {
      root.classList.toggle("reveal-mobile", mobileViewport.matches);
    };

    const startReveal = () => {
      observer?.disconnect();
      observer = null;

      if (motionPreference.matches || !("IntersectionObserver" in window)) {
        revealEverything();
        return;
      }

      root.classList.add("reveal-ready");
      syncViewport();

      try {
        observer = new IntersectionObserver(
          (entries) => {
            entries.forEach((entry) => {
              if (!entry.isIntersecting) return;
              entry.target.classList.add("is-visible");
              observer?.unobserve(entry.target);
            });
          },
          {
            rootMargin: mobileViewport.matches ? "0px 0px -7% 0px" : "0px 0px -12% 0px",
            threshold: mobileViewport.matches ? 0.08 : 0.12,
          },
        );

        revealElements.forEach((element) => {
          if (!element.classList.contains("is-visible")) observer?.observe(element);
        });
      } catch {
        revealEverything();
      }
    };

    startReveal();
    motionPreference.addEventListener("change", startReveal);
    mobileViewport.addEventListener("change", startReveal);

    return () => {
      motionPreference.removeEventListener("change", startReveal);
      mobileViewport.removeEventListener("change", startReveal);
      observer?.disconnect();
      root.classList.remove("reveal-ready", "reveal-mobile");
    };
  }, []);

  return null;
}
