# Palavras

Jogo de festa para a TV. Uma frase fica escondida palavra por palavra. Na sua vez, cada jogador
pede uma palavra pelo número e, logo em seguida, tenta adivinhar a resposta. Quanto menos palavras
reveladas, mais pontos.

- **A TV (Fire TV Stick, Vega OS) é o centro.** Ela mostra o tabuleiro e é o servidor da partida.
- **O celular é o controle.** Escaneie o QR code da TV e a página abre no navegador, sem instalar
  nada. A resposta certa aparece só no celular de quem conduz o jogo (o operador).

## Como se joga

1. Abra o app **Palavras** na TV e escaneie o QR code com o celular (mesmo Wi-Fi).
2. No celular: nomes dos jogadores (na ordem de jogo), tema e número de rodadas.
3. Na vez de cada um, o jogador diz um número; o operador toca nesse número; a TV vira a carta.
4. O jogador fala o palpite em voz alta. O operador vê a resposta e toca **Acertou** ou **Errou**.
   - **Acertou:** ganha o valor atual. A rodada vale o número de palavras da frase, e cada palavra
     revelada depois da primeira tira 1 ponto.
   - **Errou:** a vez passa e o valor cai 1. Errou com todas as palavras à mostra: ninguém pontua.
5. Depois da última rodada, a TV mostra a classificação.

**Modo "A TV confere"** (escolhido no celular, em "Quem confere o palpite"): o operador não vê a
frase nem a resposta, então também pode jogar. Ele digita o que cada jogador respondeu e a TV diz se
acertou. Acerta quem tiver mais da metade das palavras importantes da resposta, em qualquer ordem;
acento, maiúscula, pontuação e artigos/preposições não contam. "Pedro Cabral" acerta "Pedro Álvares
Cabral"; "Mar" não acerta "Mar Morto"; palavra que não está na resposta derruba o palpite (não dá
para chutar uma lista). Regra em `shared/match.ts`. "Passar a vez" conta como erro sem palpite.

Quem escanear o QR com a partida em andamento só assiste e não vê a resposta. Se o celular do
operador cair, a TV mostra um QR no canto e o primeiro celular que entrar assume.

## Estrutura

| Pasta | O quê |
|---|---|
| `shared/` | Regras (`game.ts`, reducer puro), protocolo, pacotes, `GameHost` (operador, reconexão, comandos repetidos) e efeitos (`sfx.ts`). Roda na TV, no PC e nos testes. |
| `phone/` | Página do controle (Vite + TypeScript, ~20 KB). A TV serve de dentro do pacote. |
| `tv/` | App da TV (React Native 0.83 para Vega). `tv/websim` roda as mesmas telas no Chrome. |
| `native/hostserver/` | Turbo Module C++: servidor HTTP + WebSocket dentro do app (porta 8090) e `GET /diag`. |
| `devhost/` | Servidor de desenvolvimento: faz o papel da TV no PC, com o mesmo `GameHost`. |
| `packs/` | Temas de perguntas em JSON ([formato](packs/README.md)). `packs/originais/` guarda os arquivos como vieram. |
| `test/` | Testes em Node (`node --test`). |
| `tools/` | Build e instalação na TV, geração de pacotes, sons e ícone. |

## Desenvolvimento no PC

```bash
npm install
npm test              # regras, protocolo, pacotes, efeitos
npm run typecheck
npm run phone:build   # phone/dist
npm run dev           # devhost: http://<ip-do-pc>:8090/ (celular de verdade ou outra aba)
npm run tv:sim        # telas da TV no Chrome: http://127.0.0.1:5174/ (precisa do devhost)
```

## Na TV

O código fica neste repositório no Windows. O contêiner Docker `ubuntu-dev` (Vega SDK) só compila.

```bash
bash tools/tv.sh deploy       # sync + build + instala e reabre o app (mostra o /diag)
bash tools/tv.sh build        # só compila (o módulo nativo só recompila se o código dele mudou)
bash tools/tv.sh install
bash tools/tv.sh shot nome    # captura a tela da TV em tools/shots/
bash tools/tv.sh diag         # log e estado do app: http://<ip-da-tv>:8090/diag
```

Testes longos e de robustez contra a TV (o PC faz o papel do celular). A memória do processo
fica em `GET /status` e no cabeçalho do `/diag`:

```bash
node tools/soak.mjs play  --host <ip-da-tv> --cmds 3000 --csv tools/shots/soak.csv  # partidas em laço
node tools/soak.mjs play  --host <ip-da-tv> --cmds 1400 --pace 1500                 # ritmo de gente
node tools/soak.mjs churn --host <ip-da-tv>   # 500 WS + 2000 GETs + rajada de 40 conexões
node tools/soak.mjs stall --host <ip-da-tv>   # espectador que para de ler
node tools/soak.mjs ghost --host <ip-da-tv>   # operador que some sem fechar
node tools/soak.mjs bad   --host <ip-da-tv>   # mensagens malformadas
```

Depois de editar `packs/`, um `deploy` leva os temas novos para a TV (o `sync` gera
`tv/src/packsIndex.ts` e recusa pacote com problema).

## Coisas medidas que não estão na documentação

- O app da TV (usuário `app_user`) **pode abrir porta** e aceitar conexões da rede local. O servidor
  continua de pé com o app em segundo plano.
- WebSocket TV ↔ celular: ida e volta com mediana de 4–5 ms. Do toque no celular até o estado novo
  voltar, mediana de 35 ms, máximo de 90 ms em 144 comandos seguidos.
- A pasta `tv/assets/` do projeto vira `/pkg/assets/` no aparelho (a página do celular fica em
  `/pkg/assets/www`).
- **Chamar o player de som prende o thread do JS.** Trocar o `src` de um `AudioPlayer` prendia
  ~200 ms. Com efeitos em rajada, o sistema matou o app por "AppNotResponding" (pilha no
  `libkepler_media_player`). Agora há um player por efeito, carregado uma vez (tocar = voltar ao
  começo + `play()`, até 11 ms), um efeito por vez, com 350 ms de intervalo. Custo: +10 MB e +46
  threads.
- **Redesenhar a cada estado numa rajada também derruba** ("AppNotResponding" no JS do
  react-native-kepler com ~40 comandos/s). A TV redesenha no máximo a cada 150 ms.
- **Memória não cresce com o tempo de jogo.** O app abre com ~106 MB de RSS. Nas primeiras
  centenas de jogadas sobe até ~187 MB (aquecimento do Hermes e dos players) e depois para.
  - Em 36 min no ritmo de gente (1400 comandos, 38 partidas, 1277 efeitos), terminou em 170 MB.
  - Threads (89–90) e arquivos abertos (71) ficaram constantes; o heap do JS voltou a 8 MB.
  - Zero falhas, latência mediana de 27 ms.
- **O player nativo recusa `http://` até no loopback** ("Invalid or insecure URI scheme" no log
  `MEDIA_PLAYERV2`), e o `play()` fica pendurado sem erro no JS. A liberação é
  `[network-traffic-policy.cleartext] allowed-domains` no manifest; o nome da seção só aparece nas
  strings do `vpt`. Com ela, um efeito WAV toca entre 20 e 270 ms depois do pedido.
- **Animação nativa em laço infinito custa caro:** cada ciclo abre e fecha um cliente de display
  ("Display created/destroy" no log, 18 vezes em 12 s). As animações aqui são finitas.
- `console.log` não sai em Release: o log do app vai para `GET /diag`.
