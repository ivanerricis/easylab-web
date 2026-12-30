#!/usr/bin/env bash
# Applies an update: backup with the installed version, git reset --hard to the newest signed
# release tag (vX.Y.Z), docker compose build, then up. What lands on main is not installed until a
# tag is published on it.
# Triggered by easylab-update.path (see ops/systemd/) when ops/update/apply.trigger appears.
# Never add `git clean` here: untracked paths (.env, backend/data, backend/backups,
# ops/update, ops/update-status) must survive an update.
#
# Runs as root next to a directory the backend container owns: see update-status-lib.sh for the
# rule that keeps the two apart.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
# shellcheck source=scripts/update-status-lib.sh
. "$SCRIPT_DIR/update-status-lib.sh"
APPLY_TRIGGER="$TRIGGER_DIR/apply.trigger"
LOG_FILE="$(mktemp)"
# Keys allowed to sign the release tags this script installs (see docs/OPERATIONS.md). Read from
# the version that is *already installed*, before the reset: a tag that is not signed by one of
# these keys cannot add its own key to the list, because the list it would change is not the one
# it is checked against.
ALLOWED_SIGNERS="$REPO_ROOT/ops/allowed_signers"
FAILURE_MESSAGE=""
INTERRUPTED=""
# Set while a failure must put the code back (from the reset until the images are built).
ROLLBACK_COMMIT=""
PREVIOUS_MARKER=""
PREVIOUS_IMAGES=""
# Set when a failure must leave the version on offer, so that it can be retried.
OFFER_TAG=""
# Set while the containers are being replaced: the backend that reports failures may not be there.
ALERT_FROM_HOST=""

prepare_update_dirs || {
    rm -f "$LOG_FILE"
    exit 1
}
rm -f "$APPLY_TRIGGER"
cd "$REPO_ROOT"

