export type PaymentMethod = "non_paid" | "cash" | "card";

/** Persona privata o azienda: l'azienda ha un solo referente, nei campi nome/cognome/telefono. */
export type CustomerKind = "private" | "company";

export type CustomerDto = {
    id: number;
    kind: CustomerKind;
    companyName: string | null;
    // Null solo per il referente di un'azienda senza nome; il privato ce l'ha sempre.
    firstName: string | null;
    lastName: string | null;
    phoneNumber: string | null;
    phoneNumberSecondary: string | null;
    email: string | null;
    city: string | null;
    createdAt: string;
    updatedAt: string | null;
};

export type CollaboratorDto = {
    id: number;
    firstName: string;
    lastName: string | null;
    phoneNumber: string | null;
    createdAt: string;
    updatedAt: string | null;
};

export type TechnicianDto = {
    id: number;
    firstName: string;
    lastName: string | null;
    phoneNumber: string | null;
    vatNumber: string | null;
    createdAt: string;
    updatedAt: string | null;
};

export type DeviceDto = {
    id: number;
    name: string;
    createdAt: string;
    updatedAt: string | null;
};

/** I tipi di dispositivo del cliente; le etichette italiane stanno in `lib/customerDevices.ts`. */
export type CustomerDeviceType =
    "pc_desktop" | "notebook" | "server" | "nas" | "printer" | "copier" | "firewall" | "cash_register";

/** Un dispositivo del cliente (non il catalogo `DeviceDto` dei report). */
export type CustomerDeviceDto = {
    id: number;
    type: CustomerDeviceType;
    name: string;
    /** Facoltativo: dal «+» dell'intervento spesso non lo si ha sotto mano. */
    serialNumber: string | null;
    /** Marca e modello, facoltativi. */
    model: string | null;
    /** Il giorno d'installazione (`AAAA-MM-GG`), facoltativo. */
    installDate: string | null;
    note: string | null;
    customerId: number;
    /** Solo nell'elenco di tutti i dispositivi (`GET /customer-devices`): la risposta di crea e modifica non lo ha. */
    customerName?: string | null;
    createdAt: string;
    updatedAt: string | null;
};

/** Il dispositivo come compare dentro un contratto o un intervento: senza note e timestamp. */
export type LinkedDeviceDto = Pick<CustomerDeviceDto, "id" | "type" | "name" | "serialNumber" | "model">;

export type IssueDto = {
    id: number;
    description: string;
    createdAt: string;
    updatedAt: string | null;
};

export type InterventionType = "material_delivery" | "customer_site" | "remote" | "lab";

export type InterventionStatus = "scheduled" | "completed";

/**
 * Come si è chiuso un intervento (0054): pagato sul posto, da fatturare, fatturato, non dovuto o
 * coperto dal contratto. Un intervento aperto non ha chiusura (`null`).
 */
export type InterventionSettlement = "paid" | "to_invoice" | "invoiced" | "not_due" | "contract";

export type InterventionDto = {
    id: number;
    type: InterventionType;
    /** Assente finché l'intervento è solo scheduled: il lavoro non è ancora stato svolto. */
    description: string | null;
    status: InterventionStatus;
    /** Come si è pagato: contanti, carta, oppure `non_paid` ("con la fattura" se da fatturare). */
    paymentMethod: PaymentMethod;
    /** La chiusura: `null` vuol dire aperto. Vedi `getInterventionRowColor`. */
    settlement: InterventionSettlement | null;
    /** Numero e data (YYYY-MM-DD) della fattura: ci sono solo su un intervento fatturato. */
    invoiceNumber: string | null;
    invoiceDate: string | null;
    interventionDate: string;
    startTime: string | null;
    endTime: string | null;
    customerId: number;
    /** `null` solo su un intervento in laboratorio ancora aperto: il collaboratore serve alla chiusura. */
    collaboratorId: number | null;
    /** Il contratto di assistenza a cui sono imputate le ore dell'intervento, se c'è. */
    contractId: number | null;
    customer: string;
    customerPhone: string | null;
    collaborator: string | null;
    /** Il prezzo dell'intervento (senza il compenso del tecnico esterno); `null` se non c'è. */
    price: number | null;
    /** Il testo libero del problema (nel laboratorio, solo con il difetto «Altro»). */
    problem: string | null;
    // I campi del laboratorio (tipo `lab`): `null` / `false` sugli altri tipi.
    deviceId: number | null;
    /** Il dispositivo del catalogo (non quello del cliente). */
    device: string | null;
    issueId: number | null;
    issue: string | null;
    password: string | null;
    dataBackup: boolean;
    charger: boolean;
    alerted: boolean;
    pickedUp: boolean;
    technicianId: number | null;
    technicianName: string | null;
    technicianPrice: number | null;
    /** Prezzo più compenso del tecnico esterno: `null` se non c'è né l'uno né l'altro. */
    totalPrice: number | null;
    createdAt: string;
    updatedAt: string | null;
};

export type ProviderDto = {
    id: number;
    providerName: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    phoneNumber: string;
    /** Il logo dei PDF dei contratti (data URL); `null` per i fornitori nati prima che fosse richiesto. */
    logoDataUrl: string | null;
    createdAt: string;
    updatedAt: string | null;
};

export type ContractType = "assistance" | "rental";

/** Lo stato salvato: quello che si sceglie nel modulo. */
export type ContractStatus = "draft" | "active" | "cancelled";

/** Lo stato "reale": un contratto `active` oltre la fine è `expired`, calcolato dal server. */
export type ContractEffectiveStatus = ContractStatus | "expired";

