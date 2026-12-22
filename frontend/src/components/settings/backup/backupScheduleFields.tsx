import { Link } from "react-router-dom";
import { Input } from "@/components/ui/input";
import TimeField from "@/components/time-field";
import FormField, { FieldError } from "@/components/form-field";
import DetailItem, { DetailGrid } from "@/components/detail-item";
import {
    SettingsField,
    SettingsFieldRow,
    SettingsGroup,
    SettingsSwitchRow,
    SettingsReservedSpace,
} from "@/components/settings/settingsUi";
import SegmentedControl from "@/components/segmented-control";
import { fieldErrorAria, fieldProps } from "@/lib/formField";
import { cn } from "@/lib/utils";
import type { BackupSettingsInput } from "@/lib/api/settings";
import type { BackupPanel } from "./useBackupPanel";

const scheduleModeOptions = [
    { value: "days", label: "A giorni" },
    { value: "hours", label: "A ore" },
] as const;

// Da lunedì, come il calendario dell'app; il valore è quello di `Date.getDay()` (0 domenica).
const weekdayOptions = [
    { value: 1, short: "Lun", name: "Lunedì" },
    { value: 2, short: "Mar", name: "Martedì" },
    { value: 3, short: "Mer", name: "Mercoledì" },
    { value: 4, short: "Gio", name: "Giovedì" },
    { value: 5, short: "Ven", name: "Venerdì" },
    { value: 6, short: "Sab", name: "Sabato" },
    { value: 0, short: "Dom", name: "Domenica" },
];

const timePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Gli orari che ne escono, scritti per esteso ("alle 08:00, 10:00, ..."): con intervallo e fascia
 * non è ovvio se l'ultimo orario cade dentro o no. Stesso calcolo del server (`listHourlyRunTimes`).
 */
const describeHourlyRuns = ({ intervalHours, windowStart, windowEnd }: BackupSettingsInput) => {
    if (!timePattern.test(windowStart) || !timePattern.test(windowEnd) || !(intervalHours >= 1)) {
        return "";
    }

    const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    const times: string[] = [];

    for (let minute = toMinutes(windowStart); minute <= toMinutes(windowEnd); minute += intervalHours * 60) {
        times.push(`${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`);
    }

    if (times.length === 0) {
        return "";
    }

    return `${times.length === 1 ? "Un backup al giorno" : `${times.length} backup al giorno`}, alle ${times.join(", ")}.`;
};

