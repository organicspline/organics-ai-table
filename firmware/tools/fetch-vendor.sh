#!/usr/bin/env bash
# Fetches the display drivers of Waveshare and LVGL 9.2.0 into firmware/.vendor and applies patches/lvgl-stack.patch.
# Only this commit and only these files. build.sh runs it before every build; when everything is there, it only checks.
set -euo pipefail
export LC_ALL=C
unset CDPATH # cd would print and go somewhere else
url=https://github.com/waveshareteam/ESP32-S3-Touch-LCD-4.3C.git
commit=d3ad4603483d41fe08b2227ba57ebb3cb6b1e027
# SHA-256 over the sorted list of all files with their own SHA-256, see digest(). First as fetched, then with the patch.
fetched_sha256=4e8dcd41213c4d0fdd51c1364be7af7a1ecf8f3817fef58303b3b609a38019f1
patched_sha256=1c7f20d49048926d8b1861050b54348b0c5d5536a522d22e345edac33dcfc425

here="$(cd "$(dirname "$0")/.." && pwd -P)"
vendor="$here/.vendor"
source=examples/esp-idf/12_lvgl_transplant/components
drivers="gpio i2c io_extension rgb_lcd_port touch"
lvgl="CMakeLists.txt Kconfig LICENCE.txt lv_version.h lvgl.h env_support/cmake/esp.cmake env_support/cmake/version.cmake src"

fail() { echo "fetch-vendor: $*" >&2; exit 1; }
# Finder leaves .DS_Store behind. Links would point out of the folder, so there must be none.
digest() {
  [ -z "$(cd "$1" && find . -type l)" ] || { echo "has links"; return; }
  (cd "$1" && find . -type f ! -name .DS_Store -print0 | sort -z | xargs -0 shasum -a 256 | shasum -a 256 | cut -d' ' -f1)
}

if [ -e "$vendor" ]; then
  [ "$(digest "$vendor")" = "$patched_sha256" ] || fail "the files in $vendor are not the expected ones. Nothing was changed or built. Move the folder away and run this again."
  exit 0
fi

command -v git >/dev/null || fail "git is missing. Install it with: xcode-select --install"
unset $(git rev-parse --local-env-vars) # GIT_DIR and the like, for example from a hook, would point to another repository
work="$(mktemp -d "$here/.vendor-new.XXXXXX")"
trap 'rm -rf "$work"' EXIT
trap 'exit 130' INT TERM HUP
echo "Fetching the display drivers from $url" >&2
repo="$work/repo"
# The settings of the user must not change the files.
g() { git -C "$repo" -c core.autocrlf=false -c core.hooksPath=/dev/null -c advice.detachedHead=false "$@"; }
git init -q --template= "$repo"
g remote add origin "$url"
g fetch -q --depth 1 --filter=blob:none origin "$commit" || fail "could not fetch commit $commit from $url"
paths=(/LICENSE "/$source/lvgl_port/*.*")
for name in $drivers; do paths+=("/$source/$name/"); done
for name in $lvgl; do paths+=("/$source/lvgl_port/lvgl__lvgl/$name"); done
g sparse-checkout set --no-cone "${paths[@]}"
g checkout -q "$commit" || fail "could not check out commit $commit"

new="$work/vendor"
mkdir -p "$new/components"
cp "$repo/LICENSE" "$new/LICENSE"
for name in $drivers lvgl_port; do cp -R "$repo/$source/$name" "$new/components/$name"; done
mv "$new/components/lvgl_port/lvgl__lvgl" "$new/components/lvgl"
[ "$(digest "$new")" = "$fetched_sha256" ] || fail "the fetched files are not the expected ones ($(digest "$new")). Nothing was installed."

patch -d "$new" -p1 -s -N -F0 < "$here/patches/lvgl-stack.patch" >&2 || fail "patches/lvgl-stack.patch does not fit. Nothing was installed."
[ "$(digest "$new")" = "$patched_sha256" ] || fail "with patches/lvgl-stack.patch the files are not the expected ones ($(digest "$new")). Nothing was installed."
mkdir "$new/components/lvgl/examples" "$new/components/lvgl/demos" # LVGL names both to the compiler, they stay empty
mv "$new" "$vendor"
