// Agenda: relógio, conflitos, gravação com desfazer/refazer, arrastar e menu do chamado.

// ===================== Agenda: linha do tempo =====================
//
// Semana em colunas, de segunda a domingo.
//
// Tudo é contado no relógio de Brasília (-03:00), o mesmo fuso que o n8n
// grava no Airtable -- não no fuso do aparelho. "Parede" abaixo quer dizer
// justamente isso: o instante deslocado pro fuso fixo, pra poder usar
// getUTCHours()/etc. sem depender de onde o aparelho acha que está.

const AGENDA_FUSO_MIN = -180;
const MS_MIN = 60000, MS_HORA = 3600000, MS_DIA = 86400000;

const AGENDA_SNAP_MIN = 15;            // o encaixe pedido: 15 em 15 minutos
const AGENDA_DURACAO_PADRAO_MIN = 60;  // chamado sem duração nasce com 1h
const AGENDA_DIA_INICIO_H = 8;         // só pra SUGERIR horário livre
const AGENDA_DIA_FIM_H = 18;
const AGENDA_MARGEM_AUTO_PX = 70;      // perto da borda = rola sozinho
const AGENDA_AUTO_ESPERA_MAX_MS = 70;  // longe da borda: devagar
const AGENDA_AUTO_ESPERA_MIN_MS = 16;  // colado na borda: rápido
const AGENDA_ESPERA_TROCA_MS = 900;    // segurar em cima de outro bloco
const AGENDA_ESPERA_ZOOM_MS = 450;     // segurar em cima de um nível de zoom
const AGENDA_ARRASTE_MINIMO_PX = 4;    // menos que isso ainda é um clique
const AGENDA_HISTORICO_MAX = 60;

// ----- relógio de Brasília -----

