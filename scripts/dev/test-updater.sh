#!/usr/bin/env bash
# Prova degli script di aggiornamento a tag (scripts/check-updates.sh, update-server.sh e la loro
# libreria), come girano sul server: root, git, jq e ssh-keygen. Costruisce un "origin" e un
# "server" in /t con chiavi di prova generate al momento, e un docker finto: non tocca niente di
# vero. Da lanciare da Linux o da un container, dalla radice del repository:
#
#   docker run --rm -v "$PWD:/src:ro" debian:12-slim bash /src/scripts/dev/test-updater.sh
#
# (da Windows, con MSYS_NO_PATHCONV=1 davanti). Con DEBUG=1 stampa l'output degli script.
# Scenari: nessuna novità, commit in main senza tag, tag firmato nuovo, tag con la chiave sbagliata
# o non firmato, aggiornamento al tag, stessa versione, server più avanti dell'ultimo tag, nessun
# tag valido, ops/allowed_signers mancante, avanzamento, build fallita (rollback del codice),
# avvio fallito (versione ancora proposta), backup fallito o assente nell'immagine, interruzione
# con SIGTERM, versione che riscrive lo script in esecuzione, spegnimento con Docker bloccato, arresto
# brusco, check in contemporanea, richiesta doppia, email dall'host.
set -uo pipefail

apt-get update -qq >/dev/null 2>&1 && apt-get install -y -qq git jq openssh-client >/dev/null 2>&1
git config --global user.email test@example.com
git config --global user.name Test
git config --global init.defaultBranch main
git config --global core.autocrlf false
git config --global --add safe.directory '*'

T=/t; rm -rf $T; mkdir -p $T/bin; cd $T
ssh-keygen -q -t ed25519 -N "" -f key >/dev/null
ssh-keygen -q -t ed25519 -N "" -f evil >/dev/null

# Un docker e un systemctl finti: lo scenario prova la logica, non ricostruisce container.
# Cosa far fallire si sceglie con i file in $T/mode: backup, build, up, pull, noimage,
# slowbuild, slowtag, progress, alert.
mkdir -p mode image
touch image/create-backup-archive.js
cat >bin/docker <<'EOF'
#!/bin/sh
M=/t/mode
case "$1 $2" in
    "compose run")
        case "$*" in *send-update-alert.js*) echo "$*" >>/t/alert.log; [ ! -e $M/alert ] || exit 1; exit 0 ;; esac
        # Il comando passato al container gira davvero, in una finta immagine installata.
        while [ "$1" != backend ]; do shift; done
        shift; cd /t/image && exec "$@" ;;
    "compose ps") [ ! -e $M/healthy ] || echo "backend healthy"; exit 0 ;;
    "tag "*) [ ! -e $M/slowtag ] || sleep 30 ;;
    "compose config") echo masso-backend; exit 0 ;;
    "image inspect") [ ! -e $M/noimage ] || exit 1; echo sha256:abc; exit 0 ;;
esac
echo "docker $*"
case "$1 $2" in
    "compose build")
        if [ -e $M/progress ]; then
            echo "#11 [backend builder 2/9] RUN npm ci"
            echo "#12 [frontend 5/7] RUN npm run build"
            sleep 5
            echo "#13 [backend stage-1 3/4] COPY dist"
            sleep 4
        fi
        [ ! -e $M/slowbuild ] || sleep 30
        [ ! -e $M/build ] || { echo "#12 [backend 5/9] RUN boom"; sleep 4; exit 1; } ;;
    "compose pull") [ ! -e $M/pull ] || exit 1 ;;
    "compose up") [ ! -e $M/up ] || exit 1 ;;
