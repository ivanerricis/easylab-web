import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { customerCandidatePageSize } from "@/lib/customerLookup";
import { invalidEuroAmountMessage } from "@/lib/euroAmount";

const listDevices = vi.fn();
const listIssues = vi.fn();
const listCustomers = vi.fn();
const listCollaborators = vi.fn();
const listTechnicians = vi.fn();
const getReport = vi.fn();
const createIssue = vi.fn();
const createDevice = vi.fn();
const createCustomer = vi.fn();
const toastError = vi.fn();
const toastSuccess = vi.fn();

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    return {
        ...errors,
        listDevices: (...args: unknown[]) => listDevices(...args),
        listIssues: (...args: unknown[]) => listIssues(...args),
        listCustomers: (...args: unknown[]) => listCustomers(...args),
        listCollaborators: (...args: unknown[]) => listCollaborators(...args),
        listTechnicians: (...args: unknown[]) => listTechnicians(...args),
        getReport: (...args: unknown[]) => getReport(...args),
        createIssue: (...args: unknown[]) => createIssue(...args),
        createDevice: (...args: unknown[]) => createDevice(...args),
        createCustomer: (...args: unknown[]) => createCustomer(...args),
    };
});

vi.mock("sonner", () => ({
    toast: {
        error: (...args: unknown[]) => toastError(...args),
        success: (...args: unknown[]) => toastSuccess(...args),
    },
}));

import CreateReportDialog from "./create/createReportDialog";
import EditReportDialog from "./edit/editReportDialog";
import { renderWithProviders } from "@/test/render";

/**
 * Questi test compilano per davvero un modulo da dieci campi, con i menu di Radix e la ricerca
 * clienti che aspetta la pausa di battitura: i 5 secondi di default non bastano. Un test che
 * scade è peggio di uno lento, perché la sua funzione continua a girare e i suoi tasti finiscono
 * nel DOM del test successivo, facendolo fallire per un motivo che non è suo.
 */
vi.setConfig({ testTimeout: 20000 });

const timestamps = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: null };

const devices = [
    { id: 10, name: "Notebook", ...timestamps },
    { id: 11, name: "Smartphone", ...timestamps },
];

const issues = [
    { id: 20, description: "Schermo rotto", ...timestamps },
    { id: 21, description: "Altro", ...timestamps },
];

const customers = [
    {
        id: 30,
        firstName: "Mario",
        lastName: "Rossi",
        phoneNumber: "333",
        phoneNumberSecondary: null,
        email: null,
        city: null,
        ...timestamps,
    },
];

/** Sceglie un'opzione di un Select di Radix: il trigger è un combobox con l'etichetta del campo. */
const chooseOption = async (label: string | RegExp, option: string) => {
    await userEvent.click(screen.getByRole("combobox", { name: label }));
    await userEvent.click(await screen.findByRole("option", { name: option }));
};

/** Risponde a un campo Sì/No (alimentatore, backup): un gruppo di radio col nome del campo. */
const chooseYesNo = async (label: string | RegExp, answer: "Sì" | "No") => {
    const group = screen.getByRole("radiogroup", { name: label });
    await userEvent.click(within(group).getByRole("radio", { name: answer }));
};

/**
 * Scrive in un campo con suggerimenti e clicca quello indicato.
 *
 * Dieci secondi e non il secondo di default di `findBy`: la lista arriva dopo la pausa di battitura
 * (250ms), la ricerca e un nuovo disegno del dialogo intero, e con la CPU occupata (CI, o altri
 * processi in locale) tutto questo supera il secondo anche se la lista poi compare: misurato con la
 * CPU sotto carico, una lista comparsa 2 secondi dopo la scadenza dell'attesa. Un'attesa più lunga
 * non rallenta i test che passano, finisce appena la voce c'è.
 */
const pickSuggestion = async (field: HTMLElement, text: string, suggestion: string) => {
    await userEvent.type(field, text);
    await userEvent.click(await screen.findByRole("option", { name: suggestion }, { timeout: 10_000 }));
};

beforeEach(() => {
    vi.clearAllMocks();
    listDevices.mockResolvedValue(devices);
    listIssues.mockResolvedValue(issues);
    listCustomers.mockResolvedValue({ items: customers, totalItems: 1, page: 1, pageSize: 8, totalPages: 1 });
    listCollaborators.mockResolvedValue([
        { id: 40, firstName: "Luca", lastName: "Bianchi", phoneNumber: null, ...timestamps },
    ]);
    listTechnicians.mockResolvedValue([
        { id: 50, firstName: "Paolo", lastName: null, phoneNumber: null, vatNumber: null, ...timestamps },
    ]);
});