function agParede(ms) { return ms + AGENDA_FUSO_MIN * MS_MIN; }
function agAgora() { return agParede(Date.now()); }
function agDeIso(iso) { return agParede(new Date(iso).getTime()); }
function agDia(parede) { return Math.floor(parede / MS_DIA) * MS_DIA; }
function agDataStr(parede) { return new Date(parede).toISOString().slice(0, 10); }
function agHoraStr(parede) {
  const d = new Date(parede);
  return String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
}
// Formata sempre em UTC de propósito: "parede" já é o horário de Brasília
// deslocado, então deixar o navegador aplicar o fuso dele de novo erraria.
function agFmt(parede, opcoes) {
  return new Date(parede).toLocaleDateString("pt-BR", Object.assign({ timeZone: "UTC" }, opcoes));
}
function agendaDuracaoTexto(ms) {
  const min = Math.max(0, Math.round(ms / MS_MIN));
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m}min`;
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

// ----- estado da tela -----

let agendaPosicionada = false;
let agArraste = null;
let agendaHistorico = [];
let agendaHistoricoPos = 0;
let agendaSemanaIni = 0;              // segunda-feira 00:00 (relógio de Brasília) da semana mostrada
let agendaFiltroPeriodo = "todos";    // fila da direita: "todos" | "hoje" | "semana" | "mes"
const agendaFiltroStatus = { confirmado: true, aguardando: true, andamento: true, concluido: true };

function agendaAlturaTela() { return Math.max(320, agendaSemanaEl.clientHeight || 520); }

// Encaixe: nas escalas com horário, de 15 em 15 minutos; nas escalas largas,
// no dia (o epoch começa numa borda de 15min, então o arredondamento é exato).
function agendaEncaixar(parede) {
  const passo = AGENDA_SNAP_MIN * MS_MIN;
  return Math.round(parede / passo) * passo;
}

// ----- janela de tempo desenhada -----

// Leva a tela pra um instante, deixando ele numa altura escolhida da janela
// (por padrão no meio). É o que faz o zoom "não perder o lugar".
function agendaIrPara(parede, ancoraPx) {
  agendaSemanaIrPara(parede, ancoraPx);
}

// ----- blocos -----

// Quem tem dia e hora na agenda conta como Agendado, mesmo que o status antigo seja "Aguardando" (02/12/2026): o laranja
// fica só na fila de chamados, sem horário.
function agendaClasseStatus(status, temHorario) {
  if (status === "Agendado" || (temHorario && status !== "Em andamento" && status !== "Concluído" && status !== "Cancelado")) return "confirmado";
  if (status === "Em andamento") return "andamento";
  if (status === "Concluído") return "concluido";
  return "aguardando";
}

// ----- conflito e sugestão -----

// Um dia sem horário exato não entra: ele ainda não reservou faixa nenhuma.
// Aguardando confirmação entra sim -- horário reservado é horário ocupado.
function agendaOcupados(excluir) {
  const fora = excluir || [];
  // Concluído libera o horário igual Cancelado (mesmo ele aparecendo na
  // Agenda, ver agendaDesenharItens) -- é o mesmo filtro que o backend já usa
  // pra achar quem está "ativo" (ver reagendar-chamado.json).
  return chamadosComData
    .filter((c) => c.reservadoInicio && c.reservadoFim
      && c.status !== "Cancelado" && c.status !== "Concluído" && !fora.includes(c.id))
    .map((c) => ({ c, ini: agDeIso(c.reservadoInicio), fim: agDeIso(c.reservadoFim) }));
}

// Encostado não é conflito: um termina 10:00 e o outro começa 10:00 pode.
function agendaConflitos(ini, fim, excluir) {
  return agendaOcupados(excluir).filter((o) => ini < o.fim && o.ini < fim);
}

// Primeira folga com a duração pedida, olhando a partir de um instante e
// andando dia a dia. Só sugere dentro do horário de trabalho -- é sugestão,
// marcar fora continua permitido.
function agendaProximoLivre(desde, duracaoMs, excluir) {
  const ocupados = agendaOcupados(excluir).sort((a, b) => a.ini - b.ini);
  const passo = AGENDA_SNAP_MIN * MS_MIN;
  for (let d = 0; d < 60; d++) {
    const dia = agDia(desde) + d * MS_DIA;
    const abre = dia + AGENDA_DIA_INICIO_H * MS_HORA;
    const fecha = dia + AGENDA_DIA_FIM_H * MS_HORA;
    let cursor = d === 0 ? Math.max(abre, Math.ceil(desde / passo) * passo) : abre;
    const doDia = ocupados.filter((o) => o.fim > dia && o.ini < dia + MS_DIA);
    for (const o of doDia) {
      if (o.ini - cursor >= duracaoMs) return { ini: cursor, fim: cursor + duracaoMs };
      if (o.fim > cursor) cursor = Math.ceil(o.fim / passo) * passo;
    }
    if (fecha - cursor >= duracaoMs) return { ini: cursor, fim: cursor + duracaoMs };
  }
  return null;
}

// ----- fim esticado que empurra os seguintes -----

function agendaPlanoVazio() { return { empurrados: [], sobrepostos: [], mapa: {} }; }

// O fim de um chamado é uma estimativa: quando o serviço atrasa e o fim estica
// por cima do próximo chamado, o próximo anda pra frente EXATAMENTE o tempo
// que foi invadido, mantendo a duração dele. Se isso invadir o seguinte, ele
// anda também, em cadeia, até achar folga. Quem já está "Em andamento" não
// anda (já está acontecendo): a cadeia passa por cima dele e a tela só avisa.
// Quem calcula é a tela; o servidor só confere o resultado final (modo "lote"
// do reagendar-chamado).
function agendaPlanoEmpurrao(c, novoFim) {
  const plano = agendaPlanoVazio();
  const ini = agDeIso(c.reservadoInicio);
  const depois = agendaOcupados([c.id]).filter((o) => o.ini >= ini).sort((x, y) => x.ini - y.ini);
  let corte = novoFim;
  for (const o of depois) {
    if (o.ini >= corte) break;
    if (o.c.status === "Em andamento") { plano.sobrepostos.push(o.c); continue; }
    const desloc = corte - o.ini;
    const item = { c: o.c, ini: o.ini + desloc, fim: o.fim + desloc, deslocMin: Math.round(desloc / MS_MIN) };
    plano.empurrados.push(item);
    plano.mapa[o.c.id] = item;
    corte = item.fim;
  }
  return plano;
}

// Solta a alça do fim de um chamado que não está concluído: grava o fim novo e,
// se der, os empurrados -- tudo de uma vez (ou nada), e dá pra desfazer tudo.
async function agendaAplicarFim(c, novoFim, plano) {
  if (plano.empurrados.length > 9) {
    agendaMostrarAviso("erro", "Isso empurraria mais de 9 chamados de uma vez. Mexa em menos horários.");
    return;
  }
  const alteracoes = [{
    chamado: c, antes: agendaEstado(c),
    depois: agendaEstadoDeIntervalo(agDeIso(c.reservadoInicio), novoFim, c.status),
  }];
  plano.empurrados.forEach((p) => alteracoes.push({
    chamado: p.c, antes: agendaEstado(p.c), depois: agendaEstadoDeIntervalo(p.ini, p.fim, p.c.status),
  }));
  const empurroes = plano.empurrados.map((p) => `#${p.c.numero} +${agendaDuracaoTexto(p.deslocMin * MS_MIN)}`);
  const descricao = `Chamado #${c.numero} termina às ${agHoraStr(novoFim)}` +
    (empurroes.length ? ` · empurrou ${empurroes.join(", ")}` : "");
  const ok = await agendaAplicar(alteracoes, descricao, undefined, {
    lote: true,
    motivo: empurroes.length ? `atraso do chamado #${c.numero}` : "",
  });
  if (ok && plano.sobrepostos.length) {
    agendaMostrarAviso("", `Ficou por cima de ${plano.sobrepostos.map((s) => `#${s.numero}`).join(", ")}, que já está em andamento e não dá pra empurrar.`);
  }
}

// ----- faixa de recado -----

function agendaEsconderAviso() {
  agendaAvisoEl.className = "agenda-aviso hidden";
  agendaAvisoEl.innerHTML = "";
}

function agendaMostrarAviso(tipo, texto, acoes) {
  agendaAvisoEl.className = `agenda-aviso ${tipo || ""}`;
  const span = document.createElement("span");
  span.textContent = texto;
  agendaAvisoEl.innerHTML = "";
  agendaAvisoEl.appendChild(span);
  (acoes || []).forEach((acao) => {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "botao-secundario";
    botao.textContent = acao.rotulo;
    botao.addEventListener("click", () => { agendaEsconderAviso(); acao.aoClicar(); });
    agendaAvisoEl.appendChild(botao);
  });
}

// ----- salvar de verdade (com volta atrás se o servidor recusar) -----

function agendaEstado(c) {
  return {
    reservadoInicio: c.reservadoInicio || "",
    reservadoFim: c.reservadoFim || "",
    status: c.status || "",
  };
}

