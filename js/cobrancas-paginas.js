// Cobranças: páginas Recebidos, Tudo a receber, Expirados e Entradas anotadas.

// --- Recebidos do mês (23/11/2026, pedido do dono) ---
// Página aberta pelo cartão "Recebido no mês": todos os recebidos do mês, com a nota, como e quando foi pago e os
// PDFs (boleto, comprovante do Asaas e nota). As setas trocam de mês. Dados: ação "recebidos" (cob_recebidos no banco).
const REC_MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const REC_SETA = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const recEls = { pagina: document.getElementById("cob-recebidos"), receber: document.getElementById("subfin-receber") };
let recMes = "";
let recPrimeiro = "";
let recVez = 0;
function recSomaMes(mes, n) {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(a, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function recNomeMes(mes) { const [a, m] = mes.split("-"); return `${REC_MESES[Number(m) - 1]} de ${a}`; }
function recUrl(u) { return String(u || "").startsWith("/") ? baseUrlN8n() + u : u; }
function recComoPagou(x) {
  const forma = x.forma || "";
  if (x.baixaPor === "asaas") return forma === "PIX" ? "PIX do boleto, no Asaas" : "Boleto pago, no Asaas";
  if (x.baixaPor === "conciliacao") return `${forma ? forma + " · " : ""}entrada no Asaas${x.pagador ? " de " + x.pagador : ""}`;
  return forma ? `${forma} · marcado por você` : "Marcado como recebido por você";
}
function recQuandoMarcou(x) {
  if (!x.registradoEm) return "";
  const q = new Date(x.registradoEm);
  const dd = (n) => String(n).padStart(2, "0");
  return `${x.baixaPor === "manual" ? "marcado" : "baixa"} em ${dd(q.getDate())}/${dd(q.getMonth() + 1)} às ${dd(q.getHours())}:${dd(q.getMinutes())}`;
}
function recFechar() {
  recVez++;
  recEls.receber.classList.remove("vendo-recebidos");
  recEls.pagina.classList.add("hidden");
}
// --- Tudo a receber como página (28/11/2026, dono): abre pelo cartão, igual ao extrato e aos recebidos ---
const tudoEls = { pagina: document.getElementById("cob-tudo"), cab: document.getElementById("cob-tudo-cab"), receber: document.getElementById("subfin-receber") };
function tudoFechar() {
  tudoEls.receber.classList.remove("vendo-tudo");
  tudoEls.pagina.classList.add("hidden");
}
function tudoAbrir() {
  recFechar();
  extFechar();
  expFechar();
  anotFechar();
  const estavaFechada = tudoEls.pagina.classList.contains("hidden");
  tudoEls.receber.classList.add("vendo-tudo");
  tudoEls.pagina.classList.remove("hidden");
  tudoEls.cab.innerHTML = "";
  const cab = cobEl("div", "rec-cab");
  const voltar = cobBotao("", tudoFechar, "rec-voltar");
  voltar.innerHTML = REC_SETA("M15 18l-6-6 6-6") + "<span>A receber</span>";
  cab.append(voltar);
  tudoEls.cab.append(cab);
  if (cobDados) cobDesenharPeriodo(cobDados);
  if (estavaFechada) tudoEls.pagina.scrollIntoView({ block: "start" });
}
// --- Boletos expirados como página (29/11/2026, dono): abre pelo cartão vermelho ---
const expEls = { pagina: document.getElementById("cob-exp"), cab: document.getElementById("cob-exp-cab"), receber: document.getElementById("subfin-receber") };
// --- Entradas anotadas como página (29/11/2026, dono) ---
const anotEls = { pagina: document.getElementById("cob-anot"), cab: document.getElementById("cob-anot-cab"), receber: document.getElementById("subfin-receber") };
function anotFechar() {
  anotEls.receber.classList.remove("vendo-anot");
  anotEls.pagina.classList.add("hidden");
}
function anotAbrir(deRecebidos, mes) {
  const mesVolta = mes || recMes;
  // Lembrado para o Voltar/Avançar do aparelho (30/11/2026): reabrir com o mesmo "voltar para Recebidos".
  anotEls.volta = deRecebidos ? mesVolta || hojeISO().slice(0, 7) : "";
  recFechar();
  extFechar();
  tudoFechar();
  expFechar();
  const estavaFechada = anotEls.pagina.classList.contains("hidden");
  anotEls.receber.classList.add("vendo-anot");
  anotEls.pagina.classList.remove("hidden");
  anotEls.cab.innerHTML = "";
  const cab = cobEl("div", "rec-cab");
  const voltar = cobBotao("", () => { anotFechar(); if (deRecebidos) recAbrir(mesVolta); }, "rec-voltar");
  voltar.innerHTML = REC_SETA("M15 18l-6-6 6-6") + `<span>${deRecebidos ? "Recebidos" : "A receber"}</span>`;
  cab.append(voltar);
  anotEls.cab.append(cab);
  if (cobDados) cobDesenharAnotadas(cobDados);
  if (estavaFechada) anotEls.pagina.scrollIntoView({ block: "start" });
}
function expFechar() {
  expEls.receber.classList.remove("vendo-exp");
  expEls.pagina.classList.add("hidden");
}
function expAbrir() {
  recFechar();
  extFechar();
  tudoFechar();
  anotFechar();
  const estavaFechada = expEls.pagina.classList.contains("hidden");
  expEls.receber.classList.add("vendo-exp");
  expEls.pagina.classList.remove("hidden");
  expEls.cab.innerHTML = "";
  const cab = cobEl("div", "rec-cab");
  const voltar = cobBotao("", expFechar, "rec-voltar");
  voltar.innerHTML = REC_SETA("M15 18l-6-6 6-6") + "<span>A receber</span>";
  cab.append(voltar);
  expEls.cab.append(cab);
  if (cobDados) cobDesenharExpirados(cobDados);
  if (estavaFechada) expEls.pagina.scrollIntoView({ block: "start" });
}
async function recAbrir(mes) {
  extFechar();
  tudoFechar();
  expFechar();
  anotFechar();
  recMes = /^\d{4}-\d{2}$/.test(mes || "") ? mes : hojeISO().slice(0, 7);
  const vez = ++recVez;
  const estavaFechada = recEls.pagina.classList.contains("hidden");
  recEls.receber.classList.add("vendo-recebidos");
  recEls.pagina.classList.remove("hidden");
  recDesenhar(null);
  if (estavaFechada) recEls.pagina.scrollIntoView({ block: "start" });
  let r;
  try { r = await pedirAoN8n("cobrancas", { acao: "recebidos", mes: recMes }); } catch (err) { r = null; }
  if (vez !== recVez) return;
  recDesenhar(r || { ok: false, mensagem: "Não consegui buscar os recebidos agora. Confira a internet e o servidor do PC e tente de novo." });
}
// Filtro dos recebidos (28/11/2026, pedido do dono): Todos, Notas, Recibos, Avulsos (PIX sem recibo nem nota) e
// Outros (transferências que contam, boletos avulsos, lançados à mão...), cada um com quantos e o total.
let recFiltro = "todos";
let recBusca = "";
let recUltimo = null;
function recTipo(x) {
  if (x.origem === "pix-avulso") return "avulsos";
  if (x.origem === "recibo" || (x.arquivoId && x.arquivoTipo === "recibo")) return "recibos";
  if (x.origem === "nota" || x.notaId || x.notaNumero) return "notas";
  return "outros";
}
const REC_FILTROS = [["todos", "Todos"], ["notas", "Notas"], ["recibos", "Recibos"], ["avulsos", "Avulsos"], ["outros", "Outros"]];
function recDesenhar(r) {
  recUltimo = r;
  const p = recEls.pagina;
  p.innerHTML = "";
  const esteMes = hojeISO().slice(0, 7);
  if (r && r.primeiroMes) recPrimeiro = r.primeiroMes;
  // Cabeçalho: voltar, título e o mês com as setas.
  const cab = cobEl("div", "rec-cab");
  const voltar = cobBotao("", recFechar, "rec-voltar");
  voltar.innerHTML = REC_SETA("M15 18l-6-6 6-6") + "<span>A receber</span>";
  const nav = cobEl("div", "rec-nav");
  const ant = cobBotao("", () => recAbrir(recSomaMes(recMes, -1)), "rec-seta");
  ant.innerHTML = REC_SETA("M15 18l-6-6 6-6");
  ant.setAttribute("aria-label", "Mês anterior");
  ant.disabled = recMes <= "2026-01"; // dá para voltar mesmo antes do primeiro registro (o mês aparece vazio)
  const prox = cobBotao("", () => recAbrir(recSomaMes(recMes, 1)), "rec-seta");
  prox.innerHTML = REC_SETA("M9 18l6-6-6-6");
  prox.setAttribute("aria-label", "Próximo mês");
  prox.disabled = recMes >= esteMes;
  const nomeMes = recNomeMes(recMes);
  nav.append(ant, cobEl("strong", "rec-mes", nomeMes[0].toUpperCase() + nomeMes.slice(1)), prox);
  cab.append(voltar, nav); // sem o título "Recebidos" (31/12/2026, dono)
  p.append(cab);
  if (!r) { p.append(cobEl("p", "doc-hint", `Buscando os recebidos de ${recNomeMes(recMes)}...`)); return; }
  if (!r.ok) {
    const erro = cobEl("p", "doc-hint cob-vermelho", r.mensagem || "Não consegui buscar os recebidos agora.");
    erro.append(" ", cobBotao("Tentar de novo", () => recAbrir(recMes), "cob-link"));
    p.append(erro);
    return;
  }
  const itens = r.itens || [];
  // Números do mês: quanto entrou, quanto ficou depois das taxas e quanto foi de taxa.
  const bruto = cobSoma(itens, (x) => x.valorPago ?? x.valor);
  const liquido = cobSoma(itens, (x) => x.valorLiquido ?? x.valorPago ?? x.valor);
  const taxas = cobSoma(itens, (x) => x.taxa);
  const multa = cobSoma(itens, (x) => x.multaJuros);
  const grade = cobEl("div", "painel-kpis rec-kpis rec-kpis-2");
  const kpi = (cor, rotulo, valor, nota) => {
    const k = cobEl("div", "kpi");
    k.style.setProperty("--cor", cor);
    k.append(cobEl("span", "kpi-rotulo", rotulo), cobEl("span", "kpi-valor", dinheiro(valor)), cobEl("span", "kpi-nota", nota));
    return k;
  };
  grade.append(
    kpi("91, 141, 239", "Recebido", bruto, itens.length ? cobPlural(itens.length, "recebimento", "recebimentos") : "nada neste mês"),
    // Taxas e o que ficou num cartão só (28/11/2026, pedido do dono).
    kpi("91, 141, 239", "Após desconto de taxa Asaas", liquido, multa ? `multa e juros recebidos: ${dinheiro(multa)}` : ""));
  // Ao lado do valor, quanto foi de taxa no mês (dono, 28/11/2026).
  const vLiq = grade.lastElementChild.querySelector(".kpi-valor");
  vLiq.classList.add("rec-kpi-com-taxa");
  vLiq.append(cobEl("span", "rec-kpi-taxa", `− ${dinheiro(taxas)} de taxa`));
  p.append(grade);
  const bloco = cobEl("div", "painel-cartao rec-bloco");
  if (!itens.length) {
    bloco.append(cobEl("p", "rec-vazio", `Nenhum recebimento registrado em ${recNomeMes(recMes)}.`));
    if (recPrimeiro && recMes < recPrimeiro) bloco.append(cobEl("p", "doc-hint", `O sistema passou a registrar os recebimentos em ${recNomeMes(recPrimeiro)}.`));
    p.append(bloco);
    return;
  }
  // Filtro: um botão por tipo, com quantos e o total (Outros só aparece se tiver algum).
  const filtro = cobEl("div", "rec-filtro");
  for (const [k, rotulo] of REC_FILTROS) {
    const lista = k === "todos" ? itens : itens.filter((x) => recTipo(x) === k);
    if (k === "outros" && !lista.length) continue;
    const b = cobBotao("", () => { recFiltro = k; recDesenhar(recUltimo); }, "rec-filtro-botao" + (recFiltro === k ? " ativo" : ""));
    b.setAttribute("aria-pressed", recFiltro === k ? "true" : "false");
    b.append(cobEl("span", "rec-filtro-nome", `${rotulo} (${lista.length})`), cobEl("strong", "", dinheiro(cobSoma(lista, (x) => x.valorPago ?? x.valor))));
    filtro.append(b);
  }
  // Entradas anotadas (29/11/2026, dono): atalho pequeno, em cor própria. Só conta no recebido o que ele marca
  // "Contou"; o resto (ex.: saldo de conta antiga) fica só anotado, fora do recebido e do gráfico.
  const anot = (cobDados && cobDados.anotadas) || [];
  // (30/11/2026) Também aparece quando só há regras "Sempre tratar assim": é o único caminho até o "Parar" delas.
  const regrasAnot = (cobDados && cobDados.regras) || [];
  if (anot.length || regrasAnot.length) {
    const contou = anot.filter((x) => x.contou).length;
    const atalho = cobBotao("", () => anotAbrir(true), "rec-anot");
    atalho.title = "Entradas no Asaas sem cobrança: ver e escolher se contam no recebido";
    atalho.append(cobEl("span", "rec-anot-nome", "Entradas anotadas"),
      cobEl("span", "rec-anot-valor", anot.length
        ? `${anot.length} · ${dinheiro(cobSoma(anot))}${contou ? ` · ${contou} contou` : ""} ›`
        : `${regrasAnot.length} ${regrasAnot.length === 1 ? "regra" : "regras"} ›`));
    filtro.append(atalho);
  }
  // Setas e mês descem para a linha dos filtros, à direita (31/12/2026, dono). Enquanto carrega, ficam no topo.
  const barra = cobEl("div", "rec-barra");
  barra.append(filtro, nav);
  p.append(barra);
  const vistos = recFiltro === "todos" ? itens : itens.filter((x) => recTipo(x) === recFiltro);
  if (!vistos.length) {
    bloco.append(cobEl("p", "rec-vazio", `Nenhum recebimento deste tipo em ${recNomeMes(recMes)}.`));
    p.append(bloco);
    return;
  }
  // Tabela: no computador, colunas; no celular, cada recebimento vira um cartão.
  const tabela = cobEl("div", "rec-tabela");
  const topo = cobEl("div", "rec-linha rec-topo");
  ["Pago em", "Cliente", "Parcela", "Doc", "Como foi pago", "Valor"].forEach((t) => topo.append(cobEl("span", t === "Parcela" ? "rec-parc" : "", t)));
  tabela.append(topo);
  for (const x of vistos) {
    const linha = cobEl("div", "rec-linha rec-item");
    linha.tabIndex = 0;
    linha.setAttribute("role", "button");
    linha.title = "Ver os detalhes e o histórico";
    const data = cobEl("span", "rec-data");
    data.append(cobEl("strong", "", dataBonita(x.dataRecebimento).slice(0, 5)), cobEl("small", "", COB_SEMANA[cobData(x.dataRecebimento).getDay()]));
    const cli = cobEl("span", "rec-cliente");
    const nome = cobEl("span", "rec-cliente-nome");
    nome.append(cobEl("strong", "", x.cliente || "Cliente"));
    if (x.emissor) nome.append(cobEl("span", "cob-tag", x.emissor));
    cli.append(nome);
    // Sem o resumo do serviço embaixo do cliente (31/12/2026, dono); só a parcela.
    if (x.parcelas > 1) cli.append(cobEl("small", "rec-parc-cel", `parcela ${x.parcela} de ${x.parcelas}`));
    const parc = cobEl("span", "rec-parc", x.parcelas > 1 ? `${x.parcela} de ${x.parcelas}` : "—"); // coluna só no computador
    const nota = cobEl("span", "rec-nota", cobOrigemTexto(x).replace(" (PIX)", "")); // o PIX já está em "Como foi pago" (31/12/2026, dono)
    const como = cobEl("span", "rec-como");
    // Só a forma, sem "entrada no Asaas de fulano" (31/12/2026, dono).
    como.append(cobEl("span", "", { PIX: "PIX", BOLETO: "Boleto" }[String(x.forma || "").toUpperCase()] || x.forma || "Por fora"));
    const valor = cobEl("span", "rec-valor");
    valor.append(cobEl("strong", "", dinheiro(x.valorPago ?? x.valor)));
    // O nome do documento abre o próprio documento; substituiu a coluna "Documentos" (31/12/2026, dono).
    const pdf = x.notaPdf || x.arquivoPdf;
    const abrirDoc = pdf ? () => abrirPdfEmNovaAba(recUrl(pdf))
      : x.boletoUrl ? () => window.open(x.boletoUrl, "_blank", "noopener")
      : x.baixaPor === "asaas" && x.link ? () => window.open(x.link, "_blank", "noopener") : null;
    if (abrirDoc) { const rotulo = nota.textContent; nota.textContent = ""; nota.append(cobBotao(rotulo, abrirDoc, "rec-doc")); }
    linha.append(data, cli, parc, nota, como, valor);
    linha.addEventListener("click", () => cobAbrir(x));
    linha.addEventListener("keydown", (ev) => { if (ev.target === linha && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); cobAbrir(x); } });
    tabela.append(linha);
  }
  const soma = cobEl("div", "rec-linha rec-soma");
  const nomeFiltro = recFiltro === "todos" ? "" : ` · ${REC_FILTROS.find((f) => f[0] === recFiltro)[1].toLowerCase()}`;
  soma.append(cobEl("span", "", `Total de ${recNomeMes(recMes)}${nomeFiltro}`), cobEl("strong", "", dinheiro(recFiltro === "todos" ? bruto : cobSoma(vistos, (x) => x.valorPago ?? x.valor))));
  tabela.append(soma);
  bloco.append(tabela);
  p.append(bloco);

  // Busca por cliente dentro do mês (31/12/2026, dono): só esconde as linhas, sem redesenhar (o campo não perde o cursor).
  // Mesmo campo de busca do resto do sistema (lupa e ×), na linha de cima dos filtros.
  const campo = cobEl("div", "campo-busca rec-campo-busca");
  campo.innerHTML = '<svg class="campo-busca-lupa" width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><line x1="16.3" y1="16.3" x2="21" y2="21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const busca = cobEl("input", "campo-busca-entrada");
  busca.type = "text";
  busca.autocomplete = "off";
  busca.placeholder = "Buscar por cliente";
  busca.setAttribute("aria-label", "Buscar cliente");
  busca.value = recBusca;
  const linhas = [...tabela.querySelectorAll(".rec-item")];
  const limpa = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const filtrar = () => {
    recBusca = busca.value;
    campo.querySelector(".campo-busca-limpar")?.classList.toggle("hidden", !recBusca);
    const q = limpa(recBusca.trim());
    const achados = vistos.filter((x, i) => {
      const bate = limpa(x.cliente).includes(q);
      linhas[i].style.display = bate ? "" : "none";
      return bate;
    });
    soma.firstElementChild.textContent = `Total de ${recNomeMes(recMes)}${nomeFiltro}${q ? " · busca" : ""}`;
    soma.lastElementChild.textContent = dinheiro(!q && recFiltro === "todos" ? bruto : cobSoma(achados, (x) => x.valorPago ?? x.valor));
  };
  busca.addEventListener("input", filtrar);
  const limpar = cobBotao("×", () => { busca.value = ""; filtrar(); busca.focus(); }, "campo-busca-limpar");
  limpar.setAttribute("aria-label", "Limpar busca");
  campo.append(busca, limpar);
  barra.prepend(campo);
  filtrar();
}
