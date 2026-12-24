import type { KeyboardEvent } from "react";

const steps: Partial<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * Da mettere sull'`onKeyDown` di un `role="radiogroup"` fatto di pulsanti: le frecce scelgono la voce
 * accanto e ci portano il focus, saltando quelle spente, come nei radio nativi. La scelta passa dal
 * clic del pulsante, così ogni gruppo la descrive in un posto solo.
 */
export const handleRadioGroupKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = steps[event.key];

    if (step === undefined || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
        return;
    }

    const radios = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not(:disabled)')];
    const index = radios.findIndex((radio) => radio === event.target);

    if (index === -1) {
        return;
    }

    event.preventDefault();
    const next = radios[(index + step + radios.length) % radios.length];

    next.click();
    next.focus();
};

/** Un solo Tab per gruppo: si entra sulla voce scelta o, se non ce n'è una, sulla prima. */
export const radioTabIndex = (isSelected: boolean, hasSelection: boolean, index: number) =>
    isSelected || (!hasSelection && index === 0) ? 0 : -1;
