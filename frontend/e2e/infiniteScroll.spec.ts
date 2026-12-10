// Le funzioni passate a `page.evaluate` girano nel browser e usano il DOM: vedi `labFlow.spec.ts`.
/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./support/mockApi";

/**
 * «Tutte» non chiede più 5000 righe in una volta: le righe arrivano a blocchi da 100 mentre si scorre.
 * jsdom non ha layout né scorrimento, quindi lo scorrimento continuo si prova qui, nel browser vero.
 */

const totalRows = 350;

const toRow = (id: number) => ({
    id,
    type: "lab",
    description: null,
    problem: null,
    note: null,
    status: "scheduled",
    settlement: null,
    paymentMethod: "non_paid",
    invoiceNumber: null,
    invoiceDate: null,
    interventionDate: "2026-09-01",
    startTime: null,
    endTime: null,
    customerId: 100 + id,
    customer: `Mario Rossi ${id}`,
    customerPhone: null,
    collaboratorId: null,
    collaborator: null,
    contractId: null,
    price: 0,
    deviceId: 1,
    device: "iPhone 13",
    issueId: 1,
    issue: "Batteria",
    password: null,
    dataBackup: false,
    charger: false,
    alerted: false,
    pickedUp: false,
    technicianId: null,
    technicianName: null,
    technicianPrice: null,
    totalPrice: 0,
    createdAt: "2026-09-01T09:00:00.000Z",
    updatedAt: null,
});

/** Un backend che pagina come quello vero e ricorda cosa gli è stato chiesto. */
const mockInterventions = async (page: Page) => {
    await page.addInitScript(() => localStorage.setItem("easylab-web-table-rows-per-page:interventions", "5000"));
    const requests: Array<{ page: number; pageSize: number }> = [];

    await mockApi(page, {
        handlers: {
            "GET /api/interventions": ({ url }) => {
                const requestedPage = Number(url.searchParams.get("page") ?? 1);
                const pageSize = Number(url.searchParams.get("pageSize") ?? 10);
                // La dashboard (che si carica in differita) chiede gli interventi del giorno: non è la lista.
                if (!url.searchParams.has("scheduledDate")) {
                    requests.push({ page: requestedPage, pageSize });
                }
                const first = (requestedPage - 1) * pageSize + 1;
                const last = Math.min(requestedPage * pageSize, totalRows);

                return {
                    items: Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => toRow(first + index)),
                    totalItems: totalRows,
                    page: requestedPage,
                    pageSize,
                    totalPages: Math.ceil(totalRows / pageSize),
                };
            },
            "GET /api/devices": () => [],
            "GET /api/issues": () => [],
        },
    });

    return requests;
};

test("con «Tutte» le righe arrivano a blocchi da 100 scorrendo, senza chiedere mai 5000 righe", async ({ page }) => {
    const requests = await mockInterventions(page);

    await page.goto("/interventions?type=lab");

    const count = page.getByRole("status").filter({ hasText: /di 350$/ });
    await expect(count).toContainText("100 di 350");
    expect(requests).toEqual([{ page: 1, pageSize: 100 }]);

    // Scendendo fino in fondo arriva il blocco successivo, e poi quello dopo, fino alla fine.
    for (const loaded of [200, 300, 350]) {
        await page.evaluate(() => {
            for (let element = document.querySelector("[data-slot='table-container']"); element;) {
                if (element instanceof HTMLElement && element.scrollHeight > element.clientHeight + 1) {
                    element.scrollTop = element.scrollHeight;
                    break;
                }
                element = element.parentElement;
            }
        });
        await expect(count).toContainText(`${loaded} di 350`);
    }

    expect(requests).toEqual([
        { page: 1, pageSize: 100 },
        { page: 2, pageSize: 100 },
        { page: 3, pageSize: 100 },
        { page: 4, pageSize: 100 },
    ]);
    // Tutte caricate: niente più pulsante, e la pagina dell'indirizzo conta i blocchi.
    await expect(page.getByRole("button", { name: "Carica altri" })).toBeHidden();
    await expect(page).toHaveURL(/page=4/);
    await expect(page.getByRole("cell", { name: "350", exact: true })).toBeVisible();
});

test("«Carica altri» aggiunge il blocco successivo anche senza scorrere", async ({ page }) => {
    await mockInterventions(page);

    await page.goto("/interventions?type=lab");
    const count = page.getByRole("status").filter({ hasText: /di 350$/ });
    await expect(count).toContainText("100 di 350");

    await page.getByRole("button", { name: "Carica altri" }).click();
    await expect(count).toContainText("200 di 350");
});
