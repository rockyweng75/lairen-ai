#!/bin/bash
# Claude Code 雲端環境 Setup script：貼到環境設定的「Setup script」欄位
set -u
if ! command -v dotnet >/dev/null 2>&1; then
  curl -sSL https://dot.net/v1/dotnet-install.sh -o /tmp/dotnet-install.sh \
    && bash /tmp/dotnet-install.sh --channel 8.0 --install-dir /usr/share/dotnet \
    && ln -sf /usr/share/dotnet/dotnet /usr/local/bin/dotnet || true
fi
dotnet tool install --global dotnet-ef >/dev/null 2>&1 || true
echo 'export PATH="$PATH:/root/.dotnet/tools"' >> /root/.bashrc
exit 0
