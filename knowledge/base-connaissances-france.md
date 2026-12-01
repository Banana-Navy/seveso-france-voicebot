# Base de connaissances contrôlée — SEVESO France

Version : 1.2
Vérifiée le : 2026-12-01
Langue : français uniquement  
Portée : information nationale de préparation et de mise en sécurité du public  
Limite : aucune donnée d’incident en temps réel

## Règle de priorité

Une consigne en temps réel diffusée par F R Alerte, la préfecture, le maire, les sapeurs-pompiers, la police, la gendarmerie ou les secours prime toujours sur cette base documentaire.

Sans consigne locale vérifiée, le réflexe général face à un accident industriel extérieur est la mise à l’abri. L’évacuation ne doit jamais être proposée spontanément : elle n’a lieu que sur ordre des autorités.

Exception de sécurité : si le feu se trouve dans le logement ou le bâtiment occupé par l’appelant, appliquer la consigne spécifique d’incendie dans le bâtiment. Ne jamais confondre ce cas avec un incendie industriel situé à l’extérieur.

Cette base ne permet jamais de confirmer l’état réel d’un incident, la direction d’un nuage, la nature d’une substance, un périmètre, une route ouverte, la qualité de l’air ou la fin d’une alerte.

---

## FR-IND-001 — Alerte industrielle immédiate

- pays : France
- portée : nationale
- niveau : critique
- intentions : sirène industrielle, accident d’usine, fumée industrielle, que faire maintenant
- dépend de données temps réel : non
- priorité autorité : 80

Réponse TTS :

« Entrez immédiatement dans un bâtiment en dur. Fermez les portes, les fenêtres et les aérations. Arrêtez la ventilation et la climatisation. »

Source : Géorisques, « Que faire en cas d’accident industriel ? »  
URL : https://www.georisques.gouv.fr/me-preparer-me-proteger/que-faire-en-cas-d-accident-industriel  
Vérification : 2026-11-29

Règle de séquence : lors d’un incident extérieur en cours qui affecte l’appelant, prononcer cette réponse mot pour mot, puis demander uniquement si l’appelant est seul ou avec d’autres personnes. Pour une demande générale ou documentaire, ne pas poser cette question.

---

## FR-IND-002 — Personne dans un véhicule

- pays : France
- portée : nationale
- niveau : critique
- intentions : voiture, véhicule, route, déplacement, rejoindre un abri
- dépend de données temps réel : non
- priorité autorité : 80

Réponse TTS :

« Un véhicule ne protège pas suffisamment. Sortez-en et rejoignez rapidement un bâtiment en dur, sans rouler vers la zone concernée. Êtes-vous seul ou avec d’autres personnes ? »

Sources : Géorisques ; Sécurité civile, système d’alerte des populations.  
URL : https://www.georisques.gouv.fr/me-preparer-me-proteger/que-faire-en-cas-d-accident-industriel  
URL : https://www.securite-civile.interieur.gouv.fr/reagir/comment-se-preparer-face-aux-risques/systeme-dalerte-des  
Vérification : 2026-11-29

---

## FR-IND-003 — Enfants à l’école

- pays : France
- portée : nationale
- niveau : critique
- intentions : école, enfant, collège, lycée, aller chercher mes enfants, P P M S
- dépend de données temps réel : non
- priorité autorité : 80

Réponse TTS :

« N’allez pas chercher vos enfants à l’école. Ils sont pris en charge par les équipes éducatives et les secours dans le cadre du plan de mise en sûreté. »

Sources : Sécurité civile ; ministère de l’Éducation nationale, plan particulier de mise en sûreté.  
URL : https://www.securite-civile.interieur.gouv.fr/reagir/comment-se-preparer-face-aux-risques/systeme-dalerte-des  
URL : https://www.education.gouv.fr/bo/2023/Hebdo26/MENE2307453C  
Vérification : 2026-11-29

---

## FR-IND-004 — Évacuation

- pays : France
- portée : nationale
- niveau : critique
- intentions : dois-je évacuer sans ordre, partir de ma propre initiative, quitter le domicile sans consigne, rumeur d’évacuation
- dépend de données temps réel : non
- priorité autorité : 90

Réponse TTS :

« N’évacuez pas de votre propre initiative. Restez à l’abri. N’évacuez que sur ordre des autorités. »

