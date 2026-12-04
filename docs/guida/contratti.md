# Contratti

Dal menu **Contratti → Contratti** trovi i contratti dei clienti: l'**assistenza** con un pacchetto di ore e il **noleggio** di un dispositivo. Ogni contratto lega un **cliente** a un **fornitore** (in **Contratti → Fornitori**) e, se vuoi, ai **dispositivi** del cliente che copre.

![L'elenco dei contratti](img/contracts-list.png)

L'elenco ha le colonne **Cliente**, **Fornitore**, **Tipo**, **Pacchetto**, **Dispositivi**, **Inizio**, **Fine** e **Stato**. I filtri scelgono il **tipo** (assistenza o noleggio) e lo **stato**. Il colore dell'ID dice lo stato: **verde** = attivo, **giallo** = bozza, **rosso** = scaduto o annullato. Per cercare, filtrare e ordinare vedi [Elenchi e filtri](elenchi.md).

## Creare un contratto

Usa **Crea nuovo contratto** (o ++n++). In alto scegli il **Tipo**: **Assistenza** o **Noleggio**. Il tipo non si cambia dopo la creazione.

![La finestra Nuovo contratto](img/contract-new.png)

| Campo | Note |
|---|---|
| **Cliente** \* | Il cliente del contratto. Con il **+** ne crei uno nuovo senza uscire. |
| **Fornitore** \* | Chi fornisce l'assistenza o il noleggio. Con il **+** ne crei uno nuovo. |
| **Dispositivi coperti** | I dispositivi del cliente compresi nel contratto. Con **Nuovo dispositivo** ne aggiungi uno. |
| **Pacchetto** | Solo per l'assistenza: vedi i pacchetti qui sotto. Sotto il campo leggi ore, prezzo, priorità e cosa copre. |
| **Data inizio** \* | Da quando vale il contratto. La **fine** la calcola l'app dalla durata. |
| **Durata** | Per l'assistenza è sempre **12 mesi**. Per il noleggio scegli tu i mesi. |
| **Periodo di fatturazione** | Solo per il noleggio: ogni quanti mesi si fattura. |
| **Stato** | **Bozza**, **Attivo** o **Annullato**. **Scaduto** lo mette l'app quando la data di fine è passata. |
| **Note** | Annotazioni libere. |

Il PDF di un contratto in **Bozza** esce come **preventivo**, quello di un contratto attivo come **contratto**.

## I pacchetti di assistenza

Ogni pacchetto dura **12 mesi**. Le ore valgono per tutto il contratto e si scalano con gli interventi coperti. I prezzi sono IVA esclusa.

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

## La scheda del contratto

Cliccando un contratto si apre la sua scheda.

![La scheda di un contratto](img/contract-detail.png)

In alto lo **stato**, il **tipo**, la **durata** e le date di **inizio** e **fine**. Sotto:

- **Anagrafica**: cliente, fornitore e dispositivi coperti, con i collegamenti alle loro schede.
- **Dettagli**: pacchetto, **ore incluse** («ore illimitate» per l'Assistenza Firewall), prezzo, priorità d'intervento, tipologia, note e date.
- **Contratto firmato**: stampa il contratto, fallo firmare al cliente e carica qui la scansione con **Carica PDF firmato**. Da quel momento puoi inviarla al cliente per email, all'indirizzo della sua anagrafica.
- **Ore del contratto**: quante ore hai usato e, se il pacchetto ha un monte ore, quante ne restano. Quando arrivi all'**80%** e quando le ore finiscono, l'app avvisa il **fornitore** per email; se l'email non è configurata o l'invio non riesce, l'avviso compare nelle notifiche dell'app (vedi [Muoversi nell'app](muoversi.md)). Con l'Assistenza Firewall leggi solo le ore usate, per esempio «3 h usate · ore illimitate».
- **Storico mensile**: le ore usate mese per mese.
- **Interventi collegati**: gli interventi fatti sotto questo contratto. Un intervento si collega scegliendo il contratto nella sua finestra: vedi [Interventi](interventi.md).

I pulsanti in alto **aggiornano** la scheda, **modificano** il contratto, lo **stampano** in PDF ed **eliminano** il contratto.
