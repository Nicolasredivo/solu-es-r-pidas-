// Agenda: semana em colunas, filtros, mini-calendário, fila da direita e a carga dos chamados.

// ----- zoom e navegação -----

agendaAgoraBotao.addEventListener("click", () => {
  agendaIrPara(agAgora(), agendaAlturaTela() * 0.35);
  // Com um chamado sendo arrastado (ex.: outro dedo tocou em "Agora"), o amarelo
  // flutuante acompanha a tela: refaz a prévia no lugar novo (13/11/2026).
  if (agArraste && agArraste.ativo) {
    agendaCalcularAlvo();
    agendaSemanaDesenhar();
    agendaDesenharFantasma();
  }
});
agendaDesfazerBotao.addEventListener("click", agendaDesfazer);
agendaRefazerBotao.addEventListener("click", agendaRefazer);

document.addEventListener("keydown", (evento) => {
  if (document.getElementById("page-agenda").classList.contains("hidden")) return;

  if (evento.key === "Escape" && agArraste) {
    agendaCancelarArraste();
    return;
  }
  // Com o chamado na mão dá pra mudar de escala pelo teclado também.
  if (agArraste && agArraste.ativo && (evento.key === "+" || evento.key === "=" || evento.key === "-")) {
    evento.preventDefault();
    agendaMudarZoom(evento.key === "-" ? -1 : 1);
    return;
  }

  const alvo = evento.target;
  const digitando = alvo && (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA" || alvo.isContentEditable);
  if (digitando || !(evento.ctrlKey || evento.metaKey)) return;
  if (evento.key.toLowerCase() !== "z") return;
  evento.preventDefault();
  if (evento.shiftKey) agendaRefazer(); else agendaDesfazer();
});

/* ================================================================================================================
   AGENDA FUNCOES ROBSON (01/12/2026): seis funções novas na Agenda. Para DESFAZER: apagar este bloco inteiro
   (até "FIM AGENDA FUNCOES ROBSON"), as linhas marcadas "AGENDA FUNCOES ROBSON" espalhadas na Agenda (ganchos de
   2 a 3 linhas), o bloco "AGENDA FUNCOES ROBSON" do sistema.html e o do css/agenda.css. A Agenda volta ao que era.
     1) barra do dia fixa no topo da linha do tempo   2) visão de semana em colunas (seg a dom)
     3) legenda de cores que filtra                   4) mini-calendário do mês para pular de dia
     5) contador por dia ("3 chamados · 5h30 ocupadas")   6) filtros "Hoje" e "Esta semana" na fila
   Nada aqui grava no servidor: tudo é só desenho e filtro. Quem grava continua sendo o motor de arrasto de sempre.
   ================================================================================================================ */

const agendaSemanaEl = document.getElementById("agenda-semana");
const agendaMiniEl = document.getElementById("agenda-mini");
const agendaMiniBotao = document.getElementById("agenda-mini-abrir");
const agendaPaginaEl = document.getElementById("page-agenda");
const AS_PX_MIN = 0.8;            // px por minuto na semana em colunas (48px por hora)
let agendaMiniMes = 0;            // dia 1 do mês mostrado no mini-calendário (relógio de Brasília)

// Segunda-feira 00:00 da semana que contém o instante.
function agendaSemanaDe(parede) {
  const d = agDia(parede);
  return d - ((new Date(d).getUTCDay() + 6) % 7) * MS_DIA;
}

// ----- filtros (3 e 6) -----

function agendaStatusEscondido(c) { return !agendaFiltroStatus[agendaClasseStatus(c.status, Boolean(c.reservadoInicio))]; }

// "Hoje" e "Esta semana" olham o DIA DO AGENDAMENTO: quem ainda está sem data (fila pura) fica de fora.
function agendaPeriodoOk(c) {
  if (agendaFiltroPeriodo === "todos") return true;
  if (!c.reservadoInicio) return false;
  const dia = agDia(agDeIso(c.reservadoInicio));
  const hoje = agDia(agAgora());
  if (agendaFiltroPeriodo === "hoje") return dia === hoje;
  if (agendaFiltroPeriodo === "mes") { const mesDe = (d) => agFmt(d, { month: "numeric", year: "numeric" }); return mesDe(dia) === mesDe(hoje); }
  const semana = agendaSemanaDe(hoje);
  return dia >= semana && dia < semana + 7 * MS_DIA;
}

function agendaLegendaAtualizar() {
  const contagem = { confirmado: 0, aguardando: 0, andamento: 0, concluido: 0 };
  chamadosComData.concat(chamadosSemData).forEach((c) => {
    if (c.status !== "Cancelado") contagem[agendaClasseStatus(c.status, Boolean(c.reservadoInicio))]++;
  });
  document.querySelectorAll("#agenda-legenda .agenda-chip").forEach((b) => {
    const k = b.dataset.status, ligado = Boolean(agendaFiltroStatus[k]);
    b.classList.toggle("on", ligado);
    b.setAttribute("aria-pressed", String(ligado));
    b.querySelector("b").textContent = String(contagem[k]);
  });
}

document.getElementById("agenda-legenda").addEventListener("click", (ev) => {
  const chip = ev.target.closest(".agenda-chip");
  if (chip) agendaFiltroStatus[chip.dataset.status] = !agendaFiltroStatus[chip.dataset.status];
  else return;
  agendaRedesenhar();
});

function agendaPeriodoMenuFechar() {
  document.getElementById("agenda-periodo-menu").classList.add("hidden");
  document.getElementById("agenda-periodo-botao").setAttribute("aria-expanded", "false");
}
document.getElementById("agenda-periodo").addEventListener("click", (ev) => {
  const menu = document.getElementById("agenda-periodo-menu");
  if (ev.target.closest("#agenda-periodo-botao")) {
    const abrir = menu.classList.contains("hidden");
    menu.classList.toggle("hidden", !abrir);
    document.getElementById("agenda-periodo-botao").setAttribute("aria-expanded", abrir ? "true" : "false");
    return;
  }
  const b = ev.target.closest("#agenda-periodo-menu button");
  if (!b) return;
  agendaFiltroPeriodo = b.dataset.periodo;
  menu.querySelectorAll("button").forEach((x) => x.classList.toggle("ativo", x === b));
  document.getElementById("agenda-periodo-rotulo").textContent = b.textContent;
  agendaPeriodoMenuFechar();
  agendaDesenharFila();
});
document.addEventListener("click", (e) => { if (!e.target.closest("#agenda-periodo")) agendaPeriodoMenuFechar(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") agendaPeriodoMenuFechar(); });

// ----- contador por dia (5) e barra do dia fixa (1) -----

// Quantos chamados e quanto tempo ocupam num intervalo [ini, fim). Respeita a legenda (o que está escondido não conta).
function agendaResumo(ini, fim) {
  let n = 0, ms = 0, sem = 0;
  chamadosComData.forEach((c) => {
    if (!c.reservadoInicio || c.status === "Cancelado" || agendaStatusEscondido(c)) return;
    const a = agDeIso(c.reservadoInicio);
    if (!c.reservadoFim) { if (a >= ini && a < fim) { n++; sem++; } return; }
    const b = agDeIso(c.reservadoFim);
    if (b <= ini || a >= fim) return;
    n++;
    ms += Math.min(b, fim) - Math.max(a, ini);
  });
  return { n, ms, sem };
}

// ----- mini-calendário (4) -----

function agendaMiniDesenhar() {
  const m0 = agendaMiniMes;
  const d0 = new Date(m0);
  const primeiraCol = (d0.getUTCDay() + 6) % 7;                  // segunda = 0
  const diasNoMes = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + 1, 0)).getUTCDate();
  const hoje = agDia(agAgora());
  const porDia = {};
  chamadosComData.forEach((c) => {
    if (!c.reservadoInicio || c.status === "Cancelado") return;
    const k = agDia(agDeIso(c.reservadoInicio));
    porDia[k] = (porDia[k] || 0) + 1;
  });
    const tituloMes = agFmt(m0, { month: "long", year: "numeric" });
  let html = `<div class="agenda-mini-topo"><button type="button" data-mini="-1" aria-label="Mês anterior">‹</button>` +
    `<strong>${escapeHtml(tituloMes)}</strong><button type="button" data-mini="1" aria-label="Próximo mês">›</button></div>` +
    `<div class="agenda-mini-grade">` + ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map((s) => `<span class="agenda-mini-sem">${s}</span>`).join("");
  for (let i = 0; i < primeiraCol; i++) html += `<span></span>`;
  for (let dia = 1; dia <= diasNoMes; dia++) {
    const t = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), dia);
    const n = porDia[t] || 0;
    const emSemana = t >= agendaSemanaIni && t < agendaSemanaIni + 7 * MS_DIA;
    html += `<button type="button" class="agenda-mini-dia${t === hoje ? " hoje" : ""}${emSemana ? " em-tela" : ""}${n ? " tem" : ""}" data-dia="${t}"` +
      `${n ? ` title="${n} ${n === 1 ? "chamado" : "chamados"}"` : ""}>${dia}</button>`;
  }
  agendaMiniEl.innerHTML = html + `</div><button type="button" class="agenda-mini-hoje" data-dia="${hoje}">Hoje</button>`;
}

