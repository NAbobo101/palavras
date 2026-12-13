# Palavras

A party game for the TV ("palavras" is Portuguese for "words"). A sentence is hidden word by word. On their turn, each player asks for a word by its number and then tries to guess the answer. The fewer words revealed, the more points.

- **The TV (Fire TV Stick, Vega OS) is the hub.** It shows the board and is the game server.
- **The phone is the controller.** Scan the QR code on the TV and the page opens in the browser, with nothing to install. The correct answer only shows on the phone of whoever runs the game (the operator).

The game content (themes and questions) is in Brazilian Portuguese.

## How to play

1. Open the **Palavras** app on the TV and scan the QR code with your phone (same Wi-Fi).
2. On the phone: player names (in turn order), theme and number of rounds.
3. On each turn, the player says a number; the operator taps that number; the TV flips the card.
4. The player says their guess out loud. The operator sees the answer and taps **Correct** or **Wrong**.
   - **Correct:** the player earns the current value. A round is worth the number of words in the sentence, and each word revealed after the first one takes away 1 point.
   - **Wrong:** the turn passes and the value drops by 1. A wrong guess with every word showing: nobody scores.
5. After the last round, the TV shows the standings.

**"The TV checks" mode** (chosen on the phone, under "Who checks the guess"): the operator does not see the sentence or the answer, so they can play too. They type what each player answered and the TV says whether it is right. A guess is right if it has more than half of the answer's important words, in any order; accents, case, punctuation and articles/prepositions don't count. "Pedro Cabral" matches "Pedro Álvares Cabral"; "Mar" does not match "Mar Morto"; a word that is not in the answer sinks the guess (you can't guess a list). The rule is in `shared/match.ts`. "Pass" counts as a wrong answer with no guess.

Anyone who scans the QR code while a game is in progress only watches and does not see the answer. If the operator's phone drops, the TV shows a QR code in the corner and the first phone to join takes over.

## Structure

| Folder | What |
|---|---|
| `shared/` | Rules (`game.ts`, a pure reducer), protocol, packs, `GameHost` (operator, reconnection, repeated commands) and sound effects (`sfx.ts`). Runs on the TV, on the PC and in the tests. |
| `phone/` | Controller page (Vite + TypeScript, ~20 KB). The TV serves it from inside the package. |
| `tv/` | TV app (React Native 0.83 for Vega). `tv/websim` runs the same screens in Chrome. |
| `native/hostserver/` | C++ Turbo Module: HTTP + WebSocket server inside the app (port 8090) and `GET /diag`. |
| `devhost/` | Development server: plays the TV's role on the PC, with the same `GameHost`. |
| `packs/` | Question themes in JSON ([format](packs/README.md)). `packs/originais/` keeps the files as they came. |
| `test/` | Node tests (`node --test`). |
| `tools/` | Build and install on the TV, generation of packs, sounds and icon. |

## Development on the PC

```bash
npm install
npm test              # rules, protocol, packs, sound effects
npm run typecheck
npm run phone:build   # phone/dist
npm run dev           # devhost: http://<pc-ip>:8090/ (a real phone or another tab)
npm run tv:sim        # TV screens in Chrome: http://127.0.0.1:5174/ (needs the devhost)
```

## On the TV

The code lives in this repository on Windows. The `ubuntu-dev` Docker container (Vega SDK) only builds.

```bash
bash tools/tv.sh deploy       # sync + build + install and reopen the app (shows /diag)
bash tools/tv.sh build        # build only (the native module only rebuilds if its code changed)
bash tools/tv.sh install
bash tools/tv.sh shot name    # capture the TV screen into tools/shots/
bash tools/tv.sh diag         # app log and state: http://<tv-ip>:8090/diag
```

Long-running and robustness tests against the TV (the PC plays the phone's role). Process memory is reported at `GET /status` and in the `/diag` header:

```bash
node tools/soak.mjs play  --host <tv-ip> --cmds 3000 --csv tools/shots/soak.csv  # games in a loop
node tools/soak.mjs play  --host <tv-ip> --cmds 1400 --pace 1500                 # human pace
node tools/soak.mjs churn --host <tv-ip>   # 500 WS + 2000 GETs + a burst of 40 connections
node tools/soak.mjs stall --host <tv-ip>   # spectator that stops reading
node tools/soak.mjs ghost --host <tv-ip>   # operator that vanishes without closing
node tools/soak.mjs bad   --host <tv-ip>   # malformed messages
```

After editing `packs/`, a `deploy` takes the new themes to the TV (`sync` generates `tv/src/packsIndex.ts` and rejects broken packs).

## Measured behavior that isn't in the documentation

- The TV app (user `app_user`) **can open a port** and accept connections from the local network. The server stays up with the app in the background.
- TV ↔ phone WebSocket: median round trip of 4–5 ms. From a tap on the phone until the new state comes back, median 35 ms, maximum 90 ms over 144 consecutive commands.
- The project's `tv/assets/` folder becomes `/pkg/assets/` on the device (the phone page lives in `/pkg/assets/www`).
- **Calling the sound player blocks the JS thread.** Changing an `AudioPlayer`'s `src` blocked for ~200 ms. With bursts of effects, the system killed the app with "AppNotResponding" (stack in `libkepler_media_player`). Now there is one player per effect, loaded once (play = seek to start + `play()`, up to 11 ms), one effect at a time, 350 ms apart. Cost: +10 MB and +46 threads.
- **Re-rendering on every state during a burst also brings the app down** ("AppNotResponding" in react-native-kepler's JS at ~40 commands/s). The TV re-renders at most every 150 ms.
- **Memory does not grow with play time.** The app starts at ~106 MB RSS. Over the first few hundred plays it climbs to ~187 MB (Hermes and player warm-up) and then stops.
  - In 36 min at human pace (1400 commands, 38 games, 1277 effects), it ended at 170 MB.
  - Threads (89–90) and open files (71) stayed constant; the JS heap went back to 8 MB.
  - Zero failures, median latency of 27 ms.
- **The native player refuses `http://` even on loopback** ("Invalid or insecure URI scheme" in the `MEDIA_PLAYERV2` log), and `play()` hangs with no error in JS. The fix is `[network-traffic-policy.cleartext] allowed-domains` in the manifest; the section name only shows up in the `vpt` strings. With it, a WAV effect plays 20 to 270 ms after the request.
- **An infinitely looping native animation is expensive:** each cycle opens and closes a display client ("Display created/destroy" in the log, 18 times in 12 s). Animations here are finite.
- `console.log` does not output in Release builds: the app log goes to `GET /diag`.
