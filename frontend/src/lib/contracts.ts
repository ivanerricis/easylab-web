import { euroFormatter, formatDate } from "@/lib/utils";
import type {
    AssistancePackage,
    AssistancePeriod,
    ContractAssistanceDto,
    ContractDto,
    ContractEffectiveStatus,
    ContractStatus,
    ContractType,
    CoverableInterventionType,
    InterventionType,
} from "@/types/dtos";
import type { StatusKey } from "@/lib/statusColors";

export const contractTypeOptions: { value: ContractType; label: string }[] = [
    { value: "assistance", label: "Assistenza" },
    { value: "rental", label: "Noleggio" },
];

/** Gli stati che si possono scegliere nel modulo: "Scaduto" lo calcola il server, non si imposta. */
export const contractStatusOptions: { value: ContractStatus; label: string }[] = [
    { value: "draft", label: "Bozza" },
    { value: "active", label: "Attivo" },
    { value: "cancelled", label: "Annullato" },
];

/** Gli stati con cui si filtra e che si leggono in lista: qui "Scaduto" c'è. */
export const contractEffectiveStatusOptions: { value: ContractEffectiveStatus; label: string }[] = [
    ...contractStatusOptions,
    { value: "expired", label: "Scaduto" },
];

/** Le durate proposte dal modulo (durata e fatturazione): scorciatoie, si può scrivere anche un altro numero di mesi. */
export const monthsPresets = [3, 6, 12, 24] as const;

/** Il tetto dei mesi che il server accetta per durata e fatturazione. */
export const maxContractMonths = 120;

/** La durata fissa, in mesi, dei pacchetti Supporto: il server rifiuta qualunque altra. */
export const supportTermMonths = 12;

/** Il pacchetto con cui parte un contratto di assistenza nuovo: il primo del listino. */
export const defaultAssistancePackage: AssistancePackage = "remote_20";

/** La chiave del pacchetto personalizzato: non è nel listino, i suoi dati li sceglie l'utente. */
export const customPackageKey = "custom" satisfies AssistancePackage;

/** Le priorità d'intervento che si possono dare al pacchetto personalizzato (1 = la più alta). */
export const packagePriorityOptions = [1, 2, 3, 4] as const;

/**
 * Le combinazioni di interventi che il pacchetto personalizzato può coprire, per la select del
 * modulo: tutte e sette quelle non vuote, la più comune (tutto) per prima. `value` è la chiave
 * della voce, `types` quello che si salva.
 */
export const coveredTypesOptions: { value: string; label: string; types: CoverableInterventionType[] }[] = (
    [
        [["remote", "customer_site", "lab"], "Da remoto, dal cliente e in laboratorio"],
        [["remote"], "Solo da remoto"],
        [["remote", "customer_site"], "Da remoto e dal cliente"],
        [["remote", "lab"], "Da remoto e in laboratorio"],
        [["customer_site", "lab"], "Dal cliente e in laboratorio"],
        [["customer_site"], "Solo dal cliente"],
        [["lab"], "Solo in laboratorio"],
    ] as const
).map(([types, label]) => ({ value: types.join("+"), label, types: [...types] }));

/** Le ore si contano dagli orari dell'intervento, e quelli in laboratorio non ne hanno. */
export const labHoursNote = "Gli interventi in laboratorio sono coperti ma non scalano ore, perché non hanno orari.";

/** La voce della select per i tipi coperti salvati, in qualunque ordine arrivino. */
export const coveredTypesOptionValue = (types: readonly CoverableInterventionType[]) =>
    coveredTypesOptions.find(
        (option) => option.types.length === types.length && option.types.every((type) => types.includes(type))
    )?.value ?? "";

/** I tipi coperti scelti come l'etichetta della select ("Da remoto e dal cliente"), in qualunque ordine arrivino. */
export const formatCoveredTypes = (types: readonly CoverableInterventionType[]) =>
    coveredTypesOptions.find((option) => option.value === coveredTypesOptionValue(types))?.label ?? "-";

/**
 * I tipi di intervento che consumano le ore del pacchetto di un contratto: li dice il server, dal
 * listino o dai dati del personalizzato. La consegna di materiale non ne consuma mai.
 */
export const interventionTypesForAssistance = (
    assistance: Pick<ContractAssistanceDto, "coveredInterventionTypes">
): readonly InterventionType[] => assistance.coveredInterventionTypes;

