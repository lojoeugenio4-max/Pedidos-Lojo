import { useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import { contenedor, tituloSeccion, campo, campoCheckbox, input, boton, avisoAtencion, avisoError, avisoOk, ayuda } from "./lojopolyEstilos";
import { ESCENAS, MAX_CASILLAS_POR_VILLANO, META, ORDEN_VILLANOS, VILLANOS, casillaLibre, nombreCasilla, problemaCasilla, tieneHeroe } from "../utils/hipodromoReglas";

// Villanos del hipódromo: en qué casillas están (con su % de caída), cuánto
// hacen retroceder (3 castigos con su %) y, por villano, la probabilidad de
// que un héroe salve al cliente. Lo decide todo el servidor en cada tirada.

const NOMBRES_CASTIGO = ["Leve", "Medio", "Fuerte"];
const num = (v) => Number(String(v).replace(",", ".")) || 0;
const pct = (v) => Math.min(100, Math.max(0, num(v)));
const redondeo = (v) => (Math.round(v * 10) / 10).toLocaleString("es-ES");

export default function HipodromoVillanos({ edicion, onGuardado }) {
  const [form, setForm] = useState(null);
  const [regalos, setRegalos] = useState([]);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [error, setError] = useState("");
  const bloqueada = edicion.estado === "terminada";

  useEffect(() => {
    setForm({ casillas: edicion.villanos_casillas || [], villanos: edicion.villanos || {}, apagadas: edicion.escenas_apagadas || [] });
    supabase
      .from("hipodromo_casillas_regalo")
      .select("casilla")
      .eq("edicion_id", edicion.id)
      .then(({ data }) => setRegalos((data || []).map((c) => Number(c.casilla))));
  }, [edicion]);

  if (!form) return null;

  const cambiarCasilla = (i, clave, valor) => setForm((f) => ({ ...f, casillas: f.casillas.map((c, j) => (j === i ? { ...c, [clave]: valor } : c)) }));
  const cambiarVillano = (v, cambios) => setForm((f) => ({ ...f, villanos: { ...f.villanos, [v]: { ...f.villanos[v], ...cambios } } }));
  const cambiarCastigo = (v, i, clave, valor) =>
    cambiarVillano(v, { castigos: form.villanos[v].castigos.map((c, j) => (j === i ? { ...c, [clave]: valor } : c)) });
  const anadir = (villano) =>
    setForm((f) => {
      const libre = casillaLibre([...regalos, ...f.casillas.map((c) => num(c.casilla))]);
      return { ...f, casillas: [...f.casillas, { villano, casilla: libre ?? "", prob: f.casillas.find((c) => c.villano === villano)?.prob ?? 60 }] };
    });
  const quitar = (i) => setForm((f) => ({ ...f, casillas: f.casillas.filter((_, j) => j !== i) }));
  const alternarEscena = (id) =>
    setForm((f) => ({ ...f, apagadas: f.apagadas.includes(id) ? f.apagadas.filter((x) => x !== id) : [...f.apagadas, id] }));

  function problema(i) {
    const n = Math.round(num(form.casillas[i].casilla));
    const p = problemaCasilla(n);
    if (p) return p;
    if (regalos.includes(n)) return `La ${n} es una casilla de regalo.`;
    const otra = form.casillas.findIndex((c, j) => j !== i && Math.round(num(c.casilla)) === n);
    return otra >= 0 ? `La ${n} ya la tiene ${VILLANOS[form.casillas[otra].villano]?.corto}.` : null;
  }
  const suma = (v) => (form.villanos[v]?.castigos || []).reduce((s, c) => s + num(c.prob), 0);

  async function guardar() {
    setMensaje("");
    setError("");
    const mala = ORDEN_VILLANOS.find((v) => Math.round(suma(v)) !== 100);
    if (mala) return setError(`Los 3 castigos de ${VILLANOS[mala].corto} tienen que sumar 100 %.`);
    const p = form.casillas.map((_, i) => problema(i)).find(Boolean);
    if (p) return setError(`Revisa las casillas de los villanos: ${p}`);
    if (["ria", "grada"].every((e) => form.apagadas.includes(e))) return setError("Al Tacaño le tiene que quedar al menos una trampa encendida (la Ría o los aspersores).");
    const villanos = Object.fromEntries(
      ORDEN_VILLANOS.map((v) => {
        const d = form.villanos[v];
        return [
          v,
          {
            salva: pct(d.salva),
            ...(v === "tacano" ? { falla: pct(d.falla) } : {}),
            castigos: d.castigos.map((c) => ({ casillas: Math.max(1, Math.round(num(c.casillas))), prob: pct(c.prob) })),
          },
        ];
      })
    );
    setGuardando(true);
    const { error: err } = await supabase
      .from("hipodromo_ediciones")
      .update({
        villanos_casillas: form.casillas.map((c) => ({ villano: c.villano, casilla: Math.round(num(c.casilla)), prob: pct(c.prob) })).sort((a, b) => a.casilla - b.casilla),
        villanos,
        escenas_apagadas: form.apagadas,
        updated_at: new Date().toISOString(),
      })
      .eq("id", edicion.id);
    setGuardando(false);
    if (err) return setError(`No se ha podido guardar: ${err.message}`);
    setMensaje("Guardado. Se aplica desde la próxima tirada.");
    onGuardado?.();
  }

  return (
    <div style={contenedor}>
      <h4 style={tituloSeccion}>😈 Villanos</h4>
      <p style={ayuda}>
        Cada villano está en varias casillas rojas del circuito (hasta {MAX_CASILLAS_POR_VILLANO}). El <strong>% de caída</strong> es de cada
        casilla: cuando el dado iba a llevar ahí al cliente, solo cae con ese porcentaje; las demás veces sale otro número. La{" "}
        <strong>probabilidad de salvación</strong> es la de que llegue un héroe y el cliente no pierda nada. Al retroceder nunca se quitan más
        casillas de las que marca el castigo.
      </p>

      {ORDEN_VILLANOS.map((v) => {
        const d = form.villanos[v];
        const V = VILLANOS[v];
        if (!d) return null;
        const suyas = form.casillas.map((c, i) => ({ ...c, i })).filter((c) => c.villano === v);
        const salva = tieneHeroe(v, form.apagadas) ? pct(d.salva) : 0;
        return (
          <div key={v} style={tarjeta}>
            <strong style={{ fontSize: 17, color: "#111827" }}>
              {V.emoji} {V.nombre}
            </strong>

            <div style={destacado}>
              <Pct id={`hip-salva-${v}`} texto="🦸 Probabilidad de salvación (gana el héroe)" valor={d.salva} bloqueada={bloqueada} onCambio={(x) => cambiarVillano(v, { salva: x })} />
              {v === "tacano" && (
                <Pct id="hip-falla-tacano" texto="Aspersores sin salvación: % de que Elías lo intente y pierda" valor={d.falla} bloqueada={bloqueada} onCambio={(x) => cambiarVillano(v, { falla: x })} />
              )}
            </div>
            {!tieneHeroe(v, form.apagadas) && (
              <div style={avisoAtencion}>⚠️ Todos los héroes que pueden con {V.corto} están apagados abajo: ahora mismo nunca hay salvación.</div>
            )}

            {suyas.map((c) => {
              const mal = problema(c.i);
              return (
                <div key={c.i} style={filaCasilla}>
                  <span style={{ ...numero, background: V.color }}>{Math.round(num(c.casilla)) || "?"}</span>
                  <label style={{ ...campo, flex: "0 0 auto" }}>
                    <span>Casilla</span>
                    <input style={{ ...input, width: 90, boxSizing: "border-box" }} type="number" min={1} max={META - 1} value={c.casilla} disabled={bloqueada} onChange={(e) => cambiarCasilla(c.i, "casilla", e.target.value)} />
                  </label>
                  <Pct ancho={90} texto="% de caída" valor={c.prob} bloqueada={bloqueada} onCambio={(x) => cambiarCasilla(c.i, "prob", x)} />
                  <p style={mal ? { ...resumen, background: "#fef2f2", borderColor: "#fecaca", color: "#991b1b" } : resumen}>
                    {mal ? (
                      `⚠️ ${mal}`
                    ) : (
                      <>
                        {nombreCasilla(Math.round(num(c.casilla)))}. De cada 100 veces que el dado apunta aquí: cae <strong>{redondeo(pct(c.prob))}</strong> y pierde casillas{" "}
                        <strong>{redondeo((pct(c.prob) * (100 - salva)) / 100)}</strong>.
                      </>
                    )}
                  </p>
                  {!bloqueada && (
                    <button type="button" style={botonQuitar} onClick={() => quitar(c.i)} aria-label={`Quitar la casilla ${c.casilla}`}>
                      Quitar
                    </button>
                  )}
                </div>
              );
            })}
            {suyas.length === 0 && <span style={{ fontSize: 14, color: "#6b7280" }}>Sin casillas: {V.corto} no sale en esta carrera.</span>}
            {!bloqueada && suyas.length < MAX_CASILLAS_POR_VILLANO && (
              <button type="button" style={botonAnadir} onClick={() => anadir(v)}>
                ＋ Añadir casilla
              </button>
            )}

            <table style={{ width: "100%", maxWidth: 480, borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr style={{ color: "#6b7280", textAlign: "left" }}>
                  <th style={th}>Castigo</th>
                  <th style={th}>Retrocede</th>
                  <th style={th}>Probabilidad</th>
                </tr>
              </thead>
              <tbody>
                {d.castigos.map((c, i) => (
                  <tr key={i}>
                    <td style={td}>{NOMBRES_CASTIGO[i]}</td>
                    <td style={td}>
                      <input style={{ ...input, width: 70 }} type="number" min={1} max={80} value={c.casillas} disabled={bloqueada} onChange={(e) => cambiarCastigo(v, i, "casillas", e.target.value)} aria-label={`Casillas del castigo ${NOMBRES_CASTIGO[i]}`} /> casillas
                    </td>
                    <td style={td}>
                      <input style={{ ...input, width: 70 }} type="number" min={0} max={100} step="any" value={c.prob} disabled={bloqueada} onChange={(e) => cambiarCastigo(v, i, "prob", e.target.value)} aria-label={`Probabilidad del castigo ${NOMBRES_CASTIGO[i]}`} /> %
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <span style={{ fontSize: 13, fontWeight: 700, color: Math.round(suma(v)) === 100 ? "#166534" : "#b91c1c" }}>
              Suma: {redondeo(suma(v))} % {Math.round(suma(v)) === 100 ? "✓" : "(tiene que ser 100 %)"}
            </span>
          </div>
        );
      })}

      <h4 style={{ ...tituloSeccion, marginTop: 6 }}>🎬 Vídeos encendidos</h4>
      <p style={ayuda}>Si estás rehaciendo un vídeo, desmárcalo y no saldrá hasta que lo vuelvas a marcar. Los demás se reparten al azar.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 8 }}>
        {ESCENAS.map((e) => (
          <label key={e.id} style={campoCheckbox}>
            <input type="checkbox" checked={!form.apagadas.includes(e.id)} disabled={bloqueada} onChange={() => alternarEscena(e.id)} />
            <span>
              {e.tipo === "heroe" ? "🦸" : "😈"} {e.texto}
            </span>
          </label>
        ))}
      </div>

      {error && <div style={avisoError}>{error}</div>}
      {mensaje && <div style={avisoOk}>{mensaje}</div>}
      {!bloqueada && (
        <button type="button" style={boton} onClick={guardar} disabled={guardando}>
          {guardando ? "Guardando..." : "Guardar villanos y héroes"}
        </button>
      )}
    </div>
  );
}

function Pct({ id, texto, valor, bloqueada, onCambio, ancho = 110 }) {
  return (
    <label style={{ ...campo, flex: "0 0 auto" }}>
      <span>{texto}</span>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <input id={id} style={{ ...input, width: ancho, boxSizing: "border-box" }} type="number" min={0} max={100} step="any" value={valor ?? ""} disabled={bloqueada} onChange={(e) => onCambio(e.target.value)} />
        <strong>%</strong>
      </div>
    </label>
  );
}

const tarjeta = { display: "grid", gap: 10, padding: 14, borderRadius: 12, border: "1px solid #e5e7eb", background: "#fafafa" };
const destacado = { display: "flex", flexWrap: "wrap", gap: 20, padding: "10px 12px", borderRadius: 10, background: "#ecfdf5", border: "1px solid #a7f3d0" };
const filaCasilla = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, padding: "8px 0", borderTop: "1px dashed #e5e7eb" };
const numero = { width: 38, height: 38, borderRadius: 999, color: "#fff", display: "grid", placeItems: "center", fontWeight: 900 };
const resumen = { flex: 1, minWidth: 220, margin: 0, padding: "10px 12px", borderRadius: 10, background: "#eff6ff", border: "1px solid #bfdbfe", color: "#1e3a8a", fontSize: 13, lineHeight: 1.4 };
const th = { padding: "4px 6px", fontWeight: 700, fontSize: 13 };
const td = { padding: "4px 6px", whiteSpace: "nowrap" };
const botonAnadir = { justifySelf: "start", border: "1px dashed #9ca3af", borderRadius: 9, padding: "7px 12px", background: "#fff", color: "#374151", fontWeight: 700, fontSize: 13, cursor: "pointer" };
const botonQuitar = { border: "1px solid #fecaca", borderRadius: 9, padding: "6px 10px", background: "#fff", color: "#b91c1c", fontWeight: 700, fontSize: 13, cursor: "pointer" };
