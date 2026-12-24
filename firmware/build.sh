#!/usr/bin/env bash
# Builds the firmware yourself. Needs ESP-IDF v5.5.x, with its folder in IDF_PATH. Without it: node bridge/table.mjs flash
#   ./build.sh build                             into build/public
#   ./build.sh image                             the same, and one file for: node bridge/table.mjs flash --image <file>
#   ./build.sh -p /dev/cu.usbmodemXXXX flash     straight to the display, WITHOUT a backup and without asking. Quit the app first.
#   ./build.sh debug ...                         test build with screenshots and simulated taps, into a folder of its own
# With ORGANICS_EXTRA_LOOKS=<file> it also has the figures of this file, see looks/looks.py. Set it for flashing too.
set -euo pipefail
unset CDPATH # cd would print and go somewhere else
here="$(cd "$(dirname "$0")" && pwd -P)"
extra="${ORGANICS_EXTRA_LOOKS:-}"
unset ORGANICS_LOOKS_H ORGANICS_DEBUG
if [ -n "$extra" ]; then
  [ -r "$extra" ] || { echo "ORGANICS_EXTRA_LOOKS: cannot read $extra" >&2; exit 1; }
  extra="$(cd "$(dirname "$extra")" && pwd)/$(basename "$extra")"
fi

idf="${IDF_PATH:-}"
[ -z "$idf" ] || idf="$(cd "$idf" 2>/dev/null && pwd || echo "$idf")" # the whole path, without a slash at the end
version="$(sed -nE 's/^set\(IDF_VERSION_(MAJOR|MINOR) ([0-9]+)\).*/\2/p' "$idf/tools/cmake/version.cmake" 2>/dev/null | paste -sd. - || true)"
if [ -z "$idf" ] || [ "$version" != 5.5 ]; then
  if [ -z "$idf" ]; then echo "IDF_PATH is not set." >&2
  elif [ -z "$version" ]; then echo "There is no ESP-IDF in IDF_PATH: $idf" >&2
  else echo "ESP-IDF in IDF_PATH is v$version, but this needs v5.5.x: $idf" >&2; fi
  echo "Install ESP-IDF v5.5.5 and name its folder: IDF_PATH=<folder> $0 build" >&2
  echo "https://docs.espressif.com/projects/esp-idf/en/v5.5.5/esp32s3/get-started/index.html" >&2
  exit 1
fi
"$here/tools/fetch-vendor.sh"

export IDF_COMPONENT_MANAGER=0   # load nothing from the network
unset PYTHONPATH
export IDF_PATH="$idf"
. "$idf/export.sh" >/dev/null
cd "$here"
name=public
[ -z "$extra" ] || name=extra   # a folder of its own, so nothing of it gets into a public build
debug=()
if [ "${1:-}" = debug ]; then
  shift
  name="$name-debug"
  export ORGANICS_DEBUG=1
  debug=(-D "SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.debug")
fi
out="$here/build/$name"
if [ -n "$extra" ]; then
  mkdir -p "$out"
  python3 looks/looks.py --extra "$extra" > "$out/looks.new"
  mv "$out/looks.new" "$out/looks.h"
  export ORGANICS_LOOKS_H="$out/looks.h"
fi
image=
if [ "${1:-}" = image ]; then
  shift
  image="$out/organics-ai-table.bin"
  set -- "$@" build merge-bin -o "$image"
fi
[ -z "$image" ] || rm -f "$image"
idf.py -B "$out" -D SDKCONFIG="$out/sdkconfig" ${debug[@]+"${debug[@]}"} "$@"

# What others get must not name this Mac or its user.
for bin in "$out"/*.bin "$out"/bootloader/*.bin "$out"/partition_table/*.bin; do
  [ -f "$bin" ] || continue
  for private in "${HOME%/}" "$here" "$idf"; do
    if LC_ALL=C grep -aqF -- "$private/" "$bin"; then echo "This file contains the path $private, do not pass it on: $bin" >&2; exit 1; fi
  done
  if LC_ALL=C grep -aqE '/(Users|home)/[A-Za-z0-9._-]+/' "$bin"; then echo "This file contains the path of a home folder, do not pass it on: $bin" >&2; exit 1; fi
done
[ -z "$image" ] || shasum -a 256 "$image"
