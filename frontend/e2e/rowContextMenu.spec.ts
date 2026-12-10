import { expect, test } from "@playwright/test";
import { mockApi } from "./support/mockApi";

/**
 * Il menu col tasto destro sulle righe della tabella, nel browser vero: si apre sulla riga, con
 * "Apri" per primo e "Elimina" in fondo, e una voce apre lo stesso dialogo del pulsante di riga.
 * Se `ROW_MENU_SHOTS` è impostata, salva anche due schermate (tema chiaro e scuro) in quella cartella.
 */

/** Una riga della lista interventi (`InterventionDto`): un lavoro in laboratorio. */
const listRow = (id: number) => ({
    id,
    type: "lab",
    description: null,
    problem: null,
    note: null,
    status: id % 2 === 0 ? "completed" : "scheduled",
    settlement: id % 2 === 0 ? "paid" : null,
    paymentMethod: id % 2 === 0 ? "cash" : "non_paid",
    invoiceNumber: null,
    invoiceDate: null,
    interventionDate: "2026-09-01",
    startTime: null,
    endTime: null,
    customerId: 100 + id,
    customer: `Mario Rossi ${id}`,
    customerPhone: "333 0000000",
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

for (const theme of ["light", "dark"] as const) {
    test(`menu col tasto destro su una riga degli interventi in laboratorio (${theme})`, async ({ page }) => {
        await page.addInitScript((value) => localStorage.setItem("vite-ui-theme", value), theme);
        await mockApi(page, {
            handlers: {
                "GET /api/interventions": () => ({
                    items: [1, 2, 3].map(listRow),
                    totalItems: 3,
                    page: 1,
                    pageSize: 10,
                    totalPages: 1,
                }),
            },
        });

        await page.goto("/interventions?type=lab&status=all");
        const row = page.getByRole("row").filter({ has: page.getByRole("cell", { name: "1", exact: true }) });
        await row.getByRole("cell", { name: "1", exact: true }).click({ button: "right" });

        const items = page.getByRole("menuitem");
        await expect(items).toHaveText(["Apri", "Modifica", "Stampa", "Invia email", "Elimina"]);

        const shotsDir = process.env.ROW_MENU_SHOTS;
        if (shotsDir) {
            await page.screenshot({ path: `${shotsDir}/row-context-menu-${theme}.png` });
        }

        await page.getByRole("menuitem", { name: "Elimina" }).click();
        await expect(page.getByRole("dialog", { name: "Elimina intervento" })).toBeVisible();
    });
}
