import { useCallback, useEffect, useRef, useState } from "react";
import { contenedor, tituloSeccion, campo, campoCheckbox, input, fila, boton, botonSecundario, botonPeligro, avisoError, avisoOk, ayuda } from "./lojopolyEstilos";
import {
  GRUPOS_CONEXION,
  GRUPOS_ESCENAS,
  GRUPOS_FRASES,
  GRUPOS_SONIDOS,
  MAX_MB,
  borrarDeGithub,
  borrarMedio,
  encender,
  entrar,
  fechaSubida,
  hayClave,
  listarMedios,
  maxSegundos,
  ponerClave,
  quitarOriginal,
  renombrar,
  quedanOriginales,
  subirMedio,
} from "../utils/hipodromoMedios";
import { enviarHipodromo, escucharHipodromo } from "../utils/hipodromoCanal";

// 🎬 Vídeos y audios del hipódromo: cambiar los que hay, añadir versiones que
// se alternan, las piezas de la conexión y frases del locutor. Con clave
// propia, que comprueba el servidor en cada cambio.

const SESION = "lojo-hipodromo-medios";
const leerSesion = () => {
  try {
    return sessionStorage.getItem(SESION) || "";
  } catch {
    return "";
  }
};
const guardarSesion = (v) => {
  try {
    if (v) sessionStorage.setItem(SESION, v);
    else sessionStorage.removeItem(SESION);
  } catch {
    /* sin sessionStorage */
  }
};

export default function HipodromoMedios() {
  const [clave, setClave] = useState(leerSesion);
  if (!clave)
    return (
      <Puerta
        onEntrar={(c) => {
          guardarSesion(c);
          setClave(c);
        }}
      />
    );
  return (
    <Medios
      clave={clave}
      onClave={(c) => {
        guardarSesion(c);
        setClave(c);
      }}
    />
  );
}

function Puerta({ onEntrar }) {
  const [existe, setExiste] = useState(null);
  const [texto, setTexto] = useState("");
  const [repetida, setRepetida] = useState("");
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    hayClave().then(setExiste, (e) => setError(e.message));
  }, []);

  async function enviar(e) {
    e.preventDefault();
    const c = texto.trim();
    setError("");
    if (!existe && c !== repetida.trim()) return setError("Las dos claves no coinciden.");
    setOcupado(true);
    try {
      if (!existe) await ponerClave(null, c);
      else if (!(await entrar(c))) throw new Error("Clave incorrecta.");
      onEntrar(c);
    } catch (err) {
      setError(err.message);
      setOcupado(false);
    }
  }

  return (
    <form style={{ ...contenedor, maxWidth: 460 }} onSubmit={enviar}>
      <h4 style={tituloSeccion}>🔒 Vídeos y audios</h4>
      {error && <div style={avisoError}>{error}</div>}
      {existe === null ? (
        !error && <p style={{ margin: 0, color: "#6b7280" }}>Cargando...</p>
      ) : (
        <>
          <p style={ayuda}>
            {existe ? "Escribe la clave de esta pestaña." : "Es la primera vez: crea una clave (mínimo 6 caracteres) y apúntala. Hará falta para cambiar lo que sale en la TV."}
          </p>
          <label style={campo}>
            <span>{existe ? "Clave" : "Clave nueva"}</span>
            <input id="hip-medios-clave" style={input} type="password" value={texto} autoFocus onChange={(e) => setTexto(e.target.value)} />
          </label>
          {!existe && (
            <label style={campo}>
              <span>Repite la clave</span>
              <input id="hip-medios-clave2" style={input} type="password" value={repetida} onChange={(e) => setRepetida(e.target.value)} />
            </label>
          )}
          <button type="submit" style={boton} disabled={ocupado || !texto.trim()}>
            {ocupado ? "Comprobando..." : existe ? "Entrar" : "Crear clave y entrar"}
          </button>
        </>
      )}
    </form>
  );
}

