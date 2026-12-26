// Le funzioni passate a `page.evaluate` girano nel browser e usano il DOM: il tsconfig di
// `e2e/` (tsconfig.node.json) non ne ha i tipi, perché il resto dei test gira in Node.
/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test";
import { ApiResponse, mockApi, type ApiHandler } from "./support/mockApi";

/**
 * Il percorso di tutti i giorni sugli interventi in laboratorio (i vecchi report), nel browser vero
 * contro l'API simulata: creare un intervento con un cliente nuovo, aprirne uno dalla lista filtrata e tornare indietro ritrovando
 * ricerca, filtro, pagina e posizione di scorrimento, modificarlo ed eliminarlo tornando alla
 * stessa lista. Le parti singole hanno i loro test in jsdom; qui si prova che stanno insieme,
 * con la cronologia, lo scorrimento e l'impaginazione veri.
 */

const devices = [
    { id: 1, name: "iPhone 13", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: null },
    { id: 2, name: "Samsung Galaxy S21", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: null },
];
const issues = [
    { id: 1, description: "Batteria", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: null },
    { id: 2, description: "Schermo rotto", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: null },
];

type MockLab = {
    id: number;
    customerId: number;
    customer: string;
    customerPhone: string | null;
    deviceId: number;
    issueId: number;
    password: string | null;
    note: string | null;
    charger: boolean;
    dataBackup: boolean;
    /** Come si è chiuso l'intervento: `null` = aperto. */
    settlement: "paid" | null;
};

const deviceName = (id: number) => devices.find((device) => device.id === id)?.name ?? "";
const issueName = (id: number) => issues.find((issue) => issue.id === id)?.description ?? "";

/** La riga della lista (`InterventionDto`). */
const toListRow = (lab: MockLab) => ({
    id: lab.id,
    type: "lab",
    description: null,
    problem: null,
    note: lab.note,
    status: lab.settlement ? "completed" : "scheduled",
    settlement: lab.settlement,
    paymentMethod: lab.settlement ? "cash" : "non_paid",
    invoiceNumber: null,
    invoiceDate: null,
    interventionDate: "2026-09-01",
    startTime: null,
    endTime: null,
    customerId: lab.customerId,
    customer: lab.customer,
    customerPhone: lab.customerPhone,
    collaboratorId: null,
    collaborator: null,
    contractId: null,
    price: 0,
    deviceId: lab.deviceId,
    device: deviceName(lab.deviceId),
    issueId: lab.issueId,
    issue: issueName(lab.issueId),
    password: lab.password,
    dataBackup: lab.dataBackup,
    charger: lab.charger,
    alerted: false,
    pickedUp: false,
    technicianId: null,
    technicianName: null,
    technicianPrice: null,
    totalPrice: 0,
    createdAt: "2026-09-01T09:00:00.000Z",
    updatedAt: null,
});

/** La scheda (`InterventionDetailDto`). */
const toDetail = (lab: MockLab) => ({
    ...toListRow(lab),
    created_at: "2026-09-01T09:00:00.000Z",
    updated_at: null,
    customerName: lab.customer,
    collaboratorName: null,
    customerDevice: null,
});

/**
 * Un backend degli interventi con uno stato: la lista filtra, cerca e pagina come quello vero, e
 * creazione, modifica ed eliminazione la cambiano davvero. `mockApi` risponde a chiavi esatte,
 * quindi le rotte con l'id si preparano per tutti gli id possibili.
 */
