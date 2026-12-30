// GRAND NATIONAL LOJO · vídeos y audios que se pueden cambiar desde
// Admin → Promociones → Grand National → «Vídeos y audios».
//
// Cada hueco (escena, momento del locutor o pieza de la conexión) tiene los
// originales, que están en public/hipodromo, y los que se suban, que van al
// almacén «hipodromo» de Supabase. Las `ref` son las que entiende el juego.
import { supabase } from "../supabaseClient";
import { supabaseStorage } from "../supabaseStorageClient";

const ALMACEN = "hipodromo";
export const MAX_MB = 50;
export const MAX_SEGUNDOS_ESCENA = 60;
const R = "/hipodromo/";

export const urlMedio = (archivo) => supabaseStorage.storage.from(ALMACEN).getPublicUrl(archivo).data.publicUrl;

const escena = (clave, titulo, archivo) => ({ tipo: "escena", clave, titulo, originales: [{ ref: `escena:${clave}`, texto: "Vídeo original", src: R + archivo }] });
export const GRUPOS_ESCENAS = [
  {
    titulo: "😈 Villanos",
    huecos: [
      escena("melon", "El Melón · El empujón", "esc_melon.mp4"),
      escena("sandias", "El Melón · Las sandías", "esc_sandias.mp4"),
      escena("ria", "El Tacaño · La Ría", "esc_ria.mp4"),
      escena("grada", "El Tacaño · Los aspersores", "esc_aspersores.mp4"),
      { ...escena("pista", "El Tacaño · La pista que se desvía", ""), originales: [], nota: "Sube aquí el vídeo. Mientras no haya ninguno encendido, el Tacaño saca siempre los aspersores." },
      escena("elias_pierde", "El Tacaño gana a Elías", "esc_tacano_gana2.mp4"),
      escena("lon", "Loco Lon · El susto", "esc_lon.mp4?v=2"),
      escena("alfombra", "Loco Lon · La alfombra", "esc_alfombra.mp4"),
      escena("elias", "Elías sube el seto", "esc_elias.mp4"),
    ],
  },
  {
    titulo: "🦸 Héroes",
    huecos: [
      escena("joaqui", "El Joaqui · La ambulancia", "esc_joaqui.mp4"),
      escena("zanahoria", "Jose Luis y Rafa · La zanahoria", "esc_zanahoria.mp4"),
      escena("goleada", "Jose Luis y Rafa · La goleada", "esc_goleada.mp4"),
      escena("valen", "Valen · El cortacésped", "esc_valen.mp4"),
      escena("elias_pista", "Elías · Agua para el Tacaño", "esc_elias_heroe.mp4"),
      escena("mijita_lon", "El Mijita · Lon por los aires", "esc_mijita_lon.mp4"),
      escena("rollito", "Valen · El rollito", "esc_rollito.mp4"),
      escena("mijita", "El Mijita · La elevadora", "esc_mijita.mp4"),
    ],
  },
  { titulo: "🏆 Regalo y meta", huecos: [escena("regalo", "Casilla de regalo", "esc_regalo.mp4"), escena("meta", "Cruza la meta", "esc_meta.mp4")] },
];

