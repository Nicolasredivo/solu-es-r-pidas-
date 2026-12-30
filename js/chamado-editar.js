// Editar chamado e finalizar orçamento.

// ----- editar chamado -----
//
// Uma tela só cobre tudo: endereço/local/descrição/observações/anexos/
// contato (via "App - Editar chamado"). Agendamento não é feito por aqui
// (ver CONTEXTO.md 14/09/2026) — o cliente em si também não muda, só o que
// foi pedido, onde, e pra quem.

// Ao lado do nome do cliente: contato, cargo (se tiver) e data de abertura.
function edicaoCabecalhoInfo(chamado, cadastro) {
  const alvo = chamadoEditarTitulo.querySelector(".chamado-editar-info");
  if (!alvo) return;
  edicaoContatoEsconder();
  const contato = String(chamado.contatoNome || "").trim();
  const cargo = cadastro && cadastro.cargo && !/[([]/.test(contato) ? ` (${cadastro.cargo})` : "";
  const aberto = chamado.criadoEm ? `Aberto em ${new Date(chamado.criadoEm).toLocaleDateString("pt-BR")}` : "";
  alvo.innerHTML = "";
  if (contato) {
    const nome = document.createElement("span");
    nome.className = "chamado-editar-contato";
    nome.tabIndex = 0;
    nome.textContent = contato;
    edicaoContatoLigar(nome, cadastro || { nome: contato, whatsapps: chamado.contatoWhatsApp ? [chamado.contatoWhatsApp] : [] });
    alvo.append(nome, cargo);
    if (aberto) alvo.append(" · ");
  }
  alvo.append(aberto);
}

// Balãozinho com o cadastro do contato: no computador aparece com o mouse em cima; no celular, um toque mostra e outro esconde.
function edicaoContatoEsconder() {
  const aberto = document.getElementById("chamado-contato-flutuante");
  if (aberto) aberto.remove();
}
function edicaoContatoMostrar(alvo, ct) {
  edicaoContatoEsconder();
  const caixa = document.createElement("div");
  caixa.id = "chamado-contato-flutuante";
  const linha = (rotulo, valor) => {
    if (!valor) return;
    const p = document.createElement("p");
    const r = document.createElement("span");
    r.textContent = rotulo;
    p.append(r, valor);
    caixa.appendChild(p);
  };
  linha("Nome", ct.nome);
  linha("Cargo", ct.cargo);
  linha("Empresa", (ct.empresas || []).join("\n"));
  linha("WhatsApp", (ct.whatsapps || []).join("\n"));
  linha("E-mail", (ct.emails || []).join("\n"));
  linha("Observações", ct.observacoes);
  chamadoEditarBox.appendChild(caixa);
  const a = alvo.getBoundingClientRect();
  const b = chamadoEditarBox.getBoundingClientRect();
  caixa.style.top = a.bottom - b.top + chamadoEditarBox.scrollTop + 6 + "px";
  caixa.style.left = Math.max(12, Math.min(a.left - b.left, chamadoEditarBox.clientWidth - caixa.offsetWidth - 12)) + "px";
}
function edicaoContatoLigar(nome, ct) {
  let toque = false;
  nome.addEventListener("pointerdown", (e) => { toque = e.pointerType !== "mouse"; });
  nome.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") edicaoContatoMostrar(nome, ct); });
  nome.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") edicaoContatoEsconder(); });
  nome.addEventListener("click", () => {
    if (!toque) return;
    if (document.getElementById("chamado-contato-flutuante")) edicaoContatoEsconder();
    else edicaoContatoMostrar(nome, ct);
  });
}
document.addEventListener("click", (e) => {
  if (!e.target.closest(".chamado-editar-contato, #chamado-contato-flutuante")) edicaoContatoEsconder();
});

async function abrirEdicaoChamado(chamado, { somenteVer = false } = {}) {
  chamadoEditarBox.style.translate = ""; // abre sempre no meio da tela
  chamadoEditandoAtual = chamado;
  chamadoEditarTitulo.innerHTML = `<small class="chamado-editar-numero">#${escapeHtml(String(chamado.numero))}</small> ${escapeHtml(chamado.clienteNome || "")}<span class="chamado-editar-info"></span>`;
  edicaoCabecalhoInfo(chamado, null);

  editChamadoLocalExato.value = chamado.localExato || "";
  // O campo é de hora (HH:MM). Texto livre antigo ("depois das 14h") não cabe
  // nele: fica em branco e, se continuar em branco, o valor antigo não é tocado.
  horaPor(editChamadoChegada, /^\d{2}:\d{2}$/.test(chamado.horarioCombinadoCliente || "") ? chamado.horarioCombinadoCliente : "");
  horaPor(document.getElementById("edit-chamado-chegada-fim"), /^\d{2}:\d{2}$/.test(chamado.horarioCombinadoFim || "") ? chamado.horarioCombinadoFim : "");
  chegadaSincronizar(editChamadoChegada);
  edicaoMotivosMontar(chamado.descricaoSolicitacao);
  editChamadoObservacoes.value = chamado.observacoesServico || "";

  if (chamado.anexos && chamado.anexos.length) {
    editChamadoAnexosAtuaisBloco.classList.remove("hidden");
    editChamadoAnexosAtuais.innerHTML = chamado.anexos
      .map((a) => `<p class="doc-hint">📎 ${a.url ? `<a href="${escapeHtml(a.url)}" target="_blank" rel="noopener">${escapeHtml(a.filename)}</a>` : escapeHtml(a.filename)}</p>`).join("");
  } else {
    editChamadoAnexosAtuaisBloco.classList.add("hidden");
    editChamadoAnexosAtuais.innerHTML = "";
  }

  mostrarEditChamadoStatus("neutral", "");

  edicaoModoVer(somenteVer);
  chamadoEditarBox.classList.remove("hidden");
  chamadoEditarBox.scrollTop = 0;
  editChamadoMotivos.querySelectorAll("textarea").forEach(chamadoMotivoAjustar);

  // Endereço e contato: só mostra escolha se o cliente tiver mais de um.
  // Carrega depois de abrir a caixa, pra não atrasar a abertura da tela.
  editChamadoLocalEscolhaBox.classList.add("hidden");
  editChamadoListaLocais.innerHTML = "";
  chamadoEditLocalEscolhidoId = "";
  editChamadoContatoEscolhaBox.classList.add("hidden");
  editChamadoListaContatos.innerHTML = "";
  chamadoEditContatoEscolhidoId = "";
  if (chamado.clienteId) {
    const [locaisResp, contatosResp] = await Promise.all([
      pedirAoN8n("listar-locais", { entidadeId: chamado.clienteId }),
      pedirAoN8n("listar-contatos", { entidadeId: chamado.clienteId }),
    ]);
    const listaLocais = (locaisResp && locaisResp.locais) || [];
    const listaContatos = (contatosResp && contatosResp.contatos) || [];
    // O chamado guarda só o nome do contato; o cargo vem do cadastro dele.
    const doChamado = listaContatos.find((ct) => ct.nome === chamado.contatoNome);
    if (doChamado && chamadoEditandoAtual === chamado) {
      edicaoCabecalhoInfo(chamado, doChamado);
      // A empresa onde o contato trabalha só vem no cadastro de contatos (sem atrasar o resto da tela).
      buscarContatosSalvos().then(() => {
        const completo = contatosCadastrados.find((ct) => ct.id === doChamado.id);
        if (completo) doChamado.empresas = completo.empresas;
      });
    }

    if (!somenteVer && listaLocais.length > 1) {
      editChamadoLocalEscolhaBox.classList.remove("hidden");
      listaLocais.forEach((loc) => {
        const nomeLoc = loc.nome || loc.endereco || "Sem nome";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chamado-contato-item" + (loc.endereco === chamado.enderecoCopia ? " active" : "");
        btn.textContent = nomeLoc;
        if (loc.endereco === chamado.enderecoCopia) chamadoEditLocalEscolhidoId = loc.id;
        btn.addEventListener("click", () => {
          chamadoEditLocalEscolhidoId = loc.id;
          editChamadoListaLocais.querySelectorAll(".chamado-contato-item").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
        });
        editChamadoListaLocais.appendChild(btn);
      });
    }

    if (!somenteVer && listaContatos.length > 1) {
      editChamadoContatoEscolhaBox.classList.remove("hidden");
      listaContatos.forEach((ct) => {
        const nomeCt = ct.nome || ct.whatsapps[0] || ct.emails[0] || "Sem nome";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chamado-contato-item" + (nomeCt === chamado.contatoNome ? " active" : "");
        btn.textContent = nomeCt;
        if (nomeCt === chamado.contatoNome) chamadoEditContatoEscolhidoId = ct.id;
        btn.addEventListener("click", () => {
          chamadoEditContatoEscolhidoId = ct.id;
          editChamadoListaContatos.querySelectorAll(".chamado-contato-item").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
        });
        editChamadoListaContatos.appendChild(btn);
      });
    }
  }
}

// "Ver card completo": o mesmo balão, só para olhar (sem campos vazios, botões de arquivo nem Salvar).
function edicaoModoVer(ver) {
  chamadoEditarBox.classList.toggle("somente-ver", ver);
  editChamadoObservacoes.readOnly = ver;
  editChamadoObservacoes.classList.toggle("hidden", ver && !editChamadoObservacoes.value.trim());
  const sim = document.getElementById("edit-chamado-chegada-sim");
  [sim, editChamadoChegada, document.getElementById("edit-chamado-chegada-fim")].forEach((c) => { c.disabled = ver; });
  chamadoEditarBox.querySelector('label[for="edit-chamado-chegada-sim"]').classList.toggle("hidden", ver && !sim.checked);
  if (!ver) return;
  [...editChamadoMotivos.children].forEach((linha, i) => {
    const campo = linha.querySelector("textarea");
    campo.readOnly = true;
    if (i && !campo.value) linha.remove();
    else if (!campo.value) linha.classList.add("hidden");
  });
}

// O balão fica no meio da tela, por cima de tudo (o fundo some junto quando ele está escondido).
const chamadoEditarFundo = document.createElement("div");
chamadoEditarFundo.id = "chamado-editar-fundo";
chamadoEditarFundo.appendChild(chamadoEditarBox);
document.body.appendChild(chamadoEditarFundo);
function fecharEdicaoChamado() {
  edicaoContatoEsconder();
  chamadoEditarBox.classList.add("hidden");
  chamadoEditandoAtual = null;
}
document.getElementById("chamado-editar-x").addEventListener("click", fecharEdicaoChamado);
// Clicar e segurar numa parte vazia do balão arrasta ele pela tela (só com o mouse; no celular o dedo continua rolando).
chamadoEditarBox.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "mouse" || e.button !== 0) return;
  if (e.target.closest("button, input, textarea, select, label, a, .chamado-editar-contato, #chamado-contato-flutuante")) return;
  const caixa = chamadoEditarBox.getBoundingClientRect();
  if (e.clientX - caixa.left - chamadoEditarBox.clientLeft >= chamadoEditarBox.clientWidth) return; // barra de rolagem
  e.preventDefault();
  const [x0, y0] = (chamadoEditarBox.style.translate || "0px 0px").split(" ").map(parseFloat).concat(0);
  const mover = (m) => {
    // Sempre sobra um pedaço do alto do balão na tela para pegar de volta.
    const dx = Math.min(Math.max(m.clientX - e.clientX, 80 - caixa.right), innerWidth - 80 - caixa.left);
    const dy = Math.min(Math.max(m.clientY - e.clientY, -caixa.top), innerHeight - 60 - caixa.top);
    chamadoEditarBox.style.translate = `${x0 + dx}px ${y0 + dy}px`;
  };
  const soltar = () => {
    window.removeEventListener("pointermove", mover);
    window.removeEventListener("pointerup", soltar);
    window.removeEventListener("pointercancel", soltar);
  };
  window.addEventListener("pointermove", mover);
  window.addEventListener("pointerup", soltar);
  window.addEventListener("pointercancel", soltar);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !chamadoEditarBox.classList.contains("hidden")) fecharEdicaoChamado();
});

