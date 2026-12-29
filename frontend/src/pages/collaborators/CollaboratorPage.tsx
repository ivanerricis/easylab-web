import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { PhoneLink } from "@/components/table-cells";
import DetailStats from "@/components/detail-stats";
import { DetailHeader, DetailHeaderAction } from "@/components/detail-header";
import EntityDetailGate from "@/components/entity-detail-gate";
import { useGoBack } from "@/hooks/useGoBack";
import { useEntityDetail } from "@/hooks/useEntityDetail";
import { entityPaths } from "@/lib/entityPaths";
import RefreshButton from "@/components/refresh-button";
import PhoneDetailTop from "@/components/phone/phone-detail-top";
import { useIsMobile } from "@/hooks/use-mobile";
import { PHONE_LIST_BREAKPOINT } from "@/hooks/useListAccumulation";
import DetailDeleteButton from "@/components/detail-delete-button";
import CreateCollaboratorDialog, {
    type CollaboratorSubmitValues,
} from "@/components/dialogs/create/createCollaboratorDialog";
import PrintRangeDialog from "@/components/dialogs/printRangeDialog";
import { formatPersonName, toCollaboratorPayload } from "@/lib/people";
import { formatPhoneHref } from "@/lib/phoneLink";
import { formatDate, formatDateTime, openPrintWindow } from "@/lib/utils";
import {
    getCollaborator,
    deleteCollaborator,
    getCollaboratorInterventionsPrintUrl,
    updateCollaborator,
} from "@/lib/api";
import { useCallback, useState } from "react";
import { Pencil, Phone, Printer } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { collaboratorInterventionColumns } from "./components/collaborator-detail-columns";
import InterventionsTabs, { type InterventionsTab } from "@/components/interventions-tabs";
import { useInterventionsOf } from "@/hooks/useInterventionsOf";

/**
 * La scheda del collaboratore: gli interventi che gli sono assegnati (quelli in laboratorio, i vecchi
 * report, compresi).
 *
 * La lista è una `EntityTable` come tutti gli altri elenchi dell'applicazione: stesse colonne
 * ridimensionabili e ricordate, stesse schede sotto `sm`, stesso conteggio in fondo. Filtro e
 * impaginazione sono del server: l'elenco completo senza paginazione si fermava a
 * `unpaginatedMaxRows` (5000) righe, senza alcun segnale che il resto fosse stato tagliato via.
 *
 * In alto, come nella scheda del cliente, i dati del collaboratore e i pulsanti per modificarli
 * e per stampare il resoconto del tab aperto: prima la scheda mostrava solo il nome, e per
 * leggere il telefono o correggerlo bisognava tornare all'elenco.
 */