// Momentos del locutor. src = trozos que suenan seguidos ([nombre] = hueco del nombre).
const loc = (k) => `${R}loc_${k}.mp3`;
const momento = (clave, titulo, frases) => ({
  tipo: "frase",
  clave,
  titulo,
  originales: frases.map(([texto, ...src], i) => ({ ref: `frase:${clave}:${i}`, texto, src: src.map((s) => (s.startsWith("/") ? s : loc(s))) })),
});
const corte = (n, a, b) => `${R}sp_${n}.mp3#t=${a},${b}`;
// Momento que aún no tiene frase grabada: hasta que se suba una, el locutor no lo comenta.
const sinGrabar = (clave, titulo) => ({ ...momento(clave, titulo, []), nota: "Esta escena no trae frase original: sube aquí el audio del locutor. Mientras no haya ninguno, en este momento no comenta nada." });
export const GRUPOS_FRASES = [
  {
    titulo: "🎲 Durante la tirada",
    huecos: [
      momento("tirada", "Empieza una tirada", [["Turno para… [nombre]", "tirada_1"], ["Atención, tira el dado… [nombre]", "tirada_2"], ["Le toca a… [nombre] …a ver qué sale.", "tirada_3a", "tirada_3b"]]),
      momento("uno", "Sale un 1", [["Un uno. Avanza una casilla, con calma.", "uno_1"], ["Solo un uno. Habrá que esperar a la próxima.", "uno_2"]]),
      momento("seis", "Sale un 6", [["¡Un seis! ¡Gran tirada!", "seis_1"], ["¡Seis casillas! ¡Qué manera de avanzar!", "seis_2"]]),
      momento("seto", "Llega a un seto", [["Se acerca al seto… [nombre]", "seto_1"], ["Seto a la vista. Momento clave.", "seto_2"]]),
      momento("limpio", "Salto limpio", [["¡Salto limpio de… [nombre]", "limpio_1"], ["¡Perfecto! Pasa el seto sin tocarlo.", "limpio_2"]]),
      momento("tropiezo", "Tropieza", [["Roza el seto… pero sigue adelante.", "tropiezo_1"], ["Por poco… [nombre] …pasa con dificultad.", "tropiezo_2a", "tropiezo_2b"]]),
      momento("caida", "Se cae", [["¡Oh, caída de… [nombre] ¡Pierde tres casillas!", "caida_1a", "caida_1b"], ["¡Al suelo! Tendrá que recuperarse.", "caida_2"]]),
    ],
  },
  {
    titulo: "📈 Clasificación y meta",
    huecos: [
      momento("adelanta", "Adelanta puestos", [["[nombre] …adelanta posiciones.", "adelanta_1"], ["¡Adelantamiento! Gana un puesto.", "adelanta_2"]]),
      momento("top10", "Entra en el Top 10", [["[nombre] …entra en el Top 10.", "top10"]]),
      momento("lider", "Se pone líder", [["¡Cambio en cabeza! Ahora lidera… [nombre]", "lider_1"], ["¡Nuevo líder de la carrera!", "lider_2"]]),
      momento("gana", "Alguien gana la carrera", [["¡Tenemos ganador! …el Grand National de Cash Lojo ya tiene dueño.", corte(5, 22.56, 29.65)]]),
    ],
  },
  {
    titulo: "🎬 Antes de cada vídeo",
    huecos: [
      momento("antes:melon", "Antes del Melón", [["¡Cuidado, que por detrás se oye un trote muy corto!…", corte(3, 0.07, 5.45)]]),
      sinGrabar("antes:sandias", "Antes de las sandías"),
      momento("antes:ria", "Antes de la Ría", [["Mucho movimiento detrás de ese seto…", corte(3, 5.98, 11.77)]]),
      momento("antes:grada", "Antes de los aspersores", [["El Tacaño está en la grada y tiene algo en la mano…", corte(3, 12.43, 19.14)]]),
      momento("antes:pista", "Antes de la pista que se desvía", [["El Tacaño está en la grada y tiene algo en la mano…", corte(3, 12.43, 19.14)]]),
      momento("antes:lon", "Antes de Loco Lon", [["¡Una sombra negra junto a la pista!…", corte(3, 19.68, 24.49)]]),
      sinGrabar("antes:alfombra", "Antes de la alfombra"),
      momento("antes:elias", "Antes de Elías y el seto", [["Veo a Elías junto al seto, quiere echar una mano…", corte(3, 25.09, 29.68)]]),
      momento("antes:regalo", "Antes del regalo", [["¡Miren al cielo! ¡Algo muy grande está bajando!…", corte(3, 30.33, 35.61)]]),
    ],
  },
  {
    titulo: "🎙️ Después de cada vídeo",
    huecos: [
      ["melon", "del Melón", "¡Qué empujón del Melón!…", 0.05, 11.08],
      ["ria", "de la Ría", "¡Al agua de cabeza!…", 11.64, 20.36],
      ["grada", "de los aspersores", "¡Vaya remojón!…", 21.09, 30.59],
      ["elias_pierde", "de que el Tacaño gane a Elías", "Lo ha intentado Elías, y con qué valor…", 31.18, 42.39],
      ["lon", "de Loco Lon", "¡Menudo susto!…", 43.03, 52.95],
      ["elias", "de que Elías suba el seto", "¡El seto subía en vez de bajar!…", 53.67, 62.93],
      ["zanahoria", "de la zanahoria", "¡Qué jugada de Jose Luis y Rafa!…", 63.6, 72.11],
      ["valen", "de Valen", "¡Enorme Valen!…", 72.62, 82.45],
      ["joaqui", "de El Joaqui", "¡Ahí está el Joaqui! Sirena, frenazo…", 82.79, 92.18],
      ["mijita", "del Mijita y el seto", "¡Arriba el seto!…", 92.69, 101.85],
      ["mijita_lon", "del Mijita contra Lon", "¡Loco Lon por los aires!…", 102.49, 110.86],
      ["elias_pista", "de Elías héroe", "¡Qué valiente Elías!…", 111.44, 121.66],
      ["regalo", "del regalo", "¡Menuda alegría!…", 121.97, 130.32],
    ].flatMap(([k, t, frase, a, b]) => {
      const m = momento(`despues:${k}`, `Después ${t}`, [[frase, corte(4, a, b)]]);
      if (k === "melon") return [m, sinGrabar("despues:sandias", "Después de las sandías")];
      if (k === "grada") return [m, sinGrabar("despues:pista", "Después de la pista que se desvía")];
      if (k === "lon") return [m, sinGrabar("despues:alfombra", "Después de la alfombra")];
      if (k === "zanahoria") return [m, sinGrabar("despues:goleada", "Después de la goleada")];
      return [m];
    }),
  },
];

