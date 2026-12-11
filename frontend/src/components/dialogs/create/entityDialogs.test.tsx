import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const toastError = vi.fn();
const toastSuccess = vi.fn();

vi.mock("sonner", () => ({
    toast: {
        error: (...args: unknown[]) => toastError(...args),
        success: (...args: unknown[]) => toastSuccess(...args),
    },
}));

import CreateCollaboratorDialog from "./createCollaboratorDialog";
import CreateCustomerDialog from "./createCustomerDialog";
import CreateCustomerDeviceDialog from "./createCustomerDeviceDialog";
import CreateDeviceDialog from "./createDeviceDialog";
import CreateIssueDialog from "./createIssueDialog";
import CreateTechnicianDialog from "./createTechnicianDialog";
import { PHONE_INVALID_MESSAGE } from "@/lib/phone";
import { renderWithProviders } from "@/test/render";

const save = () => userEvent.click(screen.getByRole("button", { name: "Salva" }));

// Il modulo del cliente si compila campo per campo: con tutta la suite in parallelo può
// superare i 5 secondi, e un test scaduto continua a scrivere nel DOM di quello dopo.
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
    vi.clearAllMocks();
});

describe("CreateCustomerDialog", () => {
    it("consegna tutti i campi compilati", async () => {
        const onSubmit = vi.fn();
        const onOpenChange = vi.fn();
        renderWithProviders(<CreateCustomerDialog open onOpenChange={onOpenChange} onSubmit={onSubmit} />);

        await userEvent.type(screen.getByLabelText(/^Nome/), "Mario");
        await userEvent.type(screen.getByLabelText("Cognome"), "Rossi");
        await userEvent.type(screen.getByLabelText(/Telefono 1/), "333 1234567");
        await userEvent.type(screen.getByLabelText("Telefono 2"), "06 123456");
        await userEvent.type(screen.getByLabelText("Email"), "mario@example.com");
        await userEvent.type(screen.getByLabelText("Località"), "Roma");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith({
                kind: "private",
                companyName: "",
                firstName: "Mario",
                lastName: "Rossi",
                phoneNumber: "333 1234567",
                phoneNumberSecondary: "06 123456",
                email: "mario@example.com",
                city: "Roma",
            });
        });
        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(toastSuccess).toHaveBeenCalledWith("Cliente creato con successo");
    });

    it("per un'azienda chiede il nome azienda e rinomina i campi del referente", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(<CreateCustomerDialog open onOpenChange={() => {}} onSubmit={onSubmit} />);

        expect(screen.queryByLabelText(/Nome azienda/)).not.toBeInTheDocument();
        expect(screen.getByRole("radio", { name: "Privato" })).toBeChecked();

        await userEvent.click(screen.getByRole("radio", { name: "Azienda" }));

        expect(screen.getByLabelText(/Nome azienda/)).toBeInTheDocument();
        expect(screen.getByLabelText(/Nome referente/)).toBeInTheDocument();
        expect(screen.getByLabelText("Cognome referente")).toBeInTheDocument();
        expect(screen.getByLabelText(/Telefono referente/)).toBeInTheDocument();

        await save();

        const alerts = screen.getAllByRole("alert").map((alert) => alert.textContent);
        expect(alerts).toEqual(["Il nome dell'azienda non può essere vuoto", "Il numero di telefono è obbligatorio"]);
        expect(screen.getByLabelText(/Nome azienda/)).toHaveFocus();
        expect(onSubmit).not.toHaveBeenCalled();

        await userEvent.type(screen.getByLabelText(/Nome azienda/), "Rossi Srl");
        await userEvent.type(screen.getByLabelText(/Nome referente/), "Mario");
        await userEvent.type(screen.getByLabelText(/Telefono referente/), "333 1234567");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({ kind: "company", companyName: "Rossi Srl", firstName: "Mario" })
            );
        });
    });

    it("passando da Privato ad Azienda l'errore sul nome, ora facoltativo, sparisce", async () => {
        renderWithProviders(<CreateCustomerDialog open onOpenChange={() => {}} onSubmit={vi.fn()} />);

        await save();
        expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toContain(
            "Il nome non può essere vuoto"
        );

        await userEvent.click(screen.getByRole("radio", { name: "Azienda" }));

        expect(screen.queryByText("Il nome non può essere vuoto")).not.toBeInTheDocument();
    });

    it("un'azienda si salva senza il nome del referente, un privato no", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(<CreateCustomerDialog open onOpenChange={() => {}} onSubmit={onSubmit} />);

        await userEvent.type(screen.getByLabelText(/Telefono 1/), "333 1234567");
        await save();

        expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
            "Il nome non può essere vuoto",
        ]);
        expect(onSubmit).not.toHaveBeenCalled();

        await userEvent.click(screen.getByRole("radio", { name: "Azienda" }));
        expect(screen.getByLabelText(/Nome referente/)).not.toBeRequired();
        await userEvent.type(screen.getByLabelText(/Nome azienda/), "Rossi Srl");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({ kind: "company", companyName: "Rossi Srl", firstName: "" })
            );
        });
    });

    it("in modifica parte dal tipo del cliente e si può cambiare", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(
            <CreateCustomerDialog
                open
                mode="edit"
                onOpenChange={() => {}}
                onSubmit={onSubmit}
                initialValues={{
                    id: 3,
                    kind: "company",
                    companyName: "Rossi Srl",
                    firstName: "Mario",
                    lastName: null,
                    phoneNumber: "333 1234567",
                    phoneNumberSecondary: null,
                    email: null,
                    city: null,
                    createdAt: "2026-01-01T00:00:00.000Z",
                    updatedAt: null,
                }}
            />
        );

        await waitFor(() => {
            expect(screen.getByLabelText(/Nome azienda/)).toHaveValue("Rossi Srl");
        });
        expect(screen.getByRole("radio", { name: "Azienda" })).toBeChecked();
        expect(screen.getByRole("radio", { name: "Azienda" })).toBeEnabled();

        await userEvent.click(screen.getByRole("radio", { name: "Privato" }));

        expect(screen.queryByLabelText(/Nome azienda/)).not.toBeInTheDocument();
        expect(screen.getByLabelText(/^Nome/)).toHaveValue("Mario");
        await save();

        // Il dialogo consegna i valori così come sono: è `toCustomerPayload` che toglie il nome
        // azienda a un privato (vedi lib/customers.test.ts).
        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ kind: "private" }));
        });
    });

    /** Un cliente che non si può richiamare è inutile al banco: il primo telefono è
     *  obbligatorio come il nome, il secondo resta facoltativo. */
    it("pretende il nome e il primo telefono, segnalandoli insieme", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(<CreateCustomerDialog open onOpenChange={() => {}} onSubmit={onSubmit} />);

        await save();

        const alerts = screen.getAllByRole("alert").map((alert) => alert.textContent);
        expect(alerts).toEqual(["Il nome non può essere vuoto", "Il numero di telefono è obbligatorio"]);
        expect(screen.getByLabelText(/^Nome/)).toHaveFocus();
        expect(onSubmit).not.toHaveBeenCalled();
    });

    /**
     * Prima la regola era "almeno uno dei due": compilare solo il secondo bastava a passare.
     * Ora il primo è sempre obbligatorio, il secondo non lo sostituisce.
     */
    it("non basta compilare solo il secondo telefono", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(<CreateCustomerDialog open onOpenChange={() => {}} onSubmit={onSubmit} />);

        await userEvent.type(screen.getByLabelText(/^Nome/), "Mario");
        await userEvent.type(screen.getByLabelText("Telefono 2"), "06 123456");
        await save();

        expect(screen.getByRole("alert")).toHaveTextContent("Il numero di telefono è obbligatorio");
        expect(screen.getByLabelText(/Telefono 1/)).toHaveFocus();
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("toglie l'errore dal campo appena lo si corregge", async () => {
        renderWithProviders(<CreateCustomerDialog open onOpenChange={() => {}} onSubmit={vi.fn()} />);
        await save();

        await userEvent.type(screen.getByLabelText(/^Nome/), "M");

        expect(screen.getAllByRole("alert")).toHaveLength(1);
        expect(screen.getByLabelText(/^Nome/)).toBeValid();
    });

    /**
     * La validazione nativa del browser è spenta nei dialoghi: l'email la controlla il
     * dialogo, con la stessa regola di `type="email"`, e l'errore va sotto il campo.
     */
    it("rifiuta un'email non valida sotto il campo, ma la lascia facoltativa", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(<CreateCustomerDialog open onOpenChange={() => {}} onSubmit={onSubmit} />);

        await userEvent.type(screen.getByLabelText(/^Nome/), "Mario");
        await userEvent.type(screen.getByLabelText(/Telefono 1/), "333 1234567");
        await userEvent.type(screen.getByLabelText("Email"), "mario@");
        await save();

        expect(screen.getByRole("alert")).toHaveTextContent("Indirizzo email non valido");
        expect(screen.getByLabelText("Email")).toHaveFocus();
        expect(onSubmit).not.toHaveBeenCalled();

        await userEvent.clear(screen.getByLabelText("Email"));
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ email: "" }));
        });
    });

    /**
     * La regola dei telefoni (6-15 cifre, niente lettere, "/" o parentesi) vale in creazione e
     * in modifica: un cliente con il segnaposto «00000» non si salva finché non ha un numero vero.
     * Il secondo telefono resta facoltativo, ma se è compilato deve essere valido.
     */
    it("rifiuta un telefono non valido sotto il campo, anche il segnaposto «00000» in modifica", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(
            <CreateCustomerDialog
                open
                mode="edit"
                onOpenChange={() => {}}
                onSubmit={onSubmit}
                initialValues={{ id: 1, firstName: "Mario", phoneNumber: "00000" } as never}
            />
        );

        await save();

        expect(screen.getByRole("alert")).toHaveTextContent(PHONE_INVALID_MESSAGE);
        expect(screen.getByLabelText(/Telefono 1/)).toHaveFocus();
        expect(screen.getByLabelText(/Telefono 1/)).toBeInvalid();
        expect(onSubmit).not.toHaveBeenCalled();

        await userEvent.clear(screen.getByLabelText(/Telefono 1/));
        await userEvent.type(screen.getByLabelText(/Telefono 1/), "333 1234567");
        await userEvent.type(screen.getByLabelText("Telefono 2"), "081/123456");
        await save();

        expect(screen.getByRole("alert")).toHaveTextContent(PHONE_INVALID_MESSAGE);
        expect(screen.getByLabelText("Telefono 2")).toHaveFocus();
        expect(onSubmit).not.toHaveBeenCalled();

        await userEvent.clear(screen.getByLabelText("Telefono 2"));
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ phoneNumber: "333 1234567" }));
        });
    });

    it("in modifica parte dai valori del cliente, trasformando i null in vuoti", async () => {
        renderWithProviders(
            <CreateCustomerDialog
                open
                mode="edit"
                onOpenChange={() => {}}
                onSubmit={vi.fn()}
                initialValues={{
                    id: 1,
                    kind: "private",
                    companyName: null,
                    firstName: "Mario",
                    lastName: null,
                    phoneNumber: "333",
                    phoneNumberSecondary: null,
                    email: null,
                    city: "Roma",
                    createdAt: "2026-01-01T00:00:00.000Z",
                    updatedAt: null,
                }}
            />
        );

        expect(screen.getByRole("dialog", { name: "Modifica cliente" })).toBeInTheDocument();
        await waitFor(() => {
            expect(screen.getByLabelText(/^Nome/)).toHaveValue("Mario");
        });
        expect(screen.getByLabelText("Cognome")).toHaveValue("");
        expect(screen.getByLabelText("Località")).toHaveValue("Roma");
    });

    it("se il salvataggio fallisce resta aperto con l'errore del server", async () => {
        const onOpenChange = vi.fn();
        const onSubmit = vi.fn().mockRejectedValue(new Error("Cliente già esistente"));
        renderWithProviders(<CreateCustomerDialog open onOpenChange={onOpenChange} onSubmit={onSubmit} />);

        await userEvent.type(screen.getByLabelText(/^Nome/), "Mario");
        await userEvent.type(screen.getByLabelText(/Telefono 1/), "333 1234567");
        await save();

        await waitFor(() => {
            expect(toastError).toHaveBeenCalledWith("Cliente già esistente");
        });
        expect(onOpenChange).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "Salva" })).toBeEnabled();
    });
});

