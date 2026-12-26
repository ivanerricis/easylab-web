import { PhoneRowButton } from "@/components/phone/phone-row";
import PhoneSheet from "@/components/phone/phone-sheet";
import type { RowAction } from "@/components/row-actions";

type PhoneActionsSheetProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    description?: string;
    actions: RowAction[];
};

const isDestructive = (action: RowAction) => action.variant === "destructive";

/** Le azioni di una riga o di una scheda in un pannello dal basso, con quelle distruttive in fondo. */
const PhoneActionsSheet = ({ open, onOpenChange, title, description, actions }: PhoneActionsSheetProps) => (
    <PhoneSheet open={open} onOpenChange={onOpenChange} title={title} description={description}>
        {(closeThen) => (
            <div className="mt-3 divide-y">
                {[...actions.filter((action) => !isDestructive(action)), ...actions.filter(isDestructive)].map(
                    (action) => (
                        <PhoneRowButton
                            key={action.key}
                            icon={action.icon}
                            destructive={isDestructive(action)}
                            disabled={action.disabled}
                            onPointerEnter={action.onPointerEnter}
                            onClick={() => closeThen(action.onSelect)}
                        >
                            {action.label}
                        </PhoneRowButton>
                    )
                )}
            </div>
        )}
    </PhoneSheet>
);

export default PhoneActionsSheet;
