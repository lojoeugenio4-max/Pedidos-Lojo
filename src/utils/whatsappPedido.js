import { compararPorUbicacion } from "./ordenUbicacionPedido";

function normalizarRespuestaJuego(raw) {
  let value = Array.isArray(raw) ? raw[0] : raw;
  const claves = ["result", "resultado", "data", "bingo_result", "order_result", "entitlement"];
  for (let i = 0; i < 4 && value && typeof value === "object"; i += 1) {
    const key = claves.find((candidate) => value[candidate] && typeof value[candidate] === "object");
    if (!key) break;
    value = Array.isArray(value[key]) ? value[key][0] : value[key];
  }
  return value;
}

function construirUrlQr(codigoParticipacion) {
  if (!codigoParticipacion) return "";

  // Antes el QR llevaba solo el código corto (p. ej. "LJK6TU4P") y lo leía
  // cualquier lector sin problema. En algún momento se cambió para meter
  // ahí dentro la URL completa de la tienda con el código como parámetro
  // (algo como "https://.../?store=1&code=LJ-8380-B1AC"), que son muchos
  // más caracteres. Un QR con más contenido necesita una versión más densa
  // (más celdas, más pequeñas), y eso es lo que muchos lectores de caja no
  // consiguen resolver bien, aunque un móvil con buena cámara sí pueda.
  // El código de caja (StorePage) ya sabe leer tanto una URL como el
  // código suelto, así que no hace falta meter la URL en el QR: basta con
  // el código, igual que antes.
  const params = new URLSearchParams({
    size: "400",
    // Un margen de 2 módulos es más "bonito" pero no deja suficiente zona
    // de silencio alrededor del QR. La mayoría de lectores físicos de caja
    // (láser/CCD) son mucho más estrictos que la cámara de un móvil y
    // necesitan el margen mínimo estándar de 4 módulos para reconocer el
    // código; con margin=2 el QR se veía bien pero muchos escáneres no
    // lograban decodificarlo. Con la app se podía leer manualmente el
    // código porque no depende de escanear la imagen.
    margin: "4",
    // Nivel de corrección de errores más alto para que el QR siga siendo
    // legible aunque la pantalla del móvil tenga brillo bajo, esté algo
    // borroso o el escáner capture el código en un ángulo poco favorable.
    ecLevel: "M",
    text: codigoParticipacion,
  });

  return `https://quickchart.io/qr?${params.toString()}`;
}

