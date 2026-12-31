// Cobranças: "Precisa de você", saída sem explicação e boletos pagos.

// --- Saída do Asaas sem explicação (29/11/2026, pedido do dono) ---
// Toda saída do Asaas que não foi informada (nem é taxa do próprio Asaas) aparece no "Precisa de você" perguntando do
// que se trata. A resposta vira a observação daquela linha no extrato; foto (galeria ou câmera) e PDF vão junto e
// aparecem na linha do extrato. O que já foi escrito ou anexado fica guardado aqui enquanto a tela recarrega.
const SAIDA_MAX_ANEXOS = 5, SAIDA_MAX_ARQUIVO = 5 * 1024 * 1024, SAIDA_MAX_TOTAL = 9 * 1024 * 1024;
const saidaRascunhos = new Map(); // id da saída -> { texto, anexos: [{ filename, contentType, base64, url, tamanho }] }
function saidaRascunho(id) {
  if (!saidaRascunhos.has(id)) saidaRascunhos.set(id, { texto: "", anexos: [] });
  return saidaRascunhos.get(id);
}
function saidaTamanho(bytes) {
  return bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB";
}
// Foto grande da câmera (3 a 8 MB) fica com no máximo 1600 px e em JPEG antes de subir: chega rápido pelo celular e
// continua legível. Se o aparelho não conseguir (formato que o navegador não abre), vai o arquivo original.
// Fotos que o servidor aceita (o mesmo filtro do fluxo "App - Cobrancas"). 30/11/2026: outro formato (GIF, BMP, AVIF...)
// vira JPEG aqui; se não der para converter, devolve null e a foto fica de fora antes de enviar.
const SAIDA_FOTO_OK = /^image\/(jpeg|png|webp|heic|heif)$/;
async function saidaComprimirFoto(original) {
  let tipo = (original.type || "").toLowerCase();
  if (tipo === "image/jpg" || (!tipo && /\.jpe?g$/i.test(original.name || ""))) tipo = "image/jpeg";
  const aceito = SAIDA_FOTO_OK.test(tipo);
  const arquivo = aceito && tipo !== original.type ? new File([original], original.name || "foto.jpg", { type: tipo }) : original;
  const grande = /^image\/(jpeg|png|webp)$/.test(tipo) && arquivo.size > 1.5 * 1024 * 1024;
  if (aceito && !grande) return arquivo;
  if (typeof createImageBitmap !== "function") return aceito ? arquivo : null;
  try {
    const img = await createImageBitmap(arquivo, { imageOrientation: "from-image" });
    const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
    const tela = document.createElement("canvas");
    tela.width = Math.round(img.width * escala);
    tela.height = Math.round(img.height * escala);
    tela.getContext("2d").drawImage(img, 0, 0, tela.width, tela.height);
    if (img.close) img.close();
    const blob = await new Promise((ok) => tela.toBlob(ok, "image/jpeg", 0.82));
    if (!blob) return aceito ? arquivo : null;
    if (aceito && blob.size >= arquivo.size) return arquivo;
    return new File([blob], (arquivo.name || "foto").replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch (err) {
    return aceito ? arquivo : null;
  }
}
async function saidaAdicionarArquivos(s, input, avisar) {
  const r = saidaRascunho(s.id);
  for (const original of Array.from(input.files || [])) {
    if (r.anexos.length >= SAIDA_MAX_ANEXOS) { avisar(`No máximo ${SAIDA_MAX_ANEXOS} anexos por saída.`); break; }
    const ehPdf = original.type === "application/pdf" || /\.pdf$/i.test(original.name);
    const ehFoto = /^image\//i.test(original.type) || (!original.type && /\.(jpe?g|png|webp|heic|heif)$/i.test(original.name || ""));
    if (!ehPdf && !ehFoto) { avisar(`"${original.name}" não é foto nem PDF.`); continue; }
    const arquivo = ehPdf ? original : await saidaComprimirFoto(original);
    if (!arquivo) { avisar(`"${original.name}": formato de foto não aceito. Use JPG, PNG, WEBP ou HEIC.`); continue; }
    if (arquivo.size > SAIDA_MAX_ARQUIVO) { avisar(`"${original.name}" passa de 5 MB e não foi adicionado.`); continue; }
    if (r.anexos.reduce((t, a) => t + a.tamanho, 0) + arquivo.size > SAIDA_MAX_TOTAL) { avisar("Os anexos juntos passariam de 9 MB: este ficou de fora."); continue; }
    try {
      r.anexos.push({ filename: arquivo.name || (ehPdf ? "documento.pdf" : "foto.jpg"), contentType: ehPdf ? "application/pdf" : (arquivo.type || "image/jpeg").toLowerCase(),
        base64: await arquivoParaBase64(arquivo), url: URL.createObjectURL(arquivo), tamanho: arquivo.size });
    } catch (err) {
      avisar(`Não consegui ler "${original.name}".`);
    }
  }
  input.value = "";
}
function saidaEsquecer(id) {
  const r = saidaRascunhos.get(id);
  if (r) soltarAnexos(r.anexos);
  saidaRascunhos.delete(id);
}
function cobSaidaItem(s) {
  const r = saidaRascunho(s.id);
  const item = cobEl("div", "cob-fila-item cob-saida");
  // Topo: "Saiu", valor com "−", de qual CNPJ e o dia.
  const topo = cobEl("div", "cob-saida-topo");
  topo.append(cobEl("span", "cob-saida-selo", "↑ Saiu"), cobEl("strong", "cob-saida-valor", "− " + dinheiro(Math.abs(Number(s.valor) || 0))), cobEl("span", "cob-tag", s.conta));
  if (s.data) topo.append(cobEl("span", "cob-saida-dia", `${dataBonita(s.data).slice(0, 5)} · ${COB_SEMANA[cobData(s.data).getDay()]}`));
  item.append(topo);
  if (s.descricao) item.append(cobEl("p", "cob-saida-desc", s.descricao));
  // Pergunta com o nome colado no campo.
  const idCampo = "saida-texto-" + s.id;
  const rotulo = cobEl("label", "cob-saida-pergunta", "Do que se trata esta saída?");
  rotulo.htmlFor = idCampo;
  const campo = cobEl("textarea", "auto-altura cob-saida-campo");
  campo.id = idCampo;
  campo.rows = 2;
  campo.maxLength = 300;
  campo.placeholder = "Ex.: pagamento do ajudante da obra do Ed. Aurora";
  campo.value = r.texto;
  campo.dataset.saida = s.id;
  campo.addEventListener("input", () => { r.texto = campo.value; ajustarAlturaAuto(campo); });
  requestAnimationFrame(() => ajustarAlturaAuto(campo));
  const status = cobEl("small", "cob-saida-status");
  const avisar = (texto, tipo = "erro") => { status.textContent = texto; status.className = "cob-saida-status" + (tipo ? " " + tipo : ""); };
  // Anexos: galeria, câmera e PDF (inputs separados: no celular o "accept" de imagem abre a galeria direto e o
  // "capture" abre a câmera traseira).
  const lista = cobEl("div", "cob-saida-anexos");
  const desenharAnexos = () => {
    lista.innerHTML = "";
    r.anexos.forEach((a, i) => {
      const linha = cobEl("div", "chamado-anexo-item");
      if (a.contentType.startsWith("image/")) { const img = cobEl("img"); img.src = a.url; img.alt = ""; linha.append(img); }
      else linha.append(cobEl("span", "chamado-anexo-icone", "📄"));
      linha.append(cobEl("span", "chamado-anexo-nome", a.filename), cobEl("small", "cob-saida-tam", saidaTamanho(a.tamanho)));
      const tirar = cobBotao("×", () => { soltarAnexo(r.anexos[i]); r.anexos.splice(i, 1); desenharAnexos(); }, "chamado-anexo-remover");
      tirar.title = `Remover ${a.filename}`;
      tirar.setAttribute("aria-label", `Remover ${a.filename}`);
      linha.append(tirar);
      lista.append(linha);
    });
    lista.classList.toggle("hidden", !r.anexos.length);
  };
  const botoes = cobEl("div", "chamado-anexos-botoes cob-saida-botoes");
  const botaoArquivo = (rotulo, accept, captura, multiplo) => {
    const input = cobEl("input");
    input.type = "file";
    input.accept = accept;
    if (captura) input.setAttribute("capture", "environment");
    input.multiple = multiplo;
    input.className = "hidden";
    input.id = `saida-${captura ? "camera" : accept === "application/pdf" ? "pdf" : "galeria"}-${s.id}`;
    const lab = cobEl("label", "botao-secundario chamado-anexo-botao", rotulo);
    lab.htmlFor = input.id;
    lab.tabIndex = 0;
    ligarBotaoAnexoTeclado(lab);
    input.addEventListener("change", async () => {
      avisar("Preparando o anexo...", "");
      await saidaAdicionarArquivos(s, input, avisar);
      if (status.textContent === "Preparando o anexo...") avisar("", "");
      // A tela recarregou enquanto a foto era preparada: desenha de novo (o anexo está no rascunho).
      if (!item.isConnected && cobDados) cobDesenharFila(cobDados); else desenharAnexos();
    });
    botoes.append(input, lab);
  };
  botaoArquivo("🖼️ Galeria", "image/*", false, true);
  botaoArquivo("📷 Câmera", "image/*", true, false);
  botaoArquivo("📄 PDF", "application/pdf", false, true);
  desenharAnexos();
  const acoes = cobEl("div", "cob-fila-acoes cob-saida-acoes");
  const salvar = cobBotao("Salvar", async (b) => {
    const texto = campo.value.trim();
    if (!texto) { avisar("Escreva do que se trata esta saída."); campo.focus(); return; }
    b.disabled = true;
    avisar(r.anexos.length ? `Salvando com ${cobPlural(r.anexos.length, "anexo", "anexos")}...` : "Salvando...", "");
    let resp;
    try {
      resp = await pedirAoN8n("cobrancas", { acao: "responder-saida", saidaId: s.id, texto,
        anexos: JSON.stringify(r.anexos.map((a) => ({ filename: a.filename, contentType: a.contentType, base64: a.base64 }))) });
    } catch (err) {
      resp = { ok: false, mensagem: "Não consegui falar com o servidor. Nada foi perdido: toque em Salvar de novo." };
    }
    b.disabled = false;
    if (!resp || !resp.ok) { avisar((resp && resp.mensagem) || "Não consegui salvar agora. Tente de novo."); return; }
    saidaEsquecer(s.id);
    if (cobDados && Array.isArray(cobDados.saidas)) cobDados.saidas = cobDados.saidas.filter((x) => x.id !== s.id);
    mostrarToast(resp.mensagem || "Pronto: anotado no extrato.");
    if (cobDados) cobDesenharFila(cobDados);
    cobCarregar({ sincronizar: false }).catch(() => {});
  }, "");
  acoes.append(salvar);
  item.append(rotulo, campo, botoes, lista, acoes, status);
  return item;
}

// --- 2. Precisa de você ---
function cobFilaItens(d) {
  const itens = d.recebimentos || [];
  const porId = Object.fromEntries(itens.map((x) => [x.id, x]));
  const hoje = hojeISO();
  const fila = [];
  const add = (nivel, texto, botoes, ordem) => fila.push({ nivel, texto, botoes, ordem });
  for (const x of itens) {
    if (!cobAberta(x)) continue;
    const quem = x.cliente || "Cliente";
    if (x.asaasStatus === "ERRO") {
      add("erro", `${quem}: o boleto de ${dinheiro(x.valor)} não foi criado no Asaas${x.aviso ? ` (${x.aviso})` : ""}.`,
        [["Tentar de novo", (b) => cobTentarDeNovo(x, b)], ["Cancelar", (b) => cobCancelar(x, b)]], 0);
      continue;
    }
    if (x.aviso) {
      const botoes = [];
      if (/nota deste boleto foi cancelada/i.test(x.aviso) && x.asaasId) botoes.push(["Cancelar o boleto", (b) => cobCancelar(x, b)]);
      if (/por fora/i.test(x.aviso)) botoes.push(["Dar baixa", () => cobAbrirBaixa(x)]);
      botoes.push(["Ver", () => cobAbrir(x)]);
      add("aviso", `${quem}: ${x.aviso}`, botoes, 1);
    }
    // Expirado (mais de 30 dias): o aviso do servidor "Venceu há mais de 30 dias..." já cobre.
    if (cobVencida(x) && !cobExpirado(x)) {
      const dias = cobDias(x.vencimento, hoje);
      add("erro", `${quem}: boleto de ${dinheiro(x.valor)} venceu há ${cobPlural(dias, "dia", "dias")}. Hoje sai por ${dinheiro(cobValorHoje(x))}, com multa e juros.`,
        [["Recebi por fora", () => cobAbrirBaixa(x)]], 2);
      // Em vez da frase, uma tabelinha com o mínimo de palavras (31/12/2026, dono).
      fila[fila.length - 1].tabela = [["Cliente", quem], ["Valor", dinheiro(x.valor)], ["Venceu", dataBonita(x.vencimento)],
        ["Atraso", cobPlural(dias, "dia", "dias")], ["Hoje", dinheiro(cobValorHoje(x))]];
    } else if (x.asaasId && !cobExpirado(x) && !x.vistoEm && x.vencimento && cobDias(hoje, x.vencimento) <= 2) {
      const quando = x.vencimento === hoje ? "vence hoje" : x.vencimento === cobSomaDias(hoje, 1) ? "vence amanhã" : `vence ${cobDiaCurto(x.vencimento)}`;
      add("aviso", `${quem}: ${quando} e ninguém abriu o boleto ainda.`, [["Mandar no WhatsApp", () => cobWhatsapp(x)]], 3);
    }
    if (x.asaasId && x.origem === "nota" && !x.notaId && !x.arquivoId && Date.now() - new Date(x.criadoEm).getTime() > 10 * 60000) {
      add("aviso", `${quem}: boleto de ${dinheiro(x.valor)} criado, mas a nota fiscal não saiu.`,
        [["Emitir a nota", () => cobEmitirNotaDoBoleto(x)], ["Cancelar o boleto", (b) => cobCancelar(x, b)]], 1);
    }
  }
  for (const c of d.conciliacao || []) {
    const de = `${dinheiro(c.valor)} no Asaas do ${c.conta}${c.pagador ? ` (${c.pagador})` : ""} em ${dataBonita(c.data).slice(0, 5)}`;
    const s = c.sugestao && porId[c.sugestao];
    if (c.status === "pendente" && s) {
      add("info", `Entrou ${de}. É de ${s.cliente || "?"} · ${cobOrigemTexto(s)}?`,
        [["Sim, dar baixa", (b) => cobConciliar(c, s, b)], ["É de outra", () => cobEscolherPar(c)], ["Não é de nenhuma", () => cobClassificar(c, "avulso")]], 4);
    } else {
      // PIX sem cobrança (28/11/2026): quem diz o que é o dinheiro é sempre o dono. Da 2ª vez do mesmo pagador, sugere igual.
      const ant = c.anterior;
      const bate = (c.chamados || []).find((h) => h.bate);
      const dica = ant ? ` Da última vez: ${COB_TIPO_PIX[ant.tipo] || ant.tipo}${ant.tipo === "transferencia" ? (ant.contar ? " (contou)" : " (não contou)") : ""}${ant.texto ? ` · ${ant.texto}` : ""}.`
        : bate ? ` Parece o chamado nº ${bate.numero}${bate.cliente ? ` (${bate.cliente})` : ""}.` : "";
      const botoes = [];
      if (ant) botoes.push(["Igual da última vez", (b) => cobIgualAnterior(c, b)]);
      botoes.push(["Serviço avulso", () => cobClassificar(c, "avulso")], ["Transferência / anotar", () => cobAnotarOuTransferir(c)],
        ["Ligar a uma cobrança", () => cobEscolherPar(c)]);
      add("info", `Entrou ${de} sem cobrança no sistema.${dica}`, botoes, 5);
    }
  }
  // Saídas do Asaas sem explicação (29/11/2026): cartão próprio, com a pergunta, o campo e os anexos.
  for (const s of d.saidas || []) fila.push({ nivel: "saida", texto: "", botoes: [], ordem: 3.5, montar: () => cobSaidaItem(s) });
  if ((d.notasSemConta || []).length) {
    // Também as NFS-e trazidas de fora (PDF adicionado na pasta do cliente, 22/11/2026).
    const n = d.notasSemConta.length;
    const fora = d.notasSemConta.filter((x) => x.importada).length;
    const quais = fora === n ? cobPlural(n, "nota adicionada de fora", "notas adicionadas de fora")
      : fora ? `${cobPlural(n, "nota", "notas")} (${fora} adicionada${fora === 1 ? "" : "s"} de fora)` : cobPlural(n, "nota emitida antes das cobranças", "notas emitidas antes das cobranças");
    add("info", `${quais} ${n === 1 ? "ainda não está" : "ainda não estão"} no A receber. Diga o que já recebeu.`,
      [["Organizar", () => cobOrganizarAntigas()]], 6);
  }
  return fila.sort((a, b) => a.ordem - b.ordem);
}

// Sininho do menu Financeiro (dono, 24/11/2026): aparece quando o "Precisa de você" tem algo e some quando zera.
// Desde 29/11/2026 conta também os boletos pagos que o dono ainda não marcou como vistos.
function cobSinoDoMenu(n, pagos = 0) {
  const total = n + pagos;
  const partes = [];
  if (n) partes.push(`${n === 1 ? "1 coisa precisa" : n + " coisas precisam"} de você`);
  if (pagos) partes.push(pagos === 1 ? "1 boleto pago para ver" : `${pagos} boletos pagos para ver`);
  document.querySelectorAll("[data-sino-financeiro]").forEach((el) => {
    el.classList.toggle("hidden", !total);
    el.title = total ? `${partes.join(" e ")} no Financeiro` : "";
  });
}
// O dono vê o sininho sem abrir o Financeiro: lê as cobranças ao entrar e de 5 em 5 minutos (só a leitura do banco;
// a conferência com o Asaas continua a de sempre).
let cobSinoTimer = null;
function cobSinoVigiar(dono) {
  clearInterval(cobSinoTimer);
  cobSinoTimer = null;
  if (!dono) { cobSinoDoMenu(0); return; }
  cobCarregar({ sincronizar: false }).catch(() => {});
  cobSinoTimer = setInterval(() => { if (!document.hidden) cobCarregar({ sincronizar: false }).catch(() => {}); }, 5 * 60000);
}

let cobFilaAberta = false; // "Precisa de você" começa fechada toda vez (29/11/2026, dono); não lembra entre visitas
try { localStorage.removeItem("cob_fila_aberta"); } catch (e) {}
function cobDesenharFila(d) {
  const destino = cobEls.fila;
  destino.onclick = null;
  // Escrevendo a resposta de uma saída quando a tela recarrega sozinha: o texto está no rascunho; o cursor volta ao campo.
  const ativo = document.activeElement;
  const voltarPara = ativo && destino.contains(ativo) && ativo.dataset && ativo.dataset.saida ? { id: ativo.id, ini: ativo.selectionStart, fim: ativo.selectionEnd } : null;
  destino.innerHTML = "";
  const fila = cobFilaItens(d);
  // Saída que já sumiu da fila (respondida em outro aparelho ou direto no extrato): o rascunho dela sai também.
  for (const id of [...saidaRascunhos.keys()]) if (!(d.saidas || []).some((s) => s.id === id)) saidaEsquecer(id);
  cobSinoDoMenu(fila.length, (d.pagosNaoVistos || []).length);
  destino.classList.toggle("hidden", !fila.length);
  if (!fila.length) return;
  destino.className = "painel-cartao cob-fila";
  // Tocar no título abre e fecha a lista (28/11/2026, pedido do dono). Lembra a escolha neste aparelho.
  const lado = cobEl("span", "cob-fila-lado");
  const seta = cobEl("span", "cob-fila-seta" + (cobFilaAberta ? " aberta" : ""));
  seta.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  // O número faz parte da frase, sempre antes dela (20/12/2026, dono), igual ao "3 boletos expirados".
  lado.append(seta);
  cobCab(destino, `${fila.length} ${fila.length === 1 ? "precisa" : "precisam"} de você`, "245, 166, 35", COB_IC.sino, lado);
  const cab = destino.lastElementChild;
  cab.classList.add("cob-cab-abre");
  cab.tabIndex = 0;
  cab.setAttribute("role", "button");
  cab.setAttribute("aria-expanded", cobFilaAberta ? "true" : "false");
  cab.title = cobFilaAberta ? "Fechar a lista" : "Abrir a lista";
  const alternar = () => {
    cobFilaAberta = !cobFilaAberta;
    cobDesenharFila(cobDados);
  };
  // Clicar em qualquer lugar do bloco abre e fecha, como no "Lançar conta" (31/12/2026, dono); botões e campos da lista não contam.
  destino.onclick = (ev) => {
    if (ev.target.closest("button, a, input, select, textarea, label")) return;
    // Aberto, só a linha do título fecha (clicar na lista não), como no "Lançar conta".
    if (cobFilaAberta && ev.clientY > cab.getBoundingClientRect().bottom) return;
    alternar();
  };
  cab.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); alternar(); } });
  if (!cobFilaAberta) return;
  const mostrar = cobFilaTudo ? fila : fila.slice(0, 6);
  for (const f of mostrar) {
    if (f.montar) { destino.append(f.montar()); continue; }
    const linha = cobEl("div", `cob-fila-item cob-${f.nivel}`);
    if (f.botoes.some(([r]) => r === "Recebi por fora")) linha.classList.add("cob-acao-topo"); // botão no alto do bloco (31/12/2026, dono)
    if (f.tabela) {
      const dl = cobEl("dl", "cob-fila-texto cob-fila-tabela");
      for (const [rotulo, valor] of f.tabela) dl.append(cobEl("dt", "", rotulo), cobEl("dd", "", valor));
      linha.append(dl);
    } else linha.append(cobEl("p", "cob-fila-texto", f.texto));
    const acoes = cobEl("div", "cob-fila-acoes");
    f.botoes.forEach(([rotulo, fn], i) => acoes.append(cobBotao(rotulo, fn, i === 0 ? "" : "botao-secundario")));
    linha.append(acoes);
    destino.append(linha);
  }
  if (fila.length > 6) destino.append(cobBotao(cobFilaTudo ? "Mostrar menos" : `Mostrar todos (${fila.length})`, () => { cobFilaTudo = !cobFilaTudo; cobDesenharFila(cobDados); }, "cob-link"));
  const campo = voltarPara && document.getElementById(voltarPara.id);
  if (campo) { campo.focus(); try { campo.setSelectionRange(voltarPara.ini, voltarPara.fim); } catch (err) { /* campo sem seleção */ } }
}

