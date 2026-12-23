#!/usr/bin/env bash
# For the Proxmox VM (production; reached from outside via the Cloudflare Tunnel, a reverse proxy or the included Caddy).
# Usage: scripts/start-server.sh [--no-build]
set -euo pipefail

NO_BUILD=false
if [ "${1:-}" = "--no-build" ]; then
    NO_BUILD=true
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$REPO_ROOT"

echo ""
echo "Avvio container Docker..."

if [ "$NO_BUILD" = true ]; then
    docker compose up -d
else
    docker compose up --build -d
    # Rebuilt by hand from the code in place: an update left half-done (see FAILED_MARKER in
    # update-status-lib.sh) is now complete, so it must not stay on offer.
    rm -f "$REPO_ROOT/ops/update-status/apply-failed" 2>/dev/null || true
fi

echo ""
echo "Container avviati con successo."

# Il compose legge da solo COMPOSE_FILE dal .env, quindi il comando qui sopra è lo stesso in
# ogni modalità; qui si cambia solo il messaggio. ACCESS_MODE assente = Cloudflare, come sempre.
PUBLIC_DOMAIN="$(grep -E '^PUBLIC_DOMAIN=' .env 2>/dev/null | cut -d= -f2- || true)"
ACCESS_MODE="$(grep -E '^ACCESS_MODE=' .env 2>/dev/null | tail -n1 | cut -d= -f2- || true)"
PROXY_PORT="$(grep -E '^PROXY_PORT=' .env 2>/dev/null | tail -n1 | cut -d= -f2- || true)"

case "$ACCESS_MODE" in
    proxy)
        # Nessun container pubblica 80 o 8080: solo la porta del reverse proxy.
        echo "Modalità: reverse proxy tuo. EasyLab ascolta sulla porta ${PROXY_PORT:-8081} di questa macchina."
        if [ -n "$PUBLIC_DOMAIN" ]; then
            echo "Indirizzo di collegamento, a proxy configurato: https://$PUBLIC_DOMAIN"
        fi
        echo ""
        echo "Se il sito non risponde, controlla il proxy e poi:"
        echo "  docker compose logs -f frontend"
        ;;
    caddy)
        echo "Modalità: Caddy incluso."
        echo "Indirizzo di collegamento: https://$PUBLIC_DOMAIN"
        echo ""
        echo "Il certificato viene richiesto a Let's Encrypt al primo accesso. Se il sito non risponde:"
        echo "  docker compose logs -f caddy"
        ;;
    *)
        # Non si entra più dall'IP della VM: nessun container pubblica porte sull'host, l'unico
        # ingresso è il dominio pubblico servito da Cloudflare Tunnel.
        if [ -n "$PUBLIC_DOMAIN" ]; then
            echo "Indirizzo di collegamento: https://$PUBLIC_DOMAIN"
            echo ""
            echo "Se il sito non risponde, controlla lo stato del tunnel con:"
            echo "  docker compose logs -f cloudflared"
        else
            echo "Nessun dominio configurato: esegui prima 'sudo scripts/install-tunnel.sh'."
        fi
        ;;
esac

# L'ingresso dalla rete dell'ufficio si aggiunge a qualunque modalità (scripts/set-lan-access.sh).
if [ "$(grep -E '^LAN_HTTPS=' .env 2>/dev/null | tail -n1 | cut -d= -f2- || true)" = "on" ]; then
    LAN_IP="$(grep -E '^LAN_HTTPS_IP=' .env | tail -n1 | cut -d= -f2-)"
    LAN_PORT="$(grep -E '^LAN_HTTPS_PORT=' .env | tail -n1 | cut -d= -f2-)"
    echo ""
    if [ "${LAN_PORT:-443}" = "443" ]; then
        echo "Dalla rete dell'ufficio: https://$LAN_IP"
    else
        echo "Dalla rete dell'ufficio: https://$LAN_IP:$LAN_PORT"
    fi
fi