describe("CreateReportDialog", () => {
    const renderDialog = (onSubmit = vi.fn()) => {
        renderWithProviders(<CreateReportDialog open onOpenChange={() => {}} onSubmit={onSubmit} />);
        return onSubmit;
    };

    it("segnala tutti i campi obbligatori in una volta, con il focus sul primo", async () => {
        const onSubmit = renderDialog();
        await waitFor(() => {
            expect(listIssues).toHaveBeenCalled();
        });

        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
            "Seleziona un cliente",
            "Seleziona un dispositivo",
            "Seleziona un difetto",
            "Seleziona se l'alimentatore è presente",
            "Seleziona se deve essere effettuato il backup dati",
        ]);
        expect(screen.getByLabelText(/^Cliente/)).toHaveFocus();
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("alimentatore e backup partono senza nessuna risposta scelta", () => {
        renderDialog();

        for (const name of ["Alimentatore presente", "Backup dati"]) {
            const radios = within(screen.getByRole("radiogroup", { name })).getAllByRole("radio");

            expect(radios.map((radio) => radio.textContent)).toEqual(["Sì", "No"]);
            for (const radio of radios) {
                expect(radio).toHaveAttribute("aria-checked", "false");
            }
        }
    });

    it("rispondere a alimentatore o backup toglie solo l'errore di quel campo", async () => {
        renderDialog();
        await waitFor(() => {
            expect(listIssues).toHaveBeenCalled();
        });

        await userEvent.click(screen.getByRole("button", { name: "Salva" }));
        expect(screen.getByText("Seleziona se l'alimentatore è presente")).toBeInTheDocument();
        expect(screen.getByRole("radiogroup", { name: "Alimentatore presente" })).toHaveAttribute(
            "aria-describedby",
            "charger-error"
        );

        await chooseYesNo("Alimentatore presente", "No");

        expect(screen.queryByText("Seleziona se l'alimentatore è presente")).not.toBeInTheDocument();
        expect(screen.getByText("Seleziona se deve essere effettuato il backup dati")).toBeInTheDocument();
        expect(
            within(screen.getByRole("radiogroup", { name: "Alimentatore presente" })).getByRole("radio", { name: "No" })
        ).toHaveAttribute("aria-checked", "true");

        await chooseYesNo("Backup dati", "Sì");

        expect(screen.queryByText("Seleziona se deve essere effettuato il backup dati")).not.toBeInTheDocument();
    });

    it("con tutto il resto compilato, il focus va sull'alimentatore e poi sul backup", async () => {
        renderDialog();
        await waitFor(() => {
            expect(listIssues).toHaveBeenCalled();
        });

        await pickSuggestion(screen.getByLabelText(/^Cliente/), "mario", "Mario Rossi - 333");
        await pickSuggestion(screen.getByLabelText(/^Tipologia dispositivo/), "note", "Notebook");
        await pickSuggestion(screen.getByLabelText(/^Difetto/), "schermo", "Schermo rotto");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(
            within(screen.getByRole("radiogroup", { name: "Alimentatore presente" })).getAllByRole("radio")[0]
        ).toHaveFocus();

        await chooseYesNo("Alimentatore presente", "Sì");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(within(screen.getByRole("radiogroup", { name: "Backup dati" })).getAllByRole("radio")[0]).toHaveFocus();
    });

    /** La casella del difetto serve a cercare nel catalogo, non a inventare voci nuove. */
    it("rifiuta un difetto che non è nel catalogo", async () => {
        renderDialog();
        await waitFor(() => {
            expect(listIssues).toHaveBeenCalled();
        });

        await userEvent.type(screen.getByLabelText(/^Difetto/), "Tastiera bagnata");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(screen.getByText(/Seleziona un difetto esistente, oppure creane uno nuovo/)).toBeInTheDocument();
    });

    it("consegna gli id risolti dai cataloghi, senza descrizione per un difetto normale", async () => {
        const onSubmit = renderDialog();
        await waitFor(() => {
            expect(listIssues).toHaveBeenCalled();
        });

        await pickSuggestion(screen.getByLabelText(/^Cliente/), "mario", "Mario Rossi - 333");
        await pickSuggestion(screen.getByLabelText(/^Tipologia dispositivo/), "note", "Notebook");
        await pickSuggestion(screen.getByLabelText(/^Difetto/), "schermo", "Schermo rotto");
        expect(screen.queryByLabelText(/^Problema riscontrato/)).not.toBeInTheDocument();
        await userEvent.type(screen.getByLabelText("Password sblocco"), "1234");
        await chooseYesNo(/^Alimentatore presente/, "Sì");
        await chooseYesNo(/^Backup dati/, "No");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalled();
        });
        expect(onSubmit.mock.calls[0][0]).toMatchObject({
            customer: "Mario Rossi - 333",
            customerId: 30,
            deviceId: 10,
            issueId: 20,
            issueDescription: null,
            password: "1234",
            charger: true,
            dataBackup: false,
        });
        expect(listCustomers).toHaveBeenCalledWith({ pageSize: 8, search: "mario", signal: expect.any(AbortSignal) });
        // L'avviso di creazione lo dà la pagina, con il numero e le azioni (`showCreatedToast`).
        expect(toastSuccess).not.toHaveBeenCalled();
    });

    /** Dalla scheda del cliente: la casella è già compilata e il cliente già risolto per id. */
    it("parte dal cliente passato, e il modulo non risulta modificato finché non lo si tocca", async () => {
        const onSubmit = vi.fn();
        const onOpenChange = vi.fn();
        renderWithProviders(
            <CreateReportDialog
                open
                onOpenChange={onOpenChange}
                onSubmit={onSubmit}
                initialCustomer={{
                    id: 77,
                    kind: "private",
                    companyName: null,
                    firstName: "Anna",
                    lastName: null,
                    phoneNumber: "081",
                    phoneNumberSecondary: null,
                    email: null,
                    city: null,
                    createdAt: "2026-01-01T00:00:00.000Z",
                    updatedAt: null,
                }}
            />
        );
        await waitFor(() => {
            expect(listIssues).toHaveBeenCalled();
        });

        expect(screen.getByLabelText(/^Cliente/)).toHaveValue("Anna - 081");
        // Nessuna modifica: chiudere non chiede conferma.
        await userEvent.keyboard("{Escape}");
        expect(onOpenChange).toHaveBeenCalledWith(false);

        await pickSuggestion(screen.getByLabelText(/^Tipologia dispositivo/), "note", "Notebook");
        await pickSuggestion(screen.getByLabelText(/^Difetto/), "schermo", "Schermo rotto");
        await chooseYesNo(/^Alimentatore presente/, "No");
        await chooseYesNo(/^Backup dati/, "No");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalled();
        });
        expect(onSubmit.mock.calls[0][0]).toMatchObject({ customer: "Anna - 081", customerId: 77 });
    });

    /**
     * Q10: il cliente arriva già risolto dalla sua scheda, con l'intera etichetta ("Anna - 081")
     * già scritta nella casella: prima, dopo la pausa di battitura, partiva comunque una ricerca
     * inutile con quel testo, perché il campo non sapeva che il valore era già stato scelto.
     */
    it("non cerca il cliente già passato dalla sua scheda", async () => {
        renderWithProviders(
            <CreateReportDialog
                open
                onOpenChange={() => {}}
                onSubmit={vi.fn()}
                initialCustomer={{
                    id: 77,
                    kind: "private",
                    companyName: null,
                    firstName: "Anna",
                    lastName: null,
                    phoneNumber: "081",
                    phoneNumberSecondary: null,
                    email: null,
                    city: null,
                    createdAt: "2026-01-01T00:00:00.000Z",
                    updatedAt: null,
                }}
            />
        );
        await waitFor(() => {
            expect(listIssues).toHaveBeenCalled();
        });
        expect(screen.getByLabelText(/^Cliente/)).toHaveValue("Anna - 081");

        // Più della pausa di battitura (250ms) di `InputWithAdd`: se una ricerca fosse partita,
        // a questo punto sarebbe già stata chiamata.
        await new Promise((resolve) => setTimeout(resolve, 400));

        expect(listCustomers).not.toHaveBeenCalled();
    });

    /**
     * Con "Altro" l'etichetta del catalogo non dice niente al cliente: sulla ricevuta va il
     * problema scritto qui, che quindi diventa obbligatorio.
     */
    it("con il difetto 'Altro' pretende e consegna il problema scritto a mano", async () => {
        const onSubmit = renderDialog();
        await waitFor(() => {
            expect(listIssues).toHaveBeenCalled();
        });

        await pickSuggestion(screen.getByLabelText(/^Cliente/), "mario", "Mario Rossi - 333");
        await pickSuggestion(screen.getByLabelText(/^Tipologia dispositivo/), "smart", "Smartphone");
        await pickSuggestion(screen.getByLabelText(/^Difetto/), "alt", "Altro");
        await chooseYesNo(/^Alimentatore presente/, "No");
        await chooseYesNo(/^Backup dati/, "Sì");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(screen.getByRole("alert")).toHaveTextContent('Con il difetto "Altro" va descritto il problema');
        expect(onSubmit).not.toHaveBeenCalled();

        await userEvent.type(screen.getByLabelText(/^Problema riscontrato/), "  Non carica la batteria  ");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalled();
        });
        expect(onSubmit.mock.calls[0][0]).toMatchObject({ issueId: 21, issueDescription: "Non carica la batteria" });
    });

    it("lascia al chiamante cliente e dispositivo scritti a mano, senza id", async () => {
        const onSubmit = renderDialog();
        await waitFor(() => {
            expect(listIssues).toHaveBeenCalled();
        });

        await userEvent.type(screen.getByLabelText(/^Cliente/), "Mario Rossi");
        await userEvent.type(screen.getByLabelText(/^Tipologia dispositivo/), "Tablet");
        await pickSuggestion(screen.getByLabelText(/^Difetto/), "schermo", "Schermo rotto");
        await chooseYesNo(/^Alimentatore presente/, "No");
        await chooseYesNo(/^Backup dati/, "No");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalled();
        });
        expect(onSubmit.mock.calls[0][0]).toMatchObject({ customer: "Mario Rossi", customerId: null, deviceId: null });
    });

    it("crea al volo un difetto nuovo e lo rende subito selezionabile", async () => {
        createIssue.mockResolvedValue({ id: 22, description: "Tastiera bagnata", ...timestamps });
        renderDialog();
        await waitFor(() => {
            expect(listIssues).toHaveBeenCalled();
        });

        await pickSuggestion(screen.getByLabelText(/^Difetto/), "Tastiera bagnata", 'Crea "Tastiera bagnata"');

        expect(createIssue).toHaveBeenCalledWith({ description: "Tastiera bagnata" });
        expect(screen.getByLabelText(/^Difetto/)).toHaveValue("Tastiera bagnata");
    });
    it("se i cataloghi non si caricano lo dice, e il modulo resta utilizzabile", async () => {
        listDevices.mockRejectedValue(new Error("Catalogo non disponibile"));
        renderDialog();

        await waitFor(() => {
            expect(toastError).toHaveBeenCalledWith("Catalogo non disponibile");
        });
        expect(screen.getByLabelText(/^Cliente/)).toBeEnabled();
    });

    it("se il salvataggio fallisce lo dice e il dialogo resta aperto con i dati scritti", async () => {
        const onSubmit = vi.fn().mockRejectedValue(new Error("Numero report esaurito"));
        const onOpenChange = vi.fn();
        renderWithProviders(<CreateReportDialog open onOpenChange={onOpenChange} onSubmit={onSubmit} />);
        await waitFor(() => {
            expect(listIssues).toHaveBeenCalled();
        });

        await userEvent.type(screen.getByLabelText(/^Cliente/), "Mario Rossi");
        await userEvent.type(screen.getByLabelText(/^Tipologia dispositivo/), "Tablet");
        await pickSuggestion(screen.getByLabelText(/^Difetto/), "schermo", "Schermo rotto");
        await chooseYesNo(/^Alimentatore presente/, "No");
        await chooseYesNo(/^Backup dati/, "No");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(toastError).toHaveBeenCalledWith("Numero report esaurito");
        });
        expect(onOpenChange).not.toHaveBeenCalled();
        expect(screen.getByLabelText(/^Cliente/)).toHaveValue("Mario Rossi");
        expect(screen.getByRole("button", { name: "Salva" })).toBeEnabled();
    });

    /** Un cliente creato dal "+" entra nella casella già risolto: il report parte con il suo id. */
    it("crea un cliente dal pulsante + e lo seleziona", async () => {
        createCustomer.mockResolvedValue({
            id: 99,
            firstName: "Luigi",
            lastName: null,
            phoneNumber: "555",
            phoneNumberSecondary: null,
            email: null,
            city: null,
            ...timestamps,
        });
        renderDialog();
        await waitFor(() => {
            expect(listIssues).toHaveBeenCalled();
        });

        await userEvent.click(screen.getByRole("button", { name: "Crea nuovo cliente" }));
        const dialog = await screen.findByRole("dialog", { name: "Nuovo cliente" });
        await userEvent.type(within(dialog).getByLabelText(/^Nome/), " Luigi ");
        await userEvent.type(within(dialog).getByLabelText(/^Telefono 1/), "555 123456");
        await userEvent.click(within(dialog).getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(screen.getByLabelText(/^Cliente/)).toHaveValue("Luigi - 555");
        });
        expect(createCustomer).toHaveBeenCalledWith(
            expect.objectContaining({ firstName: "Luigi", phoneNumber: "555 123456", lastName: null })
        );
    });

    it("crea un dispositivo dal pulsante + e lo seleziona col nome dato dal server", async () => {
        createDevice.mockResolvedValue({ id: 12, name: "Tablet Samsung", ...timestamps });
        renderDialog();
        await waitFor(() => {
            expect(listIssues).toHaveBeenCalled();
        });

        await userEvent.click(screen.getByRole("button", { name: "Crea nuovo dispositivo" }));
        const dialog = await screen.findByRole("dialog", { name: "Nuovo dispositivo" });
        await userEvent.type(within(dialog).getByLabelText(/^Nome dispositivo/), "  Tablet Samsung ");
        await userEvent.click(within(dialog).getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(screen.getByLabelText(/^Tipologia dispositivo/)).toHaveValue("Tablet Samsung");
        });
        expect(createDevice).toHaveBeenCalledWith({ name: "Tablet Samsung" });
    });

    it("crea un difetto dal pulsante + e lo seleziona", async () => {
        createIssue.mockResolvedValue({ id: 23, description: "Cerniera rotta", ...timestamps });
        renderDialog();
        await waitFor(() => {
            expect(listIssues).toHaveBeenCalled();
        });

        await userEvent.click(screen.getByRole("button", { name: "Crea nuovo difetto" }));
        const dialog = await screen.findByRole("dialog", { name: "Nuovo difetto" });
        await userEvent.type(within(dialog).getByLabelText(/^Descrizione/), " Cerniera rotta ");
        await userEvent.click(within(dialog).getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(screen.getByLabelText(/^Difetto/)).toHaveValue("Cerniera rotta");
        });
        expect(createIssue).toHaveBeenCalledWith({ description: "Cerniera rotta" });
    });
    /** Su telefono le tre sezioni diventano tre passi (vedi `reportSteps`). */
    // Fra i test più lunghi (il cliente si cerca e si sceglie, poi tre passi): sotto carico i 20 secondi
    // di default del file non bastavano.
    describe("su telefono, a passi", { timeout: 60_000 }, () => {
        const desktopWidth = window.innerWidth;

        beforeEach(() => {
            window.innerWidth = 390;
            return () => {
                window.innerWidth = desktopWidth;
            };
        });

        it("mostra una sezione alla volta e controlla solo i campi del passo visibile", async () => {
            const onSubmit = renderDialog();
            await waitFor(() => {
                expect(listIssues).toHaveBeenCalled();
            });

            expect(screen.getByText("Passo 1 di 2:")).toBeInTheDocument();
            expect(screen.queryByLabelText(/^Alimentatore presente/)).not.toBeInTheDocument();
            expect(screen.queryByRole("button", { name: "Salva" })).not.toBeInTheDocument();

            await userEvent.click(screen.getByRole("button", { name: "Avanti" }));
            // Solo i campi del primo passo: alimentatore e backup non si sono ancora visti.
            expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
                "Seleziona un cliente",
                "Seleziona un dispositivo",
                "Seleziona un difetto",
            ]);

            await pickSuggestion(screen.getByLabelText(/^Cliente/), "mario", "Mario Rossi - 333");
            await pickSuggestion(screen.getByLabelText(/^Tipologia dispositivo/), "note", "Notebook");
            await pickSuggestion(screen.getByLabelText(/^Difetto/), "schermo", "Schermo rotto");
            await userEvent.click(screen.getByRole("button", { name: "Avanti" }));

            // Il cliente è stato scelto dai suggerimenti, quindi l'id c'è già e "Avanti" non lo
            // verifica sul server (quel percorso ha i suoi test, sotto).
            expect(
                await screen.findByRole("radiogroup", { name: /^Alimentatore presente/ }, { timeout: 5000 })
            ).toBeInTheDocument();
            // "Indietro" torna al passo prima senza perdere quanto scritto.
            await userEvent.click(screen.getByRole("button", { name: "Indietro" }));
            expect(screen.getByLabelText(/^Cliente/)).toHaveValue("Mario Rossi - 333");
            expect(screen.getByLabelText(/^Difetto/)).toHaveValue("Schermo rotto");
            await userEvent.click(screen.getByRole("button", { name: "Avanti" }));

            await chooseYesNo(/^Alimentatore presente/, "Sì");
            await chooseYesNo(/^Backup dati/, "No");
            await userEvent.click(screen.getByRole("button", { name: "Salva" }));

            await waitFor(() => {
                expect(onSubmit).toHaveBeenCalled();
            });
            expect(onSubmit.mock.calls[0][0]).toMatchObject({
                customer: "Mario Rossi - 333",
                customerId: 30,
                deviceId: 10,
                issueId: 20,
            });
        });

        it("un cliente che non esiste si ferma su Avanti, con l'errore sul campo", async () => {
            renderDialog();
            await waitFor(() => {
                expect(listIssues).toHaveBeenCalled();
            });
            listCustomers.mockResolvedValue({ items: [], totalItems: 0, page: 1, pageSize: 8, totalPages: 0 });

            await userEvent.type(screen.getByLabelText(/^Cliente/), "Cliente Inventato");
            await pickSuggestion(screen.getByLabelText(/^Tipologia dispositivo/), "note", "Notebook");
            await pickSuggestion(screen.getByLabelText(/^Difetto/), "schermo", "Schermo rotto");
            await userEvent.click(screen.getByRole("button", { name: "Avanti" }));

            expect(await screen.findByRole("alert")).toHaveTextContent(
                "Seleziona un cliente esistente o creane uno nuovo."
            );
            expect(screen.getByText("Passo 1 di 2:")).toBeInTheDocument();
            expect(screen.getByLabelText(/^Cliente/)).toHaveFocus();
        });

        it("il pulsante resta occupato mentre verifica il cliente", async () => {
            renderDialog();
            await waitFor(() => {
                expect(listIssues).toHaveBeenCalled();
            });

            await userEvent.type(screen.getByLabelText(/^Cliente/), "Mario Rossi");
            await pickSuggestion(screen.getByLabelText(/^Tipologia dispositivo/), "note", "Notebook");
            await pickSuggestion(screen.getByLabelText(/^Difetto/), "schermo", "Schermo rotto");

            // Resta in sospeso solo la verifica di "Avanti" (`findCustomerByText`, che chiede i
            // candidati a pagine da `customerCandidatePageSize`). Prima si sospendeva la prossima
            // chiamata qualunque: se la ricerca dei suggerimenti, che parte 250ms dopo l'ultima
            // lettera, arrivava dopo questo punto, `answer` risolveva lei e la verifica restava
            // appesa per sempre. In CI capitava (2026-10-16): passo 2 mai comparso, 5s di attesa.
            let answer: (value: unknown) => void = () => {};
            listCustomers.mockImplementation(({ pageSize }: { pageSize: number }) =>
                pageSize === customerCandidatePageSize
                    ? new Promise((resolve) => {
                          answer = resolve;
                      })
                    : Promise.resolve({ items: customers, totalItems: 1, page: 1, pageSize, totalPages: 1 })
            );
            await userEvent.click(screen.getByRole("button", { name: "Avanti" }));

            expect(await screen.findByRole("button", { name: "Verifica..." })).toBeDisabled();

            answer({ items: customers, totalItems: 1, page: 1, pageSize: 1000, totalPages: 1 });
            expect(
                await screen.findByRole("radiogroup", { name: /^Alimentatore presente/ }, { timeout: 5000 })
            ).toBeInTheDocument();
        });

        it("se la verifica del cliente fallisce mostra l'errore sul campo e resta al primo passo", async () => {
            renderDialog();
            await waitFor(() => {
                expect(listIssues).toHaveBeenCalled();
            });

            await userEvent.type(screen.getByLabelText(/^Cliente/), "Mario Rossi");
            await pickSuggestion(screen.getByLabelText(/^Tipologia dispositivo/), "note", "Notebook");
            await pickSuggestion(screen.getByLabelText(/^Difetto/), "schermo", "Schermo rotto");
            listCustomers.mockImplementation(({ pageSize }: { pageSize: number }) =>
                pageSize === customerCandidatePageSize
                    ? Promise.reject(new Error("Ricerca clienti non disponibile"))
                    : Promise.resolve({ items: customers, totalItems: 1, page: 1, pageSize, totalPages: 1 })
            );
            await userEvent.click(screen.getByRole("button", { name: "Avanti" }));

            expect(await screen.findByRole("alert")).toHaveTextContent("Ricerca clienti non disponibile");
            expect(screen.getByText("Passo 1 di 2:")).toBeInTheDocument();
            expect(screen.getByRole("button", { name: "Avanti" })).toBeEnabled();
        });
    });
});

