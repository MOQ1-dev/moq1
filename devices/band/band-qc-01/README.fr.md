<!-- translation-of: devices/band/band-qc-01/README.md @ 76472d36a7221c1faa6d7142ea8a5e900894b69d -->
# band-qc-01

[EN](README.md) · [PT](README.pt-BR.md) · [ES](README.es.md) · FR

traduit de l'anglais ; en cas de différence, l'anglais fait foi.

un bracelet d'activité sans écran, à porter au poignet. il mesure, votre application affiche.
catégorie `band`, famille de protocole `qc-wireless`, fabricant `maker-a`. estimations, pas médical : [toutes les mesures](../../../docs/measures.md).

![band-qc-01, noir, bracelet en silicone](images/band-front-black-silicone.webp)
![band-qc-01, or rose, bracelet en silicone](images/band-front-rosegold-silicone.webp)
![band-qc-01, noir, bracelet en nylon](images/band-angle-black-nylon.webp)

![dessous : les LED vertes de fréquence cardiaque et les contacts de charge](images/band-underside-sensors-silicone.webp)
![dessous avec le bracelet en nylon](images/band-underside-sensors-nylon.webp)
![band-qc-01, or rose, bracelet en nylon](images/band-angle-rosegold-nylon.webp)

photos produit fournies par le fabricant pour un usage commercial (voir [docs/assets.md](../../../docs/assets.md)).
le dessous montre les LED vertes du capteur optique, qui s'allument pendant la mesure.

## ce qu'il y a dedans

| composant | à quoi il sert | confiance |
|---|---|---|
| nordic nRF54L15 | puce radio bluetooth LE | `vendor-doc` |
| goodix GH3026 | capteur optique de rythme cardiaque et de SpO2 | `vendor-doc` |
| ST LSM6DSO | capteur de mouvement 6 axes (accéléromètre et gyroscope) | `vendor-doc` |

chaque composant est une affirmation tirée des documents du fabricant lui-même. aucun n'est
`verified` sur une unité réelle. détails dans [hardware.md](hardware.md).

## ce que vous pouvez construire

- un affichage du rythme cardiaque en direct pour un cours de sport ou un coach.
- un résumé du sommeil : la dernière nuit, la semaine, la tendance.
- un compteur de pas et d'activité à votre marque.
- un bouton « retrouver mon bracelet » qui fait vibrer le bracelet.

partez de l'application white-label ([apps/whitelabel-web/](../../../apps/whitelabel-web/)) ou du
SDK généré ([sdk/README.md](../../../sdk/README.md)).

## toutes les mesures, et ce que vous pouvez activer ou désactiver

rythme cardiaque, HRV, SpO2, stress, pas, sommeil, batterie, localisation de l’appareil et mise à
l’heure, plus toutes les autres mesures que le fabricant documente (tension artérielle, glycémie,
lipides, ECG, menstruation), chacune marquée vérifiée ou non vérifiée et « estimation, pas
médical » là où cela s’applique. les mesures médicales sont désactivées par défaut dans les
applications. le tableau complet, ce qu’une application peut activer ou désactiver et l’avertissement :
[docs/measures.md](../../../docs/measures.md).

## état du twin et de la vérification

| quoi | état |
|---|---|
| twin | parle toute la spécification : 25 commandes envoyées par l'application et 1 rapport envoyé par le bracelet (26 au total). lancez-le : `uvx --from . moq1 twin band-qc-01`. |
| bracelet réel | seules quelques commandes sont vérifiées sur un vrai bracelet (2026-12-11 : batterie, versions firmware et matériel, historique des pas ; les demandes d'historique de fréquence cardiaque, HRV, sommeil et SpO2 ont reçu une réponse décodée, mais leurs champs n'ont pas été vérifiés un par un) ; pas la fréquence cardiaque en direct, set_time ni la plupart des champs. voir [verification/](verification/). |
| température | inconnue : aucune source ne documente ses octets. voir les lacunes dans [protocol.md](protocol.md). |

construisez d'abord sur le twin. quand la documentation du protocole marque un champ `unknown`, ne
vous appuyez pas dessus.

## en obtenir un

[réserver / me prévenir](https://moq1.dev/reserve). les réservations ouvrent bientôt ; ce dépôt ne
prend aucun paiement. les acheteurs doivent avoir 18 ans ou plus, ou commander par l'intermédiaire
d'un parent ou d'un tuteur légal. les quantités et les étapes sont dans
[docs/fr/ordering.md](../../../docs/fr/ordering.md).

## contenu de ce dossier

- `device.yaml` : la spécification du protocole de cet appareil. il fait `extends: qc-wireless` et
  n'ajoute ou ne remplace que ce qui diffère de la plateforme.
- `hardware.md` : capteurs, batterie, radio, certifications ; les inconnues sont marquées comme
  telles.
- `protocol.md`, `protocol.txt`, `commands/*.md` : générés à partir de la spécification fusionnée
  par `tools/gen_docs.py`. ne les modifiez jamais à la main.
- `SOURCES.md` : toutes les sources utilisées, avec liens, et là où elles divergent.
- `recordings/` : sessions de capteurs au format JSONL.
- `images/` : photos du produit (webp, taille web).
- `README.pt-BR.md`, `README.es.md`, `README.fr.md` : traductions de cette page.
