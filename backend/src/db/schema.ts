// Il class diagram dello schema è `docs/diagrams/class-diagram.drawio`, generato da
// `scripts/dev/generate-class-diagram.py`: a ogni modifica di questo file (tabelle, colonne,
// vincoli, valori degli enum) si aggiorna il generatore e si rigenera il diagramma, nello stesso
// commit della migration.
import {
    integer,
    pgTable,
    varchar,
    boolean,
    timestamp,
    date,
    time,
    text,
    primaryKey,
    index,
    uniqueIndex,
    check,
    unique,
    foreignKey,
    jsonb,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const timestamps = {
    // Scritto da drizzle a ogni `update()` delle tabelle che usano questi campi. Prima lo
    // impostavano a mano due query su sette (collaboratore, intervento): clienti,
    // tecnici, dispositivi e difetti lo lasciavano NULL per sempre. Il `default` NULL serve
    // all'inserimento: senza, drizzle chiamerebbe anche lì `$onUpdate`, e un intervento appena
    // creato mostrerebbe in scheda una "Ultima modifica" che non c'è stata.
    updated_at: timestamp()
        .default(sql`null`)
        .$onUpdate(() => new Date()),
    created_at: timestamp().defaultNow().notNull(),
};

const userFields = {
    firstName: varchar("first_name", { length: 255 }).notNull(),
    lastName: varchar("last_name", { length: 255 }),
    phoneNumber: varchar("phone_number", { length: 20 }),
};

// Privato o azienda: l'azienda ha una ragione sociale e un solo referente, che sta nelle colonne
// nome, cognome e telefono di sempre. Vedi la migration 0056_customer_kind.
export const customerKinds = ["private", "company"] as const;
export type CustomerKind = (typeof customerKinds)[number];

/**
 * I metodi di pagamento di un intervento (e di un laboratorio, che dalla 0066 è un intervento): la
 * lista vive qui una volta sola, con il tipo della colonna. `$type` cambia solo il tipo TS della
 * colonna (nessun vincolo SQL in più: resta un `varchar`), così chi la legge da una query ottiene
 * già l'unione, senza cast.
 */
export const paymentMethods = ["non_paid", "cash", "card"] as const;
export type PaymentMethod = (typeof paymentMethods)[number];

export const customerTable = pgTable(
    "customer",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        ...userFields,
        // Ridefinito dopo lo spread: solo per il cliente il primo telefono è obbligatorio (va
        // contattato per forza), non per collaboratore e tecnico, che condividono `userFields`
        // con la versione facoltativa. Il secondo resta sempre facoltativo. Vedi CHANGELOG
        // 2026-09-23.
        // Anche il nome è ridefinito: obbligatorio solo per il privato (vedi `customer_first_name_check`),
        // mentre il referente di un'azienda può non averlo.
        firstName: varchar("first_name", { length: 255 }),
        phoneNumber: varchar("phone_number", { length: 20 }).notNull(),
        phoneNumberSecondary: varchar("phone_number_secondary", { length: 20 }),
        email: varchar("email", { length: 255 }),
        city: varchar("city", { length: 255 }),
        kind: varchar("kind", { length: 20 }).$type<CustomerKind>().notNull().default("private"),
        companyName: varchar("company_name", { length: 255 }),
        ...timestamps,
    },
    (table) => [
        // La ragione sociale c'è se e solo se il cliente è un'azienda: la regola sta nel database
        // perché non dipenda da quale form o rotta ha scritto la riga.
        check("customer_kind_check", sql`${table.kind} IN ('private', 'company')`),
        check(
            "customer_first_name_check",
            sql`${table.kind} = 'company' OR (${table.firstName} IS NOT NULL AND btrim(${table.firstName}) <> '')`
        ),
        check(
            "customer_company_name_check",
            sql`(${table.kind} = 'company') = (${table.companyName} IS NOT NULL AND btrim(${table.companyName}) <> '')`
        ),
        index("customer_company_name_trgm_idx").using("gin", sql`${table.companyName} gin_trgm_ops`),
        index("customer_company_name_unaccent_trgm_idx").using(
            "gin",
            sql`immutable_unaccent(${table.companyName}) gin_trgm_ops`
        ),
        index("customer_first_name_trgm_idx").using("gin", sql`${table.firstName} gin_trgm_ops`),
        index("customer_last_name_trgm_idx").using("gin", sql`${table.lastName} gin_trgm_ops`),
        index("customer_phone_number_trgm_idx").using("gin", sql`${table.phoneNumber} gin_trgm_ops`),
        index("customer_phone_number_secondary_trgm_idx").using("gin", sql`${table.phoneNumberSecondary} gin_trgm_ops`),
        index("customer_email_trgm_idx").using("gin", sql`${table.email} gin_trgm_ops`),
        index("customer_city_trgm_idx").using("gin", sql`${table.city} gin_trgm_ops`),
        index("customer_created_at_idx").on(table.created_at),
        // Ricerca insensibile agli accenti (nome, cognome, città): vedi la migration
        // 0034_customer_search_unaccent per `immutable_unaccent`, il wrapper IMMUTABLE attorno a
        // `unaccent()` necessario perché quest'ultima è STABLE e non è ammessa in un'espressione
        // di indice.
        index("customer_first_name_unaccent_trgm_idx").using(
            "gin",
            sql`immutable_unaccent(${table.firstName}) gin_trgm_ops`
        ),
        index("customer_last_name_unaccent_trgm_idx").using(
            "gin",
            sql`immutable_unaccent(${table.lastName}) gin_trgm_ops`
        ),
        index("customer_city_unaccent_trgm_idx").using("gin", sql`immutable_unaccent(${table.city}) gin_trgm_ops`),
    ]
);

export const collaboratorTable = pgTable(
    "collaborator",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        ...userFields,
        ...timestamps,
    },
    (table) => [
        index("collaborator_first_name_trgm_idx").using("gin", sql`${table.firstName} gin_trgm_ops`),
        index("collaborator_last_name_trgm_idx").using("gin", sql`${table.lastName} gin_trgm_ops`),
        index("collaborator_phone_number_trgm_idx").using("gin", sql`${table.phoneNumber} gin_trgm_ops`),
    ]
);

export const technicianTable = pgTable(
    "technician",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        ...userFields,
        vatNumber: varchar("vat_number", { length: 20 }).unique(),
        ...timestamps,
    },
    (table) => [
        index("technician_first_name_trgm_idx").using("gin", sql`${table.firstName} gin_trgm_ops`),
        index("technician_last_name_trgm_idx").using("gin", sql`${table.lastName} gin_trgm_ops`),
        index("technician_phone_number_trgm_idx").using("gin", sql`${table.phoneNumber} gin_trgm_ops`),
        index("technician_vat_number_trgm_idx").using("gin", sql`${table.vatNumber} gin_trgm_ops`),
    ]
);