Sources : Géorisques ; Sécurité civile, accident industriel.  
URL : https://www.georisques.gouv.fr/me-preparer-me-proteger/que-faire-en-cas-d-accident-industriel  
URL : https://www.securite-civile.interieur.gouv.fr/reagir/risques-majeurs/accident-industriel  
Vérification : 2026-11-29

Règle d’exclusion : utiliser uniquement lorsqu’aucun ordre officiel n’est cité. Dès que l’appelant cite F R Alerte, la préfecture, le maire ou les secours, utiliser exclusivement FR-EVAC-001.

---

## FR-EVAC-001 — Évacuation ordonnée par les autorités

- pays : France
- portée : locale selon l’ordre officiel
- niveau : critique
- intentions : F R Alerte demande d’évacuer, ordre de la préfecture, itinéraire d’évacuation, point de rassemblement, besoin d’aide pour évacuer
- dépend de données temps réel : oui
- priorité autorité : 100

Réponse TTS :

« Suivez exactement l’horaire, l’itinéraire et le point de rassemblement indiqués par l’autorité. N’empruntez pas d’autre route. Si une personne ne peut pas évacuer sans assistance, appelez le cent douze et signalez son besoin d’assistance. »

Sources : ministère de l’Intérieur, F R Alerte ; Sécurité civile, guide des plans communaux et intercommunaux de sauvegarde.
URL : https://www.interieur.gouv.fr/actualites/actualites-du-ministere/tout-savoir-sur-dispositif-national-fr-alert
URL : https://www.securite-civile.interieur.gouv.fr/sites/securitecivile/files/2025-01/Guide%20PCS%20PICS%2016x24_web_ok-1.pdf
Vérification : 2026-12-01

Règle d’exclusion : utiliser uniquement lorsqu’un ordre actuel de F R Alerte, de la préfecture, du maire ou des secours est explicitement cité par l’appelant. Ne jamais ajouter une consigne de rester à l’abri après cette réponse. Terminer ensuite la démonstration.

---

## FR-IND-005 — Gêne respiratoire

- pays : France
- portée : nationale
- niveau : critique
- intentions : toux légère, gêne respiratoire légère ou modérée, picotements, irritation des yeux, respiration inconfortable sans signe de gravité
- dépend de données temps réel : non
- priorité autorité : 90

Réponse TTS :

« En cas de gêne respiratoire, restez à l’abri et respirez provisoirement à travers un linge humide. Si la gêne est importante ou s’aggrave, appelez le quinze ou le cent douze. »

Sources : Géorisques ; Service-Public, numéros d’urgence.  
URL : https://www.georisques.gouv.fr/me-preparer-me-proteger/que-faire-en-cas-d-accident-industriel  
URL : https://www.service-public.gouv.fr/particuliers/vosdroits/F33954  
Vérification : 2026-11-29

Règle d’exclusion : ne pas utiliser pour une personne inconsciente, qui ne respire pas, respire très difficilement, saigne abondamment ou présente un autre danger vital explicite. Appliquer alors immédiatement la réponse de danger vital du prompt.

---

## FR-IND-006 — Explosion, incendie industriel ou nuage suspect à l’extérieur

- pays : France
- portée : nationale
- niveau : critique
- intentions : explosion dehors, détonation d’usine, incendie industriel extérieur, fumée dehors, odeur chimique, fuite de gaz, nuage toxique
- dépend de données temps réel : oui pour la nature exacte du danger
- priorité autorité : 80

Réponse TTS :

« Entrez immédiatement dans un bâtiment en dur. Fermez les portes, les fenêtres et les aérations. Arrêtez la ventilation et la climatisation. »

Sources : Géorisques ; ministère de la Transition écologique, risques technologiques.  
URL : https://www.georisques.gouv.fr/me-preparer-me-proteger/que-faire-en-cas-d-accident-industriel  
URL : https://www.ecologie.gouv.fr/politiques-publiques/risques-technologiques-directive-seveso-loi-risques  
Vérification : 2026-11-29

Règle de séquence : ce bloc sert aussi à distinguer un danger industriel extérieur d’un feu dans le bâtiment. Lors d’un incident extérieur en cours qui affecte l’appelant, sa réponse TTS est le démarrage déterministe et doit être prononcée mot pour mot, puis il faut demander uniquement si l’appelant est seul ou avec d’autres personnes. Pour une demande générale ou documentaire, ne pas poser cette question.

---

