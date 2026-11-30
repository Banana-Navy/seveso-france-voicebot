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
  const [page, css, layout, packageJson, scrollReveal] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../components/scroll-reveal.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(page, /hero-industrial-horns\.webp/);
  assert.match(page, /icons-light\.webp|icon-sprite-light/);
  assert.match(page, /icons-dark\.webp|icon-sprite-dark/);
  assert.match(page, /georisques\.gouv\.fr/);
  assert.match(page, /securite-civile\.interieur\.gouv\.fr/);
  assert.match(page, /service-public\.gouv\.fr/);
  assert.match(page, /scenario-card-title/);
  assert.match(page, /href="#reflexes">Voir les bons réflexes<\/a>/);
  assert.doesNotMatch(page, /circle-arrow|Tester le scénario/);
  assert.match(page, /La technologie[\s\S]*au service du lien/);
  assert.doesNotMatch(page, /Démonstration · scénario fictif/);
  assert.match(css, /--page-gutter:[^;]*2rem/);
  assert.match(css, /--section-heading-size/);
  assert.match(css, /@media \(max-width: 680px\)/);
  assert.match(css, /\.technology-copy\s*\{\s*order:\s*1;/);
  assert.match(css, /\.technology-image\s*\{\s*order:\s*2;/);
  assert.match(css, /\.technology-cta\s*\{\s*order:\s*3;/);
  assert.match(css, /reveal-ready\.reveal-mobile/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(scrollReveal, /\[data-reveal-item\]/);
  assert.match(scrollReveal, /IntersectionObserver/);
  assert.match(layout, /<html lang="fr">/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
});
