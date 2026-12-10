import { Check, Minus, Plus, Send, X } from "lucide-react";

// Recuadro que sale al pulsar "Enviar" si el cliente no lleva alguno de
// los artículos de Novedades (Admin → 🆕 Novedades). Desde aquí puede
// añadir cajas o unidades, enviar el pedido o volver al catálogo para
// seguir pidiendo en todo el surtido.
//
// "productos" es la lista que se calculó al abrir el recuadro: si el
// cliente añade alguno, sigue apareciendo (marcado en verde) para que
// vea lo que acaba de añadir.
export default function RecordatorioNovedades({
  productos,
  quantities,
  t,
  enviando = false,
  precioDe,
  formatearEuros,
  onStep,
  onSet,
  onEnviar,
  onSeguirPidiendo,
  onCerrar,
}) {
  const anadidos = productos.filter((p) => {
    const q = quantities[p.id] || {};
    return Number(q.boxes) > 0 || Number(q.units) > 0;
  }).length;

  return (
    <div style={estilos.overlay}>
      <div style={estilos.panel} role="dialog" aria-modal="true">
        <button type="button" onClick={onCerrar} style={estilos.cerrar} aria-label={t.cancel}>
          <X size={20} />
        </button>

        <div style={estilos.cabecera}>
          <div style={estilos.estrella}>⭐</div>
          <h2 style={estilos.titulo}>{t.novedadesTitulo}</h2>
          <p style={estilos.texto}>{t.novedadesTexto}</p>
        </div>

        <div style={estilos.lista}>
          {productos.map((producto) => {
            const q = quantities[producto.id] || {};
            const cajas = Number(q.boxes) || 0;
            const unidades = Number(q.units) || 0;
            const tiene = cajas > 0 || unidades > 0;
            const precio = precioDe ? precioDe(producto) : null;
            const udsCaja = Number(producto.unidades_caja) > 0 ? Number(producto.unidades_caja) : null;

            return (
              <div
                key={producto.id}
                style={{ ...estilos.articulo, ...(tiene ? estilos.articuloAnadido : null) }}
              >
                <div style={estilos.articuloCabecera}>
                  <div style={estilos.foto}>
                    {producto.image ? (
                      <img src={producto.image} alt="" style={estilos.fotoImg} loading="lazy" />
                    ) : (
                      <span style={{ fontSize: 26 }}>📦</span>
                    )}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={estilos.nombre}>{producto.name}</div>
                    <div style={estilos.detalle}>
                      {precio != null && (
                        <span style={estilos.precio}>
                          {formatearEuros(precio)}
                          {t.perUnit}
                        </span>
                      )}
                      {udsCaja && (
                        <span>
                          {t.boxOf} {udsCaja} {t.unitsShort}
                        </span>
                      )}
                    </div>
                    {tiene && (
                      <div style={estilos.anadidoEtiqueta}>
                        <Check size={14} strokeWidth={3} /> {t.novedadesAnadido}
                      </div>
                    )}
                  </div>
                </div>

                <div style={estilos.cantidades}>
                  <Stepper
                    etiqueta={t.boxes}
                    valor={cajas}
                    onMenos={() => onStep(producto.id, "boxes", -1)}
                    onMas={() => onStep(producto.id, "boxes", 1)}
                    onCambiar={(v) => onSet(producto.id, "boxes", v)}
                  />
                  {producto.permite_unidades ? (
                    <Stepper
                      etiqueta={t.units}
                      valor={unidades}
                      onMenos={() => onStep(producto.id, "units", -1)}
                      onMas={() => onStep(producto.id, "units", 1)}
                      onCambiar={(v) => onSet(producto.id, "units", v)}
                    />
                  ) : (
                    <div style={estilos.soloCajas}>{t.novedadesSoloCajas}</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div style={estilos.acciones}>
          <button
            type="button"
            onClick={onEnviar}
            disabled={enviando}
            style={{ ...estilos.botonEnviar, ...(enviando ? { opacity: 0.6, pointerEvents: "none" } : null) }}
          >
            <Send size={18} />
            {enviando ? "..." : anadidos > 0 ? t.novedadesEnviarConAnadidos : t.novedadesEnviar}
          </button>
          <button type="button" onClick={onSeguirPidiendo} style={estilos.botonSeguir}>
            {t.novedadesSeguir}
          </button>
        </div>
      </div>
    </div>
  );
}

function Stepper({ etiqueta, valor, onMenos, onMas, onCambiar }) {
  return (
    <div style={estilos.stepperFila}>
      <span style={estilos.stepperEtiqueta}>{etiqueta}</span>
      <div style={estilos.stepper}>
        <button type="button" onClick={onMenos} style={estilos.botonMenos} aria-label={`- ${etiqueta}`}>
          <Minus size={18} strokeWidth={3} />
        </button>
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          value={valor > 0 ? String(valor) : ""}
          onChange={(e) => onCambiar(e.target.value.replace(/[^0-9]/g, ""))}
          style={estilos.input}
        />
        <button type="button" onClick={onMas} style={estilos.botonMas} aria-label={`+ ${etiqueta}`}>
          <Plus size={18} strokeWidth={3} />
        </button>
      </div>
    </div>
  );
}

const botonBase = {
  width: 40,
  minWidth: 40,
  height: 40,
  border: "none",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  padding: 0,
  touchAction: "manipulation",
  WebkitTapHighlightColor: "transparent",
};

const estilos = {
  overlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(15,23,42,0.7)",
    zIndex: 1100,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 12,
    boxSizing: "border-box",
  },
  panel: {
    position: "relative",
    width: "100%",
    maxWidth: 480,
    maxHeight: "calc(100dvh - 24px)",
    display: "flex",
    flexDirection: "column",
    background: "#fff",
    borderRadius: 20,
    boxShadow: "0 20px 40px rgba(15,23,42,0.35)",
    overflow: "hidden",
  },
  cerrar: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 36,
    height: 36,
    borderRadius: 999,
    border: "none",
    background: "rgba(255,255,255,0.9)",
    color: "#334155",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    zIndex: 1,
  },
  cabecera: {
    padding: "20px 20px 14px",
    background: "linear-gradient(135deg, #fff7d6 0%, #ffe8a3 100%)",
    textAlign: "center",
    borderBottom: "1px solid #fde68a",
  },
  estrella: { fontSize: 34, lineHeight: 1 },
  titulo: { margin: "8px 0 6px", fontSize: 20, fontWeight: 900, color: "#111a8f" },
  texto: { margin: 0, fontSize: 14, lineHeight: 1.45, color: "#475569" },
  lista: {
    padding: "12px 14px",
    overflowY: "auto",
    WebkitOverflowScrolling: "touch",
    display: "grid",
    gap: 10,
    flex: 1,
    minHeight: 0,
  },
  articulo: {
    border: "2px solid #e2e8f0",
    borderRadius: 14,
    padding: 10,
    display: "grid",
    gap: 10,
    background: "#fff",
  },
  articuloAnadido: { borderColor: "#22c55e", background: "#f0fdf4" },
  articuloCabecera: { display: "flex", gap: 12, alignItems: "center" },
  foto: {
    width: 70,
    height: 70,
    flexShrink: 0,
    borderRadius: 10,
    background: "#f8fafc",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  fotoImg: { width: "100%", height: "100%", objectFit: "contain" },
  nombre: { fontSize: 15, fontWeight: 800, color: "#0f172a", lineHeight: 1.25 },
  detalle: { display: "flex", flexWrap: "wrap", gap: "4px 10px", marginTop: 4, fontSize: 13, color: "#64748b" },
  precio: { fontWeight: 800, color: "#111a8f" },
  anadidoEtiqueta: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
    padding: "2px 8px",
    borderRadius: 999,
    background: "#dcfce7",
    color: "#166534",
    fontSize: 12,
    fontWeight: 800,
  },
  cantidades: { display: "flex", flexWrap: "wrap", gap: 10 },
  stepperFila: { display: "flex", alignItems: "center", gap: 8, flex: "1 1 190px", justifyContent: "space-between" },
  stepperEtiqueta: { fontSize: 14, fontWeight: 800, color: "#334155" },
  stepper: {
    display: "flex",
    alignItems: "stretch",
    border: "1px solid #d1d5db",
    borderRadius: 10,
    overflow: "hidden",
    background: "#fff",
  },
  botonMenos: { ...botonBase, background: "#f1f5f9", color: "#111827" },
  botonMas: { ...botonBase, background: "#dcfce7", color: "#16a34a" },
  input: {
    width: 52,
    border: "none",
    borderLeft: "1px solid #e5e7eb",
    borderRight: "1px solid #e5e7eb",
    textAlign: "center",
    fontSize: 17,
    fontWeight: 800,
    color: "#0f172a",
    outline: "none",
    padding: 0,
  },
  soloCajas: {
    flex: "1 1 190px",
    alignSelf: "center",
    fontSize: 12,
    fontWeight: 700,
    color: "#94a3b8",
  },
  acciones: {
    padding: "12px 14px calc(12px + env(safe-area-inset-bottom))",
    borderTop: "1px solid #e2e8f0",
    display: "grid",
    gap: 8,
    background: "#fff",
  },
  botonEnviar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    width: "100%",
    padding: "14px 16px",
    borderRadius: 12,
    border: "none",
    background: "#16a34a",
    color: "#fff",
    fontWeight: 900,
    fontSize: 16,
    cursor: "pointer",
  },
  botonSeguir: {
    width: "100%",
    padding: "13px 16px",
    borderRadius: 12,
    border: "2px solid #111a8f",
    background: "#fff",
    color: "#111a8f",
    fontWeight: 800,
    fontSize: 15,
    cursor: "pointer",
  },
};
