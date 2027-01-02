// AVISO DE PEDIDOS PERDIDOS (en «Pedidos recibidos»).
//
// Al enviar, la app del cliente guarda dos cosas: una copia del carrito
// (pedidos_actuales) y las líneas del pedido (estadisticas_movimientos, de donde
// sale «Pedidos recibidos»). Si al móvil se le corta la conexión entre una y
// otra, el pedido llega por WhatsApp pero aquí no aparece. Este aviso compara
// las dos cada minuto y deja recuperar el pedido con un botón.
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../supabaseClient";

const DIAS = 3;
const REVISAR_MS = 60000;
// Las líneas se guardan unos segundos después que la copia: no se avisa antes.
const MARGEN_MS = 90000;
const CLAVE_DESCARTADOS = "lojo-pedidos-perdidos-descartados";

function leerDescartados() {
  try {
    const lista = JSON.parse(localStorage.getItem(CLAVE_DESCARTADOS) || "[]");
    return Array.isArray(lista) ? lista.map(String) : [];
  } catch {
    return [];
  }
}
// También lo usa «Pedidos recibidos» al borrar un pedido, para no avisar de él.
export function descartarPedidosPerdidos(ids) {
  try {
    localStorage.setItem(CLAVE_DESCARTADOS, JSON.stringify([...new Set([...leerDescartados(), ...ids.map(String)])].slice(-500)));
  } catch {
    // sin localStorage: volverá a avisar
  }
}

const conCantidad = (q) => Number(q?.boxes || 0) > 0 || Number(q?.units || 0) > 0;

export async function buscarPedidosPerdidos() {
  const desde = new Date(Date.now() - DIAS * 86400000).toISOString();
  const { data, error } = await supabase
    .from("pedidos_actuales")
    .select("cliente_id, quantities, customer_name, notes, enviado_en, pedido_stats_id")
    .gte("enviado_en", desde)
    .order("enviado_en", { ascending: false });
  if (error) throw error;

  const descartados = new Set(leerDescartados());
  const candidatos = (data || []).filter(
    (p) =>
      p.pedido_stats_id &&
      !descartados.has(String(p.pedido_stats_id)) &&
      Date.now() - new Date(p.enviado_en).getTime() > MARGEN_MS &&
      Object.values(p.quantities || {}).some(conCantidad)
  );

  // Uno a uno y solo contando: un pedido puede tener muchas líneas y Supabase
  // no devuelve más de 1000 de una vez.
  const perdidos = [];
  for (let i = 0; i < candidatos.length; i += 10) {
    const faltan = await Promise.all(
      candidatos.slice(i, i + 10).map(async (p) => ((await yaEsta(p.pedido_stats_id)) ? null : p))
    );
    perdidos.push(...faltan.filter(Boolean));
  }
  return perdidos;
}

async function yaEsta(pedidoId) {
  for (const tabla of ["estadisticas_movimientos", "pedidos_exportados"]) {
    const { data, error } = await supabase.from(tabla).select("pedido_id").eq("pedido_id", pedidoId).limit(1);
    if (error) throw error;
    if (data?.length) return true;
  }
  return false;
}

// Mismas líneas que habría guardado la app (ver guardarEstadisticasPedido en App.jsx).
export async function recuperarPedido(p) {
  // Quizá el móvil del cliente lo ha guardado mientras tanto.
  if (await yaEsta(p.pedido_stats_id)) return 0;
  const ids = Object.keys(p.quantities).filter((id) => conCantidad(p.quantities[id]));
  const [{ data: articulos, error: errArticulos }, { data: cliente, error: errCliente }] = await Promise.all([
    supabase.from("articulos").select("id, codigo, codigo_lojo, nombre, permite_unidades, departamentos(nombre)").in("id", ids),
    supabase.from("clientes").select("nombre, token").eq("id", p.cliente_id).maybeSingle(),
  ]);
  if (errArticulos) throw errArticulos;
  if (errCliente) throw errCliente;

  const lineas = (articulos || [])
    .map((a) => {
      const q = p.quantities[a.id];
      const lojo = String(a.codigo_lojo || "").trim();
      const antiguo = String(a.codigo || "").trim();
      return {
        pedido_id: p.pedido_stats_id,
        articulo_id: Number(a.id),
        codigo_articulo: lojo || (antiguo ? `SIN LOJO (${antiguo})` : ""),
        nombre_articulo: a.nombre || "",
        departamento: String(a.departamentos?.nombre || "").trim(),
        cajas: Number(q.boxes || 0),
        unidades: a.permite_unidades ? Number(q.units || 0) : 0,
        customer_name: p.customer_name || cliente?.nombre || null,
        cliente_token: cliente?.token || null,
      };
    })
    .filter((l) => l.cajas || l.unidades);
  if (!lineas.length) throw new Error("La copia del pedido no tiene artículos. Hay que meterlo a mano desde el WhatsApp.");
  const { error } = await supabase.from("estadisticas_movimientos").insert(lineas);
  if (error) throw error;
  return lineas.length;
}

