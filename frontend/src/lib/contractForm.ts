import type { ContractSubmitValues } from "@/components/dialogs/create/createContractDialog";
import type { ContractCreateInput, ContractUpdateInput } from "@/lib/api";
import { customPackageKey, defaultAssistancePackage, maxContractMonths, supportTermMonths } from "@/lib/contracts";
import { invalidEuroAmountMessage, parseEuroAmount } from "@/lib/euroAmount";
import { trimOrNull } from "@/lib/utils";
import type {
    AssistancePackage,
    ContractDto,
    ContractPackageDto,
    ContractStatus,
    ContractType,
    CoverableInterventionType,
} from "@/types/dtos";

/**
 * I campi del pacchetto personalizzato (card 95, una tantum e senza nome: si chiama sempre
 * «Personalizzato») come li tiene il modulo: ore e prezzo come testo,
 * come arrivano dalle caselle. Si usano solo con il pacchetto `custom`.
 */
export type CustomPackageFormState = {
    hours: string;
    /** Ore illimitate, come l'Assistenza Firewall: allora `hours` non conta. */
    unlimitedHours: boolean;
    /** In euro, IVA esclusa ("900" o "900,00"). */
    price: string;
    priority: string;
    typology: string;
    coveredTypes: CoverableInterventionType[];
};

export const emptyCustomPackageFormState = (): CustomPackageFormState => ({
    hours: "",
    unlimitedHours: false,
    price: "",
    priority: "3",
    typology: "",
    coveredTypes: ["remote", "customer_site", "lab"],
});

/**
 * I campi del contratto come li tiene il modulo (testo, come arrivano dai controlli). I clienti e i
 * fornitori sono le etichette scritte nelle caselle: l'id si risolve a parte, vedi il dialogo.
 */
export type ContractFormState = {
    type: ContractType;
    status: ContractStatus;
    /** I mesi come testo ("12"): lo scrive anche a mano chi non vuole una scorciatoia. */
    termMonths: string;
    /** Come `termMonths`, per il periodo di fatturazione del noleggio (ignorato per l'assistenza). */
    billingMonths: string;
    /** Gli id dei dispositivi del cliente coperti: facoltativi, anche più d'uno. */
    deviceIds: number[];
    note: string;
    startDate: string;
    customer: string;
    provider: string;
    /** La chiave del pacchetto del listino (ore e prezzo le copia il server), o `custom`. */
    package: AssistancePackage;
    custom: CustomPackageFormState;
};

export type ContractFormField =
    | "customer"
    | "provider"
    | "startDate"
    | "termMonths"
    | "billingMonths"
    | "package"
    | "customHours"
    | "customPrice"
    | "customCoveredTypes";

export type ContractFieldErrors = Partial<Record<ContractFormField, string>>;

/** L'ordine in cui i campi stanno nel dialogo: decide su quale si posa il focus. */
export const contractFieldOrder = [
    "customer",
    "provider",
    "startDate",
    "termMonths",
    "billingMonths",
    "package",
    "customHours",
    "customPrice",
    "customCoveredTypes",
] as const;

/** Mesi interi da 1 a `maxContractMonths`, scritti come testo. */
const isValidMonths = (value: string) =>
    /^[0-9]+$/.test(value.trim()) && Number(value) >= 1 && Number(value) <= maxContractMonths;

const monthsError = `Indica un numero di mesi da 1 a ${maxContractMonths}`;

/** Un pacchetto di assistenza dura sempre 12 mesi: il server lo impone, il modulo lo anticipa. */
const isSupportTermValid = (termMonths: string) => Number(termMonths) === supportTermMonths;

export const emptyContractFormState = (startDate: string, customer = ""): ContractFormState => ({
    type: "assistance",
    status: "active",
    termMonths: "12",
    billingMonths: "3",
    deviceIds: [],
    note: "",
    startDate,
    customer,
    provider: "",
    package: defaultAssistancePackage,
    custom: emptyCustomPackageFormState(),
});

/** Le ore incluse del personalizzato: intere e positive, o `null` se illimitate. */
const parseCustomHours = (custom: CustomPackageFormState) =>
    custom.unlimitedHours ? null : /^[0-9]+$/.test(custom.hours.trim()) ? Number(custom.hours) : Number.NaN;

/**
 * Gli errori dei campi del contratto, ciascuno accanto al proprio. Cliente e fornitore li controlla
 * il dialogo, perché richiedono di risolvere il nome in un id. Il Supporto, che dura sempre
 * 12 mesi, lo sa solo il listino: `isSupportPackage` dice se il pacchetto scelto lo è.
 */
