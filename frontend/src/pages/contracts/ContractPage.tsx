import { interventionPhoneCard } from "@/lib/phoneCards";
import ContractHoursBar from "@/components/contract-hours-bar";
import CustomerLink from "@/components/customer-link";
import PhoneDetailTop from "@/components/phone/phone-detail-top";
import { useIsMobile } from "@/hooks/use-mobile";
import { PHONE_LIST_BREAKPOINT } from "@/hooks/useListAccumulation";
import DetailDeleteButton from "@/components/detail-delete-button";
import { DetailHeader, DetailHeaderAction } from "@/components/detail-header";
import DetailItem, { DetailGrid, DetailSection } from "@/components/detail-item";
import DetailStats, { DetailStatBadge } from "@/components/detail-stats";
import CreateContractDialog, { type ContractSubmitValues } from "@/components/dialogs/create/createContractDialog";
import CustomDialog from "@/components/dialogs/customDialog";
import EntityDetailGate from "@/components/entity-detail-gate";
import EntityTable from "@/components/entity-table";
import RefreshButton from "@/components/refresh-button";
import StatusBadge from "@/components/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useEntityDetail } from "@/hooks/useEntityDetail";
import { useGoBack } from "@/hooks/useGoBack";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { usePendingAction } from "@/hooks/usePendingAction";
import { usePaginatedRows } from "@/hooks/usePaginatedRows";
import { interventionActionsColumn, useInterventionRowActions } from "@/hooks/useInterventionRowActions";
import {
    deleteContract,
    getContract,
    getContractPrintUrl,
    listInterventions,
    sendContractEmail,
    updateContract,
} from "@/lib/api";
import { toContractUpdatePayload } from "@/lib/contractForm";
import {
    contractPrintName,
    contractStatusColor,
    formatContractStatus,
    formatBillingPeriod,
    formatContractTerm,
    formatContractType,
    formatHours,
    formatPackageHours,
    formatPackagePrice,
    formatPackagePriority,
    labHoursNote,
    hoursUsagePercent,
} from "@/lib/contracts";
import { formatDeviceLine } from "@/lib/customerDevices";
import { entityPaths } from "@/lib/entityPaths";
import { formatInterventionType, getInterventionRowColor } from "@/lib/interventions";
import { interventionLegend } from "@/lib/statusLegends";
import StatusLegend from "@/components/status-legend";
import { getMonthLabel } from "@/lib/monthKey";
import { cn, formatDate, formatDateTime, openPrintWindow } from "@/lib/utils";
import type { ContractDto, InterventionDto } from "@/types/dtos";
import { Mail, Pencil, Printer } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { customerInterventionColumns } from "../customers/components/customer-detail-columns";
import SignedContractSection from "./components/signed-contract-section";

/** Le righe dello storico mensile, dal mese più recente: il server le manda in ordine non garantito. */
const sortedMonthlyHours = (contract: ContractDto) =>
    [...(contract.monthlyHours ?? [])].sort((a, b) => b.month.localeCompare(a.month));

/**
 * Cosa si porta via l'eliminazione, come fa il server (`DELETE /contracts/:id`): i dati di
 * assistenza, i collegamenti ai dispositivi, gli avvisi e il PDF firmato se c'è. I dispositivi
 * restano nell'anagrafica del cliente. Con interventi collegati il server rifiuta.
 */
const contractDeleteDescription = (contract: ContractDto) =>
    `Sei sicuro di voler eliminare il contratto #${contract.id} di ${contract.customerName}? ` +
    `Verranno eliminati anche i dati di assistenza, i collegamenti ai dispositivi e gli avvisi collegati${
        contract.signedContract ? ", e il PDF firmato caricato" : ""
    }. I dispositivi restano nell'anagrafica del cliente. ` +
    "Se ha interventi collegati non si può eliminare. L'operazione non si può annullare.";

// Le colonne della scheda cliente più i pulsanti di riga: fuori dal componente, così restano
// lo stesso array a ogni render e le righe in `memo` non si ridisegnano.
const contractInterventionColumns = [...customerInterventionColumns, interventionActionsColumn];

