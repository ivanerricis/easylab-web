# Interventi

Un **intervento** è un lavoro che si programma o si registra, di solito fuori dal banco del laboratorio. Ne esistono quattro tipi:

| Tipo | Quando si usa |
|---|---|
| **Intervento in sede** | Vai dal cliente a fare un lavoro. |
| **Intervento in laboratorio** | Fai il lavoro in laboratorio, o accetti un dispositivo da riparare: ha campi suoi, vedi [Interventi in laboratorio](riparazioni.md). |
| **Intervento da remoto** | Fai assistenza a distanza. |
| **Consegna materiale** | Porti o consegni del materiale (cavi, alimentatori, un nuovo router…). |

Ogni intervento ha uno **stato**: **Aperto** finché il lavoro non è chiuso, poi uno dei modi in cui si chiude (pagato, da fatturare, fatturato, non dovuto o coperto da un contratto).

![L'elenco degli interventi](img/interventions-list.png)

Il colore dell'ID dice lo stato, uno per ogni colore, e sotto l'elenco una **legenda** lo ricorda. Questi sono i colori di serie; l'amministratore può cambiarli in [Impostazioni → Colori di stato](impostazioni.md#colori-di-stato).

| Colore | Stato | Significato |
|---|---|---|
| **Rosso** | **Aperto** | Da fare, o fatto ma non ancora chiuso. |
| **Blu** | **Pagato** | Pagato sul posto, in contanti o con carta, senza fattura. |
| **Giallo** | **Da fatturare** | Va emessa la fattura, che non è ancora stata fatta. |
| **Verde** | **Fatturato** | La fattura è stata emessa (con numero e data). |
| **Grigio** | **Non dovuto** | Chiuso senza niente da incassare. |
| **Viola** | **Completato (contratto)** | Chiuso e coperto da un contratto di assistenza: non si paga a parte. |

Se il tuo account è collegato a un collaboratore (lo fa l'amministratore in [Impostazioni → Utenti](impostazioni.md#utenti)), accanto ai filtri c'è **I miei interventi**: mostra solo quelli assegnati a te. Su telefono sta nel pannello **Filtri**. Il filtro resta nell'indirizzo della pagina, come gli altri. Stato, tipo, ordine e **I miei interventi** con cui la pagina si apre li scegli in [Impostazioni → Elenchi](impostazioni.md#elenchi): **Azzera** riporta a quelli, e le card della dashboard aprono sempre il filtro che dicono. Il [calendario](dashboard.md#il-calendario-degli-interventi) della dashboard mostra invece sempre tutti gli interventi.

Gli interventi di oggi compaiono anche nelle [notifiche](muoversi.md#le-notifiche) e nel [calendario](dashboard.md#il-calendario-degli-interventi).

## Creare un intervento

Premi **Crea intervento** nell'elenco o **Intervento** nella dashboard (oppure ++n++ / ++i++). Se il tuo account è collegato a un collaboratore, il campo **Collaboratore** è già compilato con il tuo nome (puoi cambiarlo). Dal calendario puoi anche fare **doppio clic su un giorno**: la data è già compilata.

![La finestra Nuovo intervento, di default una consegna di materiale](img/intervention-new.png)

**Anagrafica**

- **Cliente**: scegli dall'elenco o aggiungilo con il **+**.
- **Collaboratore**: chi si occupa del lavoro. È obbligatorio.

**Intervento**

- **Tipo intervento**: uno dei tre di sopra. La finestra cambia a seconda della scelta.
- **Data intervento** (o **Data consegna** per il materiale).
- **Contratto di assistenza**: compare solo per gli interventi in sede, in laboratorio e da remoto, e solo se il cliente ha un contratto valido per quella data e quel tipo di intervento. Scegliendolo, le ore dell'intervento (dall'ora di inizio all'ora di fine) si scalano dal contratto. Un intervento **in laboratorio** è coperto ma **non scala ore**, perché non ha orari. Se il cliente ha dei contratti ma nessuno va bene, una riga ti spiega perché (per esempio «la data dell'intervento è fuori da questo periodo»).
- **Dispositivo**: uno dei dispositivi del cliente, con o senza contratto; indica su quale hai lavorato. Ogni voce mostra il nome e, in grigio, tipo e numero di serie. Si sceglie dopo il cliente. Con un contratto, i suoi dispositivi stanno in cima al menu, e se ne copre uno solo è già scelto. Il **+** accanto crea un nuovo dispositivo del cliente (basta nome e tipo) e lo sceglie. Non c'è negli interventi in laboratorio, che hanno il loro dispositivo dal catalogo.
- Per gli interventi in sede e da remoto compaiono **Ora inizio** e **Ora fine**, il **Problema** da risolvere (obbligatorio) e **Assistenza effettuata**.
- Per la consegna di materiale c'è invece **Materiali da consegnare/consegnati**: elenca cosa porti.
- **Note**: annotazioni libere (accordi col cliente, promemoria, materiale da riportare).

![Un intervento in sede chiuso come Pagato con carta: orari, problema, assistenza effettuata e prezzo](img/intervention-new-onsite.png)

**Stato e pagamento**

Un solo controllo, **Stato**, con le voci della tabella qui sopra. Sotto compaiono solo i campi che servono a quello stato:

| Stato | Cosa chiede |
|---|---|
| **Aperto** | Niente. |
| **Pagato** | **Pagato con**: **Contanti** o **Carta**, e il **Prezzo**. |
| **Da fatturare** | **Pagamento**: **Fattura** (si paga con la fattura), **Contanti** o **Carta**. Con contanti o carta anche il **Prezzo**: capita che il cliente paghi sul posto ma voglia la fattura. |
| **Fatturato** | Come Da fatturare, più **Numero fattura** e **Data fattura** (la data propone oggi). |
| **Non dovuto** | Niente. |
| **Completato (contratto)** | Niente: il lavoro è coperto dal contratto. |

!!! tip "Una fattura per più interventi"
    Se fai una sola fattura per più interventi dello stesso cliente, scrivi lo **stesso numero e la stessa data di fattura** su ognuno di loro: per l'app sono la stessa fattura. Gli interventi possono essere di giorni diversi. Lo stesso numero nello stesso anno non si può usare per un altro cliente, né con un'altra data di fattura: la finestra lo segnala al salvataggio.

!!! info "Contanti e Cassa"
    Un intervento **Pagato** con **Contanti** entra da solo in [Cassa](cassa.md), per il suo prezzo. **Carta**, **Da fatturare** e **Fatturato** non contano come contanti incassati.

Il **Prezzo**, quando c'è, deve essere maggiore di zero e in **euro interi**, senza centesimi. Passando da uno stato all'altro i valori già scritti restano nella finestra finché non salvi: al salvataggio si tiene solo ciò che lo stato prevede.

!!! note "Interventi con un contratto"
    Se scegli un **Contratto di assistenza** (campo qui sopra), gli stati diventano solo **Aperto** e **Completato (contratto)**: un intervento coperto dal contratto non ha pagamento né fattura. Se l'intervento era già segnato come pagato, da fatturare o fatturato, la finestra lo avvisa e propone **Collega e togli pagamento** o **Annulla**. Togliendo il contratto, un intervento completato col contratto torna **Aperto**.

!!! tip "Quando chiudere"
    Puoi salvare un intervento **Aperto** anche senza orari e senza la descrizione del lavoro fatto: li scrivi alla fine. Per chiuderlo, cioè sceglierne uno qualunque degli altri stati, serve la descrizione di cosa è stato fatto (**Assistenza effettuata**, o i materiali consegnati) e, per gli interventi in sede, in laboratorio e da remoto, anche gli orari: un intervento chiuso deve dire cosa è stato fatto e quando.

## La scheda dell'intervento

Cliccando un intervento si apre la sua scheda.

![La scheda di un intervento](img/intervention-detail.png)

In alto: **Stato**, **Tipo intervento**, **Data intervento**, **Ora inizio** e **Ora fine**. Sotto, **Anagrafica** (cliente, telefono, collaboratore e, se c'è, il dispositivo) e **Dettagli** (problema, assistenza effettuata, note, date). Il pagamento, il prezzo e la fattura («N. 12 del 03/12/2026») compaiono solo quando lo stato li prevede.

I pulsanti in alto: **ricarica**, **Modifica**, **Stampa**, **Email** ed **Elimina**.

- **Modifica** riapre la finestra con tutti i campi, per cambiare stato, orari o importo.
- **Stampa** crea il modulo dell'intervento in PDF, con le firme (vedi [Stampe ed email](stampe-email.md)).
- **Email** lo spedisce al cliente.

**Sul telefono** in cima ci sono il cliente, il giorno, lo stato e i pulsanti **Chiama**, **Email** e **Stampa**; **Aggiorna** ed **Elimina** sono nei tre puntini in alto. In basso restano sempre **Modifica** e **Chiudi intervento** (o **Cambia stato**, se è già chiuso): scegli lo stato e, se mancano orari, assistenza effettuata o collaboratore, li scrivi lì, senza aprire la modifica completa.

## Eliminare un intervento

**Elimina** nella scheda o il **cestino** nell'elenco, poi scrivi la parola **ELIMINA** nella finestra di conferma.
