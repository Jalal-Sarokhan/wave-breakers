// Kleine Symbole fuer Missionsziele (Bildschirm-Markierung + Radar) und die Medi-Spritze.
// Statt Lichtsaeulen in den Himmel zeigt die Markierung, WAS dort ist (z. B. Goldkiste).

const S = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${body}</svg>`;

export const ICON_SVG = {
  // Holzkiste, offen, Goldbarren schauen heraus
  gold: S('<path d="M7 13l2.5-5h13L25 13z" fill="#ffd23c" stroke="#6b4a00" stroke-width="1.2"/>' +
    '<path d="M11 8l1-3h8l1 3" fill="#ffe680" stroke="#6b4a00" stroke-width="1.2"/>' +
    '<rect x="4" y="12" width="24" height="15" rx="1.5" fill="#8a5a2b" stroke="#2a1a08" stroke-width="1.5"/>' +
    '<path d="M4 19.5h24M10 12v15M22 12v15" stroke="#5a3818" stroke-width="1.6"/>'),
  // Koffer mit Strahlenzeichen
  atom: S('<rect x="11" y="5" width="10" height="5" rx="1.5" fill="none" stroke="#222" stroke-width="2"/>' +
    '<rect x="3" y="9" width="26" height="18" rx="2.5" fill="#d8b020" stroke="#1a1a1a" stroke-width="1.5"/>' +
    '<circle cx="16" cy="18" r="2" fill="#111"/>' +
    '<path d="M16 18L12.2 11.6A7.4 7.4 0 0 1 19.8 11.6Z M16 18L23.4 18A7.4 7.4 0 0 1 19.7 24.4Z M16 18L12.3 24.4A7.4 7.4 0 0 1 8.6 18Z" fill="#111"/>'),
  // Aktenmappe mit Papieren
  intel: S('<path d="M3 9h10l2 3h14v15H3z" fill="#b5884a" stroke="#2a1a08" stroke-width="1.5"/>' +
    '<rect x="7" y="5" width="16" height="12" fill="#f4f1e6" stroke="#555" stroke-width="1"/>' +
    '<path d="M9.5 8.5h11M9.5 11h11M9.5 13.5h7" stroke="#777" stroke-width="1.2"/>' +
    '<path d="M3 14h26v13H3z" fill="#c99a56" stroke="#2a1a08" stroke-width="1.5"/>' +
    '<rect x="11" y="18" width="10" height="4" fill="#a01818"/>'),
  // Sprengladung (Funk / Lager / Sprengkopf)
  bomb: S('<rect x="4" y="11" width="24" height="15" rx="2" fill="#4d5a3a" stroke="#141a0c" stroke-width="1.5"/>' +
    '<path d="M4 16h24M4 21h24" stroke="#2c3520" stroke-width="1.4"/>' +
    '<rect x="11" y="13.5" width="10" height="7" rx="1" fill="#111"/><text x="16" y="19.3" font-size="5.5" text-anchor="middle" fill="#ff3b30" font-family="monospace" font-weight="bold">00:30</text>' +
    '<path d="M21 11c0-4 4-4 4-7" fill="none" stroke="#c22" stroke-width="1.6"/><circle cx="25" cy="3.6" r="1.8" fill="#ffb22e"/>'),
  // Zielperson: Fadenkreuz
  target: S('<circle cx="16" cy="16" r="11" fill="none" stroke="#ff3b30" stroke-width="2.5"/>' +
    '<circle cx="16" cy="16" r="3" fill="#ff3b30"/>' +
    '<path d="M16 1v8M16 23v8M1 16h8M23 16h8" stroke="#ff3b30" stroke-width="2.5"/>'),
  // Ort erreichen: Flagge
  flag: S('<path d="M8 4v25" stroke="#222" stroke-width="2.4"/><path d="M9 5h16l-4 5 4 5H9z" fill="#ffd23c" stroke="#5a4500" stroke-width="1.2"/>'),
  // Abholzone: Hubschrauber-Landeplatz
  heli: S('<circle cx="16" cy="16" r="13" fill="#1e3a1e" stroke="#5aff7a" stroke-width="2.5"/>' +
    '<path d="M10.5 9v14M21.5 9v14M10.5 16h11" stroke="#5aff7a" stroke-width="3.2" stroke-linecap="round"/>'),
  // Medi-Spritze (Inventar-Platz 6)
  med: S('<g transform="rotate(-45 16 16)"><rect x="12" y="8" width="8" height="14" rx="1" fill="#e8f4ff" stroke="#333" stroke-width="1.2"/>' +
    '<rect x="13" y="13" width="6" height="8" fill="#c8102e"/><rect x="10" y="7" width="12" height="2" fill="#333"/>' +
    '<rect x="15" y="2" width="2" height="5" fill="#555"/><rect x="12.5" y="1" width="7" height="2" fill="#333"/>' +
    '<path d="M16 22v8" stroke="#888" stroke-width="1"/></g>'),
};

export const iconUrl = (k) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ICON_SVG[k] || ICON_SVG.flag)}`;

const imgs = {};
/** Bild fuers Radar (Canvas); ist beim ersten Aufruf evtl. noch nicht geladen -> dann null */
export function iconImage(k) {
  if (!imgs[k]) { const im = new Image(); im.src = iconUrl(k); imgs[k] = im; }
  return imgs[k].complete && imgs[k].naturalWidth ? imgs[k] : null;
}

/** Welches Symbol gehoert zum aktuellen Missionsschritt? */
export function goalIcon(kind, item, obj) {
  if (kind === 'extract' && item) return item;          // Gegenstand liegt am Boden -> wieder aufnehmen
  if (kind === 'extract') return 'heli';
  if (kind === 'secure') return item || 'gold';
  if (kind === 'destroy') return 'bomb';
  if (kind === 'eliminate') return 'target';
  return 'flag';
}
export const GOAL_TEXT = { gold: 'GOLD', atom: 'ATOMKOFFER', intel: 'DOKUMENTE', bomb: 'SPRENGEN', target: 'ZIELPERSON', flag: 'ZIEL', heli: 'ABHOLUNG' };