export const deviceTable = pgTable(
    "device",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        name: varchar("name", { length: 255 }).notNull(),
        ...timestamps,
    },
    (table) => [
        // Senza maiuscole: altrimenti "iPhone 13" e "iphone 13" convivrebbero come due voci
        // distinte nel catalogo, cosa che il vincolo di Postgres di per sé non impedisce.
        uniqueIndex("device_name_lower_idx").on(sql`lower(${table.name})`),
        index("device_name_trgm_idx").using("gin", sql`${table.name} gin_trgm_ops`),
        index("device_created_at_idx").on(table.created_at),
    ]
);

export const IssueTable = pgTable(
    "issue",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        description: varchar("description", { length: 255 }).notNull(),
        ...timestamps,
    },
    (table) => [
        // Stessa ragione del catalogo dispositivi: senza questo, "Altro" e "altro" potrebbero
        // convivere, e la protezione di `issueCatalog.ts` sulla voce generica presume che non accada.
        uniqueIndex("issue_description_lower_idx").on(sql`lower(${table.description})`),
        index("issue_description_trgm_idx").using("gin", sql`${table.description} gin_trgm_ops`),
    ]
);

export const userTable = pgTable(
    "user",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        username: varchar("username", { length: 50 }).notNull().unique(),
        passwordHash: varchar("password_hash", { length: 255 }).notNull(),
        mustChangePassword: boolean("must_change_password").notNull().default(false),
        active: boolean("active").notNull().default(true),
        // Segreto TOTP cifrato con `secretCrypto` (payload `iv:tag:dati`), come la password
        // SMTP e quella del NAS: chi legge il database non ottiene un secondo fattore
        // funzionante.
        totpSecret: varchar("totp_secret", { length: 255 }),
        /** La 2FA è attiva solo se valorizzato: un segreto generato e mai confermato non conta. */
        totpConfirmedAt: timestamp("totp_confirmed_at"),
        /** Ultimo passo temporale accettato, perché ogni codice entri una volta sola. */
        totpLastStep: integer("totp_last_step"),
        /**
         * Etichette (`describeUserAgent`, es. "Chrome su Windows") dei dispositivi già visti per
         * questo utente, come array JSON. Serve solo a riconoscere un accesso da un dispositivo
         * mai usato prima e avvisare l'email del laboratorio (vedi `authManager.notifyNewDevice`);
         * non entra in nessuna decisione di sicurezza, come `session.user_agent` da cui nasce.
         * NULL equivale ad array vuoto: nessun dispositivo ancora noto.
         */
        knownDeviceLabels: text("known_device_labels"),
        /**
         * Il collaboratore che è la stessa persona di questo account (per "I miei interventi" e per il
         * collaboratore precompilato nei nuovi interventi). Non UNIQUE: lo stesso collaboratore può
         * stare su più account (migrazione 0061), ogni account ne ha al più uno. NULL = non
         * collegato. Se il collaboratore viene eliminato il collegamento si scioglie (SET NULL) invece
         * di bloccare l'eliminazione.
         */
        collaboratorId: integer("collaborator_id").references(() => collaboratorTable.id, { onDelete: "set null" }),
        /**
         * Preferenze dell'interfaccia (tema, vista, colonne...) sincronizzate fra i dispositivi
         * dell'utente. Solo chiavi in whitelist (`services/userPreferences.ts`); mai in `PublicUser`.
         */
        preferences: jsonb("preferences").$type<Record<string, string>>().notNull().default({}),
        ...timestamps,
    },
    (table) => [index("user_collaborator_id_idx").on(table.collaboratorId)]
);

export const sessionTable = pgTable(
    "session",
    {
        // sha256 del token consegnato nel cookie, mai il token stesso: una copia del
        // database (per esempio un archivio di backup) non deve permettere di riusare le
        // sessioni aperte. 64 caratteri esatti, quanti ne occupa l'hash in esadecimale.
        tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
        userId: integer("user_id")
            .notNull()
            .references(() => userTable.id, { onDelete: "cascade" }),
        expiresAt: timestamp("expires_at").notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
        /**
         * Ultima richiesta autenticata fatta con questo token. Senza, l'elenco delle sessioni
         * non distingueva quella in uso da quella aperta giorni fa su un browser mai più
         * riaperto: entrambe risultavano "attive" fino alla scadenza. Aggiornato al massimo
         * una volta ogni `sessionTouchIntervalMs` (vedi authManager), per non trasformare
         * ogni richiesta in una scrittura.
         */
        lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
        /**
         * L'header `User-Agent` del login, grezzo: `describeUserAgent` lo traduce in
         * "Chrome su Windows" a ogni lettura, così migliorare le regole migliora anche le
         * sessioni già aperte. Nullable perché le sessioni nate prima non l'hanno.
         */
        userAgent: varchar("user_agent", { length: 255 }),
        /**
         * sha256 dell'identificativo del dispositivo (cookie `__Host-device`, vedi
         * `requireAuth`), con cui la sessione ritrova il nome dato al dispositivo in
         * `user_device`. Solo l'hash, come per il token. Nullable: le sessioni nate prima non
         * l'hanno, e senza il cookie (bloccato, o cancellato) resta NULL.
         */
        deviceHash: varchar("device_hash", { length: 64 }),
    },
    (table) => [index("session_user_id_idx").on(table.userId)]
);

/**
 * Il nome che una persona ha dato a un dispositivo ("Portatile del banco"), per distinguere
 * due macchine uguali nell'elenco delle sessioni. Sopravvive ai login perché non sta sulla
 * sessione ma sul dispositivo, che il browser ricorda con un cookie di lunga durata.
 *
 * Una riga esiste solo se il dispositivo ha un nome: senza nome non si scrive niente, e
 * cancellare il nome cancella la riga. Non è un dato di sicurezza: il cookie lo può
 * cancellare o spostare chiunque, e in quel caso il dispositivo risulta semplicemente nuovo.
 */
export const userDeviceTable = pgTable(
    "user_device",
    {
        userId: integer("user_id")
            .notNull()
            .references(() => userTable.id, { onDelete: "cascade" }),
        deviceHash: varchar("device_hash", { length: 64 }).notNull(),
        name: varchar("name", { length: 60 }).notNull(),
        ...timestamps,
    },
    (table) => [primaryKey({ columns: [table.userId, table.deviceHash] })]
);

/**
 * Codici di recupero della 2FA: monouso, otto per utente, rigenerabili in blocco.
 *
 * Solo lo sha256, mai il codice: stesso ragionamento dei token di sessione qui sopra.
 * L'unico indice è quello unico su (utente, hash) — serve alla ricerca del codice
 * presentato al login, che parte sempre dall'utente già identificato dalla password, e
 * impedisce due codici uguali nello stesso blocco.
 */
