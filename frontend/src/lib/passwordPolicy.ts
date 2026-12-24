/**
 * Requisiti delle password, in copia di quelli applicati dal backend
 * (backend/src/services/passwordPolicy.ts).
 *
 * La duplicazione è voluta: il controllo che conta resta quello del server, questo serve
 * solo a dire all'utente cosa manca prima di inviare il form, invece di fargli scoprire
 * dopo il salvataggio che la password non andava bene. Se cambiano i requisiti vanno
 * modificati entrambi i file: `backend/src/sharedRules.test.ts` controlla che coincidano.
 */

export const passwordMinLength = 8;

/**
 * Le parole con cui si comincia a indovinare: con un numero e un simbolo in fondo («Password1!»)
 * rispettano i requisiti, ma sono fra le prime che un attacco prova. L'elenco è corto di proposito,
 * e vale per la parola intera: «password» dentro una frase più lunga va bene.
 */
const commonPasswordWords: ReadonlySet<string> = new Set(
    (
        "password passwords passw pass psw pwd qwerty qwertyui qwertyuiop asdfgh asdfghjkl zxcvb zxcvbn zxcvbnm " +
        "abc abcd abcde abcdef admin administrator amministratore amministrazione root user utente test prova " +
        "guest ospite login accesso benvenuto benvenuta benvenuti welcome ciao ciaociao buongiorno segreto secret " +
        "easylab laboratorio assistenza computer informatica tecnico italia roma milano napoli torino juventus juve " +
        "inter milan calcio amore tiamo iloveyou estate inverno primavera autunno gennaio febbraio marzo aprile " +
        "maggio giugno luglio agosto settembre ottobre novembre dicembre natale changeme cambiami letmein monkey " +
        "dragon master superman batman sunshine princess football"
    ).split(" ")
);

const trimStart = (text: string) => text.replace(/^[^a-z]+/, "");
const trimEnd = (text: string) => text.replace(/[^a-z]+$/, "");

/** I simboli al posto delle lettere, come in «P@ssw0rd». */
const lettersForSymbols: Record<string, string> = { "@": "a", "4": "a", "3": "e", "0": "o", $: "s", "5": "s" };
const undoSymbols = (text: string) => text.replace(/[@430$5]/g, (symbol) => lettersForSymbols[symbol]);

/** true se, tolti numeri e simboli ai lati, resta una parola ovvia, o se ci sono solo numeri in fila (12345678). */
export const isCommonPassword = (password: string): boolean => {
    const lower = password.toLowerCase();

    if (!/\p{L}/u.test(lower)) {
        const digits = lower.replace(/\D/g, "");

        return /^(\d)\1*$/.test(digits) || "01234567890123456789".includes(digits) || "9876543210".includes(digits);
    }

    // Due letture, perché un simbolo all'inizio può essere una lettera («@dmin1!») o no («!!admin1»).
    const word = trimEnd(lower);

    return commonPasswordWords.has(undoSymbols(word)) || commonPasswordWords.has(undoSymbols(trimStart(word)));
};

export type PasswordRequirement = {
    label: string;
    isSatisfied: (password: string) => boolean;
};

export const passwordRequirements: PasswordRequirement[] = [
    {
        label: `Almeno ${passwordMinLength} caratteri`,
        isSatisfied: (password) => password.length >= passwordMinLength,
    },
    { label: "Almeno un numero", isSatisfied: (password) => /\d/.test(password) },
    { label: "Almeno un carattere speciale", isSatisfied: (password) => /[^A-Za-z0-9]/.test(password) },
    {
        label: "Non una password troppo comune",
        isSatisfied: (password) => password !== "" && !isCommonPassword(password),
    },
];

export const passwordRequirementsHint =
    "Almeno 8 caratteri, con almeno un numero e un carattere speciale, e non troppo comune";

export const isPasswordCompliant = (password: string): boolean =>
    passwordRequirements.every((requirement) => requirement.isSatisfied(password));
