/** Il collegamento che chiama un numero: `tel:` vuole solo cifre e il «+». */
export const formatPhoneHref = (value: string) => `tel:${value.replace(/[^\d+]/g, "")}`;
