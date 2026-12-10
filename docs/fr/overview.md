<!-- translation-of: docs/overview.md @ 3bd9e337e0c54ba85793000268175db02de0b3c8 -->
# vue d'ensemble

traduit de l'anglais ; en cas de différence, l'anglais prévaut.

le texte plus long qui se trouvait dans le [README](../../README.fr.md). le README est la porte d'entrée courte ; cette page garde le reste.

première visite ? commencez par le [manuel](https://github.com/MOQ1-dev/manual). il explique tout le chemin, de la première idée à une unité réelle, en langage simple. ce dépôt contient le code et les spécifications qui sont derrière.

## essayer sans rien installer

ouvrez le [playground](https://moq1.dev/playground/?lang=fr) : le twin tourne dans votre navigateur et l'application est juste à côté. rien à installer, rien ne quitte votre machine.

## notes du démarrage rapide

le twin ouvre un panneau sur http://localhost:4242 et tourne jusqu'à Ctrl-C ; lancez le decode dans
un second terminal. il vous faut [uv](https://docs.astral.sh/uv/) ; `pipx install .` fonctionne
aussi. première visite ? lisez [docs/fr/start-here.md](start-here.md).

## comment ça marche

1. **spécification.** un fichier par appareil, `device.yaml`, est l'unique source de vérité :
   chaque commande, format de paquet et champ, chacun avec un niveau de confiance et une source.
   la documentation du protocole en est générée.
2. **twin.** un simulateur qui parle exactement le même protocole, pour construire dessus dès ce
   soir.
3. **unité réelle.** quand l'application fonctionne avec le twin, vous commandez une unité
   réelle. le même code lui parle en bluetooth.

## appareils

la liste des appareils est dans le [README](../../README.fr.md). les lunettes arrivent. les détails de chaque appareil sont dans [CATALOG.md](../../CATALOG.md).

## white-label

une seule application pour tous les appareils : [apps/whitelabel-web/](../../apps/whitelabel-web/)
détecte l'appareil et active ou désactive ses fonctions en conséquence. forkez-la, mettez-y votre
marque et publiez : [docs/white-label/fork-and-build.md](../white-label/fork-and-build.md).

vous avez déjà une application ou une plateforme ? ajoutez-y le bracelet avec votre propre agent :
[docs/integrate/README.md](../integrate/README.md) (en anglais).

## pour les agents

indiquez d'abord [AGENTS.md](../../AGENTS.md) à votre agent. la ligne de commande est décrite dans
[docs/cli.md](../cli.md) (chaque commande accepte `--json`) et la configuration du serveur MCP
est dans [docs/agents/mcp.md](../agents/mcp.md). les notes d'installation pour votre agent sont
dans [docs/agents/README.md](../agents/README.md) (en anglais). des prompts prêts à coller pour
les tâches courantes sont dans [prompts/](../../prompts/README.fr.md).

## commander

une unité, puis un pilote, puis la production. voir [docs/fr/ordering.md](ordering.md).

## communauté

discord : ouverture prochaine.

## contribuer

une branche et une pull request par changement, avec la CI au vert avant la fusion. les corrections
de la spécification, avec une source, sont la contribution la plus utile. lisez
[AGENTS.md](../../AGENTS.md) pour connaître les règles. pour signaler une vulnérabilité en privé :
[SECURITY.md](../../SECURITY.md).

environnement de développement : python 3.11+ avec [uv](https://docs.astral.sh/uv/) pour le twin
et la CLI ; node 22 avec npm 10 pour les projets en typescript (npm 11 échoue sur
`npm ci --prefix <dir>` avec nos lock files). les commandes sont dans [AGENTS.md](../../AGENTS.md),
« developer setup ».

[docs/official-sources.md](../official-sources.md) liste les seuls endroits où MOQ1 publie ;
comment vérifier le téléchargement d'une version est dans
[docs/verify-releases.md](../verify-releases.md).

## licence

les fichiers de licence : le code est [Apache-2.0](../../LICENSE), avec un [NOTICE](../../NOTICE). le
[manuel](https://github.com/MOQ1-dev/manual) et notre documentation sont [CC BY 4.0](../LICENSE). le
matériel des fournisseurs n'est pas le nôtre et n'est pas dans ce dépôt. le nom MOQ1 et la marque
MOQ1 ne sont pas sous ces licences libres : un fork peut utiliser le code et la documentation,
mais pas la marque, et ne peut pas se présenter comme MOQ1 (voir [brand/README.md](../../brand/README.md)). l'avertissement et la page
de confidentialité sont dans le manuel : [avertissement](https://github.com/MOQ1-dev/manual/blob/main/translations/fr/7%20-%20disclaimer.md) ·
[confidentialité](https://github.com/MOQ1-dev/manual/blob/main/translations/fr/8%20-%20privacy.md).
