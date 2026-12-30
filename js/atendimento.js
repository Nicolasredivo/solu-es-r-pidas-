// Atendimento: iniciar, acompanhar e concluir a visita.

// ----- Atendimento (fase 1: iniciar, acompanhar, concluir) -----
//
// Cada ida ao local é uma Visita (tabela própria no Airtable), ligada ao
// chamado. Iniciar deixa o chamado "Em andamento" e abre a aba Atendimento;
// concluir fecha a visita e, num atendimento, conclui o chamado -- numa visita
// de orçamento, o chamado volta pra fila até o orçamento ser enviado. Tudo
// pelo webhook "atendimento" (ver CONTEXTO.md, 28/09/2026).

const atendimentoConteudo = document.getElementById("atendimento-conteudo");
const faixaAtendimento = document.getElementById("faixa-atendimento");
const menuAtendimentoContagem = document.getElementById("menu-atendimento-contagem");
const CHAVE_RASCUNHO_ATENDIMENTO = "atendimento_rascunho:";
let atendimentos = []; // visitas "Em andamento": { id, chamadoId, inicioReal, iniciadoPor }
let atendimentoAbertoId = "";
let iniciandoAtendimento = false;

function podeIniciarAtendimento(c) {
  return Boolean(c && c.reservadoInicio
    && (c.status === "Agendado" || c.status === "Aguardando confirmação de data"));
}

// Data ainda não confirmada não bloqueia: o mesmo toque confirma e inicia
// (acontece de esquecer de confirmar antes de ir).
function rotuloIniciarAtendimento(c) {
  if (c.status !== "Agendado") return "▶ Confirmar e iniciar";
  return c.tipoChamado === "Orçamento" ? "▶ Iniciar visita" : "▶ Iniciar atendimento";
}

function chamadoPorId(id) {
  return chamadosComData.find((c) => c.id === id) || chamadosSemData.find((c) => c.id === id) || null;
}

// Só conta visita cujo chamado está mesmo em andamento: uma visita que
// sobrou de uma falha no meio do caminho não aparece como atendimento.
function atendimentosValidos() {
  return atendimentos.filter((v) => {
    const c = chamadoPorId(v.chamadoId);
    return c && c.status === "Em andamento";
  });
}

function tempoDecorrido(iso) {
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")} min` : `${h} h`;
}

function digitosComDdi(numero) {
  const d = String(numero || "").replace(/\D/g, "");
  if (!d) return "";
  return d.length <= 11 ? "55" + d : d;
}

async function carregarAtendimentos() {
  try {
    const resposta = await pedirAoN8n("atendimento", { acao: "listar" });
    if (!resposta || !resposta.ok) return;
    atendimentos = resposta.visitas || [];
    atualizarAtendimentoNaTela();
  } catch (err) {
    // Silencioso: sem isso a faixa só não aparece; o resto do app segue.
  }
}

function atendimentoNaTela() {
  return !document.getElementById("page-atendimento").classList.contains("hidden");
}

function atualizarFaixaAtendimento() {
  const validos = atendimentosValidos();
  menuAtendimentoContagem.textContent = String(validos.length);
  menuAtendimentoContagem.classList.toggle("hidden", !validos.length);
  faixaAtendimento.classList.toggle("hidden", !validos.length || atendimentoNaTela());
  if (!validos.length) return;
  if (validos.length === 1) {
    const c = chamadoPorId(validos[0].chamadoId);
    faixaAtendimento.textContent =
      `▶ Em atendimento: #${c.numero} ${c.clienteNome || ""} · há ${tempoDecorrido(validos[0].inicioReal)}`;
  } else {
    faixaAtendimento.textContent = `▶ ${validos.length} atendimentos em andamento`;
  }
}

function atualizarAtendimentoNaTela() {
  atualizarFaixaAtendimento();
  painelDesenhar();
  if (atendimentoNaTela()) desenharAtendimento();
}

// O relógio anda sozinho; só o texto do tempo muda, nunca o formulário (senão
// apagaria o que a pessoa está digitando).
function atualizarTemposAtendimento() {
  document.querySelectorAll("[data-tempo-desde]").forEach((el) => {
    el.textContent = tempoDecorrido(el.dataset.tempoDesde);
  });
  atualizarFaixaAtendimento();
}
setInterval(atualizarTemposAtendimento, 30000);

function redesenharDepoisDoAtendimento() {
  desenharListaChamados();
  if (chamadosPaginaCarregada) agendaRedesenhar(true);
  lembreteAtualizar();
  atualizarFaixaAtendimento();
  painelDesenhar();
}

