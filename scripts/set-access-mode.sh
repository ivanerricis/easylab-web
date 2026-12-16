#!/usr/bin/env bash
# For the Proxmox VM / CT. Sceglie come EasyLab viene raggiunto da internet e lo scrive nel .env.
#
# Uso: scripts/set-access-mode.sh <cloudflare|proxy|caddy> [--no-apply]
#
#   cloudflare  Cloudflare Tunnel (la modalità di sempre, nessuna porta in ingresso).
#   proxy       Dietro un reverse proxy dell'utente (nginx, Caddy, Traefik, Nginx Proxy Manager...)
#               che fa l'HTTPS e inoltra alla porta 8081 della VM.
#   caddy       Caddy incluso nello stack: HTTPS automatico con Let's Encrypt, porte 80 e 443.
#
# La scelta sta nel .env e non in un file versionato, perché il .env sopravvive agli
# aggiornamenti (scripts/update-server.sh non lo tocca): se la modalità stesse nel repository,
# un aggiornamento la riporterebbe a Cloudflare. Senza chiavi nuove nel .env vale Cloudflare,
# cioè esattamente lo stack di prima. Per la modalità, compose legge COMPOSE_FILE dal .env e
# aggiunge l'override giusto (compose.proxy.yml o compose.caddy.yml).
#
# Senza --no-apply, al termine ferma i container dell'ingresso che non servono più e chiede
# se avviare subito lo stack. Con --no-apply modifica solo il .env (lo usa install.sh).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
ENV_PATH="$REPO_ROOT/.env"

# shellcheck source=scripts/env-lib.sh
. "$SCRIPT_DIR/env-lib.sh"

usage() {
    echo "Uso: scripts/set-access-mode.sh <cloudflare|proxy|caddy> [--no-apply]" >&2
    exit 1
}

MODE="${1:-}"
APPLY=true
if [ "${2:-}" = "--no-apply" ]; then
    APPLY=false
elif [ -n "${2:-}" ]; then
    usage
fi
case "$MODE" in
    cloudflare | proxy | caddy) ;;
    *) usage ;;
esac

if [ ! -f "$ENV_PATH" ]; then
    echo ".env non trovato in $REPO_ROOT: crealo prima (scripts/edit-env.sh)." >&2
    exit 1
fi

# --- validazione ---------------------------------------------------------------------------
# valid_ipv4 e check_trusted_proxy stanno in env-lib.sh (le usa anche edit-env.sh).

valid_domain() {
    [[ "$1" =~ ^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$ ]]
}

valid_email() {
    [[ "$1" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]]
}

valid_port() {
    [[ "$1" =~ ^[0-9]{1,5}$ ]] && [ "$((10#$1))" -ge 1 ] && [ "$((10#$1))" -le 65535 ]
}

# ask_value ETICHETTA PREDEFINITO: legge il valore in $REPLY_VALUE.
ask_value() {
    local label="$1" default="$2" input
    if [ -n "$default" ]; then
        read -r -p "$label [$default]: " input
        REPLY_VALUE="${input:-$default}"
    else
        read -r -p "$label: " input
        REPLY_VALUE="$input"
    fi
}

# --- raccolta dei valori -------------------------------------------------------------------

echo ""
case "$MODE" in
    cloudflare)
        echo "Modalità di accesso: Cloudflare Tunnel."
        ;;

    proxy)
        echo "Modalità di accesso: dietro un reverse proxy tuo."
        echo ""
        echo "Il proxy fa l'HTTPS (obbligatorio: il cookie di sessione funziona solo in HTTPS) e"
        echo "inoltra a questa macchina, porta 8081. Deve passare l'header Host così com'è e"
        echo "scrivere X-Forwarded-For con l'IP del client. Esempi in docs/DEPLOY.md."
        echo ""
        echo "EasyLab si fida di X-Forwarded-For solo se la connessione arriva dall'indirizzo qui"
        echo "sotto. Se il proxy gira su questa stessa macchina, l'indirizzo che nginx vede è"
        echo "di solito il gateway della rete Docker (es. 172.18.0.1), non 127.0.0.1."
        echo ""

        while true; do
            ask_value "IP o rete del reverse proxy" "$(env_get "$ENV_PATH" TRUSTED_PROXY)"
            if check_trusted_proxy "$REPLY_VALUE"; then
                TRUSTED_PROXY="$REPLY_VALUE"
                break
            fi
            echo "$TRUSTED_ERR" >&2
        done

        while true; do
            ask_value "Indirizzo su cui ascoltare (127.0.0.1 se il proxy è su questa macchina)" \
                "$(env_get "$ENV_PATH" PROXY_BIND || true)"
            PROXY_BIND="${REPLY_VALUE:-0.0.0.0}"
            if valid_ipv4 "$PROXY_BIND"; then
                break
            fi
            echo "Indirizzo non valido: indica un IPv4 (es. 0.0.0.0 o 127.0.0.1)." >&2
        done

        while true; do
            current="$(env_get "$ENV_PATH" PROXY_PORT)"
            ask_value "Porta su cui ascoltare" "${current:-8081}"
            PROXY_PORT="$REPLY_VALUE"
            if valid_port "$PROXY_PORT"; then
                break
            fi
            echo "Porta non valida." >&2
        done

        while true; do
            ask_value "Dominio pubblico (solo per mostrarlo; vuoto = nessuno)" \
                "$(env_get "$ENV_PATH" PUBLIC_DOMAIN)"
            if [ -z "$REPLY_VALUE" ] || valid_domain "$REPLY_VALUE"; then
                PUBLIC_DOMAIN="$REPLY_VALUE"
                break
            fi
            echo "Dominio non valido. Inserisci solo il nome host, senza https:// e senza percorsi." >&2
        done
        ;;

    caddy)
        echo "Modalità di accesso: Caddy incluso (HTTPS automatico)."
        echo ""
        echo "Servono: un record DNS che punta l'IP pubblico di questa rete, e le porte 80 e 443"
        echo "(TCP, e 443 UDP) inoltrate dal router a questa macchina e libere. Su porte"
        echo "diverse da 80/443 Let's Encrypt non può emettere il certificato."
        echo ""

        while true; do
            ask_value "Dominio pubblico" "$(env_get "$ENV_PATH" PUBLIC_DOMAIN)"
            if valid_domain "$REPLY_VALUE"; then
                PUBLIC_DOMAIN="$REPLY_VALUE"
                break
            fi
            echo "Dominio non valido. Inserisci solo il nome host, senza https:// e senza percorsi." >&2
        done

        while true; do
            ask_value "Email per Let's Encrypt (avvisi di scadenza)" "$(env_get "$ENV_PATH" ACME_EMAIL)"
            if valid_email "$REPLY_VALUE"; then
                ACME_EMAIL="$REPLY_VALUE"
                break
            fi
            echo "Email non valida." >&2
        done
        ;;
