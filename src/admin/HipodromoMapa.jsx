import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabaseClient";
import { TarjetaRegalo } from "./HipodromoRegalos";
import { MAX_CASILLAS_POR_VILLANO, META, ORDEN_VILLANOS, VILLANOS, VUELTA, nombreCasilla, problemaCasilla } from "../utils/hipodromoReglas";
import { contenedor, tituloSeccion, campo, input, boton, botonSecundario, botonPeligro, avisoAtencion, avisoError, avisoOk, ayuda } from "./lojopolyEstilos";

// MAPA DEL CIRCUITO: las 240 casillas numeradas (un óvalo por vuelta) con sus
// setos. Se pulsa una casilla y ahí mismo se pone, cambia o quita un regalo o
// un villano. Son los mismos datos que «Villanos y héroes» y «Casillas de regalo».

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
  const [vista, setVista] = useState("todo");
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

  if (cargando) return <p style={{ color: "#6b7280" }}>Cargando el mapa del circuito...</p>;

  const vueltas = vista === "1" ? [1] : vista === "2" ? [2] : [1, 2];
  const mapa = (
    <>
      <div style={barraMapa}>
        <Grupo etiqueta="Ver">
          {[["todo", "Las dos vueltas"], ["1", "1ª vuelta"], ["2", "2ª vuelta"]].map(([id, t]) => (
            <button key={id} type="button" aria-pressed={vista === id} style={opcion(vista === id)} onClick={() => setVista(id)}>{t}</button>
          ))}
        </Grupo>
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
        <div style={{ width: `${zoom}%`, display: "grid", gap: 12 }}>
          {vueltas.map((v) => (
            <Ovalo key={v} vuelta={v} contenido={contenido} mitad={edicion.premio_mitad_activo} elegida={elegida} onElegir={setElegida} />
          ))}
        </div>
      </div>
    </>
  );

  return (
    <div style={contenedor}>
      <h4 style={tituloSeccion}>🗺️ Mapa del circuito</h4>
      <p style={ayuda}>
        Pulsa una casilla para poner, cambiar o quitar un regalo o un villano. Lo que hagas aquí es lo mismo que en «Villanos y héroes» y
        «Casillas de regalo», y se aplica desde la próxima tirada.
      </p>
      {error && <div style={avisoError}>{error}</div>}
      {grande ? <div style={pantalla} role="dialog" aria-label="Mapa del circuito ampliado">{mapa}</div> : mapa}
      {elegida && (
        <Ficha
          key={elegida}
          n={elegida}
          edicion={edicion}
          dato={contenido[elegida]}
          dados={contador[elegida] || 0}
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

function Ovalo({ vuelta, contenido, mitad, elegida, onElegir }) {
  const base = (vuelta - 1) * VUELTA;
  const casillas = Array.from({ length: VUELTA }, (_, i) => base + i + 1);
  const setos = Array.from({ length: 23 }, (_, i) => i + 1);
  const lista = casillas.filter((n) => contenido[n]);
  const columnas = Math.max(1, Math.ceil(lista.length / POR_COLUMNA));
  const anchoCol = Math.min(300, 1200 / columnas);
  const letra = columnas > 5 ? 15 : 18;
  const nRegalos = lista.filter((n) => contenido[n].tipo === "regalo").length;

  return (
    <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} style={{ width: "100%", display: "block", borderRadius: 12, fontFamily: "inherit" }} role="group" aria-label={`Circuito, ${vuelta}ª vuelta`}>
      <rect width={ANCHO} height={ALTO} fill="#2d6a34" />
      <path d={estadio(MEDIO + 9)} fill="#24543b" />
      <path d={estadio(-MEDIO - 5)} fill="#0d3324" />
      {casillas.map((n) => {
        const d = (n - base) * PASO;
        const dato = contenido[n];
        const especial = n === VUELTA || n === META;
        const usable = !problemaCasilla(n);
        const fondo = dato ? dato.color : especial ? "#fff" : usable ? "#f5c518" : "#b9c4bd";
        // Junto a un seto el número se aparta un poco para que no lo tape.
        const dn = d + (n % VUELTA === 0 ? 0 : n % 5 === 4 && n % VUELTA !== 119 ? -2.5 : n % 5 === 0 ? 2.5 : 0);
        const [tx, ty] = punto(dn, dato || n === VUELTA ? 17 : 0);
        const [ex, ey] = punto(dn, -12);
        const texto = n === META ? "Meta" : n === VUELTA ? "Premio de la mitad" : dato ? `${dato.texto}${dato.aviso ? ` (${dato.aviso})` : ""}` : usable ? "Libre" : "No se puede usar";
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
            <title>{`Casilla ${n} · ${texto}`}</title>
            <polygon points={poligono(d - PASO * 0.47, d + PASO * 0.47, -MEDIO, MEDIO)} fill={fondo} fillOpacity={dato?.aviso ? 0.6 : 1} stroke={elegida === n ? "#fff" : "#1a2e20"} strokeWidth={elegida === n ? 5 : 1.2} />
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
            <text x={nx} y={ny} textAnchor="middle" dominantBaseline="central" fontSize="15" fontWeight="800" fill={dificil ? "#fff" : "#14532d"}>{(vuelta - 1) * 23 + s}</text>
          </g>
        );
      })}
      <g pointerEvents="none">
        <polygon points={poligono(PASO / 2 - 2, PASO / 2 + 2, -MEDIO - 6, MEDIO + 10)} fill="#fff" stroke="#111" />
        <text x={CX + 8} y={CY + RADIO + MEDIO + 27} textAnchor="end" fontSize="17" fontWeight="800" fill="#fff">{vuelta === 1 ? "SALIDA" : "META"}</text>
        <text x={CX + 20} y={CY + RADIO + MEDIO + 27} fontSize="17" fontWeight="800" fill="#e2b33c">⟶</text>
      </g>
      <text x={CX} y={CY - 134} textAnchor="middle" fontSize="28" fontWeight="900" fill="#e2b33c">{vuelta}ª VUELTA</text>
      <text x={CX} y={CY - 104} textAnchor="middle" fontSize="18" fontWeight="600" fill="#cfe0d5">
        {`${nRegalos} ${nRegalos === 1 ? "regalo" : "regalos"} · ${lista.length - nRegalos} ${lista.length - nRegalos === 1 ? "villano" : "villanos"}`}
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
      {lista.length === 0 && <text x={CX} y={CY + 10} textAnchor="middle" fontSize="20" fill="#cfe0d5">Vuelta vacía: pulsa una casilla amarilla para poner algo</text>}
    </svg>
  );
}

// Panel lateral (sale en el lado contrario a la casilla, para no taparla): lo que hay en la casilla y lo que se puede hacer.
function Ficha({ n, edicion, dato, dados, bloqueada, onCerrar, onRecargar, onGuardado, onIrA }) {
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
  const sinEsta = (lista) => lista.filter((v) => Number(v.casilla) !== n);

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

  const ponerVillano = (v, p, ok) =>
    hacer(async () => {
      const { data: hay, error: errHay } = await supabase.from("hipodromo_casillas_regalo").select("id").eq("edicion_id", edicion.id).eq("casilla", n);
      if (errHay) return errHay.message;
      if (hay?.length) return `en la ${n} hay un regalo. Quítalo primero.`;
      return guardarVillanos((lista) => {
        const resto = sinEsta(lista);
        if (resto.filter((x) => x.villano === v).length >= MAX_CASILLAS_POR_VILLANO) return `${VILLANOS[v].corto} ya está en ${MAX_CASILLAS_POR_VILLANO} casillas, que es el máximo.`;
        return [...resto, { villano: v, casilla: n, prob: Math.min(100, Math.max(0, Number(String(p).replace(",", ".")) || 0)) }];
      });
    }, ok);
  const quitarVillano = () => hacer(() => guardarVillanos(sinEsta), "Villano quitado. La casilla queda libre.");
  const ponerRegalo = () =>
    hacer(async () => {
      const { data, error: errLeer } = await supabase.from("hipodromo_ediciones").select("villanos_casillas").eq("id", edicion.id).single();
      if (errLeer) return errLeer.message;
      if ((data.villanos_casillas || []).some((v) => Number(v.casilla) === n)) return `en la ${n} hay un villano. Quítalo primero.`;
      const { error: err } = await supabase.from("hipodromo_casillas_regalo").insert({ edicion_id: edicion.id, casilla: n });
      return err ? err.message : null;
    }, "Casilla de regalo creada. Ahora elige abajo qué da y guárdala.");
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
        <strong style={{ fontSize: 18, flex: 1, color: "#111827" }}>Casilla {nombreCasilla(n)}</strong>
        <button type="button" style={botonSecundario} onClick={onCerrar}>✕ Cerrar</button>
      </div>
      {error && <div style={avisoError}>{error}</div>}
      {mensaje && <div style={avisoOk}>{mensaje}</div>}

      {n === META ? (
        <Enlace texto="Aquí está la meta: gana el primero que llega." boton="Ver el premio final" onClick={() => onIrA("final")} />
      ) : n === VUELTA ? (
        <Enlace
          texto={edicion.premio_mitad_activo ? `Premio de la mitad: ${edicion.premio_mitad_texto || "artículo elegido en su pestaña"}.` : "Aquí va el premio de la mitad, que ahora está apagado."}
          boton="Cambiar el premio de la mitad"
          onClick={() => onIrA("mitad")}
        />
      ) : dato?.tipo === "regalo" ? (
        <TarjetaRegalo casilla={dato.regalo} dados={dados} bloqueada={bloqueada} onGuardado={onRecargar} />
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
