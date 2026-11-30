/* eslint-disable @next/next/no-img-element -- Art-directed static assets use exact GitHub Pages paths. */
import type { CSSProperties } from "react";
import { VoicebotTrigger } from "@/components/voicebot-modal";
import { ScrollReveal } from "@/components/scroll-reveal";

const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");
const asset = (path: string) => `${basePath}${path}`;

const backgroundAssets = {
  "--refinery-image": `url("${asset("/images/seveso/refinery-wide.webp")}")`,
  "--icons-light-image": `url("${asset("/images/seveso/icons-light.webp")}")`,
  "--icons-dark-image": `url("${asset("/images/seveso/icons-dark.webp")}")`,
  "--architecture-image": `url("${asset("/images/seveso/architecture.webp")}")`,
} as CSSProperties;

const scenarios = [
  {
    title: "Alerte\nindustrielle",
    text: "Être informé rapidement d’un incident industriel et des premiers réflexes.",
    image: "/images/seveso/industrial-alert.webp",
    spriteClass: "sprite-megaphone",
  },
  {
    title: "Mise\nà l’abri",
    text: "Savoir quand et comment se mettre à l’abri, en toute sécurité.",
    image: "/images/seveso/shelter-window.webp",
    spriteClass: "sprite-home",
  },
  {
    title: "Information\naux riverains",
    text: "Obtenir une information claire sur la situation et son évolution officielle.",
    image: "/images/seveso/residences.webp",
    spriteClass: "sprite-people",
  },
];

const reflexes = [
  {
    title: "Entrez dans un bâtiment en dur",
    text: "Fermez portes et fenêtres. Coupez ventilation et climatisation. Éloignez-vous des vitrages.",
    spriteClass: "sprite-home",
  },
  {
    title: "Suivez les autorités",
    text: "Lisez entièrement FR-Alert et consultez votre préfecture, Radio France ou France Télévisions.",
    spriteClass: "sprite-shield",
  },
  {
    title: "N’évacuez pas spontanément",
    text: "Restez à l’abri. N’évacuez que sur ordre des autorités et selon leurs instructions.",
    spriteClass: "sprite-map",
  },
  {
    title: "Gardez les lignes libres",
    text: "N’appelez qu’en cas d’urgence réelle. En danger immédiat, composez le cent douze.",
    spriteClass: "sprite-phone",
  },
];

function Arrow() {
  return <span aria-hidden="true">→</span>;
}

function MicrophoneIcon() {
  return (
    <span className="mic-icon" aria-hidden="true">
      <i />
    </span>
  );
}

function TitleLines({ lines }: { lines: Array<{ text: string; muted?: boolean }> }) {
  return (
    <>
      {lines.map((line) => (
        <span className={`title-line${line.muted ? " muted" : ""}`} key={line.text}>
          <span>{line.text}</span>
        </span>
      ))}
    </>
  );
}

