// Início: painel do dia e atalhos.

// =====================================================================================================
// PAINEL DO INÍCIO E BUSCA RÁPIDA (rodada 2 do visual, 16/11/2026)
//
// Pedido do dono: "dá pra colocar mais coisa" no Início e "novas funções que ajudem". O que entrou:
//  - Painel do dia: quatro números-chave e cinco cartões (hoje na agenda, limite do MEI, contas a pagar,
//    faturamento por mês e últimas notas). Só LÊ o que o sistema já tem: nada aqui grava dado.
//  - Limite do MEI: a soma do ano de cada CNPJ vem do governo, pelo fluxo "App - Notas fiscais" (ação
//    "faturamento"; ver banco/nfse-local.js). A última resposta fica guardada no aparelho para o painel
//    abrir na hora, e é apagada ao sair.
//  - Busca rápida (Ctrl+K ou a lupa): cliente, chamado, nota, tela ou ação, de qualquer lugar. Escolher um
//    cliente mostra o que dá para fazer com ele (abrir cadastro, emitir nota, gerar documento, arquivos).
//  - Selos no menu: chamados de hoje (Agenda) e contas vencidas (Financeiro).
// Tudo o que navega faz o MESMO toque do menu e das abas (painelIr): "salvar antes de sair?" e o botão
// Voltar continuam valendo. Cada cartão só é redesenhado quando o conteúdo dele muda.
// =====================================================================================================

const CHAVE_PAINEL_FAT = "sr_painel_faturamento";
const PAINEL_VALIDADE_MS = 3 * 60 * 1000;
const PAINEL_MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const PAINEL_MESES_LONGOS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const PAINEL_IC = {
  agenda: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  medidor: '<path d="M4.5 16a8 8 0 1 1 15 0"/><path d="m12 13 3.5-4"/><circle cx="12" cy="13" r="1"/>',
  contas: '<path d="M4 7.5h14.5a1.5 1.5 0 0 1 1.5 1.5v9.5a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M4 7.5 15.5 4v3.5"/><path d="M15.5 13.75h1.5"/>',
  barras: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  nota: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  certo: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16 9.5"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  cliente: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.7-3.6 3.4-5.8 7-5.8s6.3 2.2 7 5.8"/>',
  chamado: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9 3h6v3H9z"/><path d="M9 11.5h6M9 15.5h4"/>',
  documento: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
  pasta: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  copiar: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  seta: '<path d="m9 6 6 6-6 6"/>',
  atualizar: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/>',
};
const painelSvg = (nome) => `<svg viewBox="0 0 24 24" aria-hidden="true">${PAINEL_IC[nome] || ""}</svg>`;

const painelInicio = {
  finMeiAberto: true, // no Financeiro o limite já vem aberto (31/12/2026, dono)
  meiAberto: false, // o Limite do MEI começa fechado: abre pelo cartão "Cabe no MEI"
  dono: false,
  chamados: "", // "" = ainda carregando | "ok" | "erro"
  fat: null, // { ano, ambiente, emissores, quando }: a última soma do governo
  fatAviso: "",
  fatCarregando: false,
  fatMes: -1, // mês escolhido no gráfico (-1 = o mês de hoje)
  rec: null, // { ano, contas: { "CNPJ 1": [{ mes, valor, qtd, tipos: { notas|recibos|avulsos|outros: { valor, qtd } } }] } }: o que contou no Recebido no mês, ano todo (29/11/2026)
  fatTipos: [], // filtro do gráfico: [] = Tudo; senão os tipos marcados ("notas", "recibos", "avulsos"); só vale na memória (29/11/2026)
  recCarregando: false,
  recAviso: "",
  notas: null,
  notasAviso: "",
  despesas: null, // cópia própria enquanto o Financeiro não foi aberto (depois valem as listas dele)
  recebimentos: null,
  finAviso: "",
  finCarregando: false,
  carregadoEm: 0,
};

// Vai para uma tela (e uma aba dela) fazendo o mesmo toque do menu. Devolve false se a tela não abriu
// (parou na pergunta "salvar antes de sair?"): quem chamou não continua.
function painelIr(pagina, seletorAba) {
  const item = document.querySelector(`.sidebar-item[data-page="${pagina}"]`);
  const alvo = document.getElementById(`page-${pagina}`);
  if (!item || !alvo) return false;
  item.click();
  if (alvo.classList.contains("hidden")) return false;
  if (seletorAba) {
    const aba = document.querySelector(seletorAba);
    if (aba && !aba.classList.contains("active")) aba.click();
  }
  window.scrollTo({ top: 0 });
  return true;
}

function painelAcao(nome) {
  // Atalho de novo chamado abre só o formulário, sem a consulta (dono, 08/12/2026).
  if (nome === "novo-chamado") {
    if (painelIr("chamados", '#page-chamados .subtab[data-subpage="ch-criar"]')) document.getElementById("page-chamados").classList.add("so-criar");
  }
  else if (nome === "novo-cliente") painelIr("cadastro", '#page-cadastro .subtab[data-subpage="adicionar"]');
  else if (nome === "novo-documento") painelIr("documentos", '.subtab-doc[data-subdoc="pdfs"]');
  else if (nome === "emitir-nota" && painelIr("documentos", "#aba-doc-notas")) setTimeout(() => nfCampos.busca.focus(), 150);
}

// "há 5 min", "há 2 h", "em 14/11": de quando é a última leitura no governo.
function painelHa(iso) {
  const ms = Date.now() - new Date(iso).getTime();
  if (!iso || !isFinite(ms)) return "";
  const min = Math.floor(ms / 60000);
  if (min < 2) return "agora mesmo";
  if (min < 60) return `há ${min} min`;
  if (min < 24 * 60) return `há ${Math.floor(min / 60)} h`;
  return `em ${new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}`;
}

