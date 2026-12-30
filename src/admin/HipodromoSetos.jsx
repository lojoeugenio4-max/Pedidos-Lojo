import { useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import { contenedor, tituloSeccion, campo, campoCheckbox, input, fila, boton, avisoError, avisoOk, ayuda } from "./lojopolyEstilos";
import { NIVELES_BARRA } from "../utils/hipodromoReglas";

// Dificultad de la barra de energía según el puesto que lleva el cliente,
// casillas que se pierden al caer y speaker de la TV.

const limite = (v, min, max) => Math.min(max, Math.max(min, Number(String(v).replace(",", ".")) || 0));

// Se guarda en segundos. Menos de 2 minutos son ajustes del speaker antiguo: 10 minutos (igual que en juego.html).
const minutosConexion = (s) => (Number(s) >= 120 ? Math.round(s / 60) : 10);

export default function HipodromoSetos({ edicion, onGuardado }) {
  const [form, setForm] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [error, setError] = useState("");
  const bloqueada = edicion.estado === "terminada";

  useEffect(() => {
    setForm({ niveles: edicion.barra_niveles, caida: edicion.caida_casillas, speaker: edicion.speaker_activo, pausa: minutosConexion(edicion.speaker_pausa) });
  }, [edicion]);
  if (!form) return null;

  const cambiarNivel = (id, clave, valor) => setForm((f) => ({ ...f, niveles: { ...f.niveles, [id]: { ...f.niveles[id], [clave]: valor } } }));

  async function guardar() {
    setMensaje("");
    setError("");
    const niveles = Object.fromEntries(
      NIVELES_BARRA.map(({ id }) => {
        const n = form.niveles[id];
        return [id, { velocidad: limite(n.velocidad, 20, 400), verde: limite(n.verde, 1, 60), amarillo: limite(n.amarillo, 0, 60) }];
      })
    );
    setGuardando(true);
    const { error: err } = await supabase
      .from("hipodromo_ediciones")
      .update({
        barra_niveles: niveles,
        caida_casillas: Math.round(limite(form.caida, 1, 20)),
        speaker_activo: Boolean(form.speaker),
        speaker_pausa: Math.round(limite(form.pausa, 2, 120)) * 60,
        updated_at: new Date().toISOString(),
      })
      .eq("id", edicion.id);
    setGuardando(false);
    if (err) return setError(`No se ha podido guardar: ${err.message}`);
    setMensaje("Guardado. La TV lo coge sola en unos segundos.");
    onGuardado?.();
  }

  return (
    <div style={contenedor}>
      <h4 style={tituloSeccion}>🌿 Barra de energía según el puesto</h4>
      <p style={ayuda}>
        Cuanto más rápida la barra y más estrecha la zona verde, más difícil el salto. <strong>Verde</strong>: salto limpio, avanza lo que
        marca el dado. <strong>Amarillo</strong>: tropieza y se queda justo detrás del seto. <strong>Rojo</strong>: se cae y retrocede. En los
        setos difíciles (6, 8, 15 y 21 de cada vuelta) la zona verde es un 30 % más estrecha.
        <br />
        <strong>Los 4 primeros setos de la carrera son fáciles para todos</strong>, también para el líder: un poco más fáciles que «Los de
        detrás». Desde el seto 5 cuenta el puesto.
      </p>
      <div style={{ display: "grid", gap: 10 }}>
        {NIVELES_BARRA.map(({ id, nombre }) => {
          const n = form.niveles[id] || {};
          const verde = limite(n.verde, 1, 60);
          const amarillo = limite(n.amarillo, 0, 60);
          return (
            <div key={id} style={filaNivel}>
              <strong style={{ flex: "0 0 150px", fontSize: 14 }}>{nombre}</strong>
              {[
                ["velocidad", "Velocidad (100 = normal)"],
                ["verde", "Zona verde %"],
                ["amarillo", "Zona amarilla %"],
              ].map(([clave, texto]) => (
                <label key={clave} style={{ ...campo, flex: "0 0 auto", fontSize: 12 }}>
                  <span>{texto}</span>
                  <input id={`hip-barra-${id}-${clave}`} style={{ ...input, width: 110, boxSizing: "border-box" }} type="number" step="any" value={n[clave] ?? ""} disabled={bloqueada} onChange={(e) => cambiarNivel(id, clave, e.target.value)} />
                </label>
              ))}
              <div style={barra} title="Así de anchas se ven las zonas">
                <div style={{ position: "absolute", top: 0, bottom: 0, left: `${50 - (verde + amarillo) / 2}%`, width: `${verde + amarillo}%`, background: "#e9b52f" }} />
                <div style={{ position: "absolute", top: 0, bottom: 0, left: `${50 - verde / 2}%`, width: `${verde}%`, background: "#3fbf55" }} />
              </div>
            </div>
          );
        })}
      </div>

      <label style={{ ...campo, maxWidth: 320 }}>
        <span>Casillas que retrocede al caerse en un seto</span>
        <input id="hip-caida" style={input} type="number" min={1} max={20} value={form.caida} disabled={bloqueada} onChange={(e) => setForm((f) => ({ ...f, caida: e.target.value }))} />
      </label>

      <h4 style={{ ...tituloSeccion, marginTop: 6 }}>🎙️ Speaker de la TV</h4>
      <label style={campoCheckbox}>
        <input type="checkbox" checked={Boolean(form.speaker)} disabled={bloqueada} onChange={(e) => setForm((f) => ({ ...f, speaker: e.target.checked }))} />
        <span>Speaker encendido: cuando nadie juega, conecta con la carrera cada cierto tiempo</span>
      </label>
      <div style={fila}>
        <label style={{ ...campo, maxWidth: 320 }}>
          <span>Una conexión cada… (minutos)</span>
          <input id="hip-pausa" style={input} type="number" min={2} max={120} value={form.pausa} disabled={bloqueada} onChange={(e) => setForm((f) => ({ ...f, pausa: e.target.value }))} />
        </label>
      </div>
      <p style={ayuda}>
        La conexión: jingle, los 10 primeros, cómo se juega y las casillas de regalo. El resto del tiempo se ve la carrera sin voz. Solo
        suena con la carrera en juego. Los nombres de los clientes se graban en Admin → Clientes («Nombre para el locutor»): si un
        cliente no lo tiene grabado, su puesto sale en pantalla pero no se dice.
      </p>

      {error && <div style={avisoError}>{error}</div>}
      {mensaje && <div style={avisoOk}>{mensaje}</div>}
      {!bloqueada && (
        <button type="button" style={boton} onClick={guardar} disabled={guardando}>
          {guardando ? "Guardando..." : "Guardar setos y locutor"}
        </button>
      )}
    </div>
  );
}

const filaNivel = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 10, background: "#fafafa", border: "1px solid #e5e7eb" };
const barra = { position: "relative", flex: 1, minWidth: 200, height: 26, borderRadius: 8, overflow: "hidden", background: "#b8352b" };