const hora = (v) => new Date(v).toLocaleString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default function PedidosSinGuardar({ alRecuperar }) {
  const [perdidos, setPerdidos] = useState([]);
  const [ocupado, setOcupado] = useState("");
  const [mensaje, setMensaje] = useState(null);
  const revisando = useRef(false);

  const revisar = useCallback(async () => {
    if (revisando.current) return;
    revisando.current = true;
    try {
      setPerdidos(await buscarPedidosPerdidos());
    } catch (err) {
      console.warn("No se pudo comprobar si falta algún pedido:", err);
    } finally {
      revisando.current = false;
    }
  }, []);
  useEffect(() => {
    revisar();
    const t = window.setInterval(revisar, REVISAR_MS);
    return () => window.clearInterval(t);
  }, [revisar]);

  async function recuperar(p) {
    const nombre = p.customer_name || "Sin nombre";
    setOcupado(p.pedido_stats_id);
    setMensaje(null);
    try {
      const n = await recuperarPedido(p);
      setMensaje({ ok: true, texto: n ? `✅ Pedido de ${nombre} recuperado: ${n} artículo(s). Compáralo con el WhatsApp.` : `✅ El pedido de ${nombre} ya estaba guardado.` });
      await alRecuperar?.();
    } catch (err) {
      setMensaje({ ok: false, texto: `No se ha podido recuperar el pedido de ${nombre}: ${err.message || err}` });
    } finally {
      setOcupado("");
      revisar();
    }
  }

  function descartar(p) {
    if (!window.confirm(`¿Quitar el aviso del pedido de ${p.customer_name || "Sin nombre"}? No se guardará en Pedidos recibidos.`)) return;
    descartarPedidosPerdidos([p.pedido_stats_id]);
    setPerdidos((lista) => lista.filter((x) => x !== p));
  }

  if (!perdidos.length && !mensaje) return null;
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {perdidos.length > 0 && (
        <div style={caja} role="alert">
          <strong style={{ fontSize: 16 }}>
            ⚠️ {perdidos.length === 1 ? "Falta 1 pedido que un cliente ha enviado" : `Faltan ${perdidos.length} pedidos que han enviado los clientes`} y no se ha guardado aquí
          </strong>
          {perdidos.map((p) => (
            <div key={p.pedido_stats_id} style={filaPedido}>
              <span style={{ flex: 1, minWidth: 200 }}>
                <strong>{p.customer_name || "Sin nombre"}</strong> · {hora(p.enviado_en)} · {Object.values(p.quantities).filter(conCantidad).length} artículos
              </span>
              <button type="button" style={botonSi} disabled={Boolean(ocupado)} onClick={() => recuperar(p)}>
                {ocupado === p.pedido_stats_id ? "Recuperando..." : "📥 Recuperar pedido"}
              </button>
              <button type="button" style={botonNo} disabled={Boolean(ocupado)} onClick={() => descartar(p)}>
                Quitar aviso
              </button>
            </div>
          ))}
        </div>
      )}
      {mensaje && <div style={{ ...caja, ...(mensaje.ok ? { background: "#ecfdf5", borderColor: "#6ee7b7", color: "#065f46" } : {}) }}>{mensaje.texto}</div>}
    </div>
  );
}

const caja = { display: "grid", gap: 10, padding: 14, borderRadius: 12, border: "2px solid #f87171", background: "#fef2f2", color: "#991b1b", fontSize: 14 };
const filaPedido = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "8px 10px", borderRadius: 10, background: "#fff", color: "#111827" };
const botonSi = { border: 0, borderRadius: 10, padding: "9px 14px", background: "#059669", color: "#fff", fontWeight: 800, cursor: "pointer" };
const botonNo = { border: "1px solid #d1d5db", borderRadius: 10, padding: "9px 14px", background: "#fff", color: "#374151", fontWeight: 700, cursor: "pointer" };
