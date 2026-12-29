/// <reference lib="dom" />
import { expect, test, type Locator, type Page } from "@playwright/test";
import { mockApi, type ApiHandler } from "./support/mockApi";

/**
 * L'app sul telefono (sotto 640px): barra in basso, schede corte, scheda dell'intervento con la chiusura rapida e
 * pagina «Oggi». Qui stanno le cose che in jsdom non si vedono: scorrimento, cronologia e cosa copre la barra.
 */
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

// Nel fuso del browser dei test (`timezoneId` in playwright.config.ts) e non in quello di chi li lancia: su CI, che è
// in UTC, fra mezzanotte e l'una italiana era ancora ieri. `sv-SE` scrive le date come AAAA-MM-GG.
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date());

const intervention = (id: number) => ({
    id,
    type: "customer_site",
    description: null as string | null,
    problem: "Il PC non si avvia",
    note: null,
    status: "scheduled",
    settlement: null as string | null,
    paymentMethod: "non_paid",
    invoiceNumber: null,
    invoiceDate: null,
    interventionDate: today,
    startTime: "09:00" as string | null,
    endTime: null as string | null,
    customerId: 30,
    customer: `Cliente ${id}`,
    customerName: `Cliente ${id}`,
    customerPhone: "333 1234567",
    collaboratorId: 40,
    collaborator: "Luca Bianchi",
    collaboratorName: "Luca Bianchi",
    contractId: null,
    customerDevice: null,
    price: null as number | null,
    technicianId: null,
    technicianName: null,
    technicianPrice: null,
    totalPrice: 0,
    createdAt: "2026-09-01T09:00:00.000Z",
    updatedAt: null,
    created_at: "2026-09-01T09:00:00.000Z",
    updated_at: null,
});

const setup = async (page: Page) => {
    const rows = Array.from({ length: 30 }, (_, index) => intervention(30 - index));
    const handlers: Record<string, ApiHandler> = {
        "GET /api/interventions": () => ({
            items: rows,
            totalItems: rows.length,
            page: 1,
            pageSize: 100,
            totalPages: 1,
        }),
    };

    for (const row of rows) {
        handlers[`GET /api/interventions/${row.id}`] = () => row;
        handlers[`PUT /api/interventions/${row.id}`] = ({ body }) => Object.assign(row, body);
    }

    return mockApi(page, { handlers });
};

const mainScroll = (page: Page) => page.evaluate(() => document.querySelector("main")!.scrollTop);

test("la barra porta alle pagine, e Indietro chiude «Crea» senza cambiare pagina", async ({ page }) => {
    const api = await setup(page);
    await page.goto("/interventions");
    const bar = page.getByRole("navigation", { name: "Navigazione principale" });

    await bar.getByRole("button", { name: "Crea" }).click();
    const sheet = page.getByRole("dialog", { name: "Crea" });
    await expect(sheet.getByRole("button", { name: "Laboratorio" })).toBeVisible();
    await page.goBack();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/\/interventions$/);

    await bar.getByRole("link", { name: "Clienti" }).click();
    await expect(page).toHaveURL(/\/clients$/);
    expect(api.unhandled).toEqual([]);
});

