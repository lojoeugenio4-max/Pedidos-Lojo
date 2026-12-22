import { useCallback, useEffect, useRef, useState } from "react";
import { contenedor, tituloSeccion, campo, campoCheckbox, input, fila, boton, botonSecundario, botonPeligro, avisoError, avisoOk, ayuda } from "./lojopolyEstilos";
import { BLOQUES, GRUPOS_ESCENAS, GRUPOS_FRASES, MAX_MB, MAX_SEGUNDOS_ESCENA, borrarMedio, encender, entrar, hayClave, listarMedios, ordenar, ponerClave, subirMedio } from "../utils/hipodromoMedios";

// 🎬 Vídeos y audios del hipódromo: cambiar los que hay, añadir versiones que
// se alternan, bloques nuevos del speaker y frases del locutor. Con clave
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

const HUECO_BLOQUES = { tipo: "bloque", clave: "speaker", titulo: "Bloques del speaker", originales: BLOQUES };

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
        else setError(e.message);
        return false;
      } finally {
        setOcupado(false);
      }
    },
    [cargar, onClave]
  );

  async function cambiarClave() {
    const nueva = window.prompt("Escribe la clave nueva (mínimo 6 caracteres):");
    if (nueva && (await hacer(() => ponerClave(clave, nueva), "Clave cambiada. Apúntala."))) onClave(nueva.trim());
  }

  if (!datos) return error ? <div style={avisoError}>{error}</div> : <p style={{ color: "#6b7280" }}>Cargando vídeos y audios...</p>;
  const comun = { clave, datos, hacer, ocupado };
  const grupos = vista === "escenas" ? GRUPOS_ESCENAS : GRUPOS_FRASES;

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
          ["bloques", "📢 Bloques del speaker"],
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

      {vista === "bloques" ? (
        <Bloques {...comun} />
      ) : (
        grupos.map((g) => (
          <section key={g.titulo} style={{ display: "grid", gap: 10 }}>
            <strong style={{ fontSize: 16, color: "#111827" }}>{g.titulo}</strong>
            {g.huecos.map((h) => (
              <Hueco key={h.clave} hueco={h} {...comun} />
            ))}
          </section>
        ))
      )}
    </div>
  );
}

function Hueco({ hueco, clave, datos, hacer, ocupado }) {
  const [abierto, setAbierto] = useState(false);
  const propios = datos.medios.filter((m) => m.tipo === hueco.tipo && m.clave === hueco.clave);
  const encendidos = hueco.originales.filter((o) => !datos.apagados.includes(o.ref)).length + propios.filter((m) => m.activo).length;
  // El último encendido no se puede apagar (en «reposo» sí: no hay originales).
  const fijo = (on) => on && encendidos <= 1 && hueco.originales.length > 0;
  const esVideo = hueco.tipo === "escena";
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
          {hueco.originales.map((o) => {
            const on = !datos.apagados.includes(o.ref);
            return (
              <Version key={o.ref} texto={o.texto} etiqueta="Original" src={o.src} esVideo={esVideo} on={on} bloqueado={ocupado || fijo(on)} onCambiar={() => hacer(() => encender(clave, { ref: o.ref }, !on), on ? "Apagado." : "Encendido.")} />
            );
          })}
          {propios.map((m) => (
            <Version
              key={m.id}
              texto={m.nombre}
              etiqueta={m.con_nombre === "antes" ? "[nombre] + audio" : m.con_nombre === "despues" ? "audio + [nombre]" : "Subido por ti"}
              src={m.url}
              esVideo={esVideo}
              on={m.activo}
              bloqueado={ocupado || fijo(m.activo)}
              onCambiar={() => hacer(() => encender(clave, { id: m.id }, !m.activo), m.activo ? "Apagado." : "Encendido.")}
              onBorrar={() => window.confirm(`¿Borrar «${m.nombre}»? No se puede deshacer.`) && hacer(() => borrarMedio(clave, hueco, m.id), "Borrado.")}
            />
          ))}
          <Subir hueco={hueco} ocupado={ocupado} onSubir={(archivo, op) => hacer(() => subirMedio(clave, hueco, archivo, op), op.sustituir ? "Subido: ya sale este en vez del anterior." : "Subido y encendido.")} />
        </>
      )}
    </div>
  );
}

