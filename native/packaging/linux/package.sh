#!/usr/bin/env bash
set -euo pipefail

out="${1:?Specify the output directory}"
exe="${2:?Specify the tested executable}"
app="ntk-api-tester"
version="0.2.0~preview1"
label="NTK-API-Tester-Linux-x86_64"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
png="$here/../../assets/ntk-emerald-key.png"
test -f "$png"
test "$(dpkg --print-architecture)" = amd64
mkdir -p "$out"
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
portable="$scratch/$label-Portable"
deb="$scratch/deb"
install -Dm0755 "$exe" "$portable/NTK API Tester"
strip "$portable/NTK API Tester"
# Declare the executable's actual minimum GNU C library, not the build host guess.
min_glibc="$(objdump -T "$portable/NTK API Tester" | grep -oE 'GLIBC_[0-9]+([.][0-9]+)+' | cut -d_ -f2 | sort -Vu | tail -n 1)"
test -n "$min_glibc"
: > "$portable/portable.flag"
install -m0644 "$here/README.txt" "$portable/README.txt"
tar -C "$scratch" -czf "$out/$label-Portable.tar.gz" "$label-Portable"

install -Dm0755 "$portable/NTK API Tester" "$deb/usr/bin/$app"
install -Dm0644 "$png" "$deb/usr/share/icons/hicolor/256x256/apps/$app.png"
install -Dm0644 "$here/README.txt" "$deb/usr/share/doc/$app/README"
install -d -m0755 "$deb/DEBIAN" "$deb/usr/share/applications"
cat >"$deb/usr/share/applications/$app.desktop" <<'MENU'
[Desktop Entry]
Type=Application
Name=NTK API Tester
Comment=Manage and check API keys privately
Exec=ntk-api-tester
Icon=ntk-api-tester
Terminal=false
Categories=Development;Utility;
MENU
cat >"$deb/DEBIAN/control" <<MENU
Package: $app
Version: $version
Architecture: amd64
Maintainer: NTK
Section: utils
Priority: optional
Depends: libc6 (>= $min_glibc), libgcc-s1, libssl3t64, ca-certificates, libfontconfig1, fonts-dejavu-core, libwayland-client0, libwayland-cursor0, libxkbcommon0, libx11-6, libx11-xcb1, libxcursor1, libxkbcommon-x11-0, libxcb-render0, libxcb-shm0, libsecret-tools, coreutils, zenity
Recommends: gnome-keyring
Description: Private desktop workspace for organizing and checking API keys
 Native preview with offline projects, practice, local history, and read-only provider checks.
MENU
chmod 0644 "$deb/DEBIAN/control" "$deb/usr/share/applications/$app.desktop"
dpkg-deb -Zgzip -z6 --root-owner-group --build "$deb" "$out/${app}_${version}_amd64.deb"
(cd "$out" && sha256sum -- "$label-Portable.tar.gz" "${app}_${version}_amd64.deb" > SHA256SUMS)

