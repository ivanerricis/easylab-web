#!/usr/bin/env bash
# For the Proxmox VM (production/LAN mode).
# Usage: scripts/restore-db.sh [--dump-path /path/to/backup.tar.gz] [--reset-database] [--backup-key <chiave>]
#
# Accepts both backup formats:
#   db-backup-<ts>.tar.gz  current: dump.sql + data/ (email, backup, company and logo settings), cifrato
#   db-dump-<ts>.sql       legacy: database only, mai cifrato
set -euo pipefail

DUMP_PATH=""
RESET_DATABASE=false
BACKUP_KEY=""

while [ $# -gt 0 ]; do
    case "$1" in
        --dump-path)
            DUMP_PATH="$2"
            shift 2
            ;;
        --reset-database)
            RESET_DATABASE=true
            shift
            ;;
        # Serve solo se l'archivio è cifrato con la chiave di un altro server (es.
        # ricostruzione su una VM nuova): vedi "Chiave di cifratura dei backup" in
        # Impostazioni > Backup sul server che ha creato l'archivio.
        --backup-key)
            BACKUP_KEY="$2"
            shift 2
            ;;
        *)
            echo "Argomento sconosciuto: $1" >&2
            exit 1
            ;;
    esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
ENV_PATH="$REPO_ROOT/.env"
COMPOSE_FILE="$REPO_ROOT/docker-compose.yml"

declare -A ENV_VALUES=()
if [ -f "$ENV_PATH" ]; then
    while IFS='=' read -r key value; do
        [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
        ENV_VALUES["$key"]="$value"
    done < "$ENV_PATH"
fi

POSTGRES_USER_VALUE="${ENV_VALUES[POSTGRES_USER]:-easylab}"
POSTGRES_DB_VALUE="${ENV_VALUES[POSTGRES_DB]:-easylab_db}"
BACKUP_DIR="${ENV_VALUES[BACKUP_HOST_DIR]:-$REPO_ROOT/backups}"

if [ -z "$DUMP_PATH" ]; then
    if [ ! -d "$BACKUP_DIR" ]; then
        echo "Directory backup non trovata: $BACKUP_DIR" >&2
        exit 1
    fi

    DUMP_PATH="$(find "$BACKUP_DIR" -maxdepth 1 \( -name '*.tar.gz' -o -name '*.sql' \) -type f -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -n1 | cut -d' ' -f2-)"

    if [ -z "$DUMP_PATH" ]; then
        echo "Nessun backup (.tar.gz o .sql) trovato in $BACKUP_DIR" >&2
        exit 1
    fi
fi

if [ ! -f "$DUMP_PATH" ]; then
    echo "Dump non trovato: $DUMP_PATH" >&2
    exit 1
fi

WORK_DIR=""
cleanup() {
    [ -n "$WORK_DIR" ] && rm -rf "$WORK_DIR"
}
trap cleanup EXIT

SETTINGS_DIR=""

case "$DUMP_PATH" in
    *.tar.gz)
        WORK_DIR="$(mktemp -d)"
        TAR_SOURCE="$DUMP_PATH"

        # I primi 4 byte dicono da soli se l'archivio è cifrato ("MWB1", vedi
        # backend/src/services/backupCrypto.ts) o in chiaro (formato storico, gzip).
        # La decifratura avviene dentro il container backend, dove vive data/backup.key:
        # il file va copiato dentro e il risultato ricopiato fuori per essere estratto qui.
        # `</dev/null`: `exec` legge lo stdin, e si prenderebbe la conferma scritta in anticipo.
        if [ "$(head -c4 "$DUMP_PATH" 2>/dev/null)" = "MWB1" ]; then
            echo "Archivio cifrato: decifratura in corso..."
            docker compose -f "$COMPOSE_FILE" exec -T backend rm -f /tmp/restore-encrypted.tar.gz /tmp/restore-decrypted.tar.gz </dev/null
            docker compose -f "$COMPOSE_FILE" cp "$DUMP_PATH" "backend:/tmp/restore-encrypted.tar.gz"

            DECRYPTED=true
            docker compose -f "$COMPOSE_FILE" exec -T backend \
                node decrypt-backup-archive.js /tmp/restore-encrypted.tar.gz /tmp/restore-decrypted.tar.gz "$BACKUP_KEY" </dev/null || DECRYPTED=false

            # `exec` gira come root: la chiave creata o sostituita qui sopra non sarebbe leggibile dal
            # backend (utente node), e i backup successivi fallirebbero.
            docker compose -f "$COMPOSE_FILE" exec -T backend \
                sh -c 'for key in data/backup.key data/backup.key.previous; do [ ! -e "$key" ] || chown node:node "$key"; done' </dev/null

            if [ "$DECRYPTED" = false ]; then
                docker compose -f "$COMPOSE_FILE" exec -T backend rm -f /tmp/restore-encrypted.tar.gz /tmp/restore-decrypted.tar.gz </dev/null
                echo "" >&2
                echo "Decifratura non riuscita: chiave di backup errata o file corrotto." >&2
                echo "Se l'archivio proviene da un altro server, ripeti con --backup-key <chiave esportata da li>." >&2
                exit 1
            fi

            docker compose -f "$COMPOSE_FILE" cp "backend:/tmp/restore-decrypted.tar.gz" "$WORK_DIR/archive.tar.gz"
            docker compose -f "$COMPOSE_FILE" exec -T backend rm -f /tmp/restore-encrypted.tar.gz /tmp/restore-decrypted.tar.gz </dev/null
            TAR_SOURCE="$WORK_DIR/archive.tar.gz"
        fi

        tar -xzf "$TAR_SOURCE" -C "$WORK_DIR"
        SQL_FILE="$WORK_DIR/dump.sql"

        if [ ! -f "$SQL_FILE" ]; then
            echo "Archivio non valido: manca dump.sql" >&2
            exit 1
        fi

        [ -d "$WORK_DIR/data" ] && SETTINGS_DIR="$WORK_DIR/data"
        ;;
    *)
        SQL_FILE="$DUMP_PATH"
        ;;
