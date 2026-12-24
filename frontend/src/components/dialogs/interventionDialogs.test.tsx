import type { ComponentProps } from "react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listCollaborators = vi.fn();
const listCustomers = vi.fn();
const getIntervention = vi.fn();
const listContracts = vi.fn();
const listDevices = vi.fn();
const listIssues = vi.fn();
const getContract = vi.fn();
const createCustomer = vi.fn();
const listCustomerDevices = vi.fn();
const createCustomerDevice = vi.fn();
const toastError = vi.fn();
const toastSuccess = vi.fn();

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    return {
        ...errors,
        listCollaborators: (...args: unknown[]) => listCollaborators(...args),
        listCustomers: (...args: unknown[]) => listCustomers(...args),
        getIntervention: (...args: unknown[]) => getIntervention(...args),
        listContracts: (...args: unknown[]) => listContracts(...args),
        listDevices: (...args: unknown[]) => listDevices(...args),
        listIssues: (...args: unknown[]) => listIssues(...args),
        getContract: (...args: unknown[]) => getContract(...args),
        createCustomer: (...args: unknown[]) => createCustomer(...args),
        listCustomerDevices: (...args: unknown[]) => listCustomerDevices(...args),
        createCustomerDevice: (...args: unknown[]) => createCustomerDevice(...args),
    };
});

vi.mock("sonner", () => ({
    toast: {
        error: (...args: unknown[]) => toastError(...args),
        success: (...args: unknown[]) => toastSuccess(...args),
    },
}));

import { AuthProviderContext, initialAuthProviderState } from "@/components/auth-provider-context";
import CreateInterventionDialog from "./create/createInterventionDialog";
import EditInterventionDialog from "./edit/editInterventionDialog";
import { renderWithProviders } from "@/test/render";

// Moduli lunghi con menu di Radix e ricerca con debounce: vedi i test dei dialoghi di creazione.
vi.setConfig({ testTimeout: 20000 });

const timestamps = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: null };

const chooseOption = async (label: string | RegExp, option: string | RegExp) => {
    await userEvent.click(screen.getByRole("combobox", { name: label }));
    await userEvent.click(await screen.findByRole("option", { name: option }));
};

/** I campi orario sono `TimeField`: si scrive l'orario e si esce dal campo, che lo conferma. */
const setTime = (label: RegExp, value: string) => {
    const field = screen.getByLabelText(label);
    fireEvent.change(field, { target: { value } });
    fireEvent.blur(field);
};

/** Il riquadro tinto di destra: stato e, secondo lo stato, pagamento, prezzo e fattura (vedi `InterventionProgressSection`). */
const progressPanel = () => {
    const panel = screen.getByRole("heading", { name: "Stato e pagamento" }).closest("section");
    expect(panel).not.toBeNull();
    return within(panel as HTMLElement);
};

/** Sceglie una voce della lista "Stato": sono radio, non più una tendina. */
const chooseState = (name: string) => userEvent.click(screen.getByRole("radio", { name }));

const save = () => userEvent.click(screen.getByRole("button", { name: "Salva" }));

/** I campi dell'accettazione in laboratorio: dispositivo e difetto dal catalogo, alimentatore e backup. */
const fillLabFields = async () => {
    await userEvent.type(await screen.findByRole("combobox", { name: /^Dispositivo/ }), "iph");
    await userEvent.click(await screen.findByRole("option", { name: "iPhone 13" }));
    await userEvent.type(screen.getByRole("combobox", { name: /^Difetto/ }), "bat");
    await userEvent.click(await screen.findByRole("option", { name: "Batteria" }));
    await userEvent.click(
        within(screen.getByRole("radiogroup", { name: /Alimentatore presente/ })).getByRole("radio", { name: "Sì" })
    );
    await userEvent.click(
        within(screen.getByRole("radiogroup", { name: /Backup dati/ })).getByRole("radio", { name: "No" })
    );
};

beforeEach(() => {
    vi.clearAllMocks();
    listContracts.mockResolvedValue({ items: [], totalItems: 0, page: 1, pageSize: 200, totalPages: 1 });
    listCustomerDevices.mockResolvedValue({ items: [], totalItems: 0, page: 1, pageSize: 1000, totalPages: 1 });
    listDevices.mockResolvedValue([{ id: 10, name: "iPhone 13", ...timestamps }]);
    listIssues.mockResolvedValue([{ id: 21, description: "Batteria", ...timestamps }]);
    listCollaborators.mockResolvedValue([
        { id: 40, firstName: "Luca", lastName: "Bianchi", phoneNumber: null, ...timestamps },
    ]);
    listCustomers.mockResolvedValue({
        items: [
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
        ],
        totalItems: 1,
        page: 1,
        pageSize: 8,
        totalPages: 1,
    });
});

afterEach(() => {
    vi.useRealTimers();
});

