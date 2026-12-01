# Tests sémantiques ElevenLabs

Le script `scripts/sync-elevenlabs-scenario-tests.mjs` transforme la matrice
`tests/voicebot-scenario-matrix.mjs` en tests « Next Reply » ElevenLabs.

Il sélectionne les 46 scénarios conversationnels des groupes A à E et H. Les
14 scénarios F et G sont volontairement exclus : ils vérifient le bruit de fond,
les interruptions et la continuité audio, ce que les tests sémantiques ne peuvent
pas valider.

## Sécurité

- Sans option, le script produit seulement un plan JSON local. Aucun appel
  réseau n'est effectué et aucune clé n'est requise.
- Toute création ou mise à jour distante exige à la fois `--apply` et
  `--confirm-tests=SEVESO-FRANCE`.
- La clé reste dans `ELEVENLABS_API_KEY`; elle n'est ni imprimée ni écrite dans
  un fichier.
- Les tests existants sont réutilisés par leur nom stable `SEVESO-FR-<ID>` et
  mis à jour, au lieu d'être recréés. Les doublons éventuels sont signalés mais
  jamais supprimés automatiquement.
- Un lancement distant est optionnel et exige `--run`. Le polling est lui aussi
  optionnel via `--poll`.

## Commandes

Plan local :

```sh
node scripts/sync-elevenlabs-scenario-tests.mjs
```

Synchronisation distante :

```sh
ELEVENLABS_API_KEY=... node scripts/sync-elevenlabs-scenario-tests.mjs \
  --apply --confirm-tests=SEVESO-FRANCE
```

Synchronisation, lancement et attente des résultats :

```sh
ELEVENLABS_API_KEY=... node scripts/sync-elevenlabs-scenario-tests.mjs \
  --apply --confirm-tests=SEVESO-FRANCE --run --poll --repeat-count=1
```

`--repeat-count` accepte de 1 à 50 répétitions. Utiliser plusieurs répétitions
consomme davantage de crédits mais permet de détecter les réponses instables.

## API officielle utilisée

- [Lister les tests](https://elevenlabs.io/docs/api-reference/tests/list)
- [Créer un test](https://elevenlabs.io/docs/api-reference/tests/create)
- [Mettre à jour un test](https://elevenlabs.io/docs/api-reference/tests/update)
- [Lancer les tests](https://elevenlabs.io/docs/api-reference/tests/run-tests)
- [Lire une invocation](https://elevenlabs.io/docs/api-reference/tests/test-invocations/get)

## Validation audio live

Le runner `scripts/run-live-audio-scenarios.mjs` exécute les 60 scénarios avec
de vrais stimuli audio. Il conserve les WAV, les événements assainis et un
`result.json` par scénario sous `remote-validation/live-audio/`.

L’inventaire lisible des 60 identifiants, catégories et intitulés est généré
dans [`docs/scenario-inventory.md`](scenario-inventory.md).

Plan hors ligne complet :

```sh
npm run agent:live-scenarios -- --suite=all
```

Exécution live explicitement autorisée :

```sh
npm run agent:live-scenarios -- --suite=all --live
```

Chaque fichier audio agent reçoit deux niveaux de contrôle séparés :

- métriques objectives : répétitions textuelles verbatim consécutives, énergie
  PCM, silence initial/final, silences internes, écrêtage, débit estimé et
  signal conservateur de coupure en fin de fichier ;
- revue perceptive : intonation, naturel et bégaiement acoustique non visible
  dans la transcription.

Les mesures d’énergie et de débit sont qualifiées de proxys. Elles peuvent
déclencher un échec objectif ou une `review_required`, mais ne prouvent jamais
à elles seules la qualité de l’intonation. Les scénarios G01 et G08 restent donc
`review_required` jusqu’à l’écoute de leurs WAV, même si les métriques
automatiques sont propres.

Une ouverture qui échoue pour une raison transitoire est rejouée une seule fois
par défaut. `--max-attempts=1` désactive cette reprise pour une campagne bornée
à exactement 60 conversations ; c’est le mode à utiliser lorsqu’un smoke test a
déjà consommé une partie de la limite quotidienne de 120 conversations. La
connexion aux métadonnées et le premier message ont des délais bornés, et chaque
tentative reste visible dans `execution_attempts`. Une latence négative, possible
lorsque du bruit continue après la parole utile, est exclue des percentiles et
classée non comparable.
