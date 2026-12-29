# Impostazioni

Le **Impostazioni** (in fondo al menu a sinistra) sono divise in tre gruppi: **Preferenze**, **Laboratorio** e **Dati e sistema**. A sinistra scegli la sezione, a destra vedi cosa contiene. Sul telefono la scelta è un elenco: tocchi una sezione per aprirla e il tasto indietro ti riporta all'elenco.

- La casella **Cerca…** in cima al menu trova una singola impostazione per nome o per parola chiave (per esempio «smtp», «nas», «password») e ti porta direttamente alla sezione giusta. Puoi scorrere i risultati con le frecce ++arrow-up++ e ++arrow-down++ e aprire quello scelto con ++enter++. Se un'impostazione è dentro un riquadro chiuso, come il Ripristino dei backup, il riquadro si apre da solo.
- Accanto ad alcune sezioni compare una piccola **etichetta di stato**, così non devi aprirle per sapere se c'è qualcosa da fare: **Backup** mostra «Fallito» se l'ultimo backup non è riuscito, **Sistema** mostra «Disco N%» se un disco sta per riempirsi, **Aggiornamenti** mostra la versione nuova disponibile.
- Nelle sezioni che si salvano con un pulsante (**Azienda**, **Email**, **Backup**) appena cambi qualcosa compare in basso la barra **Modifiche non salvate**, con **Annulla** e **Salva**. Se cambi sezione con modifiche in sospeso l'app te lo chiede.

Non tutti vedono tutto:

| Sezione | Chi la vede |
|---|---|
| **Tema**, **Elenchi**, **Sicurezza**, **Esportazione**, **Aggiornamenti** (sola lettura) | Tutti gli utenti |
| **Utenti**, **Azienda**, **Email**, **Backup**, **Sistema**, **Log** | Solo l'**amministratore** |

L'amministratore è l'account creato per primo, quello con il bollino **admin** nell'elenco utenti.

!!! info "Cerchi le istruzioni per il server?"
    Questa pagina spiega le impostazioni dentro l'app. Per installare, aggiornare o spostare il server, ripristinare un backup completo o gestire l'accesso da internet, vai alla **[Documentazione tecnica](../tecnica.md)**: [Deploy e configurazione server](../DEPLOY.md), [Backup, restore e migrazione](../BACKUP.md), [Sicurezza account e accesso](../OPERATIONS.md).

## Tema

La card **Aspetto** ha due gruppi di scelte, una per riga.

**Generale**

- **Modalità**: **Chiaro**, **Scuro** oppure **Sistema** (come il computer o il telefono).
- **Colore principale**: Predefinito, Oceano, Bosco, Oliva, Ambra, Mattone, Rosa, Viola, Grafite oppure **Personalizzato**. Si sceglie cliccando il pallino del colore. Con **Personalizzato** scegli un colore qualsiasi (dal selettore o scrivendo il codice, per esempio `#2563eb`): l'app controlla subito il **contrasto** del testo sui pulsanti e del colore sulla pagina chiara. Se il colore renderebbe l'app poco leggibile **non viene salvato** e ti propone un colore vicino con **Usa colore suggerito**; se è troppo scuro per il tema scuro, lì viene schiarito in automatico. Il colore si vede subito su tutta l'app.
- **Angoli**: quanto sono arrotondati schede, pulsanti, campi ed etichette (**Squadrato**, **Normale**, **Arrotondato**). Con **Squadrato** si squadra anche la barra in basso del telefono.
- **Dimensione testo**: **Piccolo**, **Medio** o **Grande**; scala il testo e gli elementi di tutta l'app.
- **Animazioni**: **Presenti** (di serie: finestre, menu e scorrimenti animati), **Assenti** (tutto istantaneo) oppure **Sistema** (segue «Riduci movimento» o «Effetti di animazione» del computer o del telefono).

**Tabelle**