const painelNumero = (v) => Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const painelMilhar = (v) => (v >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k` : String(Math.round(v)));

// ---- de onde vêm os dados ----

async function painelCarregarFinanceiro() {
  if (financeiroCarregado || painelInicio.finCarregando) return;
  painelInicio.finCarregando = true;
  try {
    const [resDespesas, resReceber] = await Promise.all([pedirAoN8n("listar-despesas", {}), pedirAoN8n("listar-recebimentos", {})]);
    if (resDespesas && resDespesas.ok) {
      painelInicio.despesas = resDespesas.despesas || [];
      painelInicio.finAviso = "";
    } else painelInicio.finAviso = (resDespesas && resDespesas.mensagem) || "Não consegui carregar as contas.";
    if (resReceber && resReceber.ok) painelInicio.recebimentos = resReceber.recebimentos || [];
  } catch (err) {
    painelInicio.finAviso = "Sem conexão com o servidor para carregar as contas.";
  }
  painelInicio.finCarregando = false;
  painelDesenhar();
}

async function painelCarregarNotas() {
  try {
    const r = await pedirAoN8n("notas-fiscais", { acao: "listar" });
    if (r && r.ok) {
      painelInicio.notas = (r.notas || []).filter((n) => r.ambiente === "Testes" || n.ambiente !== "Testes");
      painelInicio.notasAviso = "";
    } else painelInicio.notasAviso = (r && r.mensagem) || "Não consegui carregar as notas.";
  } catch (err) {
    painelInicio.notasAviso = "Sem conexão com o servidor para carregar as notas.";
  }
  painelDesenhar();
}

// A soma do ano vem do governo (só leitura). "atualizar" pede uma leitura nova agora; sem ele, o serviço
// responde o que leu na última meia hora.
async function painelCarregarFaturamento(atualizar) {
  if (painelInicio.fatCarregando) return;
  painelInicio.fatCarregando = true;
  painelDesenhar();
  try {
    const r = await pedirAoN8n("notas-fiscais", { acao: "faturamento", ...(atualizar ? { atualizar: "1" } : {}) });
    if (r && r.ok && r.emissores) {
      painelInicio.fat = { ano: r.ano, ambiente: r.ambiente || "", emissores: r.emissores, quando: Date.now() };
      painelInicio.fatAviso = "";
      try {
        localStorage.setItem(CHAVE_PAINEL_FAT, JSON.stringify(painelInicio.fat));
      } catch (e) {
        /* sem onde guardar: só não abre na hora da próxima vez */
      }
    } else painelInicio.fatAviso = (r && r.mensagem) || "Não consegui somar o faturamento agora.";
  } catch (err) {
    painelInicio.fatAviso = "Sem conexão com o servidor para atualizar o faturamento.";
  }
  painelInicio.fatCarregando = false;
  painelDesenhar();
}

// Gráfico do Início (29/11/2026, dono): soma o mesmo que o cartão "Recebido no mês", mês a mês.
async function painelCarregarRecebido() {
  if (painelInicio.recCarregando) return;
  painelInicio.recCarregando = true;
  try {
    const r = await pedirAoN8n("cobrancas", { acao: "recebido-ano", ano: String(new Date().getFullYear()) });
    if (r && r.ok && r.contas) { painelInicio.rec = { ano: r.ano, contas: r.contas }; painelInicio.recAviso = ""; }
    else painelInicio.recAviso = (r && r.mensagem) || "Não consegui somar o recebido agora.";
  } catch (err) {
    painelInicio.recAviso = "Sem conexão com o servidor para somar o recebido.";
  }
  painelInicio.recCarregando = false;
  painelDesenhar();
}

function painelCarregar(forcar) {
  if (!painelInicio.dono) return;
  if (!forcar && Date.now() - painelInicio.carregadoEm < PAINEL_VALIDADE_MS) return;
  painelInicio.carregadoEm = Date.now();
  painelCarregarFinanceiro();
  painelCarregarNotas();
  painelCarregarFaturamento(false);
  painelCarregarRecebido();
}

// Chamado pelo carregarChamados quando a lista chega ("ok") ou quando não deu ("erro").
function painelChamadosChegaram(estado) {
  painelInicio.chamados = estado;
  painelDesenhar();
}

// Chamado pelo desenharInicio, quando a pessoa entra no sistema.
function painelIniciar(dono) {
  painelInicio.dono = dono;
  setTimeout(() => cobSinoVigiar(dono), 0); // depois: as variáveis das cobranças ficam mais abaixo no arquivo
  try {
    const guardado = JSON.parse(localStorage.getItem(CHAVE_PAINEL_FAT) || "null");
    if (dono && guardado && guardado.emissores) painelInicio.fat = guardado;
  } catch (e) {
    /* guardado ilegível: busca de novo */
  }
  painelDesenhar();
  painelCarregar(true);
}

// ---- contas feitas em cima dos dados ----

function painelDados() {
  const agora = agAgora();
  const hojeStr = agDataStr(agDia(agora));
  const diaDe = (c) => agDataStr(agDia(agDeIso(c.reservadoInicio)));
  const porHora = (a, b) => agDeIso(a.reservadoInicio) - agDeIso(b.reservadoInicio);
  const comData = chamadosComData.filter((c) => c.reservadoInicio && c.status !== "Cancelado");
  const emAndamento = atendimentosValidos();
  const idsEmAndamento = new Set(emAndamento.map((v) => v.chamadoId));
  const doDia = comData.filter((c) => diaDe(c) === hojeStr && !idsEmAndamento.has(c.id)).sort(porHora);
  const proximos = comData.filter((c) => diaDe(c) > hojeStr && c.status !== "Concluído").sort(porHora).slice(0, 3);
  const semData = chamadosSemData.filter((c) => c.status !== "Cancelado" && c.status !== "Concluído").length;

  // Contas: as listas do Financeiro quando ele já foi aberto (mais novas); senão, a cópia do painel.
  const listaDespesas = financeiroCarregado ? despesas : painelInicio.despesas;
  const listaReceber = financeiroCarregado ? recebimentos : painelInicio.recebimentos;
  let contas = null;
  if (listaDespesas) {
    const hoje = hojeISO();
    const limite = new Date();
    limite.setDate(limite.getDate() + 7);
    const em7 = `${limite.getFullYear()}-${String(limite.getMonth() + 1).padStart(2, "0")}-${String(limite.getDate()).padStart(2, "0")}`;
    const venc = (d) => String(d.vencimento).slice(0, 10);
    const soma = (lista) => lista.reduce((s, d) => s + Number(d.valor || 0), 0);
    const abertas = listaDespesas.filter((d) => d.status !== "Pago" && d.vencimento);
    const vencidas = abertas.filter((d) => venc(d) < hoje);
    const deHoje = abertas.filter((d) => venc(d) === hoje);
    const semana = abertas.filter((d) => venc(d) > hoje && venc(d) <= em7);
    const pendentes = (listaReceber || []).filter((r) => r.status === "Pendente");
    contas = {
      vencidas, deHoje, semana,
      totalVencidas: soma(vencidas), totalHoje: soma(deHoje), totalSemana: soma(semana),
      proximas: [...vencidas, ...deHoje, ...semana].sort((a, b) => venc(a).localeCompare(venc(b))).slice(0, 5),
      receber: { total: soma(pendentes), quantas: pendentes.length, atrasadas: pendentes.filter(receitaAtrasada).length },
    };
  }

  // Faturamento: soma dos CNPJs por mês e a conta do limite de cada um.
  let fat = null;
  if (painelInicio.fat && painelInicio.fat.emissores) {
    const ano = Number(painelInicio.fat.ano);
    const hoje = new Date();
    const mesAtual = hoje.getFullYear() === ano ? hoje.getMonth() : 11;
    const emissores = Object.entries(painelInicio.fat.emissores).map(([nome, e]) => {
      const porMes = Array.isArray(e.porMes) ? e.porMes : Array(12).fill(0);
      const total = Number(e.total || 0);
      const limite = Number(e.limite || 0);
      // Ritmo: média dos três últimos meses fechados. O mês de hoje conta como se fosse chegar nessa média.
      const fechados = porMes.slice(Math.max(0, mesAtual - 3), mesAtual);
      const media = fechados.length ? fechados.reduce((s, v) => s + v, 0) / fechados.length : 0;
      const projecao = total + Math.max(0, media - porMes[mesAtual]) + media * (11 - mesAtual);
      const usado = limite > 0 ? total / limite : 0;
      return {
        nome, total, limite, porMes, usado, media, projecao,
        notasPorMes: Array.isArray(e.notasPorMes) ? e.notasPorMes : Array(12).fill(0),
        notas: Number(e.notas || 0), canceladas: Number(e.canceladas || 0),
        sobra: limite - total, sincronizadoEm: e.sincronizadoEm || "", erro: e.erro || "",
        nivel: usado >= 0.9 ? "perigo" : usado >= 0.7 ? "aviso" : "ok",
      };
    });
    const totais = PAINEL_MESES.map((_, m) => emissores.reduce((s, e) => s + Number(e.porMes[m] || 0), 0));
    fat = { ano, mesAtual, emissores, totais, totalAno: totais.reduce((s, v) => s + v, 0), ambiente: painelInicio.fat.ambiente || "" };
  }

  // Gráfico: o que contou no Recebido no mês, por CNPJ (29/11/2026). O medidor do MEI continua só com as notas.
  let rec = null;
  if (painelInicio.rec && painelInicio.rec.contas) {
    const ano = Number(painelInicio.rec.ano);
    const hoje = new Date();
    const mesAtual = hoje.getFullYear() === ano ? hoje.getMonth() : 11;
    const emissores = ["CNPJ 1", "CNPJ 2"].map((nome) => {
      const porMes = Array(12).fill(0), notasPorMes = Array(12).fill(0), tipos = Array(12).fill(null);
      for (const x of painelInicio.rec.contas[nome] || []) { porMes[x.mes - 1] = Number(x.valor || 0); notasPorMes[x.mes - 1] = Number(x.qtd || 0); tipos[x.mes - 1] = x.tipos || null; }
      return { nome, porMes, notasPorMes, tipos };
    });
    // Antes do A receber existir (começou em nov/2026) não há recebido: esses meses mostram as notas, em barra clara.
    let primeiro = PAINEL_MESES.findIndex((_, m) => emissores.some((e) => e.porMes[m]));
    if (primeiro < 0) primeiro = mesAtual;
    const soNotas = Array(12).fill(false);
    if (fat && fat.ano === ano) {
      for (let m = 0; m < primeiro; m++) {
        emissores.forEach((e) => {
          const n = fat.emissores.find((x) => x.nome === e.nome);
          if (n) {
            e.porMes[m] = Number(n.porMes[m] || 0); e.notasPorMes[m] = Number(n.notasPorMes[m] || 0);
            e.tipos[m] = { notas: { valor: e.porMes[m], qtd: e.notasPorMes[m] } }; // meses sem A receber contam como Notas no filtro
          }
        });
        soNotas[m] = emissores.some((e) => e.porMes[m]);
      }
    }
    const totais = PAINEL_MESES.map((_, m) => emissores.reduce((s, e) => s + e.porMes[m], 0));
    rec = { ano, mesAtual, emissores, totais, soNotas, totalAno: totais.reduce((s, v) => s + v, 0) };
  }

  const notas = painelInicio.notas ? painelInicio.notas.filter((n) => n.status === "Emitida" || n.status === "Cancelada") : null;
  return { hojeStr, doDia, proximos, semData, emAndamento, contas, fat, rec, notas };
}

// Só mexe na tela quando o conteúdo do cartão mudou: redesenhar igual reiniciaria as animações à toa.
function painelPor(id, html) {
  const el = document.getElementById(id);
  if (!el || el.dataset.conteudo === html) return false;
  el.dataset.conteudo = html;
  el.innerHTML = html;
  return true;
}

const painelCab = (icone, titulo, extra) =>
  `<header class="painel-cab"><span class="painel-ic">${painelSvg(icone)}</span><h2>${escapeHtml(titulo)}</h2>${extra || ""}</header>`;
const painelLink = (texto, pagina, aba) =>
  `<button type="button" class="painel-link" data-ir="${pagina}"${aba ? ` data-aba="${escapeHtml(aba)}"` : ""}>${escapeHtml(texto)}${painelSvg("seta")}</button>`;
const painelEsqueleto = (linhas) => `<div class="painel-esqueleto">${'<span class="esqueleto"></span>'.repeat(linhas)}</div>`;
const painelVazio = (icone, texto, extra) => `<div class="painel-vazio">${painelSvg(icone)}<p>${escapeHtml(texto)}</p>${extra || ""}</div>`;

// ---- números-chave ----

function painelDesenharKpis(d) {
  const kpi = (k) => `<button type="button" class="kpi${k.abre ? " kpi-abre" : ""}" style="--cor: ${k.cor}" data-ir="${k.ir}"${k.aba ? ` data-aba="${escapeHtml(k.aba)}"` : ""}${k.abre ? ` aria-expanded="${painelInicio.meiAberto ? "true" : "false"}" aria-controls="painel-mei" title="${painelInicio.meiAberto ? "Esconder" : "Ver"} o limite do MEI"` : ""}>
      ${k.abre ? `<span class="kpi-seta" aria-hidden="true">${painelSvg("seta")}</span>` : ""}<span class="kpi-rotulo">${escapeHtml(k.rotulo)}</span>
      ${k.html ? k.html : k.carregando ? '<span class="esqueleto kpi-esqueleto"></span>'
    : `<strong class="kpi-valor"${k.contar !== undefined ? ` data-contar="${k.contar}"${k.moeda ? ' data-moeda="1"' : ""}` : ""}>${
      k.moeda && k.contar !== undefined ? `<span class="kpi-moeda">R$</span><span class="kpi-num">${escapeHtml(painelNumero(k.contar))}</span>` : `<span class="kpi-num">${escapeHtml(k.valor)}</span>`}</strong>`}
      ${k.html ? "" : `<span class="kpi-nota${k.classe ? " " + k.classe : ""}">${escapeHtml(k.nota || "")}</span>`}
    </button>`;

  const pendentesHoje = d.doDia.filter((c) => c.status !== "Concluído").length + d.emAndamento.length;
  const itens = [{
    rotulo: "Chamados hoje", cor: "34, 211, 238", ir: "agenda",
    carregando: !painelInicio.chamados, valor: painelInicio.chamados === "erro" ? "—" : String(pendentesHoje),
    contar: painelInicio.chamados === "ok" ? pendentesHoje : undefined,
    nota: painelInicio.chamados === "erro" ? "não carregou" : d.emAndamento.length ? `${d.emAndamento.length} em atendimento agora`
      : d.semData ? `${d.semData} aguardando data` : "nenhum aguardando data",
  }];

  if (painelInicio.dono) {
    const c = d.contas;
    const aPagar = c ? c.totalVencidas + c.totalHoje + c.totalSemana : 0;
    itens.push({
      // O número grande é o que precisa ser pago já: as vencidas mais as que vencem até daqui a 7 dias.
      rotulo: "Contas a pagar", cor: "52, 211, 153", ir: "financeiro",
      carregando: !c && !painelInicio.finAviso, valor: c ? dinheiro(aPagar) : "—", contar: c ? aPagar : undefined, moeda: true,
      nota: !c ? painelInicio.finAviso || "" : [
        c.vencidas.length ? `${c.vencidas.length} vencida${c.vencidas.length > 1 ? "s" : ""}` : "",
        c.deHoje.length + c.semana.length ? `${c.deHoje.length + c.semana.length} até 7 dias` : "",
      ].filter(Boolean).join(" · ") || "nada vencendo",
      classe: c && c.vencidas.length ? "kpi-perigo" : "",
    });

    const f = d.fat;
    const semFat = !f && !painelInicio.fatCarregando;
    const notasMes = f ? f.emissores.reduce((s, e) => s + Number(e.notasPorMes[f.mesAtual] || 0), 0) : 0;
    itens.push({
      rotulo: f ? `Faturado em ${PAINEL_MESES_LONGOS[f.mesAtual].toLowerCase()}` : "Faturado no mês", cor: "129, 140, 248",
      ir: "documentos", aba: "#aba-doc-notas",
      carregando: !f && painelInicio.fatCarregando, valor: f ? dinheiro(f.totais[f.mesAtual]) : "—",
      contar: f ? f.totais[f.mesAtual] : undefined, moeda: true,
      nota: f ? `${notasMes} nota${notasMes === 1 ? "" : "s"} emitida${notasMes === 1 ? "" : "s"}` : semFat ? "veja o cartão do MEI" : "",
    });
    const e1 = f && f.emissores[0];
    // Com os dois CNPJs, o mesmo cartão mostra quanto cabe em cada um, lado a lado (pedido do dono, 23/11/2026).
    // A cor do cartão é a do CNPJ mais apertado.
    const NIVEL_COR = { perigo: "229, 72, 77", aviso: "245, 166, 35" };
    const nivelClasse = (e) => (e.nivel === "perigo" ? "kpi-perigo" : e.nivel === "aviso" ? "kpi-aviso" : "");
    if (f && f.emissores.length > 1) {
      const pior = f.emissores.find((e) => e.nivel === "perigo") || f.emissores.find((e) => e.nivel === "aviso");
      itens.push({
        rotulo: "Cabe no MEI", cor: pior ? NIVEL_COR[pior.nivel] : "52, 211, 153", ir: "inicio", abre: true,
        html: `<span class="kpi-mei">${f.emissores.slice(0, 2).map((e) => {
          const sobra = Math.max(0, e.sobra);
          return `<span class="kpi-mei-col">
            <span class="kpi-mei-nome">${escapeHtml(e.nome)}</span>
            <strong class="kpi-valor" data-contar="${sobra}" data-moeda="1"><span class="kpi-moeda">R$</span><span class="kpi-num">${escapeHtml(painelNumero(sobra))}</span></strong>
            <span class="kpi-nota ${nivelClasse(e)}">${Math.round(e.usado * 100)}% do limite usado</span>
          </span>`;
        }).join("")}</span>`,
      });
    } else itens.push({
      rotulo: e1 ? `Cabe no MEI · ${e1.nome}` : "Cabe no MEI", cor: e1 && e1.nivel === "perigo" ? "229, 72, 77" : e1 && e1.nivel === "aviso" ? "245, 166, 35" : "52, 211, 153",
      ir: "inicio", abre: true,
      carregando: !f && painelInicio.fatCarregando, valor: e1 ? dinheiro(Math.max(0, e1.sobra)) : "—",
      contar: e1 ? Math.max(0, e1.sobra) : undefined, moeda: true,
      nota: e1 ? `${Math.round(e1.usado * 100)}% do limite usado` : semFat ? "veja o cartão do MEI" : "",
      classe: e1 && e1.nivel === "perigo" ? "kpi-perigo" : e1 && e1.nivel === "aviso" ? "kpi-aviso" : "",
    });
  }

  if (painelPor("painel-kpis", itens.map(kpi).join(""))) painelAnimarNumeros(document.getElementById("painel-kpis"));
  // O mesmo cartão "Cabe no MEI" também no Financeiro (31/12/2026, dono).
  const mei = itens.find((i) => i.abre);
  const finMei = mei ? kpi(mei).replace('aria-controls="painel-mei"', 'aria-controls="fin-mei"')
    .replace(/aria-expanded="\w+"/, `aria-expanded="${painelInicio.finMeiAberto}"`).replace(/title="(Ver|Esconder) /, `title="${painelInicio.finMeiAberto ? "Esconder" : "Ver"} `) : "";
  if (painelPor("fin-mei-cartao", finMei)) painelAnimarNumeros(document.getElementById("fin-mei-cartao"));
}

