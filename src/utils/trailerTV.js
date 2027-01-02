// Botón «Tráiler»: lo pone en la TV en el momento y cuenta qué ha pasado de
// verdad. Lo usan «Pedidos recibidos» y Vídeos y audios del Hipódromo.
import { useEffect, useRef, useState } from "react";
import { enviarHipodromo, escucharHipodromo } from "./hipodromoCanal";
import { abrirParaTrailer } from "./pantallaGrande";

const SIN_RESPUESTA_MS = 25000;
// La TV puede estar en otro juego o abriéndose: se le repite hasta que contesta.
const REPETIR_MS = 1500;

const AVISOS = {
  sin: { texto: "⚠️ No hay ningún tráiler encendido. Súbelo o enciéndelo en Promociones → Grand National → Vídeos y audios → Tráiler y conexión.", ok: false },
  ocupada: { texto: "⚠️ Hay un cliente jugando en la pantalla grande. Prueba cuando termine.", ok: false },
  falla: { texto: "⚠️ La TV no ha podido con el vídeo. Vuelve a pulsar y, si se repite, bórralo y súbelo otra vez en MP4.", ok: false },
  nada: { texto: "⚠️ La TV no contesta. Comprueba que la pantalla grande esté abierta en este ordenador y recárgala con F5.", ok: false },
  bloqueada: { texto: "⚠️ El navegador ha bloqueado la ventana de la pantalla grande. Permite las ventanas emergentes para este sitio y vuelve a pulsar.", ok: false },
};

export function usePonerTrailer() {
  const [aviso, setAviso] = useState(null);
  const [esperando, setEsperando] = useState(false);
  const tope = useRef(null);
  const repetir = useRef(null);
  // Solo se hace caso a las respuestas de un botón pulsado aquí.
  const pedido = useRef(false);

  function parar() {
    window.clearTimeout(tope.current);
    window.clearInterval(repetir.current);
  }
  function terminar(resultado) {
    parar();
    pedido.current = false;
    setEsperando(false);
    setAviso(resultado);
  }
  const terminarRef = useRef(terminar);
  terminarRef.current = terminar;

  useEffect(() => {
    const dejar = escucharHipodromo((m) => {
      if (m.tipo !== "trailer-estado" || !pedido.current) return;
      if (m.estado === "bajando") {
        parar();
        tope.current = window.setTimeout(() => terminarRef.current(AVISOS.nada), SIN_RESPUESTA_MS);
        setAviso({ texto: `⏳ La TV está descargando el vídeo${m.pc ? `: ${m.pc} %` : ""}. Saldrá solo al terminar.`, ok: true });
        return;
      }
      terminarRef.current(
        m.estado === "sale"
          ? { texto: m.mudo ? "✅ El tráiler se está viendo en la TV, pero sin sonido: haz clic una vez en la pantalla grande." : "✅ El tráiler está saliendo ahora en la TV.", ok: true }
          : AVISOS[m.estado] || AVISOS.nada
      );
    });
    return () => {
      dejar();
      parar();
    };
  }, []);

  function poner(onAviso) {
    parar();
    setAviso(null);
    if (!abrirParaTrailer(onAviso)) return terminar(AVISOS.bloqueada);
    pedido.current = true;
    setEsperando(true);
    tope.current = window.setTimeout(() => terminarRef.current(AVISOS.nada), SIN_RESPUESTA_MS);
    repetir.current = window.setInterval(() => enviarHipodromo("trailer-ya"), REPETIR_MS);
    window.setTimeout(() => pedido.current && enviarHipodromo("trailer-ya"), 300);
  }

  return { poner, esperando, aviso };
}
