<!-- translation-of: README.md @ 249ffd2b89ed9d63a9a9acae293a6ce9c2aee6b8 -->
<picture><source media="(prefers-color-scheme: dark)" srcset="brand/moq1-mark-white.svg"><img src="brand/moq1-mark-black.svg" alt="MOQ1" width="72" height="72"></picture>

# MOQ: 1.

[EN](README.md) · [PT](README.pt-BR.md) · [ES](README.es.md) · FR

traduit de l'anglais ; en cas de différence, l'anglais prévaut.

vous voulez créer votre propre bracelet connecté. l'usine exige 1 000 unités et un NDA, et le SDK ios est un binaire fermé.

ici : le protocole bluetooth complet en docs prêts pour les agents, un jumeau numérique (twin) sur lequel votre agent peut construire dès ce soir, et une unité réelle quand tout fonctionne. besoin de 10 000 ? même usine, même code.

**première visite ? commencez par le [manuel](https://github.com/MOQ1-dev/manual).** il explique tout le chemin, de la première idée à une unité réelle, en langage simple.

```sh
git clone https://github.com/MOQ1-dev/moq1 && cd moq1
uvx --from . moq1 twin band-qc-01
uvx --from . moq1 decode 03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43
```

le twin ouvre un panneau sur http://localhost:4242 ; les notes du démarrage rapide sont dans [docs/fr/overview.md](docs/fr/overview.md).

## liens

- [MOQ1.dev](https://github.com/MOQ1-dev) : notre page d'accueil sur github, avec tous les liens.
- [manuel](https://github.com/MOQ1-dev/manual) : le guide en langage simple.
- [playground](https://moq1.dev/playground/?lang=fr) : le twin et l'application dans votre navigateur, rien à installer.
- agents : [AGENTS.md](AGENTS.md) et [prompts/](prompts/README.fr.md).
- plus : [docs/fr/overview.md](docs/fr/overview.md) (comment ça marche, white-label, commander, contribuer, licence).

## appareils

la liste complète, générée à partir des métadonnées, se trouve dans [CATALOG.md](CATALOG.md). pour
l'instant : [band-qc-01](devices/band/band-qc-01/) (bracelet sans écran, twin uniquement) et
[ring-qc-01](devices/ring/ring-qc-01/) (anneau connecté, twin uniquement). les lunettes arrivent.

légal : bien-être, pas médical · fourni tel quel · [avertissement](https://github.com/MOQ1-dev/manual/blob/main/translations/fr/7%20-%20disclaimer.md) · [confidentialité](https://github.com/MOQ1-dev/manual/blob/main/translations/fr/8%20-%20privacy.md)
