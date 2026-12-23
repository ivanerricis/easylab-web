# Backup, restore e migrazione

Cosa contiene un backup, come ripristinarlo e come ricostruire l'installazione su un server nuovo.

## Cosa contiene un backup

Ogni backup produce un archivio `db-backup-YYYYMMDD-HHMMSS.tar.gz`, **cifrato** (AES-256-GCM): aprirlo con `tar` o un altro strumento non mostra nulla di leggibile, solo il ripristino (da interfaccia o da `scripts/restore-db.sh`) lo decifra. Nome ed estensione restano `.tar.gz` come prima. Il contenuto, una volta decifrato:

| Contenuto | Note |
|---|---|
| `dump.sql` | tutti i dati: clienti, interventi (compresi quelli in laboratorio, già report fino alla v1.12), utenti |
| `data/email-settings.json` | server SMTP, porta, utente, mittente, email per gli avvisi tecnici |
| `data/backup-settings.json` | pianificazione, destinazione NAS, retention |
| `data/company-settings.json` | dati azienda (nome, email, indirizzo, telefono) nell'intestazione dei PDF |
| `data/purchase-settings.json` | giorni di conservazione dello storico di «Da acquistare» |
| `data/status-colors-settings.json` | i colori di stato scelti dall'amministratore (interventi e contratti) |
| `data/logo/` | logo del laboratorio usato nei PDF |
| `data/signed-contracts/` | i PDF dei contratti firmati caricati, uno per contratto (`<id>.pdf`); nel database ce n'è solo nome e dimensione |

**Non** è incluso, di proposito:

- **`data/backup.key`**, la chiave che cifra l'archivio stesso. Includerla vorrebbe dire spedire, nello stesso file copiato anche su una condivisione di rete, sia i dati sia la chiave per leggerli. Va invece **esportata una volta da Impostazioni > Backup** ("Chiave di cifratura dei backup") e conservata altrove (un password manager, per esempio): senza una copia esterna, un disastro che porta via server e disco insieme rende illeggibile anche l'ultimo backup sul NAS.
- **`data/secret.key`**, la chiave che cifra i segreti dell'applicazione *dentro* l'archivio — una chiave diversa dalla precedente. Sono tre: la password SMTP (in `email-settings.json`), la password del NAS (in `backup-settings.json`) e il segreto della verifica in due passaggi di ogni utente che l'ha attiva (nel database, quindi in `dump.sql`). Conseguenza: ripristinando su una macchina diversa nessuno dei tre è più leggibile — le due password vanno reinserite a mano (l'app dice quali) e la 2FA va riattivata (vedi il passo 7 della migrazione).
- **`data/initial-admin-password.txt`**, credenziale in chiaro utile solo al primo avvio: l'app la cancella appena l'amministratore cambia la password generata.
- **`.env`**, che non è scritto dall'applicazione: va ricreato a mano sul server nuovo. Conviene tenerne una copia nel proprio gestore di password.

> I backup nel formato storico `db-dump-YYYYMMDD-HHMMSS.sql` (solo database, mai cifrato) restano elencabili, scaricabili e ripristinabili.

## I file dei clienti

I file caricati nel tab **File** dei clienti stanno sul server in `data/customer-files/<id>` (il volume `backend_data`), e **non** sono negli archivi `db-backup-*`: ogni archivio conservato ne avrebbe una copia completa, e qualche GB di foto si moltiplicherebbe per ogni giorno tenuto. Nel database (quindi in `dump.sql`) ci sono solo nome, cartella, dimensione e chi li ha caricati.

Con il NAS attivo vanno **a parte sul NAS**, nella stessa cartella dei backup:

```
<condivisione>/<cartella remota>/
    db-backup-20261222-030000.tar.gz
    customer-files/
        1.enc
        2.enc
        ...
```

- **Un file cifrato per ogni file**, con la stessa chiave e lo stesso formato degli archivi (`data/backup.key`, AES-256-GCM, 32 byte in più). Il nome è solo l'id: nomi e clienti stanno nel database.
- **Solo i nuovi**, dopo ogni backup riuscito: un file già copiato non si ricopia mai (sostituirlo o salvare un testo crea un id nuovo). Il pulsante **Copia ora** in Impostazioni → Backup la fa partire subito.
- **Un file che non si copia** (illeggibile, o di dimensione diversa da quella attesa) si salta: gli altri si copiano, il pannello dice quanti mancano e il motivo, e si riprova alla copia successiva.
- **Eliminati**: spariscono subito dal server e dall'app, ma la copia resta sul NAS per **30 giorni**, poi si toglie (una volta al giorno, e a ogni **Copia ora**). Si tolgono anche le copie dei file di un cliente eliminato.
- **Errori**: notifica in app e, se attiva, l'email una volta per problema, come per i backup. La riga «Ultima copia» del pannello dice com'è andata.
- **Senza NAS** i file esistono solo sul disco del server: il pannello Backup e il tab File lo dicono.

