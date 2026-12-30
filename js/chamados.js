// Chamados > Consultar: cartões, menu de cada chamado, busca e filtros.

// ----- lista da Agenda -----

function statusClasseChamado(status) {
  if (status === "Aguardando confirmação de data") return "chamado-status-aguardando";
  if (status === "Agendado") return "chamado-status-agendado";
  if (status === "Em andamento") return "chamado-status-andamento";
  if (status === "Cancelado") return "chamado-status-cancelado";
  if (status === "Concluído") return "chamado-status-concluido";
  return "";
}

function chamadoMenusFechar() {
  document.querySelectorAll(".chamado-card.menu-aberto").forEach((k) => k.classList.remove("menu-aberto"));
}
document.addEventListener("click", (e) => { if (!e.target.closest(".chamado-menu-botao")) chamadoMenusFechar(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") chamadoMenusFechar(); });
function montarCardChamado(c, comData, termos = [], opcoes = {}) {
  const card = document.createElement("div");
  card.className = "chamado-card";

  let horarioTexto = "";
  if (comData && c.reservadoInicio) {
    const dataFmt = new Date(c.reservadoInicio).toLocaleDateString("pt-BR");
    // Dia marcado na Agenda mas sem horário exato ainda: o registro fica com
    // Reservado_Inicio e SEM Reservado_Fim (ver CONTEXTO.md, Agenda
    // operacional). Sem esse caso, a linha saía como "Invalid Date".
    const horas = c.reservadoFim
      ? `${formatarHoraIso(c.reservadoInicio)} às ${formatarHoraIso(c.reservadoFim)}`
      : "horário ainda não definido";
    horarioTexto = `<p class="chamado-card-horario">${dataFmt} · ${horas}` +
      `${horarioCombinadoTexto(c) ? ` (combinado: ${escapeHtml(horarioCombinadoTexto(c))})` : ""}</p>`;
  }

  const criadoTexto = c.criadoEm
    ? `<p class="doc-hint chamado-card-criado">Criado em ${new Date(c.criadoEm).toLocaleDateString("pt-BR")} às ${formatarHoraIso(c.criadoEm)}${horarioCombinadoTexto(c) ? `<span class="chamado-card-combinado"><span class="chamado-card-relogio">⏰</span> ${escapeHtml(horarioCombinadoTexto(c))}</span>` : ""}</p>`
    : "";

  // Cancelado e Concluído continuam aparecendo na lista -- só não fazem
  // sentido os botões de novo pra quem já chegou num dos dois.
  const jaCancelado = c.status === "Cancelado";
  const jaConcluido = c.status === "Concluído";
  // Em andamento: concluir/cancelar/orçamento ficam pro fim do atendimento,
  // na aba Atendimento -- aqui só abre ele.
  const emAndamento = c.status === "Em andamento";
  const podeAgir = !jaCancelado && !jaConcluido && !emAndamento;
  const podeIniciar = comData && podeIniciarAtendimento(c);

  // Orçamento é o mesmo registro, só com um campo de tipo a mais -- em
  // branco conta como Atendimento (chamado de antes deste campo existir).
  // "Concluir" não faz sentido pra um orçamento que ainda não virou
  // atendimento de verdade (ver CONTEXTO.md, chamado de orçamento).
  const ehOrcamento = c.tipoChamado === "Orçamento";
  const orcamentoPronto = c.orcamentoSituacao === "Finalizado";

  // realcar() = escapeHtml() + <mark> nos trechos que a busca encontrou. Com
  // a busca vazia ele se comporta igual ao escapeHtml de antes.
  const rc = (t) => realcar(t, termos);

  let orcamentoTexto = "";
  if (ehOrcamento && orcamentoPronto) {
    const material = Number(c.orcamentoValorMaterial) || 0;
    const maoDeObra = Number(c.orcamentoValorMaoDeObra) || 0;
    const quebrado = material + maoDeObra;
    const valor = quebrado > 0 ? quebrado : (Number(c.orcamentoValorAproximado) || 0);
    orcamentoTexto = `<p class="chamado-card-orcamento">${escapeHtml(dinheiro(valor))}` +
      `${c.orcamentoFormaPagamento ? " · " + rc(c.orcamentoFormaPagamento) : ""}</p>`;
    if (c.orcamentoDetalhes) orcamentoTexto += `<p class="doc-hint">${rc(c.orcamentoDetalhes)}</p>`;
  }

  card.innerHTML = `
    ${ehOrcamento ? `<span class="chamado-tipo-badge">Orçamento${orcamentoPronto ? "" : " · em aberto"}</span>` : ""}
    <div class="chamado-card-nome-linha"><div class="chamado-card-linha1"><span class="chamado-numero">#${rc(c.numero)}</span><strong>${rc(c.clienteNome)}</strong><span class="chamado-status-badge ${statusClasseChamado(c.status)}">${escapeHtml(c.status === "Aguardando confirmação de data" ? "Aguardando agendamento" : c.status)}</span>${(emAndamento || podeIniciar || podeAgir) ? `<button type="button" class="chamado-menu-botao" aria-label="Mais opções" aria-haspopup="true" title="Mais opções"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="19" r="1.9"/></svg></button>` : ""}</div><div class="chamado-card-linha2">${c.contatoNome ? (() => { const nome = String(c.contatoNome); const m = nome.match(/^([^([]*?)(\s*[([].*)?$/); return `<p class="doc-hint chamado-card-contato">Contato: <b class="chamado-contato-nome">${rc((m[1] || nome).trim())}</b>${m[2] ? rc(m[2]) : ""}</p>`; })() : ""}${criadoTexto}</div></div>
    <p class="doc-hint chamado-card-endereco">${rc(c.enderecoCopia)}${c.localExato ? " · " + rc(c.localExato) : ""}</p>
    <div class="chamado-card-descricao">${String(c.descricaoSolicitacao || "").split("\n").map((t) => t.trim()).filter(Boolean).map((t) => `<p>${rc(t)}</p>`).join("")}</div>
    ${horarioTexto}
    ${orcamentoTexto}
    <div class="chamado-card-acoes">
      ${emAndamento ? `<button type="button" class="botao-abrir-atendimento">▶ Abrir atendimento</button>` : ""}
      ${podeIniciar ? `<button type="button" class="botao-iniciar-atendimento">${escapeHtml(rotuloIniciarAtendimento(c))}</button>` : ""}
      ${ehOrcamento && podeAgir ? `<button type="button" class="botao-secundario botao-finalizar-orcamento">${orcamentoPronto ? "Editar orçamento" : "Finalizar orçamento"}</button>` : ""}
      ${ehOrcamento && podeAgir && orcamentoPronto ? `<button type="button" class="botao-secundario botao-transformar-atendimento">Transformar em atendimento</button>` : ""}
      ${!ehOrcamento && podeAgir ? `<button type="button" class="botao-secundario botao-concluir-chamado">Marcar concluído</button>` : ""}
      ${podeAgir ? `<button type="button" class="botao-secundario botao-perigo botao-cancelar-chamado">Cancelar chamado</button>` : ""}
    </div>
  `;

  // Botao de 3 pontinhos (canto superior direito): abre a lista com as acoes que antes eram botoes no rodape do cartao.
  const menuBotao = card.querySelector(".chamado-menu-botao");
  if (menuBotao) {
    card.querySelector(".chamado-card-nome-linha").classList.add("tem-menu");
    menuBotao.addEventListener("click", (evento) => {
      evento.stopPropagation();
      const abrir = !card.classList.contains("menu-aberto");
      chamadoMenusFechar();
      card.classList.toggle("menu-aberto", abrir);
      menuBotao.setAttribute("aria-expanded", abrir ? "true" : "false");
    });
    card.querySelector(".chamado-card-acoes").addEventListener("click", () => chamadoMenusFechar());
  }

  // Tocar no cartão edita o chamado (sem botão "Editar", pedido do dono 31/10/2026).
  // Os botões do cartão continuam fazendo só o que dizem; selecionar texto não abre.
  if (!opcoes.semEditar) { // na fila da Agenda o clique tem outro papel (arrastar / pular para o bloco)
    card.classList.add("chamado-card-editavel");
    card.title = "Toque para editar o chamado";
    card.addEventListener("click", (evento) => {
      if (evento.target.closest("button, a, input, select, textarea")) return;
      if (String(window.getSelection && window.getSelection()).trim()) return;
      abrirEdicaoChamado(c);
    });
  }

  const abrirAtendimentoBotao = card.querySelector(".botao-abrir-atendimento");
  if (abrirAtendimentoBotao) abrirAtendimentoBotao.addEventListener("click", () => abrirAtendimentoDoChamado(c.id));
  const iniciarBotao = card.querySelector(".botao-iniciar-atendimento");
  if (iniciarBotao) iniciarBotao.addEventListener("click", () => iniciarAtendimento(c));

  const finalizarBotao = card.querySelector(".botao-finalizar-orcamento");
  if (finalizarBotao) finalizarBotao.addEventListener("click", () => abrirFinalizarOrcamento(c));

  const transformarBotao = card.querySelector(".botao-transformar-atendimento");
  if (transformarBotao) {
    transformarBotao.addEventListener("click", () => {
      if (!confirm(`Cliente aceitou o orçamento do Chamado #${c.numero} (${c.clienteNome})? Ele vai virar um atendimento normal.`)) return;
      transformarBotao.disabled = true;
      transformarBotao.textContent = "Transformando...";
      transformarEmAtendimento(c.id, transformarBotao);
    });
  }

  const concluirBotao = card.querySelector(".botao-concluir-chamado");
  if (concluirBotao) {
    concluirBotao.addEventListener("click", () => {
      if (!confirm(`Marcar o Chamado #${c.numero} (${c.clienteNome}) como concluído?`)) return;
      concluirBotao.disabled = true;
      concluirBotao.textContent = "Marcando...";
      concluirChamado(c.id, concluirBotao);
    });
  }

  const cancelarBotao = card.querySelector(".botao-cancelar-chamado");
  if (cancelarBotao) {
    cancelarBotao.addEventListener("click", () => {
      // Pergunta de verdade (confirm nativo) em vez do botão virar vermelho
      // esperando um segundo toque -- esse formato ficava parecendo travado
      // quando a pessoa não completava o segundo toque na hora (voltava
      // depois e via só um botão vermelho sem explicação nenhuma).
      if (!confirm(`Cancelar o Chamado #${c.numero} (${c.clienteNome})?`)) return;
      cancelarBotao.disabled = true;
      cancelarBotao.textContent = "Cancelando...";
      cancelarChamado(c.id, cancelarBotao);
    });
  }

  return card;
}

// Mesmo formato do cancelar: muda na tela na hora (sem esperar outra rodada
// de rede) e ainda assim recarrega de verdade em seguida.
async function concluirChamado(id, botao) {
  let resposta;
  try {
    resposta = await pedirAoN8n("reagendar-chamado", { chamadoId: id, concluir: "true" });
  } catch (err) {
    resposta = null;
  }
  if (resposta && resposta.ok) {
    const alvo = chamadosSemData.find((c) => c.id === id) || chamadosComData.find((c) => c.id === id);
    if (alvo) alvo.status = "Concluído";
    desenharListaChamados();
    if (chamadosPaginaCarregada) agendaRedesenhar();
    await carregarChamados();
  } else {
    if (botao) {
      botao.disabled = false;
      botao.textContent = "Marcar concluído";
    }
    mostrarChamadosListaStatus("error", (resposta && resposta.mensagem) || "Não consegui marcar como concluído.");
  }
}

// Mesmo formato de cancelar/concluir -- muda na tela na hora, recarrega de
// verdade em seguida. Sem volta por aqui de propósito (ver comentário no
// workflow reagendar-chamado.json).
async function transformarEmAtendimento(id, botao) {
  let resposta;
  try {
    resposta = await pedirAoN8n("reagendar-chamado", { chamadoId: id, transformarEmAtendimento: "true" });
  } catch (err) {
    resposta = null;
  }
  if (resposta && resposta.ok) {
    const alvo = chamadosSemData.find((c) => c.id === id) || chamadosComData.find((c) => c.id === id);
    if (alvo) alvo.tipoChamado = "Atendimento";
    desenharListaChamados();
    if (chamadosPaginaCarregada) agendaRedesenhar();
    await carregarChamados();
  } else {
    if (botao) {
      botao.disabled = false;
      botao.textContent = "Transformar em atendimento";
    }
    mostrarChamadosListaStatus("error", (resposta && resposta.mensagem) || "Não consegui transformar em atendimento.");
  }
}

async function cancelarChamado(id, botao) {
  let resposta;
  try {
    resposta = await pedirAoN8n("reagendar-chamado", { chamadoId: id, cancelar: "true" });
  } catch (err) {
    resposta = null;
  }
  if (resposta && resposta.ok) {
    // Continua na tela, só muda de status (o dono pediu explicitamente: um
    // chamado cancelado não some, fica marcado "Cancelado" em vermelho --
    // ver CONTEXTO.md 16/09/2026). Atualiza na hora, sem esperar uma
    // segunda rodada de rede, e ainda assim recarrega de verdade em
    // seguida, pra pegar qualquer outra mudança.
    const alvo = chamadosSemData.find((c) => c.id === id) || chamadosComData.find((c) => c.id === id);
    if (alvo) alvo.status = "Cancelado";
    desenharListaChamados();
    if (chamadosPaginaCarregada) agendaRedesenhar();
    await carregarChamados();
  } else {
    // Se deu errado, o botão precisa voltar a funcionar -- senão fica
    // preso em "Cancelando..." pra sempre.
    if (botao) {
      botao.disabled = false;
      botao.textContent = "Cancelar chamado";
    }
    mostrarChamadosListaStatus("error", (resposta && resposta.mensagem) || "Não consegui cancelar.");
  }
}

// ----- Busca e filtros de "Consultar chamados" -----
// Peneira no navegador, em cima das listas que já vieram do n8n: digitar
// não pede nada pela rede. Por isso a busca continua funcionando com o
// túnel fora do ar, e responde na hora.

let chamadosFiltroAtivo = "todos";
// Legenda de status (igual a da Agenda): liga/desliga cada grupo. Cancelado nao aparece em lugar nenhum.
const chamadosFiltroStatus = { confirmado: true, aguardando: true, andamento: true, concluido: true };
function chamadoStatusLigado(c) {
  if (c.status === "Cancelado") return false; // cancelado some da lista (dono, 03/12/2026); o registro continua guardado
  return chamadosFiltroStatus[agendaClasseStatus(c.status, Boolean(c.reservadoInicio))];
}
function chamadosCanceladosLista() {
  return chamadosSemData.concat(chamadosComData)
    .filter((c) => c.status === "Cancelado")
    .sort((x, y) => (Number(x.numero) || 0) - (Number(y.numero) || 0));
}
function chamadosCanceladosDesenhar() {
  const lista = chamadosCanceladosLista();
  const alvo = document.getElementById("lista-chamados-cancelados");
  alvo.innerHTML = "";
  lista.forEach((c) => alvo.appendChild(montarCardChamado(c, Boolean(c.reservadoInicio), [], { semEditar: true })));
  document.getElementById("chamados-cancelados-vazio").classList.toggle("hidden", lista.length > 0);
}
function chamadosCanceladosAbrir(abrir) {
  document.getElementById("subpage-ch-consultar").classList.toggle("vendo-cancelados", abrir);
  document.getElementById("chamados-cancelados-vista").classList.toggle("hidden", !abrir);
  if (abrir) { chamadosCanceladosDesenhar(); window.scrollTo(0, 0); }
}
document.getElementById("chamados-cancelados-botao").addEventListener("click", () => chamadosCanceladosAbrir(true));
document.getElementById("chamados-cancelados-voltar").addEventListener("click", () => chamadosCanceladosAbrir(false));
function chamadosLegendaAtualizar() {
  const contagem = { confirmado: 0, aguardando: 0, andamento: 0, concluido: 0 };
  chamadosComData.concat(chamadosSemData).forEach((c) => {
    if (c.status !== "Cancelado") contagem[agendaClasseStatus(c.status, Boolean(c.reservadoInicio))]++;
  });
  document.querySelector("#chamados-cancelados-botao b").textContent = String(chamadosCanceladosLista().length);
  if (document.getElementById("subpage-ch-consultar").classList.contains("vendo-cancelados")) chamadosCanceladosDesenhar();
  document.querySelectorAll("#chamados-legenda .agenda-chip").forEach((b) => {
    const k = b.dataset.status, ligado = Boolean(chamadosFiltroStatus[k]);
    b.classList.toggle("on", ligado);
    b.setAttribute("aria-pressed", String(ligado));
    // Com concluídos antigos ainda no servidor, o número é o total de lá.
    b.querySelector("b").textContent = String(k === "concluido" && chamadosFaltamAntigos() ? chamadosTotalConcluidos : contagem[k]);
  });
}

// Tira acento e caixa. "sao" acha "São", "MONTE" acha "monte". (semAcento()
// está definida lá em cima, perto de normalizarTexto -- mesma função, os dois
// lugares que precisavam disso.)
function normalizarBusca(texto) {
  return semAcento(String(texto ?? "").normalize("NFD")).toLowerCase();
}

// Mesma normalização, mas devolvendo junto o mapa de posições: cada letra do
// texto normalizado aponta pra letra que a originou. Tirar acento muda o
// tamanho da string ("ç" vira "c" + um acento que some), então sem esse mapa
// os índices do trecho encontrado não serviriam pra realçar o texto original.
function normalizarComMapa(original) {
  let normal = "";
  const mapa = [];
  for (let i = 0; i < original.length; i++) {
    const limpo = semAcento(original[i].normalize("NFD")).toLowerCase();
    for (let j = 0; j < limpo.length; j++) {
      normal += limpo[j];
      mapa.push(i);
    }
  }
  return { normal, mapa };
}

// Cada palavra digitada é um termo, e todos precisam bater (não é "ou").
// O "#" some porque "#11" e "11" são a mesma busca pra quem digita.
function termosDaBusca(texto) {
  return normalizarBusca(texto)
    .split(/\s+/)
    .map((t) => t.replace(/^#/, ""))
    .filter(Boolean);
}

// Tudo que dá pra procurar num chamado, junto. A data entra já formatada
// (dd/mm/aaaa) pra quem digita "16/09" achar o dia, e o status entra pra
// "cancelado"/"agendado" funcionarem como busca sem precisar de botão.
function textoBuscavelChamado(c) {
  return [
    "#" + c.numero,
    c.clienteNome,
    c.enderecoCopia,
    c.localExato,
    c.descricaoSolicitacao,
    c.contatoNome,
    c.contatoWhatsApp,
    c.status,
    c.tipoChamado === "Orçamento" ? "Orçamento" : "",
    c.horarioCombinadoCliente,
    c.horarioCombinadoFim,
    c.reservadoInicio ? new Date(c.reservadoInicio).toLocaleDateString("pt-BR") : "",
  ].filter(Boolean).join(" ");
}

// Só os dígitos do que foi digitado, tudo junto. É o que faz um telefone
// copiado com máscara -- "(47) 98417-1428", que o split por espaço quebraria
// em dois pedaços inúteis -- achar "5547984171428" mesmo assim.
function digitosDaBusca(texto) {
  return String(texto ?? "").replace(/\D/g, "");
}

function chamadoCombina(c, termos, digitosBusca) {
  if (!termos.length) return true;
  const alvo = normalizarBusca(textoBuscavelChamado(c));
  const digitos = alvo.replace(/\D/g, "");

  // Atalho pra número digitado com pontuação: vale sozinho, antes da regra
  // palavra por palavra. A partir de 3 dígitos pra "47" não casar com meia
  // lista por acaso.
  if (digitosBusca.length >= 3 && digitos.includes(digitosBusca)) return true;

  return termos.every((t) => {
    if (alvo.includes(t)) return true;
    const so = t.replace(/\D/g, "");
    return so.length >= 3 && digitos.includes(so);
  });
}

function chamadoPassaFiltro(c) {
  if (chamadosFiltroAtivo === "todos") return true;
  if (chamadosFiltroAtivo === "cancelado") return c.status === "Cancelado";
  if (chamadosFiltroAtivo === "sem-data") return !c.reservadoInicio && c.status !== "Cancelado";

  // Daqui pra baixo são os filtros por tempo. Cancelado e Concluído nunca
  // entram: nenhum dos dois ocupa mais espaço na agenda, então não são "o
  // que tem pra hoje".
  if (c.status === "Cancelado" || c.status === "Concluído" || !c.reservadoInicio) return false;
  const inicio = new Date(c.reservadoInicio);
  const dia = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate());
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  if (chamadosFiltroAtivo === "hoje") return dia.getTime() === hoje.getTime();
  if (chamadosFiltroAtivo === "mes") return dia.getFullYear() === hoje.getFullYear() && dia.getMonth() === hoje.getMonth();
  if (chamadosFiltroAtivo === "semana") {
    const limite = new Date(hoje);
    limite.setDate(limite.getDate() + 7);
    return dia >= hoje && dia < limite;
  }
  return true;
}

// Escapa o texto e marca o que a busca encontrou, numa passada só. Tem que
// ser junto: escapar depois comeria as marcas, e marcar depois de escapar
// poderia acertar dentro de um "&amp;" e quebrar o HTML.
function realcar(texto, termos) {
  const bruto = String(texto ?? "");
  if (!termos || !termos.length || !bruto) return escapeHtml(bruto);

  const { normal, mapa } = normalizarComMapa(bruto);
  const faixas = [];
  termos.forEach((t) => {
    let de = 0;
    for (;;) {
      const achou = normal.indexOf(t, de);
      if (achou < 0) break;
      const fim = mapa[achou + t.length - 1];
      faixas.push([mapa[achou], (fim === undefined ? bruto.length - 1 : fim) + 1]);
      de = achou + 1;
    }
  });
  if (!faixas.length) return escapeHtml(bruto);

  // Termos que se sobrepõem virariam <mark> dentro de <mark>: junta antes.
  faixas.sort((a, b) => a[0] - b[0]);
  const juntas = [faixas[0]];
  for (let i = 1; i < faixas.length; i++) {
    const ultima = juntas[juntas.length - 1];
    if (faixas[i][0] <= ultima[1]) ultima[1] = Math.max(ultima[1], faixas[i][1]);
    else juntas.push(faixas[i]);
  }

  let saida = "";
  let pos = 0;
  juntas.forEach(([ini, fim]) => {
    saida += escapeHtml(bruto.slice(pos, ini)) + "<mark>" + escapeHtml(bruto.slice(ini, fim)) + "</mark>";
    pos = fim;
  });
  return saida + escapeHtml(bruto.slice(pos));
}

function limparBuscaEFiltros() {
  chamadosBuscaInput.value = "";
  chamadosFiltroAtivo = "todos";
  Object.keys(chamadosFiltroStatus).forEach((k) => { chamadosFiltroStatus[k] = true; });
  marcarFiltroAtivo();
  desenharListaChamados();
}

function marcarFiltroAtivo() {
  const menu = document.getElementById("chamados-filtro-menu");
  menu.querySelectorAll("button").forEach((b) => {
    const ativo = b.dataset.filtro === chamadosFiltroAtivo;
    b.classList.toggle("ativo", ativo);
    if (ativo) document.getElementById("chamados-filtro-rotulo").textContent = b.textContent;
  });
}

// Em andamento, Agendados e Concluídos desenham 10 por vez, os mais antigos primeiro (dono, 08/12/2026).
const CHAMADOS_POR_VEZ = 10;
const chamadosLimite = { andamento: CHAMADOS_POR_VEZ, agendados: CHAMADOS_POR_VEZ, concluidos: CHAMADOS_POR_VEZ };

function chamadosDesenharGrupo(grupo, lista, chamados, termos) {
  const pedaco = document.createDocumentFragment();
  chamados.slice(0, chamadosLimite[grupo]).forEach((c) => pedaco.appendChild(montarCardChamado(c, true, termos)));
  lista.innerHTML = "";
  lista.appendChild(pedaco);
  document.querySelector(`.chamados-exibir-mais[data-grupo="${grupo}"]`).classList.toggle("hidden", chamados.length <= chamadosLimite[grupo]);
}

document.querySelectorAll(".chamados-exibir-mais").forEach((botao) => botao.addEventListener("click", () => {
  chamadosLimite[botao.dataset.grupo] += CHAMADOS_POR_VEZ;
  desenharListaChamados();
  if (botao.dataset.grupo === "concluidos") chamadosBuscarPagina();
}));

function desenharListaChamados() {
  const termos = termosDaBusca(chamadosBuscaInput.value);
  const digitosBusca = digitosDaBusca(chamadosBuscaInput.value);
  const peneirando = termos.length > 0 || chamadosFiltroAtivo !== "todos" || Object.values(chamadosFiltroStatus).some((v) => !v);
  const cabe = (c) => chamadoPassaFiltro(c) && chamadoStatusLigado(c) && chamadoCombina(c, termos, digitosBusca);
  chamadosLegendaAtualizar();

  const porNumero = (x, y) => (Number(x.numero) || 0) - (Number(y.numero) || 0); // do mais antigo (menor número) ao mais recente
  const semData = chamadosSemData.filter((c) => c.status !== "Concluído" && cabe(c)).sort(porNumero);
  const comDataTodos = chamadosComData.filter(cabe).sort(porNumero);
  const concluidos = chamadosSemData.filter(cabe).concat(comDataTodos).filter((c) => c.status === "Concluído").sort(porNumero);
  const emAndamento = comDataTodos.filter((c) => c.status === "Em andamento"); // seção própria (dono, 08/12/2026)
  const comData = comDataTodos.filter((c) => c.status !== "Concluído" && c.status !== "Em andamento");

  // Monta fora da tela e encaixa de uma vez: com a lista inteira sendo
  // redesenhada a cada tecla, um appendChild por card faria o navegador
  // recalcular o layout N vezes por letra digitada.
  chamadosSemDataBloco.classList.toggle("hidden", semData.length === 0);
  const pedacoSemData = document.createDocumentFragment();
  semData.forEach((c) => pedacoSemData.appendChild(montarCardChamado(c, false, termos)));
  listaChamadosSemData.innerHTML = "";
  listaChamadosSemData.appendChild(pedacoSemData);

  chamadosComDataBloco.classList.toggle("hidden", comData.length === 0);
  chamadosDesenharGrupo("agendados", listaChamadosComData, comData, termos);

  document.getElementById("chamados-andamento-bloco").classList.toggle("hidden", emAndamento.length === 0);
  chamadosDesenharGrupo("andamento", document.getElementById("lista-chamados-andamento"), emAndamento, termos);

  const blocoConcluidos = document.getElementById("chamados-concluidos-bloco");
  const maisAntigos = chamadosFaltamAntigos() && chamadosFiltroStatus.concluido;
  blocoConcluidos.classList.toggle("hidden", concluidos.length === 0 && !maisAntigos);
  chamadosDesenharGrupo("concluidos", document.getElementById("lista-chamados-concluidos"),
    maisAntigos ? concluidos.slice(0, chamadosPrefixo) : concluidos, termos);
  if (maisAntigos) document.querySelector('.chamados-exibir-mais[data-grupo="concluidos"]').classList.toggle("hidden", chamadosTotalConcluidos <= chamadosLimite.concluidos);

  const total = chamadosSemData.concat(chamadosComData).filter((c) => c.status !== "Cancelado").length;
  const mostrando = semData.length + comData.length + emAndamento.length + concluidos.length;

  // "Não achei" e "não tem nenhum" são situações diferentes, e quem lê
  // precisa saber qual das duas é -- senão parece que sumiu tudo.
  chamadosVazioEl.classList.toggle("hidden", mostrando > 0);
  chamadosVazioTexto.textContent = peneirando
    ? "Nenhum chamado bate com essa busca."
    : "Nenhum chamado por aqui ainda.";
  chamadosLimparTudoBotao.classList.toggle("hidden", !peneirando);

  chamadosContagemEl.textContent = peneirando && total
    ? `${mostrando} de ${total} ${total === 1 ? "chamado" : "chamados"}`
    : "";

  chamadosBuscaLimpar.classList.toggle("hidden", !chamadosBuscaInput.value);
}

chamadosBuscaInput.addEventListener("input", () => {
  desenharListaChamados();
  if (chamadosBuscaInput.value.trim()) chamadosBuscarTudo(); // a busca alcança também os concluídos antigos
});

chamadosBuscaInput.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !chamadosBuscaInput.value) return;
  chamadosBuscaInput.value = "";
  desenharListaChamados();
});

chamadosBuscaLimpar.addEventListener("click", () => {
  chamadosBuscaInput.value = "";
  chamadosBuscaInput.focus();
  desenharListaChamados();
});

// Um ouvinte no grupo todo, não um por botão: assim não sobra listener
// pendurado se algum filtro for adicionado ou tirado do HTML depois.
function chamadosFiltroMenuFechar() {
  document.getElementById("chamados-filtro-menu").classList.add("hidden");
  document.getElementById("chamados-filtro-botao").setAttribute("aria-expanded", "false");
}
document.getElementById("chamados-legenda").addEventListener("click", (ev) => {
  const chip = ev.target.closest(".agenda-chip");
  if (!chip) return;
  chamadosFiltroStatus[chip.dataset.status] = !chamadosFiltroStatus[chip.dataset.status];
  desenharListaChamados();
});
chamadosFiltrosEl.addEventListener("click", (event) => {
  const botao = document.getElementById("chamados-filtro-botao");
  const menu = document.getElementById("chamados-filtro-menu");
  if (event.target.closest("#chamados-filtro-botao")) {
    const abrir = menu.classList.contains("hidden");
    menu.classList.toggle("hidden", !abrir);
    botao.setAttribute("aria-expanded", abrir ? "true" : "false");
    return;
  }
  const item = event.target.closest("#chamados-filtro-menu button");
  if (!item) return;
  chamadosFiltroAtivo = item.dataset.filtro;
  marcarFiltroAtivo();
  chamadosFiltroMenuFechar();
  desenharListaChamados();
});
document.addEventListener("click", (e) => { if (!e.target.closest("#chamados-filtros")) chamadosFiltroMenuFechar(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") chamadosFiltroMenuFechar(); });

chamadosLimparTudoBotao.addEventListener("click", limparBuscaEFiltros);
