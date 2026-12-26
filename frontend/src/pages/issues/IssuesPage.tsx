import { issuePhoneCard } from "@/lib/phoneCards";
import CreateIssueDialog, { type IssueSubmitValues } from "@/components/dialogs/create/createIssueDialog";
import SimpleEntityPage from "@/components/simple-entity-page";
import { createIssue, deleteIssue, listIssues, updateIssue } from "@/lib/api";
import { isCatchAllIssue } from "@/lib/issues";
import type { IssueDto } from "@/types/dtos";
import { issueColumns } from "./components/issue-columns";

const toPayload = (values: IssueSubmitValues) => ({ description: values.description.trim() });

const IssuesPage = () => (
    <SimpleEntityPage<IssueDto, IssueSubmitValues>
        title="Difetti"
        createLabel="Crea difetto"
        searchPlaceholder="Cerca difetto..."
        entityLabel="difetto"
        tableKey="issues"
        columns={issueColumns}
        phoneCard={issuePhoneCard}
        emptyMessage="Nessun difetto disponibile."
        listRows={listIssues}
        loadErrorMessage="Impossibile caricare i difetti"
        Dialog={CreateIssueDialog}
        onCreate={(values) => createIssue(toPayload(values))}
        onEdit={(row, values) => updateIssue(row.id, toPayload(values))}
        onDelete={(row) => deleteIssue(row.id)}
        notFoundMessage="Difetto non trovato"
        deleteTitle="Elimina difetto"
        deleteDescription={(row) => `Sei sicuro di voler eliminare il difetto: ${row.description}?`}
        deleteFallbackDescription="Sei sicuro di voler eliminare questo difetto?"
        deleteSuccessMessage="Difetto eliminato con successo"
        deleteErrorMessage="Impossibile eliminare il difetto"
        // "Altro" non si modifica né si elimina: è la voce che fa comparire, nel dialogo del
        // report, la casella con cui si descrive il problema a mano. Il server rifiuta
        // comunque, ma un pulsante che raccoglie solo rifiuti è peggio di un pulsante assente.
        isRowLocked={(row) => isCatchAllIssue(row.description)}
    />
);

export default IssuesPage;