describe("CreateTechnicianDialog", () => {
    it("pretende nome e cognome, con il focus sul primo mancante", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(<CreateTechnicianDialog open onOpenChange={() => {}} onSubmit={onSubmit} />);

        await userEvent.type(screen.getByLabelText(/^Nome/), "Anna");
        await save();

        expect(screen.getByRole("alert")).toHaveTextContent("Il cognome non può essere vuoto");
        expect(screen.getByLabelText(/^Cognome/)).toHaveFocus();
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("il telefono è facoltativo ma, se compilato, deve essere valido", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(<CreateTechnicianDialog open onOpenChange={() => {}} onSubmit={onSubmit} />);

        await userEvent.type(screen.getByLabelText(/^Nome/), "Anna");
        await userEvent.type(screen.getByLabelText(/^Cognome/), "Verdi");
        await userEvent.type(screen.getByLabelText("Telefono"), "12345");
        await save();

        expect(screen.getByRole("alert")).toHaveTextContent(PHONE_INVALID_MESSAGE);
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("consegna i campi, partita IVA compresa", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(<CreateTechnicianDialog open onOpenChange={() => {}} onSubmit={onSubmit} />);

        await userEvent.type(screen.getByLabelText(/^Nome/), "Anna");
        await userEvent.type(screen.getByLabelText(/^Cognome/), "Verdi");
        await userEvent.type(screen.getByLabelText("Partita IVA"), "IT123");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith({
                firstName: "Anna",
                lastName: "Verdi",
                phoneNumber: "",
                vatNumber: "IT123",
            });
        });
        expect(toastSuccess).toHaveBeenCalledWith("Tecnico creato con successo");
    });
});

