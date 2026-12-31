#!/bin/sh
# Install kehys for the current user: binary, icons, Dolphin service menu, app entry.
# Idempotent; re-run after pulling a new version.
set -eu

SRC=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
BIN="${HOME}/.local/bin"
ICONS="${HOME}/.local/share/icons/hicolor"
APPS="${HOME}/.local/share/applications"
SERVICEMENU="${HOME}/.local/share/kio/servicemenus"

# Check every asset before touching the target: a broken checkout should not leave a
# half-install (binary in place, icons missing).
for f in "$SRC/kehys" "$SRC/icons/kehys.svg" "$SRC/packaging/kehys.desktop" \
         "$SRC/packaging/kehys-servicemenu.desktop"; do
    [ -r "$f" ] || { echo "install.sh: missing $f" >&2; exit 1; }
done
for size in 16 22 32 48 64 128; do
    [ -r "$SRC/icons/kehys-${size}.png" ] || {
        echo "install.sh: missing icon ${size}px" >&2; exit 1; }
done

mkdir -p "$BIN" "$APPS" "$SERVICEMENU"

install -m 755 "$SRC/kehys" "$BIN/kehys"
echo "installed $BIN/kehys"

# The picker is an extension module, loaded only with --pick-hook. Install it beside the
# script so kehys can import it; kehys without the flag never touches it.
if [ -r "$SRC/kehys_pick.py" ]; then
    install -m 644 "$SRC/kehys_pick.py" "$BIN/kehys_pick.py"
    echo "installed $BIN/kehys_pick.py"
fi

# The project was called folio (and imgrid before that). Keep the old names working: a
# symlink costs nothing and the muscles remember.
ln -sf "$BIN/kehys" "$BIN/folio"
echo "linked $BIN/folio -> kehys"

for size in 16 22 32 48 64 128; do
    dir="$ICONS/${size}x${size}/apps"
    mkdir -p "$dir"
    install -m 644 "$SRC/icons/kehys-${size}.png" "$dir/kehys.png"
done
mkdir -p "$ICONS/scalable/apps"
install -m 644 "$SRC/icons/kehys.svg" "$ICONS/scalable/apps/kehys.svg"
gtk-update-icon-cache -f -t "$ICONS" >/dev/null 2>&1 || true
echo "installed icons"

# Only the executable is rewritten, so any other token on the Exec line (like %F)
# survives and a weird $HOME cannot corrupt the replacement.
sed "s|^Exec=[^ ]*|Exec=${BIN}/kehys|" "$SRC/packaging/kehys.desktop" > "$APPS/kehys.desktop"
sed "s|^Exec=[^ ]*|Exec=${BIN}/kehys|" "$SRC/packaging/kehys-servicemenu.desktop" \
    > "$SERVICEMENU/kehys.desktop"
# Plasma 6 runs service menus through KIO, which refuses a .desktop that is not
# executable with "You are not authorized to execute this file".
chmod 755 "$SERVICEMENU/kehys.desktop"
update-desktop-database "$APPS" >/dev/null 2>&1 || true
kbuildsycoca6 --noincremental >/dev/null 2>&1 || kbuildsycoca5 --noincremental >/dev/null 2>&1 || true
echo "installed desktop entries (Dolphin: right-click a folder -> View in Kehys)"

case ":$PATH:" in
    *":$BIN:"*) ;;
    *) echo "note: $BIN is not on PATH; add it or call $BIN/kehys directly" ;;
esac

# Warnings only: kehys still runs without these, just worse.
command -v python3 >/dev/null 2>&1 || echo "warning: python3 not found" >&2
python3 -c 'import PIL' 2>/dev/null || \
    echo "warning: Pillow not installed - image sizes cannot be read, every page becomes 3:2" >&2
if ! command -v google-chrome >/dev/null 2>&1 && ! command -v chromium >/dev/null 2>&1 && \
   ! command -v chromium-browser >/dev/null 2>&1 && ! command -v brave-browser >/dev/null 2>&1; then
    echo "warning: no Chromium-based browser found - kehys will fall back to your default browser" >&2
fi

cat <<'EOF'

requirements: python3 (3.10+), Pillow, and any Chromium-based browser for the window
try:          kehys ~/Pictures       (or right-click a folder in Dolphin)
EOF
