// Extrato do Asaas.

// --- Extrato do Asaas (25/11/2026, pedido do dono) ---
// Página aberta pelo cartão "Saldo no Asaas": as movimentações das duas contas (CNPJ 1 e CNPJ 2) numa lista só,
// mais nova primeiro, com o que entrou, o que saiu e o saldo do período. Só leitura: o fluxo "App - Asaas Extrato"
// (webhook asaas-extrato) só consulta o extrato do Asaas e o nome do cliente no banco. Padrão: últimos 30 dias.
const extEls = { pagina: document.getElementById("cob-extrato"), receber: document.getElementById("subfin-receber") };
let extPeriodo = { inicio: "", fim: "" };
let extVez = 0;
function extPadrao() { const hoje = hojeISO(); return { inicio: cobSomaDias(hoje, -29), fim: hoje }; }
// Padrão: só os últimos 30 dias; "Exibir mais" busca os 30 dias de antes e junta embaixo (09/12/2026, dono).
// Com data escolhida no calendário (extCustom), carrega o período escolhido inteiro e não tem "Exibir mais".
let extCustom = false;
let extExtra = [];
let extBusca = ""; // texto da pesquisa do extrato
let extCampoBuscaEl = null;
let extSemMais = ""; // dia a partir do qual não há movimentações mais antigas (acabou o "Exibir mais")
let extCarregandoMais = false;
let extFalhouMais = false; // a busca automática falhou: espera o dono tocar em "Tentar de novo"
// Soma do que se mexeu DEPOIS do fim do período mostrado (só preciso quando o período termina antes de hoje):
// o saldo do fim de cada dia = saldo de agora menos tudo que entrou/saiu nos dias seguintes (09/12/2026, dono).
let extPosterior = 0;
const EXT_MAX_DIAS = 366;
function extFechar() {
  extCustom = false;
  extVez++;
  extEls.receber.classList.remove("vendo-extrato");
  extEls.pagina.classList.add("hidden");
}
async function extAbrir(periodo) {
  recFechar();
  tudoFechar();
  expFechar();
  anotFechar();
  if (periodo) extCustom = true;
  extPeriodo = periodo || (extCustom && extPeriodo.inicio ? extPeriodo : extPadrao());
  extExtra = [];
  extSemMais = "";
  extFalhouMais = false;
  const vez = ++extVez;
  const estavaFechada = extEls.pagina.classList.contains("hidden");
  extEls.receber.classList.add("vendo-extrato");
  extEls.pagina.classList.remove("hidden");
  extDesenhar(null);
  if (estavaFechada) extEls.pagina.scrollIntoView({ block: "start" });
  let r;
  const hoje = hojeISO();
  const depois = extPeriodo.fim < hoje
    ? pedirAoN8n("asaas-extrato", { inicio: cobSomaDias(extPeriodo.fim, 1), fim: hoje }).catch(() => null)
    : Promise.resolve({ ok: true, itens: [] });
  try { r = await pedirAoN8n("asaas-extrato", { inicio: extPeriodo.inicio, fim: extPeriodo.fim }); } catch (err) { r = null; }
  const rDepois = await depois;
  if (vez !== extVez) return;
  extPosterior = rDepois && rDepois.ok ? (rDepois.itens || []).reduce((t, x) => t + Number(x.valor || 0), 0) : null;
  extDesenhar(r || { ok: false, mensagem: "Não consegui buscar o extrato agora. Confira a internet e o servidor do PC e tente de novo." });
}
// Carrega sozinho ao rolar (20/12/2026, dono): perto do fim da lista, busca os 30 dias anteriores sem precisar tocar no botão.
// O botão "Exibir mais" continua lá para quando a lista é curta (não há o que rolar) ou a busca falha.
// Observação sendo escrita ou salvando: a lista espera para se redesenhar (o que não salvou fica em x.obsRascunho).
function extEscrevendo() {
  const a = document.activeElement;
  if (a && a.tagName === "TEXTAREA" && extEls.pagina.contains(a)) return true;
  return [...extEls.pagina.querySelectorAll(".ext-obs")].some((c) => c.extSalvando);
}
let extRolagemAntes = 0;
document.addEventListener("scroll", () => {
  const y = window.scrollY, desceu = y > extRolagemAntes;
  extRolagemAntes = y;
  if (!desceu || extCarregandoMais || extFalhouMais || extEls.pagina.classList.contains("hidden")) return;
  const botao = extEls.pagina.querySelector(".ext-mais");
  if (!botao || !botao.getClientRects().length) return;
  const lista = extEls.pagina.querySelector(".rec-bloco");
  if ((lista || botao).getBoundingClientRect().bottom > window.innerHeight + 300) return;
  if (extEscrevendo() || extEls.pagina.querySelector(".ext-cal:not(.hidden), .cob-ordenar-menu:not([hidden])")) return;
  extMaisAntigos(botao);
}, { passive: true });
async function extMaisAntigos(botao) {
  if (extCarregandoMais) return;
  extCarregandoMais = true;
  extFalhouMais = false;
  botao.disabled = true;
  botao.textContent = "Carregando...";
  const inicio = cobSomaDias(extPeriodo.inicio, -30), fim = cobSomaDias(extPeriodo.inicio, -1);
  const vez = extVez;
  let r;
  try { r = await pedirAoN8n("asaas-extrato", { inicio, fim }); } catch (err) { r = null; }
  if (vez !== extVez) { extCarregandoMais = false; return; }
  if (!r || !r.ok) {
    extCarregandoMais = false;
    extFalhouMais = true;
    botao.disabled = false;
    botao.textContent = "Não consegui carregar. Tentar de novo";
    return;
  }
  let itensNovos = r.itens || [];
  let novoInicio = inicio;
  if (!itensNovos.length) {
    // Janela de 30 dias vazia: olha o resto do ano de uma vez, antes de dizer que acabou.
    const limite = cobSomaDias(hojeISO(), -EXT_MAX_DIAS);
    if (limite < inicio) {
      let r2 = null;
      try { r2 = await pedirAoN8n("asaas-extrato", { inicio: limite, fim: fim }); } catch (err) { r2 = null; }
      if (vez !== extVez) { extCarregandoMais = false; return; }
      if (!r2 || !r2.ok) {
        extCarregandoMais = false;
        extFalhouMais = true;
        botao.disabled = false;
        botao.textContent = "Não consegui carregar. Tentar de novo";
        return;
      }
      itensNovos = r2.itens || [];
      if (itensNovos.length) novoInicio = itensNovos.reduce((m, x) => (x.data < m ? x.data : m), inicio);
    }
  }
  while (vez === extVez && extEscrevendo()) await new Promise((ok) => setTimeout(ok, 400));
  extCarregandoMais = false;
  if (vez !== extVez) return;
  if (!itensNovos.length) {
    extSemMais = extPeriodo.inicio;
  } else {
    extExtra = extExtra.concat(itensNovos);
    extPeriodo = { inicio: novoInicio, fim: extPeriodo.fim };
  }
  // Quem estava pesquisando continua com o cursor no campo.
  const busca = document.activeElement === extCampoBuscaEl ? extCampoBuscaEl : null;
  if (extCampoBuscaEl) extBusca = extCampoBuscaEl.value;
  extDesenhar(extUltimo);
  if (busca) busca.focus({ preventScroll: true });
}
// Observação do dono em cada movimentação (28/11/2026): escreve e ela se salva sozinha ao sair do campo (ou no Enter).
// Fica no banco (Extrato_Observacoes), presa à conta e à transação; apagar o texto apaga a observação.
function extCampoObs(x) {
  const caixa = cobEl("span", "ext-obs");
  // Caixa que cresce com o texto (28/11/2026: no campo de uma linha o texto longo ficava cortado).
  const campo = cobEl("textarea", "auto-altura");
  campo.rows = 1;
  campo.maxLength = 300;
  campo.placeholder = "Observação";
  campo.value = x.obs || "";
  campo.setAttribute("aria-label", "Observação desta movimentação");
  const estado = cobEl("small", "ext-obs-estado");
  let salvo = campo.value.trim();
  // Escrito e não salvo antes de a lista se redesenhar: o texto volta para o campo.
  if (x.obsRascunho !== undefined && x.obsRascunho.trim() !== salvo) {
    campo.value = x.obsRascunho;
    estado.textContent = "não salvou — toque fora de novo";
    estado.className = "ext-obs-estado cob-vermelho";
  }
  const salvar = async () => {
    const texto = campo.value.trim();
    if (texto === salvo) { delete x.obsRascunho; return; }
    caixa.extSalvando = true;
    estado.textContent = "salvando...";
    estado.className = "ext-obs-estado";
    try {
      const r = await pedirAoN8n("cobrancas", { acao: "observacao-extrato", conta: x.conta, transacaoId: x.id, texto });
      if (!r || !r.ok) throw new Error((r && r.mensagem) || "");
      salvo = texto;
      x.obs = texto;
      if ((x.obsRascunho || "").trim() === texto) delete x.obsRascunho;
      estado.textContent = texto ? "salvo ✓" : "apagado";
      estado.className = "ext-obs-estado ext-obs-ok";
      setTimeout(() => { if (/salvo|apagado/.test(estado.textContent)) estado.textContent = ""; }, 2500);
    } catch (err) {
      estado.textContent = "não salvou — toque fora de novo";
      estado.className = "ext-obs-estado cob-vermelho";
    } finally {
      caixa.extSalvando = false;
    }
  };
  campo.addEventListener("blur", salvar);
  campo.addEventListener("input", () => { x.obsRascunho = campo.value; ajustarAlturaAuto(campo); });
  requestAnimationFrame(() => ajustarAlturaAuto(campo));
  campo.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); campo.blur(); } });
  caixa.append(campo, estado);
  // Fotos e PDFs que o dono anexou ao explicar a saída no "Precisa de você" (29/11/2026): tocar abre.
  if ((x.anexos || []).length) {
    const anexos = cobEl("span", "ext-anexos");
    for (const a of x.anexos) {
      const foto = /^image\//.test(a.tipo || "");
      const b = cobBotao("", () => (foto ? window.open(recUrl(a.url), "_blank", "noopener") : abrirPdfEmNovaAba(recUrl(a.url))), "ext-anexo");
      if (foto) { const img = cobEl("img"); img.src = recUrl(a.url); img.alt = ""; img.loading = "lazy"; b.append(img); }
      else b.append(cobEl("span", "ext-anexo-icone", "📄"));
      b.append(cobEl("span", "ext-anexo-nome", a.nome || "anexo"));
      b.title = `Abrir ${a.nome || "anexo"}`;
      anexos.append(b);
    }
    caixa.append(anexos);
  }
  return caixa;
}
// Calendário de período do extrato: o 1º toque marca o início, o 2º o fim e já busca.
function extCalendario() {
  const caixa = cobEl("div", "ext-periodo");
  const botao = cobBotao("", () => (pop.classList.contains("hidden") ? abrir() : fechar()), "ext-periodo-botao");
  botao.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/></svg>';
  botao.append(cobEl("span", "", dataBonita(extPeriodo.inicio)), cobEl("span", "ext-periodo-ate", "até"), cobEl("span", "", dataBonita(extPeriodo.fim)));
  const pop = cobEl("div", "ext-cal hidden");
  caixa.append(botao, pop);
  let mes = "", de = "", ate = "";
  const iso = (ano, m, dia) => `${ano}-${String(m).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
  const mudarMes = (passo) => {
    const [ano, m] = mes.split("-").map(Number);
    const d = new Date(ano, m - 1 + passo, 1);
    mes = iso(d.getFullYear(), d.getMonth() + 1, 1).slice(0, 7);
    desenhar();
  };
  const escolher = (dia) => {
    if (!de || ate) { de = dia; ate = ""; return desenhar(); }
    ate = dia < de ? de : dia;
    de = dia < de ? dia : de;
    fechar();
    extAbrir({ inicio: de, fim: ate });
  };
  function desenhar() {
    pop.innerHTML = "";
    const [ano, m] = mes.split("-").map(Number);
    const hoje = hojeISO();
    const topo = cobEl("div", "ext-cal-topo");
    const antes = cobBotao("", () => mudarMes(-1), "ext-cal-seta");
    antes.innerHTML = REC_SETA("M15 18l-6-6 6-6");
    antes.title = "Mês anterior";
    const depois = cobBotao("", () => mudarMes(1), "ext-cal-seta");
    depois.innerHTML = REC_SETA("M9 18l6-6-6-6");
    depois.title = "Próximo mês";
    depois.disabled = mes >= hoje.slice(0, 7);
    topo.append(antes, cobEl("strong", "", `${REC_MESES[m - 1]} ${ano}`), depois);
    const grade = cobEl("div", "ext-cal-grade");
    ["D", "S", "T", "Q", "Q", "S", "S"].forEach((s) => grade.append(cobEl("span", "ext-cal-semana", s)));
    for (let i = new Date(ano, m - 1, 1).getDay(); i > 0; i--) grade.append(cobEl("span"));
    for (let dia = 1; dia <= new Date(ano, m, 0).getDate(); dia++) {
      const d = iso(ano, m, dia);
      const b = cobBotao(String(dia), () => escolher(d), "ext-cal-dia");
      if (d === de || d === ate) b.classList.add("ponta");
      else if (ate && d > de && d < ate) b.classList.add("meio");
      b.disabled = d > hoje;
      grade.append(b);
    }
    pop.append(topo, grade, cobEl("p", "ext-cal-dica", de && !ate ? "Agora toque no dia final." : "Toque no dia inicial e depois no final."));
  }
  const fora = (ev) => { if (!caixa.isConnected || !caixa.contains(ev.target)) fechar(); };
  const tecla = (ev) => { if (ev.key === "Escape") fechar(); };
  function abrir() {
    de = extPeriodo.inicio;
    ate = extPeriodo.fim;
    mes = ate.slice(0, 7);
    desenhar();
    pop.classList.remove("hidden");
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", tecla);
  }
  function fechar() {
    pop.classList.add("hidden");
    document.removeEventListener("pointerdown", fora);
    document.removeEventListener("keydown", tecla);
  }
  return caixa;
}
let extOrdem = "recente";
let extFiltro = "todos";
// Limpar (09/12/2026, dono): volta ordem, filtro e período ao padrão (mais recente primeiro, tudo, últimos 30 dias).
// Pesquisa (09/12/2026, dono): embaixo do filtro de data, solta sobre o espaço livre (não mexe em nenhum espaçamento).
// Acha por cliente, tipo, observação, conta, valor ou data.
const extSemAcento = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function extBate(x, termo) {
  const alvo = extSemAcento([x.cliente, x.descricao, x.obs, x.conta, dataBonita(x.data), dinheiro(Math.abs(x.valor)), String(Math.abs(x.valor)).replace(".", ",")].join(" "));
  return termo.split(/\s+/).filter(Boolean).every((pedaco) => alvo.includes(pedaco));
}
function extCampoBusca() {
  if (!extCampoBuscaEl) {
    const c = cobEl("input", "ext-busca");
    c.type = "search";
    c.placeholder = "Pesquisar";
    c.autocomplete = "off";
    c.setAttribute("aria-label", "Pesquisar no extrato");
    // X sempre visível, igual ao "Buscar" do menu (20/12/2026, dono). É desenhado no próprio campo (css/financeiro.css) porque a lista
    // se redesenha e recoloca só o campo: o X geral do sistema se perdia aqui.
    c.dataset.semX = "1";
    c.classList.add("campo-x-entrada");
    const noX = (ev) => ev.clientX > c.getBoundingClientRect().right - 36;
    c.addEventListener("mousemove", (ev) => { c.style.cursor = noX(ev) ? "pointer" : ""; });
    c.addEventListener("click", (ev) => {
      if (!noX(ev) || !c.value) return;
      c.value = "";
      c.dispatchEvent(new Event("input", { bubbles: true }));
    });
    let espera = null;
    c.addEventListener("input", () => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        extBusca = c.value;
        const fim = c.selectionStart;
        extDesenhar(extUltimo);
        c.focus();
        try { c.setSelectionRange(fim, fim); } catch (e) {}
      }, 180);
    });
    extCampoBuscaEl = c;
  }
  extCampoBuscaEl.value = extBusca;
  return extCampoBuscaEl;
}
function extLimparBotao() {
  const botao = cobBotao("", () => {
    extOrdem = "recente";
    extFiltro = "todos";
    extBusca = "";
    extCustom = false;
    extAbrir();
  }, "cob-ordenar-botao");
  botao.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  botao.append(cobEl("span", "", "Limpar"));
  botao.title = "Voltar ao padrão: mais recente primeiro, sem filtro, últimos 30 dias";
  return botao;
}
function extFiltrarBotao() {
  const caixa = cobEl("div", "cob-ordenar");
  const botao = cobBotao("", () => { menu.hidden = !menu.hidden; }, "cob-ordenar-botao");
  botao.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></svg>';
  botao.append(cobEl("span", "", "Filtrar"));
  const menu = cobEl("div", "cob-ordenar-menu");
  menu.hidden = true;
  [["todos", "Tudo"], ["entradas", "Entradas"], ["saidas", "Saídas"], ["CNPJ 1", "CNPJ 1"], ["CNPJ 2", "CNPJ 2"]].forEach(([v, r]) => {
    menu.append(cobBotao(r, () => { extFiltro = v; extDesenhar(extUltimo); }, "cob-ordenar-item" + (extFiltro === v ? " ativo" : "")));
  });
  caixa.append(botao, menu);
  const fora = (ev) => {
    if (!caixa.isConnected) { document.removeEventListener("pointerdown", fora, true); return; }
    if (!menu.hidden && !caixa.contains(ev.target)) menu.hidden = true;
  };
  document.addEventListener("pointerdown", fora, true);
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") menu.hidden = true; });
  return caixa;
}
let extUltimo = null;
function extOrdenarBotao() {
  const caixa = cobEl("div", "cob-ordenar");
  const botao = cobBotao("", () => { menu.hidden = !menu.hidden; }, "cob-ordenar-botao");
  botao.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/></svg>';
  botao.append(cobEl("span", "", "Ordenar por"));
  const menu = cobEl("div", "cob-ordenar-menu");
  menu.hidden = true;
  [["recente", "Mais recente"], ["antiga", "Mais antiga"], ["maior", "Maior valor"], ["menor", "Menor valor"], ["cliente", "Cliente (A a Z)"]].forEach(([v, r]) => {
    menu.append(cobBotao(r, () => { extOrdem = v; extDesenhar(extUltimo); }, "cob-ordenar-item" + (extOrdem === v ? " ativo" : "")));
  });
  caixa.append(botao, menu);
  // Clicar fora fecha, igual ao calendário.
  const fora = (ev) => {
    if (!caixa.isConnected) { document.removeEventListener("pointerdown", fora, true); return; }
    if (!menu.hidden && !caixa.contains(ev.target)) menu.hidden = true;
  };
  document.addEventListener("pointerdown", fora, true);
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") menu.hidden = true; });
  return caixa;
}
// Alinha as colunas "Mov." e "Saldo dia" da lista exatamente embaixo das duas tabelinhas do alto (09/12/2026, dono):
// mede as tabelinhas e a lista e passa as medidas para o CSS (muda com a largura da tela).
function extAlinharColunas() {
  const pag = extEls.pagina;
  const calBtn = pag.querySelector(".ext-periodo-botao");
  const busca = pag.querySelector(".ext-busca");
  if (calBtn && busca) {
    const largura = calBtn.getBoundingClientRect().width;
    if (largura) busca.style.width = largura + "px";
  }
  const cols = [...pag.querySelectorAll(".ext-cols .ext-mini-card:not(.ext-obs-rot)")];
  const item = pag.querySelector(".ext-item");
  if (cols.length < 2 || !item) return;
  const a = cols[0].getBoundingClientRect(), b = cols[1].getBoundingClientRect(), it = item.getBoundingClientRect();
  if (!a.width || !it.width) return;
  pag.style.setProperty("--ext-w1", a.width + "px");
  pag.style.setProperty("--ext-w2", b.width + "px");
  pag.style.setProperty("--ext-gap", Math.max(0, b.left - a.right) + "px");
  // O que conta é a borda de dentro da linha (sem o respiro da direita).
  const direita = it.right - (parseFloat(getComputedStyle(item).paddingRight) || 0);
  pag.style.setProperty("--ext-desl", b.right - direita + "px");
  // A tabelinha "Observação" é medida por último, depois das outras medidas já aplicadas (elas mexem na posição do campo).
  const rot = pag.querySelector(".ext-cols");
  const obs = pag.querySelector(".ext-item .ext-obs");
  if (rot && obs) {
    const ro = rot.getBoundingClientRect(), ob = obs.getBoundingClientRect();
    if (ob.width) {
      pag.style.setProperty("--ext-obs-x", ob.left - ro.left + "px");
      pag.style.setProperty("--ext-obs-w", ob.width + "px");
    }
  }
}
window.addEventListener("resize", () => extAlinharColunas());
// Também re-mede quando o tamanho da página muda sem a janela mudar (barra de rolagem que aparece, menu lateral, fonte que carrega).
let extObservador = null;
function extObservarAlinhamento() {
  if (extObservador || typeof ResizeObserver === "undefined" || !extEls.pagina) return;
  extObservador = new ResizeObserver(() => { extAlinharColunas(); requestAnimationFrame(extAlinharColunas); });
  extObservador.observe(extEls.pagina);
  extObservador.observe(document.body);
}
// Tipo da transação sem as palavras "recebido/recebida" e "pago/paga" (09/12/2026, dono; "enviado" também); as de taxa ficam como estão.
function extDescricaoLimpa(t) {
  const txt = String(t || "");
  if (/taxa/i.test(txt)) return txt;
  return txt.replace(/\b(recebid[oa]s?|pag[oa]s?|enviad[oa]s?)\b/gi, " ").replace(/\s+/g, " ").replace(/^[\s\-–·:]+|[\s\-–·:]+$/g, "").trim();
}
function extDesenhar(r) {
  extUltimo = r;
  extObservarAlinhamento();
  setTimeout(extAlinharColunas, 0);
  setTimeout(extAlinharColunas, 300);
  setTimeout(extAlinharColunas, 1000);
  setTimeout(extAlinharColunas, 2500);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => extAlinharColunas());
  const p = extEls.pagina;
  p.innerHTML = "";
  // 08/12/2026 (dono): sem o botão "A receber" aqui; tocar em Financeiro no menu volta. "Extrato" vai ao lado do título (css/financeiro.css).
  // Filtro: um botão pequeno com o período; o calendário abre para tocar no dia inicial e no final (08/12/2026, dono).
  // No canto direito, o saldo de agora, só para olhar (08/12/2026, dono): o mesmo número do cartão do Financeiro.
  const topo = cobEl("div", "ext-topo");
  const esq = cobEl("div", "ext-esq");
  esq.append(extCalendario(), extOrdenarBotao(), extFiltrarBotao(), extLimparBotao(), extCampoBusca());
  topo.append(esq);
  if (cobDados) {
    const contas = ["CNPJ 1", "CNPJ 2"].map((k) => (cobDados.contas || {})[k] || {});
    const semLeitura = ["CNPJ 1", "CNPJ 2"].filter((k, i) => contas[i].erro);
    const cartao = cobEl("div", "ext-saldo");
    cartao.append(cobEl("small", "", "Saldo"), cobEl("strong", "", dinheiro(cobSoma(contas, (c) => c.saldo))));
    if (semLeitura.length) cartao.append(cobEl("em", "", `sem leitura do ${semLeitura.join(" e ")}`));
    // Coluna do canto: o saldo em cima e, embaixo, Entrou e Saiu do período (09/12/2026, dono).
    const lado = cobEl("div", "ext-lado");
    lado.append(cartao);
    // Embaixo, o saldo de cada conta (09/12/2026, dono).
    const mini = cobEl("div", "ext-mini");
    ["CNPJ 1", "CNPJ 2"].forEach((k, n) => {
      const c = cobEl("div", "ext-mini-card");
      c.append(cobEl("small", "", k), cobEl("strong", "", dinheiro(contas[n].saldo)));
      mini.append(c);
    });
    lado.append(mini);
    // Dois rótulos pequenos acima da lista, sobre as colunas de valores (09/12/2026, dono).
    const cols = cobEl("div", "ext-mini ext-cols");
    // "Observação" também vira tabelinha, em cima da coluna das observações (só em tela larga; o CSS posiciona).
    cols.append(cobEl("div", "ext-mini-card ext-obs-rot", "Observação"));
    ["Mov. ($)", "Saldo dia ($)"].forEach((t) => cols.append(cobEl("div", "ext-mini-card", t)));
    lado.append(cols);
    topo.append(lado);
  }
  p.append(topo);
  const periodoTexto = `${dataBonita(extPeriodo.inicio)} a ${dataBonita(extPeriodo.fim)}`;
  if (!r) { p.append(cobEl("p", "doc-hint", `Buscando as movimentações de ${periodoTexto}...`)); return; }
  if (!r.ok) {
    const erro = cobEl("p", "doc-hint cob-vermelho", r.mensagem || "Não consegui buscar o extrato agora.");
    erro.append(" ", cobBotao("Tentar de novo", () => extAbrir(), "cob-link"));
    p.append(erro);
    return;
  }
  // Filtrar (09/12/2026, dono): tudo, só entradas, só saídas ou uma das contas.
  const itens = (r.itens || []).concat(extExtra).filter((x) => extFiltro === "todos" || (extFiltro === "entradas" ? x.valor > 0 : extFiltro === "saidas" ? x.valor < 0 : x.conta === extFiltro))
    .filter((x) => !extBusca.trim() || extBate(x, extSemAcento(extBusca.trim())));
  // Ordenar por (09/12/2026, dono): sem escolha, a ordem que veio (mais recente primeiro).
  if (extOrdem === "antiga") itens.reverse();
  else if (extOrdem === "maior") itens.sort((a, b) => Number(b.valor) - Number(a.valor));
  else if (extOrdem === "menor") itens.sort((a, b) => Number(a.valor) - Number(b.valor));
  else if (extOrdem === "cliente") itens.sort((a, b) => String(a.cliente || a.descricao || "").localeCompare(String(b.cliente || b.descricao || ""), "pt-BR"));
  const tot = r.totais || {};
  // Saldo do fim de cada dia (todas as movimentações, sem filtro), de trás para frente a partir do saldo de agora.
  let saldoDoDia = null;
  const contasSaldo = cobDados ? ["CNPJ 1", "CNPJ 2"].map((k) => (cobDados.contas || {})[k] || {}) : [];
  if (contasSaldo.length && !contasSaldo.some((c) => c.erro) && extPosterior !== null) {
    saldoDoDia = {};
    const porDia = {};
    for (const x of (r.itens || []).concat(extExtra)) porDia[x.data] = (porDia[x.data] || 0) + Number(x.valor || 0);
    let corrente = cobSoma(contasSaldo, (c) => c.saldo) - extPosterior;
    for (const d of Object.keys(porDia).sort().reverse()) { saldoDoDia[d] = corrente; corrente -= porDia[d]; }
  }
  // 08/12/2026 (dono): os cartões Entrou, Saiu e Saldo do período saíram; o extrato é só a lista.
  const erros = r.erros || [];
  if (erros.length) p.append(cobEl("p", "doc-hint cob-vermelho", `Sem leitura do ${erros.join(" e ")} agora: a lista mostra só a outra conta.`));
  if (r.incompleto) p.append(cobEl("p", "doc-hint cob-vermelho", "Período grande demais: nem todas as movimentações couberam. Escolha um período menor."));
  // Sem movimentação no período, não mostra nada (08/12/2026, dono).
  // "Exibir mais": só no modo padrão (sem data escolhida), até um ano para trás.
  const botaoMais = () => {
    if (extCustom || extSemMais || cobDias(extPeriodo.inicio, hojeISO()) >= EXT_MAX_DIAS) return;
    const b = cobBotao("Exibir mais", () => extMaisAntigos(b), "ext-mais");
    p.append(b);
  };
  if (!itens.length) { botaoMais(); return; }
  const bloco = cobEl("div", "painel-cartao rec-bloco");
  const tabela = cobEl("div", "rec-tabela");
  for (const x of itens) {
    const linha = cobEl("div", "ext-item");
    const data = cobEl("span", "rec-data");
    data.append(cobEl("strong", "", dataBonita(x.data).slice(0, 5)), cobEl("small", "", COB_SEMANA[cobData(x.data).getDay()]));
    const meio = cobEl("span", "rec-cliente");
    const nome = cobEl("span", "rec-cliente-nome");
    nome.append(cobEl("strong", "", x.cliente || x.descricao || "Movimentação"), cobEl("span", "cob-tag", x.conta));
    meio.append(nome);
    // Dia em que o cliente pagou (30/11/2026, pedido do dono): o boleto entra no Asaas ~1 dia útil depois do pagamento.
    // Só aparece quando é outro dia que não o da entrada (PIX cai no mesmo dia: nada muda).
    // Desligado por enquanto (09/12/2026, dono): "Pago em ..." não aparece. Para voltar, troque false por true.
    if (false && x.pagoEm && x.pagoEm !== x.data) {
      const pago = cobEl("small", "ext-pago", `Pago em ${cobDiaCurto(x.pagoEm)}`);
      pago.title = `O cliente pagou em ${dataBonita(x.pagoEm)}; o dinheiro entrou no Asaas em ${dataBonita(x.data)}.`;
      meio.append(pago);
    }
    const descTexto = extDescricaoLimpa(x.descricao);
    if (x.cliente && descTexto) meio.append(cobEl("small", "", descTexto));
    const valor = cobEl("span", "ext-valor " + (x.valor < 0 ? "ext-debito" : "ext-credito"), (x.valor < 0 ? "− " : "+ ") + dinheiro(Math.abs(x.valor)));
    linha.classList.add("ext-com-obs");
    const sdia = cobEl("span", "ext-saldodia", saldoDoDia && x.data in saldoDoDia ? dinheiro(saldoDoDia[x.data]) : "—");
    linha.append(data, meio, extCampoObs(x), valor, sdia);
    tabela.append(linha);
  }
  const soma = cobEl("div", "rec-linha rec-soma");
  soma.append(cobEl("span", "", extSemMais ? `Não há movimentações anteriores a ${dataBonita(extSemMais)}.` : `Saldo de ${periodoTexto} · ${cobPlural(itens.length, "movimentação", "movimentações")}`), cobEl("strong", Number(tot.saldo) < 0 ? "cob-vermelho" : "", dinheiro(extFiltro === "todos" && !extExtra.length && !extBusca.trim() ? tot.saldo : cobSoma(itens, (x) => x.valor))));
  tabela.append(soma);
  bloco.append(tabela);
  p.append(bloco);
  botaoMais();
}

// Trocar de tela pelo menu (ou pela barra de baixo) fecha a página dos recebidos e a do extrato.
document.getElementById("sidebar").addEventListener("click", (ev) => { if (ev.target.closest(".sidebar-item")) { recFechar(); extFechar(); tudoFechar(); expFechar(); anotFechar(); } });
document.getElementById("barra-baixo").addEventListener("click", (ev) => { if (ev.target.closest(".barra-item")) { recFechar(); extFechar(); tudoFechar(); expFechar(); anotFechar(); } });