**Ripristino del database.** Non tocca i file su disco. Se il backup ripristinato è più vecchio dei file:

- i file nuovi non prendono mai il numero di quelli già presenti su disco o sul NAS (dal 23/12/2026): gli id saltati stanno in `data/customer-file-reserved-ids.json`;
- i file caricati dopo restano sul disco e sul NAS, senza riga: non si cancellano mai da soli, perché ripristinando poi un backup più recente tornerebbero a servire (il log all'avvio li elenca);
- un file che il backup dà come presente ma che non c'è più sul disco appare come non disponibile: **Recupera dal NAS** lo rimette, se la copia c'è ancora (cioè se non è stato eliminato da più di 30 giorni).

**Recupero.** In Impostazioni → Backup → **File dei clienti sul NAS**, **Recupera dal NAS** scarica e decifra i file che mancano sul disco e li rimette al loro posto, controllando la dimensione. Non tocca quelli che ci sono già.

## Restore database

Il ripristino è disponibile da Impostazioni > Backup (solo per utenti amministratore): si può scegliere un backup già presente sul server oppure caricarne uno da file, con l'opzione per svuotare prima lo schema `public`. Richiede di digitare `RESTORE` e **la propria password** per confermare, essendo un'operazione irreversibile (la password la chiede il server: una sessione rubata, o una pagina di un altro sito che la sfrutta, non basta a sostituire il database). Un archivio cifrato con la chiave di *questo* server viene decifrato da solo; se invece proviene da un altro server (vedi [Migrazione su un nuovo server](#migrazione-su-un-nuovo-server)), il dialogo di conferma ha un campo facoltativo per incollare la chiave esportata da lì.

Dal 23/12/2026 il ripristino **riesce per intero o non cambia il database**: svuotamento e caricamento sono una transazione sola. Dall'interfaccia un dump troncato viene rifiutato e, prima di caricare, si crea un backup dei dati attuali; il messaggio finale ne dice il nome, e avvisa se non è stato possibile farlo. Se si incolla una chiave di backup diversa, quella di prima resta in `data/backup.key.previous` e serve ad aprire i backup precedenti.

Il ripristino si fida solo di ciò che un backup contiene davvero (dal 15/09/2026):

- **solo file e cartelle**: un archivio con collegamenti (simbolici o fisici) viene rifiutato prima di estrarlo. Un collegamento copiato in `data/` poteva far servire un file qualsiasi del server, `secret.key` compresa, al posto del logo;
- **solo SQL**: psql esegue il dump in modalità ristretta (`\restrict`), che rifiuta ogni meta-comando — `\!` aprirebbe una shell nel container. Le due righe `\restrict`/`\unrestrict` che pg_dump scrive da sé vengono gestite; un dump con altri meta-comandi fa fallire il ripristino.

> **Limite di caricamento via web:** Cloudflare impone un tetto di **100 MB per richiesta** sul piano Free, quindi il caricamento di un backup più grande di così fallisce dall'interfaccia web (errore 413 generato da Cloudflare, non dall'app). Scegliere un backup **già presente sul server** non è soggetto al limite, perché non carica nulla. Per un archivio esterno più grande di 100 MB, copialo sulla VM e usa lo script da terminale qui sotto.

In alternativa, da terminale:

```bash
./scripts/restore-db.sh --dump-path /path/to/db-backup-YYYYMMDD-HHMMSS.tar.gz
```

Se non passi il percorso, lo script usa il backup più recente (`.tar.gz` o `.sql`) trovato nella directory configurata in `.env` tramite `BACKUP_HOST_DIR`, oppure in `backups/` se la variabile non è presente. Un archivio cifrato viene decifrato automaticamente dentro il container backend (dove vive `data/backup.key`) prima di essere estratto. Con un archivio ripristina anche le impostazioni (email, backup, dati azienda con il fuso orario, logo) e riavvia il backend per farle rileggere.

> **Una differenza rispetto all'interfaccia.** Il ripristino da Impostazioni > Backup, a fine lavoro, disattiva la verifica in due passaggi degli utenti il cui segreto non si legge con la chiave di questo server (succede ripristinando il backup di un'altra macchina, vedi sotto). Lo script non passa dal backend e non lo fa: dopo un ripristino da terminale di un backup venuto da altrove, chi aveva la 2FA attiva si vede rifiutare i codici dell'app, entra con un **codice di recupero** e la riattiva da Impostazioni > Sicurezza; l'amministratore senza codici usa `scripts/reset-admin-password.sh --reset-2fa`. Lo script lo ricorda a fine esecuzione. **Per una migrazione conviene quindi il ripristino dall'interfaccia**; lo script resta la strada per gli archivi oltre i 100 MB.

Opzione distruttiva (svuota prima lo schema `public` nel database target):

```bash
./scripts/restore-db.sh --dump-path /path/to/db-backup.tar.gz --reset-database
```

Se l'archivio proviene da un altro server (chiave locale diversa), aggiungi la chiave esportata da lì:

```bash
./scripts/restore-db.sh --dump-path /path/to/db-backup.tar.gz --backup-key <chiave-esadecimale-a-64-caratteri>
```

## Migrazione su un nuovo server

Procedura per ricostruire l'installazione altrove partendo da un backup: cambio di macchina, guasto del disco, o passaggio a una VM nuova.

**1. Recupera l'archivio *e* la chiave di backup.** L'archivio: dal NAS oppure dalla directory `BACKUP_HOST_DIR` del vecchio server (un file `db-backup-*.tar.gz`). La chiave: quella esportata in precedenza da Impostazioni > Backup sul vecchio server (o da chi la conserva). **Senza quella chiave l'archivio non si decifra e la migrazione si ferma qui** — se il vecchio server è ancora raggiungibile, esportala ora da Impostazioni > Backup prima di procedere.

**2. Installa da zero** seguendo [Installazione su Proxmox VM (prima volta)](DEPLOY.md#installazione-su-proxmox-vm-prima-volta) fino al primo avvio incluso.

**3. Ricrea `.env`.** Non è nel backup. I campi `LAB_*` qui contano poco: sono solo i valori di partenza dei dati azienda, e il ripristino riporta quelli salvati in Impostazioni > Azienda. Le credenziali `POSTGRES_*` **non devono coincidere** con quelle del vecchio server: il dump è generato con `--no-owner --no-privileges` e si ripristina su qualsiasi utente.

**4. Accedi con l'amministratore temporaneo.** Il ripristino da interfaccia richiede una sessione admin, e a questo punto esiste solo l'utente creato al primo avvio:

```bash
docker compose logs backend | grep -A3 "Utente amministratore"
# oppure
docker cp backend:/app/data/initial-admin-password.txt .
```

**5. Ripristina**, da Impostazioni > Backup (caricando l'archivio o dopo averlo copiato in `BACKUP_HOST_DIR`) — incolla la chiave di backup del passo 1 nel campo facoltativo del dialogo di conferma. È la strada consigliata: da terminale (`./scripts/restore-db.sh --backup-key <chiave>`) funziona lo stesso, ma la verifica in due passaggi non viene sistemata da sola (vedi [la differenza](#restore-database) descritta sopra), quindi usalo solo se l'archivio supera i 100 MB. **Attiva il reset dello schema**: le migrazioni hanno già creato le tabelle al primo avvio e senza reset il dump andrebbe in conflitto. Una volta decifrato con successo, quella chiave diventa quella di questo server: i prossimi backup qui la useranno senza doverla incollare di nuovo.

**6. Rientra con le vecchie credenziali.** Il ripristino sostituisce la tabella utenti, quindi l'amministratore temporaneo del passo 4 non esiste più e l'app forza il logout. Usa un utente del vecchio server.

**7. Reinserisci le due password**, che il pannello Backup elenca in un riquadro giallo:

- Impostazioni > Email > password SMTP
- Impostazioni > Backup > password NAS

L'avviso sparisce da solo quando entrambe tornano leggibili.

Per la stessa ragione — `data/secret.key` non è nel backup — chi aveva la **verifica in due passaggi** attiva se la ritrova disattivata (con il ripristino dall'interfaccia; da terminale vedi [la differenza](#restore-database)): l'app lo rileva alla fine del ripristino, lo scrive nel messaggio di esito e in una notifica, e da lì si entra con la sola password invece di restare bloccati fuori. Va riattivata da Impostazioni > Sicurezza. Succede solo durante un ripristino, che è un'operazione avviata da un amministratore: se il segreto di un utente smette di decifrarsi in un altro momento, la 2FA resta attiva e si entra con un codice di recupero (vedi [Sicurezza account e accesso](OPERATIONS.md)).

**8. Recupera i file dei clienti.** Non sono nell'archivio (vedi [I file dei clienti](#i-file-dei-clienti)). Dopo aver reinserito la password del NAS, in Impostazioni → Backup → **File dei clienti sul NAS** il riquadro dice quanti mancano sul disco: premi **Recupera dal NAS**. Servono la stessa chiave di backup del passo 1 (ora è quella del server) e il NAS con la cartella `customer-files`.

**9. Verifica**: logo presente nei PDF, test connessione email, test connessione NAS, nessun file dei clienti mancante, e prossima esecuzione del backup automatico valorizzata.

> Tutto il resto della configurazione — dati azienda, server SMTP, porta, utente, mittente, indirizzo NAS, condivisione, percorso, dominio, pianificazione, logo — viene ripristinato dall'archivio, sia dall'interfaccia sia da terminale: le due password (e la 2FA da riattivare) sono l'unico intervento manuale.
