#!/usr/bin/env bash
# For the Proxmox VM (production; reached from outside via the Cloudflare Tunnel, a reverse proxy or the included Caddy).
# Usage: scripts/edit-env.sh [--configure-ufw]
# Al termine chiede anche se impostare un IP statico (scripts/configure-static-ip.sh).
#
# Modifica solo le chiavi che conosce e lascia il resto del .env com'è (commenti, COMPOSE_FILE,
# valori messi a mano): per cambiare modalità di accesso c'è scripts/set-access-mode.sh.
set -euo pipefail

CONFIGURE_UFW=false
if [ "${1:-}" = "--configure-ufw" ]; then
    CONFIGURE_UFW=true
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
ENV_PATH="$REPO_ROOT/.env"

# shellcheck source=scripts/env-lib.sh
. "$SCRIPT_DIR/env-lib.sh"

declare -a KEYS=(POSTGRES_USER POSTGRES_PASSWORD POSTGRES_DB BACKUP_HOST_DIR PUBLIC_DOMAIN LAB_NAME LAB_EMAIL LAB_ADDRESS LAB_PHONE)
declare -A DEFAULTS=(
    [POSTGRES_USER]="easylab"
    [POSTGRES_PASSWORD]="easylab_password"
    [POSTGRES_DB]="easylab_db"
    [BACKUP_HOST_DIR]="/opt/easylab-web/backups"
    [PUBLIC_DOMAIN]=""
    [LAB_NAME]="EasyLab"
    [LAB_EMAIL]="info@easylab.local"
    [LAB_ADDRESS]="Indirizzo laboratorio"
    [LAB_PHONE]="+39 000 000 0000"
    [TRUSTED_PROXY]=""
    [PROXY_BIND]="0.0.0.0"
    [PROXY_PORT]="8081"
    [ACME_EMAIL]=""
)
declare -A CURRENT=()
declare -A NEW=()

if [ -f "$ENV_PATH" ]; then
    while IFS='=' read -r key value; do
        [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
        CURRENT["$key"]="$value"
    done < "$ENV_PATH"
else
    # Prima creazione: l'intestazione compare solo qui, poi il file non viene più riscritto.
    printf '# Shared / production-like configuration\n' > "$ENV_PATH"
fi

# Assente = Cloudflare, come in produzione (vedi scripts/set-access-mode.sh).
ACCESS_MODE="${CURRENT[ACCESS_MODE]:-cloudflare}"
case "$ACCESS_MODE" in
    cloudflare | proxy | caddy) ;;
    *)
        echo "ACCESS_MODE=$ACCESS_MODE nel .env non è valido (cloudflare, proxy o caddy)." >&2
        exit 1
        ;;
esac

# Le chiavi della modalità attiva si chiedono dopo quelle di base.
case "$ACCESS_MODE" in
    proxy) KEYS+=(TRUSTED_PROXY PROXY_BIND PROXY_PORT) ;;
    caddy) KEYS+=(ACME_EMAIL) ;;
esac

echo ""
echo "Editor interattivo del file .env"
echo "Percorso: $ENV_PATH"
echo "Modalità di accesso: $ACCESS_MODE (per cambiarla: scripts/set-access-mode.sh)"
echo ""

for key in "${KEYS[@]}"; do
    label="${CURRENT[$key]:-${DEFAULTS[$key]}}"
    read -r -p "$key [$label]: " input
    if [ -z "$input" ]; then
        NEW["$key"]="$label"
    else
        NEW["$key"]="$input"
    fi
done

if [ "$ACCESS_MODE" = "proxy" ] && ! check_trusted_proxy "${NEW[TRUSTED_PROXY]}"; then
    echo "TRUSTED_PROXY: $TRUSTED_ERR" >&2
    echo ".env non modificato." >&2
    exit 1
fi

# Scrittura riga per riga: le chiavi qui sopra si aggiornano (o si aggiungono se mancano),
# tutto il resto del file resta dov'è.
for key in "${KEYS[@]}"; do
    env_set "$ENV_PATH" "$key" "${NEW[$key]}"
done

echo ""
echo ".env aggiornato: $ENV_PATH"

if [ "$CONFIGURE_UFW" = true ]; then
    echo ""
    echo "Configurazione firewall (ufw)..."
    if ! command -v ufw >/dev/null 2>&1; then
        echo "ufw non trovato: apri a mano le porte indicate per la modalità \"$ACCESS_MODE\" sul firewall che usi."
    fi
    case "$ACCESS_MODE" in
        cloudflare)
            # Con Cloudflare Tunnel non serve nessuna porta in ingresso: è cloudflared ad aprire
            # la connessione verso l'esterno. Restano aperte solo quelle già consentite (SSH).
            echo "Nessuna porta in ingresso da aprire: l'accesso passa da Cloudflare Tunnel."
            ;;
        proxy)
            if command -v ufw >/dev/null 2>&1; then
                ufw allow from "${NEW[TRUSTED_PROXY]}" to any port "${NEW[PROXY_PORT]}" proto tcp
            fi
            echo "Solo il reverse proxy (${NEW[TRUSTED_PROXY]}) deve raggiungere la porta ${NEW[PROXY_PORT]}."
            ;;
        caddy)
            if command -v ufw >/dev/null 2>&1; then
                ufw allow 80/tcp
                ufw allow 443/tcp
                ufw allow 443/udp
            fi
            echo "Porte 80 e 443 (TCP, e 443 UDP per HTTP/3) aperte per Caddy."
            ;;
    esac
    if [ "$ACCESS_MODE" != "cloudflare" ]; then
        echo ""
        echo "Attenzione: le porte pubblicate da Docker aggirano le regole di ufw (Docker scrive"
        echo "le proprie regole iptables prima di quelle di ufw). Le regole qui sopra non bastano a"
        echo "limitare l'accesso alla porta pubblicata: per quello serve PROXY_BIND=127.0.0.1 (proxy"
        echo "sulla stessa macchina), oppure una regola nella catena DOCKER-USER, oppure il firewall"
        echo "della rete."
    fi
    if command -v ufw >/dev/null 2>&1; then
        ufw status || true
    fi
fi

echo ""
read -r -p "Vuoi impostare un indirizzo IP statico per questa VM? [s/N]: " CONFIGURE_STATIC_IP
if [[ "$CONFIGURE_STATIC_IP" =~ ^[sSyY] ]]; then
    "$SCRIPT_DIR/configure-static-ip.sh"
fi