async function iniciarAtendimento(c) {
  if (iniciandoAtendimento || !podeIniciarAtendimento(c)) return;
  const hoje = agDataStr(agDia(agAgora()));
  const diaMarcado = agDataStr(agDia(agDeIso(c.reservadoInicio)));
  if (diaMarcado !== hoje && !confirm(
    `O Chamado #${c.numero} está marcado pra ${new Date(c.reservadoInicio).toLocaleDateString("pt-BR")}, não pra hoje. Iniciar agora mesmo assim?`
  )) return;

  iniciandoAtendimento = true;
  mostrarToast(`Iniciando o Chamado #${c.numero}...`);
  let resposta;
  try {
    resposta = await pedirAoN8n("atendimento", {
      acao: "iniciar", chamadoId: c.id, confirmarData: c.status === "Agendado" ? "" : "true",
    });
  } catch (err) {
    resposta = null;
  } finally {
    iniciandoAtendimento = false;
  }
  if (!resposta || !resposta.ok || !resposta.visita) {
    mostrarToast((resposta && resposta.mensagem) || "Não foi possível falar com o n8n.", null, "erro");
    return;
  }

  const visita = resposta.visita;
  c.status = "Em andamento";
  // O bloco da Agenda passa a começar na hora real (mesma duração). Se atrasou,
  // quem foi empurrado já vem na resposta; se adiantou, ninguém mais se mexe.
  const mudouHorario = Boolean(resposta.horario);
  if (resposta.horario) {
    c.reservadoInicio = resposta.horario.reservadoInicio;
    c.reservadoFim = resposta.horario.reservadoFim;
  }
  const movidos = resposta.movidos || [];
  movidos.forEach((m) => {
    const x = chamadoPorId(m.id);
    if (x) { x.reservadoInicio = m.reservadoInicio; x.reservadoFim = m.reservadoFim; }
  });
  atendimentos = atendimentos.filter((v) => v.id !== visita.id).concat(visita);
  redesenharDepoisDoAtendimento();
  abrirAtendimento(visita.id);
  mostrarAlertaHorarioCombinado(movidos);
  const textoHorario = mudouHorario
    ? ` Horário real: ${formatarHoraIso(c.reservadoInicio)} às ${formatarHoraIso(c.reservadoFim)}.` : "";
  const textoMovidos = movidos.length ? ` Empurrou ${movidos.map((m) => "#" + m.numero).join(", ")}.` : "";
  // Sem pergunta antes de iniciar: o "Desfazer" cobre o toque errado.
  mostrarToast(`Chamado #${c.numero} em andamento.${textoHorario}${textoMovidos}`, {
    rotulo: "Desfazer",
    aoClicar: () => desfazerInicioAtendimento(visita.id),
  });
}

// Alerta persistente (não some sozinho) quando o atraso empurrou um chamado que
// tem horário de chegada combinado com o cliente. Não impede nada: a cascata
// já foi feita. O botão abre a edição do chamado com a mesma folga sugerida.
function fecharAlertaHorarioCombinado() {
  const antigo = document.getElementById("alerta-horario-combinado");
  if (antigo) antigo.remove();
}

function mostrarAlertaHorarioCombinado(movidos) {
  fecharAlertaHorarioCombinado();
  const afetados = (movidos || []).filter((m) => m.horarioCombinado);
  if (!afetados.length) return;
  const caixa = document.createElement("div");
  caixa.id = "alerta-horario-combinado";
  caixa.className = "alerta-horario-combinado";
  caixa.setAttribute("role", "alert");
  const titulo = document.createElement("strong");
  titulo.textContent = "Atenção: horário combinado com o cliente";
  caixa.appendChild(titulo);
  afetados.forEach((m) => {
    const linha = document.createElement("div");
    linha.className = "alerta-horario-combinado-linha";
    const texto = document.createElement("span");
    texto.textContent = `Chamado #${m.numero}${m.cliente ? " — " + m.cliente : ""} foi empurrado pra ${formatarHoraIso(m.reservadoInicio)}, mas a chegada combinada é ${m.horarioCombinado}.`;
    linha.appendChild(texto);
    const ajustar = document.createElement("button");
    ajustar.type = "button";
    ajustar.textContent = m.sugestaoHorarioCombinado ? `Ajustar (sugestão ${m.sugestaoHorarioCombinado})` : "Ajustar";
    ajustar.addEventListener("click", async () => {
      const x = chamadoPorId(m.id);
      if (!x) return;
      irParaConsultarChamados();
      await abrirEdicaoChamado(x);
      if (m.sugestaoHorarioCombinado) horaPor(editChamadoChegada, m.sugestaoHorarioCombinado);
      chegadaSincronizar(editChamadoChegada);
      editChamadoChegada.focus();
      linha.remove();
      if (!caixa.querySelector(".alerta-horario-combinado-linha")) caixa.remove();
    });
    linha.appendChild(ajustar);
    caixa.appendChild(linha);
  });
  const manter = document.createElement("button");
  manter.type = "button";
  manter.className = "alerta-horario-combinado-fechar";
  manter.textContent = "Entendi, manter os horários combinados";
  manter.addEventListener("click", fecharAlertaHorarioCombinado);
  caixa.appendChild(manter);
  document.body.appendChild(caixa);
}

