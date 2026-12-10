<!-- translation-of: docs/overview.md @ 3bd9e337e0c54ba85793000268175db02de0b3c8 -->
# visión general

traducido del inglés; si hay diferencias, prevalece el inglés.

el texto más largo que estaba en el [README](../../README.es.md). el README es la puerta de entrada corta; esta página guarda el resto.

¿primera vez por aquí? empieza por el [manual](https://github.com/MOQ1-dev/manual). explica todo el camino, desde la primera idea hasta una unidad real, en lenguaje sencillo. este repositorio es el código y las especificaciones que hay detrás.

## pruébalo sin instalar nada

abre el [playground](https://moq1.dev/playground/?lang=es): el twin corre en tu navegador y la app está a su lado. nada que instalar, nada sale de tu máquina.

## notas del inicio rápido

el twin abre un panel en http://localhost:4242 y sigue corriendo hasta que pulses Ctrl-C; ejecuta
el decode en una segunda terminal. necesitas [uv](https://docs.astral.sh/uv/); `pipx install .`
sirve como alternativa. ¿primera vez por aquí? lee [docs/es/start-here.md](start-here.md).

## cómo funciona

1. **especificación.** un archivo por dispositivo, `device.yaml`, es la única fuente de verdad:
   cada comando, formato de paquete y campo, cada uno con un nivel de confianza y una fuente. la
   documentación del protocolo se genera a partir de él.
2. **twin.** un simulador que habla exactamente el mismo protocolo, para que construyas sobre él
   hoy mismo.
3. **unidad real.** cuando la app funciona con el twin, pides una unidad real. el mismo código
   habla con ella por bluetooth.

## dispositivos

la lista de dispositivos está en el [README](../../README.es.md). las gafas vienen en camino. los detalles de cada dispositivo están en [CATALOG.md](../../CATALOG.md).

## white-label

una app para todos los dispositivos: [apps/whitelabel-web/](../../apps/whitelabel-web/) detecta el
dispositivo y activa o desactiva sus funciones según lo que ofrece. haz un fork, ponle tu marca y
publícala: [docs/white-label/fork-and-build.md](../white-label/fork-and-build.md).

¿ya tienes una app o una plataforma? añádele la pulsera con tu propio agente:
[docs/integrate/README.md](../integrate/README.md) (en inglés).

## para agentes

apunta primero a tu agente a [AGENTS.md](../../AGENTS.md). la línea de comandos está descrita en
[docs/cli.md](../cli.md) (todo comando acepta `--json`) y la configuración del servidor MCP está
en [docs/agents/mcp.md](../agents/mcp.md). las notas de configuración para tu agente están en
[docs/agents/README.md](../agents/README.md) (en inglés). los prompts listos para pegar, para las
tareas habituales, están en [prompts/](../../prompts/README.es.md).

## cómo pedir

una unidad, luego un piloto, luego producción. mira [docs/es/ordering.md](ordering.md).

## comunidad

discord: abriendo pronto.

## contribuir

una rama y un pull request por cambio, con el CI en verde antes de fusionar. las correcciones a la
especificación, con fuente, son la contribución más útil. lee [AGENTS.md](../../AGENTS.md) para conocer
las reglas. para informar de una vulnerabilidad en privado: [SECURITY.md](../../SECURITY.md).

entorno de desarrollo: python 3.11+ con [uv](https://docs.astral.sh/uv/) para el twin y la CLI;
node 22 con npm 10 para los proyectos en typescript (npm 11 falla en `npm ci --prefix <dir>` con
nuestros lock files). los comandos están en [AGENTS.md](../../AGENTS.md), "developer setup".

[docs/official-sources.md](../official-sources.md) lista los únicos lugares donde publica MOQ1;
cómo comprobar la descarga de una versión está en [docs/verify-releases.md](../verify-releases.md).

## licencia

los archivos de licencia: el código es [Apache-2.0](../../LICENSE), con un [NOTICE](../../NOTICE). el
[manual](https://github.com/MOQ1-dev/manual) y nuestra documentación son [CC BY 4.0](../LICENSE). el
material de proveedores no es nuestro y no está en este repositorio. el nombre MOQ1 y la marca
MOQ1 no están bajo estas licencias abiertas: un fork puede usar el código y la documentación, pero
no la marca, y no puede presentarse como MOQ1 (mira [brand/README.md](../../brand/README.md)). el aviso legal y la página de
privacidad están en el manual: [aviso legal](https://github.com/MOQ1-dev/manual/blob/main/translations/es/7%20-%20disclaimer.md) ·
[privacidad](https://github.com/MOQ1-dev/manual/blob/main/translations/es/8%20-%20privacy.md).