function agendaEstadoDeIntervalo(ini, fim, status) {
  if (!ini) return { reservadoInicio: "", reservadoFim: "", status: "Aguardando confirmação de data" };
  const iso = (parede) => new Date(parede - AGENDA_FUSO_MIN * MS_MIN).toISOString();
  return {
    reservadoInicio: iso(ini),
    reservadoFim: fim ? iso(fim) : "",
    // Soltar na agenda já confirma a data (dono, 02/12/2026): só fica "Aguardando" quem está na fila, sem horário.
    status: fim ? (status && status !== "Aguardando confirmação de data" ? status : "Agendado") : "Aguardando confirmação de data",
  };
}

// Espelha o estado na memória da tela. O card muda de lista (fila <-> agenda)
// conforme ganha ou perde horário.
function agendaAplicarLocal(c, estado) {
  c.reservadoInicio = estado.reservadoInicio;
  c.reservadoFim = estado.reservadoFim;
  c.status = estado.status;

  const naComData = chamadosComData.indexOf(c);
  const naSemData = chamadosSemData.indexOf(c);
  if (c.reservadoInicio) {
    if (naSemData >= 0) chamadosSemData.splice(naSemData, 1);
    if (naComData < 0) chamadosComData.push(c);
    chamadosComData.sort((a, b) => new Date(a.reservadoInicio) - new Date(b.reservadoInicio));
  } else {
    if (naComData >= 0) chamadosComData.splice(naComData, 1);
    if (naSemData < 0) chamadosSemData.push(c);
    chamadosSemData.sort((a, b) => new Date(a.criadoEm) - new Date(b.criadoEm));
  }
}

// Vira o estado num pedido pro n8n. dataFim vai junto de propósito: sem ele,
// um serviço que atravessa a meia-noite viraria "fim antes do início".
function agendaPedidoDoEstado(c, estado) {
  if (!estado.reservadoInicio) return { chamadoId: c.id, desagendar: "true" };
  const ini = agDeIso(estado.reservadoInicio);
  if (!estado.reservadoFim) return { chamadoId: c.id, data: agDataStr(ini), semHorario: "true" };
  const fim = agDeIso(estado.reservadoFim);
  return {
    chamadoId: c.id,
    data: agDataStr(ini),
    dataFim: agDataStr(fim),
    reservadoInicio: agHoraStr(ini),
    reservadoFim: agHoraStr(fim),
    statusAgendamento: estado.status === "Agendado" ? "confirmado" : "aguardando",
  };
}

function agendaPedidoDaTroca(c, estado) {
  const p = agendaPedidoDoEstado(c, estado);
  if (p.desagendar) return { trocarComId: c.id, trocaDesagendar: "true" };
  const corpo = { trocarComId: c.id, trocaData: p.data };
  if (p.semHorario) { corpo.trocaSemHorario = "true"; return corpo; }
  corpo.trocaDataFim = p.dataFim;
  corpo.trocaInicio = p.reservadoInicio;
  corpo.trocaFim = p.reservadoFim;
  corpo.trocaStatus = p.statusAgendamento;
  return corpo;
}

// Coração da persistência: muda na tela na hora (pra não ficar lento), manda
// pro n8n e, se o servidor recusar, VOLTA tudo pro que era. Nunca fica
// mostrando que deu certo quando não deu.
// opcoes.lote: vários chamados de uma vez (fim esticado que empurra os
// seguintes, e o desfazer/refazer disso) -- o servidor confere o resultado
// final e grava tudo ou nada. Sem isso, é o caso de sempre: um chamado, ou dois
// numa troca.
async function agendaAplicar(alteracoes, descricao, registrar, opcoes) {
  const op = opcoes || {};
  alteracoes.forEach(({ chamado, depois }) => agendaAplicarLocal(chamado, depois));
  agendaRedesenhar();

  let corpo;
  if (op.lote) {
    corpo = {
      chamadoId: alteracoes[0].chamado.id,
      lote: JSON.stringify(alteracoes.map(({ chamado, depois }) => ({
        id: chamado.id, reservadoInicio: depois.reservadoInicio, reservadoFim: depois.reservadoFim,
      }))),
    };
    if (op.motivo) corpo.motivo = op.motivo;
  } else {
    corpo = agendaPedidoDoEstado(alteracoes[0].chamado, alteracoes[0].depois);
    if (alteracoes[1]) Object.assign(corpo, agendaPedidoDaTroca(alteracoes[1].chamado, alteracoes[1].depois));
  }

  let resposta;
  try {
    resposta = await pedirAoN8n("reagendar-chamado", corpo);
  } catch (err) {
    resposta = null;
  }

  if (!resposta || !resposta.ok) {
    alteracoes.forEach(({ chamado, antes }) => agendaAplicarLocal(chamado, antes));
    agendaRedesenhar();
    const acoes = [];
    if (resposta && resposta.sugestao && resposta.sugestao.inicioIso) {
      const s = resposta.sugestao;
      acoes.push({
        rotulo: `Usar ${agHoraStr(agDeIso(s.inicioIso))}`,
        aoClicar: () => agendaMover(alteracoes[0].chamado, agDeIso(s.inicioIso), agDeIso(s.fimIso)),
      });
    }
    agendaMostrarAviso("erro", (resposta && resposta.mensagem) || "Não consegui salvar — nada foi mudado.", acoes);
    return false;
  }

  if (registrar !== false) {
    agendaHistorico = agendaHistorico.slice(0, agendaHistoricoPos);
    agendaHistorico.push({ descricao, alteracoes, lote: Boolean(op.lote), motivo: op.motivo || "" });
    if (agendaHistorico.length > AGENDA_HISTORICO_MAX) agendaHistorico.shift();
    agendaHistoricoPos = agendaHistorico.length;
  }
  agendaAtualizarBotoesHistorico();
  agendaEsconderAviso();
  mostrarToast(descricao);
  return true;
}