// La conexión: lo que suena cuando nadie juega, en este orden. Los puestos 1º a 5º ya están grabados.
const pieza = (clave, titulo, nota, originales = []) => ({ ...momento(`conexion:${clave}`, titulo, originales), nota, sinNombre: true });
export const GRUPOS_CONEXION = [
  {
    titulo: "📡 La conexión, por orden",
    huecos: [
      pieza("jingle", "1. El jingle", "Suena al empezar la conexión y también, entero, cada vez que se abre un regalo.", [["Ven a Cash Lojo, que te va a gustar. Llena tu carro, llena tu hogar…", "/hipodromo/con_jingle.mp3"]]),
      pieza("entrada", "2. La entrada", "«Y ahora conectamos con el Grand National de Cash Lojo, para ver cómo va la carrera.»", [["¡Muy buenas a todos y bienvenidos al hipódromo de Cash Lojo! (provisional)", "/hipodromo/con_entrada.mp3"]]),
      pieza("diez", "3. Del 6º al 10º", "Los cinco primeros ya se dicen solos. Este audio suena después, y detrás el juego dice los nombres del sexto al décimo. Hasta que lo subas, esos cinco solo salen en pantalla."),
      pieza("explicacion", "4. Cómo se juega y los regalos", "Un solo audio con todo: el pedido, el dado, el botón rojo en el seto y las casillas de regalo, en ese orden, para que cuadre con lo que se ve.", [
        ["Haga su pedido… el dado… los setos… las casillas moradas (provisional)", ...["pedido", "dado", "seto", "regalos"].map((k) => `/hipodromo/con_${k}.mp3`)],
      ]),
    ],
  },
];

