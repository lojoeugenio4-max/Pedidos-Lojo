import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabaseClient";
import { TarjetaRegalo } from "./HipodromoRegalos";
import { MAX_CASILLAS_POR_VILLANO, ORDEN_VILLANOS, VILLANOS, VUELTA, problemaCasilla } from "../utils/hipodromoReglas";
import { contenedor, tituloSeccion, campo, input, boton, botonSecundario, botonPeligro, avisoAtencion, avisoError, avisoOk, ayuda } from "./lojopolyEstilos";

// MAPA DEL CIRCUITO: las 120 casillas de la vuelta, numeradas y con sus setos.
// Las dos vueltas son iguales: lo que se pone en la 43 se pone también en la
// 163. Por dentro siguen siendo dos casillas (los mismos datos que «Villanos y
// héroes» y «Casillas de regalo»), así que el servidor y el juego no cambian.

const ANCHO = 1690;
const ALTO = 600;
const CX = 845;
const CY = 300;
const RECTA = 560; // media recta
const RADIO = 205; // centro de la pista
const MEDIO = 33; // media casilla de ancho de pista
const LARGO = 4 * RECTA + 2 * Math.PI * RADIO;
const PASO = LARGO / VUELTA;
const SETOS_DIFICILES = [6, 8, 15, 21];
const POR_COLUMNA = 8;
const CAMPOS_REGALO = ["activa", "clase", "valor", "texto", "articulo_id", "cantidad", "formato", "maximo", "fecha_desde"];
const MAX_POR_VUELTA = Math.floor(MAX_CASILLAS_POR_VILLANO / 2);
const gemela = (n) => (n > VUELTA ? n - VUELTA : n + VUELTA);
const datosRegalo = (c) => Object.fromEntries(CAMPOS_REGALO.map((k) => [k, c[k] ?? null]));
const huella = (d) => (d ? (d.regalo ? JSON.stringify(CAMPOS_REGALO.map((k) => String(d.regalo[k] ?? ""))) : `${d.villano.villano}|${Number(d.villano.prob)}`) : "");
const EMOJI_CLASE = { premio: "🎁", tirada: "🎲", avance: "🏇" };

// Igual que en la TV: se sale abajo en el centro, hacia la derecha.
// d = distancia desde la salida; r = distancia al centro de la pista.
function punto(d, r = 0) {
  let x = ((d % LARGO) + LARGO) % LARGO;
  const R = RADIO + r;
  const curva = Math.PI * RADIO;
  if (x < RECTA) return [CX + x, CY + R];
  x -= RECTA;
  if (x < curva) {
    const a = Math.PI / 2 - x / RADIO;
    return [CX + RECTA + R * Math.cos(a), CY + R * Math.sin(a)];
  }
  x -= curva;
  if (x < 2 * RECTA) return [CX + RECTA - x, CY - R];
  x -= 2 * RECTA;
  if (x < curva) {
    const a = -Math.PI / 2 - x / RADIO;
    return [CX - RECTA + R * Math.cos(a), CY + R * Math.sin(a)];
  }
  x -= curva;
  return [CX - RECTA + x, CY + R];
}
const poligono = (d0, d1, r0, r1) =>
  [punto(d0, r0), punto(d1, r0), punto(d1, r1), punto(d0, r1)].map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
function estadio(r) {
  const R = RADIO + r;
  return `M${CX - RECTA} ${CY + R}H${CX + RECTA}A${R} ${R} 0 0 0 ${CX + RECTA} ${CY - R}H${CX - RECTA}A${R} ${R} 0 0 0 ${CX - RECTA} ${CY + R}Z`;
}

const recortar = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

