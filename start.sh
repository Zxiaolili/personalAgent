#!/usr/bin/env bash
# Personal Agent 一键启动（开发模式：热重载 + 自动读取 .env）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

if ! command -v node >/dev/null 2>&1; then
  echo "未找到 node，请先安装 Node.js: https://nodejs.org/"
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "未找到 npm"
  exit 1
fi

if [[ ! -d node_modules ]]; then
  echo "首次运行，正在安装依赖…"
  npm install
fi

MODE="${1:-dev}"
case "$MODE" in
  dev)
    echo "启动开发服务（Ctrl+C 停止）→ http://127.0.0.1:${PORT:-8787}/"
    exec npm run dev
    ;;
  prod)
    echo "编译并启动生产模式…"
    npm run build
    echo "→ http://127.0.0.1:${PORT:-8787}/"
    exec npm start
    ;;
  *)
    echo "用法: $0 [dev|prod]"
    echo "  dev  (默认)  tsx 热重载"
    echo "  prod         先 tsc 再 node dist"
    exit 1
    ;;
esac