const labBackend = (initial: MockLab[]) => {
    const labs = [...initial];
    const maxId = 200;

    const byId = (id: number) => labs.find((lab) => lab.id === id);

    const handlers: Record<string, ApiHandler> = {
        "GET /api/interventions": ({ url }) => {
            const search = (url.searchParams.get("search") ?? "").toLowerCase();
            const status = url.searchParams.get("status") ?? "all";
            const page = Number(url.searchParams.get("page") ?? 1);
            const pageSize = Number(url.searchParams.get("pageSize") ?? 10);
            const matching = labs.filter(
                (lab) =>
                    lab.customer.toLowerCase().includes(search) &&
                    (status === "all" || (status === "open") === (lab.settlement === null))
            );

            return {
                items: matching.slice((page - 1) * pageSize, page * pageSize).map(toListRow),
                totalItems: matching.length,
                page,
                pageSize,
                totalPages: Math.max(1, Math.ceil(matching.length / pageSize)),
            };
        },
        "GET /api/devices": () => devices,
        "GET /api/issues": () => issues,
        "POST /api/customers": ({ body }) => ({
            id: 900,
            ...(body as object),
            createdAt: "2026-09-01T09:00:00.000Z",
            updatedAt: null,
        }),
        "POST /api/interventions": ({ body }) => {
            const input = body as { customerId: number; deviceId: number; issueId: number } & Partial<MockLab>;
            const lab: MockLab = {
                id: Math.max(0, ...labs.map((item) => item.id)) + 1,
                customerId: input.customerId,
                customer: "Giulia Verdi",
                customerPhone: "333 1234567",
                deviceId: input.deviceId,
                issueId: input.issueId,
                password: input.password ?? null,
                note: input.note ?? null,
                charger: input.charger ?? false,
                dataBackup: input.dataBackup ?? false,
                settlement: null,
            };
            // In testa, come l'ordinamento predefinito (i più recenti prima).
            labs.unshift(lab);
            return toDetail(lab);
        },
    };

    for (let id = 1; id <= maxId; id++) {
        handlers[`GET /api/interventions/${id}`] = () => {
            const lab = byId(id);
            return lab ? toDetail(lab) : new ApiResponse(404, { message: "Intervento non trovato" });
        };
        handlers[`PUT /api/interventions/${id}`] = ({ body }) => {
            const lab = byId(id);
            if (!lab) {
                return new ApiResponse(404, { message: "Intervento non trovato" });
            }
            Object.assign(lab, body as Partial<MockLab>);
            return toDetail(lab);
        };
        handlers[`DELETE /api/interventions/${id}`] = () => {
            const index = labs.findIndex((lab) => lab.id === id);
            if (index === -1) {
                return new ApiResponse(404, { message: "Intervento non trovato" });
            }
            const [removed] = labs.splice(index, 1);
            return toDetail(removed);
        };
    }

    return { handlers, labs };
};

/** 50 interventi in laboratorio di clienti "Rossi" (aperti e chiusi) e qualche "Bianchi" che la ricerca esclude. */
const seedLabs = (): MockLab[] =>
    Array.from({ length: 56 }, (_, index) => {
        const id = index + 1;
        const isRossi = id <= 50;

        return {
            id,
            customerId: 100 + id,
            customer: isRossi ? `Mario Rossi ${id}` : `Anna Bianchi ${id}`,
            customerPhone: `333 00000${String(id).padStart(2, "0")}`,
            deviceId: 1,
            issueId: 1,
            password: null,
            note: null,
            charger: false,
            dataBackup: false,
            // Uno su cinque chiuso: col filtro "Tutti" devono comparire anche quelli.
            settlement: id % 5 === 3 ? "paid" : null,
        };
    });

/**
 * La riga di un intervento nella tabella, riconosciuta dall'ID. Non c'è più il pulsante "Apri": la riga
 * si apre con il doppio click (qui sul bordo della cella ID, dove non c'è un link).
 */
const labRow = (page: Page, id: number) =>
    page.getByRole("row").filter({ has: page.getByRole("cell", { name: String(id), exact: true }) });

/**
 * Il contenitore che fa scorrere la lista (su desktop quello della tabella, ma lo si cerca
 * risalendo invece di presumerlo: vedi `getListScrollContainers`), portato in fondo. Restituisce
 * quanti livelli sopra il contenitore della tabella sta, per ritrovarlo dopo che la lista è
 * stata smontata e rimontata, e la posizione raggiunta.
 */
const scrollListToBottom = (page: Page) =>
    page.evaluate(() => {
        let element = document.querySelector("[data-slot='table-container']");
        for (let depth = 0; element instanceof HTMLElement; depth++, element = element.parentElement) {
            if (element.scrollHeight > element.clientHeight + 1) {
                element.scrollTop = element.scrollHeight;
                return { depth, top: element.scrollTop };
            }
        }
        throw new Error("Nessun contenitore della lista scorre: servono più righe");
    });

const listScrollTop = (page: Page, depth: number) =>
    page.evaluate((levels) => {
        let element = document.querySelector("[data-slot='table-container']");
        for (let level = 0; level < levels && element; level++) {
            element = element.parentElement;
        }
        return element?.scrollTop ?? -1;
    }, depth);

/** Le righe per pagina si ricordano per tabella: 20, così la seconda pagina scorre di sicuro. */
const useTwentyRowsPerPage = (page: Page) =>
    page.addInitScript(() => localStorage.setItem("easylab-web-table-rows-per-page:interventions", "20"));

