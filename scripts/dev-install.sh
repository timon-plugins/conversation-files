#!/bin/sh
# Installs this plugin into the dev Timon instance of the mission-tags plugin
# (same account, same missions). NOT shipped.
#
# It never starts a daemon: run `sh ../mission-tags/scripts/dev-instance.sh start`
# in a terminal of its own first. It never touches the main instance: it
# refuses ~/.timon (and anything under it or linking to it) and the main ports.
#
#   scripts/dev-install.sh           `timon plugin add` of this folder into the dev instance
#   scripts/dev-install.sh check     `timon plugin check` of this folder against it
#   scripts/dev-install.sh env       print the variables to export in a terminal
#
# Override with CONVERSATION_FILES_DEV_HOME and CONVERSATION_FILES_DEV_PORT.
set -eu

DEV_HOME="${CONVERSATION_FILES_DEV_HOME:-$HOME/.timon-dev/mission-tags}"
DEV_PORT="${CONVERSATION_FILES_DEV_PORT:-3210}"
PLUGIN_DIR="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"

# Physical path of $1, even when it does not exist yet: its nearest existing
# ancestor with links resolved, the missing part appended.
physical() {
  p="$1"; rest=""
  while [ ! -d "$p" ]; do
    rest="/$(basename -- "$p")$rest"
    p="$(dirname -- "$p")"
  done
  printf '%s%s\n' "$(CDPATH= cd -P -- "$p" && pwd -P)" "$rest"
}

refuse_home() { echo "refused: $DEV_HOME is the main Timon home" >&2; exit 64; }
case "/$DEV_HOME/" in */../*) echo "refused: $DEV_HOME contains '..'" >&2; exit 64 ;; esac
MAIN_REAL="$(physical "$HOME/.timon")"
for h in "$DEV_HOME" "$(physical "$DEV_HOME")"; do
  case "$h" in
    "$HOME/.timon"|"$HOME/.timon/"*|"$MAIN_REAL"|"$MAIN_REAL/"*) refuse_home ;;
  esac
done
# 3010 and 3110 are the main instance's daemon and app ports (daemon.listen.port, app.listen.port).
case "$DEV_PORT" in 3010|3110) echo "refused: $DEV_PORT is a port of the main Timon instance" >&2; exit 64 ;; esac

[ -f "$DEV_HOME/timon.config.json" ] || {
  echo "no dev instance in $DEV_HOME: run 'sh ../mission-tags/scripts/dev-instance.sh init' first" >&2
  exit 64
}

cmd="${1:-install}"
case "$cmd" in
  install)
    TIMON_HOME="$DEV_HOME" TIMON_API="http://127.0.0.1:$DEV_PORT" timon plugin add "$PLUGIN_DIR" --yes
    ;;
  check)
    shift
    TIMON_HOME="$DEV_HOME" TIMON_API="http://127.0.0.1:$DEV_PORT" timon plugin check "$PLUGIN_DIR" "$@"
    ;;
  env)
    echo "export TIMON_HOME=\"$DEV_HOME\""
    echo "export TIMON_API=\"http://127.0.0.1:$DEV_PORT\""
    ;;
  *)
    echo "usage: $0 [install|check|env]" >&2
    exit 64
    ;;
esac
