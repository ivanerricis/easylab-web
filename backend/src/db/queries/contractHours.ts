import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../index";
import { interventionTable, type InterventionType } from "../schema";

/** Gli interventi completati di un contratto, per tipo: i secondi svolti nel mese e in totale. */
export type ContractHoursRow = {
    contractId: number;
    type: InterventionType;
    monthSeconds: number;
    totalSeconds: number;
};

/**
 * Le ore svolte di molti contratti in una query sola (la lista ne mostra una pagina intera: una
 * query per riga sarebbe un N+1). Si raggruppa per contratto e tipo perché ogni pacchetto consuma
 * tipi diversi: il filtro per tipo lo applica il chiamante, con lo stesso `resolvePackage` del
 * dettaglio. Lo stesso criterio di `sumUsedHours`: solo `completed`, mese di `intervention_date`
 * senza fusi. Si restituiscono secondi grezzi, così l'arrotondamento a due decimali si fa una
 * volta sola sul totale dei tipi, come nel dettaglio.
 */
export const sumContractSeconds = async (contractIds: number[], month: string): Promise<ContractHoursRow[]> => {
    if (contractIds.length === 0) {
        return [];
    }

    const start = `${month}-01`;
    const seconds = sql`extract(epoch from (${interventionTable.endTime} - ${interventionTable.startTime}))`;
    const inMonth = sql`${interventionTable.interventionDate} >= ${start}::date and ${interventionTable.interventionDate} < (${start}::date + interval '1 month')`;
    const rows = await db
        .select({
            contractId: interventionTable.contractId,
            type: interventionTable.type,
            monthSeconds: sql<number>`coalesce(sum(${seconds}) filter (where ${inMonth}), 0)::float8`,
            totalSeconds: sql<number>`coalesce(sum(${seconds}), 0)::float8`,
        })
        .from(interventionTable)
        .where(and(inArray(interventionTable.contractId, contractIds), eq(interventionTable.status, "completed")))
        .groupBy(interventionTable.contractId, interventionTable.type);

    return rows.flatMap((row) =>
        row.contractId === null
            ? []
            : [
                  {
                      contractId: row.contractId,
                      type: row.type,
                      monthSeconds: Number(row.monthSeconds),
                      totalSeconds: Number(row.totalSeconds),
                  },
              ]
    );
};