export const validateContractForm = (
    values: ContractFormState,
    { isSupportPackage = false }: { isSupportPackage?: boolean } = {}
): ContractFieldErrors => {
    const errors: ContractFieldErrors = {};

    if (values.customer.trim() === "") {
        errors.customer = "Seleziona un cliente";
    }

    if (values.provider.trim() === "") {
        errors.provider = "Seleziona un fornitore";
    }

    if (values.startDate.trim() === "") {
        errors.startDate = "Seleziona la data di inizio";
    }

    if (!isValidMonths(values.termMonths)) {
        errors.termMonths = monthsError;
    } else if (values.type === "assistance" && isSupportPackage && !isSupportTermValid(values.termMonths)) {
        errors.termMonths = "Il pacchetto di assistenza dura sempre 12 mesi";
    }

    if (values.type === "rental" && !isValidMonths(values.billingMonths)) {
        errors.billingMonths = monthsError;
    }

    if (values.type === "assistance" && values.package === customPackageKey) {
        const { custom } = values;
        const hours = parseCustomHours(custom);
        const price = parseEuroAmount(custom.price);

        if (hours !== null && !(hours > 0)) {
            errors.customHours = "Indica le ore (un numero intero) o scegli Illimitate";
        }

        if (price === null) {
            errors.customPrice = "Indica il prezzo";
        } else if (Number.isNaN(price)) {
            errors.customPrice = invalidEuroAmountMessage;
        } else if (price <= 0) {
            errors.customPrice = "Il prezzo deve essere maggiore di zero";
        }

        if (custom.coveredTypes.length === 0) {
            errors.customCoveredTypes = "Scegli almeno un tipo di intervento coperto";
        }
    }

    return errors;
};

/** I valori da consegnare a chi salva, a modulo validato e con cliente e fornitore già risolti. */
export const toContractSubmitValues = (
    values: ContractFormState,
    customerId: number,
    providerId: number,
    /** Già filtrati sui dispositivi del cliente risolto: vedi il dialogo. */
    deviceIds: number[] = values.deviceIds
): ContractSubmitValues => ({
    type: values.type,
    status: values.status,
    termMonths: Number(values.termMonths),
    billingMonths: values.type === "rental" ? Number(values.billingMonths) : null,
    deviceIds,
    note: trimOrNull(values.note),
    startDate: values.startDate,
    customerId,
    providerId,
    assistance:
        values.type !== "assistance"
            ? null
            : values.package === customPackageKey
              ? {
                    package: values.package,
                    custom: {
                        includedHours: parseCustomHours(values.custom),
                        priceCents: Math.round((parseEuroAmount(values.custom.price) ?? 0) * 100),
                        priority: Number(values.custom.priority),
                        typology: trimOrNull(values.custom.typology),
                        coveredInterventionTypes: values.custom.coveredTypes,
                    },
                }
              : { package: values.package },
});

/** I campi comuni a creazione e modifica: tutto tranne il tipo, che non si cambia. */
const toContractBody = (values: ContractSubmitValues) => ({
    status: values.status,
    termMonths: values.termMonths,
    // Il periodo di fatturazione solo per il noleggio: il server lo vieta all'assistenza.
    ...(values.billingMonths != null ? { billingMonths: values.billingMonths } : {}),
    deviceIds: values.deviceIds,
    note: values.note,
    startDate: values.startDate,
    customerId: values.customerId,
    providerId: values.providerId,
    // L'`assistance` si manda solo per l'assistenza: il server lo vuole se e solo se il contratto lo è.
    ...(values.assistance ? { assistance: values.assistance } : {}),
});

export const toContractCreatePayload = (values: ContractSubmitValues): ContractCreateInput => ({
    type: values.type,
    ...toContractBody(values),
});

export const toContractUpdatePayload = (values: ContractSubmitValues): ContractUpdateInput => toContractBody(values);

/** Dal contratto ai campi del modulo: l'inverso di `toContractSubmitValues`. */
export const toContractFormState = (contract: ContractDto): ContractFormState => ({
    type: contract.type,
    status: contract.status,
    termMonths: String(contract.termMonths),
    billingMonths: contract.billingMonths != null ? String(contract.billingMonths) : "3",
    deviceIds: contract.devices.map((device) => device.id),
    note: contract.note ?? "",
    startDate: contract.startDate,
    customer: contract.customerName,
    provider: contract.providerName,
    package: contract.assistance?.package ?? emptyContractFormState("").package,
    custom:
        contract.assistance?.package === customPackageKey
            ? {
                  hours: contract.assistance.includedHours === null ? "" : String(contract.assistance.includedHours),
                  unlimitedHours: contract.assistance.includedHours === null,
                  price: (contract.assistance.priceCents / 100).toFixed(2).replace(".", ","),
                  priority: String(contract.assistance.priority),
                  typology: contract.assistance.typology,
                  coveredTypes: contract.assistance.coveredInterventionTypes,
              }
            : emptyCustomPackageFormState(),
});

/**
 * Il pacchetto personalizzato visto come una voce del listino, per la descrizione e il riepilogo:
 * ore e prezzo letti dalle caselle, `null`/0 finché non sono validi.
 */
export const toCustomPackageDto = (custom: CustomPackageFormState): ContractPackageDto => {
    const price = parseEuroAmount(custom.price);

    return {
        key: customPackageKey,
        name: "Personalizzato",
        includedHours: custom.unlimitedHours ? null : Number(custom.hours) || 0,
        priceCents: price && price > 0 ? Math.round(price * 100) : 0,
        period: "contract",
        priority: Number(custom.priority),
        typology: custom.typology.trim(),
    };
};