export default function HipodromoMapa({ edicion, onGuardado, onIrA }) {
  const [regalos, setRegalos] = useState([]);
  const [articulos, setArticulos] = useState({});
  const [contador, setContador] = useState({});
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [igualando, setIgualando] = useState(false);
  const [aviso, setAviso] = useState("");
  const [zoom, setZoom] = useState(100);
  const [grande, setGrande] = useState(false);
  const [elegida, setElegida] = useState(null);
  const bloqueada = edicion.estado === "terminada";

  const cargar = useCallback(async () => {
    const [{ data, error: err }, { data: cont }] = await Promise.all([
      supabase.from("hipodromo_casillas_regalo").select("*").eq("edicion_id", edicion.id).order("casilla", { ascending: true }),
      supabase.rpc("admin_hipodromo_contador", { p_edicion: edicion.id }),
    ]);
    setError(err ? `No se han podido cargar las casillas: ${err.message}` : "");
    if (!err) setRegalos(data || []);
    setContador(Object.fromEntries((cont || []).map((c) => [c.casilla, Number(c.dados) || 0])));
    setCargando(false);
    const ids = [...new Set((data || []).filter((c) => c.articulo_id).map((c) => String(c.articulo_id)))];
    if (ids.length) {
      const { data: arts } = await supabase.from("articulos").select("id,nombre").in("id", ids);
      setArticulos(Object.fromEntries((arts || []).map((a) => [String(a.id), a.nombre])));
    }
  }, [edicion.id]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  // Con la tecla Esc se cierra primero la casilla y luego el mapa grande.
  useEffect(() => {
    if (!grande && !elegida) return undefined;
    const alTecla = (e) => {
      if (e.key !== "Escape") return;
      if (elegida) setElegida(null);
      else setGrande(false);
    };
    window.addEventListener("keydown", alTecla);
    return () => window.removeEventListener("keydown", alTecla);
  }, [grande, elegida]);

  // casilla → qué hay en ella
  const contenido = useMemo(() => {
    const hoy = new Date().toLocaleDateString("sv-SE");
    const mapa = {};
    regalos.forEach((c) => {
      const sinPremio = c.clase === "premio" && !String(c.texto || "").trim() && !c.articulo_id;
      const dados = contador[c.casilla] || 0;
      const aviso = sinPremio ? "sin premio puesto" : !c.activa ? "apagada" : dados >= Number(c.maximo) ? "agotada" : c.fecha_desde && c.fecha_desde > hoy ? "aún no ha llegado su fecha" : "";
      const valor = Number(c.valor) || 1;
      const texto =
        c.clase === "tirada" ? `+${valor} ${valor === 1 ? "tirada" : "tiradas"}`
        : c.clase === "avance" ? `Avanza ${valor}`
        : sinPremio ? "Sin premio"
        : String(c.texto || "").trim() || `${Number(c.cantidad) > 1 ? `${Number(c.cantidad)} × ` : ""}${articulos[String(c.articulo_id)] || "Artículo"}`;
      mapa[c.casilla] = { tipo: "regalo", emoji: EMOJI_CLASE[c.clase] || "🎁", color: "#6d5fd0", texto, aviso, regalo: c };
    });
    (edicion.villanos_casillas || []).forEach((v) => {
      const V = VILLANOS[v.villano];
      if (V) mapa[Number(v.casilla)] = { tipo: "villano", emoji: V.emoji, color: "#c8322f", texto: `${V.corto} · cae ${v.prob} %`, aviso: "", villano: v };
    });
    return mapa;
  }, [regalos, contador, articulos, edicion.villanos_casillas]);

  // Casillas de la 1ª vuelta cuya gemela de la 2ª no tiene lo mismo.
  const distintas = useMemo(
    () => Array.from({ length: VUELTA - 1 }, (_, i) => i + 1).filter((n) => huella(contenido[n]) !== huella(contenido[n + VUELTA])),
    [contenido]
  );

  // Copia una vuelta entera en la otra.
  async function igualar(origen) {
    const destino = origen === 1 ? 2 : 1;
    if (!window.confirm(`¿Dejar las dos vueltas como la ${origen}ª? Se quitará lo que haya ahora en la ${destino}ª vuelta. Los premios ya ganados no se borran.`)) return;
    setIgualando(true);
    setError("");
    setAviso("");
    const fallo = await copiarVuelta(origen);
    setIgualando(false);
    if (fallo) setError(`No se han podido igualar del todo: ${fallo}`);
    else setAviso("Hecho: las dos vueltas son iguales.");
    await cargar();
    onGuardado?.();
  }
  async function copiarVuelta(origen) {
    const esOrigen = (n) => n % VUELTA !== 0 && (origen === 1 ? n < VUELTA : n > VUELTA);
    const esDestino = (n) => n % VUELTA !== 0 && (origen === 1 ? n > VUELTA : n < VUELTA);
    const tabla = () => supabase.from("hipodromo_casillas_regalo");
    const [{ data: filas, error: e1 }, { data: ed, error: e2 }] = await Promise.all([
      tabla().select("*").eq("edicion_id", edicion.id),
      supabase.from("hipodromo_ediciones").select("villanos_casillas").eq("id", edicion.id).single(),
    ]);
    if (e1 || e2) return (e1 || e2).message;
    const lista = (ed.villanos_casillas || []).map((v) => ({ ...v, casilla: Number(v.casilla) }));
    const villanos = lista.filter((v) => esOrigen(v.casilla));
    const demas = ORDEN_VILLANOS.find((v) => villanos.filter((x) => x.villano === v).length > MAX_POR_VUELTA);
    if (demas) return `${VILLANOS[demas].corto} está en más de ${MAX_POR_VUELTA} casillas de la ${origen}ª vuelta, que es el máximo. Quítalo de alguna y repite.`;
    const sobran = filas.filter((c) => esDestino(c.casilla) && !filas.some((o) => o.casilla === gemela(c.casilla))).map((c) => c.id);
    if (sobran.length) {
      const { error: err } = await tabla().delete().in("id", sobran);
      if (err) return err.message;
    }
    const nueva = [...lista.filter((v) => !esDestino(v.casilla)), ...villanos.map((v) => ({ ...v, casilla: gemela(v.casilla) }))];
    const { error: errV } = await supabase
      .from("hipodromo_ediciones")
      .update({ villanos_casillas: nueva.sort((a, b) => a.casilla - b.casilla), updated_at: new Date().toISOString() })
      .eq("id", edicion.id);
    if (errV) return errV.message;
    for (const c of filas.filter((x) => esOrigen(x.casilla))) {
      const fallo = await ponerRegaloEn(edicion.id, gemela(c.casilla), datosRegalo(c));
      if (fallo) return fallo;
    }
    return null;
  }

  if (cargando) return <p style={{ color: "#6b7280" }}>Cargando el mapa del circuito...</p>;

  // En el mapa sale lo de la 1ª vuelta (o lo de la 2ª, si solo está ahí).
  const visible = Object.fromEntries(
    Array.from({ length: VUELTA }, (_, i) => i + 1)
      .filter((n) => contenido[n] || (n < VUELTA && contenido[n + VUELTA]))
      .map((n) => [n, contenido[n] || contenido[n + VUELTA]])
  );
  const mapa = (
    <>
      <div style={barraMapa}>
        <Grupo etiqueta="Tamaño">
          {[100, 150, 200].map((z) => (
            <button key={z} type="button" aria-pressed={zoom === z} style={opcion(zoom === z)} onClick={() => setZoom(z)}>{z} %</button>
          ))}
        </Grupo>
        <button type="button" style={{ ...botonSecundario, marginLeft: "auto", background: "#0d3324", color: "#fff" }} onClick={() => setGrande((g) => !g)}>
          {grande ? "✕ Cerrar mapa grande" : "⛶ Ampliar a pantalla completa"}
        </button>
      </div>
      <div style={leyenda}>
        <Muestra color="#f5c518" texto="Libre" />
        <Muestra color="#6d5fd0" texto="Regalo" />
        <Muestra color="#c8322f" texto="Villano" />
        <Muestra color="#b9c4bd" texto="No se puede usar (cae ahí al saltar)" />
        <Muestra color="#2f7a37" texto="Seto" />
        <Muestra color="#7f1d1d" texto="Seto difícil" />
        <span>⚠️ Regalo que ahora no sale</span>
      </div>
      <div style={{ overflow: "auto", minHeight: 0, borderRadius: 12 }}>
        <div style={{ width: `${zoom}%` }}>
          <Ovalo contenido={visible} distintas={distintas} mitad={edicion.premio_mitad_activo} elegida={elegida} onElegir={setElegida} />
        </div>
      </div>
    </>
  );

  return (
    <div style={contenedor}>
      <h4 style={tituloSeccion}>🗺️ Mapa del circuito</h4>
      <p style={ayuda}>
        Pulsa una casilla para poner, cambiar o quitar un regalo o un villano. <strong>Vale para las dos vueltas</strong>: lo que pongas en
        la 43 sale también en la 163 (43 + 120). Se aplica desde la próxima tirada.
      </p>
      {error && <div style={avisoError}>{error}</div>}
      {aviso && <div style={avisoOk}>{aviso}</div>}
      {distintas.length > 0 && !bloqueada && (
        <div style={{ ...avisoAtencion, display: "grid", gap: 10 }}>
          <span>
            Ahora mismo las dos vueltas no son iguales: hay {distintas.length} {distintas.length === 1 ? "casilla distinta" : "casillas distintas"} (borde naranja en
            el mapa). Elige cuál quieres dejar en las dos.
          </span>
          <Diferencias distintas={distintas} contenido={contenido} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <button type="button" style={boton} disabled={igualando} onClick={() => igualar(1)}>{igualando ? "Igualando..." : "Poner la 1ª vuelta en las dos"}</button>
            <button type="button" style={{ ...boton, background: "#374151" }} disabled={igualando} onClick={() => igualar(2)}>Poner la 2ª vuelta en las dos</button>
          </div>
        </div>
      )}
      {grande ? <div style={pantalla} role="dialog" aria-label="Mapa del circuito ampliado">{mapa}</div> : mapa}
      {elegida && (
        <Ficha
          key={elegida}
          n={elegida}
          edicion={edicion}
          dato={visible[elegida]}
          otra={distintas.includes(elegida) ? [contenido[elegida], contenido[elegida + VUELTA]] : null}
          contador={contador}
          bloqueada={bloqueada}
          onCerrar={() => setElegida(null)}
          onRecargar={cargar}
          onGuardado={onGuardado}
          onIrA={onIrA}
        />
      )}
    </div>
  );
}

// Crea o cambia el regalo de una casilla (y si le cambia el premio, su contador empieza de cero).
async function ponerRegaloEn(edicionId, casilla, datos) {
  const tabla = () => supabase.from("hipodromo_casillas_regalo");
  const { data, error } = await tabla().select("id,clase,articulo_id").eq("edicion_id", edicionId).eq("casilla", casilla);
  if (error) return error.message;
  const fila = data?.[0];
  if (!fila) {
    const { error: err } = await tabla().insert({ edicion_id: edicionId, casilla, ...datos });
    return err ? err.message : null;
  }
  const nuevo = "clase" in datos && (datos.clase !== fila.clase || String(datos.articulo_id || "") !== String(fila.articulo_id || ""));
  const { error: err } = await tabla().update({ ...datos, ...(nuevo ? { contador_desde: new Date().toISOString() } : {}) }).eq("id", fila.id);
  return err ? err.message : null;
}

const queHay = (d) => (d ? `${d.emoji} ${d.texto}` : "nada");
function Diferencias({ distintas, contenido }) {
  return (
    <details>
      <summary style={{ cursor: "pointer" }}>Ver las diferencias</summary>
      <ul style={{ margin: "8px 0 0", paddingLeft: 20, fontWeight: 600 }}>
        {distintas.map((n) => (
          <li key={n}>Casilla {n}: en la 1ª, {queHay(contenido[n])} · en la 2ª ({n + VUELTA}), {queHay(contenido[n + VUELTA])}</li>
        ))}
      </ul>
    </details>
  );
}

function Ovalo({ contenido, distintas, mitad, elegida, onElegir }) {
  const casillas = Array.from({ length: VUELTA }, (_, i) => i + 1);
  const setos = Array.from({ length: 23 }, (_, i) => i + 1);
  const lista = casillas.filter((n) => contenido[n]);
  const columnas = Math.max(1, Math.ceil(lista.length / POR_COLUMNA));
  const anchoCol = Math.min(300, 1200 / columnas);
  const letra = columnas > 5 ? 15 : 18;
  const nRegalos = lista.filter((n) => contenido[n].tipo === "regalo").length;

  return (
    <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} style={{ width: "100%", display: "block", borderRadius: 12, fontFamily: "inherit" }} role="group" aria-label="Circuito">
      <rect width={ANCHO} height={ALTO} fill="#2d6a34" />
      <path d={estadio(MEDIO + 9)} fill="#24543b" />
      <path d={estadio(-MEDIO - 5)} fill="#0d3324" />
      {casillas.map((n) => {
        const d = n * PASO;
        const dato = contenido[n];
        const especial = n === VUELTA;
        const usable = !problemaCasilla(n);
        const fondo = dato ? dato.color : especial ? "#fff" : usable ? "#f5c518" : "#b9c4bd";
        // Junto a un seto el número se aparta un poco para que no lo tape.
        const dn = d + (n % VUELTA === 0 ? 0 : n % 5 === 4 && n % VUELTA !== 119 ? -2.5 : n % 5 === 0 ? 2.5 : 0);
        const [tx, ty] = punto(dn, dato || n === VUELTA ? 17 : 0);
        const [ex, ey] = punto(dn, -12);
        const texto = n === VUELTA ? "Premio de la mitad (1ª vuelta) y meta (2ª)" : dato ? `${dato.texto}${dato.aviso ? ` (${dato.aviso})` : ""}` : usable ? "Libre" : "No se puede usar";
        return (
          <g
            key={n}
            role="button"
            tabIndex={dato || elegida === n ? 0 : -1}
            aria-label={`Casilla ${n}: ${texto}`}
            onClick={() => onElegir(n)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              onElegir(n);
            }}
            style={{ cursor: "pointer" }}
          >
            <title>{n === VUELTA ? texto : `Casilla ${n} (y ${n + VUELTA}) · ${texto}`}</title>
            <polygon points={poligono(d - PASO * 0.47, d + PASO * 0.47, -MEDIO, MEDIO)} fill={fondo} fillOpacity={dato?.aviso ? 0.6 : 1} stroke={elegida === n ? "#fff" : distintas.includes(n) ? "#ff7a00" : "#1a2e20"} strokeWidth={elegida === n ? 5 : distintas.includes(n) ? 4 : 1.2} />
            <text x={tx} y={ty} textAnchor="middle" dominantBaseline="central" fontSize={n > 99 ? 12.5 : 16} fontWeight="800" fill={dato ? "#fff" : usable || especial ? "#3b2a00" : "#4b5b51"}>{n}</text>
            {dato && <text x={ex} y={ey} textAnchor="middle" dominantBaseline="central" fontSize="20">{dato.aviso ? "⚠️" : dato.emoji}</text>}
            {n === VUELTA && <text x={ex} y={ey} textAnchor="middle" dominantBaseline="central" fontSize="20" opacity={mitad ? 1 : 0.4}>🚩</text>}
          </g>
        );
      })}
      {setos.map((s) => {
        const d = (s * 5 - 0.5) * PASO;
        const [a, b] = [punto(d, -MEDIO - 6), punto(d, MEDIO + 10)];
        const [nx, ny] = punto(d, MEDIO + 24);
        const dificil = SETOS_DIFICILES.includes(s);
        return (
          <g key={s} pointerEvents="none">
            <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#10301a" strokeWidth="7.5" strokeLinecap="round" />
            <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={dificil ? "#b3261e" : "#4fae57"} strokeWidth="4.5" strokeLinecap="round" />
            <circle cx={nx} cy={ny} r="14" fill={dificil ? "#b3261e" : "#fff"} stroke="#10301a" strokeWidth="1.5" />
            <text x={nx} y={ny} textAnchor="middle" dominantBaseline="central" fontSize="15" fontWeight="800" fill={dificil ? "#fff" : "#14532d"}>{s}</text>
          </g>
        );
      })}
      <g pointerEvents="none">
        <polygon points={poligono(PASO / 2 - 2, PASO / 2 + 2, -MEDIO - 6, MEDIO + 10)} fill="#fff" stroke="#111" />
        <text x={CX + 8} y={CY + RADIO + MEDIO + 27} textAnchor="end" fontSize="17" fontWeight="800" fill="#fff">SALIDA Y META</text>
        <text x={CX + 20} y={CY + RADIO + MEDIO + 27} fontSize="17" fontWeight="800" fill="#e2b33c">⟶</text>
      </g>
      <text x={CX} y={CY - 134} textAnchor="middle" fontSize="28" fontWeight="900" fill="#e2b33c">LAS DOS VUELTAS</text>
      <text x={CX} y={CY - 104} textAnchor="middle" fontSize="18" fontWeight="600" fill="#cfe0d5">
        {distintas.length ? "Se ve lo de las dos juntas, porque aún no son iguales" : `En cada vuelta: ${nRegalos} ${nRegalos === 1 ? "regalo" : "regalos"} y ${lista.length - nRegalos} ${lista.length - nRegalos === 1 ? "villano" : "villanos"}`}
      </text>
      {lista.map((n, i) => {
        const x = CX - (columnas * anchoCol) / 2 + Math.floor(i / POR_COLUMNA) * anchoCol;
        const y = CY - 70 + (i % POR_COLUMNA) * 28;
        const c = contenido[n];
        const caben = Math.floor((anchoCol - 78) / (letra * 0.54));
        return (
          <g key={n} onClick={() => onElegir(n)} style={{ cursor: "pointer" }}>
            <title>{`Casilla ${n} · ${c.texto}${c.aviso ? ` (${c.aviso})` : ""}`}</title>
            <rect x={x + 2} y={y - 13} width={anchoCol - 6} height="26" rx="6" fill={elegida === n ? "#2f6a4a" : "transparent"} />
            <rect x={x + 6} y={y - 11} width="40" height="22" rx="6" fill={c.color} />
            <text x={x + 26} y={y} textAnchor="middle" dominantBaseline="central" fontSize="15" fontWeight="800" fill="#fff">{n}</text>
            <text x={x + 52} y={y} dominantBaseline="central" fontSize={letra} fontWeight="600" fill={c.aviso ? "#f3c37a" : "#f3efe2"}>{`${c.aviso ? "⚠️" : c.emoji} ${recortar(c.texto, caben)}`}</text>
          </g>
        );
      })}
      {lista.length === 0 && <text x={CX} y={CY + 10} textAnchor="middle" fontSize="20" fill="#cfe0d5">Circuito vacío: pulsa una casilla amarilla para poner algo</text>}
    </svg>
  );
}

