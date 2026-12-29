import { useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import CustomDialog from "@/components/dialogs/customDialog";
import { SettingsCard } from "@/components/settings/settingsUi";
import { useStatusColors } from "@/components/status-colors-context";
import { useAuth } from "@/components/use-auth";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { updateStatusColorSettings } from "@/lib/api/settings";
import { getApiErrorMessage } from "@/lib/api/errors";
import {
    defaultStatusColors,
    statusColorLabels,
    statusColorNames,
    statusStyles,
    toStatusColorMap,
    type StatusColor,
    type StatusColorMap,
    type StatusKey,
} from "@/lib/statusColors";
import { contractLegend, interventionLegend, type StatusLegendItem } from "@/lib/statusLegends";
import { handleRadioGroupKeyDown, radioTabIndex } from "@/lib/radioGroup";
import { cn } from "@/lib/utils";

const groups: { title: string; legend: StatusLegendItem[] }[] = [
    { title: "Interventi", legend: interventionLegend },
    { title: "Contratti", legend: contractLegend },
];

/** La scelta del colore di un significato: otto pallini, uno solo attivo. */
const SwatchPicker = ({
    label,
    value,
    disabled,
    onChange,
}: {
    label: string;
    value: StatusColor;
    disabled: boolean;
    onChange: (color: StatusColor) => void;
}) => (
    <div role="radiogroup" aria-label={label} onKeyDown={handleRadioGroupKeyDown} className="flex flex-wrap gap-1.5">
        {statusColorNames.map((color, index) => (
            <button
                key={color}
                type="button"
                role="radio"
                aria-checked={value === color}
                tabIndex={radioTabIndex(value === color, true, index)}
                aria-label={statusColorLabels[color]}
                title={statusColorLabels[color]}
                disabled={disabled}
                onClick={() => onChange(color)}
                className={cn(
                    "flex size-7 cursor-pointer items-center justify-center rounded-(--radius-pill) ring-offset-2 ring-offset-card transition-shadow outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
                    statusStyles[color].dot,
                    value === color ? "ring-2 ring-foreground" : !disabled && "hover:ring-2 hover:ring-foreground/40"
                )}
            >
                {value === color ? <Check aria-hidden="true" className="size-4 text-white" strokeWidth={3} /> : null}
            </button>
        ))}
    </div>
);

/**
 * I colori di stato di interventi e contratti. Li sceglie l'amministratore e valgono per
 * tutti; gli altri utenti vedono la scelta ma non la cambiano. Ogni modifica si salva subito, e
 * la riga d'esempio di ogni voce cambia colore insieme alle tabelle.
 */
const StatusColorsCard = () => {
    const { user } = useAuth();
    const { colors, setColors } = useStatusColors();
    const [isSaving, setIsSaving] = useState(false);
    const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
    const canEdit = user?.isAdmin === true;

    const save = async (next: StatusColorMap, payload: Record<string, string>) => {
        const previous = colors;
        setColors(next);
        setIsSaving(true);

        try {
            setColors(toStatusColorMap(await updateStatusColorSettings(payload)));
        } catch (error) {
            setColors(previous);
            toast.error(getApiErrorMessage(error, "Impossibile salvare i colori di stato"));
        } finally {
            setIsSaving(false);
        }
    };

    const handleReset = async () => {
        await save({ ...defaultStatusColors }, { ...defaultStatusColors });
        setIsResetConfirmOpen(false);
    };

    const handleChange = (key: StatusKey, color: StatusColor) => {
        if (colors[key] !== color) {
            void save({ ...colors, [key]: color }, { [key]: color });
        }
    };

    return (
        <SettingsCard
            id="search-status-colors"
            title="Colori di stato"
            description={
                canEdit
                    ? "Il colore delle righe di interventi e contratti, per tutti gli utenti."
                    : "I colori degli stati, scelti dall'amministratore. Qui si possono solo vedere."
            }
            action={
                canEdit ? (
                    <Button
                        type="button"
                        variant="outline"
                        disabled={isSaving}
                        onClick={() => setIsResetConfirmOpen(true)}
                    >
                        <RotateCcw className="size-4" />
                        Ripristina predefiniti
                    </Button>
                ) : undefined
            }
        >
            {/* Ogni voce è una riga vera delle tabelle (stessi `data-status-color` e
                `data-status-cell`): si vede subito come apparirà, anche con il livello scelto in
                "Colore delle righe". Prima c'erano solo i pallini e, sotto, una legenda: per gli
                interventi non si capiva quale riga stesse cambiando. */}
            {/* Il ripristino cambia i colori di tutti gli utenti e non si annulla con un clic: prima
                partiva subito, e un clic sbagliato cancellava le scelte fatte. */}
            <CustomDialog
                open={isResetConfirmOpen}
                onOpenChange={(nextOpen) => {
                    if (!isSaving) {
                        setIsResetConfirmOpen(nextOpen);
                    }
                }}
                title="Ripristina colori predefiniti"
                description="I colori di stato di interventi e contratti tornano a quelli originali, per tutti gli utenti. Le scelte fatte finora andranno perse."
                destructive
                confirmLabel={isSaving ? "Ripristino..." : "Ripristina"}
                confirmIcon={RotateCcw}
                confirmDisabled={isSaving}
                cancelDisabled={isSaving}
                onCancel={() => setIsResetConfirmOpen(false)}
                onConfirm={() => void handleReset()}
            />
            <div className="grid gap-4">
                {groups.map((group) => (
                    <div key={group.title} className="grid gap-2">
                        <p className="text-sm font-semibold">{group.title}</p>
                        <Table aria-label={`Colori di stato: ${group.title}`} className="bg-card">
                            <TableBody>
                                {group.legend.map((item, index) => (
                                    <TableRow key={item.key} data-status-color={colors[item.key]}>
                                        <TableCell className="w-12 align-middle" data-status-cell="">
                                            {index + 1}
                                        </TableCell>
                                        <TableCell className="whitespace-normal">
                                            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                                                <span>{item.label}</span>
                                                <SwatchPicker
                                                    label={item.label}
                                                    value={colors[item.key]}
                                                    disabled={!canEdit || isSaving}
                                                    onChange={(color) => handleChange(item.key, color)}
                                                />
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                ))}
            </div>
        </SettingsCard>
    );
};

export default StatusColorsCard;
