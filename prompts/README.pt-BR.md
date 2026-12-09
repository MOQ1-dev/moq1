<!-- translation-of: prompts/README.md @ 5c3f070ad919c00efa4041e7740d337c57baf172 -->
# prompts para agentes

[EN](README.md) · PT · [ES](README.es.md) · [FR](README.fr.md)

traduzido do inglês; se houver diferença, vale o inglês.

prompts prontos para colar, para as tarefas que builders pedem ao seu agente com o MOQ1. curtos,
diretos, é só copiar e usar.

## o que é um prompt

um prompt é um bloco de texto que você cola no chat do seu agente, de dentro de um clone deste
repositório. ele diz a tarefa, as regras (ler [AGENTS.md](../AGENTS.md) primeiro, nunca inventar
bytes de protocolo, checar a confiança, testar contra o twin, só bem-estar) e como é "pronto".
todo arquivo de prompt tem as mesmas quatro partes:

1. **when to use**: a situação em que ele serve.
2. **the prompt**: um bloco, pronto para copiar.
3. **what the agent will do**: para você notar quando o agente sai do rumo.
4. **how to check it worked**: comandos concretos contra o twin, para você não depender da palavra
   do agente.

## como usar um prompt com qualquer agente

1. clone o repositório e ligue o twin: `uvx --from . moq1 twin band-qc-01` (painel em
   http://localhost:4242). deixe rodando.
2. abra a pasta do repositório com o seu agente. serve qualquer agente que leia arquivos e rode
   comandos. para o caminho via MCP veja [docs/agents/mcp.md](../docs/agents/mcp.md).
3. abra o arquivo do prompt, copie o bloco e troque cada `<placeholder>` pelas suas palavras (o id
   do dispositivo, o nome da sua marca, a funcionalidade que você quer).
4. cole. você pode escrever ao agente no seu idioma: todo prompt manda ele responder no idioma que
   você usa. o texto do prompt em si fica em inglês, que é o que o resto do repositório usa.
5. rode as verificações da última seção do arquivo. se o twin e o agente discordarem, acredite no
   twin.

## os prompts

| prompt | para quê |
|---|---|
| [build-your-own-app.md](build-your-own-app.md) | criar o seu próprio app para um dispositivo, contra o twin |
| [fork-and-rebrand.md](fork-and-rebrand.md) | fazer fork do app white-label e trocar a marca com `brand.json` |
| [add-a-feature.md](add-a-feature.md) | adicionar um módulo de funcionalidade ao app white-label |
| [integrate-existing-app.md](integrate-existing-app.md) | levar um dispositivo para um app que você já tem |
| [add-a-device.md](add-a-device.md) | escrever a spec de um novo dispositivo a partir de um SDK do fabricante, sem copiar arquivos dele |
| [verify-a-real-device.md](verify-a-real-device.md) | conferir a spec contra uma unidade real (precisa de hardware) |
| [record-sessions.md](record-sessions.md) | gravar sessões de sensores que o twin reproduz |
| [translate-docs.md](translate-docs.md) | traduzir um documento e manter a checagem de traduções em dia |

## templates

oito prompts, um por template do studio. cada um cria aquele template como um app de verdade no
twin. as páginas "para quem é" estão em [docs/templates/](../docs/templates/README.md).

| prompt | para criar |
|---|---|
| [templates/personal.md](templates/personal.md) | um app de bem-estar pessoal: frequência cardíaca, passos, sono, meta, sequência |
| [templates/gym.md](templates/gym.md) | um app de academia e personal: treinos, zonas e a visão do treinador |
| [templates/school.md](templates/school.md) | um app de educação física para menores: minutos ativos e totais anônimos da turma |
| [templates/family.md](templates/family.md) | um app de check-in da família: usando ou não, resumo diário, alertas. não é um alarme médico |
| [templates/sleep.md](templates/sleep.md) | um app de coach de sono: noites, rotina da noite, relatório semanal |
| [templates/team.md](templates/team.md) | um desafio de passos em equipe, só para quem entra |
| [templates/calm.md](templates/calm.md) | um app de meditação: respiração guiada com frequência cardíaca ao vivo |
| [templates/research.md](templates/research.md) | um kit de estudo: consentimento primeiro, sessões e exportação local |

os prompts ficam em inglês. este índice também existe em [español](README.es.md) e
[français](README.fr.md).

## regras que todo prompt repete

- bytes de protocolo vêm só da spec (`device.yaml`), nunca da memória do agente.
- todo campo da spec tem uma `confidence`: `verified`, `community`, `vendor-doc` ou `unknown`.
  hoje nada está `verified` numa band real, e um bom agente diz isso.
- só dados de bem-estar: frequência cardíaca, HRV, SpO2, passos, sono, temperatura, bateria.
- capturas de uma band real têm dados pessoais. ficam em `captures/`, que o git ignora.
