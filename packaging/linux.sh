#!/bin/bash
# Packs Clot into build/Clot-x86_64.AppImage: tools/heavy packaging/linux.sh [BINARY]
# Without BINARY it builds one. Release packages come from Ubuntu 24.04, for its older glibc.
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fetch() {
    curl -fsSL --retry 3 -o "$work/$1" "https://$2/$1"
    echo "$3  $work/$1" | sha256sum -c -
}
fetch linuxdeploy-x86_64.AppImage github.com/linuxdeploy/linuxdeploy/releases/download/1-alpha-20251107-1 c20cd71e3a4e3b80c3483cef793cda3f4e990aca14014d23c544ca3ce1270b4d
fetch runtime-x86_64 github.com/AppImage/type2-runtime/releases/download/20251108 2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d
fetch LICENSE.APACHE raw.githubusercontent.com/gfx-rs/wgpu-native/v29.0.1.1 a6cba85bc92e0cff7a450b1d873c0eaa2e9fc96bf472df0247a26bec77bf3ff9
chmod +x "$work/linuxdeploy-x86_64.AppImage"

app="$work/app"
mkdir -p build "$app/usr/bin" "$app/usr/share/doc/clot/pkg"
if [ $# -gt 0 ]; then
    cp "$1" "$app/usr/bin/clot"
else
    BLOOD_CPU=generic blood build clot.main -o "$app/usr/bin/clot"
fi
# Without a library's headers the build drops the window and still succeeds.
needed="$(readelf -d "$app/usr/bin/clot")"
for lib in wayland-client xkbcommon xcb xcb-randr wgpu_native harfbuzz fontconfig freetype; do
    grep -q "\[lib$lib\.so" <<< "$needed" || { echo "the program was built without $lib" >&2; exit 1; }
done
tools/share "$app/usr/share/clot"
cp LICENSE NOTICE "$work/LICENSE.APACHE" "$app/usr/share/doc/clot/"
cp pkg/LICENSE "$app/usr/share/doc/clot/pkg/"

# These serve only libraries of the system, which load their own copies.
skip=()
for lib in Xau Xdmcp brotlicommon brotlidec bsd bz2 ffi glib-2.0 graphite2 md pcre2-8 png16 xml2; do
    skip+=(--exclude-library "lib$lib.so*")
done
icons=()
for size in 16 24 32 48 64 128 256 512; do icons+=(--icon-file "packaging/icons/clot-$size.png"); done
# The strip inside linuxdeploy is too old for the program's .relr.dyn section.
TMPDIR="$work" NO_STRIP=1 APPIMAGE_EXTRACT_AND_RUN=1 LDAI_RUNTIME_FILE="$work/runtime-x86_64" LDAI_OUTPUT=build/Clot-x86_64.AppImage \
    LD_LIBRARY_PATH="$PWD/build/toolchain/lib" \
    "$work/linuxdeploy-x86_64.AppImage" --appdir "$app" --executable "$app/usr/bin/clot" --custom-apprun packaging/AppRun \
    --desktop-file packaging/clot.desktop --icon-file packaging/clot.svg "${icons[@]}" \
    --icon-filename clot "${skip[@]}" --output appimage
