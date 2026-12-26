import { useEffect, useMemo, useState } from "react";
import { supabase } from "../supabaseClient";
import { urlFotoArticulo, input, botonSecundario, botonIcono } from "./lojopolyEstilos";

// Artículo y cantidad que se entregan como regalo (premio de grupo o premio
// de casilla especial). Sirve para la valoración de regalos en el programa
// de gestión (Admin → 🎁 Regalos → Valoración).

//
// Aquí salen TODOS los artículos, también los OCULTOS y los desactivados (con
// su etiqueta): así se puede regalar algo que los clientes no pueden pedir.
// Elegirlo como regalo no lo hace visible en el catálogo.

// Supabase devuelve como mucho 1000 filas por consulta: se lee por páginas.
const TAMANO_PAGINA = 1000;

async function leerTodosLosArticulos() {
  const todos = [];
  for (let desde = 0; ; desde += TAMANO_PAGINA) {
    const { data, error } = await supabase
      .from("articulos")
      .select("id, codigo, codigo_lojo, nombre, foto, activo, oculto")
      .order("nombre", { ascending: true })
      .order("id", { ascending: true })
      .range(desde, desde + TAMANO_PAGINA - 1);
    if (error) throw error;
    todos.push(...(data || []));
    if (!data || data.length < TAMANO_PAGINA) return todos;
  }
}

let articulosPromesa = null;
function cargarArticulos() {
  if (!articulosPromesa) {
    articulosPromesa = leerTodosLosArticulos().catch((error) => {
      articulosPromesa = null;
      throw error;
    });
  }
  return articulosPromesa;
}

const normalizar = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

