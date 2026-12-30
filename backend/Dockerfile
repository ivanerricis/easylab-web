FROM node:24-trixie-slim AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

# tsconfig.build.json estende tsconfig.json: servono entrambi, altrimenti
# `npm run build` fallisce con TS5058.
COPY tsconfig.json tsconfig.build.json ./
COPY drizzle.config.ts ./
COPY src ./src

RUN npm run build

# Debian 13 (trixie) slim, non Alpine: su Alpine il client PostgreSQL arrivava dai pacchetti della
# distribuzione, e Alpine 3.25 ha tolto `postgresql16-client`, quindi l'immagine restava bloccata
# sulla 3.24. Qui il client viene dal repository ufficiale PostgreSQL (PGDG), che pubblica ogni
# versione maggiore per ogni Debian: la base si aggiorna senza toccare il client.
# Il client resta alla versione del server (postgres:16): un pg_dump piu' nuovo scrive dump che un
# server 16 non ripristina (il 17, per esempio, mette `SET transaction_timeout`).
FROM node:24-trixie-slim

WORKDIR /app

ENV NODE_ENV=production
# tzdata: senza le regole DST dei fusi orari nominati (es. Europe/Rome) Node.js ricade su UTC
# nonostante TZ sia impostata. Nella slim di trixie non e' compreso, va installato.
ENV TZ=Europe/Rome

# curl e gnupg servono solo a registrare la chiave PGDG e si tolgono subito dopo; tar, gzip e
# setpriv (util-linux, usato da docker-entrypoint.sh) sono gia' nella base.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl gnupg \
    && install -d /usr/share/postgresql-common/pgdg \
    && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc \
        | gpg --dearmor -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.gpg \
    && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.gpg] https://apt.postgresql.org/pub/repos/apt trixie-pgdg main" \
        > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client-16 smbclient tzdata \
    && apt-get purge -y --auto-remove curl gnupg \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci --omit=dev

COPY drizzle ./drizzle
COPY public ./public
COPY migrate.js ./migrate.js
COPY reset-admin-password.js ./reset-admin-password.js
COPY restore-backup.js ./restore-backup.js
COPY create-backup-archive.js ./create-backup-archive.js
COPY send-update-alert.js ./send-update-alert.js
COPY --from=builder /app/dist ./dist

# L'immagine node porta gia' l'utente non privilegiato `node` (uid 1000, lo stesso che aveva su
# Alpine: i volumi gia' esistenti restano suoi).
# I file dell'app restano di root e in sola lettura per lui: l'unica cosa che il backend
# scrive sta nei quattro percorsi montati, che l'entrypoint gli assegna all'avvio.
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["npm", "run", "start"]