function construirBloqueParticipacion({
  participacionRuleta,
  codigoParticipacion,
  tiradasRuleta,
  participacionJuegos,
  participacionBingo,
  participacionSorteo,
  participacionLojopoly = null,
  participacionCarrera = null,
  participacionHipodromo = null,
  premio,
  clienteMesPuntos = 0,
  clienteMesActivo = false,
  clienteMesYaHoy = false,
}) {
  const lines = [];

  // LojoPoly: participacionLojopoly es el resultado de registrar_pedido_lojopoly.
  const tiradasLojopoly = Math.max(0, Number(participacionLojopoly?.tiradas ?? 0));
  const lojopolyConseguido = Boolean(participacionLojopoly?.eligible) && tiradasLojopoly > 0;

  // La Loca Carrera: participacionCarrera es el resultado de registrar_pedido_carrera.
  const tiradasCarrera = Math.max(0, Number(participacionCarrera?.tiradas ?? 0));
  const carreraConseguida = Boolean(participacionCarrera?.eligible) && tiradasCarrera > 0;
  // Regla de 12 horas (igual que Cliente del mes): este pedido daba tiradas,
  // pero el cliente ya las consiguió con otro hace menos de 12 horas.
  const carreraYa12h = !carreraConseguida && Boolean(participacionCarrera?.bloqueado_12h);
  // La carrera está en juego para este cliente pero el pedido no llega a las
  // cajas de artículos distintos que dan 1 tirada: se le dice cuántas le faltan.
  const carreraVariedad = Math.max(0, Number(participacionCarrera?.articulos_distintos ?? 0));
  const carreraMinimo = Math.max(0, Number(participacionCarrera?.variedad_minima ?? 0));
  const carreraFaltan =
    participacionCarrera && !participacionCarrera.motivo && !carreraConseguida && !carreraYa12h &&
    !participacionCarrera.limite_dia_alcanzado && carreraMinimo > carreraVariedad
      ? carreraMinimo - carreraVariedad
      : 0;
  const carreraLimiteDia = !carreraConseguida && !carreraYa12h && Boolean(participacionCarrera?.limite_dia_alcanzado);

  // Grand National (hipódromo): resultado de registrar_pedido_hipodromo, con
  // las mismas reglas y avisos que La Loca Carrera.
  const tiradasHipodromo = Math.max(0, Number(participacionHipodromo?.tiradas ?? 0));
  const hipodromoConseguido = Boolean(participacionHipodromo?.eligible) && tiradasHipodromo > 0;
  const hipodromoYa12h = !hipodromoConseguido && Boolean(participacionHipodromo?.bloqueado_12h);
  const hipodromoLimiteDia = !hipodromoConseguido && !hipodromoYa12h && Boolean(participacionHipodromo?.limite_dia_alcanzado);
  const hipodromoFaltan =
    participacionHipodromo && !participacionHipodromo.motivo && !hipodromoConseguido && !hipodromoYa12h && !hipodromoLimiteDia
      ? Math.max(0, Number(participacionHipodromo.variedad_minima ?? 0) - Number(participacionHipodromo.articulos_distintos ?? 0))
      : 0;

  const participacionJuegosNormalizada = normalizarRespuestaJuego(participacionJuegos);
  const participacionBingoNormalizada = normalizarRespuestaJuego(participacionBingo);

  const codigoJuegos =
    participacionJuegosNormalizada?.code ||
    participacionJuegosNormalizada?.codigo ||
    codigoParticipacion ||
    participacionRuleta?.code ||
    participacionRuleta?.codigo ||
    null;

  const cumpleVariedadBingo = Boolean(
    participacionBingoNormalizada?.qualified ??
      participacionBingoNormalizada?.clasificado ??
      participacionBingoNormalizada?.eligible ??
      participacionBingoNormalizada?.cumple ??
      participacionBingoNormalizada?.bingo_eligible
  );

  // El pedido puede cumplir la variedad mínima y aun así no recibir Bingo
  // de verdad, si el cliente ya lo consiguió hoy con otro pedido (regla de
  // "1 pedido de Bingo al día"). bingo_eligible es el estado que de verdad
  // quedó guardado tras esa comprobación; sin él, el mensaje podía decir
  // "tienes bolas" aunque ese pedido en concreto no tuviera ninguna.
  const bingoConcedido = Boolean(participacionJuegosNormalizada?.bingo_eligible);
  const bingoConseguido = cumpleVariedadBingo && bingoConcedido;
  const bingoBloqueadoPorLimiteDiario = cumpleVariedadBingo && !bingoConcedido;

  const numeroTiradas = participacionRuleta
    ? Math.max(
        1,
        Number(
          tiradasRuleta ||
            participacionRuleta?.tiradas_ruleta ||
            participacionRuleta?.tiradas_totales ||
            participacionRuleta?.spins_total ||
            1
        )
      )
    : Math.max(0, Number(tiradasRuleta || 0));

  // Sorteo: participacionSorteo es el resultado de registrar_pedido_sorteo
  // (matched/required). El número EN SÍ no se sortea hasta que se pasa el
  // QR en caja (revelar_numeros_sorteo) — igual que la Ruleta/Bingo no
  // "gastan" nada hasta el QR — así que aquí solo se sabe CUÁNTOS números
  // le corresponden (sorteo_plays_total), nunca cuáles.
  const sorteoPlaysTotal = Math.max(0, Number(participacionJuegosNormalizada?.sorteo_plays_total ?? 0));
  const sorteoConseguido = Boolean(participacionJuegosNormalizada?.sorteo_eligible) && sorteoPlaysTotal > 0;

  // El QR se crea siempre que el pedido consiga Ruleta, Bingo o Sorteo (para
  // que el lector de caja funcione), pero "conseguir Bingo" a nivel de
  // FRONTEND solo mira la variedad de artículos, sin saber todavía si el
  // servidor lo va a bloquear por la regla de "1 pedido de Bingo al día". Si
  // ese bloqueo ocurre y el pedido tampoco tiene Ruleta ni Sorteo, el código
  // queda sin nada jugable: mostrar igualmente el bloque "Muestra este QR en
  // caja" es lo que llevaba a escanear por error un QR sin nada disponible y
  // ver "ya lo ha jugado". Por eso el bloque con QR solo se pinta si de
  // verdad hay algo que jugar/revelar.
  const clienteMesSuma = Boolean(clienteMesActivo) || Number(clienteMesPuntos) > 0;
  const hayAlgoJugable =
    numeroTiradas > 0 || bingoConseguido || sorteoConseguido || lojopolyConseguido || carreraConseguida || hipodromoConseguido || clienteMesSuma;

  if (codigoJuegos && hayAlgoJugable) {
    const urlQr = construirUrlQr(codigoJuegos);

    const numeroBolasBingo = Math.max(
      1,
      Number(
        participacionJuegosNormalizada?.bingo_plays_total ??
          participacionJuegosNormalizada?.bingoPlaysTotal ??
          1
      )
    );

    const bannerLineas = [];
    // El título nombra solo los juegos que ha conseguido ESTE pedido.
    const juegosConseguidos = [
      numeroTiradas > 0 && "RULETA",
      bingoConseguido && "BINGO",
      sorteoConseguido && "SORTEO",
      lojopolyConseguido && "LOJOPOLY",
      carreraConseguida && "LA LOCA CARRERA DE LOJO",
      hipodromoConseguido && "EL GRAND NATIONAL DE LOJO",
    ].filter(Boolean);
    const listaJuegos =
      juegosConseguidos.length > 1
        ? `${juegosConseguidos.slice(0, -1).join(", ")} Y ${juegosConseguidos[juegosConseguidos.length - 1]}`
        : juegosConseguidos[0];
    bannerLineas.push(
      juegosConseguidos.length
        ? `🎉 *¡TIENES PARTICIPACIÓN EN ${listaJuegos}!* 🎉`
        : "🏆 *¡ESTE PEDIDO SUMA EN CLIENTE DEL MES!* 🏆"
    );
    if (numeroTiradas > 0) bannerLineas.push(`🎡 Ruleta: *${numeroTiradas} tirada${numeroTiradas === 1 ? "" : "s"}*`);
    if (bingoConseguido) {
      bannerLineas.push(
        `🟠 Bingo: *${numeroBolasBingo} ${numeroBolasBingo === 1 ? "bola disponible" : "bolas disponibles"}*`
      );
    } else if (bingoBloqueadoPorLimiteDiario) {
      bannerLineas.push("🟠 Bingo ya conseguido hoy con otro pedido.");
    }
    if (sorteoConseguido) {
      bannerLineas.push(
        `🎟️ Al pasar el QR te asignaremos *${sorteoPlaysTotal} ${sorteoPlaysTotal === 1 ? "número" : "números"}* para que participes en el Sorteo`
      );
    }

    if (lojopolyConseguido) {
      bannerLineas.push(
        `🎲 LojoPoly: al pasar el QR tirarás el dado *${tiradasLojopoly} ${tiradasLojopoly === 1 ? "vez" : "veces"}*`
      );
    }

    if (carreraConseguida) {
      bannerLineas.push(
        `🏁 La Loca Carrera de Lojo: al pasar el QR tirarás el dado *${tiradasCarrera} ${tiradasCarrera === 1 ? "vez" : "veces"}*`
      );
      if (Number(participacionCarrera?.comodin_tiradas) > 0) {
        bannerLineas.push("🃏 ¡Incluye 1 tirada extra de comodín por los artículos que has comprado!");
      }
    }

    if (hipodromoConseguido) {
      bannerLineas.push(
        `🏇 Grand National: al pasar el QR tienes *${tiradasHipodromo} ${tiradasHipodromo === 1 ? "tirada" : "tiradas"}* para tu caballo`
      );
      const mensajeHipodromo = String(participacionHipodromo?.mensaje || "").trim();
      if (mensajeHipodromo) bannerLineas.push(mensajeHipodromo);
      if (Number(participacionHipodromo?.comodin_tiradas) > 0) {
        bannerLineas.push("🃏 ¡Incluye 1 tirada extra de comodín por los artículos que has comprado!");
      }
    }

    if (clienteMesSuma) {
      // Sin decir cuántos: los puntos se descubren al jugar en la TV grande.
      bannerLineas.push("🏆 Cliente del mes: al pasar el QR sumarás puntos. ¡Descubre cuántos en la TV de Cash Lojo!");
    } else if (clienteMesYaHoy) {
      bannerLineas.push("🏆 Cliente del mes ya conseguido con otro pedido para el mismo día.");
    }

    if (carreraYa12h) {
      bannerLineas.push("🏁 La Loca Carrera: tiradas ya conseguidas con otro pedido hace menos de 12 horas.");
    } else if (carreraLimiteDia) {
      bannerLineas.push("🏁 La Loca Carrera: hoy ya has conseguido el máximo de tiradas.");
    } else if (carreraFaltan > 0) {
      bannerLineas.push(
        `🏁 La Loca Carrera: con *${carreraFaltan} ${carreraFaltan === 1 ? "artículo distinto" : "artículos distintos"} más* (en cajas) habrías conseguido 1 tirada.`
      );
    }

    if (hipodromoYa12h) {
      bannerLineas.push("🏇 Grand National: tiradas ya conseguidas con otro pedido hace menos de 12 horas.");
    } else if (hipodromoLimiteDia) {
      bannerLineas.push("🏇 Grand National: hoy ya has conseguido el máximo de tiradas.");
    } else if (hipodromoFaltan > 0) {
      bannerLineas.push(
        `🏇 Grand National: con *${hipodromoFaltan} ${hipodromoFaltan === 1 ? "artículo distinto" : "artículos distintos"} más* (en cajas) habrías conseguido 1 tirada.`
      );
    }

    lines.push(...bannerLineas);
    lines.push("");
    lines.push("📷 *Muestra este QR en caja:*");
    lines.push(urlQr);
    lines.push(`Código manual (si falla el escáner): *${codigoJuegos}*`);
    lines.push("");
    return lines;
  }

  if (bingoConseguido) {
    lines.push("🟠 *PARTICIPACIÓN DE BINGO CONSEGUIDA*");
    lines.push("No se pudo generar el código. Contacta con Cash Lojo antes de presentar el pedido en caja.");
    lines.push("");
    return lines;
  }

  if (clienteMesYaHoy) {
    lines.push("🏆 Cliente del mes ya conseguido con otro pedido para el mismo día: este pedido no suma puntos.");
    lines.push("");
  }

  if (carreraYa12h) {
    lines.push("🏁 La Loca Carrera: tiradas ya conseguidas con otro pedido hace menos de 12 horas: este pedido no da tiradas.");
    lines.push("");
  }

  // Bingo bloqueado por el límite de "1 pedido al día" y sin Ruleta ni
  // Sorteo: no hay nada jugable en este pedido, así que solo se informa por
  // texto, sin QR (aunque exista un código creado en el servidor, no se
  // enseña para que no se confunda con el QR del otro pedido que sí tiene
  // bolas).
  if (bingoBloqueadoPorLimiteDiario) {
    lines.push("🟠 Bingo ya conseguido hoy con otro pedido: este pedido no suma bolas nuevas.");
    lines.push("");
    return lines;
  }

  if (premio) {
    lines.push("🎁 *PREMIO RULETA:*");
    lines.push(`*${premio.nombre}*`);
    if (premio.codigo) {
      lines.push(`Código: ${premio.codigo}`);
    }
    lines.push("");
    return lines;
  }

  return lines;
}

