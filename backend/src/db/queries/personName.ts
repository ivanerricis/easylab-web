import { sql, type SQLWrapper } from "drizzle-orm";
import { customerTable } from "../schema";

/**
 * "Nome Cognome" di cliente, collaboratore o tecnico, o null se mancano entrambi (il cognome è
 * facoltativo). Una sola regola per liste, schede, stampe e ordinamento per cliente: prima la stessa
 * `concat_ws` era riscritta a mano in sei punti di `report.ts` e `intervention.ts`.
 */
export const personName = (firstName: SQLWrapper, lastName: SQLWrapper) =>
    sql<string | null>`nullif(concat_ws(' ', ${firstName}, ${lastName}), '')`;

/** Come `personName`, ma con "-" al posto del vuoto: la forma delle colonne delle liste. */
export const personNameOrDash = (firstName: SQLWrapper, lastName: SQLWrapper) =>
    sql<string>`coalesce(${personName(firstName, lastName)}, '-')`;

/** Come `personName`, in JS: per chi ha già la riga in mano e non serve una query. */
export const personDisplayName = (firstName: string | null | undefined, lastName: string | null | undefined) =>
    [firstName, lastName].filter(Boolean).join(" ");

/**
 * Il nome con cui un cliente si mostra ovunque: il privato è "Nome Cognome", l'azienda è
 * "Ragione sociale (Nome Cognome)" con il referente tra parentesi. Se il referente non ha nome
 * resta la sola ragione sociale, senza parentesi vuote. Una regola sola, in SQL, per liste,
 * schede, ricerche e ordinamenti: prima ogni query ricomponeva il nome per conto suo.
 */
export const customerName = () => {
    const person = personName(customerTable.firstName, customerTable.lastName);

    return sql<string | null>`CASE WHEN ${customerTable.kind} = 'company'
        THEN ${customerTable.companyName} || coalesce(' (' || ${person} || ')', '')
        ELSE ${person} END`;
};

/** Come `customerName`, ma con "-" al posto del vuoto: la forma delle colonne delle liste. */
export const customerNameOrDash = () => sql<string>`coalesce(${customerName()}, '-')`;

/** Come `customerName`, in JS: per chi ha già la riga del cliente in mano (stampe, registro azioni). */
export const customerDisplayName = (customer: {
    kind: string;
    companyName: string | null;
    firstName: string | null;
    lastName: string | null;
}) => {
    const person = personDisplayName(customer.firstName, customer.lastName).trim();

    if (customer.kind !== "company" || !customer.companyName) {
        return person;
    }

    return person ? `${customer.companyName} (${person})` : customer.companyName;
};