// Sonidos de fondo. Se pueden apagar del todo; si se sube uno, suena el último en vez del original.
const sonido = (clave, titulo, nota) => ({ ...momento(`sonido:${clave}`, titulo, [["Sonido del juego", `/hipodromo/son_${clave}.mp3`]]), nota, sinNombre: true, apagable: true });
export const GRUPOS_SONIDOS = [
  {
    titulo: "🔊 Sonidos de fondo",
    huecos: [
      sonido("grada", "La grada animando", "Se repite sin parar y baja sola cuando habla el locutor, con el jingle y con los vídeos. Mejor de 20 segundos o más."),
      sonido("galope", "Los caballos galopando", "Se repite mientras se ve a los caballos correr."),
      sonido("ay", "El «¡ay!» de la grada", "Suena una vez cuando se cae un caballo. Mejor de 2 o 3 segundos."),
    ],
  },
];

// ---------- Supabase ----------
const falta = (m) => (/schema cache|does not exist|Could not find/i.test(m) ? "Falta ejecutar migracion_hipodromo_medios.sql en Supabase." : m);
async function rpc(nombre, args) {
  const { data, error } = await supabase.rpc(nombre, args);
  if (error) throw new Error(falta(error.message));
  return data;
}
export const hayClave = () => rpc("hipodromo_medios_hay_clave");
export const entrar = (clave) => rpc("hipodromo_medios_entrar", { p_clave: clave });
export const ponerClave = (actual, nueva) => rpc("hipodromo_medios_poner_clave", { p_actual: actual, p_nueva: nueva });
export const encender = (clave, { id = null, ref = null }, activo) => rpc("hipodromo_medios_encender", { p_clave: clave, p_id: id, p_ref: ref, p_activo: activo });

export async function listarMedios() {
  const [d, x] = await Promise.all([rpc("hipodromo_medios_lista"), rpc("hipodromo_medios_extra_lista").catch(() => null)]);
  const nombres = x?.nombres || {};
  const quitados = x?.quitados || [];
  return {
    medios: (d?.medios || []).map((m) => ({ ...m, nombre: nombres[m.id] || m.nombre, url: urlMedio(m.archivo) })),
    // Un original quitado no sale nunca en la TV.
    apagados: [...new Set([...(d?.apagados || []), ...quitados])],
    quitados,
    nombres,
  };
}

// ---------- Nombres y originales quitados (migracion_hipodromo_nombres.sql) ----------
async function rpcExtra(nombre, args) {
  try {
    return await rpc(nombre, args);
  } catch (e) {
    throw new Error(/^Falta ejecutar/.test(e.message) ? "Falta ejecutar migracion_hipodromo_nombres.sql en Supabase." : e.message);
  }
}
export const renombrar = (clave, ref, nombre) => rpcExtra("hipodromo_medios_renombrar", { p_clave: clave, p_ref: String(ref), p_nombre: nombre });
export const quitarOriginal = (clave, ref, quitado = true) => rpcExtra("hipodromo_medios_quitar_original", { p_clave: clave, p_ref: ref, p_quitado: quitado });

// Todos los vídeos originales, con el archivo de GitHub de cada uno.
export const ORIGINALES_VIDEO = GRUPOS_ESCENAS.flatMap((g) => g.huecos.flatMap((h) => h.originales.map((o) => ({ ...o, titulo: h.titulo, archivo: `public${o.src.replace(/\?.*$/, "")}` }))));

// ¿Queda en la web algún original ya borrado en el ADMIN? (si no está en GitHub, la web no contesta con un vídeo)
export async function quedanOriginales(quitados) {
  const estan = await Promise.all(
    ORIGINALES_VIDEO.filter((o) => quitados.includes(o.ref)).map(async (o) => {
      try {
        const r = await fetch(o.src, { method: "HEAD", cache: "no-store" });
        return r.ok && /^video\//.test(r.headers.get("content-type") || "");
      } catch {
        return false;
      }
    })
  );
  return estan.includes(true);
}

