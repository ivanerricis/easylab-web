import { prefersReducedMotion } from "@/lib/motion";

/**
 * Le voci che la ricerca delle Impostazioni trova. Ognuna porta a un'ancora (`id`) messa sulla
 * card, sul gruppo o sulla riga corrispondente, e non a un testo da cercare nella pagina: un titolo
 * riscritto non rompe la ricerca. `keywords` sono le parole con cui la si cerca senza conoscerne il
 * nome ("smtp", "password", "nas"...).
 */
export type SettingsSearchEntry<TSection extends string = string> = {
    section: TSection;
    label: string;
    anchor: string;
    keywords?: string;
};

export const settingsSearchEntries = [
    {
        section: "theme",
        label: "Modalità chiara o scura",
        anchor: "search-mode",
        keywords: "tema dark scuro chiaro sistema",
    },
    { section: "theme", label: "Colore principale", anchor: "search-accent", keywords: "accento palette tema" },
    { section: "theme", label: "Angoli", anchor: "search-radius", keywords: "raggio arrotondati bordi" },
    {
        section: "theme",
        label: "Dimensione testo",
        anchor: "search-font-size",
        keywords: "carattere font grande piccolo zoom",
    },
    {
        section: "theme",
        label: "Animazioni",
        anchor: "search-motion",
        keywords: "movimento transizioni ridurre riduci motion animazione presenti assenti",
    },
    {
        section: "theme",
        label: "Colore delle righe",
        anchor: "search-row-intensity",
        keywords: "tabelle intensità cella id",
    },
    {
        section: "theme",
        label: "Densità delle tabelle",
        anchor: "search-density",
        keywords: "righe compatta comoda spazio",
    },
    {
        section: "statuses",
        label: "Colori di stato",
        anchor: "search-status-colors",
        keywords: "interventi laboratorio contratti legenda",
    },
    { section: "keyboard", label: "Scorciatoie da tastiera", anchor: "search-shortcuts", keywords: "tasti shortcut" },
    {
        section: "lists",
        label: "Filtri predefiniti degli interventi",
        anchor: "search-list-interventions",
        keywords: "elenchi filtri predefiniti interventi ordine stato tipo i miei azzera",
    },
    {
        section: "lists",
        label: "Filtri predefiniti dei contratti",
        anchor: "search-list-contracts",
        keywords: "elenchi filtri predefiniti contratti ordine stato tipo",
    },
    {
        section: "security",
        label: "Verifica in due passaggi",
        anchor: "search-two-factor",
        keywords: "2fa otp codici recupero sicurezza",
    },
    {
        section: "security",
        label: "Le tue sessioni",
        anchor: "search-sessions",
        keywords: "dispositivi accessi disconnetti",
    },
    {
        section: "security",
        label: "Tentativi di accesso falliti",
        anchor: "search-failed-logins",
        keywords: "login errori ip",
    },
    {
        section: "users",
        label: "Utenti e account",
        anchor: "search-accounts",
        keywords: "password amministratore disabilita nuovo utente",
    },
    {
        section: "company",
        label: "Dati aziendali",
        anchor: "search-company-data",
        keywords: "nome indirizzo telefono email fuso orario",
    },
    { section: "company", label: "Logo", anchor: "search-logo", keywords: "immagine pdf" },
    { section: "email", label: "Server SMTP", anchor: "search-smtp", keywords: "email host porta tls password invio" },
    { section: "email", label: "Mittente delle email", anchor: "search-sender", keywords: "nome indirizzo" },
    { section: "email", label: "Email per gli avvisi tecnici", anchor: "search-alerts", keywords: "notifiche avvisi" },
    {
        section: "email",
        label: "Email inviate",
        anchor: "search-email-log",
        keywords: "registro esito errore reinvia fallite",
    },
    { section: "export", label: "Esporta clienti", anchor: "search-export-customers", keywords: "csv excel scarica" },
    {
        section: "export",
        label: "Esporta interventi",
        anchor: "search-export-interventions",
        keywords: "csv excel scarica",
    },
    { section: "backup", label: "Stato del backup", anchor: "search-backup-status", keywords: "dump esegui ultimo" },
    {
        section: "backup",
        label: "Backup automatico",
        anchor: "search-backup-schedule",
        keywords: "pianificazione orario frequenza dump",
    },
    { section: "backup", label: "Copia su NAS", anchor: "search-backup-nas", keywords: "smb cifs rete condivisione" },
    {
        section: "backup",
        label: "File dei clienti sul NAS",
        anchor: "search-backup-customer-files",
        keywords: "documenti allegati copia recupera cifrati",
    },
    {
        section: "backup",
        label: "Chiave di cifratura dei backup",
        anchor: "search-backup-key",
        keywords: "chiave esporta",
    },
    { section: "backup", label: "Ripristino", anchor: "search-backup-restore", keywords: "restore dump archivio file" },
    { section: "system", label: "Spazio su disco", anchor: "search-disk", keywords: "database dimensione" },
    {
        section: "system",
        label: "Automatismi",
        anchor: "search-jobs",
        keywords: "controlli automatici pulizia avvisi noleggi promemoria ultimo prossimo errore",
    },
    {
        section: "system",
        label: "Conservazione dati",
        anchor: "search-data-retention",
        keywords: "storico da acquistare acquisti log registro giorni cancellazione",
    },
    {
        section: "update",
        label: "Aggiornamenti",
        anchor: "search-updates",
        keywords: "versione aggiorna release note di rilascio novità cosa cambia",
    },
    { section: "logs", label: "Log delle azioni", anchor: "search-logs", keywords: "registro audit" },
] as const satisfies readonly SettingsSearchEntry[];

