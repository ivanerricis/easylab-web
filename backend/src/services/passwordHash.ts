import crypto from "node:crypto";

const scryptKeyLength = 64;

export const hashPassword = (password: string): Promise<string> =>
    new Promise((resolve, reject) => {
        const salt = crypto.randomBytes(16).toString("hex");
        crypto.scrypt(password, salt, scryptKeyLength, (error, derivedKey) => {
            if (error) {
                reject(error);
                return;
            }
            resolve(`${salt}:${derivedKey.toString("hex")}`);
        });
    });

export const verifyPassword = (password: string, storedHash: string): Promise<boolean> =>
    new Promise((resolve, reject) => {
        const [salt, hashHex] = storedHash.split(":");
        if (!salt || !hashHex) {
            resolve(false);
            return;
        }

        crypto.scrypt(password, salt, scryptKeyLength, (error, derivedKey) => {
            if (error) {
                reject(error);
                return;
            }
            const expected = Buffer.from(hashHex, "hex");
            resolve(expected.length === derivedKey.length && crypto.timingSafeEqual(expected, derivedKey));
        });
    });

// Hash "esca" usato quando lo username non esiste, per far girare comunque scrypt e non
// rivelare quali username esistono tramite il tempo di risposta del login.
let cachedDummyPasswordHash: Promise<string> | null = null;

export const getDummyPasswordHash = (): Promise<string> => {
    if (!cachedDummyPasswordHash) {
        cachedDummyPasswordHash = hashPassword(crypto.randomBytes(32).toString("hex"));
    }
    return cachedDummyPasswordHash;
};