function agendaMiniAbrirFechar(abrir) {
  agendaMiniEl.classList.toggle("hidden", !abrir);
  agendaMiniBotao.setAttribute("aria-expanded", String(abrir));
  if (abrir) {
    const ref = agendaSemanaIni + 3 * MS_DIA;
    const d = new Date(ref);
    agendaMiniMes = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    agendaMiniDesenhar();
  }
}

agendaMiniBotao.addEventListener("click", () => agendaMiniAbrirFechar(agendaMiniEl.classList.contains("hidden")));
agendaMiniEl.addEventListener("click", (ev) => {
  const nav = ev.target.closest("[data-mini]");
  if (nav) {
    const d = new Date(agendaMiniMes);
    agendaMiniMes = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + Number(nav.dataset.mini), 1);
    agendaMiniDesenhar();
    return;
  }
  const botao = ev.target.closest("[data-dia]");
  if (!botao) return;
  const dia = Number(botao.dataset.dia);
  agendaMiniAbrirFechar(false);
  // Escalas largas mostram o dia inteiro: centraliza no meio dele. As com horário abrem perto do começo do expediente.
  agendaIrPara(dia + 12 * MS_HORA);
});
document.addEventListener("pointerdown", (ev) => {
  if (agendaMiniEl.classList.contains("hidden")) return;
  if (!ev.target.closest(".agenda-mini-wrap")) agendaMiniAbrirFechar(false);
}, true);
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && !agendaMiniEl.classList.contains("hidden")) agendaMiniAbrirFechar(false);
});