export const formatContractType = (value: ContractType) =>
    contractTypeOptions.find((option) => option.value === value)?.label ?? value;

export const formatContractStatus = (value: ContractEffectiveStatus) =>
    contractEffectiveStatusOptions.find((option) => option.value === value)?.label ?? value;

/**
 * La data di fine di un contratto ("AAAA-MM-GG"): l'inizio più i mesi di durata, con l'aritmetica di
 * Postgres (il 31 gennaio + 1 mese = 28 febbraio), la stessa con cui il server la calcola. `null`
 * se la data o i mesi non sono validi: serve al modulo, che la mostra prima del salvataggio.
 */
export const contractEndDate = (startDate: string, months: number): string | null => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDate);

    if (!match || !Number.isInteger(months) || months < 1 || months > maxContractMonths) {
        return null;
    }

    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const lastDayOfTargetMonth = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
    const end = new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDayOfTargetMonth)));

    return end.toISOString().slice(0, 10);
};

export const formatContractTerm = (months: number) => (months === 1 ? "1 mese" : `${months} mesi`);

/** Il periodo di fatturazione di un noleggio: "ogni mese", "ogni 3 mesi". */
export const formatBillingPeriod = (months: number) => (months === 1 ? "ogni mese" : `ogni ${months} mesi`);

const formatHourNumber = (hours: number) => hours.toLocaleString("it-IT", { maximumFractionDigits: 2 });

/** Le ore all'italiana: "3,5 h", senza decimali inutili ("10 h") e con al massimo due cifre. */
export const formatHours = (hours: number) => `${formatHourNumber(hours)} h`;

type PackageTerms = { priceCents: number; period: AssistancePeriod; includedHours: number | null };

/** Il prezzo IVA esclusa: "400,00 € al mese + IVA" per i pacchetti mensili, "1.600,00 € + IVA" per il Supporto. */
export const formatPackagePrice = ({ priceCents, period }: Pick<PackageTerms, "priceCents" | "period">) =>
    `${euroFormatter.format(priceCents / 100)}${period === "month" ? " al mese" : ""} + IVA`;

/**
 * Le ore incluse con il loro periodo: "20 ore al mese", "80 ore in 12 mesi"; "ore illimitate" per il
 * pacchetto senza monte ore (`null`, il firewall), mai "0 ore". `termMonths` è la durata del
 * contratto: 12 per il listino, libera per il pacchetto personalizzato.
 */
export const formatPackageHours = (
    { includedHours, period }: Pick<PackageTerms, "includedHours" | "period">,
    termMonths: number = supportTermMonths
) =>
    includedHours === null
        ? "ore illimitate"
        : `${formatHourNumber(includedHours)} ore ${period === "month" ? "al mese" : `in ${termMonths} mesi`}`;

/** La priorità d'intervento: la 1 è la più alta ("1 (massima)"), le altre solo il numero. */
export const formatPackagePriority = (priority: number) => (priority === 1 ? "1 (massima)" : String(priority));

/** Il pacchetto di un contratto: il nome del listino, "-" se non è un contratto di assistenza. */
export const formatContractPackage = (contract: Pick<ContractDto, "assistance">) => contract.assistance?.name ?? "-";

/**
 * Il colore dello stato di un contratto, per il badge e per la colonna ID delle tabelle, che come
 * nelle altre liste è sempre colorata. Annullato e scaduto sono rossi tutti e due: in entrambi i
 * casi il contratto non conta più.
 */
export const contractStatusColor = (value: ContractEffectiveStatus): StatusKey => {
    switch (value) {
        case "active":
            return "contract.active";
        case "draft":
            return "contract.draft";
        case "expired":
        case "cancelled":
            return "contract.ended";
    }
};

/** Nome del documento stampato: la bozza è un preventivo, il resto un contratto. */
export const contractPrintName = (status: ContractEffectiveStatus) => (status === "draft" ? "preventivo" : "contratto");

/** Quanto del pacchetto è stato consumato, in percentuale (anche oltre il 100); `null` senza ore incluse. */
export const hoursUsagePercent = (usedHours: number, includedHours: number | null) =>
    includedHours === null || includedHours <= 0 ? null : (usedHours / includedHours) * 100;

/** Le soglie con cui il backend avvisa il fornitore: lo stesso 80% e 100% che colorano la barra. */
export type HoursUsageLevel = "ok" | "warning" | "exceeded";