test("la scheda si apre dall'alto, e Indietro riporta l'elenco dov'era", async ({ page }) => {
    await setup(page);
    await page.goto("/interventions");
    await expect(page.getByRole("button", { name: "Cliente 30", exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Cliente 12", exact: true }).scrollIntoViewIfNeeded();
    const before = await mainScroll(page);
    expect(before).toBeGreaterThan(500);
    await page.getByRole("button", { name: "Cliente 12", exact: true }).click();

    await expect(page).toHaveURL(/\/interventions\/12$/);
    await expect(page.getByRole("button", { name: "Chiudi intervento" })).toBeInViewport({ ratio: 1 });
    // La barra della scheda prende il posto di quella di navigazione: non si coprono.
    await expect(page.getByRole("navigation", { name: "Navigazione principale" })).toBeHidden();
    expect(await mainScroll(page)).toBe(0);

    await page.goBack();
    await expect(page.getByRole("button", { name: "Cliente 12", exact: true })).toBeInViewport();
    await expect.poll(async () => Math.abs((await mainScroll(page)) - before)).toBeLessThan(5);
});

test("chiudere un intervento senza i dati obbligatori li chiede lì, poi salva solo quelli cambiati", async ({
    page,
}) => {
    const api = await setup(page);
    await page.goto("/interventions/7");
    await page.getByRole("button", { name: "Chiudi intervento" }).click();
    const sheet = page.getByRole("dialog", { name: "Cambia stato" });

    await sheet.getByRole("radio", { name: "Pagato" }).click();
    await sheet.getByRole("button", { name: "Salva" }).click();
    await expect(sheet.getByText("Indica il tipo di assistenza effettuata")).toBeVisible();
    expect(api.calls("PUT /api/interventions/7")).toHaveLength(0);

    await sheet.getByRole("radio", { name: "Contanti" }).click();
    await sheet.locator("#price").fill("80");
    await sheet.locator("#endTime").fill("10:30");
    await sheet.locator("#description").fill("Sostituito il disco");
    await sheet.getByRole("button", { name: "Salva" }).click();

    await expect(sheet).toBeHidden();
    await expect(page.getByRole("button", { name: "Cambia stato" })).toBeVisible();
    const calls = api.calls("PUT /api/interventions/7");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
        settlement: "paid",
        paymentMethod: "cash",
        price: 80,
        endTime: "10:30",
        description: "Sostituito il disco",
    });
    // Contratto e dispositivo non si vedono in questo pannello: non devono partire.
    expect(calls[0]).not.toHaveProperty("contractId");
    expect(calls[0]).not.toHaveProperty("customerDeviceId");
});

test("ruotare il telefono non chiude un modulo aperto né cancella quello che c'è scritto", async ({ page }) => {
    await setup(page);
    await page.goto("/interventions/7");
    await page.getByRole("button", { name: "Chiudi intervento" }).click();
    const sheet = page.getByRole("dialog", { name: "Cambia stato" });
    await sheet.getByRole("radio", { name: "Pagato" }).click();
    await sheet.locator("#description").fill("Sostituito il disco");

    // In orizzontale si supera la soglia del telefono, e sotto compare la pagina del desktop.
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator("main").getByText("Anagrafica")).toBeAttached();
    await expect(sheet.locator("#description")).toHaveValue("Sostituito il disco");
});

