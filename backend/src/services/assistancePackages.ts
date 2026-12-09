import { assistancePackageKeys, type AssistancePackage, type InterventionType } from "../db/schema";

/**
 * Il listino dei pacchetti di assistenza: l'unica fonte di nome, ore, prezzo, priorità,
 * tipologia e interventi coperti. Uguale per ogni fornitore, prezzi IVA esclusa. Il database
 * conserva solo la chiave del pacchetto e una copia (snapshot) di ore e prezzo al momento della
 * creazione o del cambio di pacchetto: un listino futuro non tocca i contratti già firmati.
 */

export { assistancePackageKeys };
export type { AssistancePackage };

/** `month`: le ore si azzerano ogni mese di calendario; `contract`: valgono per tutto il contratto. */
export type AssistancePeriod = "month" | "contract";

/** I pacchetti del listino: tutti tranne quello personalizzato. */
export type CatalogPackage = Exclude<AssistancePackage, "custom">;

export type AssistancePackageInfo = {
    key: AssistancePackage;
    name: string;
    /** `null` = ore illimitate: il pacchetto copre gli interventi senza monte ore (firewall). */
    includedHours: number | null;
    /** Prezzo IVA esclusa, in centesimi: al mese per `month`, unico per il contratto per `contract`. */
    priceCents: number;
    period: AssistancePeriod;
    /** 1 = la più alta. Solo descrittiva: nessuna regola sugli interventi. */
    priority: number;
    typology: string;
    coveredInterventionTypes: readonly InterventionType[];
};

/**
 * La durata fissa, in mesi, di ogni pacchetto. Era solo dei Supporto: dal 2026-12-03 anche Remota e
 * Ready valgono un anno di contratto, con le stesse ore e lo stesso prezzo che prima erano al mese.
 */
export const supportTermMonths = 12;

const remoteTypes: readonly InterventionType[] = ["remote"];
const fullTypes: readonly InterventionType[] = ["remote", "customer_site", "lab"];
const remoteTypology = "Teleassistenza, solo software";
const fullTypology = "Teleassistenza, on site e in laboratorio: hardware, software, formazione";

/** Nell'ordine del listino. */
export const assistancePackages: readonly AssistancePackageInfo[] = [
    {
        key: "remote_20",
        name: "Assistenza Remota Pack 20",
        includedHours: 20,
        priceCents: 40000,
        period: "contract",
        priority: 4,
        typology: remoteTypology,
        coveredInterventionTypes: remoteTypes,
    },
    {
        key: "remote_40",
        name: "Assistenza Remota Pack 40",
        includedHours: 40,
        priceCents: 72000,
        period: "contract",
        priority: 4,
        typology: remoteTypology,
        coveredInterventionTypes: remoteTypes,
    },
    {
        key: "ready_20",
        name: "Pronti Via 20",
        includedHours: 20,
        priceCents: 50000,
        period: "contract",
        priority: 3,
        typology: fullTypology,
        coveredInterventionTypes: fullTypes,
    },
    {
        key: "ready_40",
        name: "Pronti Via 40",
        includedHours: 40,
        priceCents: 90000,
        period: "contract",
        priority: 3,
        typology: fullTypology,
        coveredInterventionTypes: fullTypes,
    },
    {
        key: "ready_60",
        name: "Pronti Via 60",
        includedHours: 60,
        priceCents: 123000,
        period: "contract",
        priority: 3,
        typology: fullTypology,
        coveredInterventionTypes: fullTypes,
    },
    {
        key: "support_base",
        name: "Supporto Base",
        includedHours: 80,
        priceCents: 160000,
        period: "contract",
        priority: 2,
        typology: fullTypology,
        coveredInterventionTypes: fullTypes,
    },
    {
        key: "support_plus",
        name: "Supporto Plus",
        includedHours: 150,
        priceCents: 250000,
        period: "contract",
        priority: 1,
        typology: fullTypology,
        coveredInterventionTypes: fullTypes,
    },
    {
        key: "firewall",
        name: "Assistenza Firewall",
        includedHours: null,
        priceCents: 15000,
        period: "contract",
        priority: 2,
        typology: "Assistenza firewall: teleassistenza, on site e in laboratorio",
        coveredInterventionTypes: fullTypes,
    },
];

/** Il nome con cui compare il pacchetto personalizzato: è una tantum, non ha un nome suo. */
export const customPackageName = "Personalizzato";

export const isCatalogPackage = (key: AssistancePackage): key is CatalogPackage => key !== "custom";

/** La voce del listino di un pacchetto che non è quello personalizzato. */
export const getPackageInfo = (key: CatalogPackage): AssistancePackageInfo =>
    assistancePackages.find((entry) => entry.key === key) as AssistancePackageInfo;

/** Ore e prezzo da copiare sulla riga del contratto, con i dati personalizzati vuoti. */
export const packageSnapshot = (key: CatalogPackage) => {
    const { includedHours, priceCents } = getPackageInfo(key);

    return {
        includedHours,
        priceCents,
        customPriority: null,
        customTypology: null,
        customCoveredTypes: null,
    };
};

/**
 * I pacchetti del listino durano sempre 12 mesi (`supportTermMonths`); quello personalizzato
 * dura quanto sceglie l'utente.
 */
export const hasFixedTerm = (key: AssistancePackage) => isCatalogPackage(key);

/** I dati di pacchetto di una riga `assistance`, come li leggono le query. */
export type AssistancePackageRow = {
    package: AssistancePackage;
    includedHours: number | null;
    priceCents: number;
    customPriority: number | null;
    customTypology: string | null;
    customCoveredTypes: InterventionType[] | null;
};

/**
 * Il pacchetto effettivo di un contratto: per quelli del listino nome, priorità, tipologia e
 * interventi coperti dal listino, con ore e prezzo dello snapshot della riga; per quello
 * personalizzato tutto dalla riga. Ogni lettura passa da qui, non da `getPackageInfo`.
 */
export const resolvePackage = (row: AssistancePackageRow): AssistancePackageInfo => {
    if (isCatalogPackage(row.package)) {
        return { ...getPackageInfo(row.package), includedHours: row.includedHours, priceCents: row.priceCents };
    }

    return {
        key: "custom",
        name: customPackageName,
        includedHours: row.includedHours,
        priceCents: row.priceCents,
        period: "contract",
        priority: row.customPriority ?? 4,
        typology: row.customTypology ?? "",
        coveredInterventionTypes: row.customCoveredTypes ?? [],
    };
};
