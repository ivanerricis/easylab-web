# Domande frequenti

## Accesso

**Scrivo la password giusta ma non entro.**
Controlla le **maiuscole** del nome utente (`Maria` e `maria` sono diversi) e che la password non abbia spazi in più. Dopo molti tentativi sbagliati l'app ti fa aspettare un po': riprova più tardi. Se hai dimenticato la password, chiedi a un amministratore di **rigenerarla** da Impostazioni → Utenti.

**Ho perso il telefono con il codice a 6 cifre.**
Al posto del codice scrivi uno degli otto **codici di recupero** («Usa un codice di recupero» nella pagina del codice). Ognuno vale una volta sola. Se hai perso anche quelli, un amministratore può **disattivare la verifica in due passaggi** del tuo account da Impostazioni → Utenti. Se l'account perso è quello dell'unico amministratore, serve intervenire sul server: vedi [Sicurezza account e accesso](../OPERATIONS.md).

**L'app mi ha scollegato.**
La sessione dura 7 giorni senza usare l'app. Rientra normalmente.

## Interventi e laboratorio

**Non riesco a chiudere un intervento in laboratorio.**
Per chiuderlo serve il **Collaboratore** (da aperto si può lasciare vuoto): aprilo con **Modifica**, scegli chi l'ha seguito e riprova.

**Non riesco a segnare «Contanti» o «Carta».**
Il **prezzo** deve essere maggiore di zero. Scrivi il **Prezzo interno** e riprova. In un intervento in laboratorio con un **tecnico esterno** e il suo **Prezzo lavoro tecnico** il prezzo interno può essere 0, ma va scritto.

**Non riesco a chiudere un intervento (Pagato, Da fatturare, Fatturato…).**
Servono la descrizione di cosa è stato fatto (**Assistenza effettuata** o i materiali consegnati) e, per gli interventi in sede, in laboratorio o da remoto, **Ora inizio** e **Ora fine**. Un intervento **Aperto** si salva anche senza.

**Ho sbagliato cliente in un intervento.**
Il cliente di un intervento già creato non si può cambiare. Elimina l'intervento e creane uno nuovo con il cliente giusto.

**Ho eliminato qualcosa per sbaglio.**
L'eliminazione non si annulla. Se serve davvero recuperare dei dati, l'amministratore può ripristinare un backup, ma il ripristino **sostituisce tutti i dati attuali** con quelli del backup: parlane prima con chi gestisce il server.

**Non posso eliminare un cliente, un collaboratore, un dispositivo o un difetto.**
È ancora collegato a degli interventi. Elimina o sistema prima quelli, oppure lascia l'elemento dov'è.

## Cassa

**Un intervento pagato in contanti non compare in Cassa.**
Gli interventi (anche in laboratorio) entrano quando sono **Pagati** in **Contanti**: **Da fatturare** e **Fatturato** no. Gli interventi chiusi in contanti **prima** dell'arrivo della Cassa non sono stati inseriti: la cassa è partita da un'aggiunta con i contanti di quel giorno. Vedi [Cassa](cassa.md).

**Non riesco a salvare un prelievo.**
Controlla che la **Motivazione** sia scritta, che l'importo sia maggiore di zero e che in cassa ci siano abbastanza contanti: il prelievo non può portare il saldo sotto zero. Se hai scritto `#` e un numero nella motivazione, quell'intervento deve esistere.

**Devo correggere un incasso della Cassa.**
Le righe degli interventi si correggono dall'intervento (prezzo, pagamento, stato): la cassa le segue da sola. Solo le aggiunte e i prelievi si modificano dalla Cassa.

## Email e stampe

**L'email dell'intervento non parte.**
Controlla tre cose: il **cliente ha un indirizzo email** nella scheda; l'**invio email è configurato** in Impostazioni → Email (e «Testa connessione» funziona); non hai superato il limite di **30 email all'ora**.

**Il PDF non si apre.**
Il PDF si apre in una nuova finestra: controlla che il browser non l'abbia bloccata e consentila per questo sito.

**Il PDF ha il logo o i dati sbagliati.**
Li decide l'amministratore in Impostazioni → Azienda. I PDF già stampati non cambiano, quelli nuovi usano i dati aggiornati.

## Elenchi e schermo

**Non trovo più i report.**
I report sono diventati interventi di tipo **Laboratorio**, con un numero nuovo: in **Interventi** scegli **Tipo = Laboratorio** (vedi [Interventi in laboratorio](riparazioni.md)).

**Non vedo un intervento in laboratorio che mi aspetto.**
Con il filtro Laboratorio l'elenco mostra di default solo gli **aperti**. Cambia il filtro di stato in «Tutti» o «Chiusi». Controlla anche che non ci siano date nei campi **Dal** / **Al** o testo nella ricerca.

**Ho tolto una colonna e la rivoglio.**
Premi **Colonne** sopra la tabella e **Mostra tutte**.

**I dati non sono aggiornati.**
Premi il pulsante con le due frecce (**ricarica**) a sinistra della ricerca. Se più persone lavorano insieme, le modifiche degli altri compaiono dopo il ricaricamento.

**Scrivo una lettera e succede qualcosa di strano.**
Sono le [scorciatoie a un tasto](muoversi.md#le-scorciatoie-da-tastiera). Non scattano mentre scrivi in un campo, ma puoi spegnerle in Impostazioni → Tema.

**Vorrei l'app più scura o con un altro colore.**
Impostazioni → Tema. La scelta resta sul tuo account e ti segue su ogni dispositivo.

**Non trovo «I miei interventi».**
Compare solo se l'amministratore ha collegato il tuo account a un collaboratore (Impostazioni → Utenti), ed è nell'elenco degli **Interventi**, non nel calendario della dashboard.

## Non trovi la risposta?

Chiedi a un amministratore. Se amministri tu l'app, la [documentazione tecnica](../tecnica.md) spiega server, backup e aggiornamenti.
