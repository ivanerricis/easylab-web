import ContractFormSection from "@/components/dialogs/contract-form-section";
import EuroInput from "@/components/euro-input";
import FormField from "@/components/form-field";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ContractFieldErrors, ContractFormField, CustomPackageFormState } from "@/lib/contractForm";
import {
    coveredTypesOptionValue,
    coveredTypesOptions,
    formatPackagePriority,
    labHoursNote,
    packagePriorityOptions,
} from "@/lib/contracts";
import { fieldErrorAria } from "@/lib/formField";

type Props = {
    custom: CustomPackageFormState;
    errors: ContractFieldErrors;
    /** `field` è il campo del modulo a cui togliere l'errore. */
    onChange: (patch: Partial<CustomPackageFormState>, field?: ContractFormField) => void;
};

/** Ore, prezzo, priorità, interventi coperti e tipologia di un pacchetto «Personalizzato». */
const CustomPackageFields = ({ custom, errors, onChange }: Props) => (
    // Su desktop una griglia regolare di campi della stessa altezza (etichetta più un controllo su
    // una riga): ore, prezzo e priorità sopra; interventi coperti e tipologia (larga) sotto.
    // `items-start` come nelle griglie dell'intervento: accanto a un campo con la nota sotto, gli altri
    // venivano stirati e lo spazio finiva fra etichetta e controllo. La prima colonna è più larga
    // perché «Da remoto, dal cliente e in laboratorio» ci stia intero anche a 1024px.
    <ContractFormSection
        title="Pacchetto personalizzato"
        className="items-start sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr] [&>h3]:col-span-full"
    >
        <FormField
            id="customHours"
            label="Ore incluse"
            className="gap-1"
            error={errors.customHours}
            groupControlAndError
            // L'errore dice la stessa cosa e le si sovrappone: la nota sparisce ma tiene il posto.
            description={
                <span className={errors.customHours ? "invisible" : undefined}>
                    Obbligatorie se non sono illimitate.
                </span>
            }
        >
            {/* «Ore illimitate» accanto alla casella e non sotto: sotto la copriva il messaggio d'errore. */}
            <div className="flex items-center gap-3">
                <Input
                    id="customHours"
                    {...fieldErrorAria("customHours", errors.customHours)}
                    className="min-w-0 flex-1"
                    inputMode="numeric"
                    value={custom.unlimitedHours ? "" : custom.hours}
                    disabled={custom.unlimitedHours}
                    placeholder={custom.unlimitedHours ? "Illimitate" : "Es. 30"}
                    onChange={(event) => onChange({ hours: event.target.value }, "customHours")}
                />
                <label className="flex shrink-0 items-center gap-2 text-sm whitespace-nowrap">
                    <Checkbox
                        checked={custom.unlimitedHours}
                        onCheckedChange={(checked) => onChange({ unlimitedHours: checked === true }, "customHours")}
                    />
                    Illimitate
                </label>
            </div>
        </FormField>
        <FormField id="customPrice" label="Prezzo (IVA esclusa)" className="gap-1" required error={errors.customPrice}>
            <EuroInput
                id="customPrice"
                {...fieldErrorAria("customPrice", errors.customPrice)}
                value={custom.price}
                placeholder="0,00"
                onChange={(event) => onChange({ price: event.target.value }, "customPrice")}
            />
        </FormField>
        <FormField id="customPriority" label="Priorità d'intervento" className="gap-1">
            <Select value={custom.priority} onValueChange={(priority) => priority && onChange({ priority })}>
                <SelectTrigger id="customPriority" className="w-full">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {packagePriorityOptions.map((priority) => (
                        <SelectItem key={priority} value={String(priority)}>
                            {formatPackagePriority(priority)}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </FormField>
        <FormField
            id="customCoveredTypes"
            label="Interventi coperti"
            description={custom.coveredTypes.includes("lab") ? labHoursNote : undefined}
            className="gap-1"
            required
            error={errors.customCoveredTypes}
        >
            <Select
                value={coveredTypesOptionValue(custom.coveredTypes)}
                onValueChange={(value) => {
                    const option = coveredTypesOptions.find((item) => item.value === value);

                    if (option) {
                        onChange({ coveredTypes: option.types }, "customCoveredTypes");
                    }
                }}
            >
                <SelectTrigger
                    id="customCoveredTypes"
                    {...fieldErrorAria("customCoveredTypes", errors.customCoveredTypes)}
                    className="w-full"
                >
                    <SelectValue placeholder="Scegli gli interventi coperti" />
                </SelectTrigger>
                <SelectContent>
                    {coveredTypesOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                            {option.label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </FormField>
        <FormField id="customTypology" label="Tipologia" className="gap-1 sm:col-span-2">
            <Input
                id="customTypology"
                value={custom.typology}
                maxLength={500}
                placeholder="Es. Teleassistenza e interventi in laboratorio"
                onChange={(event) => onChange({ typology: event.target.value })}
            />
        </FormField>
    </ContractFormSection>
);

export default CustomPackageFields;
