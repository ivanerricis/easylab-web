# Collaboratori e tecnici esterni

L'app distingue due tipi di persone che lavorano ai tuoi interventi.

| | Chi è | Dove compare |
|---|---|---|
| **Collaboratore** | Una persona **del laboratorio**, che segue e chiude i lavori. | Nell'intervento, campo **Collaboratore**. Per **chiudere** un intervento va indicato (un intervento in laboratorio aperto può averne anche nessuno). |
| **Tecnico esterno** | Un professionista **esterno** a cui affidi un lavoro e che paghi a parte. | Nella finestra **Modifica** di un intervento in laboratorio, sezione **Tecnico esterno**, con il suo prezzo. |

## Collaboratori

![L'elenco dei collaboratori](img/collaborators-list.png)

Le colonne sono **ID**, **Nome**, **Cognome**, **Telefono** e data di creazione. Per creare un collaboratore usa il pulsante di creazione in alto a destra (o ++n++) e scrivi almeno il nome. Il **Telefono** è facoltativo, ma se lo scrivi deve rispettare la [regola dei numeri di telefono](clienti.md#come-si-scrive-un-numero-di-telefono). Con la **matita** correggi i dati, con il **cestino** elimini.

Cliccando un collaboratore si apre la sua **scheda**, con gli interventi che ha seguito. Il pulsante **Stampa** crea il suo **resoconto** su un periodo a scelta, con la stessa finestra dei [clienti](clienti.md#stampare-il-resoconto): utile, per esempio, a fine mese. **Sul telefono** in cima alla scheda trovi **Chiama** e **Stampa**; modificare, aggiornare ed eliminare sono nei tre puntini in alto (anche per i tecnici e i fornitori).

!!! tip "Collegare un collaboratore al suo account"
    Se un collaboratore usa anche l'app, l'amministratore può **collegarlo al suo account** in [Impostazioni → Utenti](impostazioni.md#utenti). Con il collegamento compare **I miei interventi** nell'elenco degli interventi e il campo **Collaboratore** dei nuovi interventi si compila da solo. Lo stesso collaboratore può essere collegato a più account.

!!! warning "Un collaboratore in uso non si elimina"
    Se è indicato in almeno un intervento, l'app non lo elimina. Se una persona lascia il laboratorio, lasciala nell'elenco: la sua storia resta leggibile.

## Tecnici esterni

![L'elenco dei tecnici esterni](img/technicians-list.png)

Per ogni tecnico si registrano **Nome** e **Cognome** (obbligatori), **Telefono** (facoltativo; se compilato segue la [regola dei numeri di telefono](clienti.md#come-si-scrive-un-numero-di-telefono)) e **Partita IVA**. La scheda del tecnico elenca gli **interventi in laboratorio** che gli sono stati affidati, filtrabili per stato.

Per affidare un lavoro a un tecnico:

1. apri l'intervento in laboratorio e premi **Modifica**;
2. nella sezione **Tecnico esterno** scegli il **Tecnico**;
3. scrivi il **Prezzo lavoro tecnico**, cioè quanto gli devi;
4. salva.

Il prezzo del tecnico compare nella scheda dell'intervento (**Prezzo lavoro tecnico**) e in [Cassa](cassa.md) se incassi in contanti e viene sommato nel **totale**. Nella finestra degli **incassi** della [dashboard](dashboard.md#gli-incassi-del-mese) lo stesso importo viene tolto nella riga «Al netto tecnici esterni».

!!! warning "Un tecnico assegnato a degli interventi non si elimina"
    Finché è collegato ad almeno un intervento, l'app non lo elimina.