function Medios({ clave, onClave }) {
  const [vista, setVista] = useState("escenas");
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setDatos(await listarMedios());
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    cargar();
  }, [cargar]);

  // Todos los cambios pasan por aquí: avisa, recarga y, si la clave ya no vale, la vuelve a pedir.
  const hacer = useCallback(
    async (accion, ok) => {
      setError("");
      setMensaje("");
      setOcupado(true);
      try {
        await accion();
        setMensaje(ok);
        await cargar();
        return true;
      } catch (e) {
        if (/Clave incorrecta/.test(e.message)) onClave("");
        else {
          await cargar();
          setError(e.message);
        }
        return false;
      } finally {
        setOcupado(false);
      }
    },
    [cargar, onClave]
  );

  // Lo que quede pendiente de borrar de GitHub se borra solo al entrar.
  const revisado = useRef(false);
  useEffect(() => {
    if (!datos || revisado.current) return;
    revisado.current = true;
    if (!datos.quitados.length) return;
    quedanOriginales(datos.quitados)
      .then((si) => (si ? borrarDeGithub(clave) : []))
      .then((b) => b.length && setMensaje(b.length === 1 ? "Borrado de GitHub 1 original que estaba pendiente." : `Borrados de GitHub ${b.length} originales que estaban pendientes.`))
      .catch((e) => setError(e.message));
  }, [datos, clave]);

  async function cambiarClave() {
    const nueva = window.prompt("Escribe la clave nueva (mínimo 6 caracteres):");
    if (nueva && (await hacer(() => ponerClave(clave, nueva), "Clave cambiada. Apúntala."))) onClave(nueva.trim());
  }

  if (!datos) return error ? <div style={avisoError}>{error}</div> : <p style={{ color: "#6b7280" }}>Cargando vídeos y audios...</p>;
  const comun = { clave, datos, hacer, ocupado };
  const grupos = { escenas: GRUPOS_ESCENAS, conexion: GRUPOS_CONEXION, sonidos: GRUPOS_SONIDOS, frases: GRUPOS_FRASES }[vista];

  return (
    <div style={contenedor}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <h4 style={{ ...tituloSeccion, flex: 1 }}>🎬 Vídeos y audios</h4>
        <button type="button" style={botonSecundario} onClick={cambiarClave} disabled={ocupado}>
          🔑 Cambiar clave
        </button>
        <button type="button" style={botonSecundario} onClick={() => onClave("")}>
          Cerrar
        </button>
      </div>
      <p style={ayuda}>
        Lo que esté <strong>encendido</strong> es lo que sale. Si en una escena o en un momento hay varios encendidos, el juego elige uno al azar cada vez. La TV
        coge los cambios sola en un minuto. Máximo {MAX_MB} MB por archivo: vídeos en MP4 y audios en MP3.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }} role="tablist">
        {[
          ["escenas", "🎬 Vídeos de las escenas"],
          ["conexion", "📡 Tráiler y conexión (cuando nadie juega)"],
          ["sonidos", "🔊 Sonidos"],
          ["frases", "🎙️ Frases del locutor"],
        ].map(([id, t]) => (
          <button key={id} type="button" role="tab" aria-selected={vista === id} style={pestana(vista === id)} onClick={() => setVista(id)}>
            {t}
          </button>
        ))}
      </div>
      <div style={{ position: "sticky", top: 0, zIndex: 2, display: "grid", gap: 6 }}>
        {ocupado && <div style={{ ...avisoOk, background: "#eff6ff", color: "#1e3a8a" }}>⏳ Guardando… no cierres esta página.</div>}
        {error && <div style={avisoError}>{error}</div>}
        {mensaje && !ocupado && <div style={avisoOk}>{mensaje}</div>}
      </div>

      {grupos.map((g) => (
        <section key={g.titulo} style={{ display: "grid", gap: 10 }}>
          <strong style={{ fontSize: 16, color: "#111827" }}>{g.titulo}</strong>
          {g.huecos.map((h) => (
            <Hueco key={h.clave} hueco={h} {...comun} />
          ))}
        </section>
      ))}
    </div>
  );
}

