// Una sola scheda del browser può fare da banditore per modalità.
export async function acquireHostLock(mode: "color" | "multi"): Promise<() => void> {
  if (!navigator.locks) throw Error("Per fare da banditore usa una versione aggiornata di Chrome, Edge o Safari.");
  return new Promise((resolve, reject) => {
    void navigator.locks.request("aem-banditore-" + mode, { ifAvailable: true }, lock => {
      if (!lock) {
        reject(Error("Il banditore è già aperto in un'altra scheda. Chiudila prima di riprendere la partita."));
        return;
      }
      return new Promise<void>(release => resolve(release));
    }).catch(reject);
  });
}
