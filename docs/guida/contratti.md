# Contratti

Dal menu **Contratti → Contratti** trovi i contratti dei clienti: l'**assistenza** con un pacchetto di ore e il **noleggio** di un dispositivo. Ogni contratto lega un **cliente** a un **fornitore** (in **Contratti → Fornitori**) e, se vuoi, ai **dispositivi** del cliente che copre.

![L'elenco dei contratti](img/contracts-list.png)

L'elenco ha le colonne **Cliente**, **Fornitore**, **Tipo**, **Pacchetto**, **Ore usate**, **Dispositivi**, **Inizio**, **Fine** e **Stato**. **Ore usate** dice per esempio «7 h di 10 h»; dall'80% aggiunge «in esaurimento» (in giallo), e a ore finite «esaurite» o «superate» (in rosso). Per i noleggi c'è «-». I filtri scelgono il **tipo** (assistenza o noleggio) e lo **stato**; con quali filtri e in che ordine si apre l'elenco lo scegli in [Impostazioni → Elenchi](impostazioni.md#elenchi). Il colore dell'ID dice lo stato: **verde** = attivo, **giallo** = bozza, **rosso** = scaduto o annullato. Per cercare, filtrare e ordinare vedi [Elenchi e filtri](elenchi.md).

## Creare un contratto

Usa **Crea contratto** (o ++n++). In alto scegli il **Tipo**: **Assistenza** o **Noleggio**. Il tipo non si cambia dopo la creazione.

![La finestra Nuovo contratto](img/contract-new.png)

| Campo | Note |
|---|---|
| **Cliente** \* | Il cliente del contratto. Con il **+** ne crei uno nuovo senza uscire. |
| **Fornitore** \* | Chi fornisce l'assistenza o il noleggio. Con il **+** ne crei uno nuovo. |
| **Dispositivi coperti** | I dispositivi del cliente compresi nel contratto. Con **Nuovo dispositivo** ne aggiungi uno. |
| **Pacchetto** | Solo per l'assistenza: vedi i pacchetti qui sotto. Sotto il campo leggi ore, prezzo, priorità e cosa copre. L'ultima voce, **Personalizzato**, apre i campi del [pacchetto personalizzato](#il-pacchetto-personalizzato). |
| **Data inizio** \* | Da quando vale il contratto. La **fine** la calcola l'app dalla durata. |
| **Durata** | Per i pacchetti di listino è sempre **12 mesi**. Per il pacchetto personalizzato e per il noleggio scegli tu i mesi. |
| **Periodo di fatturazione** | Solo per il noleggio: ogni quanti mesi si fattura. |
| **Stato** | **Bozza**, **Attivo** o **Annullato**. **Scaduto** lo mette l'app quando la data di fine è passata. |
| **Note** | Annotazioni libere. |

Il PDF di un contratto in **Bozza** esce come **preventivo**, quello di un contratto attivo come **contratto**.

## I pacchetti di assistenza

Ogni pacchetto dura **12 mesi**. Le ore valgono per tutto il contratto e si scalano con gli interventi coperti fatti da remoto o dal cliente. Quelli **in laboratorio** sono coperti ma **non scalano ore**, perché non hanno un'ora di inizio e una di fine. I prezzi sono IVA esclusa.

| Pacchetto | Ore in 12 mesi | Prezzo | Interventi coperti |
|---|---|---|---|
| **Assistenza Remota Pack 20** | 20 | 400 € | Solo da remoto (software) |
| **Assistenza Remota Pack 40** | 40 | 720 € | Solo da remoto (software) |
| **Pronti Via 20** | 20 | 500 € | Da remoto, dal cliente e in laboratorio |
| **Pronti Via 40** | 40 | 900 € | Da remoto, dal cliente e in laboratorio |
| **Pronti Via 60** | 60 | 1.230 € | Da remoto, dal cliente e in laboratorio |
| **Supporto Base** | 80 | 1.600 € | Da remoto, dal cliente e in laboratorio |
| **Supporto Plus** | 150 | 2.500 € | Da remoto, dal cliente e in laboratorio |
| **Assistenza Firewall** | **illimitate** | 150 € | Da remoto, dal cliente e in laboratorio |

L'**Assistenza Firewall** non ha un monte ore: gli interventi fatti sotto questo contratto sono coperti **senza limite**. Le ore usate si vedono comunque, ma non c'è una barra da riempire e non arrivano avvisi di ore in esaurimento.

!!! note "Il listino resta quello della firma"
    Ore e prezzo vengono copiati nel contratto quando lo crei o cambi pacchetto. Se in futuro il listino cambia, i contratti già fatti restano com'erano.

## Il pacchetto personalizzato

Quando nessun pacchetto del listino va bene, scegli **Personalizzato** (l'ultima voce di **Pacchetto**). Sotto i campi del contratto compare la sezione **Pacchetto personalizzato**:

| Campo | Note |
|---|---|
| **Ore incluse** \* | Le ore del contratto (un numero intero), oppure spunta **Illimitate** per un pacchetto senza monte ore, come l'Assistenza Firewall. |
| **Prezzo (IVA esclusa)** \* | Il prezzo del pacchetto, maggiore di zero. |
| **Priorità d'intervento** \* | Da **1** (la più alta) a **4**. |
| **Interventi coperti** \* | Quali interventi rientrano nel contratto (quelli in laboratorio non scalano ore): per esempio **Da remoto, dal cliente e in laboratorio**, oppure solo **Da remoto**. |
| **Tipologia** | Una descrizione libera di cosa comprende, se serve. Si legge nella scheda e nel PDF. |

Il pacchetto personalizzato vale **solo per quel contratto** (non si salva per riusarlo) e si chiama sempre **Personalizzato**: nell'elenco, nella scheda e nel PDF. La **durata** la scegli tu, e le ore valgono per tutta la durata. Ore usate, avvisi all'80% e a ore finite, interventi coperti e PDF funzionano come per gli altri pacchetti.

Per cambiare i dati basta modificare il contratto: le nuove ore valgono da subito e gli avvisi già mandati ripartono.

## La scheda del contratto

Cliccando un contratto si apre la sua scheda.

![La scheda di un contratto](img/contract-detail.png)

In alto lo **stato**, il **tipo**, la **durata** e le date di **inizio** e **fine**. Sotto:

- **Anagrafica**: cliente, fornitore e dispositivi coperti, con i collegamenti alle loro schede.
- **Dettagli**: pacchetto, **ore incluse** («ore illimitate» per l'Assistenza Firewall), prezzo, priorità d'intervento, tipologia, e per il noleggio la **fatturazione** (ogni quanti mesi) e la **Prossima fatturazione** (la prossima data in cui fatturare, solo per i noleggi attivi), poi note e date.
- **Contratto firmato**: stampa il contratto, fallo firmare al cliente e carica qui la scansione con **Carica PDF firmato** (solo PDF, al massimo 15 MB). **Sostituisci** mette un nuovo file al posto di quello caricato, dopo una conferma: il file vecchio non si recupera. Da quel momento puoi inviarla al cliente per email, all'indirizzo della sua anagrafica, con il pulsante **Invia al cliente** in alto.
- **Ore del contratto**: quante ore hai usato e, se il pacchetto ha un monte ore, quante ne restano. Quando arrivi all'**80%** e quando le ore finiscono, l'app avvisa il **fornitore** per email; se l'email non è configurata o l'invio non riesce, l'avviso compare nelle notifiche dell'app (vedi [Muoversi nell'app](muoversi.md)). Con l'Assistenza Firewall leggi solo le ore usate, per esempio «3 h usate · ore illimitate».
- **Storico mensile**: le ore usate mese per mese.
- **Interventi collegati**: gli interventi fatti sotto questo contratto. Un intervento si collega scegliendo il contratto nella sua finestra: vedi [Interventi](interventi.md).

I pulsanti in alto **aggiornano** la scheda, **modificano** il contratto, lo **stampano** in PDF, **inviano** al cliente il contratto firmato (**Invia al cliente**, solo dopo aver caricato il PDF firmato) ed **eliminano** il contratto. L'eliminazione porta via con sé le condizioni, gli avvisi e il PDF firmato caricato; non si può se il contratto ha ancora interventi collegati.

## Il noleggio e l'avviso di fatturazione

Un noleggio si fattura **a periodi** (il **Periodo di fatturazione** del contratto) e **in arretrato**: si fattura il periodo appena trascorso. Le scadenze si contano sempre dalla data di inizio: un noleggio che parte il 1 gennaio con fatturazione ogni 3 mesi si fattura il 1 aprile, il 1 luglio e così via; se la durata non è un multiplo del periodo, l'ultima fattura cade alla fine del contratto.

**Tre giorni prima** di ogni scadenza il **fornitore** del contratto riceve un'email con il cliente, i dispositivi e il periodo da fatturare. Se l'email non è configurata o l'invio non riesce, l'avviso compare tra le [notifiche](muoversi.md#le-notifiche) dell'app («Fattura noleggio il …»). Gli avvisi partono solo per i contratti **Attivi**: bozze e annullati no. Le scadenze già passate non vengono avvisate.

## Il promemoria di fatturazione dell'assistenza

Un contratto di assistenza si fattura **una volta all'anno**. **Quindici giorni dopo** l'inizio del contratto, e poi ogni anno alla stessa data (l'anniversario dell'inizio più 15 giorni), il **fornitore** riceve un'email che ricorda di fatturare l'anno appena cominciato, con cliente, pacchetto e periodo. Se l'email non è configurata o l'invio non riesce, il promemoria compare tra le [notifiche](muoversi.md#le-notifiche) dell'app («Fattura contratto di assistenza …»). Partono solo per i contratti **Attivi** e non scaduti, e non dopo la fine del contratto. Se un contratto è già oltre i 15 giorni quando lo inserisci, arriva un solo promemoria, per l'anno in corso: non per gli anni passati.

## I fornitori

Il fornitore è chi dà l'assistenza o il noleggio di un contratto. Li trovi in **Contratti → Fornitori**, un elenco come gli altri (vedi [Elenchi e filtri](elenchi.md)) con le colonne **ID**, **Fornitore**, **Referente**, **Email**, **Telefono** e **Creato il**. Per aggiungerne uno usa **Crea fornitore** (o ++n++), oppure il **+** accanto al campo **Fornitore** di un contratto.

| Campo | Note |
|---|---|
| **Nome fornitore** \* | Il nome che compare nei contratti. |
| **Nome referente** e **Cognome referente** | La persona da contattare, facoltativi. |
| **Email** \* | A questo indirizzo arrivano gli avvisi: ore dell'assistenza all'80% e finite, scadenze di fatturazione dei noleggi. |
| **Telefono** \* | Segue la [regola dei numeri di telefono](clienti.md#come-si-scrive-un-numero-di-telefono). |
| **Logo** \* | L'immagine che compare in testa ai PDF dei suoi contratti. |

Cliccando un fornitore si apre la sua scheda, con i dati, il logo e l'elenco dei suoi **Contratti**. In alto puoi **modificare** il fornitore, **stampare** in un PDF tutti i suoi contratti ed **eliminarlo** (non si può finché ha dei contratti).
