import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import DetailStats from "@/components/detail-stats";
import { DetailHeader, DetailHeaderAction } from "@/components/detail-header";
import EntityDetailGate from "@/components/entity-detail-gate";
import RefreshButton from "@/components/refresh-button";
import { useGoBack } from "@/hooks/useGoBack";
import { useEntityDetail } from "@/hooks/useEntityDetail";
import { entityPaths } from "@/lib/entityPaths";
import PrintRangeDialog from "@/components/dialogs/printRangeDialog";
import CreateInterventionDialog from "@/components/dialogs/create/createInterventionDialog";
import DetailDeleteButton from "@/components/detail-delete-button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useCreateInterventionFlow } from "@/hooks/useCreateEntityFlow";
import CreateCustomerDialog, { type CustomerSubmitValues } from "@/components/dialogs/create/createCustomerDialog";
import { formatCustomerName, toCustomerPayload } from "@/lib/customers";
import { Button } from "@/components/ui/button";
import {
    createContract,
    createCustomerDevice,
    deleteCustomer,
    getCustomer,
    getCustomerContractsPrintUrl,
    getCustomerInterventionsPrintUrl,
    updateCustomer,
} from "@/lib/api";
import { formatDateTime, openPrintWindow } from "@/lib/utils";
import { PhoneLink } from "@/components/table-cells";
import { formatPersonName } from "@/lib/people";
import { useCallback, useState } from "react";
import type { RowAction } from "@/components/row-actions";
import { useIsMobile } from "@/hooks/use-mobile";
import { useDetailDelete } from "@/hooks/useDetailDelete";
import { PHONE_BREAKPOINT } from "@/lib/phoneHeader";
import CustomerPhoneHeader from "./components/customer-phone-header";
import {
    FileSignature,
    FlaskConical,
    HardHat,
    Monitor,
    Pencil,
    Plus,
    Printer,
    RefreshCw,
    Trash2,
    type LucideIcon,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { customerDeleteDescription } from "./customerDeleteDescription";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { customerInterventionColumns } from "./components/customer-detail-columns";
import InterventionsTabs, { type InterventionsTab } from "@/components/interventions-tabs";
import { useInterventionsOf } from "@/hooks/useInterventionsOf";
import { useContractRowActions } from "@/hooks/useContractRowActions";
import { useInterventionRowActions } from "@/hooks/useInterventionRowActions";
import CreateContractDialog, { type ContractSubmitValues } from "@/components/dialogs/create/createContractDialog";
import { CustomerContractsFilter, CustomerContractsTable } from "./components/customer-contracts-section";
import { useCustomerContracts } from "@/hooks/useCustomerContracts";
import { toContractCreatePayload } from "@/lib/contractForm";
import CreateCustomerDeviceDialog, {
    type CustomerDeviceSubmitValues,
} from "@/components/dialogs/create/createCustomerDeviceDialog";
import { CustomerDevicesTable, CustomerDevicesTypeFilter } from "./components/customer-devices-section";
import { CustomerFilesSection } from "./components/customer-files-section";
import { useCustomerFiles } from "./hooks/useCustomerFiles";
import { useCustomerDevicesList } from "./hooks/useCustomerDevicesList";
import { useCustomerDeviceRowActions } from "@/hooks/useCustomerDeviceRowActions";

/**
 * La scheda del cliente: i suoi dati e i suoi interventi (quelli in laboratorio, i vecchi report, compresi),
 * più contratti e dispositivi.
 *
 * Ha la stessa forma della scheda del collaboratore — intestazione, tab, `EntityTable` con filtro a
 * destra e impaginazione in fondo — più il riquadro con i dati di contatto. L'indirizzo segue il tab:
 * `/clients/:id` apre gli interventi (anche `/clients/:id/interventions`), poi `/contracts` e
 * `/devices`, così i collegamenti già salvati portano dove portavano e ricaricare la pagina non fa
 * perdere il tab. Filtri e pagina di ogni lista stanno nei parametri, che il cambio di tab conserva.
 *
 * Filtro e impaginazione sono del server: l'elenco completo senza paginazione si ferma a 5000 righe.
 */
const CustomerPage = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const { id } = useParams();
    // Serve anche a chi non aspetta il cliente (i filtri delle due liste, sotto): loro non
    // sanno cosa farsene di un id non valido, ma in quel caso la pagina mostra comunque
    // "non trovato" prima di arrivare a renderizzarle.
    const customerId = Number(id);
    const activeTab: InterventionsTab = location.pathname.endsWith("/contracts")
        ? "contracts"
        : location.pathname.endsWith("/devices")
          ? "devices"
          : location.pathname.endsWith("/files")
            ? "files"
            : "interventions";

    const {
        data: customer,
        isLoading: isCustomerLoading,
        isReloading: isCustomerReloading,
        isNotFound,
        reload: reloadCustomer,
        setData: setCustomer,
    } = useEntityDetail(id, getCustomer, {
        backTo: "/clients",
        errorMessage: "Impossibile caricare il cliente",
    });
    const customerName = customer ? formatCustomerName(customer) : "Cliente";
    useDocumentTitle(
        activeTab === "interventions"
            ? `Interventi di ${customerName}`
            : activeTab === "contracts"
              ? `Contratti di ${customerName}`
              : activeTab === "devices"
                ? `Dispositivi di ${customerName}`
                : activeTab === "files"
                  ? `File di ${customerName}`
                  : customerName
    );

    const [isPrintDialogOpen, setIsPrintDialogOpen] = useState(false);
    // Solo su telefono: la card dei dati parte chiusa, con nome e telefono (vedi sotto).
    const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
    const [isCreateLabDialogOpen, setIsCreateLabDialogOpen] = useState(false);
    const [isCreateInterventionDialogOpen, setIsCreateInterventionDialogOpen] = useState(false);
    const [isCreateContractDialogOpen, setIsCreateContractDialogOpen] = useState(false);
    const [isCreateDeviceDialogOpen, setIsCreateDeviceDialogOpen] = useState(false);

    const handleBack = useGoBack("/clients");

    const handleTabChange = (value: InterventionsTab) => {
        const path = value === "interventions" ? `/clients/${customerId}` : `/clients/${customerId}/${value}`;
        navigate(`${path}${location.search}`, { replace: true });
    };

    // La stampa segue il tab: gli interventi chiedono prima l'intervallo di date, i contratti
    // aprono subito il PDF (tutti i contratti del cliente, senza intervallo).
    const printTitle = activeTab === "contracts" ? "Stampa i contratti del cliente" : "Stampa resoconto interventi";
    const noPrintHint =
        activeTab === "files"
            ? "I file non hanno un resoconto da stampare"
            : "I dispositivi non hanno un resoconto da stampare";

    const handlePrint = () => {
        if (activeTab === "contracts") {
            openPrintWindow(getCustomerContractsPrintUrl(customerId));
        } else {
            setIsPrintDialogOpen(true);
        }
    };

    const handleConfirmPrint = (range: { dateFrom?: string; dateTo?: string }) => {
        openPrintWindow(getCustomerInterventionsPrintUrl(customerId, range));
    };

    const handleOpenIntervention = (interventionId: number) => {
        navigate(entityPaths.intervention(interventionId));
    };

    const lists = useInterventionsOf({
        owner: { customerId },
        tableKeyPrefix: "customer",
        ownerLabel: "del cliente",
    });
    const { reload: reloadInterventions } = lists.interventions;

    const contracts = useCustomerContracts(customerId);
    const { reload: reloadContracts } = contracts;
    const devices = useCustomerDevicesList(customerId);
    const { reload: reloadDevices } = devices;
    const files = useCustomerFiles(customerId, activeTab === "files");
    const { reload: reloadFiles } = files;

    // I numeri delle tab e della conferma di eliminazione: noti solo a lista caricata e senza errore,
    // e per interventi, contratti e dispositivi solo senza filtro, perché `totalItems` è quello filtrato.
    const knownCount = (list: { isInitialLoading: boolean; error: unknown; totalItems: number }, filtered = false) =>
        list.isInitialLoading || list.error || filtered ? undefined : list.totalItems;
    const counts = {
        interventions: knownCount(lists.interventions, lists.interventions.filter !== "all"),
        contracts: knownCount(contracts, contracts.filter !== "all"),
        devices: knownCount(devices, devices.isFiltered),
        files: files.count,
    };

    // Prima i dati si potevano cambiare solo dall'elenco clienti: dalla scheda bisognava
    // tornare indietro, ritrovare il cliente e aprire lì il dialogo. Il nome nell'intestazione
    // e il riquadro si aggiornano con il cliente che il server restituisce.
    const handleEditCustomer = async (values: CustomerSubmitValues) => {
        setCustomer(await updateCustomer(customerId, toCustomerPayload(values)));
    };

    // L'intervento nuovo (anche in laboratorio) parte da questo cliente (vedi `initialCustomer`): prima bisognava aprire il dialogo altrove e ricercarlo. Il resto è come
    // nell'elenco: niente try/catch, l'errore lo mostra il dialogo; dopo si ricarica la lista
    // e l'avviso offre di aprire o stampare.
    const handleCreateIntervention = useCreateInterventionFlow(reloadInterventions);

    const handleCreateContract = async (values: ContractSubmitValues) => {
        await createContract(toContractCreatePayload(values));
        void reloadContracts();
    };

    // Il cliente è quello della scheda: il dialogo non lo chiede.
    const handleCreateDevice = async (values: CustomerDeviceSubmitValues) => {
        await createCustomerDevice({ ...values, customerId });
        void reloadDevices();
    };

    const handleRefresh = useCallback(async () => {
        await Promise.all([reloadCustomer(), reloadInterventions(), reloadContracts(), reloadDevices(), reloadFiles()]);
    }, [reloadCustomer, reloadInterventions, reloadContracts, reloadDevices, reloadFiles]);

    // Dopo una modifica o un'eliminazione si ricarica tutta la scheda: anche i contatori.
    const { getRowActions: getInterventionActions, dialogs: interventionActionDialogs } = useInterventionRowActions({
        onChanged: handleRefresh,
    });
    const { getRowActions: getContractActions, dialogs: contractActionDialogs } = useContractRowActions({
        onChanged: handleRefresh,
    });
    const {
        getRowActions: getDeviceActions,
        openEdit: openEditDevice,
        dialogs: deviceActionDialogs,
    } = useCustomerDeviceRowActions({ customerName, onChanged: handleRefresh });

    const isPhone = useIsMobile(PHONE_BREAKPOINT);
    const deleteOptions = {
        title: "Elimina cliente",
        description: customerDeleteDescription(customerName, counts),
        onDelete: () => deleteCustomer(customerId),
        successMessage: "Cliente eliminato con successo",
        errorMessage: "Impossibile eliminare il cliente",
        redirectTo: "/clients",
    };
    const deletion = useDetailDelete(deleteOptions);
    const phoneAction = (key: string, label: string, icon: LucideIcon, onSelect: () => void): RowAction => ({
        key,
        label,
        ariaLabel: label,
        icon,
        onSelect,
    });
    const phoneActions: RowAction[] = [
        phoneAction("edit", "Modifica", Pencil, () => setIsEditDialogOpen(true)),
        phoneAction("lab", "Nuovo intervento in laboratorio", FlaskConical, () => setIsCreateLabDialogOpen(true)),
        phoneAction("contract", "Nuovo contratto", FileSignature, () => setIsCreateContractDialogOpen(true)),
        phoneAction("device", "Nuovo dispositivo", Monitor, () => setIsCreateDeviceDialogOpen(true)),
        // Come il pulsante del desktop: dispositivi e file non hanno un resoconto.
        ...(activeTab === "devices" || activeTab === "files"
            ? []
            : [phoneAction("print", printTitle, Printer, handlePrint)]),
        phoneAction("refresh", "Aggiorna", RefreshCw, () => void handleRefresh()),
        { ...phoneAction("delete", "Elimina", Trash2, deletion.open), variant: "destructive" },
    ];

    // Il caricamento a tutta pagina solo senza dati: su "Aggiorna" la scheda resta, con la card
    // dei dati attenuata (`isBusy`), invece di sparire e ricomparire. Vedi `InterventionPage`.
    if (isNotFound || (isCustomerLoading && !customer)) {
        return (
            <EntityDetailGate
                isNotFound={isNotFound}
                isLoading={isCustomerLoading}
                notFound={{
                    title: "Cliente non trovato",
                    description: "Il cliente che cerchi non esiste, oppure è stato eliminato.",
                    backTo: "/clients",
                    backLabel: "Vai ai clienti",
                }}
                variant="customer"
            />
        );
    }

    return (
        <div className="flex h-full min-h-0 w-full flex-col gap-4 max-sm:h-auto">
            <PrintRangeDialog
                open={isPrintDialogOpen}
                onOpenChange={setIsPrintDialogOpen}
                title={printTitle}
                onConfirm={handleConfirmPrint}
            />

            <CreateInterventionDialog
                open={isCreateLabDialogOpen}
                onOpenChange={setIsCreateLabDialogOpen}
                onSubmit={handleCreateIntervention}
                initialType="lab"
                initialCustomer={customer}
            />

            <CreateInterventionDialog
                open={isCreateInterventionDialogOpen}
                onOpenChange={setIsCreateInterventionDialogOpen}
                onSubmit={handleCreateIntervention}
                initialCustomer={customer}
            />

            <CreateContractDialog
                open={isCreateContractDialogOpen}
                onOpenChange={setIsCreateContractDialogOpen}
                onSubmit={handleCreateContract}
                initialCustomer={customer}
            />

            <CreateCustomerDeviceDialog
                open={isCreateDeviceDialogOpen}
                onOpenChange={setIsCreateDeviceDialogOpen}
                onSubmit={handleCreateDevice}
                customerName={customerName}
            />

            {isEditDialogOpen && customer ? (
                <CreateCustomerDialog
                    open={isEditDialogOpen}
                    onOpenChange={setIsEditDialogOpen}
                    mode="edit"
                    initialValues={customer}
                    onSubmit={handleEditCustomer}
                />
            ) : null}

            {isPhone && customer ? (
                <>
                    <CustomerPhoneHeader
                        customer={customer}
                        onBack={handleBack}
                        onCreateIntervention={() => setIsCreateInterventionDialogOpen(true)}
                        actions={phoneActions}
                    />
                    {deletion.dialog}
                </>
            ) : (
                <>
                    <DetailHeader onBack={handleBack} title={customerName} hideTitleOnMobile>
                        <RefreshButton
                            onRefresh={handleRefresh}
                            isRefreshing={lists.isLoading || isCustomerReloading}
                            label="Aggiorna i dati del cliente"
                        />

                        {/* Un menu solo per le tre creazioni: sono azioni sorelle, e tre pulsanti in
                    più non starebbero nell'intestazione su un telefono. */}
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    variant="outline"
                                    size="lg"
                                    aria-label="Nuovo intervento, intervento in laboratorio, contratto o dispositivo"
                                >
                                    <Plus className="size-5" />
                                    {/* A 14px come le altre azioni dell'intestazione: vedi `DetailHeaderAction`. */}
                                    <span className="hidden lg:inline">Nuovo</span>
                                </Button>
                            </DropdownMenuTrigger>
                            {/* Largo quanto le voci, non quanto il pulsante: da solo prende la larghezza
                        del trigger, che su mobile è un'icona. */}
                            <DropdownMenuContent align="end" className="w-auto">
                                <DropdownMenuItem onSelect={() => setIsCreateLabDialogOpen(true)}>
                                    <FlaskConical />
                                    Nuovo intervento in laboratorio
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setIsCreateInterventionDialogOpen(true)}>
                                    <HardHat />
                                    Nuovo intervento (sede, remoto, consegna)
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setIsCreateContractDialogOpen(true)}>
                                    <FileSignature />
                                    Nuovo contratto
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setIsCreateDeviceDialogOpen(true)}>
                                    <Monitor />
                                    Nuovo dispositivo
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>

                        <DetailHeaderAction
                            variant="outline"
                            icon={Pencil}
                            text="Modifica"
                            onClick={() => setIsEditDialogOpen(true)}
                            aria-label="Modifica cliente"
                        />

                        {/* La stampa segue il tab (vedi `handlePrint`); i dispositivi non hanno un resoconto. Il
                    pulsante resta al suo posto, spento: se sparisse, Modifica ed Elimina (solo icone su
                    telefono) scivolerebbero di una posizione cambiando tab, e un tocco finirebbe su Elimina.
                    Il `span` serve al suggerimento: un pulsante disabilitato non riceve il passaggio del mouse. */}
                        {activeTab === "devices" || activeTab === "files" ? (
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <span className="inline-flex" tabIndex={0}>
                                        <Button
                                            variant="default"
                                            size="lg"
                                            disabled
                                            aria-label={`Stampa: ${noPrintHint.toLowerCase()}`}
                                            className="pointer-events-none"
                                        >
                                            <Printer className="size-5" />
                                            <span className="hidden lg:inline">Stampa</span>
                                        </Button>
                                    </span>
                                </TooltipTrigger>
                                <TooltipContent>{noPrintHint}</TooltipContent>
                            </Tooltip>
                        ) : (
                            <DetailHeaderAction
                                icon={Printer}
                                text="Stampa"
                                onClick={handlePrint}
                                aria-label={printTitle}
                            />
                        )}

                        <DetailDeleteButton label="Elimina cliente" {...deleteOptions} />
                    </DetailHeader>

                    {customer ? (
                        // Le stesse card dei numeri in cima alla scheda intervento: qui sono i dati del cliente.
                        // Sotto `sm` diventano una card sola con il nome come titolo (vedi `DetailStats`).
                        <DetailStats
                            mobileTitle={customerName}
                            // Un'azienda ha due card in più (tipo e referente): in tre colonne stanno su due righe.
                            gridClassName={customer.kind === "company" ? "xl:grid-cols-3" : "xl:grid-cols-5"}
                            items={[
                                { label: "Tipo", value: customer.kind === "company" ? "Azienda" : "Privato" },
                                // Il referente è la persona dei campi nome/cognome (il suo telefono è la card dopo). Il
                                // dialogo non ha un campo per il ruolo, quindi qui c'è solo il nome.
                                ...(customer.kind === "company"
                                    ? [{ label: "Referente", value: formatPersonName(customer).trim() || "-" }]
                                    : []),
                                {
                                    // I due numeri uno sotto l'altro: recuperano la larghezza di una card,
                                    // che va all'email (l'indirizzo lungo non va più a capo).
                                    // Per un'azienda il telefono è quello del referente, come nel dialogo di modifica.
                                    // Numeri ed email sono collegamenti (tel: e mailto:): dal telefono si chiama con un tocco.
                                    label: customer.kind === "company" ? "Telefono referente" : "Telefono",
                                    value: (
                                        <>
                                            <span className="block">
                                                <PhoneLink value={customer.phoneNumber} />
                                            </span>
                                            {customer.phoneNumberSecondary ? (
                                                <span className="block">
                                                    <PhoneLink value={customer.phoneNumberSecondary} />
                                                </span>
                                            ) : null}
                                        </>
                                    ),
                                },
                                {
                                    label: "Email",
                                    // `break-all`: un indirizzo lungo non ha punti dove andare a capo e usciva dalla card.
                                    // Stessa sottolineatura di `PhoneLink`, perché si riconosca come collegamento.
                                    value: customer.email ? (
                                        <a
                                            href={`mailto:${customer.email}`}
                                            className="break-all underline underline-offset-4"
                                        >
                                            {customer.email}
                                        </a>
                                    ) : (
                                        "-"
                                    ),
                                },
                                { label: "Località", value: customer.city ?? "-" },
                                { label: "Cliente dal", value: formatDateTime(customer.createdAt) },
                            ]}
                        />
                    ) : null}
                </>
            )}

            {interventionActionDialogs}
            {contractActionDialogs}
            {deviceActionDialogs}

            <InterventionsTabs
                activeTab={activeTab}
                onTabChange={handleTabChange}
                lists={lists}
                interventionColumns={customerInterventionColumns}
                tableKeyPrefix="customer"
                ownerNoun="cliente"
                counts={counts}
                onOpenIntervention={handleOpenIntervention}
                getInterventionActions={getInterventionActions}
                contractsTab={{
                    filter: <CustomerContractsFilter contracts={contracts} />,
                    content: (
                        <CustomerContractsTable
                            contracts={contracts}
                            getRowActions={getContractActions}
                            onCreate={() => setIsCreateContractDialogOpen(true)}
                        />
                    ),
                }}
                devicesTab={{
                    filter: <CustomerDevicesTypeFilter devices={devices} />,
                    content: (
                        <CustomerDevicesTable
                            devices={devices}
                            onCreate={() => setIsCreateDeviceDialogOpen(true)}
                            getRowActions={getDeviceActions}
                            onEdit={openEditDevice}
                        />
                    ),
                }}
                filesTab={{
                    content: <CustomerFilesSection customerId={customerId} customerName={customerName} files={files} />,
                }}
            />
        </div>
    );
};

export default CustomerPage;
