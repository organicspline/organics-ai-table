#!/usr/bin/env bash
# Builds "AI Table.app" into ~/Applications: build-app.sh [other target folder]
set -euo pipefail
unset CDPATH
stop() { printf '%s\n' "$@" >&2; exit 1; }
quiet() { local said; said="$("$@" 2>&1)" || { printf '%s\n' "$said" >&2; return 1; }; }

here="$(cd "$(dirname "$0")" && pwd)"
clone="$(dirname "$here")"

xcode-select -p >/dev/null 2>&1 && xcrun --find swiftc >/dev/null ||
  stop "Apple's Command Line Tools are missing or not ready." "Install them, then start this script again: xcode-select --install"

# The app has no PATH of a terminal, so it gets the full path of the Node that is used here.
found="$(command -v node)" || stop "Node is missing. This needs Node 24 or newer: https://nodejs.org"
major="$("$found" -p 'process.versions.node.split(".")[0]')"
[ "$major" -ge 24 ] || stop "This is Node $major ($found). The display needs Node 24 or newer: https://nodejs.org"
node="$("$found" -p process.execPath)"
# Homebrew deletes the folder of a version with the next update. Its links stay.
if [[ "$node" == */Cellar/*/*/bin/node ]]; then
  brew="${node%/Cellar/*}"
  formula="${node##*/Cellar/}"
  for link in "$brew/bin/node" "$brew/opt/${formula%%/*}/bin/node"; do
    if [ "$link" -ef "$node" ]; then node="$link"; break; fi
  done
fi
# Node runs no modules from such a folder, so the app could never start.
[[ "$clone" != *\\* ]] || stop "The path of this folder has a backslash in it, and Node cannot run the program from there. Please rename the folder."
# AppleScript changes line breaks in what it reads, so the app would look in the wrong place.
[[ "$clone$node" != *[$'\n\r']* ]] || stop "The path of this folder or of Node has a line break in it. Please rename the folder."

target="${1:-$HOME/Applications}"
mkdir -p -- "$target" 2>/dev/null || stop "Cannot create the folder $target. Name another one: build-app.sh <target folder>"
target="$(cd -- "$target" && pwd)"
app="$target/AI Table.app"
if [ -e "$app" ] || [ -L "$app" ]; then
  [ "$(plutil -extract CFBundleIdentifier raw -o - "$app/Contents/Info.plist" 2>/dev/null)" = io.github.organicspline.ai-table ] ||
    stop "$app does not belong to this project, nothing changed"
fi

exists() { [ -e "$1" ] || [ -L "$1" ]; }
# A build that was killed, for example by a power cut, may have left the old app in its hidden folder.
for left in "$target"/.ai-table.*; do
  [ -d "$left" ] || continue
  if ! exists "$app" && [ -d "$left/old.app" ] && mv "$left/old.app" "$app"; then echo "Put back the app of an interrupted build: $app"; fi
  echo "Left over from an interrupted build, you can delete it if no other build is running: $left" >&2
done

# In the target folder, so that swapping the apps is only a renaming.
stage="$(mktemp -d "$target/.ai-table.XXXXXX" 2>/dev/null)" || stop "Cannot write to the folder $target. Name another one: build-app.sh <target folder>"
tmp=""
# Runs at every end. If the new app is not in place, the old one goes back.
clean() {
  if exists "$stage/old.app" && ! exists "$app" && ! mv "$stage/old.app" "$app"; then
    echo "The old app is still here: $stage/old.app" >&2
  else
    rm -rf "$stage" || true
  fi
  [ -z "$tmp" ] || rm -rf "$tmp"
}
trap clean EXIT
tmp="$(mktemp -d)"
mkdir "$tmp/build"
new="$tmp/build/AI Table.app"
c="$new/Contents"
quiet osacompile -s -o "$new" "$here/main.applescript"
cp "$here/icon.icns" "$c/Resources/applet.icns"
mkdir "$c/Helpers"
cp "$here/guard.swift" "$tmp/main.swift"   # with several files only main.swift may hold statements
xcrun swiftc -O -o "$c/Helpers/AI Table" "$tmp/main.swift" "$here/lock-state.swift"   # this name stands in the Touch ID prompt
rm -f "$c/Resources/Assets.car"
plutil -remove CFBundleIconName "$c/Info.plist" >/dev/null 2>&1 || true
plutil -replace CFBundleIconFile -string applet "$c/Info.plist"
plutil -replace CFBundleIdentifier -string io.github.organicspline.ai-table "$c/Info.plist"
plutil -replace CFBundleName -string "AI Table" "$c/Info.plist"
# Both paths are data in this file. main.applescript reads them and quotes them for the shell.
plutil -replace OrganicsCloneFolder -string "$clone" "$c/Info.plist"
plutil -replace OrganicsNode -string "$node" "$c/Info.plist"
xattr -cr "$new"
quiet codesign --force --sign - "$c/Helpers/AI Table"
quiet codesign --force --sign - "$new"
mv "$new" "$stage/new.app"
failed="Cannot replace $app, nothing changed."
if exists "$app"; then mv "$app" "$stage/old.app" || stop "$failed"; fi
mv "$stage/new.app" "$app" || stop "$failed"
printf 'Done: %s\n' "$app"