export const userRecoveryCodeTable = pgTable(
    "user_recovery_code",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        userId: integer("user_id")
            .notNull()
            .references(() => userTable.id, { onDelete: "cascade" }),
        codeHash: varchar("code_hash", { length: 64 }).notNull(),
        usedAt: timestamp("used_at"),
        createdAt: timestamp("created_at").defaultNow().notNull(),
    },
    (table) => [uniqueIndex("user_recovery_code_user_id_code_hash_idx").on(table.userId, table.codeHash)]
);

export const notificationSeverities = ["info", "warning"] as const;

export const notificationTable = pgTable(
    "notification",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        // Identifica l'evento, non la riga: un guasto che si ripete (es. il backup notturno
        // che fallisce ogni notte) aggiorna la riga esistente invece di accumularne una nuova.
        dedupeKey: varchar("dedupe_key", { length: 255 }).notNull().unique(),
        severity: varchar("severity", { length: 20 }).notNull().default("info"),
        title: varchar("title", { length: 255 }).notNull(),
        message: text("message"),
        /** Rotta dell'app aperta cliccando la notifica. */
        link: varchar("link", { length: 512 }),
        occurrences: integer("occurrences").notNull().default(1),
        lastOccurredAt: timestamp("last_occurred_at").defaultNow().notNull(),
        // Chiusura condivisa: chi legge la notifica la chiude per tutti.
        dismissedAt: timestamp("dismissed_at"),
        ...timestamps,
    },
    (table) => [index("notification_last_occurred_at_idx").on(table.lastOccurredAt)]
);

/** Chi riceve: l'indirizzo degli avvisi del laboratorio, il fornitore di un contratto, un cliente. */
export const emailKinds = ["alert", "provider", "customer"] as const;
export type EmailKind = (typeof emailKinds)[number];

/**
 * Le email partite dall'app, riuscite o no (`error` valorizzato). Si tengono 90 giorni, vedi
 * `services/emailManager.ts`.
 */
export const emailLogTable = pgTable(
    "email_log",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        kind: varchar("kind", { length: 20 }).$type<EmailKind>().notNull(),
        recipient: text("recipient").notNull(),
        subject: text("subject").notNull(),
        /**
         * Il testo, per poterla reinviare. Mai per i clienti: quelle email portano un PDF, che può
         * contenere la password del dispositivo, e si reinviano dalla scheda.
         */
        body: text("body"),
        error: text("error"),
        /** Rotta dell'app della scheda a cui si riferisce. */
        link: varchar("link", { length: 512 }),
        sentAt: timestamp("sent_at").defaultNow().notNull(),
    },
    (table) => [
        index("email_log_sent_at_idx").on(table.sentAt),
        check("email_log_kind_check", sql`${table.kind} IN ('alert', 'provider', 'customer')`),
        check("email_log_customer_body_check", sql`${table.kind} <> 'customer' OR ${table.body} IS NULL`),
    ]
);

/**
 * Contratti fra un cliente del laboratorio e un fornitore. Due specializzazioni disgiunte e
 * totali: `assistance` (pacchetti di ore) e `rental` (noleggio, senza dati propri per
 * ora). Come per `paymentMethods`, le liste dei valori vivono qui una volta sola, con il
 * tipo della colonna: rotte, query e frontend le leggono da qui.
 */
export const contractTypes = ["assistance", "rental"] as const;
export const contractStoredStatuses = ["draft", "active", "cancelled"] as const;
/**
 * Lo stato che vede l'utente: a quelli salvati si aggiunge `expired`, che nel database non
 * esiste mai. Un contratto `active` la cui data di fine è passata risulta scaduto al momento
 * della lettura (vedi `db/queries/contract.ts`), così nessun cron deve riscrivere lo stato.
 */
export const contractStatuses = [...contractStoredStatuses, "expired"] as const;
export type ContractType = (typeof contractTypes)[number];
type ContractStoredStatus = (typeof contractStoredStatuses)[number];
export type ContractStatus = (typeof contractStatuses)[number];

/** Durata del contratto, in mesi interi: da qui la data di fine (`start_date + N mesi`). */
export const contractTermMonthsRange = { min: 1, max: 120 } as const;

/**
 * Le chiavi dei pacchetti di assistenza; nome, ore, prezzo e il resto stanno nel listino
 * `services/assistancePackages.ts`, che è l'unica fonte. Il CHECK `assistance_package_check`
 * ripete solo questa lista di chiavi.
 */
export const assistancePackageKeys = [
    "remote_20",
    "remote_40",
    "ready_20",
    "ready_40",
    "ready_60",
    "support_base",
    "support_plus",
    "firewall",
    // Pacchetto personalizzato (card 95): nome, ore, prezzo, durata, priorità, tipologia e
    // interventi coperti li sceglie l'utente e stanno sulla riga `assistance`, non nel listino.
    "custom",
] as const;
export type AssistancePackage = (typeof assistancePackageKeys)[number];

/** Limiti dei campi del pacchetto personalizzato, ripetuti dai CHECK e dalla validazione della rotta. */
export const customPackageLimits = { typologyMax: 500, priorityMin: 1, priorityMax: 4 } as const;

export type AssistanceAlertKind = "warning" | "exhausted";

export const providerTable = pgTable(
    "provider",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        providerName: varchar("provider_name", { length: 255 }).notNull(),
        firstName: varchar("first_name", { length: 255 }),
        lastName: varchar("last_name", { length: 255 }),
        email: varchar("email", { length: 255 }).notNull().unique(),
        phoneNumber: varchar("phone_number", { length: 20 }).notNull().unique(),
        /**
         * Il logo che compare nei PDF dei contratti, come data URL (PNG o JPEG, ridotto dal browser).
         * Obbligatorio per chi lo crea ora, ma NULL per i fornitori nati prima: il PDF allora lo omette.
         */
        logoDataUrl: text("logo_data_url"),
        ...timestamps,
    },
    (table) => [
        // Senza maiuscole, come il catalogo dispositivi: "Acme" e "ACME" sono lo stesso fornitore.
        uniqueIndex("provider_provider_name_lower_idx").on(sql`lower(${table.providerName})`),
        index("provider_provider_name_trgm_idx").using("gin", sql`${table.providerName} gin_trgm_ops`),
        index("provider_email_trgm_idx").using("gin", sql`${table.email} gin_trgm_ops`),
        index("provider_phone_number_trgm_idx").using("gin", sql`${table.phoneNumber} gin_trgm_ops`),
    ]
);

export const customerDeviceTypes = [
    "pc_desktop",
    "notebook",
    "server",
    "nas",
    "printer",
    "copier",
    "firewall",
    "cash_register",
] as const;
export type CustomerDeviceType = (typeof customerDeviceTypes)[number];

/**
 * Un dispositivo del cliente, inserito a mano: diverso da `device`, che è il catalogo condiviso
 * dei modelli usato solo dai report. Qui ogni riga è un apparecchio vero, di un cliente, col suo
 * numero di serie. Il tipo è un `varchar` con CHECK come gli altri valori ammessi dello schema.
 */