esac
exit 0
EOF
cat >bin/node <<'EOF'
#!/bin/sh
[ ! -e /t/mode/backup ] || { echo "disco pieno" >&2; exit 1; }
echo db-backup-20260101-000000.tar.gz
EOF
printf '#!/bin/sh\necho "$*" >>/t/systemctl.log\n[ "$1" != daemon-reload ] || exit 0\necho inactive\nexit 3\n' >bin/systemctl
chmod +x bin/*; export PATH="$T/bin:$PATH"

pass=0; fail=0
ok() { pass=$((pass + 1)); echo "  ok   $1"; }
ko() { fail=$((fail + 1)); echo "  FAIL $1 (atteso: $2, trovato: $3)"; }
expect() { [ "$2" = "$3" ] && ok "$1" || ko "$1" "$2" "$3"; }

git init -q --bare origin.git
git clone -q origin.git dev 2>/dev/null
cd dev
mkdir -p scripts ops/systemd
for f in /src/ops/systemd/*; do tr -d '\r' < "$f" > "ops/systemd/${f##*/}"; done
for f in update-status-lib.sh check-updates.sh update-server.sh systemd-units-lib.sh tunnel-lib.sh; do tr -d '\r' < /src/scripts/$f > scripts/$f; done
printf 'test@example.com namespaces="git" %s\n' "$(cut -d' ' -f1,2 $T/key.pub)" >ops/allowed_signers
echo v1 >app.txt; echo "services: {}" >docker-compose.yml
git add -A; git commit -q -m "release 1.0"
sign() { git -c gpg.format=ssh -c user.signingkey="$1" tag -s "$2" -m "$2" >/dev/null 2>&1; }
sign $T/key.pub v1.0.0
git push -q origin main --tags 2>/dev/null

cd $T; git clone -q origin.git server 2>/dev/null
SRV=$T/server
status() { jq -r "$1" $SRV/ops/update-status/status.json; }
run() { (cd $SRV && bash scripts/"$1" >$T/out.log 2>&1); rc=$?; [ -n "${DEBUG:-}" ] && sed "s/^/    | /" $T/out.log >&2; echo $rc; }

echo "A) server su v1.0.0, nessuna novità"
expect "check esce bene" 0 "$(run check-updates.sh)"
expect "versione installata" "v1.0.0" "$(status .currentVersion)"
expect "nessun aggiornamento" "false" "$(status .updateAvailable)"

echo "B) commit nuovo in main senza tag: non è un aggiornamento"
cd $T/dev; echo v2 >app.txt; git commit -qam "work after 1.0"; git push -q origin main 2>/dev/null
run check-updates.sh >/dev/null
expect "main avanti ma niente offerto" "false" "$(status .updateAvailable)"
expect "remoteVersion vuota" "null" "$(status .remoteVersion)"

echo "C) tag firmato v1.1.0: ora c'è un aggiornamento"
cd $T/dev; echo v3 >app.txt; mkdir -p .github/release-notes; printf '## Novità\n\n- Cosa porta la 1.1\n' >.github/release-notes/v1.1.0.md
git add -A; git commit -qm "feature"; sign $T/key.pub v1.1.0; git push -q origin main --tags 2>/dev/null
run check-updates.sh >/dev/null
expect "disponibile" "true" "$(status .updateAvailable)"
expect "offre v1.1.0" "v1.1.0" "$(status .remoteVersion)"
expect "note della versione offerta, lette dal tag" "- Cosa porta la 1.1" "$(status .remoteNotes | tail -n 1)"
expect "v1.0.0 non ha note" "null" "$(status .currentNotes)"

echo "D) tag con la chiave sbagliata e tag non firmato: ignorati"
cd $T/dev; echo v4 >app.txt; git commit -qam "more"; sign $T/evil.pub v9.0.0; git tag -a v8.0.0 -m unsigned; git push -q origin main --tags 2>/dev/null
run check-updates.sh >/dev/null
expect "offre ancora v1.1.0" "v1.1.0" "$(status .remoteVersion)"