async function desfazerInicioAtendimento(visitaId) {
  const visita = atendimentos.find((v) => v.id === visitaId);
  let resposta;
  try {
    resposta = await pedirAoN8n("atendimento", { acao: "desfazer", visitaId });
  } catch (err) {
    resposta = null;
  }
  if (!resposta || !resposta.ok) {
    mostrarToast((resposta && resposta.mensagem) || "Não consegui desfazer.", null, "erro");
    return;
  }
  atendimentos = atendimentos.filter((v) => v.id !== visitaId);
  apagarRascunhoAtendimento(visitaId);
  (resposta.restaurados || []).forEach((m) => {
    const x = chamadoPorId(m.id);
    if (x) { x.reservadoInicio = m.reservadoInicio; x.reservadoFim = m.reservadoFim; }
  });
  fecharAlertaHorarioCombinado();
  const c = visita && chamadoPorId(visita.chamadoId);
  if (c && c.status === "Em andamento") c.status = "Agendado";
  redesenharDepoisDoAtendimento();
  // Desfazer devolve pra onde a pessoa estava: a Agenda.
  if (atendimentoNaTela() && !atendimentosValidos().length) {
    const agenda = document.querySelector('.sidebar-item[data-page="agenda"]');
    if (agenda) agenda.click();
  } else if (atendimentoNaTela()) {
    desenharAtendimento();
  }
  mostrarToast("Início desfeito.");
}

function abrirAtendimento(visitaId) {
  atendimentoAbertoId = visitaId;
  const item = document.querySelector('.sidebar-item[data-page="atendimento"]');
  if (item) item.click();
}

async function abrirAtendimentoDoChamado(chamadoId) {
  let visita = atendimentos.find((v) => v.chamadoId === chamadoId);
  if (!visita) {
    await carregarAtendimentos();
    visita = atendimentos.find((v) => v.chamadoId === chamadoId);
  }
  if (!visita) {
    mostrarToast("Não achei o atendimento desse chamado. Toque em Atualizar na Agenda.", null, "erro");
    return;
  }
  abrirAtendimento(visita.id);
}

// Rascunho do que a pessoa está escrevendo, por visita: sobrevive a trocar
// de aba, a um recarregar e ao sinal que cai no meio do serviço.
function lerRascunhoAtendimento(visitaId) {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_RASCUNHO_ATENDIMENTO + visitaId)) || {};
  } catch (err) {
    return {};
  }
}

function guardarRascunhoAtendimento(visitaId, rascunho) {
  try {
    localStorage.setItem(CHAVE_RASCUNHO_ATENDIMENTO + visitaId, JSON.stringify(rascunho));
  } catch (err) {
    /* sem onde guardar: só não sobrevive a um recarregar */
  }
}

function apagarRascunhoAtendimento(visitaId) {
  try {
    localStorage.removeItem(CHAVE_RASCUNHO_ATENDIMENTO + visitaId);
  } catch (err) {
    /* nada a fazer */
  }
}