export const customerDeviceTable = pgTable(
    "customer_device",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        type: varchar("type", { length: 20 }).$type<CustomerDeviceType>().notNull(),
        name: varchar("name", { length: 255 }).notNull(),
        // Facoltativo (0068): l'indice unico qui sotto non conta i NULL, quindi più dispositivi
        // dello stesso cliente possono restare senza seriale.
        serialNumber: varchar("serial_number", { length: 255 }),
        /** Marca e modello, facoltativi. */
        model: varchar("model", { length: 255 }),
        /** Il giorno in cui è stato installato dal cliente, facoltativo (0072). */
        installDate: date("install_date"),
        note: text("note"),
        ...timestamps,
        customerId: integer("customer_id")
            .notNull()
            .references(() => customerTable.id),
    },
    (table) => [
        index("customer_device_customer_id_idx").on(table.customerId),
        // Lo stesso numero di serie non si inserisce due volte per lo stesso cliente (senza
        // maiuscole); due clienti diversi possono avere seriali uguali (apparecchi di serie).
        uniqueIndex("customer_device_customer_serial_lower_idx").on(
            table.customerId,
            sql`lower(${table.serialNumber})`
        ),
        index("customer_device_name_trgm_idx").using("gin", sql`${table.name} gin_trgm_ops`),
        index("customer_device_serial_number_trgm_idx").using("gin", sql`${table.serialNumber} gin_trgm_ops`),
        // Bersaglio delle chiavi composte (customer_id, id): ridondante con la chiave primaria, ma
        // Postgres vuole un vincolo di unicità esatto sulle colonne referenziate.
        unique("customer_device_customer_id_id_unique").on(table.customerId, table.id),
        check(
            "customer_device_type_check",
            sql`${table.type} IN ('pc_desktop', 'notebook', 'server', 'nas', 'printer', 'copier', 'firewall', 'cash_register')`
        ),
    ]
);

/**
 * La lista condivisa «Da acquistare»: i materiali da comprare. Togliere una voce dalla lista non la
 * cancella: valorizza `removed_at` (e `removed_by_user_id`), così resta nello storico e si può
 * rimettere in lista; un job orario cancella davvero le voci tolte da più di N giorni
 * (`services/purchaseRetention.ts`). Le FK verso `user` sono SET NULL: eliminare un utente non
 * deve essere bloccato da una voce che ha aggiunto o tolto.
 */
export const purchaseItemTable = pgTable(
    "purchase_item",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        material: varchar("material", { length: 255 }).notNull(),
        quantity: integer("quantity").notNull().default(1),
        note: text("note"),
        customerId: integer("customer_id").references(() => customerTable.id),
        createdByUserId: integer("created_by_user_id").references(() => userTable.id, { onDelete: "set null" }),
        removedAt: timestamp("removed_at", { withTimezone: true }),
        removedByUserId: integer("removed_by_user_id").references(() => userTable.id, { onDelete: "set null" }),
        ...timestamps,
    },
    (table) => [
        index("purchase_item_customer_id_idx").on(table.customerId),
        index("purchase_item_removed_at_idx").on(table.removedAt),
        check("purchase_item_quantity_check", sql`${table.quantity} > 0`),
        check("purchase_item_material_check", sql`length(trim(${table.material})) > 0`),
    ]
);

// I movimenti di cassa: gli interventi pagati in contanti (laboratorio compreso) entrano da soli (una
// riga per intervento, tolta o aggiornata se cambia), aggiunte e prelievi li scrivono gli utenti.
export const cashMovementKinds = ["intervention", "deposit", "withdrawal"] as const;
export type CashMovementKind = (typeof cashMovementKinds)[number];

/**
 * Il registro di cassa (migration 0062). L'importo è sempre positivo, in centesimi: il segno lo dà
 * il tipo (il prelievo toglie, gli altri aggiungono). Eliminare l'intervento porta via
 * la sua riga (CASCADE); le FK verso `user` sono SET NULL, come in `purchase_item`.
 */
export const cashMovementTable = pgTable(
    "cash_movement",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        kind: varchar("kind", { length: 20 }).$type<CashMovementKind>().notNull(),
        amountCents: integer("amount_cents").notNull(),
        /** Per i movimenti automatici è il momento in cui l'intervento è entrato in cassa. */
        occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
        /** Obbligatoria (non vuota) per aggiunte e prelievi, NULL per i movimenti automatici. */
        reason: text("reason"),
        interventionId: integer("intervention_id")
            .unique()
            .references(() => interventionTable.id, { onDelete: "cascade" }),
        createdByUserId: integer("created_by_user_id").references(() => userTable.id, { onDelete: "set null" }),
        ...timestamps,
    },
    (table) => [
        // Un intervento sta in cassa una volta sola: lo garantisce lo UNIQUE su `intervention_id`
        // qui sopra, che è anche l'indice per il join.
        index("cash_movement_occurred_at_idx").on(table.occurredAt, table.id),
        check("cash_movement_kind_check", sql`${table.kind} IN ('intervention', 'deposit', 'withdrawal')`),
        check("cash_movement_amount_check", sql`${table.amountCents} > 0`),
        // Il tipo dice a cosa rimanda: l'intervento a un intervento, aggiunta e prelievo a nessuno.
        check(
            "cash_movement_reference_check",
            sql`(${table.kind} = 'intervention' AND ${table.interventionId} IS NOT NULL)
                OR (${table.kind} IN ('deposit', 'withdrawal') AND ${table.interventionId} IS NULL)`
        ),
        // La motivazione c'è (non vuota) solo per i movimenti manuali.
        check(
            "cash_movement_reason_check",
            sql`(${table.kind} IN ('deposit', 'withdrawal') AND ${table.reason} IS NOT NULL AND length(btrim(${table.reason})) > 0)
                OR (${table.kind} = 'intervention' AND ${table.reason} IS NULL)`
        ),
    ]
);

