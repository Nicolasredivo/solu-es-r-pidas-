// Chamados > Novo: busca do cliente, motivos, anexos e criação. Também as referências da tela usadas pelos outros arquivos de chamados e agenda.

// ===================== Chamados =====================
//
// Criação e agendamento inicial: escolher o cliente, descrever o pedido,
// marcar (ou não) uma data, e o sistema avisar quando dois chamados batem
// horário. Atendimento/execução, materiais, conclusão e cobrança ficam para
// uma etapa futura — decisão do dono, para não inchar o escopo agora.

const chamadosStatusEl = document.getElementById("chamados-status");
const chamadosSemDataBloco = document.getElementById("chamados-sem-data-bloco");
const listaChamadosSemData = document.getElementById("lista-chamados-sem-data");
const listaChamadosComData = document.getElementById("lista-chamados-com-data");
const recarregarChamadosBotao = document.getElementById("recarregar-chamados");
const chamadosComDataBloco = document.getElementById("chamados-com-data-bloco");
const chamadosBuscaInput = document.getElementById("chamados-busca");
const chamadosBuscaLimpar = document.getElementById("chamados-busca-limpar");
const chamadosFiltrosEl = document.getElementById("chamados-filtros");
const chamadosContagemEl = document.getElementById("chamados-contagem");
const chamadosVazioEl = document.getElementById("chamados-vazio");
const chamadosVazioTexto = document.getElementById("chamados-vazio-texto");
const chamadosLimparTudoBotao = document.getElementById("chamados-limpar-tudo");
const agendaAtualizarBotao = document.getElementById("agenda-atualizar");
const agendaListaEl = document.getElementById("agenda-lista");
const agendaPainelEl = agendaListaEl.closest(".agenda-painel");
const agendaAvisoEl = document.getElementById("agenda-aviso");
const agendaFantasmaEl = document.getElementById("agenda-fantasma");
const agendaMenuEl = document.getElementById("agenda-menu");
const agendaAgoraBotao = document.getElementById("agenda-agora");
const agendaDesfazerBotao = document.getElementById("agenda-desfazer");
const agendaRefazerBotao = document.getElementById("agenda-refazer");

const chamadoEditarBox = document.getElementById("chamado-editar-box");
const chamadoEditarTitulo = document.getElementById("chamado-editar-titulo");
const editChamadoContatoEscolhaBox = document.getElementById("edit-chamado-contato-escolha");
const editChamadoListaContatos = document.getElementById("edit-chamado-lista-contatos");
const editChamadoLocalEscolhaBox = document.getElementById("edit-chamado-local-escolha");
const editChamadoListaLocais = document.getElementById("edit-chamado-lista-locais");
const editChamadoLocalExato = document.getElementById("edit-chamado-local-exato");
const editChamadoChegada = document.getElementById("edit-chamado-chegada");
const editChamadoMotivos = document.getElementById("edit-chamado-motivos");
const editChamadoObservacoes = document.getElementById("edit-chamado-observacoes");
const editChamadoAnexosAtuaisBloco = document.getElementById("edit-chamado-anexos-atuais-bloco");
const editChamadoAnexosAtuais = document.getElementById("edit-chamado-anexos-atuais");
const editChamadoSalvarBotao = document.getElementById("edit-chamado-salvar");
const editChamadoStatus = document.getElementById("edit-chamado-status");

const orcamentoBox = document.getElementById("orcamento-box");
const orcamentoTitulo = document.getElementById("orcamento-titulo");
const orcamentoValorMaterialInput = document.getElementById("orcamento-valor-material");
const orcamentoValorMaoObraInput = document.getElementById("orcamento-valor-mao-obra");
const orcamentoValorAproximadoInput = document.getElementById("orcamento-valor-aproximado");
const orcamentoFormaPagamentoInput = document.getElementById("orcamento-forma-pagamento");
const orcamentoDetalhesInput = document.getElementById("orcamento-detalhes");
const orcamentoSalvarBotao = document.getElementById("orcamento-salvar");
const orcamentoCancelarFormBotao = document.getElementById("orcamento-cancelar-form");
const orcamentoStatus = document.getElementById("orcamento-status");
ligarMascaraDinheiro(orcamentoValorMaterialInput);
ligarMascaraDinheiro(orcamentoValorMaoObraInput);
ligarMascaraDinheiro(orcamentoValorAproximadoInput);

