import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabaseClient";
import {
  contenedor,
  tituloSeccion,
  texto,
  campo,
  input,
  fila,
  boton,
  botonPeligro,
  avisoError,
  avisoOk,
  ayuda,
} from "./lojopolyEstilos";

// 🚫 LISTA NEGRA del Grand National (es aparte de la de La Loca Carrera).
// Los clientes de esta lista siguen jugando normal (reciben tiradas, tiran en
// el TPV y su caballo corre en la TV), pero el servidor (hipodromo_tirar_qr):
//  · nunca los deja caer en una casilla de regalo,
//  · nunca los deja llegar a la meta (no pueden ganar la carrera).
// El premio de la mitad sí lo cobran (una vez, como todos).
// Vale para todas las ediciones y manda sobre favoritos y sprint final.

const normalizar = (t) =>
  String(t || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

export default function HipodromoListaNegra() {
  const [lista, setLista] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [busqueda, setBusqueda] = useState("");
  const [motivo, setMotivo] = useState("");
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");

  const cargar = useCallback(async () => {
    setCargando(true);
    setError("");
    const [ln, cl] = await Promise.all([
      supabase.rpc("admin_hipodromo_lista_negra"),
      supabase.from("clientes").select("id,nombre,codigo_lojo,estado").order("nombre", { ascending: true }),
    ]);
    if (ln.error) {
      setError(
        /function|does not exist|schema cache/i.test(ln.error.message)
          ? "Falta aplicar en Supabase la migración migracion_hipodromo.sql."
          : `No se ha podido cargar la lista negra: ${ln.error.message}`
      );
    } else {
      setLista(ln.data || []);
    }
    if (!cl.error) setClientes(cl.data || []);
    setCargando(false);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const enLista = useMemo(() => new Set(lista.map((x) => String(x.cliente_id))), [lista]);

  const resultados = useMemo(() => {
    const q = normalizar(busqueda.trim());
    if (q.length < 2) return [];
    return clientes
      .filter((c) => !enLista.has(String(c.id)))
      .filter((c) => normalizar(c.nombre).includes(q) || normalizar(c.codigo_lojo).includes(q))
      .slice(0, 12);
  }, [busqueda, clientes, enLista]);

  async function poner(cliente) {
    setError("");
    setMensaje("");
    setOcupado(true);
    const { error: err } = await supabase.rpc("admin_hipodromo_lista_negra_poner", {
      p_cliente_id: String(cliente.id),
      p_motivo: motivo,
    });
    setOcupado(false);
    if (err) {
      setError(`No se ha podido añadir: ${err.message}`);
      return;
    }
    setMensaje(`${cliente.nombre} está en la lista negra.`);
    setBusqueda("");
    setMotivo("");
    cargar();
  }

  async function quitar(item) {
    if (!window.confirm(`¿Quitar a ${item.cliente_nombre} de la lista negra? Volverá a poder ganar premios y la carrera.`)) return;
    setError("");
    setMensaje("");
    setOcupado(true);
    const { error: err } = await supabase.rpc("admin_hipodromo_lista_negra_quitar", { p_cliente_id: String(item.cliente_id) });
    setOcupado(false);
    if (err) {
      setError(`No se ha podido quitar: ${err.message}`);
      return;
    }
    setMensaje(`${item.cliente_nombre} ya no está en la lista negra.`);
    cargar();
  }

  return (
    <div style={contenedor}>
      <h3 style={tituloSeccion}>🚫 Lista negra</h3>
      <p style={ayuda}>
        Los clientes de esta lista <strong>siguen jugando normal</strong> (reciben tiradas, tiran en el TPV y su caballo
        corre en la TV), pero <strong>nunca caen en una casilla de regalo</strong>, <strong>nunca llegan a la meta</strong>{" "}
        (no pueden ganar la carrera). El premio de la mitad sí lo cobran, una vez, como todos. Vale para todas las carreras y
        manda sobre los favoritos y el sprint final. Es una lista aparte de la de La Loca Carrera.
      </p>

      {error && <div style={avisoError}>{error}</div>}
      {mensaje && <div style={avisoOk}>{mensaje}</div>}

      <div style={{ display: "grid", gap: 10, padding: 12, borderRadius: 12, background: "#fef2f2", border: "1px solid #fecaca" }}>
        <strong style={{ fontSize: 15 }}>Añadir cliente</strong>
        <div style={fila}>
          <label style={{ ...campo, flex: "2 1 260px" }}>
            Buscar por nombre o código Lojo
            <input
              id="hip-lista-negra-buscar"
              style={input}
              value={busqueda}
              placeholder="Escribe al menos 2 letras"
              onChange={(e) => setBusqueda(e.target.value)}
            />
          </label>
          <label style={{ ...campo, flex: "1 1 200px" }}>
            Motivo (opcional, solo lo ves tú)
            <input id="hip-lista-negra-motivo" style={input} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </label>
        </div>
        {busqueda.trim().length >= 2 && !resultados.length && <p style={texto}>No hay clientes con ese nombre (o ya están en la lista).</p>}
        {resultados.map((c) => (
          <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "space-between", padding: "6px 0", borderTop: "1px solid #fee2e2" }}>
            <span>
              <strong>{c.nombre}</strong>
              {c.codigo_lojo ? <span style={{ color: "#6b7280" }}> · {c.codigo_lojo}</span> : null}
            </span>
            <button type="button" style={{ ...boton, background: "#b91c1c" }} onClick={() => poner(c)} disabled={ocupado}>
              🚫 Añadir a la lista negra
            </button>
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gap: 6 }}>
        <strong style={{ fontSize: 15 }}>
          En la lista negra ({lista.length})
        </strong>
        {cargando && <p style={texto}>Cargando...</p>}
        {!cargando && !lista.length && <p style={texto}>No hay ningún cliente en la lista negra.</p>}
        {lista.map((item) => (
          <div
            key={item.cliente_id}
            style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "space-between", padding: "8px 10px", borderRadius: 10, background: "#fff", border: "1px solid #e5e7eb" }}
          >
            <span style={{ display: "grid", gap: 2 }}>
              <span>
                <strong>{item.cliente_nombre || "Cliente"}</strong>
                {item.codigo_lojo ? <span style={{ color: "#6b7280" }}> · {item.codigo_lojo}</span> : null}
              </span>
              <span style={{ fontSize: 12, color: "#6b7280" }}>
                Desde el {new Date(item.created_at).toLocaleDateString("es-ES")}
                {item.motivo ? ` · ${item.motivo}` : ""}
              </span>
            </span>
            <button type="button" style={botonPeligro} onClick={() => quitar(item)} disabled={ocupado}>
              Quitar
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
