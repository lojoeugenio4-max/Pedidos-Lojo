import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import LojoPolyArticuloPremio from "./LojoPolyArticuloPremio";
import { META, casillaLibre, nombreCasilla, problemaCasilla } from "../utils/hipodromoReglas";
import { contenedor, tituloSeccion, campo, campoCheckbox, input, fila, boton, botonSecundario, botonPeligro, avisoError, avisoOk, ayuda } from "./lojopolyEstilos";

// Casillas moradas de regalo. Cada una da un premio (texto y/o artículo), una
// tirada extra o avanzar casillas, con máximo de veces y fecha. Sin premio,
// apagada, agotada o antes de su fecha, el dado nunca lleva a ella.

const CLASES = {
  premio: "🎁 Un premio (se entrega en caja)",
  tirada: "🎲 Tiradas extra (al momento)",
  avance: "🏇 Avanzar casillas (al momento)",
};

export default function HipodromoRegalos({ edicion }) {
  const [casillas, setCasillas] = useState([]);
  const [contador, setContador] = useState({});
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const bloqueada = edicion.estado === "terminada";

  const cargar = useCallback(async () => {
    setError("");
    const [{ data, error: err }, { data: cont }] = await Promise.all([
      supabase.from("hipodromo_casillas_regalo").select("*").eq("edicion_id", edicion.id).order("casilla", { ascending: true }),
      supabase.rpc("admin_hipodromo_contador", { p_edicion: edicion.id }),
    ]);
    if (err) setError(`No se han podido cargar las casillas: ${err.message}`);
    setCasillas(data || []);
    setContador(Object.fromEntries((cont || []).map((c) => [c.casilla, Number(c.dados) || 0])));
    setCargando(false);
  }, [edicion.id]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  if (cargando) return <p style={{ color: "#6b7280" }}>Cargando casillas de regalo...</p>;
  return (
    <div style={contenedor}>
      <h4 style={tituloSeccion}>🎁 Casillas de regalo</h4>
      {error && <div style={avisoError}>{error}</div>}
      <p style={ayuda}>
        Una casilla sin premio puesto, apagada, agotada o antes de su fecha no sale en la TV y nadie puede caer en ella: el dado saca otro
        número. Los premios ganados aparecen en 🎁 Regalos y en «Clasificación y premios» para marcarlos como entregados.
      </p>
      <Anadir edicion={edicion} casillas={casillas} bloqueada={bloqueada} onHecho={cargar} />
      {casillas.map((c) => (
        <TarjetaRegalo key={c.id} casilla={c} dados={contador[c.casilla] || 0} bloqueada={bloqueada} onGuardado={cargar} />
      ))}
    </div>
  );
}

function Anadir({ edicion, casillas, bloqueada, onHecho }) {
  const villanos = (edicion.villanos_casillas || []).map((v) => Number(v.casilla));
  const usadas = casillas.map((c) => Number(c.casilla));
  const sugerida = casillaLibre([...usadas, ...villanos]);
  const [numero, setNumero] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setNumero(sugerida ? String(sugerida) : ""), [sugerida]);
  if (bloqueada) return null;

  async function anadir() {
    const n = Number(numero);
    const p =
      problemaCasilla(n) ||
      (usadas.includes(n) ? `La ${n} ya es casilla de regalo.` : null) ||
      (villanos.includes(n) ? `En la ${n} hay un villano. Cámbialo antes en «Villanos y héroes».` : null);
    setError(p || "");
    if (p) return;
    setOcupado(true);
    const { error: err } = await supabase.from("hipodromo_casillas_regalo").insert({ edicion_id: edicion.id, casilla: n });
    setOcupado(false);
    if (err) setError(`No se ha podido añadir: ${err.message}`);
    else onHecho();
  }

  return (
    <div style={{ ...tarjeta, background: "#ecfdf5", borderColor: "#a7f3d0" }}>
      <strong style={{ fontSize: 15 }}>➕ Añadir casilla de regalo</strong>
      <span style={{ fontSize: 13, color: "#065f46" }}>Ahora hay {casillas.length}. Te propongo la casilla libre más repartida; puedes cambiarla.</span>
      {error && <div style={avisoError}>{error}</div>}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <input id="hip-regalo-nueva" style={{ ...input, width: 110 }} type="number" min={1} max={META - 1} value={numero} onChange={(e) => setNumero(e.target.value)} aria-label="Número de casilla" />
        <button type="button" style={boton} onClick={anadir} disabled={ocupado || !numero}>
          {ocupado ? "Añadiendo..." : "Añadir casilla"}
        </button>
      </div>
    </div>
  );
}

