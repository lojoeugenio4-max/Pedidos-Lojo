import { useEffect, useRef, useState } from "react";
import { CheckCircle, RotateCcw, Search, XCircle } from "lucide-react";
import { supabase } from "../supabaseClient";
import StoreWheel from "../components/StoreWheel";
import BingoDrumStage from "../components/BingoDrumStage";
import { calcularPremiosConseguidos } from "../utils/bingoWinLogic";
import { notificarQrLeido } from "../utils/qrPendientesEvento";
import { notificarPremioBingo } from "../utils/premiosBingoEvento";
import { abrirPantallaGrande, tvYaAbierta } from "../utils/pantallaGrande";
import { escucharFinTiradaCarrera } from "../utils/carreraCanal";
import { LOCA_CARRERA_ACTIVA } from "../utils/juegosActivos";
import HipodromoTPV from "../components/hipodromo/HipodromoTPV";
import PedidosExportar from "../admin/PedidosExportar";
import SirenaPedidos from "../components/SirenaPedidos";
import { prepararVueltaTrasJugar } from "../admin/QrPendientes";
import { prepararRegalosTrasJugar, guardarArticulosRegalosBingo } from "../admin/Regalos";
import { duracionAnimacionPuntosClienteMes, duracionBromaLider } from "../utils/clienteMes";
import LojoPolyJuego from "../components/lojopoly/LojoPolyJuego";

const DISPLAY_EVENT_KEY = "lojo-ruleta-display-event";
const BINGO_CONTROL_CHANNEL = "lojo-bingo-control";
// Con más de esta cantidad de bolas pendientes se activa el modo rápido
// (sin clics, sin giro largo del bombo).
const BINGO_MODO_RAPIDO_MIN_BOLAS = 3;
// Pausa entre bola y bola en modo rápido: aunque el giro del bombo sea
// casi instantáneo, hace falta este hueco para que dé tiempo a oír el
// número cantado por voz antes de que salga el siguiente.
const BINGO_MODO_RAPIDO_PAUSA_MS = 2000;
// Red de seguridad: si tras pulsar/encadenar una bola no se ha completado
// la extracción en este tiempo (fallo de red, animación que no termina,
// etc.), se fuerza la recuperación en vez de dejar el bombo bloqueado para
// siempre sin ninguna forma de continuar.
const BOMBO_WATCHDOG_MS = 8000;
const SPIN_DURATION_MS = 9200;

const PRODUCTOS_PUBLIC_URL =
  "https://bohlxagrtpjvqrgkonlo.supabase.co/storage/v1/object/public/productos";

function enviarEventoDisplay(type, payload = {}) {
  if (typeof window === "undefined") return;

  const event = {
    type,
    payload,
    createdAt: Date.now(),
  };

  try {
    localStorage.setItem(DISPLAY_EVENT_KEY, JSON.stringify(event));
  } catch {}

  try {
    const channel = new BroadcastChannel("lojo-ruleta-display");
    channel.postMessage(event);
    channel.close();
  } catch {}
}

// Abre (o enfoca, si ya estaba abierta) la pantalla de TV grande
// (?display=1) en una ventana aparte y la coloca en el OTRO monitor (el de
// la TV), detectándolo de verdad en vez de suponer que está a la derecha.
// Es la misma función que usan los botones de "Pedidos recibidos" (ver
// utils/pantallaGrande.js). No cambia lo que muestra la TV en reposo.
function abrirDisplayTVGrande() {
  abrirPantallaGrande();
}


let audioContext = null;
let giroTimeout = null;

function getAudioContext() {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
  }
  return audioContext;
}

function beep({ frequency = 440, duration = 120, type = "sine", volume = 0.08 } = {}) {
  try {
    const ctx = getAudioContext();
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();

    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.value = volume;

    oscillator.connect(gain);
    gain.connect(ctx.destination);

    oscillator.start();
    oscillator.stop(ctx.currentTime + duration / 1000);
  } catch {}
}

function startSpinSound(duration = SPIN_DURATION_MS) {
  stopSpinSound();

  const start = performance.now();
  let step = 0;

  function tick() {
    const elapsed = performance.now() - start;
    const progress = Math.min(elapsed / duration, 1);
    const fade = Math.max(0.08, 1 - progress);

    beep({
      frequency: 230 + (step % 6) * 24,
      duration: Math.max(35, 62 - progress * 28),
      type: "square",
      volume: 0.04 * fade,
    });

    step += 1;

    if (progress < 1) {
      const nextDelay = 58 + progress * 230;
      giroTimeout = window.setTimeout(tick, nextDelay);
    } else {
      giroTimeout = null;
    }
  }

  tick();
}

function stopSpinSound() {
  if (giroTimeout) {
    window.clearTimeout(giroTimeout);
    giroTimeout = null;
  }
}

function playCampana() {
  [0, 160, 320, 520, 760].forEach((delay, index) => {
    window.setTimeout(() => {
      beep({
        frequency: [784, 988, 1175, 988, 1319][index],
        duration: 180,
        type: "sine",
        volume: 0.11,
      });
    }, delay);
  });
}

function playSirena() {
  for (let i = 0; i < 12; i += 1) {
    window.setTimeout(() => {
      beep({
        frequency: i % 2 === 0 ? 880 : 440,
        duration: 180,
        type: "sawtooth",
        volume: 0.1,
      });
    }, i * 190);
  }
}

