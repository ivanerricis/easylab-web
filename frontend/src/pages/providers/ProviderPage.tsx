import { contractPhoneCard } from "@/lib/phoneCards";
import { contractStatusColor } from "@/lib/contracts";
import PhoneDetailTop from "@/components/phone/phone-detail-top";
import { useIsMobile } from "@/hooks/use-mobile";
import DetailDeleteButton from "@/components/detail-delete-button";
import { DetailHeader, DetailHeaderAction } from "@/components/detail-header";
import DetailStats from "@/components/detail-stats";
import CreateProviderDialog, { type ProviderSubmitValues } from "@/components/dialogs/create/createProviderDialog";
import EntityDetailGate from "@/components/entity-detail-gate";
import EntityTable from "@/components/entity-table";
import RefreshButton from "@/components/refresh-button";
import TablePagination from "@/components/table-pagination";
import { contractLegend } from "@/lib/statusLegends";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useContractRowActions } from "@/hooks/useContractRowActions";
import { useEntityDetail } from "@/hooks/useEntityDetail";
import { useGoBack } from "@/hooks/useGoBack";
import { usePaginatedRows } from "@/hooks/usePaginatedRows";
import { PHONE_LIST_BREAKPOINT, useListAccumulation } from "@/hooks/useListAccumulation";
import { PhoneLink } from "@/components/table-cells";
import { formatPhoneHref } from "@/lib/phoneLink";
import { useTablePagination } from "@/hooks/useTablePagination";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";
import { deleteProvider, getProvider, getProviderContractsPrintUrl, listContracts, updateProvider } from "@/lib/api";
import { resolveEmptyListMessage } from "@/lib/emptyListMessage";
import { entityPaths } from "@/lib/entityPaths";
import { formatProviderContact, toProviderPayload } from "@/lib/providers";
import { openPrintWindow } from "@/lib/utils";
import type { ContractDto } from "@/types/dtos";
import { Mail, Pencil, Phone, Printer } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { contractColumnsWithout } from "../contracts/components/contract-columns";
import EmailLink from "./components/email-link";

/**
 * La scheda del fornitore: i suoi dati e i contratti stipulati con lui.
 *
 * Stessa forma della scheda del tecnico esterno: riquadro con i dati, poi la tabella dei contratti
 * con la sua impaginazione (del server, come lì) in fondo.
 */