const CollaboratorPage = () => {
    const navigate = useNavigate();
    const { id } = useParams();
    // Serve anche ai filtri delle due liste sotto, indipendentemente dal caricamento del
    // collaboratore: vedi lo stesso commento in `CustomerPage`.
    const collaboratorId = Number(id);
    const {
        data: collaborator,
        isLoading: isCollaboratorLoading,
        isReloading: isCollaboratorReloading,
        isNotFound,
        reload: reloadCollaborator,
        setData: setCollaborator,
    } = useEntityDetail(id, getCollaborator, {
        backTo: "/collaborators",
        errorMessage: "Impossibile caricare il collaboratore",
    });
    const collaboratorName = collaborator ? formatPersonName(collaborator) : "Collaboratore";
    const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
    const [isPrintDialogOpen, setIsPrintDialogOpen] = useState(false);
    useDocumentTitle(collaboratorName);
    const [activeTab, setActiveTab] = useState<InterventionsTab>("interventions");

    const handleBack = useGoBack("/collaborators");
    const isPhone = useIsMobile(PHONE_LIST_BREAKPOINT);

    const handleOpenIntervention = (interventionId: number) => {
        navigate(entityPaths.intervention(interventionId));
    };

    const lists = useInterventionsOf({
        owner: { collaboratorId },
        tableKeyPrefix: "collaborator",
        ownerLabel: "del collaboratore",
    });
    const { reload: reloadInterventions } = lists.interventions;

    const handleRefresh = useCallback(async () => {
        await Promise.all([reloadCollaborator(), reloadInterventions()]);
    }, [reloadCollaborator, reloadInterventions]);

    const handleEditCollaborator = async (values: CollaboratorSubmitValues) => {
        setCollaborator(await updateCollaborator(collaboratorId, toCollaboratorPayload(values)));
    };

    const printTitle = "Stampa resoconto interventi";

    const handleConfirmPrint = (range: { dateFrom?: string; dateTo?: string }) => {
        openPrintWindow(getCollaboratorInterventionsPrintUrl(collaboratorId, range));
    };

    // Il caricamento a tutta pagina solo senza dati: su "Aggiorna" la scheda resta, con la card
    // dei dati attenuata (`isBusy`), invece di sparire e ricomparire. Vedi `InterventionPage`.
    if (isNotFound || (isCollaboratorLoading && !collaborator)) {
        return (
            <EntityDetailGate
                isNotFound={isNotFound}
                isLoading={isCollaboratorLoading}
                notFound={{
                    title: "Collaboratore non trovato",
                    description: "Il collaboratore che cerchi non esiste, oppure è stato eliminato.",
                    backTo: "/collaborators",
                    backLabel: "Vai ai collaboratori",
                }}
                variant="person"
            />
        );
    }

    const deleteOptions = {
        title: "Elimina collaboratore",
        description: `Sei sicuro di voler eliminare il collaboratore ${collaboratorName}?`,
        onDelete: () => deleteCollaborator(collaboratorId),
        successMessage: "Collaboratore eliminato con successo",
        errorMessage: "Impossibile eliminare il collaboratore",
        redirectTo: "/collaborators",
    };

    return (
        <div className="flex h-full min-h-0 w-full flex-col gap-4 max-sm:h-auto">
            <PrintRangeDialog
                open={isPrintDialogOpen}
                onOpenChange={setIsPrintDialogOpen}
                title={printTitle}
                onConfirm={handleConfirmPrint}
            />

            {isEditDialogOpen && collaborator ? (
                <CreateCollaboratorDialog
                    open={isEditDialogOpen}
                    onOpenChange={setIsEditDialogOpen}
                    mode="edit"
                    initialValues={collaborator}
                    onSubmit={handleEditCollaborator}
                />
            ) : null}

            {/* Solo quando c'è la card dei dati a ospitare il nome: altrimenti su telefono la
                pagina resterebbe senza titolo. */}
            {isPhone && collaborator ? (
                <PhoneDetailTop
                    label={`Collaboratore #${collaborator.id}`}
                    onBack={handleBack}
                    name={collaboratorName}
                    lines={[
                        collaborator.phoneNumber ? <PhoneLink value={collaborator.phoneNumber} /> : null,
                        collaborator.createdAt ? `Collaboratore dal ${formatDate(collaborator.createdAt)}` : null,
                    ]}
                    quickActions={[
                        ...(collaborator.phoneNumber
                            ? [{ label: "Chiama", icon: Phone, href: formatPhoneHref(collaborator.phoneNumber) }]
                            : []),
                        { label: "Stampa", icon: Printer, onClick: () => setIsPrintDialogOpen(true) },
                    ]}
                    onRefresh={handleRefresh}
                    onEdit={() => setIsEditDialogOpen(true)}
                    deleteOptions={deleteOptions}
                />
            ) : (
                <DetailHeader onBack={handleBack} title={collaboratorName} hideTitleOnMobile={collaborator != null}>
                    <RefreshButton
                        onRefresh={handleRefresh}
                        isRefreshing={lists.isLoading || isCollaboratorReloading}
                        label="Aggiorna i dati del collaboratore"
                    />

                    <DetailHeaderAction
                        variant="outline"
                        icon={Pencil}
                        text="Modifica"
                        onClick={() => setIsEditDialogOpen(true)}
                        aria-label="Modifica collaboratore"
                    />

                    <DetailHeaderAction
                        icon={Printer}
                        text="Stampa"
                        onClick={() => setIsPrintDialogOpen(true)}
                        aria-label={printTitle}
                    />

                    <DetailDeleteButton label="Elimina collaboratore" {...deleteOptions} />
                </DetailHeader>
            )}

            {collaborator && !isPhone ? (
                // Le card dei dati, come nella scheda intervento e nella scheda cliente.
                <DetailStats
                    mobileTitle={collaboratorName}
                    gridClassName="xl:grid-cols-4"
                    items={[
                        { label: "Telefono", value: <PhoneLink value={collaborator.phoneNumber} /> },
                        { label: "Collaboratore dal", value: formatDateTime(collaborator.createdAt) },
                    ]}
                />
            ) : null}

            <InterventionsTabs
                activeTab={activeTab}
                onTabChange={setActiveTab}
                lists={lists}
                interventionColumns={collaboratorInterventionColumns}
                tableKeyPrefix="collaborator"
                ownerNoun="collaboratore"
                onOpenIntervention={handleOpenIntervention}
            />
        </div>
    );
};

export default CollaboratorPage;