/** Minuscolo e senza accenti: "densita" trova "Densità". */
const normalize = (text: string) =>
    text
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase();

/** Le voci che contengono tutte le parole cercate, nel nome, nelle parole chiave o nella sezione. */
export const searchSettings = <TEntry extends SettingsSearchEntry>(
    entries: readonly TEntry[],
    query: string,
    sectionLabel: (section: TEntry["section"]) => string
) => {
    const words = normalize(query).split(/\s+/).filter(Boolean);

    if (words.length === 0) {
        return [];
    }

    return entries.filter((entry) => {
        const haystack = normalize(`${entry.label} ${entry.keywords ?? ""} ${sectionLabel(entry.section)}`);
        return words.every((word) => haystack.includes(word));
    });
};

/** Mandato alla voce cercata appena la si trova, per chi la tiene chiusa finché non serve. */
export const settingsRevealEvent = "settings:reveal";

/**
 * Porta alla voce cercata, una volta che la sezione è comparsa: le sezioni si caricano con `lazy`,
 * quindi l'ancora si aspetta per qualche istante invece di cercarla una volta sola. Lo scorrimento
 * si ripete poco dopo: le card sopra la voce (lo stato del backup, l'elenco dei dump) finiscono di
 * caricarsi dopo che l'ancora è già comparsa, e spostandola in basso la lasciavano fuori vista.
 * La voce si illumina un attimo, così si vede dove si è arrivati.
 */
export const revealSettingsAnchor = (anchor: string) => {
    let attempts = 0;
    const timer = window.setInterval(() => {
        // La pagina può essere già stata smontata e il documento non esserci più (nei test,
        // l'ambiente chiuso mentre il timer gira ancora): ci si ferma. Senza `window.`, che in
        // quel momento manca anch'esso: `clearInterval` globale c'è sempre, e sullo stesso id.
        if (typeof document === "undefined") {
            clearInterval(timer);
            return;
        }
        const element = document.getElementById(anchor);
        attempts += 1;

        if (element) {
            window.clearInterval(timer);
            // Una voce chiusa di serie (il Ripristino del backup) si apre da sé: vedi `settingsRevealEvent`.
            element.dispatchEvent(new CustomEvent(settingsRevealEvent));
            element.scrollIntoView?.({ block: "start" });
            window.setTimeout(() => document.getElementById(anchor)?.scrollIntoView?.({ block: "start" }), 400);
            // L'alone che si spegne è un'animazione JavaScript: non lo ferma il CSS, lo salta chi ha le animazioni assenti.
            if (!prefersReducedMotion()) {
                element.animate?.([{ boxShadow: "0 0 0 3px var(--ring)" }, { boxShadow: "0 0 0 3px transparent" }], {
                    duration: 1800,
                    easing: "ease-out",
                });
            }
        } else if (attempts > 40) {
            window.clearInterval(timer);
        }
    }, 75);
};
