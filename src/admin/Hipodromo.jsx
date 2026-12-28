import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import HipodromoConfiguracion from "./HipodromoConfiguracion";
import HipodromoMapa from "./HipodromoMapa";
import HipodromoVillanos from "./HipodromoVillanos";
import HipodromoMedios from "./HipodromoMedios";
import HipodromoSetos from "./HipodromoSetos";
import HipodromoRegalos from "./HipodromoRegalos";
import HipodromoFavoritos from "./HipodromoFavoritos";
import HipodromoListaNegra from "./HipodromoListaNegra";
import HipodromoPremioMitad from "./HipodromoPremioMitad";
import HipodromoComodin from "./HipodromoComodin";
import HipodromoFreno from "./HipodromoFreno";
import HipodromoSprint from "./HipodromoSprint";
import HipodromoPremioFinal from "./HipodromoPremioFinal";
import HipodromoClasificacion from "./HipodromoClasificacion";
import { avisoAtencion, avisoError, avisoOk, boton } from "./lojopolyEstilos";
import { ESTADOS_CARRERA } from "./Carrera";
import { listarMedios } from "../utils/hipodromoMedios";
import { CLAVE_PRUEBA, RUTA_JUEGO } from "../utils/hipodromoReglas";

// Admin del GRAND NATIONAL LOJO (hipódromo). Mismo funcionamiento que La Loca
// Carrera: trabaja siempre con la última edición (en preparación, en juego o,
// si ya terminó, para ver el ganador y abrir la siguiente).

const PESTANAS = [
  { id: "configuracion", titulo: "Configuración y tiradas" },
  { id: "mapa", titulo: "🗺️ Mapa del circuito" },
  { id: "villanos", titulo: "😈 Villanos y héroes" },
  { id: "setos", titulo: "🌿 Setos y locutor" },
  { id: "medios", titulo: "🎬 Vídeos y audios" },
  { id: "regalos", titulo: "🎁 Casillas de regalo" },
  { id: "favoritos", titulo: "⭐ Favoritos y premios" },
  { id: "listanegra", titulo: "🚫 Lista negra" },
  { id: "mitad", titulo: "🚩 Premio de la mitad" },
  { id: "comodin", titulo: "🃏 Comodín" },
  { id: "freno", titulo: "🐢 Freno al líder" },
  { id: "sprint", titulo: "🏁 Sprint final" },
  { id: "final", titulo: "🏆 Premio final" },
  { id: "clasificacion", titulo: "Clasificación y premios" },
];

// Tiradas que quedaron sin jugar en la carrera anterior: se pasan a la nueva
// con el mismo QR. Solo sale si hay algo que pasar.
function TraspasoPendientes({ edicionId }) {
  const [info, setInfo] = useState(null);
  const [pasando, setPasando] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    supabase.rpc("admin_hipodromo_traspasar_pendientes", { p_aplicar: false }).then(({ data, error: err }) => setInfo(err ? null : data));
  }, [edicionId]);

  async function pasar() {
    if (!window.confirm(`¿Pasar ${info.tiradas} tiradas de ${info.clientes} clientes a esta carrera?`)) return;
    setPasando(true);
    const { data, error: err } = await supabase.rpc("admin_hipodromo_traspasar_pendientes", { p_aplicar: true });
    setPasando(false);
    if (err || !data?.ok) setError(`No se han podido pasar: ${err?.message || data?.mensaje || "error desconocido"}`);
    else setMensaje(`Hecho: ${data.tiradas} tiradas de ${data.clientes} clientes pasadas. Usan el mismo QR que ya tenían.`);
  }

  if (mensaje) return <div style={{ ...avisoOk, marginBottom: 16 }}>{mensaje}</div>;
  if (!info?.ok || !Number(info.tiradas)) return null;
  return (
    <div style={{ ...avisoAtencion, display: "grid", gap: 10, marginBottom: 16 }}>
      <span>
        🎟️ De la carrera {info.edicion_anterior} quedaron <strong>{info.tiradas} tiradas sin usar</strong> de <strong>{info.clientes} clientes</strong>.
      </span>
      {error && <div style={avisoError}>{error}</div>}
      <button type="button" style={boton} onClick={pasar} disabled={pasando}>
        {pasando ? "Pasando..." : `Pasarlas a la carrera ${info.edicion_nueva}`}
      </button>
    </div>
  );
}

