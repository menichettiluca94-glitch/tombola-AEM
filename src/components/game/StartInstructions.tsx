"use client";
import { useEffect } from "react";
import { unlockAudio } from "@/lib/sound/audio";
import { THEME_LIST, applyThemeVars } from "@/lib/game/constants";
import { BookOpen } from "lucide-react";

export function StartInstructions({ mode, onStart, onBack }: { mode: "local" | "online" | "multi"; onStart: () => void; onBack: () => void }) {
  useEffect(() => {
    const theme = THEME_LIST.find(t => t.id === new URLSearchParams(location.search).get("theme"));
    if (theme) { document.documentElement.dataset.theme = theme.id; applyThemeVars(theme.id); }
  }, []);
  return <div role="dialog" aria-modal="true" aria-labelledby="start-rules" className="fixed inset-0 z-[11000] bg-black/80 flex items-center justify-center p-3">
    <section className="rounded-xl border-2 p-5 sm:p-8 w-full max-w-2xl max-h-[90dvh] overflow-y-auto space-y-4" style={{background:"var(--arcade-panel)",borderColor:"var(--arcade-gold)"}}>
      <h1 id="start-rules" className="font-display neon-gold text-lg flex items-center gap-2"><BookOpen className="w-6 h-6"/> {mode==="multi"?"TOMBOLA MULTICOLOR":"TOMBOLA COLORATA"}</h1>
      <h2 className="font-display neon-cyan text-sm">COME SI GIOCA</h2>
      {mode==="multi"?<ol className="list-decimal pl-5 space-y-2">
        <li>Il banditore crea la sala; i partecipanti entrano tramite QR e ricevono 15 numeri con colori casuali.</li>
        <li>Ogni estrazione contiene un numero e un colore. La cartella si aggiorna automaticamente.</li>
        <li>Numero corretto: 1 punto. Numero e colore corretti: 2 punti.</li>
        <li>Ambo, terno, quaterna e cinquina si calcolano sulla stessa riga; la tombola sulla cartella intera. Le soglie sono impostate dal banditore.</li>
        <li>Si continua dopo la prima tombola per la classifica; il banditore decide quando chiudere.</li>
        <li>Dal telefono puoi abilitare l'audio con il pulsante dedicato.</li>
      </ol>:<ol className="list-decimal pl-5 space-y-2">
        <li>{mode==="online"?"Entra tramite QR, scegli nome e colore; il banditore avvia quando tutti sono collegati.":"Ogni giocatore ha un colore assegnato."}</li>
        <li>Durante il tuo turno scegli un numero libero oppure usa Random. Il colore scoperto vale un punto per il suo proprietario.</li>
        <li>Ambo: 2 punti, terna: 3, quaterna: 4, cinquina: 5. Tombola: scopri il totale delle carte del tuo colore meno 5. Se hai 20 carte, ne bastano 15.</li>
        <li>Chi fa tombola conquista il proprio piazzamento ed esce dai turni. La partita termina quando rimane un solo giocatore, classificato ultimo.</li>
        <li><b>Cambia colore:</b> trova il simbolo per ottenere uno scambio. Nel tuo turno trasforma una carta avversaria scoperta nel tuo colore, se hai ancora una carta nascosta del tuo colore.</li>
        <li><b>Copri 2:</b> trova il simbolo per ottenere due coperture; le carte tornano selezionabili.</li>
        <li><b>Cambio giro:</b> trova il simbolo per invertire l'ordine dei turni (da tre giocatori). I bonus appartengono al colore scoperto.</li>
      </ol>}
      <div className="flex flex-wrap gap-3"><button className="btn-arcade px-4 py-3 rounded-lg" onClick={onBack}>Indietro</button><button className="btn-arcade-lime flex-1 px-4 py-3 rounded-lg" onClick={()=>{unlockAudio();onStart();}}>AVVIA PARTITA</button></div>
    </section>
  </div>;
}