const chamadosBusca = document.getElementById("chamado-busca-cliente");
const chamadosListaClientes = document.getElementById("chamado-lista-clientes");
const chamadoClienteStatus = document.getElementById("chamado-cliente-status");
const chamadoPassoCliente = document.getElementById("chamado-passo-cliente");
const chamadoClienteEscolhidoBox = document.getElementById("chamado-cliente-escolhido");
const chamadoClienteNomeEl = document.getElementById("chamado-cliente-nome");
const chamadoClienteEnderecoEl = document.getElementById("chamado-cliente-endereco");
const chamadoTrocarClienteBotao = document.getElementById("chamado-trocar-cliente");
const chamadoContatoEscolhaBox = document.getElementById("chamado-contato-escolha");
const chamadoListaContatos = document.getElementById("chamado-lista-contatos");
const chamadoLocalEscolhaBox = document.getElementById("chamado-local-escolha");
const chamadoListaLocais = document.getElementById("chamado-lista-locais");
const chamadoLocalExatoInput = document.getElementById("chamado-local-exato");
const chamadoChegadaInput = document.getElementById("chamado-chegada");
// Quadradinho "Sim" do horário combinado: marcado mostra o campo da hora; desmarcado esvazia e esconde.
function chegadaSincronizar(campo) {
  const tem = !!(campo.value || document.getElementById(campo.id + "-fim").value);
  document.getElementById(campo.id + "-sim").checked = tem;
  document.getElementById(campo.id + "-horas").classList.toggle("hidden", !tem);
}
// Lista própria de horários (de 15 em 15 min): o reloginho do navegador rolava rápido demais na rodinha do mouse.
document.querySelectorAll("select.chegada-hora").forEach((s) => {
  s.add(new Option("--:--", ""));
  // Manhã das 08:00 às 11:30 e tarde das 13:30 às 18:00.
  for (let m = 8 * 60; m <= 18 * 60; m += 15) if (m <= 11 * 60 + 30 || m >= 13 * 60 + 30) s.add(new Option(String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0")));
});
// Horário salvo fora dessa lista entra nela, para não se perder.
function horaPor(campo, hora) {
  if (hora && ![...campo.options].some((o) => o.value === hora)) {
    campo.add(new Option(hora), [...campo.options].find((o) => o.value > hora) || null);
  }
  campo.value = hora;
}
// Texto do horário combinado: início e fim são independentes (pode ter só um).
function horarioCombinadoTexto(c) {
  const ini = c.horarioCombinadoCliente || "";
  const fim = c.horarioCombinadoFim || "";
  if (ini && fim) return `${ini} às ${fim}`;
  return ini || (fim ? `até ${fim}` : "");
}
["chamado-chegada", "edit-chamado-chegada"].forEach((id) => {
  const campo = document.getElementById(id);
  const sim = document.getElementById(id + "-sim");
  const fim = document.getElementById(id + "-fim");
  sim.addEventListener("change", () => {
    if (!sim.checked) campo.value = fim.value = "";
    document.getElementById(id + "-horas").classList.toggle("hidden", !sim.checked);
    if (sim.checked) campo.focus();
  });
});
const chamadoDescricaoInput = document.getElementById("chamado-descricao");
// Campo "Descreva o motivo": comeca com 1 linha e cresce sozinho conforme o texto (sem arrastar manual).
function chamadoMotivoAjustar(t) {
  t.style.height = "auto";
  t.style.height = t.scrollHeight + (t.offsetHeight - t.clientHeight) + "px";
}
function chamadoDescricaoAjustar() {
  document.querySelectorAll("#chamado-campos textarea").forEach(chamadoMotivoAjustar);
}
const chamadoMotivos = document.getElementById("chamado-motivos");
document.getElementById("chamado-campos").addEventListener("input", (e) => { if (e.target.matches("textarea")) chamadoMotivoAjustar(e.target); });
window.addEventListener("resize", chamadoDescricaoAjustar);
// A altura certa só dá para medir com o campo na tela: reajusta quando a lista de motivos aparece ou muda de largura.
new ResizeObserver(() => requestAnimationFrame(chamadoDescricaoAjustar)).observe(chamadoMotivos);
// Botao + na borda direita: abre outro campo igual logo abaixo (empurra o resto). Nos extras o botao vira "-" e remove o campo.
function chamadoMotivoAdicionar(focar, destino = chamadoMotivos, statusFn = mostrarChamadoStatus) {
  const linha = document.createElement("div");
  linha.className = "chamado-motivo-linha chamado-motivo-extra";
  linha.innerHTML = '<textarea rows="1" placeholder="Descreva o motivo do chamado e o local exato em que deve ser realizado o serviço dentro do condomínio ou empresa" aria-label="Outro motivo do chamado"></textarea>' +
    '<button type="button" class="chamado-motivo-botao" title="Remover este campo" aria-label="Remover este campo">−</button>';
  destino.appendChild(linha);
  linha.querySelector("button").addEventListener("click", () => { soltarAnexos(linha.chamadoAnexos); linha.remove(); });
  chamadoMotivoMontarAnexos(linha, statusFn);
  if (focar) linha.querySelector("textarea").focus();
  return linha;
}
// Cada campo de motivo tem os próprios botões de foto e PDF e a própria lista de arquivos.
function chamadoMotivoMontarAnexos(linha, statusFn = mostrarChamadoStatus) {
  linha.chamadoAnexos = [];
  const botoes = document.createElement("div");
  botoes.className = "chamado-motivo-anexo-botoes";
  const lista = document.createElement("div");
  lista.className = "chamado-motivo-anexos";
  const desenhar = () => {
    lista.innerHTML = "";
    linha.chamadoAnexos.forEach((a, i) => {
      const item = document.createElement("div");
      item.className = "chamado-anexo-item";
      item.innerHTML = (a.contentType.startsWith("image/") ? `<img src="${a.url}" alt="" />` : `<span class="chamado-anexo-icone">📄</span>`) +
        `<span class="chamado-anexo-nome">${escapeHtml(a.filename)}</span>` +
        `<button type="button" class="chamado-anexo-remover" title="Remover ${escapeHtml(a.filename)}" aria-label="Remover ${escapeHtml(a.filename)}">×</button>`;
      item.querySelector("button").addEventListener("click", () => {
        soltarAnexo(linha.chamadoAnexos[i]);
        linha.chamadoAnexos.splice(i, 1);
        desenhar();
      });
      lista.appendChild(item);
    });
  };
  [["📷 Adicionar foto", "image/*"], ["📄 Adicionar PDF", "application/pdf"]].forEach(([texto, aceita]) => {
    const rotulo = document.createElement("label");
    rotulo.className = "chamado-motivo-anexo";
    rotulo.tabIndex = 0;
    rotulo.textContent = texto;
    const entrada = document.createElement("input");
    entrada.type = "file";
    entrada.accept = aceita;
    entrada.multiple = true;
    entrada.className = "hidden";
    entrada.addEventListener("change", () =>
      processaArquivosSelecionados(entrada, linha.chamadoAnexos, statusFn, desenhar));
    rotulo.appendChild(entrada);
    ligarBotaoAnexoTeclado(rotulo);
    botoes.appendChild(rotulo);
  });
  linha.querySelector("textarea").after(botoes);
  linha.appendChild(lista);
  linha.desenharAnexos = desenhar;
}
function chamadoMotivosAnexos(destino = chamadoMotivos) {
  return [...destino.children].flatMap((l) => l.chamadoAnexos || []);
}
// Na edição os motivos voltam um por campo (cada linha do texto salvo), com pelo menos dois.
function edicaoMotivosMontar(texto) {
  soltarAnexos(chamadoMotivosAnexos(editChamadoMotivos));
  editChamadoMotivos.innerHTML = "";
  const partes = String(texto || "").split("\n").map((t) => t.trim()).filter(Boolean);
  for (let i = 0; i < Math.max(2, partes.length); i++) {
    const linha = chamadoMotivoAdicionar(false, editChamadoMotivos, mostrarEditChamadoStatus);
    linha.querySelector("textarea").value = partes[i] || "";
    if (i) continue;
    const botao = linha.querySelector(".chamado-motivo-botao");
    const mais = botao.cloneNode();
    mais.textContent = "+";
    mais.title = "Adicionar outro campo";
    mais.setAttribute("aria-label", "Adicionar outro campo");
    mais.addEventListener("click", () => chamadoMotivoAdicionar(true, editChamadoMotivos, mostrarEditChamadoStatus));
    botao.replaceWith(mais);
  }
}
function edicaoMotivosTexto() {
  return [...editChamadoMotivos.querySelectorAll("textarea")].map((t) => t.value.trim().replace(/\s*\n\s*/g, " ")).filter(Boolean).join("\n");
}
editChamadoMotivos.addEventListener("input", (e) => { if (e.target.matches("textarea")) chamadoMotivoAjustar(e.target); });
chamadoMotivoMontarAnexos(chamadoMotivos.querySelector(".chamado-motivo-linha"));
document.getElementById("chamado-motivo-mais").addEventListener("click", () => chamadoMotivoAdicionar(true));
chamadoMotivoAdicionar(false); // padrao: dois campos abertos
function chamadoMotivosTexto() {
  return [...chamadoMotivos.querySelectorAll("textarea")].map((t) => t.value.trim().replace(/\s*\n\s*/g, " ")).filter(Boolean).join("\n");
}
const chamadoObservacoesInput = document.getElementById("chamado-observacoes");
const chamadoForm = document.getElementById("chamado-form");
const chamadoSalvarBotao = document.getElementById("chamado-salvar-botao");
const chamadoStatus = document.getElementById("chamado-status");
const chamadoGrupoTipo = document.getElementById("chamado-grupo-tipo");
const chamadoTipoDica = document.getElementById("chamado-tipo-dica");

// A dica só existe pra explicar o que muda ao escolher Orçamento -- em
// Atendimento (o padrão de sempre) o formulário fica exatamente como já era.
configurarGrupo(chamadoGrupoTipo, (botao) => {
  chamadoTipoDica.classList.toggle("hidden", botao.dataset.valor !== "Orçamento");
});

let chamadosCadastros = [];
let chamadosCadastrosCarregados = false;
let chamadosPaginaCarregada = false;
let chamadoClienteEscolhido = null;
let chamadoContatoEscolhidoId = "";
let chamadoLocalEscolhidoId = "";
let chamadosSemData = [];
let chamadosComData = [];

// Concluídos antigos (08/12/2026): o servidor manda os abertos de qualquer data e os concluídos do mês passado em
// diante. Os mais antigos vêm só quando o calendário chega neles (ou na consulta) e ficam guardados nesta sessão.
const chamadosAntigos = new Map(); // id -> chamado concluído antigo já buscado
const chamadosMesesPedidos = new Set(); // "AAAA-MM"
let chamadosConcluidosDesde = ""; // vazio = ainda não carregou
let chamadosTemMaisAntigos = false;
let chamadosTudoPedido = false;

function chamadosJuntarAntigos() {
  const ids = new Set(chamadosSemData.concat(chamadosComData).map((c) => c.id));
  chamadosAntigos.forEach((c, id) => { if (!ids.has(id)) (c.reservadoInicio ? chamadosComData : chamadosSemData).push(c); });
  chamadosComData.sort((a, b) => new Date(a.reservadoInicio) - new Date(b.reservadoInicio));
}

async function chamadosBuscarAntigos(pedido) {
  // O envio é um formulário: objeto vai como texto JSON.
  const dados = await pedirAoN8n("listar-chamados", { concluidos: typeof pedido === "string" ? pedido : JSON.stringify(pedido) });
  if (!dados || !dados.ok) throw new Error("sem resposta");
  const vieram = (dados.semData || []).concat(dados.comData || []).filter((c) => c.status === "Concluído");
  const novos = vieram.filter((c) => !chamadosAntigos.has(c.id));
  if (!novos.length) return vieram.length;
  novos.forEach((c) => chamadosAntigos.set(c.id, c));
  chamadosJuntarAntigos();
  desenharListaChamados();
  desenharAgenda();
  return vieram.length;
}

// Consulta: o servidor manda os concluídos de 10 em 10, do mais antigo para o mais novo (dono, 08/12/2026).
// chamadosPrefixo = quantos dos mais antigos já vieram; a lista não passa disso enquanto houver mais.
let chamadosTotalConcluidos = 0;
let chamadosPrefixo = 0;
let chamadosPaginaEmCurso = false;

function chamadosFaltamAntigos() { return chamadosTemMaisAntigos && !chamadosTudoPedido; }

async function chamadosBuscarPagina() {
  const falta = Math.min(chamadosLimite.concluidos, chamadosTotalConcluidos) - chamadosPrefixo;
  if (!chamadosFaltamAntigos() || chamadosPaginaEmCurso || falta <= 0) return;
  chamadosPaginaEmCurso = true;
  let vieram = 0;
  try {
    vieram = await chamadosBuscarAntigos({ pular: chamadosPrefixo, limite: falta });
    chamadosPrefixo += vieram;
  } catch (err) {
    mostrarChamadosListaStatus("error", "Não consegui buscar os concluídos antigos.");
  }
  chamadosPaginaEmCurso = false;
  desenharListaChamados();
}

// Chamado pelo desenho do calendário: busca os meses visíveis e os vizinhos que ainda não vieram.
function chamadosPedirPeriodo(ini, fim) {
  if (!chamadosTemMaisAntigos || chamadosTudoPedido) return;
  const folga = 28 * 24 * 3600 * 1000;
  [ini - folga, ini, fim, fim + folga].forEach((t) => {
    const mes = new Date(t).toISOString().slice(0, 7);
    if (mes + "-01" >= chamadosConcluidosDesde || chamadosMesesPedidos.has(mes)) return;
    chamadosMesesPedidos.add(mes);
    chamadosBuscarAntigos({ de: mes + "-01", ate: mes + "-31" }).catch(() => chamadosMesesPedidos.delete(mes));
  });
}

async function chamadosBuscarTudo() {
  if (!chamadosTemMaisAntigos || chamadosTudoPedido) return;
  chamadosTudoPedido = true;
  try {
    await chamadosBuscarAntigos("todos");
  } catch (err) {
    chamadosTudoPedido = false;
    mostrarChamadosListaStatus("error", "Não consegui buscar os concluídos antigos.");
  }
  desenharListaChamados();
}
let chamadoEditandoAtual = null;
let chamadoEditContatoEscolhidoId = "";
let chamadoEditLocalEscolhidoId = "";

function mostrarChamadoStatus(tipo, mensagem) {
  chamadoStatus.textContent = mensagem;
  chamadoStatus.className = `status show ${tipo}`;
}
function mostrarEditChamadoStatus(tipo, mensagem) {
  editChamadoStatus.textContent = mensagem;
  editChamadoStatus.className = `status show ${tipo}`;
}
function mostrarOrcamentoStatus(tipo, mensagem) {
  orcamentoStatus.textContent = mensagem;
  orcamentoStatus.className = `status show ${tipo}`;
}
function mostrarChamadosListaStatus(tipo, mensagem) {
  chamadosStatusEl.textContent = mensagem;
  chamadosStatusEl.className = `doc-hint ${tipo}`;
}

// ----- passo 1: busca de cliente, 100% no navegador -----

function pontuaTexto(termo, alvo) {
  const t = termo.toLowerCase();
  const a = String(alvo || "").toLowerCase();
  if (!t || !a) return 0;
  if (a === t) return 100;
  if (a.startsWith(t)) return 80;
  if (a.includes(t)) return 50;
  return 0;
}

function pontuaCadastroChamado(c, termo) {
  return Math.max(
    pontuaTexto(termo, c.razaoSocial), pontuaTexto(termo, c.nomeFantasia),
    pontuaTexto(termo, c.documento), pontuaTexto(termo, c.contato)
  );
}

async function carregarCadastrosParaChamados() {
  if (chamadosCadastrosCarregados) return;
  try {
    const dados = await pedirAoN8n("listar-cadastros", {});
    if (dados && dados.ok) {
      chamadosCadastros = dados.cadastros || [];
      chamadosCadastrosCarregados = true;
    }
  } catch (err) {
    // Falhar aqui só deixa a lista de clientes vazia -- quem chama segue em
    // frente. O que não pode é a promessa rejeitada escapar sem dono.
  }
}

// A lista só aparece depois de digitar (dono, 08/12/2026), com os 15 melhores resultados.
function desenharResultadosBuscaChamado(termo) {
  const encontrados = chamadosCadastros
    .map((c) => ({ c, pontos: pontuaCadastroChamado(c, termo) }))
    .filter((x) => x.pontos > 0)
    .sort((a, b) => b.pontos - a.pontos)
    .slice(0, 15);

  chamadosListaClientes.innerHTML = "";
  // Menu flutuante com × para fechar (como o balão do navegador): não empurra o formulário.
  const fechar = document.createElement("button");
  fechar.type = "button";
  fechar.className = "chamado-lista-fechar";
  fechar.setAttribute("aria-label", "Fechar a lista");
  fechar.textContent = "×";
  fechar.addEventListener("click", () => { chamadoListaClientesMostrar(false); chamadosBusca.blur(); });
  chamadosListaClientes.appendChild(fechar);

  if (!encontrados.length) {
    chamadosListaClientes.insertAdjacentHTML("beforeend", `<p class="doc-hint">Nenhum cliente encontrado.</p>`);
    return;
  }

  encontrados.forEach(({ c }) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "chamado-resultado-item";
    item.innerHTML = `<strong>${escapeHtml(c.razaoSocial || c.nomeFantasia)}</strong>` +
      `<span>${escapeHtml(c.documento)}${c.contato ? " · " + escapeHtml(c.contato) : ""}</span>`;
    item.addEventListener("click", () => escolherClienteChamado(c.id));
    chamadosListaClientes.appendChild(item);
  });
}

// A lista de clientes é um menu que aparece só enquanto a busca está em uso: abre ao focar/digitar e fecha ao escolher um cliente,
// apertar Esc, clicar fora ou passar o foco (Tab) para outro campo. Fica com altura máxima e rola, para não empurrar o formulário.
function chamadoListaClientesMostrar(mostrar) {
  chamadosListaClientes.classList.toggle("hidden", !mostrar);
}
chamadoListaClientesMostrar(false);
function chamadoBuscaAtualizar() {
  const termo = chamadosBusca.value.trim();
  if (termo) desenharResultadosBuscaChamado(termo);
  chamadoListaClientesMostrar(Boolean(termo) && document.activeElement === chamadosBusca);
}
chamadosBusca.addEventListener("focus", async () => {
  await carregarCadastrosParaChamados();
  chamadoBuscaAtualizar();
});
chamadosBusca.addEventListener("input", chamadoBuscaAtualizar);
chamadosBusca.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { chamadoListaClientesMostrar(false); chamadosBusca.blur(); } });
document.addEventListener("pointerdown", (ev) => {
  if (chamadosListaClientes.classList.contains("hidden")) return;
  if (ev.target.closest && ev.target.closest("#chamado-busca-cliente, #chamado-lista-clientes, .campo-x:has(#chamado-busca-cliente)")) return;
  chamadoListaClientesMostrar(false);
}, true);
document.addEventListener("focusin", (ev) => {
  if (chamadosListaClientes.classList.contains("hidden")) return;
  if (ev.target.closest && ev.target.closest("#chamado-busca-cliente, #chamado-lista-clientes")) return;
  chamadoListaClientesMostrar(false);
});