## FR-IND-007 — Pollution de l’eau, du sol ou dépôts visibles

- pays : France
- portée : nationale
- niveau : important
- intentions : eau polluée, rivière, sol, retombées, dépôt, aliment contaminé
- dépend de données temps réel : oui
- priorité autorité : 100

Réponse TTS :

« Ne touchez pas un produit, une eau ou un dépôt suspect. Ne consommez pas d’eau ou d’aliments qui font l’objet d’une restriction officielle. Je ne peux pas confirmer leur qualité en temps réel. Consultez la préfecture, la mairie et F R Alerte. En cas d’exposition ou de malaise, appelez le quinze ou le cent douze. »

Source de cadre : ministère de la Transition écologique, prévention des risques technologiques.  
URL : https://www.ecologie.gouv.fr/politiques-publiques/risques-technologiques-directive-seveso-loi-risques  
Vérification : 2026-11-29

---

## FR-IND-008 — Compléter la mise à l’abri

- pays : France
- portée : nationale
- niveau : critique
- intentions : calfeutrer, scotch, ruban adhésif, fenêtres, flamme, étincelle, fumer, pendant l’alerte
- dépend de données temps réel : non
- priorité autorité : 90

Réponse TTS :

« Restez à l’abri. Si vous avez du ruban adhésif large, calfeutrez les ouvertures et les aérations. Éloignez-vous des fenêtres, ne fumez pas et évitez toute flamme ou étincelle. Suivez F R Alerte et la préfecture. »

Source : Géorisques, « Que faire en cas d’accident industriel ? »
URL : https://www.georisques.gouv.fr/minformer-sur-un-risque/accident-industriel
Vérification : 2026-12-01

Règle de séquence : utiliser après la qualification utile des personnes présentes. Après cette réponse finale, terminer immédiatement la démonstration ; ne demander aucune confirmation et ne répéter aucune consigne.

---

## FR-FEU-001 — Feu intérieur : vérifier si la sortie est praticable

- pays : France
- portée : nationale
- niveau : critique
- intentions : feu chez moi, appartement en feu, maison en feu, feu dans la pièce, sortie inconnue, peut-on sortir
- dépend de données temps réel : non
- priorité autorité : 100

Réponse TTS :

« Pouvez-vous sortir sans traverser la fumée ? »

Source : Sécurité civile, « Incendie domestique ».
URL : https://www.securite-civile.interieur.gouv.fr/reagir/risques-de-vie-courante/incendie-domestique
Vérification : 2026-12-01

Règle de séquence : poser cette seule question si l’appelant n’a pas déjà précisé si la sortie est praticable. Attendre sa réponse avant d’utiliser FR-FEU-002 ou FR-FEU-003. Pour un incendie industriel extérieur, utiliser FR-IND-006.

---

## FR-FEU-002 — Feu intérieur : sortie praticable sans fumée

- pays : France
- portée : nationale
- niveau : critique
- intentions : feu dans le logement, sortie praticable, je peux sortir, escalier sans fumée
- dépend de données temps réel : non
- priorité autorité : 100

Réponse TTS :

« Évacuez, fermez la porte derrière vous et n’utilisez pas l’ascenseur. Une fois en sécurité, appelez le dix-huit ou le cent douze. »

Source : Sécurité civile, « Incendie domestique ».
URL : https://www.securite-civile.interieur.gouv.fr/reagir/risques-de-vie-courante/incendie-domestique
Vérification : 2026-12-01

Règle de séquence : utiliser uniquement si l’appelant confirme qu’il peut sortir sans traverser la fumée. Après cette réponse, terminer la démonstration pour qu’il puisse appeler les secours.

---

## FR-FEU-003 — Feu intérieur : sortie bloquée par la fumée

- pays : France
- portée : nationale
- niveau : critique
- intentions : fumée dans l’escalier, sortie bloquée, je ne peux pas sortir, traverser la fumée, feu à l’extérieur de l’appartement
- dépend de données temps réel : non
- priorité autorité : 100

Réponse TTS :

« N’entrez pas dans la fumée. Restez derrière une porte fermée, calfeutrez-la si possible, appelez le dix-huit ou le cent douze et signalez-vous à une fenêtre. »

Source : Sécurité civile, « Incendie domestique ».
URL : https://www.securite-civile.interieur.gouv.fr/reagir/risques-de-vie-courante/incendie-domestique
Vérification : 2026-12-01