function desenharAtendimento() {
  const validos = atendimentosValidos();
  if (!validos.length) {
    atendimentoConteudo.innerHTML = `
      <p class="subtitle">Nenhum atendimento em andamento.</p>
      <p class="placeholder-text">Pra começar, toque no chamado na Agenda e em <strong>▶ Iniciar atendimento</strong>.</p>
      <button type="button" class="botao-secundario atendimento-ir-agenda">Ir pra Agenda</button>`;
    atendimentoConteudo.querySelector(".atendimento-ir-agenda").addEventListener("click", () => {
      const agenda = document.querySelector('.sidebar-item[data-page="agenda"]');
      if (agenda) agenda.click();
    });
    return;
  }

  if (!validos.some((v) => v.id === atendimentoAbertoId)) atendimentoAbertoId = validos[0].id;
  const v = validos.find((x) => x.id === atendimentoAbertoId);
  const c = chamadoPorId(v.chamadoId);
  const orcamento = c.tipoChamado === "Orçamento";

  const abas = validos.length > 1
    ? `<div class="atendimento-abas">${validos.map((x) => {
        const cx = chamadoPorId(x.chamadoId);
        return `<button type="button" class="atendimento-aba${x.id === v.id ? " ativa" : ""}" data-visita="${escapeHtml(x.id)}">` +
          `#${escapeHtml(String(cx.numero))} · ${escapeHtml(cx.clienteNome || "")}</button>`;
      }).join("")}</div>`
    : "";

  const telefone = digitosComDdi(c.contatoWhatsApp);
  const mapa = c.enderecoCopia
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.enderecoCopia)}`
    : "";
  const atalhos = [
    mapa ? `<a class="atalho" href="${escapeHtml(mapa)}" target="_blank" rel="noopener">📍 Abrir no mapa</a>` : "",
    telefone ? `<a class="atalho" href="https://wa.me/${telefone}" target="_blank" rel="noopener">💬 WhatsApp</a>` : "",
    telefone ? `<a class="atalho" href="tel:+${telefone}">📞 Ligar</a>` : "",
  ].join("");
  const anexos = (c.anexos || []).map((a) =>
    `<a href="${escapeHtml(a.url)}" target="_blank" rel="noopener">${escapeHtml(a.filename)}</a>`).join("<br>");

  atendimentoConteudo.innerHTML = `
    ${abas}
    <div class="atendimento-topo">
      <div class="atendimento-topo-linha">
        <span class="chamado-numero">#${escapeHtml(String(c.numero))}</span>
        ${orcamento ? `<span class="chamado-tipo-badge">Visita de orçamento</span>` : ""}
      </div>
      <p class="atendimento-tempo"><span class="atendimento-ponto" aria-hidden="true"></span>Em andamento há
        <strong data-tempo-desde="${escapeHtml(v.inicioReal)}">${tempoDecorrido(v.inicioReal)}</strong></p>
      <p class="doc-hint neutral">Iniciado às ${formatarHoraIso(v.inicioReal)}${v.iniciadoPor ? " por " + escapeHtml(v.iniciadoPor) : ""}</p>
    </div>

    <h2 class="atendimento-cliente">${escapeHtml(c.clienteNome || "Sem nome")}</h2>
    ${atalhos ? `<div class="atendimento-atalhos">${atalhos}</div>` : ""}

    <dl class="atendimento-dados">
      ${horarioCombinadoTexto(c) ? `<dt>Horário combinado</dt><dd><strong>${escapeHtml(horarioCombinadoTexto(c))}</strong></dd>` : ""}
      <dt>Endereço</dt>
      <dd>${escapeHtml(c.enderecoCopia || "—")}${c.localExato ? `<span class="atendimento-local">${escapeHtml(c.localExato)}</span>` : ""}</dd>
      ${c.contatoNome ? `<dt>Contato</dt><dd>${escapeHtml(c.contatoNome)}${c.contatoWhatsApp ? " · " + escapeHtml(c.contatoWhatsApp) : ""}</dd>` : ""}
      <dt>Pedido</dt>
      <dd class="atendimento-texto">${escapeHtml(c.descricaoSolicitacao || "—")}</dd>
      ${c.observacoesServico ? `<dt>Observações internas</dt><dd class="atendimento-texto">${escapeHtml(c.observacoesServico)}</dd>` : ""}
      ${anexos ? `<dt>Anexos</dt><dd>${anexos}</dd>` : ""}
    </dl>

    <form class="atendimento-encerrar bloco-cartao" novalidate>
      <h2 class="titulo-bloco">${orcamento ? "Encerrar visita" : "Concluir atendimento"}</h2>
      <label for="atendimento-resumo">${orcamento ? "O que foi visto no local" : "O que foi feito"}</label>
      <textarea id="atendimento-resumo" rows="4"></textarea>
      <label for="atendimento-recebido">Quem recebeu (opcional)</label>
      <input type="text" id="atendimento-recebido" autocomplete="off" maxlength="120" placeholder="Nome de quem acompanhou no local" />
      <button type="submit" class="atendimento-concluir">${orcamento ? "Encerrar visita" : "Concluir atendimento"}</button>
      ${orcamento ? `<p class="doc-hint neutral">Depois de encerrar, abre o formulário do orçamento pra preencher os valores.</p>` : ""}
      <div class="status atendimento-status"></div>
    </form>`;

  atendimentoConteudo.querySelectorAll(".atendimento-aba").forEach((aba) => {
    aba.addEventListener("click", () => {
      atendimentoAbertoId = aba.dataset.visita;
      desenharAtendimento();
    });
  });

  const form = atendimentoConteudo.querySelector(".atendimento-encerrar");
  const campoResumo = form.querySelector("#atendimento-resumo");
  const campoRecebido = form.querySelector("#atendimento-recebido");
  const rascunho = lerRascunhoAtendimento(v.id);
  campoResumo.value = rascunho.resumo || "";
  campoRecebido.value = rascunho.recebidoPor || "";
  const guardar = () => guardarRascunhoAtendimento(v.id, { resumo: campoResumo.value, recebidoPor: campoRecebido.value });
  campoResumo.addEventListener("input", guardar);
  campoRecebido.addEventListener("input", guardar);
  form.addEventListener("submit", (evento) => {
    evento.preventDefault();
    concluirAtendimento(v, form);
  });
}

