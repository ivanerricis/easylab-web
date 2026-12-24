const tails = new Map<string, Promise<unknown>>();

/**
 * Esegue `task` da solo fra quelli con la stessa chiave: il successivo parte quando il precedente è
 * finito, riuscito o no. Per chi legge, controlla e poi scrive in query separate. Basta in memoria
 * perché il backend è un processo solo (come `backupLock.ts`); una transazione terrebbe occupata una
 * connessione mentre i controlli ne chiedono altre al pool.
 */
export const runExclusive = <T>(key: string, task: () => Promise<T>): Promise<T> => {
    const previous = tails.get(key) ?? Promise.resolve();
    const result = previous.then(task, task);
    // La coda non deve propagare l'errore: lo riceve chi ha chiamato.
    const tail = result.then(
        () => {},
        () => {}
    );

    tails.set(key, tail);
    void tail.then(() => {
        if (tails.get(key) === tail) {
            tails.delete(key);
        }
    });

    return result;
};