export const contractTable = pgTable(
    "contract",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        type: varchar("type", { length: 20 }).$type<ContractType>().notNull(),
        // Solo lo stato salvato: `expired` si deriva in lettura, vedi `contractStatuses`.
        status: varchar("status", { length: 20 }).$type<ContractStoredStatus>().notNull().default("draft"),
        /** Mesi di durata, a scelta libera fra `contractTermMonthsRange`; i valori proposti (3, 6, 12, 24) sono solo scorciatoie. */
        termMonths: integer("term_months").notNull(),
        /** Ogni quanti mesi si fattura: solo per il noleggio (NULL per l'assistenza), stessa scala della durata. */
        billingMonths: integer("billing_months"),
        note: text("note"),
        startDate: date("start_date").notNull(),
        ...timestamps,
        customerId: integer("customer_id")
            .notNull()
            .references(() => customerTable.id),
        providerId: integer("provider_id")
            .notNull()
            .references(() => providerTable.id),
    },
    (table) => [
        index("contract_customer_id_idx").on(table.customerId),
        index("contract_provider_id_idx").on(table.providerId),
        index("contract_start_date_idx").on(table.startDate),
        index("contract_created_at_idx").on(table.created_at),
        // Bersagli delle chiavi esterne composte: (id, type) tiene disgiunte le specializzazioni
        // (vedi `assistanceTable`), (customer_id, id) obbliga l'intervento a un contratto dello
        // stesso cliente. Sono ridondanti con la chiave primaria, ma Postgres vuole un vincolo
        // di unicità esatto sulle colonne referenziate.
        unique("contract_id_type_unique").on(table.id, table.type),
        unique("contract_customer_id_id_unique").on(table.customerId, table.id),
        check("contract_type_check", sql`${table.type} IN ('assistance', 'rental')`),
        check("contract_status_check", sql`${table.status} IN ('draft', 'active', 'cancelled')`),
        check("contract_term_months_check", sql`${table.termMonths} BETWEEN 1 AND 120`),
        // Il periodo di fatturazione c'è se e solo se il contratto è un noleggio.
        check(
            "contract_billing_months_check",
            sql`(${table.type} = 'rental') = (${table.billingMonths} IS NOT NULL) AND (${table.billingMonths} IS NULL OR ${table.billingMonths} BETWEEN 1 AND 120)`
        ),
    ]
);

/**
 * I dispositivi coperti da un contratto: zero o più, tutti dello stesso cliente del contratto.
 * Le due chiavi composte con `customer_id` lo garantiscono dal database. Eliminare il contratto
 * porta via i collegamenti (cascata); eliminare un dispositivo ancora collegato è rifiutato.
 */
export const contractDeviceTable = pgTable(
    "contract_device",
    {
        contractId: integer("contract_id").notNull(),
        customerDeviceId: integer("customer_device_id").notNull(),
        customerId: integer("customer_id").notNull(),
    },
    (table) => [
        primaryKey({ columns: [table.contractId, table.customerDeviceId] }),
        foreignKey({
            name: "contract_device_contract_fk",
            columns: [table.customerId, table.contractId],
            foreignColumns: [contractTable.customerId, contractTable.id],
        }).onDelete("cascade"),
        foreignKey({
            name: "contract_device_customer_device_fk",
            columns: [table.customerId, table.customerDeviceId],
            foreignColumns: [customerDeviceTable.customerId, customerDeviceTable.id],
        }),
        index("contract_device_customer_device_id_idx").on(table.customerDeviceId),
    ]
);

/**
 * Specializzazione "assistenza" del contratto. La disgiunzione sta nel database: `contract_type`
 * vale sempre 'assistance' e la chiave esterna composta (contract_id, contract_type) punta a
 * `contract(id, type)`, quindi una riga qui può appartenere solo a un contratto di assistenza.
 *
 * La totalità (ogni contratto di assistenza ha la sua riga) NON è garantita da SQL: la rotta
 * crea contratto e riga nella stessa transazione (`routes/contracts.ts`).
 */
export const assistanceTable = pgTable(
    "assistance",
    {
        contractId: integer("contract_id").primaryKey(),
        contractType: varchar("contract_type", { length: 20 }).notNull().default("assistance"),
        package: varchar("package", { length: 20 }).$type<AssistancePackage>().notNull(),
        /**
         * Ore del pacchetto (per tutto il contratto di 12 mesi; fino al 2026-12-03 Remota e Ready le
         * contavano al mese) e
         * prezzo IVA esclusa in centesimi: una copia (snapshot) del listino presa alla creazione e a
         * ogni cambio di pacchetto, la scrive il server. Nessun CHECK le lega al pacchetto, così un
         * listino futuro non rende invalidi i contratti già firmati. `null` = ore illimitate (pacchetto
         * firewall): il server ce lo scrive dal listino, nessun CHECK lega il null al pacchetto.
         */
        includedHours: integer("included_hours"),
        priceCents: integer("price_cents").notNull(),
        /**
         * Solo per il pacchetto `custom` (e obbligatori lì, tranne la tipologia; CHECK
         * `assistance_custom_check`): quello che per gli altri pacchetti dice il listino. È una tantum,
         * sta solo su questo contratto, e non ha un nome: si chiama sempre «Personalizzato». La durata è `contract.term_months`, libera.
         * Gli interventi coperti sono valori di `interventionTypes`, senza la consegna di materiale.
         */
        customPriority: integer("custom_priority"),
        customTypology: varchar("custom_typology", { length: 500 }),
        customCoveredTypes: varchar("custom_covered_types", { length: 20 }).array().$type<InterventionType[]>(),
        ...timestamps,
    },
    (table) => [
        foreignKey({
            name: "assistance_contract_fk",
            columns: [table.contractId, table.contractType],
            foreignColumns: [contractTable.id, contractTable.type],
        }).onDelete("cascade"),
        check("assistance_contract_type_check", sql`${table.contractType} = 'assistance'`),
        check(
            "assistance_package_check",
            sql`${table.package} IN ('remote_20', 'remote_40', 'ready_20', 'ready_40', 'ready_60', 'support_base', 'support_plus', 'firewall', 'custom')`
        ),
        // I dati personalizzati ci sono se e solo se il pacchetto è `custom`; la tipologia è facoltativa.
        // Nessun nome: il pacchetto personalizzato si chiama sempre «Personalizzato».
        check(
            "assistance_custom_check",
            sql`(${table.package} = 'custom' AND ${table.customPriority} IS NOT NULL AND ${table.customCoveredTypes} IS NOT NULL
                AND ${table.customPriority} BETWEEN 1 AND 4
                AND cardinality(${table.customCoveredTypes}) > 0
                AND ${table.customCoveredTypes} <@ ARRAY['remote', 'customer_site', 'lab']::varchar[])
            OR (${table.package} <> 'custom' AND ${table.customPriority} IS NULL
                AND ${table.customTypology} IS NULL AND ${table.customCoveredTypes} IS NULL)`
        ),
        check("assistance_included_hours_check", sql`${table.includedHours} IS NULL OR ${table.includedHours} > 0`),
        check("assistance_price_cents_check", sql`${table.priceCents} > 0`),
    ]
);

/** Dimensione massima del contratto firmato caricato: una scansione in PDF ci sta con margine. */
export const signedContractMaxBytes = 15 * 1024 * 1024;

/**
 * Il contratto firmato dal cliente, caricato a mano come PDF: uno per contratto (la chiave
 * primaria è anche la chiave esterna), sostituibile ed eliminabile. Qui ci sono solo i dati del
 * file: il PDF sta in `data/signed-contracts/<contract_id>.pdf` (`services/signedContractFiles.ts`),
 * per non far crescere il database con i documenti. La cartella è nei backup (`backupFiles.ts`).
 */