test("crea un intervento in laboratorio con un cliente nuovo, scegliendo dispositivo e difetto dai suggerimenti", async ({
    page,
}) => {
    const backend = labBackend(seedLabs());
    const api = await mockApi(page, { handlers: backend.handlers });

    await page.goto("/interventions?type=lab");
    await page.getByRole("button", { name: "Crea intervento" }).click();
    const dialog = page.getByRole("dialog", { name: "Nuovo intervento" });
    await expect(dialog).toBeVisible();

    // Il cliente non esiste: lo si crea dal "+" accanto al campo, senza uscire dall'intervento.
    await dialog.getByRole("button", { name: "Crea nuovo cliente" }).click();
    const customerDialog = page.getByRole("dialog", { name: "Nuovo cliente" });
    await customerDialog.getByLabel(/^Nome/).fill("Giulia");
    await customerDialog.getByLabel("Cognome").fill("Verdi");
    await customerDialog.getByLabel("Telefono 1").fill("333 1234567");
    await customerDialog.getByRole("button", { name: "Salva" }).click();

    await expect(customerDialog).toBeHidden();
    await expect(dialog.getByRole("combobox", { name: /Cliente/ })).toHaveValue("Giulia Verdi - 333 1234567");

    // Dispositivo: si scrive per cercare, e si sceglie la voce della lista.
    const deviceField = dialog.getByRole("combobox", { name: /Dispositivo/ });
    await deviceField.fill("iph");
    await expect(deviceField).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("option", { name: "iPhone 13" }).click();
    await expect(deviceField).toHaveValue("iPhone 13");

    // Difetto: al focus mostra tutto il catalogo; qui si sceglie con la tastiera.
    const issueField = dialog.getByRole("combobox", { name: /Difetto/ });
    await issueField.click();
    await expect(page.getByRole("option", { name: "Schermo rotto" })).toBeVisible();
    await issueField.press("ArrowDown");
    await issueField.press("ArrowDown");
    await expect(issueField).toHaveAttribute("aria-activedescendant", /.+/);
    await issueField.press("Enter");
    await expect(issueField).toHaveValue("Schermo rotto");

    await dialog.locator("#charger").getByRole("radio", { name: "Sì" }).click();
    await dialog.locator("#dataBackup").getByRole("radio", { name: "No" }).click();

    await dialog.getByRole("button", { name: "Salva" }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText("Intervento #57 creato")).toBeVisible();
    // La lista si è ricaricata e l'intervento nuovo c'è.
    await expect(labRow(page, 57)).toBeVisible();

    expect(api.calls("POST /api/customers")).toEqual([
        expect.objectContaining({ firstName: "Giulia", lastName: "Verdi", phoneNumber: "333 1234567" }),
    ]);
    expect(api.calls("POST /api/interventions")).toEqual([
        expect.objectContaining({
            type: "lab",
            customerId: 900,
            deviceId: 1,
            issueId: 2,
            note: null,
            password: null,
            charger: true,
            dataBackup: false,
            startTime: null,
            endTime: null,
        }),
    ]);
    expect(api.unhandled).toEqual([]);
});