export default function LojoPolyArticuloPremio({ idBase, articuloId, cantidad, formato = "unidades", ocupado, onCambiar }) {
  const [articulos, setArticulos] = useState([]);
  const [error, setError] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [busqueda, setBusqueda] = useState("");

  useEffect(() => {
    let cancelado = false;
    cargarArticulos()
      .then((lista) => !cancelado && setArticulos(lista))
      .catch((err) => !cancelado && setError(err?.message || "No se han podido cargar los artículos."));
    return () => {
      cancelado = true;
    };
  }, []);

  const actual = useMemo(
    () => (articuloId ? articulos.find((a) => String(a.id) === String(articuloId)) : null),
    [articulos, articuloId]
  );

  const resultados = useMemo(() => {
    const palabras = normalizar(busqueda).split(/\s+/).filter(Boolean);
    if (!palabras.length) return [];
    // Si se escribe un código exacto (el normal o el código Lojo), ese artículo sale el primero.
    const q = palabras.join(" ");
    const esCodigo = (a) => normalizar(a.codigo) === q || normalizar(a.codigo_lojo) === q;
    const encontrados = articulos.filter((a) => {
      const t = normalizar(`${a.nombre} ${a.codigo ?? ""} ${a.codigo_lojo ?? ""}`);
      return palabras.every((p) => t.includes(p));
    });
    return [...encontrados.filter(esCodigo), ...encontrados.filter((a) => !esCodigo(a))].slice(0, 20);
  }, [articulos, busqueda]);

  const cant = Number(cantidad ?? 1);
  const foto = actual ? urlFotoArticulo(actual.foto) : null;

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "#374151" }}>Artículo que se regala:</span>
        {articuloId ? (
          <span style={pastillaArticulo}>
            <span style={miniFoto}>{foto ? <img src={foto} alt="" style={fotoImg} /> : "🎁"}</span>
            <span>
              <strong>{actual?.nombre || "Artículo"}</strong>
              <span style={{ color: "#6b7280" }}> · Cód. {textoCodigo(actual)}</span>
              <Etiquetas articulo={actual} />
            </span>
          </span>
        ) : (
          <span style={{ fontSize: 13, fontWeight: 700, color: "#b45309" }}>⚠️ Sin artículo (no saldrá código en la valoración)</span>
        )}
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600, color: "#374151" }}>
          Cantidad
          <input
            id={`${idBase}-cantidad`}
            key={`c-${cant}`}
            type="number"
            min={0.01}
            step="any"
            style={{ ...input, width: 80 }}
            defaultValue={cant}
            disabled={ocupado}
            onBlur={(e) => {
              const valor = Number(e.target.value);
              if (valor > 0 && valor !== cant) onCambiar({ cantidad: valor });
            }}
          />
        </label>
        <select
          id={`${idBase}-formato`}
          value={formato === "cajas" ? "cajas" : "unidades"}
          disabled={ocupado}
          onChange={(e) => onCambiar({ formato: e.target.value })}
          style={{ ...input, width: "auto" }}
          aria-label="Cajas o unidades"
        >
          <option value="cajas">Cajas</option>
          <option value="unidades">Unidades</option>
        </select>
        <button type="button" style={botonSecundario} disabled={ocupado} onClick={() => setBuscando((b) => !b)}>
          {articuloId ? "Cambiar artículo" : "Elegir artículo"}
        </button>
        {articuloId && (
          <button type="button" style={{ ...botonIcono, color: "#b91c1c" }} disabled={ocupado} onClick={() => onCambiar({ articulo_id: null })} aria-label="Quitar artículo" title="Quitar artículo">
            ✕
          </button>
        )}
      </div>

      {error && <span style={{ fontSize: 12, color: "#991b1b" }}>{error}</span>}

      {buscando && (
        <div style={{ display: "grid", gap: 6, padding: 10, borderRadius: 10, background: "#f9fafb", border: "1px solid #e5e7eb" }}>
          <input
            id={`${idBase}-buscar`}
            style={input}
            autoFocus
            placeholder="Busca el artículo por nombre o código"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
          <div style={{ display: "grid", gap: 4, maxHeight: 260, overflowY: "auto" }}>
            {resultados.map((a) => (
              <button
                key={a.id}
                type="button"
                style={resultado}
                onClick={() => {
                  onCambiar({ articulo_id: a.id });
                  setBuscando(false);
                  setBusqueda("");
                }}
              >
                <strong style={{ color: "#111827" }}>{a.nombre}</strong>
                <span style={{ color: "#6b7280", fontSize: 12 }}> · Cód. {textoCodigo(a)}</span>
                <Etiquetas articulo={a} />
              </button>
            ))}
            {busqueda && resultados.length === 0 && <span style={{ fontSize: 13, color: "#6b7280" }}>No hay artículos que coincidan.</span>}
          </div>
        </div>
      )}
    </div>
  );
}

function textoCodigo(a) {
  const codigo = String(a?.codigo ?? "").trim();
  const lojo = String(a?.codigo_lojo ?? "").trim();
  if (lojo && lojo !== codigo) return `${codigo || "—"} · Lojo ${lojo}`;
  return codigo || "—";
}

function Etiquetas({ articulo }) {
  if (!articulo) return null;
  return (
    <>
      {articulo.oculto && <span style={{ ...etiqueta, color: "#5b21b6", background: "#ede9fe" }}>🙈 Oculto</span>}
      {articulo.activo === false && <span style={{ ...etiqueta, color: "#991b1b", background: "#fee2e2" }}>Desactivado</span>}
    </>
  );
}

const etiqueta = { marginLeft: 6, padding: "1px 7px", borderRadius: 999, fontSize: 11, fontWeight: 800, whiteSpace: "nowrap" };
const pastillaArticulo = { display: "inline-flex", alignItems: "center", gap: 8, padding: "4px 10px 4px 4px", borderRadius: 999, background: "#eef2ff", fontSize: 13 };
const miniFoto = { width: 28, height: 28, borderRadius: 999, background: "#fff", display: "grid", placeItems: "center", overflow: "hidden", fontSize: 14 };
const fotoImg = { width: "100%", height: "100%", objectFit: "contain" };
const resultado = { textAlign: "left", padding: "7px 10px", borderRadius: 8, border: "1px solid #e5e7eb", background: "#fff", cursor: "pointer", fontSize: 14 };