async function escolherClienteChamado(entidadeId) {
  chamadoClienteStatus.classList.remove("chamado-aviso-erro");
  chamadoClienteStatus.textContent = "Carregando dados do cliente...";
  chamadosBusca.value = "";
  chamadosListaClientes.innerHTML = "";
  chamadoListaClientesMostrar(false);

  const cad = chamadosCadastros.find((c) => c.id === entidadeId);

  let locaisResp, contatosResp;
  try {
    [locaisResp, contatosResp] = await Promise.all([
      pedirAoN8n("listar-locais", { entidadeId }),
      pedirAoN8n("listar-contatos", { entidadeId }),
    ]);
  } catch (err) {
    // Sem isto, cair a rede aqui deixava "Carregando dados do cliente..."
    // na tela pra sempre e o passo do cliente nunca terminava.
    chamadoClienteStatus.textContent = "Não consegui carregar os dados desse cliente. Tente de novo.";
    return;
  }

  const listaLocais = (locaisResp && locaisResp.locais) || [];
  const listaContatos = (contatosResp && contatosResp.contatos) || [];

  chamadoClienteEscolhido = {
    id: entidadeId,
    nome: cad ? (cad.razaoSocial || cad.nomeFantasia) : "",
    endereco: (listaLocais[0] && listaLocais[0].endereco) || "",
  };

  chamadoClienteNomeEl.textContent = chamadoClienteEscolhido.nome;
  chamadoClienteEnderecoEl.textContent = chamadoClienteEscolhido.endereco || "Sem endereço cadastrado.";

  chamadoListaLocais.innerHTML = "";
  if (listaLocais.length > 1) {
    chamadoLocalEscolhaBox.classList.remove("hidden");
    listaLocais.forEach((loc, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chamado-contato-item" + (i === 0 ? " active" : "");
      btn.textContent = loc.nome || loc.endereco || "Sem nome";
      btn.addEventListener("click", () => {
        chamadoLocalEscolhidoId = loc.id;
        chamadoClienteEscolhido.endereco = loc.endereco || "";
        chamadoClienteEnderecoEl.textContent = chamadoClienteEscolhido.endereco || "Sem endereço cadastrado.";
        chamadoListaLocais.querySelectorAll(".chamado-contato-item").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
      });
      chamadoListaLocais.appendChild(btn);
    });
    chamadoLocalEscolhidoId = listaLocais[0].id;
  } else {
    chamadoLocalEscolhaBox.classList.add("hidden");
    chamadoLocalEscolhidoId = listaLocais[0] ? listaLocais[0].id : "";
  }

  chamadoListaContatos.innerHTML = "";
  if (listaContatos.length > 1) {
    chamadoContatoEscolhaBox.classList.remove("hidden");
    listaContatos.forEach((ct, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chamado-contato-item" + (i === 0 ? " active" : "");
      btn.textContent = ct.nome || ct.whatsapps[0] || ct.emails[0] || "Sem nome";
      btn.addEventListener("click", () => {
        chamadoContatoEscolhidoId = ct.id;
        chamadoListaContatos.querySelectorAll(".chamado-contato-item").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
      });
      chamadoListaContatos.appendChild(btn);
    });
    chamadoContatoEscolhidoId = listaContatos[0].id;
  } else {
    chamadoContatoEscolhaBox.classList.add("hidden");
    chamadoContatoEscolhidoId = listaContatos[0] ? listaContatos[0].id : "";
  }

  chamadoClienteStatus.textContent = "";
  chamadoPassoCliente.classList.add("hidden");
  chamadoClienteEscolhidoBox.classList.remove("hidden");
  chamadoCamposBloqueio();

  ajustarAlturasAuto(chamadoForm.closest(".page"));
}