// También la usa el mapa del circuito (HipodromoMapa.jsx), que además pasa
// `onEspejo` para dejar igual la misma casilla de la otra vuelta: recibe lo que
// se ha guardado (o null si se ha quitado) y devuelve el error, si lo hay.
export function TarjetaRegalo({ casilla, dados, bloqueada, onGuardado, onEspejo, nota }) {
  const [form, setForm] = useState(casilla);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [error, setError] = useState("");
  useEffect(() => setForm(casilla), [casilla]);

  const cambiar = (c) => setForm((a) => ({ ...a, ...c }));
  const maximo = Math.max(0, Math.round(Number(form.maximo) || 0));
  const sinPremio = form.clase === "premio" && !String(form.texto || "").trim() && !form.articulo_id;
  const hoy = new Date().toLocaleDateString("sv-SE");
  let estado = { texto: "Disponible", color: "#166534", fondo: "#dcfce7" };
  if (sinPremio) estado = { texto: "Sin premio", color: "#6b7280", fondo: "#f3f4f6" };
  else if (!form.activa) estado = { texto: "Apagada", color: "#6b7280", fondo: "#f3f4f6" };
  else if (dados >= maximo) estado = { texto: "Agotada", color: "#b91c1c", fondo: "#fee2e2" };
  else if (form.fecha_desde && form.fecha_desde > hoy)
    estado = { texto: `Desde el ${new Date(`${form.fecha_desde}T00:00:00`).toLocaleDateString("es-ES")}`, color: "#92400e", fondo: "#fef3c7" };

  async function hacer(consulta, ok, cambios) {
    setMensaje("");
    setError("");
    setOcupado(true);
    const { error: err } = await consulta;
    const otra = !err && onEspejo ? await onEspejo(cambios) : null;
    setOcupado(false);
    if (err) return setError(`No se ha podido guardar: ${err.message}`);
    if (otra) setError(`Guardado en una vuelta, pero no en la otra: ${otra}`);
    else setMensaje(ok);
    onGuardado();
  }
  const tabla = () => supabase.from("hipodromo_casillas_regalo");

  function guardar() {
    // Al cambiar de premio, el contador del nuevo empieza de cero.
    const nuevo = form.clase !== casilla.clase || String(form.articulo_id || "") !== String(casilla.articulo_id || "");
    const datos = {
      activa: Boolean(form.activa),
      clase: form.clase,
      valor: Math.min(20, Math.max(1, Math.round(Number(form.valor) || 1))),
      texto: String(form.texto || "").trim() || null,
      articulo_id: form.articulo_id ? String(form.articulo_id) : null,
      cantidad: Number(form.cantidad) > 0 ? Number(form.cantidad) : 1,
      formato: form.formato === "cajas" ? "cajas" : "unidades",
      maximo,
      fecha_desde: form.fecha_desde || null,
    };
    hacer(
      tabla()
        .update({ ...datos, ...(nuevo ? { contador_desde: new Date().toISOString() } : {}) })
        .eq("id", casilla.id),
      nuevo && dados > 0 ? "Guardado. Premio nuevo: su contador empieza de cero." : "Guardado.",
      datos
    );
  }

  return (
    <div style={tarjeta}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={numero}>{casilla.casilla}</span>
        <strong style={{ fontSize: 15 }}>Casilla {nombreCasilla(casilla.casilla)}</strong>
        <span style={{ padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 800, color: estado.color, background: estado.fondo }}>{estado.texto}</span>
        <span style={{ fontSize: 13, color: "#374151", fontWeight: 700 }}>
          {nota || `Dados: ${dados} de ${maximo}`}
        </span>
      </div>
      {error && <div style={avisoError}>{error}</div>}
      {mensaje && <div style={avisoOk}>{mensaje}</div>}

      <label style={campoCheckbox}>
        <input type="checkbox" checked={Boolean(form.activa)} disabled={bloqueada} onChange={(e) => cambiar({ activa: e.target.checked })} />
        <span>Casilla activa</span>
      </label>
      <label style={{ ...campo, maxWidth: 360 }}>
        <span>Qué da esta casilla</span>
        <select id={`hip-regalo-${casilla.casilla}-clase`} style={input} value={form.clase} disabled={bloqueada} onChange={(e) => cambiar({ clase: e.target.value })}>
          {Object.entries(CLASES).map(([k, t]) => (
            <option key={k} value={k}>
              {t}
            </option>
          ))}
        </select>
      </label>

      {form.clase === "premio" ? (
        <>
          <label style={campo}>
            <span>Premio (lo que verá el cliente)</span>
            <input id={`hip-regalo-${casilla.casilla}-texto`} style={input} placeholder="Ej.: 1 caja de Cruzcampo gratis" value={form.texto || ""} disabled={bloqueada} onChange={(e) => cambiar({ texto: e.target.value })} />
          </label>
          <LojoPolyArticuloPremio idBase={`hip-regalo-${casilla.casilla}`} articuloId={form.articulo_id} cantidad={form.cantidad} formato={form.formato} ocupado={bloqueada || ocupado} onCambiar={cambiar} />
        </>
      ) : (
        <label style={{ ...campo, maxWidth: 260 }}>
          <span>{form.clase === "tirada" ? "Tiradas que regala" : "Casillas que avanza"}</span>
          <input id={`hip-regalo-${casilla.casilla}-valor`} style={input} type="number" min={1} max={20} value={form.valor} disabled={bloqueada} onChange={(e) => cambiar({ valor: e.target.value })} />
        </label>
      )}

      <div style={fila}>
        <label style={campo}>
          <span>Número máximo de veces</span>
          <input id={`hip-regalo-${casilla.casilla}-maximo`} style={input} type="number" min={0} value={form.maximo} disabled={bloqueada} onChange={(e) => cambiar({ maximo: e.target.value })} />
        </label>
        <label style={campo}>
          <span>Se puede caer a partir del</span>
          <input id={`hip-regalo-${casilla.casilla}-fecha`} style={input} type="date" value={form.fecha_desde || ""} disabled={bloqueada} onChange={(e) => cambiar({ fecha_desde: e.target.value })} />
        </label>
      </div>

      {!bloqueada && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <button type="button" style={boton} onClick={guardar} disabled={ocupado}>
            {ocupado ? "Guardando..." : `Guardar casilla ${casilla.casilla}`}
          </button>
          {dados > 0 && (
            <button type="button" style={botonSecundario} disabled={ocupado} onClick={() => {
                const cero = { contador_desde: new Date().toISOString() };
                hacer(tabla().update(cero).eq("id", casilla.id), "Contador a cero.", cero);
              }}>
              ♻️ Empezar de cero con este premio
            </button>
          )}
          <button
            type="button"
            style={botonPeligro}
            disabled={ocupado}
            onClick={() => window.confirm(`¿Quitar la casilla de regalo ${casilla.casilla}? Los premios ya ganados no se borran.`) && hacer(tabla().delete().eq("id", casilla.id), "", null)}
          >
            🗑️ Quitar esta casilla
          </button>
        </div>
      )}
    </div>
  );
}

const tarjeta = { display: "grid", gap: 10, padding: 14, borderRadius: 12, border: "1px solid #e5e7eb", background: "#fafafa" };
const numero = { width: 38, height: 38, borderRadius: 999, background: "#6d5fd0", color: "#fff", display: "grid", placeItems: "center", fontWeight: 900 };
