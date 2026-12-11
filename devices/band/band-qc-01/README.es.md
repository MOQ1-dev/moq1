<!-- translation-of: devices/band/band-qc-01/README.md @ 76472d36a7221c1faa6d7142ea8a5e900894b69d -->
# band-qc-01

[EN](README.md) · [PT](README.pt-BR.md) · ES · [FR](README.fr.md)

traducido del inglés; si difieren, vale el inglés.

una pulsera de actividad sin pantalla, para llevar en la muñeca. la pulsera mide y tu app muestra.
categoría `band`, familia de protocolo `qc-wireless`, fabricante `maker-a`. estimaciones, no médico: [todas las medidas](../../../docs/measures.md).

![band-qc-01, negra, correa de silicona](images/band-front-black-silicone.webp)
![band-qc-01, oro rosa, correa de silicona](images/band-front-rosegold-silicone.webp)
![band-qc-01, negra, correa de nailon](images/band-angle-black-nylon.webp)

![parte inferior: los LED verdes de frecuencia cardíaca y los contactos de carga](images/band-underside-sensors-silicone.webp)
![parte inferior con la correa de nailon](images/band-underside-sensors-nylon.webp)
![band-qc-01, oro rosa, correa de nailon](images/band-angle-rosegold-nylon.webp)

fotos de producto cedidas por el fabricante para uso comercial (ver [docs/assets.md](../../../docs/assets.md)).
la parte inferior muestra los LED verdes del sensor óptico, que se encienden mientras mide.

## qué lleva dentro

| pieza | para qué sirve | confianza |
|---|---|---|
| nordic nRF54L15 | chip de radio bluetooth LE | `vendor-doc` |
| goodix GH3026 | sensor óptico de frecuencia cardíaca y SpO2 | `vendor-doc` |
| ST LSM6DSO | sensor de movimiento de 6 ejes (acelerómetro y giroscopio) | `vendor-doc` |

cada pieza es una afirmación de los documentos del propio fabricante. ninguna está `verified` en
una unidad real. más en [hardware.md](hardware.md).

## qué puedes construir

- un panel de frecuencia cardíaca en vivo para una clase de gimnasio o un entrenador.
- un resumen del sueño: la última noche, la semana, la tendencia.
- un contador de pasos y actividad con tu propia marca.
- un botón "encontrar mi pulsera" que hace vibrar la pulsera.

empieza por la app white-label ([apps/whitelabel-web/](../../../apps/whitelabel-web/)) o por el
SDK generado ([sdk/README.md](../../../sdk/README.md)).

## todas las medidas, y lo que puedes activar o desactivar

frecuencia cardíaca, HRV, SpO2, estrés, pasos, sueño, batería, localizar el dispositivo y ajuste
de hora, más todas las demás medidas que documenta el fabricante (presión arterial, glucosa,
lípidos, ECG, menstruación), cada una marcada como verificada o no verificada y "estimación, no
médico" donde corresponde. las médicas vienen desactivadas por defecto en las apps. la tabla
completa, lo que una app puede activar o desactivar y el aviso:
[docs/measures.md](../../../docs/measures.md).

## estado del twin y de la verificación

| qué | estado |
|---|---|
| twin | habla toda la especificación: 25 comandos que envía la app y 1 informe que envía la pulsera (26 en total). ejecútalo: `uvx --from . moq1 twin band-qc-01`. |
| pulsera real | solo unos pocos comandos están verificados en una pulsera real (2026-12-11: batería, versión de firmware y de hardware, historial de pasos; las peticiones de historial de ritmo cardíaco, HRV, sueño y SpO2 se respondieron y decodificaron, pero sus campos no se comprobaron uno a uno); el ritmo cardíaco en vivo, set_time y la mayoría de los campos no. ver [verification/](verification/). |
| temperatura | desconocida: ninguna fuente documenta sus bytes. mira las lagunas en [protocol.md](protocol.md). |

construye primero sobre el twin. cuando la documentación del protocolo marque un campo como
`unknown`, no dependas de él.

## consigue una

[reservar / avísame](https://moq1.dev/reserve). las reservas abren pronto; este repositorio no
recibe pagos. quien compra debe tener 18 años o más, o hacer el pedido a través de un padre, una
madre o un tutor legal. los tamaños y los pasos están en
[docs/es/ordering.md](../../../docs/es/ordering.md).

## qué hay en esta carpeta

- `device.yaml`: la especificación del protocolo de este dispositivo. hace `extends: qc-wireless`
  y solo añade o sobrescribe lo que difiere de la plataforma.
- `hardware.md`: sensores, batería, radio, certificaciones; lo que no se sabe está marcado como
  desconocido.
- `protocol.md`, `protocol.txt`, `commands/*.md`: generados a partir de la especificación combinada
  por `tools/gen_docs.py`. nunca los edites a mano.
- `SOURCES.md`: todas las fuentes usadas, con enlaces, y dónde discrepan.
- `recordings/`: sesiones de sensores en JSONL.
- `images/`: fotos del producto (webp, tamaño web).
- `README.pt-BR.md`, `README.es.md`, `README.fr.md`: traducciones de esta página.
