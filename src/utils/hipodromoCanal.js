// GRAND NATIONAL LOJO · conversación entre el TPV y la TV grande durante una
// tirada. Son el mismo ordenador (mismo navegador): BroadcastChannel y, de
// respaldo, localStorage.
//
//   TPV → TV: "boton" (han pulsado el botón rojo en el TPV), "resuelta" (cómo
//             queda la tirada tras el salto)
//   TV → TPV: "boton-tv" (lo han pulsado en la TV), "salto" (limpio, justo o
//             caída), "fin" (la TV ha terminado de enseñar la tirada)
const CANAL = "lojo-hipodromo";
const CLAVE = "lojo-hipodromo-msg";

export function enviarHipodromo(tipo, datos = {}) {
  const msg = { ...datos, tipo, clave: `${Date.now()}-${Math.random()}` };
  try {
    const bc = new BroadcastChannel(CANAL);
    bc.postMessage(msg);
    bc.close();
  } catch {
    /* sin BroadcastChannel */
  }
  try {
    localStorage.setItem(CLAVE, JSON.stringify(msg));
  } catch {
    /* sin localStorage */
  }
}

export function escucharHipodromo(alRecibir) {
  const vistos = new Set(); // cada aviso llega por las dos vías
  const recibir = (msg) => {
    if (!msg?.clave || vistos.has(msg.clave)) return;
    vistos.add(msg.clave);
    if (vistos.size > 200) vistos.delete(vistos.values().next().value);
    alRecibir(msg);
  };
  let bc = null;
  try {
    bc = new BroadcastChannel(CANAL);
    bc.onmessage = (e) => recibir(e.data);
  } catch {
    /* sin BroadcastChannel */
  }
  const alStorage = (e) => {
    if (e.key !== CLAVE || !e.newValue) return;
    try {
      recibir(JSON.parse(e.newValue));
    } catch {
      /* mensaje roto */
    }
  };
  window.addEventListener("storage", alStorage);
  return () => {
    bc?.close?.();
    window.removeEventListener("storage", alStorage);
  };
}