async function salvarEdicaoChamado() {
  editChamadoSalvarBotao.disabled = true;
  mostrarEditChamadoStatus("neutral", "Salvando...");

  const corpoEdicao = {
    chamadoId: chamadoEditandoAtual.id,
    contatoId: chamadoEditContatoEscolhidoId,
    localId: chamadoEditLocalEscolhidoId,
    localExato: editChamadoLocalExato.value.trim(),
    descricaoSolicitacao: chamadoMotivosTexto(editChamadoMotivos),
    ...(editChamadoChegada.value || /^\d{2}:\d{2}$/.test(chamadoEditandoAtual.horarioCombinadoCliente || "")
      ? { horarioCombinadoCliente: editChamadoChegada.value } : {}),
    ...(document.getElementById("edit-chamado-chegada-fim").value || chamadoEditandoAtual.horarioCombinadoFim
      ? { horarioCombinadoFim: document.getElementById("edit-chamado-chegada-fim").value } : {}),
    observacoesServico: editChamadoObservacoes.value.trim(),
    anexosNovos: JSON.stringify(chamadoMotivosAnexos(editChamadoMotivos).map((a) => ({ filename: a.filename, contentType: a.contentType, base64: a.base64 }))),
  };

  let respostaEdicao;
  try {
    respostaEdicao = await pedirAoN8n("editar-chamado", corpoEdicao);
  } catch (err) {
    editChamadoSalvarBotao.disabled = false;
    mostrarEditChamadoStatus("error", "Não consegui falar com o servidor.");
    return;
  }
  editChamadoSalvarBotao.disabled = false;
  if (!respostaEdicao || !respostaEdicao.ok) {
    mostrarEditChamadoStatus("error", (respostaEdicao && respostaEdicao.mensagem) || "Não consegui salvar.");
    return;
  }

  chamadoEditarBox.classList.add("hidden");
  chamadoEditandoAtual = null;
  await carregarChamados();
}

