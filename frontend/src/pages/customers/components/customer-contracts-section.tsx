import { customerContractPhoneCard } from "@/lib/phoneCards";
import EntityTable from "@/components/entity-table";
import FilterSelect from "@/components/filters/filter-select";
import TablePagination from "@/components/table-pagination";
import { contractLegend } from "@/lib/statusLegends";
import type { CustomerContractsList } from "@/hooks/useCustomerContracts";
import { contractEffectiveStatusOptions, contractStatusColor } from "@/lib/contracts";
import { entityPaths } from "@/lib/entityPaths";
import { contractColumnsWithout } from "@/pages/contracts/components/contract-columns";
import type { ContractDto } from "@/types/dtos";
import { ListFilter, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { RowAction } from "@/components/row-actions";
import { useMemo } from "react";
import { useNavigate } from "react-router-dom";

/**
 * I contratti del cliente nella terza tab della sua scheda, accanto a report e interventi, con
 * filtro per stato e impaginazione come loro. All'inizio erano una sezione a sé sopra le tab, con
 * un'altezza massima: toglieva spazio alle due liste anche a chi i contratti non li guardava.
 * "Nuovo contratto" sta nel menu "Nuovo" dell'intestazione, con report e intervento.
 */
export const CustomerContractsFilter = ({ contracts }: { contracts: CustomerContractsList }) => (
    <FilterSelect
        variant="inline"
        value={contracts.filter}
        onValueChange={contracts.setFilter}
        options={contractEffectiveStatusOptions}
        allOption={{ value: "all", label: "Tutti i contratti" }}
        label="Filtra i contratti per stato"
        icon={ListFilter}
    />
);

type CustomerContractsTableProps = {
    contracts: CustomerContractsList;
    /** I pulsanti di riga (`useContractRowActions`): modifica, stampa, eliminazione. */
    getRowActions: (contract: ContractDto) => RowAction[];
    /** Apre il dialogo "Nuovo contratto" (lo stesso del menu "Nuovo"): il pulsante compare a lista vuota. */
    onCreate: () => void;
};

export const CustomerContractsTable = ({ contracts, getRowActions, onCreate }: CustomerContractsTableProps) => {
    const navigate = useNavigate();
    // La colonna del cliente no: nella sua scheda sarebbe sempre lo stesso nome.
    const columns = useMemo(() => contractColumnsWithout("customerName"), []);

    return (
        <>
            {/* Come le altre due tab: l'area scorre da sola e l'impaginazione resta ferma in fondo. */}
            <div className="scroll-hint-y min-h-0 flex-1 phone-flow overflow-auto">
                <EntityTable
                    tableKey="customer-contracts"
                    columns={columns}
                    rows={contracts.rows}
                    getRowKey={(row) => row.id}
                    getRowStatusColor={(row) => contractStatusColor(row.effectiveStatus)}
                    emptyMessage="Nessun contratto associato a questo cliente."
                    getRowActions={getRowActions}
                    onRowOpen={(row) => void navigate(entityPaths.contract(row.id))}
                    isInitialLoading={contracts.isInitialLoading}
                    isRefetching={contracts.isRefetching}
                    loadError={contracts.error}
                    onRetry={() => void contracts.reload()}
                    skeletonRowCount={contracts.pageSize}
                    phoneCard={customerContractPhoneCard}
                />
                {/* Solo senza alcun contratto: con un filtro che non trova niente "Nuovo" non sarebbe la risposta. */}
                {contracts.rows.length === 0 &&
                contracts.filter === "all" &&
                !contracts.isInitialLoading &&
                !contracts.error ? (
                    <div className="flex justify-center py-3">
                        <Button variant="outline" onClick={onCreate}>
                            <Plus className="size-4" />
                            Aggiungi contratto
                        </Button>
                    </div>
                ) : null}
            </div>

            <TablePagination
                currentPage={contracts.page}
                totalPages={contracts.totalPages}
                totalItems={contracts.totalItems}
                pageSize={contracts.pageSize}
                onPageChange={contracts.setPage}
                onPageSizeChange={contracts.setPageSize}
                loadMore={contracts.loadMore}
                legend={contractLegend}
            />
        </>
    );
};