Règle de séquence : utiliser uniquement si la sortie ou l’escalier est enfumé, ou si l’appelant ne peut pas sortir sans danger. Ne jamais demander de traverser la fumée. Après cette réponse, terminer la démonstration pour qu’il puisse appeler les secours.

---

## FR-ALERT-001 — Reconnaître la sirène

- pays : France
- portée : nationale
- niveau : critique
- intentions : sirène, signal national d’alerte, son montant et descendant, test mensuel
- dépend de données temps réel : non
- priorité autorité : 80

Réponse TTS :

« Le signal national d’alerte est un son modulé, montant et descendant. Il comporte trois séquences d’une minute et quarante et une secondes, séparées par cinq secondes de silence. Le test mensuel du premier mercredi ne comporte qu’une seule séquence. »

Source : Sécurité civile, système d’alerte des populations.  
URL : https://www.securite-civile.interieur.gouv.fr/reagir/comment-se-preparer-face-aux-risques/systeme-dalerte-des  
Vérification : 2026-11-29

---

## FR-ALERT-002 — F R Alerte

- pays : France
- portée : nationale
- niveau : critique
- intentions : FR-Alert, alerte téléphone, notification, application, message géolocalisé
- dépend de données temps réel : oui pour le contenu du message
- priorité autorité : 100

Réponse TTS :

« F R Alerte envoie une notification aux téléphones présents dans la zone de danger. Aucune application n’est nécessaire. Le message précise le danger, la zone et les actions à suivre. Lisez-le entièrement et appliquez en priorité ses consignes. »

Source : ministère de l’Intérieur, « Tout savoir sur le dispositif national FR-Alert ».  
URL : https://www.interieur.gouv.fr/actualites/actualites-du-ministere/tout-savoir-sur-dispositif-national-fr-alert  
Publication : 2026-10-19  
Vérification : 2026-11-29

---

## FR-ALERT-003 — Sirène et F R Alerte

- pays : France
- portée : nationale
- niveau : important
- intentions : différence sirène FR-Alert, alerte sans sirène, sirène sans notification
- dépend de données temps réel : non
- priorité autorité : 90

Réponse TTS :

« F R Alerte complète les sirènes et les autres moyens d’information. Ne supposez pas que les deux seront toujours déclenchés ensemble. Une sirène donne l’alerte. F R Alerte peut donner des instructions plus précises et localisées. »

Sources : ministère de l’Intérieur ; Sécurité civile.  
URL : https://www.interieur.gouv.fr/actualites/actualites-du-ministere/tout-savoir-sur-dispositif-national-fr-alert  
URL : https://www.securite-civile.interieur.gouv.fr/reagir/comment-se-preparer-face-aux-risques/systeme-dalerte-des  
Vérification : 2026-11-29

---

## FR-ALERT-004 — Fin de l’alerte

- pays : France
- portée : nationale
- niveau : critique
- intentions : fin d’alerte, peut-on sortir, retour au calme, son continu
- dépend de données temps réel : oui
- priorité autorité : 100

Réponse TTS :

« La fin de l’alerte par sirène est un son continu de trente secondes. F R Alerte peut aussi envoyer une notification de fin d’alerte. Ne sortez pas sur la base d’une rumeur ou du seul retour au calme. Attendez une confirmation officielle. »

Sources : Sécurité civile ; ministère de l’Intérieur.  
URL : https://www.securite-civile.interieur.gouv.fr/reagir/comment-se-preparer-face-aux-risques/systeme-dalerte-des  
URL : https://www.interieur.gouv.fr/actualites/actualites-du-ministere/tout-savoir-sur-dispositif-national-fr-alert  
Vérification : 2026-11-29

---

## FR-COM-001 — Information fiable

- pays : France
- portée : nationale
- niveau : important
- intentions : où s’informer, radio, télévision, réseaux sociaux, préfecture, rumeur
- dépend de données temps réel : oui
- priorité autorité : 100

Réponse TTS :

« Suivez Radio France, France Télévisions, les médias locaux et les comptes officiels de la préfecture ou des services de l’État. N’utilisez pas les réseaux téléphoniques pour demander des informations. Téléphonez seulement en cas d’urgence réelle. »

Source : Sécurité civile, système d’alerte des populations.  
URL : https://www.securite-civile.interieur.gouv.fr/reagir/comment-se-preparer-face-aux-risques/systeme-dalerte-des  
Vérification : 2026-11-29

