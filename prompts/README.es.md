<!-- translation-of: prompts/README.md @ 5c3f070ad919c00efa4041e7740d337c57baf172 -->
# prompts para agentes

[EN](README.md) · [PT](README.pt-BR.md) · ES · [FR](README.fr.md)

traducido del inglés; si difieren, vale el inglés.

prompts listos para pegar, para las tareas que los builders le piden a su agente con MOQ1. cortos,
claros: copia y usa.

## qué es un prompt

un prompt es un bloque de texto que pegas en el chat de tu agente, desde dentro de un clon de este
repositorio. dice la tarea, las reglas (leer primero [AGENTS.md](../AGENTS.md), no inventar nunca
bytes de protocolo, comprobar la confianza, probar contra el twin, solo bienestar) y cómo se ve
"terminado". cada archivo de prompt tiene las mismas cuatro partes:

1. **when to use**: la situación en la que sirve.
2. **the prompt**: un bloque, listo para copiar.
3. **what the agent will do**: para que notes cuándo el agente se desvía.
4. **how to check it worked**: comandos concretos contra el twin, para que no dependas de la
   palabra del agente.

## cómo usar un prompt con cualquier agente

1. clona el repositorio y arranca el twin: `uvx --from . moq1 twin band-qc-01` (panel en
   http://localhost:4242). déjalo funcionando.
2. abre la carpeta del repositorio con tu agente. sirve cualquier agente que pueda leer archivos y
   ejecutar comandos. para la vía MCP mira [docs/agents/mcp.md](../docs/agents/mcp.md).
3. abre el archivo del prompt, copia el bloque y cambia cada `<placeholder>` por tus palabras (el
   id del dispositivo, el nombre de tu marca, la función que quieres).
4. pega. puedes escribirle a tu agente en tu idioma: cada prompt le pide responder en el idioma
   que usas. el texto del prompt se queda en inglés, que es el que usa el resto del repositorio.
5. ejecuta las comprobaciones de la última sección del archivo. si el twin y el agente no
   coinciden, créele al twin.

## los prompts

| prompt | para qué |
|---|---|
| [build-your-own-app.md](build-your-own-app.md) | crear tu propia app para un dispositivo, contra el twin |
| [fork-and-rebrand.md](fork-and-rebrand.md) | hacer un fork de la app white-label y cambiar la marca con `brand.json` |
| [add-a-feature.md](add-a-feature.md) | añadir un módulo de función a la app white-label |
| [integrate-existing-app.md](integrate-existing-app.md) | llevar un dispositivo a una app que ya tienes |
| [add-a-device.md](add-a-device.md) | escribir la spec de un dispositivo nuevo a partir de un SDK del fabricante, sin copiar sus archivos |
| [verify-a-real-device.md](verify-a-real-device.md) | comprobar la spec contra una unidad real (necesita hardware) |
| [record-sessions.md](record-sessions.md) | grabar sesiones de sensores que el twin reproduce |
| [translate-docs.md](translate-docs.md) | traducir un documento y mantener al día la comprobación de traducciones |

## templates

ocho prompts, uno por template del studio. cada uno construye ese template como una app real sobre
el twin. las páginas "para quién es" están en [docs/templates/](../docs/templates/README.md).

| prompt | para construir |
|---|---|
| [templates/personal.md](templates/personal.md) | una app de bienestar personal: frecuencia cardíaca, pasos, sueño, meta, racha |
| [templates/gym.md](templates/gym.md) | una app de gimnasio y entrenador: entrenamientos, zonas y la vista del entrenador |
| [templates/school.md](templates/school.md) | una app de educación física para menores: minutos activos y totales anónimos de la clase |
| [templates/family.md](templates/family.md) | una app de contacto familiar: puesta o no, resumen diario, alertas. no es una alarma médica |
| [templates/sleep.md](templates/sleep.md) | una app de coach de sueño: noches, rutina de la noche, informe semanal |
| [templates/team.md](templates/team.md) | un reto de pasos en equipo, solo para quien se une |
| [templates/calm.md](templates/calm.md) | una app de meditación: respiración guiada con frecuencia cardíaca en vivo |
| [templates/research.md](templates/research.md) | un kit de estudio: primero el consentimiento, sesiones y exportación local |

los prompts se quedan en inglés. este índice también existe en [português](README.pt-BR.md) y
[français](README.fr.md).

## reglas que todo prompt repite

- los bytes de protocolo salen solo de la spec (`device.yaml`), nunca de la memoria del agente.
- cada campo de la spec tiene una `confidence`: `verified`, `community`, `vendor-doc` o
  `unknown`. hoy nada está `verified` en una band real, y un buen agente lo dice.
- solo datos de bienestar: frecuencia cardíaca, HRV, SpO2, pasos, sueño, temperatura, batería.
- las capturas de una band real contienen datos personales. se quedan en `captures/`, que git
  ignora.
