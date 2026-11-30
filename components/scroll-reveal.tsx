"use client";

import { useEffect } from "react";

export function ScrollReveal() {
  useEffect(() => {
    const root = document.documentElement;
    const sections = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
    const revealItems = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal-item]"));
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mobileViewport = window.matchMedia("(max-width: 680px)");

    root.classList.add("reveal-ready");
    root.classList.toggle("reveal-mobile", mobileViewport.matches);

    if (reduceMotion || !("IntersectionObserver" in window)) {
      [...sections, ...revealItems].forEach((element) => element.classList.add("is-visible"));
      return () => root.classList.remove("reveal-ready", "reveal-mobile");
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      },
      {
        rootMargin: mobileViewport.matches ? "0px 0px -7% 0px" : "0px 0px -12% 0px",
        threshold: mobileViewport.matches ? 0.08 : 0.12,
      },
    );

    const observedElements = mobileViewport.matches ? [...sections, ...revealItems] : sections;
    observedElements.forEach((element) => observer.observe(element));

    return () => {
      observer.disconnect();
      root.classList.remove("reveal-ready", "reveal-mobile");
    };
  }, []);

  return null;
}
