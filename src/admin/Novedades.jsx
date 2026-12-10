import { useEffect, useMemo, useState } from "react";
import { supabase } from "../supabaseClient";
import {
  urlFotoArticulo,
  contenedor,
  tituloSeccion,
  texto,
  campo,
  input,
  fila,
  boton,
  botonSecundario,
  botonPeligro,
  avisoError,
  avisoOk,
  avisoAtencion,
  ayuda,
} from "./lojopolyEstilos";
import { estadoNovedad, hoyLocalISO, sumarDiasISO } from "../utils/novedades";

// Admin → 🆕 Novedades
// Artículos que Cash Lojo quiere vender durante unas fechas. Si el cliente
// va a enviar su pedido sin llevar alguno de los que están vigentes, la app
// le enseña un recuadro recordándoselos (components/RecordatorioNovedades).
// Tabla: novedades_pedido (supabase/migracion_novedades.sql).

const ESTADOS = {
  vigente: { texto: "🟢 Vigente", fondo: "#dcfce7", color: "#166534" },
  programada: { texto: "🕒 Programada", fondo: "#e0f2fe", color: "#075985" },
  caducada: { texto: "⛔ Caducada", fondo: "#fee2e2", color: "#991b1b" },
  pausada: { texto: "⏸️ Pausada", fondo: "#f3f4f6", color: "#4b5563" },
};

const FILTROS = [
  { id: "vigente", texto: "Vigentes" },
  { id: "programada", texto: "Programadas" },
  { id: "caducada", texto: "Caducadas" },
  { id: "pausada", texto: "Pausadas" },
  { id: "todas", texto: "Todas" },
];

const normalizar = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

function formatearFecha(iso) {
  if (!iso) return "—";
  const [y, m, d] = String(iso).split("-");
  return `${d}/${m}/${y}`;
}

