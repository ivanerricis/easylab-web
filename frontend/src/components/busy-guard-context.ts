import { createContext } from "react";

export type BusyGuardStep = {
    key: string;
    label: string;
};

/** L'icona in testa alla finestra: dice a colpo d'occhio che operazione è in corso. */
export type BusyGuardKind = "update" | "backup" | "restore";

/**
 * L'esito, quando l'operazione è finita ma la finestra resta ancora visibile: per il conto alla
 * rovescia prima del ricaricamento, per un riepilogo del backup, o per l'errore. Con un esito il
 * blocco della chiusura della scheda (`beforeunload`) non serve più: non c'è niente da
 * interrompere.
 */
export type BusyGuardOutcome = {
    status: "success" | "error";
    title: string;
    message?: string;
    /** Mostra il pulsante "Chiudi", che toglie la finestra. Senza, la toglie chi l'ha aperta. */
    dismissible?: boolean;
};

export type BusyGuardState = {
    title: string;
    /** Una riga sotto il titolo (es. "Dalla 1.7.0 alla 1.8.0"). */
    subtitle?: string;
    /** La nota in fondo alla finestra: cosa non fare, o perché la pagina può non rispondere. */
    description: string;
    kind?: BusyGuardKind;
    /**
     * Passi opzionali di un'operazione a fasi (es. l'aggiornamento): se presenti, mostrati come
     * elenco con quello indicato da `activeStepKey` evidenziato e i precedenti spuntati, con una
     * barra di avanzamento sopra.
     *
     * `activeStepKey: null` è "oltre l'ultimo passo": spunta anche l'ultimo invece di lasciarlo
     * segnato come ancora in corso. Usarlo quando l'operazione è riuscita ma la finestra resta
     * visibile ancora un momento (es. il conto alla rovescia prima del reload).
     */
    steps?: BusyGuardStep[];
    activeStepKey?: string | null;
    /** Una riga sotto il passo attivo per dire a che punto è (es. "backend, passo 5 di 9"). */
    detail?: string;
    /** L'avanzamento dentro il passo attivo, per far crescere la barra anche lì (es. 5 di 9). */
    progress?: { current: number; total: number };
    outcome?: BusyGuardOutcome;
};

export type BusyGuardContextValue = {
    setBusy: (state: BusyGuardState | null | ((prev: BusyGuardState | null) => BusyGuardState | null)) => void;
};

export const BusyGuardContext = createContext<BusyGuardContextValue | null>(null);