echo "E) aggiornamento al tag"
before=$(git -C $SRV rev-parse HEAD)
expect "update esce bene" 0 "$(run update-server.sh)"
expect "HEAD sul commit del tag" "$(git -C $T/dev rev-parse v1.1.0^{commit})" "$(git -C $SRV rev-parse HEAD)"
expect "non sul commit di main" "false" "$([ "$(git -C $SRV rev-parse HEAD)" = "$(git -C $T/dev rev-parse main)" ] && echo true || echo false)"
expect "stato success" "success" "$(status .lastUpdateStatus)"
expect "versione installata aggiornata" "v1.1.0" "$(status .currentVersion)"
expect "niente più aggiornamenti" "false" "$(status .updateAvailable)"
expect "note della versione appena installata" "- Cosa porta la 1.1" "$(status .currentNotes | tail -n 1)"
expect "niente note di un aggiornamento offerto" "null" "$(status .remoteNotes)"
status .log | grep -q "docker compose pull db" && ok "ha scaricato le correzioni di Postgres" || ko "pull" "si" "no"
status .log | grep -q "docker compose build --pull" && ok "ha ricostruito i container" || ko "ricostruzione" "si" "no"
status .log | grep -q "docker compose up -d --remove-orphans" && ok "poi li ha avviati" || ko "avvio" "si" "no"
status .log | grep -q "backup: db-backup-20260101-000000" && ok "prima ha fatto il backup" || ko "backup" "si" "no"
[ "$before" != "$(git -C $SRV rev-parse HEAD)" ] && ok "il codice è cambiato" || ko "codice cambiato" "si" "no"

echo "F) riapplicare la stessa versione è permesso"
expect "update esce bene" 0 "$(run update-server.sh)"

echo "G) server più avanti dell'ultimo tag: nessun ritorno indietro"
git -C $SRV fetch -q --all 2>/dev/null; git -C $SRV reset -q --hard origin/main
ahead=$(git -C $SRV rev-parse HEAD)
expect "update rifiutato" 1 "$(run update-server.sh)"
expect "il codice non si è mosso" "$ahead" "$(git -C $SRV rev-parse HEAD)"
expect "stato failed" "failed" "$(status .lastUpdateStatus)"
echo "$(status .lastError)" | grep -q "più vecchia" && ok "messaggio chiaro" || ko "messaggio" "più vecchia" "$(status .lastError)"
run check-updates.sh >/dev/null
expect "non propone di tornare indietro" "false" "$(status .updateAvailable)"
expect "versione mostrata con i commit in più" "v1.1.0 + 1 commit" "$(status .currentVersion)"
expect "con i commit in più, le note dell'ultimo tag" "- Cosa porta la 1.1" "$(status .currentNotes | tail -n 1)"

echo "H) nessun tag firmato valido"
cd $T; rm -rf noserver origin2.git; git clone -q --bare origin.git origin2.git 2>/dev/null
git -C origin2.git for-each-ref --format='%(refname)' refs/tags | xargs -n1 git -C origin2.git update-ref -d
git clone -q origin2.git noserver 2>/dev/null; SRV=$T/noserver
expect "update rifiutato" 1 "$(run update-server.sh)"
echo "$(status .lastError)" | grep -q "Nessuna versione firmata" && ok "messaggio chiaro" || ko "messaggio" "Nessuna versione firmata" "$(status .lastError)"
expect "check non offre nulla" "false" "$(run check-updates.sh >/dev/null; status .updateAvailable)"

echo "I) manca ops/allowed_signers"
SRV=$T/server; rm -f $SRV/ops/allowed_signers
expect "update rifiutato" 1 "$(run update-server.sh)"
echo "$(status .lastError)" | grep -q "Manca ops/allowed_signers" && ok "messaggio chiaro" || ko "messaggio" "Manca ops/allowed_signers" "$(status .lastError)"

echo "J) avanzamento durante la ricostruzione"
cd $T; rm -rf progserver; git clone -q origin.git progserver 2>/dev/null; SRV=$T/progserver
git -C $SRV reset -q --hard v1.0.0
# Una build lenta che stampa righe come BuildKit: lo stato deve cambiare mentre gira, non solo alla fine.
touch $T/mode/progress
(cd $SRV && bash scripts/update-server.sh >$T/out.log 2>&1) &
sleep 6
expect "durante la build la fase è build" "build" "$(status .phase)"
expect "servizio in costruzione" "frontend" "$(status .build.service)"
expect "passo n" "5" "$(status .build.step)"
expect "passo m" "7" "$(status .build.total)"
status .log | grep -q "npm run build" && ok "il log si aggiorna durante la build" || ko "log durante la build" "si" "no"
wait
expect "a fine corsa success" "success" "$(status .lastUpdateStatus)"
expect "build azzerato a fine corsa" "null" "$(status .build)"