// --- Boletos pagos (29/11/2026, pedido do dono) ---
// Bloco verde próprio, logo abaixo dos cartões e separado do "Precisa de você": cada boleto do Asaas que o cliente
// pagou (no boleto ou no PIX do próprio boleto; ou entrada no Asaas ligada a ele), do pagamento mais recente para o
// mais antigo, até o dono tocar "Visto ✓". Baixa feita à mão, PIX avulso e transferência não entram (o banco decide:
// cob_pagos_nao_vistos). Sem nenhum, o bloco some.
const COB_IC_PAGO = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.6 2.6L16 9.6"/></svg>';
function cobPagoPrazo(x) {
  if (x.atrasoDias == null) return null;
  if (!x.atrasoDias) return { texto: "pago no prazo", classe: "ok" };
  return { texto: `pago com ${cobPlural(x.atrasoDias, "dia", "dias")} de atraso`, classe: "atraso" };
}
function cobLinhaPago(x) {
  const linha = cobEl("div", "cob-pago-item");
  linha.tabIndex = 0;
  linha.setAttribute("role", "button");
  linha.title = "Ver os detalhes e o histórico";
  // Data do pagamento, como na página Recebidos.
  const data = cobEl("span", "rec-data cob-pago-data");
  if (x.dataRecebimento) data.append(cobEl("strong", "", dataBonita(x.dataRecebimento).slice(0, 5)), cobEl("small", "", COB_SEMANA[cobData(x.dataRecebimento).getDay()]));
  // Quem pagou e do quê.
  const meio = cobEl("span", "cob-pago-meio");
  const nome = cobEl("span", "rec-cliente-nome");
  nome.append(cobEl("strong", "", x.cliente || "Cliente"));
  if (x.emissor) nome.append(cobEl("span", "cob-tag", x.emissor));
  if (x.parcelas > 1) nome.append(cobEl("span", "cob-pago-parcela", `${x.parcela} de ${x.parcelas}`));
  meio.append(nome);
  const partes = [cobOrigemTexto(x)];
  const servico = cobDescricaoCurta(x);
  if (servico) partes.push(servico);
  meio.append(cobEl("small", "cob-pago-servico", partes.join(" · ")));
  // Vencimento e se foi no prazo (com multa e juros recebidos, quando houver).
  const prazo = cobEl("span", "cob-pago-prazo");
  if (x.vencimento) prazo.append(cobEl("span", "cob-pago-venc", `${x.vencimento < hojeISO() ? "Venceu" : "Vence"} em ${dataBonita(x.vencimento).slice(0, 5)}`));
  const p = cobPagoPrazo(x);
  if (p) prazo.append(cobEl("span", "cob-pago-selo " + p.classe, p.texto));
  if (Number(x.multaJuros) > 0) prazo.append(cobEl("span", "cob-pago-multa", `+ ${dinheiro(x.multaJuros)} de multa e juros`));
  if (prazo.childElementCount) meio.append(prazo);
  // Como pagou e quando a baixa entrou no sistema.
  const como = cobEl("small", "cob-pago-como", recComoPagou(x));
  const marcou = recQuandoMarcou(x);
  if (marcou) como.append(" · " + marcou);
  meio.append(como);
  // Valor pago, o que ficou depois da taxa e o "Visto ✓".
  const lado = cobEl("span", "cob-pago-lado");
  const valor = cobEl("span", "rec-valor cob-pago-valor");
  valor.append(cobEl("strong", "", dinheiro(x.valorPago ?? x.valor)));
  const liq = x.valorLiquido ?? x.valorPago ?? x.valor;
  if (Number(liq) !== Number(x.valorPago ?? x.valor)) valor.append(cobEl("small", "", `ficou ${dinheiro(liq)}`));
  const visto = cobBotao("Visto ✓", (b) => cobMarcarPago({ id: x.id }, b), "cob-pago-visto");
  visto.setAttribute("aria-label", `Marcar como visto o pagamento de ${x.cliente || "cliente"}`);
  lado.append(valor, visto);
  linha.append(data, meio, lado);
  linha.addEventListener("click", () => cobAbrir(x));
  linha.addEventListener("keydown", (ev) => { if (ev.target === linha && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); cobAbrir(x); } });
  return linha;
}
function cobDesenharPagos(d) {
  const destino = cobEls.pagos;
  if (!destino) return;
  destino.innerHTML = "";
  const lista = d.pagosNaoVistos || [];
  destino.className = "painel-cartao cob-pagos" + (lista.length ? "" : " hidden");
  if (!lista.length) return;
  const lado = cobEl("span", "cob-fila-lado");
  lado.append(cobEl("span", "cob-contagem cob-pagos-contagem", String(lista.length)));
  cobCab(destino, "Boletos pagos", "62, 207, 142", COB_IC_PAGO, lado);
  const topo = cobEl("div", "cob-pagos-topo");
  topo.append(cobEl("span", "cob-pagos-total", `${cobPlural(lista.length, "boleto pago", "boletos pagos")} · ${dinheiro(cobSoma(lista, (x) => x.valorPago ?? x.valor))}`));
  // Com um só, o "Visto ✓" da linha já resolve.
  if (lista.length > 1) topo.append(cobBotao("Marcar todos como vistos", (b) => cobMarcarPago({ todos: "sim" }, b), "cob-pagos-todos"));
  destino.append(topo);
  const caixa = cobEl("div", "cob-pagos-lista");
  for (const x of lista) caixa.append(cobLinhaPago(x));
  destino.append(caixa);
}
// Some na hora da tela (e do sininho); se o servidor não aceitar, a lista volta como estava no banco.
async function cobMarcarPago(dados, botao) {
  if (cobDados) {
    cobDados.pagosNaoVistos = dados.todos ? [] : (cobDados.pagosNaoVistos || []).filter((x) => x.id !== dados.id);
    cobDesenharPagos(cobDados);
    cobSinoDoMenu(cobFilaItens(cobDados).length, cobDados.pagosNaoVistos.length);
  }
  const r = await cobPedir({ acao: "marcar-visto-pago", ...dados }, botao, null);
  if (!r) cobCarregar({ sincronizar: false }).catch(() => {});
}

// --- Se foi por e-mail (25/11/2026): o último envio pelo sistema, automático ou manual ---
function cobEmailTexto(x) {
  if (x.status !== "Pendente") return null;
  const e = x.email;
  const dia = e && e.quando ? " " + dataBonita(String(e.quando).slice(0, 10)).slice(0, 5) : "";
  if (!e) return cobTemBoleto(x) || x.origem === "nota" ? { texto: "✉ Não enviado", classe: "" } : null;
  const t = { "email-criado": "Enviado", "lembrete": "Lembrete", "email-atraso": "Atraso", "email-nota": "Nota" }[e.tipo];
  if (t) return { texto: `✉ ${t}${dia}`, classe: "ok" };
  if (e.tipo === "sem-email") return { texto: "✉ Não enviado: sem e-mail", classe: "erro" };
  return { texto: `✉ Falhou${dia} · vai tentar de novo`, classe: "erro" };
}