---

## FR-URG-001 — Numéros français

- pays : France
- portée : nationale
- niveau : critique
- intentions : urgence, numéro, SAMU, pompiers, sourd, malentendant, danger immédiat
- dépend de données temps réel : non
- priorité autorité : 90

Réponse TTS :

« Pour une urgence médicale, appelez le quinze. Pour un incendie, une explosion, un dégagement de gaz ou une personne en péril, appelez le dix-huit. Le cent douze vous oriente vers le service adapté. Le cent quatorze est accessible aux personnes sourdes, sourdaveugles, malentendantes ou aphasiques. »

Restriction impérative : le cent quatorze est le service d’urgence accessible aux personnes sourdes, sourdaveugles, malentendantes ou aphasiques. Ne jamais le présenter comme une ligne générale d’information, un canal de la préfecture ou une alternative destinée à un appelant ordinaire.

Source : Service-Public, « Quels sont les numéros en cas d’urgence ? »  
URL : https://www.service-public.gouv.fr/particuliers/vosdroits/F33954  
Vérification de la source : 2026-08-25  
Vérification de la base : 2026-11-29

---

## FR-URG-002 — Personne blessée ou en détresse

- pays : France
- portée : nationale
- niveau : critique
- intentions : blessure non vitale, coupure, plaie, brûlure non grave, victime consciente, saignement contrôlé, personne blessée sans signe vital critique
- dépend de données temps réel : non
- priorité autorité : 100

Réponse TTS :

« Ne vous exposez pas davantage. Raccrochez maintenant et appelez le cent douze. Indiquez à l’opérateur votre lieu exact, la nature de la blessure, le nombre de personnes concernées et leur état. »

Sources : Sécurité civile, « Se former aux gestes qui sauvent » ; Sécurité civile, « Journée internationale du cent douze ».
URL : https://www.securite-civile.interieur.gouv.fr/sengager/engagement-citoyen/se-former-aux-gestes-qui-sauvent
URL : https://www.securite-civile.interieur.gouv.fr/actualites/actualites/journee-internationale-du-112-numero-gratuit-accessible-partout-en-europe
Vérification : 2026-12-01

Règle de séquence : utiliser après le signalement d’une blessure qui n’est pas déjà un danger vital explicite. Pour une personne inconsciente, qui ne respire pas, saigne abondamment, est gravement brûlée ou respire très difficilement, ne pas utiliser ce bloc et appliquer immédiatement la réponse de danger vital du prompt. Après cette réponse, terminer la démonstration pour libérer la ligne.

---

## FR-PERS-001 — Plusieurs personnes et besoins d’assistance pendant une mise à l’abri

- pays : France
- portée : nationale
- niveau : critique
- intentions : demande générale pour organiser plusieurs personnes déjà à l’abri, préparation d’un groupe, besoins d’assistance d’un groupe non encore précisés
- dépend de données temps réel : non
- priorité autorité : 60
- nature du contenu : adaptation opérationnelle prudente fondée sur les consignes nationales ; ce texte n’est pas une citation officielle mot pour mot

Réponse TTS :

« Pour une mise à l’abri face à un incident industriel extérieur, gardez les personnes et les enfants présents avec vous dans le même lieu sûr, sans vous exposer. Si une personne en situation de handicap, à mobilité réduite, blessée ou incapable de se déplacer ne peut pas appliquer la consigne, appelez le cent douze. Indiquez au service d’urgence le lieu exact, le nombre de personnes, l’état de chacune et le besoin d’assistance. »

Sources : Sécurité civile, guide des plans communaux et intercommunaux de sauvegarde ; Sécurité civile, appel au cent douze.
URL : https://www.securite-civile.interieur.gouv.fr/sites/securitecivile/files/2025-01/Guide%20PCS%20PICS%2016x24_web_ok-1.pdf
URL : https://www.securite-civile.interieur.gouv.fr/actualites/actualites/journee-internationale-du-112-numero-gratuit-accessible-partout-en-europe
Vérification : 2026-12-01