editChamadoSalvarBotao.addEventListener("click", async () => {
  await salvarEdicaoChamado();
});

// ----- finalizar orçamento -----
//
// Preenche o preço/detalhes combinados. Reaproveita o MESMO webhook de
// editar-chamado (flag finalizarOrcamento=true) -- por isso manda de volta
// o endereço/descrição/observações sem mudar nada: esse webhook sempre
// regrava os três a partir do que vier no pedido, e sem reenviar o valor
// atual eles seriam apagados.
let orcamentoEditando = null;

function abrirFinalizarOrcamento(chamado) {
  orcamentoEditando = chamado;
  orcamentoTitulo.textContent = `Orçamento #${chamado.numero} — ${chamado.clienteNome}`;
  porValorNoCampo(orcamentoValorMaterialInput, chamado.orcamentoValorMaterial);
  porValorNoCampo(orcamentoValorMaoObraInput, chamado.orcamentoValorMaoDeObra);
  porValorNoCampo(orcamentoValorAproximadoInput, chamado.orcamentoValorAproximado);
  orcamentoFormaPagamentoInput.value = chamado.orcamentoFormaPagamento || "";
  orcamentoDetalhesInput.value = chamado.orcamentoDetalhes || "";
  mostrarOrcamentoStatus("neutral", "");
  orcamentoBox.classList.remove("hidden");
  orcamentoBox.scrollIntoView({ behavior: "smooth", block: "start" });
}