function Hueco({ hueco: huecoEntero, clave, datos, hacer, ocupado }) {
  const [abierto, setAbierto] = useState(false);
  // Los originales quitados no cuentan para nada.
  const hueco = { ...huecoEntero, originales: huecoEntero.originales.filter((o) => !datos.quitados.includes(o.ref)) };
  const sinOriginal = huecoEntero.originales.length > hueco.originales.length;
  const propios = datos.medios.filter((m) => m.tipo === hueco.tipo && m.clave === hueco.clave);
  const encendidos = hueco.originales.filter((o) => !datos.apagados.includes(o.ref)).length + propios.filter((m) => m.activo).length;
  // El último encendido no se puede apagar (si el hueco no tiene original, sí).
  const fijo = (on) => on && encendidos <= 1 && huecoEntero.originales.length > 0 && !hueco.apagable;
  const esVideo = hueco.tipo === "escena";
  const ponerNombre = (ref) => (nombre) => hacer(() => renombrar(clave, ref, nombre), "Nombre cambiado.");
  const quitar = (o, on) => {
    if (!propios.some((m) => m.activo)) return window.alert("Primero sube y enciende otro vídeo en esta escena. Si borras el original, se queda sin ninguno.");
    return hacer(async () => {
      await quitarOriginal(clave, o.ref);
      if (on) await encender(clave, { ref: o.ref }, false).catch(() => {});
      await borrarDeGithub(clave);
    }, "Original borrado, también de GitHub.");
  };
  return (
    <div style={tarjeta}>
      <button type="button" style={cabecera} aria-expanded={abierto} onClick={() => setAbierto((v) => !v)}>
        <span>{abierto ? "▾" : "▸"}</span>
        <strong style={{ flex: 1 }}>{hueco.titulo}</strong>
        {propios.length > 0 && <span style={{ ...chapa, background: "#ede9fe", color: "#5b21b6" }}>{propios.length} tuyo{propios.length === 1 ? "" : "s"}</span>}
        <span style={chapa}>{encendidos} encendido{encendidos === 1 ? "" : "s"}</span>
      </button>
      {abierto && (
        <>
          {hueco.nota && <p style={ayuda}>{hueco.nota}</p>}
          {hueco.clave === "trailer" && <ProbarTrailer />}
          {hueco.originales.map((o) => {
            const on = !datos.apagados.includes(o.ref);
            return (
              <Version
                key={o.ref}
                texto={datos.nombres[o.ref] || o.texto}
                etiqueta="Original"
                src={o.src}
                esVideo={esVideo}
                on={on}
                ocupado={ocupado}
                bloqueado={ocupado || fijo(on)}
                onCambiar={() => hacer(() => encender(clave, { ref: o.ref }, !on), on ? "Apagado." : "Encendido.")}
                onNombre={esVideo ? ponerNombre(o.ref) : undefined}
                onBorrar={esVideo ? () => quitar(o, on) : undefined}
              />
            );
          })}
          {propios.map((m) => (
            <Version
              key={m.id}
              texto={m.nombre}
              etiqueta={m.con_nombre === "antes" ? "[nombre] + audio" : m.con_nombre === "despues" ? "audio + [nombre]" : "Subido por ti"}
              detalle={fechaSubida(m.archivo)}
              src={m.url}
              esVideo={esVideo}
              on={m.activo}
              ocupado={ocupado}
              bloqueado={ocupado || fijo(m.activo)}
              onCambiar={() => hacer(() => encender(clave, { id: m.id }, !m.activo), m.activo ? "Apagado." : "Encendido.")}
              onNombre={ponerNombre(m.id)}
              onBorrar={() => {
                if (sinOriginal && m.activo && encendidos <= 1) return window.alert("Es el único que sale en esta escena y ya no tiene original. Enciende o sube otro antes de borrarlo.");
                return window.confirm(`¿Borrar «${m.nombre}»? No se puede deshacer.`) && hacer(() => borrarMedio(clave, hueco, m.id), "Borrado.");
              }}
            />
          ))}
          <Subir hueco={hueco} hayOtros={hueco.originales.length + propios.length > 0} ocupado={ocupado} onSubir={(archivo, op) => hacer(() => subirMedio(clave, hueco, archivo, op), op.sustituir ? "Subido: ya sale este en vez del anterior." : "Subido y encendido.")} />
        </>
      )}
    </div>
  );
}