function Bloques({ clave, datos, hacer, ocupado }) {
  const propios = datos.medios.filter((m) => m.tipo === "bloque");
  const lista = [
    ...BLOQUES.map((b) => ({ ...b, on: !datos.apagados.includes(b.ref) })),
    ...propios.map((m) => ({ id: m.id, texto: m.nombre, src: m.url, orden: Number(m.orden), on: m.activo })),
  ].sort((a, b) => a.orden - b.orden);
  const encendidos = lista.filter((b) => b.on).length;

  // Un bloque propio se coloca justo a mitad entre los dos vecinos.
  function mover(i, paso) {
    const resto = lista.filter((_, j) => j !== i);
    const k = i + paso;
    if (k < 0 || k > resto.length) return;
    const a = resto[k - 1]?.orden ?? resto[0].orden - 1;
    const b = resto[k]?.orden ?? a + 2;
    hacer(() => ordenar(clave, lista[i].id, (a + b) / 2), "Orden cambiado.");
  }

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <p style={ayuda}>
        El speaker los pone por este orden cuando nadie juega. Cada bloque es un vídeo con su locución ya dentro. Para cambiar un original, apágalo y sube el nuevo: con
        las flechas lo pones en su sitio.
      </p>
      {lista.map((b, i) => (
        <Version
          key={b.ref || b.id}
          texto={`${i + 1}. ${b.texto}`}
          etiqueta={b.ref ? "Original" : "Subido por ti"}
          src={b.src}
          esVideo
          on={b.on}
          bloqueado={ocupado || (b.on && encendidos <= 1)}
          onCambiar={() => hacer(() => encender(clave, b.ref ? { ref: b.ref } : { id: b.id }, !b.on), b.on ? "Apagado." : "Encendido.")}
          onSubir={b.id && i > 0 ? () => mover(i, -1) : null}
          onBajar={b.id && i < lista.length - 1 ? () => mover(i, 1) : null}
          onBorrar={b.id ? () => window.confirm(`¿Borrar «${b.texto}»? No se puede deshacer.`) && hacer(() => borrarMedio(clave, HUECO_BLOQUES, b.id), "Borrado.") : null}
        />
      ))}
      <Subir
        hueco={HUECO_BLOQUES}
        ocupado={ocupado}
        onSubir={(archivo, op) => hacer(() => subirMedio(clave, HUECO_BLOQUES, archivo, { ...op, orden: Math.max(...lista.map((b) => b.orden)) + 1 }), "Bloque añadido al final. Con las flechas lo cambias de sitio.")}
      />
    </div>
  );
}

function Version({ texto, etiqueta, src, esVideo, on, bloqueado, onCambiar, onBorrar, onSubir, onBajar }) {
  const [ver, setVer] = useState(false);
  return (
    <div style={{ ...version, opacity: on ? 1 : 0.65 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <label style={{ ...campoCheckbox, flex: "0 0 auto" }} title={bloqueado && on ? "Tiene que quedar al menos uno encendido" : undefined}>
          <input type="checkbox" checked={on} disabled={bloqueado} onChange={onCambiar} aria-label={`Encender ${texto}`} />
        </label>
        <span style={{ flex: 1, minWidth: 180, fontSize: 14, color: "#111827" }}>{texto}</span>
        <span style={chapa}>{etiqueta}</span>
        {onSubir && <button type="button" style={botonSecundario} disabled={bloqueado} onClick={onSubir} aria-label="Subir un puesto">↑</button>}
        {onBajar && <button type="button" style={botonSecundario} disabled={bloqueado} onClick={onBajar} aria-label="Bajar un puesto">↓</button>}
        <button type="button" style={botonSecundario} onClick={() => setVer((v) => !v)}>
          {ver ? "Cerrar" : esVideo ? "▶ Ver" : "▶ Oír"}
        </button>
        {onBorrar && (
          <button type="button" style={botonPeligro} onClick={onBorrar}>
            🗑️ Borrar
          </button>
        )}
      </div>
      {ver && (esVideo ? <video src={src} controls autoPlay playsInline style={{ width: "100%", maxWidth: 560, borderRadius: 10, background: "#000" }} /> : <Audio fuentes={Array.isArray(src) ? src : [src]} />)}
    </div>
  );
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

function Subir({ hueco, ocupado, onSubir }) {
  const [archivo, setArchivo] = useState(null);
  const [nombre, setNombre] = useState("");
  const [modo, setModo] = useState("sustituir");
  const [conNombre, setConNombre] = useState("no");
  const refInput = useRef(null);
  const esVideo = hueco.tipo !== "frase";
  const id = `hip-subir-${hueco.clave}`;

  async function enviar() {
    const bien = await onSubir(archivo, { nombre: nombre.trim(), conNombre, sustituir: hueco.tipo !== "bloque" && hueco.originales.length > 0 && modo === "sustituir" });
    if (!bien) return;
    setArchivo(null);
    setNombre("");
    if (refInput.current) refInput.current.value = "";
  }

  return (
    <div style={{ ...version, background: "#ecfdf5", borderColor: "#a7f3d0" }}>
      <label style={campo}>
        <span>
          ⬆️ Subir {esVideo ? "vídeo" : "audio"} nuevo{hueco.tipo === "escena" ? ` (máximo ${MAX_SEGUNDOS_ESCENA} segundos)` : ""}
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
          {hueco.tipo !== "bloque" && hueco.originales.length > 0 && (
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
