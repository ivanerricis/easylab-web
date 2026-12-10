# Dashboard e calendario

La **Dashboard** è la prima pagina che vedi dopo l'accesso: ti dice a colpo d'occhio cosa c'è da fare.

![La dashboard](img/dashboard.png)

## Creare al volo

In alto a destra ci sono due pulsanti per iniziare subito:

- **Nuovo report** per registrare un dispositivo appena arrivato (vedi [Report](riparazioni.md));
- **Nuovo intervento** per programmare o registrare un lavoro (vedi [Interventi](interventi.md)).

Il pulsante con le due frecce **ricarica** i numeri e il calendario. Con la tastiera puoi usare ++r++ e ++i++.

## I numeri

Le schede in alto contano:

| Scheda | Cosa conta |
|---|---|
| **Report aperti** / **chiusi** | I dispositivi ancora in laboratorio e quelli già consegnati. |
| **Interventi aperti** | I lavori da fare o non ancora chiusi. |
| **Interventi da fatturare** | Gli interventi nello stato **Da fatturare**: la fattura non è ancora stata emessa. |
| **Report da fatturare** | I report nello stato **Da fatturare**, come sopra. |
| **Interventi completati** | Tutti gli interventi chiusi, qualunque sia lo stato (pagato, fatturato, contratto…). |
| **Incassi mese** | Il totale dei report chiusi del mese (vedi sotto). |

**Ogni scheda è cliccabile**: ti porta all'elenco già filtrato. Per esempio, cliccando «Report aperti» vedi solo i report aperti.

### Gli incassi del mese

La scheda **Incassi mese** nasconde la cifra (al suo posto ci sono dei puntini), così non si legge passando. Cliccala per aprire la finestra con l'importo del mese, l'**andamento degli ultimi 6 mesi** e, sotto la cifra, quanto resta **al netto dei tecnici esterni**. Le frecce ‹ e › cambiano il mese.

Cosa viene contato:

- solo i **report chiusi**: un report ancora aperto non entra nel totale;
- per ogni report, il **prezzo interno** più il **compenso del tecnico esterno**, se c'è. «Al netto tecnici esterni» toglie quest'ultimo;
- un report appartiene al mese in cui è stato **creato** (secondo il fuso orario del laboratorio), non a quello in cui è stato chiuso o pagato. Il metodo di pagamento non conta;
- gli **interventi non sono compresi**, nemmeno quelli segnati come pagati.

!!! note "Incassi del mese e Cassa non sono la stessa cosa"
    Gli incassi del mese sommano i prezzi dei report chiusi, con qualunque metodo di pagamento. I **contanti** che ci sono davvero nel cassetto li trovi in [Cassa](cassa.md).

Se il mese precedente ha un totale, la finestra mostra anche la **variazione in percentuale**. Per il mese in corso il confronto è con lo **stesso numero di giorni** del mese prima (per esempio i primi 10 giorni).

![La finestra degli incassi](img/dashboard-incassi.png)

## Il calendario degli interventi

Sotto i numeri c'è il calendario con tutti gli interventi. I colori sono quelli dell'[elenco degli interventi](interventi.md), e sotto il calendario c'è la stessa legenda: **rosso** = aperto, **blu** = pagato, **giallo** = da fatturare, **verde** = fatturato, **grigio** = non dovuto, **viola** = completato col contratto (i colori di serie, cambiabili dall'amministratore in [Impostazioni → Colori di stato](impostazioni.md#colori-di-stato)).

- **Oggi**, **‹** e **›** cambiano il periodo visualizzato.
- **Mese**, **Settimana**, **Giorno** e **Agenda** cambiano la vista. L'app ricorda l'ultima che hai scelto, su ogni dispositivo.

![La vista settimanale del calendario](img/calendar-week.png)

Nel calendario compaiono **tutti** gli interventi, di tutti i collaboratori. Per vedere solo i tuoi usa **I miei interventi** nell'[elenco degli interventi](interventi.md).

Cosa puoi fare:

- Se in un giorno della vista **Mese** gli interventi sono troppi, in fondo compare **+N altri**, con il conto per colore: cliccalo per aprire l'elenco completo di quel giorno (++esc++ lo chiude).
- **Passare il mouse** su un intervento mostra un riquadro con cliente, collaboratore, tipo, orario e descrizione.
- **Cliccare** un intervento apre la sua [scheda](interventi.md#la-scheda-dellintervento).
- **Fare doppio clic** su un giorno libero apre «Nuovo intervento» con quella **data già compilata**. Su telefono e tablet basta **tenere premuto** sul giorno.

![Il riquadro di un intervento nel calendario](img/calendar-event.png)

## Primi passi (solo amministratore)

Finché il laboratorio non è del tutto configurato, l'amministratore vede in cima alla dashboard la scheda **Primi passi**, con tre cose da fare: **Dati del laboratorio**, **Invio email** e **Backup automatico**. Ogni voce porta alla sezione giusta delle [Impostazioni](impostazioni.md); quando hai finito, o non ti serve, premi **Chiudi guida**.

## Sul telefono

Le schede dei numeri si dispongono su tre colonne e il resto della pagina scorre verso il basso.

![La dashboard sul telefono](img/mobile-dashboard.png)