orcamentoCancelarFormBotao.addEventListener("click", () => {
  orcamentoBox.classList.add("hidden");
  orcamentoEditando = null;
});

async function salvarOrcamento() {
  const material = valorDoCampo(orcamentoValorMaterialInput);
  const maoDeObra = valorDoCampo(orcamentoValorMaoObraInput);
  const aproximado = valorDoCampo(orcamentoValorAproximadoInput);
  // Finalizar sem preço nenhum não faz sentido -- é justamente o que essa
  // tela existe pra registrar. Confere aqui, na hora, sem ida nenhuma ao
  // servidor: mais rápido pra quem digitou errado perceber.
  if (!material && !maoDeObra && !aproximado) {
    mostrarOrcamentoStatus("error", "Informe pelo menos um valor (material, mão de obra ou aproximado).");
    return;
  }

  orcamentoSalvarBotao.disabled = true;
  mostrarOrcamentoStatus("neutral", "Salvando...");

  const corpo = {
    chamadoId: orcamentoEditando.id,
    finalizarOrcamento: "true",
    orcamentoValorMaterial: String(material),
    orcamentoValorMaoDeObra: String(maoDeObra),
    orcamentoValorAproximado: String(aproximado),
    orcamentoFormaPagamento: orcamentoFormaPagamentoInput.value.trim(),
    orcamentoDetalhes: orcamentoDetalhesInput.value.trim(),
    // Reenviados sem mudar -- ver comentário acima.
    localExato: orcamentoEditando.localExato || "",
    descricaoSolicitacao: orcamentoEditando.descricaoSolicitacao || "",
    observacoesServico: orcamentoEditando.observacoesServico || "",
  };

  let resposta;
  try {
    resposta = await pedirAoN8n("editar-chamado", corpo);
  } catch (err) {
    orcamentoSalvarBotao.disabled = false;
    mostrarOrcamentoStatus("error", "Não consegui falar com o servidor.");
    return;
  }
  orcamentoSalvarBotao.disabled = false;
  if (!resposta || !resposta.ok) {
    mostrarOrcamentoStatus("error", (resposta && resposta.mensagem) || "Não consegui salvar.");
    return;
  }

  mostrarToast("Orçamento finalizado!");
  orcamentoBox.classList.add("hidden");
  orcamentoEditando = null;
  await carregarChamados();
}