// Borra de GitHub todos los originales borrados en el ADMIN (función «borrar-originales» de Supabase).
export async function borrarDeGithub(clave) {
  const { data, error } = await supabase.functions.invoke("borrar-originales", { body: { clave } });
  if (error) throw new Error("El original ya no sale en la TV, pero falta poner la función «borrar-originales» en Supabase para borrarlo de GitHub.");
  if (data?.error) throw new Error(data.error);
  return data?.borrados || [];
}

// Día y hora en que se subió (va en el nombre del archivo).
export function fechaSubida(archivo) {
  const t = Number(/_(\d{13})\.\w+$/.exec(archivo || "")?.[1]);
  return t ? new Date(t).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
}

// Comprueba que el navegador puede con el archivo. Devuelve los segundos.
export function medir(archivo, esVideo) {
  return new Promise((ok, mal) => {
    const el = document.createElement(esVideo ? "video" : "audio");
    const url = URL.createObjectURL(archivo);
    const fin = (f, x) => {
      window.clearTimeout(tope);
      URL.revokeObjectURL(url);
      f(x);
    };
    const error = () =>
      fin(mal, new Error(esVideo ? "Este vídeo no se puede ver en el navegador. Guárdalo como MP4 (H.264) y vuelve a probar." : "Este audio no se puede oír en el navegador. Guárdalo como MP3 y vuelve a probar."));
    const tope = window.setTimeout(error, 15000);
    el.onerror = error;
    // Un MP4 en un formato que no se ve carga igual, pero sin imagen.
    el.onloadeddata = () => (esVideo && !el.videoWidth ? error() : fin(ok, el.duration || 0));
    el.preload = "auto";
    el.muted = true;
    el.src = url;
  });
}

export async function subirMedio(clave, hueco, archivo, { nombre, conNombre = "no", orden = 100, sustituir = false }) {
  const esVideo = hueco.tipo !== "frase";
  if (!archivo.type.startsWith(esVideo ? "video/" : "audio/")) throw new Error(esVideo ? "Elige un archivo de vídeo (MP4)." : "Elige un archivo de audio (MP3).");
  if (archivo.size > MAX_MB * 1024 * 1024) throw new Error(`Pesa ${Math.round(archivo.size / 1048576)} MB y el máximo son ${MAX_MB} MB.`);
  const segundos = await medir(archivo, esVideo);
  if (hueco.tipo === "escena" && segundos > MAX_SEGUNDOS_ESCENA) throw new Error(`Dura ${Math.round(segundos)} segundos y una escena puede durar como mucho ${MAX_SEGUNDOS_ESCENA}.`);
  const ext = (archivo.name.split(".").pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "") || (esVideo ? "mp4" : "mp3");
  // Nombre siempre distinto: así la TV nunca enseña uno viejo guardado.
  const ruta = `${hueco.tipo}_${hueco.clave.replace(/[^a-z0-9_]/g, "_")}_${Date.now()}.${ext}`;
  await rpc("hipodromo_medios_permiso", { p_clave: clave, p_archivo: ruta });
  const { error } = await supabaseStorage.storage.from(ALMACEN).upload(ruta, archivo, { contentType: archivo.type, cacheControl: "31536000" });
  if (error) throw new Error(`No se ha podido subir: ${error.message}`);
  await rpc("hipodromo_medios_anadir", {
    p_clave: clave,
    p_datos: { tipo: hueco.tipo, clave: hueco.clave, nombre: nombre || archivo.name.replace(/\.[^.]+$/, ""), archivo: ruta, con_nombre: conNombre, orden },
    p_sustituir: sustituir,
    p_originales: hueco.originales.map((o) => o.ref),
  });
}

export async function borrarMedio(clave, hueco, id) {
  const archivo = await rpc("hipodromo_medios_borrar", { p_clave: clave, p_id: id, p_originales: hueco.originales.map((o) => o.ref) });
  if (!archivo) return;
  const { error } = await supabaseStorage.storage.from(ALMACEN).remove([archivo]);
  if (error) console.warn("Hipódromo: el archivo no se pudo borrar del almacén:", error);
}
