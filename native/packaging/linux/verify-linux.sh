#!/usr/bin/env bash
# Run only with an explicitly chosen temporary fixture directory.
set -euo pipefail
bin="$(realpath "${1:?Specify the application executable}")"
work="$(mktemp -d -t ntk-api-tester-qa.XXXXXXXX)"
trap 'rm -rf -- "$work"' EXIT
chmod 0700 "$work"
export HOME="$work/home" XDG_CONFIG_HOME="$work/config" XDG_DATA_HOME="$work/data" XDG_CACHE_HOME="$work/cache" XDG_RUNTIME_DIR="$work/runtime"
mkdir -m 0700 "$HOME" "$XDG_CONFIG_HOME" "$XDG_DATA_HOME" "$XDG_CACHE_HOME" "$XDG_RUNTIME_DIR"
unset WAYLAND_DISPLAY
dbus-run-session -- bash -c '
  set -euo pipefail
  printf %s ntk-disposable-fixture-passphrase | gnome-keyring-daemon --unlock --components=secrets
  printf %s ntk-disposable-test-value | secret-tool store --label="NTK isolated QA check" ntk-qa fixture
  test "$(secret-tool lookup ntk-qa fixture)" = ntk-disposable-test-value
  secret-tool clear ntk-qa fixture
  export SLINT_BACKEND=winit-software
  xvfb-run -a "$1" --verify-preview
  if [[ "${2:-}" == "--launch" ]]; then
    xvfb-run -a bash -c '\''
      set -euo pipefail
      "$1" &
      app_pid=$!
      trap "kill $app_pid 2>/dev/null || true; wait $app_pid 2>/dev/null || true" EXIT
      for _ in {1..30}; do
        if xdotool search --onlyvisible --pid "$app_pid" >/dev/null 2>&1; then
          echo "Actual Linux application window launched."
          exit 0
        fi
        kill -0 "$app_pid" 2>/dev/null || { echo "Application exited before opening a window."; exit 1; }
        sleep .4
      done
      echo "No application window found."
      exit 2
    '\'' _ "$1"
  fi
' _ "$bin" "${2:-}"

