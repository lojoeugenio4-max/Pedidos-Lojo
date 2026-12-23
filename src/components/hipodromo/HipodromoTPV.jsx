// GRAND NATIONAL LOJO · tiradas de un cliente en caja.
//
// Las tiradas salen solas, una detrás de otra, como en la Loca Carrera. El
// BOTÓN ROJO (tecla Espacio) solo se usa para saltar cuando el caballo llega
// a un seto. El servidor saca el dado (hipodromo_tirar_qr), la TV
// mide el salto y el servidor decide lo demás (hipodromo_resolver_salto).
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../../supabaseClient";
import { abrirPantallaGrande, enviarEventoDisplay, tvYaAbierta } from "../../utils/pantallaGrande";
import { enviarHipodromo, escucharHipodromo } from "../../utils/hipodromoCanal";
import { VILLANOS } from "../../utils/hipodromoReglas";

// Si la TV no avisa de que ha terminado (se ha cerrado, p. ej.), se sigue.
const ESPERA_MAX_MS = 240000;
// Pausa antes de la 1ª tirada (la TV tiene que enseñar al cliente) y entre tiradas.
const PRIMERA_MS = 3500;
const ENTRE_MS = 1500;

export function textoPremio(p) {
  const articulo = p?.articulo?.nombre ? `${p.cantidad || 1} ${Number(p.cantidad) === 1 ? (p.formato === "cajas" ? "caja" : "unidad") : p.formato || ""} de ${p.articulo.nombre}`.replace(/\s+/g, " ") : "";
  return [p?.texto, articulo].filter(Boolean).join(" · ") || "Premio";
}

function textoTirada(t) {
  const partes = [`Dado ${t.dado}.`];
  if (t.resultado === "limpio") partes.push("Salto limpio.");
  if (t.resultado === "dificultad") partes.push("Tropieza en el seto, pero pasa.");
  (t.eventos || []).forEach((e) => {
    const v = VILLANOS[e.villano]?.corto || "un villano";
    if (e.tipo === "caida") partes.push("Se cae en el seto.");
    if (e.tipo === "villano") partes.push(e.heroe ? `Le ataca ${v}, pero le salva un héroe.` : `Le ataca ${v}: ${e.casillas} casillas atrás.`);
    if (e.tipo === "mitad") partes.push(`🚩 Premio de la mitad: ${textoPremio(e.premio)}.`);
    if (e.tipo === "regalo")
      partes.push(
        e.clase === "tirada" ? `🎁 +${e.valor} tirada${e.valor === 1 ? "" : "s"}.` : e.clase === "avance" ? `🎁 Avanza hasta la ${e.a}.` : `🎁 Regalo: ${textoPremio(e.premio)}.`
      );
    if (e.tipo === "meta") partes.push("🏆 ¡HA GANADO EL GRAND NATIONAL!");
  });
  if (!t.terminada) partes.push(`Queda en la ${t.hasta}.`);
  return partes.join(" ");
}

