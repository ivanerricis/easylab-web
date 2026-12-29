import { interventionPhoneCard } from "@/lib/phoneCards";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { PhoneLink } from "@/components/table-cells";
import DetailStats from "@/components/detail-stats";
import { DetailHeader, DetailHeaderAction } from "@/components/detail-header";
import EntityTable from "@/components/entity-table";
import EntityDetailGate from "@/components/entity-detail-gate";
import RefreshButton from "@/components/refresh-button";
import PhoneDetailTop from "@/components/phone/phone-detail-top";
import { useIsMobile } from "@/hooks/use-mobile";
import DetailDeleteButton from "@/components/detail-delete-button";
import CreateTechnicianDialog, {
    type TechnicianSubmitValues,
} from "@/components/dialogs/create/createTechnicianDialog";
import { formatPersonName, toTechnicianPayload } from "@/lib/people";
import TablePagination from "@/components/table-pagination";
import { interventionLegend } from "@/lib/statusLegends";
import { deleteTechnician, getTechnician, listInterventions, updateTechnician } from "@/lib/api";
import { useCallback, useMemo, useState } from "react";
import { ListFilter, Pencil, Phone } from "lucide-react";
import type { InterventionDto } from "@/types/dtos";
import type { InterventionStatusFilter } from "../interventions/components/types";
import { getInterventionRowColor } from "@/lib/interventions";
import { allInterventionStates, interventionStateLabels } from "@/lib/interventionStates";
import { useInterventionRowActions, interventionActionsColumn } from "@/hooks/useInterventionRowActions";
import { useNavigate, useParams } from "react-router-dom";
import { useGoBack } from "@/hooks/useGoBack";
import { resolveEmptyListMessage } from "@/lib/emptyListMessage";
import { useEntityDetail } from "@/hooks/useEntityDetail";
import { entityPaths } from "@/lib/entityPaths";
import { usePaginatedRows } from "@/hooks/usePaginatedRows";
import { PHONE_LIST_BREAKPOINT, useListAccumulation } from "@/hooks/useListAccumulation";
import { formatPhoneHref } from "@/lib/phoneLink";
import { readEnumParam, useListUrlState } from "@/hooks/useListUrlState";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";
import { technicianInterventionColumns } from "./components/technician-detail-columns";
import FilterSelect from "@/components/filters/filter-select";

/**
 * La scheda del tecnico esterno: i suoi dati e gli interventi in laboratorio che gli sono stati affidati
 * (i vecchi report).
 *
 * Stessa forma della scheda del collaboratore e di quella del cliente: riquadro con i dati, poi una
 * `EntityTable` con filtro a destra e impaginazione in fondo. La colonna del prezzo del tecnico dice
 * quanto va pagato per ciascun intervento.
 *
 * Filtro e impaginazione sono del server (`technicianId` sulla lista degli interventi): l'elenco
 * completo senza paginazione si ferma a 5000 righe. Stanno nell'indirizzo (`status`, `page`).
 */
const interventionStateOptions = allInterventionStates.map((state) => ({
    value: state,
    label: interventionStateLabels[state],
}));
const statusFilters: InterventionStatusFilter[] = ["all", ...allInterventionStates];