function agendaMover(c, ini, fim) {
  return agendaAplicar(
    [{ chamado: c, antes: agendaEstado(c), depois: agendaEstadoDeIntervalo(ini, fim, c.status) }],
    `Chamado #${c.numero} agendado`
  );
}

// ----- desfazer / refazer -----

function agendaAtualizarBotoesHistorico() {
  agendaDesfazerBotao.disabled = agendaHistoricoPos === 0;
  agendaRefazerBotao.disabled = agendaHistoricoPos >= agendaHistorico.length;
}

async function agendaDesfazer() {
  if (agendaHistoricoPos === 0) return;
  const entrada = agendaHistorico[agendaHistoricoPos - 1];
  const inverso = entrada.alteracoes.map((a) => ({ chamado: a.chamado, antes: a.depois, depois: a.antes }));
  if (await agendaAplicar(inverso, `Desfeito: ${entrada.descricao}`, false, { lote: entrada.lote, motivo: entrada.motivo && `desfeito: ${entrada.motivo}` })) {
    agendaHistoricoPos--;
    agendaAtualizarBotoesHistorico();
  }
}

async function agendaRefazer() {
  if (agendaHistoricoPos >= agendaHistorico.length) return;
  const entrada = agendaHistorico[agendaHistoricoPos];
  if (await agendaAplicar(entrada.alteracoes, `Refeito: ${entrada.descricao}`, false, { lote: entrada.lote, motivo: entrada.motivo })) {
    agendaHistoricoPos++;
    agendaAtualizarBotoesHistorico();
  }
}

// ----- arrastar: um motor só pra tudo -----

function agendaAcharChamado(id) {
  return chamadosComData.find((c) => c.id === id) || chamadosSemData.find((c) => c.id === id) || null;
}

function agendaParedeDoPonteiro(clientY, deslocPx) {
  return agendaSemanaParede(clientY, deslocPx);
}

// Um novo início não pode cair no passado -- nem em outro dia, nem mais cedo
// hoje do que agora. A alça de baixo (só muda o fim) fica de fora: ela nunca
// move o início, então nunca cria um agendamento novo pra trás; é só editar a
// duração de um chamado que pode já estar no passado de antes desta regra
// existir, e isso continua permitido.
function agendaCalcularAlvo() {
  const a = agArraste;
  if (!a) return;
  const passo = AGENDA_SNAP_MIN * MS_MIN;
  const agora = agAgora();
  // Concluído é histórico: o horário dele é (quase sempre) do passado e pode
  // ser corrigido à vontade -- sem regra de passado, sem conflito, sem empurrar.
  const concl = a.chamado.status === "Concluído";
  a.plano = null;

  if (a.tipo === "base") {
    const fim = Math.max(a.iniOriginal + passo, agendaEncaixar(agendaParedeDoPonteiro(a.ponteiro.y, 0)));
    a.alvo = { ini: a.iniOriginal, fim, semHorario: false, noPassado: false };
    // Esticou por cima do próximo: ele (e os seguintes) andam pra frente.
    a.plano = !concl && fim > a.fimOriginal ? agendaPlanoEmpurrao(a.chamado, fim) : agendaPlanoVazio();
  } else if (a.tipo === "topo") {
    const ini = Math.min(a.fimOriginal - passo, agendaEncaixar(agendaParedeDoPonteiro(a.ponteiro.y, 0)));
    a.alvo = { ini, fim: a.fimOriginal, semHorario: false, noPassado: !concl && ini < agora };
  } else {
    const ini = agendaEncaixar(agendaParedeDoPonteiro(a.ponteiro.y, a.deslocPx));
    a.alvo = { ini, fim: ini + a.duracaoMin * MS_MIN, semHorario: false, noPassado: !concl && ini < agora };

  }

  // Esticar o fim não é conflito: vira empurrão (a.plano). Concluído nunca bate.
  a.conflitos = (a.alvo.semHorario || a.alvo.noPassado || concl || a.tipo === "base")
    ? [] : agendaConflitos(a.alvo.ini, a.alvo.fim, [a.chamado.id]);
}

function agendaComecarArraste(c, evento, tipo, deslocPx) {
  const ini = c.reservadoInicio ? agDeIso(c.reservadoInicio) : 0;
  const fim = c.reservadoFim ? agDeIso(c.reservadoFim) : 0;
  agArraste = {
    tipo, chamado: c,
    duracaoMin: ini && fim ? Math.round((fim - ini) / MS_MIN) : AGENDA_DURACAO_PADRAO_MIN,
    iniOriginal: ini, fimOriginal: fim,
    pegouEm: { x: evento.clientX, y: evento.clientY },
    ponteiro: { x: evento.clientX, y: evento.clientY },
    deslocPx: deslocPx || 0,
    ativo: false, alvo: null, conflitos: [],
    trocaAlvo: null, trocaDesde: 0, trocaPronta: false,
    zoomHover: null, zoomDesde: 0,
    sobreFila: false, autoTimer: null,
  };
  window.addEventListener("pointermove", agendaAoMover);
  window.addEventListener("pointerup", agendaAoSoltar);
  window.addEventListener("pointercancel", agendaCancelarArraste);
}

function agendaAtivarArraste() {
  const a = agArraste;
  a.ativo = true;
  agendaFecharMenu();
  agendaFantasmaEl.classList.remove("hidden");
  a.autoTimer = setTimeout(agendaPassoAuto, AGENDA_AUTO_ESPERA_MAX_MS);
  agendaMarcarCardsArrastando();
}