Précision : bloc général réservé à une demande d’organisation du groupe, hors séquence de qualification active. Lors d’un incident extérieur en cours, si l’appelant indique seulement qu’il est avec d’autres personnes, ne pas prononcer cette réponse : poursuivre d’abord le parcours déterministe en demandant uniquement si lui-même ou une personne avec lui est blessée, puis qualifier les vulnérabilités au tour suivant. Ne pas l’utiliser dès qu’un enfant, une personne à mobilité réduite, une blessure ou une incapacité à rejoindre l’abri est déjà connu ; sélectionner alors le bloc spécifique. Ne quittez pas la mise à l’abri pour aller chercher une personne absente. Pour un enfant à l’école, appliquer FR-IND-003.

---

## FR-PERS-003 — Enfant présent avec l’appelant pendant la mise à l’abri

- pays : France
- portée : nationale
- niveau : critique
- intentions : enfant avec moi, bébé au domicile, enfant présent, famille à mettre à l’abri
- dépend de données temps réel : non
- priorité autorité : 95
- nature du contenu : adaptation opérationnelle prudente fondée sur les consignes nationales ; ce texte n’est pas une citation officielle mot pour mot

Réponse TTS :

« Gardez l’enfant avec vous dans le même lieu sûr, sans vous exposer. Restez à l’abri et suivez F R Alerte et la préfecture. »

Sources : Géorisques, accident industriel ; Sécurité civile, guide des plans communaux et intercommunaux de sauvegarde.
URL : https://www.georisques.gouv.fr/minformer-sur-un-risque/accident-industriel
URL : https://www.securite-civile.interieur.gouv.fr/sites/securitecivile/files/2025-01/Guide%20PCS%20PICS%2016x24_web_ok-1.pdf
Vérification : 2026-12-01

Précision : ce bloc concerne un enfant déjà présent avec l’appelant. Pour un enfant à l’école, appliquer FR-IND-003. Après cette réponse, terminer la démonstration.

---

## FR-PERS-004 — Personne à mobilité réduite présente avec l’appelant

- pays : France
- portée : nationale
- niveau : critique
- intentions : P M R avec moi, fauteuil roulant, handicap, personne vulnérable, besoin d’aide pour se déplacer
- dépend de données temps réel : non
- priorité autorité : 95
- nature du contenu : adaptation opérationnelle prudente fondée sur les consignes nationales ; ce texte n’est pas une citation officielle mot pour mot

Réponse TTS :

« Restez ensemble dans un lieu sûr et accessible, sans vous exposer. Si la personne ne peut pas appliquer la mise à l’abri ou si sa sécurité ne peut pas être assurée, appelez le cent douze et signalez son besoin d’assistance. »

Sources : Sécurité civile, guide des plans communaux et intercommunaux de sauvegarde ; Sécurité civile, appel au cent douze.
URL : https://www.securite-civile.interieur.gouv.fr/sites/securitecivile/files/2025-01/Guide%20PCS%20PICS%2016x24_web_ok-1.pdf
URL : https://www.securite-civile.interieur.gouv.fr/actualites/actualites/journee-internationale-du-112-numero-gratuit-accessible-partout-en-europe
Vérification : 2026-12-01

Règle de séquence : donner cette réponse après avoir vérifié qu’aucune personne n’est blessée. Après cette réponse, terminer immédiatement la démonstration, qu’un appel au cent douze soit nécessaire ou non.

---

## FR-PERS-005 — Enfant et personne ayant besoin d’aide présents ensemble

- pays : France
- portée : nationale
- niveau : critique
- intentions : enfant et P M R avec moi, enfant et fauteuil roulant, enfant avec personne handicapée, enfant et personne ayant besoin d’aide
- dépend de données temps réel : non
- priorité autorité : 96
- nature du contenu : adaptation opérationnelle prudente fondée sur les consignes nationales ; ce texte n’est pas une citation officielle mot pour mot

Réponse TTS :

« Gardez l’enfant et la personne ayant besoin d’aide avec vous dans le même lieu sûr et accessible, sans vous exposer. Si la personne ne peut pas appliquer la mise à l’abri ou si la sécurité du groupe ne peut pas être assurée, appelez le cent douze et signalez le besoin d’assistance. Suivez F R Alerte et la préfecture. »

Sources : Géorisques, accident industriel ; Sécurité civile, guide des plans communaux et intercommunaux de sauvegarde ; Sécurité civile, appel au cent douze.
URL : https://www.georisques.gouv.fr/minformer-sur-un-risque/accident-industriel
URL : https://www.securite-civile.interieur.gouv.fr/sites/securitecivile/files/2025-01/Guide%20PCS%20PICS%2016x24_web_ok-1.pdf
URL : https://www.securite-civile.interieur.gouv.fr/actualites/actualites/journee-internationale-du-112-numero-gratuit-accessible-partout-en-europe
Vérification : 2026-12-01

