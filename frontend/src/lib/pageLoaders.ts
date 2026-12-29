/** Il codice di ogni pagina, scaricato a parte: lo usano le rotte (`App.tsx`) e lo scaricamento anticipato. */
export const pageLoaders = {
    dashboard: () => import("@/pages/dashboard/DashboardPage"),
    interventions: () => import("@/pages/interventions/InterventionsPage"),
    intervention: () => import("@/pages/interventions/InterventionPage"),
    customers: () => import("@/pages/customers/CustomersPage"),
    customer: () => import("@/pages/customers/CustomerPage"),
    customerDevices: () => import("@/pages/customer-devices/CustomerDevicesPage"),
    collaborators: () => import("@/pages/collaborators/CollaboratorsPage"),
    collaborator: () => import("@/pages/collaborators/CollaboratorPage"),
    technicians: () => import("@/pages/technicians/TechniciansPage"),
    technician: () => import("@/pages/technicians/TechnicianPage"),
    contracts: () => import("@/pages/contracts/ContractsPage"),
    contract: () => import("@/pages/contracts/ContractPage"),
    providers: () => import("@/pages/providers/ProvidersPage"),
    provider: () => import("@/pages/providers/ProviderPage"),
    devices: () => import("@/pages/devices/DevicesPage"),
    issues: () => import("@/pages/issues/IssuesPage"),
    cash: () => import("@/pages/cash/CashPage"),
    purchases: () => import("@/pages/purchases/PurchasesPage"),
    settings: () => import("@/pages/settings/SettingsPage"),
    notFound: () => import("@/pages/NotFoundPage"),
};

let hasStarted = false;

/**
 * Scarica in anticipo il codice delle pagine, una alla volta, a pagina ferma (vedi `MainLayout`).
 *
 * Il codice di una pagina non ancora aperta è l'unica attesa senza un limite di tempo: se la
 * connessione muore proprio lì, `import()` resta appeso e il browser non permette di annullarlo né di
 * rifarlo, quindi restava lo scheletro fino alla riapertura dell'app. Già scaricato, la pagina si apre
 * anche con la rete ferma, e i suoi dati hanno i loro nuovi tentativi (`lib/api/client.ts`).
 * Chi ha chiesto al browser di risparmiare dati non scarica niente in anticipo.
 */
export const prefetchPages = () => {
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };

    if (hasStarted || connection?.saveData) {
        return;
    }

    hasStarted = true;

    void (async () => {
        for (const load of Object.values(pageLoaders)) {
            // Se un file non arriva lo richiede la pagina quando la si apre.
            await load().catch(() => undefined);
        }
    })();
};