chamadoTrocarClienteBotao.addEventListener("click", () => {
  limparFormularioChamado();
  chamadosBusca.focus();
});

// ----- criar chamado -----

// Os campos do chamado ficam sempre abertos; sem cliente escolhido, tocar neles só avisa para escolher o cliente antes.
const chamadoCamposEl = document.getElementById("chamado-campos");
function chamadoCamposBloqueio() {
  if (chamadoCamposEl) chamadoCamposEl.classList.toggle("sem-cliente", !chamadoClienteEscolhido);
}
function chamadoAvisoSemCliente() {
  chamadoClienteStatus.textContent = "Selecione o cliente antes de preencher o chamado.";
  chamadoClienteStatus.classList.add("chamado-aviso-erro");
  const busca = document.getElementById("chamado-busca-cliente");
  if (busca && !chamadoPassoCliente.classList.contains("hidden")) { busca.focus(); busca.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
}
if (chamadoCamposEl) {
  chamadoCamposEl.addEventListener("pointerdown", (ev) => {
    if (chamadoClienteEscolhido) return;
    ev.preventDefault();
    chamadoAvisoSemCliente();
  }, true);
  chamadoCamposEl.addEventListener("focusin", (ev) => {
    if (chamadoClienteEscolhido) return;
    ev.target.blur();
    chamadoAvisoSemCliente();
  });
  document.getElementById("chamado-busca-cliente").addEventListener("input", () => {
    chamadoClienteStatus.classList.remove("chamado-aviso-erro");
    if (chamadoClienteStatus.textContent.startsWith("Selecione o cliente")) chamadoClienteStatus.textContent = "";
  });
}

function limparFormularioChamado() {
  chamadoClienteEscolhido = null;
  chamadoContatoEscolhidoId = "";
  chamadoLocalEscolhidoId = "";
  chamadoClienteEscolhidoBox.classList.add("hidden");
  chamadoPassoCliente.classList.remove("hidden");
  chamadoCamposBloqueio();
  chamadosBusca.value = "";
  chamadoLocalExatoInput.value = "";
  chamadoChegadaInput.value = "";
  document.getElementById("chamado-chegada-fim").value = "";
  chegadaSincronizar(chamadoChegadaInput);
  soltarAnexos(chamadoMotivosAnexos());
  [...chamadoMotivos.children].forEach((l) => { l.chamadoAnexos.length = 0; l.desenharAnexos(); });
  chamadoMotivos.querySelectorAll(".chamado-motivo-extra").forEach((l) => l.remove());
  chamadoMotivoAdicionar(false);
  chamadoDescricaoInput.value = "";
  chamadoDescricaoAjustar();
  chamadoObservacoesInput.value = "";
  chamadoDescricaoAjustar();
  mostrarChamadoStatus("neutral", "");
  // Volta pro padrão (Atendimento) -- não deixa o próximo chamado nascer
  // Orçamento só porque foi o último tipo escolhido.
  chamadoGrupoTipo.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === "Atendimento"));
  chamadoTipoDica.classList.add("hidden");
}