echo "K) la build fallisce: il ciclo si ferma e lo stato è failed"
git -C $SRV reset -q --hard v1.0.0
rm $T/mode/progress; touch $T/mode/build
expect "update fallisce" 1 "$(run update-server.sh)"
expect "stato failed" "failed" "$(status .state)"
sleep 4
expect "lo stato resta failed (nessuno lo riscrive)" "failed" "$(status .state)"

rm -f $T/mode/*

# Un server nuovo, fermo alla v1.0.0.
fresh() {
    cd $T; rm -rf "$1"; git clone -q origin.git "$1" 2>/dev/null; SRV=$T/$1
    git -C $SRV reset -q --hard v1.0.0
}
head_of() { git -C $SRV rev-parse HEAD; }
v100=$(git -C $T/dev rev-parse 'v1.0.0^{commit}')
v110=$(git -C $T/dev rev-parse 'v1.1.0^{commit}')
marker() { [ -e $SRV/ops/update-status/apply-failed ] && echo si || echo no; }
says() { status .lastError | grep -q "$2" && ok "$1" || ko "$1" "$2" "$(status .lastError)"; }
offer() { status '"\(.updateAvailable) \(.remoteVersion)"'; }

echo "L) build fallita: il codice torna alla versione in esecuzione"
fresh buildfail; touch $T/mode/build
expect "update fallisce" 1 "$(run update-server.sh)"
expect "HEAD tornato a v1.0.0" "$v100" "$(head_of)"
expect "versione mostrata" "v1.0.0" "$(status .currentVersion)"
expect "stato failed" "failed" "$(status .state)"
expect "ancora proposto" "true v1.1.0" "$(offer)"
expect "nessun segno di installazione a metà" "no" "$(marker)"
says "messaggio: resta la versione di prima" "versione di prima"
status .log | grep -q "docker tag sha256:abc masso-backend" && ok "rimette il nome alle immagini di prima" || ko "docker tag" "si" "no"
run check-updates.sh >/dev/null
expect "dopo il check: versione vecchia" "v1.0.0" "$(status .currentVersion)"
expect "dopo il check: aggiornamento disponibile" "true v1.1.0" "$(offer)"
rm $T/mode/build
expect "il nuovo tentativo riesce" 0 "$(run update-server.sh)"
expect "v1.1.0 installata" "v1.1.0" "$(status .currentVersion)"

echo "M) avvio fallito: niente rollback, la versione resta proposta"
fresh upfail; touch $T/mode/up
expect "update fallisce" 1 "$(run update-server.sh)"
expect "HEAD resta sul tag" "$v110" "$(head_of)"
expect "stato failed" "failed" "$(status .lastUpdateStatus)"
expect "versione segnata come non completata" "v1.1.0 (non completata)" "$(status .currentVersion)"
expect "ancora proposto" "true v1.1.0" "$(offer)"
says "messaggio: a metà" "a metà"
says "messaggio: nome del backup" "db-backup-20260101-000000.tar.gz"
run check-updates.sh >/dev/null
expect "dopo il check ancora disponibile" "true v1.1.0" "$(offer)"
rm $T/mode/up; touch $T/mode/build
expect "nuovo tentativo con build fallita" 1 "$(run update-server.sh)"
expect "HEAD non si muove" "$v110" "$(head_of)"
run check-updates.sh >/dev/null
expect "resta disponibile" "true v1.1.0" "$(offer)"
expect "resta il segno" "si" "$(marker)"
rm $T/mode/build
expect "poi riesce" 0 "$(run update-server.sh)"
expect "segno rimosso" "no" "$(marker)"
run check-updates.sh >/dev/null
expect "niente più aggiornamenti" "false" "$(status .updateAvailable)"
expect "versione pulita" "v1.1.0" "$(status .currentVersion)"

echo "M2) segno di un tentativo vecchio e codice spostato a mano: ignorato"
git -C $SRV rev-parse 'v1.0.0^{commit}' >$SRV/ops/update-status/apply-failed
run check-updates.sh >/dev/null
expect "niente aggiornamenti" "false" "$(status .updateAvailable)"

echo "N) backup fallito: non cambia nulla"
fresh backupfail; touch $T/mode/backup
expect "update fallisce" 1 "$(run update-server.sh)"
expect "HEAD fermo" "$v100" "$(head_of)"
expect "nessun segno" "no" "$(marker)"
says "messaggio sul backup" "aggiornamento non è riuscito"
says "con la causa" "disco pieno"
expect "fase dove si è fermato" "backup" "$(status .phase)"
status .log | grep -q "docker compose build" && ko "nessuna build" "no" "si" || ok "nessuna build"
rm $T/mode/backup

echo "O) l'immagine installata non ha lo script di backup: si va avanti"
fresh noscript; rm $T/image/create-backup-archive.js
expect "update esce bene" 0 "$(run update-server.sh)"
expect "installata" "v1.1.0" "$(status .currentVersion)"
status .log | grep -q "senza backup automatico" && ok "lo scrive nel log" || ko "avviso" "si" "no"
touch $T/image/create-backup-archive.js

echo "P) SIGTERM durante la build (tempo massimo di systemd)"
fresh sigterm; touch $T/mode/slowbuild
# setsid + kill al gruppo: come systemd, che il segnale lo manda a tutto il cgroup.
cd $SRV
setsid bash scripts/update-server.sh >$T/out.log 2>&1 &
upid=$!
sleep 4
kill -TERM -- -$upid
wait $upid
expect "stato failed" "failed" "$(status .state)"
says "messaggio: interrotto" "interrotto"
expect "codice riportato indietro" "$v100" "$(head_of)"
expect "ancora proposto" "true v1.1.0" "$(offer)"
rm $T/mode/slowbuild

echo "Q) la versione nuova riscrive lo script in esecuzione"
cd $T/dev; git checkout -q -B big v1.1.0
# Righe in testa: se bash rileggesse il file sostituito, ripartirebbe da un punto a caso.
{ head -n 1 scripts/update-server.sh; for i in $(seq 1 200); do echo "# riga $i di riempimento"; done; tail -n +2 scripts/update-server.sh; } >new.sh
cat new.sh >scripts/update-server.sh; rm new.sh
git commit -qam "rewrite the updater"; sign $T/key.pub v1.2.0; git push -q origin big --tags 2>/dev/null
fresh selfrewrite; touch $T/mode/build
expect "rollback con lo script riscritto" 1 "$(run update-server.sh)"
expect "HEAD tornato" "$v100" "$(head_of)"
expect "stato failed" "failed" "$(status .state)"
rm $T/mode/build
expect "update con lo script riscritto" 0 "$(run update-server.sh)"
expect "v1.2.0" "v1.2.0" "$(status .currentVersion)"

echo "R) immagine di Postgres non scaricabile"
fresh pullfail; touch $T/mode/pull
expect "con l'immagine già presente si va avanti" 0 "$(run update-server.sh)"
status .log | grep -q "uso quella già presente" && ok "lo scrive nel log" || ko "avviso" "si" "no"
fresh pullnone; touch $T/mode/noimage
expect "senza immagine l'aggiornamento si ferma" 1 "$(run update-server.sh)"
expect "prima di toccare i container" "$v100" "$(head_of)"
rm -f $T/mode/*

echo "S) file di systemd e certificato del tunnel"
U=/etc/systemd/system; mkdir -p $U; rm -f $U/easylab-* $T/systemctl.log
fresh units
echo vecchio >$U/easylab-update.service
mkdir -p $SRV/ops/cloudflared; echo cert >$SRV/ops/cloudflared/cert.pem; echo cred >$SRV/ops/cloudflared/easylab.json
expect "update esce bene" 0 "$(run update-server.sh)"
grep -q "^TimeoutStartSec=2h" $U/easylab-update.service && ok "unità installata aggiornata" || ko "unità" "nuova" "vecchia"
grep -q "^WorkingDirectory=$SRV$" $U/easylab-update.service && ok "con il percorso del server" || ko "percorso" "$SRV" "altro"
expect "le unità non installate restano fuori" "easylab-update.service" "$(ls -A $U | grep easylab | tr '\n' ' ' | sed 's/ $//')"
grep -q daemon-reload $T/systemctl.log && ok "systemd le rilegge" || ko "daemon-reload" "si" "no"
expect "certificato spostato" "cert" "$(cat $SRV/ops/cloudflared-account/cert.pem)"
expect "nella cartella del tunnel restano le credenziali" "easylab.json" "$(ls -A $SRV/ops/cloudflared)"
rm -f $U/easylab-*
fresh nounits
expect "senza unità installate esce bene" 0 "$(run update-server.sh)"
expect "e non ne installa" "" "$(ls -A $U | grep easylab)"

echo "T) spegnimento con Docker che non risponde: l'esito c'è già prima del ritorno alla versione di prima"
fresh hangtag; touch $T/mode/slowbuild $T/mode/slowtag; cd $SRV
setsid bash scripts/update-server.sh >$T/out.log 2>&1 &
upid=$!
sleep 4; kill -TERM -- -$upid; sleep 2
expect "stato failed" "failed" "$(status .state)"
says "messaggio: interrotto" "interrotto"
kill -KILL -- -$upid; wait $upid 2>/dev/null
expect "ancora proposto dopo il check" "true v1.2.0" "$(run check-updates.sh >/dev/null; offer)"
rm -f $T/mode/*

echo "U) fermato di colpo: il check lo dice, con la fase e l'ora in cui si è fermato"
fresh killed
mkdir -p $SRV/ops/update-status
echo '{"state":"running","phase":"build","lastUpdateAt":"2026-01-01T00:00:00Z"}' >$SRV/ops/update-status/status.json
run check-updates.sh >/dev/null
expect "esito failed" "failed" "$(status .lastUpdateStatus)"
says "messaggio con la fase" "ricostruzione e avvio dei container"
expect "ora dell'arresto, non del controllo" "2026-01-01T00:00:00Z" "$(status .lastUpdateAt)"

echo "V) l'aggiornamento finisce mentre il check lo sta guardando: l'esito resta"
echo '{"state":"running","phase":"cleanup"}' >$SRV/ops/update-status/status.json
cp $T/bin/systemctl $T/systemctl.keep
printf '#!/bin/sh\necho "{\\"state\\":\\"success\\",\\"lastUpdateStatus\\":\\"success\\"}" >%s\necho inactive\nexit 3\n' "$SRV/ops/update-status/status.json" >$T/bin/systemctl
run check-updates.sh >/dev/null
expect "resta success" "success" "$(status .lastUpdateStatus)"
expect "nessun errore" "null" "$(status .lastError)"
cp $T/systemctl.keep $T/bin/systemctl

echo "W) richiesta doppia: quella arrivata durante l'aggiornamento non lo fa ripartire"
for mode in ok build; do
    fresh double$mode; touch $T/mode/progress; [ $mode = ok ] || touch $T/mode/build
    mkdir -p $SRV/ops/update; (cd $SRV && bash scripts/update-server.sh >$T/out.log 2>&1) &
    sleep 4; touch $SRV/ops/update/apply.trigger; wait
    expect "richiesta tolta ($mode)" "no" "$([ -e $SRV/ops/update/apply.trigger ] && echo si || echo no)"
    rm -f $T/mode/*
done

echo "X) la versione nuova non si avvia: l'email parte dall'host"
rm -f $T/alert.log; fresh alert; touch $T/mode/up
run update-server.sh >/dev/null
grep -q "a metà" $T/alert.log 2>/dev/null && ok "avviso con la causa" || ko "avviso" "si" "no"
rm -f $T/alert.log; fresh alerthealthy; touch $T/mode/healthy
run update-server.sh >/dev/null
expect "con il backend in piedi ci pensa lui" "no" "$([ -e $T/alert.log ] && echo si || echo no)"
fresh alertfail; rm $T/mode/healthy; touch $T/mode/alert
expect "email non inviata: stesso esito" 1 "$(run update-server.sh)"
expect "stato failed" "failed" "$(status .state)"
rm -f $T/mode/* $T/alert.log; fresh alertbuild; touch $T/mode/build
run update-server.sh >/dev/null
expect "build fallita: l'app è in piedi, niente avviso dall'host" "no" "$([ -e $T/alert.log ] && echo si || echo no)"
rm -f $T/mode/*

echo
echo "RISULTATO: $pass ok, $fail falliti"
[ "$fail" -eq 0 ]
