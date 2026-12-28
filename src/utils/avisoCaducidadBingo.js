// Aviso al cliente cuando a su Bingo le quedan menos de 15 días.
// La fecha límite es la individual de su cartón (bingo_cards.fecha_limite).
export const DIAS_AVISO_CADUCIDAD_BINGO = 15;

const ZONA = "Europe/Madrid";
const MS_DIA = 24 * 60 * 60 * 1000;

// Día del calendario en España, como número, para restar días completos sin
// que influya la hora ni el cambio de horario.
function diaCalendario(fecha) {
  const [anio, mes, dia] = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(fecha)
    .split("-")
    .map(Number);
  return Date.UTC(anio, mes - 1, dia) / MS_DIA;
}

// Devuelve null si no hay que avisar (sin fecha, ya caducado o faltan 15 días
// o más). Si hay que avisar: { dias, titulo, detalle, whatsapp }.
export function obtenerAvisoCaducidadBingo(fechaLimite, language = "es", ahora = new Date()) {
  if (!fechaLimite) return null;
  const limite = new Date(fechaLimite);
  if (Number.isNaN(limite.getTime()) || limite.getTime() <= ahora.getTime()) return null;

  const dias = diaCalendario(limite) - diaCalendario(ahora);
  if (dias >= DIAS_AVISO_CADUCIDAD_BINGO) return null;

  const hora = new Intl.DateTimeFormat("es-ES", {
    timeZone: ZONA,
    hour: "2-digit",
    minute: "2-digit",
  }).format(limite);

  if (language === "zh") {
    const fecha = new Intl.DateTimeFormat("zh-CN", { timeZone: ZONA, month: "long", day: "numeric" }).format(limite);
    const titulo =
      dias === 0 ? "您的 Bingo 今天到期！" : dias === 1 ? "您的 Bingo 明天到期！" : `您的 Bingo 还剩 ${dias} 天`;
    const detalle = `截止时间：${fecha} ${hora}。请在此之前到收银台使用您的球，过期作废。`;
    return { dias, titulo, detalle, whatsapp: `⏰ *${titulo}* ${detalle}` };
  }

  const fecha = new Intl.DateTimeFormat("es-ES", { timeZone: ZONA, day: "numeric", month: "long" }).format(limite);
  const titulo =
    dias === 0
      ? "¡Tu Bingo termina HOY!"
      : dias === 1
        ? "¡Tu Bingo termina MAÑANA!"
        : `A tu Bingo le quedan ${dias} días`;
  const detalle = `Termina el ${fecha} a las ${hora}. Juega tus bolas en caja antes o las perderás.`;
  return { dias, titulo, detalle, whatsapp: `⏰ *${titulo}* ${detalle}` };
}
