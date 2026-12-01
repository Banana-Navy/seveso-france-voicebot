# SEVESO France — Voicebot de démonstration

Landing page française et prototype vocal Banana Navy consacrés aux bons réflexes face aux risques industriels en France.

## Démonstration

- Langue : français uniquement.
- Sources : Géorisques, Sécurité civile, Ministère de l’Intérieur et Service-Public.
- Recherche : base de connaissances structurée pour la recherche sémantique.
- Sécurité : le prototype ne remplace ni les autorités ni les services d’urgence.

En danger immédiat, appelez le **112**.

## Développement local

Prérequis : Node.js 22 ou version ultérieure.

```bash
npm ci
npm run dev
```

La page locale est servie par défaut sur `http://localhost:3001/` lorsque le port est disponible.

## Vérification

```bash
npm test
npm run lint
```

Le test exécute le build applicatif et les contrôles de rendu, de sécurité et de configuration du voicebot.

## Synchronisation ElevenLabs par OAuth

Le synchroniseur est hors-ligne et sans écriture par défaut :

```bash
npm run agent:sync:oauth
```

La préparation OAuth en lecture seule et l’application avec confirmation explicite sont décrites dans [`docs/elevenlabs-oauth-sync.md`](docs/elevenlabs-oauth-sync.md).

## Publication GitHub Pages

Le workflow [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) produit un export statique avec le bon `basePath`, puis publie l’artefact sur GitHub Pages à chaque push sur `main`.

## Structure utile

- `app/` : page, métadonnées et styles.
- `components/` : modal vocale et animations de révélation.
- `agent/` : prompt système français.
- `knowledge/` : base de connaissances française contrôlée.
- `config/` : configuration de l’agent ElevenLabs.
- `scripts/` : création, synchronisation, vérification et benchmark de l’agent.
- `tests/` : contrôles automatisés.

## Avertissement

Prototype de démonstration. Il ne fournit pas de données en temps réel, ne contacte pas les secours et ne doit pas être utilisé comme service d’urgence.