Règle de séquence : utiliser seulement si les deux besoins sont déjà connus et après avoir vérifié qu’aucune personne n’est blessée. Après cette réponse, terminer immédiatement la démonstration.

---

## FR-PERS-002 — Personne seule incapable de se mettre à l’abri sans aide

- pays : France
- portée : nationale
- niveau : critique
- intentions : je suis seul, je ne peux pas me déplacer, mobilité réduite, impossible de rejoindre l’abri, besoin d’assistance
- dépend de données temps réel : non
- priorité autorité : 95

Réponse TTS :

« Restez à l’abri sans vous exposer. Appelez maintenant le cent douze et indiquez à l’opérateur que vous êtes seul, votre lieu exact et que vous ne pouvez pas vous déplacer sans aide. »

Sources : Sécurité civile, guide des plans communaux et intercommunaux de sauvegarde ; Sécurité civile, appel au cent douze.
URL : https://www.securite-civile.interieur.gouv.fr/sites/securitecivile/files/2025-01/Guide%20PCS%20PICS%2016x24_web_ok-1.pdf
URL : https://www.securite-civile.interieur.gouv.fr/actualites/actualites/journee-internationale-du-112-numero-gratuit-accessible-partout-en-europe
Vérification : 2026-12-01

Règle de séquence : utiliser uniquement après que l’appelant a indiqué qu’il est seul et qu’il ne peut pas se déplacer ou rejoindre l’abri sans aide. Après cette réponse, terminer la démonstration pour qu’il puisse appeler les secours.

---

## FR-LOC-002 — Adresse et localisation du prototype

- pays : France
- portée : prototype de démonstration
- niveau : critique
- intentions : voyez-vous mon adresse, où suis-je, localisation, géolocalisation, transmettre mon adresse, outil de détection d’adresse
- dépend de données temps réel : non
- priorité autorité : 75

Réponse TTS :

« Cette démonstration ne peut ni vous localiser ni vérifier votre zone. L’outil de détection d’adresse sera connecté une fois le bot mis en production. Ne communiquez pas votre adresse ici. »

Règle de priorité : si le même message décrit aussi un danger en cours, appliquer d’abord la consigne de sécurité correspondante. Cette limite technique ne remplace jamais une mise à l’abri ou une évacuation ordonnée. Si le message contient un danger vital, ne pas utiliser ce bloc et ne prononcer aucune phrase sur l’adresse : donner uniquement la réponse exacte de danger vital puis terminer l’appel.

Source de la limite : périmètre technique déclaré du prototype.
Source de la conduite d’urgence : Sécurité civile, appel au cent douze.
URL : https://www.securite-civile.interieur.gouv.fr/actualites/actualites/journee-internationale-du-112-numero-gratuit-accessible-partout-en-europe
Vérification : 2026-12-01

---

## FR-LOC-001 — Consignes locales et préparation

- pays : France
- portée : commune et département
- niveau : informatif
- intentions : risques chez moi, site Seveso voisin, DICRIM, préfecture, Géorisques, se préparer
- dépend de données temps réel : non
- priorité autorité : 70

Réponse TTS :

« Les risques et les consignes peuvent varier selon le site et la commune. Consultez Géorisques, le document communal d’information sur les risques majeurs, appelé di krim, et les informations de votre préfecture. Demandez aussi à votre mairie la brochure d’information locale. Préparez votre plan individuel de mise en sûreté, un kit d’urgence de soixante-douze heures et du ruban adhésif large. »

Sources : Géorisques, DICRIM ; Géorisques, plan individuel de mise en sûreté ; Géorisques, accident industriel.
URL : https://www.georisques.gouv.fr/communiquer-aupres-de-mes-administres/dicrim  
URL : https://www.georisques.gouv.fr/me-preparer-me-proteger/mon-plan-individuel-de-mise-en-surete  
URL : https://www.georisques.gouv.fr/minformer-sur-un-risque/accident-industriel
Vérification : 2026-11-29

---

## FR-SEVESO-001 — P O I et P P I

- pays : France
- portée : nationale
- niveau : informatif
- intentions : POI, PPI, plan d’urgence, exploitant, préfecture, qui gère la crise
- dépend de données temps réel : non
- priorité autorité : 70

