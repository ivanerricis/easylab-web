/**
 * La pagina a cui appartiene un percorso. I tab della scheda cliente (`/clients/3/interventions`)
 * cambiano l'indirizzo ma restano la stessa pagina: con il percorso intero come `key` del confine
 * d'errore, ogni clic su un tab smontava e rimontava la scheda, che ricaricava cliente, report,
 * interventi, contratti e dispositivi e spostava il focus come a un cambio di pagina.
 */
export const pageKeyOf = (pathname: string) =>
    pathname.replace(/^(\/clients\/[^/]+)\/(?:interventions|contracts|devices|files)\/?$/, "$1");
