// Aviso de PEDIDO NUEVO con sirena (ver utils/sirenaPedidos.js).
//   · SirenaAltavozTV: en la pantalla grande. Solo suena, no se ve nada.
//   · SirenaPedidos: franja roja arriba en "Pedidos recibidos" y en el TPV,
//     con el botón para apagarla (vale pulsar en cualquier parte de ella).
// Con un cliente jugando (`jugando`) ni suena ni se ve: sale al terminar.
import { useAvisarJugando, useSirenaPedidos, useSonidoSirena } from "../utils/sirenaPedidos";

const hora = (fecha) => new Date(fecha).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
const MAXIMO = 3;

export function SirenaAltavozTV({ jugando = false }) {
  const { sonando } = useSirenaPedidos({ tv: true });
  useSonidoSirena({ activa: sonando && !jugando, tv: true });
  return null;
}

export default function SirenaPedidos({ jugando = false }) {
  const { pedidos, sonando, apagar } = useSirenaPedidos();
  useAvisarJugando(jugando);
  useSonidoSirena({ activa: sonando && !jugando, tv: false });
  if (!sonando || jugando) return null;

  const n = pedidos.length;
  const todosCambios = n > 0 && pedidos.every((p) => p.modificado);
  const titulo = !n
    ? "PRUEBA DE SIRENA"
    : todosCambios
      ? n > 1 ? `${n} PEDIDOS CAMBIADOS` : "PEDIDO CAMBIADO"
      : n > 1 ? `${n} PEDIDOS NUEVOS` : "PEDIDO NUEVO";

  return (
    <button
      type="button"
      onClick={(e) => {
        e.currentTarget.blur();
        apagar();
      }}
      className="sirena-pedidos"
    >
      <style>{CSS}</style>
      <span className="sirena-luz" aria-hidden="true">🚨</span>
      <span className="sirena-textos" role="alert">
        <strong>{titulo}</strong>
        {n > 0 && (
          <span className="sirena-lista">
            {pedidos.slice(0, MAXIMO).map((p) => (
              <span key={p.id}>
                {p.nombre} · {hora(p.fecha)}
                {p.modificado && !todosCambios ? " · ha cambiado su pedido" : ""}
              </span>
            ))}
            {n > MAXIMO && <span>y {n - MAXIMO} más</span>}
          </span>
        )}
      </span>
      <span className="sirena-boton">🔕 APAGAR SIRENA</span>
    </button>
  );
}

const CSS = `
.sirena-pedidos{position:fixed;left:0;right:0;top:0;width:100%;z-index:2147483000;border:0;margin:0;cursor:pointer;color:#fff;font-family:Inter,Arial,Helvetica,sans-serif;display:flex;align-items:center;justify-content:center;gap:18px;padding:12px 18px;text-align:left;box-shadow:0 6px 24px rgba(0,0,0,.4);animation:sirenaFondo 1.2s ease-in-out infinite}
.sirena-pedidos strong{display:block;font-size:26px;font-weight:900;letter-spacing:.02em;line-height:1.05}
.sirena-luz{font-size:36px}
.sirena-textos{min-width:0}
.sirena-lista{display:flex;flex-wrap:wrap;gap:2px 18px;font-size:16px;font-weight:700}
.sirena-lista>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
.sirena-boton{background:#fff;color:#991b1b;font-size:18px;font-weight:900;padding:12px 22px;border-radius:999px;white-space:nowrap;box-shadow:0 4px 0 rgba(0,0,0,.25)}
.sirena-pedidos:focus-visible .sirena-boton{outline:4px solid #fde047;outline-offset:3px}
@keyframes sirenaFondo{0%,100%{background-color:#b91c1c}50%{background-color:#7f1d1d}}
@media print{.sirena-pedidos{display:none}}
@media (max-width:700px){.sirena-pedidos{flex-wrap:wrap;gap:8px 12px}}
@media (prefers-reduced-motion:reduce){.sirena-pedidos{animation:none;background-color:#b91c1c}}
`;