esac

echo ""
echo "Restore database"
echo "Compose file: $COMPOSE_FILE"
echo "Backup: $DUMP_PATH"
echo "Database: $POSTGRES_DB_VALUE"
if [ -n "$SETTINGS_DIR" ]; then
    echo "Impostazioni incluse: si (email, backup, azienda, logo, contratti firmati)"
else
    echo "Impostazioni incluse: no (solo database)"
fi
echo ""

read -r -p "Digita RESTORE per continuare: " confirmation
if [ "$confirmation" != "RESTORE" ]; then
    echo "Restore annullato."
    exit 1
fi

# Reset e caricamento in una transazione sola: a un errore psql annulla tutto, e il database
# resta com'era invece che vuoto o a metà. Il file va indicato con `-f -`: con
# `--single-transaction` psql vuole un -c o un -f, e con il -c del reset ignorerebbe lo stdin.
RESET_ARGS=()
if [ "$RESET_DATABASE" = true ]; then
    echo "Il restore svuota prima gli schemi public e drizzle."
    RESET_ARGS=(-c 'SET LOCAL client_min_messages = warning; DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO public;')
fi

echo "Esecuzione restore..."
docker compose -f "$COMPOSE_FILE" exec -T db psql -v ON_ERROR_STOP=1 \
    -U "$POSTGRES_USER_VALUE" -d "$POSTGRES_DB_VALUE" \
    --single-transaction "${RESET_ARGS[@]}" -f - < "$SQL_FILE"

if [ -n "$SETTINGS_DIR" ]; then
    echo "Ripristino impostazioni applicazione..."

    # Le stesse voci che il backend mette nell'archivio e ripristina dall'interfaccia
    # (`backedUpDataEntries` in backend/src/services/backupFiles.ts): vanno tenute allineate.
    # Fino al 2026-09-14 qui mancava company-settings.json, e un ripristino da terminale
    # riportava i dati azienda ai valori iniziali.
    for entry in email-settings.json backup-settings.json company-settings.json purchase-settings.json status-colors-settings.json logo signed-contracts; do
        [ -e "$SETTINGS_DIR/$entry" ] || continue
        # Rimuove la voce esistente: senza, `docker compose cp` di una cartella
        # unirebbe il contenuto invece di sostituirlo.
        docker compose -f "$COMPOSE_FILE" exec -T backend rm -rf "/app/data/$entry"
        docker compose -f "$COMPOSE_FILE" cp "$SETTINGS_DIR/$entry" "backend:/app/data/$entry"
        # `docker compose cp` lascia i file a root, e l'entrypoint sistema solo la cartella data/
        # stessa: senza questo il backend (utente node) non potrebbe scrivere nelle cartelle
        # ripristinate, per esempio caricare un nuovo contratto firmato.
        docker compose -f "$COMPOSE_FILE" exec -T backend chown -R node:node "/app/data/$entry"
    done
fi

# Anche dopo un .sql semplice: all'avvio il backend applica le migrazioni mancanti e rialza la
# sequenza degli id dei file dei clienti, che il dump ha riportato indietro. E tiene le
# impostazioni in cache in memoria: senza riavvio continuerebbe a usare quelle di prima.
echo "Riavvio backend..."
docker compose -f "$COMPOSE_FILE" restart backend

echo ""
echo "Restore completato con successo."

if [ -n "$SETTINGS_DIR" ]; then
    echo ""
    echo "ATTENZIONE: le password sono cifrate con data/secret.key, che di proposito"
    echo "non e inclusa nei backup. Se questo non e il server che ha generato il backup,"
    echo "vanno reinserite a mano dall'interfaccia:"
    echo "  - Impostazioni > Email  > password SMTP"
    echo "  - Impostazioni > Backup > password NAS"
    echo "Il pannello Backup elenca quali risultano illeggibili."
fi

# Il ripristino dall'interfaccia azzera da solo la 2FA degli utenti il cui segreto non si
# legge con la chiave di questo server (`clearUnreadableTwoFactorSecrets`); da terminale non
# succede, perché lo script non passa dal backend. Va detto, altrimenti chi entra dopo una
# migrazione si trova i codici dell'app rifiutati senza sapere perché.
echo ""
echo "ATTENZIONE: anche i segreti della verifica in due passaggi sono cifrati con"
echo "data/secret.key, e questo script non li azzera come fa il ripristino dall'interfaccia."
echo "Se il backup viene da un altro server, chi aveva la 2FA attiva vedra rifiutati i codici"
echo "dell'app: entra con un codice di recupero e poi la riattiva da Impostazioni > Sicurezza."
echo "Per l'amministratore senza codici: scripts/reset-admin-password.sh --reset-2fa"
