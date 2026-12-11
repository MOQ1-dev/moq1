<!-- translation-of: devices/ring/ring-qc-01/README.md @ 76472d36a7221c1faa6d7142ea8a5e900894b69d -->
# ring-qc-01

[EN](README.md) · [PT](README.pt-BR.md) · ES · [FR](README.fr.md)

traducido del inglés; si difieren, vale el inglés.

un anillo inteligente, para llevar en el dedo. el anillo mide y tu app muestra. categoría `ring`,
familia de protocolo `qc-wireless`, fabricante `maker-a`. estimaciones, no médico: [todas las medidas](../../../docs/measures.md).

![foto próximamente](photo-placeholder.svg)

las fotos vienen en camino. la caja gris es un marcador de posición.

## qué lleva dentro

| pieza | para qué sirve | confianza |
|---|---|---|
| chip de radio | bluetooth LE | `unknown` (pieza desconocida) |
| sensor óptico | frecuencia cardíaca y SpO2 | `unknown` (pieza desconocida) |
| sensor de movimiento | control por toque y gesto | `unknown` (pieza desconocida) |
| sensor de temperatura | temperatura de la piel | `unknown` (pieza desconocida) |

ninguna fuente que tenemos nombra los chips del anillo, así que no se lista ninguna pieza. las
tallas del anillo tampoco se conocen. más en [hardware.md](hardware.md).

## un segundo dispositivo en horas

este anillo comparte la familia de protocolo bluetooth con la pulsera, así que su especificación
solo añade lo que cambia: control por toque y gesto, una consulta de funciones y la temperatura de
la piel. todo lo demás (ajuste de hora, batería, frecuencia cardíaca, pasos, localizar el
dispositivo, los históricos) viene de `qc-wireless`. abre [device.yaml](device.yaml) para ver lo
corto que es.

## qué puedes construir

- un panel en vivo de frecuencia cardíaca y temperatura de la piel para un entrenador o un
  programa de bienestar.
- un resumen del sueño: la última noche, la semana, la tendencia.
- un contador de pasos y actividad con tu propia marca.
- una pantalla de ajustes de toque y gesto (qué hace un toque o un movimiento, con qué fuerza).
- un botón "encontrar mi anillo".

empieza por la app white-label ([apps/whitelabel-web/](../../../apps/whitelabel-web/)) o por el
SDK generado ([sdk/README.md](../../../sdk/README.md)).

## todas las medidas, y lo que puedes activar o desactivar

frecuencia cardíaca, HRV, SpO2, estrés, pasos, sueño, temperatura de la piel, batería, localizar el
dispositivo y ajuste de hora, más el control por toque y todas las demás medidas que documenta el
fabricante (presión arterial, glucosa, lípidos, ECG, menstruación), cada una marcada como
verificada o no verificada y "estimación, no médico" donde corresponde. las médicas vienen
desactivadas por defecto en las apps. la tabla completa, lo que una app puede activar o
desactivar y el aviso: [docs/measures.md](../../../docs/measures.md).

## estado del twin y de la verificación

| qué | estado |
|---|---|
| twin | habla toda la especificación: 28 comandos que envía la app y 1 informe que envía el anillo (29 en total). ejecútalo: `uvx --from . moq1 twin ring-qc-01`. |
| anillo real | solo unos pocos comandos están verificados en un anillo real (2026-12-11: versión de firmware y de hardware, la petición del historial de pasos; las peticiones de historial de ritmo cardíaco, HRV, sueño, SpO2 y temperatura, control táctil y funciones del dispositivo se respondieron y decodificaron, pero sus campos no se comprobaron uno a uno); el ritmo cardíaco en vivo, la batería, set_time y la mayoría de los campos no. ver [verification/](verification/). |
| temperatura de la piel | la escala del valor en bruto es desconocida: las fuentes discrepan. mira las lagunas en [protocol.md](protocol.md). |
| control por toque | los formatos vienen de la guía y la biblioteca del fabricante; las respuestas del twin a una escritura son una conjetura. |
| histórico de sueño, SpO2 y HRV | heredados de la plataforma. la guía del anillo no los menciona, así que un anillo real podría no responder. |

construye primero sobre el twin. cuando la documentación del protocolo marque un campo como
`unknown`, no dependas de él.

## consigue uno

[reservar / avísame](https://moq1.dev/reserve). las reservas abren pronto; este repositorio no
recibe pagos. quien compra debe tener 18 años o más, o hacer el pedido a través de un padre, una
madre o un tutor legal. los tamaños y los pasos están en
[docs/es/ordering.md](../../../docs/es/ordering.md).

## qué hay en esta carpeta

- `device.yaml`: la especificación del protocolo de este dispositivo. hace `extends: qc-wireless`
  y solo añade o sobrescribe lo que difiere de la plataforma.
- `hardware.md`: sensores, batería, radio; lo que no se sabe está marcado como desconocido.
- `protocol.md`, `protocol.txt`, `commands/*.md`: generados a partir de la especificación combinada
  por `tools/gen_docs.py`. nunca los edites a mano.
- `SOURCES.md`: todas las fuentes usadas, con enlaces, y dónde discrepan.
- `recordings/`: una sesión de sensores sintética en JSONL.
- `photo-placeholder.svg`: un marcador de posición sencillo hasta que haya fotos reales.
- `README.pt-BR.md`, `README.es.md`, `README.fr.md`: traducciones de esta página.
