#!/usr/bin/env bash
# Preserve electron-builder's AppRun and desktop integration, but use a
# static type 2 runtime and publish update metadata for each CPU separately.
set -euo pipefail
version=${1:?missing desktop version}
arch=$(uname -m)
case "$arch" in
  x86_64)
    target=x64
    tool_sha=ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0
    runtime_sha=2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d
    ;;
  aarch64)
    target=arm64
    tool_sha=f0837e7448a0c1e4e650a93bb3e85802546e60654ef287576f46c71c126a9158
    runtime_sha=00cbdfcf917cc6c0ff6d3347d59e0ca1f7f45a6df1a428a0d6d8a78664d87444
    ;;
  *) echo "Unsupported AppImage architecture: $arch" >&2; exit 1 ;;
esac

release="$PWD/src/desktop/release"
input="$release/hoomanjs-desktop-$version-linux-$target.AppImage"
output="hoomanjs-desktop-$version-$arch.AppImage"
update="gh-releases-zsync|vaibhavpandeyvpz|hooman|latest|hoomanjs-desktop-*-$arch.AppImage.zsync"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"

curl -fsSL --retry 3 -o appimagetool "https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-$arch.AppImage"
curl -fsSL --retry 3 -o runtime "https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-$arch"
printf '%s  appimagetool\n%s  runtime\n' "$tool_sha" "$runtime_sha" | sha256sum -c -
chmod +x appimagetool
"$input" --appimage-extract >/dev/null
chmod -R a+rX squashfs-root
ARCH="$arch" ./appimagetool --appimage-extract-and-run --runtime-file "$work/runtime" \
  -u "$update" squashfs-root "$output"
test "$("./$output" --appimage-updateinformation)" = "$update"
test -s "$output.zsync"
grep -aFx "Filename: $output" "$output.zsync"
grep -aFx "URL: $output" "$output.zsync"
mv "$output" "$output.zsync" "$release/"