function agendaMarcarCardsArrastando() {
  agendaListaEl.querySelectorAll(".agenda-fila-card").forEach((el) => {
    el.classList.toggle("arrastando", Boolean(agArraste && agArraste.ativo && el.dataset.id === agArraste.chamado.id));
  });
}

function agendaAoMover(evento) {
  const a = agArraste;
  if (!a) return;
  a.ponteiro = { x: evento.clientX, y: evento.clientY };

  if (!a.ativo) {
    const dist = Math.abs(evento.clientX - a.pegouEm.x) + Math.abs(evento.clientY - a.pegouEm.y);
    if (dist < AGENDA_ARRASTE_MINIMO_PX) return;
    // Em andamento já está acontecendo: não muda de dia nem de início. Só o
    // FIM (que é uma estimativa) pode esticar ou encolher, pela alça de baixo.
    // Qualquer outro arrasto vira um clique normal (abre o menu, com "Abrir
    // atendimento").
    if (a.chamado.status === "Em andamento" && a.tipo !== "base") return;
    // Concluído só corrige horário com a escala que mostra horas; nas escalas
    // largas (semana/mês/ano) arrastar só escolheria um dia, e ele precisa de
    // horário exato.
    agendaAtivarArraste();
  }
  evento.preventDefault();
  agendaAvaliarAlvoSobPonteiro();
  agendaCalcularAlvo();
  agendaSemanaDesenhar();
  agendaDesenharFantasma();
}

// O que está debaixo do cursor decide o que "soltar" vai significar: a fila
// (tirar da agenda), um nível de zoom (trocar de escala sem largar o
// chamado) ou outro bloco (trocar horários).
//
// Precisa ser chamado TAMBÉM pelo tique do arrasto, não só pelo pointermove:
// as duas esperas abaixo são de segurar parado, e mouse parado não dispara
// pointermove nenhum -- sem o tique, a espera nunca completava.
// Devolve true quando alguma coisa mudou (pra evitar redesenho à toa).
function agendaAvaliarAlvoSobPonteiro() {
  const a = agArraste;
  if (!a || !a.ativo) return false;
  const antes = `${a.sobreFila}|${a.trocaAlvo}|${a.trocaPronta}`;

  const sob = document.elementFromPoint(a.ponteiro.x, a.ponteiro.y);
  const achar = (seletor) => (sob && sob.closest ? sob.closest(seletor) : null);

  // Concluído não volta pra fila: ele já aconteceu.
  // Chamado vindo da fila ("novo") também pode ser devolvido: soltar no painel só cancela, ele continua na fila.
  a.sobreFila = Boolean(achar(".agenda-painel")) && ((a.tipo === "mover" && a.chamado.status !== "Concluído") || a.tipo === "novo");
  agendaPainelEl.classList.toggle("alvo-solta", a.sobreFila);

  // Segurar o chamado em cima do botão "Agora" leva a linha do tempo pro
  // agora sem largar o chamado (13/11/2026); só uma vez por vez que passa por lá.
  const nivelEl = achar("#agenda-agora");
  document.querySelectorAll("#agenda-agora.alvo-arraste").forEach((el) => el.classList.remove("alvo-arraste"));
  if (nivelEl) {
    nivelEl.classList.add("alvo-arraste");
    const chave = "agora";
    if (a.zoomHover !== chave) {
      a.zoomHover = chave;
      a.zoomDesde = Date.now();
      a.zoomFeito = false;
    } else {
      if (!a.zoomFeito && Date.now() - a.zoomDesde > AGENDA_ESPERA_ZOOM_MS) {
        a.zoomFeito = true;
        agendaIrPara(agAgora(), agendaAlturaTela() * 0.35);
        return true;
      }
    }
  } else {
    a.zoomHover = null;
  }

  // "Ir para o dia" com o chamado na mão: segurar em cima do botão abre o calendário; segurar em cima de um dia leva a
  // agenda até ele (sem soltar o chamado); segurar nas setas ‹ › troca o mês. Sair do calendário fecha.
  const miniWrap = achar(".agenda-mini-wrap");
  a.miniSobre = Boolean(miniWrap);
  let miniMudou = false;
  if (miniWrap) {
    a.miniForaDesde = 0;
    const alvoMini = achar("[data-mini]") || achar("[data-dia]") || achar("#agenda-mini-abrir");
    const chaveMini = alvoMini ? (alvoMini.dataset.mini ? "m" + alvoMini.dataset.mini : alvoMini.dataset.dia ? "d" + alvoMini.dataset.dia : "botao") : "";
    const agoraMs = Date.now();
    if (a.miniChave !== chaveMini) { a.miniChave = chaveMini; a.miniDesde = agoraMs; a.miniUltimo = 0; }
    else if (chaveMini && agoraMs - (a.miniUltimo || a.miniDesde) > (a.miniUltimo ? 700 : 450)) {
      a.miniUltimo = agoraMs;
      if (chaveMini === "botao") {
        if (agendaMiniEl.classList.contains("hidden")) { agendaMiniAbrirFechar(true); a.miniAbertoPorArraste = true; miniMudou = true; }
      } else if (chaveMini[0] === "m") {
        const d = new Date(agendaMiniMes);
        agendaMiniMes = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + Number(alvoMini.dataset.mini), 1);
        agendaMiniDesenhar();
        miniMudou = true;
      } else {
        const dia = Number(alvoMini.dataset.dia);
        agendaIrPara(dia + 12 * MS_HORA);
        agendaMiniDesenhar();
        a.miniUltimo = agoraMs + 100000; // só uma vez por dia em que passa
        miniMudou = true;
      }
    }
  } else {
    a.miniChave = "";
    // Só fecha depois de ficar fora um tempinho: o caminho do botão até o calendário passa por um vão.
    if (a.miniAbertoPorArraste && !agendaMiniEl.classList.contains("hidden")) {
      if (!a.miniForaDesde) a.miniForaDesde = Date.now();
      else if (Date.now() - a.miniForaDesde > 900) { agendaMiniAbrirFechar(false); a.miniAbertoPorArraste = false; a.miniForaDesde = 0; miniMudou = true; }
    }
  }

  if (a.miniAbertoPorArraste && !agendaMiniEl.classList.contains("hidden")) a.miniSobre = true; // sem rolar a agenda no vão até o calendário

  // Trocar horários só depois de segurar de propósito quase um segundo em
  // cima do outro bloco -- passar por cima correndo não pode fazer nada.
  const blocoEl = achar(".agenda-bloco");
  const outroCandidato = blocoEl && blocoEl.dataset.id !== a.chamado.id ? blocoEl.dataset.id : null;
  // Trocar de lugar com um chamado em andamento o tiraria do horário dele; com
  // um concluído (histórico) não faz sentido, nem partindo dele.
  const outroChamado = outroCandidato ? agendaAcharChamado(outroCandidato) : null;
  const outroId = outroChamado && (outroChamado.status === "Em andamento" || outroChamado.status === "Concluído")
    ? null : outroCandidato;
  if (a.tipo === "mover" && a.chamado.status !== "Concluído" && a.iniOriginal && a.fimOriginal && outroId) {
    if (a.trocaAlvo !== outroId) { a.trocaAlvo = outroId; a.trocaDesde = Date.now(); }
    a.trocaPronta = Date.now() - a.trocaDesde > AGENDA_ESPERA_TROCA_MS;
  } else {
    a.trocaAlvo = null;
    a.trocaPronta = false;
  }

  return miniMudou || antes !== `${a.sobreFila}|${a.trocaAlvo}|${a.trocaPronta}`;
}