describe("EditReportDialog", () => {
    const report = {
        id: 7,
        customerId: 30,
        deviceId: 10,
        issueId: 20,
        // Pagato in contanti: lo stato per cui si vedono pagamento e "Prezzo interno", e che chiede il collaboratore.
        collaboratorId: 40,
        technicianId: 50,
        technicianPrice: 25,
        note: null,
        password: "0000",
        issueDescription: null,
        serviceDescription: null,
        dataBackup: false,
        charger: true,
        alerted: false,
        pickedUp: false,
        settlement: "paid",
        price: 80,
        paymentMethod: "cash",
        invoiceNumber: null,
        invoiceDate: null,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: null,
    };

    const renderDialog = async (onSubmit = vi.fn().mockResolvedValue(undefined), onOpenChange = vi.fn()) => {
        renderWithProviders(
            <EditReportDialog
                open
                reportId={7}
                customerName="Mario Rossi"
                onOpenChange={onOpenChange}
                onSubmit={onSubmit}
            />
        );
        await screen.findByLabelText("Password sblocco");
        return onSubmit;
    };

    beforeEach(() => {
        getReport.mockResolvedValue(report);
    });

    it("carica il report e ne mostra i valori", async () => {
        await renderDialog();

        expect(getReport).toHaveBeenCalledWith(7);
        expect(screen.getByRole("dialog", { name: "Modifica report #7" })).toBeInTheDocument();
        expect(screen.getByLabelText("Password sblocco")).toHaveValue("0000");
        expect(screen.getByRole("combobox", { name: /^Dispositivo/ })).toHaveTextContent("Notebook");
        expect(screen.getByRole("combobox", { name: "Tecnico" })).toHaveTextContent("Paolo");
        expect(screen.getByLabelText(/^Prezzo interno/)).toHaveValue("80");
        expect(screen.getByRole("radio", { name: "Pagato" })).toBeChecked();
        expect(screen.getByRole("radio", { name: "Contanti" })).toBeChecked();
        expect(screen.getByRole("checkbox", { name: "Alimentatore presente" })).toBeChecked();
    });

    it("chiude con un errore se il report non si carica", async () => {
        getReport.mockRejectedValue(new Error("Report non trovato"));
        const onOpenChange = vi.fn();
        renderWithProviders(
            <EditReportDialog open reportId={7} customerName="" onOpenChange={onOpenChange} onSubmit={vi.fn()} />
        );

        await waitFor(() => {
            expect(onOpenChange).toHaveBeenCalledWith(false);
        });
        expect(toastError).toHaveBeenCalledWith("Report non trovato");
    });

    it("consegna i valori, con i campi di testo vuoti come null", async () => {
        const onSubmit = await renderDialog();

        await userEvent.type(screen.getByLabelText("Descrizione intervento"), "  Sostituito display  ");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalled();
        });
        expect(onSubmit.mock.calls[0][0]).toEqual({
            reportId: 7,
            customerId: 30,
            deviceId: 10,
            issueId: 20,
            collaboratorId: 40,
            technicianId: 50,
            technicianPrice: 25,
            issueDescription: null,
            serviceDescription: "Sostituito display",
            note: null,
            password: "0000",
            settlement: "paid",
            paymentMethod: "cash",
            internalPrice: 80,
            invoiceNumber: null,
            invoiceDate: null,
            dataBackup: false,
            charger: true,
            alerted: false,
            pickedUp: false,
        });
    });

    it("consegna pickedUp a true quando si spunta Ritirato", async () => {
        const onSubmit = await renderDialog();

        await userEvent.click(screen.getByRole("checkbox", { name: "Ritirato" }));
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalled();
        });
        expect(onSubmit.mock.calls[0][0]).toMatchObject({ pickedUp: true, alerted: false, settlement: "paid" });
    });

    it("Avvisato e Ritirato stanno nel riquadro Avanzamento, lo stato nel riquadro Stato", async () => {
        await renderDialog();

        const avvisato = screen.getByRole("checkbox", { name: "Avvisato" });
        const ritirato = screen.getByRole("checkbox", { name: "Ritirato" });
        expect(avvisato.compareDocumentPosition(ritirato) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(screen.getByRole("heading", { name: "Avanzamento" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Stato" })).toBeInTheDocument();
        // Niente più "Report chiuso", "Da fatturare" a parte né il vecchio "Non pagato".
        expect(screen.queryByRole("checkbox", { name: "Report chiuso" })).not.toBeInTheDocument();
        expect(screen.queryByRole("radio", { name: "Non pagato" })).not.toBeInTheDocument();
        expect(
            screen.getAllByRole("radio", { name: /^(Aperto|Pagato|Da fatturare|Fatturato|Non dovuto)$/ })
        ).toHaveLength(5);
    });

    /** Un report chiuso senza collaboratore non direbbe chi l'ha lavorato. */
    it("non chiude un report senza collaboratore", async () => {
        getReport.mockResolvedValue({ ...report, collaboratorId: null });
        const onSubmit = await renderDialog();

        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(screen.getByRole("alert")).toHaveTextContent(
            "Per chiudere un report è necessario selezionare un collaboratore"
        );
        expect(onSubmit).not.toHaveBeenCalled();

        await chooseOption(/^Collaboratore/, "Luca Bianchi");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ settlement: "paid", collaboratorId: 40 }));
        });
    });

    it("da aperto il collaboratore è facoltativo", async () => {
        getReport.mockResolvedValue({ ...report, collaboratorId: null, settlement: null });
        const onSubmit = await renderDialog();

        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ settlement: null, collaboratorId: null }));
        });
    });

    it("con contanti o carta non accetta un prezzo a zero", async () => {
        const onSubmit = await renderDialog();

        await userEvent.clear(screen.getByLabelText(/^Prezzo interno/));
        await userEvent.type(screen.getByLabelText(/^Prezzo interno/), "0");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(screen.getByRole("alert")).toHaveTextContent(
            "Se il pagamento è in contanti o con carta, il prezzo deve essere maggiore di 0"
        );
        expect(onSubmit).not.toHaveBeenCalled();
    });

    /** Come per gli interventi: i valori restano nel modulo cambiando stato, e si ripuliscono solo al salvataggio. */
    it("cambiando stato il pagamento e il prezzo restano nel modulo, ma si salva solo ciò che lo stato prevede", async () => {
        const onSubmit = await renderDialog();

        await userEvent.click(screen.getByRole("radio", { name: "Non dovuto" }));
        expect(screen.queryByLabelText("Prezzo interno")).not.toBeInTheDocument();
        expect(screen.queryByRole("radio", { name: "Contanti" })).not.toBeInTheDocument();

        // Tornando a "Pagato" il prezzo e il metodo di prima ci sono ancora.
        await userEvent.click(screen.getByRole("radio", { name: "Pagato" }));
        expect(screen.getByLabelText(/^Prezzo interno/)).toHaveValue("80");
        expect(screen.getByRole("radio", { name: "Contanti" })).toBeChecked();

        await userEvent.click(screen.getByRole("radio", { name: "Non dovuto" }));
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({
                    settlement: "not_due",
                    paymentMethod: "non_paid",
                    internalPrice: 0,
                    invoiceNumber: null,
                    invoiceDate: null,
                })
            );
        });
    });

    it("un report aperto tiene il prezzo interno scritto e lo salva", async () => {
        getReport.mockResolvedValue({ ...report, settlement: null, paymentMethod: "non_paid", price: 35 });
        const onSubmit = await renderDialog();

        expect(screen.getByLabelText("Prezzo interno")).toHaveValue("35");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({ settlement: null, paymentMethod: "non_paid", internalPrice: 35 })
            );
        });
    });

    it("Pagato chiede contanti o carta: con 'Con la fattura' non c'è e il metodo va scelto", async () => {
        getReport.mockResolvedValue({ ...report, settlement: "to_invoice", paymentMethod: "non_paid", price: 0 });
        const onSubmit = await renderDialog();

        // Da fatturare ammette anche il pagamento con la fattura: il prezzo interno c'è ma è facoltativo.
        expect(screen.getByRole("radio", { name: "Fattura" })).toBeChecked();
        expect(screen.getByLabelText("Prezzo interno")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("radio", { name: "Pagato" }));
        expect(screen.queryByRole("radio", { name: "Fattura" })).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(screen.getByRole("alert")).toHaveTextContent("Indica se è stato pagato in contanti o con carta");
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("Fatturato propone la data di oggi, chiede il numero e li consegna", async () => {
        const onSubmit = await renderDialog();

        await userEvent.click(screen.getByRole("radio", { name: "Fatturato" }));
        expect(screen.getByLabelText(/^Numero fattura/)).toHaveValue("");

        await userEvent.click(screen.getByRole("button", { name: "Salva" }));
        expect(screen.getByRole("alert")).toHaveTextContent("Il numero della fattura è obbligatorio");
        expect(onSubmit).not.toHaveBeenCalled();

        await userEvent.type(screen.getByLabelText(/^Numero fattura/), " 12 ");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({
                    settlement: "invoiced",
                    paymentMethod: "cash",
                    internalPrice: 80,
                    invoiceNumber: "12",
                    invoiceDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
                })
            );
        });
    });

    it("rifiuta prezzi negativi", async () => {
        const onSubmit = await renderDialog();

        await userEvent.clear(screen.getByLabelText("Prezzo lavoro tecnico"));
        await userEvent.type(screen.getByLabelText("Prezzo lavoro tecnico"), "-5");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(screen.getByRole("alert")).toHaveTextContent(
            "Il prezzo del tecnico deve essere maggiore o uguale a zero"
        );
        expect(screen.getByLabelText("Prezzo lavoro tecnico")).toHaveFocus();
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("passando ad 'Altro' chiede il problema e lo consegna", async () => {
        const onSubmit = await renderDialog();

        await chooseOption(/^Difetto catalogo/, "Altro");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));
        expect(screen.getByRole("alert")).toHaveTextContent('Con il difetto "Altro" va descritto il problema');

        await userEvent.type(screen.getByLabelText(/^Problema riscontrato/), "Ventola rumorosa");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({ issueId: 21, issueDescription: "Ventola rumorosa" })
            );
        });
    });

    /**
     * Tornando a un difetto normale il problema scritto a mano va azzerato: altrimenti la
     * ricevuta stamperebbe una descrizione rimasta da una scelta precedente.
     */
    it("azzera il problema scritto quando il difetto non è più 'Altro'", async () => {
        getReport.mockResolvedValue({ ...report, issueId: 21, issueDescription: "Ventola rumorosa" });
        const onSubmit = await renderDialog();
        expect(screen.getByLabelText(/^Problema riscontrato/)).toHaveValue("Ventola rumorosa");

        await chooseOption(/^Difetto catalogo/, "Schermo rotto");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ issueId: 20, issueDescription: null }));
        });
    });

    it("se il salvataggio fallisce resta aperto con l'errore", async () => {
        const onOpenChange = vi.fn();
        await renderDialog(vi.fn().mockRejectedValue(new Error("Conflitto")), onOpenChange);

        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(toastError).toHaveBeenCalledWith("Conflitto");
        });
        expect(onOpenChange).not.toHaveBeenCalled();
        expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Salva" })).toBeEnabled();
    });

    it("annullando chiude senza salvare", async () => {
        const onOpenChange = vi.fn();
        const onSubmit = await renderDialog(vi.fn(), onOpenChange);

        await userEvent.click(screen.getByRole("button", { name: "Annulla" }));

        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("carica collaboratore e tecnico assegnati, e senza tecnico lo lascia scegliere", async () => {
        getReport.mockResolvedValue({ ...report, collaboratorId: 40, technicianId: null, technicianPrice: 0 });
        const onSubmit = await renderDialog();

        expect(screen.getByRole("combobox", { name: /^Collaboratore/ })).toHaveTextContent("Luca Bianchi");

        await chooseOption("Tecnico", "Paolo");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ collaboratorId: 40, technicianId: 50 }));
        });
    });

    it("cambiare il dispositivo lo consegna", async () => {
        const onSubmit = await renderDialog();

        await chooseOption(/^Dispositivo/, "Smartphone");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ deviceId: 11 }));
        });
    });

    it("un dispositivo o un difetto non validi nel report si segnalano sul campo", async () => {
        getReport.mockResolvedValue({ ...report, deviceId: 0, issueId: 0 });
        const onSubmit = await renderDialog();

        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
            "Seleziona un dispositivo valido",
            "Seleziona un difetto valido",
        ]);
        expect(onSubmit).not.toHaveBeenCalled();

        // Scegliere un dispositivo valido toglie solo il suo errore.
        await chooseOption(/^Dispositivo/, "Notebook");
        expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual(["Seleziona un difetto valido"]);
    });

    it("un importo scritto male o negativo non diventa zero in silenzio", async () => {
        const onSubmit = await renderDialog();

        await userEvent.clear(screen.getByLabelText("Prezzo lavoro tecnico"));
        await userEvent.type(screen.getByLabelText("Prezzo lavoro tecnico"), "abc");
        await userEvent.clear(screen.getByLabelText(/^Prezzo interno/));
        await userEvent.type(screen.getByLabelText(/^Prezzo interno/), "-5");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
            invalidEuroAmountMessage,
            "Se il pagamento è in contanti o con carta, il prezzo deve essere maggiore di 0",
        ]);
        expect(onSubmit).not.toHaveBeenCalled();

        await userEvent.clear(screen.getByLabelText(/^Prezzo interno/));
        await userEvent.type(screen.getByLabelText(/^Prezzo interno/), "abc");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
            invalidEuroAmountMessage,
            invalidEuroAmountMessage,
        ]);
    });

    it("accetta l'importo con la virgola e un campo vuoto vale zero", async () => {
        const onSubmit = await renderDialog();

        await userEvent.clear(screen.getByLabelText(/^Prezzo interno/));
        await userEvent.type(screen.getByLabelText(/^Prezzo interno/), "12,50");
        await userEvent.clear(screen.getByLabelText("Prezzo lavoro tecnico"));
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ internalPrice: 12.5, technicianPrice: 0 }));
        });
    });

    it("se il cliente del report non è valido avvisa e non salva", async () => {
        getReport.mockResolvedValue({ ...report, customerId: 0 });
        const onSubmit = await renderDialog();

        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(toastError).toHaveBeenCalledWith("Seleziona un cliente valido");
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("consegna password e note ripulite dagli spazi, e le svuotate come null", async () => {
        getReport.mockResolvedValue({ ...report, note: "vecchia nota" });
        const onSubmit = await renderDialog();

        await userEvent.clear(screen.getByLabelText("Password sblocco"));
        await userEvent.type(screen.getByLabelText("Password sblocco"), "  9999 ");
        await userEvent.clear(screen.getByLabelText("Note"));
        await userEvent.type(screen.getByLabelText("Note"), "   ");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ password: "9999", note: null }));
        });
    });
});