export const signedContractTable = pgTable(
    "signed_contract",
    {
        contractId: integer("contract_id")
            .primaryKey()
            .references(() => contractTable.id, { onDelete: "cascade" }),
        /** Il nome del file come l'ha caricato l'utente, solo per mostrarlo. */
        fileName: varchar("file_name", { length: 255 }).notNull(),
        sizeBytes: integer("size_bytes").notNull(),
        uploadedAt: timestamp("uploaded_at").defaultNow().notNull(),
    },
    (table) => [check("signed_contract_size_bytes_check", sql`${table.sizeBytes} > 0`)]
);

/** Dimensione massima di un file del cliente: sotto il limite di 100 MB per richiesta di Cloudflare. */
export const customerFileMaxBytes = 99 * 1024 * 1024;

/**
 * Le cartelle dei file di un cliente (carta Trello 102). `parent_id` null è la radice. La chiave
 * esterna composta su (`customer_id`, `parent_id`) impedisce, già nel database, una cartella dentro
 * quella di un altro cliente; quella su `customer_id, id` le serve da destinazione.
 */
export const customerFolderTable = pgTable(
    "customer_folder",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        customerId: integer("customer_id")
            .notNull()
            .references(() => customerTable.id),
        parentId: integer("parent_id"),
        name: varchar("name", { length: 255 }).notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
    },
    (table) => [
        unique("customer_folder_customer_id_id_unique").on(table.customerId, table.id),
        foreignKey({
            name: "customer_folder_parent_fk",
            columns: [table.customerId, table.parentId],
            foreignColumns: [table.customerId, table.id],
        }).onDelete("cascade"),
        // Due cartelle con lo stesso nome nello stesso posto no; la radice ha `parent_id` null.
        uniqueIndex("customer_folder_name_idx").on(
            table.customerId,
            sql`coalesce(${table.parentId}, 0)`,
            sql`lower(${table.name})`
        ),
        index("customer_folder_parent_id_idx").on(table.parentId),
    ]
);

/**
 * I file di un cliente. Come per i contratti firmati, qui ci sono solo i dati: il contenuto sta in
 * `data/customer-files/<id>` (`services/customerFiles.ts`). Un id non cambia mai contenuto
 * ("Sostituisci" crea un file nuovo), così la copia cifrata sul NAS (`nas_copied_at`) non va mai
 * rifatta. Eliminato, il file prende `deleted_at` e sparisce dall'app; la riga resta 30 giorni,
 * il tempo di togliere la sua copia dal NAS.
 */
export const customerFileTable = pgTable(
    "customer_file",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        customerId: integer("customer_id")
            .notNull()
            .references(() => customerTable.id),
        folderId: integer("folder_id"),
        /** Il nome come l'ha caricato l'utente, solo per mostrarlo e per lo scaricamento. */
        fileName: varchar("file_name", { length: 255 }).notNull(),
        sizeBytes: integer("size_bytes").notNull(),
        contentType: varchar("content_type", { length: 255 }),
        uploadedBy: integer("uploaded_by").references(() => userTable.id, { onDelete: "set null" }),
        uploadedAt: timestamp("uploaded_at").defaultNow().notNull(),
        nasCopiedAt: timestamp("nas_copied_at"),
        deletedAt: timestamp("deleted_at"),
    },
    (table) => [
        foreignKey({
            name: "customer_file_folder_fk",
            columns: [table.customerId, table.folderId],
            foreignColumns: [customerFolderTable.customerId, customerFolderTable.id],
        }).onDelete("cascade"),
        check("customer_file_size_bytes_check", sql`${table.sizeBytes} >= 0`),
        // Lo stesso nome nella stessa cartella solo fra i file eliminati.
        uniqueIndex("customer_file_name_idx")
            .on(table.customerId, sql`coalesce(${table.folderId}, 0)`, sql`lower(${table.fileName})`)
            .where(sql`${table.deletedAt} IS NULL`),
        index("customer_file_folder_id_idx").on(table.folderId),
        // La ricerca globale per nome di file, in tutti i clienti (migration 0074).
        index("customer_file_name_unaccent_trgm_idx")
            .using("gin", sql`immutable_unaccent(${table.fileName}) gin_trgm_ops`)
            .where(sql`${table.deletedAt} IS NULL`),
        // La copia sul NAS cerca i file ancora da copiare o da togliere.
        index("customer_file_nas_pending_idx")
            .on(table.id)
            .where(sql`${table.nasCopiedAt} IS NULL AND ${table.deletedAt} IS NULL`),
    ]
);

/**
 * Gli avvisi di ore già inviati, uno per contratto, mese e tipo: la chiave primaria è anche
 * ciò che impedisce di mandare due volte la stessa email.
 */
export const assistanceHoursAlertTable = pgTable(
    "assistance_hours_alert",
    {
        contractId: integer("contract_id")
            .notNull()
            .references(() => assistanceTable.contractId, { onDelete: "cascade" }),
        /** Primo giorno del mese a cui si riferisce l'avviso. */
        month: date("month").notNull(),
        kind: varchar("kind", { length: 20 }).$type<AssistanceAlertKind>().notNull(),
        notifiedAt: timestamp("notified_at").defaultNow().notNull(),
    },
    (table) => [
        primaryKey({ columns: [table.contractId, table.month, table.kind] }),
        check("assistance_hours_alert_kind_check", sql`${table.kind} IN ('warning', 'exhausted')`),
    ]
);

/**
 * Gli avvisi di fatturazione dei noleggi presi in carico (conclusi se `sent_at` è valorizzato),
 * uno per contratto e scadenza: come per
 * `assistance_hours_alert`, la chiave primaria impedisce di mandare due volte la stessa email.
 * La scadenza è la fine di un periodo di fatturazione (fatturazione posticipata), vedi
 * `services/rentalBilling.ts`.
 */
export const rentalBillingAlertTable = pgTable(
    "rental_billing_alert",
    {
        contractId: integer("contract_id")
            .notNull()
            .references(() => contractTable.id, { onDelete: "cascade" }),
        /** Il giorno in cui va emessa la fattura: la fine del periodo di fatturazione. */
        dueDate: date("due_date").notNull(),
        /** Quando un processo ha preso in carico l'avviso. */
        notifiedAt: timestamp("notified_at").defaultNow().notNull(),
        /** Avviso concluso (email o notifica in app); nullo = in corso o interrotto, si ritenta. */
        sentAt: timestamp("sent_at"),
    },
    (table) => [primaryKey({ columns: [table.contractId, table.dueDate] })]
);

/**
 * I promemoria di fatturazione dei contratti di assistenza presi in carico (conclusi se `sent_at`
 * è valorizzato): una riga per contratto e
 * anno di contratto, dove `period_start` è l'anniversario dell'inizio (start_date + k anni).
 * L'UNIQUE impedisce di mandare due volte la stessa email; vedi `services/contractInvoiceReminder.ts`.
 */
