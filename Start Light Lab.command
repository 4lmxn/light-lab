#!/bin/zsh
cd "${0:A:h}"
if /usr/bin/curl -fsS http://localhost:8765/ >/dev/null 2>&1; then
  open http://localhost:8765/
else
  python3 server.py --open
fi