async function criarChamadoDeVerdade() {
  chamadoSalvarBotao.disabled = true;
  mostrarChamadoStatus("neutral", "Salvando...");

  const corpo = {
    clienteId: chamadoClienteEscolhido.id,
    contatoId: chamadoContatoEscolhidoId,
    localId: chamadoLocalEscolhidoId,
    tipoChamado: escolhaDoGrupo(chamadoGrupoTipo) || "Atendimento",
    localExato: chamadoLocalExatoInput.value.trim(),
    descricaoSolicitacao: chamadoMotivosTexto(),
    observacoesServico: chamadoObservacoesInput.value.trim(),
    // Chamado nasce sem agendamento -- ver CONTEXTO.md "Agendamento tirado
    // de Criar chamado" (14/09/2026). Data/horário continuam existindo no
    // registro (usados por Consultar chamados / editar), só não são mais
    // preenchidos na criação.
    data: "",
    reservadoInicio: "",
    reservadoFim: "",
    // Hora em que precisa estar no local (opcional). Não é agendamento: a
    // Agenda continua sendo quem reserva o bloco.
    horarioCombinadoCliente: chamadoChegadaInput.value,
    horarioCombinadoFim: document.getElementById("chamado-chegada-fim").value,
    // Viaja como texto JSON num campo só, mesmo padrão de "locais"/"contatos"
    // no Cadastro: URLSearchParams não sabe serializar um array de verdade.
    anexos: JSON.stringify(chamadoMotivosAnexos().map((a) => ({ filename: a.filename, contentType: a.contentType, base64: a.base64 }))),
  };

  let resposta;
  try {
    resposta = await pedirAoN8n("criar-chamado", corpo);
  } catch (err) {
    chamadoSalvarBotao.disabled = false;
    mostrarChamadoStatus("error", "Não consegui falar com o servidor.");
    return;
  }

  chamadoSalvarBotao.disabled = false;
  if (!resposta || !resposta.ok) {
    mostrarChamadoStatus("error", (resposta && resposta.mensagem) || "Não consegui criar o chamado.");
    return;
  }

  mostrarToast(resposta.mensagem);
  limparFormularioChamado();
  await carregarChamados();
}

chamadoForm.addEventListener("submit", async (evento) => {
  evento.preventDefault();

  if (!chamadoClienteEscolhido) {
    mostrarChamadoStatus("error", "Escolha um cliente primeiro.");
    return;
  }

  await criarChamadoDeVerdade();
});