// ----- semana em colunas (2) -----

document.getElementById("agenda-sem-ant").addEventListener("click", () => { agendaSemanaIni -= 7 * MS_DIA; agendaSemanaDesenhar(); agendaFuncoesAtualizar(); });
document.getElementById("agenda-sem-prox").addEventListener("click", () => { agendaSemanaIni += 7 * MS_DIA; agendaSemanaDesenhar(); agendaFuncoesAtualizar(); });

// Esqueleto fixo (horas e linhas); só a camada de blocos e o cabeçalho dos dias são refeitos a cada desenho,
// senão a rolagem voltava ao topo a cada pixel arrastado.
function agendaSemanaEsqueleto() {
  if (agendaSemanaEl.dataset.pronto) return;
  agendaSemanaEl.dataset.pronto = "1";
  let horas = "", linhas = "", cols = "";
  for (let h = 0; h < 24; h++) {
    horas += `<span class="as-hora" style="top:${h * 60 * AS_PX_MIN}px">${String(h).padStart(2, "0")}:00</span>`;
    linhas += `<div class="as-linha" style="top:${h * 60 * AS_PX_MIN}px"></div>`;
  }
  for (let i = 0; i < 7; i++) cols += `<div class="as-col${i > 4 ? " as-fds" : ""}"></div>`;
  agendaSemanaEl.innerHTML = `<div class="as-cab" id="as-cab"></div>` +
    `<div class="as-corpo" style="height:${1440 * AS_PX_MIN}px"><div class="as-horas">${horas}</div>` +
    `<div class="as-colunas" id="as-colunas"><div class="as-grade">${cols}<div id="as-passados"></div>${linhas}</div><div class="as-itens" id="as-itens"></div></div></div>`;
  agendaLinhaObs.observe(document.getElementById("as-cab"));
}

function agendaSemanaIrPara(parede, ancoraPx) {
  agendaSemanaIni = agendaSemanaDe(parede);
  agendaSemanaDesenhar();
  const minutos = (parede - agDia(parede)) / MS_MIN;
  const ancora = ancoraPx === undefined ? agendaSemanaEl.clientHeight / 2 : ancoraPx;
  agendaSemanaEl.scrollTop = Math.max(0, minutos * AS_PX_MIN - ancora);
  agendaPosicionada = true;
  agendaFuncoesAtualizar();
}

// O ponteiro virou um instante: a coluna sob o mouse dá o dia e a altura dá a hora. Alça de cima/baixo só mexe na
// hora, no dia do próprio chamado (esticar para outro dia seria outra coisa).
// Largura relativa de cada coluna da semana (seg a dom): sábado e domingo mais estreitos. Igual ao CSS (.as-dias/.as-grade).
let AS_PESOS = [1, 1, 1, 1, 1, 0.5, 0.5];
let AS_PESO_TOTAL = AS_PESOS.reduce((x, y) => x + y, 0);
// Dias que já passaram ficam estreitos como o fim de semana; o dia de hoje e os próximos mantêm a largura cheia.
function agendaPesosDaSemana(sem, hoje) {
  AS_PESOS = [0, 1, 2, 3, 4, 5, 6].map((i) => (i > 4 || sem + i * MS_DIA < hoje ? 0.5 : 1));
  AS_PESO_TOTAL = AS_PESOS.reduce((x, y) => x + y, 0);
  const tpl = AS_PESOS.map((p) => p + "fr").join(" ");
  document.querySelectorAll("#page-agenda .as-dias, #page-agenda .as-grade").forEach((e) => { e.style.gridTemplateColumns = tpl; });
}

function agendaSemanaParede(clientY, deslocPx) {
  const a = agArraste;
  const r = document.getElementById("as-colunas").getBoundingClientRect();
  // Nunca passa das bordas do dia (arrastar para além do fim da coluna cola em 24:00, não pula para o dia seguinte).
  const minutos = Math.max(0, Math.min(1440, (clientY - r.top - (deslocPx || 0)) / AS_PX_MIN));
  let dia;
  if (a && (a.tipo === "base" || a.tipo === "topo")) dia = agDia(a.iniOriginal);
  else {
    const fr = Math.max(0, Math.min(0.9999, ((a ? a.ponteiro.x : r.left) - r.left) / r.width)) * AS_PESO_TOTAL;
    let col = 0, acum = 0;
    while (col < 6 && fr >= acum + AS_PESOS[col]) { acum += AS_PESOS[col]; col++; }
    dia = agendaSemanaIni + col * MS_DIA;
  }
  return dia + minutos * MS_MIN;
}

