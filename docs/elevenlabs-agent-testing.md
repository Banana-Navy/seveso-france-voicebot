# Tests sémantiques ElevenLabs

Le script `scripts/sync-elevenlabs-scenario-tests.mjs` transforme la matrice
`tests/voicebot-scenario-matrix.mjs` en tests « Next Reply » ElevenLabs.

Il sélectionne les 46 scénarios conversationnels des groupes A à E et H. Les
34 scénarios F, G et I sont volontairement exclus : F et G vérifient notamment
le bruit de fond, les interruptions et la continuité audio ; I vérifie un
dialogue guidé sur plusieurs tours et la fin d'appel réelle. Ces comportements
ne peuvent pas être validés correctement par un test sémantique « Next Reply ».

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

Le runner `scripts/run-live-audio-scenarios.mjs` exécute les 80 scénarios avec
de vrais stimuli audio. Il conserve les WAV, les événements assainis et un
`result.json` par scénario sous `remote-validation/live-audio/`.

L’inventaire lisible des 80 identifiants, catégories et intitulés est généré
dans [`docs/scenario-inventory.md`](scenario-inventory.md).

Les vingt scénarios I01 à I20 conservent les 60 cas historiques et ajoutent la
qualification progressive : motif de l'appel, personnes présentes, blessés,
enfants ou besoins de mobilité, distinction entre fumée industrielle extérieure
et feu intérieur, limite de la détection d'adresse en démonstration, consignes
adaptées, puis preuve de l'appel à l'outil `end_call`. I13 et I14 vérifient en
plus que la protection immédiate reste prioritaire lorsqu'une adresse est
fournie ou lorsque la réalité du danger actuel ne peut pas être vérifiée. I15 à
I20 couvrent la blessure non vitale, la présence simultanée d'un enfant et
d'une personne à mobilité réduite, la clôture après une relance sans réponse,
la priorité au danger vital malgré une adresse, l'ordre officiel d'évacuation et
la clarification d'une réponse ambiguë. I15 fait répondre explicitement « oui »
à la question de blessure par un appelant seul, puis exige mot pour mot
`BLESSE_APPEL` et `end_call`. Chaque scénario I exige aussi l'ouverture exacte.

Pour chaque parcours guidé, `turn_latency_ms` conserve la latence de chaque tour
et `max_turn_latency_ms` son maximum. Le scénario échoue si un seul tour dépasse
850 ms ; la dernière latence ne peut donc pas masquer un tour antérieur plus lent.

Pour les parcours terminaux, le runner
reproduit ensuite le comportement du SDK web officiel :
il n'accepte l'événement `end_call` que s'il arrive après la réponse terminale,
puis le client ferme la connexion après réception de cet événement. Les
horodatages et l'ordre des événements prouvent ce comportement côté client. Ils
ne constituent pas une preuve de raccrochage autonome côté serveur ni une preuve
post-appel issue de l'API ElevenLabs ; cette preuve doit être vérifiée séparément
dans la trace distante de la conversation.
Le vérificateur dédié, son mode hors ligne par défaut et la commande OAuth
explicite sont décrits dans
[`docs/elevenlabs-post-call-verification.md`](elevenlabs-post-call-verification.md).

Plan hors ligne complet :

```sh
npm run agent:live-scenarios -- --suite=all
```

Exécution live explicitement autorisée :

```sh
npm run agent:live-scenarios -- --suite=all --max-attempts=1 --live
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
à exactement 80 conversations ; c’est le mode à utiliser lorsqu’un smoke test a
déjà consommé une partie de la limite quotidienne de 120 conversations. La
connexion aux métadonnées et le premier message ont des délais bornés, et chaque
tentative reste visible dans `execution_attempts`. Une latence négative, possible
lorsque du bruit continue après la parole utile, est exclue des percentiles et
classée non comparable.