const TechnicianPage = () => {
    const navigate = useNavigate();
    const { id } = useParams();
    // Serve anche alla lista degli interventi sotto (`technicianId`), indipendentemente dal
    // caricamento del tecnico: vedi lo stesso commento in `CustomerPage`.
    const technicianId = Number(id);
    const {
        data: technician,
        isLoading: isTechnicianLoading,
        isReloading: isTechnicianReloading,
        isNotFound,
        reload: reloadTechnician,
        setData: setTechnician,
    } = useEntityDetail(id, getTechnician, {
        backTo: "/technicians",
        errorMessage: "Impossibile caricare il tecnico",
    });
    const technicianName = technician ? formatPersonName(technician) : "Tecnico";
    useDocumentTitle(technicianName);
    const { searchParams, updateParams, currentPage, setCurrentPage, resetPage } = useListUrlState();
    // Si parte dagli aperti: «open» non si scrive nell'indirizzo, «all» sì.
    const statusFilter = readEnumParam(searchParams, "status", statusFilters, "open");
    const setStatusFilter = (value: InterventionStatusFilter) =>
        updateParams({ status: value === "open" ? null : value });
    const [isEditTechnicianDialogOpen, setIsEditTechnicianDialogOpen] = useState(false);

    const handleBack = useGoBack("/technicians");
    const isPhone = useIsMobile(PHONE_LIST_BREAKPOINT);

    const handleOpenIntervention = (interventionId: number) => {
        navigate(entityPaths.intervention(interventionId));
    };

    const [pageSize, setStoredPageSize] = useTableRowsPerPage("technician-interventions");
    const setPageSize = (value: typeof pageSize) => {
        setStoredPageSize(value);
        resetPage();
    };

    // Con «Tutte» le righe si accumulano scorrendo, a blocchi: vedi `useListAccumulation`.
    const { fetchPage, fetchPageSize, accumulate } = useListAccumulation(currentPage, pageSize, setCurrentPage);

    const {
        rows: interventions,
        totalItems,
        totalPages,
        isInitialLoading: areInterventionsInitialLoading,
        isRefetching: areInterventionsRefetching,
        isLoading: areInterventionsLoading,
        error: interventionsLoadError,
        reload: reloadInterventions,
        loadMore,
    } = usePaginatedRows<InterventionDto>({
        fetchRows: (signal, override) =>
            listInterventions({
                page: fetchPage,
                pageSize: fetchPageSize,
                status: statusFilter,
                technicianId,
                ...override,
                signal,
            }),
        queryKey: [technicianId, fetchPage, fetchPageSize, statusFilter],
        errorMessage: "Impossibile caricare gli interventi del tecnico",
        initialLoading: false,
        // D11: l'unica riga dell'ultima pagina eliminata (o un cambio di filtro) non deve
        // lasciare la tabella vuota su una pagina che non esiste più.
        page: fetchPage,
        onPageOutOfRange: setCurrentPage,
        accumulate,
    });

    // Modifica, stampa, email ed eliminazione sono quelle della lista principale.
    const { getRowActions, dialogs: interventionDialogs } = useInterventionRowActions({
        onChanged: () => reloadInterventions(),
    });
    const tableColumns = useMemo(() => [...technicianInterventionColumns, interventionActionsColumn], []);

    // Come nella scheda del cliente: il nome e il riquadro si aggiornano con il tecnico che
    // il server restituisce, senza un secondo giro di rete.
    const handleEditTechnician = async (values: TechnicianSubmitValues) => {
        setTechnician(await updateTechnician(technicianId, toTechnicianPayload(values)));
    };

    const handleRefresh = useCallback(async () => {
        await Promise.all([reloadTechnician(), reloadInterventions()]);
    }, [reloadTechnician, reloadInterventions]);

    // Il caricamento a tutta pagina solo senza dati: su "Aggiorna" la scheda resta, con la card
    // dei dati attenuata (`isBusy`), invece di sparire e ricomparire. Vedi `InterventionPage`.
    if (isNotFound || (isTechnicianLoading && !technician)) {
        return (
            <EntityDetailGate
                isNotFound={isNotFound}
                isLoading={isTechnicianLoading}
                notFound={{
                    title: "Tecnico non trovato",
                    description: "Il tecnico che cerchi non esiste, oppure è stato eliminato.",
                    backTo: "/technicians",
                    backLabel: "Vai ai tecnici esterni",
                }}
                variant="person"
            />
        );
    }

    const deleteOptions = {
        title: "Elimina tecnico",
        description: `Sei sicuro di voler eliminare il tecnico ${technicianName}?`,
        onDelete: () => deleteTechnician(technicianId),
        successMessage: "Tecnico eliminato con successo",
        errorMessage: "Impossibile eliminare il tecnico",
        redirectTo: "/technicians",
    };

    return (
        <div className="flex h-full min-h-0 w-full flex-col gap-4 max-sm:h-auto">
            {/* Solo quando c'è la card dei dati a ospitare il nome: altrimenti su telefono la
                pagina resterebbe senza titolo. */}
            {isPhone && technician ? (
                <PhoneDetailTop
                    label={`Tecnico #${technician.id}`}
                    onBack={handleBack}
                    name={technicianName}
                    lines={[
                        technician.phoneNumber ? <PhoneLink value={technician.phoneNumber} /> : null,
                        technician.vatNumber ? `Partita IVA ${technician.vatNumber}` : null,
                    ]}
                    quickActions={
                        technician.phoneNumber
                            ? [{ label: "Chiama", icon: Phone, href: formatPhoneHref(technician.phoneNumber) }]
                            : []
                    }
                    onRefresh={handleRefresh}
                    onEdit={() => setIsEditTechnicianDialogOpen(true)}
                    deleteOptions={deleteOptions}
                />
            ) : (
                <DetailHeader onBack={handleBack} title={technicianName} hideTitleOnMobile={technician != null}>
                    <RefreshButton
                        onRefresh={handleRefresh}
                        isRefreshing={areInterventionsLoading || isTechnicianReloading}
                        label="Aggiorna i dati del tecnico"
                    />

                    <DetailHeaderAction
                        variant="outline"
                        icon={Pencil}
                        text="Modifica"
                        onClick={() => setIsEditTechnicianDialogOpen(true)}
                        aria-label="Modifica tecnico"
                    />

                    <DetailDeleteButton label="Elimina tecnico" {...deleteOptions} />
                </DetailHeader>
            )}

            {isEditTechnicianDialogOpen && technician ? (
                <CreateTechnicianDialog
                    open={isEditTechnicianDialogOpen}
                    onOpenChange={setIsEditTechnicianDialogOpen}
                    mode="edit"
                    initialValues={technician}
                    onSubmit={handleEditTechnician}
                />
            ) : null}

            {technician && !isPhone ? (
                // Le card dei dati, come nella scheda intervento e nella scheda cliente.
                <DetailStats
                    mobileTitle={technicianName}
                    gridClassName="xl:grid-cols-4"
                    items={[
                        { label: "Telefono", value: <PhoneLink value={technician.phoneNumber} /> },
                        { label: "Partita IVA", value: technician.vatNumber ?? "-" },
                    ]}
                />
            ) : null}

            <div className="flex min-h-0 flex-1 flex-col gap-3">
                {/* Titolo e filtro sulla stessa riga anche su mobile, come tab e filtro nelle
                    schede di cliente e collaboratore. */}
                <div className="flex items-center justify-between gap-2">
                    <h2 className="shrink-0 text-lg font-semibold">Interventi affidati</h2>
                    <FilterSelect
                        variant="inline"
                        value={statusFilter}
                        onValueChange={setStatusFilter}
                        options={interventionStateOptions}
                        allOption={{ value: "all", label: "Tutti gli interventi" }}
                        label="Filtra gli interventi per stato"
                        icon={ListFilter}
                    />
                </div>

                <div className="scroll-hint-y min-h-0 flex-1 phone-flow overflow-auto">
                    <EntityTable
                        tableKey="technician-interventions"
                        columns={tableColumns}
                        rows={interventions}
                        getRowKey={(row) => row.id}
                        // Il filtro parte da "aperti": senza nominarlo, un tecnico con soli interventi
                        // chiusi sembrava non averne mai avuti.
                        emptyMessage={resolveEmptyListMessage({
                            emptyMessage: "Nessun intervento associato a questo tecnico.",
                            hasActiveFilters: statusFilter !== "all",
                            filteredMessage: "Nessun intervento di questo tecnico corrisponde al filtro.",
                        })}
                        loadError={interventionsLoadError}
                        onRetry={() => void reloadInterventions()}
                        getRowActions={getRowActions}
                        getRowStatusColor={(row) => getInterventionRowColor(row)}
                        onRowOpen={(row) => handleOpenIntervention(row.id)}
                        isInitialLoading={areInterventionsInitialLoading}
                        isRefetching={areInterventionsRefetching}
                        skeletonRowCount={pageSize}
                        phoneCard={interventionPhoneCard}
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
                    legend={interventionLegend}
                />
            </div>

            {interventionDialogs}
        </div>
    );
};

export default TechnicianPage;