function agendaSemanaConteudo(c, ini, fim, altura, inicioAqui) {
  const nome = escapeHtml(c.clienteNome || "Sem nome");
  const concluido = c.status === "Concluído";
  // O número do chamado fica pequeno no canto de cima à direita (dono, 02/12/2026); o local exato segue numa linha de baixo.
  let html = `<span class="agenda-bloco-num">#${escapeHtml(String(c.numero))}</span><div class="agenda-bloco-titulo">${concluido ? "✔ " : ""}${nome}</div>`;
  if (altura >= 41) html += `<div class="agenda-bloco-linha">${agHoraStr(ini)} → ${agHoraStr(fim)}</div>`;
  // (O local exato saiu do bloco a pedido do dono, 02/12/2026; para voltar: linha "agenda-bloco-meta" com c.localExato.)
  if (altura >= 60 && horarioCombinadoTexto(c)) html += `<div class="agenda-bloco-linha agenda-bloco-chegada">⏰ ${escapeHtml(horarioCombinadoTexto(c))}</div>`;
  return html;
}

// A linha da fila fica na mesma altura da linha de baixo do cabeçalho dos dias (só com os dois lado a lado).
function agendaAlinharLinha() {
  const vao = document.querySelector("#page-agenda .agenda-fila-titulo");
  const cab = document.querySelector("#page-agenda .as-cab");
  if (!vao || !cab || !cab.offsetHeight) return;
  const topo = cab.getBoundingClientRect().bottom - 1 - vao.getBoundingClientRect().top;
  const cabe = topo >= 0 && topo < vao.offsetHeight;
  vao.classList.toggle("com-linha", cabe);
  if (cabe) vao.style.setProperty("--linha-topo", `${topo}px`);
  // "Criar chamado" no meio, entre o topo do painel e a linha; a margem de baixo compensa e o resto não se mexe.
  const botao = document.getElementById("agenda-criar-chamado");
  botao.style.marginTop = botao.style.marginBottom = "";
  if (!cabe || !botao.offsetHeight) return;
  const r = botao.getBoundingClientRect();
  const sobra = (r.top - vao.parentElement.getBoundingClientRect().top - 1 - (cab.getBoundingClientRect().bottom - 1 - r.bottom)) / 2;
  const estilo = getComputedStyle(botao);
  const [cima, baixo] = [parseFloat(estilo.marginTop) - sobra, parseFloat(estilo.marginBottom) + sobra];
  botao.style.marginTop = `${cima}px`;
  botao.style.marginBottom = `${baixo}px`;
}
// Avisa quando o cabeçalho aparece ou muda de tamanho (a página pode ainda estar escondida na hora de desenhar).
const agendaLinhaObs = new ResizeObserver(() => agendaAlinharLinha());

