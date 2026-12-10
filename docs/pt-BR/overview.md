<!-- translation-of: docs/overview.md @ 3bd9e337e0c54ba85793000268175db02de0b3c8 -->
# visão geral

traduzido do inglês; se houver diferença, vale o inglês.

o texto mais longo que ficava no [README](../../README.pt-BR.md). o README é a porta de entrada curta; esta página guarda o resto.

primeira vez por aqui? comece pelo [manual](https://github.com/MOQ1-dev/manual). ele explica o caminho inteiro, da primeira ideia até uma unidade real, em linguagem simples. este repositório é o código e as especificações por trás dele.

## experimente sem instalar nada

abra o [playground](https://moq1.dev/playground/?lang=pt): o twin roda no seu navegador e o app fica ao lado. nada para instalar, nada sai da sua máquina.

## notas do início rápido

o twin abre um painel em http://localhost:4242 e roda até você apertar Ctrl-C; rode o decode em um
segundo terminal. você precisa do [uv](https://docs.astral.sh/uv/); `pipx install .` serve como
alternativa. primeira vez por aqui? leia [docs/pt-BR/start-here.md](start-here.md).

## como funciona

1. **especificação.** um arquivo por dispositivo, `device.yaml`, é a única fonte de verdade: cada
   comando, formato de pacote e campo, cada um com um nível de confiança e uma fonte. a
   documentação do protocolo é gerada a partir dele.
2. **twin.** um simulador que fala exatamente o mesmo protocolo, para você construir em cima dele
   ainda hoje.
3. **unidade real.** quando o app funciona com o twin, você pede uma unidade real. o mesmo código
   conversa com ela por bluetooth.

## dispositivos

a lista de dispositivos está no [README](../../README.pt-BR.md). os óculos estão a caminho. os detalhes de cada dispositivo estão em [CATALOG.md](../../CATALOG.md).

## white-label

um app para todos os dispositivos: o [apps/whitelabel-web/](../../apps/whitelabel-web/) detecta o
dispositivo e liga ou desliga os recursos conforme ele. faça um fork, coloque a sua marca e
publique: [docs/white-label/fork-and-build.md](../white-label/fork-and-build.md).

já tem um app ou uma plataforma? adicione a pulseira a ele com o seu próprio agente:
[docs/integrate/README.md](../integrate/README.md) (em inglês).

## para agentes

aponte o seu agente primeiro para o [AGENTS.md](../../AGENTS.md). a linha de comando está descrita em
[docs/cli.md](../cli.md) (todo comando aceita `--json`) e a configuração do servidor MCP está em
[docs/agents/mcp.md](../agents/mcp.md). as notas de configuração para o seu agente estão em
[docs/agents/README.md](../agents/README.md) (em inglês). prompts prontos para colar, para as
tarefas comuns, estão em [prompts/](../../prompts/README.pt-BR.md).

## como pedir

uma unidade, depois um piloto, depois produção. veja [docs/pt-BR/ordering.md](ordering.md).

## comunidade

discord: abrindo em breve.

## contribuir

um branch e um pull request por mudança, com o CI verde antes do merge. correções na especificação,
com fonte, são a contribuição mais útil. leia o [AGENTS.md](../../AGENTS.md) para conhecer as regras.
para relatar uma vulnerabilidade em privado: [SECURITY.md](../../SECURITY.md).

ambiente de desenvolvimento: python 3.11+ com [uv](https://docs.astral.sh/uv/) para o twin e a
CLI; node 22 com npm 10 para os projetos em typescript (o npm 11 falha em `npm ci --prefix <dir>`
com os nossos lock files). os comandos estão no [AGENTS.md](../../AGENTS.md), "developer setup".

o [docs/official-sources.md](../official-sources.md) lista os únicos lugares onde a MOQ1 publica;
como conferir o download de uma versão está em [docs/verify-releases.md](../verify-releases.md).

## licença

os arquivos de licença: o código é [Apache-2.0](../../LICENSE), com um [NOTICE](../../NOTICE). o
[manual](https://github.com/MOQ1-dev/manual) e a nossa documentação são [CC BY 4.0](../LICENSE). o
material de fornecedores não é nosso e não está neste repositório. o nome MOQ1 e a marca MOQ1 não
estão sob essas licenças abertas: um fork pode usar o código e a documentação, mas não a marca, e
não pode se apresentar como MOQ1 (veja [brand/README.md](../../brand/README.md)). o aviso legal e a página de
privacidade estão no manual: [aviso legal](https://github.com/MOQ1-dev/manual/blob/main/translations/pt-br/7%20-%20disclaimer.md) ·
[privacidade](https://github.com/MOQ1-dev/manual/blob/main/translations/pt-br/8%20-%20privacy.md).