describe("CreateInterventionDialog", () => {
    const renderDialog = async (props: Partial<ComponentProps<typeof CreateInterventionDialog>> = {}) => {
        const onSubmit = vi.fn();
        renderWithProviders(<CreateInterventionDialog open onOpenChange={() => {}} onSubmit={onSubmit} {...props} />);
        await waitFor(() => {
            expect(listCollaborators).toHaveBeenCalled();
        });
        return onSubmit;
    };

    const fillCustomerAndCollaborator = async () => {
        await userEvent.type(screen.getByLabelText(/^Cliente/), "mario");
        // Dieci secondi e non il secondo di default: vedi i suggerimenti del cliente.
        await userEvent.click(await screen.findByRole("option", { name: "Mario Rossi - 333" }, { timeout: 10_000 }));
        await chooseOption(/^Collaboratore/, "Luca Bianchi");
    };

    it("parte da una consegna programmata per oggi", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date"] });
        vi.setSystemTime(new Date(2026, 8, 11, 10, 0));
        await renderDialog();

        expect(screen.getByRole("combobox", { name: "Tipo intervento" })).toHaveTextContent("Consegna materiale");
        expect(screen.getByRole("radio", { name: "Aperto" })).toBeChecked();
        expect(screen.getByRole("button", { name: /Data consegna/ })).toHaveTextContent("11/09/2026");
        // Una consegna non ha orari né problema.
        expect(screen.queryByLabelText(/^Ora inizio/)).not.toBeInTheDocument();
        expect(screen.queryByLabelText("Problema")).not.toBeInTheDocument();
    });

    it('da desktop tiene lo stato nel riquadro "Stato e pagamento", con le sole voci senza contratto', async () => {
        await renderDialog();

        const panel = progressPanel();
        const group = within(panel.getByRole("radiogroup", { name: "Stato" }));
        expect(group.getAllByRole("radio").map((radio) => radio.textContent)).toEqual([
            "Aperto",
            "Pagato",
            "Da fatturare",
            "Fatturato",
            "Non dovuto",
        ]);
        // Aperto non ha né pagamento né prezzo né fattura.
        expect(panel.queryByLabelText(/^Prezzo/)).not.toBeInTheDocument();
        expect(panel.queryByRole("radiogroup", { name: "Pagamento" })).not.toBeInTheDocument();
        expect(panel.queryByLabelText(/Numero fattura/)).not.toBeInTheDocument();
        // Il resto sta nell'altra colonna: il riquadro non ha né il tipo né il collaboratore.
        expect(panel.queryByRole("combobox", { name: "Tipo intervento" })).not.toBeInTheDocument();
        expect(panel.queryByRole("combobox", { name: /^Collaboratore/ })).not.toBeInTheDocument();
    });

    it("sotto lo stato mostra solo i campi che servono", async () => {
        await renderDialog({ initialDate: "2026-10-05" });

        // Pagato: «Pagato con» solo contanti o carta, e il prezzo compare quando si sceglie.
        await chooseState("Pagato");
        const paidWith = within(screen.getByRole("radiogroup", { name: "Pagato con" }));
        expect(paidWith.getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["Contanti", "Carta"]);
        expect(paidWith.getByRole("radio", { name: "Contanti" })).not.toBeChecked();
        expect(paidWith.getByRole("radio", { name: "Carta" })).not.toBeChecked();
        expect(screen.queryByLabelText(/^Prezzo/)).not.toBeInTheDocument();
        await userEvent.click(paidWith.getByRole("radio", { name: "Carta" }));
        expect(screen.getByLabelText(/^Prezzo/)).toBeInTheDocument();

        // Da fatturare: c'è anche «Fattura», e il prezzo sparisce finché non si incassa.
        await chooseState("Da fatturare");
        const payment = within(screen.getByRole("radiogroup", { name: "Pagamento" }));
        expect(payment.getAllByRole("radio").map((radio) => radio.textContent)).toEqual([
            "Fattura",
            "Contanti",
            "Carta",
        ]);
        await userEvent.click(payment.getByRole("radio", { name: "Fattura" }));
        expect(screen.queryByLabelText(/^Prezzo/)).not.toBeInTheDocument();
        expect(screen.queryByLabelText(/Numero fattura/)).not.toBeInTheDocument();

        // Fatturato: numero e data, con la data di oggi già proposta.
        await chooseState("Fatturato");
        expect(screen.getByLabelText(/Numero fattura/)).toHaveValue("");
        expect(screen.getByRole("button", { name: /Data fattura/ })).not.toHaveTextContent("Seleziona");

        // Non dovuto: nient'altro.
        await chooseState("Non dovuto");
        expect(screen.queryByRole("radiogroup", { name: "Pagamento" })).not.toBeInTheDocument();
        expect(screen.queryByLabelText(/Numero fattura/)).not.toBeInTheDocument();
    });

    it("Pagato senza contanti né carta non salva e segnala il campo", async () => {
        const onSubmit = await renderDialog({ initialDate: "2026-10-05" });

        await fillCustomerAndCollaborator();
        await chooseState("Pagato");
        await userEvent.type(screen.getByLabelText(/^Materiali da consegnare/), "Consegnato");
        await save();

        expect(screen.getByRole("alert")).toHaveTextContent("Indica se è stato pagato in contanti o con carta");
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("Fatturato chiede numero e data, e manda la chiusura senza status", async () => {
        const onSubmit = await renderDialog({ initialDate: "2026-10-05" });

        await fillCustomerAndCollaborator();
        await userEvent.type(screen.getByLabelText(/^Materiali da consegnare/), "Consegnato");
        await chooseState("Fatturato");
        await chooseState("Da fatturare");
        await chooseState("Fatturato");
        // Cambiando stato i valori restano: la data proposta è ancora lì, il numero manca.
        await save();

        expect(screen.getByRole("alert")).toHaveTextContent("Il numero della fattura è obbligatorio");
        expect(onSubmit).not.toHaveBeenCalled();

        await userEvent.type(screen.getByLabelText(/Numero fattura/), "12");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({ settlement: "invoiced", paymentMethod: "non_paid", invoiceNumber: "12" })
            );
        });
        expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("status");
    });

    it("usa la data dello slot cliccato nel calendario", async () => {
        await renderDialog({ initialDate: "2026-10-05" });

        expect(screen.getByRole("button", { name: /Data consegna/ })).toHaveTextContent("05/10/2026");
    });

    it("segnala cliente e collaboratore mancanti insieme", async () => {
        const onSubmit = await renderDialog();

        await save();

        expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
            "Seleziona un cliente",
            "Seleziona un collaboratore",
        ]);
        expect(screen.getByLabelText(/^Cliente/)).toHaveFocus();
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("consegna una consegna programmata senza descrizione né orari", async () => {
        const onSubmit = await renderDialog({ initialDate: "2026-10-05" });

        await fillCustomerAndCollaborator();
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith({
                type: "material_delivery",
                settlement: null,
                description: null,
                problem: null,
                note: null,
                price: null,
                paymentMethod: "non_paid",
                invoiceNumber: null,
                invoiceDate: null,
                customer: "Mario Rossi - 333",
                customerId: 30,
                collaboratorId: 40,
                contractId: null,
                customerDeviceId: null,
                interventionDate: "2026-10-05",
                startTime: null,
                endTime: null,
                deviceId: null,
                issueId: null,
                password: null,
                dataBackup: false,
                charger: false,
                alerted: false,
                pickedUp: false,
                technicianId: null,
                technicianPrice: null,
            });
        });
        // L'avviso di creazione lo dà la pagina, con il numero e le azioni (`showCreatedToast`).
        expect(toastSuccess).not.toHaveBeenCalled();
    });

    /** Dalla scheda del cliente: la casella è già compilata e il cliente già risolto per id. */
    it("parte dal cliente passato, senza doverlo cercare", async () => {
        const onSubmit = await renderDialog({
            initialCustomer: {
                id: 77,
                kind: "private",
                companyName: null,
                firstName: "Anna",
                lastName: "Verdi",
                phoneNumber: null,
                phoneNumberSecondary: "081",
                email: null,
                city: null,
                createdAt: "2026-01-01T00:00:00.000Z",
                updatedAt: null,
            },
        });

        expect(screen.getByLabelText(/^Cliente/)).toHaveValue("Anna Verdi - 081");

        // Q10: prima, dopo la pausa di battitura (250ms), partiva comunque una ricerca inutile
        // con l'etichetta già scritta, perché il campo non sapeva che il valore era già stato
        // scelto. Più della pausa: se una ricerca fosse partita sarebbe già stata chiamata.
        await new Promise((resolve) => setTimeout(resolve, 400));
        expect(listCustomers).not.toHaveBeenCalled();

        await chooseOption(/^Collaboratore/, "Luca Bianchi");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({ customer: "Anna Verdi - 081", customerId: 77 })
            );
        });
    });

    it("il prezzo, con contanti o carta, viaggia come numero", async () => {
        const onSubmit = await renderDialog({ initialDate: "2026-10-05" });

        await fillCustomerAndCollaborator();
        await userEvent.type(screen.getByLabelText(/^Materiali da consegnare/), "Consegnato");
        await chooseState("Pagato");
        await userEvent.click(screen.getByRole("radio", { name: "Contanti" }));
        await userEvent.type(screen.getByLabelText(/^Prezzo/), "45");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ price: 45 }));
        });
    });

    it("rifiuta un prezzo mancante o non positivo con contanti o carta", async () => {
        const onSubmit = await renderDialog({ initialDate: "2026-10-05" });

        await fillCustomerAndCollaborator();
        await userEvent.type(screen.getByLabelText(/^Materiali da consegnare/), "Consegnato");
        await chooseState("Pagato");
        await userEvent.click(screen.getByRole("radio", { name: "Carta" }));
        await userEvent.type(screen.getByLabelText(/^Prezzo/), "0");
        await save();

        expect(screen.getByRole("alert")).toHaveTextContent(
            "Se il pagamento è in contanti o con carta, il prezzo deve essere maggiore di 0"
        );
        expect(screen.getByLabelText(/^Prezzo/)).toHaveFocus();
        expect(onSubmit).not.toHaveBeenCalled();
    });

    /** Un intervento chiuso deve dire cosa è stato fatto e quando. */
    it("a un intervento completato in sede chiede orari coerenti e assistenza", async () => {
        const onSubmit = await renderDialog({ initialDate: "2026-10-05" });

        await fillCustomerAndCollaborator();
        await chooseOption("Tipo intervento", "Intervento in sede");
        await chooseState("Non dovuto");
        await userEvent.type(screen.getByLabelText(/^Problema/), "Stampante bloccata");
        setTime(/^Ora inizio/, "11:00");
        setTime(/^Ora fine/, "10:00");
        await save();

        expect(screen.getByRole("alert")).toHaveTextContent("Indica il tipo di assistenza effettuata");
        expect(screen.getByLabelText(/^Assistenza effettuata/)).toHaveFocus();

        await userEvent.type(screen.getByLabelText(/^Assistenza effettuata/), "Sbloccato il rullo");
        await save();

        expect(screen.getByRole("alert")).toHaveTextContent("L'ora di fine deve essere successiva all'ora di inizio");
        expect(onSubmit).not.toHaveBeenCalled();

        setTime(/^Ora fine/, "12:30");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: "customer_site",
                    settlement: "not_due",
                    problem: "Stampante bloccata",
                    description: "Sbloccato il rullo",
                    startTime: "11:00",
                    endTime: "12:30",
                })
            );
        });
    });

    it("mette l'asterisco a orari e assistenza solo quando l'intervento non è aperto", async () => {
        await renderDialog();

        await chooseOption("Tipo intervento", "Intervento da remoto");

        // Nessuna scritta "(facoltativo)": senza obbligo l'etichetta è il solo nome del campo.
        expect(screen.getByLabelText(/^Ora inizio/)).toHaveAccessibleName("Ora inizio");
        expect(screen.getByLabelText(/^Assistenza effettuata/)).toHaveAccessibleName("Assistenza effettuata");

        await chooseState("Aperto");

        expect(screen.getByLabelText(/^Ora inizio/)).toHaveAccessibleName("Ora inizio");
        expect(screen.getByLabelText(/^Assistenza effettuata/)).toHaveAccessibleName("Assistenza effettuata");

        await chooseState("Non dovuto");

        expect(screen.getByLabelText(/^Ora inizio/)).toHaveAccessibleName("Ora inizio(obbligatorio)");
        expect(screen.getByLabelText(/^Assistenza effettuata/)).toHaveAccessibleName(
            "Assistenza effettuata(obbligatorio)"
        );
    });

    /** Tornando a una consegna gli orari già scritti non vanno spediti: non hanno senso. */
    it("non consegna orari e problema quando il tipo torna a consegna", async () => {
        const onSubmit = await renderDialog();

        await fillCustomerAndCollaborator();
        await chooseOption("Tipo intervento", "Intervento in sede");
        await userEvent.type(screen.getByLabelText(/^Problema/), "Rete lenta");
        setTime(/^Ora inizio/, "09:00");
        await chooseOption("Tipo intervento", "Consegna materiale");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({ type: "material_delivery", problem: null, startTime: null, endTime: null })
            );
        });
    });

    it("se i collaboratori non si caricano lo dice", async () => {
        listCollaborators.mockRejectedValue(new Error("Collaboratori non disponibili"));
        await renderDialog();

        await waitFor(() => {
            expect(toastError).toHaveBeenCalledWith("Collaboratori non disponibili");
        });
    });

    it("annullando chiude senza consegnare niente", async () => {
        const onOpenChange = vi.fn();
        const onSubmit = await renderDialog({ onOpenChange });

        await userEvent.click(screen.getByRole("button", { name: "Annulla" }));

        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(onSubmit).not.toHaveBeenCalled();
    });

    describe("con un account collegato a un collaboratore", () => {
        const linkedUser = {
            id: 1,
            username: "luca",
            createdAt: "2026-01-01T00:00:00.000Z",
            mustChangePassword: false,
            active: true,
            isAdmin: false,
            twoFactorEnabled: false,
            twoFactorSetupRequired: false,
            collaboratorId: 40,
        };

        const renderLinkedDialog = async (onOpenChange = vi.fn()) => {
            renderWithProviders(
                <AuthProviderContext.Provider
                    value={{ ...initialAuthProviderState, isLoading: false, user: linkedUser }}
                >
                    <CreateInterventionDialog open onOpenChange={onOpenChange} onSubmit={vi.fn()} />
                </AuthProviderContext.Provider>
            );
            await waitFor(() => {
                expect(listCollaborators).toHaveBeenCalled();
            });
        };

        it("precompila il collaboratore", async () => {
            await renderLinkedDialog();

            expect(await screen.findByRole("combobox", { name: /^Collaboratore/ })).toHaveTextContent("Luca Bianchi");
        });

        it("il collaboratore precompilato non è una modifica: Annulla chiude senza chiedere conferma", async () => {
            const onOpenChange = vi.fn();
            await renderLinkedDialog(onOpenChange);

            await userEvent.click(screen.getByRole("button", { name: "Annulla" }));

            expect(onOpenChange).toHaveBeenCalledWith(false);
            expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
        });
    });

    it("se il salvataggio fallisce lo dice e il dialogo resta aperto", async () => {
        const onOpenChange = vi.fn();
        const onSubmit = await renderDialog({ initialDate: "2026-10-05", onOpenChange });
        onSubmit.mockRejectedValue(new Error("Collaboratore non più disponibile"));

        await fillCustomerAndCollaborator();
        await save();

        await waitFor(() => {
            expect(toastError).toHaveBeenCalledWith("Collaboratore non più disponibile");
        });
        expect(onOpenChange).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "Salva" })).toBeEnabled();
        expect(screen.getByLabelText(/^Cliente/)).toHaveValue("Mario Rossi - 333");
    });

    /** Un cliente creato dal "+" entra nella casella già risolto: l'intervento parte col suo id. */
    it("crea un cliente dal pulsante + e lo usa nell'intervento", async () => {
        createCustomer.mockResolvedValue({
            id: 99,
            firstName: "Luigi",
            lastName: "Verdi",
            phoneNumber: "555",
            phoneNumberSecondary: null,
            email: null,
            city: null,
            ...timestamps,
        });
        const onSubmit = await renderDialog({ initialDate: "2026-10-05" });

        await userEvent.click(screen.getByRole("button", { name: "Crea nuovo cliente" }));
        const dialog = await screen.findByRole("dialog", { name: "Nuovo cliente" });
        await userEvent.type(within(dialog).getByLabelText(/^Nome/), "Luigi");
        await userEvent.type(within(dialog).getByLabelText("Cognome"), "Verdi");
        await userEvent.type(within(dialog).getByLabelText(/^Telefono 1/), "555 123456");
        await userEvent.click(within(dialog).getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(screen.getByLabelText(/^Cliente/)).toHaveValue("Luigi Verdi - 555");
        });
        expect(createCustomer).toHaveBeenCalledWith(
            expect.objectContaining({ firstName: "Luigi", lastName: "Verdi", phoneNumber: "555 123456" })
        );

        await chooseOption(/^Collaboratore/, "Luca Bianchi");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({ customer: "Luigi Verdi - 555", customerId: 99 })
            );
        });
    });
    /** Su telefono il modulo diventa a quattro passi (vedi `interventionSteps`). */
    // Fra i test più lunghi: sotto carico i 20 secondi di default del file non bastavano.
    describe("su telefono, a passi", { timeout: 60_000 }, () => {
        const desktopWidth = window.innerWidth;

        beforeEach(() => {
            window.innerWidth = 390;
            return () => {
                window.innerWidth = desktopWidth;
            };
        });

        it("mostra una parte alla volta e salva all'ultimo passo", async () => {
            const onSubmit = await renderDialog({ initialDate: "2026-10-05" });

            expect(screen.getByText("Passo 1 di 2:")).toBeInTheDocument();
            expect(screen.queryByRole("combobox", { name: "Tipo intervento" })).not.toBeInTheDocument();

            // "Avanti" controlla solo cliente e collaboratore, i campi del primo passo.
            await userEvent.click(screen.getByRole("button", { name: "Avanti" }));
            expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
                "Seleziona un cliente",
                "Seleziona un collaboratore",
            ]);

            await fillCustomerAndCollaborator();
            await userEvent.click(screen.getByRole("button", { name: "Avanti" }));
            // Il cliente è stato scelto dai suggerimenti, quindi l'id c'è già e "Avanti" non lo
            // verifica sul server (quel percorso ha i suoi test, sotto).
            expect(await screen.findByRole("combobox", { name: "Tipo intervento" })).toBeInTheDocument();
            expect(screen.getByLabelText(/^Note/)).toBeInTheDocument();
            expect(screen.getByRole("radiogroup", { name: "Stato" })).toBeInTheDocument();
            // Su telefono stato e pagamento stanno nella sezione, non nel riquadro di destra.
            expect(screen.queryByRole("heading", { name: "Stato e pagamento" })).not.toBeInTheDocument();

            await userEvent.type(screen.getByLabelText(/^Materiali da consegnare/), "Consegnato");
            await chooseState("Pagato");
            await userEvent.click(screen.getByRole("radio", { name: "Contanti" }));
            await userEvent.type(screen.getByLabelText(/^Prezzo/), "45");
            await userEvent.click(screen.getByRole("button", { name: "Salva" }));

            await waitFor(() => {
                expect(onSubmit).toHaveBeenCalled();
            });
            expect(onSubmit.mock.calls[0][0]).toMatchObject({
                customer: "Mario Rossi - 333",
                customerId: 30,
                collaboratorId: 40,
                interventionDate: "2026-10-05",
                settlement: "paid",
                paymentMethod: "cash",
                price: 45,
            });
        });

        it("un cliente che non esiste si ferma su Avanti, con l'errore sul campo", async () => {
            await renderDialog({ initialDate: "2026-10-05" });
            listCustomers.mockResolvedValue({ items: [], totalItems: 0, page: 1, pageSize: 8, totalPages: 0 });

            await userEvent.type(screen.getByLabelText(/^Cliente/), "Cliente Inventato");
            await chooseOption(/^Collaboratore/, "Luca Bianchi");
            await userEvent.click(screen.getByRole("button", { name: "Avanti" }));

            expect(await screen.findByRole("alert")).toHaveTextContent(
                "Seleziona un cliente esistente o creane uno nuovo."
            );
            expect(screen.getByText("Passo 1 di 2:")).toBeInTheDocument();
            expect(screen.getByLabelText(/^Cliente/)).toHaveFocus();
        });

        it("se la verifica del cliente fallisce mostra l'errore sul campo e resta al primo passo", async () => {
            await renderDialog({ initialDate: "2026-10-05" });
            listCustomers.mockRejectedValue(new Error("Ricerca clienti non disponibile"));

            await userEvent.type(screen.getByLabelText(/^Cliente/), "Mario Rossi");
            await chooseOption(/^Collaboratore/, "Luca Bianchi");
            await userEvent.click(screen.getByRole("button", { name: "Avanti" }));

            expect(await screen.findByRole("alert")).toHaveTextContent("Ricerca clienti non disponibile");
            expect(screen.getByText("Passo 1 di 2:")).toBeInTheDocument();
        });

        it("Indietro torna al primo passo tenendo cliente e collaboratore, Annulla al primo chiude", async () => {
            const onOpenChange = vi.fn();
            await renderDialog({ initialDate: "2026-10-05", onOpenChange });

            await fillCustomerAndCollaborator();
            await userEvent.click(screen.getByRole("button", { name: "Avanti" }));
            await screen.findByRole("combobox", { name: "Tipo intervento" });

            await userEvent.click(screen.getByRole("button", { name: "Indietro" }));
            expect(screen.getByText("Passo 1 di 2:")).toBeInTheDocument();
            expect(screen.getByLabelText(/^Cliente/)).toHaveValue("Mario Rossi - 333");
            expect(onOpenChange).not.toHaveBeenCalled();

            await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
            expect(onOpenChange).toHaveBeenCalledWith(false);
        });
    });
});

