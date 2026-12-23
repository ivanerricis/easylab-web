#!/usr/bin/env bash
# For the Proxmox VM / CT. Accende o spegne l'ingresso HTTPS dalla rete dell'ufficio.
#
# Uso: scripts/set-lan-access.sh <on|off|status>
#
#   on      Crea (o rinnova) il certificato per l'IP della VM, lo scrive nel .env e riavvia il
#           frontend: da quel momento in ufficio si entra anche da https://<ip-della-vm>, pure
#           quando internet o il tunnel Cloudflare non ci sono. Rilanciarlo rinnova il
#           certificato (dura 825 giorni) o lo rifà per un IP nuovo.
#   off     Toglie l'ingresso dal .env e riavvia il frontend. I certificati restano in
#           ops/lan-tls, così riaccenderlo non obbliga a reinstallarli sui dispositivi.
#   status  Dice se è acceso, su quale indirizzo, e quando scade il certificato.
#
# Perché un'autorità del laboratorio e non un certificato e basta: il browser si fida di un
# certificato solo se lo firma qualcuno che conosce. Installando una volta sui dispositivi il
# certificato dell'autorità (scaricabile da https://<ip>/certificato-lan.crt), sparisce
# l'avviso, e i rinnovi successivi, firmati dalla stessa autorità, non chiedono di rifarlo.
# Android accetta come attendibile solo un certificato di autorità, non quello del server.
#
# La chiave dell'autorità (ops/lan-tls/ca.key) è un segreto: chi la ha può firmare un
# certificato valido per qualunque sito sui dispositivi che l'hanno installata. Non esce
# dalla VM, non finisce nel container (compose.lan.yml monta solo ops/lan-tls/serve) né nei
# backup dell'app.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
ENV_PATH="$REPO_ROOT/.env"
TLS_DIR="$REPO_ROOT/ops/lan-tls"
SERVE_DIR="$TLS_DIR/serve"

# shellcheck source=scripts/env-lib.sh
. "$SCRIPT_DIR/env-lib.sh"

usage() {
    echo "Uso: scripts/set-lan-access.sh <on|off|status>" >&2
    exit 1
}

ACTION="${1:-}"
case "$ACTION" in
    on | off | status) ;;
    *) usage ;;
esac

if [ ! -f "$ENV_PATH" ]; then
    echo ".env non trovato in $REPO_ROOT: crealo prima (scripts/edit-env.sh)." >&2
    exit 1
fi

lan_url() {
    local ip="$1" port="$2"
    if [ "$port" = "443" ]; then
        echo "https://$ip"
    else
        echo "https://$ip:$port"
    fi
}

# L'indirizzo con cui la VM esce verso la rete: quello che i PC dell'ufficio usano per
# raggiungerla. `ip route get` non manda nulla, chiede solo al kernel quale sorgente userebbe.
detect_ip() {
    local ip=""
    if command -v ip >/dev/null 2>&1; then
        ip="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit }}')"
    fi
    if [ -z "$ip" ]; then
        ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
    fi
    echo "$ip"
}

apply_frontend() {
    if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
        echo ""
        echo "Docker non è raggiungibile da questo utente: per applicare, scripts/start-server.sh --no-build"
        return 0
    fi
    echo ""
    echo "Riavvio il frontend..."
    # --force-recreate: nginx legge il certificato solo all'avvio, e se cambia solo quello la compose
    # non vede differenze e lascerebbe il container com'è.
    # COMPOSE_FILE arriva dal .env: compose lo legge da solo se si lancia dalla cartella del repo.
    (cd "$REPO_ROOT" && docker compose up -d --force-recreate --no-deps frontend)
}

