#!/usr/bin/env bash
# Arranca Cronoauga en http://localhost:${PORT:-3000} cos datos de PRODUCIÓN (copia local en data/)
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Erro: non se atopa Node.js. Instala Node 24 ou superior (https://nodejs.org)." >&2
  exit 1
fi

NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$NODE_MAJOR" -lt 24 ]; then
  echo "Erro: precísase Node 24 ou superior (tes $(node -v))." >&2
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Instalando dependencias (só a primeira vez)..."
  npm install
fi

echo "Arrancando cos datos de produción en http://localhost:${PORT:-3000}  (Ctrl+C para parar)"
exec npm run start:prod
