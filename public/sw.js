// v2: red primero, caché solo como respaldo sin conexión. Antes, los
// archivos que no eran la navegación principal (JS, CSS, index.html
// precacheado en la instalación) se servían directamente desde la
// caché sin esperar a la red ("cached || network"), y en el móvil
// instalado en pantalla de inicio (iOS en concreto) las peticiones no
// siempre se detectan como "navigate", así que caían en esa rama y
// se quedaban ancladas para siempre en la versión con la que se
// instaló la app la primera vez, aunque hubiera una nueva desplegada.
// Con red primero en TODO, la app siempre coge lo último si hay
// conexión, y la caché solo entra en juego sin internet.
const CACHE_NAME = "cash-lojo-shell-v2";
const APP_SHELL = ["/logo192.png", "/logo512.png", "/manifest.json"];

// Caché aparte para las fotos de producto (vienen de Supabase Storage,
// no del mismo origen). A diferencia del código de la app (que debe
// verse siempre lo último), una foto de producto casi nunca cambia una
// vez subida: aquí interesa justo lo contrario que arriba, servir
// directamente de caché si ya la teníamos (rapidísimo, sin gastar datos
// móviles) y de paso pedirla a la red para refrescarla por si acaso,
// en vez de esperar a la red primero. Con cientos de fotos en el
// catálogo, esto es lo que más nota un cliente que ya ha entrado antes.
// No se borra en cada despliegue (no se incluye en la limpieza del
// "activate" de abajo), para no perder lo ya descargado al actualizar
// la app.
const IMAGES_CACHE_NAME = "cash-lojo-images-v1";
const MAX_IMAGENES_EN_CACHE = 1200;

function esFotoDeProducto(url) {
  // Los vídeos y audios del hipódromo no son fotos: los carga el navegador
  // directamente (van a trozos y por aquí se cortarían).
  if (url.pathname.includes("/storage/v1/object/public/hipodromo/")) return false;
  return url.hostname.endsWith(".supabase.co") && url.pathname.includes("/storage/v1/object/public/");
}

async function limitarTamanoCache(cacheName, maxEntradas) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntradas) return;
  // Las más antiguas son las primeras en añadirse a la caché; se van
  // borrando hasta volver al límite, para no crecer sin fin.
  const sobrantes = keys.length - maxEntradas;
  for (let i = 0; i < sobrantes; i += 1) {
    await cache.delete(keys[i]);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key !== CACHE_NAME &&
                key !== IMAGES_CACHE_NAME &&
                // Modelo del pedido por foto (lo guarda la propia librería):
                // no se borra al actualizar la app para no volver a bajarlo.
                key !== "transformers-cache"
            )
            .map((key) => caches.delete(key))
        )
      )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);

  // Fotos de producto (Supabase Storage, otro origen): caché primero,
  // refrescando en segundo plano ("stale-while-revalidate").
  if (esFotoDeProducto(url)) {
    event.respondWith(
      caches.open(IMAGES_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(event.request);
        const network = fetch(event.request)
          .then((response) => {
            if (response.ok) {
              cache.put(event.request, response.clone());
              // Comprobar y recortar el tamaño de la caché (cache.keys()
              // recorre TODAS las entradas, hasta 1200) es trabajo de
              // sobra si se hace en cada foto que llega. Justo cuando
              // más fotos llegan a la vez (al abrir el catálogo, con
              // cientos de tarjetas) es cuando más pesa este recorrido,
              // y es lo que más notaba el cliente como bloqueo. Basta
              // con comprobarlo de vez en cuando: el límite es solo
              // para no crecer sin fin, no hace falta vigilarlo al
              // milisegundo.
              if (Math.random() < 0.05) {
                limitarTamanoCache(IMAGES_CACHE_NAME, MAX_IMAGENES_EN_CACHE);
              }
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Vídeos y sonidos (los de la Loca Carrera, p. ej.): que los cargue el
  // navegador directamente, sin pasar por aquí. El navegador los pide a
  // trozos (cabecera Range) y, al pasarlos por el service worker e intentar
  // guardarlos en caché, el vídeo iba a saltos y se quedaba parado.
  if (
    event.request.headers.has("range") ||
    event.request.destination === "video" ||
    event.request.destination === "audio" ||
    /\.(mp4|webm|mov|m4v|mp3|wav|ogg|m4a)$/i.test(url.pathname)
  ) {
    return;
  }

  const esNavegacion = event.request.mode === "navigate";

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        // Solo respuestas completas (200): una parcial (206) no se puede guardar.
        if (response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => {
          if (cached) return cached;
          // Sin conexión y sin nada guardado de esta URL: en una
          // navegación (abrir la app), al menos se intenta servir el
          // index.html que hubiera en caché, para no dejar la pantalla
          // en blanco.
          return esNavegacion ? caches.match("/index.html") : undefined;
        })
      )
  );
});

