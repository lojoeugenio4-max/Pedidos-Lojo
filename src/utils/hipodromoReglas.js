// GRAND NATIONAL LOJO (hipódromo) · datos comunes del circuito.
// 240 casillas = 2 vueltas de 120. 46 setos: cada uno está ENTRE dos casillas;
// la casilla de justo detrás es múltiplo de 5 (5, 10 … 235, menos la 120).

export const VUELTA = 120;
export const META = 240;

export const RUTA_JUEGO = "/hipodromo/juego.html";
export const CLAVE_PRUEBA = "lojo-hipodromo-prueba";

// Clave interna (la usa la base de datos) → datos para pintar.
export const VILLANOS = {
  melon: { nombre: "El Melón (jockey tramposo)", corto: "el Melón", emoji: "🍈", color: "#b8862b" },
  tacano: { nombre: "El Tacaño", corto: "el Tacaño", emoji: "🎩", color: "#5a4a8a" },
  lon: { nombre: "Loco Lon", corto: "Loco Lon", emoji: "🦇", color: "#8a1f2b" },
  elias: { nombre: "Elías se equivoca de palanca", corto: "Elías", emoji: "🌿", color: "#c8322f" },
};
export const ORDEN_VILLANOS = ["melon", "tacano", "lon", "elias"];
export const MAX_CASILLAS_POR_VILLANO = 10;

// Vídeos que se pueden apagar en el Admin (mismas claves que en el juego).
export const ESCENAS = [
  { id: "sandias", tipo: "villano", de: "melon", texto: "El Melón · Las sandías (se alterna con el empujón)" },
  { id: "ria", tipo: "villano", de: "tacano", texto: "El Tacaño · La Ría" },
  { id: "grada", tipo: "villano", de: "tacano", texto: "El Tacaño · Los aspersores" },
  { id: "pista", tipo: "villano", de: "tacano", texto: "El Tacaño · La pista que se desvía (se alterna con los aspersores)" },
  { id: "elias_pierde", tipo: "villano", de: "tacano", texto: "El Tacaño gana a Elías" },
  { id: "alfombra", tipo: "villano", de: "lon", texto: "Loco Lon · La alfombra (se alterna con el susto)" },
  { id: "zanahoria", tipo: "heroe", contra: ["melon"], texto: "Jose Luis y Rafa · La zanahoria (contra el Melón)" },
  { id: "goleada", tipo: "heroe", contra: ["melon"], texto: "Jose Luis y Rafa · La goleada (se turna con la zanahoria y con David)" },
  { id: "david", tipo: "heroe", contra: ["melon"], texto: "David · Los tres capotazos (contra el Melón)" },
  { id: "joaqui", tipo: "heroe", contra: ["melon", "tacano"], texto: "El Joaqui · La ambulancia (contra el Melón y la Ría)" },
  { id: "valen", tipo: "heroe", contra: ["tacano"], texto: "Valen · El cortacésped (contra la Ría)" },
  { id: "elias_pista", tipo: "heroe", contra: ["tacano"], texto: "Elías · Agua para el Tacaño (contra los aspersores)" },
  { id: "mijita_lon", tipo: "heroe", contra: ["lon"], texto: "El Mijita · Lon por los aires (contra Loco Lon)" },
  { id: "rollito", tipo: "heroe", contra: ["lon"], texto: "Valen · El rollito (se alterna con el Mijita)" },
  { id: "mijita", tipo: "heroe", contra: ["elias"], texto: "El Mijita · La elevadora (levanta el seto de Elías)" },
];
const TRAMPAS = {
  melon: { melon: ["zanahoria", "joaqui"] },
  tacano: { ria: ["valen", "joaqui"], grada: ["elias_pista"] },
  lon: { lon: ["mijita_lon"] },
  elias: { elias: ["mijita"] },
};
// ¿Le queda a este villano algún héroe encendido? (si no, nunca hay salvación)
export function tieneHeroe(villano, apagadas = []) {
  return Object.entries(TRAMPAS[villano] || {}).some(
    ([trampa, heroes]) => !apagadas.includes(trampa) && heroes.some((h) => !apagadas.includes(h))
  );
}

export const NIVELES_BARRA = [
  { id: "lider", nombre: "Líder (1º)" },
  { id: "podio", nombre: "2º y 3º" },
  { id: "top10", nombre: "Del 4º al 10º" },
  { id: "medio", nombre: "Mitad de la tabla" },
  { id: "perseguidor", nombre: "Los de detrás" },
];

export const nombreCasilla = (n) => (n >= META ? "Meta" : `${n} · ${n >= VUELTA ? "2ª" : "1ª"} vuelta`);

// Por qué NO se puede poner un villano o un regalo en una casilla (null = se puede).
export function problemaCasilla(n) {
  if (!Number.isInteger(n) || n < 1 || n >= META) return `Tiene que estar entre la 1 y la ${META - 1}.`;
  if (n === VUELTA) return `La ${VUELTA} es la del premio de la mitad.`;
  if (n % 5 === 0) return `En la ${n} cae el caballo al pasar un seto: elige otra (que no acabe en 0 ni en 5).`;
  return null;
}

// Casilla libre más alejada de las ocupadas.
export function casillaLibre(ocupadas) {
  let mejor = null;
  let dist = -1;
  for (let n = 6; n < META - 2; n += 1) {
    if (problemaCasilla(n) || ocupadas.includes(n)) continue;
    const d = Math.min(99, ...ocupadas.map((o) => Math.abs(o - n)));
    if (d > dist) {
      dist = d;
      mejor = n;
    }
  }
  return mejor;
}