- **Colore delle righe**: quanto sono marcati i colori di stato: **Cella ID** (solo la cella dell'ID), **Tenue**, **Media** o **Intensa**.
- **Densità**: quanto sono ravvicinate le righe (**Compatta**, **Normale**, **Comoda**).
- **Anteprima**: una piccola tabella che mostra subito l'effetto delle due scelte.

**Ripristina predefiniti** riporta le scelte di Aspetto ai valori di serie **senza cambiare** la modalità chiaro/scuro.

Nella sezione **Tastiera**, subito sotto Tema, c'è la card **Scorciatoie da tastiera**, con l'interruttore **Attiva le scorciatoie a un tasto**: spegnilo se le [scorciatoie a un tasto](muoversi.md#le-scorciatoie-da-tastiera) scattano per sbaglio.

Le scelte sono **personali** e ti seguono su ogni computer e telefono da cui entri con il tuo account: tema, colori, larghezza, ordine e colonne nascoste delle tabelle, righe per pagina, vista del calendario e gruppi aperti nella barra laterale. Quando entri da un dispositivo nuovo ritrovi le stesse impostazioni.

![La sezione Tema](img/settings-theme.png)

### Colori di stato

Nella sezione **Tema**, in una card a parte sotto **Aspetto**, c'è **Colori di stato**: per ogni stato di **Interventi** e **Contratti** (per esempio «Da fatturare» o «Aperto») si sceglie uno di otto colori: rosso, arancione, giallo, verde, azzurro, blu, viola, grigio. Sotto ogni gruppo c'è la legenda, che fa da anteprima. **Ripristina predefiniti** riporta i colori di serie per **tutti gli utenti**, quindi prima chiede conferma.

A differenza del resto del Tema, questa scelta vale per **tutti gli utenti** e la fa solo l'**amministratore**; gli altri vedono i colori ma non li cambiano. Si applica a tabelle, schede su telefono, calendario e legende.

## Elenchi

Qui scegli **con quali filtri si aprono gli elenchi**. Ogni elenco ha la sua card; le scelte si salvano subito, sono **personali** e ti seguono su ogni dispositivo, come quelle del Tema.

![La sezione Elenchi delle Impostazioni](img/settings-lists.png)

**Interventi**

- **Stato**: **Come di serie** (gli aperti per il laboratorio, tutti gli stati per il resto), **Tutti gli stati** oppure uno stato.
- **Tipo**: **Tutti i tipi** oppure un tipo di intervento.
- **Ordine**: lo stesso menu dell'elenco (di serie **Più recenti**).
- **Apri con I miei interventi**: l'elenco parte con i soli interventi del collaboratore collegato al tuo account. È spento se l'account non ha un collaboratore collegato (lo fa l'amministratore in [Utenti](#utenti)).

**Contratti**: **Tipo**, **Stato** e **Ordine**, con gli stessi valori dell'elenco.

**Ripristina predefiniti**, in ogni card, toglie le scelte di quell'elenco.

I filtri scelti valgono quando apri la pagina senza filtri nell'indirizzo, e sono quelli a cui tornano **Azzera** e i filtri tolti a mano. Un collegamento che porta già dei filtri (le card della dashboard, un link mandato da un collega) vince sempre.

## Sicurezza

Per tutti: attivare o disattivare la **verifica in due passaggi**, **rigenerare i codici di recupero**, vedere le **tue sessioni** e disconnetterne una. Vedi [Primo accesso](primo-accesso.md).

![La sezione Sicurezza](img/settings-security.png)

## Utenti

*(Amministratore)* L'elenco degli account che possono entrare nell'app.

![La sezione Utenti](img/settings-users.png)

- **Nuovo utente**: scrivi il nome utente. L'app genera una **password** e te la mostra **una volta sola**: copiala e consegnala alla persona. Alla prima entrata dovrà cambiarla.
- Accanto a ogni nome vedi dei bollini: **tu** (sei tu), **admin**, **2FA** (ha la verifica in due passaggi), **disabilitato**.
- **Sessioni** mostra dove quella persona è collegata.
- **Collaboratore** collega l'account al collaboratore che è la stessa persona (**Nessuno** lo scollega). Serve per **I miei interventi** e per compilare in anticipo il collaboratore dei nuovi interventi. Lo stesso collaboratore può essere collegato a **più account** (per esempio al tuo account personale e ad admin): ognuno vede gli stessi «miei interventi». Se il collaboratore viene eliminato, il collegamento si scioglie da solo.
- Il menu **…** di ogni utente permette di **rigenerare la password** (per chi l'ha dimenticata), **disabilitare** l'account senza cancellarlo (e poi **riabilitarlo**), **disattivare la 2FA** (per chi ha perso telefono e codici) ed **eliminare** l'utente. Sul tuo stesso account non puoi rigenerare la password, disabilitarti o eliminarti: per cambiare la tua password usa **Cambia password** dal pulsante account.

!!! warning "Un utente che lascia il laboratorio"
    Meglio **disabilitarlo** che eliminarlo: l'accesso si chiude subito e resta traccia di cosa ha fatto nel [log](#log).

## Azienda

*(Amministratore)* I dati che compaiono nell'intestazione dei **PDF** e nelle email: **Nome**, **Email**, **Indirizzo**, **Telefono** e **Fuso orario**. Il telefono si può lasciare vuoto, ma se lo scrivi segue la [regola dei numeri di telefono](clienti.md#come-si-scrive-un-numero-di-telefono). Il fuso orario decide dove cominciano i giorni e i mesi (filtri per data, incassi mensili, date sui PDF, orario dei backup automatici), quindi controllalo.

Più sotto c'è il **Logo**: premi **Scegli file…** e carica un'immagine (JPG, PNG, WEBP, GIF o SVG, fino a 5 MB). Si applica subito all'app e ai PDF. **Ripristina logo predefinito** torna a quello di partenza.

![La sezione Azienda](img/settings-company.png)

## Email

*(Amministratore)* Serve per [inviare gli interventi ai clienti](stampe-email.md#inviare-un-intervento-per-email) e per ricevere gli avvisi del sistema. Per attivarla:

1. accendi l'interruttore **Abilita invio email**;
2. scrivi i dati del tuo provider di posta in **Server SMTP**: **Host**, **Porta**, **Connessione sicura (TLS/SSL)**, **Utente** e **Password** (te li dà chi gestisce la tua casella di posta);
3. in **Mittente** scrivi il **Nome** e l'**Email** che i clienti vedranno come mittente;
4. in **Avvisi** scrivi l'indirizzo che riceve gli **avvisi tecnici** (accessi da nuovi dispositivi, password cambiate, verifica in due passaggi tolta, codici sbagliati più volte, backup falliti, spazio su disco in esaurimento). Se lo lasci vuoto, vanno all'email dell'azienda. **Prova avviso** manda un messaggio di prova;
5. premi **Testa connessione**: invia **una vera email di prova** all'indirizzo del mittente, così verifichi che l'invio funzioni prima di salvare. Se la password è già salvata puoi lasciare il campo vuoto: la prova usa quella salvata, ma solo con lo stesso host e lo stesso utente;
6. premi **Salva**.

La password viene salvata **cifrata**. Se la lasci vuota nei salvataggi successivi, resta quella già impostata.

Sotto, **Email inviate** elenca le email partite dall'app negli ultimi **90 giorni**, con l'esito e l'eventuale errore. **Reinvia** manda di nuovo un avviso o un'email a un fornitore. Quelle ai clienti si reinviano dalla scheda: **Apri scheda** ti ci porta.

![La sezione Email](img/settings-email.png)

## Esportazione

Scarica i tuoi dati in file **CSV**, che si aprono con Excel: **Clienti** e **Interventi**. Nel file dei clienti le colonne **Tipo** e **Azienda** dicono se è un privato o un'azienda. Per gli interventi puoi restringere per **stato**, per **tipo** e per **periodo** con **Dal** e **Al**; senza filtri esce l'archivio intero.

![La sezione Esportazione](img/settings-export.png)

## Backup

*(Amministratore)* Una copia dei dati, per non perderli se il computer si rompe.

![La sezione Backup](img/settings-backup.png)

### Stato backup

In alto una frase colorata dice com'è andato l'ultimo backup: **L'ultimo backup è riuscito** (verde), **Backup riuscito, ma la copia sul NAS no** (giallo), **L'ultimo backup non è riuscito** (rosso) oppure **Nessun backup eseguito finora**. Sotto c'è la data, e con **Dettagli** leggi l'errore completo e il percorso dell'ultimo archivio.

La striscia **Ultimi 30 giorni** ha un quadratino per giorno, colorato con l'esito **peggiore** di quel giorno: verde = riuscito, giallo = riuscito ma copia sul NAS fallita, rosso = fallito, grigio = nessun backup. Passandoci sopra vedi gli orari, l'esito e se il backup era **automatico** o **manuale**. Così un buco nei backup notturni si nota a colpo d'occhio. Lo storico parte da quando l'app è stata aggiornata a questa versione.

In fondo quattro dati: **Prossimo automatico** (o «Spento»), **Copia sul NAS** (l'ultima, o «Mai eseguita»), **Ultima prova** (quando un backup è stato [provato](#provare-un-backup) e com'è andata) e **Backup sul server** (quanti e quanto spazio occupano). Se l'ultima prova non è riuscita, sopra compare il motivo.

**Esegui backup adesso** fa subito un backup. Mentre lavora vedi la [finestra di avanzamento](#le-finestre-di-avanzamento).

### Configurazione

Le opzioni sono **interruttori**. I campi che dipendono da un interruttore restano sempre al loro posto, in grigio e non modificabili finché è spento, così la pagina non si sposta.

- **Pianificazione**: accendi **Backup automatico** e scegli la **Frequenza**:
    - **A giorni**: **Ogni quanti giorni** e l'**Orario** (a mezz'ore), come un backup notturno.
    - **A ore**: i **Giorni** della settimana, **Ogni quante ore** e la fascia **Dalle**/**Alle**. Sotto compaiono gli orari che ne escono (per esempio ogni 2 ore dalle 8 alle 20: alle 08:00, 10:00, … 20:00). Così, se il server si rompe, si perde al massimo il lavoro delle ultime ore invece di quello di una giornata. Il backup dura pochi secondi e intanto l'app si usa normalmente.

    In **Giorni di backup da mantenere** scegli quanto storico tenere: si tengono tutti i backup delle ultime 48 ore e, prima, l'ultimo di ogni giorno fino a quel numero di giorni; i più vecchi vengono eliminati da soli a ogni nuovo backup, sul server e sul NAS. **Email se il backup automatico non riesce** manda un avviso all'email dell'azienda: serve aver configurato l'[email](#email). La **Cartella dump sul server** si legge ma non si cambia da qui.
- **Destinazione di rete (NAS)**: facoltativa. Accendi **Copia ogni backup su un NAS (SMB/CIFS)** e compila **Host / IP del NAS**, **Nome condivisione**, **Sottocartella**, **Porta**, **Dominio/Workgroup**, **Utente** e **Password**.
- **File dei clienti sul NAS**: i file caricati nel tab **File** dei clienti non sono negli archivi di backup. Con il NAS acceso, dopo ogni backup quelli nuovi si copiano, cifrati, nella cartella `customer-files` dentro la sottocartella del NAS; quelli eliminati escono dal NAS dopo 30 giorni. Il riquadro **File dei clienti sul NAS** dice quanti sono, quanti sono già sul NAS, quanti restano da copiare e com'è andata l'ultima copia. **Copia ora** la fa partire subito. Se dopo un ripristino o un cambio di server dei file mancano sul disco, il riquadro lo dice e **Recupera dal NAS** li rimette. Con il NAS spento un avviso giallo ricorda che i file stanno solo sul server.
- **Chiave di cifratura**: i backup sono cifrati. Premi **Mostra ed esporta la chiave**, conferma con la tua password e **conservala altrove** (per esempio in un gestore di password): senza, un backup può diventare illeggibile se si perde anche il server.

Dopo ogni cambio compare la barra **Modifiche non salvate**: premi **Salva**.

### Ripristino

Il riquadro **Ripristino** è **chiuso** di serie (si ripristina di rado): premi **Apri**. Dentro trovi:

- **Dump sul server**: l'elenco dei backup, con nome, data e dimensione, e per ognuno **Scarica**, **[Prova](#provare-un-backup)** e **Ripristina**;
- **Da un file esterno**: scegli un file `.tar.gz` o `.sql` e premi **Ripristina da questo file**;
- l'esito dell'**ultimo ripristino** e il dump usato.

Ripristinare **sostituisce i dati attuali**. Prima l'app ne salva una copia fra i backup, e il messaggio finale ti dice con che nome. È comunque un'operazione delicata, quindi la finestra di conferma chiede di scrivere **RESTORE**, la tua **password** e, solo se il backup viene da un altro server, la **chiave di backup**. Dopo un ripristino riuscito l'app ti porta alla pagina di accesso. Fallo solo se sai cosa stai facendo e, se puoi, chiedi prima a chi gestisce il server. Dettagli in [Backup, restore e migrazione](../BACKUP.md).

### Provare un backup

**Prova** controlla che un backup si possa davvero ripristinare: lo carica in un database temporaneo, conta clienti e interventi e poi cancella tutto. **I dati in uso non cambiano** e gli altri possono continuare a lavorare. Alla fine la finestra dice «Il backup funziona» e quanti clienti e interventi contiene, oppure il motivo per cui non si ripristina.

Il **primo di ogni mese alle 4** il server prova da solo il backup più recente (se era spento, appena si riaccende). La data della prossima prova è sotto l'elenco dei dump.

Se una prova **non riesce**, a mano o mensile, arrivano una notifica nell'app e un'**email** all'indirizzo degli avvisi tecnici, anche con **Email se il backup automatico non riesce** spento. Serve aver configurato l'[email](#email). In quel caso fai subito un nuovo backup e provalo.

Durante una prova non si possono fare backup, ripristini o aggiornamenti: un backup automatico aspetta che finisca. Si provano solo i backup cifrati, cioè tutti quelli fatti dall'app da quando li cifra.

### Le finestre di avanzamento

Backup, prova di un backup, ripristino e aggiornamento coprono la pagina con una finestra al centro: **non si può fare altro finché non finisce**, e se provi a chiudere la scheda del browser l'avviso ti ricorda che interromperesti l'operazione. La finestra mostra un cronometro e, per backup e aggiornamento, la barra **Passo N di M** con il nome della fase in corso e i secondi di ogni fase passata.

- **Backup**: «Esportazione del database», «Compressione e cifratura», «Copia sul NAS» (solo se è attiva) e «Pulizia dei dump vecchi». Il backup lavora **in background** sul server: se il server si riavvia a metà, la finestra dice «Backup interrotto». A fine corsa vedi il riepilogo (per esempio la dimensione e se è stato copiato sul NAS) e premi **Chiudi**.
- **Prova di un backup**: «Apertura del backup», «Caricamento in un database di prova» e «Controllo dei dati». Anche la prova continua sul server se chiudi la pagina: l'esito resta in **Stato backup**.
- **Aggiornamento**: «Verifica della firma del commit», «Backup prima dell'aggiornamento», «Aggiornamento del codice», «Ricostruzione dei container» e «Pulizia delle immagini vecchie». Il sottotitolo dice da quale versione a quale si passa. Durante il riavvio la pagina può non rispondere per qualche secondo: è normale. Quando finisce, la finestra mostra la spunta e un conto alla rovescia, poi la pagina si ricarica da sola.
- **Ripristino**: cronometro e una barra che scorre, poi «Ripristino completato» e la pagina di accesso.

Se qualcosa va storto, l'errore **resta nella finestra** (con la fase in cui si è fermato) finché non lo chiudi con **Chiudi**; **Copia dettagli** copia il messaggio completo, utile se devi chiedere aiuto.

## Sistema

*(Amministratore)* La scheda **Spazio su disco** mostra l'occupazione dei **dischi del server** (dati e backup), ognuno con una barra e i GB usati sul totale, più la **dimensione del database** e lo spazio dei **Contratti firmati** caricati (con il numero di PDF). In fondo c'è l'ora dell'**ultimo controllo**; il pulsante con le due frecce lo ripete. Se un disco sta per riempirsi (meno del 10% o di 2 GB liberi), la scheda lo segnala, l'avviso compare nella campanella e arriva via email all'indirizzo degli [avvisi tecnici](#email).

La scheda **Automatismi** elenca quello che il server fa da solo (backup, copie sul NAS, avvisi, pulizie), con l'ultima volta che è stato eseguito e l'errore, se non è riuscito.

![La sezione Sistema (i valori sono d'esempio)](img/settings-system.png)

La scheda **Storico «Da acquistare»** sceglie dopo quanti giorni le voci tolte dalla lista si cancellano da sole (da 1 a 365): vedi [Da acquistare](da-acquistare.md#lo-storico).

## Aggiornamenti

In alto una frase dice a che punto sei: **Versione X · è l'ultima** (verde) oppure **È disponibile la Y** (azzurro), con la versione installata e la data dell'ultima verifica. Sotto, la riga **Ultimo aggiornamento** mostra la data, la versione raggiunta e l'esito (**Riuscito**, **Fallito** o **Mai eseguito**). Tutti gli utenti vedono questa scheda; solo l'amministratore ha i pulsanti.

![La sezione Aggiornamenti (i valori sono d'esempio)](img/settings-update.png)

L'amministratore può premere **Verifica aggiornamenti** per controllare se esiste una versione nuova. Se c'è, **Aggiorna adesso** si attiva: prima di partire il server crea da solo un backup, e se non riesce non aggiorna; la finestra di conferma ti mostra anche la data dell'**Ultimo backup**. Poi ricostruisce e riavvia i servizi, quindi per qualche istante **non è raggiungibile**; intanto una [finestra di avanzamento](#le-finestre-di-avanzamento) mostra le fasi. Conviene aggiornare quando nessuno sta lavorando, e dopo un backup.

Sotto lo stato, il riquadro **Note di rilascio** dice in parole semplici cosa cambia: **Cosa porta** la versione disponibile, da leggere prima di aggiornare, e **Cosa c'è** nella versione installata. Sono le stesse note della pagina della release, e compaiono dopo la prima verifica fatta con la v1.25.0 o successive.

Per non dover restare davanti allo schermo, quando c'è un aggiornamento disponibile e nessuno programmato compare **Programma**: scegli data e ora (per esempio le 03:00 di stanotte) e il server si aggiorna da solo. Il riquadro «Aggiornamento programmato per…» mostra quando, con **Modifica** e **Annulla programmazione**; **Aggiorna adesso** annulla la programmazione e aggiorna subito. Fino a quell'ora tutti gli utenti vedono in cima alla pagina un avviso. Se all'ora fissata è in corso un backup, l'aggiornamento aspetta che finisca; se il server era spento e sono passate più di un'ora, la programmazione viene annullata. L'esito (riuscito, non riuscito, annullato) arriva come notifica, e se non è riuscito anche per email all'amministratore. Chi non è amministratore vede solo quando è programmato.

Se la sezione dice che il servizio di aggiornamento non è configurato, l'aggiornamento si fa dal server: vedi [Deploy e configurazione server](../DEPLOY.md#aggiornamento-applicazione).

## Log

*(Amministratore)* Il **registro delle azioni**: chi ha fatto cosa e quando. Ogni riga ha **data e ora**, **IP** (l'indirizzo di rete da cui è partita la richiesta), **utente**, **azione** (per esempio «creato intervento» o «tentativo di accesso»), **stato** ed eventuale **errore**: gli accessi falliti compaiono con lo stato in rosso, il motivo e il nome usato (se quell'utente esiste). Ci sono anche i download dei file dei clienti.

![La sezione Log (i valori sono d'esempio)](img/settings-logs.png)

- Il menu in alto a sinistra sceglie il **giorno** (ce n'è uno per giorno, con la dimensione del file); la casella **Cerca nel log…** filtra le righe.
- **Scarica log selezionato** salva il file del giorno scelto.
- **Conserva per … giorni** decide dopo quanto i registri vecchi vengono cancellati: cambia il numero e premi **Salva**.
