/**
 * Gli indirizzi delle schede. Stavano scritti a mano in ogni pagina che ci porta (tabelle,
 * pulsanti "Apri", doppio clic, ricerca globale); qui c'è un solo posto da cambiare.
 */
export const entityPaths = {
    intervention: (id: number) => `/interventions/${id}`,
    customer: (id: number) => `/clients/${id}`,
    /** Il tab File del cliente, già nella cartella (`?cartella=`, vedi `useCustomerFiles`). */
    customerFiles: (id: number, folderId: number | null = null) =>
        `/clients/${id}/files${folderId === null ? "" : `?cartella=${folderId}`}`,
    collaborator: (id: number) => `/collaborators/${id}`,
    technician: (id: number) => `/technicians/${id}`,
    provider: (id: number) => `/providers/${id}`,
    contract: (id: number) => `/contracts/${id}`,
};