export default function Home() {
  return (
    <main style={backgroundAssets}>
      <ScrollReveal />
      <section className="hero" id="accueil" data-reveal="hero">
        <div className="hero-visual" aria-hidden="true">
          <picture>
            <source srcSet={asset("/images/seveso/hero-industrial-horns.webp")} type="image/webp" />
            <img src={asset("/images/seveso/hero-industrial-horns.png")} alt="" width="1672" height="941" fetchPriority="high" />
          </picture>
        </div>

        <header className="site-header shell">
          <a className="seveso-lockup" href="#accueil" aria-label="SEVESO France, accueil">
            <strong>SEVESO</strong>
            <span>FRANCE /<br /><b>VOICEBOT </b>DÉMO</span>
          </a>

          <nav aria-label="Navigation principale">
            <a href="#dispositif">Le dispositif</a>
            <a href="#scenarios">Scénarios</a>
            <a href="#reflexes">Les bons réflexes</a>
          </nav>

          <div className="header-actions">
            <a className="search-link" href="#sources" aria-label="Voir les sources officielles">
              <span aria-hidden="true" />
            </a>
            <VoicebotTrigger className="button button-dark button-small">
              Tester le voicebot <Arrow />
            </VoicebotTrigger>
            <details className="mobile-menu">
              <summary role="button" aria-label="Ouvrir la navigation">
                <i aria-hidden="true" />
                <i aria-hidden="true" />
                <i aria-hidden="true" />
              </summary>
              <div>
                <a href="#dispositif">Le dispositif</a>
                <a href="#scenarios">Scénarios</a>
                <a href="#reflexes">Les bons réflexes</a>
                <a href="#sources">Sources officielles</a>
              </div>
            </details>
          </div>
        </header>

        <div className="hero-grid shell">
          <div className="hero-copy">
            <p className="eyebrow with-line">Risques industriels /<br />communication de crise</p>
            <h1 className="masked-title section-title" aria-label="Une voix claire, même dans l’urgence">
              <span className="title-line"><span>Une voix</span></span>
              <span className="title-line"><span>claire,<span className="hero-desktop-word"> même</span></span></span>
              <span className="title-line hero-mobile-line"><span>même dans</span></span>
              <span className="title-line muted">
                <span><span className="hero-desktop-word">dans </span><span className="urgency-word">l’urgence</span></span>
              </span>
            </h1>
            <p className="hero-intro">
              <span className="hero-intro-desktop">Un assistant vocal pour informer, guider et rassurer face aux risques industriels.</span>
              <span className="hero-intro-mobile">Informer, guider et rassurer face aux risques industriels.</span>
            </p>
            <div className="hero-buttons">
              <VoicebotTrigger className="listen-button" aria-label="Tester le voicebot">
                <span className="play-button" aria-hidden="true">▶</span>
                <span className="mobile-hero-mic" aria-hidden="true"><MicrophoneIcon /></span>
                <span>TESTER LE VOICEBOT</span>
              </VoicebotTrigger>
            </div>
            <p className="mobile-demo-note">Démo vocale · Microphone requis</p>
          </div>

          <div className="hero-side-note" aria-hidden="true">
            <span>Garder<br />le lien /<br />garder<br />le contrôle</span>
            <i />
          </div>
        </div>
      </section>

      <section className="device-band" id="dispositif" data-reveal="device">
        <div className="device-copy" data-reveal-item>
          <h2 className="masked-title section-title">
            <TitleLines lines={[{ text: "Informer vite" }, { text: "Guider juste" }]} />
          </h2>
          <p>Des réponses claires.<br />Des consignes validées.<br />Un relais humain.</p>
        </div>
        <div className="device-image" role="img" aria-label="Site industriel avec canalisations et cuves" data-reveal-item />
        <div className="device-features">
          <div data-reveal-item>
            <strong>Informer</strong>
            <p>Une information fiable<br />et compréhensible.</p>
          </div>
          <div data-reveal-item>
            <strong>Orienter</strong>
            <p>Des consignes simples<br />et adaptées à la situation.</p>
          </div>
          <div data-reveal-item>
            <strong>Relayer</strong>
            <p>Une mise en relation<br />si nécessaire.</p>
          </div>
        </div>
      </section>

      <section className="scenarios-section shell" id="scenarios" data-reveal="scenarios">
        <div className="scenario-intro" data-reveal-item>
          <p className="eyebrow">Scénarios de démonstration</p>
          <h2 className="masked-title section-title">
            <TitleLines lines={[{ text: "Testez" }, { text: "une situation" }, { text: "concrète" }]} />
          </h2>
          <p>Choisissez un scénario et découvrez le dialogue.</p>
          <VoicebotTrigger className="button button-outline">
            <MicrophoneIcon /> Tester le voicebot
          </VoicebotTrigger>
        </div>

        <div className="scenario-grid">
          {scenarios.map((scenario) => (
            <article className="scenario-card" key={scenario.title} data-reveal-item>
              <img src={asset(scenario.image)} alt="" width="1024" height="1536" loading="lazy" />
              <div className="scenario-card-wash" />
              <div className="scenario-card-copy">
                <div className="scenario-card-title">
                  <span className={`icon-sprite icon-sprite-light ${scenario.spriteClass}`} aria-hidden="true" />
                  <h3>{scenario.title.split("\n").map((line) => <span key={line}>{line}</span>)}</h3>
                </div>
                <p>{scenario.text}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="technology-band" aria-labelledby="technology-title" data-reveal="technology">
        <div className="technology-image" role="img" aria-label="Architecture en béton avec lumière orange" data-reveal-item />
        <div className="technology-copy" data-reveal-item>
          <p className="eyebrow">Le dispositif</p>
          <h2 className="masked-title section-title" id="technology-title" aria-label="La technologie au service du lien">
            <TitleLines lines={[{ text: "La technologie" }, { text: "au service du lien", muted: true }]} />
          </h2>
          <p>Un dispositif pensé pour compléter la communication des autorités et faciliter l’accès à l’information.</p>
        </div>
        <div className="technology-cta" data-reveal-item>
          <h2 className="masked-title section-title">
            <TitleLines lines={[{ text: "Parlez" }, { text: "Nous vous" }, { text: "guidons" }]} />
          </h2>
          <VoicebotTrigger className="button button-outline-dark">
            <MicrophoneIcon /> Lancer la démo <Arrow />
          </VoicebotTrigger>
        </div>
      </section>

      <section className="reflexes-section" id="reflexes" data-reveal="reflexes">
        <div className="shell">
          <div className="reflexes-heading" data-reveal-item>
            <div>
              <p className="eyebrow light">Consignes nationales de référence</p>
              <h2 className="masked-title section-title">
                <TitleLines lines={[{ text: "Les bons réflexes," }, { text: "sans improviser", muted: true }]} />
              </h2>
            </div>
            <p>Les consignes locales de FR-Alert, de la préfecture, du maire ou des secours priment toujours sur cette démonstration.</p>
          </div>
          <div className="reflexes-grid">
            {reflexes.map((reflex) => (
              <article className="reflex-card" key={reflex.title} data-reveal-item>
                <div className="reflex-card-top">
                  <span className={`icon-sprite icon-sprite-light ${reflex.spriteClass}`} aria-hidden="true" />
                </div>
                <h3>{reflex.title}</h3>
                <p>{reflex.text}</p>
              </article>
            ))}
          </div>
          <div className="alert-signals" data-reveal-item>
            <div>
              <span>Signal d’alerte</span>
              <strong>3 × 1 min 41 s</strong>
              <p>Son modulé, séparé par cinq secondes de silence.</p>
            </div>
            <i aria-hidden="true" />
            <div>
              <span>Fin d’alerte</span>
              <strong>30 secondes</strong>
              <p>Son continu ou notification officielle FR-Alert.</p>
            </div>
            <a href="#sources">Vérifier les sources <Arrow /></a>
          </div>
        </div>
      </section>

      <section className="sources-section shell" id="sources" data-reveal="sources">
        <div className="sources-intro" data-reveal-item>
          <p className="eyebrow">Base de connaissances France</p>
          <h2 className="masked-title section-title">
            <TitleLines lines={[{ text: "Des réponses ancrées" }, { text: "dans les sources officielles" }]} />
          </h2>
          <p>La base vocale est structurée pour la recherche sémantique, avec des réponses courtes adaptées à l’oral et des garde-fous explicites contre les informations non vérifiées.</p>
        </div>
        <div className="source-links">
          <a href="https://www.georisques.gouv.fr/me-preparer-me-proteger/que-faire-en-cas-d-accident-industriel" target="_blank" rel="noreferrer" data-reveal-item>
            <span>Géorisques</span><strong>Accident industriel</strong><Arrow />
          </a>
          <a href="https://www.securite-civile.interieur.gouv.fr/reagir/comment-se-preparer-face-aux-risques/systeme-dalerte-des" target="_blank" rel="noreferrer" data-reveal-item>
            <span>Sécurité civile</span><strong>Sirènes et SAIP</strong><Arrow />
          </a>
          <a href="https://www.interieur.gouv.fr/actualites/actualites-du-ministere/tout-savoir-sur-dispositif-national-fr-alert" target="_blank" rel="noreferrer" data-reveal-item>
            <span>Ministère de l’Intérieur</span><strong>FR-Alert</strong><Arrow />
          </a>
          <a href="https://www.service-public.gouv.fr/particuliers/vosdroits/F33954" target="_blank" rel="noreferrer" data-reveal-item>
            <span>Service-Public</span><strong>Numéros d’urgence</strong><Arrow />
          </a>
        </div>
      </section>

      <section className="strike-section" data-reveal="strike">
        <div className="shell strike-grid">
          <div className="strike-copy" data-reveal-item>
            <h2 className="masked-title section-title">
              <TitleLines lines={[{ text: "STRIKE IT" }, { text: "2026" }]} />
            </h2>
            <p className="strike-lead">Le projet Voice Bot de Banana Navy a été sélectionné pour le programme STRIKE IT 2026 de la Défense belge et bénéficie du soutien de la Cyber Defence Factory / Cyber Command. Il progresse du prototype vers une capacité opérationnelle.</p>
            <p className="strike-note">Le cadre STRIKE IT est présenté comme conçu, hébergé et opéré dans l’Union européenne afin de soutenir les exigences européennes de résidence et de gouvernance des données.</p>
            <p className="strike-compliance">CONÇU EN TENANT COMPTE DES EXIGENCES EUROPÉENNES APPLICABLES : RGPD POUR LES DONNÉES PERSONNELLES, AI ACT POUR LA TRANSPARENCE, LE RISQUE ET LA SUPERVISION HUMAINE, DORA POUR LA RÉSILIENCE OPÉRATIONNELLE NUMÉRIQUE ET NIS 2 POUR LA CYBERSÉCURITÉ.</p>
          </div>

          <div className="strike-logos-card" data-reveal-item>
            <p>BANANA NAVY PROJECT ONLY</p>
            <div>
              <img src={asset("/brand/badge-defence.png")} alt="Belgian Defence" width="220" height="142" loading="lazy" />
              <img src={asset("/brand/badge-crest-royal.png")} alt="Institut royal supérieur de défense" width="112" height="200" loading="lazy" />
              <img src={asset("/brand/badge-strike-it.png")} alt="Cyber Defence Factory — STRIKE IT" width="823" height="531" loading="lazy" />
              <img src={asset("/brand/badge-cyberforce.png")} alt="Belgian Cyber Force" width="157" height="200" loading="lazy" />
            </div>
          </div>
        </div>
        <div className="strike-disclaimer shell" data-reveal-item>Cette sélection concerne uniquement le projet Banana Navy. La présente démonstration Seveso France n’est ni un service officiel, ni un service d’urgence, ni l’expression d’un partenariat avec une autorité française.</div>
      </section>

      <section className="final-cta" data-reveal="final-cta">
        <div className="shell final-cta-grid">
          <h2 className="masked-title section-title" data-reveal-item>
            <TitleLines lines={[{ text: "Une question" }, { text: "Une voix" }, { text: "La bonne direction" }]} />
          </h2>
          <div data-reveal-item>
            <p>Une conversation reste le meilleur test. Posez une question simple, écoutez la réponse, puis mettez le prototype à l’épreuve.</p>
            <VoicebotTrigger className="button button-white">
              <MicrophoneIcon /> Tester le voicebot
            </VoicebotTrigger>
          </div>
        </div>
      </section>

      <footer className="site-footer" data-reveal="footer">
        <div className="shell footer-grid">
          <div className="footer-brand" data-reveal-item>
            <a
              className="footer-logo-link"
              href="https://banana-navy.ai/fr/"
              target="_blank"
              rel="noreferrer"
              aria-label="Visiter le site officiel de Banana Navy"
            >
              <img src={asset("/brand/banana-navy-logo.png")} alt="Banana Navy" width="400" height="238" loading="lazy" />
            </a>
            <div>
              <h2 className="masked-title section-title">
                <TitleLines lines={[{ text: "VOICE AGENTS" }, { text: "& AGENTIC" }, { text: "SYSTEMS" }]} />
              </h2>
              <p>Nous concevons des agents vocaux sécurisés et des systèmes agentiques fiables, intégrés aux opérations et maintenus dans le temps.</p>
            </div>
          </div>
          <div className="footer-commitments" data-reveal-item>
            <p className="footer-label">ENGAGEMENTS</p>
            <ol>
              <li><span>01</span>Français</li>
              <li><span>02</span>Sources structurées et datées</li>
              <li><span>03</span>Données live explicitement séparées</li>
              <li><span>04</span>Relais humain prévu par conception</li>
            </ol>
          </div>
          <div className="footer-explore" data-reveal-item>
            <p className="footer-label">EXPLORER</p>
            <a href="https://banana-navy.ai/fr/" target="_blank" rel="noreferrer">Banana Navy</a>
            <a href="#sources">Sources officielles</a>
            <a href="https://banana-navy.ai/fr/" target="_blank" rel="noreferrer">Confidentialité</a>
            <a href="https://banana-navy.ai/fr/" target="_blank" rel="noreferrer">Mentions légales</a>
          </div>
          <address className="footer-contact" data-reveal-item>
            <p className="footer-label">LET&apos;S TALK</p>
            <strong>Marc-Antoine</strong>
            <a href="tel:+32495277044">+32 495 27 70 44</a>
            <a href="mailto:marc@banana-navy.com">marc@banana-navy.com</a>
          </address>
        </div>
        <div className="shell footer-bottom" data-reveal-item>
          <span>© 2026 Banana Navy</span>
          <span>Prototype de démonstration. Ne remplace pas les services d’urgence.</span>
          <span>Urgence réelle : <strong>112</strong></span>
        </div>
      </footer>
    </main>
  );
}