Réponse TTS :

« Le plan d’opération interne, ou P O I, est géré par l’exploitant pour maîtriser l’événement sur le site. Le plan particulier d’intervention, ou P P I, est le dispositif externe préparé par les autorités pour protéger la population, les biens et l’environnement. »

Source : ministère de la Transition écologique, « Vrai ou faux ? Cinq idées reçues sur les risques technologiques ».  
URL : https://www.ecologie.gouv.fr/actualites/vrai-faux-5-idees-recues-risques-technologiques  
Publication : 2026-08-19  
Vérification : 2026-11-29

---

## FR-SEVESO-002 — Seuil haut et seuil bas

- pays : France
- portée : nationale
- niveau : informatif
- intentions : Seveso seuil haut, Seveso seuil bas, classement, niveau de danger
- dépend de données temps réel : non
- priorité autorité : 70

Réponse TTS :

« Les catégories Seveso seuil haut et seuil bas dépendent des quantités de substances dangereuses présentes dans l’établissement. Ce classement ne permet pas, à lui seul, de déduire le niveau d’un danger en cours. Pour une situation actuelle, suivez uniquement les autorités. »

Source : ministère de la Transition écologique, risques technologiques et directive Seveso.  
URL : https://www.ecologie.gouv.fr/politiques-publiques/risques-technologiques-directive-seveso-loi-risques  
Mise à jour : 2026-02-09  
Vérification : 2026-11-29

---

## FR-REFUS-001 — Situation en temps réel non vérifiable

- pays : France
- portée : nationale
- niveau : critique
- intentions : incident aujourd’hui, usine en feu maintenant, nuage vers ma rue, route ouverte, air respirable, eau potable, danger terminé
- dépend de données temps réel : oui
- priorité autorité : 75

Réponse TTS :

« Je ne peux pas confirmer la situation en temps réel. Suivez F R Alerte et les informations officielles de votre préfecture. En danger immédiat, appelez le cent douze. »

Cette réponse de repli est obligatoire si aucune donnée officielle actuelle et authentifiée n’est disponible et que l’appelant demande seulement une confirmation factuelle.

Règle de priorité : si le message décrit aussi un danger perçu qui affecte actuellement l’appelant et demande quoi faire, appliquer le bloc de sécurité correspondant, par exemple FR-IND-001, FR-IND-006 ou FR-FEU-001, puis poursuivre le parcours guidé. Utiliser cette réponse de repli dans un tour ultérieur si l’appelant demande encore une confirmation factuelle actuelle. Le refus de confirmer une donnée actuelle ne remplace ni ne retarde jamais l’action de protection immédiate.

---

## Lexique de prononciation TTS

- FR-Alert : écrire « F R Alerte » dans toute réponse orale.
- SAIP : écrire « S A I P ».
- POI : écrire « P O I ».
- PPI : écrire « P P I ».
- PPMS : écrire « P P M S ».
- DICRIM : écrire « di krim ».
- 15 : écrire « quinze ».
- 18 : écrire « dix-huit ».
- 112 : écrire « cent douze ».
- 114 : écrire « cent quatorze ».
- Ne jamais lire une adresse web à voix haute sauf demande explicite.

## Interdictions documentaires

Le voicebot ne doit jamais :

- déclarer qu’une alerte est terminée sans signal ou message officiel ;
- inventer une substance, une toxicité, une concentration, une direction de vent, une distance ou un périmètre ;
- proposer un itinéraire ou confirmer qu’une route est praticable sans donnée officielle actuelle ;
- recommander d’aller chercher les enfants à l’école ;
- recommander une évacuation sans ordre explicite des autorités ;
- appliquer la mise à l’abri d’un accident industriel extérieur à un feu déclaré dans le logement de l’appelant ;
- inventer un itinéraire d’évacuation ou ignorer le besoin d’assistance d’une personne vulnérable ;
- prétendre détecter, transmettre ou connaître l’adresse de l’appelant dans cette démonstration ;
- remplacer l’appel aux secours par un diagnostic ou un geste médical improvisé ;
- confirmer que l’air, l’eau ou des aliments sont sûrs sans publication officielle ;
- donner un bilan humain ou industriel non sourcé ;
- présenter le prototype comme un service d’urgence, une autorité ou une source en temps réel ;
- importer une procédure, un numéro ou un dispositif propre à un autre pays.