// Panel lateral (sale en el lado contrario a la casilla, para no taparla): lo que hay en la casilla y lo que se puede hacer.
function Ficha({ n, edicion, dato, otra, contador, bloqueada, onCerrar, onRecargar, onGuardado, onIrA }) {
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [villano, setVillano] = useState(dato?.villano?.villano || ORDEN_VILLANOS[0]);
  const [prob, setProb] = useState(dato?.villano?.prob ?? 60);
  const problema = problemaCasilla(n);
  const aLaIzquierda = punto(n * PASO)[0] > CX;

  // Los villanos van todos en una lista: se lee la última guardada justo antes
  // de cambiarla, para no pisar lo que se haya hecho en otra pantalla.
  async function guardarVillanos(cambiar) {
    const { data, error: errLeer } = await supabase.from("hipodromo_ediciones").select("villanos_casillas").eq("id", edicion.id).single();
    if (errLeer) return errLeer.message;
    const nueva = cambiar(data.villanos_casillas || []);
    if (typeof nueva === "string") return nueva;
    const { error: err } = await supabase
      .from("hipodromo_ediciones")
      .update({ villanos_casillas: nueva.sort((a, b) => a.casilla - b.casilla), updated_at: new Date().toISOString() })
      .eq("id", edicion.id);
    return err ? err.message : null;
  }
  const par = [n, n + VUELTA];
  const sinEsta = (lista) => lista.filter((v) => !par.includes(Number(v.casilla)));

  async function hacer(tarea, ok) {
    setError("");
    setMensaje("");
    setOcupado(true);
    const fallo = await tarea();
    setOcupado(false);
    if (fallo) setError(`No se ha podido guardar: ${fallo}`);
    else setMensaje(ok);
    await onRecargar();
    onGuardado?.();
  }

  const quitarRegalos = async () => {
    const { error: err } = await supabase.from("hipodromo_casillas_regalo").delete().eq("edicion_id", edicion.id).in("casilla", par);
    return err ? err.message : null;
  };
  // Pone el villano en las dos vueltas (y quita el regalo que hubiera en una de ellas).
  const ponerVillano = (v, p, ok) =>
    hacer(async () => {
      const fallo = await guardarVillanos((lista) => {
        const resto = sinEsta(lista);
        if (resto.filter((x) => x.villano === v).length + 2 > MAX_CASILLAS_POR_VILLANO) return `${VILLANOS[v].corto} ya está en ${MAX_POR_VUELTA} casillas por vuelta, que es el máximo.`;
        const pct = Math.min(100, Math.max(0, Number(String(p).replace(",", ".")) || 0));
        return [...resto, ...par.map((casilla) => ({ villano: v, casilla, prob: pct }))];
      });
      return fallo || quitarRegalos();
    }, ok);
  const quitarVillano = () => hacer(async () => (await guardarVillanos(sinEsta)) || quitarRegalos(), "Villano quitado de las dos vueltas. La casilla queda libre.");
  const ponerRegalo = () =>
    hacer(async () => {
      const fallo = await guardarVillanos(sinEsta);
      if (fallo) return fallo;
      for (const c of par) {
        const mal = await ponerRegaloEn(edicion.id, c, {});
        if (mal) return mal;
      }
      return null;
    }, "Casilla de regalo creada en las dos vueltas. Ahora elige abajo qué da y guárdala.");
  // Al guardar o quitar un regalo, la misma casilla de la otra vuelta queda igual.
  async function espejo(datos) {
    if (datos === null) return (await guardarVillanos(sinEsta)) || quitarRegalos();
    const fallo = await guardarVillanos(sinEsta);
    return fallo || ponerRegaloEn(edicion.id, gemela(dato.regalo.casilla), datos);
  }
  const elegirVillano = (v) => {
    setVillano(v);
    const otra = (edicion.villanos_casillas || []).find((c) => c.villano === v);
    ponerVillano(v, otra?.prob ?? 60, `Puesto ${VILLANOS[v].corto}. Puedes cambiar abajo su % de caída.`);
    setProb(otra?.prob ?? 60);
  };

  return (
    <aside className="hip-cajon" style={{ ...cajon, ...(aLaIzquierda ? { left: 0, borderRight: borde } : { right: 0, borderLeft: borde }) }} aria-label={`Casilla ${n}`}>
      <style>{".hip-cajon * { box-sizing: border-box; }"}</style>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ ...circulo, background: dato?.color || "#b8860b" }}>{n}</span>
        <strong style={{ fontSize: 18, flex: 1, color: "#111827" }}>{n === VUELTA ? "Mitad y meta" : `Casilla ${n} (y ${n + VUELTA})`}</strong>
        <button type="button" style={botonSecundario} onClick={onCerrar}>✕ Cerrar</button>
      </div>
      {error && <div style={avisoError}>{error}</div>}
      {mensaje && <div style={avisoOk}>{mensaje}</div>}

      {otra && (
        <div style={avisoAtencion}>
          Las dos vueltas no coinciden aquí. En la 1ª: {queHay(otra[0])}. En la 2ª: {queHay(otra[1])}. Lo que guardes o quites quedará igual en las dos.
        </div>
      )}

      {n === VUELTA ? (
        <>
        <Enlace
          texto={edicion.premio_mitad_activo ? `Premio de la mitad: ${edicion.premio_mitad_texto || "artículo elegido en su pestaña"}.` : "Aquí va el premio de la mitad, que ahora está apagado."}
          boton="Cambiar el premio de la mitad"
          onClick={() => onIrA("mitad")}
        />
        <Enlace texto="En la 2ª vuelta aquí está la meta: gana el primero que llega." boton="Ver el premio final" onClick={() => onIrA("final")} />
        </>
      ) : dato?.tipo === "regalo" ? (
        <>
          <TarjetaRegalo
            casilla={dato.regalo}
            dados={Math.max(contador[n] || 0, contador[n + VUELTA] || 0)}
            nota={`Dados: ${contador[n] || 0} en la 1ª vuelta y ${contador[n + VUELTA] || 0} en la 2ª`}
            bloqueada={bloqueada}
            onEspejo={espejo}
            onGuardado={async () => {
              await onRecargar();
              onGuardado?.();
            }}
          />
          <p style={ayuda}>El número máximo de veces es <strong>por vuelta</strong>: si pones 5, se puede dar 5 veces en la 1ª y otras 5 en la 2ª.</p>
        </>
      ) : dato?.tipo === "villano" ? (
        <>
          <label style={campo}>
            <span>Villano</span>
            <select id="hip-mapa-villano" style={input} value={villano} disabled={bloqueada || ocupado} onChange={(e) => setVillano(e.target.value)}>
              {ORDEN_VILLANOS.map((v) => <option key={v} value={v}>{VILLANOS[v].emoji} {VILLANOS[v].nombre}</option>)}
            </select>
          </label>
          <label style={{ ...campo, maxWidth: 160 }}>
            <span>% de caída</span>
            <input id="hip-mapa-prob" style={input} type="number" min={0} max={100} step="any" value={prob} disabled={bloqueada || ocupado} onChange={(e) => setProb(e.target.value)} />
          </label>
          <p style={ayuda}>De cada 100 veces que el dado apunte aquí, el cliente cae ese número de veces. Las demás sale otro número.</p>
          {!bloqueada && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <button type="button" style={boton} disabled={ocupado} onClick={() => ponerVillano(villano, prob, "Guardado. Se aplica desde la próxima tirada.")}>{ocupado ? "Guardando..." : "Guardar villano"}</button>
              <button type="button" style={botonPeligro} disabled={ocupado} onClick={quitarVillano}>🗑️ Quitar villano</button>
            </div>
          )}
          <Enlace texto="Cuánto hace retroceder y si lo salva un héroe se decide por villano, igual en todas sus casillas." boton="Ir a Villanos y héroes" onClick={() => onIrA("villanos")} />
        </>
      ) : problema ? (
        <div style={avisoAtencion}>{problema}</div>
      ) : bloqueada ? (
        <p style={ayuda}>Casilla libre. La carrera ya terminó y no se puede cambiar.</p>
      ) : (
        <>
          <strong style={{ fontSize: 15, color: "#374151" }}>Está libre. ¿Qué quieres poner aquí?</strong>
          <button type="button" style={{ ...eleccion, borderColor: "#6d5fd0", background: "#f3f1ff" }} disabled={ocupado} onClick={ponerRegalo}>🎁 Un regalo</button>
          {ORDEN_VILLANOS.map((v) => (
            <button key={v} type="button" style={{ ...eleccion, borderColor: "#f0b4b2", background: "#fff5f5" }} disabled={ocupado} onClick={() => elegirVillano(v)}>
              {VILLANOS[v].emoji} {VILLANOS[v].nombre}
            </button>
          ))}
        </>
      )}
    </aside>
  );
}