function agendaDesenharFantasma() {
  const a = agArraste;
  if (!a || !a.ativo) return;
  const c = a.chamado;
  let texto;
  if (a.sobreFila) texto = a.tipo === "novo" ? "Soltar aqui: devolver ao menu" : "Soltar aqui: tirar da agenda";
  else if (a.trocaPronta) texto = "Soltar aqui: trocar horários";
  else if (a.alvo && a.alvo.semHorario) {
    texto = `${agFmt(a.alvo.ini, { day: "2-digit", month: "2-digit", year: "numeric" })} · horário a definir`;
  } else if (a.alvo) {
    texto = `${agFmt(a.alvo.ini, { day: "2-digit", month: "2-digit" })} · ${agHoraStr(a.alvo.ini)} → ${agHoraStr(a.alvo.fim)}`;
  } else texto = "";

  agendaFantasmaEl.innerHTML = `<strong>${escapeHtml(c.clienteNome || "Sem nome")}</strong><br>${escapeHtml(texto)}`;
  agendaFantasmaEl.classList.toggle("conflito", a.conflitos.length > 0 && !a.trocaPronta && !a.sobreFila);
  agendaFantasmaEl.style.left = `${a.ponteiro.x + 16}px`;
  agendaFantasmaEl.style.top = `${a.ponteiro.y + 16}px`;
}

// Segurar o chamado perto da borda faz a linha do tempo andar sozinha: perto
// de baixo avança no tempo, perto de cima volta. Quanto mais colado na borda,
// mais rápido. Cadeia de setTimeout (não requestAnimationFrame) porque é o
// mesmo mecanismo que já funcionava aqui e é testável sem depender de frames.
function agendaPassoAuto() {
  const a = agArraste;
  if (!a || !a.ativo) return;
  agendaViraSemanaNoArraste(a); // AGENDA FUNCOES ROBSON: segurar na borda/setas vira a semana

  // Mouse parado em cima de um alvo também conta: ver agendaAvaliarAlvoSobPonteiro.
  const mudouAlvo = agendaAvaliarAlvoSobPonteiro();

  const rolagem = agendaSemanaEl;
  const r = rolagem.getBoundingClientRect();
  const y = a.ponteiro.y;
  let direcao = 0, proximidade = 0;
  // Em cima do botão "Agora" a tela fica parada no agora (sem rolar pela borda).
  if (a.zoomHover === "agora" || a.miniSobre) {
    // nada: direcao continua 0
  } else if (y < r.top + AGENDA_MARGEM_AUTO_PX && y > r.top - 200) {
    direcao = -1;
    proximidade = (r.top + AGENDA_MARGEM_AUTO_PX - y) / AGENDA_MARGEM_AUTO_PX;
  } else if (y > r.bottom - AGENDA_MARGEM_AUTO_PX && y < r.bottom + 200) {
    direcao = 1;
    proximidade = (y - (r.bottom - AGENDA_MARGEM_AUTO_PX)) / AGENDA_MARGEM_AUTO_PX;
  }

  if (!direcao) {
    if (mudouAlvo) { agendaCalcularAlvo(); agendaSemanaDesenhar(); agendaDesenharFantasma(); }
    a.autoTimer = setTimeout(agendaPassoAuto, AGENDA_AUTO_ESPERA_MAX_MS);
    return;
  }

  proximidade = Math.min(1, Math.max(0.05, proximidade));
  rolagem.scrollTop += direcao * (6 + proximidade * 36); // AGENDA FUNCOES ROBSON
  agendaCalcularAlvo();
  agendaSemanaDesenhar();
  agendaDesenharFantasma();

  const espera = AGENDA_AUTO_ESPERA_MAX_MS - proximidade * (AGENDA_AUTO_ESPERA_MAX_MS - AGENDA_AUTO_ESPERA_MIN_MS);
  a.autoTimer = setTimeout(agendaPassoAuto, espera);
}

