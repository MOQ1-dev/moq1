<!-- translation-of: docs/start-here.md @ 5e2cc16b329cc6a297ef201a903accf95752afbf -->
# empieza aquí

traducido del inglés; si hay diferencias, vale el inglés.

no hace falta saber nada de hardware. si puedes seguir una receta, puedes hacer esto.

## ¿qué es una pulsera?

una pulsera es un aparatito que llevas en la muñeca. esta no tiene pantalla. por dentro hay
sensores que notan tu latido, tus movimientos y qué tan bien dormiste, y una batería diminuta. por
sí sola no te muestra nada. envía lo que mide a una app en el teléfono o en el computador, y la app
te lo muestra.

## ¿cómo hablan entre sí? bluetooth LE

bluetooth LE (low energy, bajo consumo) es el primo discreto del bluetooth de tus audífonos. envía
mensajes muy pequeños a corta distancia y casi no gasta batería. la pulsera y la app se hablan
intercambiando paquetes cortos de bytes: la app manda una petición ("¿cuál es tu nivel de
batería?") y la pulsera responde. la forma exacta de cada mensaje es el protocolo. en este
repositorio el protocolo está escrito en `devices/band/band-qc-01/protocol.md`, así que nadie tiene
que adivinar.

## ¿qué es un twin?

un twin (gemelo digital) es una pulsera de mentira que corre en tu computador. habla exactamente el
mismo protocolo que la real, así que una app no nota la diferencia. puedes construir y probar toda
tu app con el twin hoy mismo, gratis, sin hardware, y cambiar su frecuencia cardíaca o su batería
con un clic. cuando la app funciona, el mismo código puede hablar con una pulsera real.

## ejecútalo con 3 comandos

necesitas tener instalado [uv](https://docs.astral.sh/uv/) (ejecuta programas de python por ti).

```sh
git clone https://github.com/MOQ1-dev/moq1 && cd moq1
uvx --from . moq1 twin band-qc-01
uvx --from . moq1 decode 03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43
```

el segundo comando inicia el twin y abre un panel en http://localhost:4242. déjalo corriendo y abre
una segunda terminal para el tercer comando, que traduce un paquete a palabras.

## pídele a tu agente que construya una app

tu agente es el asistente de IA que ya usas para programar. abre esta carpeta con él y dile lo que
quieres, en tu idioma. por ejemplo:

> lee AGENTS.md. haz una app pequeña que muestre en vivo mi frecuencia cardíaca desde el twin de la
> pulsera.

tu agente lee el protocolo, inicia el twin y prueba contra él. incluso puede manejar el twin
directamente a través del servidor MCP, descrito en [agents/mcp.md](../agents/mcp.md). un servidor MCP es un programa pequeño que le da
al asistente de IA un conjunto de botones que puede pulsar, aquí para leer el estado de la pulsera
y enviarle comandos.

una nota honesta: nada del protocolo se ha comprobado todavía en una pulsera real. la documentación
indica qué tan seguros estamos de cada campo, y un buen agente te lo dirá.

## a dónde ir después

- [README.es.md](../../README.es.md): la visión general corta del proyecto.
- [AGENTS.md](../../AGENTS.md): las reglas y el mapa que sigue tu agente.
- [cli.md](../cli.md): todos los comandos `moq1`.
- [white-label/fork-and-build.md](../white-label/fork-and-build.md): conviértelo en tu propia app con tu marca.
- [ordering.md](ordering.md): cómo conseguir una unidad real cuando tu app funcione.
