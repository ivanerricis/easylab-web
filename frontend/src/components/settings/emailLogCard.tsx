import { useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Send } from "lucide-react";
import { toast } from "sonner";
import CustomDialog from "@/components/dialogs/customDialog";
import { LoadErrorState } from "@/components/entity-card-list";
import RefreshButton from "@/components/refresh-button";
import { SettingsCard, SettingsEmptyBox, SettingsLoadingBox } from "@/components/settings/settingsUi";
import StatusBadge from "@/components/status-badge";
import TablePagination from "@/components/table-pagination";
import { Button } from "@/components/ui/button";
import { usePaginatedRows } from "@/hooks/usePaginatedRows";
import { getApiErrorMessage, listEmailLog, resendLoggedEmail, type EmailLogEntryDto } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";

const pageSize = 10;

const kindLabels: Record<EmailLogEntryDto["kind"], string> = {
    alert: "Avviso",
    provider: "Fornitore",
    customer: "Cliente",
};

/**
 * Le email partite dall'app negli ultimi 90 giorni, riuscite o no. Quelle ai clienti portano un PDF
 * che il registro non conserva: si reinviano dalla scheda, che lo ricrea.
 */
const EmailLogCard = () => {
    const [page, setPage] = useState(1);
    const [entryToResend, setEntryToResend] = useState<EmailLogEntryDto | null>(null);
    const [isResending, setIsResending] = useState(false);
    const { rows, totalItems, totalPages, isLoading, error, reload } = usePaginatedRows<EmailLogEntryDto>({
        fetchRows: (signal) => listEmailLog({ page, pageSize, signal }),
        queryKey: [page],
        errorMessage: "Impossibile caricare il registro delle email",
        page,
        onPageOutOfRange: setPage,
    });

    const handleResend = async (entry: EmailLogEntryDto) => {
        setIsResending(true);

        try {
            const { message } = await resendLoggedEmail(entry.id);
            toast.success(message);
            setEntryToResend(null);
        } catch (resendError) {
            toast.error(getApiErrorMessage(resendError, "Impossibile reinviare l'email"));
        } finally {
            setIsResending(false);
            // Anche dopo un errore: il tentativo è una riga nuova del registro.
            void reload();
        }
    };

    return (
        <SettingsCard
            id="search-email-log"
            title="Email inviate"
            description="Le email partite dall'app negli ultimi 90 giorni, con l'esito."
            action={<RefreshButton size="icon" onRefresh={reload} label="Aggiorna email inviate" />}
        >
            {error ? (
                <LoadErrorState message={error} onRetry={() => void reload()} />
            ) : isLoading && rows.length === 0 ? (
                <SettingsLoadingBox label="Caricamento email inviate..." />
            ) : rows.length === 0 ? (
                <SettingsEmptyBox>Nessuna email inviata negli ultimi 90 giorni.</SettingsEmptyBox>
            ) : (
                <>
                    <ul className="divide-y rounded-md border">
                        {rows.map((entry) => (
                            <li key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                                <div className="grid min-w-0 flex-1 basis-56 gap-0.5">
                                    <span className="text-sm font-medium wrap-anywhere">{entry.subject}</span>
                                    <span className="text-xs wrap-anywhere text-muted-foreground">
                                        {formatDateTime(entry.sentAt)} · {kindLabels[entry.kind]} · {entry.recipient}
                                    </span>
                                    {entry.error ? (
                                        <span className="text-xs wrap-anywhere text-destructive-text">
                                            {entry.error}
                                        </span>
                                    ) : null}
                                </div>
                                <StatusBadge color={entry.error ? "red" : "green"}>
                                    {entry.error ? "Non inviata" : "Inviata"}
                                </StatusBadge>
                                {entry.canResend ? (
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        aria-label={`Reinvia «${entry.subject}»`}
                                        onClick={() => setEntryToResend(entry)}
                                    >
                                        <Send className="size-4" />
                                        Reinvia
                                    </Button>
                                ) : entry.link ? (
                                    <Button asChild size="sm" variant="outline">
                                        <Link to={entry.link} aria-label={`Apri la scheda di «${entry.subject}»`}>
                                            <ExternalLink className="size-4" />
                                            Apri scheda
                                        </Link>
                                    </Button>
                                ) : null}
                            </li>
                        ))}
                    </ul>
                    <TablePagination
                        currentPage={page}
                        totalPages={totalPages}
                        totalItems={totalItems}
                        pageSize={pageSize}
                        onPageChange={setPage}
                    />
                </>
            )}

            <CustomDialog
                open={entryToResend !== null}
                onOpenChange={(nextOpen) => {
                    if (!nextOpen) {
                        setEntryToResend(null);
                    }
                }}
                title="Reinvia email"
                description={
                    entryToResend
                        ? entryToResend.kind === "alert"
                            ? `Inviare di nuovo «${entryToResend.subject}» all'indirizzo degli avvisi?`
                            : `Inviare di nuovo «${entryToResend.subject}» a ${entryToResend.recipient}?`
                        : undefined
                }
                confirmLabel={isResending ? "Invio..." : "Reinvia"}
                confirmIcon={Send}
                confirmDisabled={isResending}
                cancelDisabled={isResending}
                onCancel={() => setEntryToResend(null)}
                onConfirm={() => {
                    if (entryToResend) {
                        void handleResend(entryToResend);
                    }
                }}
            />
        </SettingsCard>
    );
};

export default EmailLogCard;
