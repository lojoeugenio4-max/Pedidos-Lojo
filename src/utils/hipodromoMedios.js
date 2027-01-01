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
export const maxSegundos = (hueco) => hueco.maxSegundos || MAX_SEGUNDOS_ESCENA;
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
      { ...escena("david", "David · Los tres capotazos", "esc_david.mp4"), nota: "El locutor ya va dentro del vídeo." },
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
export const GRUPOS_FRASES = [
  {
    titulo: "🎲 Durante la tirada",
    huecos: [
      momento("tirada", "Empieza una tirada", [["Turno para… [nombre]", "tirada_1"], ["Atención, tira el dado… [nombre]", "tirada_2"], ["Le toca a… [nombre] …a ver qué sale.", "tirada_3a", "tirada_3b"], ["¡Vuelve a la pista… [nombre]", corte(7, 0.16, 1.12)], ["¡Atención, que llega… [nombre]", corte(7, 1.47, 2.67)]]),
      momento("incorpora", "Primera vez que sale a la pista", [["Se incorpora a la carrera un nuevo participante. ¡Mucha suerte para… [nombre]", corte(2, 73.01, 77.37)]]),
      momento("otra", "Otra tirada del mismo cliente", [["¡Y no para! ¡Otra tirada más!", corte(7, 3.01, 5.04)], ["¡Todavía le quedan fuerzas! ¡Allá va otra vez!", corte(7, 5.5, 8.22)]]),
      momento("ultima", "Su última tirada", [["¡Última tirada! ¡A por todas!", corte(7, 8.65, 10.68)]]),
      momento("uno", "Sale un 1", [["Un uno. Avanza una casilla, con calma.", "uno_1"], ["¡Sale el uno! Poquito a poco.", corte(7, 11.25, 13.15)]]),
      momento("dos", "Sale un 2", [["¡Un dos! Paso corto, pero seguro.", corte(7, 13.59, 16.14)]]),
      momento("tres", "Sale un 3", [["¡Un tres! Buen ritmo.", corte(7, 16.6, 18.24)]]),
      momento("cuatro", "Sale un 4", [["¡Un cuatro! ¡Eso es galopar!", corte(7, 18.77, 20.73)]]),
      momento("cinco", "Sale un 5", [["¡Un cinco! ¡Cómo corre!", corte(7, 21.21, 23.05)]]),
      momento("seis", "Sale un 6", [["¡Un seis! ¡Gran tirada!", "seis_1"], ["¡Seis casillas! ¡Qué manera de avanzar!", "seis_2"], ["¡Seis! ¡Esto es volar!", corte(7, 23.55, 25.19)]]),
      momento("seto", "Llega a un seto", [["Se acerca al seto… [nombre]", "seto_1"], ["Seto a la vista. Momento clave.", "seto_2"], ["Silencio en la grada… llega el seto.", corte(8, 0.15, 2.42)]]),
      momento("setoduro", "Llega a un seto difícil", [["¡Ojo, que este seto es de los difíciles!", corte(8, 2.86, 5.11)]]),
      momento("limpio", "Salto limpio", [["¡Salto limpio de… [nombre]", "limpio_1"], ["¡Perfecto! Pasa el seto sin tocarlo.", "limpio_2"], ["¡Vuela por encima!", corte(8, 5.55, 6.67)], ["¡Qué salto! ¡Impecable!", corte(8, 6.89, 8.74)]]),
      momento("tropiezo", "Tropieza", [["Roza el seto… pero sigue adelante.", "tropiezo_1"], ["Por poco… [nombre] …pasa con dificultad.", "tropiezo_2a", "tropiezo_2b"], ["¡Uy, uy, uy! ¡Se salva de milagro!", corte(8, 8.96, 11.02)], ["¡Toca el seto y se tambalea!", corte(8, 11.26, 12.8)]]),
      momento("caida", "Se cae", [["¡Oh, caída de… [nombre] ¡Pierde tres casillas!", "caida_1a", "caida_1b"], ["¡Al suelo! Tendrá que recuperarse.", "caida_2"], ["¡Al suelo! ¡Menudo golpe!", corte(8, 12.98, 14.81)], ["¡Se cae! ¡Arriba, que esto sigue!", corte(8, 15.02, 17.2)]]),
    ],
  },
  {
    titulo: "📈 Clasificación y meta",
    huecos: [
      momento("adelanta", "Adelanta puestos", [["[nombre] …adelanta posiciones.", "adelanta_1"], ["¡Adelantamiento! Gana un puesto.", "adelanta_2"], ["¡Pasa por fuera y gana posiciones!", corte(9, 0.05, 1.89)], ["Sube posiciones, ¡y de qué manera!", corte(2, 77.75, 79.87)]]),
      momento("igual", "Se queda en el mismo puesto", [["Mantiene su puesto. ¡Aquí no se rinde nadie!", corte(9, 6, 9.11)]]),
      momento("top10", "Entra en el Top 10", [["[nombre] …entra en el Top 10.", "top10"]]),
      momento("top5", "Entra en los cinco primeros", [["Entra un caballo nuevo entre los cinco primeros.", corte(2, 65, 67.44)]]),
      momento("podio", "Entra en los tres primeros", [["¡Se mete entre los tres primeros!", corte(9, 2.25, 3.86)]]),
      momento("lider", "Se pone líder", [["¡Cambio en cabeza! Ahora lidera… [nombre]", "lider_1"], ["¡Nuevo líder de la carrera!", "lider_2"], ["Cambio en cabeza. Tenemos nuevo líder en el Grand National.", corte(2, 60.87, 64.5)]]),
      momento("escapa", "El líder saca mucha ventaja", [["Se escapa el líder. Alguien tiene que salir a por él.", corte(2, 57.31, 60.45)]]),
      momento("igualados", "Primero y segundo, muy juntos", [["Van muy igualados en cabeza. Esto se decide por un suspiro.", corte(2, 52.92, 56.95)]]),
      momento("vuelta", "Entra en la segunda vuelta", [["¡Comienza la segunda vuelta!", corte(9, 4.18, 5.72)]]),
      momento("vueltalider", "El líder entra en la segunda vuelta", [["Ya están en la segunda vuelta los primeros caballos. ¡Empieza lo bueno!", corte(2, 68.21, 72.41)]]),
      momento("recta", "Entra en la recta final", [["Le quedan muy pocas casillas a… [nombre]", corte(5, 7.72, 9.78)]]),
      momento("rectalider", "El líder entra en la recta final", [["Señoras y señores, en pie, ya se ve la meta…", corte(5, 0.13, 7.31)]]),
      momento("adios", "Se despide al cliente (sin más tiradas)", [["¡Gran carrera! ¡Le esperamos con el próximo pedido!", corte(9, 9.33, 12.45)], ["Aquí lo dejamos por hoy. ¡Un aplauso para… [nombre]", corte(9, 12.8, 15.7)]]),
      momento("gana", "Alguien gana la carrera", [["¡Tenemos ganador! …el Grand National de Cash Lojo ya tiene dueño.", corte(5, 22.56, 29.65)]]),
    ],
  },
  {
    titulo: "🎬 Antes de cada vídeo",
    huecos: [
      momento("antes:melon", "Antes del Melón", [["¡Cuidado, que por detrás se oye un trote muy corto!…", corte(3, 0.07, 5.45)]]),
      momento("antes:sandias", "Antes de las sandías", [["¿Qué hace el Melón con ese carro? Por ahí viene… [nombre]", corte(12, 0.13, 3.11)]]),
      momento("antes:ria", "Antes de la Ría", [["Mucho movimiento detrás de ese seto…", corte(3, 5.98, 11.77)]]),
      momento("antes:grada", "Antes de los aspersores", [["Y por la pista llega… [nombre]", corte(3, 17.12, 19.14)]]),
      momento("antes:pista", "Antes de la pista que se desvía", [["Y por la pista llega… [nombre]", corte(3, 17.12, 19.14)]]),
      momento("antes:lon", "Antes de Loco Lon", [["Es Loco Lon, y tiene delante a… [nombre]", corte(3, 21.72, 24.49)]]),
      momento("antes:alfombra", "Antes de la alfombra", [["Loco Lon está agachado junto al césped… Y se acerca… [nombre]", corte(12, 3.74, 9.15)]]),
      momento("antes:elias", "Antes de Elías y el seto", [["Veo a Elías junto al seto, quiere echar una mano…", corte(3, 25.09, 29.68)]]),
    ],
  },
  {
    titulo: "🎙️ Después de cada vídeo",
    huecos: [
      ["melon", "del Melón", "¡Eso es trampa, Melón!", 10, 0.11, 1.59],
      ["sandias", "de las sandías", "¡Vaya resbalón con las sandías!", 10, 1.9, 3.77],
      ["ria", "de la Ría", "¡Al agua! El Tacaño se ha salido con la suya.", 10, 4.06, 7.19],
      ["grada", "de los aspersores", "¡Menudo remojón! Así no hay quien corra.", 10, 7.52, 10.19],
      ["pista", "de la pista que se desvía", "¡Lo ha mandado por otro camino! ¡Qué tramposo!", 10, 10.63, 13.57],
      ["elias_pierde", "de que el Tacaño gane a Elías", "¡Bravo, Elías! Esta vez no ha podido ser.", 10, 14.11, 16.88],
      ["lon", "de Loco Lon", "¡Qué susto! Ese Loco Lon no tiene arreglo.", 10, 17.41, 20.41],
      ["alfombra", "de la alfombra", "¡Le ha quitado el suelo de debajo de los pies!", 10, 20.8, 22.94],
      ["elias", "de que Elías suba el seto", "¡Ay, Elías! ¡Que era para abajo!", 10, 23.58, 25.77],
      ["zanahoria", "de la zanahoria", "¡Qué jugada de Jose Luis y Rafa! ¡Vía libre!", 11, 0.15, 3.07],
      ["goleada", "de la goleada", "¡Goleada al Melón! ¡El caballo sigue adelante!", 11, 3.32, 6.3],
      ["valen", "de Valen", "¡Enorme Valen! ¡El Tacaño se queda con las ganas!", 11, 6.55, 9.77],
      ["joaqui", "de El Joaqui", "¡Suena la campana! ¡El Joaqui lo devuelve a la carrera!", 11, 10.24, 13.27],
      ["mijita", "del Mijita y el seto", "¡Qué arte tiene el Mijita! ¡Por debajo y sin tocarlo!", 11, 13.68, 16.87],
      ["mijita_lon", "del Mijita contra Lon", "¡Loco Lon por los aires! ¡Grande, Mijita!", 11, 17.16, 20.04],
      ["elias_pista", "de Elías héroe", "¡Qué valiente Elías! ¡El Tacaño, chorreando!", 11, 20.3, 23.44],
    ].map(([k, t, frase, n, a, b]) => momento(`despues:${k}`, `Después ${t}`, [[frase, corte(n, a, b)]])),
  },
];

// La conexión: lo que suena cuando nadie juega, en este orden. Los puestos 1º a 5º ya están grabados.
const pieza = (clave, titulo, nota, originales = []) => ({ ...momento(`conexion:${clave}`, titulo, originales), nota, sinNombre: true });
export const GRUPOS_CONEXION = [
  {
    titulo: "🎞️ Tráiler de los intermedios",
    huecos: [
      {
        ...escena("trailer", "Tráiler del juego", ""),
        originales: [],
        maxSegundos: 180,
        nota: "Sale a pantalla completa y con su sonido cuando nadie juega: al empezar el intermedio y después cada 5 minutos. Entre uno y otro se ve la carrera y suena la conexión. Si subes varios, se turnan. Si llega un cliente, se corta al momento.",
      },
    ],
  },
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
  if (hueco.tipo === "escena" && segundos > maxSegundos(hueco)) throw new Error(`Dura ${Math.round(segundos)} segundos y puede durar como mucho ${maxSegundos(hueco)}.`);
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
