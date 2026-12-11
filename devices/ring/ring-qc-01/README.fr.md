<!-- translation-of: devices/ring/ring-qc-01/README.md @ 76472d36a7221c1faa6d7142ea8a5e900894b69d -->
# ring-qc-01

[EN](README.md) · [PT](README.pt-BR.md) · [ES](README.es.md) · FR

traduit de l'anglais ; en cas de différence, l'anglais fait foi.

un anneau connecté, à porter au doigt. il mesure, votre application affiche. catégorie `ring`,
famille de protocole `qc-wireless`, fabricant `maker-a`. estimations, pas médical : [toutes les mesures](../../../docs/measures.md).

![photo bientôt](photo-placeholder.svg)

les photos arrivent. la boîte grise est un emplacement réservé.

## ce qu'il y a dedans

| composant | à quoi il sert | confiance |
|---|---|---|
| puce radio | bluetooth LE | `unknown` (composant inconnu) |
| capteur optique | rythme cardiaque et SpO2 | `unknown` (composant inconnu) |
| capteur de mouvement | commande par toucher et geste | `unknown` (composant inconnu) |
| capteur de température | température de la peau | `unknown` (composant inconnu) |

aucune source en notre possession ne nomme les puces de l'anneau, donc aucun composant n'est
listé. les tailles de l'anneau ne sont pas connues non plus. détails dans
[hardware.md](hardware.md).

## un deuxième appareil en quelques heures

cet anneau partage la famille de protocole bluetooth du bracelet, donc sa spécification n'ajoute
que ce qui change : la commande par toucher et geste, une requête de fonctionnalités et la
température de la peau. tout le reste (mise à l'heure, batterie, rythme cardiaque, pas,
localisation de l'appareil, historiques) vient de `qc-wireless`. ouvrez [device.yaml](device.yaml)
pour voir à quel point c'est court.

## ce que vous pouvez construire

- un affichage en direct du rythme cardiaque et de la température de la peau pour un coach ou un
  programme de bien-être.
- un résumé du sommeil : la dernière nuit, la semaine, la tendance.
- un compteur de pas et d'activité à votre marque.
- un écran de réglages toucher et geste (ce que fait un toucher ou un geste, avec quelle force).
- un bouton « retrouver mon anneau ».

partez de l'application white-label ([apps/whitelabel-web/](../../../apps/whitelabel-web/)) ou du
SDK généré ([sdk/README.md](../../../sdk/README.md)).

## toutes les mesures, et ce que vous pouvez activer ou désactiver

rythme cardiaque, HRV, SpO2, stress, pas, sommeil, température de la peau, batterie, localisation
de l’appareil et mise à l’heure, plus la commande par toucher et toutes les autres mesures que le
fabricant documente (tension artérielle, glycémie, lipides, ECG, menstruation), chacune marquée
vérifiée ou non vérifiée et « estimation, pas médical » là où cela s’applique. les mesures
médicales sont désactivées par défaut dans les applications. le tableau complet, ce qu’une
application peut activer ou désactiver et l’avertissement : [docs/measures.md](../../../docs/measures.md).

## état du twin et de la vérification

| quoi | état |
|---|---|
| twin | parle toute la spécification : 28 commandes envoyées par l'application et 1 rapport envoyé par l'anneau (29 au total). lancez-le : `uvx --from . moq1 twin ring-qc-01`. |
| anneau réel | seules quelques commandes sont vérifiées sur un vrai anneau (2026-12-11 : versions firmware et matériel, la demande d'historique des pas ; les demandes d'historique de fréquence cardiaque, HRV, sommeil, SpO2 et température, de commande tactile et de fonctions de l'appareil ont reçu une réponse décodée, mais leurs champs n'ont pas été vérifiés un par un) ; pas la fréquence cardiaque en direct, la batterie, set_time ni la plupart des champs. voir [verification/](verification/). |
| température de la peau | l'échelle de la valeur brute est inconnue : les sources divergent. voir les lacunes dans [protocol.md](protocol.md). |
| commande par toucher | les formats viennent du guide et de la bibliothèque du fabricant ; les réponses du twin à une écriture sont une supposition. |
| historique sommeil, SpO2 et HRV | hérités de la plateforme. le guide de l'anneau ne les mentionne pas : un vrai anneau pourrait ne pas répondre. |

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
- `hardware.md` : capteurs, batterie, radio ; les inconnues sont marquées comme telles.
- `protocol.md`, `protocol.txt`, `commands/*.md` : générés à partir de la spécification fusionnée
  par `tools/gen_docs.py`. ne les modifiez jamais à la main.
- `SOURCES.md` : toutes les sources utilisées, avec liens, et là où elles divergent.
- `recordings/` : une session de capteurs synthétique au format JSONL.
- `photo-placeholder.svg` : un emplacement réservé simple en attendant de vraies photos.
- `README.pt-BR.md`, `README.es.md`, `README.fr.md` : traductions de cette page.
