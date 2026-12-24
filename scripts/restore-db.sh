#!/usr/bin/env bash
# For the Proxmox VM (production/LAN mode).
# Usage: scripts/restore-db.sh [--dump-path /path/to/backup.tar.gz] [--reset-database] [--backup-key]
#
# Accepts both backup formats:
#   db-backup-<ts>.tar.gz  current: dump.sql + data/ (email, backup, company and logo settings), cifrato
#   db-dump-<ts>.sql       legacy: database only, mai cifrato
#
# Il ripristino lo fa il backend stesso (backend/restore-backup.js), con lo stesso codice e gli stessi
# controlli di Impostazioni > Backup. Qui si sceglie il file, si chiede conferma e si tiene fermo il
# backend mentre il database cambia.
set -euo pipefail

DUMP_PATH=""
RESET_ARGS=()
ASK_BACKUP_KEY=false
BACKUP_KEY=""

while [ $# -gt 0 ]; do
    case "$1" in
        --dump-path)
            DUMP_PATH="${2:-}"
            [ -n "$DUMP_PATH" ] || { echo "Manca il percorso dopo --dump-path" >&2; exit 1; }
            shift 2
            ;;
        --reset-database)
            RESET_ARGS=(--reset)
            shift
            ;;
        # Serve solo se l'archivio è cifrato con la chiave di un altro server (es. ricostruzione su una
        # VM nuova): Impostazioni > Backup sul server che ha creato l'archivio. Si scrive quando lo
        # script la chiede: sulla riga di comando resterebbe nella cronologia e fra i processi.
        --backup-key)
            ASK_BACKUP_KEY=true
            shift
            if [ $# -gt 0 ] && [[ "$1" != --* ]]; then
                echo "La chiave non si scrive più sulla riga di comando: usa solo --backup-key, la chiede lo script." >&2
                echo "Se l'hai appena scritta qui, è rimasta nella cronologia della shell: cancellala da lì." >&2
                exit 1
            fi
            ;;
        *)
            echo "Argomento sconosciuto: $1" >&2
            exit 1
            ;;
    esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
# shellcheck source=scripts/env-lib.sh
. "$SCRIPT_DIR/env-lib.sh"

# Prima del `cd`: un percorso relativo è rispetto a dove si trova chi lancia lo script.
[ -z "$DUMP_PATH" ] || DUMP_PATH="$(realpath -m -- "$DUMP_PATH")"
cd "$REPO_ROOT"

if [ -z "$DUMP_PATH" ]; then
    BACKUP_DIR="$(env_get "$REPO_ROOT/.env" BACKUP_HOST_DIR)"
    BACKUP_DIR="${BACKUP_DIR:-$REPO_ROOT/backups}"

    if [ ! -d "$BACKUP_DIR" ]; then
        echo "Directory backup non trovata: $BACKUP_DIR" >&2
        exit 1
    fi

    DUMP_PATH="$(find "$BACKUP_DIR" -maxdepth 1 \( -name '*.tar.gz' -o -name '*.sql' \) -type f -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -n1 | cut -d' ' -f2-)"

    if [ -z "$DUMP_PATH" ]; then
        echo "Nessun backup (.tar.gz o .sql) trovato in $BACKUP_DIR" >&2
        exit 1
    fi
    echo "Nessun file indicato: uso il più recente in $BACKUP_DIR."
fi

if [ ! -f "$DUMP_PATH" ] || [ ! -r "$DUMP_PATH" ]; then
    echo "Backup non trovato o non leggibile: $DUMP_PATH" >&2
    exit 1
fi

case "$DUMP_PATH" in
    *.tar.gz | *.sql) ;;
    *)
        echo "Il backup deve essere un file .tar.gz o .sql: $DUMP_PATH" >&2
        exit 1
        ;;
esac

if [ "$ASK_BACKUP_KEY" = true ]; then
    read -r -s -p "Chiave di backup dell'altro server (non si vede mentre la scrivi): " BACKUP_KEY
    echo ""
    if ! [[ "$BACKUP_KEY" =~ ^[0-9A-Fa-f]{64}$ ]]; then
        echo "Chiave non valida: servono 64 caratteri fra 0-9 e a-f." >&2
        exit 1
    fi
fi

echo ""
echo "Ripristino di un backup"
echo "File: $DUMP_PATH"
echo "Data del file: $(date -r "$DUMP_PATH" '+%d/%m/%Y %H:%M')"
case "$DUMP_PATH" in
    *.sql) echo "Contenuto: solo database" ;;
    *) echo "Contenuto: database, impostazioni, logo e contratti firmati" ;;
esac
[ "${#RESET_ARGS[@]}" -eq 0 ] || echo "Il database viene svuotato prima di caricare il backup."
# I primi 4 byte dei backup cifrati da EasyLab (backend/src/services/backupCrypto.ts).
if [ "$(head -c 4 "$DUMP_PATH" | tr -d '\0')" != "MWB1" ]; then
    RESET_ARGS+=(--allow-unencrypted)
    echo ""
    echo "ATTENZIONE: questo backup NON è cifrato, quindi chiunque può averlo modificato."
    echo "Continua solo se sai da dove viene: un file modificato può danneggiare i dati e il server."
    echo ""
fi
echo "EasyLab resta spento durante il ripristino. I dati attuali vengono sostituiti; prima se ne fa una copia."
echo ""

read -r -p "Digita RESTORE per continuare: " confirmation
if [ "$confirmation" != "RESTORE" ]; then
    echo "Ripristino annullato."
    exit 1
fi

docker compose up -d --wait --no-recreate db </dev/null

# Il backend riparte comunque vada: all'avvio applica le migrazioni mancanti e rilegge le
# impostazioni, che tiene in memoria.
start_backend() {
    local rc=$?
    trap - EXIT
    echo ""
    echo "Riavvio del backend..."
    if ! docker compose up -d --no-deps --no-recreate backend </dev/null; then
        echo "Il backend non è ripartito: controlla con «docker compose logs backend»." >&2
        [ "$rc" -ne 0 ] || rc=1
    fi
    if [ "$rc" -ne 0 ]; then
        echo "Ripristino NON riuscito: il motivo è scritto qui sopra." >&2
        [ "$ASK_BACKUP_KEY" = true ] || echo "Se il backup viene da un altro server, ripeti il comando aggiungendo --backup-key." >&2
    fi
    exit "$rc"
}
trap start_backend EXIT
trap 'exit 130' INT TERM HUP

echo "Arresto del backend..."
docker compose stop backend </dev/null

echo "Ripristino in corso..."
# `printf` è interno a bash: la chiave non compare fra i processi.
{
    printf '%s\n' "$BACKUP_KEY"
    cat -- "$DUMP_PATH"
} | docker compose run --rm --no-deps -T backend \
    node restore-backup.js "$(basename -- "$DUMP_PATH")" "$(stat -c %s -- "$DUMP_PATH")" "${RESET_ARGS[@]}"
