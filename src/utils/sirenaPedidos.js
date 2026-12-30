// SIRENA DE PEDIDOS: cuando llega un pedido nuevo (o un cliente cambia uno que
// ya había enviado), suena por el televisor hasta que alguien la apaga en el
// TPV. En la TV no se ve nada: solo hace de altavoz. No suena mientras un
// cliente está jugando (espera a que termine) ni por pedidos de antes de las 5:30 de la mañana.
//
// Los pedidos salen de estadisticas_movimientos, igual que en "Pedidos
// recibidos". Se avisa por Realtime y, por si se corta, se mira también cada
// 30 segundos. La TV y el TPV son el mismo ordenador y navegador: lo que ya se
// ha visto se guarda en localStorage y las dos ventanas se enteran.
//
// "Visto" es la fecha (del servidor) del último pedido apagado.
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../supabaseClient";
import { obtenerAudioCompartido } from "./sorteoSound";
import { tvYaAbierta } from "./pantallaGrande";

const CLAVE_VISTO = "lojo-sirena-visto";
const CLAVE_AVISADOS = "lojo-sirena-avisados";
const CLAVE_APAGADA = "lojo-sirena-desactivada";
const CLAVE_TV_VIVA = "lojo-tv-viva";
const CANAL = "lojo-sirena";
const REFRESCO_MS = 30000;
// Solo cuentan los pedidos que entran hoy a partir de esta hora (la del ordenador).
export const HORA_INICIO = "5:30";
const CLAVE_JUGANDO = "lojo-tpv-jugando";

const leer = (clave) => {
  try {
    return localStorage.getItem(clave);
  } catch {
    return null;
  }
};
const escribir = (clave, valor) => {
  try {
    if (valor === null) localStorage.removeItem(clave);
    else localStorage.setItem(clave, valor);
  } catch {
    // sin localStorage: la sirena volvería a sonar al recargar
  }
};