show_status() {
    local state ip port
    state="$(env_get "$ENV_PATH" LAN_HTTPS)"
    ip="$(env_get "$ENV_PATH" LAN_HTTPS_IP)"
    port="$(env_get "$ENV_PATH" LAN_HTTPS_PORT)"
    if [ "$state" != "on" ]; then
        echo "Ingresso dalla LAN: spento."
        return 0
    fi
    echo "Ingresso dalla LAN: acceso su $(lan_url "$ip" "${port:-443}")"
    if [ -f "$SERVE_DIR/server.crt" ] && command -v openssl >/dev/null 2>&1; then
        echo "Certificato valido fino al: $(openssl x509 -in "$SERVE_DIR/server.crt" -noout -enddate | cut -d= -f2)"
        if ! openssl x509 -in "$SERVE_DIR/server.crt" -noout -checkend $((30 * 24 * 3600)) >/dev/null; then
            echo "Scade entro 30 giorni: rinnovalo con scripts/set-lan-access.sh on"
        fi
    else
        echo "Certificato mancante in $SERVE_DIR: rifallo con scripts/set-lan-access.sh on" >&2
    fi
}

if [ "$ACTION" = "status" ]; then
    show_status
    exit 0
fi

if [ "$ACTION" = "off" ]; then
    for key in LAN_HTTPS LAN_HTTPS_IP LAN_HTTPS_PORT; do
        env_unset "$ENV_PATH" "$key"
    done
    compose_file_set "$ENV_PATH"
    echo ".env aggiornato: ingresso dalla LAN spento (i certificati restano in ops/lan-tls)."
    apply_frontend
    exit 0
fi

# --- on ------------------------------------------------------------------------------------

if ! command -v openssl >/dev/null 2>&1; then
    echo "openssl non trovato: installalo (sudo apt install openssl) e rilancia." >&2
    exit 1
fi

MODE="$(env_get "$ENV_PATH" ACCESS_MODE)"

echo ""
echo "Ingresso HTTPS dalla rete dell'ufficio."
echo ""
echo "Chi è sulla stessa rete della VM potrà aprire la pagina di login (anche dal Wi-Fi ospiti,"
echo "se non è separato). Il traffico è cifrato, e restano il limite ai tentativi di login e la"
echo "verifica in due passaggi. Da internet non cambia nulla."
echo ""

DETECTED_IP="$(detect_ip)"
CURRENT_IP="$(env_get "$ENV_PATH" LAN_HTTPS_IP)"
while true; do
    read -r -p "IP della VM nella rete dell'ufficio [${CURRENT_IP:-$DETECTED_IP}]: " input
    LAN_IP="${input:-${CURRENT_IP:-$DETECTED_IP}}"
    if valid_ipv4 "$LAN_IP"; then
        break
    fi
    echo "Indirizzo non valido: indica un IPv4 (es. 192.168.1.50)." >&2
done
if [ -n "$DETECTED_IP" ] && [ "$LAN_IP" != "$DETECTED_IP" ]; then
    echo "Attenzione: la VM in questo momento usa $DETECTED_IP, non $LAN_IP." >&2
fi

# Il certificato vale per un IP solo: se il DHCP lo cambia, il browser lo rifiuta.
ADDR_LINE=""
if command -v ip >/dev/null 2>&1; then
    ADDR_LINE="$(ip -4 addr show 2>/dev/null | grep -F " $LAN_IP/" || true)"
fi
if [[ "$ADDR_LINE" == *dynamic* ]]; then
    echo ""
    echo "L'IP $LAN_IP è assegnato dal DHCP e può cambiare: il certificato vale solo per questo"
    echo "indirizzo. Conviene renderlo fisso (menu della VM, \"Configura IP statico\", oppure una"
    echo "prenotazione sul router)."
fi

DEFAULT_PORT="$(env_get "$ENV_PATH" LAN_HTTPS_PORT)"
if [ -z "$DEFAULT_PORT" ]; then
    # In modalità Caddy la 443 è di Caddy.
    if [ "$MODE" = "caddy" ]; then DEFAULT_PORT=8443; else DEFAULT_PORT=443; fi
