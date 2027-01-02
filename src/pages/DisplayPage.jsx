import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../supabaseClient";
import StoreWheel from "../components/StoreWheel";
import BingoDrumStage from "../components/BingoDrumStage";
import SorteoGrid from "../components/sorteo/SorteoGrid";
import SorteoDirecto from "../components/sorteo/SorteoDirecto";
import LojoPolyJuego from "../components/lojopoly/LojoPolyJuego";
import { formatearFechaSorteo, useSorteoDirecto } from "../utils/sorteoDirecto";
import {
  cantarNumeroSorteo,
  desbloquearAudioSorteo,
  playSorteoDing,
} from "../utils/sorteoSound";
import { apuntarVistaReposo, CLAVE_TV_RESPUESTA } from "../utils/pantallaGrande";
import { enviarHipodromo } from "../utils/hipodromoCanal";
import { LOCA_CARRERA_ACTIVA, VISTA_POR_DEFECTO, VUELTA_AUTOMATICA_MS } from "../utils/juegosActivos";
import CarreraClienteMes from "../components/clienteMes/CarreraClienteMes";
import CarreraTableroTV from "../components/carrera/CarreraTableroTV";
import { SirenaAltavozTV } from "../components/SirenaPedidos";
import HipodromoTV from "../components/hipodromo/HipodromoTV";
import CeremoniaPodio from "../components/clienteMes/CeremoniaPodio";
import CelebracionPuntosTV from "../components/clienteMes/CelebracionPuntosTV";
import BromaLiderTV from "../components/clienteMes/BromaLiderTV";
import RepostajeTV from "../components/clienteMes/RepostajeTV";
import CajaSorpresaTV from "../components/clienteMes/CajaSorpresaTV";
import { useClasificacionClienteMes } from "../utils/clienteMes";
import logoLojo from "../assets/logo-lojo.jpg";

const DISPLAY_EVENT_KEY = "lojo-ruleta-display-event";
const SPIN_DURATION_MS = 9200;
const CLAVE_CEREMONIA_VISTA = "lojo-tv-ceremonia-cliente-mes";
const CEREMONIA_DIAS = 7;
// La broma al líder ya se hizo en esta TV (y se queda en −50 hasta quitarla).
const CLAVE_BROMA_HECHA = "lojo-tv-broma-lider-hecha";
// Tras jugar un cliente al Grand National, lo que se ve su resultado antes de
// seguir con los intermedios. (El resto de juegos espera VUELTA_AUTOMATICA_MS.)
const FIN_HIPODROMO_MS = 20000;
// Pantalla de la TV → vista, para apuntar cuál hay ahora en reposo.
const VISTA_DE_ESTADO = {
  "sorteo-reposo": "sorteo",
  "clasificacion-reposo": "clasificacion",
  "carrera-reposo": "carrera",
  "hipodromo-reposo": "hipodromo",
  "bingo-waiting": "bingo",
};

const PRODUCTOS_PUBLIC_URL =
  "https://bohlxagrtpjvqrgkonlo.supabase.co/storage/v1/object/public/productos";

const COLORS = [
  "#ef4444",
  "#f97316",
  "#facc15",
  "#65a30d",
  "#059669",
  "#0ea5e9",
  "#2563eb",
  "#7c3aed",
  "#c026d3",
  "#db2777",
];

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

// Qué se ve en la pantalla grande mientras no hay ningún cliente jugando: la
// vista por defecto (el Hipódromo, ver utils/juegosActivos.js) o lo que se
// pulse en "Pedidos recibidos", que dura VUELTA_AUTOMATICA_MS.
function estadoDeReposo(vista = VISTA_POR_DEFECTO) {
  if (vista === "carrera" && !LOCA_CARRERA_ACTIVA) return estadoDeReposo();
  if (vista === "sorteo") return "sorteo-reposo";
  if (vista === "clasificacion") return "clasificacion-reposo";
  if (vista === "carrera") return "carrera-reposo";
  if (vista === "hipodromo") return "hipodromo-reposo";
  return "bingo-waiting";
}

const REFRESCO_SORTEO_REPOSO_MS = 15000;

// Cuadrícula del Sorteo "en juego", para enseñarla en la TV sin necesidad de
// haber escaneado ningún QR: la abierta (la de número más alto) o, si no hay
// ninguna abierta, la última que exista. Devuelve la cuadrícula, null si no
// hay ningún Sorteo configurado, o undefined si falló la consulta.
async function cargarCuadriculaSorteoActiva() {
  const { data: promo, error: promoError } = await supabase
    .from("promociones_sorteo")
    .select("id")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (promoError) {
    console.error("No se pudo cargar el Sorteo para la TV:", promoError);
    return undefined;
  }
  if (!promo?.id) return null;

  const consultaEdicion = () =>
    supabase
      .from("sorteo_editions")
      .select("id, estado, sorteo_inicio_at, resuelta_at, sorteo_programado_at")
      .eq("promocion_id", promo.id)
      .order("numero", { ascending: false })
      .limit(1);

  let { data: edicion, error: edicionError } = await consultaEdicion()
    .eq("estado", "abierta")
    .maybeSingle();

  if (!edicionError && !edicion?.id) {
    ({ data: edicion, error: edicionError } = await consultaEdicion().maybeSingle());
  }

  if (edicionError) {
    console.error("No se pudo cargar la cuadrícula del Sorteo para la TV:", edicionError);
    return undefined;
  }
  if (!edicion?.id) return null;

  const { data: grid, error: gridError } = await supabase.rpc("obtener_cuadricula_sorteo", {
    p_edition_id: edicion.id,
  });
  if (gridError) {
    console.error("No se pudo cargar la cuadrícula del Sorteo para la TV:", gridError);
    return undefined;
  }
  if (!grid) return null;
  // Se añaden las fechas para poder enseñar junto a la cuadrícula cuándo se
  // sorteó (o cuándo se sortea).
  return {
    ...grid,
    estado: edicion.estado,
    // Instante del sorteo: el del sorteo en directo o, en las cuadrículas
    // anteriores a ese sistema, cuando se resolvieron.
    sorteo_inicio_at: edicion.sorteo_inicio_at || edicion.resuelta_at || null,
    sorteo_programado_at: edicion.sorteo_programado_at || null,
  };
}

function DisplayWheel({ premios = [], girando, premioFinal }) {
  const segmentos = useMemo(() => {
    const base =
      premios.length >= 8
        ? premios
        : Array.from(
            { length: 10 },
            (_, index) => premios[index % Math.max(premios.length, 1)] || { id: index }
          );

    const grados = 360 / base.length;

    return base.map((premio, index) => ({
      premio,
      color: COLORS[index % COLORS.length],
      start: index * grados,
      end: index * grados + grados,
      icono: ["?", "★", "🎁", "♦"][index % 4],
    }));
  }, [premios]);

  const conic = segmentos
    .map((seg) => `${seg.color} ${seg.start}deg ${seg.end}deg`)
    .join(", ");

  return (
    <div style={wheelStyles.wrap}>
      <div style={wheelStyles.pointer}>
        <div style={wheelStyles.pointerDot} />
      </div>

      <div style={wheelStyles.wheelOuter}>
        <div style={wheelStyles.bulbs}>
          {Array.from({ length: 36 }, (_, index) => {
            const angle = (360 / 36) * index;

            return (
              <span
                key={index}
                style={{
                  ...wheelStyles.bulb,
                  transform: `rotate(${angle}deg) translateY(calc(var(--display-wheel-size) / -2 + 15px))`,
                  animationDelay: `${index * 0.035}s`,
                }}
              />
            );
          })}
        </div>

        <div
          style={{
            ...wheelStyles.wheel,
            background: `conic-gradient(${conic})`,
            animation: girando
              ? "lojoRealSpin 4.2s cubic-bezier(.08,.72,.12,1) forwards"
              : "lojoSlowWheel 18s linear infinite",
          }}
        >
          {segmentos.map((segmento, index) => (
            <div
              key={index}
              style={{
                ...wheelStyles.segmentIcon,
                transform: `rotate(${segmento.start + (segmento.end - segmento.start) / 2}deg) translateY(calc(var(--display-wheel-size) * -0.28))`,
              }}
            >
              <span
                style={{
                  transform: `rotate(-${segmento.start + (segmento.end - segmento.start) / 2}deg)`,
                }}
              >
                {segmento.icono}
              </span>
            </div>
          ))}

          <div style={wheelStyles.center}>
            <img src={logoLojo} alt="Lojo" style={wheelStyles.logo} />
          </div>
        </div>
      </div>

      {!premioFinal && !girando && (
        <div style={wheelStyles.attractLabel}>RULETA ACTIVA</div>
      )}
    </div>
  );
}

