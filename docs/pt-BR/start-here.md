<!-- translation-of: docs/start-here.md @ 5e2cc16b329cc6a297ef201a903accf95752afbf -->
# comece aqui

traduzido do inglês; se houver diferença, vale o inglês.

não precisa saber nada de hardware. se você consegue seguir uma receita, consegue fazer isto.

## o que é uma pulseira?

uma pulseira é um aparelhinho que você usa no pulso. esta não tem tela. por dentro há sensores que
percebem o seu batimento cardíaco, os seus movimentos e como você dormiu, e uma bateria minúscula.
ela mesma não mostra nada. ela envia o que mede para um app no celular ou no computador, e o app
mostra para você.

## como eles conversam? bluetooth LE

bluetooth LE (low energy, baixo consumo) é o primo discreto do bluetooth do seu fone de ouvido. ele
manda mensagens bem pequenas a curta distância e quase não gasta bateria. a pulseira e o app
conversam trocando pacotinhos de bytes: o app manda um pedido ("qual é o seu nível de bateria?") e
a pulseira responde. o formato exato de cada mensagem é o protocolo. neste repositório o protocolo
está escrito em `devices/band/band-qc-01/protocol.md`, então ninguém precisa adivinhar.

## o que é um twin?

um twin (gêmeo digital) é uma pulseira de mentirinha que roda no seu computador. ele fala
exatamente o mesmo protocolo da pulseira de verdade, então um app não percebe a diferença. você
pode construir e testar o app inteiro com o twin ainda hoje, de graça, sem hardware, e mudar a
frequência cardíaca ou a bateria dele com um clique. quando o app funciona, o mesmo código pode
conversar com uma pulseira real.

## rode em 3 comandos

você precisa ter o [uv](https://docs.astral.sh/uv/) instalado (ele roda programas python por você).

```sh
git clone https://github.com/MOQ1-dev/moq1 && cd moq1
uvx --from . moq1 twin band-qc-01
uvx --from . moq1 decode 03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43
```

o segundo comando inicia o twin e abre um painel em http://localhost:4242. deixe-o rodando e abra
um segundo terminal para o terceiro comando, que traduz um pacote para palavras.

## peça ao seu agente para construir um app

o seu agente é o assistente de IA que você já usa para programar. abra esta pasta com ele e diga o
que você quer, no seu idioma. por exemplo:

> leia o AGENTS.md. faça um app pequeno que mostre ao vivo a minha frequência cardíaca vinda do
> twin da pulseira.

o seu agente lê o protocolo, inicia o twin e testa em cima dele. ele pode até controlar o twin
diretamente pelo servidor MCP, descrito em [agents/mcp.md](../agents/mcp.md). um servidor MCP é um programinha que dá ao
assistente de IA um conjunto de botões que ele pode apertar, aqui para ler o estado da pulseira e
enviar comandos a ela.

um aviso honesto: nada no protocolo foi provado ainda em uma pulseira real. a documentação diz o
quanto temos de certeza de cada campo, e um bom agente vai te contar isso.

## para onde ir depois

- [README.pt-BR.md](../../README.pt-BR.md): a visão geral curta do projeto.
- [AGENTS.md](../../AGENTS.md): as regras e o mapa que o seu agente segue.
- [cli.md](../cli.md): todos os comandos `moq1`.
- [white-label/fork-and-build.md](../white-label/fork-and-build.md): transforme isto em um app com a sua marca.
- [ordering.md](ordering.md): como conseguir uma unidade real quando o seu app funcionar.
