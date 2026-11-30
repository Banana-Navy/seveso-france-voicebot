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