function agendaSemanaDesenhar() {
  agendaSemanaEsqueleto();
  const sem = agendaSemanaIni || (agendaSemanaIni = agendaSemanaDe(agAgora()));
  chamadosPedirPeriodo(sem, sem + 7 * MS_DIA);
  const arrastando = agArraste && agArraste.ativo ? agArraste : null;
  const idArrastado = arrastando && arrastando.tipo !== "novo" ? arrastando.chamado.id : "";
  const plano = arrastando && arrastando.tipo === "base" && arrastando.plano ? arrastando.plano : null;
  const hoje = agDia(agAgora());
  agendaPesosDaSemana(sem, hoje);

  // Cabeçalho: um por dia, com o contador e os chamados "horário a definir" daquele dia.
  let cab = `<div class="as-cab-calha"></div><div class="as-dias">`;
  for (let i = 0; i < 7; i++) {
    const dia = sem + i * MS_DIA;
    const r = agendaResumo(dia, dia + MS_DIA);
    const semHora = chamadosComData.filter((c) => c.reservadoInicio && !c.reservadoFim && c.status !== "Cancelado"
      && !agendaStatusEscondido(c) && agDia(agDeIso(c.reservadoInicio)) === dia);
    cab += `<div class="as-dia-cab${dia === hoje ? " hoje" : ""}${i > 4 ? " as-fds" : ""}${i <= 4 && dia < hoje ? " as-estreito" : ""}">` +
      `<div class="as-dia-nome">${escapeHtml(agFmt(dia, { weekday: "short" }).replace(".", ""))} <b>${agFmt(dia, { day: "2-digit" })}</b>` +
      `<small>${agFmt(dia, { month: "short" }).replace(".", "")}</small></div>` +
      `<div class="as-dia-resumo">${r.n ? `<span>${r.n} ${r.n === 1 ? "chamado" : "chamados"}</span>${r.ms ? `<span>${agendaDuracaoTexto(r.ms)} ${r.ms > MS_HORA ? "ocupadas" : "ocupada"}</span>` : ""}` : `<span>Livre</span>`}</div>` +
      semHora.map((c) => `<div class="as-semhora${c.id === idArrastado ? " arrastando" : ""}" data-id="${escapeHtml(c.id)}" data-semhora="1" title="Horário a definir: arraste para um horário">` +
        `${escapeHtml(c.clienteNome || "Sem nome")} · a definir</div>`).join("") +
      `</div>`;
  }
  document.getElementById("as-cab").innerHTML = cab + `</div>`;
  document.querySelectorAll("#page-agenda .as-dias, #page-agenda .as-grade").forEach((e) => { e.style.gridTemplateColumns = AS_PESOS.map((p) => p + "fr").join(" "); });
  const faixaSemana = (ini) => `${agFmt(ini, { day: "2-digit", month: "2-digit" })} a ${agFmt(ini + 6 * MS_DIA, { day: "2-digit", month: "2-digit" })}`;
  document.getElementById("agenda-sem-rotulo").textContent = faixaSemana(sem) + (sem === agendaSemanaDe(agAgora()) ? " · esta semana" : "");
  // As setas mostram para onde vão (semana anterior à esquerda, seguinte à direita).
  document.getElementById("agenda-sem-ant").innerHTML = `<span class="sem-seta">‹</span><span class="sem-txt">${faixaSemana(sem - 7 * MS_DIA)}</span>`;
  document.getElementById("agenda-sem-prox").innerHTML = `<span class="sem-txt">${faixaSemana(sem + 7 * MS_DIA)}</span><span class="sem-seta">›</span>`;

  // Blocos: um pedaço por dia que o chamado toca (quase sempre um só).
  const pos = (i) => `left:calc(${AS_PESOS.slice(0, i).reduce((x, y) => x + y, 0)} * 100% / ${AS_PESO_TOTAL} + 3px);width:calc(${AS_PESOS[i]} * 100% / ${AS_PESO_TOTAL} - 6px)`;
  let html = "";
  // Horário que já passou (e dias anteriores): fundo preto igual ao do fim de semana, pois não aceita mais agendamento.
  // Fica na grade (atrás dos riscos das horas e dos blocos), por isso os riscos continuam aparecendo.
  {
    const agoraP = agAgora();
    let passados = "";
    for (let i = 0; i < 5; i++) {
      const d0 = sem + i * MS_DIA;
      const alt = Math.min(MS_DIA, agoraP - d0) / MS_MIN * AS_PX_MIN;
      if (alt <= 0) continue;
      passados += `<div class="as-passado" style="left:calc(${AS_PESOS.slice(0, i).reduce((x, y) => x + y, 0)} * 100% / ${AS_PESO_TOTAL} + ${i ? 1 : 0}px);width:calc(${AS_PESOS[i]} * 100% / ${AS_PESO_TOTAL} - ${i ? 1 : 0}px);top:0;height:${alt.toFixed(1)}px"></div>`;
    }
    const passadosEl = document.getElementById("as-passados");
    if (passadosEl) passadosEl.innerHTML = passados;
  }
  chamadosComData.forEach((c) => {
    if (!c.reservadoInicio || !c.reservadoFim || c.status === "Cancelado" || agendaStatusEscondido(c)) return;
    let ini = agDeIso(c.reservadoInicio), fim = agDeIso(c.reservadoFim);
    const empurrado = plano && plano.mapa[c.id] ? plano.mapa[c.id] : null;
    if (empurrado) { ini = empurrado.ini; fim = empurrado.fim; }
    for (let i = 0; i < 7; i++) {
      const d0 = sem + i * MS_DIA, d1 = d0 + MS_DIA;
      if (fim <= d0 || ini >= d1) continue;
      const a = Math.max(ini, d0), b = Math.min(fim, d1);
      const topo = (a - d0) / MS_MIN * AS_PX_MIN;
      const altura = Math.max(16, (b - a) / MS_MIN * AS_PX_MIN);
      const classes = ["agenda-bloco", agendaClasseStatus(c.status, Boolean(c.reservadoInicio))];
      if (c.id === idArrastado) classes.push("arrastando");
      if (empurrado) classes.push("empurrado");
      if (arrastando && arrastando.trocaPronta && arrastando.trocaAlvo === c.id) classes.push("alvo-troca");
      const podeAlca = altura >= 26 && c.id !== idArrastado && !empurrado;
      html += `<div class="${classes.join(" ")}" data-id="${escapeHtml(c.id)}" style="${pos(i)};top:${topo.toFixed(1)}px;height:${altura.toFixed(1)}px">` +
        agendaSemanaConteudo(c, ini, fim, altura) +
        (podeAlca && a === ini && c.status !== "Em andamento" ? `<div class="agenda-bloco-alca topo" data-alca="topo"></div>` : "") +
        (podeAlca && b === fim ? `<div class="agenda-bloco-alca base" data-alca="base"></div>` : "") + `</div>`;
    }
  });

  // Prévia do arrasto (mesma regra de cor e texto da linha do tempo).
  if (arrastando && arrastando.alvo && !arrastando.alvo.semHorario) {
    const al = arrastando.alvo;
    const invalido = (arrastando.conflitos.length > 0 && !arrastando.trocaPronta && !arrastando.sobreFila)
      || (al.noPassado && !arrastando.sobreFila);
    let complemento = "";
    if (plano && plano.empurrados.length) complemento += ` · empurra ${plano.empurrados.map((p) => `#${p.c.numero} (+${agendaDuracaoTexto(p.deslocMin * MS_MIN)})`).join(", ")}`;
    if (plano && plano.sobrepostos.length) complemento += ` · fica sobre ${plano.sobrepostos.map((s) => `#${s.numero}`).join(", ")} (em andamento)`;
    const texto = al.noPassado ? "Não dá pra marcar no passado"
      : `${agHoraStr(al.ini)} → ${agHoraStr(al.fim)} · ${agendaDuracaoTexto(al.fim - al.ini)}${complemento}`;
    for (let i = 0; i < 7; i++) {
      const d0 = sem + i * MS_DIA, d1 = d0 + MS_DIA;
      if (al.fim <= d0 || al.ini >= d1) continue;
      const a = Math.max(al.ini, d0), b = Math.min(al.fim, d1);
      html += `<div class="agenda-previa${invalido ? " conflito" : ""}" style="${pos(i)};top:${((a - d0) / MS_MIN * AS_PX_MIN).toFixed(1)}px;` +
        `height:${Math.max(18, (b - a) / MS_MIN * AS_PX_MIN).toFixed(1)}px">${escapeHtml(texto)}</div>`;
    }
  }

  const agora = agAgora();
  if (agora >= sem && agora < sem + 7 * MS_DIA) {
    const i = Math.floor((agora - sem) / MS_DIA);
    html += `<div class="agenda-agora as-agora" style="${pos(i)};top:${((agora - (sem + i * MS_DIA)) / MS_MIN * AS_PX_MIN).toFixed(1)}px"><span>${agHoraStr(agora)}</span></div>`;
  }
  document.getElementById("as-itens").innerHTML = html;
}

