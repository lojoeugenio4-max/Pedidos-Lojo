import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../supabaseClient";
import { suscribirseAQrLeidos } from "../utils/qrPendientesEvento";
import { LOCA_CARRERA_ACTIVA } from "../utils/juegosActivos";

// Mismo formato de QR que ya usa whatsappPedido.js (construirUrlQr): código
// suelto (sin URL) para que lo lean bien tanto un móvil como un lector físico
// de caja. Tamaño más grande aquí porque este QR se lee directamente de una
// pantalla de ordenador, no de un móvil en la mano.
function construirUrlQr(codigo) {
  if (!codigo) return "";
  const params = new URLSearchParams({
    size: "300",
    margin: "4",
    ecLevel: "M",
    text: codigo,
  });
  return `https://quickchart.io/qr?${params.toString()}`;
}

function normalizarBusqueda(texto) {
  return String(texto || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

// Lleva a la pantalla real de juego (la misma que usa caja) con ese código
// ya metido en la URL. StorePage, al cargar con "?store=1&code=...", valida
// el código solo y salta directamente a Ruleta/Bingo — igual que si se
// hubiera escrito/escaneado ahí mismo. Así no hay que duplicar nada de esa
// lógica aquí.
// Al ir a jugar desde aquí se recarga la página entera (cambia la URL), así
// que todo el estado de esta pestaña se perdía: al terminar el juego se
// volvía a "Pedidos recibidos" en la vista de Pedidos y con el buscador
// vacío, y si ese cliente tenía más de un QR pendiente había que volver a
// entrar en "QR pendientes" y escribir otra vez su nombre. Ahora se guarda
// en sessionStorage (solo dura mientras esté abierta esta pestaña del
// navegador) tanto lo escrito en el buscador como un aviso de "volver a QR
// pendientes", que PedidosExportar lee al montarse tras terminar el juego.
const CLAVE_BUSQUEDA_QR = "lojo-qr-pendientes-busqueda";
const CLAVE_VOLVER_A_QR = "lojo-volver-a-qr-pendientes";
// Token exacto del cliente que se acaba de pasar por caja: con él la lista
// se filtra solo a ESE cliente (el buscador por texto podía coincidir con
// otros, p. ej. el código "12" también encuentra el "123").
const CLAVE_CLIENTE_QR = "lojo-qr-pendientes-cliente";

function leerSesion(clave) {
  try {
    return window.sessionStorage.getItem(clave) || "";
  } catch {
    return "";
  }
}

function guardarSesion(clave, valor) {
  try {
    if (valor) window.sessionStorage.setItem(clave, valor);
    else window.sessionStorage.removeItem(clave);
  } catch {
    // Sin sessionStorage (modo privado muy restrictivo): simplemente no se recuerda.
  }
}

// Lo usa PedidosExportar para decidir si abrir directamente la vista de QR
// pendientes. Se lee al montar y se borra después (limpiarVolverAQrPendientes)
// para que solo actúe una vez: justo al volver del juego lanzado desde aquí.
export function hayQueVolverAQrPendientes() {
  return leerSesion(CLAVE_VOLVER_A_QR) === "1";
}

export function limpiarVolverAQrPendientes() {
  guardarSesion(CLAVE_VOLVER_A_QR, "");
}

function irAPantallaDeJuego(codigo) {
  const limpio = String(codigo || "").trim();
  if (!limpio) return;
  guardarSesion(CLAVE_VOLVER_A_QR, "1");
  const url = new URL(window.location.href);
  url.search = `?store=1&code=${encodeURIComponent(limpio)}`;
  window.location.href = url.toString();
}

// Une la lista de siempre (Bingo/Ruleta) con la de Sorteo pendiente:
// - si el pedido ya está en la lista, se le añade su número de Sorteo;
// - si solo tiene Sorteo pendiente, se añade como fila nueva.
function combinarConSorteo(filasPrincipales, filasSorteo) {
  const porPedido = new Map();
  filasPrincipales.forEach((fila) => {
    porPedido.set(String(fila.order_id), {
      ...fila,
      tiene_bingo_o_ruleta: true,
      sorteo_remaining: 0,
    });
  });
  filasSorteo.forEach((fila) => {
    const clave = String(fila.order_id);
    const restantes = Number(fila.sorteo_remaining || 0);
    const existente = porPedido.get(clave);
    if (existente) {
      existente.sorteo_remaining = restantes;
      if (!existente.codigo_lojo && fila.codigo_lojo) existente.codigo_lojo = fila.codigo_lojo;
    } else {
      porPedido.set(clave, {
        ...fila,
        bingo_remaining: 0,
        roulette_remaining: 0,
        tiene_bingo_o_ruleta: false,
        sorteo_remaining: restantes,
      });
    }
  });
  // Se mantiene el orden de la lista de siempre; los QR que solo tienen
  // Sorteo van detrás (luego se agrupan por cliente igualmente).
  return Array.from(porPedido.values());
}

// Añade los QR que tienen pendiente sumar puntos de Cliente del mes:
// - si el pedido ya está en la lista, se marca;
// - si solo tiene Cliente del mes, se añade como fila nueva.
function combinarConClienteMes(filas, filasClienteMes) {
  const porPedido = new Map(filas.map((fila) => [String(fila.order_id), fila]));
  filasClienteMes.forEach((fila) => {
    const clave = String(fila.order_id);
    const existente = porPedido.get(clave);
    if (existente) {
      existente.cliente_mes_pendiente = true;
      existente.puntos_a_sumar = fila.puntos_a_sumar;
      existente.puntos_pedido = fila.puntos_pedido;
      if (!existente.codigo_lojo && fila.codigo_lojo) existente.codigo_lojo = fila.codigo_lojo;
    } else {
      porPedido.set(clave, {
        ...fila,
        bingo_remaining: 0,
        roulette_remaining: 0,
        sorteo_remaining: 0,
        tiene_bingo_o_ruleta: false,
        cliente_mes_pendiente: true,
      });
    }
  });
  return Array.from(porPedido.values());
}

// Añade los QR con tiradas de LojoPoly sin jugar:
// - si el pedido ya está en la lista, se le añaden sus tiradas;
// - si solo tiene LojoPoly, se añade como fila nueva.
function combinarConLojoPoly(filas, filasLojoPoly) {
  const porPedido = new Map(filas.map((fila) => [String(fila.order_id), fila]));
  filasLojoPoly.forEach((fila) => {
    const clave = String(fila.order_id);
    const restantes = Number(fila.lojopoly_remaining || 0);
    const existente = porPedido.get(clave);
    if (existente) {
      existente.lojopoly_remaining = restantes;
      if (!existente.codigo_lojo && fila.codigo_lojo) existente.codigo_lojo = fila.codigo_lojo;
      if (!existente.code && fila.code) existente.code = fila.code;
    } else {
      porPedido.set(clave, {
        ...fila,
        bingo_remaining: 0,
        roulette_remaining: 0,
        sorteo_remaining: 0,
        tiene_bingo_o_ruleta: false,
        lojopoly_remaining: restantes,
      });
    }
  });
  return Array.from(porPedido.values());
}

// Añade los QR con tiradas de La Loca Carrera sin jugar:
// - si el pedido ya está en la lista, se le añaden sus tiradas;
// - si solo tiene Carrera, se añade como fila nueva.
function combinarConCarrera(filas, filasCarrera) {
  const porPedido = new Map(filas.map((fila) => [String(fila.order_id), fila]));
  filasCarrera.forEach((fila) => {
    const clave = String(fila.order_id);
    const restantes = Number(fila.carrera_remaining || 0);
    const existente = porPedido.get(clave);
    if (existente) {
      existente.carrera_remaining = restantes;
      if (!existente.codigo_lojo && fila.codigo_lojo) existente.codigo_lojo = fila.codigo_lojo;
      if (!existente.code && fila.code) existente.code = fila.code;
      if (!existente.customer_token && fila.customer_token) existente.customer_token = fila.customer_token;
    } else {
      porPedido.set(clave, {
        ...fila,
        bingo_remaining: 0,
        roulette_remaining: 0,
        sorteo_remaining: 0,
        tiene_bingo_o_ruleta: false,
        carrera_remaining: restantes,
      });
    }
  });
  return Array.from(porPedido.values());
}

// Añade los QR con tiradas del Grand National (hipódromo) sin jugar.
function combinarConHipodromo(filas, filasHipodromo) {
  const porPedido = new Map(filas.map((fila) => [String(fila.order_id), fila]));
  filasHipodromo.forEach((fila) => {
    const clave = String(fila.order_id);
    const restantes = Number(fila.hipodromo_remaining || 0);
    const existente = porPedido.get(clave);
    if (existente) {
      existente.hipodromo_remaining = restantes;
      ["codigo_lojo", "code", "customer_token"].forEach((campo) => {
        if (!existente[campo] && fila[campo]) existente[campo] = fila[campo];
      });
    } else {
      porPedido.set(clave, {
        ...fila,
        bingo_remaining: 0,
        roulette_remaining: 0,
        sorteo_remaining: 0,
        tiene_bingo_o_ruleta: false,
        hipodromo_remaining: restantes,
      });
    }
  });
  return Array.from(porPedido.values());
}

// Pide las listas (Bingo/Ruleta, Sorteo, Cliente del mes, LojoPoly, Carrera y Grand National) y las une.
async function cargarTodasLasListas() {
  // Antes de listar, se quitan las bolas de Bingo de los clientes cuyo plazo
  // ya terminó (no se pueden jugar y dejarían el QR pendiente para siempre).
  // Migración: migracion_bingo_sin_bolas_plazo_agotado.sql.
  const limpieza = await supabase.rpc("bingo_anular_bolas_caducadas");
  if (limpieza.error) console.warn("QR pendientes: no se pudieron quitar las bolas de Bingo caducadas:", limpieza.error);
  const [principal, sorteo, clienteMes, lojopoly, carrera, hipodromo] = await Promise.all([
    supabase.rpc("admin_listar_qr_pendientes"),
    supabase.rpc("admin_listar_qr_pendientes_sorteo"),
    supabase.rpc("admin_listar_qr_pendientes_cliente_mes"),
    supabase.rpc("admin_listar_qr_pendientes_lojopoly"),
    LOCA_CARRERA_ACTIVA ? supabase.rpc("admin_listar_qr_pendientes_carrera") : { data: [] },
    supabase.rpc("admin_listar_qr_pendientes_hipodromo"),
  ]);
  if (principal.error) throw principal.error;
  if (clienteMes.error) console.warn("QR pendientes: no se pudo cargar Cliente del mes:", clienteMes.error);
  if (lojopoly.error) console.warn("QR pendientes: no se pudo cargar LojoPoly:", lojopoly.error);
  if (carrera.error) console.warn("QR pendientes: no se pudo cargar La Loca Carrera:", carrera.error);
  const filasSinCarrera = combinarConLojoPoly(
    combinarConClienteMes(
      combinarConSorteo(principal.data || [], sorteo.error ? [] : sorteo.data || []),
      clienteMes.error ? [] : clienteMes.data || []
    ),
    lojopoly.error ? [] : lojopoly.data || []
  );
  if (hipodromo.error) console.warn("QR pendientes: no se pudo cargar el Grand National:", hipodromo.error);
  const filas = combinarConHipodromo(
    combinarConCarrera(filasSinCarrera, carrera.error ? [] : carrera.data || []),
    hipodromo.error ? [] : hipodromo.data || []
  );
  return { filas, sorteoError: sorteo.error };
}

// La llama StorePage al terminar TODOS los juegos de un QR. Comprueba si
// ese mismo cliente tiene más QR pendientes (de otros pedidos/días):
// - si los tiene, deja preparado que "Pedidos recibidos" se abra en la
//   vista "QR pendientes" filtrada a ese cliente;
// - si no, deja todo limpio para que se abra en la vista normal de Pedidos.
// Devuelve true si el cliente tiene más QR pendientes.
export async function prepararVueltaTrasJugar({ customerToken, customerName, orderIdActual } = {}) {
  guardarSesion(CLAVE_VOLVER_A_QR, "");
  guardarSesion(CLAVE_BUSQUEDA_QR, "");
  guardarSesion(CLAVE_CLIENTE_QR, "");

  const token = customerToken ? String(customerToken) : "";
  const nombre = customerName ? String(customerName) : "";
  if (!token && !nombre) return false;

  try {
    const { filas } = await cargarTodasLasListas();

    const delCliente = filas.filter((fila) => {
      const esCliente = token
        ? String(fila.customer_token || "") === token
        : String(fila.customer_name || "") === nombre;
      const esElQueAcabamosDeJugar =
        orderIdActual != null && String(fila.order_id) === String(orderIdActual);
      return esCliente && !esElQueAcabamosDeJugar;
    });
    if (delCliente.length === 0) return false;

    const texto = delCliente.find((f) => f.codigo_lojo)?.codigo_lojo || delCliente[0].customer_name || nombre;
    guardarSesion(CLAVE_BUSQUEDA_QR, String(texto || ""));
    guardarSesion(CLAVE_CLIENTE_QR, token);
    guardarSesion(CLAVE_VOLVER_A_QR, "1");
    return true;
  } catch (err) {
    console.warn("No se pudo comprobar si el cliente tiene más QR pendientes:", err);
    return false;
  }
}

function formatearFechaHora(valor) {
  if (!valor) return "—";
  return new Date(valor).toLocaleString("es-ES");
}

// game_entitlements tiene RLS, así que no se puede suscribir a sus cambios
// en tiempo real por tabla (a diferencia de estadisticas_movimientos en
// PedidosExportar). En su lugar, StorePage avisa por un canal de broadcast
// de Supabase (qrPendientesEvento.js) en el instante en que se lee un QR en
// caja, y esta pestaña quita ese pedido al momento sin esperar a nada.
//
// El refresco periódico se mantiene solo como red de seguridad, por si se
// pierde algún aviso (ej. la pestaña del Admin estuvo sin conexión), con un
// intervalo mucho más largo para no resultar molesto.
const INTERVALO_REFRESCO_RESPALDO_MS = 120000;

export default function QrPendientes({ onClienteSinMasQr } = {}) {
  const [filas, setFilas] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [avisoSorteo, setAvisoSorteo] = useState("");
  // Se recupera lo último escrito en el buscador (ver CLAVE_BUSQUEDA_QR).
  const [busqueda, setBusquedaEstado] = useState(() => leerSesion(CLAVE_BUSQUEDA_QR));
  const busquedaRecuperadaRef = useRef(Boolean(leerSesion(CLAVE_BUSQUEDA_QR)));
  const [clienteExacto, setClienteExacto] = useState(() => leerSesion(CLAVE_CLIENTE_QR));
  function setBusqueda(valor) {
    busquedaRecuperadaRef.current = false;
    // En cuanto alguien toca el buscador a mano, deja de filtrarse por el
    // cliente exacto y se busca por texto como siempre.
    setClienteExacto("");
    guardarSesion(CLAVE_CLIENTE_QR, "");
    setBusquedaEstado(valor);
    guardarSesion(CLAVE_BUSQUEDA_QR, valor);
  }
  const [codigoLectura, setCodigoLectura] = useState("");
  const [eliminandoIds, setEliminandoIds] = useState(new Set());
  const [fechaLimiteBorrado, setFechaLimiteBorrado] = useState("");
  const [borrandoAntiguos, setBorrandoAntiguos] = useState(false);
  const montado = useRef(true);
  // Se pone a true tras la primera carga correcta de la lista, para no
  // decidir nada sobre la búsqueda recuperada antes de tener los datos.
  const cargaInicialHechaRef = useRef(false);
  const inputLecturaRef = useRef(null);
  const temporizadorLecturaRef = useRef(null);

  async function cargar({ mostrarCargando = true } = {}) {
    if (mostrarCargando) setCargando(true);
    setError("");
    try {
      // Se piden a la vez la lista de siempre (Bingo/Ruleta) y la de números
      // de Sorteo pendientes, y se combinan por pedido.
      const { filas: combinadas, sorteoError } = await cargarTodasLasListas();
      const sorteo = { error: sorteoError };
      if (sorteo.error) {
        // Si aún no está creada la función del Sorteo, la lista de siempre
        // sigue funcionando igual; solo se avisa.
        console.warn("QR pendientes: no se pudo cargar el Sorteo:", sorteo.error);
      }
      if (montado.current) {
        setFilas(combinadas);
        setAvisoSorteo(
          sorteo.error
            ? "No se muestran los números de Sorteo: falta ejecutar migracion_qr_pendientes_sorteo.sql en Supabase."
            : ""
        );
        cargaInicialHechaRef.current = true;
      }
    } catch (err) {
      if (montado.current) {
        setError(
          err?.message ||
            "No se pudieron cargar los QR pendientes. Comprueba que la función admin_listar_qr_pendientes está creada en Supabase."
        );
      }
    } finally {
      if (montado.current && mostrarCargando) setCargando(false);
    }
  }

  async function eliminarUno(pedido) {
    if (!window.confirm(`¿Eliminar el código de ${pedido.customer_name || "este cliente"}? No se puede deshacer.`)) {
      return;
    }
    setEliminandoIds((prev) => new Set(prev).add(pedido.order_id));
    try {
      // El borrado de siempre solo si ese QR tiene Bingo/Ruleta pendiente; si
      // además (o solo) tiene Sorteo, se anula su Sorteo pendiente.
      if (pedido.tiene_bingo_o_ruleta) {
        const { error: rpcError } = await supabase.rpc("admin_borrar_qr_pendiente", {
          p_order_id: pedido.order_id,
        });
        if (rpcError) throw rpcError;
      }
      if (pedido.sorteo_remaining > 0) {
        const { error: rpcSorteoError } = await supabase.rpc("admin_anular_sorteo_pendiente", {
          p_order_id: String(pedido.order_id),
        });
        if (rpcSorteoError) throw rpcSorteoError;
      }
      if (pedido.cliente_mes_pendiente) {
        const { error: rpcClienteMesError } = await supabase.rpc("admin_anular_cliente_mes_pendiente", {
          p_order_id: String(pedido.order_id),
        });
        if (rpcClienteMesError) throw rpcClienteMesError;
      }
      if (pedido.lojopoly_remaining > 0) {
        const { error: rpcLojoPolyError } = await supabase.rpc("admin_anular_lojopoly_pendiente", {
          p_order_id: String(pedido.order_id),
        });
        if (rpcLojoPolyError) throw rpcLojoPolyError;
      }
      if (pedido.carrera_remaining > 0) {
        const { error: rpcCarreraError } = await supabase.rpc("admin_anular_carrera_pendiente", {
          p_order_id: String(pedido.order_id),
        });
        if (rpcCarreraError) throw rpcCarreraError;
      }
      if (pedido.hipodromo_remaining > 0) {
        const { error: rpcHipodromoError } = await supabase.rpc("admin_anular_hipodromo_pendiente", {
          p_order_id: String(pedido.order_id),
        });
        if (rpcHipodromoError) throw rpcHipodromoError;
      }
      setFilas((prev) => prev.filter((fila) => fila.order_id !== pedido.order_id));
    } catch (err) {
      setError(err?.message || "No se pudo eliminar el código.");
    } finally {
      setEliminandoIds((prev) => {
        const nuevo = new Set(prev);
        nuevo.delete(pedido.order_id);
        return nuevo;
      });
    }
  }

  async function eliminarAntiguos() {
    if (!fechaLimiteBorrado) return;
    if (
      !window.confirm(
        `¿Eliminar TODOS los códigos pendientes de antes del ${fechaLimiteBorrado}? No se puede deshacer.`
      )
    ) {
      return;
    }
    setBorrandoAntiguos(true);
    setError("");
    try {
      const antes = new Date(fechaLimiteBorrado).toISOString();
      const { data, error: rpcError } = await supabase.rpc("admin_borrar_qr_pendientes_antiguos", {
        p_antes: antes,
      });
      if (rpcError) throw rpcError;
      const { data: dataSorteo, error: rpcSorteoError } = await supabase.rpc(
        "admin_anular_sorteos_pendientes_antiguos",
        { p_antes: antes }
      );
      if (rpcSorteoError) throw rpcSorteoError;
      const { error: rpcClienteMesError } = await supabase.rpc("admin_anular_cliente_mes_pendientes_antiguos", {
        p_antes: antes,
      });
      if (rpcClienteMesError) console.warn("No se pudieron anular los Cliente del mes antiguos:", rpcClienteMesError);
      const { error: rpcLojoPolyError } = await supabase.rpc("admin_anular_lojopoly_pendientes_antiguos", {
        p_antes: antes,
      });
      if (rpcLojoPolyError) console.warn("No se pudieron anular las tiradas de LojoPoly antiguas:", rpcLojoPolyError);
      const { error: rpcCarreraError } = await supabase.rpc("admin_anular_carrera_pendientes_antiguos", {
        p_antes: antes,
      });
      if (rpcCarreraError) console.warn("No se pudieron anular las tiradas de La Loca Carrera antiguas:", rpcCarreraError);
      const { error: rpcHipodromoError } = await supabase.rpc("admin_anular_hipodromo_pendientes_antiguos", {
        p_antes: antes,
      });
      if (rpcHipodromoError) console.warn("No se pudieron anular las tiradas del Grand National antiguas:", rpcHipodromoError);
      await cargar({ mostrarCargando: false });
      window.alert(
        `Eliminados ${data ?? 0} código(s) de Bingo/Ruleta y ${dataSorteo ?? 0} pendiente(s) de Sorteo.`
      );
    } catch (err) {
      setError(err?.message || "No se pudieron eliminar los códigos antiguos.");
    } finally {
      setBorrandoAntiguos(false);
    }
  }

  // Antes había que escribir/escanear el código Y ADEMÁS pulsar "Ir al
  // juego". Un escáner físico escribe el código carácter a carácter muy
  // rápido; en cuanto deja de "teclear" durante un instante (180ms) sin que
  // nadie toque nada más, entendemos que el código ya está completo y
  // saltamos solos a la pantalla del juego. Si el escáner sí manda un
  // Enter al terminar, el formulario ya lo captura al instante (ver
  // onKeyDown más abajo), sin ni siquiera esperar esos 180ms.
  const LONGITUD_MINIMA_CODIGO = 6;
  // Guarda el valor real y al día del campo, actualizado de forma síncrona
  // en cada tecla — a diferencia del estado de React (codigoLectura), que
  // se actualiza con un pequeño retraso. Un escáner físico puede mandar el
  // Enter final tan pegado al último carácter que ese Enter llegaba a
  // leerse ANTES de que React terminara de guardar la última letra,
  // enviando el código incompleto. Leyendo de esta ref en vez del estado,
  // el Enter siempre ve el valor completo y correcto.
  const valorLecturaActualRef = useRef("");

  function manejarCambioLectura(valor) {
    valorLecturaActualRef.current = valor;
    setCodigoLectura(valor);
    if (temporizadorLecturaRef.current) clearTimeout(temporizadorLecturaRef.current);
    const limpio = valor.trim();
    if (limpio.length < LONGITUD_MINIMA_CODIGO) return;
    temporizadorLecturaRef.current = setTimeout(() => {
      if (valorLecturaActualRef.current.trim() === limpio) {
        irAPantallaDeJuego(limpio);
      }
    }, 180);
  }

  function manejarEnterLectura(event) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (temporizadorLecturaRef.current) clearTimeout(temporizadorLecturaRef.current);
    irAPantallaDeJuego(valorLecturaActualRef.current);
  }

  // Captura de escáner a nivel de página entera: el campo "Escanea aquí"
  // solo funciona si el cursor está justo ahí, y en la práctica el foco se
  // pierde con facilidad (un clic en el buscador, en "Actualizar", etc.).
  // Esto detecta el escaneo por su VELOCIDAD (un escáner escribe cada
  // carácter en menos de 35ms; una persona tecleando a mano, mucho más
  // despacio) sin importar qué campo tenga el foco en ese momento, y abre
  // el juego igual. No usamos preventDefault: si algún carácter suelto cae
  // de paso en el buscador no pasa nada, porque navegamos fuera de la
  // página en cuanto se detecta el código completo.
  useEffect(() => {
    let buffer = "";
    let ultimoMomento = 0;
    let temporizador = null;

    function limpiarRafaga() {
      buffer = "";
      if (temporizador) {
        clearTimeout(temporizador);
        temporizador = null;
      }
    }

    function cerrarRafaga() {
      const codigo = buffer.trim();
      limpiarRafaga();
      if (codigo.length >= LONGITUD_MINIMA_CODIGO) {
        irAPantallaDeJuego(codigo);
      }
    }

    function manejarTecleoGlobal(event) {
      if (event.key === "Enter") {
        cerrarRafaga();
        return;
      }
      if (event.ctrlKey || event.altKey || event.metaKey || event.key.length !== 1) return;

      const ahora = Date.now();
      const separacion = ahora - ultimoMomento;
      ultimoMomento = ahora;

      // Hueco grande entre teclas: es una persona escribiendo, no un
      // escáner. Empezamos a contar de nuevo desde esta tecla.
      buffer = separacion > 35 ? event.key : buffer + event.key;

      if (temporizador) clearTimeout(temporizador);
      temporizador = setTimeout(cerrarRafaga, 150);
    }

    document.addEventListener("keydown", manejarTecleoGlobal);
    return () => {
      document.removeEventListener("keydown", manejarTecleoGlobal);
      limpiarRafaga();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    montado.current = true;
    cargar();

    // Quita el pedido de la lista al instante (sin esperar respuesta del
    // servidor) en cuanto caja avisa que se ha leído ese QR, y además pide
    // una recarga real un segundo después para que la lista quede
    // exactamente como en la base de datos (por si ese código tenía más de
    // un pedido pendiente, o cualquier otro caso raro).
    const desuscribir = suscribirseAQrLeidos((payload) => {
      const orderId = payload?.orderId ? String(payload.orderId) : null;
      if (orderId && montado.current) {
        setFilas((prev) => prev.filter((fila) => String(fila.order_id) !== orderId));
      }
      setTimeout(() => cargar({ mostrarCargando: false }), 1000);
    });

    const intervalo = setInterval(
      () => cargar({ mostrarCargando: false }),
      INTERVALO_REFRESCO_RESPALDO_MS
    );

    function alCambiarVisibilidad() {
      if (document.visibilityState === "visible") cargar({ mostrarCargando: false });
    }
    document.addEventListener("visibilitychange", alCambiarVisibilidad);

    return () => {
      montado.current = false;
      desuscribir();
      clearInterval(intervalo);
      if (temporizadorLecturaRef.current) clearTimeout(temporizadorLecturaRef.current);
      document.removeEventListener("visibilitychange", alCambiarVisibilidad);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Agrupadas por cliente (token, o nombre si no hay token) para poder
  // separar visualmente un cliente de otro con fondos alternos, y para que
  // el buscador filtre por cliente completo (todos sus QR pendientes).
  const grupos = useMemo(() => {
    const mapa = new Map();

    filas.forEach((fila) => {
      const clave = fila.customer_token || `nombre:${fila.customer_name || ""}`;
      if (!mapa.has(clave)) {
        mapa.set(clave, {
          clave,
          nombre: fila.customer_name || "Sin nombre",
          codigoLojo: fila.codigo_lojo || "",
          pedidos: [],
        });
      }
      mapa.get(clave).pedidos.push(fila);
    });

    // Orden por Fecha Pedido, el más nuevo arriba:
    // - dentro de cada cliente, sus QR del más nuevo al más antiguo;
    // - los clientes, según su pedido pendiente más reciente.
    // Así se mantiene el agrupado por cliente (fondos alternos).
    const tiempo = (fila) => {
      const t = new Date(fila?.created_at || 0).getTime();
      return Number.isFinite(t) ? t : 0;
    };
    const lista = Array.from(mapa.values());
    lista.forEach((grupo) => {
      grupo.pedidos.sort((a, b) => tiempo(b) - tiempo(a));
      grupo.masReciente = tiempo(grupo.pedidos[0]);
    });
    return lista.sort((a, b) => b.masReciente - a.masReciente);
  }, [filas]);

  const gruposFiltrados = useMemo(() => {
    if (clienteExacto) return grupos.filter((grupo) => grupo.clave === clienteExacto);
    const termino = normalizarBusqueda(busqueda);
    if (!termino) return grupos;
    return grupos.filter(
      (grupo) =>
        normalizarBusqueda(grupo.nombre).includes(termino) ||
        normalizarBusqueda(grupo.codigoLojo).includes(termino)
    );
  }, [grupos, busqueda, clienteExacto]);

  // Al volver del juego con la búsqueda recuperada: si ese cliente ya no
  // tiene más QR pendientes, se vacía el buscador y se avisa al padre
  // (PedidosExportar) para volver a la vista normal de Pedidos. Si le quedan
  // QR, se queda aquí con su nombre ya puesto para pasar el siguiente.
  // Solo se hace una vez al volver, nunca mientras alguien está escribiendo.
  useEffect(() => {
    if (!busquedaRecuperadaRef.current || cargando) return;
    if (!cargaInicialHechaRef.current) return;
    busquedaRecuperadaRef.current = false;
    if (gruposFiltrados.length === 0) {
      setBusqueda("");
      onClienteSinMasQr?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filas, cargando, gruposFiltrados.length]);

  const totalPedidosPendientes = filas.length;

  return (
    <div style={contenedor}>
      <div style={cabecera}>
        <div>
          <h2 style={titulo}>QR pendientes</h2>
          <p style={subtitulo}>
            Códigos de clientes con Bingo, Ruleta y/o números de Sorteo aún sin leer en caja. Desaparecen solos al instante
            en cuanto se leen.
          </p>
        </div>
        <button type="button" style={botonSecundario} onClick={() => cargar()} disabled={cargando}>
          {cargando ? "Actualizando…" : "🔄 Actualizar"}
        </button>
      </div>

      <input
        type="text"
        placeholder="Buscar cliente por nombre o código Lojo…"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        style={inputBusqueda}
      />

      <div style={bloqueBorrarAntiguos}>
        <span style={etiquetaLectura}>🗑️ Eliminar todos los pendientes anteriores a:</span>
        <input
          type="date"
          value={fechaLimiteBorrado}
          onChange={(e) => setFechaLimiteBorrado(e.target.value)}
          style={inputLectura}
        />
        <button
          type="button"
          style={botonBorrarAntiguos(!fechaLimiteBorrado || borrandoAntiguos)}
          onClick={eliminarAntiguos}
          disabled={!fechaLimiteBorrado || borrandoAntiguos}
        >
          {borrandoAntiguos ? "Eliminando…" : "Eliminar antiguos"}
        </button>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (temporizadorLecturaRef.current) clearTimeout(temporizadorLecturaRef.current);
          irAPantallaDeJuego(valorLecturaActualRef.current);
        }}
        style={bloqueLectura}
      >
        <span style={etiquetaLectura}>📷 Escanea aquí — se abre el juego solo, sin tocar nada más:</span>
        <input
          ref={inputLecturaRef}
          type="text"
          value={codigoLectura}
          onChange={(e) => manejarCambioLectura(e.target.value)}
          onKeyDown={manejarEnterLectura}
          placeholder="Código del QR…"
          autoComplete="off"
          autoFocus
          style={inputLectura}
        />
        <button type="submit" style={botonPrimarioLectura} disabled={!codigoLectura.trim()}>
          Ir al juego →
        </button>
      </form>

      {error && <div style={cajaError}>{error}</div>}
      {avisoSorteo && <div style={cajaAviso}>{avisoSorteo}</div>}

      <p style={contador}>
        {totalPedidosPendientes} QR pendiente{totalPedidosPendientes === 1 ? "" : "s"} · {gruposFiltrados.length}{" "}
        cliente{gruposFiltrados.length === 1 ? "" : "s"}
      </p>

      <div style={tablaEnvoltorio}>
        <table style={tabla}>
          <thead>
            <tr>
              <th style={th}>Fecha Pedido</th>
              <th style={th}>Cod Lojo</th>
              <th style={th}>Nombre</th>
              <th style={th}>🎱 Bolas</th>
              <th style={th}>🎡 Ruleta</th>
              <th style={th}>🔢 Sorteo</th>
              <th style={th}>🏆 Cliente mes</th>
              <th style={th}>🎲 LojoPoly</th>
              {LOCA_CARRERA_ACTIVA && <th style={th}>🏁 Carrera</th>}
              <th style={th}>🏇 Hipódromo</th>
              <th style={th}>QR</th>
              <th style={th}>Código QR</th>
              <th style={th}></th>
            </tr>
          </thead>
          <tbody>
            {gruposFiltrados.length === 0 && !cargando && (
              <tr>
                <td style={td} colSpan={LOCA_CARRERA_ACTIVA ? 13 : 12}>
                  {filas.length === 0
                    ? "No hay ningún QR pendiente de leer ahora mismo."
                    : "Ningún cliente coincide con la búsqueda."}
                </td>
              </tr>
            )}
            {gruposFiltrados.map((grupo, indiceGrupo) => {
              const fondo = indiceGrupo % 2 === 0 ? filaGrupoPar : filaGrupoImpar;
              return grupo.pedidos.map((pedido) => (
                <tr key={pedido.order_id} style={fondo}>
                  <td style={td}>{formatearFechaHora(pedido.created_at)}</td>
                  <td style={td}>{grupo.codigoLojo || "—"}</td>
                  <td style={td}>{grupo.nombre}</td>
                  <td style={td}>
                    {pedido.bingo_remaining > 0 ? (
                      <span style={badgeBingo}>{pedido.bingo_remaining}</span>
                    ) : (
                      <span style={celdaVacia}>—</span>
                    )}
                  </td>
                  <td style={td}>
                    {pedido.roulette_remaining > 0 ? (
                      <span style={badgeRuleta}>{pedido.roulette_remaining}</span>
                    ) : (
                      <span style={celdaVacia}>—</span>
                    )}
                  </td>
                  <td style={td}>
                    {pedido.sorteo_remaining > 0 ? (
                      <span style={badgeSorteo} title="Números de Sorteo que se le asignarán al pasar el QR">
                        {pedido.sorteo_remaining}
                      </span>
                    ) : (
                      <span style={celdaVacia}>—</span>
                    )}
                  </td>
                  <td style={td}>
                    {pedido.cliente_mes_pendiente ? (
                      <span
                        style={badgeClienteMes}
                        title={
                          pedido.puntos_a_sumar != null && Number(pedido.puntos_a_sumar) < Number(pedido.puntos_pedido)
                            ? "No sumará: o lleva menos artículos distintos del mínimo, o el cliente ya sumó con otro pedido para el mismo día"
                            : "Pendiente de sumar en Cliente del mes al pasar el QR"
                        }
                      >
                        🏆
                      </span>
                    ) : (
                      <span style={celdaVacia}>—</span>
                    )}
                  </td>
                  <td style={td}>
                    {pedido.lojopoly_remaining > 0 ? (
                      <span style={badgeLojoPoly} title="Tiradas de LojoPoly que hará al pasar el QR">
                        {pedido.lojopoly_remaining}
                      </span>
                    ) : (
                      <span style={celdaVacia}>—</span>
                    )}
                  </td>
                  {LOCA_CARRERA_ACTIVA && (
                    <td style={td}>
                      {pedido.carrera_remaining > 0 ? (
                        <span style={badgeCarrera} title="Tiradas de La Loca Carrera que hará al pasar el QR">
                          {pedido.carrera_remaining}
                        </span>
                      ) : (
                        <span style={celdaVacia}>—</span>
                      )}
                    </td>
                  )}
                  <td style={td}>
                    {pedido.hipodromo_remaining > 0 ? (
                      <span style={badgeCarrera} title="Tiradas del Grand National que hará al pasar el QR">
                        {pedido.hipodromo_remaining}
                      </span>
                    ) : (
                      <span style={celdaVacia}>—</span>
                    )}
                  </td>
                  <td style={td}>
                    {pedido.code ? (
                      <img
                        src={construirUrlQr(pedido.code)}
                        alt={`QR ${pedido.code}`}
                        width={110}
                        height={110}
                        style={imagenQr}
                      />
                    ) : (
                      "—"
                    )}
                  </td>
                  <td style={{ ...td, fontFamily: "monospace", fontWeight: 700 }}>{pedido.code || "—"}</td>
                  <td style={td}>
                    <button
                      type="button"
                      style={botonEliminarFila}
                      onClick={() => eliminarUno(pedido)}
                      disabled={eliminandoIds.has(pedido.order_id)}
                      title="Eliminar este código"
                    >
                      {eliminandoIds.has(pedido.order_id) ? "…" : "🗑️"}
                    </button>
                  </td>
                </tr>
              ));
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const contenedor = { display: "flex", flexDirection: "column", gap: "14px" };

const cabecera = { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px", flexWrap: "wrap" };

const titulo = { margin: 0, fontSize: "20px", color: "#111827" };

const subtitulo = { margin: "4px 0 0", color: "#6b7280", fontSize: "13px" };

const botonSecundario = {
  padding: "8px 14px",
  borderRadius: "10px",
  border: "1px solid #d1d5db",
  background: "#ffffff",
  color: "#374151",
  fontWeight: 700,
  fontSize: "13px",
  cursor: "pointer",
};

const inputBusqueda = {
  padding: "10px 14px",
  borderRadius: "10px",
  border: "1px solid #d1d5db",
  fontSize: "14px",
  maxWidth: "420px",
  width: "100%",
};

const bloqueLectura = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  flexWrap: "wrap",
  padding: "12px 14px",
  borderRadius: "12px",
  background: "#ecfdf5",
  border: "1px solid #a7f3d0",
};

const etiquetaLectura = { fontSize: "13px", fontWeight: 700, color: "#065f46" };

const inputLectura = {
  padding: "9px 12px",
  borderRadius: "8px",
  border: "1px solid #6ee7b7",
  fontSize: "14px",
  minWidth: "220px",
  fontFamily: "monospace",
};

const botonPrimarioLectura = {
  padding: "9px 16px",
  borderRadius: "10px",
  border: "none",
  background: "#059669",
  color: "#ffffff",
  fontWeight: 700,
  fontSize: "13px",
  cursor: "pointer",
};

const botonEliminarFila = {
  padding: "4px 8px",
  borderRadius: "6px",
  border: "1px solid #fca5a5",
  background: "#fef2f2",
  color: "#b91c1c",
  fontSize: "13px",
  cursor: "pointer",
};

const bloqueBorrarAntiguos = {
  display: "flex",
  alignItems: "center",
  gap: "10px",
  flexWrap: "wrap",
  padding: "12px 14px",
  borderRadius: "12px",
  background: "#fef2f2",
  border: "1px solid #fca5a5",
};

const botonBorrarAntiguos = (deshabilitado) => ({
  padding: "9px 16px",
  borderRadius: "10px",
  border: "none",
  background: "#b91c1c",
  color: "#ffffff",
  fontWeight: 700,
  fontSize: "13px",
  opacity: deshabilitado ? 0.5 : 1,
  cursor: deshabilitado ? "not-allowed" : "pointer",
});

const contador = { margin: 0, color: "#6b7280", fontSize: "13px" };

const cajaError = {
  padding: "10px 14px",
  borderRadius: "10px",
  background: "#fee2e2",
  color: "#991b1b",
  fontSize: "13px",
  fontWeight: 600,
};

const tablaEnvoltorio = {
  overflowX: "auto",
  border: "1px solid #e5e7eb",
  borderRadius: "12px",
};

const tabla = { width: "100%", borderCollapse: "collapse", fontSize: "13px" };

const th = {
  textAlign: "left",
  padding: "10px 12px",
  background: "#f9fafb",
  color: "#374151",
  fontWeight: 800,
  borderBottom: "1px solid #e5e7eb",
  whiteSpace: "nowrap",
  position: "sticky",
  top: 0,
};

const td = { padding: "10px 12px", color: "#111827", verticalAlign: "middle" };

// Fondos claros y alternos por CLIENTE (no por fila), para que se distinga a
// simple vista dónde acaban los QR pendientes de un cliente y empiezan los
// del siguiente.
const filaGrupoPar = { background: "#ffffff", borderBottom: "1px solid #f3f4f6" };
const filaGrupoImpar = { background: "#eef2ff", borderBottom: "1px solid #f3f4f6" };

const imagenQr = { display: "block", borderRadius: "6px", background: "#fff" };

const celdaVacia = { color: "#9ca3af" };

const badgeLojoPoly = {
  display: "inline-block",
  padding: "3px 10px",
  borderRadius: "999px",
  background: "#fee2e2",
  color: "#b91c1c",
  fontWeight: 800,
  fontSize: "14px",
};

const badgeCarrera = {
  display: "inline-block",
  padding: "3px 10px",
  borderRadius: "999px",
  background: "#dcfce7",
  color: "#166534",
  fontWeight: 800,
  fontSize: "14px",
};

const badgeClienteMes = {
  display: "inline-block",
  padding: "3px 10px",
  borderRadius: "999px",
  background: "#fef3c7",
  color: "#92400e",
  fontWeight: 800,
};

const badgeSorteo = {
  display: "inline-block",
  padding: "3px 10px",
  borderRadius: "999px",
  background: "#dcfce7",
  color: "#166534",
  fontWeight: 800,
};

const cajaAviso = {
  padding: "10px 14px",
  borderRadius: "10px",
  background: "#fef3c7",
  color: "#92400e",
  fontSize: "13px",
  fontWeight: 600,
};

const badgeBingo = {
  display: "inline-block",
  padding: "3px 10px",
  borderRadius: "999px",
  background: "#fef3c7",
  color: "#92400e",
  fontWeight: 800,
};

const badgeRuleta = {
  display: "inline-block",
  padding: "3px 10px",
  borderRadius: "999px",
  background: "#dbeafe",
  color: "#1e3a8a",
  fontWeight: 800,
};
