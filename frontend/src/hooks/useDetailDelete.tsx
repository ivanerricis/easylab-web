import ConfirmDeleteDialog from "@/components/dialogs/delete/confirmDeleteDialog";
import { settleDialogHistory } from "@/hooks/useDialogHistoryEntry";
import { useGoBack } from "@/hooks/useGoBack";
import { usePendingAction } from "@/hooks/usePendingAction";

export type DetailDeleteOptions = {
    /** Titolo e testo del dialogo di conferma. */
    title: string;
    description: string;
    onDelete: () => Promise<unknown>;
    successMessage: string;
    errorMessage: string;
    /**
     * L'elenco dove andare dopo l'eliminazione se non c'è una pagina precedente in questa
     * applicazione (scheda aperta da un link incollato o in un'altra scheda del browser).
     */
    redirectTo: string;
};

/**
 * L'eliminazione dalla scheda aperta: la conferma e il ritorno indietro. La usano il pulsante
 * dell'intestazione (`DetailDeleteButton`) e il menu ⋮ del telefono.
 */
export const useDetailDelete = ({
    title,
    description,
    onDelete,
    successMessage,
    errorMessage,
    redirectTo,
}: DetailDeleteOptions) => {
    const goBack = useGoBack(redirectTo);
    // Nessun elemento da tenere in attesa: la scheda è una sola, e `onDelete` sa già quale.
    const deleteAction = usePendingAction({
        run: onDelete,
        successMessage,
        errorMessage,
        onDone: async () => {
            // Il dialogo aperto tiene una voce sua in cima alla cronologia (Indietro lo chiude:
            // vedi `useDialogHistoryEntry`). Senza aspettare che la chiusura la consumi, il
            // passo indietro di `goBack` toglierebbe quella voce invece della scheda, e si
            // resterebbe sulla scheda appena eliminata.
            await settleDialogHistory();
            goBack();
        },
    });

    return {
        open: () => deleteAction.open(),
        dialog: (
            <ConfirmDeleteDialog
                open={deleteAction.isOpen}
                onOpenChange={deleteAction.onOpenChange}
                title={title}
                description={description}
                isDeleting={deleteAction.isRunning}
                onConfirm={deleteAction.confirm}
            />
        ),
    };
};
