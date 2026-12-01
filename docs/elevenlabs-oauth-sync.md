# Synchronisation OAuth ElevenLabs

Le synchroniseur OAuth utilise exclusivement `@elevenlabs/cli@1.14.2`. Il retire les éventuelles clés API ElevenLabs de l’environnement du processus enfant, n’utilise aucune interpolation shell et masque les secrets dans les erreurs.

## 1. Plan local, sans réseau ni écriture

```bash
npm run agent:sync:oauth
```

Ce mode est le mode par défaut. Il lit seulement les fichiers du projet, construit la configuration attendue et affiche ses empreintes SHA-256. Il ne consulte pas ElevenLabs et ne crée aucun fichier.

## 2. Préparation OAuth, sans écriture distante

```bash
npm run agent:sync:oauth:prepare
```

Si nécessaire, le CLI ouvre la connexion OAuth. Le script télécharge ensuite l’agent actif, les métadonnées et le contenu exact de la base de connaissances. Une sauvegarde complète est créée sous `remote-validation/elevenlabs-backups/`, avec des dossiers en mode `0700` et des fichiers en mode `0600`.

La configuration attendue est générée par `buildAgentPayload`. Le script enregistre un diff déterministe sans valeurs sensibles, puis exécute les dry-runs du CLI pour la base et l’agent. Aucune écriture distante n’est faite dans ce mode.

Vérifier au minimum dans le dossier indiqué par `backup_directory` :

- `remote-agent-full-before.json` et `remote-agent-config-before.json` ;
- `knowledge-metadata-before.json` et `knowledge-content-before.txt` ;
- `expected-agent.json`, `agent-diff-summary.json` et `dry-run-summary.json`.

## 3. Application explicite et vérification

```bash
npm run agent:sync:oauth -- \
  --apply \
  --confirm-sync=SEVESO-FRANCE \
  --version-description="SEVESO France — validation vocale"
```

`--apply` est refusé sans la confirmation exacte. L’application met d’abord à jour la base de connaissances, puis pousse l’agent avec une description de version. Le script relit ensuite l’agent et la base : `verifyAgentSnapshot` doit réussir, et le texte distant ainsi que son empreinte SHA-256 doivent être strictement identiques aux fichiers locaux.

Le résultat n’est déclaré `applied_and_verified` qu’après ces contrôles. Les états avant et après restent sauvegardés pour audit et restauration manuelle. L’opération n’est pas transactionnelle côté ElevenLabs : si l’étape agent échoue après la base, utiliser la sauvegarde `before` et relancer seulement après diagnostic.

## Tests locaux

```bash
node --test tests/elevenlabs-oauth-sync.test.mjs
```

Ces tests utilisent un faux CLI en mémoire : ils ne contactent pas ElevenLabs et ne modifient aucun agent.