describe("CreateCollaboratorDialog", () => {
    it("il telefono è facoltativo ma, se compilato, deve essere valido", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(<CreateCollaboratorDialog open onOpenChange={() => {}} onSubmit={onSubmit} />);

        await userEvent.type(screen.getByLabelText(/^Nome/), "Luca");
        await userEvent.type(screen.getByLabelText("Telefono"), "333 abc");
        await save();

        expect(screen.getByRole("alert")).toHaveTextContent(PHONE_INVALID_MESSAGE);
        expect(screen.getByLabelText("Telefono")).toHaveFocus();
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("pretende solo il nome", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(<CreateCollaboratorDialog open onOpenChange={() => {}} onSubmit={onSubmit} />);

        await save();
        expect(screen.getByRole("alert")).toHaveTextContent("Il nome non può essere vuoto");

        await userEvent.type(screen.getByLabelText(/^Nome/), "Luca");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith({ firstName: "Luca", lastName: "", phoneNumber: "" });
        });
    });
});

describe("CreateIssueDialog", () => {
    it("pretende la descrizione", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(<CreateIssueDialog open onOpenChange={() => {}} onSubmit={onSubmit} />);

        await save();
        expect(screen.getByRole("alert")).toHaveTextContent("Inserisci una descrizione del difetto");

        await userEvent.type(screen.getByLabelText(/Descrizione/), "Schermo rotto");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith({ description: "Schermo rotto" });
        });
    });
});

