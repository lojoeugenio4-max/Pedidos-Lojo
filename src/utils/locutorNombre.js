import { supabase } from "../supabaseClient";

// Llama a la función de Supabase "locutor-nombre", que graba con ElevenLabs
// el nombre del cliente para el locutor de la carrera.

async function mensajeDeError(error) {
  try {
    const cuerpo = await error?.context?.json?.();
    if (cuerpo?.error) return cuerpo.error;
  } catch {
    /* sin cuerpo legible */
  }
  return error?.message || "No se pudo grabar el nombre.";
}

async function llamar(body) {
  const { data, error } = await supabase.functions.invoke("locutor-nombre", { body });
  if (error) throw new Error(await mensajeDeError(error));
  if (data?.error && !data?.grabados) throw new Error(data.error);
  return data;
}

// Graba (o regraba si cambió el texto) el nombre de un cliente.
export function grabarNombreLocutor(clienteId) {
  return llamar({ cliente_id: clienteId });
}

// Graba todos los nombres que faltan, por lotes. onProgreso(grabadosHastaAhora, quedan)
export async function grabarNombresPendientes(onProgreso) {
  let total = 0;
  for (let vuelta = 0; vuelta < 100; vuelta += 1) {
    const r = await llamar({ pendientes: true });
    total += r.grabados || 0;
    onProgreso?.(total, r.quedan || 0);
    if (r.error) throw new Error(r.error);
    if (!r.quedan || !r.grabados) break;
  }
  return total;
}

let audioActual = null;
export function escucharNombreLocutor(url) {
  if (!url) return;
  try {
    audioActual?.pause();
  } catch {
    /* nada */
  }
  audioActual = new Audio(url);
  audioActual.play().catch(() => {});
}