// Pegar um bloco (ou um "a definir") da semana: o mesmo motor de arrasto da linha do tempo.
agendaSemanaEl.addEventListener("pointerdown", (evento) => {
  if (evento.button !== 0) return;
  const alcaEl = evento.target.closest(".agenda-bloco-alca");
  const blocoEl = evento.target.closest(".agenda-bloco, .as-semhora");
  if (!blocoEl) return;
  const c = chamadoPorId(blocoEl.dataset.id);
  if (!c) return;
  evento.preventDefault();
  if (alcaEl) agendaComecarArraste(c, evento, alcaEl.dataset.alca, 0);
  else agendaComecarArraste(c, evento, "mover", blocoEl.classList.contains("as-semhora") ? 0 : evento.clientY - blocoEl.getBoundingClientRect().top);
});

// ----- tudo junto -----

// "Ir para o dia" no PC: centralizado em cima do botão "Agora" e na altura do título "Agenda" (no celular fica onde estava).
function agendaMiniPosicionar() {
  const wrap = agendaMiniBotao.closest(".agenda-mini-wrap");
  const cab = wrap && wrap.closest(".agenda-cabecalho");
  const agora = document.getElementById("agenda-agora");
  const titulo = cab && cab.querySelector("h1");
  if (!wrap || !cab || !agora || !titulo) return;
  if (window.innerWidth < 768 || agendaPaginaEl.classList.contains("hidden")) {
    wrap.style.left = wrap.style.top = "";
    wrap.classList.remove("agenda-mini-centrado");
    return;
  }
  const c = cab.getBoundingClientRect(), a = agora.getBoundingClientRect(), t = titulo.getBoundingClientRect();
  if (!a.width) return;
  wrap.classList.add("agenda-mini-centrado");
  wrap.style.left = `${a.left + a.width / 2 - c.left - wrap.offsetWidth / 2}px`;
  wrap.style.top = `${t.top + t.height / 2 - c.top - wrap.offsetHeight / 2}px`;
}
window.addEventListener("resize", agendaMiniPosicionar);

function agendaFuncoesAtualizar() {
  agendaMiniPosicionar();
  agendaLegendaAtualizar();
  if (!agendaMiniEl.classList.contains("hidden")) agendaMiniDesenhar();
}
// ----- arrastar de uma semana para outra -----
// Com um chamado na mão (mover ou vindo da fila), segurar ~0,5 s perto da borda esquerda/direita da tabela da semana, ou em
// cima da seta "semana anterior/próxima", vira a semana; segurando, continua virando a cada ~0,7 s. Roda no mesmo tique
// da rolagem automática (agendaPassoAuto). A borda e a seta acendem de leve enquanto isso.
const AGENDA_VIRA_ESPERA_MS = 500;
const AGENDA_VIRA_REPETE_MS = 700;
const AGENDA_VIRA_BORDA_PX = 40;

function agendaViraSemanaSinal(dir) {
  agendaSemanaEl.classList.toggle("vira-ant", dir < 0);
  agendaSemanaEl.classList.toggle("vira-prox", dir > 0);
  document.getElementById("agenda-sem-ant").classList.toggle("vira-aceso", dir < 0);
  document.getElementById("agenda-sem-prox").classList.toggle("vira-aceso", dir > 0);
}