const ContractPage = () => {
    const navigate = useNavigate();
    const { id } = useParams();
    const {
        data: contract,
        isLoading,
        isReloading,
        isNotFound,
        reload,
    } = useEntityDetail(id, getContract, {
        backTo: "/contracts",
        errorMessage: "Impossibile caricare il contratto",
    });
    useDocumentTitle(contract ? `Contratto #${contract.id} - ${contract.customerName}` : "Contratto");
    const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
    const handleBack = useGoBack("/contracts");
    const isPhone = useIsMobile(PHONE_LIST_BREAKPOINT);
    // Si invia solo il contratto firmato: il pulsante c'è solo quando è stato caricato.
    const emailAction = usePendingAction({
        run: (contractToSend: number) => sendContractEmail(contractToSend),
        successMessage: (_, result) => result.message,
        errorMessage: "Impossibile inviare l'email",
    });

    const contractId = contract?.id ?? null;
    const isAssistance = contract?.type === "assistance";

    // Gli interventi che hanno consumato le ore del contratto: li filtra il server (`contractId`).
    const interventions = usePaginatedRows<InterventionDto>({
        fetchRows: async (signal) => {
            if (!contract || !isAssistance) {
                return { items: [], totalItems: 0, page: 1, pageSize: 1, totalPages: 1 };
            }

            const response = await listInterventions({
                page: 1,
                pageSize: 1000,
                contractId: contract.id,
                sortBy: "interventionDate",
                sortOrder: "desc",
                signal,
            });
            return { ...response, totalPages: 1 };
        },
        queryKey: [contractId, isAssistance],
        errorMessage: "Impossibile caricare gli interventi del contratto",
        initialLoading: false,
    });
    const { reload: reloadInterventions } = interventions;

    const handleRefresh = async () => {
        await Promise.all([reload(), reloadInterventions()]);
    };

    // Dopo una modifica o un'eliminazione si ricarica anche il contratto: le ore usate cambiano.
    const { getRowActions: getInterventionActions, dialogs: interventionActionDialogs } = useInterventionRowActions({
        onChanged: handleRefresh,
    });

    const handleEditContract = async (values: ContractSubmitValues) => {
        if (!contract) {
            return;
        }

        await updateContract(contract.id, toContractUpdatePayload(values));
        // La PUT non restituisce le ore del mese né lo storico: si ricarica la scheda intera.
        await handleRefresh();
    };

    // Il caricamento a tutta pagina solo senza dati: sui ricaricamenti la scheda resta, attenuata.
    if (isNotFound || !contract) {
        return (
            <EntityDetailGate
                isNotFound={isNotFound}
                isLoading={isLoading}
                variant="contract"
                notFound={{
                    title: "Contratto non trovato",
                    description: "Il contratto che cerchi non esiste, oppure è stato eliminato.",
                    backTo: "/contracts",
                    backLabel: "Vai ai contratti",
                }}
                unavailableLabel="Contratto non disponibile."
            />
        );
    }

    const monthlyHours = sortedMonthlyHours(contract);
    const includedHours = contract.assistance?.includedHours ?? null;
    // Per il Supporto le ore sono di tutto il contratto: lo storico mostra il totale progressivo, senza percentuale.
    const isContractPeriod = contract.assistance?.period === "contract";
    const cumulativeHours = new Map<string, number>();

    if (isContractPeriod) {
        let total = 0;

        for (const row of [...monthlyHours].reverse()) {
            total += row.usedHours;
            cumulativeHours.set(row.month, total);
        }
    }

    const deleteOptions = {
        title: "Elimina contratto",
        description: contractDeleteDescription(contract),
        onDelete: () => deleteContract(contract.id),
        successMessage: "Contratto eliminato con successo",
        errorMessage: "Impossibile eliminare il contratto",
        redirectTo: "/contracts",
    };

    return (
        // Scorre il `main` del layout, come nella scheda dell'intervento.
        <div className="flex w-full flex-col gap-4 self-start">
            {isPhone ? (
                <PhoneDetailTop
                    label={`Contratto #${contract.id}`}
                    onBack={handleBack}
                    name={<CustomerLink customerId={contract.customerId} name={contract.customerName} />}
                    badge={
                        <StatusBadge color={contractStatusColor(contract.effectiveStatus)} className="mt-0.5">
                            <span className="sr-only">Stato: </span>
                            {formatContractStatus(contract.effectiveStatus)}
                        </StatusBadge>
                    }
                    lines={[
                        `${formatContractType(contract.type)} · ${formatContractTerm(contract.termMonths)}`,
                        `Dal ${formatDate(contract.startDate)} al ${formatDate(contract.endDate)}`,
                    ]}
                    quickActions={[
                        {
                            label: "Stampa",
                            icon: Printer,
                            onClick: () => openPrintWindow(getContractPrintUrl(contract.id)),
                        },
                        ...(contract.signedContract
                            ? [{ label: "Email", icon: Mail, onClick: () => emailAction.open(contract.id) }]
                            : []),
                    ]}
                    onRefresh={handleRefresh}
                    onEdit={() => setIsEditDialogOpen(true)}
                    deleteOptions={deleteOptions}
                />
            ) : (
                <DetailHeader
                    onBack={handleBack}
                    title={
                        <>
                            Contratto #{contract.id} -{" "}
                            <CustomerLink customerId={contract.customerId} name={contract.customerName} />
                        </>
                    }
                >
                    <RefreshButton onRefresh={handleRefresh} isRefreshing={isReloading} label="Aggiorna contratto" />

                    <DetailHeaderAction
                        variant="outline"
                        icon={Pencil}
                        text="Modifica"
                        onClick={() => setIsEditDialogOpen(true)}
                        aria-label="Modifica contratto"
                    />

                    <DetailHeaderAction
                        variant="outline"
                        icon={Printer}
                        text="Stampa"
                        onClick={() => openPrintWindow(getContractPrintUrl(contract.id))}
                        aria-label={`Stampa ${contractPrintName(contract.effectiveStatus)}`}
                    />

                    {contract.signedContract ? (
                        <DetailHeaderAction
                            variant="outline"
                            icon={Mail}
                            text="Invia al cliente"
                            onClick={() => emailAction.open(contract.id)}
                            aria-label="Invia il contratto firmato al cliente"
                        />
                    ) : null}

                    <DetailDeleteButton label="Elimina contratto" {...deleteOptions} />
                </DetailHeader>
            )}

            <CustomDialog
                open={emailAction.isOpen}
                onOpenChange={emailAction.onOpenChange}
                title="Invia contratto firmato"
                description={`Il contratto firmato verrà inviato via email a ${contract.customerName}, all'indirizzo della sua anagrafica.`}
                confirmLabel="Invia"
                confirmIcon={Mail}
                cancelLabel="Annulla"
                confirmDisabled={emailAction.isRunning}
                onCancel={emailAction.close}
                onConfirm={emailAction.confirm}
            />

            {isEditDialogOpen ? (
                <CreateContractDialog
                    open={isEditDialogOpen}
                    onOpenChange={setIsEditDialogOpen}
                    mode="edit"
                    initialValues={contract}
                    onSubmit={handleEditContract}
                />
            ) : null}

            {/* Attenuato durante un ricaricamento: vedi lo stesso blocco in `InterventionPage`. */}
            <div
                aria-busy={isReloading}
                className={cn("flex flex-col gap-4", isReloading && "opacity-60 transition-opacity")}
            >
                {isPhone ? null : (
                    <DetailStats
                        items={[
                            {
                                label: "Stato",
                                value: (
                                    <DetailStatBadge color={contractStatusColor(contract.effectiveStatus)}>
                                        {formatContractStatus(contract.effectiveStatus)}
                                    </DetailStatBadge>
                                ),
                            },
                            { label: "Tipo", value: formatContractType(contract.type) },
                            { label: "Durata", value: formatContractTerm(contract.termMonths) },
                            { label: "Data inizio", value: formatDate(contract.startDate) },
                            { label: "Data fine", value: formatDate(contract.endDate) },
                        ]}
                    />
                )}

                <div className="grid gap-4 xl:grid-cols-2">
                    <DetailSection title="Anagrafica">
                        <DetailGrid layout="rows">
                            <DetailItem
                                label="Cliente"
                                value={<CustomerLink customerId={contract.customerId} name={contract.customerName} />}
                            />
                            <DetailItem
                                label="Fornitore"
                                value={
                                    <Link
                                        to={entityPaths.provider(contract.providerId)}
                                        className="text-primary-text underline-offset-4 hover:underline focus-visible:underline"
                                    >
                                        {contract.providerName}
                                    </Link>
                                }
                            />
                            <DetailItem
                                label={contract.devices.length === 1 ? "Dispositivo" : "Dispositivi"}
                                longText
                                value={
                                    contract.devices.length > 0 ? (
                                        <ul className="grid gap-1">
                                            {contract.devices.map((device) => (
                                                <li key={device.id}>{formatDeviceLine(device)}</li>
                                            ))}
                                        </ul>
                                    ) : (
                                        "-"
                                    )
                                }
                            />
                        </DetailGrid>
                    </DetailSection>

                    <DetailSection title="Dettagli">
                        <DetailGrid layout="rows">
                            {contract.assistance ? (
                                <>
                                    <DetailItem label="Pacchetto" value={contract.assistance.name} />
                                    <DetailItem
                                        label="Ore incluse"
                                        value={formatPackageHours(contract.assistance, contract.termMonths)}
                                    />
                                    <DetailItem label="Prezzo" value={formatPackagePrice(contract.assistance)} />
                                    <DetailItem
                                        label="Priorità d'intervento"
                                        value={formatPackagePriority(contract.assistance.priority)}
                                    />
                                    <DetailItem label="Tipologia" value={contract.assistance.typology || "-"} />
                                    <DetailItem
                                        label="Interventi coperti"
                                        value={
                                            <>
                                                {contract.assistance.coveredInterventionTypes
                                                    .map(formatInterventionType)
                                                    .join(", ")}
                                                {contract.assistance.coveredInterventionTypes.includes("lab") ? (
                                                    <span className="block text-xs text-muted-foreground">
                                                        {labHoursNote}
                                                    </span>
                                                ) : null}
                                            </>
                                        }
                                    />
                                </>
                            ) : null}
                            {contract.billingMonths != null ? (
                                <DetailItem label="Fatturazione" value={formatBillingPeriod(contract.billingMonths)} />
                            ) : null}
                            {contract.type === "rental" ? (
                                <DetailItem
                                    label="Prossima fatturazione"
                                    value={contract.nextBillingDate ? formatDate(contract.nextBillingDate) : "-"}
                                />
                            ) : null}
                            <DetailItem label="Note" value={contract.note ?? "-"} longText />
                            <DetailItem label="Creato il" value={formatDateTime(contract.createdAt)} />
                            <DetailItem
                                label="Ultimo aggiornamento"
                                value={contract.updatedAt ? formatDateTime(contract.updatedAt) : "-"}
                            />
                        </DetailGrid>
                    </DetailSection>
                </div>

                <SignedContractSection contract={contract} onChanged={reload} />

                {isAssistance ? (
                    <>
                        <DetailSection title={isContractPeriod ? "Ore del contratto" : "Ore del mese"}>
                            {contract.hours ? (
                                <ContractHoursBar
                                    period={contract.hours.period}
                                    month={contract.hours.month}
                                    usedHours={contract.hours.usedHours}
                                    includedHours={contract.hours.includedHours}
                                />
                            ) : (
                                <p className="text-sm text-muted-foreground">Nessun dato sulle ore disponibile.</p>
                            )}
                        </DetailSection>

                        <DetailSection title="Storico mensile">
                            {monthlyHours.length === 0 ? (
                                <p className="text-sm text-muted-foreground">Nessuna ora consumata finora.</p>
                            ) : (
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Mese</TableHead>
                                            {isContractPeriod ? (
                                                <>
                                                    <TableHead>Ore usate nel mese</TableHead>
                                                    <TableHead>Totale progressivo</TableHead>
                                                </>
                                            ) : (
                                                <>
                                                    <TableHead>Ore usate</TableHead>
                                                    <TableHead>Ore incluse</TableHead>
                                                    <TableHead>Utilizzo</TableHead>
                                                </>
                                            )}
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {monthlyHours.map((row) => {
                                            const percent =
                                                includedHours == null
                                                    ? null
                                                    : hoursUsagePercent(row.usedHours, includedHours);

                                            return (
                                                <TableRow key={row.month}>
                                                    <TableCell className="capitalize">
                                                        {getMonthLabel(row.month)}
                                                    </TableCell>
                                                    <TableCell>{formatHours(row.usedHours)}</TableCell>
                                                    {isContractPeriod ? (
                                                        <TableCell>
                                                            {formatHours(cumulativeHours.get(row.month) ?? 0)}
                                                        </TableCell>
                                                    ) : (
                                                        <>
                                                            <TableCell>
                                                                {includedHours == null
                                                                    ? "-"
                                                                    : formatHours(includedHours)}
                                                            </TableCell>
                                                            <TableCell
                                                                className={cn(
                                                                    percent != null &&
                                                                        percent > 100 &&
                                                                        "font-medium text-destructive"
                                                                )}
                                                            >
                                                                {percent == null ? "-" : `${Math.round(percent)}%`}
                                                            </TableCell>
                                                        </>
                                                    )}
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                            )}
                        </DetailSection>

                        {interventionActionDialogs}
                        <DetailSection title="Interventi collegati">
                            <EntityTable
                                tableKey="contract-interventions"
                                columns={contractInterventionColumns}
                                getRowActions={getInterventionActions}
                                rows={interventions.rows}
                                getRowKey={(row) => row.id}
                                emptyMessage="Nessun intervento collegato a questo contratto."
                                loadError={interventions.error}
                                onRetry={() => void reloadInterventions()}
                                getRowStatusColor={(row) => getInterventionRowColor(row)}
                                onRowOpen={(row) => void navigate(entityPaths.intervention(row.id))}
                                isInitialLoading={interventions.isInitialLoading}
                                isRefetching={interventions.isRefetching}
                                phoneCard={interventionPhoneCard}
                            />
                            {interventions.rows.length > 0 && interventions.totalItems > interventions.rows.length ? (
                                <p className="mt-3 text-sm text-muted-foreground">
                                    Sono mostrati i {interventions.rows.length} interventi più recenti su{" "}
                                    {interventions.totalItems}. Le ore del contratto li contano tutti.
                                </p>
                            ) : null}
                            {/* Senza paginazione: la legenda sta sotto la tabella. */}
                            <StatusLegend items={interventionLegend} className="mt-3 max-sm:hidden" />
                        </DetailSection>
                    </>
                ) : null}
            </div>
        </div>
    );
};

export default ContractPage;
