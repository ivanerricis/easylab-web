# Deploy e configurazione server

Guida per installare l'app su una VM/CT Proxmox in produzione: primo avvio, dominio pubblico via Cloudflare Tunnel (o dietro un reverse proxy tuo, o con Caddy incluso), aggiornamenti, gestione dei container.

Per lo sviluppo locale vedi il [README](https://github.com/ivanerricis/easylab-web#sviluppo-locale-hot-reload). Per backup/restore vedi [BACKUP.md](BACKUP.md). Per 2FA e reset password vedi [OPERATIONS.md](OPERATIONS.md).

> **Scorciatoia:** tutti gli script ad uso manuale citati in questa pagina (`edit-env.sh`,
> `configure-static-ip.sh`, `start-server.sh`, `install-tunnel.sh`, `set-access-mode.sh`, `install-updater.sh`,
> `reset-admin-password.sh`, `restore-db.sh`) sono raggiungibili anche da un unico menu
> interattivo:
>
> ```bash
> ./scripts/vm-menu.sh
> ```
>
> Non include `check-updates.sh` e `update-server.sh`: quelli li lancia systemd da solo (vedi
> [Aggiornamento applicazione](#aggiornamento-applicazione)), non vanno eseguiti a mano.

## Installazione rapida (consigliata)

Su una VM o un CT Debian/Ubuntu nuovo, con un solo comando (da root o con `sudo`):

```bash
curl -fsSL https://raw.githubusercontent.com/ivanerricis/easylab-web/main/scripts/install.sh | sudo bash
```

Lo script (`scripts/install.sh`) fa al posto tuo i passi della procedura manuale qui sotto: installa i prerequisiti (`git`, `jq`, `ssh-keygen`, Docker se manca, chiedendo prima), clona il repository in `/opt/easylab-web` (cambiabile con `EASYLAB_DIR`) **sull'ultima versione firmata** (verifica la firma come l'aggiornamento: un clone di `main` potrebbe stare davanti all'ultimo tag e bloccare i futuri aggiornamenti), crea il `.env` con una **password del database generata** (nessuno la deve conoscere), chiede come raggiungere l'app da internet (Cloudflare Tunnel, predefinito, con lo stesso script del passo Cloudflare; oppure un reverse proxy tuo o Caddy incluso, vedi [Altre modalità di accesso](#altre-modalita-di-accesso-reverse-proxy-tuo-o-caddy-incluso)), avvia i container, attiva gli aggiornamenti automatici e infine **stampa la password dell'amministratore** con l'indirizzo dell'app.

Si può rilanciare: clone, `.env` e tunnel già presenti non vengono toccati. La parte di Cloudflare resta guidata (serve il login nel browser del tuo account, non automatizzabile).

Al primo accesso l'app chiede la nuova password e la verifica in due passaggi; poi la dashboard mostra la guida **Primi passi** (dati del laboratorio, email, backup), che si spunta da sola e si può chiudere.

La procedura manuale qui sotto resta valida per chi vuole decidere ogni passo.

## Installazione su Proxmox VM (prima volta, passo per passo)

1. **Crea la VM** su Proxmox: Debian 13 o Ubuntu Server (consigliato Debian 13), rete in bridge sulla LAN, risorse minime indicative 2 vCPU / 4 GB RAM / 20 GB disco.

2. **Installa i prerequisiti sulla VM** (fuori da qualunque container):

	```bash
	sudo apt update
	sudo apt install -y git jq ca-certificates curl
	# Docker Engine + plugin compose (repo ufficiale Docker):
	curl -fsSL https://get.docker.com | sudo sh
	```

3. **Clona il repository** sulla VM, ad es. in `/opt/easylab-web`:

	```bash
	sudo git clone https://github.com/ivanerricis/easylab-web.git /opt/easylab-web
	cd /opt/easylab-web
	```

	Il repository è **pubblico**, quindi basta l'URL HTTPS: non serve alcuna autenticazione (né deploy key SSH né token), sia per il clone iniziale sia per `git fetch`/`git reset` eseguiti da systemd durante gli aggiornamenti.

4. **Configura l'ambiente**:

	```bash
	cp .env.example .env
	./scripts/edit-env.sh --configure-ufw
	```

5. **Configura il dominio pubblico** (Cloudflare Tunnel):

	```bash
	sudo ./scripts/install-tunnel.sh
	```

	Lo script chiede il dominio con cui l'app sarà raggiungibile (es. `easylab.iltuodominio.it`), autorizza l'account Cloudflare, crea il tunnel e il record DNS. Prerequisiti sul lato Cloudflare: vedi [Dominio pubblico e Cloudflare Tunnel](#dominio-pubblico-e-cloudflare-tunnel).

	Rilancia lo stesso script per cambiare dominio in seguito: non serve ricostruire nulla.

6. **Primo avvio**:

	```bash
	docker compose up --build -d
	# oppure:
	./scripts/start-server.sh
	```

	L'app è raggiungibile su `https://<dominio configurato>`. Nessun container pubblica porte sull'host: dalla LAN, via IP, non si entra più.

	Al primissimo avvio viene creato automaticamente un utente amministratore (`admin`) con una password casuale sicura, necessaria per accedere all'app. Per recuperarla:

	```bash
	docker compose logs backend | grep -A3 "Utente amministratore"
	```

	La password viene stampata una sola volta nei log, al momento della creazione. Se te la sei persa (log ruotati, container riavviato dopo, ecc.), è comunque salvata in un file dentro il volume `backend_data`:

	```bash
	docker cp backend:/app/data/initial-admin-password.txt .
	```

	Il file esiste solo finché la password generata non viene sostituita: l'app lo cancella appena l'amministratore la cambia, perché da lì in poi sarebbe solo una credenziale in chiaro, e per giunta scaduta.

	Al primo accesso l'app chiede di sostituire la password generata con una propria, e subito dopo di attivare la verifica in due passaggi (QR da inquadrare con un'app di autenticazione sul telefono, poi otto codici di recupero da conservare): finché non si completano entrambi i passi non apre nessuna pagina. Tieni il telefono a portata di mano. Vedi [OPERATIONS.md](OPERATIONS.md#verifica-in-due-passaggi-2fa). Gli altri utenti si creano da Impostazioni > Utenti; in seguito la propria password si cambia dal badge utente in alto a destra > Cambia password.

7. **Abilita l'aggiornamento da interfaccia web** (opzionale ma consigliato):

	```bash
	sudo ./scripts/install-updater.sh
	```

	Vedi [Aggiornamento applicazione](#aggiornamento-applicazione) per i dettagli.

## Installazione su Proxmox CT (LXC, alternativa alla VM)

In alternativa alla VM, puoi usare un **container LXC (CT)** Proxmox: meno overhead (nessuna virtualizzazione hardware, boot più rapido, meno RAM/disco), ma isolamento più debole (kernel condiviso con l'host) e la necessità di eseguire Docker "annidato" dentro il CT.

1. **Crea il CT** su Proxmox:
	- Template: Debian 13 (consigliato, come per la VM).
	- **Unprivileged**: sì, lascia l'impostazione di default.
	- **Opzioni avanzate → Features**: abilita `nesting=1` e `keyctl=1` (necessari per far girare Docker dentro il CT). Dalla shell del nodo Proxmox:

		```bash
		pct set <CTID> --features nesting=1,keyctl=1
		```

	- Rete in bridge sulla LAN, risorse minime indicative 2 vCPU / 4 GB RAM / 10-15 GB disco (un CT richiede meno disco della VM equivalente perché condivide il kernel dell'host).

2. **Installa i prerequisiti sul CT** (stessi comandi della VM):

	```bash
	sudo apt update
	sudo apt install -y git jq ca-certificates curl
	curl -fsSL https://get.docker.com | sudo sh
	```

	Con `nesting=1,keyctl=1` su un host Proxmox con kernel recente (8.x+), Docker gira senza ulteriori modifiche (storage driver `overlay2`). Se `docker compose up` fallisce con errori di permessi/storage, verifica con `docker info` che il nesting sia effettivamente attivo sul CT.

3. **Da qui in poi i passaggi sono identici alla VM**: clona il repo, configura `.env`, dominio pubblico, primo avvio, updater — vedi i punti 3-7 di [Installazione su Proxmox VM](#installazione-su-proxmox-vm-prima-volta). Anche [`configure-static-ip.sh`](https://github.com/ivanerricis/easylab-web/blob/main/scripts/configure-static-ip.sh) funziona invariato nel CT (rileva netplan/NetworkManager/ifupdown allo stesso modo).

Nota: se preferisci non annidare Docker nel CT, l'alternativa è eseguire i processi Node/Postgres nativamente nel CT senza Docker — ma è un cambio di architettura più profondo, non supportato dagli script/Dockerfile attuali di questo repo.

## Configurazione ambiente

1. Copia il file di esempio:

```bash
cp .env.example .env
```

2. Aggiorna i valori in `.env` secondo il tuo ambiente.

Per modificare il file in modo interattivo puoi usare:

```bash
./scripts/edit-env.sh --configure-ufw
```

`--configure-ufw` è opzionale e oggi si limita a mostrare lo stato di `ufw`: con il Cloudflare Tunnel non serve aprire nessuna porta in ingresso, e restano consentite solo quelle già aperte (SSH).

La password del database non viene mostrata: premi invio per farne generare una casuale. Se il database esiste già, lo script lascia utente, password e nome come sono, perché cambiarli nel `.env` non li cambia nel database.

I campi `LAB_*` (nome, email, indirizzo e telefono del laboratorio) sono solo i valori di partenza dei dati azienda: dopo il primo avvio si modificano da Impostazioni > Azienda, e da lì in poi valgono quelli.

Al termine, `edit-env.sh` chiede anche se impostare un **IP statico** per la VM. Se confermi, viene eseguito `scripts/configure-static-ip.sh`, che:
- rileva l'interfaccia di rete e i valori attuali (IP, gateway, DNS) come default;
- fa scegliere il nuovo IP/prefisso (es. `192.168.1.50/24`), gateway e DNS;
- rileva automaticamente se la VM usa netplan, NetworkManager o ifupdown (`/etc/network/interfaces`) e scrive la configurazione corrispondente (con backup del file esistente per ifupdown);
- chiede sempre conferma esplicita prima di applicare la modifica, perché un valore errato interrompe subito la connessione SSH alla VM.

Puoi anche eseguirlo da solo, in qualunque momento:

```bash
./scripts/configure-static-ip.sh
```

## Avvio in produzione

Il server di produzione gira su una **VM Proxmox** (Debian/Ubuntu, systemd) con Docker Engine nativo, non su Docker Desktop. Prerequisiti sulla VM (fuori da qualunque container): `git` (2.34 o successivo), `docker` (Docker Engine + plugin `docker compose`), `jq` e `ssh-keygen` (pacchetto `openssh-client`), usati dallo script di aggiornamento.

Clona il repo sulla VM, configura `.env` (`scripts/edit-env.sh`), poi avvia:

```bash
docker compose up --build -d
```

In alternativa puoi usare lo script dedicato:

```bash
./scripts/start-server.sh
```

Servizio disponibile:
- frontend (nginx), via Cloudflare Tunnel: `https://<dominio configurato>`

Nessun container pubblica porte sull'host: backend e frontend sono raggiungibili solo dalla rete interna di Docker, e l'unico ingresso dall'esterno è il tunnel. Lo script di avvio stampa il dominio configurato.

Comportamento rete:
- il frontend usa path relativi (`/api`, `/assets`)
- nginx inoltra `/api` e `/assets` al backend interno
- il dominio non è scritto da nessuna parte nel codice né nella build: cambiarlo è una modifica di configurazione, non una ricompilazione

Nota sicurezza: la funzione di aggiornamento esegue sull'host codice preso dal repository. È protetta dal login e installa solo **versioni firmate**, cioè tag `vX.Y.Z` firmati con una chiave ammessa (vedi [Firma dei commit e versioni](#firma-dei-commit-e-versioni)): un account GitHub compromesso non basta a far girare codice sulla VM, serve anche la chiave di firma. Tieni comunque protetto l'account GitHub del repository (2FA).

## Dominio pubblico e Cloudflare Tunnel

L'app è pubblicata su internet tramite **Cloudflare Tunnel**: è il demone `cloudflared` (un container dello stack) ad aprire una connessione in uscita verso Cloudflare, quindi **non serve nessun port forward sul router e nessuna porta in ingresso aperta sulla VM**. È anche il motivo della scelta: l'IP pubblico ha già le porte 80/443 inoltrate a un altro servizio, e un tunnel non entra in conflitto con quello.

### Da fare su Cloudflare (una tantum)

1. Registra o trasferisci il dominio, e aggiungilo al tuo account Cloudflare (piano **Free** sufficiente).
2. Imposta i **nameserver del dominio su quelli indicati da Cloudflare**, presso il registrar dove il dominio è registrato. La propagazione richiede da pochi minuti a qualche ora; Cloudflare manda un'email a completamento.
3. Se il dominio aveva già dei record DNS attivi, ricreali in Cloudflare **prima** di cambiare i nameserver, altrimenti i servizi che li usano smettono di rispondere.
4. Scegli il sottodominio da dedicare a EasyLab (es. `easylab.iltuodominio.it`), diverso da quelli già in uso.

Non serve creare a mano né il tunnel né il record DNS: li crea `scripts/install-tunnel.sh`.

**Convivenza con altri sottodomini:** il tunnel rivendica un solo record DNS, quello del sottodominio indicato. Gli altri sottodomini restano record indipendenti e continuano a funzionare come prima — la regola `404` finale nell'ingress del tunnel riguarda solo il traffico che arriva a questo tunnel, non il dominio nel suo insieme. Se il sottodominio scelto esiste già, lo script si ferma e chiede conferma prima di sovrascriverlo.

### Da fare sulla VM

```bash
sudo ./scripts/install-tunnel.sh
```

Lo script chiede il dominio, poi mostra un link di autorizzazione Cloudflare: aprilo in un browser (anche da un altro PC), accedi e seleziona il dominio. Al termine crea il tunnel, scrive `ops/cloudflared/config.yml` e il record DNS. Poi:

```bash
./scripts/start-server.sh
```

### Cambiare dominio in seguito

Rilancia `sudo ./scripts/install-tunnel.sh` e indica il nuovo nome: lo script riavvia da solo il tunnel. Nessuna immagine da ricostruire: l'applicazione non conosce il proprio dominio (il frontend usa path relativi e il cookie di sessione non ha attributo `domain`, quindi si adatta da sé all'host che lo serve).

Prima di rilanciarlo, guarda dove sta il nuovo nome:

- **Un altro sottodominio dello stesso dominio** (da `easylab.iltuodominio.it` a `lab.iltuodominio.it`): basta rilanciare lo script.
- **Un dominio diverso, nello stesso account Cloudflare**: cancella prima `ops/cloudflared-account/cert.pem` (`ops/cloudflared/cert.pem` sulle installazioni non ancora passate alla cartella nuova). Quel certificato autorizza un solo dominio, e finché c'è lo script salta il login: il tunnel si riconfigura, ma il record DNS del nuovo dominio non si crea. Senza il file lo script rifà il login, e lì si sceglie il dominio nuovo.
- **Un altro account Cloudflare**: cancella tutto il contenuto di `ops/cloudflared/` e `ops/cloudflared-account/` (anche `easylab.json`, le credenziali del tunnel, che appartengono al vecchio account). Lo script rifà login e tunnel da zero.

Dopo il cambio:

- **tutti devono rifare l'accesso**: i cookie di sessione e del dispositivo sono legati al vecchio nome. La 2FA resta valida e non partono email di nuovo dispositivo (si basano sul browser, non sul cookie), ma i nomi dati ai dispositivi in **Impostazioni > Sicurezza** non si ritrovano più: vanno ridati;
- **il vecchio nome risponde 404**, perché non è più nell'ingress del tunnel, ma il suo record DNS resta: cancellalo a mano dal pannello di Cloudflare.

### Se il tunnel non funziona

```bash
docker compose logs -f cloudflared
```

Per lavorare dall'ufficio anche mentre il tunnel (o internet) non c'è, vedi [Accesso dalla rete dell'ufficio](#accesso-dalla-rete-dellufficio): va acceso prima, quando tutto funziona.

### Accesso dalla rete dell'ufficio

Un secondo ingresso, `https://<ip-della-vm>`, raggiungibile solo dalla rete locale: in ufficio si lavora anche quando internet o il tunnel Cloudflare non ci sono. È **spento di default**. Si accende dal menu (voce 8) o con:

```bash
scripts/set-lan-access.sh on      # chiede IP e porta, crea il certificato, riavvia il frontend
scripts/set-lan-access.sh status  # indirizzo e scadenza del certificato
scripts/set-lan-access.sh off
```

Cosa fa:

- crea in `ops/lan-tls/` una piccola **autorità del laboratorio** (10 anni) e un certificato del server per l'IP della VM (825 giorni, il massimo che accettano iPhone e Mac). Rilanciare `on` rinnova il certificato o lo rifà per un IP nuovo, sempre con la stessa autorità, quindi i dispositivi non vanno riconfigurati;
- scrive `LAN_HTTPS`, `LAN_HTTPS_IP`, `LAN_HTTPS_PORT` nel `.env` e aggiunge `compose.lan.yml` a `COMPOSE_FILE`, accanto all'override della modalità di accesso: le due scelte convivono, e `scripts/set-access-mode.sh` non la spegne;
- nginx serve l'app sulla porta 8443 del container (pubblicata sulla 443 della VM, o sulla 8443 in modalità Caddy) con `frontend/nginx-lan.conf`.

Il browser mostra un avviso finché sul dispositivo non è installato il certificato dell'autorità, che si scarica da `https://<ip-della-vm>/certificato-lan.crt`. La guida spiega come installarlo ([Primo accesso](guida/primo-accesso.md#entrare-dalla-rete-dellufficio)). Lo script stampa l'impronta SHA-256 da confrontare.

Prima di accenderlo:

- **l'IP della VM deve essere fisso** (voce 2 del menu, o una prenotazione sul router): il certificato vale solo per quell'indirizzo, e lo script avvisa se l'IP arriva dal DHCP;
- **chi è sulla rete dell'ufficio vede la pagina di login**, anche dal Wi-Fi ospiti se non è separato. Il traffico è cifrato, e restano il limite ai tentativi di login e la verifica in due passaggi; da internet non cambia nulla;
- **ufw non protegge questa porta**: Docker scrive le sue regole prima. Per restringerla a una sola interfaccia della VM, metti `LAN_HTTPS_BIND=<ip>` nel `.env`;
- il limite ai tentativi conta l'IP vero di chi si collega (sulla 8443 nginx ignora `CF-Connecting-IP`). Dopo un accesso dalla LAN, in **Impostazioni → Sicurezza** i tentativi falliti devono mostrare l'IP del PC, non un `172.x` di Docker.

Perché non la vecchia porta 8080 in chiaro: il cookie di sessione è `Secure` (`__Host-session`), e su `http://<ip>` il browser lo scarta. La pagina di login rispondeva, ma l'accesso non restava.

### File da conservare

`ops/lan-tls/`, se hai acceso l'accesso dalla rete dell'ufficio, contiene la chiave dell'autorità del laboratorio (`ca.key`): è un **segreto** (chi la ha può fingersi qualunque sito sui dispositivi che hanno installato il certificato), esclusa da git e dai backup. Se la perdi, `scripts/set-lan-access.sh on` ne crea una nuova, ma il certificato va reinstallato sui dispositivi.

`ops/cloudflared/` contiene la configurazione e le credenziali del tunnel; `ops/cloudflared-account/` contiene `cert.pem`, che autorizza l'account Cloudflare e che il container del tunnel non vede. Sono **segreti**, esclusi da git, e non finiscono nei backup dell'applicazione. Se perdi la VM, si rigenerano semplicemente rilanciando lo script di installazione.

## Altre modalità di accesso: reverse proxy tuo o Caddy incluso

Cloudflare Tunnel resta la modalità predefinita e quella consigliata: nessuna porta da aprire e nessun certificato da gestire. Chi non può o non vuole usarlo ha altre due strade. La modalità si sceglie con `scripts/set-access-mode.sh` (o dal menu, voce 4) e vive nel `.env`, che sopravvive agli aggiornamenti: **un `.env` senza le chiavi nuove vale Cloudflare, esattamente come prima**, quindi una VM già installata non cambia nulla finché non lo decidi tu.

| | Cloudflare Tunnel | Reverse proxy tuo | Caddy incluso |
|---|---|---|---|
| HTTPS e certificato | Cloudflare | il tuo proxy | Caddy, Let's Encrypt automatico |
| Porte aperte sulla VM | nessuna | 8081 (solo verso il proxy) | 80 e 443 (anche UDP) |
| Router / port forward | no | dipende dal proxy | 80 e 443 verso la VM |
| Serve | dominio su Cloudflare | un proxy già in funzione | dominio che punta all'IP pubblico, 80/443 libere |
| `ACCESS_MODE` nel `.env` | assente | `proxy` | `caddy` |

Come funziona: le modalità sono file di override della compose (`compose.proxy.yml`, `compose.caddy.yml`) che il `.env` attiva con `COMPOSE_FILE`; `docker-compose.yml` non cambia, e `docker compose up` (anche quello di `scripts/update-server.sh`) li legge da solo. In entrambe le modalità `cloudflared` non viene avviato.

**HTTPS è obbligatorio, in ogni modalità.** Il cookie di sessione (`__Host-session`) è `Secure`: su `http://` il login non regge (fa eccezione solo `localhost`).

**L'IP del client.** Il limite ai tentativi di login conta per IP. Con Cloudflare l'IP vero lo scrive Cloudflare; negli altri casi lo ricava nginx da `X-Forwarded-For`, ma **solo se la connessione arriva dal proxy indicato in `TRUSTED_PROXY`** (da chiunque altro l'header è ignorato). Se `TRUSTED_PROXY` fosse sbagliato, tutti gli utenti risulterebbero con l'IP del proxy e avrebbero un solo contatore: chiunque sbagli la password bloccherebbe tutti. Lo script rifiuta un valore vuoto, `0.0.0.0/0` e `::/0`. In nessuna modalità si pubblicano le porte 80 e 8080 di nginx (quelle che si fidano dell'header di Cloudflare).

### Dietro un reverse proxy tuo

```bash
./scripts/set-access-mode.sh proxy
```

Lo script chiede l'IP (o la rete) del proxy, l'indirizzo e la porta di ascolto (di default `0.0.0.0:8081`) e il dominio, e riavvia lo stack. Il proxy deve:

- fare l'**HTTPS** e inoltrare a `http://<IP della VM>:8081`;
- passare l'header **`Host` invariato**: il controllo anti-CSRF dell'app lo confronta con `Origin`;
- scrivere **`X-Forwarded-For`** con l'IP del client;
- accettare upload grandi (il ripristino di un backup arriva a 512 MB) e avere timeout non troppo corti.

Esempio per nginx:

```nginx
server {
    listen 443 ssl;
    server_name easylab.iltuodominio.it;
    # ssl_certificate ... ssl_certificate_key ...

    client_max_body_size 512m;

    location / {
        proxy_pass http://192.168.1.50:8081;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Esempio per Caddy (su un'altra macchina): `easylab.iltuodominio.it { reverse_proxy 192.168.1.50:8081 }`, che passa già `Host` e `X-Forwarded-For`. Traefik e Nginx Proxy Manager fanno lo stesso con le impostazioni predefinite.

**Qual è `TRUSTED_PROXY`?**

- Proxy su **un'altra macchina**: il suo IP (o la sua rete).
- Proxy **sulla stessa macchina** della VM: usa `PROXY_BIND=127.0.0.1` e, come `TRUSTED_PROXY`, l'indirizzo con cui nginx vede arrivare la connessione, di solito il gateway della rete Docker dello stack:

  ```bash
  docker network inspect easylab-web_default --format '{{range .IPAM.Config}}{{.Gateway}}{{end}}'
  ```

- Quel gateway non è fissato: se la rete dello stack viene ricreata (per esempio dopo `docker compose down`) può cambiare, e `TRUSTED_PROXY` diventa sbagliato. Ricontrollalo dopo ogni ricreazione della rete.
- **Verifica:** `docker compose logs frontend` mostra l'IP di ogni richiesta. Se è sempre quello del proxy invece di quello dei client, `TRUSTED_PROXY` non corrisponde: correggilo con `./scripts/edit-env.sh` e `./scripts/start-server.sh`.

La porta 8081 non ha HTTPS e si fida di ciò che il proxy le dice: non esporla a internet né a una rete non fidata (`PROXY_BIND`, firewall di rete). Le porte pubblicate da Docker **aggirano ufw**: `edit-env.sh --configure-ufw` aggiunge la regola, ma da sola non basta a limitarle.

### Con Caddy incluso

```bash
./scripts/set-access-mode.sh caddy
```

Lo script chiede il dominio e l'email per Let's Encrypt. Prima servono:

1. un record DNS (`A`/`AAAA`) che punta il dominio all'IP pubblico della rete;
2. le porte **80 e 443** (TCP; la 443 anche UDP per HTTP/3) inoltrate dal router alla VM e **libere** sulla VM, quindi nessun altro servizio sullo stesso IP pubblico: se le occupa già un altro servizio, usa Cloudflare Tunnel o il reverse proxy tuo.

Caddy è un container dello stack (`caddy:2.11.9-alpine`, versione fissata come le altre immagini) che prende il certificato al primo accesso e lo rinnova da solo. I certificati stanno nel volume `caddy_data`: non cancellarlo (Let's Encrypt limita le emissioni per dominio) e ricorda che **non è compreso nei backup dell'applicazione**. La configurazione è `ops/caddy/Caddyfile`.

Caddy ha un IP fisso nella rete dello stack (`172.29.80.2`, subnet `172.29.80.0/24`), ed è quello che nginx considera proxy fidato. Se la subnet coincide con una rete già usata sulla VM, cambia `CADDY_SUBNET`, `CADDY_IP` e `CADDY_IP_RANGE` (l'intervallo degli indirizzi assegnati agli altri container, che deve escludere `CADDY_IP`) nel `.env`. Se in produzione il tunnel Cloudflare è già attivo, il passaggio a Caddy ricrea la rete dello stack: i container ripartono, con qualche secondo di interruzione.

Log: `docker compose logs -f caddy`.

### Cambiare modalità in seguito

Rilancia `./scripts/set-access-mode.sh <cloudflare|proxy|caddy>` (o la voce 4 di `scripts/vm-menu.sh`). Lo script aggiorna il `.env`, toglie i container dell'ingresso che non servono più (`cloudflared` e `caddy` hanno `restart: always`, e col profilo spento la compose non li ferma da sola) e chiede se avviare lo stack. Tornando a Cloudflare togli le chiavi delle altre modalità; i file in `ops/cloudflared/` non vengono toccati, quindi il tunnel riparte com'era.

`scripts/edit-env.sh` conserva tutte le chiavi che non conosce (anche `COMPOSE_FILE` e `ACCESS_MODE`) e per la modalità attiva chiede anche le sue.

## Arresto servizi

Per fermare i container di produzione:

```bash
docker compose down
```

Oppure, per quelli di sviluppo:

```bash
docker compose -f docker-compose.dev.yml down
```

## Aggiornamento applicazione

Sulla VM Proxmox, la pagina **Impostazioni > Aggiornamenti** permette di verificare e applicare gli aggiornamenti (`git fetch`, `reset --hard` sull'ultimo tag di versione firmato + rebuild Docker) direttamente dall'interfaccia web, senza accesso SSH. Il server installa le **versioni** (tag `vX.Y.Z`), non l'ultimo commit di `main`: unire una modifica in `main` non aggiorna il server, pubblicare un tag sì (vedi [Pubblicare una versione](#pubblicare-una-versione)).

Il backend gira in un container senza accesso a `git`/Docker (scelta di sicurezza): quando si clicca "Aggiorna adesso", il backend scrive solo un file trigger in una cartella condivisa (`ops/update/`); sull'host, un **systemd path unit** osserva quel file ed esegue realmente l'aggiornamento. Un timer periodico (ogni 30 minuti) controlla in background se è disponibile una versione nuova: l'ultimo tag firmato, se il suo commit non è già nel codice installato.

Le cartelle sono due, una per direzione, e la separazione è una scelta di sicurezza:

| Cartella sull'host | Nel backend | Chi scrive | Contenuto |
|---|---|---|---|
| `ops/update/` | `/app/update-signal` | il backend (uid 1000) | `apply.trigger`, `check.trigger` |
| `ops/update-status/` | `/app/update-status` (sola lettura) | root, dagli script sull'host | `status.json` (esito, log, commit) |

Gli script dell'host girano come root: nella cartella dei trigger si limitano a cancellarli e non leggono nulla, perché lì il backend può mettere anche un collegamento simbolico. Fino al 2026-09-16 lo stato stava accanto ai trigger, e un backend compromesso poteva far copiare a root le credenziali del tunnel o rendere scrivibile un file di sistema (EL-01, vedi [CHANGELOG](CHANGELOG.md)). Il codice che applica la regola sta in `scripts/update-status-lib.sh`.

**Setup una tantum sulla VM** (dopo il primo `docker compose up --build -d`):

```bash
sudo ./scripts/install-updater.sh
```

Lo script installa ed abilita le unit systemd in `ops/systemd/` (`easylab-update.path`, `easylab-check-updates.path`, `easylab-check-updates.timer`), installa `jq` se mancante e imposta i permessi delle cartelle `ops/update/` e `ops/update-status/`. Le due cartelle si creano comunque da sole al primo avvio o controllo: dopo un aggiornamento le unit già installate le aggiorna `update-server.sh` da solo (dall'aggiornamento successivo alla 1.25.3), quindi lo script va rilanciato solo se il changelog della versione lo chiede.

Da quel momento, in Impostazioni > Aggiornamenti sono disponibili:
- **Verifica aggiornamenti**: esegue un `git fetch` e mostra la versione installata e, se c'è, quella disponibile (`v1.2.0`), senza modificare nulla. Un server non ancora passato alle versioni mostra il codice del commit.
- **Aggiorna adesso**: applica l'aggiornamento e ricostruisce i container. Per tutta la durata l'app è coperta da un avviso in **ogni** scheda aperta, anche sulle altre postazioni, così nessuno scrive dati mentre girano le migrazioni; a fine aggiornamento le schede si ricaricano da sole con la versione nuova. Durante la ricostruzione dei container sotto l'elenco delle fasi compare a che punto è ("backend, passo 5 di 9"): lo scrive `scripts/update-server.sh` ogni 3 secondi nel campo opzionale `build` di `status.json`, ed è un'indicazione approssimata, non una percentuale.
- **Programma**: sceglie data e ora (ora del laboratorio, quella impostata in Impostazioni > Azienda) a cui il server si aggiorna da solo, per esempio di notte. È offerto solo quando c'è una versione disponibile, e si può programmare al massimo entro 30 giorni (le 03:00 sono suggerite perché il backup notturno parte di solito alle 02:00). La programmazione si può **modificare** e **annullare**, e **Aggiorna adesso** la annulla (l'aggiornamento parte subito). Non cambia nulla sull'host: all'ora fissata il backend scrive lo stesso file trigger di "Aggiorna adesso", quindi gli script e le unit systemd sono quelli di sempre.

	Come funziona, per chi deve capire cosa è successo:
	- La programmazione sta in `data/update-schedule.json` (volume `backend_data`, sopravvive all'aggiornamento stesso). Un controllo ogni minuto nel backend la fa scattare. Lo stato "partito" è salvato **prima** di scrivere il trigger: l'aggiornamento riavvia il backend, e al riavvio non deve ripartire una seconda volta.
	- **Fino a un'ora di ritardo** (backend spento all'ora fissata) l'aggiornamento parte appena il backend torna su; **oltre un'ora** la programmazione viene annullata e l'amministratore avvisato, perché non è più il momento che voleva.
	- Se all'ora fissata è in corso il **backup** (quello notturno, o uno manuale) o un altro aggiornamento, si aspetta: l'aggiornamento riprova ogni minuto, sempre entro quell'ora. Al contrario, un backup automatico che cade durante l'aggiornamento parte quando è finito.
	- Se all'ora fissata il server ha già l'ultima versione (installata nel frattempo da terminale) non riparte niente: la programmazione si chiude con una notifica, senza email.
	- Prima: un banner in cima a ogni scheda, per tutti gli utenti ("Aggiornamento programmato per giovedì 14/11 alle 03:00: l'app sarà ferma per qualche minuto"). Dopo: una notifica in app con l'esito (riuscito, non riuscito o annullato), e una **email all'amministratore solo se non è riuscito** o è stato annullato (se l'invio email è configurato). Se in mezz'ora lo stato sull'host non si muove, la notifica dice che l'updater sulla VM non ha risposto (di solito `scripts/install-updater.sh` non è stato eseguito).

> **Nota (aggiornamento del 07/09/2026):** questo aggiornamento cambia il modo in cui le
> sessioni sono salvate nel database (ora solo l'hash del token, mai il token stesso), quindi
> le sessioni aperte vengono invalidate: al primo accesso successivo tutti dovranno rifare il
> login una volta sola. Le password non cambiano.

> **Nota (aggiornamento del 15/09/2026):** il cookie di sessione cambia nome (`__Host-session`,
> vedi il CHANGELOG), quindi al primo accesso successivo tutti dovranno rifare il login una
> volta sola. Le password non cambiano.

### Come entrano le modifiche in `main`

`main` è protetto (regola "Protect main" di GitHub, Settings → Rules): non ci si pubblica con un push diretto. Ogni modifica passa da una **pull request** da un branch, e si unisce solo quando sono verdi i quattro controlli della CI (frontend, test nel browser, backend, immagini di produzione), **soltanto con "Squash and merge"**: un commit per modifica, titolo della PR come messaggio. Non serve la revisione di un'altra persona né che i commit siano firmati: la firma sta sul tag di versione, non sui commit (vedi sotto). La regola non può essere aggirata da un push diretto, da un force-push o dalla cancellazione del ramo; solo l'amministratore del repository può forzare un'unione a controlli non verdi, e solo da una PR. Il branch di una PR si può cancellare dopo l'unione.

### Pubblicare una versione

Il server installa solo i tag `vX.Y.Z` firmati: unire una modifica in `main` non lo aggiorna, pubblicare un tag sì. Quando una serie di modifiche in `main` è pronta (CI verde, provata), dal computer con la chiave di firma:

```bash
git switch main && git pull
git tag -s v1.1.0 -m "Contratti"     # firmato con la chiave di commit.gpgsign / user.signingkey
git push origin v1.1.0
```

Il numero segue il [versionamento semantico](https://semver.org/lang/it/): la cifra centrale sale per le funzioni nuove, l'ultima per le sole correzioni, la prima solo se cambia qualcosa che richiede una cura particolare (un restore, un cambio di server). Il workflow `.github/workflows/release.yml` controlla il tag (firmato da una chiave ammessa, su un commit di `main`, CI verde su quel commit) e crea la pagina della release con le note. Poco dopo, **Verifica aggiornamenti** sul server mostra la versione nuova, e **Aggiorna adesso** la installa. Un tag non firmato, firmato da un'altra chiave o che non ha la forma `vX.Y.Z` viene ignorato dal server: non si offre e non si installa.

Un server che sta più avanti dell'ultimo tag (per esempio dopo il passaggio ai tag, con `main` già oltre l'ultima versione) non viene riportato indietro: l'aggiornamento si ferma con un messaggio e non cambia nulla. Per tornare a una versione precedente serve il rollback manuale qui sotto.

### Firma dei commit e versioni

L'aggiornamento installa un tag di versione solo se porta una firma valida di una delle chiavi elencate in `ops/allowed_signers` (`git verify-tag`). Senza questo controllo chiunque riuscisse a pubblicare sul repository — un token GitHub rubato, un account compromesso — farebbe eseguire il proprio codice come root sulla VM, perché `docker compose up --build` esegue quello che dicono i Dockerfile nuovi. Fino al 2026-11-03 si controllava la firma dell'ultimo commit di `main`; ora si controlla quella del tag, quindi i commit in `main` non devono più essere firmati uno per uno e un'unione fatta dal sito di GitHub non blocca più gli aggiornamenti.

- **Da dove si legge la lista.** Dalla versione *già installata*, prima del `reset`: un tag non firmato non può aggiungere la propria chiave, perché la lista che modificherebbe non è quella con cui viene controllato.
- **Se non c'è una versione firmata valida**, l'aggiornamento si ferma prima di toccare qualunque cosa e Impostazioni > Aggiornamenti mostra il motivo. Succede per esempio con un tag creato dal sito di GitHub (lo firma la chiave di GitHub, che non è in lista) o da un computer senza la chiave di firma configurata: basta ricreare il tag, firmato, dal computer abituale.
- **Aggiungere una chiave** (un nuovo computer da cui si pubblica): una riga in `ops/allowed_signers` nel formato `email namespaces="git" <chiave pubblica>`, dove l'email è quella del committer. La modifica va pubblicata in una versione firmata da una chiave già in lista; solo da quell'aggiornamento in poi il server riconosce la chiave nuova.
- **In emergenza** (chiave persa) l'aggiornamento si fa a mano sulla VM, come nel rollback qui sotto, dopo aver aggiornato `ops/allowed_signers`: `git fetch --tags && git reset --hard <tag o commit> && docker compose up --build -d`.

**Backup e fallimenti.** Prima di cambiare qualunque cosa il server crea un backup con la versione installata (fase "Backup prima dell'aggiornamento"): se non riesce, l'aggiornamento non parte. Il backup resta sul server, non viene copiato sul NAS in quel momento, e chiede il database acceso e spazio su disco.

- **Ricostruzione dei container fallita**: nulla è stato sostituito, il codice torna alla versione precedente e l'aggiornamento resta disponibile.
- **Avvio fallito**: il codice **non** torna indietro, perché il database può essere già migrato. La versione compare come "(non completata)" e resta proposta: si riprova con **Aggiorna adesso**, oppure si sistema a mano con `./scripts/start-server.sh`.
- **La versione nuova non si avvia e l'app resta ferma**: l'email la manda il server, da un container usa e getta (`send-update-alert.js`), perché non c'è un backend che possa farlo. Servono l'invio email configurato e un'immagine nuova che almeno si apre: non sostituisce un controllo esterno.
- **Tempo massimo**: 2 ore, poi systemd ferma l'aggiornamento e l'esito diventa "Fallito".
- **Server spento o riavviato durante l'aggiornamento**: con uno spegnimento pulito l'esito è "Aggiornamento interrotto (tempo massimo superato o arresto del server)". Dopo un arresto brusco (corrente, processo ucciso) se ne accorge il controllo periodico, 5 minuti dopo l'avvio o entro mezz'ora: "Aggiornamento interrotto prima della fine", con la fase in cui si è fermato e l'ora in cui quella fase era iniziata. Non programmare l'aggiornamento all'ora del backup di Proxmox, se è in modalità "stop": spegne il container.

**Rollback manuale** (nessun rollback automatico in caso di crash post-deploy): sulla VM,

```bash
cd /percorso/del/repo
git tag -l 'v*' --sort=-v:refname | head -5   # le versioni disponibili, dalla più nuova
git reset --hard v1.0.0                       # la versione precedente funzionante
docker compose up --build -d
```

Il codice torna indietro, il database no: se la versione che si lascia ha applicato migrazioni, il rollback del solo codice può non bastare e va ripristinato anche un backup, per esempio quello fatto prima dell'aggiornamento (vedi [BACKUP](BACKUP.md)).

**Passaggio ai tag (una tantum, 2026-11-03).** Fino ad allora il server seguiva la punta di `main`. L'aggiornamento che porta gli script nuovi è l'ultimo ad essere installato "alla vecchia maniera", cioè con l'ultimo commit di `main` firmato; da lì in poi il server segue solo i tag. Prima di quell'aggiornamento: snapshot del CT. Subito dopo, finché non esiste il primo tag, **Verifica aggiornamenti** dice che non c'è niente da installare: è normale.

Log dettagliati dell'ultima esecuzione: `journalctl -u easylab-update.service` (aggiornamento) o `journalctl -u easylab-check-updates.service` (verifica).

Ogni aggiornamento esegue anche `docker builder prune -f --filter until=24h`, per evitare che la cache di build si accumuli indefinitamente sulla VM ad ogni rebuild.

## Spazio su disco

Alcuni accorgimenti per limitare lo spazio occupato su una VM di produzione a lungo termine:

- **Immagini**: backend e frontend usano Dockerfile multi-stage. Il backend parte da una Debian slim (trixie), perché il client PostgreSQL 16 del backup arriva dal repository ufficiale PostgreSQL e non resta legato alla versione della distribuzione. Il frontend si compila su una Debian slim, ma quello stadio non finisce nell'immagine: ne resta solo il risultato, servito da nginx su Alpine.
- **Cache di build**: `scripts/update-server.sh` esegue `docker builder prune` ad ogni aggiornamento (mantiene solo la cache delle ultime 24h, utile per rebuild ravvicinati).
- **Backup database**: a ogni nuovo backup si eliminano i più vecchi, tenendo il numero impostato in Impostazioni > Backup (14 di default). Vale sia per la cartella sul server sia per le copie sul NAS.
- **Log dei container**: `docker-compose.yml` limita i log di ogni servizio a 3 file da 10 MB (driver `json-file`), per evitare crescita illimitata su container sempre attivi (`restart: always`).

## Struttura configurazioni Docker

- `docker-compose.yml`: configurazione shared/server
- `compose.proxy.yml`, `compose.caddy.yml`: override delle modalità di accesso senza Cloudflare, attivati da `COMPOSE_FILE` nel `.env` (vedi [Altre modalità di accesso](#altre-modalita-di-accesso-reverse-proxy-tuo-o-caddy-incluso))
- `compose.lan.yml`, `frontend/nginx-lan.conf`: ingresso HTTPS dalla rete dell'ufficio, aggiunto a `COMPOSE_FILE` da `scripts/set-lan-access.sh` (vedi [Accesso dalla rete dell'ufficio](#accesso-dalla-rete-dellufficio))
- `docker-compose.dev.yml`: configurazione sviluppo locale
- `scripts/vm-menu.sh`: menu interattivo che raggruppa gli script di questa pagina
- `backend/Dockerfile`: backend produzione
- `backend/Dockerfile.dev`: backend sviluppo
- `frontend/Dockerfile`: frontend produzione (build statico + nginx)
- `frontend/Dockerfile.dev`: frontend sviluppo (vite)
- `frontend/nginx.conf`: reverse proxy frontend verso backend (porte 80 e 8080)
- `frontend/app-locations.conf`: parte comune (radice, header, location), inclusa da `nginx.conf` e dal template
- `frontend/nginx-proxy.conf.template`: server sulla 8081 delle modalità proxy/caddy, montato solo dagli override
- `ops/caddy/Caddyfile`: configurazione di Caddy (modalità `caddy`)
- `ops/systemd/`: unit systemd (template) usate da `scripts/install-updater.sh` sulla VM Proxmox per l'aggiornamento da UI
- `ops/update/`: cartella condivisa (bind mount, non versionata) in cui il backend deposita le richieste di aggiornamento
- `ops/update-status/`: stato dell'aggiornamento, scritto da root sull'host e montato in sola lettura nel backend (non versionata)

### Volumi persistenti (produzione)

Sopravvivono a `docker compose down` e agli aggiornamenti; si perdono solo con `down -v` o con la macchina.

| Volume | Percorso | Contenuto |
|---|---|---|
| `postgres_data` | `/var/lib/postgresql/data` | database |
| `backend_data` | `/app/data` | chiavi di cifratura (segreti e backup), impostazioni email/backup, dati azienda, logo |
| `backend_logs` | `/app/logs` | log azioni utente |
| *(bind mount)* | `/app/backups` | archivi di backup, in `BACKUP_HOST_DIR` |

Il backend gira come utente non privilegiato `node` (uid 1000), non come root: un difetto
sfruttabile nel container non deve consegnare anche i privilegi di amministratore della
macchina virtuale. Non serve nessun intervento manuale sui permessi — `backend/docker-entrypoint.sh`
parte come root, corregge il proprietario dei quattro percorsi montati (compresi quelli creati
prima di questa modifica, che appartengono a root) e poi cede i privilegi. Vale anche per
`BACKUP_HOST_DIR` e `ops/update/` sull'host, che dopo il primo avvio risultano di uid 1000.
`ops/update-status/` invece resta di root: è montata in sola lettura e l'entrypoint non la tocca.

`backend_logs` è un volume proprio perché senza di esso i log starebbero nel layer scrivibile del container, che viene ricreato ad ogni `up --build`: si azzererebbero ad ogni aggiornamento.
