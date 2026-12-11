<!-- translation-of: devices/ring/ring-qc-01/README.md @ 76472d36a7221c1faa6d7142ea8a5e900894b69d -->
# ring-qc-01

[EN](README.md) · PT · [ES](README.es.md) · [FR](README.fr.md)

traduzido do inglês; se houver diferença, vale o inglês.

um anel inteligente, para usar no dedo. ele mede, o seu app mostra. categoria `ring`, família de
protocolo `qc-wireless`, fabricante `maker-a`. estimativas, não médico: [todas as medidas](../../../docs/measures.md).

![foto em breve](photo-placeholder.svg)

as fotos estão a caminho. a caixa cinza é um espaço reservado.

## o que tem dentro

| peça | para que serve | confiança |
|---|---|---|
| chip de rádio | bluetooth LE | `unknown` (peça desconhecida) |
| sensor óptico | frequência cardíaca e SpO2 | `unknown` (peça desconhecida) |
| sensor de movimento | controle por toque e gesto | `unknown` (peça desconhecida) |
| sensor de temperatura | temperatura da pele | `unknown` (peça desconhecida) |

nenhuma fonte que temos nomeia os chips do anel, então nenhuma peça é listada. os tamanhos do anel
também não são conhecidos. mais em [hardware.md](hardware.md).

## um segundo dispositivo em horas

este anel compartilha a família de protocolo bluetooth com a pulseira, então a especificação dele
só acrescenta o que muda: controle por toque e gesto, uma consulta de recursos e a temperatura da
pele. todo o resto (acerto de hora, bateria, frequência cardíaca, passos, localizar o dispositivo,
os históricos) vem de `qc-wireless`. abra [device.yaml](device.yaml) para ver como é curto.

## o que você pode construir

- um painel ao vivo de frequência cardíaca e temperatura da pele para um treinador ou um programa
  de bem-estar.
- um resumo do sono: a última noite, a semana, a tendência.
- um contador de passos e atividade com a sua própria marca.
- uma tela de ajustes de toque e gesto (o que faz um toque ou um movimento, com que força).
- um botão "achar o meu anel".

comece pelo app white-label ([apps/whitelabel-web/](../../../apps/whitelabel-web/)) ou pelo SDK
gerado ([sdk/README.md](../../../sdk/README.md)).

## todas as medidas, e o que você pode ligar ou desligar

frequência cardíaca, HRV, SpO2, estresse, passos, sono, temperatura da pele, bateria, localizar o
dispositivo e acerto de hora, mais o controle por toque e todas as outras medidas que o fabricante
documenta (pressão arterial, glicemia, lipídios, ECG, menstruação), cada uma marcada como
verificada ou não verificada e "estimativa, não médico" onde se aplica. as médicas vêm desligadas
por padrão nos apps. a tabela completa, o que um app pode ligar ou desligar e o aviso:
[docs/measures.md](../../../docs/measures.md).

## estado do twin e da verificação

| o quê | estado |
|---|---|
| twin | fala a especificação inteira: 28 comandos que o app envia e 1 relatório que o anel envia (29 no total). rode: `uvx --from . moq1 twin ring-qc-01`. |
| anel real | só alguns comandos foram verificados em um anel real (2026-12-11: versão de firmware e de hardware, o pedido de histórico de passos; os pedidos de histórico de frequência cardíaca, HRV, sono, SpO2 e temperatura, controle por toque e recursos do dispositivo foram respondidos e decodificados, mas os campos não foram conferidos um a um); a frequência cardíaca ao vivo, a bateria, set_time e a maioria dos campos não. veja [verification/](verification/). |
| temperatura da pele | a escala do valor bruto é desconhecida: as fontes discordam. veja as lacunas em [protocol.md](protocol.md). |
| controle por toque | os formatos vêm do guia e da biblioteca do fabricante; as respostas do twin a uma escrita são um palpite. |
| histórico de sono, SpO2 e HRV | herdados da plataforma. o guia do anel não os menciona, então um anel real pode não responder. |

construa primeiro em cima do twin. quando a documentação do protocolo marcar um campo como
`unknown`, não dependa dele.

## conseguir um

[reservar / avise-me](https://moq1.dev/reserve). as reservas abrem em breve; este repositório não
recebe pagamentos. quem compra precisa ter 18 anos ou mais, ou pedir por meio de um pai, mãe ou
responsável legal. tamanhos e etapas estão em [docs/pt-BR/ordering.md](../../../docs/pt-BR/ordering.md).

## o que há nesta pasta

- `device.yaml`: a especificação do protocolo deste dispositivo. ele faz `extends: qc-wireless` e
  só adiciona ou sobrescreve o que difere da plataforma.
- `hardware.md`: sensores, bateria, rádio; o que não se sabe está marcado como desconhecido.
- `protocol.md`, `protocol.txt`, `commands/*.md`: gerados a partir da especificação combinada por
  `tools/gen_docs.py`. nunca edite à mão.
- `SOURCES.md`: todas as fontes usadas, com links, e onde elas discordam.
- `recordings/`: uma sessão de sensores sintética em JSONL.
- `photo-placeholder.svg`: um espaço reservado simples até haver fotos de verdade.
- `README.pt-BR.md`, `README.es.md`, `README.fr.md`: traduções desta página.
