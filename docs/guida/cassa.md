# Cassa

**Cassa** tiene il conto dei **contanti** che ci sono in laboratorio. Quello che incassi in contanti da un intervento (anche in laboratorio) ci entra **da solo**; i soldi che metti nel cassetto o che ne tolgli (una spesa, un versamento in banca) li registri tu, con il motivo. La trovi nel menu a sinistra, sopra **Da acquistare**, ed è visibile a tutti gli utenti.

![La pagina Cassa](img/cash-list.png)

## I quattro riquadri

In alto ci sono quattro riquadri:

| Riquadro | Cosa dice |
|---|---|
| **Saldo oggi** | I contanti che ci sono **adesso**. Non dipende dal periodo scelto. |
| **Incassi interventi del periodo** | Quanto è entrato nel periodo da interventi pagati in contanti. |
| **Aggiunte del periodo** | Quanto hai messo in cassa a mano nel periodo. |
| **Prelievi del periodo** | Quanto hai tolto a mano nel periodo. |

Su telefono i riquadri hanno nomi corti («Incassi», «Aggiunte», «Prelievi»).

Se un valore non si riesce a leggere, il riquadro mostra «—».

## L'elenco dei movimenti

All'apertura vedi **il mese in corso**. Sopra la tabella trovi:

- **Cerca movimento…**: trova nel motivo, nel nome del cliente e nel numero dell'intervento o del movimento;
- le date **Dal** e **Al** per cambiare periodo (**Pulisci date** torna al mese in corso);
- le frecce **‹** e **›** per passare al mese precedente o successivo, con il nome del mese in mezzo quando il periodo è un mese intero;
- il filtro del tipo: **Tutti i movimenti**, **Solo interventi**, **Solo aggiunte**, **Solo prelievi**.

Sul telefono i quattro riquadri diventano uno solo (il saldo in grande, gli altri totali sotto), **Stampa resoconto**, **Prelievo** e **Aggiunta** sono tre icone accanto al titolo, e date e tipo stanno nel pannello **Filtri**; le frecce del mese restano a vista. I movimenti sono divisi per giorno; con i **tre puntini** apri l'intervento collegato, modifichi o elimini il movimento.

Le colonne sono **Data**, **Tipo**, **Descrizione / motivazione**, **Registrato da**, **Entrata**, **Uscita**, **Saldo** e **Azioni**. Un clic sull'intestazione **Data** inverte l'ordine (di serie prima i più recenti). Per ordine, colonne, righe per pagina e il resto vedi [Elenchi e filtri](elenchi.md).

Il **Tipo** è un'etichetta colorata: **Intervento** viola, **Aggiunta** verde, **Prelievo** rosso. Le entrate sono in verde, le uscite in rosso.

In **Registrato da** le righe degli interventi dicono **Automatico** e, tra parentesi, chi ha salvato l'intervento come pagato (per esempio «Automatico (Ivan)»): nessuno le scrive a mano, nascono da sole. Aggiunte e prelievi mostrano chi li ha registrati.

La colonna **Saldo** è il totale della cassa **dopo quel movimento**. Non cambia se filtri o cambi pagina: una riga mostra sempre lo stesso saldo.

## Gli incassi che arrivano da soli

Non devi registrare niente a mano per i contanti che arrivano da un lavoro:

- un **intervento** entra quando è nello stato **Pagato** con **Contanti**, per il suo **prezzo**;
- un **intervento in laboratorio** si comporta allo stesso modo, ma l'importo è il **prezzo interno** più l'eventuale compenso del **tecnico esterno**.

!!! note "Cosa non entra in cassa"
    I pagamenti con **Carta** (vanno direttamente in banca), gli interventi ancora aperti e quelli **Da fatturare** o **Fatturato**, anche se segnati «Contanti»: lì il pagamento non è ancora avvenuto.

La riga nasce con la data e l'ora del momento in cui il lavoro diventa incassato, e con il nome di chi l'ha chiuso. Poi segue l'intervento:

- se cambi il **prezzo**, cambia l'importo (la data resta);
- se **riapri** l'intervento, cambi il pagamento (carta, non pagato) o torni a un altro stato, la riga **sparisce**;
- se **elimini** l'intervento, sparisce con lui.

Queste righe **non hanno azioni**: si correggono dall'intervento. Nella colonna descrizione trovi il numero, cliccabile, e il nome del cliente.

!!! info "I vecchi incassi non ci sono"
    La cassa parte dal giorno in cui è stata attivata. Gli interventi chiusi in contanti **prima** non sono stati inseriti: si parte registrando un'**aggiunta** pari ai contanti presenti.

## Aggiungere o prelevare

I due pulsanti in alto a destra registrano un movimento a mano:

- **Aggiunta**: soldi **messi** in cassa (per esempio il fondo cassa iniziale);
- **Prelievo**: soldi **tolti** dalla cassa (una spesa, un versamento in banca).

![La finestra Nuovo prelievo](img/cash-new.png)

La finestra si apre su **Nuova aggiunta** o **Nuovo prelievo**, e puoi cambiare scelta in cima con i due riquadri **Aggiunta** e **Prelievo**.

| Campo | Note |
|---|---|
| **Importo (€)** \* | Maggiore di zero, con i centesimi se servono (per esempio `12,50`). |
| **Data** \* e **Ora** \* | Partono da adesso. Puoi metterne altre, per registrare un movimento di prima. |
| **Motivazione** \* | **Obbligatoria**: spiega perché e compare nel resoconto stampato. Fino a 1000 caratteri. |

Scrivendo nella motivazione `#` e il numero di un intervento (per esempio `acquisto ricambio per #1471`) lo **colleghi**: in tabella diventa un collegamento che apre l'intervento, e sotto il campo vedi l'**Anteprima**. Puoi citarne più di uno. Se il numero non è un intervento, la finestra lo dice e **Salva** resta spento.

In fondo alla finestra una riga ti dice come sarà la cassa: «Dopo il salvataggio il saldo sarà …». **La cassa non può andare sotto zero**: un prelievo più grande dei contanti presenti non si salva, e la finestra scrive quanti contanti ci sono.

## Correggere ed eliminare

Aggiunte e prelievi si correggono e si eliminano dal menu **⋯** della riga o con il **tasto destro** sulla riga, come negli altri elenchi.

- **Modifica** riapre la stessa finestra, con importo, data, tipo e motivazione.
- **Elimina** chiede conferma e **ricalcola il saldo**.

Valgono le stesse regole del salvataggio: una modifica o un'eliminazione che lascerebbe la cassa sotto zero viene rifiutata (per esempio non puoi eliminare un'aggiunta se i contanti sono già stati prelevati). Ogni movimento a mano resta nel [log](impostazioni.md#log) dell'amministratore, con chi l'ha fatto.

## Stampare il resoconto

**Stampa resoconto** apre una finestra dove scegli il periodo (di serie è quello che stai guardando) e crea un PDF con:

- il **saldo iniziale** e il **saldo finale** del periodo;
- le **entrate** (interventi, aggiunte) e le **uscite**;
- l'elenco di tutti i movimenti, con i totali.

Il PDF si apre in una nuova finestra, pronto da stampare o salvare (vedi [Stampe ed email](stampe-email.md)).
