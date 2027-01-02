// GRAND NATIONAL LOJO · hipódromo en la TV grande.
//
// Se abre desde «Pedidos recibidos» → «🏇 Hipódromo» y se queda en pantalla
// entre cliente y cliente, con el speaker en marcha. El juego está en
// public/hipodromo/juego.html; aquí se le pasan los datos reales:
//   · cada 15 s, la clasificación, las casillas y la dificultad de la barra;
//   · `cliente`: quién está jugando (null = nadie, circuito y speaker);
//   · `tirada`: el dado que ha sacado el servidor (hipodromo_tirar_qr).
// Lo que pasa en la tirada (botón, salto, fin) va por utils/hipodromoCanal.js.
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../../supabaseClient";
import { urlFotoArticulo } from "../../admin/lojopolyEstilos";
import { RUTA_JUEGO } from "../../utils/hipodromoReglas";
import { listarMedios } from "../../utils/hipodromoMedios";
import { enviarHipodromo, escucharHipodromo } from "../../utils/hipodromoCanal";

const REFRESCO_MS = 15000;
const REFRESCO_MEDIOS_MS = 60000;
// Tiradas ya enseñadas: al volver a abrirse el hipódromo no se repite la última.
const yaMandadas = new Set();

// Las fotos se guardan como nombre de archivo: el juego necesita la dirección entera.
function conFotos(tirada) {
  return {
    ...tirada,
    eventos: (tirada.eventos || []).map((e) =>
      e.premio?.articulo?.foto
        ? { ...e, premio: { ...e.premio, articulo: { ...e.premio.articulo, foto: urlFotoArticulo(e.premio.articulo.foto) } } }
        : e
    ),
  };
}

export default function HipodromoTV({ cliente = null, tirada = null }) {
  const iframeRef = useRef(null);
  const listoRef = useRef(false);
  const datosRef = useRef(null);
  const mediosRef = useRef(null);
  const clienteRef = useRef(cliente);
  const tiradaRef = useRef(tirada);
  clienteRef.current = cliente;
  tiradaRef.current = tirada;
  const [aviso, setAviso] = useState("");

  const mandar = useCallback((tipo, datos) => {
    if (!listoRef.current) return;
    iframeRef.current?.contentWindow?.postMessage({ tipo, ...datos }, window.location.origin);
  }, []);

  const mandarCliente = useCallback(() => {
    const c = clienteRef.current;
    mandar("hip-cliente", { cliente: c, pendientes: Number(c?.pendientes) || 0 });
  }, [mandar]);

  const mandarTirada = useCallback(() => {
    const t = tiradaRef.current;
    if (!listoRef.current || !t?.token || yaMandadas.has(t.token)) return;
    yaMandadas.add(t.token);
    mandar("hip-tirada", { tirada: conFotos(t) });
  }, [mandar]);

  const refrescar = useCallback(async () => {
    const { data, error } = await supabase.rpc("hipodromo_tv_datos");
    if (error) {
      console.warn("Hipódromo TV:", error);
      if (!datosRef.current) setAviso("No se han podido cargar los datos del hipódromo.");
      return;
    }
    // Vídeos apagados en «Villanos y héroes»: tampoco salen en la carrera de exhibición.
    if (data?.edicion?.id) {
      const { data: ed } = await supabase.from("hipodromo_ediciones").select("escenas_apagadas").eq("id", data.edicion.id).maybeSingle();
      data.edicion.escenas_apagadas = ed?.escenas_apagadas || [];
    }
    datosRef.current = data;
    setAviso(data ? "" : "El Grand National todavía no está creado en el Admin.");
    if (data) mandar("hip-datos", { datos: data });
  }, [mandar]);

  // Vídeos y audios subidos en el Admin. Si falla, se juega con los originales.
  const refrescarMedios = useCallback(async () => {
    try {
      mediosRef.current = await listarMedios();
      mandar("hip-medios", { medios: mediosRef.current });
    } catch (err) {
      console.warn("Hipódromo TV: no se pudieron leer los vídeos y audios:", err);
    }
  }, [mandar]);
  useEffect(() => {
    refrescarMedios();
    const t = window.setInterval(refrescarMedios, REFRESCO_MEDIOS_MS);
    return () => window.clearInterval(t);
  }, [refrescarMedios]);

  useEffect(() => {
    refrescar();
    const intervalo = window.setInterval(refrescar, REFRESCO_MS);
    function alMensaje(e) {
      if (e.origin !== window.location.origin || e.source !== iframeRef.current?.contentWindow) return;
      const m = e.data || {};
      if (m.tipo === "hip-listo") {
        listoRef.current = true;
        if (mediosRef.current) mandar("hip-medios", { medios: mediosRef.current });
        if (datosRef.current) mandar("hip-datos", { datos: datosRef.current });
        mandarCliente();
        mandarTirada();
      }
      if (m.tipo === "hip-boton") enviarHipodromo("boton-tv");
      if (m.tipo === "hip-trailer-estado") enviarHipodromo("trailer-estado", { estado: m.estado, mudo: m.mudo, pc: m.pc });
      if (m.tipo === "hip-salto") enviarHipodromo("salto", { id: m.id, resultado: m.resultado });
      if (m.tipo === "hip-fin") {
        enviarHipodromo("fin", { id: m.id });
        refrescar();
      }
    }
    window.addEventListener("message", alMensaje);
    const dejar = escucharHipodromo((m) => {
      if (m.tipo === "boton") mandar("hip-boton");
      // Botón «Ponerlo ahora en la TV» del Admin: primero se lee lo último subido.
      if (m.tipo === "trailer-ya") refrescarMedios().then(() => mandar("hip-trailer"));
      if (m.tipo === "resuelta") mandar("hip-resuelta", { tirada: conFotos(m.tirada) });
    });
    return () => {
      window.clearInterval(intervalo);
      window.removeEventListener("message", alMensaje);
      dejar();
    };
  }, [mandar, mandarCliente, mandarTirada, refrescar, refrescarMedios]);

  useEffect(() => {
    mandarCliente();
  }, [cliente?.token, mandarCliente]);

  useEffect(() => {
    mandarTirada();
  }, [tirada?.token, mandarTirada]);

  // El botón rojo es la tecla Espacio: si la ventana de la TV tiene el foco,
  // que lo reciba el juego.
  useEffect(() => {
    const alTecla = (e) => {
      if (e.code !== "Space") return;
      e.preventDefault();
      if (!e.repeat) {
        mandar("hip-boton");
        enviarHipodromo("boton-tv");
      }
    };
    window.addEventListener("keydown", alTecla);
    return () => window.removeEventListener("keydown", alTecla);
  }, [mandar]);

  return (
    <main style={estilos.pagina}>
      <iframe ref={iframeRef} title="Grand National Lojo" src={`${RUTA_JUEGO}?tv=1`} style={estilos.iframe} allow="autoplay" />
      {aviso && <div style={estilos.aviso}>{aviso}</div>}
    </main>
  );
}

const estilos = {
  pagina: { position: "fixed", inset: 0, background: "#000", overflow: "hidden" },
  iframe: { position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, display: "block" },
  aviso: {
    position: "absolute", left: "50%", bottom: "3vh", transform: "translateX(-50%)", padding: "1vh 2vw", borderRadius: 12,
    background: "rgba(0,0,0,.75)", color: "#fff", font: "700 2.4vh system-ui, sans-serif",
  },
};
