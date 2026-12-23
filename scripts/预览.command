#!/bin/zsh
set -eu
cd "$(dirname "$0")/../frontend"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
origin="http://127.0.0.1:3212"
if curl --noproxy '*' --connect-timeout 1 --max-time 2 -fs "$origin/__preview/status" | grep -q 'ExamMaster-local-only'; then
  open "$origin/__preview/"
  exit 0
fi
if ! command -v node >/dev/null; then
  echo "请先安装 Node.js 22 或更高版本。"
  exit 1
fi
echo "正在准备 Exam Master 的本机预览。浏览器打开后请保留这个窗口，按 Control + C 可结束。"
exec node preview/server.mjs --open