export default function Novedades() {
  const hoy = hoyLocalISO();

  const [novedades, setNovedades] = useState([]);
  const [articulos, setArticulos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [faltaTabla, setFaltaTabla] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [filtro, setFiltro] = useState("vigente");

  // Formulario para añadir
  const [busqueda, setBusqueda] = useState("");
  const [seleccion, setSeleccion] = useState([]); // ids (texto)
  const [fechaInicio, setFechaInicio] = useState(hoy);
  const [fechaFin, setFechaFin] = useState(sumarDiasISO(hoy, 14));
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    cargar();
  }, []);

  async function cargar() {
    setCargando(true);
    setError("");
    const [resNovedades, resArticulos] = await Promise.all([
      supabase
        .from("novedades_pedido")
        .select("id, articulo_id, fecha_inicio, fecha_fin, activo, orden, created_at")
        .order("fecha_fin", { ascending: true })
        .order("created_at", { ascending: true }),
      supabase
        .from("articulos")
        .select("id, codigo, codigo_lojo, nombre, foto, activo, oculto")
        .order("nombre", { ascending: true }),
    ]);

    if (resNovedades.error) {
      const msg = String(resNovedades.error.message || "");
      if (resNovedades.error.code === "42P01" || /does not exist|not find the table|schema cache/i.test(msg)) {
        setFaltaTabla(true);
      } else {
        setError(msg || "No se pudieron cargar las novedades.");
      }
      setNovedades([]);
    } else {
      setFaltaTabla(false);
      setNovedades(resNovedades.data || []);
    }

    if (resArticulos.error) {
      setError(resArticulos.error.message || "No se pudieron cargar los artículos.");
    }
    setArticulos(resArticulos.data || []);
    setCargando(false);
  }

  const articuloPorId = useMemo(() => {
    const mapa = {};
    articulos.forEach((a) => {
      mapa[String(a.id)] = a;
    });
    return mapa;
  }, [articulos]);

  // Ids que ya están vigentes o programados (para avisar al añadir).
  const idsYaPuestos = useMemo(() => {
    const ids = new Set();
    novedades.forEach((n) => {
      const estado = estadoNovedad(n, hoy);
      if (estado === "vigente" || estado === "programada") ids.add(String(n.articulo_id));
    });
    return ids;
  }, [novedades, hoy]);

  const resultadosBusqueda = useMemo(() => {
    const q = normalizar(busqueda);
    if (q.length < 2) return [];
    const palabras = q.split(/\s+/).filter(Boolean);
    return articulos
      .filter((a) => {
        const contenido = normalizar(`${a.nombre} ${a.codigo_lojo || ""} ${a.codigo || ""}`);
        return palabras.every((p) => contenido.includes(p));
      })
      .slice(0, 30);
  }, [busqueda, articulos]);

  const conteo = useMemo(() => {
    const c = { vigente: 0, programada: 0, caducada: 0, pausada: 0, todas: novedades.length };
    novedades.forEach((n) => {
      c[estadoNovedad(n, hoy)] += 1;
    });
    return c;
  }, [novedades, hoy]);

  const listaFiltrada = useMemo(
    () => novedades.filter((n) => filtro === "todas" || estadoNovedad(n, hoy) === filtro),
    [novedades, filtro, hoy]
  );

  function alternarSeleccion(id) {
    const clave = String(id);
    setSeleccion((prev) => (prev.includes(clave) ? prev.filter((x) => x !== clave) : [...prev, clave]));
  }

  async function anadir() {
    setMensaje("");
    setError("");
    if (!seleccion.length) {
      setError("Elige al menos un artículo.");
      return;
    }
    if (!fechaInicio || !fechaFin) {
      setError("Pon la fecha de inicio y la de fin.");
      return;
    }
    if (fechaFin < fechaInicio) {
      setError("La fecha de fin no puede ser anterior a la de inicio.");
      return;
    }
    setGuardando(true);
    const filas = seleccion.map((articuloId) => ({
      articulo_id: articuloId,
      fecha_inicio: fechaInicio,
      fecha_fin: fechaFin,
      activo: true,
    }));
    const { error: err } = await supabase.from("novedades_pedido").insert(filas);
    setGuardando(false);
    if (err) {
      setError(err.message || "No se pudo guardar.");
      return;
    }
    setMensaje(
      `${filas.length} ${filas.length === 1 ? "artículo añadido" : "artículos añadidos"} a Novedades (del ${formatearFecha(
        fechaInicio
      )} al ${formatearFecha(fechaFin)}).`
    );
    setSeleccion([]);
    setBusqueda("");
    cargar();
  }

  async function actualizar(novedad, cambios) {
    setMensaje("");
    setError("");
    const siguiente = { ...novedad, ...cambios };
    if (!siguiente.fecha_inicio || !siguiente.fecha_fin) {
      setError("Las dos fechas son obligatorias.");
      return;
    }
    if (siguiente.fecha_fin < siguiente.fecha_inicio) {
      setError("La fecha de fin no puede ser anterior a la de inicio.");
      return;
    }
    setNovedades((prev) => prev.map((n) => (n.id === novedad.id ? siguiente : n)));
    const { error: err } = await supabase.from("novedades_pedido").update(cambios).eq("id", novedad.id);
    if (err) {
      setError(err.message || "No se pudo guardar el cambio.");
      cargar();
    }
  }

  async function borrar(novedad) {
    const nombre = articuloPorId[String(novedad.articulo_id)]?.nombre || "este artículo";
    if (!window.confirm(`¿Quitar "${nombre}" de Novedades?`)) return;
    setMensaje("");
    setError("");
    const { error: err } = await supabase.from("novedades_pedido").delete().eq("id", novedad.id);
    if (err) {
      setError(err.message || "No se pudo borrar.");
      return;
    }
    setNovedades((prev) => prev.filter((n) => n.id !== novedad.id));
  }

  async function borrarCaducadas() {
    const caducadas = novedades.filter((n) => estadoNovedad(n, hoy) === "caducada");
    if (!caducadas.length) return;
    if (!window.confirm(`¿Borrar las ${caducadas.length} novedades caducadas?`)) return;
    const { error: err } = await supabase
      .from("novedades_pedido")
      .delete()
      .in(
        "id",
        caducadas.map((n) => n.id)
      );
    if (err) {
      setError(err.message || "No se pudieron borrar.");
      return;
    }
    setMensaje(`${caducadas.length} novedades caducadas borradas.`);
    cargar();
  }

  return (
    <div>
      <h2 style={{ margin: "0 0 6px", fontSize: 22, color: "#111827" }}>🆕 Novedades</h2>
      <p style={{ ...texto, marginBottom: 16 }}>
        Artículos que nos interesa vender. Mientras estén vigentes, si un cliente va a enviar su pedido sin
        llevarlos, le saldrá un recuadro recordándoselos para que pueda añadir cajas o unidades, o seguir pidiendo.
      </p>

      {faltaTabla && (
        <div style={{ ...avisoAtencion, marginBottom: 16 }}>
          Falta crear la tabla en Supabase: ejecuta <strong>migracion_novedades.sql</strong> en el SQL Editor y
          vuelve a entrar aquí.
        </div>
      )}
      {error && <div style={{ ...avisoError, marginBottom: 12 }}>{error}</div>}
      {mensaje && <div style={{ ...avisoOk, marginBottom: 12 }}>{mensaje}</div>}

      {/* ---------- Añadir ---------- */}
      <div style={contenedor}>
        <h3 style={tituloSeccion}>Añadir artículos</h3>

        <div style={fila}>
          <label style={campo}>
            Desde
            <input type="date" value={fechaInicio} onChange={(e) => setFechaInicio(e.target.value)} style={input} />
          </label>
          <label style={campo}>
            Hasta (incluido)
            <input type="date" value={fechaFin} onChange={(e) => setFechaFin(e.target.value)} style={input} />
          </label>
        </div>

        <label style={campo}>
          Buscar artículo (nombre o código)
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Escribe al menos 2 letras…"
            style={input}
          />
        </label>

        {resultadosBusqueda.length > 0 && (
          <div style={listaResultados}>
            {resultadosBusqueda.map((a) => {
              const id = String(a.id);
              const elegido = seleccion.includes(id);
              const yaPuesto = idsYaPuestos.has(id);
              return (
                <button
                  type="button"
                  key={id}
                  onClick={() => alternarSeleccion(id)}
                  style={{ ...filaResultado, ...(elegido ? filaResultadoElegida : null) }}
                >
                  <Foto foto={a.foto} />
                  <span style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                    <span style={{ fontWeight: 700, color: "#111827" }}>{a.nombre}</span>
                    <span style={{ display: "block", fontSize: 12, color: "#6b7280" }}>
                      {a.codigo_lojo ? `Cód. Lojo ${a.codigo_lojo}` : "Sin código Lojo"}
                      {a.oculto || a.activo === false ? " · ⚠️ oculto o inactivo (el cliente no lo ve)" : ""}
                      {yaPuesto ? " · ya está en Novedades" : ""}
                    </span>
                  </span>
                  <span style={{ fontSize: 20 }}>{elegido ? "✅" : "➕"}</span>
                </button>
              );
            })}
          </div>
        )}

        {seleccion.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {seleccion.map((id) => (
              <span key={id} style={chip}>
                {articuloPorId[id]?.nombre || id}
                <button type="button" onClick={() => alternarSeleccion(id)} style={chipQuitar} aria-label="Quitar">
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={anadir}
          disabled={guardando || faltaTabla}
          style={{ ...boton, ...(guardando || faltaTabla ? { opacity: 0.6, cursor: "default" } : null) }}
        >
          {guardando
            ? "Guardando…"
            : seleccion.length > 1
              ? `Añadir ${seleccion.length} artículos`
              : "Añadir a Novedades"}
        </button>
      </div>

      {/* ---------- Lista ---------- */}
      <div style={contenedor}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
          <h3 style={tituloSeccion}>Artículos en Novedades</h3>
          {conteo.caducada > 0 && (
            <button type="button" onClick={borrarCaducadas} style={botonPeligro}>
              🗑️ Borrar caducadas ({conteo.caducada})
            </button>
          )}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {FILTROS.map((f) => (
            <button
              type="button"
              key={f.id}
              onClick={() => setFiltro(f.id)}
              style={{
                ...botonSecundario,
                ...(filtro === f.id ? { background: "#111a8f", color: "#fff", borderColor: "#111a8f" } : null),
              }}
            >
              {f.texto} ({conteo[f.id] || 0})
            </button>
          ))}
        </div>

        {cargando ? (
          <p style={texto}>Cargando…</p>
        ) : listaFiltrada.length === 0 ? (
          <p style={ayuda}>No hay artículos en este apartado.</p>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {listaFiltrada.map((n) => {
              const articulo = articuloPorId[String(n.articulo_id)];
              const estado = ESTADOS[estadoNovedad(n, hoy)];
              return (
                <div key={n.id} style={filaNovedad}>
                  <Foto foto={articulo?.foto} />
                  <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                    <div style={{ fontWeight: 800, color: "#111827" }}>
                      {articulo?.nombre || `Artículo borrado (id ${n.articulo_id})`}
                    </div>
                    <div style={{ fontSize: 12, color: "#6b7280", marginTop: 2 }}>
                      {articulo?.codigo_lojo ? `Cód. Lojo ${articulo.codigo_lojo}` : "Sin código Lojo"}
                      {articulo && (articulo.oculto || articulo.activo === false)
                        ? " · ⚠️ oculto o inactivo: no se le recuerda al cliente"
                        : ""}
                    </div>
                    <span style={{ ...etiquetaEstado, background: estado.fondo, color: estado.color }}>
                      {estado.texto}
                    </span>
                  </div>
                  <label style={campoFecha}>
                    Desde
                    <input
                      type="date"
                      value={n.fecha_inicio || ""}
                      onChange={(e) => actualizar(n, { fecha_inicio: e.target.value })}
                      style={input}
                    />
                  </label>
                  <label style={campoFecha}>
                    Hasta
                    <input
                      type="date"
                      value={n.fecha_fin || ""}
                      onChange={(e) => actualizar(n, { fecha_fin: e.target.value })}
                      style={input}
                    />
                  </label>
                  <div style={{ display: "flex", gap: 6, alignItems: "flex-end" }}>
                    <button
                      type="button"
                      onClick={() => actualizar(n, { activo: !n.activo })}
                      style={botonSecundario}
                      title={n.activo ? "Pausar" : "Reactivar"}
                    >
                      {n.activo ? "⏸️ Pausar" : "▶️ Activar"}
                    </button>
                    <button type="button" onClick={() => borrar(n)} style={botonPeligro} title="Quitar">
                      🗑️
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function Foto({ foto }) {
  const url = urlFotoArticulo(foto);
  return (
    <div style={cajaFoto}>
      {url ? <img src={url} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} loading="lazy" /> : "📦"}
    </div>
  );
}

const cajaFoto = {
  width: 52,
  height: 52,
  flexShrink: 0,
  borderRadius: 8,
  background: "#f8fafc",
  border: "1px solid #e5e7eb",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  overflow: "hidden",
  fontSize: 22,
};
const listaResultados = {
  display: "grid",
  gap: 4,
  maxHeight: 320,
  overflowY: "auto",
  border: "1px solid #e5e7eb",
  borderRadius: 10,
  padding: 6,
};
const filaResultado = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  padding: 6,
  borderRadius: 8,
  border: "1px solid transparent",
  background: "#fff",
  cursor: "pointer",
  width: "100%",
  fontSize: 14,
};
const filaResultadoElegida = { background: "#f0fdf4", borderColor: "#86efac" };
const chip = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  padding: "4px 6px 4px 10px",
  borderRadius: 999,
  background: "#eef2ff",
  color: "#3730a3",
  fontSize: 13,
  fontWeight: 700,
};
const chipQuitar = {
  border: 0,
  background: "transparent",
  color: "#3730a3",
  fontSize: 16,
  lineHeight: 1,
  cursor: "pointer",
  padding: "0 4px",
};
const filaNovedad = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 10,
  padding: 10,
  border: "1px solid #e5e7eb",
  borderRadius: 12,
  background: "#fff",
};
const campoFecha = { display: "grid", gap: 4, fontSize: 12, fontWeight: 700, color: "#374151", width: 150 };
const etiquetaEstado = {
  display: "inline-block",
  marginTop: 6,
  padding: "2px 8px",
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 800,
};