export function construirTextoPedidoWhatsApp({
  t,
  itemsPedido,
  customerNamePedido,
  notesPedido,
  premio = null,
  participacionRuleta = null,
  codigoParticipacion = null,
  tiradasRuleta = 0,
  participacionBingo = null,
  participacionJuegos = null,
  participacionSorteo = null,
  participacionLojopoly = null,
  participacionCarrera = null,
  participacionHipodromo = null,
  clienteMesPuntos = 0,
  clienteMesActivo = false,
  clienteMesYaHoy = false,
  avisoCaducidadBingo = "",
}) {
  const lines = [];

  // El bloque de participación (QR/Bingo/Ruleta/Sorteo) va primero y bien
  // destacado, para que no pase desapercibido entre el resto del texto.
  // Debajo va el pedido, igual que hasta ahora.
  lines.push(
    ...construirBloqueParticipacion({
      participacionRuleta,
      codigoParticipacion,
      tiradasRuleta,
      participacionJuegos,
      participacionBingo,
      participacionSorteo,
      participacionLojopoly,
      participacionCarrera,
      participacionHipodromo,
      premio,
      clienteMesPuntos,
      clienteMesActivo,
      clienteMesYaHoy,
    })
  );

  // Aviso de que a su Bingo le quedan menos de 15 días.
  if (avisoCaducidadBingo) {
    lines.push(avisoCaducidadBingo);
    lines.push("");
  }

  lines.push(`*${t.orderSummary}*`);
  lines.push("");

  if (customerNamePedido) {
    lines.push(`*${t.customer}:* ${customerNamePedido}`);
    lines.push("");
  }

  // Mismo orden que la preparación en almacén: por código de ubicación y,
  // al final, los artículos sin ubicación por orden alfabético.
  const itemsOrdenados = [...itemsPedido].sort((a, b) =>
    compararPorUbicacion(
      a.ubicacion?.codigo,
      a.product?.name,
      b.ubicacion?.codigo,
      b.product?.name,
      a.product?.department || a.product?.departamento,
      b.product?.department || b.product?.departamento
    )
  );

  itemsOrdenados.forEach((item) => {
    const product = item.product;

    lines.push(String(product.name || "").trim());

    if (item.boxes) {
      lines.push(`*${item.boxes} ${t.boxesLower}*`);
    }

    if (item.units) {
      lines.push(`*${item.units} ${t.unitsLower}*`);
    }

    if (item.notes.trim()) {
      lines.push(`${t.notes}: ${item.notes.trim()}`);
    }

    lines.push("");
  });

  if (notesPedido) {
    lines.push(`*${t.notes}:* ${notesPedido}`);
    lines.push("");
  }

  lines.push(t.sentFrom);

  return lines.join("\n");
}