const ProviderPage = () => {
    const navigate = useNavigate();
    const { id } = useParams();
    // Serve anche alla lista dei contratti sotto, indipendentemente dal caricamento del fornitore.
    const providerId = Number(id);
    const {
        data: provider,
        isLoading: isProviderLoading,
        isReloading: isProviderReloading,
        isNotFound,
        reload: reloadProvider,
        setData: setProvider,
    } = useEntityDetail(id, getProvider, {
        backTo: "/providers",
        errorMessage: "Impossibile caricare il fornitore",
    });
    const providerName = provider?.providerName ?? "Fornitore";
    useDocumentTitle(providerName);
    const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
    const handleBack = useGoBack("/providers");
    const isPhone = useIsMobile(PHONE_LIST_BREAKPOINT);
    const columns = useMemo(() => contractColumnsWithout("providerName"), []);

    const [pageSize, setPageSize] = useTableRowsPerPage("provider-contracts");
    const { currentPage, setCurrentPage } = useTablePagination({ resetDependencies: [pageSize] });

    // Con «Tutte» le righe si accumulano scorrendo, a blocchi: vedi `useListAccumulation`.
    const { fetchPage, fetchPageSize, accumulate } = useListAccumulation(currentPage, pageSize, setCurrentPage);

    const {
        rows: contracts,
        totalItems,
        totalPages,
        isInitialLoading: areContractsInitialLoading,
        isRefetching: areContractsRefetching,
        isLoading: areContractsLoading,
        error: contractsLoadError,
        reload: reloadContracts,
        loadMore,
    } = usePaginatedRows<ContractDto>({
        fetchRows: (signal, override) =>
            listContracts({
                page: fetchPage,
                pageSize: fetchPageSize,
                providerId,
                sortBy: "startDate",
                sortOrder: "desc",
                ...override,
                signal,
            }),
        queryKey: [providerId, fetchPage, fetchPageSize],
        errorMessage: "Impossibile caricare i contratti del fornitore",
        initialLoading: false,
        page: fetchPage,
        onPageOutOfRange: setCurrentPage,
        accumulate,
    });

    // Il nome e il riquadro si aggiornano con il fornitore che il server restituisce, senza un
    // secondo giro di rete (come nella scheda del tecnico).
    const handleEditProvider = async (values: ProviderSubmitValues) => {
        setProvider(await updateProvider(providerId, toProviderPayload(values)));
    };

    const handleRefresh = useCallback(async () => {
        await Promise.all([reloadProvider(), reloadContracts()]);
    }, [reloadProvider, reloadContracts]);

    // Dopo una modifica o un'eliminazione si ricarica tutta la scheda: anche i dati del fornitore.
    const { getRowActions: getContractActions, dialogs: contractActionDialogs } = useContractRowActions({
        onChanged: handleRefresh,
    });

    if (isNotFound || (isProviderLoading && !provider)) {
        return (
            <EntityDetailGate
                isNotFound={isNotFound}
                isLoading={isProviderLoading}
                variant="provider"
                notFound={{
                    title: "Fornitore non trovato",
                    description: "Il fornitore che cerchi non esiste, oppure è stato eliminato.",
                    backTo: "/providers",
                    backLabel: "Vai ai fornitori",
                }}
            />
        );
    }

    const deleteOptions = {
        title: "Elimina fornitore",
        description: `Sei sicuro di voler eliminare il fornitore ${providerName}?`,
        onDelete: () => deleteProvider(providerId),
        successMessage: "Fornitore eliminato con successo",
        errorMessage: "Impossibile eliminare il fornitore",
        redirectTo: "/providers",
    };

    return (
        <div className="flex h-full min-h-0 w-full flex-col gap-4 max-sm:h-auto">
            {isPhone && provider ? (
                <PhoneDetailTop
                    label={`Fornitore #${provider.id}`}
                    onBack={handleBack}
                    name={providerName}
                    badge={
                        provider.logoDataUrl ? (
                            <img
                                src={provider.logoDataUrl}
                                alt={`Logo di ${provider.providerName}`}
                                className="h-9 max-w-28 shrink-0 object-contain object-right"
                            />
                        ) : null
                    }
                    lines={[
                        provider.firstName ? `Referente: ${formatProviderContact(provider)}` : null,
                        provider.phoneNumber ? <PhoneLink value={provider.phoneNumber} /> : null,
                        provider.email ? <span className="break-all">{provider.email}</span> : null,
                    ]}
                    quickActions={[
                        ...(provider.phoneNumber
                            ? [{ label: "Chiama", icon: Phone, href: formatPhoneHref(provider.phoneNumber) }]
                            : []),
                        ...(provider.email ? [{ label: "Email", icon: Mail, href: `mailto:${provider.email}` }] : []),
                        {
                            label: "Stampa",
                            icon: Printer,
                            onClick: () => openPrintWindow(getProviderContractsPrintUrl(providerId)),
                        },
                    ]}
                    onRefresh={handleRefresh}
                    onEdit={() => setIsEditDialogOpen(true)}
                    deleteOptions={deleteOptions}
                />
            ) : (
                <DetailHeader onBack={handleBack} title={providerName} hideTitleOnMobile={provider != null}>
                    <RefreshButton
                        onRefresh={handleRefresh}
                        isRefreshing={areContractsLoading || isProviderReloading}
                        label="Aggiorna i dati del fornitore"
                    />

                    <DetailHeaderAction
                        variant="outline"
                        icon={Pencil}
                        text="Modifica"
                        onClick={() => setIsEditDialogOpen(true)}
                        aria-label="Modifica fornitore"
                    />

                    {/* Tutti i contratti del fornitore in un PDF, come la stampa dei contratti del cliente. */}
                    <DetailHeaderAction
                        icon={Printer}
                        text="Stampa"
                        onClick={() => openPrintWindow(getProviderContractsPrintUrl(providerId))}
                        aria-label="Stampa i contratti del fornitore"
                    />

                    <DetailDeleteButton label="Elimina fornitore" {...deleteOptions} />
                </DetailHeader>
            )}

            {isEditDialogOpen && provider ? (
                <CreateProviderDialog
                    open={isEditDialogOpen}
                    onOpenChange={setIsEditDialogOpen}
                    mode="edit"
                    initialValues={provider}
                    onSubmit={handleEditProvider}
                />
            ) : null}

            {contractActionDialogs}

            {provider && !isPhone ? (
                // Le stesse card dei dati del cliente e del tecnico. Sotto `sm` diventano una card sola
                // con il nome come titolo (vedi `DetailStats`).
                <DetailStats
                    mobileTitle={providerName}
                    gridClassName="xl:grid-cols-4"
                    items={[
                        { label: "Referente", value: formatProviderContact(provider) },
                        // `break-all`: un indirizzo lungo non ha punti dove andare a capo e usciva dalla card.
                        { label: "Email", value: <EmailLink value={provider.email} /> },
                        { label: "Telefono", value: provider.phoneNumber },
                        // Il logo che va in testa ai PDF dei suoi contratti: qui si vede quale, senza
                        // stampare. I fornitori nati prima che fosse obbligatorio possono non averlo.
                        {
                            label: "Logo",
                            value: provider.logoDataUrl ? (
                                <img
                                    src={provider.logoDataUrl}
                                    alt={`Logo di ${provider.providerName}`}
                                    className="h-10 max-w-40 object-contain object-left"
                                />
                            ) : (
                                "Nessun logo"
                            ),
                        },
                    ]}
                />
            ) : null}

            <div className="flex min-h-0 flex-1 flex-col gap-3">
                <h2 className="text-lg font-semibold">Contratti</h2>

                <div className="scroll-hint-y min-h-0 flex-1 phone-flow overflow-auto">
                    <EntityTable
                        tableKey="provider-contracts"
                        columns={columns}
                        rows={contracts}
                        getRowActions={getContractActions}
                        getRowKey={(row) => row.id}
                        getRowStatusColor={(row) => contractStatusColor(row.effectiveStatus)}
                        emptyMessage={resolveEmptyListMessage({
                            emptyMessage: "Nessun contratto con questo fornitore.",
                        })}
                        loadError={contractsLoadError}
                        onRetry={() => void reloadContracts()}
                        onRowOpen={(row) => void navigate(entityPaths.contract(row.id))}
                        isInitialLoading={areContractsInitialLoading}
                        isRefetching={areContractsRefetching}
                        skeletonRowCount={pageSize}
                        phoneCard={contractPhoneCard}
                    />
                </div>

                <TablePagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={totalItems}
                    pageSize={pageSize}
                    onPageChange={setCurrentPage}
                    onPageSizeChange={setPageSize}
                    loadMore={loadMore}
                    legend={contractLegend}
                />
            </div>
        </div>
    );
};

export default ProviderPage;
