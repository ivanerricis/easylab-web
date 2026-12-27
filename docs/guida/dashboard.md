# Dashboard e calendario

La **Dashboard** è la prima pagina che vedi dopo l'accesso: ti dice a colpo d'occhio cosa c'è da fare.

![La dashboard](img/dashboard.png)

## Creare al volo

In alto a destra ci sono due pulsanti per iniziare subito:

- **Laboratorio** per registrare un dispositivo appena arrivato (vedi [Interventi in laboratorio](riparazioni.md));
- **Intervento** per programmare o registrare un lavoro (vedi [Interventi](interventi.md)).

Il pulsante con le due frecce **ricarica** i numeri e il calendario. Con la tastiera puoi usare ++r++ (laboratorio) e ++i++.

## I numeri

Le schede in alto contano:

| Scheda | Cosa conta |
|---|---|
| **Laboratorio aperti** / **chiusi** | I dispositivi ancora in laboratorio e quelli già chiusi. |
| **Interventi aperti** | I lavori da fare o non ancora chiusi. |
| **Da fatturare** | Tutti gli interventi nello stato **Da fatturare**, quelli in laboratorio compresi: la fattura non è ancora stata emessa. |
| **Interventi completati** | Tutti gli interventi chiusi, qualunque sia lo stato (pagato, fatturato, contratto…). |
| **Incassi mese** | Il totale degli interventi chiusi del mese (vedi sotto). |

**Ogni scheda è cliccabile**: ti porta all'elenco già filtrato. Per esempio, cliccando «Laboratorio aperti» vedi gli interventi di tipo Laboratorio ancora aperti.

### Gli incassi del mese

La scheda **Incassi mese** nasconde la cifra (al suo posto ci sono dei puntini), così non si legge passando. Cliccala per aprire la finestra con l'importo del mese, l'**andamento degli ultimi 6 mesi** e, sotto la cifra, quanto resta **al netto dei tecnici esterni**. Le frecce ‹ e › cambiano il mese.

Cosa viene contato:

- **tutti gli interventi** (di ogni tipo) **chiusi** con un incasso: pagati, da fatturare o fatturati; quelli aperti, non dovuti o coperti da contratto non entrano nel totale;
- per ogni intervento, il **prezzo** più il **compenso del tecnico esterno** (solo in laboratorio), se c'è. «Al netto tecnici esterni» toglie quest'ultimo;
- un intervento appartiene al mese della sua **data intervento** (secondo il fuso orario del laboratorio), non a quello in cui è stato chiuso o pagato. Il metodo di pagamento non conta.

!!! note "Incassi del mese e Cassa non sono la stessa cosa"
    Gli incassi del mese sommano i prezzi degli interventi chiusi, con qualunque metodo di pagamento. I **contanti** che ci sono davvero nel cassetto li trovi in [Cassa](cassa.md).

Se il mese precedente ha un totale, la finestra mostra anche la **variazione in percentuale**. Per il mese in corso il confronto è con lo **stesso numero di giorni** del mese prima (per esempio i primi 10 giorni).

![La finestra degli incassi](img/dashboard-incassi.png)

## Il calendario degli interventi

Sotto i numeri c'è il calendario con tutti gli interventi. I colori sono quelli dell'[elenco degli interventi](interventi.md), e sotto il calendario c'è la stessa legenda: **rosso** = aperto, **blu** = pagato, **giallo** = da fatturare, **verde** = fatturato, **grigio** = non dovuto, **viola** = completato col contratto (i colori di serie, cambiabili dall'amministratore in [Impostazioni → Colori di stato](impostazioni.md#colori-di-stato)).

- **Oggi**, **‹** e **›** cambiano il periodo visualizzato.
- **Mese**, **Settimana**, **Giorno** e **Agenda** cambiano la vista. L'app ricorda l'ultima che hai scelto, su ogni dispositivo.

![La vista settimanale del calendario](img/calendar-week.png)

Di serie nel calendario compaiono **tutti** gli interventi, di tutti i collaboratori. Se sono troppi puoi sceglierne alcuni, sotto il calendario:

- **La legenda è un interruttore**: clicca una voce (per esempio «Pagato») e gli interventi di quel colore spariscono; la voce diventa sbiadita e barrata. Cliccala di nuovo per rivederli.
- **Tipo** mostra solo gli interventi in laboratorio, in sede, da remoto o le consegne di materiale.
- **Solo i miei** tiene gli interventi del collaboratore collegato al tuo account (è spento se l'account non ha un collaboratore).
- **Mostra tutti** compare quando c'è un filtro attivo e li toglie tutti insieme.

Sugli schermi stretti gli stessi filtri stanno dietro il pulsante **Filtri**, e **Azzera** li toglie tutti insieme.

L'app ricorda la scelta, su ogni dispositivo. Il filtro riguarda solo il calendario: i numeri della dashboard e l'[elenco degli interventi](interventi.md) restano completi (lì c'è **I miei interventi**).

Cosa puoi fare:

- Se in un giorno della vista **Mese** gli interventi sono troppi, in fondo compare **+N altri**, con il conto per colore: cliccalo per aprire l'elenco completo di quel giorno (++esc++ lo chiude).
- **Passare il mouse** su un intervento mostra un riquadro con cliente, collaboratore, tipo, orario e descrizione.
- **Cliccare** un intervento apre la sua [scheda](interventi.md#la-scheda-dellintervento).
- **Fare doppio clic** su un giorno libero apre «Nuovo intervento» con quella **data già compilata**. Sul tablet basta **tenere premuto** sul giorno.

![Il riquadro di un intervento nel calendario](img/calendar-event.png)

## Primi passi (solo amministratore)

Finché il laboratorio non è del tutto configurato, l'amministratore vede in cima alla dashboard la scheda **Primi passi**, con tre cose da fare: **Dati del laboratorio**, **Invio email** e **Backup automatico**. Ogni voce porta alla sezione giusta delle [Impostazioni](impostazioni.md); quando hai finito, o non ti serve, premi **Chiudi guida**.

## Sul telefono

La pagina si chiama **Oggi** e mostra la giornata:

- la **settimana**, con un puntino sui giorni che hanno interventi (rosso se ce n'è ancora uno aperto). Tocca un giorno per vedere i suoi interventi; le frecce cambiano settimana, **Mostra il mese** apre il mese intero e **Oggi**, accanto al mese, riporta alla data di oggi;
- **Filtri**, gli stessi del [calendario](#il-calendario-degli-interventi): stati, tipo e **Solo i miei**. Valgono anche quelli scelti al computer: il numero sul pulsante dice quanti sono attivi, e un giorno svuotato dai filtri lo scrive («3 interventi nascosti dai filtri»). «Da seguire» conta sempre tutto;
- gli **interventi del giorno**, in ordine di orario;
- **Da seguire**: interventi aperti, in laboratorio, da fatturare e **Incassi del mese**, con l'importo nascosto finché non lo tocchi.

![La dashboard sul telefono](img/mobile-dashboard.png)