export default function Hipodromo() {
  const [pestana, setPestana] = useState("configuracion");
  const [edicion, setEdicion] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [abriendo, setAbriendo] = useState(false);

  const cargar = useCallback(async () => {
    setError("");
    const { data, error: err } = await supabase
      .from("hipodromo_ediciones")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (err)
      setError(
        err.message?.includes("hipodromo_ediciones")
          ? "Falta aplicar la migración migracion_hipodromo.sql en Supabase."
          : `No se ha podido cargar el hipódromo: ${err.message}`
      );
    else setEdicion(data || null);
    setCargando(false);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function abrirNuevaEdicion() {
    setAbriendo(true);
    setError("");
    const { error: err } = await supabase.rpc("admin_hipodromo_nueva_edicion");
    setAbriendo(false);
    if (err) {
      setError(`No se ha podido abrir la nueva carrera: ${err.message}`);
      return;
    }
    setPestana("configuracion");
    cargar();
  }

  // La prueba usa lo que hay guardado en el Admin (casillas, porcentajes,
  // castigos, barra y vídeos apagados) con clientes inventados.
  async function probar() {
    const ventana = window.open("", "_blank");
    let config = null;
    if (edicion) {
      const { data } = await supabase.from("hipodromo_casillas_regalo").select("casilla,activa").eq("edicion_id", edicion.id);
      config = {
        villanos_casillas: edicion.villanos_casillas,
        villanos: edicion.villanos,
        regalos: (data || []).filter((c) => c.activa).map((c) => c.casilla),
        barra_niveles: edicion.barra_niveles,
        caida_casillas: edicion.caida_casillas,
        speaker_pausa: edicion.speaker_pausa,
        escenas_apagadas: edicion.escenas_apagadas,
        medios: await listarMedios().catch(() => null),
      };
    }
    try {
      if (config) localStorage.setItem(CLAVE_PRUEBA, JSON.stringify(config));
      else localStorage.removeItem(CLAVE_PRUEBA);
    } catch {
      /* sin localStorage: se prueba con los valores de serie */
    }
    if (ventana) ventana.location.href = RUTA_JUEGO;
  }

  const estado = edicion ? ESTADOS_CARRERA[edicion.estado] : null;
  const terminada = edicion?.estado === "terminada";

  return (
    <div>
      <h3 style={titulo}>🏇 Grand National Lojo (Hipódromo)</h3>
      <p style={texto}>
        Todos los clientes corren a la vez: 2 vueltas de 120 casillas y 46 setos. Gana el primero que cruza la meta. El dado sale
        solo en la TV grande y el cliente pulsa el botón rojo (tecla Espacio) solo para saltar los setos.
      </p>

      <div style={cajaPrueba}>
        <span>
          <strong>Hipódromo de prueba</strong> · Clientes inventados y botones para ver cada escena. Usa los porcentajes y casillas que
          tengas guardados aquí. No toca la carrera real.
        </span>
        <button type="button" style={{ ...boton, background: "#0d3324" }} onClick={probar}>
          Probar el hipódromo
        </button>
      </div>

      {error && <div style={{ ...avisoError, marginBottom: 14 }}>{error}</div>}

      {edicion && (
        <div style={cabeceraEdicion}>
          <strong>Carrera {edicion.numero}</strong>
          <span style={{ ...pastilla, color: estado.color, background: estado.fondo }}>{estado.texto}</span>
          {edicion.solo_pruebas && <span style={{ ...pastilla, color: "#1e40af", background: "#dbeafe" }}>Solo clientes de pruebas</span>}
        </div>
      )}

      {terminada && (
        <div style={{ ...avisoAtencion, display: "grid", gap: 10, marginBottom: 16 }}>
          <span>
            🏆 Esta carrera terminó{edicion.terminada_at ? ` el ${new Date(edicion.terminada_at).toLocaleString("es-ES")}` : ""}. Ganador:{" "}
            <strong>{edicion.ganador_nombre || "—"}</strong>. Ya no se dan ni se juegan tiradas.
          </span>
          <button type="button" style={boton} onClick={abrirNuevaEdicion} disabled={abriendo}>
            {abriendo ? "Abriendo..." : `Abrir la carrera ${edicion.numero + 1} (con la misma configuración)`}
          </button>
        </div>
      )}

      {edicion && !terminada && <TraspasoPendientes edicionId={edicion.id} />}

      <div style={barraPestanas} role="tablist">
        {PESTANAS.map((p) => {
          const deshabilitada = !edicion && p.id !== "configuracion" && p.id !== "medios";
          return (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={pestana === p.id}
              disabled={deshabilitada}
              title={deshabilitada ? "Crea primero la carrera" : undefined}
              onClick={() => setPestana(p.id)}
              style={botonPestana(pestana === p.id, deshabilitada)}
            >
              {p.titulo}
            </button>
          );
        })}
      </div>

      {cargando ? (
        <p style={texto}>Cargando el hipódromo...</p>
      ) : (
        <>
          {pestana === "configuracion" && <HipodromoConfiguracion edicion={edicion} onGuardado={cargar} />}
          {pestana === "mapa" && edicion && <HipodromoMapa edicion={edicion} onGuardado={cargar} onIrA={setPestana} />}
          {pestana === "villanos" && edicion && <HipodromoVillanos edicion={edicion} onGuardado={cargar} />}
          {pestana === "setos" && edicion && <HipodromoSetos edicion={edicion} onGuardado={cargar} />}
          {pestana === "medios" && <HipodromoMedios />}
          {pestana === "regalos" && edicion && <HipodromoRegalos edicion={edicion} />}
          {pestana === "favoritos" && edicion && <HipodromoFavoritos edicion={edicion} onGuardado={cargar} />}
          {pestana === "listanegra" && <HipodromoListaNegra />}
          {pestana === "mitad" && edicion && <HipodromoPremioMitad edicion={edicion} onGuardado={cargar} />}
          {pestana === "comodin" && edicion && <HipodromoComodin edicion={edicion} onGuardado={cargar} />}
          {pestana === "freno" && edicion && <HipodromoFreno edicion={edicion} onGuardado={cargar} />}
          {pestana === "sprint" && edicion && <HipodromoSprint edicion={edicion} onGuardado={cargar} />}
          {pestana === "final" && edicion && <HipodromoPremioFinal edicion={edicion} onGuardado={cargar} />}
          {pestana === "clasificacion" && edicion && <HipodromoClasificacion edicion={edicion} />}
        </>
      )}
    </div>
  );
}

const titulo = { margin: "0 0 8px", fontSize: "22px", color: "#111827" };
const texto = { margin: "0 0 12px", color: "#6b7280", fontSize: "15px" };
const cajaPrueba = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, margin: "0 0 14px", padding: "10px 12px", borderRadius: 10, background: "#ecfdf5", border: "1px solid #a7f3d0", color: "#065f46", fontSize: 14 };
const cabeceraEdicion = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, margin: "0 0 14px", fontSize: 15, color: "#111827" };
const pastilla = { padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 800 };
const barraPestanas = { display: "flex", flexWrap: "wrap", gap: 8, margin: "0 0 16px" };
const botonPestana = (activa, deshabilitada) => ({
  border: activa ? "1px solid #0d3324" : "1px solid #d1d5db",
  background: activa ? "#0d3324" : "#fff",
  color: activa ? "#fff" : deshabilitada ? "#9ca3af" : "#374151",
  borderRadius: 999,
  padding: "8px 14px",
  fontSize: 14,
  fontWeight: 700,
  cursor: deshabilitada ? "not-allowed" : "pointer",
});
