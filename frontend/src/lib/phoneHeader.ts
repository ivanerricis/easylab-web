import { createContext } from "react";

/**
 * Lo spazio nell'intestazione dell'app dove, sul telefono, la pagina mette il suo titolo e i suoi
 * pulsanti (`PageHeader`, `DetailHeader`): prima il titolo occupava una riga sua sotto
 * un'intestazione quasi vuota. `null` fuori dal layout (nei test di una pagina da sola): lì il
 * titolo resta nella pagina.
 */
export const PhoneHeaderSlotContext = createContext<HTMLElement | null>(null);

/** Sotto questa larghezza (`sm`) l'app ha la barra in basso, e gli elenchi sono schede. */
export const PHONE_BREAKPOINT = 640;
