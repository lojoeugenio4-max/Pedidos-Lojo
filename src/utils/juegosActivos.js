// QUÉ JUEGOS ESTÁN EN MARCHA y qué se ve en la pantalla grande por defecto.
//
// LA LOCA CARRERA terminó (1 de enero de 2027, ya hay ganador). Con `false` no
// aparece en ningún sitio: ni botón en «Pedidos recibidos», ni en Promociones,
// ni al pasar un QR en caja, ni en la TV, ni en los pedidos de los clientes.
// Los datos no se tocan y sus premios siguen en 🎁 Regalos para entregarlos.
// Para volver a activarla: cambiar `false` por `true`.
export const LOCA_CARRERA_ACTIVA = false;

// Lo que se ve siempre en la pantalla grande si nadie pide otra cosa. Valores:
// "hipodromo", "clasificacion" (Cliente del mes), "bingo" o "sorteo".
export const VISTA_POR_DEFECTO = "hipodromo";

// Si en la TV hay otro juego y pasa este tiempo sin que nadie juegue, vuelve
// sola a la vista por defecto.
export const VUELTA_AUTOMATICA_MS = 5 * 60 * 1000;
