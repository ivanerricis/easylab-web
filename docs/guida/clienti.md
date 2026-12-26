# Clienti

La pagina **Clienti** è l'anagrafica: ogni persona o azienda che ti porta un dispositivo o per cui fai un intervento. Da qui ritrovi tutta la loro storia.

![L'elenco dei clienti](img/customers-list.png)

Un cliente è un **privato** oppure un'**azienda**. L'azienda ha il suo nome e, se vuoi, **un referente**, la persona da chiamare: nome e cognome sono i suoi. Il telefono è sempre obbligatorio. In tutta l'app (elenchi di interventi, contratti e acquisti, scelta del cliente, PDF ed email) un'azienda si legge con il referente tra parentesi, per esempio «Studio Rossi & Figli (Luca Rossi)».

L'elenco ha le colonne **ID**, **Tipo**, **Azienda**, **Nome**, **Cognome**, **Telefono 1**, **Telefono 2**, **Email**, **Località** e la data di creazione. Il filtro del tipo (**Tutti i tipi**, **Privati**, **Aziende**) ti fa vedere solo i privati o solo le aziende. Per cercare, filtrare e ordinare vedi [Elenchi e filtri](elenchi.md). La ricerca trova anche il nome dell'azienda, e gli **accenti non contano**: «Nicolo» trova anche «Nicolò». Ordinando per nome, le aziende stanno in ordine alfabetico per nome dell'azienda insieme ai privati.

## Aggiungere un cliente

Il modo più comodo è dentro un [intervento](interventi.md) (anche [in laboratorio](riparazioni.md)): premi il **+** accanto al campo **Cliente**. Si apre la finestra qui sotto e, quando salvi, il nuovo cliente è già selezionato. Dalla pagina Clienti usi **Crea cliente** (o ++n++). Per prima cosa scegli il **Tipo**: con **Azienda** compare il campo del nome dell'azienda e gli altri diventano quelli del referente.

![La finestra Nuovo cliente](img/customer-new.png)

| Campo | Note |
|---|---|
| **Tipo** | **Privato** o **Azienda**. Si può cambiare anche dopo, dalla modifica: interventi e contratti restano collegati. |
| **Nome azienda** \* | Solo per le aziende: la ragione sociale. Tornando a «Privato» viene tolta. |
| **Nome** \* | Obbligatorio per un privato. Per un'azienda è il **Nome referente** ed è facoltativo: senza referente l'azienda si legge con il solo nome, per esempio «Bar Sole Snc». |
| **Cognome** | Facoltativo. Per un'azienda è il **Cognome referente**. |
| **Telefono 1** \* | Obbligatorio; per un'azienda è il **Telefono referente**. Vale la regola dei numeri di telefono qui sotto. |
| **Telefono 2** | Un secondo numero, se c'è: puoi lasciarlo vuoto, ma se lo scrivi deve essere valido. |
| **Email** | Serve per [inviargli gli interventi per email](stampe-email.md#inviare-un-intervento-per-email). |
| **Località** | La città. |

### Come si scrive un numero di telefono

In tutta l'applicazione un numero di telefono contiene solo cifre, spazi, un **+** iniziale e i separatori **-** e **.** (niente lettere, **/** o parentesi), da **6 a 15 cifre**. Per esempio sono validi «333 1234567», «+39 081-123.4567» e «0212345678»; non lo sono «333/1234567», «(081) 1234567» o «00000». Se il numero non è valido, il messaggio compare sotto il campo e il cliente non si salva finché non lo correggi.

!!! note "Clienti con il telefono «00000»"
    Molti clienti inseriti prima di questa regola hanno un segnaposto come «00000» o «0000». Restano nell'elenco e si leggono come prima, ma **alla prossima modifica** di quel cliente il Telefono 1 va corretto con il numero vero: finché è un segnaposto, **Salva** mostra l'errore sotto il campo.

## La scheda del cliente

Cliccando il nome di un cliente (in qualunque elenco) si apre la sua scheda.

![La scheda di un cliente](img/customer-detail.png)

In alto trovi il **Tipo** (**Azienda** o **Privato**), per le aziende il **Referente**, poi telefono, email, località e **Cliente dal** (la data di creazione). Sotto, quattro schede da scegliere, ognuna con accanto il numero di voci che contiene (per interventi e contratti, solo con il filtro su «tutti»):

- **Interventi**: tutti i suoi lavori, compresi i dispositivi lasciati in laboratorio (tipo **Laboratorio**), con il filtro per stato;
- **Contratti**: i suoi contratti di assistenza e di noleggio, con un filtro per stato;
- **Dispositivi**: i dispositivi del cliente, con **Nome**, **Tipo**, **Marca e modello**, **Numero di serie** e **Note**. Sono quelli che poi scegli come «coperti» in un [contratto](contratti.md). Accanto alle schede scegli il **tipo** da mostrare, sopra l'elenco cerchi per nome, marca e modello o numero di serie. Se il cliente non ne ha, sotto il messaggio c'è **Aggiungi dispositivo** (e, nella scheda Contratti vuota, **Aggiungi contratto**). Le categorie sono **PC Desktop**, **Notebook**, **Server**, **NAS**, **Stampante**, **Fotocopiatrice**, **Firewall** e **Registratore di cassa**. Per vedere i dispositivi di **tutti** i clienti insieme c'è la pagina [Dispositivi](#dispositivi-di-tutti-i-clienti);
- **File**: documenti, foto e cartelle del cliente (vedi [I file del cliente](#i-file-del-cliente)).

**Sul telefono** in cima trovi **Chiama**, **Email** (se c'è l'indirizzo) e **Intervento**; tutto il resto (modificare, nuovo contratto o dispositivo, stampare, eliminare) è nei tre puntini in alto.

I pulsanti in alto:

- **Nuovo** apre un menu per creare un **intervento**, un **contratto** o un **dispositivo** con **quel cliente già selezionato**. Nuovo dispositivo chiede **Nome** e **Tipo** (obbligatori), più **Numero di serie** (si scrive da solo in maiuscolo), **Marca e modello** e **Note**;
- **Modifica** cambia i suoi dati;
- **Stampa** crea il **resoconto** del cliente (vedi sotto). Nelle schede **Dispositivi** e **File** resta al suo posto ma spento, perché non hanno un resoconto;
- **Elimina** cancella il cliente. Non si può se ha ancora interventi, contratti, dispositivi, file o voci in «Da acquistare»: la finestra di conferma dice quanti ne ha, e l'app rifiuta l'eliminazione finché non sono stati eliminati.

## I file del cliente

Nella scheda **File** tieni i documenti del cliente: preventivi, foto del sopralluogo, schemi di rete, verbali. Sopra l'elenco, il percorso della cartella in cui sei: clicca **File del cliente** o una cartella del percorso per tornare indietro.

- **Nuova cartella** crea una cartella dove ti trovi. Le cartelle possono stare una dentro l'altra.
- **Carica** apre un menu: **Carica file** per sceglierne uno o più, **Carica una cartella intera** per caricare una cartella del PC con tutte le sue sottocartelle. Puoi anche **trascinare** file e cartelle sulla pagina: finiscono nella cartella aperta, oppure dentro una cartella dell'elenco o del percorso in alto se li rilasci sopra di lei (si colora). Durante il caricamento una barra mostra l'avanzamento, con **Annulla** per fermarlo.
- **Nuovo file** crea un file vuoto: **Testo** (.txt) e **Markdown** (.md) si scrivono direttamente nell'app, **Word** (.docx) ed **Excel** (.xlsx) si scaricano e si completano sul PC.

Ogni file può arrivare a **99 MB**: uno più grande viene scartato subito, con il suo nome. Se nella cartella c'è già un file con lo stesso nome, l'app chiede cosa fare: **Sostituisci**, **Tieni tutti e due** (il nuovo diventa «nome (2)»), **Salta questi** o **Annulla il caricamento**.

Con un doppio clic su una riga apri una cartella, modifichi un testo o un Markdown, scarichi gli altri file. Il pulsante **⋯** a fine riga (o il tasto destro) ha anche **Rinomina**, **Sposta** in un'altra cartella ed **Elimina**. Per eliminare devi scrivere ELIMINA: eliminare una cartella elimina tutto quello che contiene. L'eliminazione resta nel registro attività.

Per lavorare su più elementi insieme selezionali con le caselle a inizio riga (quella in testa le seleziona tutte), oppure da computer con **Ctrl+clic** (uno alla volta) e **Maiusc+clic** (tutti quelli fra l'ultimo scelto e quello cliccato). In fondo all'elenco compare una barra con **Scarica ZIP** (un unico file .zip, con le cartelle e tutto il loro contenuto), **Sposta** ed **Elimina** (una sola conferma con ELIMINA). Da computer puoi anche **trascinare** un file o una cartella su un'altra cartella, nell'elenco o nel percorso in alto, per spostarli: se trascini una riga selezionata, si sposta tutta la selezione.

I file stanno sul server. Se in Impostazioni → Backup è attiva la copia sul NAS, dopo ogni backup ne va una copia cifrata anche sul NAS; altrimenti sopra l'elenco un avviso giallo ricorda che c'è solo la copia sul server.

Nel Markdown scrivi titoli con `#`, elenchi con `-`, **grassetto** con `**` e tabelle; **Anteprima** mostra come appare. **Ctrl+S** salva.

## Stampare il resoconto

Premendo **Stampa** nella scheda **Interventi** si apre la finestra «Stampa resoconto interventi». Nella scheda **Contratti**, **Stampa** apre subito il PDF con tutti i contratti del cliente, senza chiedere un periodo.

![La finestra del resoconto](img/customer-print.png)

Scegli un periodo con **Da** e **A**, oppure lascia vuoti i campi per stampare **tutto lo storico** (l'app ti chiede conferma). Premi **Stampa**: si apre un PDF con l'elenco degli interventi del cliente, pronto da stampare o salvare.

!!! note "Resoconti molto lunghi"
    Il resoconto non può superare **2000 righe**. Se ne hai di più, l'app ti chiede di scegliere un periodo più breve e stamparlo in più parti.

## Dispositivi di tutti i clienti

La voce **Dispositivi** del menu (gruppo **Anagrafiche**) elenca i dispositivi di **tutti** i clienti in un'unica tabella: utile per sapere, per esempio, quanti NAS o quali stampanti ci sono in giro, senza aprire un cliente alla volta.

Le colonne sono **Categoria** (con la sua icona), **Nome**, **Cliente** (un link alla sua scheda), **Marca e modello**, **Numero di serie** e **Note**. Sopra la tabella:

- **Cerca dispositivo…** trova per nome, marca e modello, numero di serie, note e anche per **nome del cliente**, senza badare agli accenti;
- **Categoria** restringe l'elenco a un solo tipo (**Tutte** li mostra tutti): le categorie sono le stesse della scheda del cliente;
- **Ordina per** e le intestazioni con le frecce ordinano per nome, cliente, categoria, marca e modello, numero di serie o data;
- **Colonne** sceglie e riordina le colonne, come in [ogni elenco](elenchi.md).

Ricerca, categoria, ordinamento e pagina restano nell'indirizzo della pagina, quindi si possono condividere.

**Nuovo dispositivo** (o ++n++) apre la stessa finestra della scheda del cliente, con in più il campo **Cliente**: scrivi qualche lettera e scegli dai suggerimenti. Il doppio clic su una riga (o **Modifica** nel menu col tasto destro) apre la modifica, **Elimina** chiede di digitare ELIMINA, e **Apri cliente** porta alla scheda del cliente. Il cliente di un dispositivo non si cambia dopo la creazione.