export function construirUrlWhatsapp({ whatsappNumber, texto }) {
  const message = encodeURIComponent(texto);
  return `https://wa.me/${whatsappNumber}?text=${message}`;
}

// Abre una URL de wa.me ya construida. Separado de abrirPedidoEnWhatsApp
// para poder reutilizarlo también desde el botón "Aceptar" del aviso "No
// olvides pulsar Enviar en tu WhatsApp", que se dispara mucho después de
// construir el texto pero es, en sí mismo, un toque directo y nuevo del
// cliente.
export function abrirUrlWhatsapp(whatsappUrl) {
  try {
    const enlace = document.createElement("a");
    enlace.href = whatsappUrl;
    enlace.target = "_blank";
    enlace.rel = "noopener";
    document.body.appendChild(enlace);
    enlace.click();
    document.body.removeChild(enlace);
  } catch (error) {
    console.error("No se pudo abrir WhatsApp con el enlace, probando alternativa:", error);
    window.location.assign(whatsappUrl);
  }

  return whatsappUrl;
}

export function abrirPedidoEnWhatsApp({ whatsappNumber, texto }) {
  const whatsappUrl = construirUrlWhatsapp({ whatsappNumber, texto });

  // Un enlace real (<a>) "clicado" es, de largo, la forma más compatible
  // de abrir una URL externa en un toque de usuario en móviles y apps
  // instaladas en pantalla de inicio -mucho más que cambiar la URL de la
  // página (window.location) directamente, que en algunos navegadores
  // instalados como app no se comporta igual que un toque real-.
  //
  // Quien llama a esta función debe hacerlo dentro de un manejador de
  // evento disparado directamente por un toque del cliente (por ejemplo,
  // el botón "Aceptar" del aviso "No olvides pulsar Enviar en tu
  // WhatsApp"), sin ningún await de por medio: cuantas más esperas haya
  // entre el toque real y esta llamada, más fácil es que el navegador deje
  // de reconocerlo como una apertura pedida por el cliente y la bloquee en
  // silencio.
  return abrirUrlWhatsapp(whatsappUrl);
}