esac

# --- scrittura del .env --------------------------------------------------------------------

case "$MODE" in
    cloudflare)
        # Tornare a Cloudflare vuol dire togliere ogni chiave delle altre modalità: senza
        # ACCESS_MODE gli script ragionano come sempre, e COMPOSE_FILE (riscritto qui sotto)
        # torna allo stack base, più l'ingresso dalla LAN se è acceso. PUBLIC_DOMAIN resta,
        # serve anche al tunnel.
        for key in ACCESS_MODE TRUSTED_PROXY PROXY_BIND PROXY_PORT ACME_EMAIL CADDY_SUBNET CADDY_IP CADDY_IP_RANGE; do
            env_unset "$ENV_PATH" "$key"
        done
        ;;
    proxy)
        env_set "$ENV_PATH" ACCESS_MODE proxy
        env_set "$ENV_PATH" TRUSTED_PROXY "$TRUSTED_PROXY"
        env_set "$ENV_PATH" PROXY_BIND "$PROXY_BIND"
        env_set "$ENV_PATH" PROXY_PORT "$PROXY_PORT"
        env_set "$ENV_PATH" PUBLIC_DOMAIN "$PUBLIC_DOMAIN"
        for key in ACME_EMAIL CADDY_SUBNET CADDY_IP CADDY_IP_RANGE; do
            env_unset "$ENV_PATH" "$key"
        done
        ;;
    caddy)
        env_set "$ENV_PATH" ACCESS_MODE caddy
        env_set "$ENV_PATH" PUBLIC_DOMAIN "$PUBLIC_DOMAIN"
        env_set "$ENV_PATH" ACME_EMAIL "$ACME_EMAIL"
        # CADDY_SUBNET, CADDY_IP e CADDY_IP_RANGE, se già nel .env, restano: sono scelte a mano.
        for key in TRUSTED_PROXY PROXY_BIND PROXY_PORT; do
            env_unset "$ENV_PATH" "$key"
        done
        ;;
esac

# Dopo ACCESS_MODE: COMPOSE_FILE si ricava da lì e da LAN_HTTPS (scripts/env-lib.sh).
compose_file_set "$ENV_PATH"

if [ "$MODE" = "caddy" ] && [ "$(env_get "$ENV_PATH" LAN_HTTPS)" = "on" ] && [ "$(env_get "$ENV_PATH" LAN_HTTPS_PORT)" = "443" ]; then
    echo "" >&2
    echo "Attenzione: l'ingresso dalla LAN usa la porta 443, che in modalità Caddy serve a Caddy." >&2
    echo "Cambiala con: scripts/set-lan-access.sh on" >&2
fi

echo ""
echo ".env aggiornato: modalità di accesso \"$MODE\"."

if [ "$MODE" = "cloudflare" ] && [ ! -f "$REPO_ROOT/ops/cloudflared/config.yml" ]; then
    echo ""
    echo "Il tunnel Cloudflare non è ancora configurato su questa macchina:"
    echo "  sudo scripts/install-tunnel.sh"
fi

if [ "$APPLY" = false ]; then
    exit 0
fi

# --- container dell'ingresso che non servono più -------------------------------------------

# Il compose con un profilo spento non ferma il container già esistente, e `restart: always`
# lo rimetterebbe in piedi a ogni riavvio del demone: va tolto a mano, una volta.
remove_container() {
    local name="$1"
    if docker ps -a --format '{{.Names}}' 2>/dev/null | grep -qx "$name"; then
        echo "Rimuovo il container $name (non serve in questa modalità)..."
        docker rm -f "$name" >/dev/null
    fi
}

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
    echo ""
    echo "Docker non è raggiungibile da questo utente: salto lo stop dei container."
    echo "Per applicare la modalità: scripts/start-server.sh (e, se serve, 'docker rm -f cloudflared caddy')."
    exit 0
fi

if [ "$MODE" != "cloudflare" ]; then
    remove_container cloudflared
fi
if [ "$MODE" != "caddy" ]; then
    remove_container caddy
fi

echo ""
read -r -p "Avviare ora lo stack con la nuova modalità? [S/n]: " answer
case "${answer,,}" in
    n | no) echo "Per applicarla più tardi: scripts/start-server.sh" ;;
    *) "$SCRIPT_DIR/start-server.sh" ;;
esac