export const contractInvoiceReminderTable = pgTable(
    "contract_invoice_reminder",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        contractId: integer("contract_id")
            .notNull()
            .references(() => contractTable.id, { onDelete: "cascade" }),
        /** L'anniversario dell'inizio del contratto: il primo giorno dell'anno da fatturare. */
        periodStart: date("period_start").notNull(),
        /** Quando un processo ha preso in carico il promemoria. */
        createdAt: timestamp("created_at").defaultNow().notNull(),
        /** Promemoria concluso (email o notifica in app); nullo = in corso o interrotto, si ritenta. */
        sentAt: timestamp("sent_at"),
    },
    (table) => [
        unique("contract_invoice_reminder_contract_id_period_start_unique").on(table.contractId, table.periodStart),
    ]
);

/**
 * Come `paymentMethods` qui sopra: tipo e stato dell'intervento erano riscritti identici
 * in `routes/interventions.ts`, `services/interventionLabels.ts`, `db/queries/intervention.ts`
 * e `routes/summaryPrint.ts`, con un cast `as` a ogni punto in cui la colonna (tipizzata
 * `string` senza `$type`) doveva tornare a essere l'unione letterale.
 */
export const interventionTypes = ["material_delivery", "customer_site", "remote", "lab"] as const;
export const interventionStatuses = ["scheduled", "completed"] as const;
export type InterventionType = (typeof interventionTypes)[number];
export type InterventionStatus = (typeof interventionStatuses)[number];
/**
 * Come si chiude un intervento (0054): pagato sul posto, da fatturare, fatturato, non dovuto,
 * oppure coperto dal contratto. Un intervento aperto non ha chiusura (NULL).
 */
export const interventionSettlements = ["paid", "to_invoice", "invoiced", "not_due", "contract"] as const;
export type InterventionSettlement = (typeof interventionSettlements)[number];