// Los navegadores no dejan sonar nada hasta que alguien toca la página. Si la
// TV se ha recargado (p. ej. al desplegar una versión nueva) y nadie la ha
// tocado, ni el Bingo, ni la Ruleta ni el Sorteo pueden sonar: este botón
// pequeño avisa y basta un toque (en cualquier parte) para activarlo.
// ¿Está la TV en pantalla completa? (Chrome no deja quitar la barra con la
// dirección de una ventana abierta desde otra: solo desaparece en pantalla
// completa.)
function enPantallaCompleta() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

function pedirPantallaCompleta() {
  if (enPantallaCompleta()) return;
  const el = document.documentElement;
  try {
    const promesa = (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el, { navigationUI: "hide" });
    promesa?.catch?.(() => {});
  } catch {
    // el navegador no lo permite: se queda como estaba
  }
}

// Sin botones ni avisos: el sonido y la pantalla completa los da el
// ordenador de la tienda (configuración de Chrome + acceso directo
// "Pantalla grande", ver carpeta configuracion-tienda). Por si acaso, con
// cualquier clic o tecla en la TV se activan igualmente, sin enseñar nada.
//
// Además la TV avisa cada 2 s de que está abierta (localStorage), para que
// "Pedidos recibidos" y el TPV no abran otra ventana de TV encima.
export const CLAVE_TV_VIVA = "lojo-tv-viva";

function AvisoSonidoTV() {
  useEffect(() => {
    const latido = () => {
      try {
        localStorage.setItem(CLAVE_TV_VIVA, String(Date.now()));
      } catch {
        // sin localStorage: el TPV abrirá su propia ventana como antes
      }
    };
    latido();
    const intervaloLatido = window.setInterval(latido, 2000);
    // Al cerrarse, la TV lo dice al momento: así el botón de "Pedidos
    // recibidos" la vuelve a abrir aunque se pulse justo después.
    const cerrada = () => {
      try {
        localStorage.setItem(CLAVE_TV_VIVA, "1");
      } catch {
        // sin localStorage
      }
    };
    window.addEventListener("pagehide", cerrada);
    const desbloquear = () => {
      pedirPantallaCompleta();
      desbloquearAudioSorteo();
    };
    const eventos = ["pointerdown", "keydown", "touchstart"];
    eventos.forEach((evento) => window.addEventListener(evento, desbloquear, true));
    return () => {
      window.clearInterval(intervaloLatido);
      window.removeEventListener("pagehide", cerrada);
      eventos.forEach((evento) => window.removeEventListener(evento, desbloquear, true));
    };
  }, []);

  return null;
}

export default function DisplayPage() {
  // La sirena de pedidos suena por la TV (sin verse nada) y calla si hay un juego.
  const [ocupada, setOcupada] = useState(false);
  return (
    <>
      <DisplayPageContenido onOcupada={setOcupada} />
      <SirenaAltavozTV jugando={ocupada} />
      <AvisoSonidoTV />
    </>
  );
}