export default function HipodromoTPV({ codigo, cliente, onPendientes, onPremio, onOtroJuego, children }) {
  const [pendientes, setPendientes] = useState(Number(cliente.pendientes) || 0);
  const [fase, setFase] = useState("listo"); // listo · tirando · salto · viendo
  const [lineas, setLineas] = useState([]);
  const [premios, setPremios] = useState([]);
  const [error, setError] = useState("");
  const [tvAbierta, setTvAbierta] = useState(tvYaAbierta);
  const tiradaRef = useRef(null);
  const ocupadoRef = useRef(false);
  const pendientesRef = useRef(pendientes);
  const timerRef = useRef(null);
  const accionesRef = useRef({});
  const primeraRef = useRef(true);

  const abrirEnTV = useCallback(() => {
    enviarEventoDisplay("hipodromo", {
      cliente: { id: cliente.cliente_id, nombre: cliente.cliente_nombre, posicion: cliente.posicion, audio: cliente.audio, pendientes: pendientesRef.current, token: `${codigo}-${Date.now()}` },
    });
  }, [cliente, codigo]);

  useEffect(() => {
    abrirEnTV();
    // solo al abrir el juego de este cliente
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codigo]);

  useEffect(() => {
    const t = window.setInterval(() => setTvAbierta(tvYaAbierta()), 1500);
    return () => {
      window.clearInterval(t);
      window.clearTimeout(timerRef.current);
    };
  }, []);

  async function tirar() {
    if (ocupadoRef.current || pendientesRef.current <= 0) return;
    if (!tvYaAbierta()) {
      setTvAbierta(false);
      return;
    }
    ocupadoRef.current = true;
    setFase("tirando");
    setError("");
    const { data, error: err } = await supabase.rpc("hipodromo_tirar_qr", { p_code: codigo });
    if (err || !data?.ok) {
      ocupadoRef.current = false;
      setFase("listo");
      setError(err?.message || data?.mensaje || "No se pudo tirar el dado.");
      return;
    }
    tiradaRef.current = data;
    setFase(data.estado === "salto" ? "salto" : "viendo");
    enviarEventoDisplay("hipodromo-tirada", { tirada: { ...data, token: `${data.id}-${Date.now()}` } });
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => terminar(data.id), ESPERA_MAX_MS);
  }

  // Tiradas automáticas. Se paran si falta la TV o si ha habido un error.
  useEffect(() => {
    if (fase !== "listo" || pendientes <= 0 || !tvAbierta || error) return undefined;
    const t = window.setTimeout(() => {
      primeraRef.current = false;
      accionesRef.current.tirar();
    }, primeraRef.current ? PRIMERA_MS : ENTRE_MS);
    return () => window.clearTimeout(t);
  }, [fase, pendientes, tvAbierta, error, lineas.length]);

  async function resolver(id, resultado) {
    if (tiradaRef.current?.id !== id || tiradaRef.current.estado === "hecha") return;
    setFase("viendo");
    for (let intento = 0; intento < 4; intento += 1) {
      const { data, error: err } = await supabase.rpc("hipodromo_resolver_salto", { p_tirada: id, p_resultado: resultado });
      if (!err && data?.ok) {
        tiradaRef.current = data;
        enviarHipodromo("resuelta", { tirada: data });
        return;
      }
      if (!err) {
        setError(data?.mensaje || "No se pudo guardar el salto.");
        return;
      }
      await new Promise((r) => window.setTimeout(r, 900));
    }
    setError("No se ha podido guardar el salto (sin conexión). Pulsa SEGUIR: la tirada no se pierde.");
  }

  function terminar(id) {
    const t = tiradaRef.current;
    if (!t || t.id !== id) return;
    window.clearTimeout(timerRef.current);
    tiradaRef.current = null;
    ocupadoRef.current = false;
    setFase("listo");
    // Un salto sin resolver sigue siendo una tirada por jugar.
    const quedan = t.terminada ? 0 : (Number(t.pendientes) || 0) + (t.estado === "hecha" ? 0 : 1);
    pendientesRef.current = quedan;
    setPendientes(quedan);
    onPendientes?.(quedan);
    if (t.estado !== "hecha") {
      // Sin esto volvería a salir sola una y otra vez sin nadie delante.
      setError((e) => e || "El salto se ha quedado sin hacer. Pulsa SEGUIR cuando el cliente esté listo.");
      return;
    }
    setLineas((l) => [...l, textoTirada(t)]);
    (t.eventos || []).forEach((e) => {
      if (e.tipo !== "meta" && e.tipo !== "mitad" && !(e.tipo === "regalo" && e.clase === "premio")) return;
      const texto = textoPremio(e.premio);
      const sitio = e.tipo === "meta" ? "🏆 PREMIO FINAL" : e.tipo === "mitad" ? "🚩 Premio de la mitad" : `Casilla ${e.casilla}`;
      setPremios((l) => [...l, `${sitio}: ${texto}`]);
      onPremio?.({ etiqueta: `Grand National · ${sitio}`, texto, clienteNombre: t.cliente_nombre });
    });
  }

  // Una pulsación del botón rojo, venga del teclado o del botón de pantalla:
  // salta. Sin tirada en marcha no hace nada (el dado sale solo).
  function pulsar() {
    if (tiradaRef.current) enviarHipodromo("boton");
  }
  accionesRef.current = { tirar, resolver, terminar, pulsar };

  useEffect(
    () =>
      escucharHipodromo((m) => {
        const a = accionesRef.current;
        if (m.tipo === "salto") a.resolver(m.id, m.resultado);
        if (m.tipo === "fin") a.terminar(m.id);
      }),
    []
  );

  useEffect(() => {
    const esTexto = (el) => ["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName);
    const abajo = (e) => {
      if (e.code !== "Space" || esTexto(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      if (document.activeElement?.tagName === "BUTTON") document.activeElement.blur();
      if (!e.repeat) accionesRef.current.pulsar();
    };
    const arriba = (e) => {
      if (e.code === "Space" && !esTexto(e.target)) e.preventDefault();
    };
    window.addEventListener("keydown", abajo, true);
    window.addEventListener("keyup", arriba, true);
    return () => {
      window.removeEventListener("keydown", abajo, true);
      window.removeEventListener("keyup", arriba, true);
    };
  }, []);

  const jugando = fase !== "listo";
  const texto =
    fase === "salto" ? "¡SALTA! (botón rojo)" : fase === "viendo" ? "Mirad la TV grande" : "El dado sale solo…";

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <p style={estilos.info}>
        El dado sale solo. El cliente mira la TV y solo pulsa el <strong>botón rojo</strong> (tecla Espacio) cuando su caballo llega a un seto,
        para saltar en la zona verde.
      </p>
      {!tvAbierta && (
        <div style={estilos.aviso}>
          📺 La pantalla grande no está abierta.
          <button
            type="button"
            style={estilos.abrir}
            onClick={() => {
              abrirPantallaGrande();
              abrirEnTV();
              setError("");
            }}
          >
            Abrir pantalla grande
          </button>
        </div>
      )}
      {error && <div style={estilos.error}>⚠️ {error}</div>}
      {lineas.length > 0 && (
        <div style={estilos.lineas}>
          {lineas.map((l, i) => (
            <div key={i}>
              {i + 1}. {l}
            </div>
          ))}
        </div>
      )}
      {premios.length > 0 && (
        <div style={estilos.premios}>
          <strong>🎁 Premios a entregar en caja:</strong>
          {premios.map((p, i) => (
            <div key={i}>• {p}</div>
          ))}
        </div>
      )}
      {pendientes > 0 || jugando ? (
        <>
          {error && !jugando ? (
            <button type="button" onClick={tirar} style={estilos.rojo(false)}>
              SEGUIR ›
            </button>
          ) : (
            <button type="button" onClick={pulsar} disabled={fase !== "salto"} style={estilos.rojo(fase !== "salto")}>
              {texto}
            </button>
          )}
          <div style={estilos.quedan}>
            {jugando ? "🏇 En marcha" : `🎲 Le ${pendientes === 1 ? "queda 1 tirada" : `quedan ${pendientes} tiradas`}`}
          </div>
          {onOtroJuego && !jugando && (error || !tvAbierta) && (
            <button type="button" onClick={onOtroJuego} style={estilos.abrir}>
              Jugar antes a otro juego ›
            </button>
          )}
        </>
      ) : (
        children
      )}
    </div>
  );
}

const estilos = {
  info: { margin: 0, fontSize: 17, color: "#374151", lineHeight: 1.4 },
  aviso: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, padding: "12px 14px", borderRadius: 12, background: "#fff7ed", border: "1px solid #fed7aa", color: "#9a3412", fontWeight: 700 },
  abrir: { border: 0, borderRadius: 10, padding: "9px 14px", background: "#9a3412", color: "#fff", fontWeight: 800, cursor: "pointer" },
  error: { padding: "10px 14px", borderRadius: 12, background: "#fef2f2", color: "#991b1b", fontWeight: 700 },
  lineas: { display: "grid", gap: 6, padding: "12px 14px", borderRadius: 12, background: "#f0fdf4", color: "#14532d", fontSize: 16, fontWeight: 600 },
  premios: { display: "grid", gap: 6, padding: "14px 16px", borderRadius: 12, background: "#fef9c3", border: "2px solid #eab308", color: "#713f12", fontSize: 18 },
  rojo: (apagado) => ({
    border: "4px solid #7f1d1d", borderRadius: 999, padding: "26px 20px", fontSize: 28, fontWeight: 900, color: "#fff", letterSpacing: "0.03em",
    background: apagado ? "#9ca3af" : "radial-gradient(circle at 50% 30%, #ff6b5e, #c81e1e)", borderColor: apagado ? "#6b7280" : "#7f1d1d",
    cursor: apagado ? "default" : "pointer", boxShadow: apagado ? "none" : "0 7px 0 #7f1d1d",
  }),
  quedan: { textAlign: "center", fontSize: 18, fontWeight: 800, color: "#0d3324" },
};
