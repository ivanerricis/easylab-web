import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsCard, SettingsSection, SettingsSwitchRow } from "@/components/settings/settingsUi";
import { useAuth } from "@/components/use-auth";
import { useContractListDefaults } from "@/hooks/useContractListDefaults";
import { useInterventionListDefaults } from "@/hooks/useInterventionListDefaults";
import { contractEffectiveStatusOptions, contractTypeOptions } from "@/lib/contracts";
import { allInterventionStates, interventionStateLabels } from "@/lib/interventionStates";
import { interventionTypeOptions } from "@/lib/interventions";
import {
    contractSortOptions,
    DEFAULT_CONTRACT_SORT_OPTION,
    type ContractSortOption,
    type ContractStatusFilter,
    type ContractTypeFilter,
} from "@/pages/contracts/components/types";
import {
    DEFAULT_INTERVENTION_SORT_OPTION,
    interventionSortOptions,
    type InterventionSortOption,
    type InterventionStatusFilter,
    type InterventionTypeFilter,
} from "@/pages/interventions/components/types";

// Radix `Select` non ammette il valore vuoto: «Come di serie» ha un valore suo, che nel salvataggio
// diventa «campo assente».
const factoryValue = "factory";

const selectClassName = "w-full sm:w-72";

/** Interventi: stato, tipo, ordine e «I miei interventi». */
const InterventionsDefaultsCard = () => {
    const { user } = useAuth();
    const { defaults, setDefaults } = useInterventionListDefaults();
    const hasCollaborator = Boolean(user?.collaboratorId);
    const hasAnyDefault = Object.keys(defaults).length > 0;

    const handleStatusChange = (value: string) =>
        setDefaults({ ...defaults, status: value === factoryValue ? undefined : (value as InterventionStatusFilter) });

    // «Tutti i tipi» e l'ordine di serie sono già quello che si ha senza scelta: non si salvano, così il
    // valore sul server resta vuoto finché l'utente non sceglie davvero qualcosa di diverso.
    const handleTypeChange = (value: string) =>
        setDefaults({ ...defaults, type: value === "all" ? undefined : (value as InterventionTypeFilter) });

    const handleSortChange = (value: string) =>
        setDefaults({
            ...defaults,
            sort: value === DEFAULT_INTERVENTION_SORT_OPTION ? undefined : (value as InterventionSortOption),
        });

    return (
        <>
            <SettingsCard
                id="search-list-interventions"
                title="Interventi"
                description="I filtri con cui si apre l'elenco Interventi. «Azzera» e i collegamenti senza filtri tornano a questi valori; un collegamento con i suoi filtri (come le card della dashboard) vince sempre."
                keepDescriptionOnMobile
                action={
                    <Button type="button" variant="outline" disabled={!hasAnyDefault} onClick={() => setDefaults({})}>
                        <RotateCcw className="size-4" />
                        Ripristina predefiniti
                    </Button>
                }
            >
                <div className="grid gap-2">
                    <Label htmlFor="listDefaultStatus">Stato</Label>
                    <Select value={defaults.status ?? factoryValue} onValueChange={handleStatusChange}>
                        <SelectTrigger id="listDefaultStatus" className={selectClassName}>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={factoryValue}>Come di serie</SelectItem>
                            <SelectItem value="all">Tutti gli stati</SelectItem>
                            {allInterventionStates.map((state) => (
                                <SelectItem key={state} value={state}>
                                    {interventionStateLabels[state]}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                        Come di serie: gli aperti per il laboratorio, tutti gli stati per il resto.
                    </p>
                </div>

                <div className="grid gap-2">
                    <Label htmlFor="listDefaultType">Tipo</Label>
                    <Select value={defaults.type ?? "all"} onValueChange={handleTypeChange}>
                        <SelectTrigger id="listDefaultType" className={selectClassName}>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">Tutti i tipi</SelectItem>
                            {interventionTypeOptions.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                    {option.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>

                <div className="grid gap-2">
                    <Label htmlFor="listDefaultSort">Ordine</Label>
                    <Select value={defaults.sort ?? DEFAULT_INTERVENTION_SORT_OPTION} onValueChange={handleSortChange}>
                        <SelectTrigger id="listDefaultSort" className={selectClassName}>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {interventionSortOptions.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                    {option.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>

                <SettingsSwitchRow
                    id="listDefaultMine"
                    label="Apri con I miei interventi"
                    hint={
                        hasCollaborator
                            ? "L'elenco parte con i soli interventi del collaboratore collegato al tuo account."
                            : "Il tuo account non ha un collaboratore collegato: un amministratore lo imposta in Utenti."
                    }
                    checked={hasCollaborator && defaults.mine === true}
                    disabled={!hasCollaborator}
                    onCheckedChange={(checked) => setDefaults({ ...defaults, mine: checked ? true : undefined })}
                />
            </SettingsCard>
        </>
    );
};

/** Contratti: tipo, stato e ordine. Per tipo e stato «Tutti» è già il valore di serie. */
const ContractsDefaultsCard = () => {
    const { defaults, setDefaults } = useContractListDefaults();
    const hasAnyDefault = Object.keys(defaults).length > 0;

    return (
        <SettingsCard
            id="search-list-contracts"
            title="Contratti"
            description="I filtri con cui si apre l'elenco Contratti. Un collegamento con i suoi filtri vince sempre."
            keepDescriptionOnMobile
            action={
                <Button type="button" variant="outline" disabled={!hasAnyDefault} onClick={() => setDefaults({})}>
                    <RotateCcw className="size-4" />
                    Ripristina predefiniti
                </Button>
            }
        >
            <div className="grid gap-2">
                <Label htmlFor="contractDefaultType">Tipo</Label>
                <Select
                    value={defaults.type ?? "all"}
                    onValueChange={(value) =>
                        setDefaults({
                            ...defaults,
                            type: value === "all" ? undefined : (value as ContractTypeFilter),
                        })
                    }
                >
                    <SelectTrigger id="contractDefaultType" className={selectClassName}>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">Tutti i tipi</SelectItem>
                        {contractTypeOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                                {option.label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>

            <div className="grid gap-2">
                <Label htmlFor="contractDefaultStatus">Stato</Label>
                <Select
                    value={defaults.status ?? "all"}
                    onValueChange={(value) =>
                        setDefaults({
                            ...defaults,
                            status: value === "all" ? undefined : (value as ContractStatusFilter),
                        })
                    }
                >
                    <SelectTrigger id="contractDefaultStatus" className={selectClassName}>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">Tutti gli stati</SelectItem>
                        {contractEffectiveStatusOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                                {option.label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>

            <div className="grid gap-2">
                <Label htmlFor="contractDefaultSort">Ordine</Label>
                <Select
                    value={defaults.sort ?? DEFAULT_CONTRACT_SORT_OPTION}
                    onValueChange={(value) =>
                        setDefaults({
                            ...defaults,
                            sort: value === DEFAULT_CONTRACT_SORT_OPTION ? undefined : (value as ContractSortOption),
                        })
                    }
                >
                    <SelectTrigger id="contractDefaultSort" className={selectClassName}>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {contractSortOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                                {option.label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
        </SettingsCard>
    );
};

/**
 * Con quali filtri si aprono gli elenchi: una card per elenco. Le scelte si salvano subito,
 * come in Tema, e viaggiano con l'account (`preferencesSync`).
 */
const ListsSettingsSection = () => (
    <SettingsSection>
        <InterventionsDefaultsCard />
        <ContractsDefaultsCard />
    </SettingsSection>
);

export default ListsSettingsSection;