function agendaViraSemanaNoArraste(a) {
  if ((a.tipo !== "mover" && a.tipo !== "novo")) { agendaViraSemanaSinal(0); return false; }
  const r = agendaSemanaEl.getBoundingClientRect();
  const x = a.ponteiro.x, y = a.ponteiro.y;
  let dir = 0;
  const sob = document.elementFromPoint(x, y);
  const seta = sob && sob.closest ? sob.closest("#agenda-sem-ant, #agenda-sem-prox") : null;
  if (seta) dir = seta.id === "agenda-sem-ant" ? -1 : 1;
  else if (y >= r.top && y <= r.bottom) {
    if (x >= r.left && x <= r.left + AGENDA_VIRA_BORDA_PX) dir = -1;
    else if (x <= r.right && x >= r.right - AGENDA_VIRA_BORDA_PX) dir = 1;
  }
  const agora = Date.now();
  if (dir !== a.viraDir) { a.viraDir = dir; a.viraDesde = agora; a.viraUltima = 0; }
  agendaViraSemanaSinal(dir);
  if (!dir) return false;
  const espera = a.viraUltima ? AGENDA_VIRA_REPETE_MS : AGENDA_VIRA_ESPERA_MS;
  if (agora - (a.viraUltima || a.viraDesde) < espera) return false;
  a.viraUltima = agora;
  agendaSemanaIni += dir * 7 * MS_DIA;
  agendaSemanaDesenhar();
  agendaFuncoesAtualizar();
  agendaCalcularAlvo();
  agendaSemanaDesenhar();
  agendaDesenharFantasma();
  return true;
}
/* ===== FIM AGENDA FUNCOES ROBSON ===== */

// ----- fila da direita -----

function montarCardFila(c, termos = []) {
  // Mesmo cartao de "Consultar chamados" (visual e menu de 3 pontinhos); aqui so ganha o que a fila da Agenda precisa
  // para arrastar e para pular ate o bloco. Quem ja tem lugar na agenda nao arrasta daqui.
  const agendado = Boolean(c.reservadoInicio);
  const card = montarCardChamado(c, agendado, termos, { semEditar: true });
  card.classList.add("agenda-fila-card");
  if (agendado) card.classList.add("agendado");
  card.dataset.id = c.id;
  if (agendado) card.dataset.agendado = "1";
  return card;
}

// TODOS os chamados ativos (fila + já agendados), não só quem ainda não tem
// lugar -- o dono apontou isso direto na tela: precisa continuar vendo o que
// já foi marcado por aqui, só que agora como "agendado", não pra arrastar de
// novo (isso se faz no próprio bloco da linha do tempo). Clicar num já
// marcado pula pra ele (ver agendaPularPara); clicar/arrastar um da fila
// continua igual. Cancelado não entra aqui -- continua só em "Consultar
// chamados" (ver CONTEXTO.md 16/09/2026).
const agendaFilaBuscaInput = document.getElementById("agenda-fila-busca");
const agendaFilaBuscaLimpar = document.getElementById("agenda-fila-busca-limpar");

// Mesmo motor de busca de "Consultar chamados" (termosDaBusca/chamadoCombina/
// realcar, lá em cima) -- só muda ONDE ele filtra. Concluído some daqui igual
// Cancelado: já não é mais "chamado ativo" pra agendar/ajustar.
const agendaGrupoFila = (c) => (c.status === "Em andamento" ? 1 : c.status === "Aguardando confirmação de data" || !c.reservadoInicio ? 0 : 2);
function agendaDesenharFila() {
  const termos = termosDaBusca(agendaFilaBuscaInput.value);
  const digitosBusca = digitosDaBusca(agendaFilaBuscaInput.value);
  agendaFilaBuscaLimpar.classList.toggle("hidden", !agendaFilaBuscaInput.value);

  const ativos = chamadosSemData.concat(chamadosComData)
    .filter((c) => c.status !== "Cancelado" && c.status !== "Concluído"); // concluídos só no calendário e em "Consultar" (dono, 08/12/2026)
  document.getElementById("agenda-criar-chamado").classList.remove("hidden"); // sempre visível, com ou sem chamados
  const todos = ativos
    .filter((c) => chamadoCombina(c, termos, digitosBusca))
    .filter((c) => !agendaStatusEscondido(c) && agendaPeriodoOk(c)) // AGENDA FUNCOES ROBSON: legenda e "Hoje / Esta semana"
    // Primeiro os aguardando, depois os em andamento e por fim os agendados; em cada grupo, do mais antigo (menor número) ao mais recente.
    .sort((a, b) => agendaGrupoFila(a) - agendaGrupoFila(b) || (Number(a.numero) || 0) - (Number(b.numero) || 0));

  agendaListaEl.innerHTML = "";
  if (!todos.length) {
    const filtrado = agendaFiltroPeriodo !== "todos" || Object.values(agendaFiltroStatus).some((v) => !v);
    agendaListaEl.innerHTML = `<p class="doc-hint">${
      ativos.length ? (filtrado && !agendaFilaBuscaInput.value ? "Nenhum chamado nesse filtro." : "Nenhum chamado bate com essa busca.") : "Nenhum chamado ainda."
    }</p>`;
    return;
  }

  // Sem títulos por período ("Este ano"...): no lugar fica o filtro (dono, 08/12/2026).
  todos.forEach((c) => agendaListaEl.appendChild(montarCardFila(c, termos)));
  agendaMarcarCardsArrastando();
}

