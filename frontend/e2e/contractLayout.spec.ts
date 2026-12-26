import { expect, test } from "@playwright/test";
import { mockApi } from "./support/mockApi";

/**
 * I campi affiancati del pacchetto personalizzato: quello con una nota sotto è più alto, e la
 * griglia stirava il vicino distribuendo lo spazio fra etichetta e controllo. jsdom non impagina,
 * quindi l'allineamento si misura solo qui.
 */
test.use({ viewport: { width: 1440, height: 900 } });

test("pacchetto personalizzato: etichette e campi della stessa riga sono allineati", async ({ page }) => {
    await mockApi(page, { handlers: { "GET /api/contracts/packages": () => [] } });
    await page.goto("/contracts");
    await page.getByRole("button", { name: "Crea contratto" }).click();
    const dialog = page.getByRole("dialog", { name: "Nuovo contratto" });
    await dialog.getByRole("combobox", { name: /Pacchetto/ }).click();
    await page.getByRole("option", { name: "Personalizzato" }).click();
    await expect(dialog.locator("#customTypology")).toBeVisible();

    const top = async (selector: string) =>
        Math.round((await dialog.locator(selector).evaluate((element) => element.getBoundingClientRect().top)) * 2) / 2;

    for (const [first, ...others] of [
        ["customHours", "customPrice", "customPriority"],
        ["customCoveredTypes", "customTypology"],
    ]) {
        for (const other of others) {
            expect(await top(`label[for="${other}"]`), `etichetta ${other}`).toBe(await top(`label[for="${first}"]`));
            expect(await top(`#${other}`), `campo ${other}`).toBe(await top(`#${first}`));
        }
    }
});
