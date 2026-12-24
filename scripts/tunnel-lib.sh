# shellcheck shell=bash
# Shared by install-tunnel.sh and update-server.sh (sourced, not executed).
#
# cert.pem authorizes the whole Cloudflare account zone: whoever holds it can create tunnels and DNS
# records. Only install-tunnel.sh needs it. The running tunnel gets by with config.yml and
# easylab.json (it takes the tunnel id from the credentials), so the certificate lives in a
# directory the container does not mount.
TUNNEL_CONFIG_DIR="$REPO_ROOT/ops/cloudflared"
TUNNEL_ACCOUNT_DIR="$REPO_ROOT/ops/cloudflared-account"

# Moves the certificate of the installations made before this split. The container needs no restart.
separate_tunnel_cert() {
    [ -f "$TUNNEL_CONFIG_DIR/cert.pem" ] || return 0
    mkdir -p "$TUNNEL_ACCOUNT_DIR" &&
        chmod 700 "$TUNNEL_ACCOUNT_DIR" &&
        chown --reference="$TUNNEL_CONFIG_DIR/cert.pem" "$TUNNEL_ACCOUNT_DIR" &&
        mv -f "$TUNNEL_CONFIG_DIR/cert.pem" "$TUNNEL_ACCOUNT_DIR/cert.pem"
}
