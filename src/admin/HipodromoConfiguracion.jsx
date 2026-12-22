import { useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import {
  contenedor,
  tituloSeccion,
  campo,
  campoCheckbox,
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

// Configuración general y tiradas del Grand National (hipódromo). Las tiradas se dan
// igual que los números del Sorteo: por cada X cajas de artículos distintos
// del pedido, con máximo por pedido y por cliente y día, contando todos los
// artículos o solo los de ciertos departamentos.

const VACIA = {
  nombre: "Grand National Lojo",
  solo_pruebas: true,
  fecha_inicio: "",
  modo: "todos",
  variedad_minima: 10,
  max_tiradas_pedido: 3,
  max_tiradas_dia: 5,
  mensaje_cliente: "",
};

export default function HipodromoConfiguracion({ edicion, onGuardado }) {
  const [form, setForm] = useState(VACIA);
  const [departamentos, setDepartamentos] = useState([]);
  const [seleccionados, setSeleccionados] = useState(new Set());
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [error, setError] = useState("");

  const bloqueada = edicion?.estado === "terminada";

  useEffect(() => {
    supabase
      .from("departamentos")
      .select("id,nombre")
      .order("nombre", { ascending: true })
      .then(({ data }) => setDepartamentos(data || []));
  }, []);

  useEffect(() => {
    if (!edicion) {
      setForm(VACIA);
      setSeleccionados(new Set());
      return;
    }
    setForm({
      nombre: edicion.nombre || VACIA.nombre,
      solo_pruebas: edicion.solo_pruebas ?? true,
      fecha_inicio: edicion.fecha_inicio || "",
      modo: edicion.modo || "todos",
      variedad_minima: edicion.variedad_minima ?? 10,
      max_tiradas_pedido: edicion.max_tiradas_pedido ?? 3,
      max_tiradas_dia: edicion.max_tiradas_dia ?? 5,
      mensaje_cliente: edicion.mensaje_cliente || "",
    });
    setSeleccionados(new Set((edicion.departamentos || []).map(String)));
  }, [edicion]);

  const cambiar = (clave, valor) => setForm((actual) => ({ ...actual, [clave]: valor }));

  function alternarDepartamento(id) {
    setSeleccionados((actual) => {
      const siguiente = new Set(actual);
      const clave = String(id);
      if (siguiente.has(clave)) siguiente.delete(clave);
      else siguiente.add(clave);
      return siguiente;
    });
  }

  async function guardar(extra = {}) {
    setMensaje("");
    setError("");

    if (form.modo === "departamentos" && seleccionados.size === 0) {
      setError("Marca al menos un departamento o elige «Cualquier artículo del pedido».");
      return false;
    }

    setGuardando(true);
    const payload = {
      nombre: form.nombre.trim() || VACIA.nombre,
      solo_pruebas: form.solo_pruebas,
      fecha_inicio: form.fecha_inicio || null,
      modo: form.modo,
      departamentos: [...seleccionados],
      variedad_minima: Math.max(1, Number(form.variedad_minima) || 1),
      max_tiradas_pedido: Math.max(1, Number(form.max_tiradas_pedido) || 1),
      max_tiradas_dia: Math.max(1, Number(form.max_tiradas_dia) || 1),
      mensaje_cliente: form.mensaje_cliente || "",
      updated_at: new Date().toISOString(),
      ...extra,
    };
    try {
      const edicionId = edicion?.id;
      if (edicionId) {
        const { error: err } = await supabase.from("hipodromo_ediciones").update(payload).eq("id", edicionId);
        if (err) throw err;
      } else {
        const { error: err } = await supabase.from("hipodromo_ediciones").insert(payload);
        if (err) throw err;
      }

      setMensaje(edicion ? "Configuración guardada." : "Carrera creada. Ahora configura villanos, casillas de regalo y el premio final.");
      onGuardado?.();
      return true;
    } catch (err) {
      setError(
        /hipodromo_ediciones|schema cache/i.test(String(err.message || ""))
          ? "Falta aplicar la migración migracion_hipodromo.sql en Supabase (SQL Editor)."
          : `No se ha podido guardar: ${err.message}`
      );
      return false;
    } finally {
      setGuardando(false);
    }
  }

  async function empezar() {
    if (!edicion.premio_final_texto && !edicion.premio_final_articulo_id) {
      setError("Antes de empezar, define el premio final en la pestaña «Premio final».");
      return;
    }
    const ok = await guardar({ estado: "en_juego" });
    if (ok) setMensaje("¡La carrera está en juego! Los pedidos ya dan tiradas.");
  }

  async function pausar() {
    const ok = await guardar({ estado: "preparacion" });
    if (ok) setMensaje("Carrera pausada: mientras tanto los pedidos no dan tiradas y en caja no se puede tirar.");
  }

  async function vaciarTablero() {
    const seguro = window.confirm(
      "Se borrarán todos los caballos, tiradas, premios ganados y tiradas pendientes de esta edición. " +
        "Úsalo para empezar de cero después de las pruebas. ¿Seguro?"
    );
    if (!seguro) return;
    setError("");
    const { error: err } = await supabase.rpc("admin_hipodromo_vaciar", { p_edicion: edicion.id });
    if (err) setError(`No se ha podido vaciar la pista: ${err.message}`);
    else setMensaje("Pista vacía: todos los caballos vuelven a la salida.");
  }

  const ejemplo = Math.max(1, Number(form.variedad_minima) || 1);

  return (
    <div style={contenedor}>
      <h4 style={tituloSeccion}>{edicion ? "Configuración general" : "Crear el Grand National"}</h4>

      {error && <div style={avisoError}>{error}</div>}
      {mensaje && <div style={avisoOk}>{mensaje}</div>}

      <label style={campo}>
        <span>Nombre</span>
        <input id="hip-nombre" style={input} value={form.nombre} disabled={bloqueada} onChange={(e) => cambiar("nombre", e.target.value)} />
      </label>

      <label style={campoCheckbox}>
        <input id="hip-pruebas" type="checkbox" checked={form.solo_pruebas} disabled={bloqueada} onChange={(e) => cambiar("solo_pruebas", e.target.checked)} />
        <span>Solo clientes de pruebas</span>
      </label>
      <p style={ayuda}>
        Con esta casilla marcada solo juegan los clientes de pruebas y el resto no ve nada. Al desmarcarla juegan todos
        los clientes <strong>menos</strong> los de pruebas, para que no ocupen sitio en la pista. Antes de pasar a
        real, pulsa «Vaciar la pista» para borrar los caballos de las pruebas.
      </p>

      <label style={{ ...campo, maxWidth: 260 }}>
        <span>Fecha a partir de la cual se dan tiradas (opcional)</span>
        <input id="hip-inicio" style={input} type="date" value={form.fecha_inicio} disabled={bloqueada} onChange={(e) => cambiar("fecha_inicio", e.target.value)} />
      </label>

      <h4 style={{ ...tituloSeccion, marginTop: 6 }}>🎲 Tiradas que gana el cliente</h4>

      <div style={fila}>
        <label style={campo}>
          <span>Cada cuántas cajas de artículos distintos se da 1 tirada</span>
          <input id="hip-variedad" style={input} type="number" min={1} value={form.variedad_minima} disabled={bloqueada} onChange={(e) => cambiar("variedad_minima", e.target.value)} />
        </label>
        <label style={campo}>
          <span>Máximo de tiradas por pedido</span>
          <input id="hip-max-pedido" style={input} type="number" min={1} value={form.max_tiradas_pedido} disabled={bloqueada} onChange={(e) => cambiar("max_tiradas_pedido", e.target.value)} />
        </label>
        <label style={campo}>
          <span>Máximo de tiradas por cliente y día</span>
          <input id="hip-max-dia" style={input} type="number" min={1} value={form.max_tiradas_dia} disabled={bloqueada} onChange={(e) => cambiar("max_tiradas_dia", e.target.value)} />
        </label>
      </div>

      <p style={ayuda}>
        Igual que el Sorteo: solo cuentan las cajas, nunca las unidades sueltas. Ejemplo: con {ejemplo} cajas de artículos
        distintos el cliente gana 1 tirada; con {ejemplo * 2}, 2 tiradas. Nunca más del máximo por pedido ni del máximo
        diario, aunque haga varios pedidos el mismo día. Además, igual que en Cliente del mes, solo da tiradas{" "}
        <strong>un pedido por cliente cada 12 horas</strong>: si ya consiguió tiradas con otro pedido hace menos de 12
        horas, el nuevo no da. Las tiradas de comodín y las que se ganan en una casilla de regalo son
        aparte. Un cliente necesita unas <strong>50-60 tiradas</strong> para ganar: con 2 tiradas por pedido y comprando de lunes
        a viernes, la carrera dura algo más de un mes; con 3, algo menos.
      </p>

      <div style={campo}>
        <span>Artículos que cuentan</span>
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
          <label style={radio}>
            <input type="radio" name="hip-modo" checked={form.modo === "todos"} disabled={bloqueada} onChange={() => cambiar("modo", "todos")} />
            Cualquier artículo del pedido
          </label>
          <label style={radio}>
            <input type="radio" name="hip-modo" checked={form.modo === "departamentos"} disabled={bloqueada} onChange={() => cambiar("modo", "departamentos")} />
            Solo artículos de ciertos departamentos
          </label>
        </div>
      </div>

      {form.modo === "departamentos" && (
        <div style={cajaDepartamentos}>
          {departamentos.length === 0 && <span style={{ color: "#6b7280", fontSize: 14 }}>No hay departamentos creados.</span>}
          {departamentos.map((dep) => (
            <label key={dep.id} style={radio}>
              <input type="checkbox" checked={seleccionados.has(String(dep.id))} disabled={bloqueada} onChange={() => alternarDepartamento(dep.id)} />
              {dep.nombre}
            </label>
          ))}
        </div>
      )}

      <label style={campo}>
        <span>Mensaje extra en el WhatsApp cuando el pedido da tiradas (opcional)</span>
        <textarea id="hip-mensaje" style={{ ...input, minHeight: 60 }} value={form.mensaje_cliente} disabled={bloqueada} onChange={(e) => cambiar("mensaje_cliente", e.target.value)} />
      </label>

      {!bloqueada && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <button type="button" style={boton} onClick={() => guardar()} disabled={guardando}>
            {guardando ? "Guardando..." : edicion ? "Guardar configuración" : "Crear la carrera"}
          </button>
          {edicion?.estado === "preparacion" && (
            <button type="button" style={{ ...boton, background: "#1d4ed8" }} onClick={empezar} disabled={guardando}>
              🏇 Empezar la carrera
            </button>
          )}
          {edicion?.estado === "en_juego" && (
            <button type="button" style={botonSecundario} onClick={pausar} disabled={guardando}>
              ⏸ Pausar la carrera
            </button>
          )}
          {edicion && (
            <button type="button" style={botonPeligro} onClick={vaciarTablero} disabled={guardando}>
              Vaciar la pista
            </button>
          )}
        </div>
      )}

      {edicion?.estado === "en_juego" && (
        <div style={avisoAtencion}>
          La carrera está en juego. Los cambios en tiradas se aplican a los pedidos nuevos; las tiradas ya ganadas se
          mantienen.
        </div>
      )}
    </div>
  );
}

const radio = { display: "flex", alignItems: "center", gap: 6, fontSize: 14, fontWeight: 500, color: "#374151" };
const cajaDepartamentos = { display: "flex", flexWrap: "wrap", gap: "8px 18px", padding: 12, background: "#f9fafb", borderRadius: 10, border: "1px solid #e5e7eb" };
