import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync, createPortal } from "react-dom";
import {
  ShoppingCart,
  Trash2,
  Send,
  Search,
  ChevronDown,
  Check,
  X,
  Star,
  Grid3X3,
  Download,
  Share,
  ArrowUp,
  Plus,
  Minus,
  Mic,
  Camera,
} from "lucide-react";
import BuscarPorFoto from "./components/BuscarPorFoto";
import EscanerEan from "./components/EscanerEan";
import { buscarPorEanDetalle, motivoNoDisponible } from "./utils/buscarPorEan";
import { precargarBusquedaPorFoto } from "./utils/buscarPorFoto";
import { supabase } from "./supabaseClient";
import { supabaseStorage } from "./supabaseStorageClient";
import StorePage from "./pages/StorePage";
import DisplayPage from "./pages/DisplayPage";
import BingoDemo from "./pages/bingo/BingoDemo";
import BingoShow from "./pages/bingo/BingoShow";
import BingoCard from "./components/bingo/BingoCard";
import BingoDrum from "./components/bingo/BingoDrum";
import CelebracionPremio from "./components/sorteo/CelebracionPremio";
import SorteoDirecto from "./components/sorteo/SorteoDirecto";
import AvisoSorteo from "./components/sorteo/AvisoSorteo";
import MisNumerosSorteo from "./components/sorteo/MisNumerosSorteo";
import { AvisoUltimoGanador, ListaGanadoresSorteo, useGanadoresSorteo } from "./components/sorteo/GanadoresSorteo";
import LojoPolyJuego from "./components/lojopoly/LojoPolyJuego";
import CarreraClienteMes from "./components/clienteMes/CarreraClienteMes";
import { LOCA_CARRERA_ACTIVA } from "./utils/juegosActivos";
import PremioClienteMes from "./components/clienteMes/PremioClienteMes";
import RecordatorioNovedades from "./components/RecordatorioNovedades";
import { cargarNovedadesVigentes } from "./utils/novedades";
import {
  faltanArticulosClienteMes,
  puntosConTurboClienteMes,
  puntosPedidoClienteMes,
  textoDiaPreparacion,
  useClasificacionClienteMes,
} from "./utils/clienteMes";
import { useSorteoDirecto } from "./utils/sorteoDirecto";
import { desbloquearAudioSorteo } from "./utils/sorteoSound";
import logoLojo from "./assets/logo-lojo.jpg";
import {
  construirTextoPedidoWhatsApp,
  construirUrlWhatsapp,
  abrirUrlWhatsapp,
} from "./utils/whatsappPedido";
import { obtenerAvisoCaducidadBingo } from "./utils/avisoCaducidadBingo";
import { calcularVentanaPedido, pedidoEstaExportado } from "./utils/pedidoEdicion";
import {
  cargarUbicacionesPorArticulo,
  compararPorUbicacion,
} from "./utils/ordenUbicacionPedido";
import { crearIndiceBusqueda, crearBuscador } from "./utils/busquedaTolerante";

const WHATSAPP_NUMBER = "34670716744";
const ORDER_STORAGE_KEY = "cash-lojo-pedido";

// El carrito se guarda por cliente (según el token de su enlace personal),
// no en una única clave global. Antes, si en el mismo navegador/dispositivo
// se probaban dos clientes distintos (dos enlaces personales seguidos),
// el carrito de uno se colaba en el del otro al recargar, porque ambos
// leían y escribían la misma clave de localStorage.
function obtenerClaveOrderStorage(clienteToken) {
  return `${ORDER_STORAGE_KEY}:${clienteToken || "sin-cliente"}`;
}

// Antes de esto, cada llamada a Supabase entre el toque de "Enviar" y la
// apertura de WhatsApp (comprobar nombre, Ruleta, Bingo, Sorteo, QR común,
// guardar el pedido actual) podía quedarse esperando sin límite si el
// cliente tenía mala cobertura en la tienda. El código nunca fallaba NI
// terminaba: el .catch() de cada llamada nunca llegaba a dispararse porque
// la promesa nunca se resolvía ni se rechazaba, así que jamás se alcanzaba
// la línea que abre WhatsApp y el botón se quedaba en "Enviando..." para
// siempre, sin ningún aviso. Este helper obliga a que cualquier llamada de
// red "decida" en como mucho LIMITE_MS: si no lo hace, se trata igual que
// cualquier otro fallo ya contemplado (se registra y se continúa, sin
// bloquear el envío del pedido por WhatsApp).
function conLimiteDeTiempo(promesa, limiteMs = 7000) {
  return Promise.race([
    Promise.resolve(promesa),
    new Promise((_, reject) =>
      setTimeout(
        () => reject(new Error(`Tiempo de espera agotado (${limiteMs}ms) esperando respuesta del servidor`)),
        limiteMs
      )
    ),
  ]);
}

// ---------- Guardado del pedido para «Pedidos recibidos» ----------
// Antes el pedido se guardaba en segundo plano justo cuando el cliente pulsaba
// el botón de WhatsApp: al saltar a WhatsApp el móvil congelaba la app y, a
// veces, el pedido llegaba por WhatsApp (y su QR existía) pero nunca aparecía
// en «Pedidos recibidos». Ahora se guarda ANTES de abrir WhatsApp, con varios
// intentos, y si aun así no se puede, se queda apuntado en el móvil y se vuelve
// a intentar solo (al abrir la app y al recuperar la conexión).
const CLAVE_PEDIDOS_SIN_GUARDAR = "cash-lojo-pedidos-sin-guardar";

function leerPedidosSinGuardar() {
  try {
    const lista = JSON.parse(localStorage.getItem(CLAVE_PEDIDOS_SIN_GUARDAR) || "[]");
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
}

function escribirPedidosSinGuardar(lista) {
  try {
    if (lista.length) localStorage.setItem(CLAVE_PEDIDOS_SIN_GUARDAR, JSON.stringify(lista));
    else localStorage.removeItem(CLAVE_PEDIDOS_SIN_GUARDAR);
  } catch {
    // sin almacenamiento en el móvil: no se puede apuntar
  }
}

function apuntarPedidoSinGuardar(pedidoId, movimientos) {
  const lista = leerPedidosSinGuardar().filter((p) => p.pedidoId !== pedidoId);
  lista.push({ pedidoId, movimientos, apuntadoAt: new Date().toISOString() });
  escribirPedidosSinGuardar(lista);
}

function quitarPedidoSinGuardar(pedidoId) {
  const lista = leerPedidosSinGuardar();
  if (lista.some((p) => p.pedidoId === pedidoId)) escribirPedidosSinGuardar(lista.filter((p) => p.pedidoId !== pedidoId));
}

// Sustituye las líneas del pedido (si es una modificación, quita las de antes).
// Hacerlo dos veces deja lo mismo, así que se puede reintentar sin miedo.
async function escribirMovimientosPedido(pedidoId, movimientos) {
  const { error: borrarError } = await supabase.from("estadisticas_movimientos").delete().eq("pedido_id", pedidoId);
  if (borrarError) throw borrarError;
  if (!movimientos.length) return;
  const { error: movimientosError } = await supabase.from("estadisticas_movimientos").insert(movimientos);
  if (movimientosError) throw movimientosError;
}

const esperaMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 3 intentos (unos 15 s como mucho). Si no se puede, se apunta para después.
async function guardarMovimientosConReintentos(pedidoId, movimientos, { apuntarSiFalla = true } = {}) {
  for (let intento = 1; intento <= 3; intento += 1) {
    try {
      await conLimiteDeTiempo(escribirMovimientosPedido(pedidoId, movimientos), 4500);
      quitarPedidoSinGuardar(pedidoId);
      return true;
    } catch (error) {
      console.warn(`No se pudo guardar el pedido (intento ${intento} de 3):`, error);
      if (intento < 3) await esperaMs(600 * intento);
    }
  }
  if (apuntarSiFalla) apuntarPedidoSinGuardar(pedidoId, movimientos);
  return false;
}

let reintentandoPedidos = false;
async function reintentarPedidosSinGuardar() {
  if (reintentandoPedidos) return;
  const lista = leerPedidosSinGuardar();
  if (!lista.length) return;
  reintentandoPedidos = true;
  try {
    for (const p of lista) {
      try {
        await conLimiteDeTiempo(escribirMovimientosPedido(p.pedidoId, p.movimientos || []), 8000);
        quitarPedidoSinGuardar(p.pedidoId);
      } catch (error) {
        console.warn("Pedido apuntado aún sin guardar, se reintentará:", p.pedidoId, error);
      }
    }
  } finally {
    reintentandoPedidos = false;
  }
}

const LANGUAGE_STORAGE_KEY = "cash-lojo-language";
const APP_INSTALLED_STORAGE_KEY = "cash-lojo-app-instalada";
const ORDER_STORAGE_VERSION = 3;
// Cuando el cliente elige "Hacer un pedido nuevo" en vez de modificar el
// pedido ya enviado, guardamos aquí el identificador (pedido_stats_id) de
// ESE pedido concreto que decidió dejar de lado. Así, si recarga la
// página antes de enviar el pedido nuevo, no se le vuelve a mostrar el
// aviso ni se le recarga el pedido anterior desde Supabase: solo se
// ignora ese pedido en particular, cualquier otro pedido previo distinto
// sigue avisando con normalidad.
const PEDIDO_IGNORADO_STORAGE_KEY = "cash-lojo-pedido-ignorado";

function obtenerClavePedidoIgnorado(clienteToken) {
  return `${PEDIDO_IGNORADO_STORAGE_KEY}:${clienteToken || "sin-cliente"}`;
}

// "¿Hay artículos en la cesta?" mirando directamente las cantidades
// guardadas (quantities), NO el catálogo de productos ya cargado y
// emparejado (eso es lo que hace orderedItems). Comprobarlo contra
// orderedItems fallaba justo al reabrir la app con un pedido previo: en
// ese momento el catálogo (productos) puede todavía no haber terminado de
// cargarse desde Supabase, así que orderedItems.length daba 0 aunque las
// cantidades del pedido ya estuvieran guardadas, y el aviso de "pedido
// enviado, ¿modificar o empezar uno nuevo?" no llegaba a mostrarse nunca.
function hayCantidadesConArticulos(quantitiesObj) {
  return Object.values(quantitiesObj || {}).some(
    (cantidad) =>
      Number(cantidad?.boxes || 0) > 0 ||
      Number(cantidad?.units || 0) > 0 ||
      Boolean((cantidad?.notes || "").trim())
  );
}

function leerPedidoIgnorado(clienteToken) {
  try {
    return localStorage.getItem(obtenerClavePedidoIgnorado(clienteToken)) || null;
  } catch (error) {
    return null;
  }
}

function guardarPedidoIgnorado(clienteToken, pedidoStatsId) {
  try {
    if (pedidoStatsId) {
      localStorage.setItem(obtenerClavePedidoIgnorado(clienteToken), pedidoStatsId);
    } else {
      localStorage.removeItem(obtenerClavePedidoIgnorado(clienteToken));
    }
  } catch (error) {
    console.warn("No se pudo guardar el pedido ignorado:", error);
  }
}

function readSavedOrder(clienteToken) {
  try {
    const saved = localStorage.getItem(obtenerClaveOrderStorage(clienteToken));
    if (!saved) return {};

    const parsed = JSON.parse(saved);
    return {
      quantities: parsed?.quantities && typeof parsed.quantities === "object" ? parsed.quantities : {},
      customerName: typeof parsed?.customerName === "string" ? parsed.customerName : "",
      notes: typeof parsed?.notes === "string" ? parsed.notes : "",
      // A partir de la versión 2: si el pedido ya se envió por WhatsApp,
      // guardamos cuándo y hasta cuándo se puede seguir modificando, para
      // poder ofrecer al cliente reabrirlo y editarlo en vez de obligarle
      // a empezar uno nuevo.
      enviadoEn: typeof parsed?.enviadoEn === "string" ? parsed.enviadoEn : null,
      fechaLimiteEdicion:
        typeof parsed?.fechaLimiteEdicion === "string" ? parsed.fechaLimiteEdicion : null,
      // A partir de la versión 3: identificador estable del pedido para
      // Estadísticas. Se reutiliza en cada modificación para que el
      // pedido editado sustituya al anterior en vez de aparecer como uno
      // nuevo.
      pedidoStatsId: typeof parsed?.pedidoStatsId === "string" ? parsed.pedidoStatsId : null,
    };
  } catch (error) {
    console.warn("No se pudo recuperar el pedido guardado:", error);
    return {};
  }
}

function savePendingOrder({
  clienteToken,
  quantities,
  customerName,
  notes,
  enviadoEn,
  fechaLimiteEdicion,
  pedidoStatsId,
}) {
  try {
    localStorage.setItem(
      obtenerClaveOrderStorage(clienteToken),
      JSON.stringify({
        version: ORDER_STORAGE_VERSION,
        updatedAt: new Date().toISOString(),
        quantities,
        customerName,
        notes,
        enviadoEn: enviadoEn || null,
        fechaLimiteEdicion: fechaLimiteEdicion || null,
        pedidoStatsId: pedidoStatsId || null,
      })
    );
  } catch (error) {
    console.warn("No se pudo guardar el pedido pendiente:", error);
  }
}

const translations = {
  es: {
    language: "Idioma",
    title: "Pedido online Cash Lojo",
    subtitle:
      "Escribe cantidades en Unidades o Cajas, revisa el pedido y envíalo por WhatsApp.",
    customerName: "Nombre o referencia del cliente",
    optional: "Opcional",
    searchProduct: "Buscar artículo",
    searchPlaceholder: "Buscar...",
    department: "Departamento",
    allDepartments: "Todos los departamentos",
    tapToChangeDepartment: "Toca para cambiar de departamento",
    articles: "artículos",
    noItems: "Sin artículos",
    noPhoto: "Sin foto",
    boxes: "Cajas",
    boxesLower: "cajas",
    units: "Unidades Sueltas",
    unitsLower: "unidades",
    notes: "Observaciones",
    summary: "Resumen",
    itemsWithQuantity: "artículos con cantidad",
    review: "Revisar",
    andSend: "y Enviar",
    reviewAndSend: "Revisar y Enviar",
    clearOrder: "Borrar pedido",
    orderSummary: "Resumen del pedido",
    customer: "Cliente",
    noItemsWithQuantity: "No hay artículos con cantidad.",
    sendByWhatsApp: "Enviar por WhatsApp",
    back: "↩ Volver",
    close: "Cerrar",
    newOrder: "Nuevo pedido",
    sentFrom: "Enviado desde el formulario de pedidos",
    alertEmpty: "Introduce al menos una cantidad antes de enviar el pedido.",
    loading: "Cargando artículos...",
    offers: "Ofertas",
    news: "Novedad",
    searchedArticles: "Artículos buscados",
    catalogError: "Error cargando catálogo.",
    onlyBoxes: "Solo por cajas",
    unitsPerBox: "uds/caja",
    boxSingular: "Caja",
    boxSingularLower: "caja",
    unitSingular: "Unidad Suelta",
    unitSingularLower: "unidad",
    add: "Añadir",
    editQuantity: "Editar cantidad",
    quantity: "Cantidad",
    done: "Listo",
    acceptQuantity: "Aceptar cantidad",
    offer: "Oferta",
    hello: "Hola",
    identifiedClient: "Cliente identificado · ventajas personales activadas",
    checkingLink: "Comprobando enlace personal...",
    myFavorites: "Mis favoritos",
    seeAll: "Ver todos",
    loadingFavorites: "Cargando favoritos...",
    games: "Juegos",
    addToFavoritesLine1: "Añadir a",
    removeFromFavoritesLine1: "Quitar de",
    favoritesLine2: "Mis Favoritos",
    addToFavorites: "Añadir a favoritos",
    removeFromFavorites: "Quitar de favoritos",
    newOrderTitle: "¿Empezar un pedido nuevo?",
    newOrderText:
      "Se vaciará el pedido que tienes ahora en pantalla. Tu pedido ya enviado no se toca ni se cancela, sigue como lo mandaste.",
    newOrderYes: "Sí, empezar pedido nuevo",
    cancel: "Cancelar",
    boxOf: "Caja de",
    unitsShort: "uds",
    estimatedTotal: "Valoración aproximada",
    estimatedTotalNote: "Importe orientativo con IVA. El total final puede variar.",
    estimatedTotalMissing: "sin precio, no incluidos",
    perUnit: "/ud",
    novedadesTitulo: "¿Has visto nuestras novedades?",
    novedadesTexto:
      "Todavía no llevas estos artículos en tu pedido. Puedes añadir cajas o unidades aquí mismo antes de enviarlo.",
    novedadesAnadido: "Añadido a tu pedido",
    novedadesSoloCajas: "Solo se vende por cajas",
    novedadesEnviar: "No, gracias. Enviar mi pedido",
    novedadesEnviarConAnadidos: "Enviar mi pedido",
    novedadesSeguir: "Seguir pidiendo en todo el surtido",
    avisoModificacionTitulo: "Ya tienes un pedido enviado hoy",
    avisoModificacionTexto:
      "Todavía estás a tiempo de modificarlo. Al continuar vas a editar el pedido que ya enviaste por WhatsApp; al enviarlo de nuevo, sustituirá al anterior. Si lo que quieres es hacer un pedido distinto, puedes empezar uno nuevo en su lugar.",
    avisoModificacionSeguir: "Continuar modificando este pedido",
    avisoModificacionNuevo: "Hacer un pedido nuevo",
    avisoAbrirWhatsappAntes: "No olvides pulsar ",
    avisoAbrirWhatsappResaltado: "Enviar",
    avisoAbrirWhatsappDespues: " en tu WhatsApp",
    avisoAbrirWhatsappAceptar: "Aceptar",
  },
  zh: {
    language: "语言",
    title: "Cash Lojo 在线下单",
    subtitle: "请输入箱数或件数，确认订单后通过 WhatsApp 发送。",
    customerName: "客户姓名或备注",
    optional: "可选",
    searchProduct: "搜索商品",
    searchPlaceholder: "搜索...",
    department: "分类",
    allDepartments: "全部分类",
    tapToChangeDepartment: "点击更换分类",
    articles: "个商品",
    noItems: "没有商品",
    noPhoto: "无图片",
    boxes: "箱",
    boxesLower: "箱",
    units: "散件",
    unitsLower: "件",
    notes: "备注",
    summary: "订单摘要",
    itemsWithQuantity: "个已选商品",
    review: "查看",
    andSend: "并发送",
    reviewAndSend: "查看并发送",
    clearOrder: "清空订单",
    orderSummary: "订单摘要",
    customer: "客户",
    noItemsWithQuantity: "没有已填写数量的商品。",
    sendByWhatsApp: "通过 WhatsApp 发送",
    back: "↩ 返回",
    close: "关闭",
    newOrder: "新订单",
    sentFrom: "通过订货表单发送",
    alertEmpty: "发送订单前请至少输入一个数量。",
    loading: "正在加载商品...",
    offers: "优惠",
    news: "新品",
    searchedArticles: "搜索到的商品",
    catalogError: "加载商品出错。",
    onlyBoxes: "只能按箱订购",
    unitsPerBox: "件/箱",
    boxSingular: "箱",
    boxSingularLower: "箱",
    unitSingular: "散件",
    unitSingularLower: "件",
    add: "添加",
    editQuantity: "修改数量",
    quantity: "数量",
    done: "完成",
    acceptQuantity: "确认数量",
    offer: "优惠",
    hello: "您好",
    identifiedClient: "已识别客户 · 专属优惠已开启",
    checkingLink: "正在验证您的专属链接...",
    myFavorites: "我的收藏",
    seeAll: "查看全部",
    loadingFavorites: "正在加载收藏...",
    games: "游戏",
    addToFavoritesLine1: "加入",
    removeFromFavoritesLine1: "移出",
    favoritesLine2: "我的收藏",
    addToFavorites: "加入收藏",
    removeFromFavorites: "移出收藏",
    newOrderTitle: "开始一个新订单？",
    newOrderText: "屏幕上当前的订单将被清空。您已经发送的订单不会被修改或取消，保持原样。",
    newOrderYes: "是的，开始新订单",
    cancel: "取消",
    boxOf: "每箱",
    unitsShort: "件",
    estimatedTotal: "预估金额",
    estimatedTotalNote: "含税参考金额，最终金额可能不同。",
    estimatedTotalMissing: "个商品无价格，未计入",
    perUnit: "/件",
    novedadesTitulo: "看看我们的新品？",
    novedadesTexto: "您的订单里还没有这些商品。发送前可以直接在这里添加箱数或件数。",
    novedadesAnadido: "已加入订单",
    novedadesSoloCajas: "只按箱出售",
    novedadesEnviar: "不用了，发送订单",
    novedadesEnviarConAnadidos: "发送订单",
    novedadesSeguir: "继续选购全部商品",
    avisoModificacionTitulo: "您今天已经提交过一个订单",
    avisoModificacionTexto:
      "您仍可以修改该订单。继续操作将修改您已通过 WhatsApp 发送的订单，再次发送后会替换之前的订单。如果您想下一个不同的新订单，也可以选择新建一个订单。",
    avisoModificacionSeguir: "继续修改此订单",
    avisoModificacionNuevo: "新建一个订单",
    avisoAbrirWhatsappAntes: "别忘了在 WhatsApp 里点击",
    avisoAbrirWhatsappResaltado: "发送",
    avisoAbrirWhatsappDespues: "",
    avisoAbrirWhatsappAceptar: "确定",
  },
};

const departmentTranslations = {
  zh: {
    TODOS: "全部分类",
    OFERTAS: "优惠",
    NOVEDAD: "新品",
    "ARTÍCULOS BUSCADOS": "搜索到的商品",
    "OTROS ARTÍCULOS": "其他商品",
    AGUA: "水",
    CERVEZAS: "啤酒",
    "REFRESCOS LATAS": "罐装饮料",
    "REFRESCOS 2L / 1.5L": "大瓶饮料 2L / 1.5L",
    ENERGÉTICAS: "能量饮料",
    "BEBIDAS ENERGÉTICAS": "能量饮料",
    "VINOS Y LICORES": "葡萄酒和烈酒",
    PIZZAS: "披萨",
    "CHARCUTERÍA LONCHEADA": "切片熟食",
    APERITIVOS: "零食小吃",
    "LECHES Y BATIDOS/CAFÉS/LÁCTEOS": "牛奶/奶昔/咖啡/乳制品",
    ZUMOS: "果汁",
    ALIMENTACIÓN: "食品",
    DROGUERIA: "清洁日用品",
    "CHARCUTERÍA CORTE": "熟食切块",
    VARIOS: "其他",
  },
};

function getDepartmentLabel(departmentName, language) {
  if (language !== "zh") return departmentName;
  return departmentTranslations.zh[departmentName] || departmentName;
}

function normalizeText(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function normalizePromoValue(value) {
  return normalizeText(value).replace(/[^a-z0-9ñ]/gi, "");
}


function buscarReglaBingoParaItem(item, reglas = []) {
  const articuloIdPedido = item?.product?.id;
  if (articuloIdPedido === null || articuloIdPedido === undefined) return null;

  return reglas.find(
    (regla) => String(regla.articuloId) === String(articuloIdPedido)
  ) || null;
}

function getPublicPhotoUrl(fileName) {
  if (!fileName) return "";

  const { data } = supabaseStorage.storage
    .from("productos")
    .getPublicUrl(fileName);

  return data.publicUrl;
}

function getOfferStatus(offer) {
  if (!offer) return null;

  // Comparamos las fechas como texto "AAAA-MM-DD" en hora local.
  // Con new Date("2026-11-12") JavaScript usa medianoche UTC y en España
  // eso desplazaba el día (una oferta que empezaba hoy no salía hasta mañana).
  const today = getTodayISO();
  const start = offer.fecha_inicio ? String(offer.fecha_inicio).slice(0, 10) : null;
  const end = offer.fecha_fin ? String(offer.fecha_fin).slice(0, 10) : null;

  if (start && start > today) return "programada";
  if (end && end < today) return "caducada";
  return "activa";
}

function getActiveOffer(offers) {
  if (!Array.isArray(offers) || offers.length === 0) return null;

  // Solo devolvemos una oferta si está activa hoy. Antes, si no había
  // ninguna activa, se devolvía la primera aunque estuviera caducada o
  // aún no hubiera empezado, y por eso el texto seguía saliendo en la app.
  return offers.find((offer) => getOfferStatus(offer) === "activa") || null;
}

function getTodayISO() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function obtenerCantidadMinimaRuletaArticulo(item) {
  const candidatos = [
    item?.cantidad_minima,
    item?.unidades_minimas,
    item?.unidades_minima,
    item?.minimo_unidades,
    item?.cantidad_minima_articulo,
    item?.cantidadMinima,
  ]
    .map((valor) => Number(String(valor ?? "").replace(",", ".")))
    .filter((valor) => Number.isFinite(valor) && valor > 0);

  return Math.max(1, ...candidatos);
}

function MiniRuletaPromocion({ cantidadMinima = 1, permiteUnidades = true }) {
  const minimo = Math.max(1, Number(cantidadMinima || 1));
  const unidadMinima = permiteUnidades ? "ud." : "cajas";

  return (
    <div style={styles.ruletaPromoBadge} aria-label={`Ruleta, mínimo ${minimo} ${unidadMinima}`}>
      <img
        src="/productos/Ruleta.webp"
        alt="Ruleta"
        style={styles.ruletaPromoImage}
      />
      <span style={styles.ruletaPromoText}>Ruleta</span>
      <span style={styles.ruletaPromoMinimo}>Mín. {minimo} {unidadMinima}</span>
    </div>
  );
}

function MiniBingoPromocion({ cantidadMinima = 1, permiteUnidades = true }) {
  const minimo = Math.max(1, Number(cantidadMinima || 1));
  const unidadMinima = permiteUnidades ? "ud." : "cajas";

  return (
    <div style={styles.ruletaPromoBadge} aria-label={`Bingo, mínimo ${minimo} ${unidadMinima}`}>
      <span style={styles.bingoBallIcono}><b style={styles.bingoBallNumero}>8</b></span>
      <span style={styles.ruletaPromoText}>Bingo</span>
      <span style={styles.ruletaPromoMinimo}>Mín. {minimo} {unidadMinima}</span>
    </div>
  );
}

// Cuando un artículo participa en Ruleta Y en Bingo a la vez, en vez de
// mostrar dos pastillas de 132px una junto a otra (satura la ficha), se
// muestra una sola pastilla con las dos líneas compactas. Si solo
// participa en una de las dos, se mantiene el mismo aspecto de siempre.
function MiniPromocionesBadge({
  participaRuleta,
  cantidadMinimaRuleta,
  permiteUnidadesRuleta = true,
  participaBingo,
  cantidadMinimaBingo,
  permiteUnidadesBingo = true,
  mostrarBingo = false,
}) {
  // El Bingo es exclusivo de clientes identificados (entran con su enlace
  // personal): a un visitante anónimo nunca se le debe insinuar que existe.
  const bingoVisible = participaBingo && mostrarBingo;

  if (!participaRuleta && !bingoVisible) return null;

  if (participaRuleta && !bingoVisible) {
    return <MiniRuletaPromocion cantidadMinima={cantidadMinimaRuleta} permiteUnidades={permiteUnidadesRuleta} />;
  }

  if (bingoVisible && !participaRuleta) {
    return <MiniBingoPromocion cantidadMinima={cantidadMinimaBingo} permiteUnidades={permiteUnidadesBingo} />;
  }

  const minRuleta = Math.max(1, Number(cantidadMinimaRuleta || 1));
  const unidadRuleta = permiteUnidadesRuleta ? "ud." : "cajas";
  const minBingo = Math.max(1, Number(cantidadMinimaBingo || 1));
  const unidadBingo = permiteUnidadesBingo ? "ud." : "cajas";

  return (
    <div
      style={styles.promoBadgeDoble}
      aria-label={`Ruleta, mínimo ${minRuleta} ${unidadRuleta}; Bingo, mínimo ${minBingo} ${unidadBingo}`}
    >
      <div style={styles.promoBadgeDobleFila}>
        <img src="/productos/Ruleta.webp" alt="Ruleta" style={styles.promoBadgeDobleIcono} />
        <span style={styles.promoBadgeDobleTexto}>Ruleta</span>
        <span style={styles.promoBadgeDobleMinimo}>Mín. {minRuleta} {unidadRuleta}</span>
      </div>
      <div style={styles.promoBadgeDobleDivisor} />
      <div style={styles.promoBadgeDobleFila}>
        <span style={styles.promoBadgeDobleIconoEmoji}><b style={styles.bingoBallNumeroChico}>8</b></span>
        <span style={styles.promoBadgeDobleTexto}>Bingo</span>
        <span style={styles.promoBadgeDobleMinimo}>Mín. {minBingo} {unidadBingo}</span>
      </div>
    </div>
  );
}


// Con cientos de artículos en el catálogo, cada tarjeta se repetía
// dentro del mismo componente App: cualquier cambio de estado (abrir la
// ficha, sumar una unidad, marcar un favorito...) hacía que React
// tuviera que volver a comprobar cientos de tarjetas, aunque solo una
// hubiera cambiado. En un móvil con la app cargada eso se notaba como
// "hay que tocar varias veces" - el primer toque sí llegaba, pero la
// pantalla tardaba en reaccionar y el usuario, al no ver respuesta,
// tocaba otra vez.
//
// Al sacar la tarjeta a su propio componente con React.memo, cada
// tarjeta solo se vuelve a dibujar cuando cambian SUS propios datos
// (su cantidad, si está destacada, si es favorita...), no cuando
// cambia cualquier cosa en el resto de la app.
// Precio que ve el cliente: solo si el artículo tiene "Precio visible" = SÍ
// y un precio mayor que 0. (Si la columna precio_visible aún no existe en
// Supabase, se comporta como antes: se ve cualquier precio mayor que 0.)
function precioVisibleParaCliente(product) {
  const precio = Number(String(product?.precio ?? "").replace(",", "."));
  if (!Number.isFinite(precio) || precio <= 0) return null;
  if (product?.precio_visible === undefined) return precio;
  return product.precio_visible ? precio : null;
}

// "1 caja" / "2 cajas", "1 unidad" / "3 unidades" (en chino no cambia).
function textoCajas(n, t, mayuscula = false) {
  const uno = Number(n) === 1;
  if (mayuscula) return `${n} ${uno ? t.boxSingular : t.boxes}`;
  return `${n} ${uno ? t.boxSingularLower : t.boxesLower}`;
}

function textoUnidades(n, t, mayuscula = false) {
  const uno = Number(n) === 1;
  if (mayuscula) return `${n} ${uno ? t.unitSingular : t.units}`;
  return `${n} ${uno ? t.unitSingularLower : t.unitsLower}`;
}

function unidadesPorCaja(product) {
  const n = Number(product?.unidades_caja);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function formatearEuros(valor) {
  return `${Number(valor).toLocaleString("es-ES", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`;
}

// Valoración aproximada del pedido: unidades totales de cada artículo
// (cajas × unidades por caja + unidades sueltas) × precio de la ficha.
// Usa el precio de ficha de TODOS los artículos (también los que tienen
// Precio visible = NO). Los artículos sin precio, o pedidos por cajas sin
// "Unidades por caja", no se pueden valorar y se cuentan aparte.
const MINIMO_ARTICULOS_VALORACION = 6; // "más de 5 artículos distintos"

function calcularValoracionPedido(items) {
  let total = 0;
  let articulosDistintos = 0;
  let sinValorar = 0;
  items.forEach((item) => {
    if (!(item.boxes > 0 || item.units > 0)) return;
    articulosDistintos += 1;
    const precio = Number(String(item.product?.precio ?? "").replace(",", "."));
    const udsCaja = unidadesPorCaja(item.product);
    if (!Number.isFinite(precio) || precio <= 0 || (item.boxes > 0 && !udsCaja)) {
      sinValorar += 1;
      return;
    }
    const unidades = item.boxes * (udsCaja || 0) + item.units;
    total += unidades * precio;
  });
  return {
    total: Math.round((total + Number.EPSILON) * 100) / 100,
    articulosDistintos,
    sinValorar,
    mostrar: articulosDistintos >= MINIMO_ARTICULOS_VALORACION && total > 0,
  };
}

const ProductCard = React.memo(function ProductCard({
  product,
  quantity,
  isHighlighted,
  isFavorite,
  estaIdentificado,
  t,
  onOpenFicha,
  onToggleFavorite,
  cardRef,
}) {
  const tieneCantidad = Number(quantity.boxes) > 0 || Number(quantity.units) > 0;

  return (
    <article
      ref={cardRef}
      style={{
        ...styles.productCard,
        ...(isHighlighted ? styles.productCardHighlighted : {}),
      }}
    >
      <div style={styles.photoBox} onClick={() => onOpenFicha(product.id)}>
        {product.image ? (
          <img
            src={product.image}
            alt=""
            style={styles.productImage}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <span style={styles.noPhoto}>{t.noPhoto}</span>
        )}

        {tieneCantidad && (
          <span style={styles.quantityBadge}>
            {Number(quantity.boxes) > 0
              ? textoCajas(quantity.boxes, t, true)
              : textoUnidades(quantity.units, t, true)}
          </span>
        )}
      </div>

      <div style={styles.productContent}>
        <div style={styles.productTop}>
          <div style={styles.productTitleBlock}>
            <h3 style={styles.productName}>
              {product.codigo ? `${product.codigo} · ` : ""}
              {product.name}
            </h3>

            {unidadesPorCaja(product) && (
              <div style={styles.udsCajaTarjeta}>
                📦 {t.boxOf} {unidadesPorCaja(product)} {t.unitsShort}
              </div>
            )}

            <div style={styles.badges}>
              {product.novedad && (
                <span style={styles.newsBadge}>⭐ {t.news}</span>
              )}

              {product.offerText && (
                <span style={styles.offerBadge}>
                  🏷️ {product.offerText}
                </span>
              )}
            </div>
          </div>

          <div style={styles.productTopActions}>
            {(product.participaRuleta || (product.participaBingo && estaIdentificado)) && (
              <MiniPromocionesBadge
                participaRuleta={product.participaRuleta}
                cantidadMinimaRuleta={product.cantidadMinimaRuleta}
                permiteUnidadesRuleta={product.permite_unidades}
                participaBingo={product.participaBingo}
                cantidadMinimaBingo={product.cantidadMinimaBingo}
                permiteUnidadesBingo={product.permite_unidades}
                mostrarBingo={Boolean(estaIdentificado)}
              />
            )}

            {estaIdentificado && (
              <button
                type="button"
                onClick={() => onToggleFavorite(product.id, isFavorite)}
                style={{
                  ...styles.favoriteButton,
                  ...(isFavorite ? styles.favoriteButtonActive : {}),
                }}
                aria-label={isFavorite ? "Quitar de favoritos" : "Añadir a favoritos"}
                title={isFavorite ? "Quitar de favoritos" : "Añadir a favoritos"}
              >
                <Star size={20} fill={isFavorite ? "currentColor" : "none"} />
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenFicha(product.id)}
          style={tieneCantidad ? styles.addButtonActive : styles.addButton}
        >
          {tieneCantidad ? t.editQuantity : t.add}
        </button>
      </div>
    </article>
  );
});

const EMPTY_QUANTITY = {};


function crearCartonBingo90() {
  // Cartón clásico: 3 filas, 9 columnas y 15 números (5 por fila).
  // Cada columna conserva su decena y sus números quedan ordenados.
  for (let intento = 0; intento < 200; intento += 1) {
    const posiciones = Array.from({ length: 3 }, () => Array(9).fill(false));
    const filasUsadas = [0, 0, 0];
    const columnasUsadas = Array(9).fill(0);

    // Garantiza al menos un número en cada columna.
    const columnasBarajadas = Array.from({ length: 9 }, (_, i) => i).sort(
      () => Math.random() - 0.5
    );

    columnasBarajadas.forEach((columna) => {
      const filasDisponibles = [0, 1, 2]
        .filter((fila) => filasUsadas[fila] < 5)
        .sort(() => Math.random() - 0.5);
      const fila = filasDisponibles[0];
      posiciones[fila][columna] = true;
      filasUsadas[fila] += 1;
      columnasUsadas[columna] += 1;
    });

    let seguridad = 0;
    while (filasUsadas.some((cantidad) => cantidad < 5) && seguridad < 300) {
      seguridad += 1;
      const filasPendientes = [0, 1, 2].filter((fila) => filasUsadas[fila] < 5);
      const fila = filasPendientes[Math.floor(Math.random() * filasPendientes.length)];
      const columnasDisponibles = Array.from({ length: 9 }, (_, i) => i).filter(
        (columna) => !posiciones[fila][columna] && columnasUsadas[columna] < 3
      );

      if (columnasDisponibles.length === 0) break;
      const columna =
        columnasDisponibles[Math.floor(Math.random() * columnasDisponibles.length)];
      posiciones[fila][columna] = true;
      filasUsadas[fila] += 1;
      columnasUsadas[columna] += 1;
    }

    if (!filasUsadas.every((cantidad) => cantidad === 5)) continue;

    const carton = Array.from({ length: 3 }, () => Array(9).fill(null));

    for (let columna = 0; columna < 9; columna += 1) {
      const minimo = columna === 0 ? 1 : columna * 10;
      const maximo = columna === 8 ? 90 : columna * 10 + 9;
      const cantidad = columnasUsadas[columna];
      const numeros = [];

      while (numeros.length < cantidad) {
        const numero = minimo + Math.floor(Math.random() * (maximo - minimo + 1));
        if (!numeros.includes(numero)) numeros.push(numero);
      }

      numeros.sort((a, b) => a - b);
      const filasColumna = [0, 1, 2].filter((fila) => posiciones[fila][columna]);
      filasColumna.forEach((fila, indice) => {
        carton[fila][columna] = numeros[indice];
      });
    }

    return carton;
  }

  throw new Error("No se pudo generar el cartón de Bingo.");
}

export default function App() {
  const searchParams =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search)
      : null;

  const isStoreMode = searchParams?.get("store") === "1";
  const isDisplayMode = searchParams?.get("display") === "1";
  const isBingoMode = searchParams?.get("bingo") === "1";
  const isBingoDisplayMode = searchParams?.get("bingoDisplay") === "1";

  const clienteToken =
    typeof window !== "undefined" && window.location.pathname.startsWith("/cliente/")
      ? decodeURIComponent(window.location.pathname.slice("/cliente/".length)).trim()
      : "";

  if (isDisplayMode) {
    return <DisplayPage />;
  }

  if (isBingoDisplayMode) {
    return <BingoShow />;
  }

  if (isBingoMode) {
    return <BingoDemo />;
  }

  if (isStoreMode) {
    return <StorePage />;
  }

  const rowRefs = useRef({});
  const cajasInputRefs = useRef({});
  const departmentDropdownRef = useRef(null);
  const stickyCardRef = useRef(null);
  const searchInputRef = useRef(null);

  const [savedOrder] = useState(() => readSavedOrder(clienteToken));

  const [articulos, setArticulos] = useState([]);
  const [departamentos, setDepartamentos] = useState([]);
  // Ubicación de almacén de cada artículo ({ [articulo_id]: {codigo, nombre} }).
  // Solo sirve para ordenar el pedido (resumen y WhatsApp) por el código de
  // ubicación. Se carga aparte del catálogo: si falla, el catálogo no se
  // ve afectado y el pedido sale simplemente por orden alfabético.
  const [ubicacionPorArticulo, setUbicacionPorArticulo] = useState({});

  // Pedidos que no se pudieron guardar para «Pedidos recibidos» (se cortó la
  // conexión al enviarlos): se vuelven a intentar al abrir la app y cada vez
  // que el móvil recupera la conexión.
  useEffect(() => {
    reintentarPedidosSinGuardar();
    const alVolverConexion = () => reintentarPedidosSinGuardar();
    window.addEventListener("online", alVolverConexion);
    const intervalo = window.setInterval(reintentarPedidosSinGuardar, 60000);
    return () => {
      window.removeEventListener("online", alVolverConexion);
      window.clearInterval(intervalo);
    };
  }, []);

  useEffect(() => {
    let cancelado = false;
    cargarUbicacionesPorArticulo(supabase).then((resultado) => {
      if (!cancelado) setUbicacionPorArticulo(resultado.porArticulo);
    });
    return () => {
      cancelado = true;
    };
  }, []);
  const [pushOferta, setPushOferta] = useState(null);
  const [pushCerrado, setPushCerrado] = useState(false);
  const [mostrarVolverPush, setMostrarVolverPush] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [errorCatalogo, setErrorCatalogo] = useState("");

  const [quantities, setQuantities] = useState(() => savedOrder.quantities || {});
  const [customerName, setCustomerName] = useState(() => savedOrder.customerName || "");
  const [customerNameFocused, setCustomerNameFocused] = useState(false);
  const [soloCajasAviso, setSoloCajasAviso] = useState(null);
  const [notes, setNotes] = useState(() => savedOrder.notes || "");

  // Modificación de un pedido ya enviado (mientras el almacén no lo haya
  // exportado a CSV desde el ADMIN, ver pedidoEstaExportado en
  // utils/pedidoEdicion.js). "pedidoEnviadoActivo"
  // indica que el pedido actual en pantalla ya se mandó por WhatsApp y,
  // si se envía de nuevo, sustituye al anterior. "avisoPedidoPrevio"
  // controla el aviso que se muestra antes de dejar editar.
  // Bloqueo contra doble envío: un doble toque en "Enviar" (muy fácil en
  // móvil, sobre todo mientras se esperan las llamadas a Ruleta/Bingo antes
  // de abrir WhatsApp) disparaba sendByWhatsApp() dos veces casi a la vez.
  // pedidoEnviadoActivo NO sirve para evitarlo porque solo se pone a true
  // al final de todo el proceso (en marcarPedidoComoEnviado), así que las
  // dos llamadas veían esModificacion=false y creaban CADA UNA su propio
  // pedidoIdEstable con crearPedidoId(): dos pedidos distintos, mismo
  // cliente, misma hora, y con Bingo distinto entre sí porque el límite
  // "1 pedido de Bingo al día" en el servidor solo dejaba pasar al primero.
  // enviandoPedidoRef se comprueba de forma síncrona (a diferencia de un
  // useState) para que la segunda llamada, aunque llegue milisegundos
  // después, se corte antes de generar nada.
  const enviandoPedidoRef = useRef(false);
  // Si el cliente ya resolvió el aviso "pedido enviado, ¿modificar o
  // empezar uno nuevo?" en esta misma sesión (pulsando "Continuar
  // modificando"), no hay que volver a molestarle con él cada vez que la
  // app pasa a segundo plano y vuelve — ver el nuevo efecto de más abajo
  // que vigila cuándo la app vuelve a primer plano. Se pone a false de
  // nuevo cada vez que se envía un pedido (nuevo o modificado): tras
  // enviar, si el cliente vuelve a abrir la app, sí queremos que se le
  // recuerde otra vez.
  const avisoPedidoPrevioResueltoRef = useRef(false);
  const [enviandoPedido, setEnviandoPedido] = useState(false);

  // Aviso a pantalla completa "No olvides pulsar Enviar en tu WhatsApp":
  // en vez de abrir WhatsApp automáticamente en cuanto termina todo el
  // trabajo de fondo (Ruleta/Bingo/Sorteo/guardado), se deja preparada la
  // URL aquí y se muestra este aviso grande primero. Solo al pulsar
  // "Aceptar" se abre WhatsApp: así el toque en "Aceptar" es un gesto
  // directo del cliente justo en ese instante (sin ninguna espera de por
  // medio) y además queda clarísimo, en su propio idioma, que todavía le
  // queda un paso por hacer dentro de WhatsApp.
  const [avisoAbrirWhatsapp, setAvisoAbrirWhatsapp] = useState(null);

  const [pedidoEnviadoActivo, setPedidoEnviadoActivo] = useState(() =>
    // Optimista: se confirma (o se corrige) enseguida en el efecto que
    // comprueba contra Supabase si el pedido ya fue exportado.
    Boolean(savedOrder.enviadoEn)
  );
  const [pedidoEnviadoEn, setPedidoEnviadoEn] = useState(() => savedOrder.enviadoEn || null);
  const [pedidoFechaLimiteEdicion, setPedidoFechaLimiteEdicion] = useState(
    () => savedOrder.fechaLimiteEdicion || null
  );
  // Identificador estable del pedido para Estadísticas: se reutiliza en
  // cada modificación (en vez de generar uno nuevo) para que las filas
  // de estadisticas_movimientos se sustituyan y no aparezcan como un
  // segundo pedido del mismo cliente.
  const [pedidoStatsIdActual, setPedidoStatsIdActual] = useState(
    () => savedOrder.pedidoStatsId || null
  );
  const [avisoPedidoPrevio, setAvisoPedidoPrevio] = useState(null);
  const [confirmarPedidoNuevo, setConfirmarPedidoNuevo] = useState(false);
  const [comprobandoPedidoPrevio, setComprobandoPedidoPrevio] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [selectedDepartment, setSelectedDepartment] = useState("TODOS");
  const [articuloDestacado, setArticuloDestacado] = useState(null);
  const [fichaProductoId, setFichaProductoId] = useState(null);
  // Pedido por foto: la foto que acaba de hacer el cliente con la cámara.
  const [fotoCamara, setFotoCamara] = useState(null);
  // Pedido por código de barras: escáner EAN en directo (botón de la cámara).
  const [escanerEanAbierto, setEscanerEanAbierto] = useState(false);
  // Si la ficha se abrió desde el escáner, al cerrarla se vuelve al escáner
  // para seguir escaneando (se sale con la "X" del escáner).
  const fichaDesdeEscanerRef = useRef(false);
  const inputCamaraRef = useRef(null);
  const [campoCantidadActivo, setCampoCantidadActivo] = useState(null);
  const [departmentDropdownOpen, setDepartmentDropdownOpen] = useState(false);
  const [showOrderSummary, setShowOrderSummary] = useState(false);

  // Novedades (Admin → 🆕 Novedades): ids de los artículos que queremos
  // vender en estas fechas. Si el cliente va a enviar el pedido sin
  // llevar alguno, se le recuerdan en un recuadro (recordatorioNovedades
  // guarda los ids que se enseñan en ese recuadro, o null si no está).
  const [novedadesVigentes, setNovedadesVigentes] = useState([]);
  const [recordatorioNovedades, setRecordatorioNovedades] = useState(null);

  useEffect(() => {
    let cancelado = false;
    // Se recargan también al abrir el resumen, por si el Admin acaba de
    // añadir o quitar alguna novedad o ha cambiado el día.
    cargarNovedadesVigentes(supabase).then((ids) => {
      if (!cancelado) setNovedadesVigentes(ids);
    });
    return () => {
      cancelado = true;
    };
  }, [showOrderSummary]);
  const [selectedImage, setSelectedImage] = useState(null);
  const [logoError, setLogoError] = useState(false);
  const [language, setLanguage] = useState(
    () => localStorage.getItem(LANGUAGE_STORAGE_KEY) || "es"
  );
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const bloqueColapsoCabeceraRef = useRef(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [mostrarAyudaInstalacion, setMostrarAyudaInstalacion] = useState(false);
  const [appInstalada, setAppInstalada] = useState(() => {
    if (typeof window === "undefined") return false;

    const abiertaComoApp =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;
    const instalacionGuardada =
      localStorage.getItem(APP_INSTALLED_STORAGE_KEY) === "true";

    return Boolean(abiertaComoApp || instalacionGuardada);
  });

  // El acceso identificado es opcional. Sin token, la aplicación sigue
  // funcionando exactamente igual para clientes anónimos.
  const [clienteIdentificado, setClienteIdentificado] = useState(null);
  // CLIENTE COMODÍN: enlace que usa el personal del Cash para pasar a la
  // App los pedidos de clientes que no usan la aplicación (piden en el
  // mostrador). Nunca juega a nada ni genera QR: el pedido va directo a
  // ADMIN > Pedidos recibidos con el nombre del propio Cliente Comodín
  // (no se escribe ningún nombre, para ir más rápido).
  const esComodin = Boolean(clienteIdentificado?.es_comodin);
  const nombreInicialCliente = clienteIdentificado?.nombre || "";
  const [pedidoComodinGuardado, setPedidoComodinGuardado] = useState(null);
  // Lector de códigos de barras (pistola USB/Bluetooth) en el buscador del
  // Cliente Comodín: la pistola "escribe" el EAN y pulsa Enter.
  const fichaDesdePistolaRef = useRef(false);
  const [avisoPistolaEan, setAvisoPistolaEan] = useState("");
  // Búsqueda por voz (botón "Hablar" junto al buscador), para TODOS los
  // clientes. Usa el reconocimiento de voz del propio móvil/navegador: no
  // tiene coste ni necesita ningún servicio externo.
  const [escuchandoVoz, setEscuchandoVoz] = useState(false);
  // Globo de ayuda "¡Nuevo!" junto al botón Hablar: sale hasta que el
  // cliente lo usa por primera vez (o lo cierra).
  const [mostrarAyudaVoz, setMostrarAyudaVoz] = useState(() => {
    try {
      return localStorage.getItem("cash-lojo-voz-usada") !== "1";
    } catch {
      return true;
    }
  });
  const ocultarAyudaVoz = () => {
    setMostrarAyudaVoz(false);
    try {
      localStorage.setItem("cash-lojo-voz-usada", "1");
    } catch {
      // nada
    }
  };
  const [avisoVoz, setAvisoVoz] = useState("");
  const reconocimientoVozRef = useRef(null);
  const [premioSorteoPendiente, setPremioSorteoPendiente] = useState(null);
  const [cargandoCliente, setCargandoCliente] = useState(Boolean(clienteToken));
  const [favoritos, setFavoritos] = useState(() => new Set());
  const [cargandoFavoritos, setCargandoFavoritos] = useState(false);
  const [errorFavoritos, setErrorFavoritos] = useState("");
  const [soloFavoritos, setSoloFavoritos] = useState(false);
  const [mostrarBingo, setMostrarBingo] = useState(false);
  const [cartonBingo, setCartonBingo] = useState(null);
  const [cargandoBingo, setCargandoBingo] = useState(false);
  const [errorBingo, setErrorBingo] = useState("");
  const [premiosBingo, setPremiosBingo] = useState({ line: null, lineSpecial: null, bingo: null, special: null });
  // Bingo: la promoción vigente y sus artículos tal cual vienen de la base de
  // datos. Desde oct 2026 ya no se dan cartones nuevos: solo ve y juega el
  // Bingo quien tiene un cartón activo (sin completar y dentro de sus 3
  // meses). Para el resto, configuracionBingoCliente/articulosBingoCliente
  // quedan vacíos y el Bingo desaparece de su App.
  const [configuracionBingoPromo, setConfiguracionBingoCliente] = useState(null);
  const [articulosBingoPromo, setArticulosBingoCliente] = useState([]);
  const [fechaLimiteBingoPropia, setFechaLimiteBingoPropia] = useState(null);
  const [bingoActivoCliente, setBingoActivoCliente] = useState(false);
  const configuracionBingoCliente = bingoActivoCliente && !esComodin ? configuracionBingoPromo : null;
  const articulosBingoCliente = useMemo(
    () => (bingoActivoCliente && !esComodin ? articulosBingoPromo : []),
    [bingoActivoCliente, articulosBingoPromo, esComodin]
  );

  // Sorteo: disponible para todos los clientes identificados.
  const [configuracionSorteoCliente, setConfiguracionSorteoCliente] = useState(null);
  const [departamentosSorteoCliente, setDepartamentosSorteoCliente] = useState([]);
  const [mostrarJuegos, setMostrarJuegos] = useState(false);
  const [mostrarMiSorteo, setMostrarMiSorteo] = useState(false);
  // LojoPoly: tablero del cliente (null si la campaña no está en juego para él).
  const [tableroLojoPoly, setTableroLojoPoly] = useState(null);
  const [mostrarLojoPoly, setMostrarLojoPoly] = useState(false);
  const [numerosSorteoCliente, setNumerosSorteoCliente] = useState([]);
  const [cargandoSorteo, setCargandoSorteo] = useState(false);
  const [errorSorteo, setErrorSorteo] = useState("");
  // número de cuadrícula -> instante (ms) en que se sorteó
  const [fechasSorteoCliente, setFechasSorteoCliente] = useState({});
  const [motivoSorteoNoDisponible, setMotivoSorteoNoDisponible] = useState("");
  // Sorteo en directo: aviso de la fecha/hora de cada cuadrícula donde juega
  // el cliente y, a esa hora, pantalla con la rotación de números.
  const [revisionPremioSorteo, setRevisionPremioSorteo] = useState(0);
  const sorteoDirectoAbiertoRef = useRef(false);
  // Ver el sorteo en directo y quién ha ganado: TODOS los clientes
  // identificados, aunque no tengan números (ni jueguen al Sorteo).
  const sorteoVisibleParaCliente = Boolean(clienteIdentificado?.token) && !esComodin;
  const [revisionGanadoresSorteo, setRevisionGanadoresSorteo] = useState(0);
  // CLIENTE DEL MES: carrera de puntos (5 / 3 / 1 por pedido, con turbo, 1 por día de preparación).
  const [mostrarClienteMes, setMostrarClienteMes] = useState(false);
  const clienteMes = useClasificacionClienteMes({
    token: clienteIdentificado?.token || null,
    habilitado: Boolean(clienteIdentificado?.token) && !esComodin,
    refrescoMs: mostrarClienteMes ? 30000 : 120000,
  });
  const clienteMesVisible = Boolean(clienteMes.datos?.visible) && !esComodin;
  const lojopolyVisible = Boolean(tableroLojoPoly?.visible) && !esComodin;

  async function cargarTableroLojoPoly() {
    if (!clienteToken) return;
    try {
      const { data, error } = await supabase.rpc("lojopoly_tablero_cliente", { p_token: clienteToken });
      if (error) throw error;
      setTableroLojoPoly(data?.visible ? data : null);
    } catch (err) {
      // Sin la migración de LojoPoly, o sin conexión: simplemente no se muestra.
      console.warn("No se pudo cargar LojoPoly:", err);
      setTableroLojoPoly(null);
    }
  }

  useEffect(() => {
    cargarTableroLojoPoly();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteToken]);
  // Puntos de Cliente del mes que vale este pedido (5 / 3 / 1, ya con el
  // turbo que lleva ahora el cliente). Se suman al pasar el QR en caja; el
  // servidor lo vuelve a calcular con el puesto de ese momento y aplica el
  // mínimo de artículos y la regla de 1 pedido por día de preparación.
  function puntosClienteMesPedido(items) {
    return puntosConTurboClienteMes(items, clienteMes.datos);
  }
  function pedidoSumaClienteMes(items) {
    return puntosPedidoClienteMes(items, clienteMes.datos) > 0;
  }
  // Ya sumó con otro pedido para el mismo día de preparación que tendría
  // un pedido enviado ahora (el servidor manda "pedido_hoy").
  const clienteMesYaPidioHoy = Boolean(clienteMes.datos?.yo?.pedido_hoy) && !pedidoEnviadoActivo;
  const sorteoEnDirecto = useSorteoDirecto({
    modo: "cliente",
    token: clienteIdentificado?.token || "",
    habilitado: sorteoVisibleParaCliente,
    // Si el sorteo se resuelve y la pantalla en directo ya no está abierta
    // (el cliente la cerró antes), se comprueba enseguida si ha ganado.
    onResuelta: () => {
      setRevisionGanadoresSorteo((n) => n + 1);
      if (!sorteoDirectoAbiertoRef.current) setRevisionPremioSorteo((n) => n + 1);
    },
  });
  sorteoDirectoAbiertoRef.current = Boolean(sorteoEnDirecto.directo);
  const ganadoresSorteo = useGanadoresSorteo({
    habilitado: sorteoVisibleParaCliente,
    revision: revisionGanadoresSorteo,
  });
  // El móvil solo deja sonar el audio si el cliente ha tocado la pantalla
  // (sobre todo el iPhone). Con el primer toque en la app se deja el audio
  // despierto, para que cuando empiece el sorteo en directo ya pueda sonar.
  useEffect(() => {
    if (!sorteoVisibleParaCliente) return undefined;
    const eventos = ["touchend", "pointerup", "click", "keydown"];
    const despertar = () => {
      desbloquearAudioSorteo().then((ok) => {
        if (ok) eventos.forEach((evento) => window.removeEventListener(evento, despertar, true));
      });
    };
    eventos.forEach((evento) => window.addEventListener(evento, despertar, true));
    return () => eventos.forEach((evento) => window.removeEventListener(evento, despertar, true));
  }, [sorteoVisibleParaCliente]);
  const idSorteoDirectoPrevio = useRef(null);
  useEffect(() => {
    // Al cerrarse la pantalla del sorteo (botón o fin automático) se
    // comprueba si el cliente tiene premio pendiente y, si es así, sale la
    // celebración de siempre.
    const idActual = sorteoEnDirecto.directo?.id ?? null;
    if (idSorteoDirectoPrevio.current !== null && idActual === null) {
      setRevisionPremioSorteo((n) => n + 1);
      setRevisionGanadoresSorteo((n) => n + 1);
    }
    idSorteoDirectoPrevio.current = idActual;
  }, [sorteoEnDirecto.directo?.id]);

  const [premiosRuleta, setPremiosRuleta] = useState([]);
  const [configuracionRuleta, setConfiguracionRuleta] = useState(null);
  const [articulosRuleta, setArticulosRuleta] = useState([]);
  const [departamentosRuleta, setDepartamentosRuleta] = useState([]);

  const t = translations[language];
  // Aviso "a tu Bingo le quedan X días": solo a clientes con cartón activo.
  const avisoCaducidadBingo = configuracionBingoCliente
    ? obtenerAvisoCaducidadBingo(fechaLimiteBingoPropia, language)
    : null;

  useEffect(() => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  }, [language]);

  useEffect(() => {
    const estaAbiertaComoApp = () =>
      window.matchMedia?.("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;

    const marcarInstalada = () => {
      localStorage.setItem(APP_INSTALLED_STORAGE_KEY, "true");
      setAppInstalada(true);
      setInstallPrompt(null);
      setMostrarAyudaInstalacion(false);
    };

    const comprobarModoAplicacion = () => {
      if (estaAbiertaComoApp()) marcarInstalada();
    };

    const guardarPrompt = (event) => {
      event.preventDefault();

      // Si ya se confirmó o detectó la instalación, nunca volvemos a mostrarla.
      if (localStorage.getItem(APP_INSTALLED_STORAGE_KEY) === "true") return;
      setInstallPrompt(event);
    };

    comprobarModoAplicacion();
    window.addEventListener("beforeinstallprompt", guardarPrompt);
    window.addEventListener("appinstalled", marcarInstalada);
    window.addEventListener("pageshow", comprobarModoAplicacion);
    document.addEventListener("visibilitychange", comprobarModoAplicacion);

    return () => {
      window.removeEventListener("beforeinstallprompt", guardarPrompt);
      window.removeEventListener("appinstalled", marcarInstalada);
      window.removeEventListener("pageshow", comprobarModoAplicacion);
      document.removeEventListener("visibilitychange", comprobarModoAplicacion);
    };
  }, []);

  function confirmarAplicacionInstalada() {
    localStorage.setItem(APP_INSTALLED_STORAGE_KEY, "true");
    setAppInstalada(true);
    setInstallPrompt(null);
    setMostrarAyudaInstalacion(false);
  }

  async function instalarAplicacion() {
    if (installPrompt) {
      await installPrompt.prompt();
      const resultado = await installPrompt.userChoice;
      if (resultado.outcome === "accepted") confirmarAplicacionInstalada();
      setInstallPrompt(null);
      return;
    }

    setMostrarAyudaInstalacion(true);
  }

  useEffect(() => {
    let cancelado = false;

    async function identificarCliente() {
      if (!clienteToken) {
        setClienteIdentificado(null);
        setCargandoCliente(false);
        return;
      }

      setCargandoCliente(true);

      try {
        // Se pide también "es_comodin" (Cliente Comodín). Si todavía no se
        // ha ejecutado la migración SQL y esa columna no existe, se repite
        // la consulta sin ella para que ningún cliente se quede sin entrar.
        let { data, error } = await supabase
          .from("clientes")
          .select("id, nombre, telefono, estado, token, es_pruebas, es_comodin")
          .eq("token", clienteToken)
          .maybeSingle();

        if (error) {
          ({ data, error } = await supabase
            .from("clientes")
            .select("id, nombre, telefono, estado, token, es_pruebas")
            .eq("token", clienteToken)
            .maybeSingle());
        }

        if (error) throw error;
        if (cancelado) return;

        if (data?.estado === "activo") {
          setClienteIdentificado(data);
          setCustomerName(data.nombre || "");
        } else {
          // Token inexistente o cliente inactivo: no se identifica. Más
          // abajo esto hace que se muestre la pantalla de "enlace no
          // válido" en vez de dejar comprar de forma anónima.
          setClienteIdentificado(null);
        }
      } catch (error) {
        console.error("No se pudo identificar al cliente:", error);
        if (!cancelado) setClienteIdentificado(null);
      } finally {
        if (!cancelado) setCargandoCliente(false);
      }
    }

    identificarCliente();

    return () => {
      cancelado = true;
    };
  }, [clienteToken]);

  useEffect(() => {
    let cancelado = false;

    async function comprobarPremioSorteoPendiente() {
      if (!clienteIdentificado?.token || clienteIdentificado?.es_comodin) return;

      try {
        const { data, error } = await supabase.rpc("obtener_premio_sorteo_pendiente", {
          p_token: clienteIdentificado.token,
        });
        if (error) throw error;
        if (cancelado) return;

        const premio = Array.isArray(data) ? data[0] : data;
        if (premio?.edition_id) setPremioSorteoPendiente(premio);
      } catch (error) {
        console.error("No se pudo comprobar si hay un premio de Sorteo pendiente:", error);
      }
    }

    comprobarPremioSorteoPendiente();

    return () => {
      cancelado = true;
    };
  }, [clienteIdentificado?.token, revisionPremioSorteo]);

  // CLIENTE DEL MES: premio del podio pendiente de ver (cofre que se abre).
  // Sale la primera vez que abre la App después del cierre del mes.
  const [premioClienteMes, setPremioClienteMes] = useState(null);
  const [revisionPremioClienteMes, setRevisionPremioClienteMes] = useState(0);
  useEffect(() => {
    let cancelado = false;
    async function comprobarPremioClienteMes() {
      if (!clienteIdentificado?.token || clienteIdentificado?.es_comodin) return;
      try {
        const { data, error } = await supabase.rpc("cliente_mes_premio_pendiente", {
          p_token: clienteIdentificado.token,
        });
        if (error) throw error;
        if (!cancelado && data?.mes) setPremioClienteMes(data);
      } catch (error) {
        console.error("No se pudo comprobar si hay un premio de Cliente del mes pendiente:", error);
      }
    }
    comprobarPremioClienteMes();
    return () => {
      cancelado = true;
    };
  }, [clienteIdentificado?.token, revisionPremioClienteMes]);

  async function cerrarPremioClienteMes() {
    const premio = premioClienteMes;
    setPremioClienteMes(null);
    if (!premio?.mes || !clienteIdentificado?.token) return;
    try {
      const { error } = await supabase.rpc("cliente_mes_marcar_premio_visto", {
        p_token: clienteIdentificado.token,
        p_mes: premio.mes,
        p_posicion: premio.posicion,
      });
      if (error) throw error;
      // Por si tuviera otro premio de otro mes sin ver.
      setRevisionPremioClienteMes((n) => n + 1);
    } catch (error) {
      console.error("No se pudo marcar el premio de Cliente del mes como visto:", error);
    }
  }

  async function cerrarCelebracionPremioSorteo() {
    const premio = premioSorteoPendiente;
    setPremioSorteoPendiente(null);
    if (!premio?.edition_id || !clienteIdentificado?.token) return;

    try {
      const { error } = await supabase.rpc("marcar_premio_sorteo_visto", {
        p_edition_id: premio.edition_id,
        p_cliente_token: clienteIdentificado.token,
      });
      if (error) throw error;
    } catch (error) {
      console.error("No se pudo marcar el premio de Sorteo como visto:", error);
    }
  }

  useEffect(() => {
    let cancelado = false;

    async function cargarFavoritos() {
      if (!clienteIdentificado?.id) {
        setFavoritos(new Set());
        setSoloFavoritos(false);
        setErrorFavoritos("");
        return;
      }

      setCargandoFavoritos(true);
      setErrorFavoritos("");

      try {
        const { data, error } = await supabase
          .from("clientes_favoritos")
          .select("articulo_id")
          .eq("cliente_id", clienteIdentificado.id);

        if (error) throw error;
        if (!cancelado) {
          setFavoritos(new Set((data || []).map((item) => String(item.articulo_id))));
        }
      } catch (error) {
        console.error("No se pudieron cargar los favoritos:", error);
        if (!cancelado) {
          setErrorFavoritos("No se pudieron cargar tus favoritos.");
          setFavoritos(new Set());
        }
      } finally {
        if (!cancelado) setCargandoFavoritos(false);
      }
    }

    cargarFavoritos();

    return () => {
      cancelado = true;
    };
  }, [clienteIdentificado]);

  // Al cargar, comprobamos si ya había un pedido enviado hoy y todavía
  // no exportado por el almacén. Si es así, avisamos al cliente
  // antes de dejarle tocar nada. Si ya se exportó, lo limpiamos en
  // silencio y se comporta como un pedido nuevo, igual que antes.
  useEffect(() => {
    if (cargandoCliente) return;

    let cancelado = false;

    async function comprobarPedidoPrevio() {
      // El Cliente Comodín no "modifica pedidos enviados": cada pedido es
      // de un cliente distinto del mostrador y se guarda al momento.
      if (clienteIdentificado?.es_comodin) return;

      // Pedido concreto que el cliente ya descartó explícitamente
      // (botón "Hacer un pedido nuevo"). Si es el mismo que encontramos
      // aquí, no se recupera ni se vuelve a avisar de él.
      const pedidoIgnoradoId = leerPedidoIgnorado(clienteToken);

      // Ahora el único criterio para saber si un pedido sigue siendo
      // modificable es si el almacén ya lo exportó (ADMIN > Pedidos
      // recibidos), sea la hora o el día que sea.
      const savedOrderExportado = savedOrder.enviadoEn
        ? await pedidoEstaExportado(savedOrder.pedidoStatsId)
        : true;

      if (cancelado) return;

      if (savedOrder.enviadoEn && savedOrderExportado) {
        limpiarPedidoDespuesEnvio();
        return;
      }

      const savedOrderIgnorado =
        pedidoIgnoradoId &&
        (savedOrder.pedidoStatsId === pedidoIgnoradoId ||
          savedOrder.enviadoEn === pedidoIgnoradoId);

      let pedidoPrevio =
        !savedOrderIgnorado && savedOrder.enviadoEn && !savedOrderExportado
          ? { enviadoEn: savedOrder.enviadoEn }
          : null;

      // Se guarda aparte (no como estado de React) porque este mismo id
      // puede acabar de determinarse unas líneas más abajo (si venía de
      // Supabase) y el estado pedidoStatsIdActual todavía no se habría
      // actualizado en este mismo ciclo de la función.
      let pedidoStatsIdParaComprobar = pedidoPrevio ? savedOrder.pedidoStatsId || null : null;

      if (clienteIdentificado?.id) {
        setComprobandoPedidoPrevio(true);
        try {
          const { data, error } = await supabase
            .from("pedidos_actuales")
            .select(
              "quantities, customer_name, notes, enviado_en, fecha_limite_edicion, pedido_stats_id"
            )
            .eq("cliente_id", clienteIdentificado.id)
            .maybeSingle();

          if (error) throw error;
          if (cancelado) return;

          const dataIgnorada =
            pedidoIgnoradoId &&
            (data?.pedido_stats_id === pedidoIgnoradoId ||
              data?.enviado_en === pedidoIgnoradoId);

          const dataExportado = data ? await pedidoEstaExportado(data.pedido_stats_id) : true;
          if (cancelado) return;

          if (data && !dataIgnorada && !dataExportado && !pedidoPrevio) {
            // No había nada guardado en este navegador: recuperamos el
            // pedido desde Supabase para poder seguir editándolo aquí
            // (por ejemplo, si lo envió desde otro dispositivo).
            setQuantities(
              data.quantities && typeof data.quantities === "object" ? data.quantities : {}
            );
            setCustomerName(data.customer_name || "");
            setNotes(data.notes || "");
            setPedidoEnviadoEn(data.enviado_en);
            setPedidoFechaLimiteEdicion(data.fecha_limite_edicion);
            setPedidoStatsIdActual(data.pedido_stats_id || null);
            pedidoPrevio = { enviadoEn: data.enviado_en };
            pedidoStatsIdParaComprobar = data.pedido_stats_id || null;
          }
        } catch (error) {
          console.error("No se pudo comprobar si había un pedido previo:", error);
        } finally {
          if (!cancelado) setComprobandoPedidoPrevio(false);
        }
      }

      // Aunque el pedido todavía no se haya exportado, si su QR ya se
      // pasó por caja (se jugó Ruleta/Bingo/Sorteo, aunque sea
      // solo una parte), ya no tiene sentido ofrecer "modificar": el
      // pedido ya se atendió en tienda, y modificarlo generaría un QR
      // distinto que no se correspondería con lo que ya se validó en caja.
      // En ese caso se trata directamente como un pedido nuevo, sin avisar.
      if (pedidoPrevio && !cancelado) {
        const pedidoStatsIdParaComprobarFinal = pedidoStatsIdParaComprobar;
        if (pedidoStatsIdParaComprobarFinal) {
          try {
            const { data: entitlement, error: entitlementError } = await supabase
              .from("game_entitlements")
              .select("roulette_plays_used, bingo_plays_used, sorteo_revelado")
              .eq("order_id", pedidoStatsIdParaComprobarFinal)
              .maybeSingle();

            if (entitlementError) throw entitlementError;

            let yaValidado = Boolean(
              entitlement &&
                (Number(entitlement.roulette_plays_used || 0) > 0 ||
                  Number(entitlement.bingo_plays_used || 0) > 0 ||
                  entitlement.sorteo_revelado === true)
            );

            // LojoPoly guarda sus tiradas aparte: si ya se tiró el dado con
            // el QR de ese pedido, también se considera pasado por caja.
            if (!yaValidado) {
              try {
                const { data: lojopolyJugado } = await supabase.rpc("lojopoly_pedido_jugado", {
                  p_order_id: String(pedidoStatsIdParaComprobarFinal),
                });
                yaValidado = lojopolyJugado === true;
              } catch {
                // Sin la migración de LojoPoly: se decide como antes.
              }
            }

            if (yaValidado) {
              if (!cancelado) limpiarPedidoDespuesEnvio();
              return;
            }
          } catch (error) {
            console.error("No se pudo comprobar si el QR del pedido previo ya se validó:", error);
            // Ante la duda (fallo de red, etc.) se sigue ofreciendo modificar,
            // igual que se hacía antes de esta comprobación.
          }
        }
      }

      if (pedidoPrevio && !cancelado) {
        setPedidoEnviadoActivo(true);
        setAvisoPedidoPrevio(pedidoPrevio);
        // Al reabrir la app con un pedido enviado pendiente, la pantalla
        // debe "reiniciar" al catálogo normal (con el aviso encima), no
        // quedarse en ninguna vista previa: ni el resumen del pedido
        // ("Cesta"), ni la ficha ampliada de un artículo, ni un buscador
        // con texto de una sesión anterior.
        setShowOrderSummary(false);
        setSelectedImage(null);
        setSearchInput("");
        setSearch("");
      }
    }

    comprobarPedidoPrevio();

    return () => {
      cancelado = true;
    };
  }, [cargandoCliente, clienteIdentificado?.id]);

  // El efecto de arriba (comprobarPedidoPrevio) solo se ejecuta UNA VEZ,
  // al montar el componente. En el móvil, sobre todo en la app "añadida a
  // pantalla de inicio" en iOS, tocar el icono para "volver a abrir" la
  // app muy a menudo NO recarga la página: el sistema simplemente
  // reanuda la misma sesión que se quedó en segundo plano (por ejemplo,
  // justo después de enviar el pedido y pasar a WhatsApp). Como no hay
  // recarga, este efecto de montaje no se vuelve a ejecutar, así que el
  // aviso de "pedido enviado, ¿modificar o empezar uno nuevo?" no llegaba
  // nunca a aparecer, y el cliente se quedaba viendo la última pantalla
  // en la que estuviera (p. ej. el Resumen del pedido) como si nada se
  // hubiera enviado.
  //
  // Este efecto cubre justo ese caso: cada vez que la app vuelve a primer
  // plano, si hay un pedido enviado activo con artículos en la cesta y
  // el cliente todavía no ha tomado una decisión sobre él esta sesión
  // (ver avisoPedidoPrevioResueltoRef), se muestra el aviso de nuevo y se
  // cierra cualquier vista (Resumen del pedido, ficha de artículo) que
  // pudiera taparlo.
  useEffect(() => {
    function alVolverVisible() {
      if (document.visibilityState !== "visible") return;
      if (avisoPedidoPrevioResueltoRef.current) return;
      if (avisoPedidoPrevio) return;
      if (!pedidoEnviadoActivo) return;
      if (!hayCantidadesConArticulos(quantities)) return;

      setAvisoPedidoPrevio({ enviadoEn: pedidoEnviadoEn });
      setShowOrderSummary(false);
      setSelectedImage(null);
    }

    document.addEventListener("visibilitychange", alVolverVisible);
    window.addEventListener("focus", alVolverVisible);
    window.addEventListener("pageshow", alVolverVisible);

    return () => {
      document.removeEventListener("visibilitychange", alVolverVisible);
      window.removeEventListener("focus", alVolverVisible);
      window.removeEventListener("pageshow", alVolverVisible);
    };
  }, [pedidoEnviadoActivo, avisoPedidoPrevio, pedidoEnviadoEn, quantities]);

  // El efecto de arriba solo comprueba si el pedido sigue sin exportar
  // UNA VEZ, al cargar la app. En el móvil es muy habitual dejar la app
  // abierta en segundo plano (p.ej. para ir a WhatsApp) mientras el
  // almacén exporta el pedido, y volver después sin llegar a recargar la
  // página del todo — sin este efecto, el aviso de "todavía puedes
  // modificarlo" se quedaba anclado al estado que tenía la primera vez,
  // hasta cerrar y reabrir la app entera. Aquí solo se vigila la
  // transición "ya se exportó -> bloquear"; no vuelve a mostrar el aviso
  // inicial si el cliente ya lo había aceptado y está editando a gusto.
  useEffect(() => {
    if (!pedidoEnviadoActivo || !pedidoStatsIdActual) return;

    async function revisarSiSigueExportable() {
      const exportado = await pedidoEstaExportado(pedidoStatsIdActual);
      if (exportado) limpiarPedidoDespuesEnvio();
    }

    function alVolverVisible() {
      if (document.visibilityState === "visible") revisarSiSigueExportable();
    }

    document.addEventListener("visibilitychange", alVolverVisible);
    window.addEventListener("focus", alVolverVisible);
    window.addEventListener("pageshow", alVolverVisible);

    // Red de seguridad además de los eventos de arriba: en el modo
    // "añadir a pantalla de inicio" de algunos móviles (sobre todo iOS),
    // los eventos de visibilidad/foco no siempre se disparan al volver a
    // la app, así que también se comprueba solo, cada 20 segundos,
    // mientras haya un pedido enviado activo en pantalla.
    const intervalo = setInterval(revisarSiSigueExportable, 20000);

    // Comprobación inmediata también al activarse este efecto (por si el
    // pedido ya estaba exportado desde antes de que se montara).
    revisarSiSigueExportable();

    return () => {
      document.removeEventListener("visibilitychange", alVolverVisible);
      window.removeEventListener("focus", alVolverVisible);
      window.removeEventListener("pageshow", alVolverVisible);
      clearInterval(intervalo);
    };
  }, [pedidoEnviadoActivo, pedidoStatsIdActual]);

  // No lee "favoritos" del cierre a propósito: recibe si ya era favorito
  // como segundo parámetro (quien la llama ya lo sabe, se lo pasa). Así
  // esta función mantiene siempre la misma identidad entre renders
  // (solo cambia si cambia el cliente), lo que permite que las
  // tarjetas de producto (React.memo) no tengan que volver a dibujarse
  // solo porque este favorito o aquel haya cambiado en OTRA tarjeta.
  const alternarFavorito = useCallback(async (articuloId, yaEsFavorito) => {
    if (!clienteIdentificado?.id) return;

    const idArticulo = String(articuloId);

    setErrorFavoritos("");
    setFavoritos((actuales) => {
      const siguientes = new Set(actuales);
      if (yaEsFavorito) siguientes.delete(idArticulo);
      else siguientes.add(idArticulo);
      return siguientes;
    });

    try {
      if (yaEsFavorito) {
        const { error } = await supabase
          .from("clientes_favoritos")
          .delete()
          .eq("cliente_id", clienteIdentificado.id)
          .eq("articulo_id", idArticulo);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("clientes_favoritos").insert({
          cliente_id: clienteIdentificado.id,
          articulo_id: idArticulo,
        });
        if (error) throw error;
      }
    } catch (error) {
      console.error("No se pudo actualizar el favorito:", error);
      setFavoritos((actuales) => {
        const siguientes = new Set(actuales);
        if (yaEsFavorito) siguientes.add(idArticulo);
        else siguientes.delete(idArticulo);
        return siguientes;
      });
      setErrorFavoritos("No se pudo guardar el favorito. Inténtalo de nuevo.");
    }
  }, [clienteIdentificado]);


  useEffect(() => {
    setCartonBingo(null);
    setMostrarBingo(false);
    setErrorBingo("");
    setPremiosBingo({ line: null, lineSpecial: null, bingo: null, special: null });
  }, [clienteIdentificado?.id]);

  useEffect(() => {
    let activo = true;
    async function cargarDisponibilidadBingo() {
      const { data, error } = await supabase
        .from("promociones_bingo")
        .select("*")
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false });
      if (!activo) return;
      if (error) {
        console.error("No se pudo comprobar la disponibilidad del Bingo:", error);
        setConfiguracionBingoCliente(null);
        return;
      }
      const hoy = getTodayISO();
      const promociones = data || [];
      const vigente = promociones.find((item) => item.activa && (!item.fecha_inicio || item.fecha_inicio <= hoy) && (!item.fecha_fin || item.fecha_fin >= hoy));
      setConfiguracionBingoCliente(vigente || null);
      if (!vigente) setMostrarBingo(false);
    }
    cargarDisponibilidadBingo();
    return () => { activo = false; };
  }, []);

  useEffect(() => {
    let activo = true;
    async function cargarDisponibilidadSorteo() {
      const { data, error } = await supabase
        .from("promociones_sorteo")
        .select("*")
        .order("created_at", { ascending: false });
      if (!activo) return;
      if (error) {
        console.error("No se pudo comprobar la disponibilidad del Sorteo:", error);
        setConfiguracionSorteoCliente(null);
        setMotivoSorteoNoDisponible(`Error al cargar: ${error.message || "sin detalle"}`);
        return;
      }
      const promociones = data || [];
      // El Sorteo NO caduca por fecha: sigue vigente mientras esté marcado
      // como activo en el Admin. Las fechas que pueda tener la fila
      // (fecha_inicio / fecha_fin) se ignoran a propósito.
      const vigente = promociones.find((item) => item.activa);
      // Los clientes de prueba NO juegan al Sorteo: rellenarían casillas de
      // la cuadrícula real (el servidor tampoco les da números).
      if (clienteIdentificado?.es_pruebas) {
        setConfiguracionSorteoCliente(null);
        setMotivoSorteoNoDisponible("No disponible para clientes de prueba");
        return;
      }
      setConfiguracionSorteoCliente(vigente || null);
      // Motivo visible en el botón (solo cuando no está disponible), para
      // no tener que abrir la consola del navegador en el móvil.
      if (vigente) setMotivoSorteoNoDisponible("");
      else if (promociones.length === 0) setMotivoSorteoNoDisponible("No hay ningún Sorteo creado");
      else setMotivoSorteoNoDisponible("Sorteo no activo");
    }
    cargarDisponibilidadSorteo();
    return () => { activo = false; };
  }, [clienteIdentificado?.es_pruebas]);

  useEffect(() => {
    let activo = true;
    async function cargarDepartamentosSorteo() {
      if (configuracionSorteoCliente?.modo !== "departamentos" || !configuracionSorteoCliente?.id) {
        setDepartamentosSorteoCliente([]);
        return;
      }
      const { data, error } = await supabase
        .from("promociones_sorteo_departamentos")
        .select("departamento_id")
        .eq("promocion_id", configuracionSorteoCliente.id);
      if (!activo) return;
      if (error) {
        console.error("No se pudieron cargar los departamentos del Sorteo:", error);
        setDepartamentosSorteoCliente([]);
        return;
      }
      setDepartamentosSorteoCliente((data || []).map((d) => d.departamento_id));
    }
    cargarDepartamentosSorteo();
    return () => { activo = false; };
  }, [configuracionSorteoCliente?.id, configuracionSorteoCliente?.modo]);

  useEffect(() => {
    let activo = true;
    async function cargarFechaLimitePropia() {
      // Además de la fecha límite, decide si este cliente sigue teniendo
      // Bingo: cartón activo, sin completar y dentro de su plazo. Los clientes
      // de pruebas siempre lo tienen.
      if (!clienteToken || !configuracionBingoPromo?.id) {
        setFechaLimiteBingoPropia(null);
        setBingoActivoCliente(false);
        return;
      }
      const { data, error } = await supabase.rpc("obtener_estado_carton_bingo", {
        p_customer_token: clienteToken,
      });
      if (!activo) return;
      const respuesta = Array.isArray(data) ? data[0] : data;
      const esPruebas = Boolean(clienteIdentificado?.es_pruebas);
      if (error || !respuesta?.ok) {
        setFechaLimiteBingoPropia(null);
        setBingoActivoCliente(esPruebas);
        return;
      }
      setFechaLimiteBingoPropia(respuesta.fecha_limite || null);
      const mismaEdicion =
        !respuesta.edition_id ||
        !configuracionBingoPromo.edition_id ||
        String(respuesta.edition_id) === String(configuracionBingoPromo.edition_id);
      const dentroDePlazo =
        !respuesta.fecha_limite || new Date(respuesta.fecha_limite).getTime() > Date.now();
      const cartonVivo =
        mismaEdicion && respuesta.estado_carton === "active" && !respuesta.completo && dentroDePlazo;
      setBingoActivoCliente(esPruebas || cartonVivo);
    }
    cargarFechaLimitePropia();
    return () => { activo = false; };
  }, [clienteToken, configuracionBingoPromo?.id, configuracionBingoPromo?.edition_id, clienteIdentificado?.es_pruebas]);

  useEffect(() => {
    let activo = true;

    async function cargarArticulosBingo() {
      const promocionId = configuracionBingoPromo?.id;
      if (!promocionId) {
        setArticulosBingoCliente([]);
        return;
      }

      const { data: reglas, error: reglasError } = await supabase
        .from("promociones_bingo_articulos")
        .select("articulo_id,codigo_articulo,nombre_articulo,cantidad_minima")
        .eq("promocion_id", promocionId);

      if (!activo) return;
      if (reglasError) {
        console.error("No se pudieron cargar los artículos del Bingo:", reglasError);
        setArticulosBingoCliente([]);
        return;
      }

      const ids = [...new Set((reglas || []).map((regla) => regla.articulo_id).filter(Boolean))];
      let articulos = [];

      if (ids.length > 0) {
        const { data, error } = await supabase
          .from("articulos")
          .select("id,codigo,permite_unidades")
          .in("id", ids);

        if (!activo) return;
        if (error) {
          console.error("No se pudieron completar los artículos del Bingo:", error);
          setArticulosBingoCliente([]);
          return;
        }
        articulos = data || [];
      }

      const articulosPorId = new Map(
        articulos.map((articulo) => [String(articulo.id), articulo])
      );

      setArticulosBingoCliente(
        (reglas || []).map((regla) => {
          const articulo = articulosPorId.get(String(regla.articulo_id)) || {};
          return {
            articuloId: regla.articulo_id,
            codigo: String(regla.codigo_articulo || articulo.codigo || "").trim(),
            nombre: String(regla.nombre_articulo || "").trim(),
            cantidadMinima: Math.max(1, Number(regla.cantidad_minima || 1)),
            permiteUnidades: Boolean(articulo.permite_unidades),
          };
        }).filter((regla) => regla.articuloId != null)
      );
    }

    cargarArticulosBingo();
    return () => { activo = false; };
  }, [configuracionBingoPromo?.id]);

  async function abrirMiBingo() {
    if (!clienteIdentificado?.id || !clienteToken || !configuracionBingoCliente) return;

    setMostrarBingo(true);
    if (cartonBingo) return;

    setCargandoBingo(true);
    setErrorBingo("");

    try {
      const nuevoCarton = crearCartonBingo90();
      const { data, error } = await supabase.rpc("ensure_customer_bingo_card", {
        p_token: clienteToken,
        p_carton: nuevoCarton,
      });

      if (error) throw error;
      const respuesta = Array.isArray(data) ? data[0] : data;

      if (!respuesta?.ok) {
        throw new Error(respuesta?.message || "No se pudo asignar tu cartón de Bingo.");
      }

      const resultado = respuesta.card_result || respuesta;
      const carton = resultado.carton || resultado.card || respuesta.card;
      const cartonId = resultado.carton_id || resultado.id || respuesta.carton_id;
      const editionId = resultado.edition_id || respuesta.edition_id;

      if (!cartonId || !carton || !editionId) {
        throw new Error("El cartón fue localizado, pero sus datos están incompletos.");
      }

      setCartonBingo({
        id: cartonId,
        card: carton,
        drawn_numbers: resultado.numeros_marcados || resultado.drawn_numbers || [],
        status: resultado.estado || resultado.status || "activo",
        edition_id: editionId,
        fecha_limite: resultado.fecha_limite || respuesta.fecha_limite || null,
        ronda: Number(resultado.ronda) || 1,
      });
      setFechaLimiteBingoPropia(resultado.fecha_limite || respuesta.fecha_limite || null);

      const hoy = getTodayISO();
      const { data: promocionesBingo, error: premiosError } = await supabase
        .from("promociones_bingo")
        .select("*")
        .order("updated_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false });

      if (premiosError) throw premiosError;

      const promocionesDisponibles = promocionesBingo || [];
      const promo = promocionesDisponibles.find((item) => {
        const inicioOk = !item.fecha_inicio || item.fecha_inicio <= hoy;
        const finOk = !item.fecha_fin || item.fecha_fin >= hoy;
        return item.activa && inicioOk && finOk;
      }) || promocionesDisponibles.find((item) => item.activa) || promocionesDisponibles[0] || null;

      if (!promo) throw new Error("El Bingo no está activo o ha finalizado.");
      setConfiguracionBingoCliente(promo);
      const prizeIds = [...new Set([promo?.premio_linea_articulo_id, promo?.premio_linea_especial_articulo_id, promo?.premio_bingo_articulo_id, promo?.premio_especial_articulo_id].filter(Boolean))];
      let prizeArticles = [];
      if (prizeIds.length) {
        const { data: articles } = await supabase.from("articulos").select("id,nombre,foto").in("id", prizeIds);
        prizeArticles = articles || [];
      }
      const articleById = new Map(prizeArticles.map((article) => [String(article.id), article]));
      const makePrize = (type) => {
        const id = promo?.[`premio_${type}_articulo_id`];
        const article = articleById.get(String(id || ""));
        return {
          active: Boolean(promo?.[`premio_${type}_activo`]),
          name: promo?.[`premio_${type}_nombre`] || article?.nombre || "",
          message: promo?.[`premio_${type}_mensaje`] || "",
          image: getPublicPhotoUrl(article?.foto),
        };
      };
      setPremiosBingo({
        line: makePrize("linea"),
        lineSpecial: { ...makePrize("linea_especial"), maxBalls: Number(promo?.premio_linea_especial_max_bolas) || 0 },
        bingo: makePrize("bingo"),
        special: { ...makePrize("especial"), maxBalls: Number(promo?.premio_especial_max_bolas) || 0 },
      });
    } catch (error) {
      console.error("No se pudo cargar el Bingo personal:", error);
      setErrorBingo(
        error?.message?.includes("JSON")
          ? "No se ha podido leer tu cartón."
          : "Todavía no tienes cartón para este Bingo. Debes completar un pedido que cumpla sus condiciones dentro de las fechas activas."
      );
    } finally {
      setCargandoBingo(false);
    }
  }

  // Cuando el cliente completa su cartón, en tienda se le abre el siguiente.
  // El móvil (con "Mi Bingo" abierto) lo detecta por las bolas nuevas y pide
  // aquí el cartón nuevo, sin cerrar la pantalla ni mostrar "Preparando…".
  async function refrescarCartonBingo() {
    if (!clienteToken) return;
    try {
      const { data, error } = await supabase.rpc("ensure_customer_bingo_card", {
        p_token: clienteToken,
        p_carton: crearCartonBingo90(),
      });
      if (error) throw error;
      const respuesta = Array.isArray(data) ? data[0] : data;
      if (!respuesta?.ok) return;

      const resultado = respuesta.card_result || respuesta;
      const carton = resultado.carton || resultado.card || respuesta.card;
      const cartonId = resultado.carton_id || resultado.id || respuesta.carton_id;
      const editionId = resultado.edition_id || respuesta.edition_id;
      if (!cartonId || !carton || !editionId) return;

      setCartonBingo((actual) =>
        actual && actual.id === cartonId
          ? actual
          : {
              id: cartonId,
              card: carton,
              drawn_numbers: resultado.numeros_marcados || resultado.drawn_numbers || [],
              status: resultado.estado || resultado.status || "activo",
              edition_id: editionId,
              fecha_limite: resultado.fecha_limite || respuesta.fecha_limite || null,
              ronda: Number(resultado.ronda) || 1,
            }
      );
      setFechaLimiteBingoPropia(resultado.fecha_limite || respuesta.fecha_limite || null);
    } catch (error) {
      console.error("No se pudo cargar el cartón nuevo de Bingo:", error);
    }
  }

  async function abrirMiSorteo() {
    if (!clienteToken) return;

    setMostrarMiSorteo(true);
    setCargandoSorteo(true);
    setErrorSorteo("");

    try {
      const { data, error } = await supabase.rpc("obtener_numeros_sorteo_cliente", {
        p_token: clienteToken,
      });
      if (error) throw error;
      setNumerosSorteoCliente(Array.isArray(data) ? data : []);

      // Fecha y hora en que se sorteó cada cuadrícula. Si falla, simplemente
      // no se enseña (no es imprescindible para ver los números).
      try {
        const { data: fechas } = await supabase
          .from("sorteo_editions")
          .select("numero, sorteo_inicio_at, resuelta_at")
          .eq("estado", "resuelta");
        setFechasSorteoCliente(
          Object.fromEntries(
            (fechas || [])
              .map((f) => [f.numero, Date.parse(f.sorteo_inicio_at || f.resuelta_at)])
              .filter(([, ms]) => Number.isFinite(ms))
          )
        );
      } catch (errorFechas) {
        console.error("No se pudieron cargar las fechas de los sorteos:", errorFechas);
      }
    } catch (error) {
      console.error("No se pudo cargar el Sorteo del cliente:", error);
      setErrorSorteo("No se han podido cargar tus números de Sorteo. Inténtalo de nuevo.");
    } finally {
      setCargandoSorteo(false);
    }
  }

  useEffect(() => {
    cargarConfiguracionRuleta();
  }, []);

  async function cargarConfiguracionRuleta() {
    try {
      const hoy = getTodayISO();

      const { data: promociones, error: promocionError } = await supabase
        .from("promociones_ruleta")
        .select("*")
        .eq("activa", true)
        .order("created_at", { ascending: true });

      if (promocionError) {
        throw promocionError;
      }

      const promocion = (promociones || []).find((item) => {
        const inicioOk = !item.fecha_inicio || item.fecha_inicio <= hoy;
        const finOk = !item.fecha_fin || item.fecha_fin >= hoy;
        return inicioOk && finOk;
      });

      if (!promocion) {
        setConfiguracionRuleta(null);
        setArticulosRuleta([]);
        setDepartamentosRuleta([]);
        setPremiosRuleta([]);
        return;
      }

      setConfiguracionRuleta(promocion);

      const { data: articulos, error: articulosError } = await supabase
        .from("promociones_ruleta_articulos")
        .select("*")
        .eq("promocion_id", promocion.id);

      if (articulosError) {
        throw articulosError;
      }

      setArticulosRuleta(articulos || []);

      const { data: departamentosPromo, error: departamentosPromoError } =
        await supabase
          .from("promociones_ruleta_departamentos")
          .select("departamento_id")
          .eq("promocion_id", promocion.id);

      if (departamentosPromoError) {
        throw departamentosPromoError;
      }

      setDepartamentosRuleta(departamentosPromo || []);

      const { data: premios, error: premiosError } = await supabase
        .from("promociones_ruleta_premios")
        .select("*")
        .eq("promocion_id", promocion.id)
        .eq("activo", true)
        .order("orden", { ascending: true })
        .order("created_at", { ascending: true });

      if (premiosError) {
        throw premiosError;
      }

      setPremiosRuleta(premios || []);
    } catch (error) {
      console.error("Error cargando configuración de ruleta:", error);
      setConfiguracionRuleta(null);
      setArticulosRuleta([]);
      setDepartamentosRuleta([]);
      setPremiosRuleta([]);
    }
  }

  useEffect(() => {
    const abrirPushSiempre = () => {
      setPushCerrado(false);
      setMostrarVolverPush(false);
    };

    const abrirPushSiLaAppVuelve = () => {
      if (document.visibilityState === "visible") {
        abrirPushSiempre();
      }
    };

    abrirPushSiempre();

    window.addEventListener("pageshow", abrirPushSiempre);
    window.addEventListener("focus", abrirPushSiempre);
    document.addEventListener("visibilitychange", abrirPushSiLaAppVuelve);

    return () => {
      window.removeEventListener("pageshow", abrirPushSiempre);
      window.removeEventListener("focus", abrirPushSiempre);
      document.removeEventListener("visibilitychange", abrirPushSiLaAppVuelve);
    };
  }, []);

  useEffect(() => {
    savePendingOrder({
      clienteToken,
      quantities,
      customerName,
      notes,
      enviadoEn: pedidoEnviadoEn,
      fechaLimiteEdicion: pedidoFechaLimiteEdicion,
      pedidoStatsId: pedidoStatsIdActual,
    });
  }, [
    clienteToken,
    quantities,
    customerName,
    notes,
    pedidoEnviadoEn,
    pedidoFechaLimiteEdicion,
    pedidoStatsIdActual,
  ]);

  useEffect(() => {
    const guardarAntesDeSalir = () => {
      savePendingOrder({
        clienteToken,
        quantities,
        customerName,
        notes,
        enviadoEn: pedidoEnviadoEn,
        fechaLimiteEdicion: pedidoFechaLimiteEdicion,
        pedidoStatsId: pedidoStatsIdActual,
      });
    };

    window.addEventListener("pagehide", guardarAntesDeSalir);
    document.addEventListener("visibilitychange", guardarAntesDeSalir);

    return () => {
      window.removeEventListener("pagehide", guardarAntesDeSalir);
      document.removeEventListener("visibilitychange", guardarAntesDeSalir);
    };
  }, [
    quantities,
    customerName,
    notes,
    pedidoEnviadoEn,
    pedidoFechaLimiteEdicion,
    pedidoStatsIdActual,
  ]);

  useEffect(() => {
    let viewport = document.querySelector("meta[name=viewport]");

    if (!viewport) {
      viewport = document.createElement("meta");
      viewport.setAttribute("name", "viewport");
      document.head.appendChild(viewport);
    }

    viewport.setAttribute(
      "content",
      "width=device-width, initial-scale=1, viewport-fit=cover"
    );

    document.documentElement.style.width = "100%";
    document.documentElement.style.maxWidth = "100%";
    document.documentElement.style.overflowX = "hidden";
    document.body.style.width = "100%";
    document.body.style.maxWidth = "100%";
    document.body.style.overflowX = "hidden";
    document.body.style.margin = "0";
    document.body.style.boxSizing = "border-box";
  }, []);

  useEffect(() => {
    // Mientras se edita una cantidad (y justo después, al cerrarse el
    // teclado) NO dejamos que la cabecera cambie de tamaño sola. Antes
    // reactivábamos el colapso automático a los pocos milisegundos, pero
    // ese tiempo fijo no siempre bastaba: si el teléfono tardaba un poco
    // más en cerrar el teclado, el reajuste de scroll del propio teléfono
    // competía con nuestro cambio de tamaño de cabecera y el artículo de
    // al lado se perdía igual que antes.
    //
    // Ahora dejamos la cabecera "congelada" en el tamaño que tuviera hasta
    // que el cliente hace un gesto de scroll de verdad con el dedo
    // (touchmove). A partir de ahí, vuelve a comportarse con normalidad.
    // Se congela tanto al EMPEZAR a editar como al TERMINAR (justo cuando
    // se cierra el teclado y el teléfono reajusta el scroll por su cuenta).
    bloqueColapsoCabeceraRef.current = true;
  }, [campoCantidadActivo]);

  useEffect(() => {
    const handleScroll = () => {
      if (bloqueColapsoCabeceraRef.current) return;
      setHeaderCollapsed(window.scrollY > 90);
    };

    // Antes, CUALQUIER touchmove desbloqueaba el colapso de cabecera, sin
    // mirar cuánto se había movido el dedo. Tocar con precisión un
    // objetivo pequeño (los recuadros de "Cajas"/"Unid.", mucho más
    // estrechos que el resto de la tarjeta) casi siempre viene acompañado
    // de un ligero temblor del dedo, que ya se contaba como "el cliente
    // quiere hacer scroll" y desbloqueaba el colapso ANTES de que el
    // propio teléfono hiciera su reajuste de scroll al abrir el teclado
    // — volviendo a colar el mismo fallo (la cabecera se expandía sola)
    // pero SOLO al tocar esos recuadros directamente, no el resto de la
    // tarjeta. Por eso ahora se exige un desplazamiento real (más de
    // 10px) antes de considerarlo un scroll manual de verdad.
    let touchStartY = null;

    const handleTouchStart = (event) => {
      touchStartY = event.touches?.[0]?.clientY ?? null;
    };

    const handleTouchMove = (event) => {
      const currentY = event.touches?.[0]?.clientY;
      if (touchStartY != null && currentY != null) {
        if (Math.abs(currentY - touchStartY) < 10) return;
      }

      // Gesto de scroll manual real del cliente: a partir de aquí la
      // cabecera vuelve a poder colapsarse/expandirse con normalidad.
      bloqueColapsoCabeceraRef.current = false;
    };

    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: true });

    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchmove", handleTouchMove);
    };
  }, []);

  // El cierre al tocar fuera del desplegable de Departamentos ya lo
  // gestiona el propio overlay (backdrop con onClick + panel con
  // stopPropagation), así que este listener global ya no hace falta
  // para eso. Se quitó porque, al pasar el menú a un portal (fuera del
  // DOM de departmentDropdownRef), CUALQUIER toque dentro del propio
  // menú —incluido el gesto de hacer scroll— hacía que
  // departmentDropdownRef.current.contains(event.target) diera false, y
  // el desplegable se cerraba en el instante de tocarlo, antes de poder
  // desplazar la lista.

  useEffect(() => {
    async function cargarCatalogo() {
      setCargando(true);
      setErrorCatalogo("");

      const { data: articulosData, error: articulosError } = await supabase
        .from("articulos")
        .select(`
          id,
          codigo,
          codigo_lojo,
          nombre,
          precio,
          activo,
          permite_unidades,
          novedad,
          oculto,
          foto,
          departamento_id,
          departamentos (
            id,
            nombre
          ),
          ofertas (
            id,
            texto,
            fecha_inicio,
            fecha_fin,
            es_push,
            push_titulo,
            push_activo
          )
        `)
        .order("nombre", { ascending: true });

      const { data: departamentosData } = await supabase
        .from("departamentos")
        .select("id, cod, nombre")
        .order("cod", { ascending: true, nullsFirst: false })
        .order("nombre", { ascending: true });

      const hoy = getTodayISO();

      let pushData = null;

      const { data: calendarioPushData, error: calendarioPushError } =
        await supabase
          .from("push_calendario")
          .select("id, fecha, push_id")
          .eq("fecha", hoy)
          .maybeSingle();

      if (calendarioPushError) {
        console.error(calendarioPushError);
      }

      if (calendarioPushData?.push_id) {
        const { data: pushOfertaData, error: pushOfertaError } = await supabase
          .from("push_ofertas")
          .select("*")
          .eq("id", calendarioPushData.push_id)
          .eq("activo", true)
          .maybeSingle();

        if (pushOfertaError) {
          console.error(pushOfertaError);
        }

        if (pushOfertaData) {
          let articulosPush = [];

          const { data: pushArticulosData, error: pushArticulosError } =
            await supabase
              .from("push_articulos")
              .select("*")
              .eq("push_id", pushOfertaData.id)
              .order("orden", { ascending: true });

          if (pushArticulosError) {
            console.error(pushArticulosError);
          }

          if (Array.isArray(pushArticulosData) && pushArticulosData.length > 0) {
            const idsArticulos = pushArticulosData
              .map((item) => item.articulo_id)
              .filter(Boolean);

            let articulosCatalogoPush = [];

            if (idsArticulos.length > 0) {
              const { data: articulosPushData, error: articulosPushError } =
                await supabase
                  .from("articulos")
                  .select("id, codigo, nombre, foto")
                  .in("id", idsArticulos);

              if (articulosPushError) {
                console.error(articulosPushError);
              }

              articulosCatalogoPush = articulosPushData || [];
            }

            articulosPush = pushArticulosData.map((item) => {
              const articuloCatalogo = articulosCatalogoPush.find(
                (articulo) => Number(articulo.id) === Number(item.articulo_id)
              );

              return {
                id: item.articulo_id ? String(item.articulo_id) : "",
                codigo:
                  item.codigo_articulo ||
                  articuloCatalogo?.codigo ||
                  "",
                nombre:
                  item.nombre_articulo ||
                  articuloCatalogo?.nombre ||
                  "Información",
                foto: articuloCatalogo?.foto || null,
                imagen_url: item.imagen_url || "",
                texto: item.texto || "",
                orden: item.orden || 1,
                comprable: item.comprable !== false && Boolean(item.articulo_id),
              };
            });
          }

          if (articulosPush.length === 0 && pushOfertaData.articulo_id) {
            const { data: articuloPushData, error: articuloPushError } =
              await supabase
                .from("articulos")
                .select("id, codigo, nombre, foto")
                .eq("id", pushOfertaData.articulo_id)
                .maybeSingle();

            if (articuloPushError) {
              console.error(articuloPushError);
            }

            articulosPush = [
              articuloPushData
                ? {
                    id: String(articuloPushData.id),
                    codigo: articuloPushData.codigo,
                    nombre: articuloPushData.nombre,
                    foto: articuloPushData.foto,
                    imagen_url: "",
                    texto:
                      pushOfertaData.descripcion ||
                      pushOfertaData.texto ||
                      "",
                    orden: 1,
                    comprable: true,
                  }
                : {
                    id: String(pushOfertaData.articulo_id || ""),
                    codigo: pushOfertaData.codigo_articulo,
                    nombre: pushOfertaData.nombre_articulo,
                    foto: null,
                    imagen_url: "",
                    texto:
                      pushOfertaData.descripcion ||
                      pushOfertaData.texto ||
                      "",
                    orden: 1,
                    comprable: Boolean(pushOfertaData.articulo_id),
                  },
            ];
          }

          pushData = {
            id: pushOfertaData.id,
            texto: pushOfertaData.descripcion || pushOfertaData.texto || "",
            push_titulo: pushOfertaData.titulo || "🔥 Ofertas del día",
            push_activo: Boolean(pushOfertaData.activo),
            articulos: articulosPush,
          };
        }
      }

      // Fallback temporal: si no hay Push Diario para hoy, mantiene el push antiguo.
      if (!pushData) {
        const { data: pushAntiguoData, error: pushAntiguoError } = await supabase
          .from("ofertas")
          .select(`
            id,
            texto,
            push_titulo,
            push_activo,
            articulos (
              id,
              codigo,
              nombre,
              foto
            )
          `)
          .eq("push_activo", true)
          .limit(1)
          .maybeSingle();

        if (pushAntiguoError) {
          console.error(pushAntiguoError);
        }

        pushData = pushAntiguoData
          ? {
              id: pushAntiguoData.id,
              texto: pushAntiguoData.texto || "",
              push_titulo: pushAntiguoData.push_titulo || "🔥 Oferta del día",
              push_activo: Boolean(pushAntiguoData.push_activo),
              articulos: pushAntiguoData.articulos
                ? [
                    {
                      id: String(pushAntiguoData.articulos.id),
                      codigo: pushAntiguoData.articulos.codigo,
                      nombre: pushAntiguoData.articulos.nombre,
                      foto: pushAntiguoData.articulos.foto,
                      imagen_url: "",
                      texto: pushAntiguoData.texto || "",
                      orden: 1,
                      comprable: true,
                    },
                  ]
                : [],
            }
          : null;
      }

      if (articulosError) {
        console.error(articulosError);
        setErrorCatalogo(t.catalogError);
      }

      // "Precio visible" y "Unidades por caja" se cargan aparte: si todavía
      // no se ha ejecutado migracion_precio_visible_unidades_caja.sql, el
      // catálogo carga igual que antes (precio visible = el que tenga precio).
      let articulosConExtras = articulosData || [];
      if (articulosConExtras.length) {
        const { data: extrasData, error: extrasError } = await supabase
          .from("articulos")
          .select("id, precio_visible, unidades_caja");
        if (extrasError) {
          console.warn("Precio visible / Unidades por caja no disponibles todavía:", extrasError.message);
        } else {
          const extrasPorId = new Map((extrasData || []).map((fila) => [String(fila.id), fila]));
          articulosConExtras = articulosConExtras.map((articulo) => {
            const extra = extrasPorId.get(String(articulo.id));
            return {
              ...articulo,
              precio_visible: Boolean(extra?.precio_visible),
              unidades_caja: extra?.unidades_caja ?? null,
            };
          });
        }
      }

      setArticulos(articulosConExtras);
      setDepartamentos(
        Array.from(
          new Map(
            (departamentosData || [])
              .filter((departamento) => {
                const nombre = String(departamento.nombre || "").trim();
                return (
                  nombre &&
                  nombre !== "NOVEDAD" &&
                  nombre !== "OFERTAS" &&
                  nombre !== "TODOS" &&
                  nombre !== "ARTÍCULOS BUSCADOS"
                );
              })
              .map((departamento) => [
                String(departamento.nombre || "").trim(),
                {
                  ...departamento,
                  nombre: String(departamento.nombre || "").trim(),
                },
              ])
          ).values()
        )
      );
      setPushOferta(pushData || null);
      setCargando(false);
    }

    cargarCatalogo();

    // Si alguien corrige un artículo en el Admin (por ejemplo su Código
    // Lojo) mientras un cliente ya tiene la app abierta, sin esto el
    // cliente se quedaría con los datos con los que cargó la página la
    // primera vez, aunque pasen horas o días sin cerrar la pestaña — y
    // cualquier pedido que hiciera mientras tanto arrastraría el dato
    // antiguo. Con esta suscripción, en cuanto cambia algo en "articulos"
    // se vuelve a pedir el catálogo entero, así todas las pestañas
    // abiertas quedan al día enseguida.
    const canalArticulos = supabase
      .channel("articulos-cambios")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "articulos" },
        () => {
          cargarCatalogo();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(canalArticulos);
    };
  }, [t.catalogError]);

  const ordenarProductos = (lista) =>
    [...lista].sort((a, b) =>
      String(a.name || a.nombre || "").localeCompare(
        String(b.name || b.nombre || ""),
        "es",
        { sensitivity: "base" }
      )
    );

  const codigosRuleta = useMemo(() => {
    return new Set(
      articulosRuleta
        .map((item) => normalizePromoValue(item.codigo_articulo))
        .filter(Boolean)
    );
  }, [articulosRuleta]);

  const idsArticulosRuleta = useMemo(() => {
    return new Set(
      articulosRuleta
        .map((item) => normalizePromoValue(item.articulo_id))
        .filter(Boolean)
    );
  }, [articulosRuleta]);

  const nombresArticulosRuleta = useMemo(() => {
    return new Set(
      articulosRuleta
        .map((item) => normalizePromoValue(item.nombre_articulo))
        .filter(Boolean)
    );
  }, [articulosRuleta]);

  const idsDepartamentosRuleta = useMemo(() => {
    return new Set(
      departamentosRuleta
        .map((item) => normalizePromoValue(item.departamento_id))
        .filter(Boolean)
    );
  }, [departamentosRuleta]);

  const cantidadesMinimasRuletaPorArticulo = useMemo(() => {
    // Se usan mapas separados por tipo de clave (id / código / nombre) en
    // lugar de un único Map compartido. Antes, al mezclar todas las claves
    // en el mismo Map, el id numérico interno de un artículo (p. ej. 1)
    // podía coincidir con el código de otro artículo distinto (p. ej. el
    // código "1"), y uno pisaba el mínimo del otro según el orden de
    // procesamiento. Eso provocaba que el artículo con código 1 (mínimo 20
    // cajas) mostrara el mínimo configurado para otro artículo cuyo id
    // interno era también "1".
    const porId = new Map();
    const porCodigo = new Map();
    const porNombre = new Map();

    articulosRuleta.forEach((item) => {
      const cantidadMinima = obtenerCantidadMinimaRuletaArticulo(item);

      const claveId = normalizePromoValue(item.articulo_id);
      const claveCodigo = normalizePromoValue(item.codigo_articulo);
      const claveNombre = normalizePromoValue(item.nombre_articulo);

      if (claveId) porId.set(claveId, cantidadMinima);
      if (claveCodigo) porCodigo.set(claveCodigo, cantidadMinima);
      if (claveNombre) porNombre.set(claveNombre, cantidadMinima);
    });

    return { porId, porCodigo, porNombre };
  }, [articulosRuleta]);

  // El Bingo, a diferencia de la Ruleta, identifica los artículos
  // EXCLUSIVAMENTE por id (así es como registrar_pedido_bingo los valida),
  // así que aquí solo hace falta un mapa por id.
  const idsArticulosBingo = useMemo(() => {
    return new Set(
      articulosBingoCliente
        .map((item) => normalizePromoValue(item.articuloId))
        .filter(Boolean)
    );
  }, [articulosBingoCliente]);

  const cantidadesMinimasBingoPorArticulo = useMemo(() => {
    const porId = new Map();
    articulosBingoCliente.forEach((item) => {
      const claveId = normalizePromoValue(item.articuloId);
      if (claveId) porId.set(claveId, Math.max(1, Number(item.cantidadMinima || 1)));
    });
    return porId;
  }, [articulosBingoCliente]);

  const productos = useMemo(() => {
    return ordenarProductos(
      articulos
        .filter((articulo) => articulo.activo)
        .map((articulo) => {
        const oferta = getActiveOffer(articulo.ofertas);
        const articuloId = normalizePromoValue(articulo.id);
        // Usamos el Código Lojo (no el código interno) para que coincida
        // con lo que guarda el Admin de Ruleta y con lo que se guarda en
        // cada pedido; así la comprobación de "¿este artículo cuenta para
        // la ruleta?" es consistente en toda la app.
        const codigoArticulo = normalizePromoValue(articulo.codigo_lojo);
        const nombreArticulo = normalizePromoValue(articulo.nombre);
        // El Cliente Comodín no juega a nada: tampoco a la Ruleta.
        const participaRuleta =
          !esComodin &&
          (idsArticulosRuleta.has(articuloId) ||
            codigosRuleta.has(codigoArticulo) ||
            nombresArticulosRuleta.has(nombreArticulo));
        const cantidadMinimaRuleta =
          cantidadesMinimasRuletaPorArticulo.porId.get(articuloId) ||
          cantidadesMinimasRuletaPorArticulo.porCodigo.get(codigoArticulo) ||
          cantidadesMinimasRuletaPorArticulo.porNombre.get(nombreArticulo) ||
          1;
        const participaBingo = idsArticulosBingo.has(articuloId);
        const cantidadMinimaBingo = cantidadesMinimasBingoPorArticulo.get(articuloId) || 1;

        return {
          id: String(articulo.id),
          codigo: articulo.codigo,
          codigo_lojo: articulo.codigo_lojo,
          departamento_id: articulo.departamento_id,
          idnum: articulo.codigo,
          nombre: articulo.nombre,
          name: articulo.nombre,
          foto: articulo.foto,
          image: getPublicPhotoUrl(articulo.foto),
          precio: articulo.precio,
          precio_visible: articulo.precio_visible,
          unidades_caja: articulo.unidades_caja,
          permite_unidades: articulo.permite_unidades,
          novedad: articulo.novedad,
          oculto: articulo.oculto,
          departamento: String(articulo.departamentos?.nombre || "").trim(),
          department: String(articulo.departamentos?.nombre || "").trim(),
          offerText: oferta?.texto || "",
          ofertas: articulo.ofertas || [],
          participaRuleta,
          cantidadMinimaRuleta,
          participaBingo,
          cantidadMinimaBingo,
        };
      })
    );
  }, [
    articulos,
    codigosRuleta,
    idsArticulosRuleta,
    nombresArticulosRuleta,
    cantidadesMinimasRuletaPorArticulo,
    idsArticulosBingo,
    cantidadesMinimasBingoPorArticulo,
    esComodin,
  ]);

  const productosVisibles = useMemo(
    () => productos.filter((product) => !product.oculto),
    [productos]
  );

  const productosConOferta = useMemo(
    () =>
      ordenarProductos(
        productosVisibles.filter((product) =>
          String(product.offerText || "").trim()
        )
      ),
    [productosVisibles]
  );

  const productosNovedad = useMemo(
    () => ordenarProductos(productosVisibles.filter((product) => product.novedad)),
    [productosVisibles]
  );

  const productosRuleta = useMemo(
    () =>
      ordenarProductos(
        productosVisibles.filter((product) => product.participaRuleta)
      ),
    [productosVisibles]
  );

  // El departamento de Bingo, igual que el de Ruleta, es exclusivo de
  // clientes identificados (entran con su enlace personal): un visitante
  // anónimo no debe ni verlo en el desplegable de departamentos.
  const productosBingo = useMemo(
    () =>
      clienteIdentificado
        ? ordenarProductos(
            productosVisibles.filter((product) => product.participaBingo)
          )
        : [],
    [productosVisibles, clienteIdentificado]
  );

  const departamentosCatalogo = useMemo(() => {
    const grupos = [];

    if (productosConOferta.length > 0) {
      grupos.push({
        name: "OFERTAS",
        products: ordenarProductos(productosConOferta),
      });
    }

    if (productosNovedad.length > 0) {
      grupos.push({
        name: "NOVEDAD",
        products: ordenarProductos(productosNovedad),
      });
    }

    if (productosRuleta.length > 0) {
      grupos.push({
        name: "RULETA",
        products: ordenarProductos(productosRuleta),
      });
    }

    if (productosBingo.length > 0) {
      grupos.push({
        name: "BINGO",
        products: ordenarProductos(productosBingo),
      });
    }

    departamentos.forEach((departamento) => {
      const nombreDepartamento = String(departamento.nombre || "").trim();

      if (
        !nombreDepartamento ||
        nombreDepartamento === "NOVEDAD" ||
        nombreDepartamento === "OFERTAS" ||
        nombreDepartamento === "RULETA" ||
        nombreDepartamento === "BINGO" ||
        nombreDepartamento === "TODOS" ||
        nombreDepartamento === "ARTÍCULOS BUSCADOS" ||
        nombreDepartamento === "OTROS ARTÍCULOS"
      ) {
        return;
      }

      const products = ordenarProductos(
        productosVisibles.filter(
          (product) => product.department === nombreDepartamento
        )
      );

      if (products.length > 0) {
        grupos.push({
          name: nombreDepartamento,
          products,
        });
      }
    });

    return grupos;
  }, [
    departamentos,
    productosVisibles,
    productosConOferta,
    productosNovedad,
    productosRuleta,
    productosBingo,
    soloFavoritos,
    clienteIdentificado,
    favoritos,
    departamentos,
  ]);

  const departmentOptions = useMemo(() => {
    const uniqueDepartments = Array.from(
      new Map(
        departamentosCatalogo.map((department) => [department.name, department])
      ).values()
    );

    return [
      {
        name: "TODOS",
        label: t.allDepartments,
        count: productosVisibles.length,
      },
      ...uniqueDepartments.map((department) => ({
        name: department.name,
        label: getDepartmentLabel(department.name, language),
        count: department.products.length,
      })),
    ];
  }, [departamentosCatalogo, language, productosVisibles.length, t.allDepartments]);

  // Índice de búsqueda tolerante (se prepara una vez por catálogo).
  const indiceBusqueda = useMemo(() => crearIndiceBusqueda(productos), [productos]);

  const filteredDepartments = useMemo(() => {
    const cleanSearch = search.trim();

    // Búsqueda tolerante: palabras juntas/separadas, plurales, pequeñas
    // faltas, abreviaturas (S/A, S/G…), medidas ("2 litros" = 2L) y
    // sinónimos. Ver src/utils/busquedaTolerante.js.
    const coincideConBusqueda = cleanSearch
      ? crearBuscador(cleanSearch, indiceBusqueda)
      : () => true;

    const filterBySearch = (lista) =>
      cleanSearch ? lista.filter((product) => coincideConBusqueda(product)) : lista;

    if (soloFavoritos && clienteIdentificado) {
      const favoritosVisibles = filterBySearch(
        productosVisibles.filter((product) => favoritos.has(String(product.id)))
      );

      // Mantiene juntos los artículos de cada departamento siguiendo el orden
      // configurado en Administración. Dentro de cada departamento se ordenan
      // alfabéticamente. Los nombres de los departamentos no se muestran.
      const ordenDepartamentos = departamentos
        .map((departamento) => String(departamento.nombre || "").trim())
        .filter(
          (nombre) =>
            nombre &&
            !["NOVEDAD", "OFERTAS", "RULETA", "BINGO", "TODOS", "ARTÍCULOS BUSCADOS"].includes(
              nombre
            )
        );

      const productosFavoritos = [];
      const idsIncluidos = new Set();

      ordenDepartamentos.forEach((nombreDepartamento) => {
        ordenarProductos(
          favoritosVisibles.filter(
            (product) => product.department === nombreDepartamento
          )
        ).forEach((product) => {
          const id = String(product.id);
          if (!idsIncluidos.has(id)) {
            idsIncluidos.add(id);
            productosFavoritos.push(product);
          }
        });
      });

      // Por seguridad, añade al final cualquier artículo cuyo departamento ya
      // no exista en la configuración, agrupándolo también por departamento.
      const restantes = favoritosVisibles
        .filter((product) => !idsIncluidos.has(String(product.id)))
        .sort((a, b) => {
          const porDepartamento = String(a.department || "").localeCompare(
            String(b.department || ""),
            "es",
            { sensitivity: "base" }
          );
          return porDepartamento ||
            String(a.name || a.nombre || "").localeCompare(
              String(b.name || b.nombre || ""),
              "es",
              { sensitivity: "base" }
            );
        });

      productosFavoritos.push(...restantes);

      return productosFavoritos.length > 0
        ? [{ name: "MIS FAVORITOS", products: productosFavoritos }]
        : [];
    }

    if (selectedDepartment !== "TODOS") {
      let selectedProducts = [];

      if (selectedDepartment === "NOVEDAD") {
        selectedProducts = productosNovedad;
      } else if (selectedDepartment === "OFERTAS") {
        selectedProducts = productosConOferta;
      } else if (selectedDepartment === "RULETA") {
        selectedProducts = productosRuleta;
      } else if (selectedDepartment === "BINGO") {
        selectedProducts = productosBingo;
      } else {
        selectedProducts = productosVisibles.filter(
          (product) => product.department === selectedDepartment
        );
      }

      const esDepartamentoReal = !["NOVEDAD", "OFERTAS", "RULETA", "BINGO"].includes(
        selectedDepartment
      );

      // Al elegir un departamento real en el desplegable, sus artículos se
      // ordenan por UBICACIÓN de almacén (código, orden natural) y, dentro
      // de cada ubicación, alfabéticamente. Los artículos sin ubicación van
      // al final, también por orden alfabético. Los grupos promocionales
      // (NOVEDAD, OFERTAS, RULETA, BINGO) siguen solo por orden alfabético.
      selectedProducts = esDepartamentoReal
        ? [...filterBySearch(selectedProducts)].sort((a, b) =>
            compararPorUbicacion(
              ubicacionPorArticulo[String(a.id)]?.codigo,
              a.name || a.nombre,
              ubicacionPorArticulo[String(b.id)]?.codigo,
              b.name || b.nombre
            )
          )
        : ordenarProductos(filterBySearch(selectedProducts));

      return selectedProducts.length > 0
        ? [
            {
              name: selectedDepartment,
              products: selectedProducts,
            },
          ]
        : [];
    }

    // En "TODOS" solo cuentan los departamentos de verdad, haya búsqueda o
    // no. Los grupos promocionales (OFERTAS, NOVEDAD, RULETA, BINGO) repiten
    // artículos que ya están en su departamento real, y el mismo artículo
    // salía varias veces. Esos grupos siguen disponibles eligiéndolos en el
    // desplegable de departamentos.
    const GRUPOS_PROMOCIONALES = ["OFERTAS", "NOVEDAD", "RULETA", "BINGO"];

    const visibleDepartments = departamentosCatalogo
      .filter((department) => !GRUPOS_PROMOCIONALES.includes(department.name))
      .map((department) => ({
        ...department,
        // Dentro de cada departamento: por UBICACIÓN y, dentro de cada
        // ubicación, alfabéticamente (sin ubicación, al final).
        products: [...filterBySearch(department.products)].sort((a, b) =>
          compararPorUbicacion(
            ubicacionPorArticulo[String(a.id)]?.codigo,
            a.name || a.nombre,
            ubicacionPorArticulo[String(b.id)]?.codigo,
            b.name || b.nombre
          )
        ),
      }))
      .filter((department) => department.products.length > 0);

    // Artículos visibles que no están en ningún departamento real (p. ej.
    // solo aparecían en un grupo promocional) y, al buscar, también los
    // ocultos: cada uno aparece UNA sola vez, en un grupo final, para que
    // quitar los grupos promocionales no haga desaparecer ningún artículo.
    const yaMostrados = new Set(
      visibleDepartments.flatMap((department) => department.products.map((product) => String(product.id)))
    );
    const sueltos = [];
    [
      ...filterBySearch(productosVisibles),
      ...(cleanSearch
        ? productos
            .filter((product) => product.oculto)
            .filter((product) => coincideConBusqueda(product))
        : []),
    ].forEach((product) => {
      const id = String(product.id);
      if (yaMostrados.has(id)) return;
      yaMostrados.add(id);
      sueltos.push(product);
    });

    if (sueltos.length > 0) {
      visibleDepartments.push({
        name: cleanSearch ? "ARTÍCULOS BUSCADOS" : "OTROS ARTÍCULOS",
        products: ordenarProductos(sueltos),
      });
    }

    return visibleDepartments;
  }, [
    search,
    selectedDepartment,
    departamentosCatalogo,
    productos,
    productosVisibles,
    productosNovedad,
    productosConOferta,
    productosRuleta,
    productosBingo,
    ubicacionPorArticulo,
    indiceBusqueda,
  ]);

  // Con cientos de artículos (y su foto) en el catálogo, montar TODAS
  // las tarjetas en el DOM de golpe —o incluso ir montándolas poco a
  // poco pero dejarlas todas ahí— es lo que hacía que la app fuera
  // lenta: cuantas más tarjetas llevaba montadas, más trabajo de scroll
  // y de memoria para el móvil, en CUALQUIER navegador.
  //
  // Aquí cada departamento solo "existe" de verdad (con sus fotos) si
  // está cerca de la pantalla; el resto se queda como un simple hueco
  // vacío del tamaño aproximado que ocuparía, así el scroll no da
  // saltos. En cuanto ese hueco se acerca a la pantalla, se rellena con
  // las tarjetas reales. Una vez rellenado no se vuelve a vaciar (para
  // no dar tirones al subir y bajar), así que si el cliente hace scroll
  // por todo el catálogo, todo acaba montado igualmente — la diferencia
  // es que nunca se monta más de lo que hace falta EN CADA MOMENTO.
  //
  // Usamos IntersectionObserver (no una propiedad de CSS moderna) a
  // propósito: lo soportan prácticamente todos los móviles desde 2019,
  // no solo los últimos iPhone.
  const departmentSectionRefs = useRef({});
  const [seccionesVisibles, setSeccionesVisibles] = useState(() => new Set());

  useEffect(() => {
    // Al cambiar de departamento, buscar o filtrar, empezamos de nuevo
    // mostrando solo los 2 primeros grupos (lo que se ve nada más
    // entrar); el resto se irá rellenando según se haga scroll.
    setSeccionesVisibles(new Set(filteredDepartments.slice(0, 2).map((d) => d.name)));
  }, [filteredDepartments]);

  useEffect(() => {
    // Si se salta a un artículo concreto (por ejemplo desde un push),
    // forzamos a que su departamento esté montado ya, para que el
    // artículo exista en el DOM y el scroll automático lo encuentre.
    if (!articuloDestacado) return;
    const department = filteredDepartments.find((d) =>
      d.products.some((product) => product.id === articuloDestacado)
    );
    if (!department) return;
    setSeccionesVisibles((actuales) => {
      if (actuales.has(department.name)) return actuales;
      const siguientes = new Set(actuales);
      siguientes.add(department.name);
      return siguientes;
    });
  }, [articuloDestacado, filteredDepartments]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      // Navegador muy antiguo sin soporte: mostramos todo directamente
      // en vez de dejar huecos vacíos que nunca se rellenarían.
      setSeccionesVisibles(new Set(filteredDepartments.map((d) => d.name)));
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        setSeccionesVisibles((actuales) => {
          let siguientes = actuales;
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            const nombre = entry.target.dataset.departmentName;
            if (nombre && !siguientes.has(nombre)) {
              if (siguientes === actuales) siguientes = new Set(actuales);
              siguientes.add(nombre);
            }
          });
          return siguientes;
        });
      },
      // Empezamos a montar un poco antes de que la sección entre en
      // pantalla, para que al llegar el usuario ya la vea lista.
      { rootMargin: "600px 0px 600px 0px" }
    );

    Object.values(departmentSectionRefs.current).forEach((element) => {
      if (element) observer.observe(element);
    });

    return () => observer.disconnect();
  }, [filteredDepartments]);

  const ALTURA_FILA_ESTIMADA = 268;
  const alturaEstimadaSeccion = (department) => {
    const filas = Math.ceil(department.products.length / 2);
    const alturaCabecera = soloFavoritos && clienteIdentificado ? 0 : 46;
    return alturaCabecera + filas * ALTURA_FILA_ESTIMADA;
  };

  const orderedItems = useMemo(() => {
    return Object.entries(quantities)
      .map(([productId, quantity]) => {
        const product = productos.find((item) => item.id === productId);
        if (!product) return null;

        const boxes = Number(quantity.boxes || 0);
        const units = product.permite_unidades
          ? Number(quantity.units || 0)
          : 0;
        const itemNotes = quantity.notes || "";

        if (!boxes && !units && !itemNotes.trim()) return null;

        return {
          product,
          boxes,
          units,
          notes: itemNotes,
          // Ubicación de almacén (o null). La usa también el WhatsApp.
          ubicacion: ubicacionPorArticulo[String(product.id)] || null,
        };
      })
      .filter(Boolean)
      .sort((a, b) =>
        compararPorUbicacion(
          a.ubicacion?.codigo,
          a.product.name,
          b.ubicacion?.codigo,
          b.product.name,
          a.product.department || a.product.departamento,
          b.product.department || b.product.departamento
        )
      );
  }, [quantities, productos, ubicacionPorArticulo]);

  const selectedCount = orderedItems.filter(
    (item) => item.boxes > 0 || item.units > 0
  ).length;

  // Valoración aproximada (solo se enseña con más de 5 artículos distintos).
  const valoracionPedido = useMemo(
    () => calcularValoracionPedido(orderedItems),
    [orderedItems]
  );

  const obtenerResumenPedidoRuleta = (itemsPedido = []) => {
    if (!configuracionRuleta || articulosRuleta.length === 0) {
      return null;
    }

    const variedadMinima = Math.max(
      1,
      Number(configuracionRuleta.variedad_minima || 1)
    );

    const reglasPorCodigo = new Map(
      articulosRuleta
        .map((item) => {
          const codigo = normalizarCodigoRuleta(item.codigo_articulo);
          if (!codigo) return null;

          return [codigo, obtenerCantidadMinimaRuletaArticulo(item)];
        })
        .filter(Boolean)
    );

    const codigosValidos = new Set();

    itemsPedido.forEach((item) => {
      if (!item?.product?.participaRuleta) return;

      const codigoArticulo = normalizarCodigoRuleta(
        item.product.codigo || item.product.idnum || item.product.id || ""
      );
      const cantidadMinima = reglasPorCodigo.get(codigoArticulo) || 1;

      if (articuloPedidoCumpleCantidadMinimaRuleta(item, cantidadMinima)) {
        codigosValidos.add(codigoArticulo || item.product.id);
      }
    });

    const variedadActual = codigosValidos.size;
    const tiradasConseguidas = Math.floor(variedadActual / variedadMinima);
    const variedadParaSiguienteTirada = variedadActual % variedadMinima;
    const variedadRestante = Math.max(0, variedadMinima - variedadActual);
    const variedadRestanteSiguienteTirada =
      variedadParaSiguienteTirada === 0
        ? variedadMinima
        : variedadMinima - variedadParaSiguienteTirada;

    return {
      cumple: tiradasConseguidas > 0,
      variedadActual,
      variedadMinima,
      variedadRestante,
      tiradasConseguidas,
      variedadParaSiguienteTirada,
      variedadRestanteSiguienteTirada,
    };
  };

  const resumenRuletaPedido = useMemo(
    () => (esComodin ? null : obtenerResumenPedidoRuleta(orderedItems)),
    [orderedItems, configuracionRuleta, articulosRuleta, esComodin]
  );

  const resumenSorteoPedido = useMemo(() => {
    if (!configuracionSorteoCliente) return null;

    const variedadMinima = Math.max(1, Number(configuracionSorteoCliente.variedad_minima || 10));
    const maximoPorPedido = Math.max(
      1,
      Number(configuracionSorteoCliente.maximo_numeros_pedido || 4)
    );
    const maximoPorDia = Math.max(
      1,
      Number(configuracionSorteoCliente.maximo_numeros_dia || 4)
    );
    const departamentosPermitidos = new Set(departamentosSorteoCliente.map((id) => String(id)));

    const articulosValidos = new Set();

    orderedItems.forEach((item) => {
      // Solo cuentan las cajas: las unidades sueltas no dan número de Sorteo.
      const cajas = Number(item.boxes || 0);
      if (cajas <= 0) return;

      if (configuracionSorteoCliente.modo === "departamentos") {
        const departamentoId = String(item?.product?.departamento_id ?? "");
        if (!departamentoId || !departamentosPermitidos.has(departamentoId)) return;
      }

      articulosValidos.add(item?.product?.id);
    });

    const variedadActual = articulosValidos.size;
    const numerosSinTope = Math.floor(variedadActual / variedadMinima);
    const numerosConseguidos = Math.min(numerosSinTope, maximoPorPedido);
    const topeAlcanzado = numerosSinTope >= maximoPorPedido;
    const variedadParaSiguiente = variedadActual % variedadMinima;
    const variedadRestanteSiguiente =
      variedadParaSiguiente === 0 ? variedadMinima : variedadMinima - variedadParaSiguiente;

    return {
      cumple: numerosConseguidos > 0,
      variedadActual,
      variedadMinima,
      numerosConseguidos,
      maximoPorPedido,
      maximoPorDia,
      topeAlcanzado,
      variedadRestante: Math.max(0, variedadMinima - variedadActual),
      variedadRestanteSiguiente,
    };
  }, [
    orderedItems,
    configuracionSorteoCliente,
    departamentosSorteoCliente,
  ]);

  const resumenBingoPedido = useMemo(() => {
    if (!clienteIdentificado?.id || !configuracionBingoCliente) return null;
    // Si RLS no permite leer las reglas desde el navegador, no mostramos un
    // resultado falso. La validación definitiva se hace al enviar mediante RPC.
    if (!Array.isArray(articulosBingoCliente) || articulosBingoCliente.length === 0) return null;

    const variedadMinima = Math.max(
      1,
      Number(configuracionBingoCliente.variedad_minima || 1)
    );

    const articulosValidos = new Set();

    orderedItems.forEach((item) => {
      const regla = buscarReglaBingoParaItem(item, articulosBingoCliente);
      if (!regla) return;

      const articuloId = String(regla.articuloId);

      const cajas = Number(item.boxes || 0);
      const unidades = Number(item.units || 0);
      const cumpleCantidad = regla.permiteUnidades
        ? cajas > 0 || unidades >= regla.cantidadMinima
        : cajas >= regla.cantidadMinima;

      if (cumpleCantidad) articulosValidos.add(articuloId);
    });

    const variedadActual = articulosValidos.size;
    const cumple = variedadActual >= variedadMinima;
    // Si por lo que sea la promoción de Bingo aún no está cargada en este
    // momento (configuracionBingoCliente == null), NO debe caerse a "1": el
    // Bingo siempre se juega en bloques de 3 bolas, nunca de 1 en 1.
    const bolasPorBloque = Math.max(1, Number(configuracionBingoCliente.bolas_por_pedido || 3));
    const bloquesCumplidos = cumple ? Math.floor(variedadActual / variedadMinima) : 0;

    return {
      cumple,
      variedadActual,
      variedadMinima,
      variedadRestante: Math.max(0, variedadMinima - variedadActual),
      bolasConseguidas: bloquesCumplidos * bolasPorBloque,
      bolasPorBloque,
    };
  }, [
    orderedItems,
    clienteIdentificado?.id,
    configuracionBingoCliente,
    articulosBingoCliente,
  ]);

  const obtenerEstadoArticuloRuleta = (product, quantity = {}) => {
    if (!product?.participaRuleta) return null;

    const minimo = Math.max(1, Number(product.cantidadMinimaRuleta || 1));
    const cajas = Number(quantity.boxes || 0);
    const unidades = Number(quantity.units || 0);

    if (product.permite_unidades) {
      if (cajas > 0 || unidades >= minimo) {
        return {
          completo: true,
          texto: "✓ Este artículo ya cuenta para la Ruleta",
        };
      }

      // Sin nada de cantidad metida todavía no mostramos aviso: el badge
      // de Ruleta junto al nombre del artículo ya indica el mínimo.
      if (unidades === 0) return null;

      return {
        completo: false,
        texto: `Te faltan ${Math.max(0, minimo - unidades)} unidades para que cuente`,
      };
    }

    if (cajas >= minimo) {
      return {
        completo: true,
        texto: "✓ Este artículo ya cuenta para la Ruleta",
      };
    }

    if (cajas === 0) return null;

    return {
      completo: false,
      texto: `Te faltan ${Math.max(0, minimo - cajas)} cajas para que cuente`,
    };
  };

  // Igual que obtenerEstadoArticuloRuleta, pero para Bingo. Bingo es
  // exclusivo de clientes identificados, así que sin cliente identificado
  // no se calcula nada (ni se insinúa que el artículo participa).
  const obtenerEstadoArticuloBingo = (product, quantity = {}) => {
    if (!product?.participaBingo || !clienteIdentificado) return null;

    const minimo = Math.max(1, Number(product.cantidadMinimaBingo || 1));
    const cajas = Number(quantity.boxes || 0);
    const unidades = Number(quantity.units || 0);

    if (product.permite_unidades) {
      if (cajas > 0 || unidades >= minimo) {
        return {
          completo: true,
          texto: "✓ Este artículo ya cuenta para el Bingo",
        };
      }

      // Sin nada de cantidad metida todavía no mostramos aviso: el badge
      // de Bingo junto al nombre del artículo ya indica el mínimo.
      if (unidades === 0) return null;

      return {
        completo: false,
        texto: `Te faltan ${Math.max(0, minimo - unidades)} unidades para que cuente en el Bingo`,
      };
    }

    if (cajas >= minimo) {
      return {
        completo: true,
        texto: "✓ Este artículo ya cuenta para el Bingo",
      };
    }

    if (cajas === 0) return null;

    return {
      completo: false,
      texto: `Te faltan ${Math.max(0, minimo - cajas)} cajas para que cuente en el Bingo`,
    };
  };

  const activarCampoCantidad = (productId, field) => {
    // Usado como respaldo por el onFocus nativo de los inputs (por si el
    // campo recibe el foco por una vía que no pase por
    // posicionarYFijarArticulo). Solo marca estado, sin tocar scroll ni
    // cabecera, para no interferir con un posicionamiento ya en marcha.
    setArticuloDestacado(productId);
    setCampoCantidadActivo(`${productId}:${field}`);
  };

  // En iPhone, cuando se abre el teclado, iOS desplaza la página por su
  // cuenta para "ayudar" a que el campo enfocado quede por encima del
  // teclado. Se intentó corregir eso "clavando" con position:fixed el
  // body entero, y luego solo el listado de artículos — pero manipular la
  // posición de esos elementos JUSTO durante el toque es lo que rompía
  // cosas mucho más graves: el navegador perdía de vista en qué artículo
  // se había tocado (activaba el vecino) y, si el toque era sobre el
  // campo "Cajas", a veces ni siquiera llegaba a abrir el teclado.
  //
  // También se probó calculando el scroll a mano (con getBoundingClientRect
  // y restando la altura de la cabecera), pero esa altura se mide justo en
  // el mismo instante en que la cabecera se está colapsando con una
  // animación CSS (headerWrap tiene transition en max-height): medirla en
  // ese momento da un valor inestable/a medio camino según el instante
  // exacto, lo que hacía que a veces el cálculo se pasara de largo y el
  // artículo tocado (sobre todo el primero de cada departamento) acabase
  // desapareciendo por arriba en vez de quedar visible.
  //
  // Por eso aquí NO se calcula nada a mano: se usa el scrollIntoView()
  // nativo del navegador, que ya tiene en cuenta el scroll-margin-top
  // definido en la propia tarjeta (ver styles.productCard) sin depender de
  // medir la cabecera ni de la estructura de hermanos en el DOM.
  const posicionarYFijarArticulo = (productId, field, input) => {
    // IMPORTANTE: esto tiene que fijarse AQUÍ, de forma síncrona, antes de
    // cualquier scroll. Hay un listener de scroll (más arriba en el
    // archivo) que recalcula solo por su cuenta si la cabecera debe estar
    // colapsada o no, según window.scrollY > 90 — y ese cálculo se
    // desactiva mientras bloqueColapsoCabeceraRef.current sea true. Antes,
    // ese ref solo se ponía a true dentro de un useEffect ligado a
    // campoCantidadActivo, que se ejecuta DESPUÉS del scrollIntoView de
    // aquí abajo. Para artículos que quedan cerca de arriba tras el
    // scroll (scrollY final ≤ 90px) — típicamente el PRIMER artículo de
    // cualquier departamento — el scroll del scrollIntoView disparaba el
    // evento "scroll" ANTES de que el useEffect llegara a bloquear nada,
    // así que el propio listener revertía setHeaderCollapsed(true) a
    // false (window.scrollY ≤ 90), la cabecera grande volvía a
    // expandirse, y el artículo tocado quedaba tapado/descolocado — dando
    // la sensación de que se había activado "otro" artículo. Fijando el
    // bloqueo aquí, síncronamente, antes de tocar el scroll, esa carrera
    // desaparece.
    bloqueColapsoCabeceraRef.current = true;

    if (input) {
      input.focus({ preventScroll: true });
      input.select?.();
    }

    flushSync(() => {
      setHeaderCollapsed(true);
      setArticuloDestacado(productId);
      setCampoCantidadActivo(`${productId}:${field}`);
    });

    // IMPORTANTE: en la vista "Todos", un mismo artículo puede aparecer DOS
    // VECES en la página (una en su sección promocional — Ofertas, Novedad,
    // Ruleta, Bingo — y otra en su departamento real). rowRefs solo guarda
    // UN elemento por id de producto: la segunda copia que se pinta
    // sobrescribe a la primera, así que buscar la tarjeta ahí podía
    // devolver la copia equivocada — la que se resaltaba/hacía scroll no
    // era la que se acababa de tocar, sino su duplicado en otra sección
    // más abajo (o arriba). Por eso aquí SIEMPRE se parte del propio
    // campo que se acaba de tocar (input) para localizar SU tarjeta con
    // closest("article"), nunca del mapa por id — así no hay ambigüedad
    // posible, sea cual sea la copia tocada.
    const elemento = input
      ? input.closest("article")
      : rowRefs.current[productId];
    if (elemento) {
      elemento.scrollIntoView({ block: "start", behavior: "auto" });
    }
  };

  // Toque en CUALQUIER parte de la tarjeta del artículo (fuera de sus
  // controles propios) manda el foco directamente al campo "Cajas",
  // listo para escribir la cantidad. La foto queda excluida a propósito:
  // debe poder ampliarse en vez de activar el campo de cantidad. Los
  // inputs, botones y enlaces también quedan excluidos porque ya
  // gestionan su propio toque (incluida "Unid.", que activa su propio
  // campo en vez de redirigir a "Cajas").
  //
  // IMPORTANTE: se dispara en onClick (no en onPointerDown/touchstart).
  // En iOS Safari, un focus() lanzado sobre un elemento DISTINTO al que
  // se ha tocado solo abre el teclado si ocurre en el evento "click"
  // (tras soltar el dedo); en "pointerdown"/"touchstart" Safari lo
  // ignora aunque el elemento quede técnicamente enfocado. Por eso tocar
  // directamente el cuadro de Cajas siempre funcionó (ahí el propio
  // Safari lo enfoca de forma nativa al tocar), pero tocar el resto de
  // la tarjeta no abría el teclado.
  const manejarToqueTarjetaArticulo = (event, productId) => {
    if (event.target.closest("img, input, button, a")) {
      return;
    }

    // No usamos cajasInputRefs (mapa por id, ambiguo si el artículo
    // aparece dos veces en la vista "Todos" — ver el comentario en
    // posicionarYFijarArticulo): buscamos el campo "Cajas" DENTRO de la
    // propia tarjeta tocada (event.currentTarget es siempre la tarjeta
    // correcta, la que se ha tocado de verdad), así no hay duda posible
    // de cuál de las dos copias es.
    const inputCajas = event.currentTarget.querySelector("input");
    posicionarYFijarArticulo(productId, "boxes", inputCajas);
  };

  const updateQuantity = (productId, field, value) => {
    const product = productos.find((item) => item.id === productId);

    if (field === "units" && product && !product.permite_unidades) {
      avisarSoloCajas(productId);
      return;
    }

    const numericValue = value === "" ? "" : Math.max(0, Number(value));

    setQuantities((current) => {
      const previous = current[productId] || {};
      const hasValue = numericValue !== "" && Number(numericValue) > 0;

      return {
        ...current,
        [productId]: {
          boxes:
            field === "boxes"
              ? numericValue
              : hasValue
                ? ""
                : previous.boxes || "",
          units:
            field === "units"
              ? numericValue
              : hasValue
                ? ""
                : product?.permite_unidades
                  ? previous.units || ""
                  : "",
          notes: previous.notes || "",
        },
      };
    });
  };

  // Botones +/- del catálogo (estilo Yollgo). Antes calculaba "cuánto
  // sumar" a partir de "quantities" tal cual estaba en el momento de
  // pintar el botón (fuera del propio setQuantities). Si el cliente
  // pulsaba dos veces seguidas, esos dos toques podían usar el mismo
  // valor de partida (React aún no había aplicado el primero), y las
  // dos pulsaciones acababan sumando UNA sola vez en vez de dos — el
  // cliente veía que "hacía falta pulsar varias veces para que
  // subiera". Ahora el siguiente valor se calcula DENTRO del propio
  // setQuantities, así que cada pulsación parte siempre del valor más
  // reciente de verdad, aunque lleguen varias casi a la vez.
  const stepQuantity = (productId, field, delta) => {
    const product = productos.find((item) => item.id === productId);

    if (field === "units" && product && !product.permite_unidades) {
      avisarSoloCajas(productId);
      return;
    }

    setQuantities((current) => {
      const previous = current[productId] || {};
      const currentValue = Number(previous[field] || 0) || 0;
      const nextValue = Math.max(0, currentValue + delta);
      const hasValue = nextValue > 0;

      return {
        ...current,
        [productId]: {
          boxes:
            field === "boxes"
              ? String(nextValue)
              : hasValue
                ? ""
                : previous.boxes || "",
          units:
            field === "units"
              ? String(nextValue)
              : hasValue
                ? ""
                : product?.permite_unidades
                  ? previous.units || ""
                  : "",
          notes: previous.notes || "",
        },
      };
    });
  };

  const updateNotes = (productId, value) => {
    setQuantities((current) => ({
      ...current,
      [productId]: {
        boxes: current[productId]?.boxes || "",
        units: current[productId]?.units || "",
        notes: value,
      },
    }));
  };

  const cerrarPush = () => {
    setPushCerrado(true);
    setHeaderCollapsed(false);

    setTimeout(() => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }, 40);
  };

  const irAlArticuloPush = (articuloPush) => {
    const articuloId = String(articuloPush?.id || "");

    if (!articuloId) {
      alert("Este bloque del push es informativo y no tiene artículo asociado.");
      return;
    }

    const totalComprables = Array.isArray(pushOferta?.articulos)
      ? pushOferta.articulos.filter((item) => item.comprable && item.id).length
      : 0;

    setPushCerrado(true);
    setMostrarVolverPush(totalComprables > 1);
    setHeaderCollapsed(true);
    setSelectedDepartment("TODOS");
    setSearchInput("");
    setSearch("");
    setDepartmentDropdownOpen(false);
    setArticuloDestacado(articuloId);

    setTimeout(() => {
      setArticuloDestacado((actual) => (actual === articuloId ? null : actual));
    }, 4500);

    const intentarScroll = () => {
      asegurarArticuloVisible(articuloId);
    };

    setTimeout(intentarScroll, 120);
    setTimeout(intentarScroll, 350);
    setTimeout(intentarScroll, 700);
    setTimeout(intentarScroll, 1100);
  };

  const asegurarArticuloVisible = (productId) => {
    const recolocar = () => {
      const element = rowRefs.current[productId];
      if (!element) return;

      const topArea = document.querySelector("[data-top-area='true']");
      const topHeight = topArea ? topArea.getBoundingClientRect().height : 0;
      const margin = 10;
      const rect = element.getBoundingClientRect();
      const absoluteTop = window.scrollY + rect.top;
      const targetTop = Math.max(0, absoluteTop - topHeight - margin);

      window.scrollTo({
        top: targetTop,
        behavior: "smooth",
      });
    };

    recolocar();
    setTimeout(recolocar, 180);
    setTimeout(recolocar, 380);
  };

  const aceptarCantidad = (productId, elementoTarjeta = null) => {
    // "Aceptar" únicamente cierra el teclado. No se mueve ni se "clava"
    // ningún elemento del catálogo — eso fue lo que causaba que se
    // activara el artículo equivocado y que a veces no se abriera el
    // teclado al tocar "Cajas".
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    setArticuloDestacado(productId);
    setCampoCantidadActivo(null);

    // Red de seguridad, sin tocar la posición de nada: si al cerrarse el
    // teclado el teléfono ha dejado el artículo fuera de la vista, lo
    // volvemos a traer con un scrollIntoView nativo (no manual). Se
    // comprueba con margen de sobra tras la animación de cierre del
    // teclado, y solo actúa si de verdad hace falta.
    //
    // Se usa la tarjeta recibida por parámetro (la que de verdad se ha
    // tocado) en vez de rowRefs.current[productId]: ese mapa solo guarda
    // una tarjeta por id de producto, así que con artículos duplicados en
    // la vista "Todos" (ver el comentario en posicionarYFijarArticulo)
    // podía devolver la copia equivocada.
    window.setTimeout(() => {
      const elemento = elementoTarjeta || rowRefs.current[productId];
      if (!elemento) return;

      const rect = elemento.getBoundingClientRect();
      const visible = rect.top >= 0 && rect.bottom <= window.innerHeight;

      if (!visible) {
        elemento.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    }, 350);
  };

  const manejarEnterCantidad = (event, productId) => {
    if (event.key === "Enter") {
      event.preventDefault();
      aceptarCantidad(productId, event.target.closest("article"));
    }
  };

  const avisarSoloCajas = (productId) => {
    setSoloCajasAviso(productId);

    if (document.activeElement) {
      document.activeElement.blur();
    }

    setTimeout(() => {
      setSoloCajasAviso((actual) => (actual === productId ? null : actual));
    }, 1800);
  };

  const clearOrder = () => {
    setQuantities({});
    setCustomerName(nombreInicialCliente);
    setNotes("");
    setShowOrderSummary(false);
  };

  const resetToInitialState = () => {
    setQuantities({});
    setCustomerName(nombreInicialCliente);
    setCustomerNameFocused(false);
    setSoloCajasAviso(null);
    setNotes("");
    setSearchInput("");
    setSearch("");
    setSelectedDepartment("TODOS");
    setDepartmentDropdownOpen(false);
    setShowOrderSummary(false);
    setSelectedImage(null);
    setPushCerrado(false);
    setMostrarVolverPush(false);
    setHeaderCollapsed(false);
    setAvisoAbrirWhatsapp(null);
    localStorage.removeItem(obtenerClaveOrderStorage(clienteToken));

    window.scrollTo({ top: 0, behavior: "auto" });
  };

  function crearPedidoId() {
    return typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  async function guardarEstadisticasPedido(
    itemsPedido = orderedItems,
    pedidoId = crearPedidoId(),
    customerNamePedido = "",
    opciones = {}
  ) {
    try {
      const movimientos = itemsPedido
        .map((item) => {
          const product = item.product;
          const cajas = Number(item.boxes || 0);
          const unidades = Number(item.units || 0);

          if (!cajas && !unidades) return null;

          // El código guardado es el de Lojo (el que usa el almacén), no el
          // del proveedor — con reserva al código antiguo, marcado como
          // "SIN LOJO", por si a algún artículo todavía le falta rellenar
          // el de Lojo.
          const codigoLojo = String(product.codigo_lojo || "").trim();
          const codigoRespaldo = String(
            product.codigo || product.idnum || ""
          ).trim();

          return {
            pedido_id: pedidoId,
            // Guardamos también el id del artículo (además del código en texto)
            // para poder consultar, en el momento de exportar o revisar el
            // pedido, cuál es el Código Lojo ACTUAL de ese artículo. Así, si el
            // código de un artículo estaba mal puesto y se corrige más tarde en
            // el Admin, los pedidos ya guardados dejan de arrastrar el código
            // viejo/incompleto en vez de quedarse con la "foto" del momento en
            // que se hizo el pedido.
            articulo_id: product.id ? Number(product.id) : null,
            codigo_articulo:
              codigoLojo || (codigoRespaldo ? `SIN LOJO (${codigoRespaldo})` : ""),
            nombre_articulo: product.name || product.nombre || "",
            departamento: product.department || product.departamento || "",
            cajas,
            unidades,
            // Se guardan en TODOS los pedidos, ganen o no premio de Ruleta o
            // Bingo (a diferencia de game_entitlements, que solo se crea
            // cuando hay premio) — así Estadísticas puede mostrar el
            // nombre del cliente y saber si vino por su enlace personal
            // en cualquier pedido.
            customer_name: customerNamePedido || null,
            cliente_token: clienteToken || null,
          };
        })
        .filter(Boolean);

      // Si este pedido_id ya tenía filas guardadas (porque es una
      // modificación de un pedido enviado antes), las sustituimos en vez
      // de acumularlas: así en Estadísticas solo aparece un pedido por
      // cliente, con el contenido más reciente. Con varios intentos y, si
      // no se puede, queda apuntado en el móvil para reintentarlo después.
      return await guardarMovimientosConReintentos(pedidoId, movimientos, opciones);
    } catch (err) {
      console.error("Error guardando estadísticas:", err);
      // No bloqueamos WhatsApp si falla la estadística. (El Cliente
      // Comodín sí mira el resultado: su pedido solo llega por aquí.)
      return false;
    }
  }

  function limpiarPedidoDespuesEnvio() {
    localStorage.removeItem(obtenerClaveOrderStorage(clienteToken));
    setQuantities({});
    // Si el cliente está identificado por su enlace personal, dejamos su
    // nombre puesto para el siguiente pedido (evita que un pedido
    // posterior en la misma sesión salga "Sin nombre" si el campo se
    // limpia aquí sin volver a rellenarse).
    setCustomerName(nombreInicialCliente);
    setCustomerNameFocused(false);
    setSoloCajasAviso(null);
    setNotes("");
    setSearchInput("");
    setSearch("");
    setSelectedDepartment("TODOS");
    setDepartmentDropdownOpen(false);
    setShowOrderSummary(false);
    setSelectedImage(null);
    setPushCerrado(false);
    setMostrarVolverPush(false);
    setHeaderCollapsed(false);
    setPedidoEnviadoActivo(false);
    setPedidoEnviadoEn(null);
    setPedidoFechaLimiteEdicion(null);
    setPedidoStatsIdActual(null);
    setAvisoPedidoPrevio(null);
  }

  function continuarEditandoPedidoPrevio() {
    // Ya ha tomado una decisión esta sesión: no hay que volver a
    // avisarle solo porque la app pase a segundo plano y vuelva mientras
    // sigue editando.
    avisoPedidoPrevioResueltoRef.current = true;
    // Los datos del pedido (cantidades, nombre, notas) ya están cargados
    // en el estado; solo cerramos el aviso y le dejamos editar
    // directamente. Antes aquí se mostraba un segundo aviso ("Tienes un
    // pedido enviado...") justo después de este mismo aviso — repetía la
    // misma información dos veces seguidas, así que se quitó.
    //
    // Siempre se aterriza en el catálogo (igual que al empezar un pedido
    // nuevo), nunca en la vista de resumen/revisión: si el cliente había
    // dejado la app en segundo plano con el resumen abierto (p.ej. justo
    // después de enviar por WhatsApp), showOrderSummary se queda en true
    // de la sesión anterior y, al recuperar el pedido para modificarlo,
    // se quedaba anclado ahí en vez de abrir el listado de artículos.
    setShowOrderSummary(false);
    setAvisoPedidoPrevio(null);
  }

  function empezarPedidoNuevoTrasAviso() {
    // El cliente no quiere modificar el pedido ya enviado, quiere hacer
    // uno nuevo e independiente. El pedido anterior se queda tal cual se
    // envió por WhatsApp (no se toca ni se reenvía); aquí solo vaciamos
    // el carrito en pantalla y desvinculamos el estado de "modificación"
    // para que, al enviar, cuente como un pedido nuevo de verdad: id
    // propio y sin las restricciones de "ya jugado hoy" de Bingo/Ruleta
    // que sí aplican a una modificación del mismo pedido.
    //
    // Guardamos también qué pedido concreto ha decidido ignorar (su
    // pedido_stats_id), para que si recarga la página antes de llegar a
    // enviar el pedido nuevo, no se le recupere desde Supabase el pedido
    // que acaba de descartar ni se le vuelva a mostrar el aviso.
    guardarPedidoIgnorado(clienteToken, pedidoStatsIdActual || pedidoEnviadoEn);
    limpiarPedidoDespuesEnvio();
    setConfirmarPedidoNuevo(false);
  }

  function normalizarCodigoRuleta(codigo) {
    return String(codigo || "").trim();
  }

  function obtenerCantidadPedidoArticuloRuleta(item) {
    return Number(item.boxes || 0) + Number(item.units || 0);
  }

  function articuloPedidoCumpleCantidadMinimaRuleta(item, cantidadMinima = 1) {
    const minimo = Math.max(1, Number(cantidadMinima || 1));
    const cajasPedidas = Number(item?.boxes || 0);
    const unidadesPedidas = Number(item?.units || 0);
    const permiteUnidades = Boolean(item?.product?.permite_unidades);

    // Si el artículo permite pedir por unidades, el mínimo de la promoción
    // está expresado en unidades. En ese caso, cualquier caja pedida cumple
    // siempre, porque 1 caja es más que pedir unidades sueltas.
    if (permiteUnidades) {
      return cajasPedidas > 0 || unidadesPedidas >= minimo;
    }

    // Si el artículo no permite unidades, el mínimo se evalúa en cajas.
    return cajasPedidas >= minimo;
  }

  function pedidoCumplePromocionRuletaActual({
    itemsPedido = [],
    articulosPromocion = [],
    variedadMinima = 1,
  }) {
    const reglasPorCodigo = new Map(
      articulosPromocion
        .map((item) => {
          const codigo = normalizarCodigoRuleta(item.codigo_articulo);
          if (!codigo) return null;

          return [
            codigo,
            obtenerCantidadMinimaRuletaArticulo(item),
          ];
        })
        .filter(Boolean)
    );

    if (reglasPorCodigo.size === 0) return false;

    const codigosCumplidos = new Set();

    itemsPedido.forEach((item) => {
      const codigoArticulo = normalizarCodigoRuleta(
        item.product.codigo || item.product.idnum || ""
      );

      if (!reglasPorCodigo.has(codigoArticulo)) return;

      const cantidadMinima = reglasPorCodigo.get(codigoArticulo);

      if (articuloPedidoCumpleCantidadMinimaRuleta(item, cantidadMinima)) {
        codigosCumplidos.add(codigoArticulo);
      }
    });

    return codigosCumplidos.size >= Math.max(1, Number(variedadMinima || 1));
  }

  async function crearParticipacionPromocion({
    promocionId,
    pedidoId,
    customerNamePedido,
    tiradasRuleta = 1,
  }) {
    const tiradas = Math.max(1, Number(tiradasRuleta || 1));
    const { data, error } = await supabase.rpc("create_promotion_participation", {
      p_promotion_id: promocionId,
      p_order_id: pedidoId,
      // La participación histórica de Ruleta exige un valor único en customer_phone.
      // No usamos el teléfono real: la tabla subyacente solo permite una partida activa
      // por teléfono y bloquearía pedidos posteriores del mismo cliente identificado.
      p_customer_phone: `RULETA-${pedidoId}`,
      p_customer_name: customerNamePedido || null,
      p_expires_at: null,
      p_created_by: null,
    });

    if (error) {
      throw error;
    }

    const participacion = Array.isArray(data) ? data[0] : data;
    const participacionId = participacion?.id || participacion?.participation_id || null;
    const participacionCode = participacion?.code || participacion?.codigo || null;

    // Si la tabla ya tiene campos para varias tiradas, los dejamos guardados.
    // Si todavía no existen en Supabase, no bloqueamos el envío del pedido.
    if (tiradas > 1 && (participacionId || participacionCode)) {
      try {
        let query = supabase
          .from("promotion_participations")
          .update({
            spins_total: tiradas,
            spins_used: 0,
            status: "pending",
            played_at: null,
          });

        query = participacionId
          ? query.eq("id", participacionId)
          : query.eq("code", participacionCode);

        const { error: updateError } = await query;
        if (updateError) throw updateError;
      } catch (errorUpdate) {
        console.warn("No se pudieron guardar las tiradas extra de ruleta:", errorUpdate);
      }
    }

    return {
      ...participacion,
      tiradas_ruleta: tiradas,
      tiradas_totales: tiradas,
      spins_total: tiradas,
    };
  }

  function normalizarRespuestaRpc(raw) {
    let value = Array.isArray(raw) ? raw[0] : raw;
    const clavesAnidadas = ["result", "resultado", "data", "bingo_result", "order_result", "entitlement"];

    for (let i = 0; i < 4 && value && typeof value === "object"; i += 1) {
      const nestedKey = clavesAnidadas.find(
        (key) => value[key] && typeof value[key] === "object"
      );
      if (!nestedKey) break;
      value = Array.isArray(value[nestedKey]) ? value[nestedKey][0] : value[nestedKey];
    }

    return value;
  }

  function pedidoCumpleBingo(participacionBingo) {
    if (!participacionBingo || typeof participacionBingo !== "object") {
      return false;
    }

    const valor =
      participacionBingo.qualified ??
      participacionBingo.clasificado ??
      participacionBingo.eligible ??
      participacionBingo.cumple ??
      participacionBingo.bingo_eligible ??
      false;

    if (typeof valor === "boolean") {
      return valor;
    }

    if (typeof valor === "number") {
      return valor === 1;
    }

    if (typeof valor === "string") {
      return ["true", "1", "yes", "si", "sí"].includes(
        valor.trim().toLowerCase()
      );
    }

    return false;
  }

  function bloquesCumplidosBingo(participacionBingo) {
    if (!participacionBingo || typeof participacionBingo !== "object") return 1;
    const matched = Number(
      participacionBingo.matched ?? participacionBingo.matched_count ?? 0
    );
    const required = Number(
      participacionBingo.required ?? participacionBingo.required_count ?? 0
    );
    if (!Number.isFinite(required) || required <= 0) return 1;
    return Math.max(1, Math.floor(matched / required));
  }

  function sorteoCumpleVariedad(participacionSorteo) {
    if (!participacionSorteo || typeof participacionSorteo !== "object") return false;
    const matched = Number(participacionSorteo.matched ?? 0);
    const required = Number(participacionSorteo.required ?? 0);
    if (!Number.isFinite(required) || required <= 0) return false;
    return matched >= required;
  }

  function bloquesCumplidosSorteo(participacionSorteo) {
    if (!participacionSorteo || typeof participacionSorteo !== "object") return 0;
    const matched = Number(participacionSorteo.matched ?? 0);
    const required = Number(participacionSorteo.required ?? 0);
    if (!Number.isFinite(required) || required <= 0) return 0;
    return Math.max(0, Math.floor(matched / required));
  }

  async function crearParticipacionJuegos({
    pedidoId,
    customerNamePedido,
    participacionRuleta = null,
    tiradasRuleta = 0,
    participacionBingo = null,
    participacionSorteo = null,
    clienteMesSuma = false,
    lojopolySuma = false,
    carreraSuma = false,
    hipodromoSuma = false,
  }) {
    const bingoConseguido = pedidoCumpleBingo(participacionBingo);
    const ruletaConseguida = Boolean(participacionRuleta);
    const sorteoConseguido = sorteoCumpleVariedad(participacionSorteo);

    // Cliente del mes también necesita el QR: los puntos se suman al pasarlo.
    // LojoPoly guarda sus tiradas aparte (lojopoly_pedidos), pero también
    // necesita el QR del pedido para poder tirar en caja.
    // La Loca Carrera y el Grand National también guardan sus tiradas aparte y
    // se juegan con el mismo QR del pedido.
    if (!ruletaConseguida && !bingoConseguido && !sorteoConseguido && !clienteMesSuma && !lojopolySuma && !carreraSuma && !hipodromoSuma) return null;

    const participacionRuletaId =
      participacionRuleta?.id || participacionRuleta?.participation_id || null;

    const { data, error } = await supabase.rpc(
      "create_or_update_game_entitlement",
      {
        p_order_id: pedidoId,
        p_customer_token: clienteToken || null,
        p_customer_name: customerNamePedido || null,
        p_roulette_participation_id: participacionRuletaId,
        p_roulette_eligible: ruletaConseguida,
        p_roulette_plays_total: ruletaConseguida
          ? Math.max(1, Number(tiradasRuleta || 1))
          : 0,
        p_bingo_eligible: bingoConseguido,
        p_bingo_reference: participacionBingo || null,
        // Si en este instante concreto no hay ninguna promoción de Bingo
        // vigente cargada (configuracionBingoCliente es null — por ejemplo,
        // justo cuando expira la campaña), NUNCA se debe conceder solo 1
        // bola: el Bingo se reparte siempre en bloques de 3.
        p_bingo_plays_total: bingoConseguido
          ? Math.max(1, bloquesCumplidosBingo(participacionBingo)) *
            Number(configuracionBingoCliente?.bolas_por_pedido || 3)
          : 0,
        p_expires_at: null,
        p_sorteo_eligible: sorteoConseguido,
        p_sorteo_plays_total: sorteoConseguido ? bloquesCumplidosSorteo(participacionSorteo) : 0,
        // Cliente del mes: los puntos se suman al pasar este mismo QR.
        p_cliente_mes_eligible: Boolean(clienteMesSuma),
      }
    );

    if (error) throw error;

    const entitlement = normalizarRespuestaRpc(data);
    const codigo = entitlement?.code || entitlement?.codigo || null;
    if (!codigo) {
      throw new Error("Supabase creó la participación de juegos sin devolver un código QR válido.");
    }

    return entitlement;
  }

  async function registrarPedidoParaBingo(itemsPedido, pedidoId) {
    // La función SQL es la única fuente de verdad para decidir qué artículos
    // cuentan para Bingo. Enviamos el pedido completo y Supabase aplica allí
    // promociones_bingo_articulos, cantidad_minima y permite_unidades.
    if (!clienteIdentificado?.id || !clienteToken || !configuracionBingoCliente) return null;

    const items = itemsPedido.map((item) => {
      const reglaBingo = buscarReglaBingoParaItem(item, articulosBingoCliente);

      return {
        // Bingo identifica el artículo exclusivamente por articulos.id.
        articulo_id: item?.product?.id ?? null,
        cajas: Number(item.boxes || 0),
        unidades: Number(item.units || 0),
      };
    });

    const { data, error } = await supabase.rpc("registrar_pedido_bingo", {
      p_token: clienteToken,
      p_order_id: pedidoId,
      p_items: items,
    });

    if (error) {
      console.error("No se pudo registrar el pedido para Bingo:", error);
      throw error;
    }

    const result = normalizarRespuestaRpc(data);
    if (!result || typeof result !== "object") {
      throw new Error("Supabase no devolvió una respuesta válida al registrar el pedido de Bingo.");
    }

    if (pedidoCumpleBingo(result)) setCartonBingo(null);
    return result;
  }

  async function registrarPedidoParaSorteo(itemsPedido, pedidoId) {
    // Igual que Bingo: la SQL decide qué artículos cuentan (todos, o solo
    // los de ciertos departamentos, según promociones_sorteo.modo). Aquí
    // forzamos unidades a 0: para el Sorteo solo deben contar las cajas,
    // nunca las unidades sueltas. Esto es una defensa adicional en el
    // cliente — la SQL de registrar_pedido_sorteo debe aplicar la misma
    // regla (y el tope de números) por su cuenta, ya que este RPC se
    // puede llamar igualmente sin pasar por esta pantalla.
    if (!clienteToken || !configuracionSorteoCliente) return null;

    const items = itemsPedido
      .map((item) => ({
        articulo_id: item?.product?.id ?? null,
        cajas: Number(item.boxes || 0),
        unidades: 0,
      }))
      .filter((item) => item.cajas > 0);

    const { data, error } = await supabase.rpc("registrar_pedido_sorteo", {
      p_token: clienteToken,
      p_order_id: pedidoId,
      p_items: items,
    });

    if (error) {
      console.error("No se pudo registrar el pedido para el Sorteo:", error);
      throw error;
    }

    const result = normalizarRespuestaRpc(data);
    if (!result || typeof result !== "object") {
      throw new Error("Supabase no devolvió una respuesta válida al registrar el pedido de Sorteo.");
    }

    return result;
  }

  async function registrarPedidoParaLojoPoly(itemsPedido, pedidoId) {
    // El servidor decide las tiradas (artículos distintos en cajas, máximo
    // por pedido y por día, campaña activa). Solo cuentan las cajas.
    if (!clienteToken) return null;

    const items = itemsPedido
      .map((item) => ({
        articulo_id: item?.product?.id ?? null,
        cajas: Number(item.boxes || 0),
        unidades: 0,
      }))
      .filter((item) => item.articulo_id && item.cajas > 0);

    const { data, error } = await supabase.rpc("registrar_pedido_lojopoly", {
      p_token: clienteToken,
      p_order_id: pedidoId,
      p_items: items,
    });

    if (error) throw error;
    return data && typeof data === "object" ? data : null;
  }

  async function registrarPedidoParaCarrera(itemsPedido, pedidoId) {
    // La Loca Carrera: igual que el Sorteo, el servidor decide las tiradas
    // (cajas de artículos distintos, todos o por departamentos, máximo por
    // pedido y por día, carrera en juego). Solo cuentan las cajas.
    if (!clienteToken || !LOCA_CARRERA_ACTIVA) return null;

    const items = itemsPedido
      .map((item) => ({
        articulo_id: item?.product?.id ?? null,
        cajas: Number(item.boxes || 0),
        unidades: 0,
      }))
      .filter((item) => item.articulo_id && item.cajas > 0);

    const { data, error } = await supabase.rpc("registrar_pedido_carrera", {
      p_token: clienteToken,
      p_order_id: pedidoId,
      p_items: items,
    });

    if (error) throw error;
    return data && typeof data === "object" ? data : null;
  }

  async function registrarPedidoParaHipodromo(itemsPedido, pedidoId) {
    // Grand National (hipódromo): mismas reglas de tiradas que La Loca
    // Carrera, decididas en el servidor. Solo cuentan las cajas.
    if (!clienteToken) return null;

    const items = itemsPedido
      .map((item) => ({ articulo_id: item?.product?.id ?? null, cajas: Number(item.boxes || 0), unidades: 0 }))
      .filter((item) => item.articulo_id && item.cajas > 0);

    const { data, error } = await supabase.rpc("registrar_pedido_hipodromo", {
      p_token: clienteToken,
      p_order_id: pedidoId,
      p_items: items,
    });

    if (error) throw error;
    return data && typeof data === "object" ? data : null;
  }

  // Dictado por voz en el buscador. Lo que dice el cliente se escribe en
  // el buscador como si lo hubiera tecleado.
  //
  // Al cerrar la ficha de un artículo con "Listo" la búsqueda NO se borra:
  // el cliente sigue en los resultados de lo que dijo (p. ej. "Cruzcampo").
  // Para pedir otra cosa por voz vuelve a pulsar el micrófono.
  //
  // Se escucha SIEMPRE en español, aunque la app esté en chino: los
  // nombres de los artículos están en español, y con el reconocimiento en
  // chino "Coca Cola" saldría escrito en caracteres chinos y no se
  // encontraría.
  const modoVozContinuoRef = useRef(false);
  const reintentosSilencioVozRef = useRef(0);
  const MAX_REINTENTOS_SILENCIO_VOZ = 2;

  function textoVoz(es, zh) {
    return language === "zh" ? zh : es;
  }

  function detenerBusquedaPorVoz() {
    modoVozContinuoRef.current = false;
    reintentosSilencioVozRef.current = 0;
    reconocimientoVozRef.current?.stop();
  }

  function iniciarEscuchaVoz() {
    const Reconocimiento =
      typeof window !== "undefined" &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (!Reconocimiento) {
      modoVozContinuoRef.current = false;
      setAvisoVoz(
        textoVoz("Este móvil o navegador no permite dictar por voz.", "此手机或浏览器不支持语音输入。")
      );
      return;
    }

    // Por si quedaba uno abierto.
    try {
      reconocimientoVozRef.current?.abort?.();
    } catch {
      // nada
    }

    try {
      const reconocimiento = new Reconocimiento();
      reconocimiento.lang = "es-ES";
      reconocimiento.interimResults = true;
      reconocimiento.continuous = false;
      reconocimiento.maxAlternatives = 1;

      let haHablado = false;
      let errorGrave = false;

      reconocimiento.onresult = (event) => {
        let texto = "";
        for (let i = 0; i < event.results.length; i += 1) {
          texto += event.results[i][0].transcript;
        }
        // El dictado suele añadir un punto final o comas: se quitan para
        // que no estorben a la búsqueda.
        texto = texto.replace(/[.,;:¡!¿?。，！？]+/g, " ").replace(/\s+/g, " ").trim();
        if (!texto) return;
        haHablado = true;
        modoVozContinuoRef.current = true;
        reintentosSilencioVozRef.current = 0;
        setAvisoVoz("");
        setSearchInput(texto);
        setSearch(texto);
        setSelectedDepartment("TODOS");
      };

      reconocimiento.onerror = (event) => {
        const error = event?.error;
        if (error === "not-allowed" || error === "service-not-allowed") {
          errorGrave = true;
          modoVozContinuoRef.current = false;
          setAvisoVoz(
            textoVoz(
              "Permite el uso del micrófono en los ajustes del móvil para poder dictar.",
              "请在手机设置中允许使用麦克风。"
            )
          );
        } else if (error !== "no-speech" && error !== "aborted") {
          errorGrave = true;
          modoVozContinuoRef.current = false;
          setAvisoVoz(textoVoz("No se pudo usar el micrófono. Vuelve a probar.", "语音输入失败，请再试一次。"));
        }
      };

      reconocimiento.onend = () => {
        if (reconocimientoVozRef.current === reconocimiento) {
          reconocimientoVozRef.current = null;
        }
        setEscuchandoVoz(false);

        if (haHablado || errorGrave) return;

        // No ha dicho nada. En modo continuo se vuelve a escuchar un par
        // de veces antes de dejarlo.
        if (
          modoVozContinuoRef.current &&
          reintentosSilencioVozRef.current < MAX_REINTENTOS_SILENCIO_VOZ
        ) {
          reintentosSilencioVozRef.current += 1;
          setTimeout(() => {
            if (modoVozContinuoRef.current) iniciarEscuchaVoz();
          }, 250);
          return;
        }

        modoVozContinuoRef.current = false;
        reintentosSilencioVozRef.current = 0;
        setAvisoVoz(
          textoVoz(
            "No te he oído. Pulsa el micrófono para pedir otro artículo.",
            "没有听到声音。请按麦克风继续点单。"
          )
        );
      };

      reconocimientoVozRef.current = reconocimiento;
      setAvisoVoz("");
      setEscuchandoVoz(true);
      reconocimiento.start();
    } catch (error) {
      console.warn("No se pudo iniciar el dictado por voz:", error);
      setEscuchandoVoz(false);
      modoVozContinuoRef.current = false;
      setAvisoVoz(
        textoVoz(
          "Pulsa el micrófono para pedir otro artículo.",
          "请按麦克风继续点单。"
        )
      );
    }
  }

  // Botón del micrófono: empieza a escuchar o, si ya escucha, lo para y
  // sale del modo voz continuo.
  function alternarBusquedaPorVoz() {
    if (mostrarAyudaVoz) ocultarAyudaVoz();
    if (escuchandoVoz || modoVozContinuoRef.current) {
      const estabaEscuchando = escuchandoVoz;
      detenerBusquedaPorVoz();
      if (estabaEscuchando) return;
    }
    reintentosSilencioVozRef.current = 0;
    iniciarEscuchaVoz();
  }

  // Cierra la ficha del artículo. La búsqueda (escrita o por voz) se
  // mantiene, para que el cliente siga viendo los mismos resultados (p. ej.
  // todos los de "Cruzcampo") y pueda elegir otro artículo de esa marca.
  // Para buscar otra cosa, vuelve a pulsar el micrófono o escribe.
  function cerrarFichaProducto() {
    if (fichaDesdeEscanerRef.current) {
      fichaDesdeEscanerRef.current = false;
      setEscanerEanAbierto(true);
    }
    if (fichaDesdePistolaRef.current) {
      // Lector de códigos (Cliente Comodín): se vuelve al buscador vacío
      // y con el cursor puesto, listo para pasar el siguiente artículo.
      fichaDesdePistolaRef.current = false;
      setTimeout(() => searchInputRef.current?.focus(), 60);
    }
    setFichaProductoId(null);
  }

  // Un lector de códigos de barras "teclea" el código y pulsa Enter.
  // Se acepta cualquier tamaño (EAN-8, EAN-13, cajas de 14 cifras, códigos
  // largos GS1-128...): sin espacios y con al menos 4 cifras.
  function esCodigoPistola(texto) {
    const limpio = String(texto || "").trim();
    return /^[0-9A-Za-z]{4,60}$/.test(limpio) && (limpio.match(/\d/g) || []).length >= 4;
  }

  // Los típicos EAN (8 a 14 cifras): si no se encuentran, se avisa.
  // Los códigos más cortos pueden ser una búsqueda escrita a mano (p. ej. un
  // código Lojo): si no son un código de barras, se deja la búsqueda normal.
  function esEanTipico(texto) {
    return /^\d{8,14}$/.test(String(texto || "").trim());
  }

  async function abrirArticuloPorPistola(texto) {
    const codigo = String(texto || "").trim();
    setAvisoPistolaEan("");
    try {
      const { encontrados, noDisponibles } = await buscarPorEanDetalle(codigo, productosVisibles);
      if (!encontrados.length && !noDisponibles.length && codigo.length < 8 && !esEanTipico(codigo)) {
        // No es un código de barras: se queda como búsqueda normal.
        searchInputRef.current?.blur();
        return;
      }
      setSearchInput("");
      setSearch("");
      if (!encontrados.length && noDisponibles.length) {
        const articulo = noDisponibles[0];
        setAvisoPistolaEan(
          `El código ${codigo} es de "${articulo.nombre}", que está ${motivoNoDisponible(articulo)} en la app.`
        );
        setTimeout(() => searchInputRef.current?.focus(), 60);
        return;
      }
      if (!encontrados.length) {
        setAvisoPistolaEan(`No hay ningún artículo con el código ${codigo}.`);
        setTimeout(() => searchInputRef.current?.focus(), 60);
        return;
      }
      fichaDesdePistolaRef.current = true;
      setFichaProductoId(String(encontrados[0].id));
    } catch (error) {
      console.error("No se pudo buscar el código de barras:", error);
      setAvisoPistolaEan("No se pudo buscar el código. Comprueba la conexión.");
    }
  }

  // Si se desmonta la app mientras escucha, se corta el micrófono.
  useEffect(() => {
    return () => {
      reconocimientoVozRef.current?.abort?.();
    };
  }, []);

  // Registra el pedido como "ya enviado" sin borrar el carrito, para que
  // el cliente pueda reabrirlo y modificarlo mientras el almacén no lo
  // haya exportado a CSV (ver pedidoEstaExportado). Si el cliente está
  // identificado por su
  // enlace personal, además dejamos constancia en Supabase (un único
  // registro por cliente, se sobrescribe en cada modificación) para que
  // también pueda retomarlo desde otro dispositivo y quede accesible
  // desde el ADMIN.
  async function marcarPedidoComoEnviado({
    ventana,
    customerNamePedido,
    notesPedido,
    pedidoStatsId,
  }) {
    // Cualquier pedido que se envía a partir de aquí es el pedido
    // "actual" del cliente (sustituye al registro de pedidos_actuales),
    // así que ya no hace falta seguir protegiendo del aviso a ningún
    // pedido anterior que hubiera descartado antes.
    guardarPedidoIgnorado(clienteToken, null);
    // Tras enviar (nuevo pedido o modificación), si el cliente vuelve a
    // abrir la app más tarde, sí queremos que se le recuerde de nuevo que
    // tiene un pedido enviado. Ver el efecto de "volver a primer plano"
    // más abajo.
    avisoPedidoPrevioResueltoRef.current = false;

    if (!ventana.editable) {
      limpiarPedidoDespuesEnvio();
      return;
    }

    const enviadoEnIso = new Date().toISOString();
    // fechaLimiteEdicion puede venir null (pedido hecho en el tramo de
    // "mañana": entre semana antes de las 7:00, o en sábado antes de las
    // 13:00 -justo el caso de este fallo-): significa que ese pedido no
    // tiene límite de edición por horario, no que haya que tratarlo como
    // un error. Antes se llamaba a .toISOString() directamente sobre
    // ese null y la app se caía aquí mismo, sin más explicación,
    // deteniendo también el envío por WhatsApp.
    const fechaLimiteIso = ventana.fechaLimiteEdicion
      ? ventana.fechaLimiteEdicion.toISOString()
      : null;

    // Guardado SÍNCRONO en localStorage, aquí mismo, sin depender del
    // useEffect que vigila estos estados. Justo después de esto se
    // navega a WhatsApp (window.location.assign) y esa navegación puede
    // llegar antes de que React tenga ocasión de ejecutar el efecto,
    // sobre todo en móvil, donde abrir WhatsApp saca la página a segundo
    // plano casi al instante. Si eso pasa, el localStorage se queda con
    // el pedido como "no enviado" y la siguiente vez se trata como un
    // pedido nuevo en vez de una modificación (y arrastra también el
    // Bingo: se registra con un pedidoId distinto y la regla de "1
    // pedido de Bingo al día" lo bloquea, dando "ya jugado" al escanear
    // el QR del pedido modificado). Por eso este guardado no puede
    // depender de un ciclo de render.
    savePendingOrder({
      clienteToken,
      quantities,
      customerName: customerNamePedido,
      notes: notesPedido,
      enviadoEn: enviadoEnIso,
      fechaLimiteEdicion: fechaLimiteIso,
      pedidoStatsId,
    });

    setPedidoEnviadoActivo(true);
    setPedidoEnviadoEn(enviadoEnIso);
    setPedidoFechaLimiteEdicion(fechaLimiteIso);
    setPedidoStatsIdActual(pedidoStatsId);
    // El push "📦 Tienes un pedido enviado" ya NO se activa aquí: antes se
    // disparaba en el mismo instante que el aviso "No olvides pulsar
    // Enviar en tu WhatsApp", y al tener ambos la misma capa (overlay a
    // pantalla completa) se pisaban entre sí y aparecían en el orden
    // equivocado (el push tapando al aviso de WhatsApp, que es el más
    // urgente de los dos). Ahora se activa justo al aceptar ese aviso
    // (ver el botón "Aceptar" del aviso de WhatsApp), para que salgan uno
    // detrás de otro y nunca a la vez.

    if (!clienteIdentificado?.id) return;

    try {
      const { error } = await conLimiteDeTiempo(
        supabase.from("pedidos_actuales").upsert(
          {
            cliente_id: clienteIdentificado.id,
            quantities,
            customer_name: customerNamePedido,
            notes: notesPedido,
            enviado_en: enviadoEnIso,
            dia_preparacion: ventana.diaPreparacion.toISOString().slice(0, 10),
            fecha_limite_edicion: fechaLimiteIso,
            pedido_stats_id: pedidoStatsId,
          },
          { onConflict: "cliente_id" }
        )
      );

      if (error) throw error;
    } catch (error) {
      // No bloqueamos WhatsApp si falla el guardado en Supabase: el
      // pedido ya se ha enviado y sigue editable en este mismo navegador
      // gracias al localStorage.
      console.error("No se pudo guardar el pedido actual en Supabase:", error);
    }
  }

  async function enviarPedidoFinal({
    itemsPedido,
    customerNamePedido,
    notesPedido,
    participacionRuleta = null,
    pedidoId = crearPedidoId(),
    resumenRuletaPedidoEnvio = null,
    participacionBingo = null,
    participacionJuegos = null,
    participacionSorteo = null,
    participacionLojopoly = null,
    participacionCarrera = null,
    participacionHipodromo = null,
  }) {
    const esModificacion = pedidoEnviadoActivo;
    const ventana = calcularVentanaPedido(new Date());

    let texto = construirTextoPedidoWhatsApp({
      t,
      itemsPedido,
      customerNamePedido,
      notesPedido,
      participacionRuleta,
      tiradasRuleta: resumenRuletaPedidoEnvio?.tiradasConseguidas || 0,
      participacionBingo,
      participacionJuegos,
      participacionSorteo,
      participacionLojopoly,
      participacionCarrera,
      participacionHipodromo,
      // Todos los pedidos del cliente llevan Cliente del mes en el QR; en
      // caja se decide si suma (mínimo de artículos y 1 por día). En el
      // mensaje solo se anuncia si este pedido va a sumar de verdad.
      clienteMesActivo:
        Boolean(clienteToken && normalizarRespuestaRpc(participacionJuegos)?.cliente_mes_eligible) &&
        !clienteMesYaPidioHoy &&
        faltanArticulosClienteMes(itemsPedido, clienteMes.datos) === 0,
      clienteMesPuntos:
        clienteToken && normalizarRespuestaRpc(participacionJuegos)?.cliente_mes_eligible && !clienteMesYaPidioHoy
          ? puntosClienteMesPedido(itemsPedido)
          : 0,
      clienteMesYaHoy:
        Boolean(clienteToken) &&
        clienteMesVisible &&
        Boolean(clienteMes.datos?.empezado) &&
        pedidoSumaClienteMes(itemsPedido) &&
        clienteMesYaPidioHoy,
      avisoCaducidadBingo: avisoCaducidadBingo?.whatsapp || "",
    });

    if (esModificacion) {
      // Aviso al inicio del mensaje para que en tienda quede claro que
      // este pedido sustituye al que se envió antes por WhatsApp.
      texto = `✏️ *PEDIDO MODIFICADO* (sustituye al enviado antes)\n\n${texto}`;
    }

    // Identificador de Estadísticas: en una modificación reutilizamos el
    // que ya tenía el pedido (para sustituir sus filas), en un pedido
    // nuevo usamos el recibido en pedidoId. Desde sendByWhatsApp, este
    // "pedidoId" YA es el id estable reutilizado en modificaciones
    // (pedidoIdEstable), el mismo que se usa también para Ruleta, Bingo
    // y el QR común: un único id por pedido en todos los sitios.
    const pedidoIdEstadisticas =
      esModificacion && pedidoStatsIdActual ? pedidoStatsIdActual : pedidoId;

    // Esperamos a que termine de marcarse como enviado (localStorage ya
    // se guarda dentro de forma síncrona, y aquí además esperamos a que
    // termine —o falle— el intento de guardado en Supabase) ANTES de
    // navegar a WhatsApp. Si no se espera, la navegación puede cortar la
    // petición a Supabase a medias y el pedido queda sin marcar como
    // modificable ni en local ni en remoto.
    await marcarPedidoComoEnviado({
      ventana,
      customerNamePedido,
      notesPedido,
      pedidoStatsId: pedidoIdEstadisticas,
    });

    // Guardamos estadísticas en segundo plano, sin bloquear WhatsApp.
    // Se espera a que el pedido quede guardado ANTES de abrir WhatsApp (al
    // saltar a WhatsApp el móvil puede congelar la app y el pedido se perdía
    // para «Pedidos recibidos»). Si no se puede, queda apuntado y se reintenta
    // solo; el WhatsApp se envía igualmente.
    await guardarEstadisticasPedido(itemsPedido, pedidoIdEstadisticas, customerNamePedido);

    const whatsappUrlPreparada = construirUrlWhatsapp({
      whatsappNumber: WHATSAPP_NUMBER,
      texto,
    });

    // Ya no se abre WhatsApp aquí directamente: se deja preparada la URL y
    // se muestra el aviso a pantalla completa. abrirPedidoEnWhatsApp() se
    // llama en cuanto el cliente pulsa "Aceptar" en ese aviso.
    setAvisoAbrirWhatsapp(whatsappUrlPreparada);
  }

  const sendByWhatsApp = async (opciones) => {
    // Corte inmediato y síncrono si ya hay un envío en curso (doble toque).
    if (enviandoPedidoRef.current) {
      return;
    }

    // NOVEDADES: antes de enviar, si el cliente no lleva alguno de los
    // artículos de Novedades vigentes, se le enseña el recordatorio. Desde
    // ahí puede añadirlos, enviar igualmente (saltarNovedades) o volver a
    // seguir pidiendo. El Cliente Comodín (personal de Cash Lojo) no lo ve.
    if (opciones?.saltarNovedades !== true && !esComodin && orderedItems.length > 0) {
      const faltan = novedadesSinPedir();
      if (faltan.length > 0) {
        setRecordatorioNovedades(faltan);
        return;
      }
    }
    enviandoPedidoRef.current = true;
    setEnviandoPedido(true);
    try {
      // Límite de seguridad ADEMÁS de los límites por cada llamada
      // individual dentro de sendByWhatsAppInterno: así, aunque algo
      // inesperado se quede esperando sin que su propio conLimiteDeTiempo
      // lo cubra, el botón "Enviando..." nunca queda bloqueado para
      // siempre sin explicación (que es justo lo que le pasó a un
      // cliente: el pedido se guardó en Pedidos recibidos pero WhatsApp
      // nunca llegó a abrirse ni a mostrar ningún aviso de error).
      await conLimiteDeTiempo(sendByWhatsAppInterno(), 40000);
    } catch (error) {
      // Antes, cualquier error no controlado aquí se quedaba solo en la
      // consola del navegador (invisible en el móvil): el botón volvía
      // a su sitio sin más explicación. Con esto, si algo falla de
      // verdad, se ve en pantalla el motivo exacto.
      console.error("Error inesperado al enviar el pedido:", error);
      alert(
        `No se ha podido enviar el pedido (error inesperado).\n\n${
          error?.message || error
        }\n\nToca "Enviar" para volver a intentarlo.`
      );
    } finally {
      enviandoPedidoRef.current = false;
      setEnviandoPedido(false);
    }
  };



  // Ids de las Novedades vigentes que están en el catálogo del cliente y
  // que todavía no lleva en el pedido.
  const novedadesSinPedir = () => {
    if (!novedadesVigentes.length) return [];
    const visibles = new Set(productosVisibles.map((p) => String(p.id)));
    return novedadesVigentes.filter((id) => {
      if (!visibles.has(id)) return false;
      const q = quantities[id] || {};
      return !(Number(q.boxes) > 0 || Number(q.units) > 0);
    });
  };

  const sendByWhatsAppInterno = async () => {
    if (!orderedItems.length) {
      alert(t.alertEmpty);
      return;
    }

    // Si hay un enlace personal en la URL pero todavía estamos
    // comprobando quién es el cliente (petición a Supabase en curso),
    // no dejamos enviar todavía: es la causa real de los pedidos que
    // llegaban "Sin nombre" (el token ya está disponible al instante,
    // pero el nombre tarda un poco más en llegar).
    if (cargandoCliente) {
      alert(
        "Un momento, todavía estamos comprobando tu enlace personal. Vuelve a pulsar \"Enviar\" en un par de segundos."
      );
      return;
    }

    // CLIENTE COMODÍN: sin juegos, sin QR y sin WhatsApp. El pedido se
    // guarda directamente para ADMIN > Pedidos recibidos con el nombre real
    // del cliente del mostrador, y la App queda limpia para el siguiente.
    if (esComodin) {
      // Sin escribir nombre: el pedido sale con el nombre del Cliente Comodín.
      const nombreReal = (clienteIdentificado?.nombre || "Cliente Comodín").trim();

      const itemsComodin = [...orderedItems];
      const guardado = await conLimiteDeTiempo(
        guardarEstadisticasPedido(itemsComodin, crearPedidoId(), nombreReal, { apuntarSiFalla: false }),
        20000
      ).catch((error) => {
        console.error("No se pudo guardar el pedido del Cliente Comodín:", error);
        return false;
      });

      if (!guardado) {
        alert(
          "No se ha podido guardar el pedido. Comprueba la conexión y vuelve a pulsar \"Guardar pedido\"."
        );
        return;
      }

      localStorage.removeItem(obtenerClaveOrderStorage(clienteToken));
      limpiarPedidoDespuesEnvio();
      setPedidoComodinGuardado({ nombre: nombreReal, articulos: itemsComodin.length });
      return;
    }

    // Snapshot del pedido en el momento exacto del clic.
    // Así podemos limpiar la app sin perder el contenido que irá a WhatsApp.
    const itemsPedido = [...orderedItems];
    // El nombre asociado al enlace personal manda siempre que exista,
    // para que un pedido nunca llegue "Sin nombre" por el simple hecho
    // de que el campo de texto esté vacío (por ejemplo, si se borró sin
    // querer o no se volvió a rellenar tras un pedido anterior). Si el
    // cliente es anónimo (sin enlace), se usa lo que haya escrito.
    //
    // Comprobación extra de seguridad: si hay token pero por lo que sea
    // "clienteIdentificado" todavía no tiene nombre en memoria (aunque
    // ya no está cargando), volvemos a preguntarle a Supabase justo
    // aquí, en el momento del envío, para no depender de ningún efecto
    // anterior. Así el nombre nunca falta si el cliente SÍ lo tiene
    // registrado en el ADMIN.
    let nombreClienteEnvio = clienteIdentificado?.nombre || "";
    if (clienteToken && !nombreClienteEnvio) {
      try {
        const { data } = await conLimiteDeTiempo(
          supabase.from("clientes").select("nombre").eq("token", clienteToken).maybeSingle()
        );
        nombreClienteEnvio = data?.nombre || "";
      } catch (error) {
        // Con mala cobertura esto puede no llegar nunca a resolverse; con
        // el límite de tiempo, como mucho tarda conLimiteDeTiempo() en
        // rendirse, y el pedido sigue enviándose (con el nombre que ya
        // hubiera en pantalla) en vez de quedarse colgado aquí.
        console.error("No se pudo volver a comprobar el nombre del cliente:", error);
      }
    }
    const customerNamePedido = (nombreClienteEnvio || customerName).trim();
    const notesPedido = notes.trim();
    const esModificacion = pedidoEnviadoActivo;

    // Identificador ESTABLE del pedido: en una modificación reutilizamos
    // el mismo que ya tenía (para Ruleta, Bingo, el QR común de premios y
    // Estadísticas), en vez de uno nuevo cada vez. Así el pedido editado
    // se sigue reconociendo como EL MISMO pedido en todos los sitios —ya
    // no vuelve a sumar bolas de Bingo como si fuera un pedido nuevo, ni
    // aparece como un "pedido" fantasma aparte (sin artículos) en el
    // panel de Pedidos y juegos del ADMIN, que es justo lo que pasaba
    // antes al usar un id distinto solo para la Ruleta.
    const pedidoIdEstable =
      esModificacion && pedidoStatsIdActual ? pedidoStatsIdActual : crearPedidoId();

    const resumenRuletaPedidoEnvio = obtenerResumenPedidoRuleta(itemsPedido);

    const cumplePromocionRuleta =
      configuracionRuleta &&
      premiosRuleta.length > 0 &&
      articulosRuleta.length > 0 &&
      resumenRuletaPedidoEnvio?.cumple;

    let participacionRuleta = null;

    if (cumplePromocionRuleta) {
      try {
        participacionRuleta = await conLimiteDeTiempo(
          crearParticipacionPromocion({
            promocionId: configuracionRuleta.id,
            pedidoId: pedidoIdEstable,
            customerNamePedido,
            tiradasRuleta: resumenRuletaPedidoEnvio?.tiradasConseguidas || 1,
          })
        );
      } catch (error) {
        console.error("Error creando participación de ruleta:", error);
        const detalleError = [
          error?.code ? `Código: ${error.code}` : null,
          error?.message ? `Mensaje: ${error.message}` : null,
          error?.details ? `Detalle: ${error.details}` : null,
          error?.hint ? `Sugerencia: ${error.hint}` : null,
        ]
          .filter(Boolean)
          .join("\n");

        if (esModificacion) {
          // En una modificación no bloqueamos el reenvío del pedido por
          // un fallo al actualizar la Ruleta: el pedido ya se registró
          // correctamente la primera vez.
          console.error(
            "No se pudo actualizar la Ruleta al modificar el pedido (se envía igualmente):",
            detalleError || error
          );
        } else {
          alert(
            `No se ha podido generar el código de ruleta.${
              detalleError ? `\n\n${detalleError}` : " Inténtalo de nuevo."
            }`
          );
          return;
        }
      }
    }

    let participacionBingo = null;
    if (clienteIdentificado?.id) {
      try {
        participacionBingo = await conLimiteDeTiempo(
          registrarPedidoParaBingo(itemsPedido, pedidoIdEstable)
        );
      } catch (error) {
        const detalleErrorBingo = [
          error?.code ? `Código: ${error.code}` : null,
          error?.message ? `Mensaje: ${error.message}` : null,
          error?.details ? `Detalle: ${error.details}` : null,
          error?.hint ? `Sugerencia: ${error.hint}` : null,
        ]
          .filter(Boolean)
          .join("\n");

        if (esModificacion) {
          // En una modificación no bloqueamos el reenvío del pedido por
          // un fallo al actualizar Bingo: el pedido ya se registró
          // correctamente la primera vez.
          console.error(
            "No se pudo actualizar el Bingo al modificar el pedido (se envía igualmente):",
            detalleErrorBingo || error
          );
        } else {
          alert(
            `El pedido no se enviará porque no se pudo registrar el Bingo.${
              detalleErrorBingo ? `\n\n${detalleErrorBingo}` : ""
            }`
          );
          return;
        }
      }
    }

    let participacionSorteo = null;
    try {
      participacionSorteo = await conLimiteDeTiempo(
        registrarPedidoParaSorteo(itemsPedido, pedidoIdEstable)
      );
    } catch (error) {
      const detalleErrorSorteo = [
        error?.code ? `Código: ${error.code}` : null,
        error?.message ? `Mensaje: ${error.message}` : null,
        error?.details ? `Detalle: ${error.details}` : null,
        error?.hint ? `Sugerencia: ${error.hint}` : null,
      ]
        .filter(Boolean)
        .join("\n");

      // Un fallo aquí nunca debe bloquear el envío del pedido, solo se
      // registra en consola.
      console.error(
        "No se pudo registrar el pedido para el Sorteo (se envía igualmente):",
        detalleErrorSorteo || error
      );
    }

    let participacionLojopoly = null;
    try {
      participacionLojopoly = await conLimiteDeTiempo(
        registrarPedidoParaLojoPoly(itemsPedido, pedidoIdEstable)
      );
    } catch (error) {
      // Igual que el Sorteo: un fallo aquí nunca bloquea el envío del pedido.
      console.error("No se pudo registrar el pedido para LojoPoly (se envía igualmente):", error);
    }
    const lojopolySuma = Boolean(participacionLojopoly?.eligible) && Number(participacionLojopoly?.tiradas) > 0;

    let participacionCarrera = null;
    try {
      participacionCarrera = await conLimiteDeTiempo(
        registrarPedidoParaCarrera(itemsPedido, pedidoIdEstable)
      );
    } catch (error) {
      // Igual que el Sorteo: un fallo aquí nunca bloquea el envío del pedido.
      console.error("No se pudo registrar el pedido para La Loca Carrera (se envía igualmente):", error);
    }
    const carreraSuma = Boolean(participacionCarrera?.eligible) && Number(participacionCarrera?.tiradas) > 0;

    let participacionHipodromo = null;
    try {
      participacionHipodromo = await conLimiteDeTiempo(registrarPedidoParaHipodromo(itemsPedido, pedidoIdEstable));
    } catch (error) {
      // Un fallo aquí nunca bloquea el envío del pedido.
      console.error("No se pudo registrar el pedido para el Grand National (se envía igualmente):", error);
    }
    const hipodromoSuma = Boolean(participacionHipodromo?.eligible) && Number(participacionHipodromo?.tiradas) > 0;

    let participacionJuegos = null;
    // El QR común debe crearse para cualquier pedido que consiga Ruleta o Bingo.
    // No puede depender de que el cliente esté identificado: los pedidos anónimos
    // también necesitan su fila en game_entitlements para que el lector los valide.
    // Cliente del mes: para cualquier cliente identificado se pide al
    // servidor, que es quien decide si este pedido lo lleva (activado, ya
    // empezado y el cliente participa). Desde noviembre 2026 TODOS los
    // pedidos lo llevan: en caja se decide si suman (mínimo de artículos y
    // un pedido por día de preparación), así un pedido pequeño no le quita
    // el día a uno bueno.
    const clienteMesSuma = Boolean(clienteToken);
    const otrosJuegos =
      Boolean(participacionRuleta) ||
      pedidoCumpleBingo(participacionBingo) ||
      sorteoCumpleVariedad(participacionSorteo);
    if (otrosJuegos || clienteMesSuma || lojopolySuma || carreraSuma || hipodromoSuma) {
      try {
        participacionJuegos = await conLimiteDeTiempo(
          crearParticipacionJuegos({
            pedidoId: pedidoIdEstable,
            customerNamePedido,
            participacionRuleta,
            tiradasRuleta: resumenRuletaPedidoEnvio?.tiradasConseguidas || 0,
            participacionBingo,
            participacionSorteo,
            clienteMesSuma,
            lojopolySuma,
            carreraSuma,
            hipodromoSuma,
          })
        );
      } catch (error) {
        console.error("Error creando la participación común:", error);
        const detalleErrorComun = [
          error?.code ? `Código: ${error.code}` : null,
          error?.message ? `Mensaje: ${error.message}` : null,
          error?.details ? `Detalle: ${error.details}` : null,
          error?.hint ? `Sugerencia: ${error.hint}` : null,
        ]
          .filter(Boolean)
          .join("\n");

        if (esModificacion || !otrosJuegos) {
          // Si el QR solo era para Cliente del mes, un fallo nunca impide
          // enviar el pedido.
          console.error(
            "No se pudo crear/actualizar el QR común (se envía igualmente):",
            detalleErrorComun || error
          );
        } else {
          alert(
            `El pedido no se enviará porque no se pudo generar el QR común.${
              detalleErrorComun
                ? `\n\n${detalleErrorComun}`
                : " Comprueba que la migración de staging está instalada."
            }`
          );
          return;
        }
      }
    }

    await enviarPedidoFinal({
      itemsPedido,
      customerNamePedido,
      notesPedido,
      participacionRuleta,
      pedidoId: pedidoIdEstable,
      resumenRuletaPedidoEnvio,
      participacionBingo,
      participacionJuegos,
      participacionSorteo,
      participacionLojopoly,
      participacionCarrera,
      participacionHipodromo,
    });
    if (lojopolySuma) cargarTableroLojoPoly();
  };

  const pushItems = Array.isArray(pushOferta?.articulos)
    ? pushOferta.articulos
    : pushOferta?.articulos
      ? [pushOferta.articulos]
      : [];

  const getPushItemImageUrl = (item) => {
    if (item?.imagen_url) return item.imagen_url;
    if (item?.foto) return getPublicPhotoUrl(item.foto);
    return "";
  };

  const pushTieneVariosComprables =
    pushItems.filter((item) => item.comprable && item.id).length > 1;

  // El enlace genérico (sin token, la URL raíz de la primera versión) y
  // los tokens inválidos o de clientes dados de baja ya no dan acceso a
  // la tienda: solo vale el enlace personal de cada cliente.
  if (!cargandoCliente && !clienteIdentificado) {
    return (
      <div style={styles.page}>
        <div style={styles.enlaceInvalidoOverlay}>
          <div style={styles.enlaceInvalidoPanel}>
            <h1 style={styles.enlaceInvalidoTitulo}>Este enlace ya no es válido</h1>
            <p style={styles.enlaceInvalidoTexto}>
              Para hacer tu pedido necesitas usar tu enlace personal. Si no lo tienes o no te
              funciona, contacta con Cash Lojo por WhatsApp y te lo enviamos.
            </p>
            <a
              href={`https://wa.me/${WHATSAPP_NUMBER}`}
              target="_blank"
              rel="noopener noreferrer"
              style={styles.enlaceInvalidoBoton}
            >
              Contactar por WhatsApp
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.page}>
      {!premioSorteoPendiente && premioClienteMes && (
        <PremioClienteMes premio={premioClienteMes} onCerrar={cerrarPremioClienteMes} />
      )}
      {premioSorteoPendiente && (
        <CelebracionPremio premio={premioSorteoPendiente} onCerrar={cerrarCelebracionPremioSorteo} />
      )}

      {sorteoVisibleParaCliente && sorteoEnDirecto.directo && (
        <SorteoDirecto
          key={`${sorteoEnDirecto.directo.id}-${sorteoEnDirecto.directo.inicioAt}`}
          edicion={sorteoEnDirecto.directo}
          getAhora={sorteoEnDirecto.getAhora}
          variante="movil"
          sonido
          misNumeros={sorteoEnDirecto.directo.misNumeros}
          onCerrar={() => sorteoEnDirecto.cerrar(sorteoEnDirecto.directo.id)}
        />
      )}

      {!appInstalada && clienteToken && !esComodin && (
        <div style={styles.installBanner} role="region" aria-label="Instalar aplicación">
          <div style={styles.installBannerIcon}>
            <Download size={26} />
          </div>
          <div style={styles.installBannerContent}>
            <strong style={styles.installBannerTitle}>Ten Cash Lojo siempre a mano</strong>
            <span style={styles.installBannerText}>Añade esta aplicación a la pantalla de inicio de tu móvil.</span>
          </div>
          <button
            type="button"
            onClick={instalarAplicacion}
            style={styles.installButton}
            aria-label="Instalar Cash Lojo en el móvil"
          >
            Cómo instalarla
          </button>
        </div>
      )}

      {mostrarAyudaInstalacion && (
        <div style={styles.installOverlay} onClick={() => setMostrarAyudaInstalacion(false)}>
          <div style={styles.installModal} onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              style={styles.installClose}
              onClick={() => setMostrarAyudaInstalacion(false)}
              aria-label="Cerrar"
            >
              ×
            </button>
            <Download size={34} />
            <h3 style={styles.installTitle}>Añadir Cash Lojo al escritorio</h3>
            <p style={styles.installText}>
              <strong>iPhone/iPad:</strong> pulsa <Share size={16} style={{ verticalAlign: "middle" }} /> Compartir y después “Añadir a pantalla de inicio”.
            </p>
            <p style={styles.installText}>
              <strong>Android:</strong> abre el menú del navegador y pulsa “Instalar aplicación” o “Añadir a pantalla de inicio”.
            </p>
            <p style={styles.installNote}>
              Se guardará este enlace personal para que el cliente entre siempre con su acceso.
            </p>
            <button
              type="button"
              onClick={confirmarAplicacionInstalada}
              style={styles.installConfirmedButton}
            >
              No volver a mostrar
            </button>
          </div>
        </div>
      )}
      {pushOferta && pushItems.length > 0 && !pushCerrado && !esComodin && (
        <div style={styles.pushOverlay}>
          <button
            type="button"
            onClick={cerrarPush}
            style={styles.pushCloseX}
            aria-label={t.close}
          >
            ×
          </button>

          <div style={styles.pushPanel}>
            <div style={styles.pushHeader}>
              <strong>{pushOferta.push_titulo || "🔥 Ofertas del día"}</strong>
              {pushOferta.texto && <p>{pushOferta.texto}</p>}
            </div>

            <div style={styles.pushItemsGrid}>
              {pushItems.map((item, index) => {
                const imagen = getPushItemImageUrl(item);

                return (
                  <div key={`${item.id || "info"}-${index}`} style={styles.pushItemCard}>
                    <div style={styles.pushItemImageBox}>
                      {imagen ? (
                        <img
                          src={imagen}
                          alt=""
                          style={styles.pushItemImage}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            setSelectedImage(imagen);
                          }}
                        />
                      ) : (
                        <div style={styles.pushNoImage}>Sin imagen</div>
                      )}
                    </div>

                    <div style={styles.pushItemContent}>
                      <strong>{item.nombre || "Información"}</strong>
                      {item.texto && <p>{item.texto}</p>}

                      {item.comprable && item.id ? (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            irAlArticuloPush(item);
                          }}
                          style={styles.pushOrderButton}
                        >
                          PEDIR ARTÍCULO
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={cerrarPush}
              style={styles.pushBottomButton}
            >
              {t.close}
            </button>
          </div>
        </div>
      )}

      {mostrarVolverPush && pushTieneVariosComprables && pushCerrado && (
        <button
          type="button"
          onClick={() => {
            setPushCerrado(false);
            setMostrarVolverPush(false);
            setHeaderCollapsed(false);
          }}
          style={styles.returnPushButton}
        >
          ← Volver a ofertas
        </button>
      )}


      {mostrarJuegos && clienteIdentificado && (
        <div style={styles.bingoOverlay} onClick={() => setMostrarJuegos(false)} role="presentation">
          <div
            style={{ ...styles.bingoModal, maxWidth: 420 }}
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Juegos"
          >
            <button type="button" onClick={() => setMostrarJuegos(false)} style={styles.bingoCloseButton} aria-label="Cerrar Juegos">
              <X size={24} />
            </button>
            <div style={styles.juegosSelectorBody}>
              <h2 style={styles.juegosSelectorTitulo}>🎮 Juegos</h2>
              <p style={styles.juegosSelectorSubtitulo}>Elige a cuál quieres entrar</p>
              <div style={styles.juegosSelectorGrid}>
                {configuracionBingoCliente && (
                  <button
                    type="button"
                    onClick={() => { setMostrarJuegos(false); abrirMiBingo(); }}
                    style={styles.juegoTarjeta}
                  >
                    <span style={styles.juegoTarjetaIcono}>🎱</span>
                    <span style={styles.juegoTarjetaTitulo}>Bingo</span>
                    {fechaLimiteBingoPropia && (
                      <span style={styles.juegoTarjetaSubtitulo}>
                        hasta {new Date(fechaLimiteBingoPropia).toLocaleDateString("es-ES")}
                      </span>
                    )}
                  </button>
                )}
                {clienteMesVisible && (
                  <button
                    type="button"
                    onClick={() => {
                      setMostrarJuegos(false);
                      setMostrarClienteMes(true);
                      clienteMes.recargar();
                    }}
                    style={{ ...styles.juegoTarjeta, ...styles.juegoTarjetaClienteMes }}
                  >
                    <span style={styles.juegoTarjetaIcono}>🏆</span>
                    <span style={styles.juegoTarjetaTitulo}>Cliente del mes</span>
                    <span style={styles.juegoTarjetaSubtitulo}>
                      {clienteMes.datos?.yo?.puntos ? `Llevas ${clienteMes.datos.yo.puntos} puntos` : "¡Empieza la carrera!"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (!configuracionSorteoCliente) return;
                    setMostrarJuegos(false);
                    abrirMiSorteo();
                  }}
                  disabled={!configuracionSorteoCliente}
                  style={{
                    ...styles.juegoTarjeta,
                    ...styles.juegoTarjetaSorteo,
                    ...(configuracionSorteoCliente ? null : styles.juegoTarjetaCapada),
                  }}
                >
                  <span style={styles.juegoTarjetaIcono}>🎟️</span>
                  <span style={styles.juegoTarjetaTitulo}>Sorteo</span>
                  {!configuracionSorteoCliente && (
                    <span style={styles.juegoTarjetaSubtitulo}>{motivoSorteoNoDisponible || "Aún no disponible"}</span>
                  )}
                </button>
                {lojopolyVisible && (
                  <button
                    type="button"
                    onClick={() => {
                      setMostrarJuegos(false);
                      setMostrarLojoPoly(true);
                      cargarTableroLojoPoly();
                    }}
                    style={{ ...styles.juegoTarjeta, ...styles.juegoTarjetaLojoPoly }}
                  >
                    <span style={styles.juegoTarjetaIcono}>🎲</span>
                    <span style={styles.juegoTarjetaTitulo}>LojoPoly</span>
                    <span style={styles.juegoTarjetaSubtitulo}>
                      {Number(tableroLojoPoly?.tiradas_pendientes) > 0
                        ? `${tableroLojoPoly.tiradas_pendientes} ${Number(tableroLojoPoly.tiradas_pendientes) === 1 ? "tirada" : "tiradas"} en tu QR`
                        : `${(tableroLojoPoly?.mias || []).length} de ${(tableroLojoPoly?.casillas || []).filter((c) => c.tipo === "propiedad").length} casillas`}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {mostrarClienteMes && clienteIdentificado && (
        <div style={styles.bingoOverlay} onClick={() => setMostrarClienteMes(false)} role="presentation">
          <div
            style={{ ...styles.bingoModal, maxWidth: 560 }}
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Cliente del mes"
          >
            <button type="button" onClick={() => setMostrarClienteMes(false)} style={styles.bingoCloseButton} aria-label="Cerrar Cliente del mes">
              <X size={24} />
            </button>
            <div style={styles.bingoModalBody}>
              {clienteMes.datos?.visible && clienteMes.datos?.yo && (
                <div style={styles.clienteMesMarcador}>
                  <div style={styles.clienteMesMarcadorDato}>
                    <span style={styles.clienteMesMarcadorNum}>{clienteMes.datos.yo.puntos}</span>
                    <span style={styles.clienteMesMarcadorTxt}>PUNTOS</span>
                  </div>
                  <div style={styles.clienteMesMarcadorDato}>
                    <span style={styles.clienteMesMarcadorNum}>
                      {clienteMes.datos.yo.posicion ? `${clienteMes.datos.yo.posicion}º` : "–"}
                    </span>
                    <span style={styles.clienteMesMarcadorTxt}>POSICIÓN</span>
                  </div>
                  <div style={styles.clienteMesMarcadorHoy}>
                    {!clienteMes.datos.empezado
                      ? "🏁 La carrera todavía no ha empezado. ¡Muy pronto!"
                      : clienteMes.datos.yo.hoy_cuenta
                        ? `✅ Ya tienes ${clienteMes.datos.yo.puntos_hoy} ${clienteMes.datos.yo.puntos_hoy === 1 ? "punto" : "puntos"}${Number(clienteMes.datos.yo.extra_hoy) > 0 ? ` + ${clienteMes.datos.yo.extra_hoy} de regalo 🎁` : ""} con tu pedido para ${textoDiaPreparacion(clienteMes.datos.yo.dia_preparacion)}. Tu próximo pedido para otro día volverá a sumar.`
                        : `🛒 Suma un pedido por cada día que recoges (desde ${clienteMes.datos.min_articulos_puntuar || 1} artículos distintos): ${clienteMes.datos.puntos_alto}, ${clienteMes.datos.puntos_medio} o ${clienteMes.datos.puntos_base} puntos según tu pedido, al pasar el QR en caja.`}
                  </div>
                </div>
              )}
              {clienteMes.datos?.visible && (
                <div style={styles.clienteMesReglasNuevas}>
                  <div style={styles.clienteMesReglasTitulo}>📢 NUEVAS REGLAS desde noviembre</div>
                  <div>
                    ⏰ <strong>Ya no hay que esperar 12 horas.</strong> Ahora suma{" "}
                    <strong>un pedido por cada día que recoges</strong>, sin mirar la hora. Ejemplo: el lunes a las 23:00 pides para el
                    martes y el martes a las 18:00 pides para el miércoles: <strong>suman los dos</strong>. Si haces dos pedidos para el
                    mismo día, suma solo el primero que pase por caja.
                  </div>
                  <div style={{ fontSize: 12, opacity: 0.85 }}>
                    (Los pedidos hechos hasta las 7:00, o hasta las 13:00 el sábado, son para ese mismo día; los de después, para el
                    día siguiente. Los del sábado tarde y el domingo, para el lunes.)
                  </div>
                  <div>
                    🛒 Para sumar, el pedido tiene que llevar al menos{" "}
                    <strong>{clienteMes.datos.min_articulos_puntuar || 1} artículos distintos</strong>.
                  </div>
                </div>
              )}
              {clienteMes.error && !clienteMes.datos && <div style={styles.bingoErrorBox}>{clienteMes.error}</div>}
              <CarreraClienteMes datos={clienteMes.datos} variante="movil" maxFilas={10} cargando={clienteMes.cargando} />
            </div>
          </div>
        </div>
      )}

      {mostrarLojoPoly && clienteIdentificado && tableroLojoPoly && (
        <div style={styles.bingoOverlay} onClick={() => setMostrarLojoPoly(false)} role="presentation">
          <div
            style={{ ...styles.bingoModal, maxWidth: 640 }}
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="LojoPoly"
          >
            <button type="button" onClick={() => setMostrarLojoPoly(false)} style={styles.bingoCloseButton} aria-label="Cerrar LojoPoly">
              <X size={24} />
            </button>
            <div style={styles.bingoModalBody}>
              <LojoPolyJuego variante="movil" tablero={tableroLojoPoly} />
            </div>
          </div>
        </div>
      )}

      {mostrarMiSorteo && clienteIdentificado && (
        <div style={styles.bingoOverlay} onClick={() => setMostrarMiSorteo(false)} role="presentation">
          <div
            style={styles.bingoModal}
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Mi Sorteo"
          >
            <button type="button" onClick={() => setMostrarMiSorteo(false)} style={styles.bingoCloseButton} aria-label="Cerrar Mi Sorteo">
              <X size={24} />
            </button>
            <div style={styles.bingoModalBody}>
              <h2 style={{ margin: "0 0 12px" }}>🎟️ Mi Sorteo</h2>

              {cargandoSorteo && <div style={styles.bingoStatusBox}>Cargando tus números...</div>}
              {!cargandoSorteo && errorSorteo && <div style={styles.bingoErrorBox}>{errorSorteo}</div>}

              {!cargandoSorteo && !errorSorteo && numerosSorteoCliente.length === 0 && (
                <div style={styles.bingoStatusBox}>
                  Todavía no tienes ningún número. Se te asigna uno por cada {configuracionSorteoCliente?.variedad_minima || 10} artículos distintos que pidas.
                </div>
              )}

              {!cargandoSorteo && !errorSorteo && numerosSorteoCliente.length > 0 && (
                <MisNumerosSorteo numeros={numerosSorteoCliente} proximas={sorteoEnDirecto.proximas} fechasSorteo={fechasSorteoCliente} />
              )}

              {!cargandoSorteo && <ListaGanadoresSorteo ganadores={ganadoresSorteo} />}
            </div>
          </div>
        </div>
      )}

      {mostrarBingo && clienteIdentificado && configuracionBingoCliente && (
        <div
          style={styles.bingoOverlay}
          onClick={() => setMostrarBingo(false)}
          role="presentation"
        >
          <div
            style={styles.bingoModal}
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Mi Bingo personal"
          >
            <button
              type="button"
              onClick={() => setMostrarBingo(false)}
              style={styles.bingoCloseButton}
              aria-label="Cerrar Mi Bingo"
            >
              <X size={24} />
            </button>

            <div style={styles.bingoModalBody}>
              {cargandoBingo && (
                <div style={styles.bingoStatusBox}>Preparando tu cartón...</div>
              )}

              {!cargandoBingo && errorBingo && (
                <div style={styles.bingoErrorBox}>{errorBingo}</div>
              )}

              {!cargandoBingo && !errorBingo && cartonBingo && (
                <>
                  {(cartonBingo.ronda || 1) > 1 && (
                    <div style={styles.bingoStatusBox}>Cartón nº {cartonBingo.ronda}</div>
                  )}
                  <BingoDrum
                    key={`bombo-${cartonBingo.id}`}
                    editionId={cartonBingo.edition_id}
                    customerToken={clienteToken}
                    ronda={cartonBingo.ronda || 1}
                    onNuevaRonda={refrescarCartonBingo}
                    initialNumbers={cartonBingo.drawn_numbers}
                    onNumbersChange={(numbers) => setCartonBingo((current) => current ? { ...current, drawn_numbers: numbers } : current)}
                  />
                  <BingoCard
                    key={`carton-${cartonBingo.id}`}
                    card={cartonBingo.card}
                    drawnNumbers={cartonBingo.drawn_numbers}
                    customerName={clienteIdentificado.nombre}
                    linePrize={premiosBingo.line}
                    lineSpecialPrize={premiosBingo.lineSpecial}
                    bingoPrize={premiosBingo.bingo}
                    specialPrize={premiosBingo.special}
                    endDate={cartonBingo.fecha_limite ? cartonBingo.fecha_limite.slice(0, 10) : ""}
                  />

                </>
              )}
            </div>
          </div>
        </div>
      )}

      {selectedImage && (
        <div style={styles.imageOverlay} onClick={() => setSelectedImage(null)}>
          <button
            type="button"
            style={styles.imageClose}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setSelectedImage(null);
            }}
          >
            ×
          </button>
          <img src={selectedImage} alt="" style={styles.bigImage} />
        </div>
      )}

      <div style={styles.topArea} data-top-area="true">
        {!headerCollapsed && (
          <>
            <header style={styles.header}>
              <div style={styles.logoBlock}>
                {!logoError ? (
                  <img
                    src={logoLojo}
                    alt="Cash Lojo"
                    style={styles.logo}
                    onError={() => setLogoError(true)}
                  />
                ) : (
                  <div style={styles.logoFallback}>Lojo</div>
                )}

                <div>
                  <div style={styles.brandTitle}>CASH LOJO</div>
                  <h1 style={styles.title}>{t.title}</h1>
                  <p style={styles.subtitle}>{t.subtitle}</p>
                </div>
              </div>
            </header>

            <section style={styles.customerPanel}>
              <div style={styles.languageLine}>
                <label style={styles.labelCompact}>{t.language}</label>
                <select
                  value={language}
                  onChange={(event) => setLanguage(event.target.value)}
                  style={styles.selectInputCompact}
                >
                  <option value="es">ES Español</option>
                  <option value="zh">中文</option>
                </select>
              </div>

              {cargandoCliente && (
                <div style={styles.clienteSesionCargando}>
                  {t.checkingLink}
                </div>
              )}

              {!cargandoCliente && clienteIdentificado && (
                <div style={styles.clienteSesionActiva}>
                  {esComodin ? (
                    <>
                      <strong>🃏 Cliente Comodín</strong>
                      <span>Pedido de mostrador · sin juegos ni QR · va directo a Pedidos recibidos</span>
                    </>
                  ) : (
                    <>
                      <strong>{t.hello}, {clienteIdentificado.nombre}</strong>
                      <span>{t.identifiedClient}</span>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSoloFavoritos((valor) => !valor);
                      setSelectedDepartment("TODOS");
                      setSearch("");
                      setSearchInput("");
                    }}
                    style={{
                      ...styles.favoritesFilterButton,
                      ...(soloFavoritos ? styles.favoritesFilterButtonActive : {}),
                    }}
                  >
                    <Star size={16} fill={soloFavoritos ? "currentColor" : "none"} />
                    {soloFavoritos ? t.seeAll : `${t.myFavorites} (${favoritos.size})`}
                  </button>
                  {/* Pestaña "Juegos" (Bingo + Sorteo en pantalla de selección),
                      ya disponible para todos los clientes identificados;
                      sustituye al antiguo botón "Mi Bingo" independiente. */}
                  {(configuracionBingoCliente || configuracionSorteoCliente || clienteMesVisible || lojopolyVisible) && (
                    <button type="button" onClick={() => setMostrarJuegos(true)} style={styles.bingoButton}>
                      <Grid3X3 size={17} />
                      {t.games}
                    </button>
                  )}
                  {avisoCaducidadBingo && (
                    <button type="button" onClick={abrirMiBingo} style={styles.avisoCaducidadBingo}>
                      <strong style={styles.avisoCaducidadBingoTitulo}>⏰ {avisoCaducidadBingo.titulo}</strong>
                      <span>{avisoCaducidadBingo.detalle}</span>
                    </button>
                  )}
                  {sorteoVisibleParaCliente && sorteoEnDirecto.proximas.length > 0 && (
                    <AvisoSorteo
                      proximas={sorteoEnDirecto.proximas}
                      getAhora={sorteoEnDirecto.getAhora}
                      onAbrir={configuracionSorteoCliente ? abrirMiSorteo : null}
                    />
                  )}
                  {sorteoVisibleParaCliente && !sorteoEnDirecto.directo && (
                    <AvisoUltimoGanador ganadores={ganadoresSorteo} getAhora={sorteoEnDirecto.getAhora} />
                  )}
                  {cargandoFavoritos && <small>{t.loadingFavorites}</small>}
                  {errorFavoritos && <small style={styles.favoritesError}>{errorFavoritos}</small>}
                </div>
              )}

              <label style={styles.labelCompact}>{t.customerName}</label>
              <input
                type="text"
                value={customerName}
                readOnly={Boolean(clienteIdentificado)}
                onFocus={() => setCustomerNameFocused(true)}
                onBlur={() => setCustomerNameFocused(false)}
                onChange={(event) => setCustomerName(event.target.value)}
                placeholder={t.optional}
                style={{
                  ...styles.inputCompact,
                  borderColor: customerNameFocused ? "#2563eb" : "#aeb7ff",
                  ...(clienteIdentificado ? styles.inputClienteIdentificado : {}),
                }}
              />
            </section>
          </>
        )}

        <section style={headerCollapsed ? styles.searchStickyCollapsed : styles.searchSticky}>
          <div style={styles.compactTopRow}>
            <div style={styles.searchInputWrap}>
              <Search size={16} color="#64748b" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchInput}
                onChange={(event) => {
                  // Escribir a mano saca del modo voz continuo.
                  if (modoVozContinuoRef.current) detenerBusquedaPorVoz();
                  if (avisoPistolaEan) setAvisoPistolaEan("");
                  setSearchInput(event.target.value);
                  setSearch(event.target.value);
                  if (event.target.value.trim()) {
                    setSelectedDepartment("TODOS");
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && esComodin && esCodigoPistola(searchInput)) {
                    // Cliente Comodín con lector de códigos de barras: abre
                    // directamente la ficha del artículo de ese EAN.
                    event.preventDefault();
                    abrirArticuloPorPistola(searchInput);
                    return;
                  }
                  if (event.key === "Enter") {
                    event.preventDefault();
                    event.currentTarget.blur();

                    setTimeout(() => {
                      window.scrollTo({
                        top: window.scrollY,
                        behavior: "auto",
                      });
                    }, 80);
                  }
                }}
                placeholder={
                  escuchandoVoz
                    ? language === "zh"
                      ? "正在听…"
                      : "Te escucho…"
                    : t.searchPlaceholder
                }
                style={styles.searchInput}
              />
            </div>

            <div style={styles.botonHablarWrap}>
              <button
                type="button"
                onClick={alternarBusquedaPorVoz}
                aria-label={
                  escuchandoVoz
                    ? language === "zh" ? "停止" : "Parar de escuchar"
                    : language === "zh" ? "语音搜索" : "Buscar hablando"
                }
                className={escuchandoVoz ? "lojo-mic-escuchando" : undefined}
                style={{
                  ...styles.botonHablar,
                  ...(escuchandoVoz ? styles.botonHablarActivo : {}),
                }}
              >
                <Mic size={18} strokeWidth={2.6} />
                <span>
                  {escuchandoVoz
                    ? language === "zh" ? "停止" : "Parar"
                    : language === "zh" ? "说话" : "Hablar"}
                </span>
              </button>

              {mostrarAyudaVoz && !escuchandoVoz && (
                <div style={styles.globoAyudaVoz} onClick={ocultarAyudaVoz}>
                  <span style={styles.globoAyudaVozFlecha} />
                  <strong style={styles.globoAyudaVozNuevo}>
                    {language === "zh" ? "新功能！" : "¡NUEVO!"}
                  </strong>{" "}
                  {language === "zh"
                    ? "按这里，说出商品名称"
                    : "Toca aquí y di el artículo que buscas"}
                  <span style={styles.globoAyudaVozCerrar}>✕</span>
                </div>
              )}
            </div>

            {/* Pedir con la cámara: abre el escáner de código de barras
                (EAN). Desde ahí, si el artículo no tiene código, se puede
                pasar a la búsqueda por foto de siempre. */}
            <button
              type="button"
              onClick={() => {
                if (escuchandoVoz || modoVozContinuoRef.current) detenerBusquedaPorVoz();
                setEscanerEanAbierto(true);
              }}
              aria-label={language === "zh" ? "扫码点单" : "Pedir escaneando el código de barras"}
              title={language === "zh" ? "扫码点单" : "Pedir escaneando el código de barras"}
              style={styles.botonCamara}
            >
              <Camera size={18} strokeWidth={2.6} />
            </button>

            <button
              type="button"
              onClick={() => setShowOrderSummary(true)}
              style={styles.topReviewButton}
            >
              {t.review}
            </button>
          </div>

          {esComodin && avisoPistolaEan && (
            <div style={styles.avisoPistolaEan} onClick={() => setAvisoPistolaEan("")}>
              {avisoPistolaEan}
            </div>
          )}

          <style>{`
            @keyframes lojoMicPulso {
              0% { box-shadow: 0 0 0 0 rgba(220, 38, 38, 0.55); }
              70% { box-shadow: 0 0 0 10px rgba(220, 38, 38, 0); }
              100% { box-shadow: 0 0 0 0 rgba(220, 38, 38, 0); }
            }
            @keyframes lojoMicOnda {
              0%, 100% { transform: scaleY(0.35); }
              50% { transform: scaleY(1); }
            }
            .lojo-mic-escuchando { animation: lojoMicPulso 1.2s ease-out infinite; }
            .lojo-mic-onda span {
              display: inline-block;
              width: 3px;
              height: 14px;
              margin: 0 1.5px;
              border-radius: 2px;
              background: currentColor;
              animation: lojoMicOnda 0.9s ease-in-out infinite;
            }
            .lojo-mic-onda span:nth-child(2) { animation-delay: 0.15s; }
            .lojo-mic-onda span:nth-child(3) { animation-delay: 0.3s; }
            .lojo-mic-onda span:nth-child(4) { animation-delay: 0.45s; }
          `}</style>

          {escuchandoVoz && (
            <div style={styles.bannerEscuchando} onClick={alternarBusquedaPorVoz}>
              <span className="lojo-mic-onda" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
              </span>
              <span style={styles.bannerEscuchandoTexto}>
                <strong>{language === "zh" ? "正在听…" : "Te escucho…"}</strong>{" "}
                {language === "zh"
                  ? "请说出商品名称"
                  : "di el nombre del artículo"}
              </span>
            </div>
          )}

          {avisoVoz && !escuchandoVoz && (
            <div style={styles.avisoVoz} onClick={() => setAvisoVoz("")}>
              {avisoVoz}
            </div>
          )}

          <div ref={departmentDropdownRef} style={styles.departmentBox}>
            <button
              type="button"
              style={styles.departmentButton}
              onClick={() => setDepartmentDropdownOpen((open) => !open)}
            >
              <span style={styles.departmentButtonLeft}>
                <Grid3X3 size={18} />
                <span style={styles.departmentButtonLabel}>
                  <span style={styles.departmentButtonCaption}>{t.department}</span>
                  <strong>{getDepartmentLabel(selectedDepartment, language)}</strong>
                </span>
              </span>
              <ChevronDown size={19} strokeWidth={3} />
            </button>

            {departmentDropdownOpen && createPortal(
              <div
                style={styles.departmentMenuOverlay}
                onClick={() => setDepartmentDropdownOpen(false)}
              >
                <div
                  style={styles.departmentMenuSheet}
                  onClick={(event) => event.stopPropagation()}
                >
                  <div style={styles.departmentMenuSheetHeader}>
                    <strong>{t.department}</strong>
                    <button
                      type="button"
                      onClick={() => setDepartmentDropdownOpen(false)}
                      style={styles.departmentMenuCloseButton}
                      aria-label="Cerrar"
                    >
                      <X size={16} strokeWidth={3} />
                    </button>
                  </div>
                  <div style={styles.departmentMenuSheetList}>
                    {departmentOptions.map((option) => (
                      <button
                        key={option.name}
                        type="button"
                        onClick={() => {
                          setSelectedDepartment(option.name);
                          setDepartmentDropdownOpen(false);
                        }}
                        style={{
                          ...styles.departmentOption,
                          ...(["RULETA", "BINGO"].includes(option.name)
                            ? styles.departmentOptionPromo
                            : {}),
                        }}
                      >
                        <span>{option.label}</span>
                        <span style={styles.departmentCount}>{option.count}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>,
              document.body
            )}
          </div>

          {resumenRuletaPedido && (
            <div style={styles.ruletaProgressPanel}>
              <div style={styles.ruletaProgressHeader}>
                <span style={styles.ruletaProgressTitle}>🎡 Progreso Ruleta</span>
                <strong>
                  {resumenRuletaPedido.variedadActual}/{resumenRuletaPedido.variedadMinima}
                </strong>
              </div>
              <div style={styles.ruletaProgressTrack}>
                <div
                  style={{
                    ...styles.ruletaProgressFill,
                    width: `${Math.min(
                      100,
                      (resumenRuletaPedido.variedadParaSiguienteTirada /
                        resumenRuletaPedido.variedadMinima) *
                        100
                    )}%`,
                  }}
                />
              </div>
              <div style={styles.ruletaProgressMessage}>
                {resumenRuletaPedido.tiradasConseguidas > 0
                  ? `Tienes ${resumenRuletaPedido.tiradasConseguidas} ${
                      resumenRuletaPedido.tiradasConseguidas === 1
                        ? "tirada"
                        : "tiradas"
                    }. Te faltan ${
                      resumenRuletaPedido.variedadRestanteSiguienteTirada
                    } artículos diferentes para la siguiente.`
                  : `Te faltan ${resumenRuletaPedido.variedadRestante} artículos diferentes de Ruleta para conseguir una tirada.`}
              </div>
            </div>
          )}

          {resumenSorteoPedido && (
            <div style={styles.ruletaProgressPanel}>
              <div style={styles.ruletaProgressHeader}>
                <span style={styles.ruletaProgressTitle}>🎟️ Progreso Sorteo</span>
                <strong>
                  {resumenSorteoPedido.variedadMinima - resumenSorteoPedido.variedadRestanteSiguiente}/
                  {resumenSorteoPedido.variedadMinima}
                </strong>
              </div>
              <div style={styles.ruletaProgressTrack}>
                <div
                  style={{
                    ...styles.ruletaProgressFill,
                    width: `${Math.min(
                      100,
                      ((resumenSorteoPedido.variedadMinima - resumenSorteoPedido.variedadRestanteSiguiente) /
                        resumenSorteoPedido.variedadMinima) *
                        100
                    )}%`,
                  }}
                />
              </div>
              <div style={styles.ruletaProgressMessage}>
                {resumenSorteoPedido.topeAlcanzado
                  ? `Tienes ${resumenSorteoPedido.numerosConseguidos} ${
                      resumenSorteoPedido.numerosConseguidos === 1 ? "número" : "números"
                    } de Sorteo, el máximo por pedido (${resumenSorteoPedido.maximoPorPedido}).`
                  : resumenSorteoPedido.numerosConseguidos > 0
                  ? `Tienes ${resumenSorteoPedido.numerosConseguidos} ${
                      resumenSorteoPedido.numerosConseguidos === 1 ? "número" : "números"
                    } de Sorteo. Te faltan ${resumenSorteoPedido.variedadRestanteSiguiente} artículos diferentes para el siguiente.`
                  : `Te faltan ${resumenSorteoPedido.variedadRestante} artículos diferentes para conseguir un número de Sorteo.`}
              </div>
              <div style={styles.ruletaProgressNote}>
                Solo cuentan los artículos por cajas. Máximo {resumenSorteoPedido.maximoPorPedido} por pedido y {resumenSorteoPedido.maximoPorDia} al día.
              </div>
            </div>
          )}
        </section>
      </div>

      <main
        style={{
          ...styles.catalog,
          ...styles.catalogMinScrollRoom,
          ...(selectedDepartment !== "TODOS" && !search.trim()
            ? styles.catalogSingleDepartment
            : {}),
          ...(soloFavoritos && clienteIdentificado
            ? styles.catalogFavoritesMode
            : {}),
        }}
      >
        {cargando && <p style={styles.loading}>{t.loading}</p>}
        {errorCatalogo && <p style={styles.error}>{errorCatalogo}</p>}

        {!cargando &&
          filteredDepartments.map((department) => {
            const visible = seccionesVisibles.has(department.name);

            return (
              <section
                key={department.name}
                ref={(element) => {
                  departmentSectionRefs.current[department.name] = element;
                }}
                data-department-name={department.name}
                style={styles.departmentSection}
              >
                {!(soloFavoritos && clienteIdentificado) && (
                  <h2
                    style={{
                      ...styles.departmentTitle,
                      ...(["RULETA", "BINGO"].includes(department.name)
                        ? styles.departmentTitlePromo
                        : {}),
                    }}
                  >
                    {getDepartmentLabel(department.name, language)}
                    <span style={styles.departmentTitleCount}>
                      {department.products.length} {t.articles}
                    </span>
                  </h2>
                )}

                {department.products.length === 0 ? (
                  <div style={styles.emptyBox}>{t.noItems}</div>
                ) : !visible ? (
                  <div style={{ height: `${alturaEstimadaSeccion(department)}px` }} />
                ) : (
                  <div style={styles.productsGrid}>
                    {department.products.map((product) => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        quantity={quantities[product.id] || EMPTY_QUANTITY}
                        isHighlighted={articuloDestacado === product.id}
                        isFavorite={favoritos.has(String(product.id))}
                        estaIdentificado={Boolean(clienteIdentificado)}
                        t={t}
                        onOpenFicha={setFichaProductoId}
                        onToggleFavorite={alternarFavorito}
                        cardRef={(element) => {
                          rowRefs.current[product.id] = element;
                        }}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
      </main>

      <input
        ref={inputCamaraRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: "none" }}
        onChange={(event) => {
          const archivo = event.target.files?.[0];
          event.target.value = "";
          if (archivo) setFotoCamara(archivo);
        }}
      />

      {escanerEanAbierto && (
        <EscanerEan
          productos={productosVisibles}
          language={language}
          onElegir={(id) => {
            fichaDesdeEscanerRef.current = true;
            setEscanerEanAbierto(false);
            setFichaProductoId(String(id));
          }}
          onBuscarPorFoto={() => {
            setEscanerEanAbierto(false);
            precargarBusquedaPorFoto();
            inputCamaraRef.current?.click();
          }}
          onCerrar={() => setEscanerEanAbierto(false)}
        />
      )}

      {fotoCamara && (
        <BuscarPorFoto
          archivo={fotoCamara}
          productos={productosVisibles}
          language={language}
          onElegir={(id) => {
            setFotoCamara(null);
            setFichaProductoId(String(id));
          }}
          onRepetir={() => inputCamaraRef.current?.click()}
          onCerrar={() => setFotoCamara(null)}
        />
      )}

      {(() => {
        if (!fichaProductoId) return null;
        const fichaProducto = productos.find((item) => item.id === fichaProductoId);
        if (!fichaProducto) return null;
        const fichaQuantity = quantities[fichaProductoId] || {};

        const estadoRuleta = fichaProducto.participaRuleta
          ? obtenerEstadoArticuloRuleta(fichaProducto, fichaQuantity)
          : null;
        const estadoBingo = obtenerEstadoArticuloBingo(fichaProducto, fichaQuantity);
        const rouletteOk = Boolean(estadoRuleta?.completo);
        const bingoOk = Boolean(estadoBingo?.completo);
        // Reservamos hueco fijo para estos avisos SIEMPRE que el artículo
        // participe en Ruleta o Bingo, aunque de momento no haya ningún
        // mensaje que mostrar (cantidad a 0 todavía). Así, cuando el
        // cliente mete cantidad y aparece o cambia el aviso, el hueco ya
        // estaba reservado de antes y ni la foto ni el resto de la ficha
        // se desplazan.
        const tienePromoRuletaOBingo = Boolean(
          fichaProducto.participaRuleta ||
            (fichaProducto.participaBingo && clienteIdentificado)
        );

        const campoActivoCajas = campoCantidadActivo === `${fichaProducto.id}:boxes`;
        const campoActivoUnidades = campoCantidadActivo === `${fichaProducto.id}:units`;
        const cantidadEscrita = campoActivoCajas
          ? fichaQuantity.boxes
          : campoActivoUnidades
            ? fichaQuantity.units
            : "";
        const mostrarAceptarCantidad =
          (campoActivoCajas || campoActivoUnidades) &&
          cantidadEscrita !== "" &&
          cantidadEscrita != null;

        return (
          <div style={styles.fichaOverlay} onClick={cerrarFichaProducto}>
            <div style={styles.fichaPanel} onClick={(event) => event.stopPropagation()}>
              <div style={styles.fichaPhotoBox}>
                {fichaProducto.image ? (
                  <img
                    src={fichaProducto.image}
                    alt=""
                    style={styles.productImage}
                    onClick={() => setSelectedImage(fichaProducto.image)}
                  />
                ) : (
                  <span style={styles.noPhoto}>{t.noPhoto}</span>
                )}
                {clienteIdentificado && (
                  <button
                    type="button"
                    onClick={() => alternarFavorito(fichaProducto.id, favoritos.has(String(fichaProducto.id)))}
                    style={{
                      ...styles.fichaFavoriteButton,
                      ...(favoritos.has(String(fichaProducto.id))
                        ? styles.fichaFavoriteButtonActive
                        : {}),
                    }}
                    aria-label={
                      favoritos.has(String(fichaProducto.id))
                        ? t.removeFromFavorites
                        : t.addToFavorites
                    }
                    title={
                      favoritos.has(String(fichaProducto.id))
                        ? t.removeFromFavorites
                        : t.addToFavorites
                    }
                  >
                    <Star
                      size={16}
                      fill={
                        favoritos.has(String(fichaProducto.id))
                          ? "currentColor"
                          : "none"
                      }
                    />
                    <span style={styles.fichaFavoriteButtonText}>
                      {favoritos.has(String(fichaProducto.id)) ? (
                        <>
                          {t.removeFromFavoritesLine1}
                          <br />
                          {t.favoritesLine2}
                        </>
                      ) : (
                        <>
                          {t.addToFavoritesLine1}
                          <br />
                          {t.favoritesLine2}
                        </>
                      )}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={cerrarFichaProducto}
                  style={styles.fichaCloseButton}
                  aria-label="Cerrar"
                >
                  <X size={16} strokeWidth={3} />
                </button>
              </div>

              <div style={styles.fichaBody}>
                {fichaProducto.codigo && (
                  <p style={styles.fichaProductCode}>{fichaProducto.codigo}</p>
                )}
                <h3 style={styles.fichaProductName}>{fichaProducto.name}</h3>

                <div style={styles.badges}>
                  {fichaProducto.novedad && (
                    <span style={styles.newsBadge}>⭐ {t.news}</span>
                  )}
                  {fichaProducto.offerText && (
                    <span style={styles.offerBadge}>🏷️ {fichaProducto.offerText}</span>
                  )}
                </div>

                {(fichaProducto.participaRuleta ||
                  (fichaProducto.participaBingo && clienteIdentificado)) && (
                  <div style={styles.fichaPromoBadgeWrap}>
                    <MiniPromocionesBadge
                      participaRuleta={fichaProducto.participaRuleta}
                      cantidadMinimaRuleta={fichaProducto.cantidadMinimaRuleta}
                      permiteUnidadesRuleta={fichaProducto.permite_unidades}
                      participaBingo={fichaProducto.participaBingo}
                      cantidadMinimaBingo={fichaProducto.cantidadMinimaBingo}
                      permiteUnidadesBingo={fichaProducto.permite_unidades}
                      mostrarBingo={Boolean(clienteIdentificado)}
                    />
                  </div>
                )}

                <p style={styles.fichaSectionLabel}>{t.quantity}</p>
                <div style={styles.fichaQuantityCard}>
                {precioVisibleParaCliente(fichaProducto) !== null && (
                    <div style={styles.fichaPriceWrap}>
                      <span style={styles.fichaPriceOfferLabel}>{t.offer}</span>
                      <span style={styles.fichaPriceValue}>
                        {formatearEuros(precioVisibleParaCliente(fichaProducto))}
                      </span>
                    </div>
                  )}
                <div style={styles.quantityGrid}>
                  <div style={styles.quantityRow}>
                    <span style={styles.quantityLabel}>
                      {t.boxes}
                      {unidadesPorCaja(fichaProducto) && (
                        <span style={styles.udsCajaFicha}>
                          {unidadesPorCaja(fichaProducto)} {t.unitsPerBox}
                        </span>
                      )}
                    </span>
                    <div style={styles.stepperControl}>
                      <button
                        type="button"
                        onClick={() => stepQuantity(fichaProducto.id, "boxes", -1)}
                        style={styles.stepperButtonMinus}
                        aria-label="Restar caja"
                      >
                        <Minus size={18} strokeWidth={3} />
                      </button>
                      <input
                        type="number"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        enterKeyHint="done"
                        min="0"
                        step="1"
                        autoComplete="off"
                        ref={(element) => {
                          cajasInputRefs.current[fichaProducto.id] = element;
                        }}
                        value={fichaQuantity.boxes || ""}
                        onFocus={() => activarCampoCantidad(fichaProducto.id, "boxes")}
                        onKeyDown={(event) => manejarEnterCantidad(event, fichaProducto.id)}
                        onBlur={() => setCampoCantidadActivo(null)}
                        onChange={(event) =>
                          updateQuantity(
                            fichaProducto.id,
                            "boxes",
                            event.target.value.replace(/[^0-9]/g, "")
                          )
                        }
                        style={{
                          ...styles.quantityInputFicha,
                          ...(campoActivoCajas ? styles.quantityInputActive : {}),
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => stepQuantity(fichaProducto.id, "boxes", 1)}
                        style={styles.stepperButtonPlus}
                        aria-label="Sumar caja"
                      >
                        <Plus size={18} strokeWidth={3} />
                      </button>
                    </div>
                  </div>

                  <div style={styles.quantityRow}>
                    <span style={styles.quantityLabel}>
                      {t.units.includes(" ") ? (
                        <>
                          {t.units.split(" ")[0]}
                          <br />
                          {t.units.split(" ").slice(1).join(" ")}
                        </>
                      ) : (
                        t.units
                      )}
                    </span>
                    <div style={styles.stepperControl}>
                      <button
                        type="button"
                        onClick={() => {
                          if (!fichaProducto.permite_unidades) {
                            avisarSoloCajas(fichaProducto.id);
                            return;
                          }
                          stepQuantity(fichaProducto.id, "units", -1);
                        }}
                        style={
                          fichaProducto.permite_unidades
                            ? styles.stepperButtonMinus
                            : styles.stepperButtonDisabled
                        }
                        aria-label="Restar unidad"
                      >
                        <Minus size={18} strokeWidth={3} />
                      </button>
                      <input
                        type="number"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        enterKeyHint="done"
                        min="0"
                        step="1"
                        autoComplete="off"
                        readOnly={!fichaProducto.permite_unidades}
                        value={fichaProducto.permite_unidades ? fichaQuantity.units || "" : ""}
                        placeholder={fichaProducto.permite_unidades ? "" : "—"}
                        onFocus={() => {
                          activarCampoCantidad(fichaProducto.id, "units");
                          if (!fichaProducto.permite_unidades) {
                            avisarSoloCajas(fichaProducto.id);
                          }
                        }}
                        onClick={() => {
                          if (!fichaProducto.permite_unidades) {
                            avisarSoloCajas(fichaProducto.id);
                          }
                        }}
                        onKeyDown={(event) => manejarEnterCantidad(event, fichaProducto.id)}
                        onBlur={() => setCampoCantidadActivo(null)}
                        onChange={(event) =>
                          updateQuantity(
                            fichaProducto.id,
                            "units",
                            event.target.value.replace(/[^0-9]/g, "")
                          )
                        }
                        style={{
                          ...(fichaProducto.permite_unidades
                            ? styles.quantityInputFicha
                            : styles.quantityInputBlockedFicha),
                          ...(fichaProducto.permite_unidades && campoActivoUnidades
                            ? styles.quantityInputActive
                            : {}),
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!fichaProducto.permite_unidades) {
                            avisarSoloCajas(fichaProducto.id);
                            return;
                          }
                          stepQuantity(fichaProducto.id, "units", 1);
                        }}
                        style={
                          fichaProducto.permite_unidades
                            ? styles.stepperButtonPlus
                            : styles.stepperButtonDisabled
                        }
                        aria-label="Sumar unidad"
                      >
                        <Plus size={18} strokeWidth={3} />
                      </button>
                    </div>
                  </div>

                  {mostrarAceptarCantidad && (
                    <button
                      type="button"
                      style={styles.acceptQuantityButton}
                      onPointerDown={(event) => event.preventDefault()}
                      onClick={() => aceptarCantidad(fichaProducto.id)}
                      aria-label={t.acceptQuantity}
                    >
                      <Check size={15} strokeWidth={3} />
                      <span>{t.acceptQuantity}</span>
                    </button>
                  )}
                </div>
                </div>

                {tienePromoRuletaOBingo && (
                  <div style={styles.fichaPromoStatusWrap}>
                    {(estadoRuleta || estadoBingo) &&
                      (rouletteOk && bingoOk ? (
                        <div style={styles.ruletaProductStatusOk}>
                          ✓ Este artículo ya cuenta para Ruleta y Bingo
                        </div>
                      ) : (
                        <>
                          {estadoRuleta && (
                            <div style={rouletteOk ? styles.ruletaProductStatusOk : styles.ruletaProductStatusPending}>
                              {estadoRuleta.texto}
                            </div>
                          )}
                          {estadoBingo && (
                            <div style={bingoOk ? styles.ruletaProductStatusOk : styles.ruletaProductStatusPending}>
                              {estadoBingo.texto}
                            </div>
                          )}
                        </>
                      ))}
                  </div>
                )}

                {!fichaProducto.permite_unidades && soloCajasAviso === fichaProducto.id && (
                  <div style={styles.onlyBoxesMessage}>{t.onlyBoxes}</div>
                )}
              </div>

              <div style={styles.fichaFooter}>
                <button
                  type="button"
                  onClick={cerrarFichaProducto}
                  style={styles.fichaListoButton}
                >
                  {t.done}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      <button
        type="button"
        onClick={() => {
          window.scrollTo({ top: 0, behavior: "smooth" });
          setSearchInput("");
          setSearch("");
          searchInputRef.current?.focus();
        }}
        style={styles.scrollTopButton}
        aria-label="Volver al inicio"
        title="Volver al inicio"
      >
        <ArrowUp size={18} strokeWidth={3} />
      </button>

      {/* Botón flotante "Nueva Búsqueda" (junto a la flecha de subir):
          abre el micrófono desde cualquier punto de la lista, sin tener que
          subir al buscador. Sube la pantalla al principio para que el
          cliente vea el aviso "Te escucho…" y los resultados nuevos. Se
          abre en el mismo toque porque algunos móviles solo dejan usar el
          micrófono así. Si ya está escuchando, lo para. */}
      {headerCollapsed && (
      <button
        type="button"
        onClick={() => {
          if (!escuchandoVoz) window.scrollTo({ top: 0, behavior: "smooth" });
          alternarBusquedaPorVoz();
        }}
        className={escuchandoVoz ? "lojo-mic-escuchando" : undefined}
        style={{
          ...styles.nuevaBusquedaFlotante,
          ...(escuchandoVoz ? styles.nuevaBusquedaFlotanteActivo : {}),
        }}
        aria-label={
          escuchandoVoz
            ? language === "zh" ? "停止" : "Parar de escuchar"
            : language === "zh" ? "新搜索" : "Nueva búsqueda por voz"
        }
      >
        <Mic size={17} strokeWidth={2.6} />
        <span>
          {escuchandoVoz
            ? language === "zh" ? "停止" : "Parar"
            : language === "zh" ? "新搜索" : "Nueva Búsqueda"}
        </span>
      </button>
      )}

      <div ref={stickyCardRef} style={styles.stickySummary}>
        <div>
          <strong>{t.summary}</strong>
          <div style={styles.summarySmall}>
            {selectedCount} {t.itemsWithQuantity}
          </div>
          {valoracionPedido.mostrar && (
            <div style={styles.valoracionBarra}>
              ≈ {formatearEuros(valoracionPedido.total)}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowOrderSummary(true)}
          style={styles.reviewButton}
        >
          <ShoppingCart size={18} />
          {t.reviewAndSend}
        </button>
      </div>

      {avisoPedidoPrevio && hayCantidadesConArticulos(quantities) && (
        <div style={styles.avisoModificacionOverlay}>
          <div style={styles.avisoModificacionPanel}>
            <h2 style={styles.avisoModificacionTitulo}>{t.avisoModificacionTitulo}</h2>
            <p style={styles.avisoModificacionTexto}>{t.avisoModificacionTexto}</p>

            <button
              type="button"
              onClick={continuarEditandoPedidoPrevio}
              style={styles.avisoModificacionBotonPrimario}
            >
              {t.avisoModificacionSeguir}
            </button>

            <button
              type="button"
              onClick={() => setConfirmarPedidoNuevo(true)}
              style={styles.avisoModificacionBotonSecundario}
            >
              {t.avisoModificacionNuevo}
            </button>
          </div>
        </div>
      )}

      {avisoPedidoPrevio && hayCantidadesConArticulos(quantities) && confirmarPedidoNuevo && (
        <div style={styles.avisoModificacionOverlay}>
          <div style={styles.avisoModificacionPanel}>
            <h2 style={styles.avisoModificacionTitulo}>{t.newOrderTitle}</h2>
            <p style={styles.avisoModificacionTexto}>{t.newOrderText}</p>

            <button
              type="button"
              onClick={empezarPedidoNuevoTrasAviso}
              style={styles.avisoModificacionBotonPrimario}
            >
              {t.newOrderYes}
            </button>

            <button
              type="button"
              onClick={() => setConfirmarPedidoNuevo(false)}
              style={styles.avisoModificacionBotonSecundario}
            >
              {t.cancel}
            </button>
          </div>
        </div>
      )}

      {pedidoComodinGuardado && (
        <div style={styles.avisoModificacionOverlay}>
          <div style={styles.avisoAbrirWhatsappPanel}>
            <div style={styles.comodinGuardadoIcono}>
              <Check size={40} strokeWidth={3} />
            </div>
            <p style={styles.comodinGuardadoTitulo}>Pedido guardado</p>
            <p style={styles.comodinGuardadoTexto}>
              El pedido ({pedidoComodinGuardado.articulos}{" "}
              {pedidoComodinGuardado.articulos === 1 ? "artículo" : "artículos"}) ya está en{" "}
              <strong>Pedidos recibidos</strong>, listo para exportar.
            </p>
            <button
              type="button"
              autoFocus
              onClick={() => {
                setPedidoComodinGuardado(null);
                window.scrollTo({ top: 0, behavior: "auto" });
              }}
              style={styles.avisoAbrirWhatsappBoton}
            >
              Siguiente cliente
            </button>
          </div>
        </div>
      )}

      {avisoAbrirWhatsapp && (
        <div style={styles.avisoModificacionOverlay}>
          <div style={styles.avisoAbrirWhatsappPanel}>
            <p style={styles.avisoAbrirWhatsappTexto}>
              {t.avisoAbrirWhatsappAntes}
              <span style={styles.avisoAbrirWhatsappResaltado}>
                {t.avisoAbrirWhatsappResaltado}
              </span>
              {t.avisoAbrirWhatsappDespues}
            </p>

            <button
              type="button"
              onClick={() => {
                // Toque directo y nuevo del cliente, justo aquí, sin
                // ningún await de por medio: es el momento correcto para
                // abrir WhatsApp.
                abrirUrlWhatsapp(avisoAbrirWhatsapp);
                setAvisoAbrirWhatsapp(null);
              }}
              style={styles.avisoAbrirWhatsappBoton}
            >
              {t.avisoAbrirWhatsappAceptar}
            </button>
          </div>
        </div>
      )}

      {showOrderSummary && (
        <div style={styles.summaryOverlay}>
          <div style={styles.summaryPanel}>
            <button
              type="button"
              onClick={() => setShowOrderSummary(false)}
              style={styles.summaryClose}
            >
              ×
            </button>

            <h2 style={styles.summaryTitle}>{t.orderSummary}</h2>

            {/* El Cliente Comodín escribe el nombre abajo, junto a "Guardar pedido". */}
            {!esComodin && (
              <>
                <label style={styles.label}>{t.customerName}</label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(event) => setCustomerName(event.target.value)}
                  placeholder={t.optional}
                  style={styles.summaryCustomerInput}
                />
              </>
            )}

            {resumenRuletaPedido && orderedItems.length > 0 && (
              <div
                style={
                  resumenRuletaPedido.cumple
                    ? styles.ruletaSummaryOk
                    : styles.ruletaSummaryPending
                }
              >
                <div style={styles.ruletaSummaryTitle}>Promoción Ruleta</div>
                <div style={styles.ruletaSummaryText}>
                  Llevas {resumenRuletaPedido.variedadActual} artículos válidos de ruleta.
                </div>
                <div style={styles.ruletaSummaryText}>
                  Tiradas conseguidas: {resumenRuletaPedido.tiradasConseguidas}
                </div>
                {!resumenRuletaPedido.cumple && (
                  <div style={styles.ruletaSummaryMissing}>
                    Te faltan {resumenRuletaPedido.variedadRestante} artículos diferentes de ruleta para conseguir 1 tirada.
                  </div>
                )}
                {resumenRuletaPedido.cumple && (
                  <div style={styles.ruletaSummaryMissing}>
                    Ya tienes {resumenRuletaPedido.tiradasConseguidas} {resumenRuletaPedido.tiradasConseguidas === 1 ? "tirada" : "tiradas"}. Te faltan {resumenRuletaPedido.variedadRestanteSiguienteTirada} artículos diferentes más para la siguiente.
                  </div>
                )}
              </div>
            )}

            {clienteMesVisible && clienteMes.datos?.empezado && orderedItems.length > 0 && (() => {
              const faltan = faltanArticulosClienteMes(orderedItems, clienteMes.datos);
              const suma = pedidoSumaClienteMes(orderedItems) && !clienteMesYaPidioHoy;
              return (
                <div style={suma ? styles.bingoSummaryOk : styles.bingoSummaryPending}>
                  <div style={styles.ruletaSummaryTitle}>🏆 Cliente del mes</div>
                  <div style={styles.bingoSummaryMessage}>
                    {clienteMesYaPidioHoy
                      ? `Ya sumaste con otro pedido para ${textoDiaPreparacion(clienteMes.datos?.yo?.dia_preparacion)}: este no suma puntos.`
                      : faltan > 0
                      ? `Añade ${faltan} ${faltan === 1 ? "artículo distinto más" : "artículos distintos más"} y este pedido sumará puntos.`
                      : "Este pedido suma puntos al pasar el QR en caja. ¡Descubre cuántos en la TV de Cash Lojo!"}
                  </div>
                  <div style={styles.bingoSummaryNote}>
                    Suma un pedido por cada día que recoges, desde {clienteMes.datos?.min_articulos_puntuar || 1} artículos distintos.
                  </div>
                </div>
              );
            })()}

            {resumenBingoPedido && orderedItems.length > 0 && (
              <div
                style={
                  resumenBingoPedido.cumple
                    ? styles.bingoSummaryOk
                    : styles.bingoSummaryPending
                }
              >
                <div style={styles.ruletaSummaryTitle}>Promoción Bingo</div>
                <div style={styles.ruletaSummaryText}>
                  Llevas {resumenBingoPedido.variedadActual} {resumenBingoPedido.variedadActual === 1 ? "artículo válido" : "artículos válidos"} para Bingo.
                </div>
                {resumenBingoPedido.cumple ? (
                  <div style={styles.bingoSummaryMessage}>
                    Has conseguido {resumenBingoPedido.bolasConseguidas} {resumenBingoPedido.bolasConseguidas === 1 ? "bola" : "bolas"} de Bingo. Se {resumenBingoPedido.bolasConseguidas === 1 ? "incluirá" : "incluirán"} en el QR del pedido.
                  </div>
                ) : (
                  <div style={styles.bingoSummaryMessage}>
                    Te faltan {resumenBingoPedido.variedadRestante} {resumenBingoPedido.variedadRestante === 1 ? "artículo distinto en cajas" : "artículos distintos en cajas"} para conseguir {resumenBingoPedido.bolasPorBloque} {resumenBingoPedido.bolasPorBloque === 1 ? "bola" : "bolas"}.
                  </div>
                )}
                <div style={styles.bingoSummaryNote}>
                  Solo cuentan los artículos y cantidades configurados en la promoción.
                </div>
              </div>
            )}

            {resumenSorteoPedido && orderedItems.length > 0 && (
              <div
                style={
                  resumenSorteoPedido.cumple
                    ? styles.bingoSummaryOk
                    : styles.bingoSummaryPending
                }
              >
                <div style={styles.ruletaSummaryTitle}>Promoción Sorteo</div>
                <div style={styles.ruletaSummaryText}>
                  Llevas {resumenSorteoPedido.variedadActual} {resumenSorteoPedido.variedadActual === 1 ? "artículo válido" : "artículos válidos"} para Sorteo.
                </div>
                {resumenSorteoPedido.topeAlcanzado ? (
                  <div style={styles.bingoSummaryMessage}>
                    Has conseguido {resumenSorteoPedido.numerosConseguidos} {resumenSorteoPedido.numerosConseguidos === 1 ? "número" : "números"} de Sorteo, el máximo permitido por pedido.
                  </div>
                ) : resumenSorteoPedido.numerosConseguidos > 0 ? (
                  <div style={styles.bingoSummaryMessage}>
                    Has conseguido {resumenSorteoPedido.numerosConseguidos} {resumenSorteoPedido.numerosConseguidos === 1 ? "número" : "números"} de Sorteo. Te faltan {resumenSorteoPedido.variedadRestanteSiguiente} artículos diferentes más para el siguiente.
                  </div>
                ) : (
                  <div style={styles.bingoSummaryMessage}>
                    Te faltan {resumenSorteoPedido.variedadRestante} {resumenSorteoPedido.variedadRestante === 1 ? "artículo distinto en cajas" : "artículos distintos en cajas"} para conseguir un número de Sorteo.
                  </div>
                )}
                <div style={styles.bingoSummaryNote}>
                  Solo cuentan los artículos comprados por cajas (las unidades sueltas no dan número). Máximo {resumenSorteoPedido.maximoPorPedido} {resumenSorteoPedido.maximoPorPedido === 1 ? "número" : "números"} por pedido y {resumenSorteoPedido.maximoPorDia} al día por cliente.
                </div>
              </div>
            )}

            {orderedItems.length === 0 ? (
              <p style={styles.emptyBox}>{t.noItemsWithQuantity}</p>
            ) : (
              orderedItems.map((item) => (
                <div key={item.product.id} style={styles.summaryItem}>
                  <div style={styles.summaryProductName}>
                    {item.product.name}
                  </div>

                  <div style={styles.summaryQuantity}>
                    {item.boxes ? textoCajas(item.boxes, t) : ""}
                    {item.boxes && item.units ? " + " : ""}
                    {item.units ? textoUnidades(item.units, t) : ""}
                  </div>

                  {item.notes && (
                    <div style={styles.summarySmall}>
                      {t.notes}: {item.notes}
                    </div>
                  )}
                </div>
              ))
            )}

            {valoracionPedido.mostrar && orderedItems.length > 0 && (
              <div style={styles.valoracionCaja}>
                <div style={styles.valoracionTitulo}>{t.estimatedTotal}</div>
                <div style={styles.valoracionImporte}>
                  ≈ {formatearEuros(valoracionPedido.total)}
                </div>
                {valoracionPedido.sinValorar > 0 && (
                  <div style={styles.valoracionNota}>
                    {valoracionPedido.sinValorar} {t.estimatedTotalMissing}
                  </div>
                )}
                <div style={styles.valoracionNota}>{t.estimatedTotalNote}</div>
              </div>
            )}

            {/* Cliente Comodín: sin nombre ni observaciones; el pedido va
                directo a Pedidos recibidos con el nombre "Cliente Comodín". */}
            {!esComodin && (
              <>
                <label style={styles.label}>{t.notes}</label>
                <textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  style={styles.summaryNotes}
                />
              </>
            )}

            <div style={styles.summaryActions}>
              <button
                type="button"
                onClick={() => sendByWhatsApp()}
                disabled={enviandoPedido}
                style={{
                  ...styles.sendButton,
                  ...(esComodin ? styles.sendButtonComodin : null),
                  ...(enviandoPedido ? { opacity: 0.6, pointerEvents: "none" } : null),
                }}
              >
                {esComodin ? <Check size={18} /> : <Send size={18} />}
                {enviandoPedido
                  ? esComodin
                    ? "Guardando..."
                    : "Enviando..."
                  : esComodin
                    ? "Guardar pedido"
                    : t.sendByWhatsApp}
              </button>

              <button type="button" onClick={resetToInitialState} style={styles.clearButton}>
                <Trash2 size={18} />
                {t.clearOrder}
              </button>

              <button
                type="button"
                onClick={() => setShowOrderSummary(false)}
                style={styles.backButton}
              >
                {t.back}
              </button>
            </div>
          </div>
        </div>
      )}

      {recordatorioNovedades && recordatorioNovedades.length > 0 && (
        <RecordatorioNovedades
          productos={recordatorioNovedades
            .map((id) => productosVisibles.find((p) => String(p.id) === id))
            .filter(Boolean)}
          quantities={quantities}
          t={t}
          enviando={enviandoPedido}
          precioDe={precioVisibleParaCliente}
          formatearEuros={formatearEuros}
          onStep={stepQuantity}
          onSet={updateQuantity}
          onEnviar={() => {
            setRecordatorioNovedades(null);
            sendByWhatsApp({ saltarNovedades: true });
          }}
          onSeguirPidiendo={() => {
            setRecordatorioNovedades(null);
            setShowOrderSummary(false);
          }}
          onCerrar={() => setRecordatorioNovedades(null)}
        />
      )}
    </div>
  );
}

const styles = {
  installBanner: {
    position: "fixed",
    left: "50%",
    bottom: "18px",
    transform: "translateX(-50%)",
    zIndex: 1200,
    width: "min(720px, calc(100% - 24px))",
    display: "flex",
    alignItems: "center",
    gap: "14px",
    padding: "14px",
    border: "2px solid #ffffff",
    borderRadius: "20px",
    background: "linear-gradient(135deg, #0b1185 0%, #2835d4 100%)",
    color: "#ffffff",
    boxShadow: "0 16px 42px rgba(11,17,133,0.42)",
  },
  installBannerIcon: {
    flex: "0 0 auto",
    display: "grid",
    placeItems: "center",
    width: "48px",
    height: "48px",
    borderRadius: "14px",
    background: "rgba(255,255,255,0.18)",
  },
  installBannerContent: {
    minWidth: 0,
    flex: "1 1 auto",
    display: "flex",
    flexDirection: "column",
    gap: "3px",
  },
  installBannerTitle: {
    fontSize: "17px",
    lineHeight: 1.2,
  },
  installBannerText: {
    fontSize: "14px",
    lineHeight: 1.35,
    opacity: 0.95,
  },
  installButton: {
    flex: "0 0 auto",
    border: "none",
    borderRadius: "13px",
    padding: "13px 18px",
    background: "#ffffff",
    color: "#0b1185",
    fontSize: "15px",
    fontWeight: "900",
    boxShadow: "0 8px 22px rgba(0,0,0,0.18)",
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  installOverlay: {
    position: "fixed",
    inset: 0,
    zIndex: 5000,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "20px",
    background: "rgba(15,23,42,0.68)",
  },
  installModal: {
    position: "relative",
    width: "min(420px, 100%)",
    borderRadius: "22px",
    padding: "28px 22px 22px",
    background: "#ffffff",
    color: "#111827",
    textAlign: "center",
    boxShadow: "0 24px 70px rgba(0,0,0,0.28)",
  },
  installClose: {
    position: "absolute",
    top: "8px",
    right: "12px",
    border: "none",
    background: "transparent",
    fontSize: "30px",
    lineHeight: 1,
    cursor: "pointer",
  },
  installTitle: { margin: "12px 0 14px", fontSize: "21px" },
  installText: { margin: "10px 0", lineHeight: 1.45, textAlign: "left" },
  installNote: {
    margin: "16px 0 0",
    padding: "10px 12px",
    borderRadius: "12px",
    background: "#eef2ff",
    color: "#3730a3",
    fontSize: "13px",
    fontWeight: "800",
    lineHeight: 1.4,
  },
  installConfirmedButton: {
    width: "100%",
    marginTop: "14px",
    border: "none",
    borderRadius: "13px",
    padding: "13px 16px",
    background: "#0b1185",
    color: "#ffffff",
    fontSize: "15px",
    fontWeight: "900",
    cursor: "pointer",
  },
  ruletaProgressPanel: {
    marginTop: "8px",
    padding: "10px 12px",
    borderRadius: "12px",
    border: "2px solid #f59e0b",
    background: "#fff7d6",
    color: "#78350f",
  },

  ruletaProgressHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    fontSize: "14px",
  },

  ruletaProgressTitle: {
    fontWeight: "900",
  },

  ruletaProgressTrack: {
    height: "10px",
    marginTop: "7px",
    overflow: "hidden",
    borderRadius: "999px",
    background: "#fde68a",
  },

  ruletaProgressFill: {
    height: "100%",
    borderRadius: "999px",
    background: "#f59e0b",
    transition: "width 160ms ease",
  },

  ruletaProgressMessage: {
    marginTop: "6px",
    fontSize: "13px",
    lineHeight: "1.25",
    fontWeight: "800",
  },

  ruletaProgressNote: {
    marginTop: "4px",
    fontSize: "12px",
    lineHeight: "1.25",
    opacity: 0.75,
  },

  ruletaProductStatusPending: {
    marginTop: "8px",
    padding: "7px 9px",
    borderRadius: "9px",
    background: "#dc2626",
    border: "1px solid #991b1b",
    color: "#ffffff",
    fontSize: "12px",
    lineHeight: "1.25",
    fontWeight: "900",
  },

  ruletaProductStatusOk: {
    marginTop: "8px",
    padding: "7px 9px",
    borderRadius: "9px",
    background: "#dcfce7",
    border: "1px solid #22c55e",
    color: "#166534",
    fontSize: "12px",
    lineHeight: "1.25",
    fontWeight: "900",
  },

  page: {
    minHeight: "100dvh",
    width: "100%",
    maxWidth: "100vw",
    overflowX: "hidden",
    background: "#eef1f8",
    color: "#06145f",
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    paddingBottom: "calc(78px + env(safe-area-inset-bottom))",
    boxSizing: "border-box",
  },

  topArea: {
    position: "sticky",
    top: 0,
    zIndex: 20,
    background: "#eef1f8",
    padding: "2px 0 4px",
    boxShadow: "0 4px 10px rgba(15,23,42,0.07)",
    width: "100%",
    maxWidth: "100vw",
    boxSizing: "border-box",
    overflow: "visible",
  },

  headerWrap: {
    maxHeight: "260px",
    overflow: "hidden",
    transition: "max-height 180ms ease, opacity 180ms ease",
  },

  collapsedHeaderWrap: {
    maxHeight: "62px",
    overflow: "hidden",
    transition: "max-height 180ms ease, opacity 180ms ease",
  },

  header: {
    width: "min(1100px, calc(100vw - 12px))",
    margin: "0 auto",
    background: "#0b1185",
    color: "#ffffff",
    padding: "10px 12px",
    borderRadius: "0 0 16px 16px",
    boxShadow: "0 8px 16px rgba(11,17,133,0.22)",
    transition: "all 180ms ease",
    boxSizing: "border-box",
  },

  headerCollapsed: {
    maxWidth: "1100px",
    margin: "0 auto",
    background: "#0b1185",
    color: "#ffffff",
    padding: "7px 12px",
    borderRadius: "0 0 14px 14px",
    boxShadow: "0 6px 14px rgba(11,17,133,0.18)",
    transition: "all 180ms ease",
  },

  logoBlock: {
    display: "flex",
    gap: "10px",
    alignItems: "center",
  },

  logo: {
    width: "56px",
    height: "56px",
    objectFit: "contain",
    borderRadius: "12px",
    background: "#fff",
  },

  logoCollapsed: {
    width: "42px",
    height: "42px",
    objectFit: "contain",
    borderRadius: "10px",
    background: "#fff",
  },

  logoFallback: {
    width: "56px",
    height: "56px",
    borderRadius: "12px",
    background: "#ffffff",
    color: "#0b1185",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "14px",
    fontWeight: "900",
    textAlign: "center",
    padding: "6px",
    boxSizing: "border-box",
  },

  logoFallbackCollapsed: {
    width: "42px",
    height: "42px",
    borderRadius: "10px",
    background: "#ffffff",
    color: "#0b1185",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "12px",
    fontWeight: "900",
    textAlign: "center",
  },

  brandTitle: {
    color: "#ff1e1e",
    fontSize: "25px",
    lineHeight: "1",
    fontWeight: "1000",
    letterSpacing: "0.01em",
  },

  brandTitleCollapsed: {
    color: "#ff1e1e",
    fontSize: "20px",
    lineHeight: "1",
    fontWeight: "1000",
    letterSpacing: "0.01em",
  },

  title: {
    margin: "4px 0 0",
    fontSize: "14px",
    lineHeight: "1.1",
    color: "#ffffff",
  },

  subtitle: {
    margin: "4px 0 0",
    color: "#ffffff",
    fontSize: "11px",
    lineHeight: "1.2",
  },

  languageBox: {
    display: "none",
  },

  languageLabel: {
    color: "#64748b",
    fontSize: "13px",
    fontWeight: "700",
  },

  languageButton: {
    border: "1px solid #e5e7eb",
    background: "#fff",
    color: "#111827",
    borderRadius: "999px",
    padding: "8px 12px",
    fontWeight: "800",
    cursor: "pointer",
  },

  languageActive: {
    border: "1px solid #111827",
    background: "#111827",
    color: "#fff",
    borderRadius: "999px",
    padding: "8px 12px",
    fontWeight: "800",
    cursor: "pointer",
  },

  customerPanel: {
    width: "min(1100px, calc(100vw - 12px))",
    margin: "6px auto 0",
    background: "#ffffff",
    borderRadius: "12px",
    padding: "7px 8px 1px",
    boxShadow: "0 4px 12px rgba(15,23,42,0.07)",
    boxSizing: "border-box",
  },

  languageLine: {
    display: "grid",
    gridTemplateColumns: "70px 1fr",
    gap: "8px",
    alignItems: "center",
    marginBottom: "6px",
  },

  labelCompact: {
    display: "block",
    color: "#06145f",
    fontSize: "11px",
    fontWeight: "900",
  },

  searchSticky: {
    width: "min(1100px, calc(100vw - 10px))",
    margin: "4px auto 0",
    background: "#ffffff",
    borderRadius: "11px",
    padding: "5px 6px",
    boxShadow: "0 3px 10px rgba(15,23,42,0.07)",
    boxSizing: "border-box",
    transition: "all 180ms ease",
    overflow: "visible",
  },

  searchStickyCollapsed: {
    width: "min(1100px, calc(100vw - 10px))",
    margin: "2px auto 0",
    background: "#ffffff",
    borderRadius: "11px",
    padding: "5px 6px",
    boxShadow: "0 3px 10px rgba(15,23,42,0.07)",
    boxSizing: "border-box",
    transition: "all 180ms ease",
    overflow: "visible",
  },

  compactTopRow: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto auto 62px",
    gap: "6px",
    alignItems: "center",
    marginBottom: "5px",
    width: "100%",
    boxSizing: "border-box",
  },

  languageSelectCompact: {
    height: "34px",
    border: "1px solid #aeb7ff",
    borderRadius: "9px",
    background: "#ffffff",
    color: "#06145f",
    fontSize: "12px",
    fontWeight: "900",
    padding: "0 4px",
  },

  customerBox: {
    display: "none",
  },

  searchBox: {
    display: "none",
  },

  departmentBox: {
    position: "relative",
    background: "#fff",
    padding: 0,
    marginTop: "4px",
    zIndex: 150,
    overflow: "visible",
  },

  label: {
    display: "block",
    marginBottom: "4px",
    color: "#06145f",
    fontSize: "12px",
    fontWeight: "900",
  },

  input: {
    width: "100%",
    boxSizing: "border-box",
    border: "1px solid #aeb7ff",
    borderRadius: "12px",
    padding: "12px 13px",
    fontSize: "16px",
    outline: "none",
    background: "#fff",
    marginBottom: "14px",
  },

  inputCompact: {
    width: "100%",
    boxSizing: "border-box",
    border: "1px solid #aeb7ff",
    borderRadius: "9px",
    padding: "6px 9px",
    fontSize: "13px",
    outline: "none",
    background: "#fff",
    marginBottom: "6px",
    height: "32px",
  },

  selectInput: {
    width: "100%",
    boxSizing: "border-box",
    border: "1px solid #aeb7ff",
    borderRadius: "12px",
    padding: "12px 13px",
    fontSize: "16px",
    outline: "none",
    background: "#fff",
    marginBottom: "14px",
    fontWeight: "800",
    color: "#111827",
  },

  selectInputCompact: {
    width: "100%",
    boxSizing: "border-box",
    border: "1px solid #aeb7ff",
    borderRadius: "9px",
    padding: "6px 9px",
    fontSize: "13px",
    outline: "none",
    background: "#fff",
    fontWeight: "800",
    color: "#111827",
    height: "32px",
  },

  searchRow: {
    display: "grid",
    gridTemplateColumns: "1fr 88px",
    gap: "7px",
    alignItems: "stretch",
    marginBottom: "6px",
  },

  botonHablarWrap: {
    position: "relative",
    height: "34px",
  },

  botonHablar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "5px",
    height: "34px",
    minWidth: "86px",
    padding: "0 12px 0 10px",
    border: "none",
    borderRadius: "9px",
    background: "#16a34a",
    color: "#fff",
    fontWeight: "900",
    fontSize: "13px",
    lineHeight: "1",
    cursor: "pointer",
    boxShadow: "0 2px 6px rgba(22, 163, 74, 0.35)",
    whiteSpace: "nowrap",
  },

  botonCamara: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    width: "38px",
    height: "34px",
    padding: 0,
    border: "none",
    borderRadius: "9px",
    background: "#2563eb",
    color: "#fff",
    cursor: "pointer",
    boxShadow: "0 2px 6px rgba(37, 99, 235, 0.35)",
  },

  botonHablarActivo: {
    background: "#dc2626",
    boxShadow: "none",
  },

  globoAyudaVoz: {
    position: "absolute",
    top: "42px",
    right: "-60px",
    zIndex: 30,
    width: "190px",
    padding: "8px 26px 8px 10px",
    borderRadius: "10px",
    background: "#14532d",
    color: "#fff",
    fontSize: "12.5px",
    fontWeight: "700",
    lineHeight: "1.3",
    boxShadow: "0 6px 16px rgba(15, 23, 42, 0.25)",
    cursor: "pointer",
  },

  globoAyudaVozFlecha: {
    position: "absolute",
    top: "-6px",
    right: "92px",
    width: "12px",
    height: "12px",
    background: "#14532d",
    transform: "rotate(45deg)",
  },

  globoAyudaVozNuevo: {
    color: "#bbf7d0",
  },

  globoAyudaVozCerrar: {
    position: "absolute",
    top: "6px",
    right: "8px",
    fontSize: "12px",
    opacity: 0.8,
  },

  bannerEscuchando: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    marginTop: "6px",
    marginBottom: "4px",
    padding: "9px 12px",
    borderRadius: "10px",
    background: "#fee2e2",
    color: "#b91c1c",
    fontSize: "14px",
    cursor: "pointer",
  },

  bannerEscuchandoTexto: {
    lineHeight: "1.25",
  },

  avisoVoz: {
    marginTop: "6px",
    padding: "6px 10px",
    borderRadius: "8px",
    background: "#fef3c7",
    color: "#92400e",
    fontSize: "12px",
    fontWeight: "700",
  },

  searchInputWrap: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    border: "1px solid #aeb7ff",
    borderRadius: "9px",
    padding: "0 9px",
    background: "#fff",
    height: "34px",
    boxSizing: "border-box",
    overflow: "hidden",
  },

  topReviewButton: {
    border: "none",
    borderRadius: "9px",
    background: "#8584c8",
    color: "#fff",
    fontWeight: "900",
    fontSize: "11px",
    lineHeight: "1",
    cursor: "pointer",
    height: "34px",
  },

  searchInput: {
    width: "100%",
    border: "none",
    outline: "none",
    padding: "6px 0",
    fontSize: "16px",
    background: "transparent",
    transform: "scale(0.875)",
    transformOrigin: "left center",
    height: "22px",
  },

  departmentButton: {
    width: "100%",
    border: "2px solid #ff1e1e",
    borderRadius: "12px",
    padding: "9px 12px",
    background: "linear-gradient(180deg, #fff5f5, #ffffff)",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    fontSize: "15px",
    fontWeight: "900",
    color: "#06145f",
    height: "48px",
    boxShadow: "0 3px 10px rgba(255,30,30,.18)",
    cursor: "pointer",
  },

  departmentButtonLeft: {
    display: "flex",
    alignItems: "center",
    gap: "9px",
    color: "#ff1e1e",
  },

  departmentButtonLabel: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    lineHeight: 1.15,
    color: "#06145f",
  },

  departmentButtonCaption: {
    fontSize: "10px",
    fontWeight: "800",
    letterSpacing: "0.04em",
    color: "#ff1e1e",
    textTransform: "uppercase",
  },

  departmentHint: {
    display: "block",
    color: "#3e4b88",
    fontSize: "10px",
    fontWeight: "700",
    marginTop: "2px",
  },

  departmentMenu: {
    position: "absolute",
    zIndex: 999,
    left: 0,
    right: 0,
    top: "38px",
    background: "#fff",
    border: "1px solid #e5e7eb",
    borderRadius: "12px",
    boxShadow: "0 16px 34px rgba(15,23,42,0.28)",
    maxHeight: "60vh",
    overflowY: "auto",
    WebkitOverflowScrolling: "touch",
  },

  departmentMenuOverlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(15,23,42,0.55)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "28px 14px",
    boxSizing: "border-box",
    zIndex: 300,
  },

  departmentMenuSheet: {
    width: "100%",
    maxWidth: "480px",
    maxHeight: "100%",
    background: "#fff",
    borderRadius: "20px",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },

  departmentMenuSheetHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "16px 16px 12px",
    borderBottom: "1px solid #e5e7eb",
    fontSize: "16px",
    fontWeight: "800",
    color: "#111827",
    flex: "0 0 auto",
  },

  departmentMenuCloseButton: {
    width: "30px",
    height: "30px",
    borderRadius: "999px",
    border: "none",
    background: "#f1f5f9",
    color: "#111827",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
  },

  departmentMenuSheetList: {
    flex: "1 1 auto",
    minHeight: 0,
    overflowY: "auto",
    WebkitOverflowScrolling: "touch",
    overscrollBehavior: "contain",
    padding: "4px 0 calc(4px + env(safe-area-inset-bottom))",
  },

  departmentOption: {
    width: "100%",
    border: "none",
    borderBottom: "1px solid #f1f5f9",
    background: "#fff",
    padding: "12px 14px",
    display: "flex",
    justifyContent: "space-between",
    fontWeight: "800",
    textAlign: "left",
  },

  departmentOptionPromo: {
    color: "#dc2626",
  },

  departmentCount: {
    color: "#64748b",
    fontWeight: "900",
  },

  catalog: {
    width: "min(1100px, 100vw)",
    margin: "0 auto",
    padding: "6px 6px calc(150px + env(safe-area-inset-bottom))",
    boxSizing: "border-box",
    overflowX: "hidden",
    position: "relative",
    zIndex: 1,
    WebkitOverflowScrolling: "touch",
  },

  catalogSingleDepartment: {
    // No añadimos espacio artificial ni recolocamos el catálogo.
    // La posición permanece exactamente donde la dejó el cliente.
    paddingTop: "6px",
  },

  // Garantiza recorrido vertical aunque la lista visible sea muy corta
  // (pocos resultados de búsqueda, un departamento con pocos artículos,
  // etc.). Sin espacio suficiente, el navegador bloquea el gesto de
  // scroll y la pantalla se queda "atascada". Misma solución que ya se
  // aplicaba solo en Mis favoritos, ahora también en el resto de casos.
  catalogMinScrollRoom: {
    minHeight: "calc(100dvh + 180px)",
  },

  catalogFavoritesMode: {
    // Garantiza recorrido vertical aunque la lista personal sea muy corta.
    // Con uno o dos favoritos, el navegador ya dispone de suficiente espacio
    // para desplazar la cabecera sticky sin bloquear el gesto de scroll.
    minHeight: "calc(100dvh + 180px)",
  },

  departmentSection: {
    marginBottom: "16px",
  },

  departmentTitle: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    margin: "0 0 5px",
    fontSize: "14px",
  },

  departmentTitlePromo: {
    color: "#dc2626",
    fontWeight: "900",
  },

  departmentTitleCount: {
    fontSize: "12px",
    color: "#64748b",
    fontWeight: "800",
  },

  productsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: "8px",
  },

  quantityBadge: {
    position: "absolute",
    top: "6px",
    right: "6px",
    background: "#22c55e",
    color: "#fff",
    fontSize: "11px",
    fontWeight: "800",
    padding: "2px 7px",
    borderRadius: "999px",
    lineHeight: "1.3",
  },

  addButton: {
    width: "100%",
    marginTop: "auto",
    padding: "7px",
    border: "none",
    borderRadius: "8px",
    background: "#111827",
    color: "#fff",
    fontSize: "12px",
    fontWeight: "800",
    cursor: "pointer",
    touchAction: "manipulation",
    WebkitTapHighlightColor: "transparent",
  },

  addButtonActive: {
    width: "100%",
    marginTop: "auto",
    padding: "7px",
    border: "1px solid #22c55e",
    borderRadius: "8px",
    background: "#dcfce7",
    color: "#15803d",
    fontSize: "12px",
    fontWeight: "800",
    cursor: "pointer",
    touchAction: "manipulation",
    WebkitTapHighlightColor: "transparent",
  },

  fichaOverlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(15,23,42,0.55)",
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "center",
    zIndex: 60,
    cursor: "pointer",
    touchAction: "manipulation",
  },

  fichaPanel: {
    width: "100%",
    maxWidth: "480px",
    maxHeight: "96dvh",
    overflow: "hidden",
    background: "#fff",
    borderTopLeftRadius: "20px",
    borderTopRightRadius: "20px",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
  },

  fichaPhotoBox: {
    position: "relative",
    width: "100%",
    height: "min(26dvh, 200px)",
    flex: "0 0 auto",
    background: "#dc2626",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },

  fichaCloseButton: {
    position: "absolute",
    top: "12px",
    right: "12px",
    width: "34px",
    height: "34px",
    borderRadius: "999px",
    border: "none",
    background: "rgba(15,23,42,0.55)",
    color: "#fff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    touchAction: "manipulation",
    WebkitTapHighlightColor: "transparent",
  },

  fichaFavoriteButton: {
    position: "absolute",
    top: "12px",
    left: "12px",
    width: "62px",
    padding: "6px 4px",
    borderRadius: "12px",
    border: "none",
    background: "rgba(15,23,42,0.55)",
    color: "#fff",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "3px",
    cursor: "pointer",
    boxSizing: "border-box",
  },

  fichaFavoriteButtonText: {
    fontSize: "10px",
    fontWeight: "800",
    lineHeight: "1.2",
    textAlign: "center",
  },

  fichaFavoriteButtonActive: {
    background: "#fffbeb",
    color: "#f59e0b",
  },

  fichaBody: {
    padding: "14px 16px 0",
    boxSizing: "border-box",
    overflow: "hidden",
    flex: "1 1 auto",
    minHeight: 0,
  },

  fichaProductCode: {
    fontSize: "12px",
    fontWeight: "700",
    color: "#9ca3af",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    margin: "0 0 2px",
  },

  fichaProductName: {
    fontSize: "18px",
    fontWeight: "800",
    color: "#111827",
    lineHeight: "1.25",
    margin: "0 0 6px",
  },

  fichaPromoBadgeWrap: {
    display: "flex",
    justifyContent: "flex-start",
    margin: "2px 0 10px",
  },

  fichaSectionLabel: {
    fontSize: "12px",
    fontWeight: "800",
    color: "#6b7280",
    textTransform: "uppercase",
    letterSpacing: "0.05em",
    margin: "0 0 6px",
  },

  fichaQuantityCard: {
    background: "#f8fafc",
    border: "1px solid #e5e7eb",
    borderRadius: "14px",
    padding: "12px",
    boxSizing: "border-box",
  },

  fichaPriceWrap: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    margin: "0 0 12px",
  },

  fichaPriceOfferLabel: {
    fontSize: "13px",
    fontWeight: "800",
    color: "#dc2626",
    textTransform: "uppercase",
    letterSpacing: "0.05em",
    margin: "0 0 2px",
  },

  fichaPriceValue: {
    fontSize: "30px",
    fontWeight: "800",
    color: "#000000",
    lineHeight: "1.1",
  },

  // Hueco fijo para los avisos de Ruleta/Bingo dentro de la ficha. Igual
  // aparezcan 0, 1 o 2 líneas de aviso (o cambien de rojo "pendiente" a
  // verde "completo", que ocupa menos), este contenedor no cambia de
  // altura: así ni la foto ni el resto de la ficha se desplazan al
  // meter o cambiar la cantidad.
  fichaPromoStatusWrap: {
    marginTop: "14px",
    minHeight: "94px",
    boxSizing: "border-box",
  },

  fichaFooter: {
    flex: "0 0 auto",
    background: "#fff",
    borderTop: "1px solid #e5e7eb",
    padding: "10px 16px calc(10px + env(safe-area-inset-bottom))",
    marginTop: "10px",
    boxSizing: "border-box",
  },

  fichaListoButton: {
    width: "100%",
    padding: "13px",
    border: "none",
    borderRadius: "12px",
    background: "#22c55e",
    color: "#fff",
    fontSize: "15px",
    fontWeight: "900",
    cursor: "pointer",
  },

  quantityInputFicha: {
    width: "56px",
    minWidth: "56px",
    maxWidth: "56px",
    boxSizing: "border-box",
    border: "none",
    borderLeft: "1px solid #d1d5db",
    borderRight: "1px solid #d1d5db",
    borderRadius: "0",
    padding: "1px 2px",
    fontSize: "19px",
    fontWeight: "800",
    lineHeight: "26px",
    height: "38px",
    minHeight: "38px",
    maxHeight: "38px",
    textAlign: "center",
    outline: "none",
    background: "#fff",
    appearance: "textfield",
    WebkitAppearance: "none",
  },

  quantityInputBlockedFicha: {
    width: "56px",
    minWidth: "56px",
    maxWidth: "56px",
    boxSizing: "border-box",
    border: "none",
    borderLeft: "1px solid #f3a5a5",
    borderRight: "1px solid #f3a5a5",
    borderRadius: "0",
    padding: "1px 2px",
    fontSize: "19px",
    fontWeight: "800",
    lineHeight: "26px",
    height: "38px",
    minHeight: "38px",
    maxHeight: "38px",
    textAlign: "center",
    outline: "none",
    background: "#fee2e2",
    color: "#991b1b",
    cursor: "not-allowed",
  },

  productCard: {
    display: "flex",
    flexDirection: "column",
    gap: "0",
    background: "#fff",
    border: "1px solid #e5e7eb",
    borderRadius: "12px",
    padding: "0",
    marginBottom: "0",
    boxShadow: "0 2px 5px rgba(15,23,42,0.03)",
    width: "100%",
    maxWidth: "100%",
    boxSizing: "border-box",
    overflow: "hidden",
    scrollMarginTop: "150px",
    transition: "background 180ms ease, border 180ms ease, box-shadow 180ms ease",
    // Con cientos de tarjetas montadas en el catálogo, el navegador
    // seguía calculando diseño y pintura para TODAS ellas en cada
    // scroll, aunque la mayoría estuvieran fuera de la pantalla — eso
    // es lo que se notaba como "va lentísimo" al desplazarse por el
    // catálogo. "contentVisibility: auto" le dice al navegador que se
    // salte ese trabajo para las tarjetas que no se ven, y solo lo
    // haga cuando entran en pantalla. "containIntrinsicSize" es una
    // altura aproximada para que reserve el hueco correcto mientras
    // tanto y no dé saltos al hacer scroll. Los móviles antiguos que no
    // conozcan esta propiedad simplemente la ignoran (siguen
    // funcionando igual que antes, sin la mejora).
    contentVisibility: "auto",
    containIntrinsicSize: "auto 280px",
  },

  productCardHighlighted: {
    background: "#e0f2fe",
    border: "2px solid #0ea5e9",
    boxShadow: "0 0 20px rgba(14,165,233,0.45)",
  },

  photoBox: {
    width: "100%",
    aspectRatio: "1 / 1",
    flex: "0 0 auto",
    position: "relative",
    border: "none",
    borderBottom: "1px solid #e5e7eb",
    borderRadius: "0",
    background: "#f8fafc",
    borderTopLeftRadius: "12px",
    borderTopRightRadius: "12px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    cursor: "pointer",
    touchAction: "manipulation",
    WebkitTapHighlightColor: "transparent",
  },

  productImage: {
    width: "100%",
    height: "100%",
    objectFit: "contain",
    cursor: "pointer",
  },

  noPhoto: {
    color: "#94a3b8",
    fontSize: "11px",
    fontWeight: "800",
  },

  productContent: {
    flex: 1,
    minWidth: 0,
    padding: "6px",
    display: "flex",
    flexDirection: "column",
  },

  productTop: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "6px",
  },

  productTitleBlock: {
    minWidth: 0,
    // flex-basis 100% obliga al bloque de título a ocupar toda la fila:
    // en la tarjeta estrecha de la cuadrícula (2 columnas), la pastilla
    // de Ruleta/Bingo y el corazón de favoritos ya no caben al lado del
    // nombre, así que bajan a su propia fila (productTop tiene flexWrap).
    flex: "1 1 100%",
  },

  productTopActions: {
    display: "flex",
    alignItems: "flex-start",
    gap: "4px",
    flexShrink: 0,
    marginTop: "2px",
  },

  favoriteButton: {
    width: "34px",
    height: "34px",
    borderRadius: "999px",
    border: "1px solid #d1d5db",
    background: "#fff",
    color: "#94a3b8",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    padding: 0,
  },

  favoriteButtonActive: {
    color: "#f59e0b",
    borderColor: "#fbbf24",
    background: "#fffbeb",
  },

  ruletaPromoBadge: {
    width: "132px",
    height: "auto",
    minWidth: "132px",
    maxWidth: "132px",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "1px",
    flexShrink: 0,
    overflow: "visible",
  },

  ruletaPromoImage: {
    width: "36px",
    height: "36px",
    objectFit: "contain",
    display: "block",
    flexShrink: 0,
  },

  ruletaPromoText: {
    fontSize: "9px",
    lineHeight: "9px",
    fontWeight: "800",
    color: "#be185d",
    textAlign: "center",
    whiteSpace: "nowrap",
  },

  ruletaPromoMinimo: {
    display: "block",
    width: "100%",
    boxSizing: "border-box",
    padding: "0 2px",
    fontSize: "14px",
    lineHeight: "15px",
    fontWeight: "1000",
    color: "#0b1185",
    textAlign: "center",
    whiteSpace: "nowrap",
    overflow: "visible",
    textOverflow: "clip",
    letterSpacing: "-0.2px",
  },

  bingoBallIcono: {
    width: "34px",
    height: "34px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    borderRadius: "50%",
    border: "2px double #fff0a2",
    outline: "2px solid #a5691a",
    background: "radial-gradient(circle at 32% 26%, #fff 0 12%, #fff8d1 32%, #e4ad34 68%, #a5691a 100%)",
    boxShadow: "inset -6px -7px 8px #5e260533, 0 2px 4px #0004",
  },

  promoBadgeDoble: {
    width: "132px",
    minWidth: "132px",
    maxWidth: "132px",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    gap: "3px",
    flexShrink: 0,
    padding: "4px 5px",
    borderRadius: "8px",
    background: "#fff7fb",
    border: "1px solid #f3c6dd",
  },

  promoBadgeDobleFila: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
  },

  promoBadgeDobleIcono: {
    width: "16px",
    height: "16px",
    objectFit: "contain",
    flexShrink: 0,
  },

  promoBadgeDobleIconoEmoji: {
    width: "16px",
    height: "16px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    borderRadius: "50%",
    border: "1px double #fff0a2",
    outline: "1px solid #a5691a",
    background: "radial-gradient(circle at 32% 26%, #fff 0 12%, #fff8d1 32%, #e4ad34 68%, #a5691a 100%)",
    boxShadow: "inset -3px -3px 4px #5e260533",
  },

  bingoBallNumero: {
    color: "#c1121f",
    fontWeight: 950,
    fontFamily: "Georgia, serif",
    fontSize: "16px",
    lineHeight: 1,
    textShadow: "0 1px 0 #fff",
  },

  bingoBallNumeroChico: {
    color: "#c1121f",
    fontWeight: 950,
    fontFamily: "Georgia, serif",
    fontSize: "9px",
    lineHeight: 1,
    textShadow: "0 1px 0 #fff",
  },

  promoBadgeDobleTexto: {
    fontSize: "8px",
    fontWeight: "800",
    color: "#be185d",
    whiteSpace: "nowrap",
  },

  promoBadgeDobleMinimo: {
    fontSize: "10px",
    fontWeight: "1000",
    color: "#0b1185",
    whiteSpace: "nowrap",
    marginLeft: "auto",
  },

  promoBadgeDobleDivisor: {
    height: "1px",
    background: "#f3c6dd",
  },

  productName: {
    margin: 0,
    fontSize: "12px",
    lineHeight: "1.12",
  },

  badges: {
    display: "flex",
    flexWrap: "wrap",
    gap: "4px",
    marginTop: "4px",
  },

  newsBadge: {
    background: "#fef3c7",
    color: "#92400e",
    borderRadius: "999px",
    padding: "2px 6px",
    fontSize: "11px",
    fontWeight: "900",
  },

  offerBadge: {
    background: "#fff7ed",
    color: "#9a3412",
    borderRadius: "8px",
    padding: "3px 8px",
    fontSize: "11px",
    fontWeight: "900",
    lineHeight: "1.25",
    whiteSpace: "normal",
    wordBreak: "break-word",
    display: "inline-block",
  },

  quantityGrid: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    width: "100%",
  },

  quantityRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-start",
    width: "100%",
    gap: "12px",
  },

  quantityLabel: {
    color: "#111827",
    fontSize: "15px",
    fontWeight: "800",
    flexShrink: 0,
    width: "84px",
    lineHeight: "1.2",
  },

  stepperControl: {
    display: "flex",
    alignItems: "stretch",
    border: "1px solid #d1d5db",
    borderRadius: "10px",
    overflow: "hidden",
    flexShrink: 0,
    background: "#fff",
  },

  stepperButtonMinus: {
    width: "38px",
    minWidth: "38px",
    height: "38px",
    border: "none",
    background: "#f1f5f9",
    color: "#111827",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    padding: 0,
    touchAction: "manipulation",
    WebkitTapHighlightColor: "transparent",
  },

  stepperButtonPlus: {
    width: "38px",
    minWidth: "38px",
    height: "38px",
    border: "none",
    background: "#dcfce7",
    color: "#16a34a",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    padding: 0,
    touchAction: "manipulation",
    WebkitTapHighlightColor: "transparent",
  },

  stepperButtonDisabled: {
    width: "38px",
    minWidth: "38px",
    height: "38px",
    border: "none",
    background: "#fee2e2",
    color: "#991b1b",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "not-allowed",
    padding: 0,
    touchAction: "manipulation",
    WebkitTapHighlightColor: "transparent",
  },

  quantityInput: {
    width: "32px",
    minWidth: "32px",
    maxWidth: "32px",
    boxSizing: "border-box",
    border: "none",
    borderLeft: "1px solid #e5e7eb",
    borderRight: "1px solid #e5e7eb",
    borderRadius: "0",
    padding: "1px 2px",
    fontSize: "14px",
    lineHeight: "20px",
    height: "26px",
    minHeight: "26px",
    maxHeight: "26px",
    textAlign: "center",
    outline: "none",
    background: "#fff",
    appearance: "textfield",
    WebkitAppearance: "none",
  },

  quantityInputActive: {
    background: "#fef08a",
    fontWeight: "900",
  },

  quantityInputBlocked: {
    width: "32px",
    minWidth: "32px",
    maxWidth: "32px",
    boxSizing: "border-box",
    border: "none",
    borderLeft: "1px solid #fecaca",
    borderRight: "1px solid #fecaca",
    borderRadius: "0",
    padding: "1px 2px",
    fontSize: "14px",
    lineHeight: "20px",
    height: "26px",
    minHeight: "26px",
    maxHeight: "26px",
    textAlign: "center",
    outline: "none",
    background: "#fee2e2",
    color: "#991b1b",
    cursor: "not-allowed",
  },

  onlyBoxesMessage: {
    display: "inline-block",
    marginTop: "3px",
    background: "#fee2e2",
    color: "#991b1b",
    borderRadius: "999px",
    padding: "2px 7px",
    fontSize: "10px",
    fontWeight: "900",
  },

  acceptQuantityButton: {
    width: "100%",
    minWidth: "100%",
    maxWidth: "100%",
    minHeight: "30px",
    border: "none",
    borderRadius: "8px",
    background: "#22c55e",
    color: "#ffffff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "5px",
    cursor: "pointer",
    padding: "5px 8px",
    boxSizing: "border-box",
    flexShrink: 0,
    fontSize: "11px",
    lineHeight: 1,
    fontWeight: "900",
    touchAction: "manipulation",
    WebkitTapHighlightColor: "transparent",
  },

  noteInput: {
    display: "none",
  },

  stickySummary: {
    position: "fixed",
    left: 0,
    right: 0,
    bottom: 0,
    width: "100%",
    maxWidth: "100vw",
    background: "#111827",
    color: "#fff",
    padding: "10px 10px calc(10px + env(safe-area-inset-bottom))",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "8px",
    zIndex: 30,
    boxShadow: "0 -10px 24px rgba(15,23,42,0.2)",
    boxSizing: "border-box",
    overflowX: "hidden",
  },

  summaryProductName: {
    color: "#111827",
    fontSize: "16px",
    fontWeight: "500",
    lineHeight: "1.25",
  },

  summaryQuantity: {
    color: "#111827",
    fontSize: "22px",
    fontWeight: "1000",
    lineHeight: "1.2",
    marginTop: "6px",
  },

  summarySmall: {
    color: "#94a3b8",
    fontSize: "12px",
    marginTop: "4px",
  },

  valoracionBarra: {
    color: "#86efac",
    fontSize: "15px",
    fontWeight: "900",
    marginTop: "2px",
    whiteSpace: "nowrap",
  },

  valoracionCaja: {
    border: "1px solid #bbf7d0",
    background: "#f0fdf4",
    color: "#14532d",
    borderRadius: "14px",
    padding: "12px",
    margin: "12px 0",
    textAlign: "center",
  },

  valoracionTitulo: {
    fontSize: "13px",
    fontWeight: "900",
    textTransform: "uppercase",
    letterSpacing: "0.03em",
  },

  valoracionImporte: {
    fontSize: "26px",
    fontWeight: "950",
    margin: "4px 0",
  },

  valoracionNota: {
    fontSize: "12px",
    fontWeight: "700",
    color: "#166534",
    opacity: 0.85,
  },

  udsCajaTarjeta: {
    fontSize: "14px",
    fontWeight: "900",
    color: "#dc2626",
    marginTop: "4px",
    lineHeight: "1.15",
  },

  udsCajaFicha: {
    display: "block",
    fontSize: "15px",
    fontWeight: "900",
    color: "#dc2626",
    marginTop: "3px",
    lineHeight: "1.15",
  },

  reviewButton: {
    border: "none",
    background: "#22c55e",
    color: "#fff",
    borderRadius: "12px",
    padding: "10px 11px",
    fontWeight: "900",
    display: "flex",
    alignItems: "center",
    gap: "6px",
    whiteSpace: "nowrap",
    flexShrink: 0,
  },

  summaryOverlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(15,23,42,0.65)",
    zIndex: 1000,
    padding: "12px 10px 0",
    boxSizing: "border-box",
    display: "flex",
    alignItems: "flex-end",
    width: "100vw",
    maxWidth: "100vw",
    overflowX: "hidden",
    overflowY: "auto",
    WebkitOverflowScrolling: "touch",
  },

  summaryPanel: {
    width: "100%",
    maxWidth: "100%",
    maxHeight: "calc(100dvh - 24px)",
    overflowY: "auto",
    overflowX: "hidden",
    background: "#fff",
    borderRadius: "22px 22px 0 0",
    padding: "16px 16px calc(110px + env(safe-area-inset-bottom))",
    position: "relative",
    boxSizing: "border-box",
    WebkitOverflowScrolling: "touch",
  },

  summaryClose: {
    position: "absolute",
    top: "12px",
    right: "12px",
    width: "36px",
    height: "36px",
    borderRadius: "999px",
    border: "none",
    background: "#e5e7eb",
    fontSize: "24px",
    fontWeight: "900",
  },

  summaryTitle: {
    margin: "0 44px 14px 0",
  },

  summaryCustomer: {
    background: "#f8fafc",
    padding: "10px 12px",
    borderRadius: "12px",
  },

  summaryCustomerInput: {
    width: "100%",
    boxSizing: "border-box",
    border: "1px solid #d1d5db",
    borderRadius: "12px",
    padding: "11px 12px",
    fontSize: "16px",
    marginBottom: "12px",
  },

  summaryItem: {
    borderBottom: "1px solid #e5e7eb",
    padding: "10px 0",
  },

  ruletaSummaryPending: {
    border: "1px solid #fecaca",
    background: "#fff1f2",
    color: "#991b1b",
    borderRadius: "14px",
    padding: "12px",
    marginBottom: "12px",
  },

  ruletaSummaryOk: {
    border: "1px solid #bbf7d0",
    background: "#f0fdf4",
    color: "#166534",
    borderRadius: "14px",
    padding: "12px",
    marginBottom: "12px",
  },

  ruletaSummaryTitle: {
    fontSize: "15px",
    fontWeight: "1000",
    marginBottom: "4px",
  },

  ruletaSummaryText: {
    fontSize: "14px",
    fontWeight: "800",
    lineHeight: "1.25",
  },

  ruletaSummaryMissing: {
    fontSize: "13px",
    fontWeight: "700",
    lineHeight: "1.25",
    marginTop: "5px",
  },

  summaryNotes: {
    width: "100%",
    minHeight: "70px",
    boxSizing: "border-box",
    border: "1px solid #d1d5db",
    borderRadius: "12px",
    padding: "10px",
    fontSize: "15px",
  },

  summaryActions: {
    display: "flex",
    flexDirection: "column",
    gap: "9px",
    marginTop: "14px",
  },

  sendButtonComodin: {
    background: "#2563eb",
  },
  comodinGuardadoIcono: {
    width: "64px",
    height: "64px",
    margin: "0 auto 10px",
    borderRadius: "50%",
    background: "#22c55e",
    color: "#fff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  comodinGuardadoTitulo: {
    margin: "0 0 8px",
    fontSize: "22px",
    fontWeight: "900",
    textAlign: "center",
  },
  comodinGuardadoTexto: {
    margin: "0 0 16px",
    fontSize: "16px",
    lineHeight: 1.45,
    textAlign: "center",
  },
  avisoPistolaEan: {
    margin: "6px 0 0",
    padding: "8px 10px",
    borderRadius: "10px",
    background: "#fef3c7",
    color: "#92400e",
    fontSize: "14px",
    fontWeight: "700",
  },
  sendButton: {
    border: "none",
    background: "#22c55e",
    color: "#fff",
    borderRadius: "12px",
    padding: "12px",
    fontWeight: "900",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
  },

  clearButton: {
    border: "none",
    background: "#fee2e2",
    color: "#991b1b",
    borderRadius: "12px",
    padding: "12px",
    fontWeight: "900",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
  },

  backButton: {
    border: "none",
    background: "#e5e7eb",
    color: "#111827",
    borderRadius: "12px",
    padding: "12px",
    fontWeight: "900",
  },

  emptyBox: {
    color: "#64748b",
    background: "#fff",
    border: "1px dashed #cbd5e1",
    borderRadius: "14px",
    padding: "18px",
    textAlign: "center",
    fontWeight: "800",
  },

  loading: {
    textAlign: "center",
    color: "#64748b",
    fontWeight: "800",
  },

  error: {
    textAlign: "center",
    color: "#991b1b",
    background: "#fee2e2",
    padding: "12px",
    borderRadius: "12px",
    fontWeight: "800",
  },

  imageOverlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(15,23,42,0.86)",
    zIndex: 9000,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "18px",
  },

  imageClose: {
    position: "absolute",
    top: "16px",
    right: "16px",
    zIndex: 9001,
    width: "42px",
    height: "42px",
    borderRadius: "999px",
    border: "none",
    background: "#fff",
    color: "#111827",
    fontSize: "28px",
    fontWeight: "900",
  },

  bigImage: {
    maxWidth: "100%",
    maxHeight: "86vh",
    objectFit: "contain",
    borderRadius: "18px",
    background: "#fff",
  },

  pushOverlay: {
    position: "fixed",
    inset: 0,
    zIndex: 5000,
    background: "rgba(15,23,42,0.92)",
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    alignItems: "center",
    padding: "18px",
    boxSizing: "border-box",
  },

  pushCloseX: {
    position: "absolute",
    top: "14px",
    right: "14px",
    width: "44px",
    height: "44px",
    borderRadius: "999px",
    border: "none",
    background: "#ffffff",
    color: "#111827",
    fontSize: "30px",
    lineHeight: "1",
    fontWeight: "900",
    zIndex: 5001,
  },

  pushPanel: {
    width: "min(520px, 100%)",
    maxHeight: "calc(100vh - 74px)",
    overflowY: "auto",
    background: "linear-gradient(180deg, #fff7ed 0%, #ffffff 45%, #f8fafc 100%)",
    borderRadius: "24px",
    padding: "13px",
    boxShadow: "0 28px 70px rgba(0,0,0,0.42)",
    boxSizing: "border-box",
    border: "3px solid #ffffff",
  },

  pushHeader: {
    textAlign: "center",
    color: "#7c2d12",
    marginBottom: "16px",
    fontSize: "22px",
    lineHeight: "1.15",
    fontWeight: "1000",
  },

  pushItemsGrid: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },

  pushItemCard: {
    border: "2px solid #fed7aa",
    borderRadius: "16px",
    background: "#ffffff",
    padding: "10px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    alignItems: "stretch",
    boxShadow: "0 12px 28px rgba(234,88,12,0.10)",
  },

  pushItemImageBox: {
    width: "100%",
    height: "185px",
    background: "#ffffff",
    borderRadius: "20px",
    border: "1px solid #e5e7eb",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },

  pushItemImage: {
    width: "100%",
    height: "100%",
    objectFit: "contain",
    cursor: "pointer",
  },

  pushNoImage: {
    color: "#94a3b8",
    fontSize: "13px",
    fontWeight: "900",
  },

  pushItemContent: {
    minWidth: 0,
    color: "#111827",
    fontSize: "15px",
    lineHeight: "1.25",
    textAlign: "center",
  },

  pushOrderButton: {
    width: "100%",
    border: "none",
    borderRadius: "999px",
    padding: "13px 15px",
    background: "linear-gradient(135deg, #16a34a 0%, #22c55e 100%)",
    color: "#ffffff",
    fontSize: "16px",
    fontWeight: "1000",
    marginTop: "10px",
    boxShadow: "0 14px 26px rgba(34,197,94,0.34)",
    letterSpacing: "0.03em",
  },

  pushAddedBadge: {
    width: "100%",
    borderRadius: "999px",
    padding: "13px 16px",
    background: "#dcfce7",
    color: "#166534",
    fontSize: "16px",
    fontWeight: "1000",
    marginTop: "10px",
    textAlign: "center",
    boxSizing: "border-box",
  },

  pushBottomButton: {
    width: "100%",
    border: "none",
    borderRadius: "999px",
    padding: "14px 18px",
    background: "#111827",
    color: "#ffffff",
    fontSize: "16px",
    fontWeight: "900",
    marginTop: "16px",
  },


  clienteSesionCargando: {
    marginBottom: "10px",
    border: "1px solid #bfdbfe",
    borderRadius: "12px",
    padding: "10px 12px",
    background: "#eff6ff",
    color: "#1d4ed8",
    fontSize: "13px",
    fontWeight: "800",
  },

  clienteSesionActiva: {
    display: "flex",
    flexDirection: "column",
    gap: "3px",
    marginBottom: "10px",
    border: "1px solid #bbf7d0",
    borderRadius: "12px",
    padding: "10px 12px",
    background: "#f0fdf4",
    color: "#166534",
    fontSize: "13px",
  },

  favoritesFilterButton: {
    marginTop: "6px",
    border: "1px solid #d97706",
    borderRadius: "9px",
    background: "#f59e0b",
    color: "#ffffff",
    padding: "8px 12px",
    fontWeight: "900",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    cursor: "pointer",
    boxShadow: "0 3px 10px rgba(245,158,11,0.35)",
  },

  favoritesFilterButtonActive: {
    background: "#b45309",
    borderColor: "#92400e",
    color: "#ffffff",
  },

  favoritesError: {
    color: "#b91c1c",
    fontWeight: "700",
  },

  inputClienteIdentificado: {
    background: "#f8fafc",
    color: "#166534",
    fontWeight: "900",
    cursor: "default",
  },

  returnPushButton: {
    position: "fixed",
    left: "12px",
    right: "12px",
    bottom: "calc(74px + env(safe-area-inset-bottom))",
    zIndex: 45,
    border: "none",
    borderRadius: "999px",
    padding: "14px 16px",
    background: "#0ea5e9",
    color: "#ffffff",
    fontSize: "16px",
    fontWeight: "1000",
    boxShadow: "0 14px 28px rgba(14,165,233,0.35)",
  },

  scrollTopButton: {
    position: "fixed",
    right: "10px",
    top: "calc(8px + env(safe-area-inset-top))",
    zIndex: 60,
    width: "40px",
    height: "40px",
    borderRadius: "50%",
    border: "none",
    background: "#1e293b",
    color: "#ffffff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 6px 16px rgba(15,23,42,0.35)",
    opacity: 0.9,
  },

  // A la misma altura que la flecha de subir, a su izquierda (40px de
  // la flecha + 10px de margen + 6px de separación). Solo se muestra
  // cuando el cliente ha bajado por la lista (cabecera recogida).
  nuevaBusquedaFlotante: {
    position: "fixed",
    right: "56px",
    top: "calc(8px + env(safe-area-inset-top))",
    zIndex: 60,
    height: "40px",
    padding: "0 14px 0 11px",
    borderRadius: "999px",
    border: "none",
    background: "#16a34a",
    color: "#ffffff",
    display: "flex",
    alignItems: "center",
    gap: "6px",
    fontSize: "14px",
    fontWeight: "900",
    whiteSpace: "nowrap",
    cursor: "pointer",
    boxShadow: "0 6px 16px rgba(22,163,74,0.4)",
  },
  nuevaBusquedaFlotanteActivo: {
    background: "#dc2626",
  },

  bingoSummaryOk: {
    marginBottom: "18px",
    padding: "14px",
    border: "1px solid #8bc49b",
    borderRadius: "14px",
    background: "#eefaf1",
  },
  bingoSummaryPending: {
    marginBottom: "18px",
    padding: "14px",
    border: "1px solid #d7b86a",
    borderRadius: "14px",
    background: "#fff9e9",
  },
  bingoSummaryMessage: {
    marginTop: "8px",
    fontWeight: 800,
    lineHeight: 1.4,
  },
  bingoSummaryNote: {
    marginTop: "6px",
    fontSize: "13px",
    opacity: 0.78,
  },
  avisoCaducidadBingo: {
    display: "grid",
    gap: "3px",
    width: "100%",
    boxSizing: "border-box",
    border: "2px solid #991b1b",
    borderRadius: "12px",
    padding: "10px 12px",
    background: "#dc2626",
    color: "#ffffff",
    fontFamily: "inherit",
    fontSize: "14px",
    lineHeight: 1.35,
    textAlign: "left",
    cursor: "pointer",
  },
  avisoCaducidadBingoTitulo: {
    fontSize: "16px",
    fontWeight: "900",
  },
  bingoButton: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "7px",
    border: "1px solid #111a8f",
    borderRadius: "999px",
    padding: "8px 14px",
    background: "#111a8f",
    color: "#ffffff",
    fontSize: "14px",
    fontWeight: "900",
    cursor: "pointer",
  },

  bingoOverlay: {
    position: "fixed",
    inset: 0,
    zIndex: 10020,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "12px",
    background: "rgba(15, 23, 42, 0.78)",
    boxSizing: "border-box",
  },

  bingoModal: {
    position: "relative",
    width: "min(1540px, 100%)",
    maxHeight: "calc(100dvh - 24px)",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    borderRadius: "30px",
    background: "transparent",
    boxShadow: "0 24px 70px rgba(0,0,0,0.35)",
  },

  bingoModalHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    padding: "14px 16px",
    background: "#ffffff",
    borderBottom: "1px solid #dbe3ef",
  },

  bingoModalTitle: {
    display: "block",
    color: "#111a8f",
    fontSize: "22px",
    fontWeight: "900",
  },

  bingoModalSubtitle: {
    marginTop: "3px",
    color: "#64748b",
    fontSize: "13px",
    fontWeight: "700",
  },

  bingoCloseButton: {
    position: "absolute",
    zIndex: 5,
    top: "20px",
    right: "20px",
    width: "44px",
    height: "44px",
    flexShrink: 0,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    border: "2px solid rgba(255,255,255,.75)",
    borderRadius: "999px",
    background: "rgba(3,22,58,.88)",
    color: "#ffffff",
    boxShadow: "0 5px 18px rgba(0,0,0,.3)",
    cursor: "pointer",
  },

  bingoModalBody: {
    overflowY: "auto",
    WebkitOverflowScrolling: "touch",
    padding: "0",
  },

  juegosSelectorBody: {
    padding: "28px 20px",
    textAlign: "center",
  },
  juegosSelectorTitulo: {
    margin: "0 0 4px",
    fontSize: 24,
    color: "#0b1220",
  },
  juegosSelectorSubtitulo: {
    margin: "0 0 22px",
    color: "#6b7280",
    fontSize: 14,
  },
  juegosSelectorGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
    gap: 16,
  },
  juegoTarjeta: {
    display: "grid",
    justifyItems: "center",
    gap: 8,
    border: 0,
    borderRadius: 20,
    padding: "28px 14px",
    background: "linear-gradient(135deg, #7c3aed, #4c1d95)",
    color: "#fff",
    cursor: "pointer",
    boxShadow: "0 10px 26px rgba(124,58,237,.35)",
  },
  juegoTarjetaClienteMes: {
    background: "linear-gradient(135deg, #7c3aed, #160b38)",
    boxShadow: "0 10px 26px rgba(124,58,237,.4)",
  },
  clienteMesMarcador: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
    padding: "14px 72px 12px 14px",
    marginBottom: 8,
    borderRadius: 20,
    background: "linear-gradient(135deg, #ffe14d, #ff9f1c)",
    color: "#2a1600",
  },
  clienteMesMarcadorDato: {
    display: "grid",
    justifyItems: "center",
    minWidth: 78,
    padding: "6px 10px",
    borderRadius: 14,
    background: "rgba(255,255,255,.55)",
  },
  clienteMesMarcadorNum: { fontSize: 26, fontWeight: 900, lineHeight: 1.1 },
  clienteMesMarcadorTxt: { fontSize: 10, fontWeight: 800, letterSpacing: 1 },
  clienteMesReglasNuevas: {
    display: "grid",
    gap: 6,
    margin: "10px 0",
    padding: "12px 14px",
    borderRadius: 14,
    background: "#fff7ed",
    border: "2px solid #fb923c",
    color: "#431407",
    fontSize: 13,
    lineHeight: 1.4,
    textAlign: "left",
  },
  clienteMesReglasTitulo: { fontWeight: 900, fontSize: 15, color: "#c2410c" },
  clienteMesMarcadorHoy: { flex: "1 1 180px", fontSize: 13, fontWeight: 700, lineHeight: 1.35 },
  juegoTarjetaSorteo: {
    background: "linear-gradient(135deg, #059669, #064e3b)",
    boxShadow: "0 10px 26px rgba(5,150,105,.35)",
  },
  juegoTarjetaLojoPoly: {
    background: "linear-gradient(135deg, #f81a1e, #0b22b8)",
    boxShadow: "0 10px 26px rgba(248,26,30,.35)",
  },
  juegoTarjetaCapada: {
    background: "linear-gradient(135deg, #6b7280, #374151)",
    boxShadow: "none",
    opacity: 0.55,
    cursor: "not-allowed",
  },
  juegoTarjetaIcono: { fontSize: 40, lineHeight: 1 },
  juegoTarjetaTitulo: { fontSize: 19, fontWeight: 900 },
  juegoTarjetaSubtitulo: { fontSize: 12, opacity: 0.85 },

  bingoStatusBox: {
    padding: "34px 18px",
    borderRadius: "16px",
    background: "#ffffff",
    color: "#111a8f",
    textAlign: "center",
    fontWeight: "900",
  },

  bingoErrorBox: {
    padding: "24px 18px",
    border: "2px solid #dc2626",
    borderRadius: "16px",
    background: "#ffffff",
    color: "#b91c1c",
    textAlign: "center",
    fontWeight: "800",
  },

  bingoInfoBox: {
    marginTop: "12px",
    padding: "12px 14px",
    borderRadius: "12px",
    background: "#ffffff",
    color: "#475569",
    textAlign: "center",
    fontSize: "13px",
    fontWeight: "700",
  },

  enlaceInvalidoOverlay: {
    position: "fixed",
    inset: 0,
    background: "#0f172a",
    zIndex: 1300,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "24px",
    boxSizing: "border-box",
  },

  enlaceInvalidoPanel: {
    width: "100%",
    maxWidth: "420px",
    background: "#fff",
    borderRadius: "18px",
    padding: "28px 22px",
    boxSizing: "border-box",
    textAlign: "center",
    boxShadow: "0 20px 40px rgba(15,23,42,0.35)",
  },

  enlaceInvalidoTitulo: {
    margin: "0 0 12px",
    fontSize: "19px",
    fontWeight: "900",
    color: "#111a8f",
  },

  enlaceInvalidoTexto: {
    margin: "0 0 22px",
    fontSize: "14px",
    lineHeight: 1.5,
    color: "#334155",
  },

  enlaceInvalidoBoton: {
    display: "inline-block",
    width: "100%",
    boxSizing: "border-box",
    padding: "13px 16px",
    borderRadius: "12px",
    background: "#25D366",
    color: "#fff",
    fontWeight: "800",
    fontSize: "15px",
    textDecoration: "none",
  },

  avisoModificacionOverlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(15,23,42,0.65)",
    zIndex: 1200,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "16px",
    boxSizing: "border-box",
  },

  avisoModificacionPanel: {
    width: "100%",
    maxWidth: "420px",
    background: "#fff",
    borderRadius: "18px",
    padding: "22px 20px",
    boxSizing: "border-box",
    boxShadow: "0 20px 40px rgba(15,23,42,0.35)",
  },

  avisoModificacionTitulo: {
    margin: "0 0 10px",
    fontSize: "18px",
    fontWeight: "900",
    color: "#111a8f",
  },

  avisoModificacionTexto: {
    margin: "0 0 20px",
    fontSize: "14px",
    lineHeight: 1.5,
    color: "#334155",
  },

  avisoModificacionBotonPrimario: {
    width: "100%",
    padding: "13px 16px",
    borderRadius: "12px",
    border: "none",
    background: "#111a8f",
    color: "#fff",
    fontWeight: "800",
    fontSize: "15px",
    marginBottom: "10px",
  },

  avisoModificacionBotonSecundario: {
    width: "100%",
    padding: "13px 16px",
    borderRadius: "12px",
    border: "1px solid #cbd5e1",
    background: "#fff",
    color: "#334155",
    fontWeight: "800",
    fontSize: "15px",
  },

  // Aviso "No olvides pulsar Enviar en tu WhatsApp": el texto debe ser lo
  // primero y lo más grande que vea el cliente en esta pantalla, sin nada
  // más alrededor que le distraiga del único paso que le queda por hacer.
  avisoAbrirWhatsappPanel: {
    width: "100%",
    maxWidth: "420px",
    background: "#fff",
    borderRadius: "18px",
    padding: "32px 24px",
    boxSizing: "border-box",
    boxShadow: "0 20px 40px rgba(15,23,42,0.35)",
    textAlign: "center",
  },

  avisoAbrirWhatsappTexto: {
    margin: "0 0 26px",
    fontSize: "26px",
    lineHeight: 1.3,
    fontWeight: "900",
    color: "#111a8f",
  },

  avisoAbrirWhatsappResaltado: {
    color: "#dc2626",
  },

  avisoAbrirWhatsappBoton: {
    width: "100%",
    padding: "16px 16px",
    borderRadius: "12px",
    border: "none",
    background: "#25D366",
    color: "#fff",
    fontWeight: "800",
    fontSize: "18px",
  },

};
