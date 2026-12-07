import type { Request } from "express";

/**
 * IP reale del client, usato dal limitatore dei tentativi di login.
 *
 * `req.ip` da solo non basta una volta esposti su internet: Express lo ricava da
 * `X-Forwarded-For`, un header che chiunque può inviare. Con `trust proxy` impostato a
 * `true` Express si fidava di tutta la catena e prendeva l'entry più a sinistra, quindi
 * bastava mandare un `X-Forwarded-For` diverso a ogni tentativo per avere login illimitati.
 *
 * Il backend non si fida di nessuno: l'unico punto di fiducia è nginx del frontend, che scrive
 * `CF-Connecting-IP` verso il backend in ogni modalità di accesso e dalla fonte giusta
 * (frontend/nginx.conf, frontend/nginx-proxy.conf.template):
 *
 * - Cloudflare Tunnel (la modalità di sempre, porta 80): il traffico pubblico arriva
 *   esclusivamente da cloudflared — non ci sono port forward né porte pubblicate — e
 *   Cloudflare *sovrascrive* `CF-Connecting-IP` con l'IP reale del client, scartando
 *   qualunque valore inviato dal chiamante. nginx lo passa com'è.
 * - Accesso d'emergenza dalla LAN (porta 8080): nginx sostituisce l'header con l'indirizzo
 *   che vede davvero.
 * - Reverse proxy dell'utente o Caddy incluso (porta 8081): nginx si fida di `X-Forwarded-For`
 *   solo se la connessione arriva da `TRUSTED_PROXY` (modulo `real_ip`), e scrive l'header con
 *   l'indirizzo così ricavato. Da chiunque altro l'`X-Forwarded-For` è ignorato.
 *
 * In tutti i casi non esiste un percorso per raggiungere il backend scavalcando nginx, quindi
 * l'header non è falsificabile da chi apre una connessione. La porta 80 (che si fida
 * dell'header di Cloudflare) non si pubblica mai fuori dalla modalità Cloudflare.
 */
export const getClientIp = (req: Request): string => {
    const cloudflareIp = req.get("cf-connecting-ip")?.trim();

    if (cloudflareIp) {
        return cloudflareIp;
    }

    return req.ip ?? "unknown";
};