export const hoursUsageLevel = (percent: number | null): HoursUsageLevel => {
    if (percent == null || percent < 80) {
        return "ok";
    }

    return percent < 100 ? "warning" : "exceeded";
};

type InterventionContractContext = {
    type: InterventionType;
    /** "AAAA-MM-GG"; vuota finché non è stata scelta. */
    date: string;
};

/**
 * Se un contratto si può collegare a un intervento con questo tipo e questa data: assistenza,
 * attivo, data nell'intervallo [inizio, fine) — la fine è esclusa — e un tipo che il pacchetto
 * consuma. Il cliente lo garantisce chi carica l'elenco (`customerId`). È la stessa regola che
 * il backend riapplica: qui serve a offrire solo i contratti validi invece di far sbagliare.
 */
export const isContractLinkable = (
    contract: ContractDto,
    { type, date }: InterventionContractContext,
    { ignoreStatus = false }: { ignoreStatus?: boolean } = {}
) =>
    contract.type === "assistance" &&
    contract.assistance != null &&
    (ignoreStatus || contract.effectiveStatus === "active") &&
    date !== "" &&
    contract.startDate <= date &&
    date < contract.endDate &&
    interventionTypesForAssistance(contract.assistance).includes(type);

/**
 * `keepContractId`: il contratto già collegato a un intervento in modifica. Se nel frattempo è
 * scaduto (l'intervento è di un mese passato) resta fra le scelte, altrimenti aprire e salvare un
 * vecchio intervento lo scollegherebbe in silenzio; vale solo se tipo e data tornano ancora.
 */
export const linkableContracts = (
    contracts: readonly ContractDto[],
    context: InterventionContractContext,
    keepContractId: number | null = null
) =>
    contracts.filter((contract) =>
        isContractLinkable(contract, context, { ignoreStatus: contract.id === keepContractId })
    );

/**
 * Perché, per un cliente con contratti di assistenza attivi, nessuno si può collegare a questo
 * intervento: serve ai dialoghi per spiegarlo, invece di far sparire il menu senza una parola.
 * `null` se non c'è niente da dire: nessun contratto, data ancora da scegliere, consegna di
 * materiale (non è assistenza) o almeno un contratto valido.
 */
export const explainNoLinkableContract = (
    contracts: readonly ContractDto[],
    { type, date }: InterventionContractContext
): string | null => {
    if (contracts.length === 0 || date === "" || type === "material_delivery") {
        return null;
    }

    if (contracts.some((contract) => isContractLinkable(contract, { type, date }))) {
        return null;
    }

    const consuming = contracts.filter(
        (contract) => contract.assistance != null && interventionTypesForAssistance(contract.assistance).includes(type)
    );

    if (consuming.length === 0) {
        return "Il tipo di intervento scelto non consuma le ore del contratto di assistenza del cliente.";
    }

    if (consuming.length === 1) {
        const [contract] = consuming;

        return `Il contratto #${contract.id} vale dal ${formatDate(contract.startDate)} al ${formatDate(contract.endDate)}: la data dell'intervento è fuori da questo periodo.`;
    }

    return "La data dell'intervento è fuori dal periodo dei contratti di assistenza del cliente.";
};

/**
 * Le due parti con cui un contratto compare nel menu dell'intervento: il nome ("#4 Pronti Via 20 -
 * Notebook") in evidenza e la scadenza ("fino al 01/12/2026") più piccola, che su mobile non va tagliata.
 */
export const contractOptionParts = (contract: ContractDto) => ({
    name: `#${contract.id} ${contract.assistance?.name ?? formatContractType(contract.type)}${formatDeviceNames(contract.devices, " - ")}`,
    until: `fino al ${formatDate(contract.endDate)}`,
});

/** Come un contratto compare in una riga di testo: "#4 Pronti Via 20 - Notebook (fino al 01/12/2026)". */
export const formatContractOption = (contract: ContractDto) => {
    const { name, until } = contractOptionParts(contract);

    return `${name} (${until})`;
};

/** I nomi dei dispositivi coperti, separati da virgola, con un prefisso solo se ce n'è qualcuno. */
export const formatDeviceNames = (devices: ContractDto["devices"], prefix = "") =>
    devices.length > 0 ? `${prefix}${devices.map((device) => device.name).join(", ")}` : "";