function normalizarCodigo(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[’‘`´']/g, "-")
    .replace(/\s+/g, "");
}

// Los lectores físicos pueden entregar el código puro o la URL completa
// contenida en el QR. Esta función mantiene ambos formatos compatibles,
// incluidos todos los QR históricos todavía pendientes de utilizar.
function extraerCodigoQr(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";

  const candidatos = [raw];
  try {
    const decodificado = decodeURIComponent(raw);
    if (decodificado !== raw) candidatos.push(decodificado);
  } catch {}

  for (const candidato of candidatos) {
    try {
      const url = new URL(candidato, window.location.origin);
      const codigoUrl =
        url.searchParams.get("code") ||
        url.searchParams.get("codigo") ||
        url.searchParams.get("qr");
      if (codigoUrl) return normalizarCodigo(codigoUrl);
    } catch {}
  }

  return normalizarCodigo(raw);
}

function getPrizeImageUrl(premio) {
  const raw =
    premio?.imagen_url ||
    premio?.foto_url ||
    premio?.image_url ||
    premio?.foto ||
    premio?.imagen ||
    "";

  const value = String(raw || "").trim();
  if (!value) return "";
  if (value.startsWith("http") || value.startsWith("data:") || value.startsWith("blob:")) return value;

  return `${PRODUCTOS_PUBLIC_URL}/${value.replace(/^\/+/, "")}`;
}


function seleccionarPremioRuleta(premios = []) {
  const activos = (premios || []).filter(Boolean);
  if (!activos.length) return null;

  const pesos = activos.map((premio) => {
    const peso = Number(
      premio.probabilidad ??
        premio.peso ??
        premio.weight ??
        premio.porcentaje ??
        1
    );

    return Number.isFinite(peso) && peso > 0 ? peso : 1;
  });

  const total = pesos.reduce((acc, peso) => acc + peso, 0);
  let cursor = Math.random() * total;

  for (let index = 0; index < activos.length; index += 1) {
    cursor -= pesos[index];
    if (cursor <= 0) return activos[index];
  }

  return activos[activos.length - 1];
}

async function actualizarSaldoTiradas(entry, prize = null, qrCode = "") {
  if (!entry?.id) {
    throw new Error("La participación no tiene un identificador válido.");
  }

  if (entry.is_permanent === true) {
    return {
      ...entry,
      status: "pending",
      spins_total: 1,
      spins_used: 0,
      played_at: null,
    };
  }

  const normalizedQr = normalizarCodigo(qrCode);
  let spinResult = null;

  if (normalizedQr) {
    const { data, error } = await supabase.rpc(
      "consume_game_roulette_play_by_code",
      {
        p_code: normalizedQr,
        p_prize_id: prize?.id == null ? null : String(prize.id),
      }
    );
    spinResult = Array.isArray(data) ? data[0] : data;

    if (error || !spinResult?.ok) {
      const detail = spinResult?.message || error?.message || "No se pudo registrar la tirada.";
      console.error("No se pudo registrar la tirada por QR:", error || spinResult);
      throw new Error(detail);
    }
  } else {
    const { data, error } = await supabase.rpc("register_promotion_spin", {
      p_participation_id: entry.id,
      p_prize_id: prize?.id == null ? null : String(prize.id),
    });
    spinResult = data;
    if (error) {
      console.error("No se pudo registrar la tirada:", error);
      throw error;
    }
  }

  const { data: participation, error: participationError } = await supabase
    .from("promotion_participations")
    .select("*")
    .eq("id", entry.id)
    .single();

  if (participationError) {
    console.error("La tirada se registró, pero no se pudo recargar la participación:", participationError);
    return {
      ...entry,
      spins_total: Number(spinResult?.spins_total ?? entry.spins_total ?? 1),
      spins_used: Number(spinResult?.spins_used ?? entry.spins_used ?? 0),
      status: Number(spinResult?.spins_remaining ?? 0) > 0 ? "pending" : "played",
    };
  }

  return participation;
}

function obtenerTiradasTotalesEntrada(entrada) {
  if (entrada?.is_permanent === true) return 1;
  const total = Number(entrada?.spins_total ?? 1);
  return Number.isFinite(total) && total > 0 ? total : 1;
}

function obtenerTiradasUsadasEntrada(entrada) {
  if (entrada?.is_permanent === true) return 0;
  const usadas = Number(entrada?.spins_used ?? 0);
  return Number.isFinite(usadas) && usadas > 0 ? usadas : 0;
}

function obtenerTiradasRestantesEntrada(entrada) {
  if (entrada?.is_permanent === true) return 1;
  return Math.max(
    0,
    obtenerTiradasTotalesEntrada(entrada) - obtenerTiradasUsadasEntrada(entrada)
  );
}

export default function StorePage() {
  const inputRef = useRef(null);
  const autoValidatedCodeRef = useRef("");
  const pendingBingoReservaRef = useRef(null);
  // Ronda (número de cartón) del cliente que se está jugando ahora. Cuando
  // un cliente completa su cartón se abre el siguiente con una ronda nueva y
  // su bombo vuelve a empezar de cero.
  const ultimaRondaBingoRef = useRef(null);

  // Vista de "Pedidos recibidos" incrustada en esta misma página/pestaña
  // (mismo enlace ?store=1 de siempre): sustituye a la navegación anterior
  // a "?admin&seccion=pedidos", que al cambiar de URL dejaba esta pestaña
  // convertida en un Admin completo y obligaba a abrir OTRA pestaña nueva
  // para volver a escanear, acumulando pestañas repetidas del mismo módulo.
  const [mostrarPedidosRecibidos, setMostrarPedidosRecibidos] = useState(false);
  const finalizandoRef = useRef(false);

  const [codigo, setCodigo] = useState("");
  const [entrada, setEntrada] = useState(null);
  const [premios, setPremios] = useState([]);
  const [estado, setEstado] = useState("idle");
  const [mensaje, setMensaje] = useState("");
  const [girando, setGirando] = useState(false);
  const [premioFinal, setPremioFinal] = useState(null);
  const [premioObjetivo, setPremioObjetivo] = useState(null);
  const [entitlement, setEntitlement] = useState(null);
  // Cliente del mes: resultado de sumar (o no) los puntos al pasar el QR.
  const [clienteMesResultado, setClienteMesResultado] = useState(null);
  // Mientras la TV hace la celebración de puntos, el TPV espera (estado
  // "cliente-mes-celebrando") y luego pasa solo a lo que toque (juegos o
  // FINALIZAR). Así el Bingo/Sorteo no corta la animación de la TV.
  const celebracionTimerRef = useRef(null);
  const trasCelebracionRef = useRef(null);
  const [celebracionFinAt, setCelebracionFinAt] = useState(0);
  const celebracionFinAtRef = useRef(0);
  // En la TV está saliendo la broma al líder: el TPV no da pistas.
  const [bromaEnTV, setBromaEnTV] = useState(false);
  const [bolaBingo, setBolaBingo] = useState(null);
  const [procesandoBingo, setProcesandoBingo] = useState(false);
  const [procesandoSorteo, setProcesandoSorteo] = useState(false);
  // LojoPoly: tablero del cliente, última tirada y si el dado está rodando.
  const [lojopolyTablero, setLojopolyTablero] = useState(null);
  const [lojopolyTirada, setLojopolyTirada] = useState(null);
  const [lojopolyRodando, setLojopolyRodando] = useState(false);
  const [lojopolyResultado, setLojopolyResultado] = useState("");
  // Premios que han salido en las tiradas de este QR, para que el cajero
  // no se pierda ninguno aunque las tiradas vayan seguidas.
  const [lojopolyPremios, setLojopolyPremios] = useState([]);
  // Las tiradas son automáticas: se encadenan solas con una pausa para que
  // se vea el resultado en la TV. Refs para no depender de valores viejos
  // dentro de los temporizadores.
  const lojopolyCodigoRef = useRef("");
  const lojopolyRodandoRef = useRef(false);
  const lojopolyTimerRef = useRef(null);
  function programarTiradaLojoPoly(ms) {
    if (lojopolyTimerRef.current) window.clearTimeout(lojopolyTimerRef.current);
    lojopolyTimerRef.current = window.setTimeout(() => {
      lojopolyTimerRef.current = null;
      tirarLojoPoly();
    }, ms);
  }
  function cancelarTiradasLojoPoly() {
    if (lojopolyTimerRef.current) window.clearTimeout(lojopolyTimerRef.current);
    lojopolyTimerRef.current = null;
    lojopolyRodandoRef.current = false;
    lojopolyCodigoRef.current = "";
  }
  // LA LOCA CARRERA: tiradas automáticas. El TPV tira (carrera_tirar_qr), la
  // TV reproduce la tirada en el tablero y avisa al terminar; entonces se
  // tira la siguiente. Si la TV no está abierta o no avisa, se sigue igual.
  const [carreraRodando, setCarreraRodando] = useState(false);
  const [carreraLineas, setCarreraLineas] = useState([]);
  const [carreraPremios, setCarreraPremios] = useState([]);
  const carreraCodigoRef = useRef("");
  const carreraRodandoRef = useRef(false);
  const carreraTimerRef = useRef(null);
  const carreraEsperaRef = useRef(null); // { token, tirada, timer }
  // Versión de la carrera (Halloween / Navidad) para los nombres del texto de
  // la tirada. Si la columna «tema» aún no existe, se queda en Halloween.
  const carreraNavidadRef = useRef(false);
  useEffect(() => {
    supabase
      .from("carrera_ediciones")
      .select("tema")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!error) carreraNavidadRef.current = data?.tema === "navidad";
      });
  }, []);
  function programarTiradaCarrera(ms) {
    if (carreraTimerRef.current) window.clearTimeout(carreraTimerRef.current);
    carreraTimerRef.current = window.setTimeout(() => {
      carreraTimerRef.current = null;
      tirarCarrera();
    }, ms);
  }
  function cancelarTiradasCarrera() {
    if (carreraTimerRef.current) window.clearTimeout(carreraTimerRef.current);
    carreraTimerRef.current = null;
    if (carreraEsperaRef.current?.timer) window.clearTimeout(carreraEsperaRef.current.timer);
    carreraEsperaRef.current = null;
    carreraRodandoRef.current = false;
    carreraCodigoRef.current = "";
  }
  const [bomboGirando, setBomboGirando] = useState(false);
  // Además del estado (que solo sirve para pintar la UI), guardamos el
  // mismo valor en una ref. El estado, al leerse dentro de una función
  // declarada en un render concreto, puede quedar "congelado" con el
  // valor que tenía en ESE render aunque acabemos de llamar a
  // setBomboGirando(...) unas líneas antes (los cambios de estado no se
  // reflejan en la variable ya capturada por el cierre hasta el
  // siguiente render). Eso es justo lo que rompía el modo rápido: el
  // encadenado automático de la siguiente bola llamaba a girarBombo(),
  // que comprobaba un "bomboGirando" todavía en true por ese motivo, y
  // se salía sin hacer nada — el proceso se quedaba parado tras la
  // primera bola. La ref, al ser mutable, siempre tiene el valor real.
  const bomboGirandoRef = useRef(false);
  function actualizarBomboGirando(valor) {
    bomboGirandoRef.current = valor;
    setBomboGirando(valor);
  }
  // Vigilante anti-atasco: si tras iniciar una extracción no se llega a
  // completar en BOMBO_WATCHDOG_MS (la animación del bombo no llama a
  // onRevealComplete por lo que sea), se fuerza la recuperación en vez de
  // dejar bomboGirandoRef en true para siempre — eso es lo que bloqueaba el
  // bombo sin ninguna forma de continuar, sobre todo grave en modo rápido
  // porque esa pantalla no tiene ningún botón manual.
  const bomboWatchdogRef = useRef(null);
  const bomboReintentosRef = useRef(0);
  function armarVigilanteBombo() {
    if (bomboWatchdogRef.current) window.clearTimeout(bomboWatchdogRef.current);
    bomboWatchdogRef.current = window.setTimeout(() => {
      if (!bomboGirandoRef.current) return;
      actualizarBomboGirando(false);
      pendingBingoReservaRef.current = null;

      bomboReintentosRef.current += 1;
      if (bomboReintentosRef.current <= 3) {
        // Reintento automático y silencioso: al llamar de nuevo a
        // girarBombo() se genera un "token" nuevo, que hace que el bombo
        // (tanto en el TPV como en el Televisor) reinicie su animación
        // desde cero, aunque se hubiera quedado colgado a mitad. El
        // cliente no debería ni notar que ha habido un tropiezo.
        console.warn(`Bombo atascado, reintento automático ${bomboReintentosRef.current}/3.`);
        girarBombo();
        return;
      }

      // Tres reintentos seguidos fallidos: ya no insistimos solos, para no
      // quedarnos en un bucle infinito. Se avisa con un error normal, desde
      // el que se puede volver a escanear.
      console.error("Bombo atascado tras 3 reintentos automáticos.");
      setMensaje("Hubo un problema extrayendo la bola. Vuelve a escanear el código para continuar.");
      setEstado("error");
      enviarEventoDisplay("waiting");
    }, BOMBO_WATCHDOG_MS);
  }
  function desarmarVigilanteBombo() {
    if (bomboWatchdogRef.current) {
      window.clearTimeout(bomboWatchdogRef.current);
      bomboWatchdogRef.current = null;
    }
    bomboReintentosRef.current = 0;
  }
  const [bingoNumbers, setBingoNumbers] = useState([]);
  const [bingoTrigger, setBingoTrigger] = useState(null);
  const [premioBingoGanado, setPremioBingoGanado] = useState(null);
  // Modo rápido: si el pedido tiene más de BINGO_MODO_RAPIDO_MIN_BOLAS
  // bolas de Bingo, esperar a que el cajero pulse "GIRAR BOMBO" una por
  // una es demasiado lento. En ese caso las bolas se disparan solas, sin
  // ratón ni animación larga de giro.
  const [modoRapidoBingo, setModoRapidoBingo] = useState(false);
  const modoRapidoBingoRef = useRef(false);
  function actualizarModoRapidoBingo(valor) {
    modoRapidoBingoRef.current = valor;
    setModoRapidoBingo(valor);
  }
  const [mensajeVozFinal, setMensajeVozFinal] = useState(null);
  const premiosYaCelebradosRef = useRef(new Set());

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    // Selecciona todo el texto que hubiera (p. ej. un intento fallido
    // anterior). Así, el siguiente escaneo con la pistola lectora
    // sobrescribe el campo en vez de seguir escribiendo detrás del texto
    // que ya había, que era lo que provocaba que, tras un par de intentos,
    // el campo acumulara varios códigos pegados uno detrás de otro y
    // "Código no encontrado" saliera aunque el QR fuera perfectamente
    // válido y se hubiera leído bien.
    el.select();
  }, [estado]);

  useEffect(() => {
    enviarEventoDisplay("waiting");
    return () => stopSpinSound();
  }, []);

  // Al cargar ?store=1 en el TPV, intenta abrir automáticamente ?display=1
  // (la TV grande) en una ventana aparte, posicionada fuera del monitor
  // principal (donde está el TPV) para que caiga en el segundo monitor
  // del escritorio extendido. Solo se intenta una vez por pestaña — si el
  // usuario cierra esa ventana a propósito, no se le vuelve a abrir sola.
  //
  // Aviso: los navegadores bloquean por defecto una ventana abierta así,
  // sin que la persona haya hecho clic justo antes. La primera vez puede
  // aparecer un aviso de "ventana emergente bloqueada" junto a la barra de
  // direcciones — hay que pulsar "permitir siempre" para pedidos-lojo
  // .vercel.app, y a partir de ahí se abrirá sola cada vez. Si el
  // navegador la bloquea igualmente, queda el botón manual "🖥️ Abrir TV
  // grande" en la pantalla de escaneo como alternativa.
  useEffect(() => {
    if (sessionStorage.getItem("lojo-tv-grande-auto-abierta")) return;
    sessionStorage.setItem("lojo-tv-grande-auto-abierta", "1");
    abrirDisplayTVGrande();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function handleBingoEvent(event) {
      const message = event?.data || event;
      if (!message || message.type !== "bingo-complete") return;
      const eventCode = normalizarCodigo(message.code);
      const currentCode = normalizarCodigo(entitlement?.code || codigo);
      if (!eventCode || eventCode !== currentCode) return;

      const restantes = Number(message.bingo_remaining || 0);

      setProcesandoBingo(false);
      setBolaBingo(Number(message.ball_number) || null);
      setEntitlement((current) => ({
        ...current,
        bingo_available: restantes > 0,
        bingo_remaining: restantes,
      }));

      if (restantes > 0) {
        setMensaje(`Bola ${message.ball_number} registrada. Quedan ${restantes} ${restantes === 1 ? "tirada" : "tiradas"} de Bingo.`);
        setEstado("bingo-waiting");
        return;
      }

      setMensaje(`Bola ${message.ball_number} registrada correctamente.`);
      setEstado((entitlement?.roulette_available || entitlement?.sorteo_available || entitlement?.lojopoly_available || entitlement?.carrera_available || entitlement?.hipodromo_available) ? "game-choice" : "bingo-result");
    }

    let channel;
    try {
      channel = new BroadcastChannel(BINGO_CONTROL_CHANNEL);
      channel.addEventListener("message", handleBingoEvent);
    } catch {}

    function handleStorage(event) {
      if (event.key !== BINGO_CONTROL_CHANNEL || !event.newValue) return;
      try { handleBingoEvent(JSON.parse(event.newValue)); } catch {}
    }
    window.addEventListener("storage", handleStorage);

    return () => {
      channel?.removeEventListener?.("message", handleBingoEvent);
      channel?.close?.();
      window.removeEventListener("storage", handleStorage);
    };
  }, [codigo, entitlement?.code, entitlement?.roulette_available, entitlement?.sorteo_available, entitlement?.lojopoly_available, entitlement?.carrera_available, entitlement?.hipodromo_available]);

  // Si a este QR solo le queda LojoPoly, se abre solo y empiezan las tiradas.
  useEffect(() => {
    if (estado !== "lojopoly-ready" || !entitlement?.lojopoly_available) return;
    const otros = entitlement.bingo_available || entitlement.roulette_available || entitlement.sorteo_available || entitlement.carrera_available || entitlement.hipodromo_available;
    if (!otros) abrirLojoPoly();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado, entitlement?.code]);

  // Si a este QR solo le queda La Loca Carrera, se abre sola y empiezan las tiradas.
  useEffect(() => {
    if (estado !== "carrera-ready" || !entitlement?.carrera_available) return;
    const otros = entitlement.bingo_available || entitlement.roulette_available || entitlement.sorteo_available || entitlement.lojopoly_available || entitlement.hipodromo_available;
    if (!otros) abrirCarrera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado, entitlement?.code]);

  // Si a este QR solo le queda el Grand National, se abre solo.
  useEffect(() => {
    if (estado !== "hipodromo-ready" || !entitlement?.hipodromo_available) return;
    const otros =
      entitlement.bingo_available || entitlement.roulette_available || entitlement.sorteo_available || entitlement.lojopoly_available || entitlement.carrera_available;
    if (!otros) setEstado("hipodromo");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado, entitlement?.code]);

  // La TV avisa de que ha terminado de reproducir una tirada de la carrera.
  useEffect(
    () =>
      escucharFinTiradaCarrera((token) => {
        const espera = carreraEsperaRef.current;
        if (espera && espera.token === token) terminarTiradaCarrera(espera.tirada);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    const codeFromUrl = extraerCodigoQr(
      new URLSearchParams(window.location.search).get("code")
    );
    if (!codeFromUrl || autoValidatedCodeRef.current === codeFromUrl) return;
    autoValidatedCodeRef.current = codeFromUrl;
    setCodigo(codeFromUrl);
    validarCodigo(codeFromUrl);
  }, []);

  async function validarCodigo(codeFromScanner = codigo) {
    const code = extraerCodigoQr(codeFromScanner);

    if (!code) {
      setMensaje("Introduce o escanea un código.");
      setEstado("error");
      return;
    }

    setEstado("loading");
    setMensaje("");
    setEntrada(null);
    setEntitlement(null);
    setClienteMesResultado(null);
    cancelarEsperaCelebracion(false);
    setBolaBingo(null);
    setPremios([]);
    setPremioFinal(null);

    // PRIORIDAD ABSOLUTA A LOS QR MAESTROS HISTÓRICOS.
    // Se consultan antes del QR común para que sigan operativos aunque
    // game_entitlements o validate_game_qr estén sin configurar o fallen.
    const masterClient = supabase;
    const { data: masterEntry, error: masterError } = await supabase
      .from("promotion_participations")
      .select("*")
      .eq("code", code)
      .eq("is_permanent", true)
      .maybeSingle();

    if (masterError) {
      console.warn("No se pudo comprobar el QR maestro en producción:", masterError);
    }

    if (masterEntry) {
      const { data: premiosMaster, error: premiosMasterError } = await masterClient
        .from("promociones_ruleta_premios")
        .select("*")
        .eq("promocion_id", masterEntry.promotion_id)
        .eq("activo", true)
        .order("orden", { ascending: true })
        .order("created_at", { ascending: true });

      if (premiosMasterError || !premiosMaster?.length) {
        console.error(premiosMasterError);
        setMensaje("El QR maestro es válido, pero la promoción no tiene premios activos.");
        setEstado("error");
        return;
      }

      setCodigo(code);
      setEntrada(masterEntry);
      setPremios(premiosMaster);
      setEstado("ready");
      enviarEventoDisplay("ready", { entrada: masterEntry, premios: premiosMaster });
      // El QR maestro es una herramienta de pruebas del Admin, no un pedido
      // real: no existe fila de game_entitlements que quitar de "QR
      // pendientes", así que no hace falta avisar aquí.
      return;
    }

    // Después se valida el QR común. La función bloquea estados inválidos y
    // devuelve los juegos realmente pendientes para este pedido.
    const { data: unifiedRaw, error: unifiedError } = await supabase.rpc(
      "validate_game_qr",
      { p_code: code }
    );
    let unified = Array.isArray(unifiedRaw) ? unifiedRaw[0] : unifiedRaw;

    // Red de seguridad para el Sorteo: si validate_game_qr no marca el
    // Sorteo como disponible pero el pedido SÍ tiene números de Sorteo sin
    // asignar (mismo criterio que la lista de "QR pendientes"), se ofrece
    // igualmente el botón de Sorteo junto a Ruleta y Bombo.
    if (!unifiedError && unified?.ok && !unified.sorteo_available && unified.order_id) {
      try {
        const { data: sorteoFila } = await supabase
          .from("game_entitlements")
          .select("sorteo_eligible, sorteo_plays_total, sorteo_revelado")
          .eq("order_id", unified.order_id)
          .maybeSingle();
        if (
          sorteoFila?.sorteo_eligible &&
          Number(sorteoFila.sorteo_plays_total || 0) > 0 &&
          sorteoFila.sorteo_revelado !== true
        ) {
          unified = {
            ...unified,
            sorteo_available: true,
            sorteo_plays_total: Number(sorteoFila.sorteo_plays_total),
          };
        }
      } catch (err) {
        console.warn("No se pudo comprobar el Sorteo pendiente del pedido:", err);
      }
    }

    // BINGO con el plazo agotado (cartón caducado o completo): ya no se puede
    // sacar bola, así que se le quitan las bolas pendientes a este QR (para
    // que no se quede en «QR pendientes») y no se ofrece el Bingo en caja.
    // Migración: migracion_bingo_sin_bolas_plazo_agotado.sql.
    if (!unifiedError && unified?.ok && unified.bingo_available && unified.order_id) {
      try {
        const { data: quitadas, error: quitadasError } = await supabase.rpc(
          "bingo_quitar_bolas_caducadas_pedido",
          { p_order_id: String(unified.order_id) }
        );
        if (quitadasError) throw quitadasError;
        if (quitadas?.quitadas) {
          unified = { ...unified, bingo_available: false, bingo_remaining: 0, bingo_plazo_agotado: true };
        }
      } catch (err) {
        console.warn("No se pudo comprobar el plazo del Bingo de este cliente:", err);
      }
    }

    // LojoPoly va en su propia tabla (lojopoly_pedidos): se pregunta aparte
    // si a este QR le quedan tiradas. Un fallo aquí nunca bloquea el resto.
    const estadoLojoPoly = await consultarLojoPoly(code);
    if (!unifiedError && unified?.ok && estadoLojoPoly) {
      unified = {
        ...unified,
        lojopoly_available: true,
        lojopoly_pendientes: estadoLojoPoly.pendientes,
      };
    }

    // La Loca Carrera también va en su propia tabla (carrera_pedidos).
    const estadoCarrera = await consultarCarrera(code);
    if (!unifiedError && unified?.ok && estadoCarrera) {
      unified = {
        ...unified,
        carrera_available: true,
        carrera_pendientes: estadoCarrera.pendientes,
      };
    }

    // El Grand National (hipódromo), igual: en su propia tabla (hipodromo_pedidos).
    const estadoHipodromo = await consultarHipodromo(code);
    if (!unifiedError && unified?.ok && estadoHipodromo) {
      unified = { ...unified, hipodromo_available: true, hipodromo: estadoHipodromo };
    }

    // QR al que solo le quedan tiradas de LojoPoly, Loca Carrera o Grand National
    // (validate_game_qr lo da por usado porque no los conoce): se abre igualmente.
    if ((estadoLojoPoly || estadoCarrera || estadoHipodromo) && !(!unifiedError && unified?.ok)) {
      const base = estadoLojoPoly || estadoCarrera || estadoHipodromo;
      const soloTablero = {
        ok: true,
        code,
        order_id: base.order_id,
        customer_name: base.cliente_nombre,
        customer_token: estadoHipodromo?.cliente_token,
        lojopoly_available: Boolean(estadoLojoPoly),
        lojopoly_pendientes: estadoLojoPoly?.pendientes ?? 0,
        carrera_available: Boolean(estadoCarrera),
        carrera_pendientes: estadoCarrera?.pendientes ?? 0,
        hipodromo_available: Boolean(estadoHipodromo),
        hipodromo: estadoHipodromo,
      };
      setCodigo(code);
      setEntitlement(soloTablero);
      notificarQrLeido({ orderId: base.order_id, code });
      setEstado(
        [estadoLojoPoly, estadoCarrera, estadoHipodromo].filter(Boolean).length > 1
          ? "game-choice"
          : estadoLojoPoly
            ? "lojopoly-ready"
            : estadoCarrera
              ? "carrera-ready"
              : "hipodromo-ready"
      );
      return;
    }

    if (!unifiedError && unified?.ok) {
      setCodigo(code);
      setEntitlement(unified);

      // Aviso en tiempo real para el Admin: este código se acaba de leer en
      // caja, así que su pedido debe desaparecer ya de "QR pendientes" sin
      // esperar al refresco periódico.
      notificarQrLeido({ orderId: unified.order_id, code: unified.code || code });

      // CLIENTE DEL MES: al pasar el QR se suman los puntos (si el pedido
      // lleva el mínimo de artículos y no sumó otro para el mismo día de
      // preparación). Pasa siempre, se elija el juego que
      // se elija, y un fallo aquí nunca bloquea el resto de juegos.
      let resultadoClienteMes = null;
      try {
        const { data: rawClienteMes, error: errorClienteMes } = await supabase.rpc("cliente_mes_canjear_qr", {
          p_code: code,
        });
        if (errorClienteMes) throw errorClienteMes;
        resultadoClienteMes = rawClienteMes;
        const visibleEnTPV =
          rawClienteMes?.sumado ||
          (unified.cliente_mes_available &&
            ["ya_sumado_hoy", "ya_canjeado", "pedido_pequeno"].includes(rawClienteMes?.motivo));
        setClienteMesResultado(visibleEnTPV ? rawClienteMes : null);
        if (rawClienteMes?.sumado) {
          enviarEventoDisplay("cliente-mes-sumado", {
            nombre: rawClienteMes.nombre,
            puntos: rawClienteMes.puntos,
            total: rawClienteMes.total,
            posicion: rawClienteMes.posicion,
            valor_pedido: rawClienteMes.valor_pedido,
            // Turbo según el puesto que llevaba al pasar el QR.
            turbo_mult: rawClienteMes.turbo_mult,
            posicion_salida: rawClienteMes.posicion_salida,
            total_antes: rawClienteMes.total_antes,
            posicion_antes: rawClienteMes.posicion_antes,
            // Depósito de constancia: rayitas y, si se llenó, repostaje.
            deposito_rayita: rawClienteMes.deposito_rayita,
            deposito_rayitas: rawClienteMes.deposito_rayitas,
            repostaje: Boolean(rawClienteMes.repostaje),
            puntos_extra: rawClienteMes.puntos_extra,
            total_tras_repostaje: rawClienteMes.total_tras_repostaje,
            posicion_tras_repostaje: rawClienteMes.posicion_tras_repostaje,
            // Caja sorpresa para los de atrás.
            caja: Boolean(rawClienteMes.caja),
            caja_extra: rawClienteMes.caja_extra,
            // IMPULSO FINAL: puntos extra ya incluidos en "puntos".
            impulso_extra: rawClienteMes.impulso_extra,
          });
        }
      } catch (err) {
        console.warn("No se pudieron sumar los puntos de Cliente del mes:", err);
      }

      if (unified.roulette_available && unified.roulette_participation_id) {
        const { data: rouletteEntry, error: rouletteError } = await supabase
          .from("promotion_participations")
          .select("*")
          .eq("id", unified.roulette_participation_id)
          .maybeSingle();

        if (rouletteError || !rouletteEntry) {
          console.error(rouletteError);
          setMensaje("El QR es válido, pero no se pudo cargar la participación de Ruleta.");
          setEstado("error");
          return;
        }

        const { data: premiosData, error: premiosError } = await supabase
          .from("promociones_ruleta_premios")
          .select("*")
          .eq("promocion_id", rouletteEntry.promotion_id)
          .eq("activo", true)
          .order("orden", { ascending: true })
          .order("created_at", { ascending: true });

        if (premiosError || !premiosData?.length) {
          console.error(premiosError);
          setMensaje("La Ruleta asociada no tiene premios activos.");
          setEstado("error");
          return;
        }

        setEntrada(rouletteEntry);
        setPremios(premiosData);
      }

      const juegosDisponibles = [
        unified.roulette_available,
        unified.bingo_available,
        unified.sorteo_available,
        unified.lojopoly_available,
        unified.carrera_available,
        unified.hipodromo_available,
      ].filter(Boolean).length;

      // Pedido que solo traía Cliente del mes: no hay nada más que jugar.
      if (juegosDisponibles === 0 && (unified.cliente_mes_available || resultadoClienteMes?.sumado)) {
        seguirTrasCelebracion("cliente-mes", resultadoClienteMes);
        return;
      }

      // Solo traía bolas de Bingo y su plazo ya terminó: no hay nada que jugar.
      if (juegosDisponibles === 0 && unified.bingo_plazo_agotado) {
        setMensaje("El plazo del Bingo de este cliente ha terminado: este QR ya no tiene bolas.");
        setEstado("used");
        return;
      }

      seguirTrasCelebracion(
        juegosDisponibles > 1
          ? "game-choice"
          : unified.bingo_available
            ? "bingo-ready"
            : unified.sorteo_available
              ? "sorteo-ready"
              : unified.lojopoly_available
                ? "lojopoly-ready"
                : unified.carrera_available
                  ? "carrera-ready"
                  : unified.hipodromo_available
                    ? "hipodromo-ready"
                    : "ready",
        resultadoClienteMes
      );
      return;
    }

    // Compatibilidad temporal con los QR históricos de solo Ruleta mientras
    // todos los pedidos activos terminan de migrarse al QR común.
    if (unifiedError) {
      console.warn("validate_game_qr no disponible; usando validación histórica:", unifiedError);
    } else if (unified && unified.ok === false && unified.reason !== "not_found") {
      setMensaje(unified.message || "Este código no se puede utilizar.");
      setEstado(unified.reason === "used" ? "used" : "error");
      return;
    }

    const { data, error } = await supabase
      .from("promotion_participations")
      .select("*")
      .eq("code", code)
      .maybeSingle();

    if (error || !data) {
      console.error(error);
      setMensaje("Código no encontrado.");
      setEstado("error");
      return;
    }

    const estadoCodigo = String(data.status || "").toLowerCase();
    const estadosBloqueados = ["disabled", "cancelled", "canceled", "blocked"];
    if (estadosBloqueados.includes(estadoCodigo)) {
      setEntrada(data);
      setMensaje("Este código está desactivado o bloqueado.");
      setEstado("used");
      return;
    }
    if (data.is_permanent !== true && obtenerTiradasRestantesEntrada(data) <= 0) {
      setEntrada(data);
      setMensaje("Este código ya fue utilizado.");
      setEstado("used");
      return;
    }
    if (data.is_permanent !== true && data.expires_at && new Date(data.expires_at) < new Date()) {
      setEntrada(data);
      setMensaje("Este código está caducado.");
      setEstado("error");
      return;
    }

    const { data: premiosData, error: premiosError } = await supabase
      .from("promociones_ruleta_premios")
      .select("*")
      .eq("promocion_id", data.promotion_id)
      .eq("activo", true)
      .order("orden", { ascending: true })
      .order("created_at", { ascending: true });

    if (premiosError || !premiosData?.length) {
      setMensaje("Esta promoción no tiene premios activos.");
      setEstado("error");
      return;
    }

    setCodigo(code);
    setEntrada(data);
    setPremios(premiosData);
    setEstado("ready");
    enviarEventoDisplay("ready", { entrada: data, premios: premiosData });
  }

  // ocultarSiCompleto: al abrir el bombo de un cliente cuyo cartón YA está
  // completo, la siguiente bola abrirá un cartón nuevo, así que se empieza
  // con el bombo vacío en vez de enseñar las bolas del cartón anterior. Justo
  // después de sacar una bola NO se usa (hay que ver también la que completa
  // el cartón).
  async function cargarNumerosBingo({ ocultarSiCompleto = false } = {}) {
    try {
      const hoy = new Date().toISOString().slice(0, 10);
      const { data: promo, error: promoError } = await supabase
        .from("promociones_bingo")
        .select("id,edition_id,activa,fecha_inicio,fecha_fin")
        .eq("activa", true)
        .or(`fecha_inicio.is.null,fecha_inicio.lte.${hoy}`)
        .or(`fecha_fin.is.null,fecha_fin.gte.${hoy}`)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (promoError || !promo?.edition_id) return [];

      const customerToken = entitlement?.customer_token;
      if (!customerToken) return [];

      // Ronda del cartón actual del cliente (1 si aún no tiene cartón).
      let ronda = 1;
      let cartonCompleto = false;
      const { data: rawEstado } = await supabase.rpc("obtener_estado_carton_bingo", {
        p_customer_token: customerToken,
      });
      const estadoCarton = Array.isArray(rawEstado) ? rawEstado[0] : rawEstado;
      if (estadoCarton?.ok && String(estadoCarton.edition_id || "") === String(promo.edition_id)) {
        ronda = Number(estadoCarton.ronda) || 1;
        cartonCompleto = Boolean(estadoCarton.completo);
      }
      ultimaRondaBingoRef.current = ronda;
      if (ocultarSiCompleto && cartonCompleto) return [];

      const { data: draws, error: drawsError } = await supabase
        .from("bingo_draws")
        .select("number,drawn_at")
        .eq("edition_id", promo.edition_id)
        .eq("customer_token", customerToken)
        .eq("ronda", ronda)
        .order("drawn_at", { ascending: true });

      if (drawsError) return [];
      return (draws || []).map((draw) => Number(draw.number));
    } catch {
      return [];
    }
  }

  async function comprobarPremiosBingo(customerToken, { celebrar = true } = {}) {
    if (!customerToken) return;
    try {
      const { data: raw, error } = await supabase.rpc("obtener_estado_carton_bingo", {
        p_customer_token: customerToken,
      });
      const estadoCarton = Array.isArray(raw) ? raw[0] : raw;
      if (error || !estadoCarton?.ok) return;

      const premios = calcularPremiosConseguidos(
        estadoCarton.card,
        estadoCarton.drawn_numbers,
        estadoCarton.promo
      );
      const promo = estadoCarton.promo || {};

      const definiciones = [
        { clave: "linea", conseguido: premios.linea, etiqueta: "¡LÍNEA!", nombre: promo.premio_linea_nombre },
        { clave: "lineaEspecial", conseguido: premios.lineaEspecial, etiqueta: "¡LÍNEA ESPECIAL!", nombre: promo.premio_linea_especial_nombre },
        { clave: "bingo", conseguido: premios.bingo, etiqueta: "¡BINGO!", nombre: promo.premio_bingo_nombre },
        { clave: "bingoEspecial", conseguido: premios.bingoEspecial, etiqueta: "¡BINGO ESPECIAL!", nombre: promo.premio_especial_nombre },
      ];

      definiciones.forEach(({ clave, conseguido, etiqueta, nombre }) => {
        // La clave incluye el cartón: el cartón nuevo puede volver a ganar
        // línea y Bingo, y eso se tiene que celebrar otra vez.
        const claveUnica = `${customerToken}:${estadoCarton.carton_id || ""}:${clave}`;
        if (!conseguido || premiosYaCelebradosRef.current.has(claveUnica)) return;
        premiosYaCelebradosRef.current.add(claveUnica);
        if (!celebrar) return;

        const texto = nombre ? `${etiqueta} ${nombre}` : etiqueta;
        const premio = { nombre: texto, key: `${claveUnica}-${Date.now()}` };
        // Aviso a la pantalla de almacén: hay un regalo pendiente de entregar.
        notificarPremioBingo({
          customerToken,
          customerName: entitlement?.customer_name || "",
          cartonId: estadoCarton.carton_id || null,
          tipo: clave === "linea" || clave === "lineaEspecial" ? "linea" : "bingo",
          etiqueta,
          premioNombre: nombre || "",
        });
        // Se guarda ya qué artículo es este regalo, para que un cambio
        // posterior en la promoción no lo cambie.
        window.setTimeout(guardarArticulosRegalosBingo, 1500);
        setPremioBingoGanado(premio);
        enviarEventoDisplay("bingo-premio", { premio });
      });
    } catch (comprobarError) {
      console.error("No se pudo comprobar los premios de Bingo:", comprobarError);
    }
  }

  async function consumirBingo() {
    if (!entitlement?.id) return;

    setBolaBingo(null);
    setMensaje("");
    actualizarBomboGirando(false);
    desarmarVigilanteBombo();
    // Muy importante: si no se limpia aquí, al volver a montar el bombo
    // para el siguiente cliente, este seguía teniendo guardado el
    // disparador (bingoTrigger) de la jugada anterior y lo confundía con
    // uno nuevo, reproduciendo la bola de otro cliente antes de dejar
    // pulsar GIRAR BOMBO.
    setBingoTrigger(null);
    pendingBingoReservaRef.current = null;
    setEstado("bingo-waiting");
    setPremioBingoGanado(null);
    premiosYaCelebradosRef.current = new Set();

    const numeros = await cargarNumerosBingo({ ocultarSiCompleto: true });
    setBingoNumbers(numeros);

    // Antes de la primera tirada de esta sesión, comprobamos en silencio
    // (sin aplausos) qué premios ya estuvieran conseguidos de antes, para
    // no volver a "anunciarlos" si el cajero cierra y reabre el bombo del
    // mismo cliente a mitad de partida.
    if (entitlement?.customer_token) {
      comprobarPremiosBingo(entitlement.customer_token, { celebrar: false });
    }

    const restantesIniciales = Number(entitlement?.bingo_remaining || 0);
    // A petición del usuario: el Bingo se juega SIEMPRE en modo rápido,
    // tenga las bolas que tenga el pedido (antes solo se activaba con más
    // de BINGO_MODO_RAPIDO_MIN_BOLAS, dejando fuera el caso normal de 3).
    actualizarModoRapidoBingo(true);

    // Igual que la Ruleta: no se abre ninguna ventana nueva. La pantalla del
    // Televisor ya está abierta de forma permanente (lojo-ruleta-display) y
    // reacciona sola a este aviso, igual que ya hace con la ruleta. Se le
    // manda el mismo bombo (BingoDrumStage) y el mismo historial de bolas.
    enviarEventoDisplay("bingo-waiting", {
      entrada: entitlement,
      numeros,
      bingoRemaining: restantesIniciales,
      modoRapido: true,
    });

    // Modo rápido siempre activo: se dispara sola la primera bola, sin
    // esperar a que el cajero pulse GIRAR BOMBO.
    window.setTimeout(() => { girarBombo(); }, BINGO_MODO_RAPIDO_PAUSA_MS);
  }

  async function girarBombo() {
    if (!entitlement?.id || bomboGirandoRef.current) return;

    const qrCode = normalizarCodigo(entitlement.code || codigo);

    setMensaje("");
    actualizarBomboGirando(true);
    // Se arma AQUÍ, antes incluso de llamar a Supabase: si la petición se
    // queda colgada sin responder (ni éxito ni error), antes el vigilante
    // nunca llegaba a activarse porque solo arrancaba después de que esa
    // petición terminara.
    armarVigilanteBombo();

    try {
      const { data: raw, error: reserveError } = await supabase.rpc(
        "reserve_game_bingo_ball_by_code",
        { p_code: qrCode }
      );
      const reservation = Array.isArray(raw) ? raw[0] : raw;

      if (reserveError || !reservation?.ok) {
        throw new Error(
          reservation?.message || reserveError?.message || "No se pudo reservar la bola."
        );
      }

      const ballNumber = Number(reservation.ball_number);
      const reservationToken = String(reservation.reservation_token || "");

      if (!Number.isInteger(ballNumber) || ballNumber < 1 || !reservationToken) {
        throw new Error("Supabase no devolvió una reserva válida.");
      }

      pendingBingoReservaRef.current = { ballNumber, reservationToken, qrCode };

      // ¿Esta bola abre un cartón nuevo? (el anterior quedó completo). Se
      // vacía el bombo en el TPV y en la TV ANTES de la animación, para que
      // el cartón nuevo empiece de cero. Se compara también con la ronda
      // conocida por si otra caja fue la que abrió el cartón.
      const rondaReserva = Number(reservation.ronda) || 1;
      const rondaConocida = ultimaRondaBingoRef.current;
      ultimaRondaBingoRef.current = rondaReserva;
      if (reservation.nueva_ronda || (rondaConocida !== null && rondaReserva !== rondaConocida)) {
        setBingoNumbers([]);
        enviarEventoDisplay("bingo-waiting", {
          entrada: entitlement,
          numeros: [],
          bingoRemaining: Number(entitlement?.bingo_remaining || 0),
          modoRapido: modoRapidoBingoRef.current,
        });
        // Pequeña pausa para que la TV limpie el bombo antes de girar.
        await new Promise((resolve) => window.setTimeout(resolve, 400));
      }

      // Disparamos la MISMA animación del bombo a la vez en el TPV (aquí
      // debajo, vía bingoTrigger) y en el Televisor (vía el aviso
      // "bingo-spin"): ambas pantallas montan el mismo componente
      // BingoDrumStage y corren la misma secuencia (mezcla → extracción →
      // revelado), como ya hace la Ruleta con StoreWheel en las dos
      // pantallas.
      const token = Date.now();
      setBingoTrigger({ number: ballNumber, token });
      enviarEventoDisplay("bingo-spin", { entrada: entitlement, numero: ballNumber, token, modoRapido: modoRapidoBingoRef.current });
      armarVigilanteBombo();
    } catch (drawFailure) {
      desarmarVigilanteBombo();
      actualizarBomboGirando(false);
      setMensaje(drawFailure?.message || "No se pudo iniciar la extracción.");
      setEstado("error");
      enviarEventoDisplay("waiting");
    }
  }

  // Se llama quando el bombo (en el TPV) termina de revelar la bola: es el
  // momento visual exacto en el que la bola "cae", así que aprovechamos
  // para confirmar de verdad la extracción contra Supabase.
  async function onBingoRevealComplete(ballNumber) {
    const pendiente = pendingBingoReservaRef.current;
    if (!pendiente || pendiente.ballNumber !== ballNumber) return;
    desarmarVigilanteBombo();

    try {
      const { data: finalRaw, error: finalizeError } = await supabase.rpc(
        "finalize_game_bingo_ball_by_code",
        { p_code: pendiente.qrCode, p_reservation_token: pendiente.reservationToken }
      );
      const result = Array.isArray(finalRaw) ? finalRaw[0] : finalRaw;

      if (finalizeError || !result?.ok) {
        throw new Error(
          result?.message || finalizeError?.message || "No se pudo publicar la bola."
        );
      }

      const restantes = Number(result.bingo_remaining || 0);

      actualizarBomboGirando(false);
      setBolaBingo(ballNumber);
      setEntitlement((current) =>
        current
          ? {
              ...current,
              bingo_available: restantes > 0,
              bingo_remaining: restantes,
            }
          : current
      );

      if (entitlement?.customer_token) {
        comprobarPremiosBingo(entitlement.customer_token);
      }

      if (restantes <= 0 && entitlement?.mensaje_bingo_voz) {
        // Solo se dice en la última bola del pedido (cuando ya no quedan
        // más), nunca en las intermedias.
        const texto = entitlement.mensaje_bingo_voz;
        const mensaje = { texto, key: `${ballNumber}-${Date.now()}` };
        setMensajeVozFinal(mensaje);
        enviarEventoDisplay("bingo-mensaje-voz", { mensaje });
      }

      if (restantes > 0) {
        // Al cliente le quedan más bolas de este mismo pedido: nos
        // quedamos en la pantalla del bombo (no se pide el QR otra vez)
        // para que solo haga falta pulsar GIRAR BOMBO de nuevo.
        setMensaje(`Bola ${ballNumber} registrada. Quedan ${restantes} ${restantes === 1 ? "tirada" : "tiradas"} de Bingo.`);
        const numeros = await cargarNumerosBingo();
        setBingoNumbers(numeros);
        enviarEventoDisplay("bingo-waiting", {
          entrada: entitlement,
          numeros,
          bingoRemaining: restantes,
          modoRapido: modoRapidoBingoRef.current,
        });
        if (modoRapidoBingoRef.current) {
          // Modo rápido: se encadena sola la siguiente bola, sin esperar
          // a que el cajero pulse GIRAR BOMBO otra vez.
          window.setTimeout(() => { girarBombo(); }, BINGO_MODO_RAPIDO_PAUSA_MS);
        }
        return;
      }

      // Si queda Ruleta o Sorteo por jugar, se ofrece "ELEGIR SIGUIENTE
      // JUEGO" (antes solo se miraba la Ruleta y el Sorteo se perdía).
      setEstado(
        entitlement?.roulette_available || entitlement?.sorteo_available || entitlement?.lojopoly_available || entitlement?.carrera_available || entitlement?.hipodromo_available
          ? "bingo-result-with-roulette"
          : "bingo-result"
      );

      enviarEventoDisplay("bingo-result", {
        entrada: entitlement,
        numero: ballNumber,
        bingoRemaining: restantes,
      });
    } catch (finalizeFailure) {
      actualizarBomboGirando(false);
      setMensaje(finalizeFailure?.message || "No se pudo publicar la bola.");
      setEstado("error");
      enviarEventoDisplay("waiting");
    } finally {
      pendingBingoReservaRef.current = null;
    }
  }

  async function girar() {
    if (!entrada || girando) return;

    try {
      getAudioContext().resume?.();
    } catch {}

    setPremioFinal(null);
    setPremioObjetivo(null);
    setMensaje("");

    const tiradasUsadasAntes = obtenerTiradasUsadasEntrada(entrada);
    const tiradasTotalesAntes = obtenerTiradasTotalesEntrada(entrada);
    const tiradasRestantesAntes = Math.max(0, tiradasTotalesAntes - tiradasUsadasAntes);

    if (tiradasRestantesAntes <= 0) {
      stopSpinSound();
      setGirando(false);
      setMensaje("Este código ya no tiene tiradas disponibles.");
      setEstado("used");
      return;
    }

    const prize = seleccionarPremioRuleta(premios);

    if (!prize) {
      stopSpinSound();
      setGirando(false);
      setMensaje("No se pudo seleccionar premio.");
      setEstado("error");
      return;
    }

    setPremioObjetivo(prize);
    setGirando(true);
    startSpinSound(SPIN_DURATION_MS);

    enviarEventoDisplay("spin", {
      entrada,
      premios,
      premio: prize,
    });

    window.setTimeout(async () => {
      stopSpinSound();

      try {
        const entryActualizada = await actualizarSaldoTiradas(entrada, prize, entitlement?.code || codigo);

        setEntrada(entryActualizada);
        setPremioFinal(prize);
        setPremioObjetivo(null);
        setGirando(false);
        setEntitlement((current) => current ? ({
          ...current,
          roulette_available: obtenerTiradasRestantesEntrada(entryActualizada) > 0,
          roulette_remaining: obtenerTiradasRestantesEntrada(entryActualizada),
        }) : current);
        setEstado("result");

        enviarEventoDisplay("result", {
          entrada: entryActualizada,
          premios,
          premio: prize,
        });

        if (prize.tipo_sonido === "sirena" || prize.tipo_sonido === "jackpot") {
          playSirena();
        } else {
          playCampana();
        }
      } catch (error) {
        console.error(error);
        setPremioObjetivo(null);
        setGirando(false);
        setMensaje(
          error?.message ||
            "No se pudo registrar la tirada. No vuelvas a girar hasta comprobar la conexión."
        );
        setEstado("error");
        enviarEventoDisplay("waiting");
      }
    }, SPIN_DURATION_MS);
  }

  function prepararSiguienteTirada() {
    if (!entrada || obtenerTiradasRestantesEntrada(entrada) <= 0) {
      finalizarPartida();
      return;
    }

    setPremioFinal(null);
    setPremioObjetivo(null);
    setMensaje("");
    setEstado("ready");
    enviarEventoDisplay("ready", {
      entrada,
      premios,
    });
  }

  function continuarTrasRuleta() {
    setPremioFinal(null);
    setPremioObjetivo(null);
    setMensaje("");

    if (entitlement?.bingo_available || entitlement?.sorteo_available || entitlement?.lojopoly_available || entitlement?.carrera_available || entitlement?.hipodromo_available) {
      const juegosDisponibles = [
        entitlement?.roulette_available,
        entitlement?.bingo_available,
        entitlement?.sorteo_available,
        entitlement?.lojopoly_available,
        entitlement?.carrera_available,
        entitlement?.hipodromo_available,
      ].filter(Boolean).length;

      setEstado(
        juegosDisponibles > 1
          ? "game-choice"
          : entitlement?.bingo_available
            ? "bingo-ready"
            : entitlement?.sorteo_available
              ? "sorteo-ready"
              : entitlement?.lojopoly_available
                ? "lojopoly-ready"
                : entitlement?.carrera_available
                  ? "carrera-ready"
                  : "hipodromo-ready"
      );
      return;
    }

    if (entitlement?.roulette_available && entrada && obtenerTiradasRestantesEntrada(entrada) > 0) {
      setEstado("ready");
      return;
    }

    finalizarPartida();
  }

  // Botón «SIGUIENTE JUEGO»: si queda más de uno se elige; si solo queda uno,
  // se va directo a él (los que juegan solos empiezan sin tocar nada más).
  function siguienteJuego() {
    if (entitlement?.roulette_available) setEstado("game-choice");
    else continuarTrasRuleta();
  }

  async function consumirSorteo() {
    if (!entitlement?.id || !entitlement?.code) return;

    setProcesandoSorteo(true);
    setMensaje("");

    try {
      const { data, error } = await supabase.rpc("revelar_numeros_sorteo", {
        p_code: entitlement.code,
      });
      if (error) throw error;

      const resultado = Array.isArray(data) ? data[0] : data;
      if (!resultado?.ok) {
        throw new Error("No se pudieron sortear los números de Sorteo para este código.");
      }

      const numeros = resultado.numbers || [];

      setEntitlement((current) =>
        current ? { ...current, sorteo_available: false, sorteo_numbers: numeros } : current
      );
      setEstado("sorteo-result");

      enviarEventoDisplay("sorteo", {
        entrada: entitlement,
        numeros,
      });
    } catch (error) {
      console.error("No se pudo revelar el Sorteo:", error);
      setMensaje(error?.message || "No se pudo mostrar el número de Sorteo.");
      setEstado("error");
    } finally {
      setProcesandoSorteo(false);
    }
  }

  // ---------------- LojoPoly ----------------
  async function consultarLojoPoly(code) {
    try {
      const { data, error } = await supabase.rpc("lojopoly_estado_qr", { p_code: code });
      if (error) throw error;
      return data?.ok && Number(data.pendientes) > 0 ? data : null;
    } catch (err) {
      // Si la migración de LojoPoly aún no está aplicada, se ignora.
      console.warn("No se pudo comprobar LojoPoly para este QR:", err);
      return null;
    }
  }

  async function abrirLojoPoly() {
    if (!entitlement?.code) return;
    setMensaje("");
    setLojopolyTirada(null);
    setLojopolyResultado("");
    setLojopolyPremios([]);
    lojopolyCodigoRef.current = entitlement.code;
    try {
      const { data, error } = await supabase.rpc("lojopoly_tablero_qr", { p_code: entitlement.code });
      if (error) throw error;
      if (!data?.ok) throw new Error("No se encontró el tablero de LojoPoly de este pedido.");
      setLojopolyTablero(data);
      setEstado("lojopoly");
      enviarEventoDisplay("lojopoly", {
        tablero: data,
        clienteNombre: data.cliente_nombre || entitlement.customer_name || "",
        pendientes: entitlement.lojopoly_pendientes ?? null,
      });
      // Primera tirada automática, tras dejar ver el tablero en la TV.
      if (Number(entitlement.lojopoly_pendientes) > 0) programarTiradaLojoPoly(1800);
    } catch (err) {
      console.error("No se pudo abrir LojoPoly:", err);
      setMensaje(err?.message || "No se pudo abrir LojoPoly.");
      setEstado("error");
    }
  }

  async function tirarLojoPoly() {
    const codigoQr = lojopolyCodigoRef.current;
    if (!codigoQr || lojopolyRodandoRef.current) return;
    lojopolyRodandoRef.current = true;
    setLojopolyRodando(true);
    try {
      const { data, error } = await supabase.rpc("lojopoly_tirar_qr", { p_code: codigoQr });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.mensaje || "No se pudo tirar el dado.");

      const tirada = { ...data, token: `${Date.now()}-${Math.random()}` };
      const pendientes = Number(data.pendientes) || 0;
      setEntitlement((actual) =>
        actual ? { ...actual, lojopoly_pendientes: pendientes, lojopoly_available: pendientes > 0 } : actual
      );
      setLojopolyTirada(tirada);
      enviarEventoDisplay("lojopoly-tirada", {
        tirada,
        clienteNombre: lojopolyTablero?.cliente_nombre || entitlement?.customer_name || "",
        pendientes,
      });
    } catch (err) {
      console.error("Error en la tirada de LojoPoly:", err);
      lojopolyRodandoRef.current = false;
      setLojopolyRodando(false);
      setLojopolyResultado(err?.message || "No se pudo tirar el dado.");
    }
  }

  function terminarTiradaLojoPoly(tirada) {
    lojopolyRodandoRef.current = false;
    setLojopolyRodando(false);
    if (tirada.premio) {
      // Aviso a la pantalla de almacén: hay un regalo de LojoPoly por entregar.
      notificarPremioBingo({
        juego: "lojopoly",
        customerToken: entitlement?.customer_token || "",
        customerName: lojopolyTablero?.cliente_nombre || entitlement?.customer_name || "",
        tipo: "lojopoly",
        etiqueta:
          tirada.resultado === "grupo_completado"
            ? `LojoPoly · Grupo ${tirada.casilla?.grupo_nombre || tirada.premio.grupo || ""}`.trim()
            : "LojoPoly",
        premioNombre: tirada.premio.texto || "",
      });
    }
    if (tirada.premio?.texto) {
      setLojopolyPremios((actual) => [
        ...actual,
        tirada.resultado === "grupo_completado"
          ? `Grupo ${tirada.casilla?.grupo_nombre || ""}: ${tirada.premio.texto}`
          : tirada.premio.texto,
      ]);
    }
    // Siguiente tirada automática, con más pausa si ha habido premio para
    // que se vea bien la celebración en la TV.
    if (lojopolyCodigoRef.current && Number(tirada.pendientes) > 0) {
      programarTiradaLojoPoly(
        tirada.resultado === "grupo_completado" ? 6500 : tirada.resultado === "premio_instantaneo" ? 4000 : 2600
      );
    }
    setLojopolyTablero(tirada.tablero || lojopolyTablero);
    const nombre = tirada.casilla?.nombre || "";
    const textos = {
      nueva: `Casilla nueva: ${nombre}`,
      repetida: `Casilla repetida: ${nombre}`,
      grupo_completado: `¡GRUPO ${tirada.casilla?.grupo_nombre || ""} COMPLETADO! Entregar: ${tirada.premio?.texto || tirada.casilla?.grupo_premio || "premio del grupo"}`,
      premio_instantaneo: `Premio instantáneo: ${tirada.premio?.texto || ""}. Entregar en caja.`,
      sin_premio: "Casilla especial sin premio esta vez.",
      descanso: "Descanso.",
      salida: "Salida.",
    };
    const extra = tirada.paso_salida && tirada.tirada_extra ? " Ha pasado por Salida: +1 tirada." : "";
    setLojopolyResultado(`Dado: ${tirada.dado}. ${textos[tirada.resultado] || ""}${extra}`);
  }

  // ---------------- La Loca Carrera ----------------
  async function consultarCarrera(code) {
    if (!LOCA_CARRERA_ACTIVA) return null;
    try {
      const { data, error } = await supabase.rpc("carrera_estado_qr", { p_code: code });
      if (error) throw error;
      return data?.ok && Number(data.pendientes) > 0 ? data : null;
    } catch (err) {
      console.warn("No se pudo comprobar La Loca Carrera para este QR:", err);
      return null;
    }
  }

  async function consultarHipodromo(code) {
    try {
      const { data, error } = await supabase.rpc("hipodromo_estado_qr", { p_code: code });
      if (error) throw error;
      return data?.ok && Number(data.pendientes) > 0 ? data : null;
    } catch (err) {
      console.warn("No se pudo comprobar el Grand National para este QR:", err);
      return null;
    }
  }

  // Aviso de REGALO en la pantalla de almacén: queda en 🎁 Regalos.
  function premioHipodromo({ etiqueta, texto, clienteNombre }) {
    notificarPremioBingo({
      juego: "hipodromo",
      customerToken: entitlement?.customer_token || entitlement?.hipodromo?.cliente_token || "",
      customerName: clienteNombre || entitlement?.customer_name || "",
      tipo: "hipodromo",
      etiqueta,
      premioNombre: texto,
    });
  }

  function abrirCarrera() {
    if (!entitlement?.code) return;
    setMensaje("");
    setCarreraLineas([]);
    setCarreraPremios([]);
    carreraCodigoRef.current = entitlement.code;
    setEstado("carrera");
    enviarEventoDisplay("carrera", { clienteNombre: entitlement.customer_name || "" });
    // Primera tirada tras dejar que la TV muestre el tablero.
    if (Number(entitlement.carrera_pendientes) > 0) programarTiradaCarrera(tvYaAbierta() ? 3000 : 300);
  }

  async function tirarCarrera() {
    const codigoQr = carreraCodigoRef.current;
    if (!codigoQr || carreraRodandoRef.current) return;
    carreraRodandoRef.current = true;
    setCarreraRodando(true);
    try {
      const { data, error } = await supabase.rpc("carrera_tirar_qr", { p_code: codigoQr });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.mensaje || "No se pudo tirar el dado.");

      const tirada = { ...data, token: `${Date.now()}-${Math.random()}` };
      const pendientes = Number(data.pendientes) || 0;
      setEntitlement((actual) =>
        actual ? { ...actual, carrera_pendientes: pendientes, carrera_available: pendientes > 0 } : actual
      );
      enviarEventoDisplay("carrera-tirada", { tirada });
      // Se espera a que la TV termine la película de la tirada (avisa por
      // utils/carreraCanal.js). Por si no avisa: máximo 90 s, o casi nada
      // si la TV no está abierta.
      const timer = window.setTimeout(() => terminarTiradaCarrera(tirada), tvYaAbierta() ? 90000 : 800);
      carreraEsperaRef.current = { token: tirada.token, tirada, timer };
    } catch (err) {
      console.error("Error en la tirada de La Loca Carrera:", err);
      carreraRodandoRef.current = false;
      setCarreraRodando(false);
      setCarreraLineas((actual) => [...actual, `⚠️ ${err?.message || "No se pudo tirar el dado."}`]);
    }
  }

  function textoTiradaCarrera(t) {
    const navidad = carreraNavidadRef.current;
    const nombresVillano = navidad
      ? { melon: "el Ogro", jubilado: "el Tacaño", vieja: "Loco Lon" }
      : { melon: "el Melón Cabezón", jubilado: "el Jubilado", vieja: "Lucas" };
    // En Navidad el héroe lo elige la TV (Papá Noel, el Mijita...): aquí no se nombra.
    const nombresAmigo = navidad ? {} : { jose_luis: "José Luis", rafa: "Rafa" };
    const partes = [`${Number(t.desde) <= 1 ? "Desde la salida, dado" : "Dado"} ${t.dado}: casilla ${t.casilla_dado}.`];
    (t.eventos || []).forEach((e) => {
      if (e.tipo === "rebote") partes.push(`Se pasa de la meta y rebota a la ${e.vuelve_a}.`);
      if (e.tipo === "palet" || e.tipo === "lojo") partes.push(`${e.tipo === "palet" ? "¡Palet!" : "¡Lojo!"} Salta a la ${e.a} y tira otra vez.`);
      if (e.tipo === "villano") {
        const v = nombresVillano[e.villano] || "un villano";
        partes.push(
          e.anulado
            ? `Le atrapa ${v}, pero ${nombresAmigo[e.amigo] || (navidad ? "un héroe de Cash Lojo" : "un amigo")} le salva.`
            : e.villano === "vieja" && !navidad
              ? `Le atrapa ${v}: vuelve a la salida.`
              : `Le atrapa ${v}: retrocede a la ${e.a}.`
        );
      }
      if (e.tipo === "comodin") partes.push("🃏 Tirada extra de comodín.");
      if (e.tipo === "premio") partes.push(`🎁 ¡PREMIO! ${e.premio?.texto || e.premio?.articulo?.nombre || ""}`.trim());
      if (e.tipo === "mitad") partes.push(`🚩 ¡Ha pasado la mitad! PREMIO: ${e.premio?.texto || e.premio?.articulo?.nombre || ""}`.trim());
      if (e.tipo === "meta") partes.push("🏆 ¡HA GANADO LA CARRERA!");
    });
    if (!(t.eventos || []).some((e) => e.tipo === "palet" || e.tipo === "lojo" || e.tipo === "rebote" || e.tipo === "villano"))
      partes.push(`Queda en la ${t.hasta}.`);
    return partes.join(" ");
  }

  function terminarTiradaCarrera(tirada) {
    const espera = carreraEsperaRef.current;
    if (!espera || espera.token !== tirada.token) return;
    window.clearTimeout(espera.timer);
    carreraEsperaRef.current = null;
    carreraRodandoRef.current = false;
    setCarreraRodando(false);
    setCarreraLineas((actual) => [...actual, textoTiradaCarrera(tirada)]);
    (tirada.eventos || []).forEach((e) => {
      if (e.tipo === "premio" || e.tipo === "meta" || e.tipo === "mitad") {
        const p = e.premio || {};
        const articulo = p.articulo?.nombre ? `${p.cantidad || 1} ${p.formato || ""} de ${p.articulo.nombre}`.replace(/\s+/g, " ") : "";
        const texto = [p.texto, articulo].filter(Boolean).join(" · ") || "Premio";
        setCarreraPremios((actual) => [
          ...actual,
          e.tipo === "meta" ? `🏆 PREMIO FINAL: ${texto}` : e.tipo === "mitad" ? `🚩 Premio de la mitad: ${texto}` : `Casilla ${e.casilla}: ${texto}`,
        ]);
        // Aviso de REGALO en la pantalla de almacén (igual que Bingo y
        // LojoPoly): el premio queda en 🎁 Regalos para marcarlo entregado.
        notificarPremioBingo({
          juego: "carrera",
          customerToken: entitlement?.customer_token || "",
          customerName: tirada.cliente_nombre || entitlement?.customer_name || "",
          tipo: "carrera",
          etiqueta:
            e.tipo === "meta"
              ? "Loca Carrera · ¡META!"
              : e.tipo === "mitad"
                ? "Loca Carrera · Mitad del tablero"
                : `Loca Carrera · Casilla ${e.casilla ?? ""}`.trim(),
          premioNombre: texto,
        });
      }
    });
    if (carreraCodigoRef.current && Number(tirada.pendientes) > 0 && !tirada.terminada) programarTiradaCarrera(400);
  }

  // Pasa a "siguiente" ya, o tras la celebración de la TV si el cliente
  // acaba de sumar puntos en Cliente del mes.
  function seguirTrasCelebracion(siguiente, resultadoClienteMes) {
    if (!resultadoClienteMes?.sumado) {
      setEstado(siguiente);
      return;
    }
    let ms = duracionAnimacionPuntosClienteMes(resultadoClienteMes) + 300;
    setBromaEnTV(false);
    trasCelebracionRef.current = siguiente;
    celebracionFinAtRef.current = Date.now() + ms;
    setCelebracionFinAt(celebracionFinAtRef.current);
    setEstado("cliente-mes-celebrando");
    if (celebracionTimerRef.current) window.clearTimeout(celebracionTimerRef.current);
    celebracionTimerRef.current = window.setTimeout(() => {
      celebracionTimerRef.current = null;
      setEstado(trasCelebracionRef.current || "cliente-mes");
    }, ms);

    // Broma al líder activada y este cliente va 1º: en la TV sale la broma,
    // que dura más; se alarga la espera del TPV para no cortarla.
    if (Number(resultadoClienteMes.posicion) === 1) {
      supabase
        .from("cliente_mes_config")
        .select("broma_lider, broma_revelar")
        .eq("id", 1)
        .maybeSingle()
        .then(({ data, error }) => {
          if (error || !data?.broma_lider || !celebracionTimerRef.current) return;
          const msBroma = duracionBromaLider(data.broma_revelar !== false) + 300;
          if (msBroma <= ms) return;
          setBromaEnTV(true);
          const extra = msBroma - ms;
          ms = msBroma;
          window.clearTimeout(celebracionTimerRef.current);
          const quedan = Math.max(0, celebracionFinAtRef.current - Date.now()) + extra;
          celebracionFinAtRef.current = Date.now() + quedan;
          setCelebracionFinAt(celebracionFinAtRef.current);
          celebracionTimerRef.current = window.setTimeout(() => {
            celebracionTimerRef.current = null;
            setEstado(trasCelebracionRef.current || "cliente-mes");
          }, quedan);
        });
    }
  }

  // "Saltar animación" (o cerrar): corta la espera y, si avisarTV, también
  // la celebración de la pantalla grande. Devuelve si había una en curso.
  function cancelarEsperaCelebracion(avisarTV = true) {
    const habia = Boolean(celebracionTimerRef.current);
    if (celebracionTimerRef.current) {
      window.clearTimeout(celebracionTimerRef.current);
      celebracionTimerRef.current = null;
    }
    if (habia && avisarTV) enviarEventoDisplay("cliente-mes-saltar");
    return habia;
  }

  function saltarCelebracion() {
    cancelarEsperaCelebracion(true);
    setEstado(trasCelebracionRef.current || "cliente-mes");
  }

  useEffect(() => () => {
    if (celebracionTimerRef.current) window.clearTimeout(celebracionTimerRef.current);
  }, []);

  function reset() {
    cancelarEsperaCelebracion(true);
    cancelarTiradasLojoPoly();
    cancelarTiradasCarrera();
    setCarreraRodando(false);
    setCarreraLineas([]);
    setCarreraPremios([]);
    setLojopolyPremios([]);
    setLojopolyTablero(null);
    setLojopolyTirada(null);
    setLojopolyRodando(false);
    setLojopolyResultado("");
    stopSpinSound();
    setCodigo("");
    setEntrada(null);
    setEntitlement(null);
    setClienteMesResultado(null);
    setBolaBingo(null);
    setPremios([]);
    setEstado("idle");
    setMensaje("");
    setGirando(false);
    setPremioFinal(null);
    setPremioObjetivo(null);
    actualizarBomboGirando(false);
    desarmarVigilanteBombo();
    setBingoTrigger(null);
    setBingoNumbers([]);
    actualizarModoRapidoBingo(false);
    pendingBingoReservaRef.current = null;
    // Al volver a estar listos para el siguiente cliente (cursor de nuevo
    // en el campo de escaneo), la pantalla grande pasa a mostrar el Bingo
    // en reposo — es el aviso "waiting", que ahora significa eso en vez de
    // la Ruleta (ver DisplayPage.jsx).
    enviarEventoDisplay("waiting");

    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
  }

  // Se llama al terminar de jugar de verdad (botones "FINALIZAR ›", los
  // puntos donde ya no queda nada más que jugar, y ahora también la ×
  // cuando ya no quedan juegos pendientes — ver cerrarOFinalizar).
  // Antes navegaba a "?admin&seccion=pedidos" (cambio de URL); ahora se
  // queda en esta misma pestaña y solo muestra el panel de Pedidos
  // recibidos incrustado, ver mostrarPedidosRecibidos más abajo.
  // Al terminar, si este mismo cliente tiene más QR pendientes (de otros
  // pedidos/días), "Pedidos recibidos" se abre directamente en la vista
  // "QR pendientes" filtrada a ese cliente; si no, en la vista de Pedidos.
  async function finalizarPartida() {
    if (finalizandoRef.current) return;
    finalizandoRef.current = true;
    const cliente = entitlement
      ? {
          customerToken: entitlement.customer_token,
          customerName: entitlement.customer_name,
          orderIdActual: entitlement.order_id,
        }
      : {};
    reset();
    try {
      const quedanMasQr = await prepararVueltaTrasJugar(cliente);
      // Si ya no le quedan más QR por jugar y tiene regalos por entregar,
      // "Pedidos recibidos" se abre en 🎁 Regalos con solo los de ese cliente.
      if (!quedanMasQr) await prepararRegalosTrasJugar(cliente);
    } finally {
      finalizandoRef.current = false;
      setMostrarPedidosRecibidos(true);
    }
  }

  // Vuelve del panel de Pedidos recibidos a la pantalla de escaneo, sin
  // recargar ni cambiar de URL, y deja el cursor listo en el campo de
  // código para el siguiente cliente.
  function volverAEscanear() {
    setMostrarPedidosRecibidos(false);
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
  }

  // Botón × (Escáner, Bingo o Ruleta): si a este pedido ya no le queda
  // ningún juego disponible, se considera terminado del todo y se vuelve a
  // Pedidos Recibidos igual que con FINALIZAR. Si todavía le quedan
  // juegos (o no se había llegado a escanear nada), solo cancela sin
  // navegar a ningún sitio, como hacía siempre.
  function cerrarOFinalizar() {
    if (!entitlement) {
      reset();
      return;
    }
    const quedanJuegos = Boolean(
      entitlement.bingo_available ||
        entitlement.roulette_available ||
        entitlement.sorteo_available ||
        entitlement.lojopoly_available ||
        entitlement.carrera_available ||
        entitlement.hipodromo_available
    );
    if (quedanJuegos) {
      reset();
    } else {
      finalizarPartida();
    }
  }

  function manejarSubmit(event) {
    event.preventDefault();
    validarCodigo();
  }

  const premioImagen = getPrizeImageUrl(premioFinal);
  const tiradasTotales = obtenerTiradasTotalesEntrada(entrada);
  const tiradasUsadas = obtenerTiradasUsadasEntrada(entrada);
  const tiradasRestantes = obtenerTiradasRestantesEntrada(entrada);
  const esJackpot =
    premioFinal?.tipo_sonido === "jackpot" || premioFinal?.tipo_sonido === "sirena";

  if (mostrarPedidosRecibidos) {
    return (
      <main style={styles.pedidosPage}>
        <section style={styles.pedidosHeader}>
          <h1 style={styles.pedidosTitle}>📋 Pedidos recibidos</h1>
          <button type="button" onClick={volverAEscanear} style={styles.pedidosVolverButton}>
            ← Volver a escanear
          </button>
        </section>
        <div style={styles.pedidosContenido}>
          <PedidosExportar />
        </div>
      </main>
    );
  }

  return (
    <main style={styles.page}>
      <SirenaPedidos jugando={!["idle", "error", "used"].includes(estado)} />
      <style>
        {`
          @keyframes lojoBulbPulse {
            from { opacity: .55; filter: brightness(.75); }
            to { opacity: 1; filter: brightness(1.35); }
          }

          @keyframes lojoIdleLightsRotate {
            from { transform: rotate(0deg); }
            to { transform: rotate(360deg); }
          }

          @keyframes lojoPrizePop {
            0% { transform: scale(.72); opacity: 0; }
            55% { transform: scale(1.07); opacity: 1; }
            100% { transform: scale(1); opacity: 1; }
          }

          @keyframes lojoBingoDrumSpin { to { transform: rotate(360deg); } }

          @keyframes lojoFloat {
            0%, 100% { transform: translateY(0); }
            50% { transform: translateY(-10px); }
          }

          @media (max-width: 950px) {
            .store-game-layout {
              grid-template-columns: 1fr !important;
            }
          }
        `}
      </style>

      <div style={styles.confettiLayer}>
        {Array.from({ length: 34 }, (_, index) => (
          <span
            key={index}
            style={{
              ...styles.confetti,
              left: `${(index * 37) % 100}%`,
              top: `${(index * 19) % 92}%`,
              background: ["#ef4444", "#facc15", "#22c55e", "#06b6d4", "#a855f7"][index % 5],
              animationDelay: `${index * 0.08}s`,
            }}
          />
        ))}
      </div>

      <section style={styles.header}>
        <div style={styles.validBadge}>
          <span style={styles.shield}>🛡️</span>
          <span>
            <strong>Promoción válida</strong>
            <small>hasta fin de campaña</small>
          </span>
        </div>

        <div style={styles.titleBlock}>
          <h1 style={styles.mainTitle}>¡GIRA Y GANA!</h1>
          <p style={styles.subtitle}>
            Por confiar en <strong>Lojo</strong>, hoy puedes ganar un premio sorpresa.
          </p>
        </div>

        <button type="button" onClick={cerrarOFinalizar} style={styles.closeButton}>
          ×
        </button>
      </section>

      {clienteMesResultado && estado !== "idle" && estado !== "loading" && estado !== "cliente-mes" && estado !== "cliente-mes-celebrando" && (
        <section style={clienteMesResultado.sumado ? styles.clienteMesBannerOk : styles.clienteMesBannerNo}>
          <span style={styles.clienteMesBannerIcono}>🏆</span>
          <span>
            <strong>Cliente del mes · </strong>
            {textoClienteMes(clienteMesResultado)}
          </span>
        </section>
      )}

      {estado === "cliente-mes-celebrando" && (
        <section style={styles.card}>
          <div style={styles.celebraTPV}>
            <div style={styles.celebraTPVIcono}>🏆🛒📯</div>
            {bromaEnTV ? (
              <h2 style={{ margin: "4px 0 6px" }}>🖥️ ¡Mirad la TV grande! 😏</h2>
            ) : (
              <>
            {/* Sin puntos en el TPV: se descubren SOLO jugando en la TV grande. */}
            <h2 style={{ margin: "4px 0 6px" }}>
              ¡{clienteMesResultado?.nombre || entitlement?.customer_name || "El cliente"} suma en Cliente del mes!
            </h2>
            <p style={styles.info}>🖥️ Mirad la TV grande para ver cuántos puntos consigue.</p>
              </>
            )}
            <BarraEsperaCelebracion finAt={celebracionFinAt} />
            <button type="button" onClick={saltarCelebracion} style={styles.saltarCelebraButton}>
              Saltar animación ›
            </button>
          </div>
        </section>
      )}

      {estado === "cliente-mes" && entitlement && (
        <section style={styles.card}>
          <h2 style={styles.cardTitle}>QR válido · Pedido identificado</h2>
          <p style={styles.info}>Cliente: <strong>{entitlement.customer_name || "sin nombre"}</strong></p>
          <div style={styles.bingoResultBox}>
            <div style={styles.clienteMesGrande}>
              🏆
            </div>
            <h2 style={{ margin: 0 }}>
              {clienteMesResultado?.sumado ? "¡Suma en Cliente del mes!" : "Cliente del mes"}
            </h2>
            <p style={styles.info}>{textoClienteMes(clienteMesResultado)}</p>
            <button type="button" onClick={finalizarPartida} style={styles.nextButton}>FINALIZAR ›</button>
          </div>
        </section>
      )}

      {(estado === "idle" ||
        estado === "loading" ||
        estado === "error" ||
        estado === "used") && (
        <section style={styles.card}>
          <div style={styles.cardTitleRow}>
            <h2 style={styles.cardTitle}>Escanear o introducir código</h2>
            <div style={styles.cardTitleButtons}>
              <button
                type="button"
                onClick={abrirDisplayTVGrande}
                style={styles.verPedidosButton}
              >
                🖥️ Abrir TV grande
              </button>
              <button
                type="button"
                onClick={() => setMostrarPedidosRecibidos(true)}
                style={styles.verPedidosButton}
              >
                📋 Pedidos recibidos
              </button>
            </div>
          </div>

          <form onSubmit={manejarSubmit} style={styles.form}>
            <input
              ref={inputRef}
              value={codigo}
              onChange={(event) => setCodigo(event.target.value.toUpperCase())}
              onFocus={(event) => event.target.select()}
              placeholder="••••••••"
              autoComplete="off"
              type="password"
              inputMode="text"
              style={styles.input}
            />

            <button
              type="submit"
              disabled={estado === "loading"}
              style={styles.validateButton}
            >
              <Search size={24} />
              VALIDAR
            </button>
          </form>

          {estado === "loading" && <p style={styles.info}>Validando código...</p>}

          {(estado === "error" || estado === "used") && (
            <div style={estado === "used" ? styles.usedBox : styles.errorBox}>
              <XCircle size={40} />
              <strong>{mensaje}</strong>

              {entrada?.played_at && (
                <span>
                  Utilizado: {new Date(entrada.played_at).toLocaleString("es-ES")}
                </span>
              )}
            </div>
          )}
        </section>
      )}

      {(estado === "game-choice" || estado === "bingo-ready" || estado === "sorteo-ready" || estado === "lojopoly-ready" || estado === "carrera-ready" || estado === "hipodromo-ready" || estado === "bingo-result" || estado === "bingo-result-with-roulette" || estado === "sorteo-result") && entitlement && (
        <section style={styles.card}>
          <h2 style={styles.cardTitle}>QR válido · Pedido identificado</h2>
          <p style={styles.info}>Cliente: <strong>{entitlement.customer_name || "sin nombre"}</strong></p>
          <p style={styles.info}>Pedido: <strong>{entitlement.order_id || "sin referencia"}</strong></p>

          {(estado === "game-choice" || estado === "bingo-ready" || estado === "sorteo-ready" || estado === "lojopoly-ready" || estado === "carrera-ready" || estado === "hipodromo-ready") && (
            <div style={styles.gameChoiceGrid}>
              {entitlement.bingo_available && (
                <button type="button" onClick={consumirBingo} disabled={procesandoBingo} style={styles.bingoActionButton}>
                  🎱 {procesandoBingo ? "ABRIENDO BOMBO..." : "ABRIR BOMBO"}
                </button>
              )}
              {entitlement.roulette_available && entrada && (
                <button
                  type="button"
                  onClick={() => {
                    setEstado("ready");
                    // El botón antes solo cambiaba la pantalla del TPV: si
                    // antes se había jugado Bingo en el mismo pedido, la TV
                    // se quedaba mostrando el bombo del Bingo para siempre,
                    // porque nunca se le avisaba de que tocaba pasar a la
                    // Ruleta. Sin este aviso, la Ruleta "gira" en el TPV
                    // pero el premio nunca se ve en la pantalla grande.
                    enviarEventoDisplay("ready", { entrada: entitlement, premios });
                  }}
                  style={styles.rouletteActionButton}
                >
                  🎡 ABRIR RULETA
                </button>
              )}
              {entitlement.sorteo_available && (
                <button type="button" onClick={consumirSorteo} disabled={procesandoSorteo} style={styles.sorteoActionButton}>
                  🎟️ {procesandoSorteo ? "REVELANDO NÚMERO..." : "VER NÚMERO DE SORTEO"}
                </button>
              )}
              {entitlement.lojopoly_available && (
                <button type="button" onClick={abrirLojoPoly} style={styles.lojopolyActionButton}>
                  🎲 LOJOPOLY ({entitlement.lojopoly_pendientes} {Number(entitlement.lojopoly_pendientes) === 1 ? "tirada" : "tiradas"})
                </button>
              )}
              {entitlement.carrera_available && (
                <button type="button" onClick={abrirCarrera} style={styles.carreraActionButton}>
                  🏁 LOCA CARRERA ({entitlement.carrera_pendientes} {Number(entitlement.carrera_pendientes) === 1 ? "tirada" : "tiradas"})
                </button>
              )}
              {entitlement.hipodromo_available && (
                <button type="button" onClick={() => setEstado("hipodromo")} style={styles.hipodromoActionButton}>
                  🏇 GRAND NATIONAL ({entitlement.hipodromo.pendientes} {Number(entitlement.hipodromo.pendientes) === 1 ? "tirada" : "tiradas"})
                </button>
              )}
            </div>
          )}

          {(estado === "bingo-result" || estado === "bingo-result-with-roulette") && (
            <div style={styles.bingoResultBox}>
              <div style={styles.bingoBall}>{bolaBingo}</div>
              <h2 style={{ margin: 0 }}>Bola registrada</h2>
              <p style={styles.info}>El cartón del cliente se actualizará en tiempo real si contiene este número.</p>
              {estado === "bingo-result-with-roulette" ? (
                <button type="button" onClick={siguienteJuego} style={styles.rouletteActionButton}>SIGUIENTE JUEGO ›</button>
              ) : (
                <button type="button" onClick={finalizarPartida} style={styles.nextButton}>FINALIZAR ›</button>
              )}
            </div>
          )}

          {estado === "sorteo-result" && (
            <div style={styles.bingoResultBox}>
              <h2 style={{ margin: 0 }}>
                {(entitlement.sorteo_numbers || []).length === 1 ? "Número de Sorteo asignado" : "Números de Sorteo asignados"}
              </h2>
              <div style={styles.sorteoNumerosFila}>
                {(entitlement.sorteo_numbers || []).map((n, i) => (
                  <div key={i} style={styles.sorteoBall}>
                    <span style={styles.sorteoBallEdicion}>{n.edition_nombre}</span>
                    <span style={styles.sorteoBallNumero}>{String(n.numero).padStart(2, "0")}</span>
                  </div>
                ))}
              </div>
              <p style={styles.info}>Ya se ve reflejado en la cuadrícula de la pantalla grande.</p>
              <button
                type="button"
                onClick={() => enviarEventoDisplay("waiting", { inmediato: true })}
                style={styles.bingoActionButton}
              >
                📺 Volver a Cliente del mes en pantalla grande
              </button>
              {(entitlement.roulette_available || entitlement.bingo_available || entitlement.lojopoly_available || entitlement.carrera_available || entitlement.hipodromo_available) ? (
                <button type="button" onClick={siguienteJuego} style={styles.rouletteActionButton}>SIGUIENTE JUEGO ›</button>
              ) : (
                <button type="button" onClick={finalizarPartida} style={styles.nextButton}>FINALIZAR ›</button>
              )}
            </div>
          )}
        </section>
      )}

      {estado === "lojopoly" && entitlement && lojopolyTablero && (
        <section style={styles.card}>
          <h2 style={styles.cardTitle}>🎲 LojoPoly · {entitlement.customer_name || lojopolyTablero.cliente_nombre || "Cliente"}</h2>
          <LojoPolyJuego
            variante="tpv"
            tablero={lojopolyTablero}
            tirada={lojopolyTirada}
            clienteNombre={entitlement.customer_name || ""}
            onTerminado={terminarTiradaLojoPoly}
          />
          {lojopolyResultado && <p style={styles.lojopolyResultado}>{lojopolyResultado}</p>}
          {lojopolyPremios.length > 0 && (
            <div style={styles.lojopolyPremios}>
              <strong>🎁 Premios a entregar en caja:</strong>
              {lojopolyPremios.map((texto, i) => (
                <div key={i}>• {texto}</div>
              ))}
            </div>
          )}
          <div style={styles.gameChoiceGrid}>
            {Number(entitlement.lojopoly_pendientes) > 0 || lojopolyRodando ? (
              <div style={styles.lojopolyAuto}>
                🎲 Tirando automáticamente…{" "}
                {Number(entitlement.lojopoly_pendientes) > 0
                  ? `quedan ${entitlement.lojopoly_pendientes} ${Number(entitlement.lojopoly_pendientes) === 1 ? "tirada" : "tiradas"}`
                  : "última tirada"}
              </div>
            ) : entitlement.roulette_available || entitlement.bingo_available || entitlement.sorteo_available || entitlement.carrera_available || entitlement.hipodromo_available ? (
              <button type="button" onClick={siguienteJuego} style={styles.rouletteActionButton}>SIGUIENTE JUEGO ›</button>
            ) : (
              <button type="button" onClick={finalizarPartida} style={styles.nextButton}>FINALIZAR ›</button>
            )}
          </div>
        </section>
      )}

      {estado === "carrera" && entitlement && (
        <section style={styles.card}>
          <h2 style={styles.cardTitle}>🏁 La Loca Carrera · {entitlement.customer_name || "Cliente"}</h2>
          <p style={styles.info}>Las tiradas se ven en la pantalla grande.</p>
          {carreraLineas.length > 0 && (
            <div style={styles.lojopolyResultado}>
              {carreraLineas.map((linea, i) => (
                <div key={i}>{i + 1}. {linea}</div>
              ))}
            </div>
          )}
          {carreraPremios.length > 0 && (
            <div style={styles.lojopolyPremios}>
              <strong>🎁 Premios a entregar en caja:</strong>
              {carreraPremios.map((texto, i) => (
                <div key={i}>• {texto}</div>
              ))}
            </div>
          )}
          <div style={styles.gameChoiceGrid}>
            {Number(entitlement.carrera_pendientes) > 0 || carreraRodando ? (
              <div style={styles.carreraAuto}>
                🎲 Tirando automáticamente…{" "}
                {Number(entitlement.carrera_pendientes) > 0
                  ? `quedan ${entitlement.carrera_pendientes} ${Number(entitlement.carrera_pendientes) === 1 ? "tirada" : "tiradas"}`
                  : "última tirada"}
              </div>
            ) : entitlement.roulette_available || entitlement.bingo_available || entitlement.sorteo_available || entitlement.lojopoly_available || entitlement.hipodromo_available ? (
              <button type="button" onClick={siguienteJuego} style={styles.rouletteActionButton}>SIGUIENTE JUEGO ›</button>
            ) : (
              <button type="button" onClick={finalizarPartida} style={styles.nextButton}>FINALIZAR ›</button>
            )}
          </div>
        </section>
      )}

      {estado === "hipodromo" && entitlement?.hipodromo && (
        <section style={styles.card}>
          <h2 style={styles.cardTitle}>🏇 Grand National · {entitlement.customer_name || "Cliente"}</h2>
          <HipodromoTPV
            key={entitlement.code}
            codigo={entitlement.code}
            cliente={entitlement.hipodromo}
            onPendientes={(quedan) =>
              setEntitlement((actual) =>
                actual ? { ...actual, hipodromo_available: quedan > 0, hipodromo: { ...actual.hipodromo, pendientes: quedan } } : actual
              )
            }
            onPremio={premioHipodromo}
            onOtroJuego={
              entitlement.roulette_available || entitlement.bingo_available || entitlement.sorteo_available || entitlement.lojopoly_available || entitlement.carrera_available
                ? () => setEstado("game-choice")
                : null
            }
          >
            {entitlement.roulette_available || entitlement.bingo_available || entitlement.sorteo_available || entitlement.lojopoly_available || entitlement.carrera_available ? (
              <button type="button" onClick={siguienteJuego} style={styles.rouletteActionButton}>SIGUIENTE JUEGO ›</button>
            ) : (
              <button type="button" onClick={finalizarPartida} style={styles.nextButton}>FINALIZAR ›</button>
            )}
          </HipodromoTPV>
        </section>
      )}

      {estado === "bingo-waiting" && entitlement && (
        <section style={styles.bingoStageSection}>
          <BingoDrumStage
            numbers={bingoNumbers}
            pendingTrigger={bingoTrigger}
            onRevealComplete={onBingoRevealComplete}
            mostrarControles
            drawing={bomboGirando}
            fastMode={modoRapidoBingo}
            drawMessage={
              modoRapidoBingo
                ? "Modo rápido: muchas tiradas, salen solas."
                : bomboGirando
                  ? "Extrayendo la bola…"
                  : "Pulsa GIRAR BOMBO para extraer la bola. Se verá a la vez en la pantalla grande."
            }
            onGirar={girarBombo}
            error={estado === "error" ? mensaje : ""}
            customerName={entitlement?.customer_name || ""}
            bolasRestantes={Number.isFinite(Number(entitlement?.bingo_remaining)) ? Number(entitlement.bingo_remaining) : null}
            mensajeVozFinal={mensajeVozFinal}
            premioGanado={premioBingoGanado}
          />
        </section>
      )}

      {(estado === "ready" || estado === "result") && entrada && (
        <section className="store-game-layout" style={styles.gameLayout}>
          <div style={styles.wheelSide}>
            <StoreWheel
              premios={premios}
              girando={girando}
              premioFinal={premioFinal}
              premioObjetivo={premioObjetivo}
              onGirar={girar}
              duracionGiro={SPIN_DURATION_MS}
            />

            <div style={styles.note}>
              <span style={styles.noteIcon}>ⓘ</span>
              <span>
                Código <strong>••••••••</strong> · Cliente{" "}
                <strong>{entrada.customer_name || "sin nombre"}</strong>
                {tiradasTotales > 1 && (
                  <>
                    {" "}· Tiradas <strong>{tiradasUsadas}/{tiradasTotales}</strong>
                  </>
                )}
              </span>
            </div>
          </div>

          <div style={styles.resultPanel}>
            {!premioFinal ? (
              <div style={styles.waitPanel}>
                <CheckCircle size={72} color="#22c55e" />
                <h2>Código válido</h2>
                <p>Pulse el botón para girar la ruleta.</p>
              </div>
            ) : (
              <div
                style={{
                  ...styles.resultBox,
                  ...(esJackpot ? styles.resultBoxJackpot : {}),
                }}
              >
                <div style={styles.resultIcon}>{esJackpot ? "🚨🎉🚨" : "★ ¡ENHORABUENA! ★"}</div>

                {premioImagen ? (
                  <div style={styles.imageGlow}>
                    <img src={premioImagen} alt="" style={styles.prizeImage} />
                  </div>
                ) : (
                  <div style={styles.giftPlaceholder}>🎁</div>
                )}

                <div style={styles.hasGanado}>HAS GANADO</div>
                <strong style={styles.prizeName}>{premioFinal.nombre}</strong>

                {tiradasRestantes > 0 ? (
                  <button type="button" onClick={prepararSiguienteTirada} style={styles.nextButton}>
                    SIGUIENTE TIRADA ({tiradasRestantes}) ›
                  </button>
                ) : (
                  <button type="button" onClick={continuarTrasRuleta} style={styles.nextButton}>
                    {entitlement?.bingo_available ? "ELEGIR BINGO ›" : "FINALIZAR ›"}
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}

// Barra que se vacía mientras la TV hace la celebración.
function BarraEsperaCelebracion({ finAt }) {
  const [ahora, setAhora] = useState(() => Date.now());
  const inicioRef = useRef(Date.now());
  useEffect(() => {
    inicioRef.current = Date.now();
    const id = window.setInterval(() => setAhora(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [finAt]);
  const totalMs = Math.max(1, finAt - inicioRef.current);
  const quedaMs = Math.max(0, finAt - ahora);
  return (
    <div style={{ width: "100%", maxWidth: 420, margin: "10px auto 4px" }}>
      <div style={{ height: 12, borderRadius: 999, background: "#ede9fe", overflow: "hidden" }}>
        <div
          style={{
            height: "100%",
            width: `${(quedaMs / totalMs) * 100}%`,
            background: "linear-gradient(90deg,#7c3aed,#ff2d75)",
            transition: "width .2s linear",
          }}
        />
      </div>
      <div style={{ fontSize: 13, color: "#6b7280", marginTop: 6, fontWeight: 700 }}>
        Seguimos en {Math.ceil(quedaMs / 1000)} s
      </div>
    </div>
  );
}

function textoClienteMes(r) {
  if (!r) return "";
  // Nunca se muestran puntos en el TPV: solo se descubren en la TV grande.
  if (r.sumado) return `${r.nombre || "El cliente"} suma en la carrera. ¡Los puntos se ven en la TV grande!`;
  if (r.motivo === "ya_sumado_hoy") {
    return "Ya sumó con otro pedido para el mismo día: solo suma un pedido por día.";
  }
  if (r.motivo === "pedido_pequeno") {
    return `Este pedido no suma: lleva ${r.articulos} ${Number(r.articulos) === 1 ? "artículo" : "artículos"} y hacen falta ${r.minimo} distintos.`;
  }
  if (r.motivo === "ya_canjeado") return "Este pedido ya sumó en Cliente del mes.";
  return "Este pedido no suma en Cliente del mes.";
}

const styles = {
  clienteMesBannerOk: {
    position: "relative",
    zIndex: 2,
    display: "flex",
    alignItems: "center",
    gap: 12,
    margin: "0 auto 14px",
    maxWidth: 980,
    padding: "12px 18px",
    borderRadius: 16,
    background: "linear-gradient(90deg, #ffe14d, #ff9f1c)",
    color: "#2a1600",
    fontSize: 18,
    fontWeight: 700,
    boxShadow: "0 8px 24px rgba(255,159,28,.35)",
  },
  clienteMesBannerNo: {
    position: "relative",
    zIndex: 2,
    display: "flex",
    alignItems: "center",
    gap: 12,
    margin: "0 auto 14px",
    maxWidth: 980,
    padding: "10px 18px",
    borderRadius: 16,
    background: "#f3f4f6",
    color: "#374151",
    fontSize: 15,
    fontWeight: 600,
  },
  clienteMesBannerIcono: { fontSize: 28 },
  celebraTPV: { textAlign: "center", display: "grid", justifyItems: "center", gap: 4, padding: "8px 4px" },
  celebraTPVIcono: { fontSize: 40, lineHeight: 1 },
  saltarCelebraButton: {
    marginTop: 8,
    padding: "10px 18px",
    borderRadius: 12,
    border: "2px solid #c4b5fd",
    background: "#fff",
    color: "#5b21b6",
    fontWeight: 800,
    fontSize: 15,
    cursor: "pointer",
  },
  clienteMesGrande: {
    fontSize: 64,
    fontWeight: 900,
    color: "#d97706",
    textShadow: "0 3px 0 rgba(0,0,0,.12)",
  },
  bingoStageSection: {
    width: "100%",
  },
  gameChoiceGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
    gap: 14,
    marginTop: 20,
  },
  bingoActionButton: {
    border: 0,
    borderRadius: 16,
    padding: "20px 18px",
    background: "linear-gradient(135deg, #7c3aed, #4c1d95)",
    color: "#fff",
    fontSize: 20,
    fontWeight: 900,
    cursor: "pointer",
  },
  rouletteActionButton: {
    border: 0,
    borderRadius: 16,
    padding: "20px 18px",
    background: "linear-gradient(135deg, #f59e0b, #b45309)",
    color: "#fff",
    fontSize: 20,
    fontWeight: 900,
    cursor: "pointer",
  },
  lojopolyActionButton: {
    border: "3px solid #0b1140",
    borderRadius: "16px",
    padding: "18px 20px",
    background: "linear-gradient(180deg, #ff4447, #f81a1e)",
    color: "#fff",
    fontSize: "22px",
    fontWeight: 900,
    letterSpacing: "0.03em",
    cursor: "pointer",
    boxShadow: "0 5px 0 #0b1140",
  },
  carreraActionButton: {
    border: "3px solid #1a0a24",
    borderRadius: "16px",
    padding: "18px 20px",
    background: "linear-gradient(180deg, #ff8c1a, #e8620c)",
    color: "#fff",
    fontSize: "22px",
    fontWeight: 900,
    letterSpacing: "0.03em",
    cursor: "pointer",
    boxShadow: "0 5px 0 #1a0a24",
  },
  hipodromoActionButton: {
    border: "3px solid #082419",
    borderRadius: "16px",
    padding: "18px 20px",
    background: "linear-gradient(180deg, #1f7a4d, #0d3324)",
    color: "#fff",
    fontSize: "22px",
    fontWeight: 900,
    letterSpacing: "0.03em",
    cursor: "pointer",
    boxShadow: "0 5px 0 #082419",
  },
  carreraAuto: {
    padding: "16px 18px",
    borderRadius: "16px",
    background: "#2a1340",
    color: "#ffb84d",
    fontSize: "20px",
    fontWeight: 900,
    textAlign: "center",
  },
  lojopolyAuto: {
    padding: "16px 18px",
    borderRadius: "16px",
    background: "#0b1140",
    color: "#ffcc2e",
    fontSize: "20px",
    fontWeight: 900,
    textAlign: "center",
  },
  lojopolyPremios: {
    margin: "12px 0 0",
    padding: "12px 14px",
    borderRadius: "12px",
    background: "#dcfce7",
    border: "2px solid #22c55e",
    color: "#14532d",
    fontSize: "16px",
    fontWeight: 700,
    display: "grid",
    gap: "4px",
  },
  lojopolyResultado: {
    margin: "14px 0 0",
    padding: "12px 14px",
    borderRadius: "12px",
    background: "#fff7d6",
    border: "2px solid #ffcc2e",
    color: "#0b1140",
    fontSize: "17px",
    fontWeight: 800,
    textAlign: "center",
  },
  sorteoActionButton: {
    border: 0,
    borderRadius: 16,
    padding: "20px 18px",
    background: "linear-gradient(135deg, #059669, #064e3b)",
    color: "#fff",
    fontSize: 20,
    fontWeight: 900,
    cursor: "pointer",
  },
  sorteoNumerosFila: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 14,
  },
  sorteoBall: {
    display: "grid",
    justifyItems: "center",
    gap: 4,
    width: 120,
    padding: "14px 10px",
    borderRadius: 16,
    background: "#fff",
    color: "#111827",
    border: "6px solid #059669",
    boxShadow: "0 18px 45px rgba(5,150,105,.45)",
  },
  sorteoBallEdicion: {
    fontSize: 12,
    fontWeight: 800,
    color: "#065f46",
    textTransform: "uppercase",
  },
  sorteoBallNumero: {
    fontSize: 40,
    fontWeight: 1000,
  },
  bingoDrum: {
    position: "relative",
    width: 170,
    height: 170,
    margin: "4px auto 16px",
    border: "10px solid #d9a52b",
    borderRadius: "50%",
    overflow: "hidden",
    background: "radial-gradient(circle, #174a8b 0 55%, #071c46 58%)",
    boxShadow: "inset 0 0 0 4px #ffef9d, 0 12px 28px #0006",
  },
  bingoDrumSpinning: {
    animation: "lojoBingoDrumSpin .28s linear infinite",
  },
  bingoDrumBars: {
    position: "absolute",
    inset: -15,
    background: "repeating-linear-gradient(75deg, transparent 0 14px, #ffe58a99 15px 20px, transparent 21px 31px)",
  },
  bingoDrumHub: {
    position: "absolute",
    inset: 55,
    display: "grid",
    placeItems: "center",
    border: "4px double #fff0a0",
    borderRadius: "50%",
    background: "#a96b0c",
    color: "#fff4c2",
    fontWeight: 950,
    zIndex: 2,
  },
  bingoResultBox: {
    display: "grid",
    justifyItems: "center",
    gap: 14,
    textAlign: "center",
    padding: 24,
  },
  bingoBall: {
    width: 150,
    height: 150,
    borderRadius: "50%",
    display: "grid",
    placeItems: "center",
    background: "#fff",
    color: "#111827",
    border: "12px solid #7c3aed",
    boxShadow: "0 18px 45px rgba(124,58,237,.45)",
    fontSize: 64,
    fontWeight: 1000,
  },
  page: {
    minHeight: "100dvh",
    height: "100dvh",
    maxHeight: "100dvh",
    background:
      "radial-gradient(circle at 50% 0%, rgba(30,64,175,.52), transparent 36%), radial-gradient(circle at 0% 100%, rgba(250,204,21,.13), transparent 38%), #030712",
    color: "#ffffff",
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    padding: "clamp(12px, 2vh, 26px)",
    boxSizing: "border-box",
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
    position: "relative",
  },
  confettiLayer: {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
    opacity: 0.72,
    overflow: "hidden",
  },
  confetti: {
    position: "absolute",
    width: "clamp(8px, 1.2vw, 16px)",
    height: "clamp(8px, 1.2vw, 16px)",
    borderRadius: "3px",
    transform: "rotate(45deg)",
    boxShadow: "0 0 18px rgba(255,255,255,.22)",
    animation: "lojoFloat 3.2s ease-in-out infinite",
  },
  header: {
    position: "relative",
    zIndex: 2,
    display: "grid",
    gridTemplateColumns: "280px 1fr 80px",
    alignItems: "center",
    gap: 16,
    width: "100%",
    maxWidth: 1520,
    margin: "0 auto clamp(10px, 1.5vh, 18px)",
    flexShrink: 0,
  },
  validBadge: {
    border: "1px solid rgba(255,255,255,.13)",
    background: "rgba(15,23,42,.62)",
    borderRadius: 24,
    padding: "12px 18px",
    display: "flex",
    alignItems: "center",
    gap: 12,
    boxShadow: "0 12px 34px rgba(0,0,0,.28)",
  },
  shield: {
    fontSize: 32,
  },
  titleBlock: {
    textAlign: "center",
  },
  mainTitle: {
    margin: 0,
    fontSize: "clamp(42px, 7.2vh, 82px)",
    lineHeight: 0.92,
    fontWeight: 1000,
    letterSpacing: "-0.04em",
    color: "#ffffff",
    textShadow: "0 5px 24px rgba(0,0,0,.65)",
  },
  subtitle: {
    margin: "10px 0 0",
    fontSize: "clamp(18px, 2.5vh, 26px)",
    color: "#ffffff",
  },
  closeButton: {
    justifySelf: "end",
    width: "clamp(52px, 7vh, 70px)",
    height: "clamp(52px, 7vh, 70px)",
    borderRadius: "50%",
    border: "2px solid rgba(255,255,255,.24)",
    background: "rgba(15,23,42,.78)",
    color: "#ffffff",
    fontSize: "clamp(38px, 6vh, 58px)",
    lineHeight: 1,
    cursor: "pointer",
    boxShadow: "0 14px 36px rgba(0,0,0,.35)",
  },
  card: {
    position: "relative",
    zIndex: 2,
    maxWidth: 820,
    width: "min(820px, 100%)",
    margin: "auto",
    background: "rgba(255,255,255,.96)",
    color: "#0f172a",
    borderRadius: 28,
    padding: "clamp(18px, 4vh, 34px)",
    boxShadow: "0 30px 90px rgba(0,0,0,.45)",
    textAlign: "center",
    boxSizing: "border-box",
  },
  cardTitle: {
    margin: "0 0 20px",
    fontSize: "clamp(24px, 4vh, 34px)",
  },
  cardTitleRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    flexWrap: "wrap",
  },
  cardTitleButtons: {
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
  },
  verPedidosButton: {
    border: "2px solid #cbd5e1",
    borderRadius: 14,
    background: "#f1f5f9",
    color: "#0f172a",
    padding: "10px 16px",
    fontSize: 15,
    fontWeight: 800,
    cursor: "pointer",
    marginBottom: 20,
  },
  pedidosPage: {
    minHeight: "100dvh",
    background: "#f8fafc",
    color: "#0f172a",
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
  },
  pedidosHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    flexWrap: "wrap",
    padding: "18px clamp(16px, 4vw, 32px)",
    background: "#0f172a",
    color: "#ffffff",
    position: "sticky",
    top: 0,
    zIndex: 5,
  },
  pedidosTitle: {
    margin: 0,
    fontSize: "clamp(20px, 3vh, 28px)",
  },
  pedidosVolverButton: {
    border: "none",
    borderRadius: 14,
    background: "#22c55e",
    color: "#ffffff",
    padding: "12px 20px",
    fontSize: 16,
    fontWeight: 800,
    cursor: "pointer",
  },
  pedidosContenido: {
    flex: 1,
    padding: "clamp(12px, 3vw, 24px)",
    boxSizing: "border-box",
  },
  form: {
    display: "grid",
    gridTemplateColumns: "1fr auto",
    gap: 12,
  },
  input: {
    height: "clamp(58px, 8vh, 72px)",
    border: "3px solid #cbd5e1",
    borderRadius: 18,
    padding: "0 20px",
    fontSize: "clamp(24px, 5vh, 34px)",
    fontWeight: 1000,
    letterSpacing: 2,
    textTransform: "uppercase",
    outline: "none",
    minWidth: 0,
  },
  validateButton: {
    border: "none",
    borderRadius: 18,
    background: "#22c55e",
    color: "#ffffff",
    padding: "0 clamp(18px, 3vw, 28px)",
    fontSize: "clamp(17px, 2.5vh, 22px)",
    fontWeight: 1000,
    display: "flex",
    alignItems: "center",
    gap: 10,
    cursor: "pointer",
  },
  info: {
    fontSize: 22,
    fontWeight: 800,
    color: "#475569",
  },
  errorBox: {
    marginTop: 20,
    background: "#fee2e2",
    color: "#991b1b",
    borderRadius: 22,
    padding: 20,
    display: "flex",
    flexDirection: "column",
    gap: 10,
    alignItems: "center",
    fontSize: 20,
  },
  usedBox: {
    marginTop: 20,
    background: "#ffedd5",
    color: "#9a3412",
    borderRadius: 22,
    padding: 20,
    display: "flex",
    flexDirection: "column",
    gap: 10,
    alignItems: "center",
    fontSize: 20,
  },
  gameLayout: {
    position: "relative",
    zIndex: 2,
    maxWidth: 1520,
    width: "100%",
    minHeight: 0,
    margin: "0 auto",
    display: "grid",
    gridTemplateColumns: "minmax(0, 1.18fr) minmax(380px, .82fr)",
    gap: "clamp(18px, 2.3vw, 34px)",
    alignItems: "stretch",
    flex: 1,
    overflow: "hidden",
  },
  wheelSide: {
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "clamp(10px, 1.4vh, 18px)",
    overflow: "hidden",
  },
  note: {
    display: "flex",
    alignItems: "center",
    gap: 14,
    background: "rgba(15,23,42,.68)",
    border: "1px solid rgba(255,255,255,.14)",
    borderRadius: 20,
    padding: "12px 22px",
    color: "#ffffff",
    fontSize: "clamp(15px, 2.1vh, 20px)",
    maxWidth: "min(740px, 100%)",
    boxSizing: "border-box",
  },
  noteIcon: {
    color: "#facc15",
    fontSize: 28,
    fontWeight: 1000,
  },
  resultPanel: {
    minHeight: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  waitPanel: {
    width: "100%",
    minHeight: "min(52vh, 560px)",
    borderRadius: 30,
    border: "1px solid rgba(255,255,255,.14)",
    background: "linear-gradient(180deg, rgba(15,23,42,.82), rgba(2,6,23,.9))",
    boxShadow: "0 26px 75px rgba(0,0,0,.42)",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    textAlign: "center",
    padding: 30,
    boxSizing: "border-box",
  },
  resultBox: {
    width: "100%",
    height: "100%",
    minHeight: "min(62vh, 640px)",
    borderRadius: 30,
    border: "1px solid rgba(255,255,255,.16)",
    background: "linear-gradient(180deg, rgba(15,23,42,.9), rgba(2,6,23,.95))",
    color: "#ffffff",
    padding: "clamp(20px, 3vh, 34px)",
    textAlign: "center",
    boxShadow: "0 28px 84px rgba(0,0,0,.5)",
    animation: "lojoPrizePop .55s ease-out",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  resultBoxJackpot: {
    background:
      "radial-gradient(circle at top, rgba(250,204,21,.25), rgba(127,29,29,.38) 42%, rgba(2,6,23,.96) 100%)",
    boxShadow:
      "0 0 72px rgba(250,204,21,.55), 0 28px 90px rgba(220,38,38,.38)",
  },
  resultIcon: {
    color: "#facc15",
    fontSize: "clamp(28px, 5vh, 48px)",
    fontWeight: 1000,
    lineHeight: 1,
    marginBottom: "clamp(12px, 2vh, 22px)",
    textShadow: "0 4px 22px rgba(250,204,21,.55)",
  },
  imageGlow: {
    width: "min(520px, 92%)",
    maxHeight: "42vh",
    borderRadius: 24,
    padding: 12,
    background: "#ffffff",
    boxShadow: "0 0 34px rgba(250,204,21,.75), 0 0 80px rgba(250,204,21,.28)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: "clamp(14px, 2.2vh, 26px)",
  },
  prizeImage: {
    maxWidth: "100%",
    maxHeight: "38vh",
    objectFit: "contain",
    borderRadius: 18,
    background: "#ffffff",
  },
  giftPlaceholder: {
    width: "min(360px, 70%)",
    aspectRatio: "1",
    borderRadius: "50%",
    background: "radial-gradient(circle, #fff7ed, #facc15)",
    color: "#b45309",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "clamp(80px, 14vh, 150px)",
    boxShadow: "0 0 60px rgba(250,204,21,.65)",
    marginBottom: 22,
  },
  hasGanado: {
    fontSize: "clamp(22px, 4vh, 38px)",
    fontWeight: 1000,
    color: "#ffffff",
    marginBottom: 6,
    textShadow: "0 4px 18px rgba(0,0,0,.65)",
  },
  prizeName: {
    display: "block",
    color: "#facc15",
    fontSize: "clamp(32px, 6vh, 58px)",
    fontWeight: 1000,
    lineHeight: 1.04,
    textShadow: "0 4px 20px rgba(0,0,0,.7)",
    marginBottom: "clamp(16px, 3vh, 34px)",
  },
  nextButton: {
    border: "none",
    borderRadius: 999,
    padding: "clamp(14px, 2vh, 20px) clamp(42px, 6vw, 70px)",
    background: "linear-gradient(180deg, #fb7185 0%, #ef4444 45%, #b91c1c 100%)",
    color: "#ffffff",
    fontSize: "clamp(20px, 3vh, 30px)",
    fontWeight: 1000,
    cursor: "pointer",
    boxShadow: "0 18px 42px rgba(239,68,68,.42), inset 0 2px 0 rgba(255,255,255,.25)",
  },
};
