<!-- translation-of: prompts/README.md @ 76472d36a7221c1faa6d7142ea8a5e900894b69d -->
# prompts pour agents

[EN](README.md) · [PT](README.pt-BR.md) · [ES](README.es.md) · FR

traduit de l'anglais ; en cas de différence, l'anglais fait foi.

des prompts prêts à coller, pour les tâches que les builders confient à leur agent avec MOQ1.
courts, simples : tu copies et tu y vas.

## ce qu'est un prompt

un prompt est un bloc de texte que tu colles dans le chat de ton agent, depuis un clone de ce
dépôt. il donne la tâche, les règles (lire d'abord [AGENTS.md](../AGENTS.md), ne jamais inventer
d'octets de protocole, vérifier la confiance, tester contre le twin, bien-être uniquement) et ce
que veut dire « terminé ». chaque fichier de prompt a les mêmes quatre parties :

1. **when to use** : la situation où il sert.
2. **the prompt** : un bloc, prêt à copier.
3. **what the agent will do** : pour repérer quand l'agent dévie.
4. **how to check it worked** : des commandes concrètes contre le twin, pour ne pas dépendre de la
   parole de l'agent.

## comment utiliser un prompt avec n'importe quel agent

1. clone le dépôt et lance le twin : `uvx --from . moq1 twin band-qc-01` (panneau sur
   http://localhost:4242). laisse-le tourner.
2. ouvre le dossier du dépôt avec ton agent. tout agent qui sait lire des fichiers et exécuter des
   commandes convient. pour la voie MCP, vois [docs/agents/mcp.md](../docs/agents/mcp.md).
3. ouvre le fichier du prompt, copie le bloc et remplace chaque `<placeholder>` par tes mots
   (l'id de l'appareil, le nom de ta marque, la fonction voulue).
4. colle. tu peux écrire à ton agent dans ta langue : chaque prompt lui demande de répondre dans
   la langue que tu utilises. le texte du prompt reste en anglais, comme le reste du dépôt.
5. lance les vérifications de la dernière section du fichier. si le twin et l'agent ne sont pas
   d'accord, crois le twin.

## les prompts

| prompt | pour quoi faire |
|---|---|
| [build-your-own-app.md](build-your-own-app.md) | construire ta propre app pour un appareil, contre le twin |
| [fork-and-rebrand.md](fork-and-rebrand.md) | forker l'app white-label et changer la marque avec `brand.json` |
| [add-a-feature.md](add-a-feature.md) | ajouter un module de fonction à l'app white-label |
| [integrate-existing-app.md](integrate-existing-app.md) | amener un appareil dans une app que tu as déjà |
| [add-a-device.md](add-a-device.md) | écrire la spec d'un nouvel appareil à partir d'un SDK du fabricant, sans copier ses fichiers |
| [verify-a-real-device.md](verify-a-real-device.md) | vérifier la spec sur une unité réelle (il faut du matériel) |
| [record-sessions.md](record-sessions.md) | enregistrer des sessions de capteurs que le twin rejoue |
| [translate-docs.md](translate-docs.md) | traduire un document et garder le contrôle des traductions au vert |

les prompts restent en anglais. cet index existe aussi en [português](README.pt-BR.md) et en
[español](README.es.md).

## règles que chaque prompt répète

- les octets de protocole viennent uniquement de la spec (`device.yaml`), jamais de la mémoire de
  l'agent.
- chaque champ de la spec a une `confidence` : `verified`, `community`, `vendor-doc` ou
  `unknown`. aujourd'hui rien n'est `verified` sur un vrai bracelet, et un bon agent le dit.
- données de bien-être uniquement : fréquence cardiaque, HRV, SpO2, pas, sommeil, température,
  batterie.
- les captures d'un vrai bracelet contiennent des données personnelles. elles restent dans
  `captures/`, ignoré par git.
