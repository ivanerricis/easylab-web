# shellcheck shell=bash
# Shared by install-updater.sh and update-server.sh (sourced, not executed): the systemd units of
# the updater, copied from ops/systemd/ with the path of this repository.
UPDATER_UNITS=(easylab-update.path easylab-update.service easylab-check-updates.path easylab-check-updates.service easylab-check-updates.timer)
UNIT_DEST_DIR="/etc/systemd/system"

# install_unit UNIT: writes it aside and swaps it in, so systemd never reads half a file.
install_unit() {
    sed "s#__REPO_ROOT__#$REPO_ROOT#g" "$REPO_ROOT/ops/systemd/$1" >"$UNIT_DEST_DIR/.$1.new" &&
        mv -f "$UNIT_DEST_DIR/.$1.new" "$UNIT_DEST_DIR/$1"
}

# Brings the units already installed up to date with the installed release. Units that are not there
# stay out: the updater may have been declined, and enabling one is install-updater.sh's job.
# The unit that is running this very update is not restarted: the new file counts from the next run.
refresh_installed_units() {
    local unit
    for unit in "${UPDATER_UNITS[@]}"; do
        [ ! -f "$UNIT_DEST_DIR/$unit" ] || install_unit "$unit" || return 1
    done
    systemctl daemon-reload
}