/**
 * Le chiavi dei pacchetti di assistenza: quelle del listino (lo serve `GET /contracts/packages`) e
 * `custom`, il pacchetto personalizzato i cui dati li sceglie l'utente (card 95).
 */
export type AssistancePackage =
    | "remote_20"
    | "remote_40"
    | "ready_20"
    | "ready_40"
    | "ready_60"
    | "support_base"
    | "support_plus"
    | "firewall"
    | "custom";

/** I tipi di intervento che un pacchetto può coprire: la consegna di materiale non è assistenza. */
export type CoverableInterventionType = "remote" | "customer_site" | "lab";

/** `month`: le ore valgono per mese di calendario; `contract`: per tutta la durata (12 mesi). */
export type AssistancePeriod = "month" | "contract";

/** Una voce del listino, come la serve il backend. Il prezzo è IVA esclusa, in centesimi. */
export type ContractPackageDto = {
    key: AssistancePackage;
    name: string;
    /** `null` = ore illimitate (il firewall): niente monte ore, interventi coperti senza limite. */
    includedHours: number | null;
    /** Al mese per `month`, unico per tutto il contratto per `contract`. */
    priceCents: number;
    period: AssistancePeriod;
    /** 1 = la più alta. */
    priority: number;
    typology: string;
};

/** Il pacchetto di un contratto: ore e prezzo sono la copia fatta alla scelta del pacchetto. */
export type ContractAssistanceDto = Omit<ContractPackageDto, "key"> & {
    package: AssistancePackage;
    /** I tipi di intervento che consumano le ore: dal listino, o scelti per il personalizzato. */
    coveredInterventionTypes: CoverableInterventionType[];
};

/** Le ore di un contratto di assistenza: del mese corrente o, per il Supporto, di tutto il contratto. */
export type ContractHoursDto = {
    period: AssistancePeriod;
    /** "AAAA-MM"; `null` per il periodo `contract`. */
    month: string | null;
    /** Nel mese, o sul totale del contratto per il periodo `contract`. */
    usedHours: number;
    /** `null` = ore illimitate. */
    includedHours: number | null;
    /** Negativo se si è oltre il pacchetto; `null` se le ore sono illimitate. */
    remainingHours: number | null;
};

export type ContractMonthlyHoursDto = {
    month: string;
    usedHours: number;
};

export type ContractDto = {
    id: number;
    type: ContractType;
    status: ContractStatus;
    effectiveStatus: ContractEffectiveStatus;
    /** Durata in mesi, da 1 a 120. */
    termMonths: number;
    /** Ogni quanti mesi si fattura: solo per il noleggio. */
    billingMonths: number | null;
    /** I dispositivi del cliente coperti dal contratto, per nome: zero o più. */
    devices: LinkedDeviceDto[];
    note: string | null;
    startDate: string;
    endDate: string;
    customerId: number;
    customerName: string;
    providerId: number;
    providerName: string;
    assistance: ContractAssistanceDto | null;
    /** Solo da `GET /contracts/:id` e solo per l'assistenza: altrove assenti. */
    hours?: ContractHoursDto | null;
    monthlyHours?: ContractMonthlyHoursDto[];
    /**
     * Solo da `GET /contracts/:id` (YYYY-MM-DD): la prossima fatturazione di un noleggio attivo,
     * la stessa data dell'avviso al fornitore; null se non è attivo o non ha altre scadenze.
     */
    nextBillingDate?: string | null;
    /** Il contratto firmato caricato a mano (PDF), senza il file: null finché non c'è. */
    signedContract: SignedContractDto | null;
    createdAt: string;
    updatedAt: string | null;
};

export type SignedContractDto = {
    fileName: string;
    sizeBytes: number;
    uploadedAt: string;
};

/**
 * Una voce della lista condivisa «Da acquistare». Quando `removedAt` è valorizzato la voce è stata
 * tolta dalla lista e sta nello storico, finché la pulizia automatica non la cancella.
 */
export type PurchaseItemDto = {
    id: number;
    material: string;
    quantity: number;
    note: string | null;
    customerId: number | null;
    /** Nome e cognome del cliente, se la voce ne ha uno. */
    customer: string | null;
    createdByUserId: number | null;
    /** Lo username di chi l'ha aggiunta; `null` se l'utente è stato eliminato. */
    createdBy: string | null;
    removedAt: string | null;
    removedByUserId: number | null;
    removedBy: string | null;
    createdAt: string;
    updatedAt: string | null;
};

export type CashMovementKind = "intervention" | "deposit" | "withdrawal";

/**
 * Un movimento della cassa dei contanti. Gli interventi pagati in contanti (laboratorio compreso)
 * entrano da soli (`interventionId` valorizzato, `reason` vuota); aggiunte e prelievi sono manuali, con
 * una motivazione obbligatoria. `balance` è il saldo dopo questo movimento, calcolato dal server su
 * tutti i movimenti: resta giusto anche quando la lista è filtrata.
 */
export type CashMovementDto = {
    id: number;
    kind: CashMovementKind;
    /** In euro, sempre positivo: il verso lo dà `kind`. */
    amount: number;
    occurredAt: string;
    reason: string | null;
    interventionId: number | null;
    customer: string | null;
    description: string | null;
    createdBy: string | null;
    balance: number;
    createdAt: string;
    updatedAt: string | null;
};

export type CashSummaryTotalDto = { amount: number; count: number };

export type CashSummaryDto = {
    /** I contanti presenti oggi, dopo tutti i movimenti. */
    balance: number;
    openingBalance: number;
    closingBalance: number;
    totals: Record<CashMovementKind, CashSummaryTotalDto>;
};