// Todo jeito de sair do arrasto passa por aqui: senão sobra temporizador
// rodando sozinho depois que o chamado já foi solto.
function agendaLimparArraste() {
  const a = agArraste;
  agArraste = null;
  if (a && a.autoTimer) clearTimeout(a.autoTimer);
  agendaViraSemanaSinal(0); // AGENDA FUNCOES ROBSON: apaga o brilho das bordas/setas
  window.removeEventListener("pointermove", agendaAoMover);
  window.removeEventListener("pointerup", agendaAoSoltar);
  window.removeEventListener("pointercancel", agendaCancelarArraste);
  agendaFantasmaEl.classList.add("hidden");
  if (a && a.miniAbertoPorArraste && !agendaMiniEl.classList.contains("hidden")) agendaMiniAbrirFechar(false);
  agendaPainelEl.classList.remove("alvo-solta");
  document.querySelectorAll("#agenda-agora.alvo-arraste").forEach((el) => el.classList.remove("alvo-arraste"));
  agendaMarcarCardsArrastando();
  return a;
}

function agendaCancelarArraste() {
  agendaLimparArraste();
  agendaSemanaDesenhar();
}

async function agendaAoSoltar(evento) {
  const a = agendaLimparArraste();
  if (!a) return;

  // Não chegou a virar arrasto: foi um clique. Abre o menu do chamado.
  if (!a.ativo) {
    agendaAbrirMenu(a.chamado, evento.clientX, evento.clientY);
    return;
  }
  agendaSemanaDesenhar();

  const c = a.chamado;

  if (a.sobreFila && a.tipo === "novo") return; // devolvido ao menu: nada muda
  if (a.sobreFila) {
    await agendaAplicar(
      [{ chamado: c, antes: agendaEstado(c), depois: agendaEstadoDeIntervalo(0) }],
      `Chamado #${c.numero} voltou pra fila`
    );
    return;
  }

  if (a.trocaPronta && a.trocaAlvo) {
    const outro = agendaAcharChamado(a.trocaAlvo);
    if (outro) agendaPerguntarTroca(c, outro);
    return;
  }

  if (!a.alvo) return;

  // Esticar/encolher o fim de quem não está concluído: grava o fim e empurra os
  // seguintes que ele invadir (tudo de uma vez, com um desfazer só).
  if (a.tipo === "base" && c.status !== "Concluído") {
    if (a.alvo.fim === a.fimOriginal) return; // soltou onde estava
    await agendaAplicarFim(c, a.alvo.fim, a.plano || agendaPlanoVazio());
    return;
  }

  if (a.alvo.noPassado) {
    agendaMostrarAviso("erro", a.alvo.semHorario
      ? "Não dá pra marcar num dia que já passou."
      : "Não dá pra marcar num horário que já passou.");
    return;
  }

  if (a.conflitos.length) {
    const nomes = a.conflitos.map((o) => `#${o.c.numero}`).join(", ");
    const livre = agendaProximoLivre(a.alvo.ini, a.alvo.fim - a.alvo.ini, [c.id]);
    const acoes = livre ? [{
      rotulo: `Usar ${agFmt(livre.ini, { day: "2-digit", month: "2-digit" })} ${agHoraStr(livre.ini)}`,
      aoClicar: () => agendaMover(c, livre.ini, livre.fim),
    }] : [];
    agendaMostrarAviso("", `Conflito com ${nomes}. ${livre ? "Próximo horário livre sugerido ao lado." : "Não achei horário livre por perto."}`, acoes);
    return;
  }

  const antes = agendaEstado(c);
  const depois = a.alvo.semHorario
    ? agendaEstadoDeIntervalo(a.alvo.ini, 0)
    : agendaEstadoDeIntervalo(a.alvo.ini, a.alvo.fim, c.status);
  const descricao = a.tipo === "novo" ? `Chamado #${c.numero} agendado`
    : (a.tipo === "mover" ? `Chamado #${c.numero} movido` : `Chamado #${c.numero} redimensionado`);
  await agendaAplicar([{ chamado: c, antes, depois }], descricao);
}

// A troca nunca acontece sozinha: sempre pergunta antes, e só depois de
// conferir se os dois horários novos cabem de verdade.
function agendaPerguntarTroca(a, b) {
  const aIni = agDeIso(a.reservadoInicio), aFim = agDeIso(a.reservadoFim);
  const bIni = agDeIso(b.reservadoInicio), bFim = b.reservadoFim ? agDeIso(b.reservadoFim) : 0;
  if (!bFim) {
    agendaMostrarAviso("erro", `Chamado #${b.numero} ainda não tem horário exato — não dá pra trocar.`);
    return;
  }

  // Durações diferentes podem fazer o novo intervalo invadir um terceiro.
  const novoA = { ini: bIni, fim: bIni + (aFim - aIni) };
  const novoB = { ini: aIni, fim: aIni + (bFim - bIni) };

  // Um dos dois pode já estar no passado de antes desta regra existir (ela só
  // trava agendamento NOVO, não obriga mover o que já estava lá) -- mas
  // trocar não pode usar essa folga pra empurrar o OUTRO chamado pra trás.
  if (novoA.ini < agAgora() || novoB.ini < agAgora()) {
    agendaMostrarAviso("erro", "Não dá pra trocar: um dos horários resultantes já passou.");
    return;
  }

  const bate = agendaConflitos(novoA.ini, novoA.fim, [a.id, b.id])
    .concat(agendaConflitos(novoB.ini, novoB.fim, [a.id, b.id]));
  if (bate.length) {
    agendaMostrarAviso("erro", `Não dá pra trocar: as durações são diferentes e o resultado bateria em #${bate[0].c.numero}.`);
    return;
  }
  if (novoA.ini < novoB.fim && novoB.ini < novoA.fim) {
    agendaMostrarAviso("erro", "Não dá pra trocar: com essas durações os dois acabariam se cruzando.");
    return;
  }

  agendaMostrarAviso("", `Trocar horários de #${a.numero} e #${b.numero}?`, [{
    rotulo: "Trocar",
    aoClicar: () => agendaAplicar([
      { chamado: a, antes: agendaEstado(a), depois: agendaEstadoDeIntervalo(novoA.ini, novoA.fim, a.status) },
      { chamado: b, antes: agendaEstado(b), depois: agendaEstadoDeIntervalo(novoB.ini, novoB.fim, b.status) },
    ], `Horários de #${a.numero} e #${b.numero} trocados`),
  }, {
    rotulo: "Cancelar",
    aoClicar: () => {},
  }]);
}

