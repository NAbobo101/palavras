#!/bin/bash
# Do Windows (Git Bash) para a TV. O repositório fica no Windows; o contêiner ubuntu-dev só compila.
#
#   bash tools/tv.sh sync      monta a página do celular, gera os pacotes e copia o repo para o contêiner
#   bash tools/tv.sh build     sync + compila no contêiner (módulo nativo se mudou, app, confere o .vpkg)
#   bash tools/tv.sh install   instala na TV, reabre o app e mostra o /diag
#   bash tools/tv.sh deploy    build + install
#   bash tools/tv.sh shot [nome]   captura a tela da TV e traz para tools/shots/ (fora do git)
#   bash tools/tv.sh diag      log e estado do app na TV (GET http://<tv>:8090/diag)
set -euo pipefail
export MSYS_NO_PATHCONV=1

ROOT=$(cd "$(dirname "$0")/.." && pwd)
C=ubuntu-dev
DEST=/home/dev/palavras

in_container() { docker exec -u dev "$C" bash -lc "cd $DEST && $*"; }

sync() {
  cd "$ROOT"
  npm run --silent phone:build >/dev/null
  node tools/gen-packs.ts
  docker exec -u dev "$C" mkdir -p "$DEST"
  # Apaga o código do espelho antes de copiar, para não sobrar arquivo removido ou movido.
  # node_modules, build e o .tgz do módulo nativo ficam (o tar preserva as datas, então o
  # módulo só recompila se o código dele mudou de verdade).
  in_container "rm -rf shared packs test tools devhost phone/src phone/public phone/dist tv/src tv/websim native/hostserver/src native/hostserver/kepler"
  # Arquivos do git (inclusive os novos ainda não commitados) + os gerados que o build precisa.
  { git ls-files --cached --others --exclude-standard; echo tv/src/packsIndex.ts; find phone/dist -type f; } |
    # Arquivo apagado mas ainda no índice do git fica de fora (o tar falharia nele).
    sort -u | while IFS= read -r f; do [ -e "$f" ] && echo "$f"; done |
    tar cf - -T - | docker exec -i -u dev "$C" tar xf - -C "$DEST"
  in_container "rm -rf tv/assets/www && mkdir -p tv/assets && cp -r phone/dist tv/assets/www"
  echo "sincronizado: $(git rev-parse --short HEAD)$(git diff --quiet HEAD -- . 2>/dev/null || echo ' + mudanças locais')"
}

case "${1:-}" in
  sync) sync ;;
  build) sync && in_container "bash tools/container-build.sh build" ;;
  install) in_container "bash tools/container-build.sh install" ;;
  deploy) sync && in_container "bash tools/container-build.sh build && bash tools/container-build.sh install" ;;
  shot)
    path=$(in_container "bash tools/container-build.sh shot ${2:-tela}" | tail -1)
    mkdir -p "$ROOT/tools/shots"
    # Com MSYS_NO_PATHCONV o docker recebe /c/Users/... literal: converter para C:\Users\...
    docker cp "$C:$path" "$(cygpath -w "$ROOT/tools/shots")"
    echo "$ROOT/tools/shots/$(basename "$path")"
    ;;
  diag)
    ip=$(docker exec -u dev "$C" bash -lc "source ~/vega/env; timeout 30 vega device list 2>/dev/null | grep -ao '[0-9.]*:5555' | head -1 | cut -d: -f1")
    curl -s -m 5 "http://$ip:8090/diag"
    ;;
  *) echo "uso: tools/tv.sh sync|build|install|deploy|shot [nome]|diag" >&2; exit 1 ;;
esac