test("la lista filtrata si ritrova tornando dal dettaglio, e modifica ed eliminazione riportano lì", async ({
    page,
}) => {
    const backend = labBackend(seedLabs());
    const api = await mockApi(page, { handlers: backend.handlers });
    await useTwentyRowsPerPage(page);

    // Il filtro arriva dall'indirizzo (come dai collegamenti della dashboard), ricerca e pagina
    // dall'interfaccia.
    await page.goto("/interventions?type=lab&status=all");
    await page.getByRole("searchbox", { name: "Cerca interventi per cliente" }).fill("rossi");
    await expect(page).toHaveURL(/[?&]q=rossi/);
    await expect(labRow(page, 51)).toHaveCount(0);

    await page.getByRole("button", { name: "Vai alla pagina 2" }).click();
    await expect(page).toHaveURL(/[?&]page=2/);
    // Seconda pagina: dal 21 al 40, chiusi compresi (il 23 lo è).
    await expect(labRow(page, 23)).toBeVisible();
    await expect(labRow(page, 20)).toHaveCount(0);
    const listUrl = page.url();

    // In fondo alla pagina, e si apre l'ultimo intervento.
    const scrolled = await scrollListToBottom(page);
    expect(scrolled.top).toBeGreaterThan(0);
    // Il salvataggio della posizione aspetta un frame: si lascia passare prima di uscire.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await labRow(page, 40).dblclick({ position: { x: 5, y: 5 } });

    await expect(page).toHaveURL(/\/interventions\/40$/);
    await expect(page.getByText("Mario Rossi 40").first()).toBeVisible();

    // "Indietro" del browser: stessa ricerca, stesso filtro, stessa pagina, stesso punto.
    await page.goBack();
    await expect(page).toHaveURL(listUrl);
    await expect(page.getByRole("searchbox", { name: "Cerca interventi per cliente" })).toHaveValue("rossi");
    await expect(labRow(page, 40)).toBeVisible();
    await expect.poll(() => listScrollTop(page, scrolled.depth)).toBe(scrolled.top);

    // Modifica dalla scheda.
    await labRow(page, 40).dblclick({ position: { x: 5, y: 5 } });
    await expect(page).toHaveURL(/\/interventions\/40$/);
    await page.getByRole("button", { name: "Modifica intervento" }).click();
    const editDialog = page.getByRole("dialog", { name: "Modifica intervento #40" });
    const passwordField = editDialog.getByLabel("Password sblocco");
    await expect(passwordField).toBeVisible();
    await passwordField.fill("1234");
    await editDialog.getByLabel("Note").fill("Graffio sul retro");
    await editDialog.getByRole("button", { name: "Salva" }).click();

    await expect(editDialog).toBeHidden();
    await expect(page.getByText("Graffio sul retro")).toBeVisible();
    expect(api.calls("PUT /api/interventions/40")).toEqual([
        // Solo i campi cambiati: gli altri potrebbe averli toccati un collega nel frattempo.
        { password: "1234", note: "Graffio sul retro" },
    ]);
    // Il dialogo ha consumato la sua voce di cronologia: siamo ancora sulla scheda.
    await expect(page).toHaveURL(/\/interventions\/40$/);

    // Eliminazione dalla scheda: conferma scrivendo ELIMINA, poi si torna alla lista di prima.
    await page.getByRole("button", { name: "Elimina intervento" }).click();
    const deleteDialog = page.getByRole("dialog", { name: "Elimina intervento" });
    const confirmButton = deleteDialog.getByRole("button", { name: "Elimina", exact: true });
    await expect(confirmButton).toBeDisabled();
    await deleteDialog.getByLabel("Digita ELIMINA per confermare").fill("ELIMINA");
    await confirmButton.click();

    await expect(page).toHaveURL(listUrl);
    await expect(page.getByText("Intervento eliminato con successo")).toBeVisible();
    await expect(page.getByRole("searchbox", { name: "Cerca interventi per cliente" })).toHaveValue("rossi");
    await expect(labRow(page, 39)).toBeVisible();
    await expect(labRow(page, 40)).toHaveCount(0);
    // Il 41 scivola dalla terza pagina alla seconda.
    await expect(labRow(page, 41)).toBeVisible();
    expect(api.calls("DELETE /api/interventions/40")).toHaveLength(1);
    expect(backend.labs.some((report) => report.id === 40)).toBe(false);
    expect(api.unhandled).toEqual([]);
});

test.describe("su telefono", () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test("il dialogo del cliente nuovo sta nello schermo, e Indietro chiude i dialoghi senza cambiare pagina", async ({
        page,
    }) => {
        const backend = labBackend(seedLabs());
        const api = await mockApi(page, { handlers: backend.handlers });

        await page.goto("/interventions?type=lab");
        await page.getByRole("button", { name: "Crea", exact: true }).click();
        await page.getByRole("dialog", { name: "Crea" }).getByRole("button", { name: "Laboratorio" }).click();
        const labDialog = page.getByRole("dialog", { name: "Nuovo intervento" });
        await expect(labDialog).toBeVisible();

        await labDialog.getByRole("button", { name: "Crea nuovo cliente" }).click();
        const customerDialog = page.getByRole("dialog", { name: "Nuovo cliente" });
        await expect(customerDialog).toBeVisible();

        // Titolo e "Salva" interi dentro lo schermo, e il dialogo non esce dai lati.
        await expect(customerDialog.getByRole("heading", { name: "Nuovo cliente" })).toBeInViewport({ ratio: 1 });
        await expect(customerDialog.getByRole("button", { name: "Salva" })).toBeInViewport({ ratio: 1 });
        const box = await customerDialog.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(390);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

        // Indietro chiude il dialogo in primo piano, e solo lui.
        await page.goBack();
        await expect(customerDialog).toBeHidden();
        await expect(labDialog).toBeVisible();
        await expect(page).toHaveURL(/\/interventions\?type=lab$/);

        // Ancora Indietro: si chiude anche l'intervento, e si resta sulla lista.
        await page.goBack();
        await expect(labDialog).toBeHidden();
        await expect(page).toHaveURL(/\/interventions\?type=lab$/);
        await expect(page.getByRole("heading", { name: "Interventi", exact: true })).toBeVisible();
        expect(api.calls("POST /api/customers")).toEqual([]);
        expect(api.unhandled).toEqual([]);
    });
});