const BackupScheduleFields = ({ panel }: { panel: BackupPanel }) => {
    const { formValues, changeFormValues, errors, emailConfigured } = panel;

    return (
        <SettingsGroup id="search-backup-schedule" title="Pianificazione">
            <SettingsSwitchRow
                id="autoEnabled"
                label="Backup automatico"
                checked={formValues.autoEnabled}
                onCheckedChange={(autoEnabled) => changeFormValues({ autoEnabled })}
            />

            <SettingsReservedSpace shown={formValues.autoEnabled}>
                <>
                    <div className="grid gap-2">
                        <span aria-hidden="true" className="text-sm font-medium">
                            Frequenza
                        </span>
                        <SegmentedControl
                            id="scheduleMode"
                            aria-label="Frequenza"
                            value={formValues.scheduleMode}
                            options={scheduleModeOptions}
                            onChange={(scheduleMode) => changeFormValues({ scheduleMode })}
                            className="w-full @lg:w-auto @lg:justify-self-start"
                        />
                    </div>

                    {/* Le etichette restano piccole come nel resto delle Impostazioni (`FormField` di serie le
                            fa `text-lg`, la misura dei dialoghi). `contents` toglie il contenitore di
                            `FormField`: etichetta e blocco controllo+errore diventano le due righe di
                            `SettingsField`, che le allinea con il campo accanto (subgrid); con un contenitore
                            in mezzo l'allineamento si perderebbe. */}
                    {formValues.scheduleMode === "days" ? (
                        <SettingsFieldRow>
                            <SettingsField>
                                <FormField
                                    id="frequencyDays"
                                    label="Ogni quanti giorni"
                                    error={errors.frequencyDays}
                                    className="contents"
                                    labelSize="sm"
                                    groupControlAndError
                                >
                                    <Input
                                        {...fieldProps("frequencyDays", { error: errors.frequencyDays })}
                                        type="number"
                                        min={1}
                                        max={365}
                                        value={formValues.frequencyDays}
                                        onChange={(event) =>
                                            changeFormValues({ frequencyDays: Number(event.target.value) })
                                        }
                                    />
                                </FormField>
                            </SettingsField>

                            <SettingsField>
                                <FormField
                                    id="runAt"
                                    label="Orario"
                                    error={errors.runAt}
                                    className="contents"
                                    labelSize="sm"
                                    groupControlAndError
                                >
                                    <TimeField
                                        id="runAt"
                                        {...fieldErrorAria("runAt", errors.runAt)}
                                        value={formValues.runAt}
                                        // Un backup non ha bisogno del quarto d'ora: mezz'ore, scrivibile a mano.
                                        step={30}
                                        onValueChange={(runAt) => changeFormValues({ runAt })}
                                    />
                                </FormField>
                            </SettingsField>
                        </SettingsFieldRow>
                    ) : (
                        <>
                            <div className="grid gap-2">
                                <span id="weekdays-label" className="text-sm font-medium">
                                    Giorni
                                </span>
                                <div
                                    id="weekdays"
                                    role="group"
                                    aria-labelledby="weekdays-label"
                                    {...fieldErrorAria("weekdays", errors.weekdays)}
                                    className="grid grid-cols-7 gap-1 @lg:w-fit"
                                >
                                    {weekdayOptions.map((day) => {
                                        const selected = formValues.weekdays.includes(day.value);

                                        return (
                                            <button
                                                key={day.value}
                                                type="button"
                                                aria-pressed={selected}
                                                aria-label={day.name}
                                                onClick={() =>
                                                    changeFormValues({
                                                        weekdays: selected
                                                            ? formValues.weekdays.filter((value) => value !== day.value)
                                                            : [...formValues.weekdays, day.value].sort((a, b) => a - b),
                                                    })
                                                }
                                                className={cn(
                                                    "inline-flex min-w-0 cursor-pointer items-center justify-center rounded-md border border-border bg-card px-1 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed @lg:min-w-11 @lg:px-2",
                                                    selected &&
                                                        "border-primary bg-primary text-primary-foreground hover:bg-primary"
                                                )}
                                            >
                                                {day.short}
                                            </button>
                                        );
                                    })}
                                </div>
                                <FieldError id="weekdays" error={errors.weekdays} />
                            </div>

                            <SettingsFieldRow className="@lg:grid-cols-3">
                                <SettingsField>
                                    <FormField
                                        id="intervalHours"
                                        label="Ogni quante ore"
                                        error={errors.intervalHours}
                                        className="contents"
                                        labelSize="sm"
                                        groupControlAndError
                                    >
                                        <Input
                                            {...fieldProps("intervalHours", { error: errors.intervalHours })}
                                            type="number"
                                            min={1}
                                            max={12}
                                            value={formValues.intervalHours}
                                            onChange={(event) =>
                                                changeFormValues({ intervalHours: Number(event.target.value) })
                                            }
                                        />
                                    </FormField>
                                </SettingsField>

                                <SettingsField>
                                    <FormField
                                        id="windowStart"
                                        label="Dalle"
                                        error={errors.windowStart}
                                        className="contents"
                                        labelSize="sm"
                                        groupControlAndError
                                    >
                                        <TimeField
                                            id="windowStart"
                                            {...fieldErrorAria("windowStart", errors.windowStart)}
                                            value={formValues.windowStart}
                                            step={30}
                                            onValueChange={(windowStart) => changeFormValues({ windowStart })}
                                        />
                                    </FormField>
                                </SettingsField>

                                <SettingsField>
                                    <FormField
                                        id="windowEnd"
                                        label="Alle"
                                        error={errors.windowEnd}
                                        className="contents"
                                        labelSize="sm"
                                        groupControlAndError
                                    >
                                        <TimeField
                                            id="windowEnd"
                                            {...fieldErrorAria("windowEnd", errors.windowEnd)}
                                            value={formValues.windowEnd}
                                            step={30}
                                            onValueChange={(windowEnd) => changeFormValues({ windowEnd })}
                                        />
                                    </FormField>
                                </SettingsField>
                            </SettingsFieldRow>

                            <p className="text-xs text-muted-foreground">{describeHourlyRuns(formValues)}</p>
                        </>
                    )}
                </>
            </SettingsReservedSpace>

            <FormField
                id="maxBackupsToKeep"
                label="Giorni di backup da mantenere"
                error={errors.maxBackupsToKeep}
                className="gap-2"
                labelSize="sm"
                groupControlAndError
                description="Si tengono tutti i backup delle ultime 48 ore e, prima, l'ultimo di ogni giorno fino a questo numero di giorni. I più vecchi vengono eliminati a ogni nuovo backup, sul server e sul NAS."
            >
                <Input
                    {...fieldProps("maxBackupsToKeep", { error: errors.maxBackupsToKeep })}
                    type="number"
                    min={1}
                    max={365}
                    value={formValues.maxBackupsToKeep}
                    onChange={(event) => changeFormValues({ maxBackupsToKeep: Number(event.target.value) })}
                />
            </FormField>

            {/* L'avviso riguarda solo il dump automatico: spento quello, non c'è niente da avvisare. */}
            <SettingsReservedSpace shown={formValues.autoEnabled}>
                <div className="relative grid gap-2">
                    {/* Senza email configurata l'avviso non si può accendere, ma deve potersi spegnere:
                            se era stato salvato acceso e poi l'invio email è stato disattivato, la casella
                            restava spuntata e bloccata, e il salvataggio rifiutato per un errore che non
                            si poteva correggere. Spenta, si blocca. */}
                    <SettingsSwitchRow
                        id="notifyEmailOnFailure"
                        {...fieldErrorAria("notifyEmailOnFailure", errors.notifyEmailOnFailure)}
                        label="Email se il backup automatico non riesce"
                        checked={formValues.notifyEmailOnFailure}
                        disabled={!emailConfigured && !formValues.notifyEmailOnFailure}
                        onCheckedChange={(notifyEmailOnFailure) => changeFormValues({ notifyEmailOnFailure })}
                    />
                    <FieldError id="notifyEmailOnFailure" error={errors.notifyEmailOnFailure} />
                    <p className="text-xs text-muted-foreground">
                        {emailConfigured ? (
                            // Come il server (`alertEmail.ts`): l'email per gli avvisi tecnici, o quella
                            // dell'azienda se è vuota.
                            <>
                                L&apos;avviso va all&apos;email per gli avvisi tecnici (sezione Email) o, se manca,
                                all&apos;email dell&apos;azienda.
                            </>
                        ) : (
                            <>
                                Configura prima l&apos;invio email nella sezione{" "}
                                <Link to="/settings?section=email" className="underline underline-offset-2">
                                    Email
                                </Link>{" "}
                                per attivare questo avviso.
                            </>
                        )}
                    </p>
                </div>
            </SettingsReservedSpace>

            <div className="grid gap-1">
                <DetailGrid layout="rows">
                    <DetailItem
                        label="Cartella dump sul server"
                        value={<span className="font-mono break-all">{panel.outputDir || "-"}</span>}
                    />
                </DetailGrid>
                <p className="text-xs text-muted-foreground">
                    Definita dalla configurazione del compose/.env, non modificabile da qui.
                </p>
            </div>
        </SettingsGroup>
    );
};

export default BackupScheduleFields;
