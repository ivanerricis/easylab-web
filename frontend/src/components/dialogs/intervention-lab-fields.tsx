import CreateDeviceDialog from "@/components/dialogs/create/createDeviceDialog";
import CreateIssueDialog from "@/components/dialogs/create/createIssueDialog";
import FormField from "@/components/form-field";
import FormSection, { tintedSectionClassName } from "@/components/dialogs/form-section";
import EuroInput from "@/components/euro-input";
import InputWithAdd from "@/components/inputWithAdd";
import OptionSelector from "@/components/option-selector";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { createDevice, createIssue, getApiErrorMessage, listDevices, listIssues, listTechnicians } from "@/lib/api";
import { fieldErrorAria, fieldErrorId, fieldProps } from "@/lib/formField";
import type { InterventionFieldErrors, InterventionFormState } from "@/lib/interventionForm";
import { isCatchAllIssue } from "@/lib/issues";
import { formatPersonName } from "@/lib/people";
import { cn } from "@/lib/utils";
import type { TechnicianDto } from "@/types/dtos";
import { Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

/**
 * Le parti del modulo che solo un intervento in laboratorio ha: «Accettazione», «Avanzamento» e
 * «Tecnico esterno». Sono le sezioni dei vecchi dialoghi del report, portate dentro i moduli degli
 * interventi (`intervention-form-fields.tsx`); i dialoghi di creazione e modifica le usano così come sono.
 * Ogni sezione carica da sé il catalogo che le serve, solo quando il tipo è «laboratorio» e la sezione
 * compare: gli altri tipi non fanno richieste in più.
 */
type LabFieldsProps = {
    values: InterventionFormState;
    errors: InterventionFieldErrors;
    onChange: (patch: Partial<InterventionFormState>) => void;
};

/** Il valore del menu per «nessun tecnico»: Radix non ammette una voce con valore vuoto. */
const noTechnicianValue = "none";

/** Le due risposte dei campi Sì/No (alimentatore, backup): senza voce preselezionata il valore parte a `null`. */
const yesNoOptions = [
    { value: true, label: "Sì" },
    { value: false, label: "No" },
];

/** Le spunte dell'avanzamento: il cliente è stato avvisato, ha ritirato il dispositivo. */
const progressOptions = [
    { id: "alerted", label: "Avvisato" },
    { id: "pickedUp", label: "Ritirato" },
] as const;

/** L'id di una voce di catalogo dal testo scritto: prima il nome esatto, poi senza badare alle maiuscole. */
const findCatalogId = (idByName: Map<string, number>, text: string): string => {
    const trimmed = text.trim();
    const exact = idByName.get(trimmed);

    if (exact != null) {
        return String(exact);
    }

    const lower = trimmed.toLowerCase();

    for (const [name, id] of idByName) {
        if (name.toLowerCase() === lower) {
            return String(id);
        }
    }

    return "";
};

/**
 * Accettazione: dispositivo e difetto dal catalogo (con «+» per aggiungerne uno), il problema scritto a mano
 * solo con il difetto «Altro» (è ciò che il cliente legge sulla ricevuta), la password di sblocco,
 * alimentatore e backup dati.
 */
export const InterventionLabAcceptanceSection = ({ values, errors, onChange }: LabFieldsProps) => {
    // Un solo stato per catalogo: nome → id, e i suggerimenti sono le sue chiavi. `Map` e non un oggetto
    // perché tiene l'ordine d'inserimento anche per i nomi fatti di sole cifre.
    const [deviceIdByName, setDeviceIdByName] = useState<Map<string, number>>(() => new Map());
    const [issueIdByName, setIssueIdByName] = useState<Map<string, number>>(() => new Map());
    const deviceOptions = useMemo(() => [...deviceIdByName.keys()], [deviceIdByName]);
    const issueOptions = useMemo(() => [...issueIdByName.keys()], [issueIdByName]);
    const [isCreateDeviceDialogOpen, setIsCreateDeviceDialogOpen] = useState(false);
    const [isCreateIssueDialogOpen, setIsCreateIssueDialogOpen] = useState(false);

    useEffect(() => {
        let cancelled = false;

        const loadOptions = async () => {
            try {
                const [devices, issues] = await Promise.all([listDevices(), listIssues()]);

                if (!cancelled) {
                    setDeviceIdByName(new Map(devices.map((device) => [device.name, device.id])));
                    setIssueIdByName(new Map(issues.map((issue) => [issue.description, issue.id])));
                }
            } catch (error) {
                if (!cancelled) {
                    toast.error(getApiErrorMessage(error, "Impossibile caricare i suggerimenti"));
                }
            }
        };

        void loadOptions();

        return () => {
            cancelled = true;
        };
    }, []);

    /** Una voce di catalogo appena creata: entra fra i suggerimenti con il nome che le dà il server, ed è scelta. */
    const selectCreatedDevice = (device: { id: number; name: string }) => {
        setDeviceIdByName((prev) => new Map(prev).set(device.name, device.id));
        onChange({ device: device.name, deviceId: String(device.id) });
    };
    const selectCreatedIssue = (issue: { id: number; description: string }) => {
        setIssueIdByName((prev) => new Map(prev).set(issue.description, issue.id));
        onChange({ issue: issue.description, issueId: String(issue.id) });
    };

    return (
        <FormSection title="Accettazione">
            {/* `items-start` in tutte le griglie di campi: vedi `InterventionDetailsSection`. */}
            <div className="grid items-start gap-x-4 gap-y-3 lg:grid-cols-2">
                <FormField
                    id="deviceId"
                    labelSize="sm"
                    label="Dispositivo"
                    className="gap-1"
                    required
                    error={errors.deviceId}
                >
                    <div className="flex">
                        <InputWithAdd
                            id="deviceId"
                            {...fieldErrorAria("deviceId", errors.deviceId)}
                            placeholder="Es. iPhone 13"
                            inputClassName="rounded-r-none"
                            value={values.device}
                            options={deviceOptions}
                            onCreate={async (value: string) => {
                                selectCreatedDevice(await createDevice({ name: value }));
                            }}
                            onChange={(device: string) =>
                                onChange({ device, deviceId: findCatalogId(deviceIdByName, device) })
                            }
                            required
                        />
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon-lg"
                                    className="rounded-l-none border-l-0!"
                                    onClick={() => setIsCreateDeviceDialogOpen(true)}
                                    aria-label="Crea nuovo dispositivo"
                                >
                                    <Plus className="size-5" />
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent>Crea nuovo dispositivo</TooltipContent>
                        </Tooltip>
                    </div>
                </FormField>

                <FormField id="password" label="Password sblocco" labelSize="sm" className="gap-1">
                    <Input
                        id="password"
                        placeholder="Password dispositivo"
                        value={values.password}
                        onChange={(event) => onChange({ password: event.target.value })}
                    />
                </FormField>

                <FormField
                    id="issueId"
                    labelSize="sm"
                    label="Difetto"
                    className="gap-1 lg:col-span-2"
                    required
                    error={errors.issueId}
                >
                    <div className="flex">
                        <InputWithAdd
                            id="issueId"
                            {...fieldErrorAria("issueId", errors.issueId)}
                            placeholder="Cerca il difetto"
                            inputClassName="rounded-r-none"
                            value={values.issue}
                            options={issueOptions}
                            showAllOnFocus
                            onCreate={async (value: string) => {
                                selectCreatedIssue(await createIssue({ description: value }));
                            }}
                            onChange={(issue: string) =>
                                onChange({ issue, issueId: findCatalogId(issueIdByName, issue) })
                            }
                            required
                        />
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon-lg"
                                    className="rounded-l-none border-l-0!"
                                    onClick={() => setIsCreateIssueDialogOpen(true)}
                                    aria-label="Crea nuovo difetto"
                                >
                                    <Plus className="size-5" />
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent>Crea nuovo difetto</TooltipContent>
                        </Tooltip>
                    </div>
                </FormField>

                {/*
                    Solo con «Altro»: è il caso in cui l'etichetta del catalogo non dice niente al
                    cliente, e quello che si scrive qui è ciò che compare sulla ricevuta sotto
                    «Problema riscontrato». Con qualunque altro difetto la casella non serve e non compare.
                */}
                {isCatchAllIssue(values.issue) ? (
                    <FormField
                        id="problem"
                        labelSize="sm"
                        label="Problema riscontrato"
                        className="gap-1 lg:col-span-2"
                        required
                        error={errors.problem}
                    >
                        <Textarea
                            {...fieldProps("problem", { error: errors.problem })}
                            placeholder="Descrivi il problema: è quello che il cliente legge sulla ricevuta"
                            maxLength={255}
                            value={values.problem}
                            onChange={(event) => onChange({ problem: event.target.value })}
                        />
                    </FormField>
                ) : null}

                <FormField
                    id="charger"
                    labelSize="sm"
                    label="Alimentatore presente"
                    className="gap-1"
                    required
                    error={errors.charger}
                >
                    <OptionSelector
                        id="charger"
                        ariaLabel="Alimentatore presente"
                        orientation="segmented"
                        value={values.charger}
                        options={yesNoOptions}
                        invalid={Boolean(errors.charger)}
                        describedBy={errors.charger ? fieldErrorId("charger") : undefined}
                        onValueChange={(charger) => onChange({ charger })}
                    />
                </FormField>

                <FormField
                    id="dataBackup"
                    labelSize="sm"
                    label="Backup dati"
                    className="gap-1"
                    required
                    error={errors.dataBackup}
                >
                    <OptionSelector
                        id="dataBackup"
                        ariaLabel="Backup dati"
                        orientation="segmented"
                        value={values.dataBackup}
                        options={yesNoOptions}
                        invalid={Boolean(errors.dataBackup)}
                        describedBy={errors.dataBackup ? fieldErrorId("dataBackup") : undefined}
                        onValueChange={(dataBackup) => onChange({ dataBackup })}
                    />
                </FormField>
            </div>

            <CreateDeviceDialog
                open={isCreateDeviceDialogOpen}
                onOpenChange={setIsCreateDeviceDialogOpen}
                onSubmit={async (created) => {
                    selectCreatedDevice(await createDevice({ name: created.name.trim() }));
                }}
            />

            <CreateIssueDialog
                open={isCreateIssueDialogOpen}
                onOpenChange={setIsCreateIssueDialogOpen}
                onSubmit={async (created) => {
                    selectCreatedIssue(await createIssue({ description: created.description.trim() }));
                }}
            />
        </FormSection>
    );
};

/**
 * Una colonna di spunte: tutto il riquadro è l'etichetta, quindi tutto il riquadro è cliccabile
 * (prima lo era solo la scritta, e un clic sul bordo interno andava a vuoto).
 */
const CheckboxList = <TId extends string>({
    options,
    values,
    onChange,
    className,
}: {
    options: readonly { id: TId; label: string }[];
    values: Record<TId, boolean>;
    onChange: (id: TId, checked: boolean) => void;
    className?: string;
}) => (
    <div className={cn("grid gap-2", className)}>
        {options.map((option) => (
            <Label
                key={option.id}
                htmlFor={option.id}
                className="w-full cursor-pointer gap-3 rounded-md border border-primary/15 bg-background px-3 py-2 text-base transition-colors hover:bg-muted/60 has-[[aria-checked=true]]:border-primary/50 has-[[aria-checked=true]]:bg-primary/5"
            >
                <Checkbox
                    id={option.id}
                    className="size-5"
                    checked={values[option.id]}
                    onCheckedChange={(checked) => onChange(option.id, checked === true)}
                />
                {option.label}
            </Label>
        ))}
    </div>
);

/** Avanzamento: il cliente è stato avvisato, ha ritirato il dispositivo. */
export const InterventionLabProgressSection = ({
    values,
    onChange,
    className,
}: Pick<LabFieldsProps, "values" | "onChange"> & { className?: string }) => (
    <FormSection title="Avanzamento" className={className}>
        <CheckboxList
            options={progressOptions}
            values={values}
            onChange={(id, checked) => onChange({ [id]: checked })}
        />
    </FormSection>
);

/**
 * L'avanzamento senza riquadro, con le due spunte affiancate: dentro «Stato e pagamento» nella
 * creazione del laboratorio, dove un riquadro in più faceva scorrere il dialogo.
 */
export const InterventionLabProgressInlineFields = ({
    values,
    onChange,
}: Pick<LabFieldsProps, "values" | "onChange">) => (
    <div className="grid gap-1">
        <span className="text-sm font-medium">Avanzamento</span>
        <CheckboxList
            className="grid-cols-2"
            options={progressOptions}
            values={values}
            onChange={(id, checked) => onChange({ [id]: checked })}
        />
    </div>
);

/** Il riquadro tinto dell'avanzamento, a destra sotto lo stato (come `InterventionProgressSection`). */
export const InterventionLabProgressTintedSection = (props: Pick<LabFieldsProps, "values" | "onChange">) => (
    <InterventionLabProgressSection {...props} className={tintedSectionClassName} />
);

/** Tecnico esterno: a chi è affidato il lavoro e quanto costa (il compenso entra nel totale e in cassa). */
export const InterventionLabTechnicianSection = ({ values, errors, onChange }: LabFieldsProps) => {
    const [technicians, setTechnicians] = useState<TechnicianDto[]>([]);

    useEffect(() => {
        let cancelled = false;

        const loadTechnicians = async () => {
            try {
                const data = await listTechnicians();

                if (!cancelled) {
                    setTechnicians(data);
                }
            } catch (error) {
                if (!cancelled) {
                    toast.error(getApiErrorMessage(error, "Impossibile caricare i tecnici"));
                }
            }
        };

        void loadTechnicians();

        return () => {
            cancelled = true;
        };
    }, []);

    return (
        <FormSection title="Tecnico esterno">
            <div className="grid items-start gap-x-4 gap-y-3 sm:grid-cols-2">
                <FormField labelSize="sm" id="technicianId" label="Tecnico" className="gap-1">
                    <Select
                        value={values.technicianId || noTechnicianValue}
                        onValueChange={(value) => {
                            if (value === "") {
                                return;
                            }

                            onChange(
                                value === noTechnicianValue
                                    ? { technicianId: "", technicianPrice: "" }
                                    : { technicianId: value }
                            );
                        }}
                    >
                        <SelectTrigger id="technicianId" className="w-full">
                            <SelectValue placeholder="Nessun tecnico" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={noTechnicianValue}>Nessuno</SelectItem>
                            {technicians.map((technician) => (
                                <SelectItem key={technician.id} value={String(technician.id)}>
                                    {formatPersonName(technician)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </FormField>

                <FormField
                    labelSize="sm"
                    id="technicianPrice"
                    label="Prezzo lavoro tecnico"
                    className="gap-1"
                    error={errors.technicianPrice}
                >
                    <EuroInput
                        {...fieldProps("technicianPrice", { error: errors.technicianPrice })}
                        disabled={values.technicianId === ""}
                        value={values.technicianPrice}
                        onChange={(event) => onChange({ technicianPrice: event.target.value })}
                    />
                </FormField>
            </div>
        </FormSection>
    );
};