// Os números sobem de zero até o valor (meio segundo). O texto final já está na tela antes: se o aparelho
// pediu menos movimento, ou a aba não está à vista, nada se mexe e o valor certo continua lá.
function painelAnimarNumeros(raiz) {
  if (document.visibilityState !== "visible" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  raiz.querySelectorAll("[data-contar]").forEach((el) => {
    const alvo = Number(el.dataset.contar);
    if (!isFinite(alvo) || alvo <= 0) return;
    const num = el.querySelector(".kpi-num");
    if (!num) return;
    const final = num.textContent;
    const moeda = el.dataset.moeda === "1";
    const inicio = performance.now();
    const passo = (agora) => {
      const p = Math.min(1, (agora - inicio) / 600);
      const v = alvo * (1 - Math.pow(1 - p, 3));
      num.textContent = p >= 1 ? final : moeda ? painelNumero(v) : String(Math.round(v));
      if (p < 1) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  });
}

// ---- hoje na agenda ----

function painelDesenharHoje(d) {
  let corpo;
  if (!painelInicio.chamados) corpo = painelEsqueleto(3);
  else if (painelInicio.chamados === "erro") corpo = painelVazio("agenda", "Não consegui carregar os chamados. O servidor está ligado?");
  else {
    const linhas = [];
    d.emAndamento.forEach((v) => {
      const c = chamadoPorId(v.chamadoId);
      if (!c) return;
      linhas.push(`<li class="hoje-item hoje-andamento" data-ir="atendimento" tabindex="0" role="button">
          <span class="hoje-hora">agora</span>
          <div class="hoje-texto"><strong>#${escapeHtml(String(c.numero))} ${escapeHtml(c.clienteNome || "Sem nome")}</strong>
            <span>Em atendimento há <span data-tempo-desde="${escapeHtml(v.inicioReal || "")}">${escapeHtml(tempoDecorrido(v.inicioReal))}</span></span></div>
          <span class="chamado-status-badge chamado-status-andamento">Em andamento</span>
        </li>`);
    });
    d.doDia.forEach((c) => {
      linhas.push(`<li class="hoje-item${c.status === "Concluído" ? " hoje-feito" : ""}" data-chamado="${escapeHtml(c.id)}" tabindex="0" role="button">
          <span class="hoje-hora">${escapeHtml(agHoraStr(agDeIso(c.reservadoInicio)))}</span>
          <div class="hoje-texto"><strong>#${escapeHtml(String(c.numero))} ${escapeHtml(c.clienteNome || "Sem nome")}</strong>
            <span>${escapeHtml(c.enderecoCopia || c.descricaoSolicitacao || "")}</span></div>
          <span class="chamado-status-badge ${statusClasseChamado(c.status)}">${escapeHtml(c.status)}</span>
          ${podeIniciarAtendimento(c) ? `<button type="button" class="hoje-iniciar" data-iniciar="${escapeHtml(c.id)}">▶ Iniciar</button>` : ""}
        </li>`);
    });
    corpo = linhas.length ? `<ul class="hoje-lista">${linhas.join("")}</ul>`
      : painelVazio("certo", "Nenhum chamado marcado para hoje.", '<button type="button" class="botao-secundario painel-vazio-botao" data-acao="novo-chamado">+ Novo chamado</button>');
    const rodape = [];
    if (d.proximos.length) {
      rodape.push(`<div class="hoje-proximos"><span class="painel-sub">Próximos</span>${d.proximos.map((c) => {
        const ini = agDeIso(c.reservadoInicio);
        return `<button type="button" class="hoje-prox" data-chamado="${escapeHtml(c.id)}"><b>${escapeHtml(agFmt(ini, { weekday: "short", day: "2-digit", month: "2-digit" }))} · ${escapeHtml(agHoraStr(ini))}</b> #${escapeHtml(String(c.numero))} ${escapeHtml(c.clienteNome || "Sem nome")}</button>`;
      }).join("")}</div>`);
    }
    if (d.semData) rodape.push(`<button type="button" class="painel-link painel-link-solto" data-ir="agenda">${d.semData} chamado${d.semData > 1 ? "s" : ""} aguardando data${painelSvg("seta")}</button>`);
    corpo += rodape.join("");
  }
  painelPor("painel-hoje", painelCab("agenda", "Hoje na agenda", painelLink("Ver agenda", "agenda")) + corpo);
}

// ---- limite do MEI ----

function painelTextoDoRitmo(e) {
  if (!(e.media > 0)) return "Ainda sem histórico para estimar o fim do ano.";
  const redondo = dinheiro(Math.round(e.projecao / 100) * 100).replace(/,00$/, "");
  if (e.projecao > e.limite) return `No ritmo dos últimos meses, fecha o ano em ≈ ${redondo}: acima do limite.`;
  if (e.projecao > e.limite * 0.9) return `No ritmo dos últimos meses, fecha o ano em ≈ ${redondo}: bem perto do limite.`;
  return `No ritmo dos últimos meses, fecha o ano em ≈ ${redondo}.`;
}

function painelDesenharMei(d) {
  const f = d.fat;
  let corpo;
  if (!f) {
    corpo = painelInicio.fatCarregando ? painelEsqueleto(3)
      : painelVazio("medidor", painelInicio.fatAviso || "Ainda não somei o faturamento do ano.",
        '<button type="button" class="botao-secundario painel-vazio-botao" data-fat-atualizar>Tentar agora</button>');
  } else {
    const C = 2 * Math.PI * 50;
    const selo = { ok: "dentro do limite", aviso: "atenção", perigo: "no limite" };
    corpo = '<div class="mei-itens">' + f.emissores.map((e) => {
      const pct = Math.round(e.usado * 100);
      return `<div class="mei-item mei-${e.nivel}">
          <svg class="mei-anel" viewBox="0 0 120 120" role="img" aria-label="${pct}% do limite usado">
            <circle class="mei-trilho" cx="60" cy="60" r="50"/>
            <circle class="mei-arco" cx="60" cy="60" r="50" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${(C * (1 - Math.min(1, e.usado))).toFixed(2)}" transform="rotate(-90 60 60)"/>
            <text x="60" y="60" class="mei-pct">${pct}%</text><text x="60" y="78" class="mei-pct-rotulo">usado</text>
          </svg>
          <div class="mei-dados">
            <div class="mei-nome"><span class="mei-nome-texto">${escapeHtml(e.nome)}</span><span class="mei-selo">${selo[e.nivel]}</span></div>
            <div class="mei-usado"><strong>${escapeHtml(dinheiro(e.total))}</strong> de ${escapeHtml(dinheiro(e.limite).replace(/,00$/, ""))}</div>
            <div class="mei-cabe">${e.sobra >= 0 ? `Cabem <strong>${escapeHtml(dinheiro(e.sobra))}</strong> até dezembro` : `Passou <strong>${escapeHtml(dinheiro(-e.sobra))}</strong> do limite`}</div>
            <div class="mei-ritmo">${escapeHtml(painelTextoDoRitmo(e))}</div>
          </div>
        </div>`;
    }).join("") + "</div>";
    const notas = f.emissores.reduce((s, e) => s + e.notas, 0);
    const canceladas = f.emissores.reduce((s, e) => s + e.canceladas, 0);
    const quando = f.emissores.map((e) => e.sincronizadoEm).filter(Boolean).sort()[0] || "";
    const erro = painelInicio.fatAviso || (f.emissores.find((e) => e.erro) || {}).erro || "";
    corpo += `<footer class="painel-rodape">
        <span>${notas} nota${notas === 1 ? "" : "s"} em ${f.ano}${canceladas ? ` · ${canceladas} cancelada${canceladas > 1 ? "s" : ""} (não conta${canceladas > 1 ? "m" : ""})` : ""}${quando ? ` · lido no governo ${escapeHtml(painelHa(quando))}` : ""}${f.ambiente === "restrita" ? " · AMBIENTE DE TESTES" : ""}</span>
        <button type="button" class="painel-atualizar${painelInicio.fatCarregando ? " girando" : ""}" data-fat-atualizar title="Ler de novo no governo"${painelInicio.fatCarregando ? " disabled" : ""}>${painelSvg("atualizar")}Atualizar</button>
      </footer>${erro ? `<p class="painel-aviso">${escapeHtml(erro)}</p>` : ""}`;
  }
  const html = painelCab("medidor", "Limite do MEI", (f ? `<span class="painel-etiqueta">${f.ano}</span>` : "")
    + '<button type="button" class="painel-fechar" data-mei-fechar title="Esconder o limite do MEI" aria-label="Esconder o limite do MEI">×</button>') + corpo;
  painelPor("painel-mei", html);
  painelPor("fin-mei", html);
}

// ---- faturamento por mês ----

function painelDesenharFat(d) {
  // Desde 29/11/2026 (dono): soma o que conta no "Recebido no mês" (notas, recibos, avulsos e o que ele marcou que conta).
  const f = d.rec;
  let corpo;
  if (!f) corpo = painelInicio.recCarregando || !painelInicio.recAviso ? painelEsqueleto(4) : painelVazio("barras", painelInicio.recAviso);
  else {
    // Filtro (29/11/2026, dono): Tudo ou qualquer mistura de Notas / Recibos / Avulsos; a cor por CNPJ continua.
    const tipos = painelInicio.fatTipos;
    const parte = (e, m) => {
      if (!tipos.length) return { valor: e.porMes[m], qtd: e.notasPorMes[m] };
      const t = (e.tipos && e.tipos[m]) || {};
      return tipos.reduce((a, k) => ({ valor: a.valor + Number((t[k] && t[k].valor) || 0), qtd: a.qtd + Number((t[k] && t[k].qtd) || 0) }), { valor: 0, qtd: 0 });
    };
    const val = f.emissores.map((e) => PAINEL_MESES.map((_, m) => parte(e, m)));
    const totais = PAINEL_MESES.map((_, m) => val.reduce((s, v) => s + v[m].valor, 0));
    const totalAno = totais.reduce((s, v) => s + v, 0);
    const maior = Math.max(...totais, 1);
    const sel = painelInicio.fatMes >= 0 ? painelInicio.fatMes : f.mesAtual;
    const colunas = totais.map((total, m) => `<button type="button" class="fat-col${f.soNotas[m] ? " fat-so-notas" : ""}${m === f.mesAtual ? " fat-atual" : ""}${m === sel ? " fat-sel" : ""}${m > f.mesAtual ? " fat-futuro" : ""}" data-fat-mes="${m}" aria-label="${PAINEL_MESES_LONGOS[m]}: ${escapeHtml(dinheiro(total))}">
          <span class="fat-area"><span class="fat-valor">${total ? escapeHtml(painelMilhar(total)) : ""}</span><span class="fat-pilha" style="height: ${total ? Math.max(3, (total / maior) * 86).toFixed(1) : 0}%">${
  f.emissores.map((e, i) => (val[i][m].valor ? `<i class="fat-b${i + 1}" style="flex-grow: ${val[i][m].valor}"></i>` : "")).join("")}</span></span>
          <span class="fat-mes">${PAINEL_MESES[m]}</span>
        </button>`).join("");
    const palavra = f.soNotas[sel] ? ["nota", "notas"] : ["recebimento", "recebimentos"];
    const partes = f.emissores.map((e, i) => ({ e, v: val[i][sel] })).filter((x) => x.v.valor).map((x) => `${x.e.nome} ${dinheiro(x.v.valor)} (${x.v.qtd} ${palavra[x.v.qtd === 1 ? 0 : 1]})`);
    if (f.soNotas[sel] && totais[sel]) partes.push("antes do A receber: só notas");
    const mesesContados = f.mesAtual + 1;
    const mostraClaro = f.soNotas.some((v, m) => v && totais[m]);
    const chips = [["todos", "Tudo"], ["notas", "Notas"], ["recibos", "Recibos"], ["avulsos", "Avulsos"]].map(([k, nome]) => {
      const on = k === "todos" ? !tipos.length : tipos.includes(k);
      return `<button type="button" class="fat-filtro${on ? " ativo" : ""}" data-fat-tipo="${k}" aria-pressed="${on}">${nome}</button>`;
    }).join("");
    corpo = `<div class="fat-filtros" role="group" aria-label="Filtrar por tipo de recebimento">${chips}</div>
      <div class="fat-barras">${colunas}</div>
      <p class="fat-detalhe"><strong>${PAINEL_MESES_LONGOS[sel]}: ${escapeHtml(dinheiro(totais[sel]))}</strong>${partes.length ? ` · ${escapeHtml(partes.join(" · "))}` : sel > f.mesAtual ? " · ainda não chegou" : " · nada recebido"}</p>
      <footer class="painel-rodape"><span class="fat-legenda">${f.emissores.map((e, i) => `<i class="fat-b${i + 1}"></i>${escapeHtml(e.nome)}`).join("")}${mostraClaro ? '<span class="fat-claro">barra clara = só notas (antes do A receber)</span>' : ""}</span>
        <span>Total de ${f.ano}: <strong>${escapeHtml(dinheiro(totalAno))}</strong> · média de ${escapeHtml(dinheiro(totalAno / mesesContados))} por mês</span></footer>`;
  }
  painelPor("painel-fat", painelCab("barras", "Faturamento por mês", f ? '<span class="painel-etiqueta">recebido no mês</span>' : "") + corpo);
}

// ---- contas a pagar ----

function painelDesenharContas(d) {
  const c = d.contas;
  let corpo;
  if (!c) corpo = painelInicio.finAviso ? painelVazio("contas", painelInicio.finAviso) : painelEsqueleto(3);
  else {
    const num = (n, rotulo, total, classe) => `<div class="contas-num${classe && n ? " " + classe : ""}"><strong>${n}</strong><span>${rotulo}</span><small>${n ? escapeHtml(dinheiro(total)) : "—"}</small></div>`;
    corpo = `<div class="contas-resumo">${num(c.vencidas.length, c.vencidas.length === 1 ? "vencida" : "vencidas", c.totalVencidas, "contas-perigo")}${
      num(c.deHoje.length, "vence hoje", c.totalHoje, "contas-aviso")}${num(c.semana.length, "em 7 dias", c.totalSemana, "")}</div>`;
    const hoje = hojeISO();
    corpo += c.proximas.length
      ? `<ul class="contas-lista">${c.proximas.map((x) => {
        const v = String(x.vencimento).slice(0, 10);
        return `<li><span class="contas-data${v < hoje ? " contas-vencida" : v === hoje ? " contas-hoje" : ""}">${escapeHtml(dataBonita(v).slice(0, 5))}</span><span class="contas-desc">${escapeHtml(x.descricao || "Conta sem descrição")}</span><strong>${escapeHtml(dinheiro(x.valor))}</strong></li>`;
      }).join("")}</ul>`
      : painelVazio("certo", "Nada vencido nem vencendo nos próximos 7 dias.");
    if (c.receber.quantas) {
      corpo += `<p class="contas-receber">A receber: <strong>${escapeHtml(dinheiro(c.receber.total))}</strong> em ${c.receber.quantas} conta${c.receber.quantas > 1 ? "s" : ""}${
        c.receber.atrasadas ? ` · <span class="contas-atraso">${c.receber.atrasadas} atrasada${c.receber.atrasadas > 1 ? "s" : ""}</span>` : ""}</p>`;
    }
  }
  painelPor("painel-contas", painelCab("contas", "Contas a pagar", "") + corpo);
}

// ---- últimas notas ----

function painelDesenharNotas(d) {
  let corpo;
  if (!d.notas) corpo = painelInicio.notasAviso ? painelVazio("nota", painelInicio.notasAviso) : painelEsqueleto(3);
  else if (!d.notas.length) corpo = painelVazio("nota", "Nenhuma nota emitida pelo sistema ainda.", '<button type="button" class="botao-secundario painel-vazio-botao" data-acao="emitir-nota">Emitir a primeira</button>');
  else {
    corpo = `<ul class="pn-lista">${d.notas.slice(0, 5).map((n) => {
      const cancelada = n.status === "Cancelada";
      const pdf = n.pdf && n.pdf.url ? n.pdf.url : "";
      return `<li class="pn-item${cancelada ? " pn-cancelada" : ""}">
          <span class="pn-num">nº ${escapeHtml(String(n.numeroNota || "?"))}</span>
          <span class="pn-quem"><b>${escapeHtml(n.tomadorNome || "Sem nome")}</b><small>${escapeHtml([nfData(n.competencia), n.emissor].filter(Boolean).join(" · "))}</small></span>
          ${cancelada ? `<span class="nf-selo nf-selo-cancelada">${NF_ICONE_CANCELADA}Cancelada</span>` : ""}
          <strong class="pn-valor">${escapeHtml(nfReais(Number(n.valor || 0)))}</strong>
          ${pdf ? `<button type="button" class="pn-pdf" data-pdf="${escapeHtml(pdf)}" title="Ver o PDF da nota">PDF</button>` : ""}
        </li>`;
    }).join("")}</ul>`;
  }
  painelPor("painel-notas", painelCab("nota", "Últimas notas fiscais", painelLink("Ver notas", "documentos", "#aba-doc-notas")) + corpo);
}

// ---- selos do menu ----

function painelSelosDoMenu(d) {
  const selo = (id, n) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = n ? String(n) : "";
    el.classList.toggle("hidden", !n);
  };
  selo("menu-agenda-contagem", painelInicio.chamados === "ok" ? d.doDia.filter((c) => c.status !== "Concluído").length : 0);
  selo("menu-financeiro-contagem", d.contas ? d.contas.vencidas.length : 0);
}

function painelDesenhar() {
  if (!document.getElementById("painel-kpis")) return;
  const dono = painelInicio.dono;
  document.querySelectorAll("#page-inicio [data-so-dono]").forEach((b) => b.classList.toggle("hidden", !dono));
  // Quem não tem acesso total não recebe os cartões de dinheiro e de notas (o servidor também não entrega).
  ["painel-contas", "painel-fat", "painel-notas"].forEach((id) => document.getElementById(id).classList.toggle("hidden", !dono));
  // O Limite do MEI só aparece quando o dono toca no cartão "Cabe no MEI".
  document.getElementById("painel-mei").classList.toggle("hidden", !dono || !painelInicio.meiAberto);
  document.getElementById("fin-mei").classList.toggle("hidden", !dono || !painelInicio.finMeiAberto);
  document.getElementById("fin-mei-bloco").classList.toggle("hidden", !dono);
  const d = painelDados();
  painelDesenharKpis(d);
  painelDesenharHoje(d);
  if (dono) {
    painelDesenharMei(d);
    painelDesenharContas(d);
    painelDesenharFat(d);
    painelDesenharNotas(d);
  }
  painelSelosDoMenu(d);
}

// ---- toques dentro do Início ----

const paginaInicio = document.getElementById("page-inicio");

function painelAbrirChamado(id) {
  const c = chamadoPorId(id);
  if (!c) return;
  if (painelIr("agenda")) agendaPularPara(c);
}

paginaInicio.addEventListener("click", (evento) => {
  const alvo = (seletor) => evento.target.closest && evento.target.closest(seletor);
  const iniciar = alvo("[data-iniciar]");
  if (iniciar) {
    const c = chamadoPorId(iniciar.dataset.iniciar);
    if (c) iniciarAtendimento(c);
    return;
  }
  const pdf = alvo("[data-pdf]");
  if (pdf) return void abrirPdfEmNovaAba(pdf.dataset.pdf);
  if (alvo("[data-fat-atualizar]")) { painelCarregarRecebido(); return void painelCarregarFaturamento(true); }
  const tipoFat = alvo("[data-fat-tipo]");
  if (tipoFat) {
    // "Tudo" limpa; os outros ligam/desligam cada um; os três ligados (ou nenhum) = Tudo (29/11/2026).
    const k = tipoFat.dataset.fatTipo;
    let t = k === "todos" ? [] : painelInicio.fatTipos.includes(k) ? painelInicio.fatTipos.filter((x) => x !== k) : [...painelInicio.fatTipos, k];
    // Os três juntos só viram "Tudo" quando o ano não tem "outros" (transferência que contou, lançado à mão); senão o
    // "Tudo" somaria mais do que os três marcados (30/11/2026).
    const temOutros = JSON.stringify((painelInicio.rec && painelInicio.rec.contas) || []).includes('"outros":');
    if (t.length >= 3 && !temOutros) t = [];
    painelInicio.fatTipos = t;
    return void painelDesenhar();
  }
  const mes = alvo("[data-fat-mes]");
  if (mes) {
    painelInicio.fatMes = Number(mes.dataset.fatMes);
    return void painelDesenhar();
  }
  const acao = alvo("[data-acao]");
  if (acao) return void painelAcao(acao.dataset.acao);
  const chamado = alvo("[data-chamado]");
  if (chamado) return void painelAbrirChamado(chamado.dataset.chamado);
  const ir = alvo("[data-ir]");
  if (alvo("[data-mei-fechar]")) return void painelAlternarMei(false);
  if (ir && ir.dataset.ir !== "inicio") painelIr(ir.dataset.ir, ir.dataset.aba || "");
  else if (ir) painelAlternarMei(!painelInicio.meiAberto);
});

// "Cabe no MEI" abre e fecha o Limite do MEI logo abaixo dos números-chave (pedido do dono, 23/11/2026).
function painelAlternarMei(abrir) {
  painelInicio.meiAberto = abrir;
  // Sem redesenhar o painel todo: os números de cima não podem "contar de novo" a cada toque.
  painelMostrarMei("painel-mei", "#painel-kpis", abrir);
}

// No Financeiro o limite tem o seu próprio abre e fecha: começa aberto e não mexe no do Início (31/12/2026, dono).
function painelAlternarFinMei(abrir) {
  painelInicio.finMeiAberto = abrir;
  painelMostrarMei("fin-mei", "#fin-mei-cartao", abrir);
}

function painelMostrarMei(id, cartoes, abrir) {
  document.getElementById(id).classList.toggle("hidden", !abrir || !painelInicio.dono);
  document.querySelectorAll(cartoes + " .kpi-abre").forEach((k) => {
    k.setAttribute("aria-expanded", abrir ? "true" : "false");
    k.title = (abrir ? "Esconder" : "Ver") + " o limite do MEI";
  });
  if (abrir) document.getElementById(id).scrollIntoView({ behavior: "smooth", block: "nearest" });
  else { const k = document.querySelector(cartoes + " .kpi-abre"); if (k) k.focus({ preventScroll: true }); }
}

// Toques na cópia do "Cabe no MEI" do Financeiro: abrir, fechar, atualizar e "Tentar agora", como no Início.
document.getElementById("fin-mei-bloco").addEventListener("click", (evento) => {
  const alvo = (seletor) => evento.target.closest && evento.target.closest(seletor);
  if (alvo("[data-fat-atualizar]")) { painelCarregarRecebido(); return void painelCarregarFaturamento(true); }
  if (alvo("[data-mei-fechar]")) return void painelAlternarFinMei(false);
  if (alvo(".kpi-abre")) painelAlternarFinMei(!painelInicio.finMeiAberto);
});
document.querySelector('.sidebar-item[data-page="financeiro"]').addEventListener("click", () => {
  painelDesenhar();
  painelCarregar(false);
});

// Linha da lista de hoje também abre pelo teclado (Enter), como um botão.
paginaInicio.addEventListener("keydown", (evento) => {
  if (evento.key !== "Enter" || !evento.target.matches || !evento.target.matches(".hoje-item")) return;
  evento.target.click();
});

// Voltar ao Início redesenha (o relógio andou) e busca de novo se o que está na tela já tem alguns minutos.
document.querySelector('.sidebar-item[data-page="inicio"]').addEventListener("click", () => {
  painelDesenhar();
  painelCarregar(false);
});

// Luz que acompanha o mouse nos cartões (só em computador): dá a sensação de que o cartão "responde".
if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
  paginaInicio.addEventListener("pointermove", (evento) => {
    const cartao = evento.target.closest && evento.target.closest(".kpi, .painel-cartao, .inicio-atalho, .painel-acao");
    if (!cartao) return;
    const r = cartao.getBoundingClientRect();
    cartao.style.setProperty("--mx", `${Math.round(evento.clientX - r.left)}px`);
    cartao.style.setProperty("--my", `${Math.round(evento.clientY - r.top)}px`);
  });
}

// Saudação com o nome de quem entrou, a data de hoje e atalhos para as telas mais usadas. Os atalhos só fazem
// o mesmo toque do menu (e da aba, quando há): nenhuma regra nova. Notas fiscais e Arquivos só aparecem para
// quem tem acesso total, igual às abas de Documentos. O painel com os dados do dia continua anotado para depois.
function desenharInicio(dono) {
  const hora = new Date().getHours();
  const saudacao = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
  const nome = sessao && sessao.usuario && String(sessao.usuario.nome || "").trim().split(/\s+/)[0];
  document.getElementById("inicio-sauda").textContent = nome ? `${saudacao}, ${nome.charAt(0).toUpperCase()}${nome.slice(1)}` : saudacao;
  document.getElementById("inicio-data").textContent = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  document.querySelectorAll(".inicio-atalho[data-so-dono]").forEach((b) => b.classList.toggle("hidden", !dono));
  painelIniciar(dono);
}

document.querySelectorAll(".inicio-atalho").forEach((botao) => {
  botao.addEventListener("click", () => {
    const item = document.querySelector(`.sidebar-item[data-page="${botao.dataset.atalho}"]`);
    if (!item) return;
    item.click();
    if (!botao.dataset.aba) return;
    // A aba (Notas fiscais, Arquivos) é tocada logo depois de a página aparecer.
    setTimeout(() => {
      const aba = document.getElementById(botao.dataset.aba);
      if (aba && !document.getElementById("page-documentos").classList.contains("hidden")) aba.click();
    }, 60);
  });
});