describe("limite di 255 caratteri", () => {
    it("il dialogo del difetto ferma la digitazione e rifiuta una descrizione troppo lunga", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(
            <CreateIssueDialog
                open
                onOpenChange={() => {}}
                onSubmit={onSubmit}
                mode="edit"
                initialValues={{ id: 1, description: "x".repeat(256) } as never}
            />
        );

        expect(screen.getByLabelText(/Descrizione/)).toHaveAttribute("maxlength", "255");
        await save();

        expect(screen.getByRole("alert")).toHaveTextContent("La descrizione non può superare 255 caratteri");
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("il dialogo del dispositivo a catalogo ferma la digitazione e rifiuta un nome troppo lungo", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(
            <CreateDeviceDialog
                open
                onOpenChange={() => {}}
                onSubmit={onSubmit}
                mode="edit"
                initialValues={{ id: 1, name: "x".repeat(256) } as never}
            />
        );

        expect(screen.getByLabelText(/Nome dispositivo/)).toHaveAttribute("maxlength", "255");
        await save();

        expect(screen.getByRole("alert")).toHaveTextContent("Il nome del dispositivo non può superare 255 caratteri");
        expect(onSubmit).not.toHaveBeenCalled();
    });
});

describe("CreateCustomerDeviceDialog", () => {
    it("mostra esempi nei campi e scrive il numero di serie in maiuscolo", async () => {
        const onSubmit = vi.fn();
        renderWithProviders(<CreateCustomerDeviceDialog open onOpenChange={() => {}} onSubmit={onSubmit} />);

        const serial = screen.getByLabelText("Numero di serie");
        expect(serial).toHaveAttribute("placeholder", "es. PF3XK2Y9");
        expect(serial).toHaveAttribute("autocapitalize", "characters");
        expect(serial).toHaveAttribute("spellcheck", "false");
        expect(screen.getByLabelText("Marca e modello")).toHaveAttribute("placeholder", "es. Lenovo ThinkPad T14");

        await userEvent.type(screen.getByLabelText(/^Nome/), "Portatile");
        await userEvent.type(serial, "pf3xk2y9");
        expect(serial).toHaveValue("PF3XK2Y9");

        await userEvent.click(screen.getByRole("combobox", { name: /Tipo/ }));
        await userEvent.click((await screen.findAllByRole("option"))[0]);
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ serialNumber: "PF3XK2Y9" }));
        });
    });
});

