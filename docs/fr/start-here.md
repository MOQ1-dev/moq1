<!-- translation-of: docs/start-here.md @ 5e2cc16b329cc6a297ef201a903accf95752afbf -->
# commencez ici

traduit de l'anglais ; en cas de différence, l'anglais fait foi.

pas besoin de connaître le matériel. si vous savez suivre une recette, vous savez faire ça.

## qu'est-ce qu'un bracelet ?

un bracelet est un petit objet que l'on porte au poignet. celui-ci n'a pas d'écran. à l'intérieur,
des capteurs repèrent votre rythme cardiaque, vos mouvements et la qualité de votre sommeil, et une
minuscule batterie l'alimente. il ne vous montre rien lui-même : il envoie ce qu'il mesure à une
application sur un téléphone ou un ordinateur, et c'est l'application qui l'affiche.

## comment se parlent-ils ? le bluetooth LE

le bluetooth LE (low energy, basse consommation) est le cousin discret du bluetooth de vos
écouteurs. il envoie de tout petits messages sur de courtes distances et consomme très peu de
batterie. le bracelet et l'application se parlent en échangeant de courts paquets d'octets :
l'application envoie une demande (« quel est ton niveau de batterie ? ») et le bracelet répond. la
forme exacte de chaque message, c'est le protocole. dans ce dépôt, le protocole est écrit dans
`devices/band/band-qc-01/protocol.md`, personne n'a donc à deviner.

## qu'est-ce qu'un twin ?

un twin (jumeau numérique) est un faux bracelet qui tourne sur votre ordinateur. il parle
exactement le même protocole que le vrai, si bien qu'une application ne voit pas la différence.
vous pouvez construire et tester toute votre application avec le twin dès ce soir, gratuitement,
sans matériel, et modifier son rythme cardiaque ou sa batterie d'un clic. quand l'application
fonctionne, le même code peut parler à un vrai bracelet.

## lancez-le en 3 commandes

il faut avoir installé [uv](https://docs.astral.sh/uv/) (il exécute des programmes python pour
vous).

```sh
git clone https://github.com/MOQ1-dev/moq1 && cd moq1
uvx --from . moq1 twin band-qc-01
uvx --from . moq1 decode 03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43
```

la deuxième commande démarre le twin et ouvre un panneau sur http://localhost:4242. laissez-le
tourner et ouvrez un second terminal pour la troisième commande, qui traduit un paquet en mots.

## demandez à votre agent de construire une application

votre agent est l'assistant IA que vous utilisez déjà pour programmer. ouvrez ce dossier avec lui
et dites ce que vous voulez, dans votre langue. par exemple :

> lis AGENTS.md. fais une petite application qui affiche en direct mon rythme cardiaque depuis le
> twin du bracelet.

votre agent lit le protocole, démarre le twin et teste dessus. il peut même piloter le twin
directement via le serveur MCP, décrit dans [agents/mcp.md](../agents/mcp.md). un serveur MCP est un petit programme qui donne à
l'assistant IA un jeu de boutons sur lesquels appuyer, ici pour lire l'état du bracelet et lui
envoyer des commandes.

une remarque honnête : rien dans le protocole n'a encore été prouvé sur un vrai bracelet. la
documentation indique notre degré de certitude pour chaque champ, et un bon agent vous le dira.

## où aller ensuite

- [README.fr.md](../../README.fr.md) : le court aperçu du projet.
- [AGENTS.md](../../AGENTS.md) : les règles et la carte que suit votre agent.
- [cli.md](../cli.md) : toutes les commandes `moq1`.
- [white-label/fork-and-build.md](../white-label/fork-and-build.md) : en faire votre propre application à votre marque.
- [ordering.md](ordering.md) : comment obtenir une vraie unité quand votre application fonctionne.