fi
while true; do
    read -r -p "Porta [${DEFAULT_PORT}]: " input
    LAN_PORT="${input:-$DEFAULT_PORT}"
    if ! [[ "$LAN_PORT" =~ ^[0-9]{1,5}$ ]] || [ "$((10#$LAN_PORT))" -lt 1 ] || [ "$((10#$LAN_PORT))" -gt 65535 ]; then
        echo "Porta non valida." >&2
    elif [ "$MODE" = "caddy" ] && { [ "$LAN_PORT" = "443" ] || [ "$LAN_PORT" = "80" ]; }; then
        echo "In modalità Caddy le porte 80 e 443 sono di Caddy: scegline un'altra (es. 8443)." >&2
    else
        break
    fi
done

mkdir -p "$SERVE_DIR"
chmod 700 "$TLS_DIR"

# Autorità del laboratorio: si crea una volta sola, 10 anni. Rifarla vorrebbe dire
# reinstallarla su tutti i dispositivi.
if [ ! -f "$TLS_DIR/ca.key" ] || [ ! -f "$TLS_DIR/ca.crt" ]; then
    echo ""
    echo "Creo l'autorità del laboratorio..."
    (umask 077 && openssl req -x509 -new -newkey rsa:3072 -nodes -sha256 -days 3650 \
        -keyout "$TLS_DIR/ca.key" -out "$TLS_DIR/ca.crt" \
        -subj "/CN=EasyLab LAN ($(hostname))" \
        -addext "basicConstraints=critical,CA:TRUE,pathlen:0" \
        -addext "keyUsage=critical,keyCertSign,cRLSign" 2>/dev/null)
fi

# Certificato del server: si rifà a ogni `on` (nuovo IP, rinnovo), firmato dalla stessa
# autorità. 825 giorni è il massimo che iPhone e Mac accettano.
echo "Creo il certificato per $LAN_IP..."
EXT_FILE="$(mktemp)"
CSR_FILE="$(mktemp)"
trap 'rm -f "$EXT_FILE" "$CSR_FILE"' EXIT
printf '%s\n' \
    "subjectAltName=IP:$LAN_IP" \
    "basicConstraints=critical,CA:FALSE" \
    "keyUsage=critical,digitalSignature,keyEncipherment" \
    "extendedKeyUsage=serverAuth" > "$EXT_FILE"
(umask 077 && openssl req -new -newkey rsa:2048 -nodes -sha256 \
    -keyout "$SERVE_DIR/server.key.new" -out "$CSR_FILE" -subj "/CN=$LAN_IP" 2>/dev/null)
openssl x509 -req -in "$CSR_FILE" -CA "$TLS_DIR/ca.crt" -CAkey "$TLS_DIR/ca.key" \
    -set_serial "0x$(openssl rand -hex 16)" -days 825 -sha256 \
    -extfile "$EXT_FILE" -out "$SERVE_DIR/server.crt.new" 2>/dev/null
mv -f "$SERVE_DIR/server.key.new" "$SERVE_DIR/server.key"
mv -f "$SERVE_DIR/server.crt.new" "$SERVE_DIR/server.crt"
cp -f "$TLS_DIR/ca.crt" "$SERVE_DIR/ca.crt"
chmod 644 "$SERVE_DIR/server.crt" "$SERVE_DIR/ca.crt"

env_set "$ENV_PATH" LAN_HTTPS on
env_set "$ENV_PATH" LAN_HTTPS_IP "$LAN_IP"
env_set "$ENV_PATH" LAN_HTTPS_PORT "$LAN_PORT"
compose_file_set "$ENV_PATH"
echo ".env aggiornato: ingresso dalla LAN acceso."

apply_frontend

URL="$(lan_url "$LAN_IP" "$LAN_PORT")"
FINGERPRINT="$(openssl x509 -in "$TLS_DIR/ca.crt" -noout -fingerprint -sha256 | cut -d= -f2)"
echo ""
echo "Indirizzo dall'ufficio: $URL"
echo ""
echo "Per non vedere l'avviso del browser, installa una volta su ogni PC e telefono il"
echo "certificato del laboratorio: $URL/certificato-lan.crt"
echo "(la guida, alla pagina \"Primo accesso\", spiega come). Impronta SHA-256, da confrontare:"
echo "  $FINGERPRINT"
