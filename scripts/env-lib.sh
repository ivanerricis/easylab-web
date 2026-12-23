#!/usr/bin/env bash
# Funzioni per leggere e scrivere il .env senza perdere il resto del file. Si include con
# `. scripts/env-lib.sh` da set-access-mode.sh e edit-env.sh; da sola non fa nulla.
#
# Perché esiste: il .env contiene chiavi che non tutti gli script conoscono (le modalità di
# accesso, COMPOSE_FILE, valori messi a mano). Riscrivere il file da una lista fissa di chiavi,
# come faceva edit-env.sh, le avrebbe cancellate in silenzio; qui si tocca solo la riga che
# interessa e tutto il resto (commenti, righe vuote, chiavi sconosciute) resta com'è.

# env_get FILE CHIAVE: stampa il valore (l'ultima occorrenza), vuoto se la chiave manca.
env_get() {
    local file="$1" key="$2"
    [ -f "$file" ] || return 0
    { grep -E "^${key}=" "$file" || true; } | tail -n1 | cut -d= -f2-
}

# env_set FILE CHIAVE VALORE: sostituisce la riga della chiave (eliminando eventuali doppioni)
# o la aggiunge in fondo. Il valore passa per l'ambiente di awk e non per `-v`, così i backslash
# non vengono interpretati. La scrittura riusa il file esistente (cat >), quindi permessi e
# proprietario del .env non cambiano.
env_set() {
    local file="$1" key="$2" value="$3" tmp
    [ -f "$file" ] || : > "$file"
    tmp="$(mktemp "$file.XXXXXX")"
    ENV_KEY="$key" ENV_VALUE="$value" awk '
        BEGIN { k = ENVIRON["ENV_KEY"]; v = ENVIRON["ENV_VALUE"]; done = 0 }
        index($0, k "=") == 1 { if (!done) { print k "=" v; done = 1 } next }
        { print }
        END { if (!done) print k "=" v }
    ' "$file" > "$tmp"
    cat "$tmp" > "$file"
    rm -f "$tmp"
}

# env_unset FILE CHIAVE: toglie la riga della chiave, se c'è.
env_unset() {
    local file="$1" key="$2" tmp
    [ -f "$file" ] || return 0
    tmp="$(mktemp "$file.XXXXXX")"
    ENV_KEY="$key" awk 'index($0, ENVIRON["ENV_KEY"] "=") != 1 { print }' "$file" > "$tmp"
    cat "$tmp" > "$file"
    rm -f "$tmp"
}

# --- database ----------------------------------------------------------------------------------

# Una password casuale di 48 caratteri esadecimali.
generate_password() {
    head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'
}

# Questi valori finiscono in DATABASE_URL (docker-compose.yml) senza codifica: "@", "/", "#" o "$"
# la romperebbero, e il backend non partirebbe.
valid_db_password() {
    [[ "$1" =~ ^[A-Za-z0-9._~-]{12,}$ ]]
}

valid_db_name() {
    [[ "$1" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]
}

# --- validazione degli indirizzi ---------------------------------------------------------

valid_ipv4() {
    local ip="$1" octet
    [[ "$ip" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || return 1
    local IFS=.
    for octet in $ip; do
        [ "$((10#$octet))" -le 255 ] || return 1
    done
}

# Imposta TRUSTED_ERR e ritorna 1 se il valore non è un indirizzo o una rete accettabile.
# Si fida di ciò che il proxy scrive in X-Forwarded-For: una rete troppo larga (o l'intero
# internet) permetterebbe a chiunque di scegliersi l'IP e quindi di aggirare il limite ai
# tentativi di login.
check_trusted_proxy() {
    local value="$1" addr prefix="" max
    TRUSTED_ERR=""
    if [ -z "$value" ]; then
        TRUSTED_ERR="L'indirizzo del proxy è obbligatorio."
        return 1
    fi
    addr="${value%%/*}"
    if [[ "$value" == */* ]]; then
        prefix="${value#*/}"
    fi
    if valid_ipv4 "$addr"; then
        max=32
    elif [[ "$addr" == *:* && "$addr" =~ ^[0-9A-Fa-f:]+$ ]]; then
        max=128
    else
        TRUSTED_ERR="Indirizzo non valido: indica un IP (es. 192.168.1.10) o una rete (es. 192.168.1.0/24)."
        return 1
    fi
    if [ -n "$prefix" ]; then
        if ! [[ "$prefix" =~ ^[0-9]{1,3}$ ]] || [ "$((10#$prefix))" -gt "$max" ]; then
            TRUSTED_ERR="Lunghezza della rete non valida: /$prefix."
            return 1
        fi
        if [ "$((10#$prefix))" -eq 0 ]; then
            TRUSTED_ERR="Rifiutato: /0 vorrebbe dire fidarsi di tutto internet."
            return 1
        fi
    fi
    if [[ "$addr" =~ ^(0+\.){3}0+$ || "$addr" =~ ^[0:]+$ ]]; then
        TRUSTED_ERR="Rifiutato: l'indirizzo nullo non è un proxy."
        return 1
    fi
}

# --- COMPOSE_FILE ----------------------------------------------------------------------------

# compose_file_set FILE: riscrive COMPOSE_FILE da ACCESS_MODE e LAN_HTTPS, le due scelte che
# aggiungono un override alla compose. Lo usano set-access-mode.sh e set-lan-access.sh: se
# ognuno scrivesse COMPOSE_FILE per conto suo, cambiare modalità di accesso spegnerebbe in
# silenzio l'ingresso dalla LAN, e viceversa. Senza nessun override la chiave sparisce, e lo
# stack è quello base (Cloudflare Tunnel), come sempre.
compose_file_set() {
    local file="$1" mode lan value="docker-compose.yml" extra=false
    mode="$(env_get "$file" ACCESS_MODE)"
    lan="$(env_get "$file" LAN_HTTPS)"
    case "$mode" in
        proxy | caddy)
            value="$value:compose.$mode.yml"
            extra=true
            ;;
    esac
    if [ "$lan" = "on" ]; then
        value="$value:compose.lan.yml"
        extra=true
    fi
    if [ "$extra" = true ]; then
        env_set "$file" COMPOSE_FILE "$value"
    else
        env_unset "$file" COMPOSE_FILE
    fi
}
