import type { UpdateBuildDto } from "@/lib/api";
import type { BusyGuardState } from "@/components/busy-guard-context";

// Stesso ordine delle fasi scritte da scripts/update-server.sh: vedi UpdatePhase in
// backend/src/services/updateManager.ts. Sta qui perché lo usano sia il pannello che lancia
// l'aggiornamento sia il poller di ogni altra scheda.
export const updatePhaseSteps = [
    { key: "verify", label: "Verifica della firma del commit" },
    { key: "backup", label: "Backup prima dell'aggiornamento" },
    { key: "code", label: "Aggiornamento del codice" },
    { key: "build", label: "Ricostruzione dei container" },
    { key: "cleanup", label: "Pulizia delle immagini vecchie" },
];

/**
 * La riga sotto l'elenco delle fasi mentre i container si ricostruiscono ("backend, passo 5 di
 * 9: RUN npm ci"). Solo nella fase `build` e solo se lo script dell'host ha scritto l'avanzamento:
 * altrimenti `undefined` e l'overlay resta quello di sempre.
 */
export const buildProgressDetail = (phase: string | null | undefined, build: UpdateBuildDto | null | undefined) =>
    phase === "build" && build
        ? `${build.service}, passo ${build.step} di ${build.total}${build.name ? `: ${build.name}` : ""}`
        : undefined;

/** L'avanzamento dentro la fase `build`, per far crescere la barra anche mentre si ricostruisce. */
export const buildProgress = (phase: string | null | undefined, build: UpdateBuildDto | null | undefined) =>
    phase === "build" && build && build.total > 0 ? { current: build.step, total: build.total } : undefined;

export const UPDATE_BUSY_TITLE = "Aggiornamento in corso...";
export const UPDATE_BUSY_NOTE =
    "Non chiudere o ricaricare la pagina: si ricarica da sola al termine. Durante il riavvio può non rispondere per qualche secondo, è normale.";

/** "Dalla 1.7.0 alla 1.8.0", o solo la versione di arrivo se quella installata non è nota. */
export const updateSubtitle = (from: string | null | undefined, to: string | null | undefined) =>
    from && to ? `Dalla ${from} alla ${to}` : to ? `Verso la ${to}` : undefined;

/**
 * La finestra dell'aggiornamento in corso, uguale nella scheda che l'ha lanciato e nelle altre
 * (useUpdateWatcher). `activeStepKey: null` = tutte le fasi fatte.
 */
export const updateBusyState = ({
    activeStepKey,
    build,
    subtitle,
}: {
    activeStepKey: string | null;
    build?: UpdateBuildDto | null;
    subtitle?: string;
}): BusyGuardState => ({
    kind: "update",
    title: UPDATE_BUSY_TITLE,
    subtitle,
    description: UPDATE_BUSY_NOTE,
    steps: updatePhaseSteps,
    activeStepKey,
    detail: activeStepKey ? buildProgressDetail(activeStepKey, build) : undefined,
    progress: activeStepKey ? buildProgress(activeStepKey, build) : undefined,
});