function DisplayPageContenido({ onOcupada }) {
  const [premios, setPremios] = useState([]);
  const [estado, setEstado] = useState(() => estadoDeReposo());
  const estadoRef = useRef(estado);
  const ocupadaRef = useRef(false); // hay un cliente jugando o una celebración
  estadoRef.current = estado;
  const [entrada, setEntrada] = useState(null);
  const [premioFinal, setPremioFinal] = useState(null);
  const [premioObjetivo, setPremioObjetivo] = useState(null);
  const [girando, setGirando] = useState(false);
  const [bingoNumbers, setBingoNumbers] = useState([]);
  const [bingoTrigger, setBingoTrigger] = useState(null);
  const [bingoRemaining, setBingoRemaining] = useState(null);
  const [bingoModoRapido, setBingoModoRapido] = useState(false);
  const [premiosBingoTV, setPremiosBingoTV] = useState([]);
  const [premioBingoGanado, setPremioBingoGanado] = useState(null);
  const [mensajeVozFinal, setMensajeVozFinal] = useState(null);
  const [sorteoEntrada, setSorteoEntrada] = useState(null);
  const [sorteoNumeros, setSorteoNumeros] = useState([]);
  // LojoPoly: tablero del cliente del QR y última tirada recibida del TPV.
  const [lojopoly, setLojopoly] = useState(null);
  // LA LOCA CARRERA: última tirada recibida del TPV (se reproduce en el tablero).
  const [carreraTirada, setCarreraTirada] = useState(null);
  // GRAND NATIONAL: cliente que está jugando y última tirada recibida del TPV.
  const [hipodromoCliente, setHipodromoCliente] = useState(null);
  const [hipodromoTirada, setHipodromoTirada] = useState(null);
  const [sorteoGrids, setSorteoGrids] = useState([]);
  // undefined = cargando; null = no hay Sorteo configurado.
  const [sorteoReposoGrid, setSorteoReposoGrid] = useState(undefined);
  // Sorteo programado desde el Admin: a su hora se arranca solo y ocupa la
  // pantalla entera (por encima de Ruleta, Bingo o el reposo) con la
  // rotación de números, hasta que termina y se ha visto el ganador.
  const sorteoEnDirecto = useSorteoDirecto({ modo: "tv" });
  const enReposo = estado.endsWith("-reposo") || estado === "bingo-waiting";
  const clienteMesTV = useClasificacionClienteMes({ habilitado: estado === "clasificacion-reposo", refrescoMs: 30000 });
  // Celebración a pantalla completa al sumar puntos (CelebracionPuntosTV).
  const [celebracionClienteMes, setCelebracionClienteMes] = useState(null);
  const celebracionActualRef = useRef(null);
  celebracionActualRef.current = celebracionClienteMes;
  // Al terminar la celebración, la fila del cliente parpadea un rato en la
  // clasificación.
  const [resaltadoClienteMes, setResaltadoClienteMes] = useState(null);
  // Cada evento llega dos veces (localStorage + BroadcastChannel): así no se
  // repite la celebración ni se solapan los bocinazos.
  const ultimaCelebracionRef = useRef(0);
  // BROMA AL LÍDER (Admin → Cliente del mes), solo en la TV. Con la broma
  // activada la TV se ve normal; cuando el que va 1º pasa su QR sale
  // BromaLiderTV (marcha atrás hasta −50). Si se revela al final, la broma
  // se desactiva sola; si no, la clasificación lo deja en el puesto 10 con
  // −50 hasta que se quite en el Admin.
  const [bromaLider, setBromaLider] = useState({ activa: false, revelar: true });
  const bromaLiderRef = useRef(bromaLider);
  bromaLiderRef.current = bromaLider;
  const [bromaHecha, setBromaHecha] = useState(() => {
    try {
      return localStorage.getItem(CLAVE_BROMA_HECHA) === "1";
    } catch {
      return false;
    }
  });
  const bromaHechaRef = useRef(bromaHecha);
  bromaHechaRef.current = bromaHecha;
  function marcarBromaHecha(valor) {
    setBromaHecha(valor);
    try {
      if (valor) localStorage.setItem(CLAVE_BROMA_HECHA, "1");
      else localStorage.removeItem(CLAVE_BROMA_HECHA);
    } catch {
      // sin localStorage: se pierde al recargar la TV
    }
  }
  useEffect(() => {
    let vivo = true;
    const leer = async () => {
      const { data, error } = await supabase
        .from("cliente_mes_config")
        .select("broma_lider, broma_revelar")
        .eq("id", 1)
        .maybeSingle();
      if (!vivo || error) return;
      setBromaLider({ activa: Boolean(data?.broma_lider), revelar: data?.broma_revelar !== false });
    };
    leer();
    const id = window.setInterval(leer, 15000);
    return () => {
      vivo = false;
      window.clearInterval(id);
    };
  }, []);
  // Al quitar la broma, la próxima vez vuelve a empezar desde cero.
  useEffect(() => {
    if (!bromaLider.activa && bromaHecha) marcarBromaHecha(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bromaLider.activa]);
  const datosClienteMesRef = useRef(null);
  datosClienteMesRef.current = clienteMesTV.datos;
  // Ceremonia de los cofres del podio (cierre del mes). Sale sola una vez por
  // mes y solo la semana siguiente al cierre; desde "Pedidos recibidos" se
  // puede repetir («Cofres del podio»). Nunca sale al pulsar «Cliente del
  // mes»: ese botón enseña siempre la carrera de este mes.
  const sinCeremoniaHastaRef = useRef(0);
  const [ceremonia, setCeremonia] = useState(null);
  const pedirCeremoniaRef = useRef(null);
  pedirCeremoniaRef.current = async (forzar = false) => {
    try {
      const { data, error } = await supabase.rpc("cliente_mes_ultimo_cierre");
      if (error) throw error;
      if (!data || !Array.isArray(data.podio) || data.podio.length === 0) return;
      const clave = `${data.mes}|${data.cerrado_at}`;
      let vista = "";
      try {
        vista = localStorage.getItem(CLAVE_CEREMONIA_VISTA) || "";
      } catch {
        vista = "";
      }
      if (!forzar) {
        const reciente = Date.now() - Date.parse(data.cerrado_at) < CEREMONIA_DIAS * 86400000;
        if (!reciente || vista.split("|")[0] === String(data.mes) || Date.now() < sinCeremoniaHastaRef.current) return;
      }
      // Se da por vista al empezar: si se cierra la TV a mitad, no se repite.
      try {
        localStorage.setItem(CLAVE_CEREMONIA_VISTA, clave);
      } catch {
        // sin localStorage: la TV la volvería a enseñar al recargar
      }
      setCeremonia({ ...data, clave });
    } catch (err) {
      console.warn("No se pudo comprobar la ceremonia de Cliente del mes:", err);
    }
  };
  useEffect(() => {
    if (estado !== "clasificacion-reposo") return undefined;
    pedirCeremoniaRef.current?.();
    const intervalo = window.setInterval(() => pedirCeremoniaRef.current?.(), 60000);
    return () => window.clearInterval(intervalo);
  }, [estado]);
  function terminarCeremonia() {
    setCeremonia(null);
  }
  // Para los avisos que llegan de "Pedidos recibidos" (el manejador de
  // avisos se crea una sola vez, así que siempre usa la versión de ahora).
  const terminarCeremoniaRef = useRef(null);
  terminarCeremoniaRef.current = terminarCeremonia;
  const clienteMesTVRef = useRef(null);
  // ¿Se está viendo un juego (y no una pantalla de reposo)?
  const juegoEnPantallaRef = useRef(false);
  const temporizadorVueltaRef = useRef(null);
  // El cliente anterior ya ha terminado, pero su juego sigue en pantalla: al
  // empezar el siguiente hay que limpiarlo.
  const juegoTerminadoRef = useRef(false);
  const [juegoTerminado, setJuegoTerminado] = useState(false);
  function marcarTerminado(valor) {
    juegoTerminadoRef.current = valor;
    setJuegoTerminado(valor);
  }
  // Sube con cada aviso que llega del TPV: pone a cero la vuelta automática.
  const [avisos, setAvisos] = useState(0);
  clienteMesTVRef.current = clienteMesTV.recargar;
  // Con el resultado de un cliente que ya ha terminado, la sirena sí suena.
  const ocupada = (!enReposo && !juegoTerminado) || Boolean(sorteoEnDirecto.directo || celebracionClienteMes || (ceremonia && estado === "clasificacion-reposo"));
  useEffect(() => onOcupada?.(ocupada), [ocupada, onOcupada]);
  ocupadaRef.current = ocupada;

  useEffect(() => {
    if (VISTA_DE_ESTADO[estado]) apuntarVistaReposo(VISTA_DE_ESTADO[estado]);
  }, [estado]);

  // VUELTA AUTOMÁTICA: si en la TV hay cualquier otra cosa (Bingo, Cliente del
  // mes, Sorteo…) y en 5 minutos no llega ningún aviso del TPV, se pone sola
  // la vista por defecto. Nunca corta una celebración, los cofres del podio ni
  // un sorteo en directo: los 5 minutos empiezan cuando acaban.
  const enVistaPorDefecto = estado === estadoDeReposo() || estado === VISTA_POR_DEFECTO;
  const enCelebracion = Boolean(sorteoEnDirecto.directo || celebracionClienteMes || (ceremonia && estado === "clasificacion-reposo"));
  const volverAlDefectoRef = useRef(null);
  volverAlDefectoRef.current = () => {
    if (juegoTerminadoRef.current) limpiarJuego();
    marcarTerminado(false);
    juegoEnPantallaRef.current = false;
    setEstado(estadoDeReposo());
  };
  useEffect(() => {
    if (enVistaPorDefecto || enCelebracion) return undefined;
    const t = window.setTimeout(() => volverAlDefectoRef.current?.(), VUELTA_AUTOMATICA_MS);
    return () => window.clearTimeout(t);
  }, [estado, avisos, enVistaPorDefecto, enCelebracion]);
  function terminarCelebracionClienteMes() {
    const actual = celebracionActualRef.current;
    if (actual?.broma) {
      if (actual.revelar) {
        // Revelada: la broma se apaga sola y todo vuelve a ser normal.
        setBromaLider((b) => ({ ...b, activa: false }));
        supabase.rpc("admin_cliente_mes_broma", { p_activa: false }).then(({ error }) => {
          if (error) console.warn("No se pudo desactivar la broma al terminar:", error);
        });
      } else {
        marcarBromaHecha(true);
      }
    }
    if (actual) setResaltadoClienteMes({ nombre: actual.nombre, id: actual.id });
    setCelebracionClienteMes(null);
  }
  useEffect(() => {
    if (!resaltadoClienteMes) return undefined;
    const t = window.setTimeout(() => setResaltadoClienteMes(null), 8000);
    return () => window.clearTimeout(t);
  }, [resaltadoClienteMes]);

  useEffect(() => {
    cargarPremios();
    return escucharEventos();
  }, []);

  useEffect(() => {
    if (!sorteoNumeros.length) {
      setSorteoGrids([]);
      return;
    }

    const editionIds = [...new Set(sorteoNumeros.map((n) => n.edition_id).filter(Boolean))];
    let cancelado = false;

    (async () => {
      const grids = await Promise.all(
        editionIds.map(async (edicionId) => {
          const { data, error } = await supabase.rpc("obtener_cuadricula_sorteo", {
            p_edition_id: edicionId,
          });
          if (error) {
            console.error("No se pudo cargar la cuadrícula del Sorteo:", error);
            return null;
          }
          return data;
        })
      );
      if (!cancelado) setSorteoGrids(grids.filter(Boolean));
    })();

    return () => {
      cancelado = true;
    };
  }, [sorteoNumeros]);

  useEffect(() => {
    if (estado.startsWith("bingo")) cargarPremiosBingoTV();
  }, [estado]);

  // Sorteo en reposo: carga la cuadrícula en juego y la va refrescando para
  // que se vean los números nuevos según se reparten en caja.
  useEffect(() => {
    if (estado !== "sorteo-reposo") return undefined;

    let cancelado = false;

    async function cargar() {
      const grid = await cargarCuadriculaSorteoActiva();
      if (!cancelado && grid !== undefined) setSorteoReposoGrid(grid);
    }

    cargar();
    const intervalo = window.setInterval(cargar, REFRESCO_SORTEO_REPOSO_MS);

    return () => {
      cancelado = true;
      window.clearInterval(intervalo);
    };
  }, [estado]);

  async function cargarPremiosBingoTV() {
    const hoy = new Date().toISOString().slice(0, 10);
    const { data: promo, error: promoError } = await supabase
      .from("promociones_bingo")
      .select("*")
      .eq("activa", true)
      .or(`fecha_inicio.is.null,fecha_inicio.lte.${hoy}`)
      .or(`fecha_fin.is.null,fecha_fin.gte.${hoy}`)
      .order("updated_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    if (promoError || !promo) {
      setPremiosBingoTV([]);
      return;
    }

    const prizeIds = [
      promo.premio_linea_articulo_id,
      promo.premio_linea_especial_articulo_id,
      promo.premio_bingo_articulo_id,
      promo.premio_especial_articulo_id,
    ].filter(Boolean);

    let articulosPorId = new Map();
    if (prizeIds.length) {
      const { data: articulos } = await supabase
        .from("articulos")
        .select("id,nombre,foto")
        .in("id", prizeIds);
      articulosPorId = new Map((articulos || []).map((a) => [String(a.id), a]));
    }

    const construir = (tipo, label, special = false) => {
      const articulo = articulosPorId.get(String(promo[`premio_${tipo}_articulo_id`] || ""));
      return {
        active: Boolean(promo[`premio_${tipo}_activo`]),
        name: promo[`premio_${tipo}_nombre`] || articulo?.nombre || "",
        message: promo[`premio_${tipo}_mensaje`] || "",
        image: getPrizeImageUrl(articulo),
        label,
        special,
      };
    };

    setPremiosBingoTV([
      construir("linea", "Premio por línea"),
      construir("linea_especial", `Línea en ${promo.premio_linea_especial_max_bolas || 0} bolas`, true),
      construir("bingo", "Premio por Bingo"),
      construir("especial", `Bingo en ${promo.premio_especial_max_bolas || 0} bolas`, true),
    ]);
  }

  async function cargarPremios() {
    const hoy = new Date().toISOString().slice(0, 10);

    const { data: promociones, error: promocionError } = await supabase
      .from("promociones_ruleta")
      .select("*")
      .eq("activa", true)
      .order("created_at", { ascending: true });

    if (promocionError) {
      console.error(promocionError);
      setPremios([]);
      return;
    }

    const promocion = (promociones || []).find((item) => {
      const inicioOk = !item.fecha_inicio || item.fecha_inicio <= hoy;
      const finOk = !item.fecha_fin || item.fecha_fin >= hoy;
      return inicioOk && finOk;
    });

    if (!promocion?.id) {
      setPremios([]);
      return;
    }

    const { data, error } = await supabase
      .from("promociones_ruleta_premios")
      .select("*")
      .eq("promocion_id", promocion.id)
      .eq("activo", true)
      .order("orden", { ascending: true })
      .order("created_at", { ascending: true });

    if (error) {
      console.error(error);
      setPremios([]);
      return;
    }

    setPremios(data || []);
  }

  // Borra de la pantalla todo lo del último juego.
  function limpiarJuego() {
    setEntrada(null);
    setPremioFinal(null);
    setPremioObjetivo(null);
    setGirando(false);
    setBingoNumbers([]);
    setBingoTrigger(null);
    setBingoRemaining(null);
    setBingoModoRapido(false);
    setPremioBingoGanado(null);
    setMensajeVozFinal(null);
  }

  function aplicarEvento(event) {
    if (!event?.type) return;

    const payload = event.payload || {};
    // La Loca Carrera está cerrada: sus avisos no cambian la TV.
    if (!LOCA_CARRERA_ACTIVA && (event.type === "carrera" || event.type === "carrera-tirada")) return;
    // Botón «Tráiler»: se pasa al Hipódromo, salvo que haya un cliente jugando.
    // Después el tráiler lo pone HipodromoTV.
    if (event.type === "trailer") {
      if (ocupadaRef.current || (juegoEnPantallaRef.current && !juegoTerminadoRef.current)) enviarHipodromo("trailer-estado", { estado: "ocupada" });
      else aplicarEvento({ ...event, type: "vista-reposo", payload: { vista: "hipodromo" } });
      return;
    }
    setAvisos((n) => n + 1);

    // CLIENTE DEL MES: un cliente acaba de sumar puntos al pasar su QR.
    // Repetir la ceremonia del podio (botón de "Pedidos recibidos").
    if (event.type === "cliente-mes-ceremonia") {
      // Al abrir la TV se relee el último aviso: si es antiguo, no se repite.
      if (Date.now() - (Number(event.createdAt) || 0) > 15000) return;
      sinCeremoniaHastaRef.current = 0;
      if (temporizadorVueltaRef.current) {
        window.clearTimeout(temporizadorVueltaRef.current);
        temporizadorVueltaRef.current = null;
      }
      juegoEnPantallaRef.current = false;
      setEstado("clasificacion-reposo");
      pedirCeremoniaRef.current?.(true);
      return;
    }

    // Se pasa a la carrera al momento (si había en pantalla el juego del
    // cliente anterior, ya ha terminado) para que se vea la celebración; si
    // este cliente elige luego Bingo o Sorteo, la TV cambia a ese juego.
    // Broma al líder activada/desactivada desde el Admin (mismo ordenador).
    if (event.type === "cliente-mes-broma") {
      setBromaLider({ activa: Boolean(payload.activa), revelar: payload.revelar !== false });
      return;
    }

    // El TPV puede saltarse la celebración ("Saltar animación").
    if (event.type === "cliente-mes-saltar") {
      terminarCelebracionClienteMes();
      return;
    }

    if (event.type === "cliente-mes-sumado") {
      const creado = Number(event.createdAt) || 0;
      // Repetido (llega por dos vías) o antiguo (al recargar la TV se relee
      // el último evento guardado): no se vuelve a celebrar.
      if (creado && (creado === ultimaCelebracionRef.current || Date.now() - creado > 60000)) return;
      ultimaCelebracionRef.current = creado;
      if (temporizadorVueltaRef.current) {
        window.clearTimeout(temporizadorVueltaRef.current);
        temporizadorVueltaRef.current = null;
      }
      juegoEnPantallaRef.current = false;
      setEstado("clasificacion-reposo");
      // ¿Es el que iba 1º y la broma está preparada? Se mira la clasificación
      // que había en pantalla ANTES de sumar este pedido.
      const broma = bromaLiderRef.current;
      const liderAntes = datosClienteMesRef.current?.filas?.[0]?.nombre || null;
      const esLider = liderAntes ? liderAntes === payload.nombre : Number(payload.posicion) === 1;
      const esBroma = broma.activa && !bromaHechaRef.current && esLider;
      setCelebracionClienteMes({ ...payload, id: Date.now(), broma: esBroma, revelar: broma.revelar });
      clienteMesTVRef.current?.();
      return;
    }

    // Cualquier aviso nuevo cancela el final del Grand National pendiente.
    if (temporizadorVueltaRef.current) {
      window.clearTimeout(temporizadorVueltaRef.current);
      temporizadorVueltaRef.current = null;
    }

    // Fin de los juegos de un cliente ("waiting" del TPV). Lo que se esté
    // viendo (Bingo, Sorteo, Cliente del mes…) se queda en pantalla y, si nadie
    // juega en 5 minutos, vuelve solo el Hipódromo (ver VUELTA AUTOMÁTICA). Si
    // se estaba jugando al Hipódromo, a los 20 segundos siguen sus intermedios.
    // Con payload.inmediato (botón del TPV) se pasa ya a Cliente del mes.
    if (event.type === "waiting" && !payload.inmediato) {
      if (!juegoEnPantallaRef.current) return;
      marcarTerminado(true);
      temporizadorVueltaRef.current = window.setTimeout(() => {
        temporizadorVueltaRef.current = null;
        if (estadoRef.current === "hipodromo") {
          aplicarEvento({ type: "vista-reposo", payload: { vista: "hipodromo", automatica: true } });
        }
      }, FIN_HIPODROMO_MS);
      return;
    }

    if (event.type === "waiting" || event.type === "vista-reposo") {
      juegoEnPantallaRef.current = false;
      marcarTerminado(false);
      // Pulsar a mano un botón de "Pedidos recibidos" (Cliente del mes,
      // Bingo...) mientras se ve la ceremonia del podio la corta y enseña
      // lo que se ha pulsado. (Para repetirla está «Cofres del podio».)
      if (event.type === "vista-reposo" && !payload.automatica) {
        terminarCeremoniaRef.current?.();
        sinCeremoniaHastaRef.current = Date.now() + 55000;
        try {
          localStorage.setItem(
            CLAVE_TV_RESPUESTA,
            JSON.stringify({ createdAt: event.createdAt, visible: document.visibilityState === "visible" })
          );
        } catch {
          // sin localStorage: el botón no sabrá si la TV está tapada
        }
      }
      // "vista-reposo" es lo que manda "Pedidos recibidos" al pulsar
      // "Bombo de Bingo" o "Sorteo": cambia el reposo y lo muestra ya, sin
      // haber escaneado ningún QR.
      setEstado(estadoDeReposo(event.type === "vista-reposo" ? payload.vista : "clasificacion"));
      limpiarJuego();
      return;
    }

    // A partir de aquí son avisos de un juego en marcha: la TV muestra el
    // juego (aunque estuviera en Cliente del mes).
    juegoEnPantallaRef.current = true;
    // Empieza otro cliente: fuera lo que quedara del anterior.
    if (juegoTerminadoRef.current) limpiarJuego();
    marcarTerminado(false);

    if (event.type === "ready") {
      setEstado("ready");
      setEntrada(payload.entrada || null);
      setPremios(payload.premios || premios);
      setPremioFinal(null);
      setPremioObjetivo(null);
      setGirando(false);
      return;
    }

    if (event.type === "spin") {
      setEstado("spin");
      setEntrada(payload.entrada || null);
      setPremios(payload.premios || premios);
      setPremioFinal(null);
      setPremioObjetivo(payload.premio || null);
      setGirando(true);
      return;
    }

    if (event.type === "result") {
      setEstado("result");
      setEntrada(payload.entrada || null);
      setPremios(payload.premios || premios);
      setPremioFinal(payload.premio || null);
      setPremioObjetivo(null);
      setGirando(false);
      // No se revierte sola a "waiting": la pantalla grande se queda en el
      // último juego jugado (Ruleta o Bingo) hasta que llegue un evento
      // nuevo del TPV.
      return;
    }

    // Eventos del Bingo: mismo mecanismo que la Ruleta (misma pantalla del
    // Televisor, ya abierta de forma permanente), solo cambia lo que se pinta.
    if (event.type === "bingo-waiting") {
      setEstado("bingo-waiting");
      setEntrada(payload.entrada || null);
      setBingoNumbers(payload.numeros || bingoNumbers);
      if (Number.isFinite(Number(payload.bingoRemaining))) {
        setBingoRemaining(Number(payload.bingoRemaining));
      }
      setBingoModoRapido(Boolean(payload.modoRapido));
      return;
    }

    if (event.type === "bingo-spin") {
      setEstado("bingo-spin");
      if (payload.numero && payload.token) {
        setBingoTrigger({ number: Number(payload.numero), token: payload.token });
      }
      if (typeof payload.modoRapido === "boolean") {
        setBingoModoRapido(payload.modoRapido);
      }
      return;
    }

    if (event.type === "bingo-result") {
      setEstado("bingo-result");
      if (Number.isFinite(Number(payload.bingoRemaining))) {
        setBingoRemaining(Number(payload.bingoRemaining));
      }
      // No se revierte sola a "waiting": la pantalla grande se queda en el
      // último juego jugado (Bingo o Ruleta) hasta que llegue un evento
      // nuevo del TPV. Antes volvía sola a la Ruleta a los 12s aunque el
      // Bingo siguiera siendo el juego activo.
    }

    if (event.type === "bingo-premio") {
      setPremioBingoGanado(payload.premio || null);
    }

    if (event.type === "bingo-mensaje-voz") {
      setMensajeVozFinal(payload.mensaje || null);
    }

    // LOJOPOLY: el TPV abre el tablero del cliente ("lojopoly") y manda cada
    // tirada ("lojopoly-tirada", con un token nuevo). La TV anima el dado y
    // la ficha con sonido. Al recargar la TV no se repite una tirada antigua:
    // se pinta el tablero ya actualizado.
    if (event.type === "lojopoly" || event.type === "lojopoly-tirada") {
      setEstado("lojopoly");
      const reciente = Date.now() - (Number(event.createdAt) || 0) < 15000;
      const tirada = event.type === "lojopoly-tirada" ? payload.tirada : null;
      setLojopoly((anterior) => ({
        // Tirada en directo: se parte del tablero que ya había en pantalla y
        // la animación pasa al tablero nuevo al caer la ficha. Tirada antigua
        // (TV recargada): se pinta directamente el tablero ya actualizado.
        tablero: tirada
          ? reciente && anterior?.tablero
            ? anterior.tablero
            : tirada.tablero
          : payload.tablero,
        clienteNombre: payload.clienteNombre || anterior?.clienteNombre || "",
        pendientes: Number.isFinite(Number(payload.pendientes)) ? Number(payload.pendientes) : null,
        tirada: tirada && reciente ? tirada : null,
      }));
      return;
    }

    // LA LOCA CARRERA: el TPV abre la carrera de un cliente ("carrera") y
    // manda cada tirada ("carrera-tirada", con un token nuevo). El tablero la
    // reproduce y avisa al TPV al terminar. Al recargar la TV no se repite
    // una tirada antigua.
    if (event.type === "carrera" || event.type === "carrera-tirada") {
      setEstado("carrera");
      // Nuevo cliente: se olvida la última tirada del anterior (si no, al
      // volver a abrirse el tablero se repetía).
      if (event.type === "carrera") setCarreraTirada(null);
      const reciente = Date.now() - (Number(event.createdAt) || 0) < 15000;
      if (event.type === "carrera-tirada" && reciente && payload.tirada?.token) setCarreraTirada(payload.tirada);
      return;
    }

    // GRAND NATIONAL (hipódromo): "hipodromo" = un cliente va a jugar;
    // "hipodromo-tirada" = el dado que ha sacado. El resto de la tirada
    // (botón rojo, salto, fin) va por utils/hipodromoCanal.js.
    if (event.type === "hipodromo" || event.type === "hipodromo-tirada") {
      const reciente = Date.now() - (Number(event.createdAt) || 0) < 15000;
      setEstado("hipodromo");
      if (event.type === "hipodromo") {
        setHipodromoTirada(null);
        setHipodromoCliente(payload.cliente || null);
      } else if (reciente && payload.tirada?.token) {
        setHipodromoTirada(payload.tirada);
      }
      return;
    }

    if (event.type === "sorteo") {
      setEstado("sorteo");
      setSorteoEntrada(payload.entrada || null);
      setSorteoNumeros(payload.numeros || []);

      // Solo se anuncia con sonido/voz si es un aviso recién llegado del
      // TPV (no al recargar la TV, que vuelve a aplicar el último evento
      // guardado y no debe repetir el anuncio de algo ya pasado).
      const esEventoReciente = Date.now() - (event.createdAt || 0) < 5000;
      if (esEventoReciente && Array.isArray(payload.numeros) && payload.numeros.length > 0) {
        playSorteoDing();
        payload.numeros.forEach((numeroAsignado, indice) => {
          window.setTimeout(() => {
            cantarNumeroSorteo({ numero: numeroAsignado.numero });
          }, indice * 1600);
        });
      }

      // No se revierte sola a "waiting": igual que Ruleta/Bingo, se queda
      // en pantalla hasta el siguiente evento del TPV.
      return;
    }
  }

  function escucharEventos() {
    try {
      // Al abrir la TV se recupera el último aviso, salvo que sea antiguo (p. ej.
      // de ayer): entonces se queda en la vista por defecto.
      const saved = JSON.parse(localStorage.getItem(DISPLAY_EVENT_KEY) || "null");
      if (saved && Date.now() - (Number(saved.createdAt) || 0) < VUELTA_AUTOMATICA_MS) aplicarEvento(saved);
    } catch {}

    const onStorage = (event) => {
      if (event.key !== DISPLAY_EVENT_KEY || !event.newValue) return;

      try {
        aplicarEvento(JSON.parse(event.newValue));
      } catch {}
    };

    window.addEventListener("storage", onStorage);

    let channel = null;

    try {
      channel = new BroadcastChannel("lojo-ruleta-display");
      channel.onmessage = (event) => aplicarEvento(event.data);
    } catch {}

    return () => {
      window.removeEventListener("storage", onStorage);
      channel?.close?.();
    };
  }

  const premioImagen = getPrizeImageUrl(premioFinal);
  const esJackpot =
    premioFinal?.tipo_sonido === "jackpot" || premioFinal?.tipo_sonido === "sirena";

  if (sorteoEnDirecto.directo) {
    return (
      <SorteoDirecto
        key={`${sorteoEnDirecto.directo.id}-${sorteoEnDirecto.directo.inicioAt}`}
        edicion={sorteoEnDirecto.directo}
        getAhora={sorteoEnDirecto.getAhora}
        variante="tv"
        sonido
      />
    );
  }

  // CLIENTE DEL MES: celebración de puntos a pantalla completa, por encima
  // de cualquier otra vista (el TPV espera a que termine antes de seguir
  // con Bingo o Sorteo).
  if (celebracionClienteMes?.broma) {
    return (
      <BromaLiderTV
        key={celebracionClienteMes.id}
        celebracion={celebracionClienteMes}
        revelar={celebracionClienteMes.revelar}
        onFin={terminarCelebracionClienteMes}
      />
    );
  }
  // Celebración por partes (reglas de noviembre 2026):
  //  1º los puntos del pedido (con su TURBO), con el total y el puesto de
  //     ANTES de los regalos;
  //  2º si se llenó el DEPÓSITO: STOP + repostaje con sus +5;
  //  3º si salió CAJA SORPRESA: la caja ❓ con sus puntos.
  if (celebracionClienteMes && (celebracionClienteMes.repostaje || celebracionClienteMes.caja)) {
    const c = celebracionClienteMes;
    const etapas = ["puntos", ...(c.repostaje ? ["repostaje"] : []), ...(c.caja ? ["caja"] : [])];
    const etapa = etapas.includes(c.etapa) ? c.etapa : "puntos";
    const siguiente = () => {
      const i = etapas.indexOf(etapa);
      if (i < 0 || i >= etapas.length - 1) {
        terminarCelebracionClienteMes();
        return;
      }
      setCelebracionClienteMes((actual) => (actual ? { ...actual, etapa: etapas[i + 1] } : actual));
    };
    const trasRepostaje = c.total_tras_repostaje ?? c.total;
    if (etapa === "puntos") {
      return (
        <CelebracionPuntosTV
          key={c.id}
          celebracion={{ ...c, total: c.total_antes ?? c.total, posicion: c.posicion_antes ?? c.posicion }}
          meta={clienteMesTV.datos?.meta_puntos}
          onFin={siguiente}
        />
      );
    }
    if (etapa === "repostaje") {
      return (
        <RepostajeTV
          key={`${c.id}-rep`}
          celebracion={{ ...c, total: trasRepostaje, posicion: c.posicion_tras_repostaje ?? c.posicion }}
          onFin={siguiente}
        />
      );
    }
    return <CajaSorpresaTV key={`${c.id}-caja`} celebracion={c} onFin={siguiente} />;
  }
  if (celebracionClienteMes) {
    return (
      <CelebracionPuntosTV
        key={celebracionClienteMes.id}
        celebracion={celebracionClienteMes}
        meta={clienteMesTV.datos?.meta_puntos}
        onFin={terminarCelebracionClienteMes}
      />
    );
  }

  if (estado.startsWith("bingo")) {
    // El bombo trae su propia cabecera y su propio fondo (igual que esta
    // pantalla trae la suya para la Ruleta), así que aquí no se envuelve
    // en el layout de la ruleta: se pinta a pantalla completa tal cual.
    return (
      <BingoDrumStage
        numbers={bingoNumbers}
        pendingTrigger={bingoTrigger}
        mostrarControles={false}
        premios={premiosBingoTV}
        customerName={entrada?.customer_name || ""}
        bolasRestantes={bingoRemaining}
        premioGanado={premioBingoGanado}
        mensajeVozFinal={mensajeVozFinal}
        fastMode={bingoModoRapido}
      />
    );
  }

  if (estado === "clasificacion-reposo") {
    if (ceremonia) {
      return <CeremoniaPodio key={ceremonia.clave} cierre={ceremonia} onFin={terminarCeremonia} />;
    }
    return (
      <CarreraClienteMes
        datos={clienteMesTV.datos}
        variante="tv"
        maxFilas={10}
        cargando={clienteMesTV.cargando}
        celebracion={resaltadoClienteMes}
        broma={bromaLider.activa && bromaHecha && !bromaLider.revelar}
      />
    );
  }

  // LA LOCA CARRERA: tablero con el Top 10 (botón «🏁 Loca Carrera» de
  // "Pedidos recibidos").
  // Mismo componente en reposo y jugando: el tablero no se recarga al pasar
  // de uno a otro.
  if (estado === "carrera-reposo" || estado === "carrera") {
    return <CarreraTableroTV tirada={estado === "carrera" ? carreraTirada : null} />;
  }

  // GRAND NATIONAL: circuito con el speaker (reposo) o el cliente jugando. Es
  // el mismo componente, así no se recarga al pasar de uno a otro.
  if (estado === "hipodromo-reposo" || estado === "hipodromo") {
    const jugando = estado === "hipodromo";
    return <HipodromoTV cliente={jugando ? hipodromoCliente : null} tirada={jugando ? hipodromoTirada : null} />;
  }

  if (estado === "sorteo-reposo") {
    const ocupadas = sorteoReposoGrid?.casillas?.length || 0;
    return (
      <main style={styles.sorteoPage}>
        <section style={styles.sorteoHeader}>
          <img src={logoLojo} alt="Cash Lojo" style={styles.sorteoLogo} />
          <div>
            <div style={styles.sorteoKicker}>CASH LOJO · 🎟️ SORTEO</div>
            <p style={styles.sorteoSubtitle}>
              {sorteoReposoGrid
                ? `${sorteoReposoGrid.edition_nombre || "Sorteo"} · ${ocupadas} de 100 números repartidos${
                    sorteoEnDirecto.proximas[0]
                      ? ` · 📅 Sorteo el ${formatearFechaSorteo(sorteoEnDirecto.proximas[0].programadoAt)}`
                      : ""
                  }`
                : sorteoReposoGrid === null
                  ? "No hay ningún Sorteo activo"
                  : "Cargando Sorteo..."}
            </p>
          </div>
        </section>
        <div style={styles.sorteoGridsWrap}>
          {sorteoReposoGrid && (
            <SorteoGrid
              key={sorteoReposoGrid.edition_id}
              titulo={sorteoReposoGrid.edition_nombre}
              subtitulo={
                sorteoReposoGrid.estado === "resuelta" && sorteoReposoGrid.sorteo_inicio_at
                  ? `🏁 Sorteado el ${formatearFechaSorteo(Date.parse(sorteoReposoGrid.sorteo_inicio_at))}`
                  : sorteoReposoGrid.sorteo_programado_at
                    ? `📅 Sorteo el ${formatearFechaSorteo(Date.parse(sorteoReposoGrid.sorteo_programado_at))}`
                    : ""
              }
              casillas={sorteoReposoGrid.casillas}
              numeroPremiado={sorteoReposoGrid.numero_premiado ?? null}
            />
          )}
        </div>
      </main>
    );
  }

  if (estado === "lojopoly" && lojopoly?.tablero) {
    return (
      <LojoPolyJuego
        variante="tv"
        sonido
        tablero={lojopoly.tablero}
        tirada={lojopoly.tirada}
        clienteNombre={lojopoly.clienteNombre}
        pendientes={lojopoly.pendientes}
      />
    );
  }

  if (estado === "sorteo") {
    const numerosNuevos = sorteoNumeros.map((n) => n.numero);
    return (
      <main style={styles.sorteoPage}>
        <section style={styles.sorteoHeader}>
          <img src={logoLojo} alt="Cash Lojo" style={styles.sorteoLogo} />
          <div>
            <div style={styles.sorteoKicker}>CASH LOJO · 🎟️ SORTEO</div>
            <p style={styles.sorteoSubtitle}>
              {sorteoEntrada?.customer_name
                ? `Número asignado a ${sorteoEntrada.customer_name}`
                : "Número asignado"}
            </p>
          </div>
        </section>
        <div style={styles.sorteoGridsWrap}>
          {sorteoGrids.map((grid) => (
            <SorteoGrid
              key={grid.edition_id}
              titulo={grid.edition_nombre}
              casillas={grid.casillas}
              numeroPremiado={grid.numero_premiado}
              numerosDestacados={numerosNuevos}
            />
          ))}
        </div>
      </main>
    );
  }

  return (
    <main style={styles.page}>
      <style>
        {`
          @keyframes lojoDisplayFloat {
            0%, 100% { transform: translateY(0); }
            50% { transform: translateY(-12px); }
          }

          @keyframes lojoDisplayGlow {
            0%, 100% { opacity: .55; transform: scale(.98); }
            50% { opacity: 1; transform: scale(1.04); }
          }

          @keyframes lojoPrizePop {
            0% { transform: scale(.72); opacity: 0; }
            55% { transform: scale(1.07); opacity: 1; }
            100% { transform: scale(1); opacity: 1; }
          }

          @keyframes lojoIdleLightsRotate {
            from { transform: rotate(0deg); }
            to { transform: rotate(360deg); }
          }

          @keyframes lojoBulbPulse {
            from { opacity: .52; filter: brightness(.75); }
            to { opacity: 1; filter: brightness(1.45); }
          }

          @media (max-width: 1200px) {
            .display-stage {
              grid-template-columns: 1fr !important;
            }

            .display-side {
              display: none !important;
            }
          }
        `}
      </style>

      <div style={styles.confettiLayer}>
        {Array.from({ length: 44 }, (_, index) => (
          <span
            key={index}
            style={{
              ...styles.confetti,
              left: `${(index * 29) % 100}%`,
              top: `${(index * 17) % 92}%`,
              background: ["#ef4444", "#facc15", "#22c55e", "#06b6d4", "#a855f7"][index % 5],
              animationDelay: `${index * 0.07}s`,
            }}
          />
        ))}
      </div>

      <section style={styles.header}>
        <div style={styles.kicker}>CASH LOJO</div>
        <h1 style={styles.title}>¡GIRA Y GANA!</h1>
        <p style={styles.subtitle}>Ruleta promocional en tienda</p>
      </section>

      <section className="display-stage" style={styles.stage}>
        <div style={styles.wheelWrap}>
          <StoreWheel
            premios={premios}
            girando={girando}
            premioFinal={premioFinal}
            premioObjetivo={premioObjetivo}
            mostrarBoton={false}
            lucesReposo={estado !== "spin" && estado !== "result"}
            modoDisplay
            duracionGiro={SPIN_DURATION_MS}
          />

          {estado !== "result" && (
            <div style={styles.waitingBadge}>
              <span style={styles.pulseDot} />
              {estado === "spin"
                ? "Girando..."
                : estado === "ready"
                  ? "Participante listo"
                  : "Esperando siguiente participante"}
            </div>
          )}
        </div>

        <div className="display-side" style={styles.side}>
          {estado !== "result" ? (
            <div style={styles.waitPanel}>
              <div style={styles.bigIcon}>🎁</div>
              <h2 style={styles.waitTitle}>
                {estado === "ready" ? "Código válido" : "Premio sorpresa"}
              </h2>
              <p style={styles.waitText}>
                {estado === "ready"
                  ? "El participante ya puede girar la ruleta."
                  : "Escanea tu QR en caja y gira la ruleta delante de todos."}
              </p>

              {entrada?.customer_name && (
                <div style={styles.customerName}>{entrada.customer_name}</div>
              )}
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
              <strong style={styles.prizeName}>{premioFinal?.nombre}</strong>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

const wheelStyles = {
  wrap: {
    "--display-wheel-size": "min(72vh, 48vw, 760px)",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "clamp(6px, 1vh, 12px)",
  },
  pointer: {
    position: "relative",
    zIndex: 10,
    width: "clamp(54px, 8vh, 88px)",
    height: "clamp(78px, 11vh, 126px)",
    marginBottom: "clamp(-82px, -9vh, -54px)",
    background: "linear-gradient(180deg, #ef4444, #991b1b)",
    clipPath: "polygon(50% 100%, 10% 28%, 50% 0, 90% 28%)",
    filter: "drop-shadow(0 6px 10px rgba(0,0,0,.65))",
    border: "4px solid #facc15",
  },
  pointerDot: {
    position: "absolute",
    top: "18%",
    left: "50%",
    transform: "translateX(-50%)",
    width: "clamp(18px, 3vh, 32px)",
    height: "clamp(18px, 3vh, 32px)",
    borderRadius: "50%",
    background: "radial-gradient(circle, #fff7ed, #facc15 70%)",
    boxShadow: "0 0 20px rgba(250,204,21,.9)",
  },
  wheelOuter: {
    position: "relative",
    width: "var(--display-wheel-size)",
    height: "var(--display-wheel-size)",
    borderRadius: "50%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background:
      "radial-gradient(circle, #fff7ed 0%, #facc15 38%, #b45309 68%, #451a03 100%)",
    boxShadow:
      "0 30px 100px rgba(0,0,0,.75), 0 0 65px rgba(250,204,21,.6)",
    flexShrink: 0,
  },
  bulbs: {
    position: "absolute",
    inset: 0,
    borderRadius: "50%",
  },
  bulb: {
    position: "absolute",
    left: "50%",
    top: "50%",
    width: "clamp(13px, 2vh, 23px)",
    height: "clamp(13px, 2vh, 23px)",
    marginLeft: "-10px",
    marginTop: "-10px",
    borderRadius: "50%",
    background: "radial-gradient(circle, #ffffff 0%, #fde68a 42%, #f59e0b 100%)",
    boxShadow: "0 0 18px rgba(250,204,21,.95), 0 0 34px rgba(250,204,21,.55)",
    animation: "lojoBulbPulse .78s infinite alternate",
  },
  wheel: {
    width: "calc(100% - clamp(58px, 8vh, 90px))",
    height: "calc(100% - clamp(58px, 8vh, 90px))",
    borderRadius: "50%",
    border: "clamp(6px, 1vh, 10px) solid rgba(255,255,255,.88)",
    boxShadow:
      "inset 0 0 0 3px rgba(0,0,0,.28), inset 0 0 40px rgba(0,0,0,.35), 0 18px 55px rgba(0,0,0,.52)",
    position: "relative",
    overflow: "hidden",
  },
  segmentIcon: {
    position: "absolute",
    left: "50%",
    top: "50%",
    width: 68,
    height: 68,
    marginLeft: -34,
    marginTop: -34,
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "center",
    fontSize: "clamp(24px, 4.5vh, 44px)",
    fontWeight: 1000,
    color: "#ffffff",
    textShadow: "0 4px 12px rgba(0,0,0,.75)",
    transformOrigin: "34px 34px",
  },
  center: {
    position: "absolute",
    inset: "33%",
    borderRadius: "50%",
    background: "#ffffff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    border: "clamp(7px, 1.2vh, 12px) solid #facc15",
    boxShadow: "0 10px 30px rgba(0,0,0,.55)",
    overflow: "hidden",
  },
  logo: {
    width: "78%",
    height: "78%",
    objectFit: "contain",
  },
  attractLabel: {
    marginTop: 0,
    color: "#facc15",
    fontSize: "clamp(14px, 2.2vh, 24px)",
    fontWeight: 1000,
    letterSpacing: ".18em",
    textShadow: "0 4px 18px rgba(0,0,0,.7)",
  },
};

const styles = {
  page: {
    minHeight: "100dvh",
    height: "100dvh",
    maxHeight: "100dvh",
    background:
      "radial-gradient(circle at 50% 0%, rgba(30,64,175,.58), transparent 36%), radial-gradient(circle at 0% 100%, rgba(250,204,21,.14), transparent 38%), #030712",
    color: "#ffffff",
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    padding: "clamp(8px, 1.4vh, 20px)",
    boxSizing: "border-box",
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
    position: "relative",
  },
  sorteoPage: {
    minHeight: "100dvh",
    height: "100dvh",
    maxHeight: "100dvh",
    // Colores corporativos Cash Lojo (rojo + azul marino, igual que el
    // resto de la app), con un toque dorado para lo que ya está premiado.
    background:
      "radial-gradient(circle at 50% 0%, rgba(255,30,30,.35), transparent 40%), radial-gradient(circle at 0% 100%, rgba(250,204,21,.12), transparent 38%), #050818",
    color: "#ffffff",
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    padding: "clamp(8px, 1.4vh, 20px)",
    boxSizing: "border-box",
    overflow: "auto",
    display: "flex",
    flexDirection: "column",
    gap: 16,
  },
  sorteoLogo: {
    width: 52,
    height: 52,
    objectFit: "contain",
    borderRadius: 12,
    background: "#ffffff",
    padding: 5,
    boxShadow: "0 6px 16px rgba(0,0,0,.35)",
    flexShrink: 0,
  },
  sorteoHeader: {
    position: "relative",
    zIndex: 2,
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    gap: 12,
    marginBottom: "clamp(4px, 0.8vh, 10px)",
  },
  sorteoKicker: {
    color: "#ff1e1e",
    fontSize: "clamp(14px, 2vh, 22px)",
    fontWeight: 1000,
    letterSpacing: "0.03em",
    lineHeight: 1.15,
  },
  sorteoSubtitle: {
    margin: 0,
    color: "rgba(255,255,255,.85)",
    fontSize: "clamp(11px, 1.4vh, 15px)",
    fontWeight: 700,
  },
  sorteoGridsWrap: {
    display: "flex",
    flexWrap: "wrap",
    gap: 24,
    justifyContent: "center",
    flex: 1,
  },
  confettiLayer: {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
    opacity: 0.68,
    overflow: "hidden",
  },
  confetti: {
    position: "absolute",
    width: "clamp(8px, 1vw, 16px)",
    height: "clamp(8px, 1vw, 16px)",
    borderRadius: "4px",
    transform: "rotate(45deg)",
    boxShadow: "0 0 18px rgba(255,255,255,.22)",
    animation: "lojoDisplayFloat 3.2s ease-in-out infinite",
  },
  header: {
    position: "relative",
    zIndex: 2,
    textAlign: "center",
    flexShrink: 0,
    marginBottom: "clamp(4px, 0.8vh, 10px)",
  },
  kicker: {
    color: "#ef4444",
    fontSize: "clamp(18px, 2.8vh, 34px)",
    fontWeight: 1000,
    lineHeight: 1,
    textShadow: "0 4px 18px rgba(0,0,0,.65)",
  },
  title: {
    margin: "2px 0",
    fontSize: "clamp(34px, 6.8vh, 86px)",
    lineHeight: 0.9,
    fontWeight: 1000,
    letterSpacing: "-0.055em",
    textShadow: "0 6px 28px rgba(0,0,0,.72)",
  },
  subtitle: {
    margin: 0,
    fontSize: "clamp(15px, 2.2vh, 26px)",
    color: "#e5e7eb",
    fontWeight: 800,
  },
  stage: {
    position: "relative",
    zIndex: 2,
    flex: 1,
    minHeight: 0,
    maxWidth: 1760,
    width: "100%",
    margin: "0 auto",
    display: "grid",
    gridTemplateColumns: "minmax(0, 1.1fr) minmax(320px, .9fr)",
    gap: "clamp(10px, 1.8vw, 30px)",
    alignItems: "center",
    overflow: "hidden",
  },
  wheelWrap: {
    minHeight: 0,
    height: "100%",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "clamp(8px, 1.2vh, 16px)",
    overflow: "hidden",
  },
  waitingBadge: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    borderRadius: 999,
    padding: "clamp(10px, 1.4vh, 14px) clamp(18px, 3vw, 34px)",
    background: "rgba(15,23,42,.78)",
    border: "1px solid rgba(255,255,255,.16)",
    color: "#ffffff",
    fontSize: "clamp(16px, 2.1vh, 25px)",
    fontWeight: 1000,
    boxShadow: "0 18px 48px rgba(0,0,0,.36)",
  },
  pulseDot: {
    width: "clamp(12px, 1.8vh, 20px)",
    height: "clamp(12px, 1.8vh, 20px)",
    borderRadius: "50%",
    background: "#22c55e",
    boxShadow: "0 0 26px rgba(34,197,94,.95)",
    animation: "lojoDisplayGlow 1s infinite",
  },
  side: {
    minHeight: 0,
    height: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  waitPanel: {
    width: "100%",
    minHeight: "min(48vh, 560px)",
    borderRadius: 30,
    border: "1px solid rgba(255,255,255,.16)",
    background: "linear-gradient(180deg, rgba(15,23,42,.82), rgba(2,6,23,.92))",
    boxShadow: "0 24px 72px rgba(0,0,0,.45)",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    textAlign: "center",
    padding: "clamp(20px, 3vh, 40px)",
    boxSizing: "border-box",
  },
  bigIcon: {
    width: "clamp(120px, 18vh, 210px)",
    height: "clamp(120px, 18vh, 210px)",
    borderRadius: "50%",
    background: "radial-gradient(circle, #fff7ed 0%, #facc15 60%, #b45309 100%)",
    color: "#111827",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "clamp(64px, 11vh, 125px)",
    boxShadow: "0 0 80px rgba(250,204,21,.55)",
    marginBottom: "clamp(14px, 2vh, 24px)",
    animation: "lojoDisplayGlow 2.4s ease-in-out infinite",
  },
  waitTitle: {
    margin: 0,
    fontSize: "clamp(28px, 4.8vh, 58px)",
    lineHeight: 1,
    fontWeight: 1000,
    color: "#facc15",
    textShadow: "0 5px 18px rgba(0,0,0,.65)",
  },
  waitText: {
    margin: "clamp(12px, 1.8vh, 20px) 0 0",
    maxWidth: 520,
    fontSize: "clamp(17px, 2.6vh, 30px)",
    lineHeight: 1.16,
    color: "#ffffff",
    fontWeight: 800,
  },
  customerName: {
    marginTop: 22,
    borderRadius: 999,
    padding: "10px 22px",
    background: "rgba(255,255,255,.1)",
    fontSize: "clamp(16px, 2.3vh, 26px)",
    fontWeight: 1000,
  },
  resultBox: {
    width: "100%",
    height: "100%",
    minHeight: "min(58vh, 620px)",
    borderRadius: 30,
    border: "1px solid rgba(255,255,255,.16)",
    background: "linear-gradient(180deg, rgba(15,23,42,.9), rgba(2,6,23,.96))",
    color: "#ffffff",
    padding: "clamp(20px, 3vh, 40px)",
    textAlign: "center",
    boxShadow: "0 28px 90px rgba(0,0,0,.52)",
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
      "radial-gradient(circle at top, rgba(250,204,21,.28), rgba(127,29,29,.42) 42%, rgba(2,6,23,.97) 100%)",
    boxShadow:
      "0 0 90px rgba(250,204,21,.6), 0 28px 100px rgba(220,38,38,.42)",
  },
  resultIcon: {
    color: "#facc15",
    fontSize: "clamp(26px, 4.4vh, 50px)",
    fontWeight: 1000,
    lineHeight: 1,
    marginBottom: "clamp(12px, 2vh, 24px)",
    textShadow: "0 4px 24px rgba(250,204,21,.6)",
  },
  imageGlow: {
    width: "min(560px, 94%)",
    maxHeight: "40vh",
    borderRadius: 24,
    padding: 12,
    background: "#ffffff",
    boxShadow: "0 0 40px rgba(250,204,21,.82), 0 0 90px rgba(250,204,21,.3)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: "clamp(14px, 2.4vh, 28px)",
  },
  prizeImage: {
    maxWidth: "100%",
    maxHeight: "37vh",
    objectFit: "contain",
    borderRadius: 18,
    background: "#ffffff",
  },
  giftPlaceholder: {
    width: "min(350px, 70%)",
    aspectRatio: "1",
    borderRadius: "50%",
    background: "radial-gradient(circle, #fff7ed, #facc15)",
    color: "#b45309",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "clamp(80px, 14vh, 150px)",
    boxShadow: "0 0 70px rgba(250,204,21,.68)",
    marginBottom: 24,
  },
  hasGanado: {
    fontSize: "clamp(24px, 4vh, 44px)",
    fontWeight: 1000,
    color: "#ffffff",
    marginBottom: 8,
    textShadow: "0 4px 18px rgba(0,0,0,.65)",
  },
  prizeName: {
    display: "block",
    color: "#facc15",
    fontSize: "clamp(34px, 6vh, 70px)",
    fontWeight: 1000,
    lineHeight: 1.02,
    textShadow: "0 5px 22px rgba(0,0,0,.72)",
  },
};