document.getElementById("agenda-criar-chamado").addEventListener("click", () => painelAcao("novo-chamado"));
agendaFilaBuscaInput.addEventListener("input", agendaDesenharFila);
agendaFilaBuscaLimpar.addEventListener("click", () => {
  agendaFilaBuscaInput.value = "";
  agendaFilaBuscaInput.focus();
  agendaDesenharFila();
});

// Clique num card já agendado, na lista: pula pra ele na linha do tempo (em
// vez de precisar rolar/procurar) e pisca o bloco um instante pra achar mais
// fácil onde ele caiu.
function agendaPularPara(c) {
  if (!c.reservadoInicio) return;
  const ini = agDeIso(c.reservadoInicio);
  const ancora = agendaAlturaTela() * 0.4;

  agendaSemanaIrPara(c.reservadoFim ? ini + (agDeIso(c.reservadoFim) - ini) / 2 : ini + 8 * MS_HORA, ancora);
  agendaFecharMenu();
  const el = agendaSemanaEl.querySelector(`[data-id="${escapeCssAttr(c.id)}"]`);
  if (el) {
    el.classList.add("agenda-bloco-piscar");
    setTimeout(() => el.classList.remove("agenda-bloco-piscar"), 1500);
  }
}

// Escapa um valor pra uso dentro de um seletor [attr="valor"] -- os ids do
// Airtable só têm letras/dígitos, mas mais vale não confiar nisso pra sempre.
function escapeCssAttr(valor) {
  return window.CSS && CSS.escape ? CSS.escape(valor) : String(valor).replace(/["\\]/g, "\\$&");
}

// "Consultar chamados" lê as MESMAS listas (chamadosSemData/chamadosComData),
// então redesenha junto: sem isso, agendar aqui deixava a outra tela mostrando
// o chamado no bloco errado até alguém apertar "Atualizar".
// listaPronta: quem chamou acabou de desenhar a lista de chamados; não desenha de novo.
function agendaRedesenhar(listaPronta = false) {
  agendaDesenharFila();
  agendaSemanaDesenhar();
  if (!listaPronta) desenharListaChamados();
  agendaFuncoesAtualizar(); // AGENDA FUNCOES ROBSON
}

// Chamada por carregarChamados(): é o ponto de entrada da Agenda inteira.
function desenharAgenda(listaPronta = false) {
  agendaRedesenhar(listaPronta);
  agendaAtualizarBotoesHistorico();
}

// Ao abrir a aba: só aí a tela tem altura de verdade (escondida ela mede 0),
// então é o momento certo de posicionar a linha do tempo no "agora".
function agendaAoAbrir() {
  if (!agendaPosicionada) agendaIrPara(agAgora(), agendaAlturaTela() * 0.35);
  else agendaRedesenhar();
}

// A linha do "agora" precisa andar sozinha — sem isso ela envelhece na tela.
setInterval(() => {
  if (document.getElementById("page-agenda").classList.contains("hidden")) return;
  if (agArraste) return;
  agendaSemanaDesenhar();
}, 30000);

async function carregarChamados() {
  mostrarChamadosListaStatus("neutral", "Carregando...");
  let dados;
  try {
    dados = await pedirAoN8n("listar-chamados", {});
  } catch (err) {
    // Sem isto a falha de rede virava uma promessa rejeitada sem dono e a
    // tela ficava presa em "Carregando..." pra sempre, sem dizer o que houve.
    mostrarChamadosListaStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
    painelChamadosChegaram("erro");
    return;
  }
  if (!dados || !dados.ok) {
    mostrarChamadosListaStatus("error", (dados && dados.mensagem) || "Não consegui carregar os chamados.");
    painelChamadosChegaram("erro");
    return;
  }
  chamadosSemData = dados.semData || [];
  chamadosComData = dados.comData || [];
  chamadosConcluidosDesde = dados.concluidosDesde || "";
  chamadosTemMaisAntigos = Boolean(dados.temMaisAntigos);
  chamadosTotalConcluidos = Number(dados.totalConcluidos) || 0;
  chamadosPrefixo = 0;
  chamadosJuntarAntigos();
  desenharListaChamados();
  if (!document.getElementById("page-chamados").classList.contains("hidden")) chamadosBuscarPagina();
  desenharAgenda(true);
  lembreteAtualizar();
  painelChamadosChegaram("ok");
  mostrarChamadosListaStatus("neutral", "");
  // Quais estão sendo atendidos agora: depende dos chamados já carregados
  // (a visita só conta se o chamado estiver mesmo "Em andamento").
  carregarAtendimentos();
}

recarregarChamadosBotao.addEventListener("click", carregarChamados);
agendaAtualizarBotao.addEventListener("click", carregarChamados);
