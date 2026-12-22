# Interventi in laboratorio

Un **intervento in laboratorio** è la scheda di un dispositivo lasciato in laboratorio per una riparazione: chi l'ha portato, che dispositivo è, che difetto ha, se c'era l'alimentatore, se serve fare il backup dei dati. Resta **aperto** finché il lavoro non è finito e il dispositivo non è stato riconsegnato; poi si **chiude**.

!!! info "Una volta si chiamavano «report»"
    Fino alla versione 1.12 questi lavori erano i **report**, con una pagina a parte. Dal 2026-12-10 sono interventi di tipo **Laboratorio**: non c'è una voce di menu dedicata, si lavora dalla pagina [Interventi](interventi.md). I vecchi report hanno ricevuto un **numero nuovo** (quello della sequenza degli interventi, in ordine di creazione).

## Dove trovarli

Apri **Interventi** e, nei filtri, scegli **Tipo = Laboratorio**. L'elenco mostra di default i lavori **aperti**; il filtro **Stato** mostra anche «Chiusi» (ogni stato tranne Aperto), «Tutti» o un solo stato, per esempio «Da fatturare» (vedi [Elenchi e filtri](elenchi.md)). Con il filtro Laboratorio l'elenco ha le colonne del banco: **dispositivo**, **difetto**, **password**, **backup**, **alimentatore** e **totale**. La [dashboard](dashboard.md) ha tre schede (**Laboratorio aperti**, **da fatturare** e **chiusi**) che portano all'elenco già filtrato.

## Accettare un dispositivo

Premi **Crea intervento** nell'elenco e scegli **Tipo intervento = Intervento in laboratorio**. Dalla dashboard c'è anche **Laboratorio** (o ++r++).

I campi con l'asterisco rosso **\*** sono obbligatori.

**Anagrafica**

- **Cliente**: comincia a scrivere il nome o il telefono e scegli dall'elenco. Se il cliente non esiste, premi il **+** accanto al campo: si apre la finestra per crearlo, e al ritorno è già selezionato.
- **Collaboratore**: chi segue il lavoro. Finché l'intervento è **aperto** si può lasciare vuoto (per esempio quando accetti un dispositivo al banco e non è ancora assegnato); per **chiuderlo** è obbligatorio.

**Accettazione**

- **Dispositivo**: scegli il tipo dall'elenco. Se non c'è (per esempio «Console»), il **+** lo aggiunge.
- **Difetto**: scegli il difetto dall'elenco, o aggiungilo con il **+**. Se scegli **Altro** compare la casella **Problema riscontrato**, che diventa obbligatoria: descrivi a parole cosa non va.
- **Password sblocco**: la password del dispositivo, se il cliente te l'ha data. Nell'elenco è visibile: usala con attenzione.
- **Alimentatore presente** e **Backup dati**: rispondi **Sì** o **No**.
- **Note**: qualunque cosa utile (accordi presi, graffi già presenti…).

Gli interventi in laboratorio **non hanno orari**: i campi Ora inizio e Ora fine non ci sono. Il **Contratto di assistenza** si può scegliere come per gli altri interventi.

Premi **Salva** (oppure ++ctrl+enter++). L'intervento compare in cima all'elenco, aperto.

!!! note "Il telefono"
    Sul telefono la finestra è **a passi**: prima l'anagrafica e l'intervento, poi l'accettazione, poi lo stato.

## La scheda del lavoro

Cliccando un intervento in laboratorio si apre la sua scheda, con in alto lo **stato** (Aperto, Pagato, Da fatturare, Fatturato o Non dovuto, con il suo colore), il **prezzo interno**, il **prezzo dei tecnici** esterni, il **totale** e il **pagamento**. Sotto, le sezioni:

- **Anagrafica**: cliente, telefono, collaboratore, dispositivo e difetto del catalogo;
- **Stato e gestione**: alimentatore, backup dati, **Avvisato**, **Ritirato**, la **fattura** se è stata emessa (numero e data) e le date di creazione e di ultimo aggiornamento;
- **Dettagli**: il problema riscontrato, la descrizione di cosa hai fatto, la password e le note;
- **Tecnico esterno**: l'eventuale tecnico e quanto costa.

