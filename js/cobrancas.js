// Cobranças: datas, situação, carga dos dados, cartões e as duas contas do Asaas.

// =====================================================================================================
// COBRANÇAS PELO ASAAS (20/11/2026): boleto junto com a nota, as duas contas do Asaas somadas como uma só, o que
// precisa de você, o total a receber por dia/semana/mês e a baixa sozinha quando o dinheiro entra.
// Fluxos "App - Cobrancas" (webhook cobrancas) e "Cobrancas - Sincronizar" (de 30 em 30 min). As regras ficam no
// banco (banco/cobrancas.sql): aqui o app só mostra e pede.
// =====================================================================================================

// --- Datas: iguais às do banco (fim de semana e feriados nacionais/bancários e de Joinville não são dia útil). ---
function cobIso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function cobData(iso) {
  const [a, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(a, m - 1, d, 12);
}
function cobSomaDias(iso, n) {
  const d = cobData(iso);
  d.setDate(d.getDate() + n);
  return cobIso(d);
}
function cobMaisMeses(iso, n) {
  const d = cobData(iso);
  const alvo = new Date(d.getFullYear(), d.getMonth() + n, 1, 12);
  alvo.setDate(Math.min(d.getDate(), new Date(alvo.getFullYear(), alvo.getMonth() + 1, 0).getDate()));
  return cobIso(alvo);
}
function cobPascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}
function cobFeriado(iso) {
  if (["01-01", "03-09", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"].includes(iso.slice(5, 10))) return true;
  const p = cobPascoa(Number(iso.slice(0, 4)));
  return [-48, -47, -2, 60].some((n) => cobSomaDias(p, n) === iso);
}
function cobDiaUtil(iso) {
  let d = iso;
  for (let i = 0; i < 15; i++) {
    const dia = cobData(d).getDay();
    if (dia !== 0 && dia !== 6 && !cobFeriado(d)) return d;
    d = cobSomaDias(d, 1);
  }
  return d;
}
const COB_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
function cobDiaCurto(iso) {
  return `${COB_SEMANA[cobData(iso).getDay()]}, ${dataBonita(iso).slice(0, 5)}`;
}
function cobDias(de, ate) {
  return Math.round((cobData(ate) - cobData(de)) / 86400000);
}
// Parcelas em centavos: as primeiras arredondadas e a última com a sobra (a soma bate sempre).
function cobParcelas(total, n) {
  const c = Math.round(total * 100), base = Math.floor(c / n), v = [];
  for (let i = 0; i < n; i++) v.push((i === n - 1 ? c - base * (n - 1) : base) / 100);
  return v;
}
// Quanto um boleto vencido vale hoje: multa de 2% + juros de 1% ao mês, proporcional aos dias (conta do Asaas).
function cobValorHoje(x) {
  const dias = Math.max(0, cobDias(x.vencimento, hojeISO()));
  const v = Number(x.valor || 0);
  return dias ? Math.round((v + v * 0.02 + (v * 0.01 * dias) / 30) * 100) / 100 : v;
}
const COB_TEL = "(47) 99208-1047";

// --- Situação de cada cobrança ---
function cobTemBoleto(x) { return Boolean(x.asaasId) || x.asaasStatus === "CRIANDO" || x.asaasStatus === "ERRO"; }
function cobAberta(x) { return (x.status || "Pendente") === "Pendente"; }
// Sem previsão = em aberto sem boleto com vencimento. Desde 25/11/2026 ficam só no "Tudo a receber" (linha que abre a lista).
function cobSemPrevisao(x) { return cobAberta(x) && !(x.asaasId && x.vencimento); }
function cobVencida(x) { return cobAberta(x) && Boolean(x.asaasId) && Boolean(x.vencimento) && x.vencimento < hojeISO(); }
// Boleto pagável até 30 dias depois do vencimento; depois disso está expirado (28/11/2026).
function cobExpirado(x) { return cobVencida(x) && cobDias(x.vencimento, hojeISO()) > 30; }
// O que entra de fato: vencido (ainda pagável) já com multa e juros de hoje; o resto, o valor da conta.
function cobValorAReceber(x) { return cobVencida(x) && !cobExpirado(x) ? cobValorHoje(x) : Number(x.valor || 0); }
function cobSoma(lista, f) { return lista.reduce((s, x) => s + Number((f ? f(x) : x.valor) || 0), 0); }
function cobPlural(n, um, varios) { return `${n} ${n === 1 ? um : varios}`; }
function cobSituacao(x) {
  if (x.status === "Recebido") {
    const como = x.baixaPor === "manual" ? " · por fora" : x.baixaPor === "conciliacao" ? " · entrada no Asaas" : "";
    return { texto: `Pago ${dataBonita(x.dataRecebimento).slice(0, 5)}${como}`, classe: "ok" };
  }
  if (x.status === "Cancelado") return { texto: "Cancelado", classe: "neutro" };
  if (x.asaasStatus === "ERRO") return { texto: "Não foi criado", classe: "erro" };
  if (x.asaasStatus === "CRIANDO") return { texto: "Criando…", classe: "neutro" };
  if (!cobTemBoleto(x)) return x.vencimento ? { texto: `Previsto ${dataBonita(x.vencimento).slice(0, 5)}`, classe: "aviso" } : { texto: "Sem previsão", classe: "aviso" };
  if (cobExpirado(x)) return { texto: `Expirado (venceu há ${cobPlural(cobDias(x.vencimento, hojeISO()), "dia", "dias")})`, classe: "erro" };
  if (cobVencida(x)) {
    const d = cobDias(x.vencimento, hojeISO());
    return { texto: `Vencido há ${cobPlural(d, "dia", "dias")}`, classe: "erro" };
  }
  if (x.vistoEm) return { texto: `Visto ${dataBonita(String(x.vistoEm).slice(0, 10)).slice(0, 5)}`, classe: "visto" };
  if (x.lembrete) return { texto: "Lembrete enviado", classe: "info" };
  return { texto: "Aguardando", classe: "info" };
}
// A descrição guardada já traz "NFS-e nº", "Recibo ·" e a parcela: aqui sai só o serviço (sem repetir o que a linha mostra).
function cobDescricaoCurta(x) {
  return String(x.descricao || "").replace(/^NFS-e nº \S+( · )?/, "").replace(/^Recibo · /, "").replace(/ · parcela \d+ de \d+$/, "").trim();
}
function cobOrigemTexto(x) {
  if (x.notaNumero) return `NFS-e nº ${x.notaNumero}`;
  const deFora = x.arquivoId && x.origem === "nota" ? /^NFS-e nº (\S+)/.exec(x.descricao || "") : null; // NFS-e adicionada de fora
  if (deFora) return `NFS-e nº ${deFora[1]}`;
  if (x.origem === "recibo") return "Recibo";
  if (x.origem === "asaas") return "Feito no Asaas";
  if (x.origem === "avulsa") return "Boleto avulso";
  if (x.origem === "pix-avulso") return "Serviço avulso (PIX)";
  if (x.origem === "transferencia") return "Transferência minha";
  if (x.origem === "entrada-anotada") return "Entrada anotada";
  return x.origem === "nota" ? "Nota" : "Lançada à mão";
}

// --- Elementos ---
function cobEl(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto != null) e.textContent = texto;
  return e;
}
function cobBotao(rotulo, aoClicar, classe = "botao-secundario") {
  const b = cobEl("button", classe, rotulo);
  b.type = "button";
  b.addEventListener("click", (ev) => { ev.stopPropagation(); aoClicar(b); });
  return b;
}

const cobEls = {
  status: document.getElementById("cob-status"),
  conteudo: document.getElementById("cob-conteudo"),
  asaas: document.getElementById("cob-asaas"),
  fila: document.getElementById("cob-fila"),
  pagos: document.getElementById("cob-pagos"),
  periodo: document.getElementById("cob-periodo"),
  lista: document.getElementById("cob-lista-bloco"),
  anotadas: document.getElementById("cob-anotadas"),
  expirados: document.getElementById("cob-expirados"),
};
let cobDados = null;
let cobPedido = null;
let cobUltimaSinc = 0;
let cobPeriodo = "dia";
let cobFiltro = { status: "abertas", cnpj: "", busca: "" };
let cobFilaTudo = false;

function cobMostrarStatus(texto, tipo) {
  cobEls.status.textContent = texto || "";
  cobEls.status.className = "doc-hint" + (tipo ? " " + tipo : "");
}

let cobDeNovo = false;
async function cobCarregar({ sincronizar = true } = {}) {
  if (cobPedido) { cobDeNovo = true; return cobPedido; }
  cobPedido = (async () => {
    if (!cobDados) cobMostrarStatus("Carregando as cobranças...");
    try {
      const r = await pedirAoN8n("cobrancas", { acao: "painel" });
      if (!r || !r.ok) {
        cobMostrarStatus((r && r.mensagem) || "Não consegui carregar as cobranças agora.", "error");
        return null;
      }
      cobDados = r;
      cobDesenhar();
      // Confere com o Asaas em segundo plano se a última conferência tem mais de 5 minutos.
      const ultima = r.sinc && r.sinc.quando ? new Date(r.sinc.quando).getTime() : 0;
      if (sincronizar && Date.now() - ultima > 5 * 60000 && Date.now() - cobUltimaSinc > 60000) cobSincronizar(false);
      return r;
    } catch (err) {
      cobMostrarStatus("Não consegui falar com o servidor para ver as cobranças.", "error");
      return null;
    } finally {
      cobPedido = null;
      if (cobDeNovo) { cobDeNovo = false; cobCarregar({ sincronizar: false }).catch(() => {}); }
    }
  })();
  return cobPedido;
}

// Botão "Atualizar" do Início e do Financeiro (pedido do dono, 22/11/2026): confere com o Asaas agora (saldos,
// pagamentos, entradas de PIX), espera essa conferência terminar e recarrega todos os números das duas telas.
// A conferência automática de 30 em 30 minutos continua a mesma.
let atualizandoTudo = false;
async function atualizarTudo() {
  if (atualizandoTudo) return;
  atualizandoTudo = true;
  const botoes = [...document.querySelectorAll(".botao-atualizar-tudo")];
  botoes.forEach((b) => { b.disabled = true; b.classList.add("girando"); b.innerHTML = COB_IC_ATUALIZAR + "<span>Atualizando...</span>"; });
  const inicio = Date.now();
  let conferiu = false;
  try {
    try {
      await pedirAoN8n("cobrancas", { acao: "sincronizar" });
      cobUltimaSinc = Date.now();
    } catch (err) { /* sem conferência agora: recarrega o que já está no banco */ }
    // A conferência leva uns 20 a 60 segundos; olha a cada 3 segundos se terminou (no máximo 90 segundos).
    for (let i = 0; i < 30; i++) {
      await new Promise((ok) => setTimeout(ok, 3000));
      let r = null;
      try { r = await pedirAoN8n("cobrancas", { acao: "painel" }); } catch (err) { r = null; }
      const fim = r && r.sinc && r.sinc.fim ? new Date(r.sinc.fim).getTime() : 0;
      if (fim >= inicio - 2000) { conferiu = true; break; }
    }
    await Promise.all([
      financeiroCarregado ? carregarFinanceiro() : Promise.resolve(),
      cobCarregar({ sincronizar: false }),
    ].map((p) => Promise.resolve(p).catch(() => {})));
    painelCarregar(true);
    painelCarregarFaturamento(true);
    const hora = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    mostrarToast(conferiu ? `Tudo atualizado às ${hora}, já com o Asaas.` : `Números recarregados às ${hora}. A conferência com o Asaas ainda não terminou: toque de novo daqui a pouco.`);
  } finally {
    atualizandoTudo = false;
    botoes.forEach((b) => { b.disabled = false; b.classList.remove("girando"); b.innerHTML = COB_IC_ATUALIZAR + "<span>Atualizar</span>"; });
  }
}
const COB_IC_ATUALIZAR = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';
// 28/11/2026 (dono): botão com o símbolo e em destaque; o "Conferir agora" do Financeiro saiu (faziam a mesma coisa).
document.querySelectorAll(".botao-atualizar-tudo").forEach((b) => {
  b.innerHTML = COB_IC_ATUALIZAR + "<span>Atualizar</span>";
  b.addEventListener("click", (e) => { e.stopPropagation(); atualizarTudo(); });
});

async function cobSincronizar(avisar) {
  cobUltimaSinc = Date.now();
  try {
    await pedirAoN8n("cobrancas", { acao: "sincronizar" });
  } catch (err) {
    if (avisar) mostrarToast("Não consegui pedir a conferência agora.", null, "erro");
    return;
  }
  if (avisar) mostrarToast("Conferindo com o Asaas: os números se atualizam em alguns segundos.");
  setTimeout(() => cobCarregar({ sincronizar: false }), 20000);
  return true;
}

function cobDesenhar() {
  const d = cobDados;
  if (!d) return;
  cobMostrarStatus("");
  cobEls.conteudo.classList.remove("hidden");
  // O resumo antigo do A receber repetia os mesmos números: a central assume.
  document.getElementById("resumo-receber").classList.add("cob-escondido");
  cobDesenharAsaas(d);
  cobDesenharPagos(d);
  cobDesenharFila(d);
  cobDesenharPeriodo(d);
  cobDesenharExpCartao(d);
  cobDesenharExpirados(d);
  // 28/11/2026: o "Todas as cobranças" foi para dentro do "Tudo a receber" (filtros, recebidas, canceladas).
  cobEls.lista.classList.add("hidden");
  cobDesenharAnotadas(d);
  // A lista de baixo (lançadas à mão) deixa de mostrar o que agora está aqui.
  if (financeiroCarregado) desenharReceitas();
}

function cobCab(destino, titulo, cor, icone, extra) {
  destino.style.setProperty("--cor", cor);
  const cab = cobEl("div", "painel-cab");
  const ic = cobEl("span", "painel-ic");
  ic.innerHTML = icone;
  const h = cobEl("h2", "", titulo);
  cab.append(ic, h);
  if (extra) cab.append(extra);
  destino.append(cab);
}
const COB_IC = {
  banco: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 10h18M5 10v8M9 10v8M15 10v8M19 10v8M3 21h18M12 3l9 5H3z"/></svg>',
  sino: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 21h4"/></svg>',
  calendario: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  nota: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6"/></svg>',
  barras: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  lista: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
};

// --- 1. As duas contas do Asaas como uma só ---
function cobDesenharAsaas(d) {
  const destino = cobEls.asaas;
  destino.innerHTML = "";
  const contas = d.contas || {};
  const itens = d.recebimentos || [];
  const saldo = cobSoma(["CNPJ 1", "CNPJ 2"].map((k) => contas[k] || {}), (c) => c.saldo);
  const abertos = itens.filter((x) => cobAberta(x) && x.asaasId && !cobExpirado(x));
  // Tudo o que está em aberto sem boleto no Asaas (nota, recibo, conta à mão, boleto que não chegou a ser criado):
  // a mesma conta do "Total a receber" lá embaixo.
  const semBoleto = itens.filter((x) => cobAberta(x) && !x.asaasId);
  const mes = hojeISO().slice(0, 7);
  const doMes = itens.filter((x) => x.status === "Recebido" && String(x.dataRecebimento || "").slice(0, 7) === mes);
  const recebido = cobSoma(doMes, (x) => x.valorPago ?? x.valor);
  const grade = cobEl("div", "painel-kpis cob-kpis");
  const kpi = (cor, rotulo, valor, nota, classeNota) => {
    const k = cobEl("div", "kpi");
    k.style.setProperty("--cor", cor);
    k.append(cobEl("span", "kpi-rotulo", rotulo), cobEl("span", "kpi-valor", dinheiro(valor)), cobEl("span", "kpi-nota" + (classeNota ? " " + classeNota : ""), nota));
    return k;
  };
  const erros = ["CNPJ 1", "CNPJ 2"].filter((k) => contas[k] && contas[k].erro);
  grade.append(
    kpi("62, 207, 142", "Saldo", saldo, erros.length ? `sem leitura do ${erros.join(" e ")}` : "", erros.length ? "kpi-aviso" : ""),
    // Vencido até 30 dias entra já com multa e juros de hoje; expirado fica de fora (28/11/2026).
    kpi("91, 141, 239", "Recebido no mês", recebido, recebido ? "" : "nada ainda neste mês"), // o líquido saiu do cartão (31/12/2026, dono)
    // Cartão "Vencido" saiu por enquanto (28/11/2026, dono; talvez volte). Vencidos ficam no "Tudo a receber". Recebido no mês em azul e Tudo a receber em laranja, nessa ordem (29/11/2026, dono).
    kpi("255, 106, 0", "Tudo a receber", cobSoma(abertos, cobValorAReceber) + cobSoma(semBoleto), ""));
  // Tocar no "Recebido no mês" abre a página dos recebidos (23/11/2026).
  // Cartão "Tudo a receber" abre a página dele (28/11/2026).
  const kTudo = grade.children[2];
  kTudo.classList.add("kpi-clicavel");
  kTudo.setAttribute("role", "button");
  kTudo.tabIndex = 0;
  kTudo.title = "Ver tudo o que falta receber";
  kTudo.append(cobEl("span", "kpi-ver", "Ver lista ›"));
  kTudo.addEventListener("click", () => tudoAbrir());
  kTudo.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); tudoAbrir(); } });
  const kRec = grade.children[1];
  kRec.classList.add("kpi-clicavel");
  kRec.setAttribute("role", "button");
  kRec.tabIndex = 0;
  kRec.title = "Ver todos os recebidos do mês";
  kRec.append(cobEl("span", "kpi-ver", "Ver todos ›"));
  kRec.addEventListener("click", () => recAbrir(mes));
  kRec.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); recAbrir(mes); } });
  // Tocar no "Saldo no Asaas" abre o extrato das duas contas juntas (25/11/2026).
  const kSaldo = grade.firstElementChild;
  kSaldo.classList.add("kpi-clicavel");
  kSaldo.setAttribute("role", "button");
  kSaldo.tabIndex = 0;
  kSaldo.title = "Ver o extrato do Asaas (CNPJ 1 + CNPJ 2)";
  kSaldo.append(cobEl("span", "kpi-ver", "Ver extrato ›"));
  kSaldo.addEventListener("click", () => extAbrir());
  kSaldo.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); extAbrir(); } });
  destino.append(grade);
  // Linha das contas: PIX, taxa e a última conferência com o Asaas.
  const pix1 = (contas["CNPJ 1"] || {}).pix, pix2 = (contas["CNPJ 2"] || {}).pix;
  const notas1 = (contas["CNPJ 1"] || {}).notasPeloAsaas;
  const pix = pix1 && pix2 ? "PIX ativo nas duas contas." + (notas1 ? " Notas e recibos dos dois CNPJs já saem com a conta do Asaas." : "")
    : pix2 ? "PIX ativo no CNPJ 2. No CNPJ 1 o boleto sai sem PIX até a chave ficar pronta; quando ficar, o PIX entra sozinho e as notas e recibos do CNPJ 1 passam a sair com a conta do Asaas (sem o Inter)."
      : pix1 ? "PIX ativo no CNPJ 1. No CNPJ 2 o boleto sai sem PIX até a chave ficar pronta." : "Os boletos saem sem PIX até as chaves ficarem prontas.";
  const taxas = ["CNPJ 1", "CNPJ 2"].map((k) => {
    const c = contas[k] || {};
    if (c.taxaBoleto == null) return "";
    const promo = c.promoAte && c.promoAte > hojeISO() ? ` até ${dataBonita(c.promoAte).slice(0, 5)}` : "";
    return `${k}: ${dinheiro(c.taxaBoleto)}${promo}`;
  }).filter(Boolean).join(" · ");
  const quando = d.sinc && d.sinc.quando ? new Date(d.sinc.quando) : null;
  const ha = quando ? Math.max(0, Math.round((Date.now() - quando.getTime()) / 60000)) : null;
  const linha = cobEl("div", "cob-contas-linha");
  linha.append(cobEl("span", "", pix));
  // Sem a taxa do aviso: os avisos do Asaas estão desligados desde 22/11/2026 (quem manda os e-mails é o sistema).
  if (taxas) linha.append(cobEl("span", "", `Taxa por boleto pago: ${taxas} (já somada no valor da nota; vira gasto em "Taxas do Asaas" quando o boleto é pago).`));
  // 28/11/2026 (dono): o "Conferido há X min" + "Conferir agora" saiu da tela; o "Atualizar" do título faz a mesma
  // conferência (e mais), e a automática continua. Quando foi a última conferência fica na dica do botão.
  const quandoTexto = ha === null ? "Ainda não conferido com o Asaas." : ha < 1 ? "Conferido com o Asaas agora." : `Conferido com o Asaas há ${ha < 60 ? cobPlural(ha, "minuto", "minutos") : cobPlural(Math.round(ha / 60), "hora", "horas")}.`;
  document.querySelectorAll("#page-financeiro .botao-atualizar-tudo").forEach((b) => { b.title = `Confere com o Asaas agora e atualiza todos os números. ${quandoTexto} (O sistema também confere sozinho a cada 30 minutos.)`; });
  // 28/11/2026 (dono): PIX e taxa já são automáticos, então a linha sai da tela. Só volta se uma conta ficar sem PIX
  // (aí é coisa que precisa de atenção), e mesmo assim sem a linha da taxa.
  // 08/12/2026 (dono): com PIX nas duas contas, nenhuma frase aparece.
  if (!(pix1 && pix2)) { linha.innerHTML = ""; linha.append(cobEl("span", "", pix)); destino.append(linha); }
}

// Financeiro em tela larga: a arrumação do dono tem medidas fixas; encolhe o necessário para nunca rolar para o lado (31/12/2026).
function ajustarLarguraFinanceiro() {
  const pagina = document.getElementById("page-financeiro");
  if (!pagina) return;
  const larga = window.innerWidth >= 2400, main = pagina.parentElement;
  const sobra = main.clientWidth - parseFloat(getComputedStyle(main).paddingLeft) - 23; // 23: mesmo vão que há depois do menu
  pagina.style.width = larga ? "2977px" : "";
  pagina.style.zoom = larga && sobra > 0 ? Math.min(1, sobra / 3060) : "";
  pagina.style.marginRight = larga ? "auto" : ""; // encosta à esquerda, sem vão depois do menu
}
window.addEventListener("resize", ajustarLarguraFinanceiro);
document.addEventListener("click", () => setTimeout(ajustarLarguraFinanceiro, 0));
ajustarLarguraFinanceiro();