describe("EditInterventionDialog", () => {
    const intervention = {
        id: 9,
        type: "customer_site",
        description: "Sostituito cavo",
        problem: "Rete assente",
        note: null,
        price: 80,
        settlement: "to_invoice",
        paymentMethod: "cash",
        invoiceNumber: null,
        invoiceDate: null,
        interventionDate: "2026-09-10",
        startTime: "09:00:00",
        endTime: "10:15:00",
        customerId: 30,
        collaboratorId: 40,
        created_at: "2026-09-01T00:00:00.000Z",
        updated_at: null,
    };

    const renderDialog = async (onSubmit = vi.fn().mockResolvedValue(undefined)) => {
        renderWithProviders(
            <EditInterventionDialog
                open
                interventionId={9}
                customerName="Mario Rossi"
                onOpenChange={() => {}}
                onSubmit={onSubmit}
            />
        );
        await screen.findByLabelText(/^Problema/);
        return onSubmit;
    };

    beforeEach(() => {
        getIntervention.mockResolvedValue(intervention);
    });

    it("carica l'intervento, con gli orari senza secondi", async () => {
        await renderDialog();

        expect(getIntervention).toHaveBeenCalledWith(9);
        expect(screen.getByRole("dialog", { name: "Modifica intervento #9" })).toBeInTheDocument();
        expect(screen.getByLabelText(/^Ora inizio/)).toHaveValue("09:00");
        expect(screen.getByLabelText(/^Ora fine/)).toHaveValue("10:15");
        expect(screen.getByLabelText(/^Problema/)).toHaveValue("Rete assente");
        expect(screen.getByRole("combobox", { name: /^Collaboratore/ })).toHaveTextContent("Luca Bianchi");
    });

    it('si apre con lo stato salvato nel riquadro "Stato e pagamento"', async () => {
        await renderDialog();

        const panel = progressPanel();
        expect(panel.getByRole("radio", { name: "Da fatturare" })).toBeChecked();
        expect(panel.getByRole("radio", { name: "Contanti" })).toBeChecked();
        expect(panel.getByLabelText(/^Prezzo/)).toHaveValue("80");
        expect(panel.queryByLabelText(/Numero fattura/)).not.toBeInTheDocument();
        expect(panel.queryByLabelText(/^Problema/)).not.toBeInTheDocument();
    });

    it("salva le modifiche", async () => {
        const onSubmit = await renderDialog();

        await userEvent.type(screen.getByLabelText(/^Note/), "  Richiamare lunedì ");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith({
                interventionId: 9,
                type: "customer_site",
                settlement: "to_invoice",
                description: "Sostituito cavo",
                problem: "Rete assente",
                note: "Richiamare lunedì",
                price: 80,
                paymentMethod: "cash",
                invoiceNumber: null,
                invoiceDate: null,
                collaboratorId: 40,
                interventionDate: "2026-09-10",
                startTime: "09:00",
                endTime: "10:15",
                deviceId: null,
                issueId: null,
                password: null,
                dataBackup: false,
                charger: false,
                alerted: false,
                pickedUp: false,
                technicianId: null,
                technicianPrice: null,
                // Com'era all'apertura: chi salva manda al server solo le differenze.
                saved: expect.objectContaining({ settlement: "to_invoice", note: null }) as unknown,
            });
        });
        expect(toastSuccess).toHaveBeenCalledWith("Intervento aggiornato con successo");
    });

    it("applica le stesse regole della creazione", async () => {
        const onSubmit = await renderDialog();

        await userEvent.clear(screen.getByLabelText(/^Assistenza effettuata/));
        await save();

        expect(screen.getByRole("alert")).toHaveTextContent("Indica il tipo di assistenza effettuata");
        expect(onSubmit).not.toHaveBeenCalled();

        // Riportato ad aperto, l'assistenza torna facoltativa, e pagamento e prezzo non partono più.
        await chooseState("Aperto");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({ settlement: null, description: null, paymentMethod: "non_paid", price: null })
            );
        });
    });

    it("chiude con un errore se l'intervento non si carica", async () => {
        getIntervention.mockRejectedValue(new Error("Intervento non trovato"));
        const onOpenChange = vi.fn();
        renderWithProviders(
            <EditInterventionDialog
                open
                interventionId={9}
                customerName=""
                onOpenChange={onOpenChange}
                onSubmit={vi.fn()}
            />
        );

        await waitFor(() => {
            expect(onOpenChange).toHaveBeenCalledWith(false);
        });
        expect(toastError).toHaveBeenCalledWith("Intervento non trovato");
    });
});

