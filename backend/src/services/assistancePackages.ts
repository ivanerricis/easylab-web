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

export const getPackageInfo = (key: AssistancePackage): AssistancePackageInfo =>
    assistancePackages.find((entry) => entry.key === key) as AssistancePackageInfo;

/** Ore e prezzo da copiare sulla riga del contratto. */
export const packageSnapshot = (key: AssistancePackage) => {
    const { includedHours, priceCents } = getPackageInfo(key);

    return { includedHours, priceCents };
};

/** Il pacchetto non ha monte ore: copre gli interventi senza limite e non genera avvisi. */
export const isUnlimitedPackage = (key: AssistancePackage) => getPackageInfo(key).includedHours === null;

/** I pacchetti che durano sempre 12 mesi e contano le ore su tutto il contratto. */
export const isContractPeriodPackage = (key: AssistancePackage) => getPackageInfo(key).period === "contract";