test("«Oggi» mostra gli interventi del giorno, e un altro giorno i suoi", async ({ page }) => {
    const api = await setup(page);
    await page.goto("/dashboard");

    await expect(page.getByRole("region", { name: "Oggi · 30 interventi" })).toBeVisible();
    await page.getByRole("button", { name: "Settimana precedente" }).click();
    await expect(page.getByText("Nessun intervento in questo giorno.")).toBeVisible();
    await page.getByRole("button", { name: "Torna a oggi" }).click();
    await expect(page.getByRole("region", { name: "Oggi · 30 interventi" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(api.unhandled).toEqual([]);
});

test("«Oggi» ha i filtri del calendario, e li ricorda", async ({ page }) => {
    const api = await setup(page);
    // Una consegna fra gli interventi in sede: un tipo diverso da filtrare.
    await page.route("**/api/interventions?*", async (route) => {
        const items = [intervention(1), { ...intervention(2), type: "material_delivery", settlement: "contract" }];
        await route.fulfill({ json: { items, totalItems: 2, page: 1, pageSize: 100, totalPages: 1 } });
    });
    await page.goto("/dashboard");
    await expect(page.getByRole("region", { name: "Oggi · 2 interventi" })).toBeVisible();

    await page.getByRole("button", { name: "Filtri", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Filtri" });
    await sheet.getByRole("switch", { name: "Aperto" }).click();
    await sheet.getByRole("button", { name: "Mostra risultati" }).click();
    await expect(page.getByRole("region", { name: "Oggi · 1 intervento" })).toBeVisible();

    await page.reload();
    await page.getByRole("button", { name: "Filtri, 1 attivo" }).click();
    await sheet.getByRole("combobox", { name: "Filtra per tipo" }).click();
    await page.getByRole("option", { name: "In sede" }).click();
    await sheet.getByRole("button", { name: "Mostra risultati" }).click();
    await expect(page.getByText("2 interventi nascosti dai filtri.")).toBeVisible();

    await page.getByRole("button", { name: "Filtri, 2 attivi" }).click();
    await sheet.getByRole("button", { name: "Azzera" }).click();
    await sheet.getByRole("button", { name: "Mostra risultati" }).click();
    await expect(page.getByRole("region", { name: "Oggi · 2 interventi" })).toBeVisible();
    expect(api.unhandled).toEqual([]);
});

const paged = (items: unknown[]) => ({ items, totalItems: items.length, page: 1, pageSize: 100, totalPages: 1 });
const timestamps = { created_at: `${today}T08:00:00.000Z`, updated_at: null };

test("la Cassa ha schede corte con l'importo, e l'intervento si apre dai tre puntini", async ({ page }) => {
    const movement = (id: number, kind: string, amount: number, extra: object) => ({
        id,
        kind,
        amount,
        occurredAt: `${today}T09:00:00.000Z`,
        reason: null,
        interventionId: null,
        customer: null,
        description: null,
        createdBy: "Ivan",
        balance: 240,
        ...extra,
        ...timestamps,
    });
    const movements = [
        movement(2, "withdrawal", 40, { reason: "Cavi per #1204" }),
        movement(1, "intervention", 80, { interventionId: 7, customer: "Mario Rossi" }),
    ];
    const total = { amount: 0, count: 0 };
    await mockApi(page, {
        handlers: {
            "GET /api/cash": () => paged(movements),
            "GET /api/cash/summary": () => ({
                balance: 240,
                openingBalance: 0,
                closingBalance: 240,
                totals: { intervention: total, deposit: total, withdrawal: total },
            }),
            "GET /api/interventions/7": () => intervention(7),
        },
    });
    await page.goto("/cash");

    const cards = page.getByRole("article");
    await expect(page.getByRole("heading", { name: "Oggi" })).toBeVisible();
    await expect(cards.nth(0)).toContainText("−40,00");
    await expect(cards.nth(1)).toContainText("+80,00");
    expect((await cards.nth(1).boundingBox())?.height).toBeLessThan(120);

    await page.getByRole("button", { name: "Azioni Cavi per #1204" }).click();
    await expect(page.getByRole("button", { name: "Apri intervento #1204" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Elimina" })).toBeVisible();
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Azioni Mario Rossi" }).click();
    await page.getByRole("button", { name: "Apri intervento #7" }).click();
    await expect(page).toHaveURL(/\/interventions\/7$/);
});

test("in «Da acquistare» si spuntano più schede e si tolgono insieme", async ({ page }) => {
    const items = ["SSD 1 TB", "Cavo HDMI", "Toner"].map((material, index) => ({
        id: index + 1,
        material,
        quantity: index + 1,
        note: null,
        customerId: null,
        customer: null,
        createdByUserId: 1,
        createdBy: "Ivan",
        removedAt: null,
        removedByUserId: null,
        removedBy: null,
        ...timestamps,
    }));
    const api = await mockApi(page, {
        handlers: {
            "GET /api/purchases": () => paged(items),
            "POST /api/purchases/remove": () => ({ ids: [1, 3] }),
        },
    });
    await page.goto("/purchases");

    // La casella non apre la modifica, che sta sul resto della scheda.
    await page.getByRole("checkbox", { name: "Seleziona SSD 1 TB" }).click();
    await page.getByRole("checkbox", { name: "Seleziona Toner" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Togli dalla lista (2)" }).click();
    await expect(page.getByText("2 voci tolte dalla lista")).toBeVisible();
    expect(api.calls("POST /api/purchases/remove")).toEqual([{ ids: [1, 3] }]);

    await page.getByRole("button", { name: "Cavo HDMI", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
});

/** Un dito vero: gli eventi passano dal browser, che decide se è uno scorrimento della pagina o uno swipe. */
const swipe = async (page: Page, target: Locator, dx: number, dy = 0) => {
    const box = (await target.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const session = await page.context().newCDPSession(page);
    const steps = 12;

    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });

    for (let step = 1; step <= steps; step += 1) {
        await session.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x: x + (dx * step) / steps, y: y + (dy * step) / steps }],
        });
    }

    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await session.detach();
};

test("lo swipe su un intervento apre lo stato, corto o in verticale non fa niente", async ({ page }) => {
    const api = await setup(page);
    await page.goto("/interventions");
    const card = page.getByRole("article").filter({ hasText: "Cliente 28" });
    const sheet = page.getByRole("dialog", { name: "Cambia stato" });

    await swipe(page, card, -60);
    // Né il pannello né la scheda: il dito che torna indietro non è un tocco.
    await expect(page.locator("[data-swipe-action]")).toHaveCount(0);
    await expect(page).toHaveURL(/\/interventions$/);
    await expect(sheet).toBeHidden();

    await swipe(page, card, 10, -200);
    await expect.poll(() => mainScroll(page)).toBeGreaterThan(50);
    await expect(sheet).toBeHidden();

    await swipe(page, card, -170);
    await expect(sheet).toBeVisible();
    await expect(page).toHaveURL(/\/interventions$/);
    expect(api.calls("PUT /api/interventions/28")).toHaveLength(0);
});

test("in «Da acquistare» lo swipe toglie la voce, con Annulla, o la modifica", async ({ page }) => {
    const item = {
        id: 1,
        material: "SSD 1 TB",
        quantity: 1,
        note: null,
        customerId: null,
        customer: null,
        createdByUserId: 1,
        createdBy: "Ivan",
        removedAt: null,
        removedByUserId: null,
        removedBy: null,
        ...timestamps,
    };
    const api = await mockApi(page, {
        handlers: {
            "GET /api/purchases": () => paged([item]),
            "POST /api/purchases/remove": () => ({ ids: [1] }),
            "POST /api/purchases/restore": () => ({ ids: [1] }),
        },
    });
    await page.goto("/purchases");
    const card = page.getByRole("article");
    await expect(card).toBeVisible();

    await swipe(page, card, -160);
    await expect(page.getByText("Voce tolta dalla lista")).toBeVisible();
    expect(api.calls("POST /api/purchases/remove")).toEqual([{ ids: [1] }]);
    await page.getByRole("button", { name: "Annulla" }).click();
    await expect.poll(() => api.calls("POST /api/purchases/restore")).toEqual([{ ids: [1] }]);

    await swipe(page, card, 160);
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(api.calls("POST /api/purchases/remove")).toHaveLength(1);
});

test("dal cliente lo swipe apre un nuovo intervento già intestato a lui", async ({ page }) => {
    const customer = {
        id: 5,
        kind: "private",
        firstName: "Mario",
        lastName: "Rossi",
        companyName: null,
        email: null,
        phoneNumber: null,
        phoneNumberSecondary: null,
        city: "Napoli",
        ...timestamps,
    };
    await mockApi(page, { handlers: { "GET /api/customers": () => paged([customer]) } });
    await page.goto("/clients");
    const card = page.getByRole("article");
    await expect(card).toBeVisible();

    // Senza telefono da quella parte non c'è niente da fare.
    await swipe(page, card, 170);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await swipe(page, card, -170);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(
        dialog.getByText("Mario Rossi").or(dialog.locator('input[value*="Mario Rossi"]')).first()
    ).toBeVisible();
});

test("con gli angoli «Squadrato» si squadrano anche la barra e le etichette", async ({ page }) => {
    await setup(page);
    await page.goto("/interventions");
    const bar = page.getByRole("navigation", { name: "Navigazione principale" });
    const badge = page.getByRole("article").first().getByText("Aperto");
    const radius = (locator: Locator) => locator.evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius));

    // Normale: pillole, cioè un raggio oltre la metà dell'altezza.
    expect(await radius(bar)).toBeGreaterThan(40);
    expect(await radius(badge)).toBeGreaterThan(12);

    await page.evaluate(() => localStorage.setItem("easylab-web-corner-radius", "square"));
    await page.reload();
    await expect(badge).toBeVisible();
    expect(await radius(bar)).toBeLessThanOrEqual(4);
    expect(await radius(badge)).toBeLessThanOrEqual(4);
});