function leerAvisados() {
  try {
    const lista = JSON.parse(leer(CLAVE_AVISADOS) || "[]");
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
}

function avisarVentanas(tipo) {
  try {
    const canal = new BroadcastChannel(CANAL);
    canal.postMessage(tipo);
    canal.close();
  } catch {
    // sin BroadcastChannel: la otra ventana se entera en el siguiente repaso
  }
}

// En móviles y tabletas nunca: ni suena ni sale el aviso.
const ES_MOVIL =
  typeof navigator !== "undefined" &&
  (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
// Solo en el ordenador de la tienda: el que abre la pantalla grande.
const equipoConSirena = (tv) => !ES_MOVIL && (tv || Boolean(leer(CLAVE_TV_VIVA)));

export const sirenaActivada = () => leer(CLAVE_APAGADA) !== "1";

export function activarSirena(si) {
  escribir(CLAVE_APAGADA, si ? null : "1");
  // Al volver a encenderla no debe sonar por todo lo que entró mientras tanto.
  if (si) escribir(CLAVE_VISTO, null);
  avisarVentanas("cambio");
}

export const probarSirena = () => avisarVentanas("probar");

const consulta = () =>
  supabase
    .from("estadisticas_movimientos")
    .select("pedido_id, customer_name, created_at")
    .order("created_at", { ascending: false });

async function buscarPedidosSinVer() {
  const visto = leer(CLAVE_VISTO);
  if (!visto) {
    // Primera vez: se empieza a contar desde el último pedido que haya.
    const { data, error } = await consulta().limit(1);
    if (error) throw error;
    escribir(CLAVE_VISTO, data?.[0]?.created_at || "2000-01-01T00:00:00Z");
    return [];
  }
  const inicio = new Date();
  const [hora, minuto] = HORA_INICIO.split(":").map(Number);
  inicio.setHours(hora, minuto, 0, 0);
  if (Date.now() < inicio.getTime()) return [];
  const desde = new Date(visto) > inicio ? visto : inicio.toISOString();
  const { data, error } = await consulta().gt("created_at", desde).limit(1000);
  if (error) throw error;
  const avisados = new Set(leerAvisados());
  const pedidos = new Map();
  (data || []).forEach((f) => {
    if (!f.pedido_id || pedidos.has(f.pedido_id)) return;
    pedidos.set(f.pedido_id, {
      id: f.pedido_id,
      nombre: String(f.customer_name || "").trim() || "Cliente sin nombre",
      fecha: f.created_at,
      modificado: avisados.has(f.pedido_id),
    });
  });
  return [...pedidos.values()];
}

// `tv`: true en la pantalla grande. En "Pedidos recibidos" y el TPV solo
// funciona en el ordenador de la tienda (el que ha abierto alguna vez la TV),
// para que no salte en casa ni en otro equipo con el Admin abierto.
export function useSirenaPedidos({ tv = false } = {}) {
  const [pedidos, setPedidos] = useState([]);
  const [prueba, setPrueba] = useState(false);
  const vivoRef = useRef(true);

  const revisar = useCallback(async () => {
    if (!sirenaActivada() || !equipoConSirena(tv)) {
      setPedidos([]);
      return;
    }
    const vistoAntes = leer(CLAVE_VISTO);
    try {
      const lista = await buscarPedidosSinVer();
      // Si se ha apagado mientras se consultaba, esta respuesta ya es vieja.
      if (vivoRef.current && (!vistoAntes || vistoAntes === leer(CLAVE_VISTO))) setPedidos(lista);
    } catch (err) {
      console.warn("Sirena de pedidos: no se pudo comprobar si hay pedidos nuevos:", err);
    }
  }, [tv]);

  useEffect(() => {
    vivoRef.current = true;
    revisar();
    const intervalo = window.setInterval(revisar, REFRESCO_MS);

    // Un pedido son muchas líneas (un aviso por línea): se agrupan.
    let espera = null;
    const pronto = () => {
      window.clearTimeout(espera);
      espera = window.setTimeout(revisar, 700);
    };
    const canalPedidos = supabase
      .channel(`sirena-pedidos-${tv ? "tv" : "tpv"}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "estadisticas_movimientos" }, pronto)
      .subscribe();

    let canal = null;
    try {
      canal = new BroadcastChannel(CANAL);
      canal.onmessage = ({ data }) => {
        if (data === "probar") setPrueba(equipoConSirena(tv));
        else if (data === "apagar") {
          setPrueba(false);
          setPedidos([]);
          revisar();
        } else revisar();
      };
    } catch {
      // sin BroadcastChannel: queda el repaso cada 30 s
    }

    return () => {
      vivoRef.current = false;
      window.clearInterval(intervalo);
      window.clearTimeout(espera);
      supabase.removeChannel(canalPedidos);
      canal?.close();
    };
  }, [revisar, tv]);

  function apagar() {
    if (pedidos.length) {
      // Solo se dan por vistos los que se están enseñando: si justo ahora
      // entra otro, vuelve a sonar.
      escribir(CLAVE_VISTO, pedidos[0].fecha);
      const ids = pedidos.map((p) => p.id);
      escribir(CLAVE_AVISADOS, JSON.stringify([...ids, ...leerAvisados().filter((id) => !ids.includes(id))].slice(0, 300)));
    }
    setPrueba(false);
    setPedidos([]);
    avisarVentanas("apagar");
  }

  return { pedidos, prueba, sonando: prueba || pedidos.length > 0, apagar };
}

// ---------- El sonido ----------
const VOLUMEN = 0.5;
const SUENA_S = 4.8;
const CICLO_MS = 7000; // casi 5 s de sirena y 2 de descanso, hasta que se apague

function unaVuelta(volumen) {
  const ctx = obtenerAudioCompartido();
  if (!ctx || ctx.state !== "running") return null;
  const t = ctx.currentTime + 0.05;
  const salida = ctx.createGain();
  salida.gain.setValueAtTime(0, t);
  salida.gain.linearRampToValueAtTime(volumen, t + 0.15);
  salida.gain.setValueAtTime(volumen, t + SUENA_S - 0.3);
  salida.gain.linearRampToValueAtTime(0, t + SUENA_S);
  const filtro = ctx.createBiquadFilter();
  filtro.type = "lowpass";
  filtro.frequency.value = 3200;
  filtro.connect(salida);
  salida.connect(ctx.destination);
  const osciladores = [
    ["sawtooth", 1, 0.55],
    ["square", 1.006, 0.3],
  ].map(([tipo, factor, nivel]) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = tipo;
    g.gain.value = nivel;
    // Sube y baja, como la de una ambulancia antigua.
    for (let i = 0; i <= 4; i += 1) {
      const f = (i % 2 ? 1350 : 620) * factor;
      if (i === 0) osc.frequency.setValueAtTime(f, t);
      else osc.frequency.exponentialRampToValueAtTime(f, t + i * 1.2);
    }
    osc.connect(g);
    g.connect(filtro);
    osc.start(t);
    osc.stop(t + SUENA_S + 0.05);
    return osc;
  });
  return () => {
    const ahora = ctx.currentTime;
    salida.gain.cancelScheduledValues(ahora);
    salida.gain.setTargetAtTime(0, ahora, 0.03);
    osciladores.forEach((osc) => {
      try {
        osc.stop(ahora + 0.2);
      } catch {
        // ya había terminado
      }
    });
  };
}

// El TPV avisa cada 2 s de que hay un cliente jugando, para que la TV calle
// también entre un juego y otro.
export function useAvisarJugando(jugando) {
  useEffect(() => {
    if (!jugando) return undefined;
    const latido = () => escribir(CLAVE_JUGANDO, String(Date.now()));
    latido();
    const intervalo = window.setInterval(latido, 2000);
    return () => {
      window.clearInterval(intervalo);
      escribir(CLAVE_JUGANDO, null);
    };
  }, [jugando]);
}
const tpvJugando = () => Date.now() - Number(leer(CLAVE_JUGANDO) || 0) < 5000;

// Hace sonar la sirena mientras `activa`. En el TPV (`tv` false) solo suena si
// la pantalla grande está cerrada, para que no suenen las dos a la vez.
export function useSonidoSirena({ activa, tv }) {
  useEffect(() => {
    if (!activa) return undefined;
    let parar = null;
    let siguiente = 0;
    const tic = () => {
      if (tpvJugando() || (!tv && tvYaAbierta())) {
        parar?.();
        parar = null;
        siguiente = 0;
        return;
      }
      if (Date.now() < siguiente) return;
      const vuelta = unaVuelta(VOLUMEN);
      if (!vuelta) return; // sonido aún bloqueado por el navegador: se reintenta
      parar = vuelta;
      siguiente = Date.now() + CICLO_MS;
    };
    tic();
    const intervalo = window.setInterval(tic, 500);
    return () => {
      window.clearInterval(intervalo);
      parar?.();
    };
  }, [activa, tv]);
}