I pulsanti in alto: **ricarica**, **Modifica**, **Stampa** ed **Email** (vedi [Stampe ed email](stampe-email.md)) ed **Elimina**.

## Avvisato, ritirato e tecnico esterno

Premi **Modifica** (dalla scheda) o la **matita** nell'elenco. Man mano che il lavoro va avanti lo aggiorni:

- scrivi nella **Descrizione** cosa hai fatto;
- nel riquadro **Avanzamento** spunta **Avvisato** quando hai contattato il cliente (per telefono o in qualunque altro modo), e **Ritirato** quando il cliente ha ritirato il dispositivo. Sono due spunte a sé: **non cambiano lo stato** del lavoro;
- se il lavoro è stato affidato a un [tecnico esterno](collaboratori-tecnici.md), scegli il **Tecnico** e scrivi il **Prezzo lavoro tecnico** (il prezzo si può scrivere solo se c'è un tecnico). Il compenso si somma al prezzo nel **totale** ed entra in [Cassa](cassa.md) quando incassi in contanti.

## Chiudere il lavoro

Quando il lavoro è finito scegli lo **Stato**, come per gli altri [interventi](interventi.md): **Aperto** (di partenza), **Pagato**, **Da fatturare**, **Fatturato** o **Non dovuto**. Con **Pagato** compare **Pagato con** (**Contanti** o **Carta**); con **Da fatturare** e **Fatturato** compare **Pagamento** (**Con la fattura**, **Contanti** o **Carta**). Il **Prezzo interno** si può scrivere in ogni stato e resta (conta negli incassi del mese); con **Non dovuto** non c'è e vale 0, ed è obbligatorio solo con contanti o carta. Con **Fatturato** scrivi **Numero fattura** e **Data fattura** (di partenza oggi).

Un lavoro è **chiuso** quando il suo stato non è più **Aperto**.

!!! info "Una fattura per più lavori"
    Lo stesso numero di fattura nello stesso anno è la stessa fattura. Puoi quindi mettere la stessa fattura su più interventi, ma solo dello **stesso cliente** e con la **stessa data fattura**; altrimenti l'app ti dice dove quel numero è già usato.

!!! info "Contanti e Cassa"
    Un intervento in laboratorio **Pagato** in **Contanti** entra da solo in [Cassa](cassa.md), per il prezzo interno più l'eventuale compenso del tecnico esterno: **Da fatturare** e **Fatturato** no. Se lo riapri o cambi stato o pagamento, la riga di cassa sparisce.

!!! warning "Regole da conoscere"
    - Per scegliere uno stato diverso da **Aperto** serve indicare il **Collaboratore** che ha seguito il lavoro.
    - Se segni il pagamento in **Contanti** o con **Carta**, il **prezzo** deve essere maggiore di zero. Fa eccezione il lavoro affidato a un **tecnico esterno** con il suo **Prezzo lavoro tecnico** maggiore di zero: lì il prezzo interno può essere 0, perché si incassa solo il lavoro tecnico (in [Cassa](cassa.md) entra quello).
    - Per chiudere non serve la descrizione di cosa hai fatto, e non ci sono orari da scrivere.
    - Il **cliente** di un intervento esistente non si cambia (il campo è bloccato). Se hai sbagliato cliente, elimina l'intervento e creane uno nuovo.

## Stampare la ricevuta

Dalla scheda o dalla **stampante** nell'elenco si apre la **ricevuta di accettazione**, da far firmare al cliente quando lascia il dispositivo (vedi [Stampe ed email](stampe-email.md)). L'**Email** della scheda la spedisce al cliente come allegato.

## Eliminare un intervento

Premi **Elimina** nella scheda o il **cestino** nell'elenco. Nella finestra di conferma devi scrivere la parola **ELIMINA** e premere **Elimina**: l'eliminazione non si può annullare.
