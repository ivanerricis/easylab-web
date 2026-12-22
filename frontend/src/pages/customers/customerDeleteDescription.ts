/** Quanti elementi del cliente sono noti; `undefined` quando il numero non è affidabile (non ancora caricato, o lista filtrata). */
export type CustomerLinkCounts = {
    interventions?: number;
    contracts?: number;
    devices?: number;
    /** I file del cliente (tab File): facoltativo, se non è noto non entra nell'elenco. */
    files?: number;
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * Il testo di conferma dell'eliminazione di un cliente. Il server rifiuta l'eliminazione se il
 * cliente ha interventi, contratti o dispositivi collegati (le chiavi esterne non sono a cascata:
 * vedi `FK_MESSAGES` nell'errorHandler del backend), ma prima la conferma diceva solo "Sei sicuro?"
 * e il rifiuto arrivava a cose fatte. Con i numeri già caricati la scheda dice subito cosa lo
 * impedirebbe; senza (elenco clienti, o lista filtrata) avverte della regola in generale.
 */
export const customerDeleteDescription = (customerName: string, counts?: CustomerLinkCounts) => {
    const question = `Sei sicuro di voler eliminare il cliente ${customerName}?`;
    const { interventions, contracts, devices, files } = counts ?? {};

    if (interventions == null || contracts == null || devices == null) {
        return `${question} Se ha interventi, contratti, dispositivi o file collegati l'eliminazione viene rifiutata: vanno eliminati prima.`;
    }

    const parts = [
        interventions > 0 ? plural(interventions, "intervento", "interventi") : null,
        contracts > 0 ? plural(contracts, "contratto", "contratti") : null,
        devices > 0 ? plural(devices, "dispositivo", "dispositivi") : null,
        files != null && files > 0 ? plural(files, "file", "file") : null,
    ].filter((part): part is string => part != null);

    if (parts.length === 0) {
        return question;
    }

    const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}` : parts[0];

    return `${question} Ha collegati ${list}: finché ci sono l'eliminazione viene rifiutata, vanno eliminati prima.`;
};
