import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the complete French SEVESO landing page", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /<html[^>]*lang="fr"/i);
  assert.match(html, /<title>SEVESO France — Voicebot de démonstration<\/title>/i);
  assert.match(html, /Une voix/);
  assert.match(html, /Les bons réflexes/);
  assert.match(html, /BANANA NAVY PROJECT ONLY/);
  assert.match(html, /Marc-Antoine/);
  assert.match(html, /Prototype de démonstration/);
  assert.doesNotMatch(html, /Démonstration · scénario fictif/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|react-loading-skeleton/i);
});

test("keeps supplied imagery, responsive styles and French official sources wired", async () => {
  const [page, css, layout, packageJson, scrollReveal, voicebotModal] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../components/scroll-reveal.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/voicebot-modal.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(page, /hero-industrial-horns\.webp/);
  assert.match(page, /icons-light\.webp|icon-sprite-light/);
  assert.match(page, /icons-dark\.webp|icon-sprite-dark/);
  assert.match(page, /georisques\.gouv\.fr/);
  assert.match(page, /securite-civile\.interieur\.gouv\.fr/);
  assert.match(page, /service-public\.gouv\.fr/);
  assert.match(page, /scenario-card-title/);
  assert.match(page, /scenario-intro[\s\S]*VoicebotTrigger[\s\S]*Tester le voicebot/);
  assert.doesNotMatch(page, /Voir les bons réflexes/);
  assert.doesNotMatch(page, /circle-arrow|Tester le scénario/);
  assert.match(page, /footer-brand-mark[\s\S]*footer-logo-link[\s\S]*href="https:\/\/banana-navy\.ai\/fr\/"[\s\S]*banana-navy\.ai/);
  assert.match(page, /aria-label="Visiter le site officiel de Banana Navy"/);
  assert.doesNotMatch(page, /footer-explore|>EXPLORER<|>Confidentialité<|>Mentions légales</);
  assert.match(voicebotModal, /setMuted\(true\)[\s\S]*Accueil en cours — le micro s’active juste après/);
  assert.match(voicebotModal, /disabled=\{!connected \|\| !openingComplete\}/);
  assert.match(page, /La technologie[\s\S]*au service du lien/);
  assert.doesNotMatch(page, /Démonstration · scénario fictif/);
  const revealKeys = [...page.matchAll(/data-reveal="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(revealKeys, [
    "hero",
    "device",
    "scenarios",
    "technology",
    "reflexes",
    "sources",
    "strike",
    "final-cta",
    "footer",
  ]);
  assert.match(page, /technology-copy" data-reveal-item/);
  assert.match(page, /technology-image"[^>]*data-reveal-item/);
  assert.match(page, /technology-cta" data-reveal-item/);
  assert.match(page, /alert-signals" data-reveal-item/);
  assert.match(page, /strike-logos-card" data-reveal-item/);
  assert.match(page, /footer-bottom" data-reveal-item/);
  assert.match(css, /--page-gutter:[^;]*2rem/);
  assert.match(css, /--section-heading-size/);
  assert.match(css, /@media \(max-width: 680px\)/);
  assert.match(css, /@media \(min-width: 681px\)[\s\S]*?\.voice-modal-panel\s*\{[\s\S]*?width:\s*min\(720px, 50vw\);[\s\S]*?max-width:\s*50vw;[\s\S]*?max-height:\s*calc\(100dvh - 48px\);/);
  assert.match(css, /\.voice-modal\[open\]\s*\{[\s\S]*?display:\s*grid;[\s\S]*?place-items:\s*center;/);
  assert.match(css, /\.voice-modal-panel\s*\{[\s\S]*?overflow:\s*hidden auto;[\s\S]*?overscroll-behavior:\s*contain;/);
  assert.match(css, /@media \(max-width: 680px\)[\s\S]*?\.voice-modal-panel\s*\{[\s\S]*?width:\s*100%;[\s\S]*?min-height:\s*100dvh;/);
  assert.match(css, /\.technology-copy\s*\{\s*order:\s*1;/);
  assert.match(css, /\.technology-image\s*\{\s*order:\s*2;/);
  assert.match(css, /\.technology-cta\s*\{\s*order:\s*3;/);
  assert.match(css, /reveal-ready\.reveal-mobile/);
  assert.match(css, /prefers-reduced-motion/);
  const choreographyStart = css.indexOf("/* Mobile scroll choreography");
  const reducedMotionStart = css.indexOf("@media (prefers-reduced-motion: reduce)", choreographyStart);
  assert.ok(choreographyStart >= 0 && reducedMotionStart > choreographyStart);
  const mobileChoreography = css.slice(choreographyStart, reducedMotionStart);
  for (const key of revealKeys) assert.match(mobileChoreography, new RegExp(`data-reveal="${key}"`));
  assert.match(mobileChoreography, /translate3d\(-24px/);
  assert.match(mobileChoreography, /translate3d\(24px/);
  assert.match(mobileChoreography, /scale\(1\.03\)/);
  assert.match(mobileChoreography, /rotate\(-0\.6deg\)/);
  assert.match(mobileChoreography, /skewX\(-2deg\)/);
  assert.match(mobileChoreography, /\[data-reveal="hero"\] \.urgency-word\s*\{\s*animation: urgency-flicker 520ms steps\(1, end\) 460ms both;/);
  assert.doesNotMatch(mobileChoreography, /\[data-reveal="hero"\]\.is-visible \.urgency-word/);
  assert.match(scrollReveal, /\[data-reveal-item\]/);
  assert.match(scrollReveal, /IntersectionObserver/);
  assert.match(scrollReveal, /revealEverything/);
  assert.match(scrollReveal, /motionPreference\.matches \|\| !\("IntersectionObserver" in window\)/);
  assert.match(scrollReveal, /motionPreference\.addEventListener\("change", startReveal\)/);
  assert.match(scrollReveal, /mobileViewport\.addEventListener\("change", startReveal\)/);
  assert.match(scrollReveal, /observer\?\.disconnect\(\)/);
  assert.match(voicebotModal, /const startingRef = useRef\(false\)/);
  assert.match(voicebotModal, /const \[startPending, setStartPending\] = useState\(false\)/);
  assert.match(voicebotModal, /if \(!configured \|\| !consent \|\| connecting \|\| connected \|\| startingRef\.current\) return/);
  assert.match(voicebotModal, /startSession\(\{/);
  assert.doesNotMatch(voicebotModal, /await startSession\(\{/);
  assert.match(voicebotModal, /connectionType:\s*["']websocket["']/);
  assert.match(layout, /<html lang="fr">/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
});