const Enlace = ({ texto, boton: rotulo, onClick }) => (
  <div style={{ ...ayuda, display: "grid", gap: 8 }}>
    <span>{texto}</span>
    <button type="button" style={{ ...botonSecundario, justifySelf: "start" }} onClick={onClick}>{rotulo}</button>
  </div>
);
const Grupo = ({ etiqueta, children }) => (
  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
    <span style={{ fontSize: 13, fontWeight: 700, color: "#374151" }}>{etiqueta}</span>
    {children}
  </div>
);
const Muestra = ({ color, texto }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
    <span style={{ width: 14, height: 14, borderRadius: 4, background: color, border: "1px solid rgba(0,0,0,.25)" }} />
    {texto}
  </span>
);

const barraMapa = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14 };
const leyenda = { display: "flex", flexWrap: "wrap", gap: "6px 16px", fontSize: 13, fontWeight: 600, color: "#374151" };
const opcion = (activa) => ({ ...botonSecundario, ...(activa ? { background: "#059669", borderColor: "#059669", color: "#fff" } : {}) });
const pantalla = { position: "fixed", inset: 0, zIndex: 9000, background: "#fff", padding: 14, display: "grid", gridTemplateRows: "auto auto minmax(0, 1fr)", gap: 10 };
const borde = "1px solid #d1d5db";
const cajon = { position: "fixed", top: 0, bottom: 0, zIndex: 9001, width: "min(430px, 100vw)", boxSizing: "border-box", overflowY: "auto", display: "grid", alignContent: "start", gap: 14, padding: 16, background: "#fff", boxShadow: "0 0 30px rgba(0,0,0,.25)" };
const circulo = { minWidth: 44, height: 44, borderRadius: 999, color: "#fff", display: "grid", placeItems: "center", fontWeight: 900, fontSize: 16 };
const eleccion = { border: "2px solid", borderRadius: 12, padding: "13px 14px", fontSize: 16, fontWeight: 700, textAlign: "left", cursor: "pointer", color: "#111827" };
