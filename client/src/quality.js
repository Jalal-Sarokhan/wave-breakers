// Grafikstufe fuers Handy: automatisch nach Grafikchip (oder im Pause-Menue fest gewaehlt).
//  HOCH    - moderne Handys (iPhone, Snapdragon 8 Gen x / Adreno 730+, Mali-G710+ / Immortalis, Xclipse)
//  MITTEL  - Mittelklasse
//  NIEDRIG - aeltere / schwache Handys (z. B. Galaxy Note 8: Mali-G71 bzw. Adreno 540)
// Am PC bleibt alles wie bisher (volle Qualitaet).
export const QUALITY_KEY = 'wb_grafik';
export const TIERS = ['auto', 'hoch', 'mittel', 'niedrig'];

const PRESETS = {
  //          Aufloesung (max/min), Kantenglaettung, Modelle vereinfachen, Blattmenge, Gras, Schatten, Sichtweite, Bodenpflanzen
  hoch:    { pr: 1.5,  prMin: 1.0, aa: true,  simplify: false, leaves: 0.6,  grass: 10000, shadows: 'every', shadowSize: 2048, cull: 1.5, plants: true },
  mittel:  { pr: 1.2,  prMin: 0.85, aa: false, simplify: true,  leaves: 0.45, grass: 6500,  shadows: 'half',  shadowSize: 1024, cull: 1.0, plants: false },
  niedrig: { pr: 1.05, prMin: 0.8, aa: false, simplify: true,  leaves: 0.35, grass: 3500,  shadows: 'off',   shadowSize: 512,  cull: 0.8, plants: false },
  desktop: { pr: 1.75, prMin: 1.0, aa: true,  simplify: false, leaves: 1,    grass: 22000, shadows: 'every', shadowSize: 2048, cull: Infinity, plants: true },
};

/** Name des Grafikchips (ohne das Spiel-Canvas anzufassen). */
export function gpuName() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch { return ''; }
}

/** Grafikchip -> Stufe */
export function classifyGpu(name) {
  const s = name.toLowerCase();
  if (/apple/.test(s)) return 'hoch';
  if (/immortalis|xclipse/.test(s)) return 'hoch';
  let m = s.match(/adreno[^0-9]*(\d{3})/);
  if (m) { const n = +m[1]; return n >= 730 ? 'hoch' : n >= 618 ? 'mittel' : 'niedrig'; }
  m = s.match(/mali-g(\d+)/);
  if (m) {
    const n = +m[1];
    if ([710, 715, 720, 725, 925, 78].includes(n)) return 'hoch';
    if ([76, 77, 57, 68, 610, 615, 620, 625, 510].includes(n)) return 'mittel';
    return 'niedrig';                       // G71, G72, G51, G52, G31, G310 ...
  }
  if (/mali-t|powervr|sgx|videocore/.test(s)) return 'niedrig';
  // unbekannt: nach Arbeitsspeicher / Kernen schaetzen
  const mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
  return mem >= 8 && cores >= 8 ? 'hoch' : mem <= 3 ? 'niedrig' : 'mittel';
}

export function getQualityChoice() {
  try { const v = localStorage.getItem(QUALITY_KEY); return TIERS.includes(v) ? v : 'auto'; } catch { return 'auto'; }
}
export function setQualityChoice(v) {
  try { localStorage.setItem(QUALITY_KEY, v); } catch { /* egal */ }
}

/** Einstellungen fuer dieses Geraet. mobile = Touch-Geraet. ?grafik=hoch|mittel|niedrig zum Testen. */
export function getQuality(mobile) {
  const gpu = gpuName();
  if (!mobile) return { tier: 'desktop', choice: 'auto', detected: 'desktop', gpu, ...PRESETS.desktop };
  const detected = classifyGpu(gpu);
  const q = new URLSearchParams(location.search).get('grafik');
  const choice = TIERS.includes(q) ? q : getQualityChoice();
  const tier = choice === 'auto' ? detected : choice;
  return { tier, choice, detected, gpu, ...PRESETS[tier] };
}