write_status() {
    local state="$1"
    local last_status="$2"
    local error_msg="$3"
    # Fase corrente mentre state="running" (vedi UpdatePhase in updateManager.ts). Omesso (o
    # vuoto) fuori dai passaggi intermedi: la riga sotto tiene quella già scritta, così il
    # fallimento finale non la cancella e il frontend può ancora dire dove si è fermato.
    local phase="${4:-}"
    local now current_commit version_label log_tail current_notes

    now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    current_commit="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
    version_label="$(current_version 2>/dev/null || echo "$current_commit")"
    log_tail="$(tail -c 4000 "$LOG_FILE" 2>/dev/null || true)"
    # Read only after a successful apply: the notes of the release just installed (see release_notes).
    current_notes=""
    if [ "$last_status" = "success" ]; then
        current_notes="$(release_notes "$(latest_signed_release_tag "$REPO_ROOT/ops/allowed_signers" HEAD || true)")"
    fi

    update_status \
        --arg state "$state" \
        --arg currentNotes "$current_notes" \
        --arg phase "$phase" \
        --arg currentCommit "$current_commit" \
        --arg currentVersion "$version_label" \
        --arg now "$now" \
        --arg lastUpdateStatus "$last_status" \
        --arg lastError "$error_msg" \
        --arg log "$log_tail" \
        '. + {
            state: $state,
            phase: (if $phase == "" then (.phase // null) else $phase end),
            currentCommit: $currentCommit,
            currentVersion: $currentVersion,
            lastUpdateAt: $now,
            lastUpdateStatus: (if $lastUpdateStatus == "" then (.lastUpdateStatus // null) else $lastUpdateStatus end),
            lastError: (if $lastError == "" then null else $lastError end),
            log: $log
        }
        # After a successful apply, HEAD now matches the release we just installed, so clear the
        # stale "update available" flag left over from the last check instead of waiting for the
        # next timer run.
        # The build progress only means something while the build runs.
        + (if ($phase != "" and $phase != "build") or $lastUpdateStatus == "success" then { build: null } else {} end)
        + (if $lastUpdateStatus == "success" then { remoteCommit: $currentCommit, remoteVersion: null, remoteNotes: null, updateAvailable: false, currentNotes: (if $currentNotes == "" then null else $currentNotes end) } else {} end)'
}

# `docker compose build` takes minutes and write_status only runs between phases, so while it
# builds status.json would not change at all. write_build_progress refreshes the log tail and, when
# BuildKit's plain output has a "#12 [backend 5/9] RUN ..." line, which service and step it is on.
# BuildKit builds services in parallel, so this is the line that moved last: an approximation of
# "where it is", not a percentage (cached steps finish at once and the totals are per stage).
write_build_progress() {
    local line service="" step="0" total="0" name="" log_tail
    line="$(grep -E '^#[0-9]+ \[[^]]+ [0-9]+/[0-9]+\] ' "$LOG_FILE" 2>/dev/null | tail -n 1 || true)"
    if [[ "$line" =~ ^#[0-9]+\ \[([^]]+)\ ([0-9]+)/([0-9]+)\]\ (.*)$ ]]; then
        service="${BASH_REMATCH[1]%% *}"
        step="${BASH_REMATCH[2]}"
        total="${BASH_REMATCH[3]}"
        name="${BASH_REMATCH[4]:0:80}"
    fi
    log_tail="$(tail -c 4000 "$LOG_FILE" 2>/dev/null || true)"

    update_status \
        --arg service "$service" \
        --arg step "$step" \
        --arg total "$total" \
        --arg name "$name" \
        --arg log "$log_tail" \
        '. + { log: $log }
        + (if $service == "" then {} else { build: { service: $service, step: ($step | tonumber), total: ($total | tonumber), name: $name } } end)'
}

PROGRESS_PID=""
stop_build_progress() {
    if [ -n "$PROGRESS_PID" ]; then
        kill "$PROGRESS_PID" 2>/dev/null || true
        wait "$PROGRESS_PID" 2>/dev/null || true
        PROGRESS_PID=""
    fi
}

# The build failed (or was interrupted): no container has been replaced, so the code goes back to
# match what is running. Otherwise the server would report the new version and offer no update.
# `git reset` replaces files instead of rewriting them, so bash keeps reading this script's old
# copy while it (and, above, the update) swaps it on disk.
roll_back() {
    local image_id image_name

    # A build that failed half-way may already have moved some image names to the new version: a
    # later `docker compose up` would then start new images with the old code.
    while read -r image_id image_name; do
        # With a limit: while the server shuts down Docker may take the call and never answer.
        [ -z "$image_id" ] || timeout 10 docker tag "$image_id" "$image_name" >>"$LOG_FILE" 2>&1 || true
    done <<<"$PREVIOUS_IMAGES"

    if ! git reset --hard "$ROLLBACK_COMMIT" >>"$LOG_FILE" 2>&1; then
        FAILURE_MESSAGE="L'aggiornamento è fallito e non è stato possibile riportare il codice alla versione di prima. I container in esecuzione non sono stati sostituiti. Serve un intervento sulla VM (docs/DEPLOY.md, rollback manuale)."
        return
    fi

    if [ -n "$PREVIOUS_MARKER" ]; then
        printf '%s\n' "$PREVIOUS_MARKER" >"$FAILED_MARKER"
    else
        rm -f "$FAILED_MARKER"
    fi
}

# The app sends the email about a failed update, but when the new version does not start there is no
# app to send it. A one-off container of the image just built does it instead (no migrations: the
# command replaces the compose one). Best effort: it needs an image that starts and the email settings.
alert_from_host() {
    if docker compose ps --format '{{.Service}} {{.Health}}' 2>/dev/null | grep -qx "backend healthy"; then
        return
    fi
    echo "=== email alert ===" >>"$LOG_FILE"
    timeout 90 docker compose run --rm --no-deps -T backend node send-update-alert.js "$FAILURE_MESSAGE" >>"$LOG_FILE" 2>&1 ||
        echo "update failure email not sent, see $LOG_FILE" >&2
}

write_failure() {
    write_status "failed" "failed" "$INTERRUPTED${FAILURE_MESSAGE:-Aggiornamento fallito (exit $1). Dettagli: journalctl -u easylab-update.service}"
}

on_exit() {
    local exit_code=$?
    set +e
    stop_build_progress
    if [ "$exit_code" -ne 0 ]; then
        # As at the end of this script: a request that arrived meanwhile has been answered.
        rm -f "$APPLY_TRIGGER"
        # The outcome first: at shutdown systemd may kill this script before the rollback ends, and
        # the status would stay on "running". Written again after, with what the rollback did.
        write_failure "$exit_code"
        if [ -n "$ROLLBACK_COMMIT" ]; then
            roll_back
            write_failure "$exit_code"
        fi
        if [ -n "$OFFER_TAG" ]; then
            update_status --arg tag "$OFFER_TAG" --arg commit "$(git rev-parse --short "refs/tags/$OFFER_TAG^{commit}")" \
                '. + { updateAvailable: true, remoteVersion: $tag, remoteCommit: $commit }'
        fi
        # Not when interrupted: the server is shutting down.
        if [ -n "$ALERT_FROM_HOST" ] && [ -z "$INTERRUPTED" ]; then
            alert_from_host
        fi
    fi
    rm -f "$LOG_FILE"
}
trap on_exit EXIT
# systemd stops the unit (TimeoutStartSec, shutdown) with SIGTERM: without this the EXIT trap may
# see exit status 0 and leave the status on "running".
trap 'INTERRUPTED="Aggiornamento interrotto (tempo massimo superato o arresto del server). "; exit 143' TERM INT HUP

write_status "running" "" "" "verify"

set -euo pipefail

{
    echo "=== git fetch ==="
    FAILURE_MESSAGE="Impossibile scaricare le versioni da GitHub (git fetch fallito o senza risposta): aggiornamento annullato, non è stato cambiato nulla. Controlla la rete della VM e riprova."
    timeout 600 git fetch --all --prune --tags --force
    FAILURE_MESSAGE=""
    # Whoever can push to main would otherwise run code as root on this VM: `docker compose up
    # --build` executes whatever the new Dockerfiles say. The signature ties the update to the
    # owner's signing key, not just to the GitHub account. What is installed is a release tag, so
    # it is the tag's signature that is checked, not the last commit of main.
    echo "=== verify the signed release tag ==="
    if [ ! -f "$ALLOWED_SIGNERS" ]; then
        FAILURE_MESSAGE="Manca ops/allowed_signers sulla VM, quindi la firma delle versioni non si può verificare: aggiornamento annullato, non è stato cambiato nulla. Vedi docs/DEPLOY.md, \"Firma dei commit e versioni\"."
        exit 1
    fi
    if ! command -v ssh-keygen >/dev/null 2>&1; then
        FAILURE_MESSAGE="ssh-keygen non è installato sulla VM, quindi la firma delle versioni non si può verificare: aggiornamento annullato, non è stato cambiato nulla. Installa openssh-client (apt-get install -y openssh-client) e riprova."
        exit 1
    fi
    # SSH signatures arrived in git 2.34: an older git (Debian 11 ships 2.30) would report every
    # tag as badly signed, which reads like an attack instead of an outdated package.
    git_version="$(git --version | awk '{print $3}')"
    if [ "$(printf '%s\n' 2.34 "$git_version" | sort -V | head -n1)" != "2.34" ]; then
        FAILURE_MESSAGE="La versione di git sulla VM ($git_version) non sa verificare le firme SSH (serve la 2.34 o successiva): aggiornamento annullato, non è stato cambiato nulla. Aggiorna git (apt-get install -y git da una distribuzione recente) e riprova."
        exit 1
    fi
    if ! TARGET_TAG="$(latest_signed_release_tag "$ALLOWED_SIGNERS")"; then
        FAILURE_MESSAGE="Nessuna versione firmata da installare: non c'è un tag vX.Y.Z con una firma valida di una chiave ammessa (ops/allowed_signers). Aggiornamento annullato, non è stato cambiato nulla. Vedi docs/DEPLOY.md, \"Firma dei commit e versioni\"."
        exit 1
    fi
    echo "release tag: $TARGET_TAG"
    # The newest signed tag older than the installed code would silently take the server back
    # (the database does not go back with it). Going back is the manual rollback, on purpose.
    if ! git merge-base --is-ancestor HEAD "refs/tags/$TARGET_TAG^{commit}"; then
        FAILURE_MESSAGE="L'ultima versione firmata ($TARGET_TAG) non contiene il codice installato (è più vecchia): aggiornamento annullato, non è stato cambiato nulla. Per tornare a una versione precedente serve il rollback manuale (docs/DEPLOY.md)."
        exit 1
    fi
} >>"$LOG_FILE" 2>&1

write_status "running" "" "" "backup"

# Migrations run by themselves at start-up and some are destructive: no update without a backup.
# A one-off container of the *installed* image (the code has not moved yet), so it works with the
# backend down too; the database must be up, and --no-deps leaves it as it is. No migrations (the
# command replaces the compose one), no ports, and `run` ignores container_name.
echo "=== backup before updating ===" >>"$LOG_FILE"
backup_rc=0
backup_name="$(docker compose run --rm --no-deps -T backend sh -c \
    '[ -f create-backup-archive.js ] || exit 42; exec node create-backup-archive.js' 2>>"$LOG_FILE")" || backup_rc=$?
case "$backup_rc" in
    0)
        echo "backup: $backup_name" >>"$LOG_FILE"
        ;;
    42)
        # An image older than the backup script (code moved by hand, images not rebuilt): blocking
        # here would block every update for good.
        backup_name=""
        echo "ATTENZIONE: l'immagine installata non ha create-backup-archive.js: aggiorno senza backup automatico." >>"$LOG_FILE"
        ;;
    *)
        FAILURE_MESSAGE="Il backup prima dell'aggiornamento non è riuscito: aggiornamento annullato, non è stato cambiato nulla. Controlla lo spazio su disco e che il database sia avviato, poi riprova. Errore: $(tail -n 1 "$LOG_FILE" | head -c 300)"
        exit 1
        ;;
esac

write_status "running" "" "" "code"

previous_commit="$(git rev-parse HEAD)"
target_commit="$(git rev-parse "refs/tags/$TARGET_TAG^{commit}")"
PREVIOUS_MARKER="$(cat "$FAILED_MARKER" 2>/dev/null || true)"
# "id name" of the images in place now, for roll_back.
PREVIOUS_IMAGES="$(docker compose config --images 2>>"$LOG_FILE" | while read -r name; do
    id="$(docker image inspect -f '{{.Id}}' "$name" 2>/dev/null)" && echo "$id $name"
done || true)"

# Marker before the reset: a power cut from here on leaves the version on offer.
printf '%s\n' "$target_commit" >"$FAILED_MARKER"
ROLLBACK_COMMIT="$previous_commit"
if [ "$previous_commit" != "$target_commit" ]; then
    OFFER_TAG="$TARGET_TAG"
    FAILURE_MESSAGE="L'aggiornamento alla $TARGET_TAG non è riuscito durante la ricostruzione dei container: è ancora in esecuzione la versione di prima, puoi riprovare."
else
    # The code is already there (retry of a failed start, or re-applying): a build failure has
    # nothing to undo, and a half-done install stays half-done.
    FAILURE_MESSAGE="La ricostruzione dei container è fallita: i container non sono stati toccati, puoi riprovare."
    [ "$PREVIOUS_MARKER" != "$target_commit" ] || OFFER_TAG="$TARGET_TAG"
fi

{
    echo "=== git reset --hard $TARGET_TAG ==="
    git reset --hard "refs/tags/$TARGET_TAG^{commit}"
} >>"$LOG_FILE" 2>&1

write_status "running" "" "" "build"

# A failed refresh must never stop the update, so the loop swallows its own errors. It is stopped
# before the next write_status, otherwise it could overwrite the next phase with a stale one.
(while sleep 3; do write_build_progress || true; done) &
PROGRESS_PID=$!

{
    # --pull: the security fixes of the base images (Node, nginx, Debian) come with every update.
    echo "=== docker compose build --pull ==="
    docker compose build --pull
    # Same for Postgres, which is not built here. Not worth failing for if the image is there already:
    # `up` starts that one.
    echo "=== docker compose pull db ==="
    if ! docker compose pull db; then
        echo "ATTENZIONE: immagine del database non scaricata, uso quella già presente."
        docker image inspect "$(docker compose config --images | grep '^postgres:')" >/dev/null
    fi
} >>"$LOG_FILE" 2>&1

# From here on containers get replaced and migrations may run: the code is not rolled back (old
# code on a migrated database is worse). The marker keeps the version on offer for a retry.
ROLLBACK_COMMIT=""
OFFER_TAG="$TARGET_TAG"
FAILURE_MESSAGE="L'avvio della $TARGET_TAG non è riuscito: l'installazione può essere a metà (alcuni container nuovi, database forse già modificato). Controlla con «docker compose logs backend» e riprova con «Aggiorna adesso»."
# Not as ${backup_name:+...}: the apostrophe inside it breaks bash's quoting.
[ -z "$backup_name" ] || FAILURE_MESSAGE="$FAILURE_MESSAGE Backup fatto prima dell'aggiornamento: $backup_name."

ALERT_FROM_HOST=1
{
    echo "=== docker compose up -d --remove-orphans ==="
    docker compose up -d --remove-orphans
} >>"$LOG_FILE" 2>&1

rm -f "$FAILED_MARKER"
ALERT_FROM_HOST=""
OFFER_TAG=""
FAILURE_MESSAGE=""
stop_build_progress

write_status "running" "" "" "cleanup"

# Files outside the repository that the release may have changed. In a subshell with the libraries of
# the release just installed. A failure is only a warning: the application is already up.
{
    echo "=== systemd units, tunnel certificate ==="
    (. "$REPO_ROOT/scripts/systemd-units-lib.sh" && refresh_installed_units) ||
        echo "ATTENZIONE: file di systemd non aggiornati: rilancia scripts/install-updater.sh."
    (. "$REPO_ROOT/scripts/tunnel-lib.sh" && separate_tunnel_cert) ||
        echo "ATTENZIONE: cert.pem non spostato fuori da ops/cloudflared."
} >>"$LOG_FILE" 2>&1

# Housekeeping: the new version is up, a failed prune must not report the update as failed.
{
    echo "=== docker image prune -f ==="
    docker image prune -f || true
    echo "=== docker builder prune -f --filter until=24h ==="
    docker builder prune -f --filter until=24h || true
} >>"$LOG_FILE" 2>&1

# A second request that arrived while this one was running has been answered by it: left there, systemd
# would start the whole update again as soon as this ends. Removed before the outcome is out, because
# after it a request is a new one.
rm -f "$APPLY_TRIGGER"

write_status "success" "success" ""
