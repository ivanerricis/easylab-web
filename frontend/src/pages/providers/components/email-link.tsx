/**
 * L'email del fornitore come link `mailto:`, con lo stile di `PhoneLink`. Sta qui e non in
 * `table-cells` perché per ora serve solo ai fornitori. `break-all`: gli indirizzi lunghi non
 * devono allargare la scheda su mobile.
 */
const EmailLink = ({ value }: { value: string }) => (
    <a href={`mailto:${value}`} className="break-all underline underline-offset-4">
        {value}
    </a>
);

export default EmailLink;