/** Il menu "Contratto di assistenza": offre solo i contratti validi per cliente, data e tipo. */
describe("contratto di assistenza negli interventi", () => {
    const contract = (id: number, pack: "remote_20" | "ready_20", overrides: Record<string, unknown> = {}) => ({
        id,
        type: "assistance",
        status: "active",
        effectiveStatus: "active",
        termMonths: 12,
        billingMonths: null,
        devices: [],
        note: null,
        startDate: "2026-09-01",
        endDate: "2027-09-01",
        customerId: 30,
        customerName: "Mario Rossi",
        providerId: 8,
        providerName: "Rossi Informatica",
        assistance:
            pack === "remote_20"
                ? {
                      package: pack,
                      name: "Assistenza Remota Pack 20",
                      includedHours: 20,
                      priceCents: 40000,
                      period: "month",
                      priority: 4,
                      typology: "Teleassistenza, solo software",
                      coveredInterventionTypes: ["remote"],
                  }
                : {
                      package: pack,
                      name: "Pronti Via 20",
                      includedHours: 20,
                      priceCents: 50000,
                      period: "month",
                      priority: 3,
                      typology: "Teleassistenza, on site e in laboratorio",
                      coveredInterventionTypes: ["remote", "customer_site", "lab"],
                  },
        createdAt: "2026-09-01T00:00:00.000Z",
        updatedAt: null,
        ...overrides,
    });

    const pageOf = (items: unknown[]) => ({ items, totalItems: items.length, page: 1, pageSize: 200, totalPages: 1 });

    beforeEach(() => {
        listContracts.mockResolvedValue(
            pageOf([
                contract(1, "remote_20"),
                contract(2, "ready_20"),
                contract(3, "remote_20", { startDate: "2026-11-01" }),
            ])
        );
    });

    const renderCreate = async () => {
        const onSubmit = vi.fn();
        renderWithProviders(
            <CreateInterventionDialog open onOpenChange={() => {}} onSubmit={onSubmit} initialDate="2026-10-05" />
        );
        await userEvent.type(screen.getByLabelText(/^Cliente/), "mario");
        await userEvent.click(await screen.findByRole("option", { name: "Mario Rossi - 333" }, { timeout: 10_000 }));
        await chooseOption(/^Collaboratore/, "Luca Bianchi");
        return onSubmit;
    };

    it("chiede al server i contratti attivi di assistenza del cliente e filtra per tipo e data", async () => {
        await renderCreate();
        await chooseOption("Tipo intervento", "Intervento da remoto");

        await waitFor(() => {
            expect(listContracts).toHaveBeenCalledWith(
                expect.objectContaining({ customerId: 30, type: "assistance", status: "active" })
            );
        });
        await userEvent.click(await screen.findByRole("combobox", { name: "Contratto di assistenza" }));
        // Da remoto valgono sia l'assistenza remota (#1) sia Pronti Via (#2). Il #3 inizia dopo la data.
        expect(screen.getByRole("option", { name: /#1 Assistenza Remota/ })).toBeInTheDocument();
        expect(screen.getByRole("option", { name: /#2 Pronti Via/ })).toBeInTheDocument();
        expect(screen.queryByRole("option", { name: /#3/ })).not.toBeInTheDocument();
        await userEvent.keyboard("{Escape}");

        // In laboratorio l'assistenza remota non consuma ore: resta solo Pronti Via.
        await chooseOption("Tipo intervento", "Intervento in laboratorio");
        await userEvent.click(await screen.findByRole("combobox", { name: "Contratto di assistenza" }));
        expect(screen.queryByRole("option", { name: /#1/ })).not.toBeInTheDocument();
        expect(screen.getByRole("option", { name: /#2 Pronti Via/ })).toBeInTheDocument();
    });

    it("un intervento in laboratorio vede il pacchetto in sede e lo invia come contractId", async () => {
        const onSubmit = await renderCreate();
        await chooseOption("Tipo intervento", "Intervento in laboratorio");
        await fillLabFields();
        await chooseOption("Contratto di assistenza", /#2 Pronti Via/);
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ type: "lab", contractId: 2 }));
        });
    });

    it("toglie il contratto scelto quando il tipo non lo consuma più e prende l'unico rimasto", async () => {
        const onSubmit = await renderCreate();
        await chooseOption("Tipo intervento", "Intervento da remoto");
        await userEvent.type(screen.getByLabelText(/^Problema/), "Non si accende");
        await chooseOption("Contratto di assistenza", /#1 Assistenza Remota/);

        // In laboratorio il #1 non vale più; l'unico valido è il #2, che si sceglie da solo.
        await chooseOption("Tipo intervento", "Intervento in laboratorio");
        await waitFor(() => {
            expect(screen.getByRole("combobox", { name: "Contratto di assistenza" })).toHaveTextContent(
                "#2 Pronti Via"
            );
        });
        await fillLabFields();
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ type: "lab", contractId: 2 }));
        });
    });

    it("con un solo contratto valido lo sceglie già, e non lo ripropone se si sceglie nessuno", async () => {
        listContracts.mockResolvedValue(pageOf([contract(1, "remote_20")]));
        const onSubmit = await renderCreate();
        await chooseOption("Tipo intervento", "Intervento da remoto");
        await userEvent.type(screen.getByLabelText(/^Problema/), "Rete");

        await waitFor(() => {
            expect(screen.getByRole("combobox", { name: "Contratto di assistenza" })).toHaveTextContent(
                "#1 Assistenza Remota"
            );
        });

        await chooseOption("Contratto di assistenza", "Nessun contratto");
        expect(screen.getByRole("combobox", { name: "Contratto di assistenza" })).toHaveTextContent("Nessun contratto");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ type: "remote", contractId: null }));
        });
    });

    it("con più contratti validi non ne sceglie nessuno", async () => {
        listContracts.mockResolvedValue(pageOf([contract(1, "remote_20"), contract(4, "remote_20")]));
        await renderCreate();
        await chooseOption("Tipo intervento", "Intervento da remoto");

        const select = await screen.findByRole("combobox", { name: "Contratto di assistenza" });
        expect(select).toHaveTextContent("Nessun contratto");
        await userEvent.click(select);
        expect(screen.getByRole("option", { name: /#1 Assistenza Remota/ })).toBeInTheDocument();
        expect(screen.getByRole("option", { name: /#4 Assistenza Remota/ })).toBeInTheDocument();
    });

    it("senza contratti validi il menu non c'è", async () => {
        listContracts.mockResolvedValue(pageOf([]));
        await renderCreate();
        await chooseOption("Tipo intervento", "Intervento da remoto");

        await waitFor(() => {
            expect(listContracts).toHaveBeenCalled();
        });
        expect(screen.queryByRole("combobox", { name: "Contratto di assistenza" })).not.toBeInTheDocument();
    });

    it("in modifica tiene il contratto già collegato anche se scaduto e non lo rimanda se non cambia", async () => {
        getContract.mockResolvedValue(contract(5, "remote_20", { effectiveStatus: "expired", endDate: "2026-12-01" }));
        listContracts.mockResolvedValue(pageOf([]));
        getIntervention.mockResolvedValue({
            id: 9,
            type: "remote",
            description: "Fatto",
            problem: "Rete",
            note: null,
            price: null,
            settlement: "contract",
            paymentMethod: "non_paid",
            invoiceNumber: null,
            invoiceDate: null,
            interventionDate: "2026-10-05",
            startTime: "09:00:00",
            endTime: "10:00:00",
            customerId: 30,
            collaboratorId: 40,
            contractId: 5,
            created_at: "2026-10-05T00:00:00.000Z",
            updated_at: null,
        });
        const onSubmit = vi.fn().mockResolvedValue(undefined);
        renderWithProviders(
            <EditInterventionDialog
                open
                interventionId={9}
                customerName="Mario Rossi"
                onOpenChange={() => {}}
                onSubmit={onSubmit}
            />
        );
        await screen.findByLabelText(/^Problema/);

        await waitFor(() => {
            expect(screen.getByRole("combobox", { name: "Contratto di assistenza" })).toHaveTextContent(
                "#5 Assistenza Remota"
            );
        });
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalled();
        });
        expect(onSubmit.mock.calls[0][0].contractId).toBeUndefined();
    });

    it("in modifica non collega da solo un intervento salvato senza contratto", async () => {
        getIntervention.mockResolvedValue({
            id: 10,
            type: "remote",
            description: "Fatto",
            problem: "Rete",
            note: null,
            price: null,
            settlement: "not_due",
            paymentMethod: "non_paid",
            invoiceNumber: null,
            invoiceDate: null,
            interventionDate: "2026-10-05",
            startTime: "09:00:00",
            endTime: "10:00:00",
            customerId: 30,
            collaboratorId: 40,
            contractId: null,
            created_at: "2026-10-05T00:00:00.000Z",
            updated_at: null,
        });
        const onSubmit = vi.fn().mockResolvedValue(undefined);
        renderWithProviders(
            <EditInterventionDialog
                open
                interventionId={10}
                customerName="Mario Rossi"
                onOpenChange={() => {}}
                onSubmit={onSubmit}
            />
        );

        // Il #1 è l'unico valido: il menu c'è, ma resta su "Nessun contratto".
        expect(
            await screen.findByRole("combobox", { name: "Contratto di assistenza" }, { timeout: 10_000 })
        ).toHaveTextContent("Nessun contratto");
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalled();
        });
        expect(onSubmit.mock.calls[0][0].contractId).toBeUndefined();
    });

    describe("dispositivo del cliente", () => {
        const nas = { id: 11, type: "server", name: "NAS", serialNumber: "SN-1", model: null };
        const firewall = { id: 12, type: "firewall", name: "Firewall", serialNumber: "FW-1", model: null };
        const deviceSelect = () => screen.getByRole("combobox", { name: "Dispositivo" });
        const customerDevices = (...devices: unknown[]) => listCustomerDevices.mockResolvedValue(pageOf(devices));

        it("senza contratto offre i dispositivi del cliente, e quello scelto viaggia come id", async () => {
            listContracts.mockResolvedValue(pageOf([]));
            customerDevices(nas, firewall);
            const onSubmit = await renderCreate();
            await chooseOption("Tipo intervento", "Intervento da remoto");
            await userEvent.type(screen.getByLabelText(/^Problema/), "Rete");

            await waitFor(() => {
                expect(deviceSelect()).toHaveTextContent("Nessun dispositivo");
            });
            expect(listCustomerDevices).toHaveBeenCalledWith(expect.objectContaining({ customerId: 30 }));
            await chooseOption("Dispositivo", /^Firewall/);
            await save();

            await waitFor(() => {
                expect(onSubmit).toHaveBeenCalledWith(
                    expect.objectContaining({ contractId: null, customerDeviceId: 12 })
                );
            });
        });

        it("con un contratto mette in cima i suoi dispositivi e propone l'unico", async () => {
            listContracts.mockResolvedValue(pageOf([contract(1, "remote_20", { devices: [firewall] })]));
            customerDevices(nas, firewall);
            await renderCreate();
            await chooseOption("Tipo intervento", "Intervento da remoto");

            await waitFor(() => {
                // Il tipo uguale al nome non si ripete: resta il seriale, in grigio.
                expect(deviceSelect()).toHaveTextContent(/^FirewallS\/N FW-1$/);
            });
            await userEvent.click(deviceSelect());
            const options = (await screen.findAllByRole("option")).map((option) => option.textContent);
            expect(options).toEqual([
                "Nessun dispositivo",
                expect.stringMatching(/^Firewall/),
                expect.stringMatching(/^NAS/),
            ]);
            expect(screen.getByText("Del contratto")).toBeInTheDocument();
            expect(screen.getByText("Altri del cliente")).toBeInTheDocument();
        });

        it("togliendo il contratto il dispositivo resta", async () => {
            listContracts.mockResolvedValue(pageOf([contract(1, "remote_20", { devices: [nas] })]));
            customerDevices(nas);
            const onSubmit = await renderCreate();
            await chooseOption("Tipo intervento", "Intervento da remoto");
            await userEvent.type(screen.getByLabelText(/^Problema/), "Rete");
            await waitFor(() => {
                expect(deviceSelect()).toHaveTextContent("NASServer · S/N SN-1");
            });

            await chooseOption("Contratto di assistenza", "Nessun contratto");
            await save();

            await waitFor(() => {
                expect(onSubmit).toHaveBeenCalledWith(
                    expect.objectContaining({ contractId: null, customerDeviceId: 11 })
                );
            });
        });

        it("prima del cliente il campo c'è ma spento", async () => {
            listContracts.mockResolvedValue(pageOf([]));
            renderWithProviders(
                <CreateInterventionDialog open onOpenChange={() => {}} onSubmit={vi.fn()} initialDate="2026-10-05" />
            );
            await chooseOption("Tipo intervento", "Intervento da remoto");

            expect(deviceSelect()).toBeDisabled();
            expect(deviceSelect()).toHaveTextContent("Scegli prima il cliente");
            expect(screen.getByRole("button", { name: "Crea nuovo dispositivo del cliente" })).toBeDisabled();

            await userEvent.type(screen.getByLabelText(/^Cliente/), "mario");
            await userEvent.click(
                await screen.findByRole("option", { name: "Mario Rossi - 333" }, { timeout: 10_000 })
            );

            await waitFor(() => {
                expect(deviceSelect()).toBeEnabled();
            });
        });

        it("il laboratorio non ha il dispositivo del cliente", async () => {
            customerDevices(nas);
            await renderCreate();
            await chooseOption("Tipo intervento", "Intervento da remoto");
            await screen.findByRole("combobox", { name: "Dispositivo" });

            await chooseOption("Tipo intervento", "Intervento in laboratorio");

            await waitFor(() => {
                expect(
                    screen.queryByRole("button", { name: "Crea nuovo dispositivo del cliente" })
                ).not.toBeInTheDocument();
            });
        });

        it("il + crea un dispositivo del cliente e lo sceglie", async () => {
            listContracts.mockResolvedValue(pageOf([]));
            createCustomerDevice.mockResolvedValue({
                id: 9,
                type: "copier",
                name: "Ricoh sala",
                serialNumber: "R-9",
                model: null,
                note: null,
                customerId: 30,
                ...timestamps,
            });
            const onSubmit = await renderCreate();
            await chooseOption("Tipo intervento", "Intervento da remoto");
            await userEvent.type(screen.getByLabelText(/^Problema/), "Rete");

            await userEvent.click(await screen.findByRole("button", { name: "Crea nuovo dispositivo del cliente" }));
            const dialog = await screen.findByRole("dialog", { name: "Nuovo dispositivo" });
            await userEvent.type(within(dialog).getByLabelText(/^Nome/), "Ricoh sala");
            await userEvent.click(within(dialog).getByRole("combobox", { name: /^Tipo/ }));
            await userEvent.click(await screen.findByRole("option", { name: "Fotocopiatrice" }));
            await userEvent.type(within(dialog).getByLabelText(/^Numero di serie/), "R-9");
            await userEvent.click(within(dialog).getByRole("button", { name: "Salva" }));

            await waitFor(() => {
                expect(createCustomerDevice).toHaveBeenCalledWith(expect.objectContaining({ customerId: 30 }));
            });
            await waitFor(() => {
                expect(deviceSelect()).toHaveTextContent("Ricoh sala");
            });
            await save();

            await waitFor(() => {
                expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ customerDeviceId: 9 }));
            });
        });
    });

    it("se il cliente ha contratti ma nessuno copre la data, spiega perché non c'è il menu", async () => {
        listContracts.mockResolvedValue(pageOf([contract(3, "remote_20", { startDate: "2026-11-05" })]));
        await renderCreate();
        await chooseOption("Tipo intervento", "Intervento da remoto");

        expect(await screen.findByText(/Il contratto #3 vale dal 05\/11\/2026/)).toBeInTheDocument();
        expect(screen.queryByRole("combobox", { name: "Contratto di assistenza" })).not.toBeInTheDocument();
    });

    it("una consegna di materiale non ha il menu del contratto", async () => {
        await renderCreate();

        expect(screen.queryByRole("combobox", { name: "Contratto di assistenza" })).not.toBeInTheDocument();
    });
});

describe("intervento in laboratorio (ex report)", () => {
    const renderLab = async () => {
        const onSubmit = vi.fn();
        renderWithProviders(
            <CreateInterventionDialog
                open
                onOpenChange={() => {}}
                onSubmit={onSubmit}
                initialType="lab"
                initialDate="2026-10-05"
            />
        );
        await waitFor(() => {
            expect(listCollaborators).toHaveBeenCalled();
        });
        return onSubmit;
    };

    it("parte dal tipo laboratorio, senza orari, e senza collaboratore finché è aperto", async () => {
        await renderLab();

        expect(screen.getByRole("combobox", { name: "Tipo intervento" })).toHaveTextContent(
            "Intervento in laboratorio"
        );
        expect(screen.queryByLabelText(/^Ora inizio/)).not.toBeInTheDocument();
        expect(await screen.findByRole("combobox", { name: /^Dispositivo/ })).toBeInTheDocument();
        expect(screen.getByRole("combobox", { name: /^Difetto/ })).toBeInTheDocument();
        expect(screen.getByLabelText("Password sblocco")).toBeInTheDocument();
    });

    it("salvando vuoto mostra gli errori di dispositivo, difetto e risposte Sì/No", async () => {
        const onSubmit = await renderLab();

        await userEvent.type(screen.getByLabelText(/^Cliente/), "mario");
        await userEvent.click(await screen.findByRole("option", { name: "Mario Rossi - 333" }, { timeout: 10_000 }));
        await save();

        expect(await screen.findByText("Seleziona un dispositivo")).toBeInTheDocument();
        expect(screen.getByText("Seleziona un difetto")).toBeInTheDocument();
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("consegna dispositivo, difetto e risposte scelte, con il collaboratore nullo", async () => {
        const onSubmit = await renderLab();

        await userEvent.type(screen.getByLabelText(/^Cliente/), "mario");
        await userEvent.click(await screen.findByRole("option", { name: "Mario Rossi - 333" }, { timeout: 10_000 }));
        await fillLabFields();
        await save();

        await waitFor(() => {
            expect(onSubmit).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: "lab",
                    customerId: 30,
                    collaboratorId: null,
                    deviceId: 10,
                    issueId: 21,
                    charger: true,
                    dataBackup: false,
                    startTime: null,
                    endTime: null,
                })
            );
        });
    });
});
