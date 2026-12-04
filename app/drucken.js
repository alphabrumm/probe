/* Drucken über den Druckdialog des Browsers (A4-Seiten, z. B. .pp aus coaching.css)
   Wichtig für Safari auf dem iPad: window.print() kehrt dort sofort zurück und die Vorschau entsteht erst danach.
   Der Druckinhalt darf deshalb nicht per Zeitgeber oder „afterprint“ abgeräumt werden – sonst druckt das iPad leere Seiten.
   Er bleibt (auf dem Bildschirm unsichtbar) stehen, bis die Ansicht wechselt oder der nächste Druck startet. */
let aufraeumen = null;
export function druck(id, cls, html) {
  aufraeumen?.();
  let pr = document.getElementById(id); if (!pr) { pr = document.createElement('div'); pr.id = id; document.body.append(pr); }
  pr.innerHTML = html;
  document.body.classList.add(cls);
  const end = () => { document.body.classList.remove(cls); pr.innerHTML = ''; removeEventListener('hashchange', end); if (aufraeumen === end) aufraeumen = null; };
  aufraeumen = end;
  addEventListener('hashchange', end);
  setTimeout(() => window.print(), 50);
}