function Version({ texto, etiqueta, detalle, src, esVideo, on, ocupado, bloqueado, onCambiar, onNombre, onBorrar }) {
  const [ver, setVer] = useState(false);
  const [editando, setEditando] = useState(null);
  async function guardarNombre(e) {
    e.preventDefault();
    const n = editando.trim();
    if (!n || n === texto) return setEditando(null);
    if (await onNombre(n)) setEditando(null);
  }
  return (
    <div style={{ ...version, opacity: on ? 1 : 0.65 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <label style={{ ...campoCheckbox, flex: "0 0 auto" }} title={bloqueado && on ? "Tiene que quedar al menos uno encendido" : undefined}>
          <input type="checkbox" checked={on} disabled={bloqueado} onChange={onCambiar} aria-label={`Encender ${texto}`} />
        </label>
        {editando === null ? (
          <span style={{ flex: 1, minWidth: 180, fontSize: 14, color: "#111827", overflowWrap: "anywhere" }}>
            {texto}
            {detalle && <small style={{ display: "block", color: "#6b7280" }}>Subido el {detalle}</small>}
          </span>
        ) : (
          <form onSubmit={guardarNombre} style={{ display: "flex", flexWrap: "wrap", gap: 8, flex: 1, minWidth: 240 }}>
            <input style={{ ...input, flex: 1, width: "auto", minWidth: 160 }} value={editando} maxLength={120} autoFocus aria-label="Nombre nuevo" onChange={(e) => setEditando(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setEditando(null)} />
            <button type="submit" style={{ ...botonSecundario, background: "#059669", borderColor: "#059669", color: "#fff" }} disabled={ocupado || !editando.trim()}>
              Guardar
            </button>
            <button type="button" style={botonSecundario} onClick={() => setEditando(null)}>
              Cancelar
            </button>
          </form>
        )}
        <span style={chapa}>{etiqueta}</span>
        <button type="button" style={botonSecundario} onClick={() => setVer((v) => !v)}>
          {ver ? "Cerrar" : esVideo ? "▶ Ver" : "▶ Oír"}
        </button>
        {onNombre && editando === null && (
          <button type="button" style={botonSecundario} disabled={ocupado} onClick={() => setEditando(texto)}>
            ✏️ Cambiar nombre
          </button>
        )}
        {onBorrar && (
          <button type="button" style={botonPeligro} disabled={ocupado} onClick={onBorrar}>
            🗑️ Borrar
          </button>
        )}
      </div>
      {ver && (esVideo ? <video src={src} controls autoPlay playsInline style={{ width: "100%", maxWidth: 560, borderRadius: 10, background: "#000" }} /> : <Audio fuentes={Array.isArray(src) ? src : [src]} />)}
    </div>
  );
}

// Pone el tráiler en la TV en el momento y dice qué ha pasado de verdad.
const ESTADOS_TRAILER = {
  sin: ["⚠️ La TV está abierta, pero no tiene ningún tráiler encendido. Súbelo aquí abajo o enciéndelo.", false],
  ocupada: ["Hay un cliente jugando en el Hipódromo. Prueba cuando termine.", false],
  falla: ["⚠️ La TV no ha podido reproducir el vídeo. Bórralo y vuelve a subirlo en MP4.", false],
  nada: ["⚠️ La TV no contesta. Comprueba que la pantalla grande esté abierta en este ordenador y en el Hipódromo, y recárgala con F5.", false],
};
function ProbarTrailer() {
  const [resultado, setResultado] = useState(null);
  const [esperando, setEsperando] = useState(false);
  const [ultima, setUltima] = useState(leerUltimoTrailer);
  const tope = useRef(null);
  useEffect(() => {
    const dejar = escucharHipodromo((m) => {
      if (m.tipo !== "trailer-estado") return;
      window.clearTimeout(tope.current);
      setEsperando(false);
      setUltima(leerUltimoTrailer());
      setResultado(m.estado === "sale" ? [m.mudo ? "✅ El tráiler se está viendo en la TV, pero sin sonido: haz clic una vez en la pantalla grande." : "✅ El tráiler está saliendo ahora en la TV.", true] : ESTADOS_TRAILER[m.estado]);
    });
    return () => {
      dejar();
      window.clearTimeout(tope.current);
    };
  }, []);
  function probar() {
    setResultado(null);
    setEsperando(true);
    enviarHipodromo("trailer-ya");
    tope.current = window.setTimeout(() => {
      setEsperando(false);
      setResultado(ESTADOS_TRAILER.nada);
    }, 20000);
  }
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
      <button type="button" style={boton} onClick={probar} disabled={esperando}>
        {esperando ? "Poniéndolo en la TV..." : "📺 Ponerlo ahora en la TV"}
      </button>
      <span style={{ fontSize: 14, color: "#374151" }}>Última vez que salió en la TV de este ordenador: <strong>{ultima}</strong></span>
      {resultado && <div style={{ ...(resultado[1] ? avisoOk : avisoError), flexBasis: "100%" }}>{resultado[0]}</div>}
    </div>
  );
}
function leerUltimoTrailer() {
  try {
    const t = Number(localStorage.getItem("gnl_trailer"));
    return t > 1 ? new Date(t).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "todavía no consta";
  } catch {
    return "no se sabe";
  }
}

// Los audios originales con el nombre en medio son dos trozos: suenan seguidos.
function Audio({ fuentes }) {
  const [i, setI] = useState(0);
  const ref = useRef(null);
  const src = fuentes[i];
  const hasta = Number(/#t=[\d.]+,([\d.]+)/.exec(src)?.[1]) || null;
  return (
    <audio
      key={src}
      ref={ref}
      src={src}
      controls
      autoPlay
      style={{ width: "100%", maxWidth: 420 }}
      onTimeUpdate={() => {
        if (hasta && ref.current.currentTime >= hasta) ref.current.pause();
      }}
      onEnded={() => i < fuentes.length - 1 && setI(i + 1)}
    />
  );
}

function Subir({ hueco, hayOtros, ocupado, onSubir }) {
  const [archivo, setArchivo] = useState(null);
  const [nombre, setNombre] = useState("");
  const [modo, setModo] = useState("sustituir");
  const [conNombre, setConNombre] = useState("no");
  const refInput = useRef(null);
  const esVideo = hueco.tipo !== "frase";
  const id = `hip-subir-${hueco.clave}`;

  async function enviar() {
    const bien = await onSubir(archivo, { nombre: nombre.trim(), conNombre, sustituir: hueco.tipo !== "bloque" && hayOtros && modo === "sustituir" });
    if (!bien) return;
    setArchivo(null);
    setNombre("");
    if (refInput.current) refInput.current.value = "";
  }

  return (
    <div style={{ ...version, background: "#ecfdf5", borderColor: "#a7f3d0" }}>
      <label style={campo}>
        <span>
          ⬆️ Subir {esVideo ? "vídeo" : "audio"} nuevo{hueco.tipo === "escena" ? ` (máximo ${maxSegundos(hueco)} segundos)` : ""}
        </span>
        <input id={id} ref={refInput} type="file" accept={esVideo ? "video/mp4,video/webm" : "audio/*"} disabled={ocupado} onChange={(e) => setArchivo(e.target.files?.[0] || null)} />
      </label>
      {archivo && (
        <>
          <div style={fila}>
            <label style={campo}>
              <span>{esVideo ? "Nombre (para reconocerlo aquí)" : "Qué dice (para reconocerlo aquí)"}</span>
              <input id={`${id}-nombre`} style={input} value={nombre} placeholder={archivo.name} onChange={(e) => setNombre(e.target.value)} />
            </label>
            {!esVideo && !hueco.sinNombre && (
              <label style={campo}>
                <span>¿Se dice el nombre del cliente?</span>
                <select id={`${id}-connombre`} style={input} value={conNombre} onChange={(e) => setConNombre(e.target.value)}>
                  <option value="no">No</option>
                  <option value="antes">Sí, antes del audio</option>
                  <option value="despues">Sí, después del audio</option>
                </select>
                {conNombre !== "no" && <small style={{ fontWeight: 500, color: "#92400e" }}>Solo sonará con clientes que tengan su nombre grabado. No lo digas tú en el audio: lo pone el juego.</small>}
              </label>
            )}
          </div>
          {hueco.tipo !== "bloque" && hayOtros && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
              <label style={campoCheckbox}>
                <input type="radio" name={`${id}-modo`} checked={modo === "sustituir"} onChange={() => setModo("sustituir")} />
                Que salga este en vez de los que hay
              </label>
              <label style={campoCheckbox}>
                <input type="radio" name={`${id}-modo`} checked={modo === "alternar"} onChange={() => setModo("alternar")} />
                Que se alterne con los que hay
              </label>
            </div>
          )}
          <button type="button" style={boton} onClick={enviar} disabled={ocupado}>
            {ocupado ? "Subiendo..." : `Subir ${esVideo ? "vídeo" : "audio"}`}
          </button>
        </>
      )}
    </div>
  );
}

const tarjeta = { display: "grid", gap: 10, padding: 12, borderRadius: 12, border: "1px solid #e5e7eb", background: "#fafafa" };
const cabecera = { display: "flex", alignItems: "center", gap: 10, width: "100%", border: 0, background: "transparent", padding: 0, fontSize: 15, color: "#111827", textAlign: "left", cursor: "pointer" };
const version = { display: "grid", gap: 10, padding: "10px 12px", borderRadius: 10, border: "1px solid #e5e7eb", background: "#fff" };
const chapa = { padding: "3px 10px", borderRadius: 999, background: "#f3f4f6", color: "#374151", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap" };
const pestana = (activa) => ({ border: `1px solid ${activa ? "#1d4ed8" : "#d1d5db"}`, background: activa ? "#1d4ed8" : "#fff", color: activa ? "#fff" : "#374151", borderRadius: 999, padding: "7px 13px", fontSize: 14, fontWeight: 700, cursor: "pointer" });
