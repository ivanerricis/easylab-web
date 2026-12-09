import { useState, type ReactNode } from "react";
import CustomDialog from "@/components/dialogs/customDialog";
import DatePickerField from "@/components/date-picker-field";
import { Label } from "@/components/ui/label";
import { Printer } from "lucide-react";

type PrintRangeDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    description?: string;
    /** Campi in più prima dell'intervallo di date, es. la scelta di cosa stampare. */
    extraFields?: ReactNode;
    /** Le date con cui il dialogo si apre (di serie vuote): la Cassa parte dal periodo che si sta guardando. */
    initialRange?: { dateFrom?: string; dateTo?: string };
    onConfirm: (range: { dateFrom?: string; dateTo?: string }) => void;
};

const PrintRangeDialog = ({
    open,
    onOpenChange,
    title,
    description = "Specifica un intervallo di date oppure lascia i campi vuoti per stampare tutto lo storico.",
    extraFields,
    initialRange,
    onConfirm,
}: PrintRangeDialogProps) => {
    const [dateFrom, setDateFrom] = useState("");
    const [dateTo, setDateTo] = useState("");
    const [confirmingAll, setConfirmingAll] = useState(false);

    // Reimposta i campi ad ogni riapertura: aggiustamento in fase di render (non in un
    // effect) per evitare il doppio render che causerebbe un useEffect equivalente.
    const [wasOpen, setWasOpen] = useState(open);
    if (open !== wasOpen) {
        setWasOpen(open);
        if (open) {
            setDateFrom(initialRange?.dateFrom ?? "");
            setDateTo(initialRange?.dateTo ?? "");
            setConfirmingAll(false);
        }
    }

    const confirmAndClose = (range: { dateFrom?: string; dateTo?: string }) => {
        onConfirm(range);
        setConfirmingAll(false);
        onOpenChange(false);
    };

    const handleConfirm = () => {
        if (!dateFrom && !dateTo) {
            setConfirmingAll(true);
            return;
        }
        confirmAndClose({ dateFrom, dateTo });
    };

    return (
        <>
            <CustomDialog
                open={open && !confirmingAll}
                onOpenChange={onOpenChange}
                title={title}
                description={description}
                confirmLabel="Stampa"
                confirmIcon={Printer}
                cancelLabel="Annulla"
                onCancel={() => onOpenChange(false)}
                onConfirm={handleConfirm}
                content={
                    // Etichette e campi alla stessa misura degli altri dialoghi. Lo spazio sotto la
                    // descrizione lo dà ormai `CustomDialog` a tutti (16px): qui resta solo quello
                    // in fondo. Sotto sm le due date vanno una sotto l'altra: affiancate non ci stavano.
                    <div className="grid gap-4 pb-4">
                        {extraFields}
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="grid gap-1">
                                <Label htmlFor="print-range-date-from" className="text-lg">
                                    Da
                                </Label>
                                {/* Lo stesso calendario dei dialoghi: prima era il campo data nativo,
                                    che apriva quello del browser. */}
                                <DatePickerField
                                    id="print-range-date-from"
                                    value={dateFrom}
                                    max={dateTo || undefined}
                                    clearable
                                    onValueChange={setDateFrom}
                                />
                            </div>
                            <div className="grid gap-1">
                                <Label htmlFor="print-range-date-to" className="text-lg">
                                    A
                                </Label>
                                <DatePickerField
                                    id="print-range-date-to"
                                    value={dateTo}
                                    min={dateFrom || undefined}
                                    clearable
                                    onValueChange={setDateTo}
                                />
                            </div>
                        </div>
                    </div>
                }
            />

            <CustomDialog
                open={confirmingAll}
                onOpenChange={(nextOpen) => {
                    if (!nextOpen) setConfirmingAll(false);
                }}
                title="Stampare tutto lo storico?"
                description="Non hai specificato un intervallo di date: verrà stampato tutto lo storico disponibile."
                confirmLabel="Stampa tutto"
                confirmIcon={Printer}
                cancelLabel="Annulla"
                onCancel={() => setConfirmingAll(false)}
                onConfirm={() => confirmAndClose({ dateFrom: undefined, dateTo: undefined })}
            />
        </>
    );
};

export default PrintRangeDialog;
