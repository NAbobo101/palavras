#!/bin/bash
# Roda DENTRO do contêiner ubuntu-dev, em ~/palavras (espelho do repo, mandado por tools/tv.sh).
#
#   bash tools/container-build.sh build    compila o módulo nativo (se mudou) e o app; confere o .vpkg
#   bash tools/container-build.sh install  acha a TV, instala, reabre o app e mostra o /diag
#   bash tools/container-build.sh shot [nome]  captura a tela da TV (imprime o caminho do PNG)
#
# Lições do projeto Jellyfin: nunca confiar em "grep error" para saber se o build passou (falha do
# Metro não casa e o .vpkg antigo fica); por isso o timestamp do .vpkg é conferido.
set -uo pipefail
source ~/vega/env

R=~/palavras
TGZ=amazon-devices-hostserver-0.1.0.tgz
VPKG=build/armv7-release/palavras_armv7.vpkg
APP=com.joao.palavras.main
PORT=8090

die() { echo "ERRO: $*" >&2; exit 1; }

build_native() {
  cd "$R/native/hostserver" || die "sem native/hostserver"
  if [ -f "$TGZ" ] && [ -z "$(find kepler src CMakeLists.txt package.json -type f -newer "$TGZ" -print -quit)" ]; then
    echo "módulo nativo: sem mudança"
    return 1
  fi
  [ -d node_modules ] || npm install --no-audit --no-fund >/tmp/palavras-native-npm.log 2>&1 || die "npm install do módulo (ver /tmp/palavras-native-npm.log)"
  echo "módulo nativo: compilando (aarch64, armv7, x86_64)..."
  npm run build >/tmp/palavras-native.log 2>&1 || { grep -nE "error|Error" /tmp/palavras-native.log | head -20; die "build do módulo (ver /tmp/palavras-native.log)"; }
  rm -f "$TGZ"
  npm pack --ignore-scripts >/dev/null 2>&1 || die "npm pack do módulo"
  echo "módulo nativo: $TGZ gerado"
  return 0
}

build_app() {
  local newmod=$1
  cd "$R/tv" || die "sem tv/"
  if [ ! -d node_modules ]; then
    echo "app: npm install..."
    npm install --no-audit --no-fund >/tmp/palavras-tv-npm.log 2>&1 || die "npm install do app (ver /tmp/palavras-tv-npm.log)"
  elif [ "$newmod" = 1 ]; then
    # Mesmo nome de arquivo com conteúdo novo: instalar de novo atualiza a integridade no lock.
    npm install --no-audit --no-fund "../native/hostserver/$TGZ" >/tmp/palavras-tv-npm.log 2>&1 || die "reinstalar o módulo no app"
  fi
  echo "app: typecheck..."
  npx tsc --noEmit -p tsconfig.json || die "typecheck do app"
  local before after
  # Compara "diferente", não "mais novo": o relógio do contêiner já voltou no tempo (Docker
  # Desktop depois de suspender o PC), e um .vpkg com data "no futuro" parecia não ter mudado.
  before=$(stat -c %Y "$VPKG" 2>/dev/null || echo 0)
  echo "app: build Release..."
  npm run build:release >/tmp/palavras-tv.log 2>&1 || { grep -nE "error|Error" /tmp/palavras-tv.log | head -20; die "build do app (ver /tmp/palavras-tv.log)"; }
  after=$(stat -c %Y "$VPKG" 2>/dev/null || echo 0)
  # "Diferente", não "mais novo": o relógio do contêiner já voltou no tempo (Docker Desktop
  # depois de suspender o PC), e um .vpkg com data "no futuro" parecia não ter mudado.
  [ "$after" -ne "$before" ] || die "o .vpkg não mudou: o build falhou sem avisar (ver /tmp/palavras-tv.log)"
  echo "app: $VPKG ($(du -h "$VPKG" | cut -f1), $(date -d @"$after" +%H:%M:%S))"
}

tv_ip() {
  timeout 30 vega device list 2>/dev/null | grep -ao "[0-9.]*:5555" | head -1 | cut -d: -f1
}

install_app() {
  cd "$R/tv" || die "sem tv/"
  [ -f "$VPKG" ] || die "sem $VPKG: rode build antes"
  bash ~/connect-tv.sh >/dev/null || die "TV não encontrada (porta 5555)"
  local ip
  ip=$(tv_ip)
  echo "TV em $ip"
  timeout 180 vega device install-app --packagePath "$VPKG" 2>&1 | tail -1
  timeout 60 vega device terminate-app --appName "$APP" >/dev/null 2>&1
  timeout 100 vega device launch-app --appName "$APP" 2>&1 | tail -1
  for _ in $(seq 1 20); do
    curl -s -m 2 "http://$ip:$PORT/diag" >/tmp/palavras-diag.txt 2>/dev/null && [ -s /tmp/palavras-diag.txt ] && break
    sleep 1
  done
  echo "--- http://$ip:$PORT/diag"
  head -c 1500 /tmp/palavras-diag.txt
  echo
}

# Captura: o aparelho grava em /data (o /tmp dele não aguenta o buffer de 1080p) e manda por curl
# ao receptor deste contêiner, pelo túnel 8099 (vega device copy-from não lê /data).
shot() {
  local name=${1:-tela}
  mkdir -p /tmp/palavras-shots
  if ! curl -s -m 2 http://127.0.0.1:8099/ping >/dev/null 2>&1; then
    nohup setsid node "$R/tools/shot-receiver.mjs" >/tmp/palavras-shot-receiver.log 2>&1 &
    sleep 1
  fi
  timeout 90 vega device start-port-forwarding -p 8099 -f false >/dev/null 2>&1
  local before after
  before=$(ls -t /tmp/palavras-shots/*.png 2>/dev/null | head -1)
  timeout 60 vega device run-cmd --command \
    "gwsi-tool-screenshooter /data/pl.png >/dev/null 2>&1; curl -s -X POST --data-binary @/data/pl.png http://127.0.0.1:8099/shot?n=$name; rm -f /data/pl.png" \
    >/dev/null 2>&1
  after=$(ls -t /tmp/palavras-shots/*.png 2>/dev/null | head -1)
  [ -n "$after" ] && [ "$after" != "$before" ] || die "nenhuma captura chegou (receptor e túnel 8099 de pé?)"
  echo "$after"
}

case "${1:-}" in
  build)
    if build_native; then build_app 1; else build_app 0; fi
    ;;
  install) install_app ;;
  shot) shot "${2:-tela}" ;;
  *) die "uso: container-build.sh build|install|shot [nome]" ;;
esac
