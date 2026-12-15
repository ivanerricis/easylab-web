import { expect, test } from "@playwright/test";
import { mockApi } from "./support/mockApi";

/**
 * La pagina «Dispositivi clienti» nel browser vero: l'elenco di tutti i dispositivi, il filtro per
 * categoria (che arriva al server e resta nell'indirizzo) e il menu col tasto destro sulla riga.
 */

const types = ["pc_desktop", "notebook", "server", "nas", "printer", "copier"] as const;

const deviceRow = (id: number, type: string) => ({
    id,
    type,
    name: `Dispositivo ${id}`,
    serialNumber: `SN-${id}`,
    model: "Modello X",
    note: null,
    customerId: 100 + id,
    customerName: `Cliente ${id}`,
    createdAt: "2026-09-01T09:00:00.000Z",
    updatedAt: null,
});

const rows = types.map((type, index) => deviceRow(index + 1, type));

const mockDevices = (page: Parameters<typeof mockApi>[0]) =>
    mockApi(page, {
        handlers: {
            "GET /api/customer-devices": ({ url }) => {
                const type = url.searchParams.get("type");
                const items = type && type !== "all" ? rows.filter((row) => row.type === type) : rows;

                return { items, totalItems: items.length, page: 1, pageSize: 10, totalPages: 1 };
            },
        },
    });

test("filtra i dispositivi per categoria e la scelta resta nell'indirizzo", async ({ page }) => {
    const api = await mockDevices(page);

    await page.goto("/customer-devices");
    await expect(page.getByRole("heading", { name: "Dispositivi clienti" })).toBeVisible();
    await expect(page.getByRole("row")).toHaveCount(rows.length + 1);

    await page.getByRole("combobox", { name: "Categoria" }).click();
    await page.getByRole("option", { name: "Stampante" }).click();

    await expect(page.getByRole("row")).toHaveCount(2);
    await expect(page.getByRole("cell", { name: "Dispositivo 5" })).toBeVisible();
    await expect(page).toHaveURL(/category=printer/);
    expect(api.unhandled).toEqual([]);

    // Ricaricando la pagina il filtro è ancora lì.
    await page.reload();
    await expect(page.getByRole("row")).toHaveCount(2);
});

test("menu col tasto destro sulla riga di un dispositivo", async ({ page }) => {
    const api = await mockDevices(page);

    await page.goto("/customer-devices");
    await page.getByRole("cell", { name: "Dispositivo 4", exact: true }).click({ button: "right" });

    await expect(page.getByRole("menuitem")).toHaveText(["Apri", "Apri cliente", "Modifica", "Elimina"]);

    // «Apri» e «Modifica» fanno la stessa cosa: non esiste una pagina del dispositivo.
    await page.getByRole("menuitem", { name: "Modifica" }).click();
    const dialog = page.getByRole("dialog", { name: "Modifica dispositivo" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Dispositivo di Cliente 4");
    await dialog.getByRole("button", { name: "Annulla" }).click();

    await page.getByRole("cell", { name: "Dispositivo 4", exact: true }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Elimina" }).click();
    await expect(page.getByRole("dialog", { name: "Elimina dispositivo" })).toBeVisible();
    expect(api.unhandled).toEqual([]);
});