/**
 * Esc, la X o un clic fuori non devono buttare via un modulo compilato senza chiedere: la
 * regola sta in `CustomDialog` (`isDirty`), qui si prova su un dialogo vero.
 */
describe("modifiche non salvate", () => {
    const customer = {
        id: 7,
        kind: "private" as const,
        companyName: null,
        firstName: "Mario",
        lastName: "Rossi",
        phoneNumber: "333",
        phoneNumberSecondary: null,
        email: null,
        city: null,
        createdAt: "2026-09-01T10:00:00.000Z",
        updatedAt: null,
    };

    it("chiude subito un modulo ancora vuoto", async () => {
        const onOpenChange = vi.fn();
        renderWithProviders(<CreateCustomerDialog open onOpenChange={onOpenChange} onSubmit={vi.fn()} />);

        await userEvent.keyboard("{Escape}");

        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(screen.queryByText("Modifiche non salvate")).not.toBeInTheDocument();
    });

    it("con un modulo compilato chiede prima di chiudere, e si può tornare a scrivere", async () => {
        const onOpenChange = vi.fn();
        renderWithProviders(<CreateCustomerDialog open onOpenChange={onOpenChange} onSubmit={vi.fn()} />);

        await userEvent.type(screen.getByLabelText(/^Nome/), "Mario");
        await userEvent.keyboard("{Escape}");

        expect(await screen.findByRole("dialog", { name: "Modifiche non salvate" })).toBeInTheDocument();
        expect(onOpenChange).not.toHaveBeenCalled();

        // Il pulsante sicuro è quello con il focus: un Invio di troppo non perde niente.
        expect(screen.getByRole("button", { name: "Continua a modificare" })).toHaveFocus();
        await userEvent.click(screen.getByRole("button", { name: "Continua a modificare" }));

        expect(onOpenChange).not.toHaveBeenCalled();
        expect(screen.getByLabelText(/^Nome/)).toHaveValue("Mario");

        await userEvent.keyboard("{Escape}");
        await userEvent.click(await screen.findByRole("button", { name: "Chiudi senza salvare" }));

        expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it("chiede anche chiudendo con la X", async () => {
        const onOpenChange = vi.fn();
        renderWithProviders(<CreateCustomerDialog open onOpenChange={onOpenChange} onSubmit={vi.fn()} />);

        await userEvent.type(screen.getByLabelText(/^Nome/), "Mario");
        await userEvent.click(screen.getByRole("button", { name: "Chiudi" }));

        expect(await screen.findByRole("dialog", { name: "Modifiche non salvate" })).toBeInTheDocument();
        expect(onOpenChange).not.toHaveBeenCalled();
    });

    /** "Annulla" è già la scelta esplicita di rinunciare: una seconda domanda sarebbe di troppo. */
    it("Annulla chiude senza chiedere", async () => {
        const onOpenChange = vi.fn();
        renderWithProviders(<CreateCustomerDialog open onOpenChange={onOpenChange} onSubmit={vi.fn()} />);

        await userEvent.type(screen.getByLabelText(/^Nome/), "Mario");
        await userEvent.click(screen.getByRole("button", { name: "Annulla" }));

        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(screen.queryByText("Modifiche non salvate")).not.toBeInTheDocument();
    });

    /** In modifica il confronto è con i dati di partenza, non con un modulo vuoto. */
    it("in modifica non chiede se i dati sono quelli di partenza", async () => {
        const onOpenChange = vi.fn();
        renderWithProviders(
            <CreateCustomerDialog
                open
                mode="edit"
                initialValues={customer}
                onOpenChange={onOpenChange}
                onSubmit={vi.fn()}
            />
        );

        await waitFor(() => {
            expect(screen.getByLabelText(/^Nome/)).toHaveValue("Mario");
        });
        // Scrivere e poi cancellare riporta il modulo com'era.
        await userEvent.type(screen.getByLabelText(/^Nome/), "x");
        await userEvent.type(screen.getByLabelText(/^Nome/), "{Backspace}");
        await userEvent.keyboard("{Escape}");

        expect(onOpenChange).toHaveBeenCalledWith(false);
    });
});
