import { screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/**
 * Sceglie una data in un `DatePickerField` come farebbe una persona: apre il calendario, passa
 * all'anno e al mese con i due menu in cima e clicca il giorno. Serve ai test che prima
 * scrivevano la data dentro il campo nativo `type="date"`, sparito da filtri e stampa.
 *
 * Il giorno si cerca per `data-day` (AAAA-MM-GG, lo mette react-day-picker sulla cella):
 * il nome accessibile del pulsante dipende dalla lingua e dal giorno della settimana.
 */
export const pickDate = async (user: UserEvent, trigger: HTMLElement, isoDate: string) => {
    const [year, month] = isoDate.split("-").map(Number);
    await user.click(trigger);

    const calendars = document.querySelectorAll<HTMLElement>('[data-slot="calendar"]');
    const calendar = calendars[calendars.length - 1];
    if (!calendar) {
        throw new Error("Calendario non aperto");
    }

    // I menu si aprono solo se servono: ogni Select di Radix aperto e chiuso costa tempo, e più
    // date in un test solo sforavano i 5 secondi di vitest con i test in parallelo.
    const yearMenu = within(calendar).getByRole("combobox", { name: "Scegli l’anno" });
    if (yearMenu.textContent !== String(year)) {
        await user.click(yearMenu);
        await user.click(screen.getByRole("option", { name: String(year) }));
    }

    const monthLabel = new Date(year, month - 1, 1).toLocaleString("it", { month: "short" });
    const monthMenu = within(calendar).getByRole("combobox", { name: "Scegli il mese" });
    if (monthMenu.textContent !== monthLabel) {
        await user.click(monthMenu);
        await user.click(screen.getByRole("option", { name: monthLabel }));
    }

    const dayButton = calendar.querySelector<HTMLButtonElement>(`[data-day="${isoDate}"] button`);
    if (!dayButton) {
        throw new Error(`Giorno ${isoDate} non trovato nel calendario`);
    }
    await user.click(dayButton);
};
