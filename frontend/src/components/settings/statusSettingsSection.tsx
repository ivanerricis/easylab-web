import StatusColorsCard from "@/components/settings/statusColorsCard";
import { SettingsSection } from "@/components/settings/settingsUi";

/**
 * I colori di stato di interventi e contratti. Stavano in Tema, fra le preferenze personali, ma
 * valgono per tutti e li cambia solo l'amministratore: qui, fra le impostazioni del laboratorio.
 * Gli altri utenti la vedono in sola lettura (vedi `StatusColorsCard`).
 */
const StatusSettingsSection = () => (
    <SettingsSection>
        <StatusColorsCard />
    </SettingsSection>
);

export default StatusSettingsSection;
