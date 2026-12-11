<!-- translation-of: devices/band/band-qc-01/README.md @ 76472d36a7221c1faa6d7142ea8a5e900894b69d -->
# band-qc-01

[EN](README.md) · PT · [ES](README.es.md) · [FR](README.fr.md)

traduzido do inglês; se houver diferença, vale o inglês.

uma pulseira de atividade sem tela, para usar no pulso. ela mede, o seu app mostra. categoria
`band`, família de protocolo `qc-wireless`, fabricante `maker-a`. estimativas, não médico: [todas as medidas](../../../docs/measures.md).

![band-qc-01, preta, pulseira de silicone](images/band-front-black-silicone.webp)
![band-qc-01, ouro rosé, pulseira de silicone](images/band-front-rosegold-silicone.webp)
![band-qc-01, preta, pulseira de nylon](images/band-angle-black-nylon.webp)

![parte de baixo: os LEDs verdes de frequência cardíaca e os contatos de carga](images/band-underside-sensors-silicone.webp)
![parte de baixo com a pulseira de nylon](images/band-underside-sensors-nylon.webp)
![band-qc-01, ouro rosé, pulseira de nylon](images/band-angle-rosegold-nylon.webp)

fotos de produto cedidas pelo fabricante para uso comercial (veja [docs/assets.md](../../../docs/assets.md)).
a parte de baixo mostra os LEDs verdes do sensor óptico, que acendem enquanto ele mede.

## o que tem dentro

| peça | para que serve | confiança |
|---|---|---|
| nordic nRF54L15 | chip de rádio bluetooth LE | `vendor-doc` |
| goodix GH3026 | sensor óptico de frequência cardíaca e SpO2 | `vendor-doc` |
| ST LSM6DSO | sensor de movimento de 6 eixos (acelerômetro e giroscópio) | `vendor-doc` |

cada peça é uma afirmação dos documentos do próprio fabricante. nenhuma foi `verified` em uma
unidade real. mais em [hardware.md](hardware.md).

## o que você pode construir

- um painel de frequência cardíaca ao vivo para uma aula de academia ou um treinador.
- um resumo do sono: a última noite, a semana, a tendência.
- um contador de passos e atividade com a sua própria marca.
- um botão "achar a minha pulseira" que faz a pulseira vibrar.

comece pelo app white-label ([apps/whitelabel-web/](../../../apps/whitelabel-web/)) ou pelo SDK
gerado ([sdk/README.md](../../../sdk/README.md)).

## todas as medidas, e o que você pode ligar ou desligar

frequência cardíaca, HRV, SpO2, estresse, passos, sono, bateria, localizar o dispositivo e acerto
de hora, mais todas as outras medidas que o fabricante documenta (pressão arterial, glicemia,
lipídios, ECG, menstruação), cada uma marcada como verificada ou não verificada e "estimativa, não
médico" onde se aplica. as médicas vêm desligadas por padrão nos apps. a tabela completa, o que um
app pode ligar ou desligar e o aviso: [docs/measures.md](../../../docs/measures.md).

## estado do twin e da verificação

| o quê | estado |
|---|---|
| twin | fala a especificação inteira: 25 comandos que o app envia e 1 relatório que a pulseira envia (26 no total). rode: `uvx --from . moq1 twin band-qc-01`. |
| pulseira real | só alguns comandos foram verificados em uma pulseira real (2026-12-11: bateria, versão de firmware e de hardware, histórico de passos; os pedidos de histórico de frequência cardíaca, HRV, sono e SpO2 foram respondidos e decodificados, mas os campos não foram conferidos um a um); a frequência cardíaca ao vivo, set_time e a maioria dos campos não. veja [verification/](verification/). |
| temperatura | desconhecida: nenhuma fonte documenta os bytes. veja as lacunas em [protocol.md](protocol.md). |

construa primeiro em cima do twin. quando a documentação do protocolo marcar um campo como
`unknown`, não dependa dele.

## conseguir uma

[reservar / avise-me](https://moq1.dev/reserve). as reservas abrem em breve; este repositório não
recebe pagamentos. quem compra precisa ter 18 anos ou mais, ou pedir por meio de um pai, mãe ou
responsável legal. tamanhos e etapas estão em [docs/pt-BR/ordering.md](../../../docs/pt-BR/ordering.md).

## o que há nesta pasta

- `device.yaml`: a especificação do protocolo deste dispositivo. ele faz `extends: qc-wireless` e
  só adiciona ou sobrescreve o que difere da plataforma.
- `hardware.md`: sensores, bateria, rádio, certificações; o que não se sabe está marcado como
  desconhecido.
- `protocol.md`, `protocol.txt`, `commands/*.md`: gerados a partir da especificação combinada por
  `tools/gen_docs.py`. nunca edite à mão.
- `SOURCES.md`: todas as fontes usadas, com links, e onde elas discordam.
- `recordings/`: sessões de sensores em JSONL.
- `images/`: fotos do produto (webp, tamanho para a web).
- `README.pt-BR.md`, `README.es.md`, `README.fr.md`: traduções desta página.