// ----- menu de um chamado (clique sem arrastar) -----

function agendaFecharMenu() {
  agendaMenuEl.classList.add("hidden");
  agendaMenuEl.innerHTML = "";
}

function agendaAbrirMenu(c, x, y) {
  agendaMenuEl.innerHTML = `<strong><span class="agenda-menu-numero">#${escapeHtml(String(c.numero))}</span> ${escapeHtml(c.clienteNome || "")}</strong>` +
    `<p>${escapeHtml(c.status || "")}</p>`;

  const opcao = (rotulo, aoClicar, classeExtra) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = rotulo;
    if (classeExtra) b.classList.add(classeExtra);
    b.addEventListener("click", () => { agendaFecharMenu(); aoClicar(); });
    agendaMenuEl.appendChild(b);
  };

  const verCard = () => opcao("Ver card completo", () => abrirEdicaoChamado(c, { somenteVer: true }));

  // Acontecendo agora: início, confirmação, concluir e cancelar ficam pro fim
  // do atendimento -- mexer nisso aqui deixaria a visita pendurada. O FIM
  // previsto é só uma estimativa e pode esticar (empurrando os seguintes) ou
  // encolher pela alça de baixo do bloco.
  if (c.status === "Em andamento") {
    opcao("▶ Abrir atendimento", () => abrirAtendimentoDoChamado(c.id), "agenda-menu-principal");
    verCard();
    const dica = document.createElement("p");
    dica.className = "doc-hint";
    dica.textContent = "Pra mudar o fim previsto, arraste a borda de baixo do bloco.";
    agendaMenuEl.appendChild(dica);
    return agendaPosicionarMenu(x, y);
  }
  // Concluído já aconteceu, mas continua editável: dá pra corrigir o horário
  // (arrastando o bloco ou as bordas) e os detalhes.
  // Aqui só dá para ver (editar fica na aba Chamados).
  if (c.status === "Concluído") {
    verCard();
    return agendaPosicionarMenu(x, y);
  }
  if (podeIniciarAtendimento(c)) {
    opcao(rotuloIniciarAtendimento(c), () => iniciarAtendimento(c), "agenda-menu-principal");
  }

  verCard();
  opcao("Marcar concluído", () => {
    if (!confirm(`Marcar o Chamado #${c.numero} (${c.clienteNome}) como concluído?`)) return;
    concluirChamado(c.id, null);
  });
  opcao("Cancelar chamado", () => {
    if (!confirm(`Cancelar o Chamado #${c.numero} (${c.clienteNome})?`)) return;
    cancelarChamado(c.id, null);
  }, "botao-perigo");

  agendaPosicionarMenu(x, y);
}

function agendaPosicionarMenu(x, y) {
  agendaMenuEl.classList.remove("hidden");
  const larg = agendaMenuEl.offsetWidth, alt = agendaMenuEl.offsetHeight;
  agendaMenuEl.style.left = `${Math.min(x, window.innerWidth - larg - 10)}px`;
  agendaMenuEl.style.top = `${Math.min(y, window.innerHeight - alt - 10)}px`;
}

document.addEventListener("pointerdown", (evento) => {
  if (agendaMenuEl.classList.contains("hidden")) return;
  if (!agendaMenuEl.contains(evento.target)) agendaFecharMenu();
}, true);

// ----- pegar com o mouse -----

agendaListaEl.addEventListener("pointerdown", (evento) => {
  if (evento.button !== 0) return;
  if (evento.target.closest(".chamado-menu-botao, .chamado-card-acoes")) return; // o menu de 3 pontinhos nao inicia arraste
  const cardEl = evento.target.closest(".agenda-fila-card");
  // Já agendado: não arrasta daqui (arrastar é no próprio bloco da linha do
  // tempo) -- o clique dele é tratado no listener de "click" logo abaixo.
  if (!cardEl || cardEl.dataset.agendado === "1") return;
  const c = agendaAcharChamado(cardEl.dataset.id);
  if (!c) return;
  evento.preventDefault();
  agendaComecarArraste(c, evento, "novo", 0);
});

agendaListaEl.addEventListener("click", (evento) => {
  if (evento.target.closest(".chamado-menu-botao, .chamado-card-acoes")) return;
  const cardEl = evento.target.closest(".agenda-fila-card");
  if (!cardEl || cardEl.dataset.agendado !== "1") return;
  const c = agendaAcharChamado(cardEl.dataset.id);
  if (c) agendaPularPara(c);
});
