import { useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import { contenedor, tituloSeccion, campo, campoCheckbox, input, boton, avisoError, avisoOk, ayuda } from "./lojopolyEstilos";

// 🏁 SPRINT FINAL: para tener ganador cuanto antes. Lo aplica el servidor en
// cada tirada. Mientras está activado, el freno al líder no actúa.

export default function HipodromoSprint({ edicion, onGuardado }) {
  const [form, setForm] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [error, setError] = useState("");
  const bloqueada = edicion.estado === "terminada";

  useEffect(() => {
    setForm({ activo: edicion.sprint_activo, dado: edicion.sprint_dado_minimo, sinVillanos: edicion.sprint_sin_villanos, sinCaidas: edicion.sprint_sin_caidas });
  }, [edicion]);
  if (!form) return null;
  const cambiar = (c) => setForm((f) => ({ ...f, ...c }));

  async function guardar() {
    setMensaje("");
    setError("");
    setGuardando(true);
    const { error: err } = await supabase
      .from("hipodromo_ediciones")
      .update({ sprint_activo: form.activo, sprint_dado_minimo: Number(form.dado), sprint_sin_villanos: form.sinVillanos, sprint_sin_caidas: form.sinCaidas, updated_at: new Date().toISOString() })
      .eq("id", edicion.id);
    setGuardando(false);
    if (err) return setError(`No se ha podido guardar: ${err.message}`);
    setMensaje(form.activo ? "Sprint final activado: se aplica desde la próxima tirada." : "Sprint final apagado.");
    onGuardado?.();
  }

  return (
    <div style={contenedor}>
      <h4 style={tituloSeccion}>🏁 Sprint final</h4>
      <p style={ayuda}>
        Para terminar la carrera cuanto antes y tener ganador. Con todo marcado se gana con unas 35 tiradas en vez de 50-60. Vale para todos los
        clientes. Mientras está activado, el freno al líder no actúa.
      </p>
      <label style={campoCheckbox}>
        <input type="checkbox" checked={Boolean(form.activo)} disabled={bloqueada} onChange={(e) => cambiar({ activo: e.target.checked })} />
        <span>
          <strong>Sprint final activado</strong>
        </span>
      </label>
      <label style={{ ...campo, maxWidth: 260 }}>
        <span>El dado no saca menos de…</span>
        <select id="hip-sprint-dado" style={input} value={form.dado} disabled={bloqueada} onChange={(e) => cambiar({ dado: e.target.value })}>
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label style={campoCheckbox}>
        <input type="checkbox" checked={Boolean(form.sinVillanos)} disabled={bloqueada} onChange={(e) => cambiar({ sinVillanos: e.target.checked })} />
        <span>Sin villanos: el dado nunca lleva a una casilla de villano</span>
      </label>
      <label style={campoCheckbox}>
        <input type="checkbox" checked={Boolean(form.sinCaidas)} disabled={bloqueada} onChange={(e) => cambiar({ sinCaidas: e.target.checked })} />
        <span>Sin caídas: el que falla el salto tropieza, pero pasa el seto</span>
      </label>
      {error && <div style={avisoError}>{error}</div>}
      {mensaje && <div style={avisoOk}>{mensaje}</div>}
      {!bloqueada && (
        <button type="button" style={boton} onClick={guardar} disabled={guardando}>
          {guardando ? "Guardando..." : "Guardar sprint final"}
        </button>
      )}
    </div>
  );
}