async function concluirAtendimento(v, form) {
  const campoResumo = form.querySelector("#atendimento-resumo");
  const resumo = campoResumo.value.trim();
  const recebidoPor = form.querySelector("#atendimento-recebido").value.trim();
  const status = form.querySelector(".atendimento-status");
  const botao = form.querySelector(".atendimento-concluir");
  const mostrar = (tipo, texto) => {
    status.textContent = texto;
    status.className = `status show ${tipo} atendimento-status`;
  };
  if (!resumo) {
    mostrar("error", "Escreva o que foi feito antes de concluir.");
    campoResumo.focus();
    return;
  }

  botao.disabled = true;
  mostrar("loading", "Salvando...");
  let resposta;
  try {
    resposta = await pedirAoN8n("atendimento", { acao: "concluir", visitaId: v.id, resumo, recebidoPor });
  } catch (err) {
    resposta = null;
  }
  if (!resposta || !resposta.ok) {
    botao.disabled = false;
    mostrar("error", (resposta && resposta.mensagem) || "Não foi possível falar com o n8n. O texto continua salvo aqui.");
    return;
  }

  atendimentos = atendimentos.filter((x) => x.id !== v.id);
  apagarRascunhoAtendimento(v.id);
  const c = chamadoPorId(v.chamadoId);
  if (c) {
    c.status = resposta.novoStatus || c.status;
    // Atendimento concluído continua na Agenda (cinza, editável) e o bloco
    // passa a mostrar o horário REAL da visita; o servidor devolve os dois.
    if (resposta.reservadoInicio && resposta.reservadoFim) {
      c.reservadoInicio = resposta.reservadoInicio;
      c.reservadoFim = resposta.reservadoFim;
    }
    // Visita de orçamento volta pra fila, sem data (o servidor já tirou).
    if (resposta.orcamento) {
      c.reservadoInicio = "";
      c.reservadoFim = "";
      chamadosComData = chamadosComData.filter((x) => x.id !== c.id);
      if (!chamadosSemData.includes(c)) chamadosSemData.push(c);
    }
  }
  redesenharDepoisDoAtendimento();
  desenharAtendimento();

  if (resposta.orcamento && c) {
    mostrarToast(`Visita do #${c.numero} encerrada. Agora os valores do orçamento.`);
    irParaConsultarChamados();
    abrirFinalizarOrcamento(c);
  } else {
    mostrarToast(c ? `Chamado #${c.numero} concluído.` : "Atendimento concluído.");
  }
  // Confere com o servidor em segundo plano (pega qualquer outra mudança).
  carregarChamados();
}

document.getElementById("menu-atendimento").addEventListener("click", desenharAtendimento);
faixaAtendimento.addEventListener("click", () => {
  const validos = atendimentosValidos();
  if (validos.length) abrirAtendimento(atendimentoAbertoId && validos.some((v) => v.id === atendimentoAbertoId) ? atendimentoAbertoId : validos[0].id);
});
// A faixa some na própria aba Atendimento e volta nas outras. Este ouvinte
// roda depois do que troca de página (registrado antes), então já vê a aba nova.
document.querySelectorAll(".sidebar-item[data-page]").forEach((item) => {
  item.addEventListener("click", atualizarFaixaAtendimento);
});

function limparAtendimentos() {
  atendimentos.forEach((v) => apagarRascunhoAtendimento(v.id));
  atendimentos = [];
  atendimentoAbertoId = "";
  atendimentoConteudo.innerHTML = "";
  atualizarFaixaAtendimento();
}
