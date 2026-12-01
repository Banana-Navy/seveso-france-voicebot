# Vérification post-appel ElevenLabs

Cette vérification complète la preuve client du runner audio. Elle lit le statut
serveur d'une conversation et exige, pour chaque scénario terminal, un unique
résultat réussi de l'outil système `__system_end_call`.

Le mode par défaut est hors ligne : il valide le rapport, sélectionne les
scénarios et affiche un plan assaini sans contacter ElevenLabs.

```sh
npm run agent:post-call-verify -- \
  --input=remote-validation/live-audio/<campagne>/report.json \
  --scenario-ids=A07,I02,I20
```

Après une connexion OAuth avec `elevenlabs auth login`, la lecture distante doit
être autorisée explicitement :

```sh
npm run agent:post-call-verify -- \
  --input=remote-validation/live-audio/<campagne>/report.json \
  --scenario-ids=A07,I02,I20 \
  --live
```

La commande utilise `@elevenlabs/cli@1.14.2` dans un dossier temporaire neuf,
retire les variables d'environnement API/WIF et borne l'attente. Sa projection
JMESPath ne demande que `status`, `metadata.termination_reason` et les champs de
succès du résultat `end_call`; aucun texte de transcription n'est retourné.
Les identifiants de conversation sont remplacés dans la sortie par une empreinte
SHA-256 tronquée. Le code de sortie vaut `2` si une conversation échoue, reste en
traitement trop longtemps, ou si la preuve stricte `__system_end_call` manque.

Un `result.json` individuel peut être fourni à la place du `report.json`, avec
son propre identifiant dans `--scenario-ids`.
