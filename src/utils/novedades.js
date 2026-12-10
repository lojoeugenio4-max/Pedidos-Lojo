// Novedades: artículos que Cash Lojo quiere vender durante unas fechas.
// Si el cliente envía el pedido sin llevar alguno, se le recuerdan
// (ver components/RecordatorioNovedades.jsx). Tabla en Supabase:
// novedades_pedido (supabase/migracion_novedades.sql).

// Fecha de hoy en hora local (AAAA-MM-DD), para comparar con las
// columnas "date" de Supabase sin líos de zona horaria.
export function hoyLocalISO(fecha = new Date()) {
  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, "0");
  const d = String(fecha.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function sumarDiasISO(fechaISO, dias) {
  const [y, m, d] = String(fechaISO).split("-").map(Number);
  const fecha = new Date(y, (m || 1) - 1, d || 1);
  fecha.setDate(fecha.getDate() + dias);
  return hoyLocalISO(fecha);
}

// "vigente" | "programada" | "caducada" | "pausada"
export function estadoNovedad(novedad, hoy = hoyLocalISO()) {
  if (!novedad?.activo) return "pausada";
  if (novedad.fecha_inicio && novedad.fecha_inicio > hoy) return "programada";
  if (novedad.fecha_fin && novedad.fecha_fin < hoy) return "caducada";
  return "vigente";
}

// Ids (texto) de los artículos en Novedades vigentes hoy, en su orden.
// Si la tabla aún no existe o falla la consulta, devuelve [] y la app
// sigue funcionando igual que antes (sin recordatorio).
export async function cargarNovedadesVigentes(supabase) {
  const hoy = hoyLocalISO();
  try {
    const { data, error } = await supabase
      .from("novedades_pedido")
      .select("articulo_id, orden, created_at")
      .eq("activo", true)
      .lte("fecha_inicio", hoy)
      .gte("fecha_fin", hoy)
      .order("orden", { ascending: true })
      .order("created_at", { ascending: true });

    if (error) {
      console.warn("Novedades no disponibles:", error.message || error);
      return [];
    }

    const vistos = new Set();
    const ids = [];
    (data || []).forEach((fila) => {
      const id = String(fila.articulo_id ?? "").trim();
      if (id && !vistos.has(id)) {
        vistos.add(id);
        ids.push(id);
      }
    });
    return ids;
  } catch (err) {
    console.warn("Novedades no disponibles:", err);
    return [];
  }
}