export const interventionTable = pgTable(
    "intervention",
    {
        id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
        type: varchar("type", { length: 30 }).$type<InterventionType>().notNull(),
        /**
         * L'assistenza effettuata, o i materiali consegnati. Resta NULL finché l'intervento
         * è solo programmato: è un'informazione che nasce quando il lavoro viene svolto.
         * Le rotte la richiedono negli altri due stati.
         */
        description: text("description"),
        /** Solo per gli interventi in sede o da remoto: resta NULL per le consegne materiale. */
        problem: text("problem"),
        /**
         * Annotazioni libere, sempre facoltative e valide per qualunque tipo e stato: è il
         * posto per quello che non rientra né nel problema né nel lavoro svolto (accordi presi
         * col cliente, materiale da riportare, promemoria per il prossimo passaggio).
         */
        note: text("note"),
        /** Facoltativo: alcuni interventi (es. consegne materiale) non hanno un prezzo da segnare. */
        price: integer("price"),
        /**
         * Come si è pagato: `cash` o `card` sul posto, oppure `non_paid`, che con la fattura vuol dire
         * "paga con la fattura" e altrimenti che non c'è nulla da incassare. Contanti e carta si
         * possono avere anche su un intervento da fatturare o fatturato (paga con carta ma vuole la
         * fattura): dalla 0054 pagamento e fattura non si escludono più.
         */
        paymentMethod: varchar("payment_method", { length: 20 }).$type<PaymentMethod>().notNull().default("non_paid"),
        /**
         * Com'è stato chiuso l'intervento: NULL esattamente quando è aperto (`status` = `scheduled`,
         * `intervention_settlement_status_check`), che vuol dire non ancora fatto oppure fatto ma
         * non ancora saldato. Dalla 0054 sostituisce `paid`, `to_invoice` e `invoiced`: un solo
         * valore per colore della riga, invece di tre booleani con quattro vincoli a tenerli coerenti.
         */
        settlement: varchar("settlement", { length: 20 }).$type<InterventionSettlement>(),
        /** Numero della fattura emessa: c'è esattamente quando `settlement` è `invoiced`. Più interventi dello stesso cliente possono avere la stessa fattura. */
        invoiceNumber: varchar("invoice_number", { length: 30 }),
        /** Data della fattura emessa: c'è esattamente quando `settlement` è `invoiced`. */
        invoiceDate: date("invoice_date"),
        status: varchar("status", { length: 20 }).$type<InterventionStatus>().notNull().default("scheduled"),
        // Obbligatoria a ogni scrittura da `validateInterventionRow` (routes/interventions.ts),
        // per ogni tipo e stato, senza eccezioni: dichiararlo qui rende impossibile che una
        // scrittura che aggira quella funzione (uno script, una rotta futura) lasci una riga
        // senza data. Vedi CHANGELOG 2026-09-23.
        interventionDate: date("intervention_date").notNull(),
        startTime: time("start_time"),
        endTime: time("end_time"),
        ...timestamps,
        customerId: integer("customer_id")
            .notNull()
            .references(() => customerTable.id),
        /**
         * Chi esegue l'intervento. Facoltativo solo sul laboratorio ancora aperto (0066): chiuderlo
         * lo rende obbligatorio (`intervention_collaborator_check`).
         */
        collaboratorId: integer("collaborator_id").references(() => collaboratorTable.id),
        /**
         * Il contratto a cui l'intervento è imputato, facoltativo. La chiave composta con
         * `customer_id` (MATCH SIMPLE: con `contract_id` NULL non vincola nulla) garantisce che
         * il contratto sia dello stesso cliente dell'intervento.
         */
        contractId: integer("contract_id"),
        /**
         * Il dispositivo del cliente su cui si è intervenuti, facoltativo, con o senza contratto
         * (dalla 0067). Deve essere dello stesso cliente dell'intervento (`intervention_customer_device_fk`);
         * il laboratorio non ne ha, e lo controlla la rotta.
         */
        customerDeviceId: integer("customer_device_id").references(() => customerDeviceTable.id),
        // --- Solo per il laboratorio (`type = 'lab'`), dalla 0066: prima erano i campi del report. ---
        /** Il dispositivo portato in laboratorio, dal catalogo: c'è esattamente sul laboratorio. */
        deviceId: integer("device_id").references(() => deviceTable.id),
        /** Il difetto, dal catalogo (con «Altro» il testo libero sta in `problem`): come `device_id`. */
        issueId: integer("issue_id").references(() => IssueTable.id),
        password: varchar("password", { length: 255 }),
        dataBackup: boolean("data_backup").notNull().default(false),
        charger: boolean("charger").notNull().default(false),
        alerted: boolean("alerted").notNull().default(false),
        pickedUp: boolean("picked_up").notNull().default(false),
        /** Il tecnico esterno a cui è affidato il lavoro, facoltativo (era `report_technician`). */
        technicianId: integer("technician_id").references(() => technicianTable.id),
        /** Il compenso del tecnico esterno: c'è solo con `technician_id`, e si somma al prezzo in cassa. */
        technicianPrice: integer("technician_price"),
    },
    (table) => [
        // MATCH SIMPLE: con `customer_device_id` NULL non vincola nulla.
        foreignKey({
            name: "intervention_customer_device_fk",
            columns: [table.customerId, table.customerDeviceId],
            foreignColumns: [customerDeviceTable.customerId, customerDeviceTable.id],
        }),
        index("intervention_customer_device_id_idx").on(table.customerDeviceId),
        foreignKey({
            name: "intervention_customer_contract_fk",
            columns: [table.customerId, table.contractId],
            foreignColumns: [contractTable.customerId, contractTable.id],
        }),
        index("intervention_contract_id_idx").on(table.contractId),
        index("intervention_customer_id_idx").on(table.customerId),
        index("intervention_collaborator_id_idx").on(table.collaboratorId),
        index("intervention_device_id_idx").on(table.deviceId),
        index("intervention_issue_id_idx").on(table.issueId),
        index("intervention_technician_id_idx").on(table.technicianId),
        // Il calendario carica solo l'intervallo di date che sta mostrando: senza questo
        // indice quel filtro sarebbe una scansione dell'intera tabella a ogni cambio di mese.
        index("intervention_intervention_date_idx").on(table.interventionDate),
        index("intervention_type_idx").on(table.type),
        index("intervention_status_idx").on(table.status),
        index("intervention_description_trgm_idx").using("gin", sql`${table.description} gin_trgm_ops`),
        // La ricerca della lista guarda anche problema, note e password (0066).
        index("intervention_problem_trgm_idx").using("gin", sql`${table.problem} gin_trgm_ops`),
        index("intervention_note_trgm_idx").using("gin", sql`${table.note} gin_trgm_ops`),
        index("intervention_password_trgm_idx").using("gin", sql`${table.password} gin_trgm_ops`),
        index("intervention_created_at_idx").on(table.created_at),
        // La card «Da fatturare» e il filtro `billing=to_invoice`: la stessa condizione di
        // `toInvoiceCondition` (db/queries/intervention.ts), che altrimenti legge tutta la tabella.
        index("intervention_to_invoice_idx")
            .on(table.id)
            .where(sql`${table.settlement} = 'to_invoice'`),
        // Una fattura può coprire più interventi dello stesso cliente (0055): lo stesso numero
        // nello stesso anno è la stessa fattura. Non è più un indice unico; serve al controllo di
        // `findInvoiceConflict`, che chiede stesso cliente e stessa data di fattura.
        index("intervention_invoice_number_year_idx").on(
            table.invoiceNumber,
            sql`date_part('year', ${table.invoiceDate})`
        ),
        // I valori ammessi di tipo e stato erano solo un tipo TypeScript: una scrittura diretta
        // poteva salvarne uno qualunque. Il CHECK li fa rispettare dal database
        // (0040_intervention_enum_english); `errorHandler.ts` traduce la violazione.
        check("intervention_type_check", sql`${table.type} IN ('material_delivery', 'customer_site', 'remote', 'lab')`),
        check("intervention_payment_method_check", sql`${table.paymentMethod} IN ('non_paid', 'cash', 'card')`),
        check("intervention_status_check", sql`${table.status} IN ('scheduled', 'completed')`),
        // Le regole della chiusura (0054). La rotta le dice con un messaggio
        // (`validateInterventionRow`), il database le fa rispettare a ogni scrittura.
        check(
            "intervention_settlement_check",
            sql`${table.settlement} IN ('paid', 'to_invoice', 'invoiced', 'not_due', 'contract')`
        ),
        // Aperto vuol dire senza chiusura, e chiuso vuol dire con una chiusura.
        check(
            "intervention_settlement_status_check",
            sql`(${table.status} = 'scheduled') = (${table.settlement} IS NULL)`
        ),
        // Pagato vuol dire contanti o carta; aperto, non dovuto e contratto non hanno un pagamento.
        // Un CASE e non una catena di OR: con `settlement` NULL un confronto vale NULL, e un CHECK
        // che vale NULL passa, quindi un aperto con la carta sarebbe entrato.
        check(
            "intervention_settlement_payment_check",
            sql`CASE coalesce(${table.settlement}, 'open')
                WHEN 'paid' THEN ${table.paymentMethod} <> 'non_paid'
                WHEN 'to_invoice' THEN true
                WHEN 'invoiced' THEN true
                ELSE ${table.paymentMethod} = 'non_paid'
            END`
        ),
        // «Completato (contratto)» c'è solo con un contratto, e un intervento chiuso con contratto si chiude così.
        check(
            "intervention_settlement_contract_check",
            sql`${table.settlement} IS NULL OR (${table.settlement} = 'contract') = (${table.contractId} IS NOT NULL)`
        ),
        // Numero e data della fattura ci sono esattamente sugli interventi fatturati.
        check(
            "intervention_invoice_fields_check",
            sql`(${table.settlement} IS NOT DISTINCT FROM 'invoiced') = (${table.invoiceNumber} IS NOT NULL AND ${table.invoiceDate} IS NOT NULL)
                AND (${table.invoiceNumber} IS NULL) = (${table.invoiceDate} IS NULL)`
        ),
        // Le regole del laboratorio (0066). Il collaboratore manca solo su un laboratorio aperto.
        check(
            "intervention_collaborator_check",
            sql`${table.collaboratorId} IS NOT NULL OR (${table.type} = 'lab' AND ${table.settlement} IS NULL)`
        ),
        // Dispositivo e difetto ci sono esattamente sul laboratorio.
        check(
            "intervention_lab_device_issue_check",
            sql`(${table.type} = 'lab') = (${table.deviceId} IS NOT NULL AND ${table.issueId} IS NOT NULL)
                AND (${table.deviceId} IS NULL) = (${table.issueId} IS NULL)`
        ),
        // Gli altri campi del laboratorio restano vuoti sugli altri tipi.
        check(
            "intervention_lab_only_fields_check",
            sql`${table.type} = 'lab' OR (${table.password} IS NULL AND NOT ${table.dataBackup} AND NOT ${table.charger} AND NOT ${table.alerted} AND NOT ${table.pickedUp} AND ${table.technicianId} IS NULL AND ${table.technicianPrice} IS NULL)`
        ),
        // Il laboratorio non ha orari.
        check(
            "intervention_lab_times_check",
            sql`${table.type} <> 'lab' OR (${table.startTime} IS NULL AND ${table.endTime} IS NULL)`
        ),
        // Il compenso del tecnico esterno c'è solo con il tecnico.
        check(
            "intervention_technician_price_check",
            sql`${table.technicianPrice} IS NULL OR ${table.technicianId} IS NOT NULL`
        ),
        check(
            "intervention_prices_check",
            sql`(${table.price} IS NULL OR ${table.price} >= 0) AND (${table.technicianPrice} IS NULL OR ${table.technicianPrice} >= 0)`
        ),
    ]
);
