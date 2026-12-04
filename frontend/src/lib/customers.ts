import type { CustomerSubmitValues } from "@/components/dialogs/create/createCustomerDialog";
import { trimOrNull } from "@/lib/utils";
import type { CustomerDto } from "@/types/dtos";
import { formatPersonName } from "@/lib/people";

/**
 * Dai valori del dialogo al corpo della richiesta: i campi facoltativi vuoti diventano `null`.
 * Lo usano l'elenco clienti e la scheda del cliente, che modificano lo stesso cliente.
 */
export const toCustomerPayload = (values: CustomerSubmitValues) => ({
    kind: values.kind,
    // Il nome azienda esiste solo per le aziende: passando a "Privato" non deve restare un residuo.
    companyName: values.kind === "company" ? trimOrNull(values.companyName) : null,
    // Vuoto vale null: il referente di un'azienda può non avere un nome (per il privato lo impone il form).
    firstName: trimOrNull(values.firstName),
    lastName: trimOrNull(values.lastName),
    phoneNumber: trimOrNull(values.phoneNumber),
    phoneNumberSecondary: trimOrNull(values.phoneNumberSecondary),
    email: trimOrNull(values.email),
    city: trimOrNull(values.city),
});

type CustomerNameFields = Pick<CustomerDto, "kind" | "companyName" | "firstName" | "lastName">;

/**
 * Il nome del cliente: "Nome Cognome" per un privato, "Azienda (Nome Referente)" per un'azienda.
 * Il server compone la stessa stringa per report, interventi, contratti e acquisti, quindi le due
 * forme devono restare identiche.
 */
export const formatCustomerName = (customer: CustomerNameFields) => {
    const personName = formatPersonName(customer);
    const companyName = customer.companyName?.trim();

    if (customer.kind !== "company" || !companyName) {
        return personName;
    }

    return personName.trim() === "" ? companyName : `${companyName} (${personName})`;
};

/**
 * Come il cliente viene scritto nella casella del dialogo: "Nome - telefono".
 *
 * Stava in tre copie identiche — il dialogo, la pagina Report e la Dashboard — e le tre
 * copie devono per forza restare uguali, perché è la stringa con cui il testo digitato viene
 * poi ricercato fra i clienti. Una sola definizione è l'unico modo per garantirlo.
 */
export const formatCustomerOption = (
    customer: CustomerNameFields & Pick<CustomerDto, "phoneNumber" | "phoneNumberSecondary">
) =>
    `${formatCustomerName(customer)} - ${
        customer.phoneNumber?.trim() || customer.phoneNumberSecondary?.trim() || "N/D"
    }`;

/**
 * Confronto "come lo intende una persona": senza accenti, senza maiuscole e senza spazi
 * doppi, così "D'Angelo  Anna" e "d'angelo anna" sono lo stesso cliente. `\p{Diacritic}`
 * dice esplicitamente cosa si sta togliendo, dove prima c'era un intervallo di codici.
 */
const normalizeCustomerText = (value: string) =>
    value
        .normalize("NFKD")
        .replace(/\p{Diacritic}/gu, "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");

export const resolveSelectedCustomer = (customers: CustomerDto[], rawValue: string) => {
    const normalizedRawValue = normalizeCustomerText(rawValue);
    const rawNameOnly = normalizeCustomerText(rawValue.split(" - ")[0] ?? rawValue);

    const exactMatches = customers.filter(
        (customer) => normalizeCustomerText(formatCustomerOption(customer)) === normalizedRawValue
    );

    if (exactMatches.length === 1) {
        return exactMatches[0];
    }

    if (exactMatches.length > 1) {
        throw new Error("Il cliente selezionato non è univoco. Seleziona il nominativo completo.");
    }

    const nameMatches = customers.filter(
        (customer) => normalizeCustomerText(formatCustomerName(customer)) === rawNameOnly
    );

    if (nameMatches.length === 1) {
        return nameMatches[0];
    }

    if (nameMatches.length > 1) {
        throw new Error("Esistono più clienti con lo stesso nome. Seleziona quello completo con il telefono.");
    }

    return null;
};