orcamentoSalvarBotao.addEventListener("click", async () => {
  await salvarOrcamento();
});

// "Consultar chamados" e "Agenda" mostram o mesmo dado carregado uma vez só
// (chamadosSemData/chamadosComData), cada um do seu jeito -- qualquer um dos
// dois dispara o carregamento na primeira vez.
function carregarChamadosSeNecessario() {
  if (!chamadosPaginaCarregada) {
    chamadosPaginaCarregada = true;
    carregarChamados();
  }
}

// Chamados: uma página só, com as abas "Consultar" e "Criar chamado" (08/11/2026). Vindo de
// outra tela, ela abre sempre em "Consultar" (pedido do dono). Tocar no menu já estando nela não
// troca a aba, para não esconder um chamado sendo criado.
const paginaChamados = document.getElementById("page-chamados");
const menuChamados = document.querySelector('.sidebar-item[data-page="chamados"]');

function mostrarAbaChamados(alvo) {
  paginaChamados.querySelectorAll(".subtab").forEach((aba) => aba.classList.toggle("active", aba.dataset.subpage === alvo));
  paginaChamados.querySelectorAll(".subpage").forEach((bloco) => bloco.classList.toggle("hidden", bloco.id !== `subpage-${alvo}`));
  ajustarAlturasAuto(paginaChamados);
}

// Leva para a lista (Agenda, atendimento, avisos de horário): abre a página e a aba Consultar.
function irParaConsultarChamados() {
  menuChamados.click();
  mostrarAbaChamados("ch-consultar");
}

// Botão da fila na Agenda, acima de "Concluído" (dono, 08/12/2026).
// Por ele abre só a consulta, sem as abas (o menu volta ao normal).
document.getElementById("agenda-fila-janela").addEventListener("click", () => {
  irParaConsultarChamados();
  paginaChamados.classList.add("so-consultar");
});

// Captura: roda antes do ouvinte geral do menu, que é quem mostra a página.
menuChamados.addEventListener("click", () => {
  paginaChamados.classList.remove("so-consultar", "so-criar");
  if (paginaChamados.classList.contains("hidden")) mostrarAbaChamados("ch-consultar");
}, true);
menuChamados.addEventListener("click", carregarChamadosSeNecessario);
menuChamados.addEventListener("click", () => {
  Object.keys(chamadosLimite).forEach((g) => { chamadosLimite[g] = CHAMADOS_POR_VEZ; });
  desenharListaChamados();
  chamadosBuscarPagina();
});
document.querySelector('.sidebar-item[data-page="agenda"]').addEventListener("click", () => {
  // A ordem importa: quem troca de página é o ouvinte lá de cima, que roda
  // antes deste. Então aqui a #page-agenda já está visível e tem altura de
  // verdade -- é o que a linha do tempo precisa pra se posicionar direito.
  agendaAoAbrir();
  carregarChamadosSeNecessario();
});
