// Cadastro de contatos.

// ----- Cadastro de contatos -----
//
// Pessoas, com ou sem empresa (fluxo "App - Contatos": listar / salvar /
// excluir). Grava na mesma tabela dos contatos do Cadastro de clientes, então
// quem tem empresa aparece lá e no Criar chamado. A função é texto livre, mas
// toda função já usada vira sugestão nos próximos cadastros.

const formContato = document.getElementById("form-contato");
const ctTitulo = document.getElementById("ct-form-titulo");
const ctNome = document.getElementById("ct-nome");
const ctTelefones = document.getElementById("ct-telefones");
const ctEmails = document.getElementById("ct-emails");
const ctFuncao = document.getElementById("ct-funcao");
const ctFuncaoSugestao = document.getElementById("ct-funcao-sugestao");
const ctEmpresaBusca = document.getElementById("ct-empresa-busca");
const ctEmpresaSugestao = document.getElementById("ct-empresa-sugestao");
const ctEmpresasEscolhidas = document.getElementById("ct-empresas-escolhidas");
const ctEmpresaAjuda = document.getElementById("ct-empresa-ajuda");
const ctEmpresaPergunta = document.getElementById("ct-empresa-pergunta");
const ctEmpresaPerguntaTexto = document.getElementById("ct-empresa-pergunta-texto");
const ctEmpresaSindicaturaBotao = document.getElementById("ct-empresa-sindicatura");
const ctEmpresaComumBotao = document.getElementById("ct-empresa-comum");
const ctClientesInfo = document.getElementById("ct-clientes-info");
const ctNotas = document.getElementById("ct-notas");
const ctSalvar = document.getElementById("ct-salvar");
const ctCancelar = document.getElementById("ct-cancelar");
const ctExcluir = document.getElementById("ct-excluir");
const ctStatus = document.getElementById("ct-status");
const ctBusca = document.getElementById("ct-busca");
const ctLista = document.getElementById("ct-lista");
const ctListaStatus = document.getElementById("ct-lista-status");
const ctTotal = document.getElementById("ct-total");
const ctFiltrosBotao = document.getElementById("ct-filtros-botao");
const ctFiltros = document.getElementById("ct-filtros");
const ctFiltroAgrupar = document.getElementById("ct-filtro-agrupar");

let contatosCadastrados = [];
// Filtro "Agrupar por empresa" da lista (liga e desliga no mesmo botão).
let ctAgruparPorEmpresa = false;
// Clientes (só para mostrar o nome de quem a pessoa é contato).
let clientesDosContatos = [];
let contatosCarregados = false;
let contatoEditandoId = "";
// Empresas onde a pessoa trabalha, por nome (pode ser mais de uma). Não são
// os clientes: esses o Cadastro de clientes cuida, e esta tela não mexe.
let ctEmpresas = [];
let ctEstadoOriginal = "";
// Telefones/e-mails que o contato já tinha ao abrir: só os novos passam pelo
// aviso de repetido (a mesma síndica em vários condomínios já é repetida).
let ctCanaisOriginais = { telefones: [], emails: [] };
// Aviso de telefone/e-mail repetido já dado para estes dados: o 2º Salvar grava.
let ctRepetidoAvisado = "";
// Contato da lista tocado com o formulário por salvar: o 2º toque descarta.
let ctTrocaPendente = "";
let ctLinhasCriadas = 0;

function mostrarCtStatus(tipo, mensagem) {
  ctStatus.textContent = mensagem;
  ctStatus.className = mensagem ? `status show ${tipo}` : "status";
}

function nomeDoCliente(id) {
  const cliente = clientesDosContatos.find((e) => e.id === id);
  if (!cliente) return "";
  return cliente.nomeFantasia || cliente.razaoSocial || "Cliente sem nome";
}

function nomesDosClientes(ids) {
  return (ids || []).map(nomeDoCliente).filter(Boolean);
}

// Muitos nomes numa linha só: mostra dois e quantos faltam.
function resumirNomes(nomes) {
  return nomes.length > 2 ? `${nomes.slice(0, 2).join(", ")} e mais ${nomes.length - 2}` : nomes.join(", ");
}

// Telefone: uma linha só (contato antigo com mais de um mostra todos).
// E-mail: o "+" ao lado da primeira linha abre outra, quantas precisar.
function adicionarLinhaContato(lista, tipo, valor, comFoco) {
  const linha = modeloCanal.content.firstElementChild.cloneNode(true);
  const campo = linha.querySelector(".canal-valor");
  const botao = linha.querySelector(".remover-canal");
  const primeira = !lista.querySelector(".canal");

  // A primeira linha tem id fixo: é para onde o rótulo do campo aponta.
  campo.id = primeira ? `ct-${tipo}-0` : `ct-${tipo}-${++ctLinhasCriadas}`;
  if (tipo === "telefone") {
    campo.placeholder = "+55 (47) 99999-9999";
    campo.inputMode = "tel";
    campo.maxLength = 25;
  } else {
    campo.placeholder = "nome@empresa.com.br";
    campo.inputMode = "email";
    campo.maxLength = 254;
    campo.autocapitalize = "off";
    // Sugere os e-mails do Cadastro de e-mails.
    campo.setAttribute("list", "lista-emails-cadastrados");
    campo.spellcheck = false;
  }
  if (valor) campo.value = tipo === "telefone" ? formatarTelefone(valor) : valor;

  if (primeira && tipo === "email") {
    botao.textContent = "+";
    botao.classList.add("ct-mais");
    botao.title = "Adicionar outro e-mail";
    botao.setAttribute("aria-label", "Adicionar outro e-mail");
    botao.addEventListener("click", () => adicionarLinhaContato(lista, tipo, "", true));
  } else if (primeira) {
    botao.remove();
  } else {
    const rotulo = tipo === "email" ? "Tirar este e-mail" : "Tirar este telefone";
    botao.title = rotulo;
    botao.setAttribute("aria-label", rotulo);
    botao.addEventListener("click", () => {
      linha.remove();
      lista.querySelector(".canal-valor").focus();
    });
  }

  lista.appendChild(linha);
  if (comFoco) campo.focus();
}

function preencherLinhasContato(lista, tipo, valores) {
  lista.innerHTML = "";
  const itens = valores && valores.length ? valores : [""];
  itens.forEach((valor) => adicionarLinhaContato(lista, tipo, valor, false));
}

// Cada empresa vira uma etiqueta com "×". "acme" e "Acme" são a
// mesma: a segunda não entra.
function definirEmpresasContato(nomes) {
  ctEmpresas = [];
  (nomes || []).map((n) => String(n).trim().replace(/\s+/g, " ")).filter(Boolean).forEach((nome) => {
    if (!ctEmpresas.some((outra) => normalizarTexto(outra) === normalizarTexto(nome))) ctEmpresas.push(nome);
  });
  ctEmpresasEscolhidas.innerHTML = "";
  ctEmpresas.forEach((nome) => {
    const etiqueta = document.createElement("li");
    etiqueta.className = "ct-empresa-escolhida";
    const texto = document.createElement("span");
    texto.className = "ct-empresa-nome";
    texto.textContent = nome;
    const tirar = document.createElement("button");
    tirar.type = "button";
    tirar.className = "remover-canal";
    tirar.textContent = "×";
    tirar.title = `Tirar ${nome}`;
    tirar.setAttribute("aria-label", tirar.title);
    tirar.addEventListener("click", () => {
      definirEmpresasContato(ctEmpresas.filter((outra) => outra !== nome));
      // A mudança não passa por um campo de texto: avisa o formulário à mão.
      formContato.dispatchEvent(new Event("input"));
      ctEmpresaBusca.focus();
    });
    etiqueta.append(texto, tirar);
    ctEmpresasEscolhidas.appendChild(etiqueta);
  });
  ctEmpresasEscolhidas.classList.toggle("hidden", !ctEmpresas.length);
  ctEmpresaAjuda.classList.toggle("hidden", Boolean(ctEmpresas.length));
  ctEmpresaPergunta.classList.add("hidden");
  ctEmpresaBusca.placeholder = ctEmpresas.length ? "Adicionar outra empresa" : "Ex: Administradora Exemplo";
  ctEmpresaBusca.value = "";
  ctEmpresaSugestao.classList.add("hidden");
}

// O que ficou digitado no campo de empresa sem virar etiqueta também conta
// (quem digita o nome e vai direto no Salvar não perde a empresa).
function empresasDoFormContato() {
  const digitada = ctEmpresaBusca.value.trim().replace(/\s+/g, " ");
  const todas = digitada ? [...ctEmpresas, digitada] : [...ctEmpresas];
  return todas.filter((nome, i) => todas.findIndex((outra) => normalizarTexto(outra) === normalizarTexto(nome)) === i);
}

function dadosDoFormContato() {
  return {
    nome: ctNome.value.trim().replace(/\s+/g, " "),
    telefones: valoresDosCanais(ctTelefones),
    emails: valoresDosCanais(ctEmails),
    funcao: ctFuncao.value.trim().replace(/\s+/g, " "),
    empresas: empresasDoFormContato(),
    observacoes: ctNotas.value.trim(),
  };
}

// Compara o formulário com o que estava ao abrir: só o que mudou de verdade
// conta como "por salvar" (abrir um contato e não mexer não trava a saída).
function fotografiaContato() {
  return JSON.stringify(dadosDoFormContato());
}

function contatoEmAndamento() {
  if (formContato.closest(".hidden")) return false;
  return fotografiaContato() !== ctEstadoOriginal;
}

function limparAvisosContato() {
  formContato.querySelectorAll(".campo-aviso").forEach((aviso) => aviso.remove());
}

function prepararFormContato(contato) {
  contatoEditandoId = contato ? contato.id : "";
  ctTitulo.textContent = contato ? "Editar contato" : "Novo contato";
  ctNome.value = contato ? contato.nome : "";
  preencherLinhasContato(ctTelefones, "telefone", contato && contato.telefones);
  preencherLinhasContato(ctEmails, "email", contato && contato.emails);
  ctFuncao.value = contato ? contato.funcao : "";
  ctFuncaoSugestao.classList.add("hidden");
  definirEmpresasContato(contato ? contato.empresas : []);
  // Clientes de quem a pessoa é contato: só informação, quem cuida é o
  // Cadastro de clientes.
  const clientes = contato ? nomesDosClientes(contato.clienteIds) : [];
  ctClientesInfo.textContent = clientes.length
    ? `Aparece como contato de ${clientes.length === 1 ? "1 cliente" : `${clientes.length} clientes`} no Cadastro de clientes: ${resumirNomes(clientes)}.`
    : "";
  ctClientesInfo.classList.toggle("hidden", !clientes.length);
  ctNotas.value = contato ? contato.observacoes : "";
  ctSalvar.textContent = contato ? "Salvar alterações" : "Salvar contato";
  ctCancelar.classList.toggle("hidden", !contato);
  ctExcluir.classList.toggle("hidden", !contato);
  desarmarConfirmacao(ctExcluir, "Excluir contato");
  limparAvisosContato();
  mostrarCtStatus("", "");
  ctRepetidoAvisado = "";
  ctTrocaPendente = "";
  ctEstadoOriginal = fotografiaContato();
  const original = dadosDoFormContato();
  ctCanaisOriginais = { telefones: original.telefones, emails: original.emails.map((e) => e.toLowerCase()) };
}

// Mesmo telefone ou e-mail já guardado noutro contato quase sempre é a mesma
// pessoa cadastrada duas vezes. Avisa, mas não impede (o celular da portaria,
// por exemplo, pode ser de mais de um).
function contatoRepetido(dados) {
  const telefones = dados.telefones.filter((t) => !ctCanaisOriginais.telefones.includes(t));
  const emails = dados.emails.map((e) => e.toLowerCase()).filter((e) => !ctCanaisOriginais.emails.includes(e));
  for (const outro of contatosCadastrados) {
    if (outro.id === contatoEditandoId) continue;
    if (telefones.some((t) => outro.telefones.includes(t))) return { nome: outro.nome, oque: "Esse telefone" };
    if (outro.emails.some((e) => emails.includes(e.toLowerCase()))) return { nome: outro.nome, oque: "Esse e-mail" };
  }
  return null;
}

function mostrarEsqueletoContatos() {
  ctLista.setAttribute("aria-busy", "true");
  ctLista.innerHTML = Array.from({ length: 4 }, () =>
    `<li class="contato-esqueleto" aria-hidden="true"><span></span><span></span></li>`
  ).join("");
}

function desenharContatos() {
  ctLista.setAttribute("aria-busy", "false");
  const termo = normalizarTexto(ctBusca.value);
  const digitos = ctBusca.value.replace(/\D/g, "");

  const visiveis = contatosCadastrados.filter((c) => {
    if (!termo) return true;
    // Acha também pelo cliente: "aurora" traz quem é contato do Edifício Aurora.
    const texto = normalizarTexto([c.nome, c.funcao, ...c.empresas, ...nomesDosClientes(c.clienteIds), ...c.emails, c.observacoes].join(" "));
    // Procurar por número ignora a pontuação; com menos de 3 dígitos, "47"
    // casaria com quase todo telefone.
    return texto.includes(termo) || (digitos.length >= 3 && c.telefones.some((t) => t.includes(digitos)));
  });

  ctTotal.textContent = contatosCadastrados.length ? `(${contatosCadastrados.length})` : "";
  if (!contatosCadastrados.length) {
    ctListaStatus.textContent = "Nenhum contato ainda.";
    ctListaStatus.className = "doc-hint neutral";
  } else if (!visiveis.length) {
    ctListaStatus.textContent = "Nenhum contato encontrado com essa busca.";
    ctListaStatus.className = "doc-hint neutral";
  } else {
    ctListaStatus.textContent = "";
    ctListaStatus.className = "doc-hint";
  }

  ctLista.innerHTML = "";
  if (!ctAgruparPorEmpresa) {
    visiveis.forEach((c) => ctLista.appendChild(itemDeContato(c)));
    return;
  }
  // Agrupado: cada empresa com os seus contatos embaixo, em ordem alfabética;
  // quem é de duas empresas aparece nas duas, e quem não tem empresa fica no
  // fim. "Acme" e "ACME" são o mesmo grupo (fica a grafia que aparecer antes).
  const grupos = new Map();
  const semEmpresa = [];
  visiveis.forEach((c) => {
    if (!c.empresas.length) semEmpresa.push(c);
    c.empresas.forEach((nome) => {
      const chave = normalizarTexto(nome);
      const grupo = grupos.get(chave) || { nome, contatos: [] };
      if (!grupo.contatos.includes(c)) grupo.contatos.push(c);
      grupos.set(chave, grupo);
    });
  });
  const ordenados = [...grupos.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }));
  if (semEmpresa.length) ordenados.push({ nome: "Sem empresa", contatos: semEmpresa });
  ordenados.forEach((grupo) => {
    const cabecalho = document.createElement("li");
    cabecalho.className = "contatos-grupo";
    cabecalho.textContent = grupo.nome;
    const total = document.createElement("span");
    total.className = "contatos-grupo-total";
    total.textContent = `(${grupo.contatos.length})`;
    cabecalho.appendChild(total);
    ctLista.appendChild(cabecalho);
    grupo.contatos.forEach((c) => ctLista.appendChild(itemDeContato(c)));
  });
}

function itemDeContato(c) {
  const item = document.createElement("li");
  const linha1 = [c.funcao, resumirNomes(c.empresas)].filter(Boolean).map(escapeHtml).join(" · ");
  const linha2 = [c.telefones[0] ? formatarTelefone(c.telefones[0]) : "", c.emails[0] || ""].filter(Boolean).map(escapeHtml).join(" · ");
  const clientes = nomesDosClientes(c.clienteIds);
  const linha3 = clientes.length ? `Contato de: ${escapeHtml(resumirNomes(clientes))}` : "";
  const inativo = c.status && c.status !== "Ativo" ? ` <span class="contato-item-tag">${escapeHtml(c.status)}</span>` : "";
  item.innerHTML = `<button type="button" class="contato-item${c.id === contatoEditandoId ? " editando" : ""}">
    <span class="contato-item-nome">${escapeHtml(c.nome || "Contato sem nome")}${inativo}</span>
    ${linha1 ? `<span class="contato-item-linha">${linha1}</span>` : ""}
    ${linha2 ? `<span class="contato-item-linha">${linha2}</span>` : ""}
    ${linha3 ? `<span class="contato-item-linha contato-item-clientes">${linha3}</span>` : ""}
  </button>`;
  item.querySelector("button").addEventListener("click", () => abrirContatoNoForm(c.id));
  return item;
}

async function carregarContatos() {
  ctListaStatus.textContent = "";
  ctListaStatus.className = "doc-hint";
  mostrarEsqueletoContatos();
  try {
    const dados = await pedirAoN8n("contatos", { acao: "listar" });
    if (!dados || !dados.ok) {
      ctLista.innerHTML = "";
      ctListaStatus.textContent = (dados && dados.mensagem) || "Não consegui carregar os contatos.";
      ctListaStatus.className = "doc-hint error";
      return;
    }
    contatosCadastrados = dados.contatos || [];
    clientesDosContatos = dados.clientes || [];
    contatosCarregados = true;
    desenharContatos();
  } catch (err) {
    ctLista.innerHTML = "";
    ctListaStatus.textContent = "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?";
    ctListaStatus.className = "doc-hint error";
  }
}

// Os contatos salvos sem desenhar a lista: usados pelas sugestões dos blocos
// de contato do cliente. Dois pedidos ao mesmo tempo viram um só.
let buscandoContatosSalvos = null;
function buscarContatosSalvos() {
  if (contatosCarregados) return Promise.resolve();
  if (!buscandoContatosSalvos) {
    buscandoContatosSalvos = pedirAoN8n("contatos", { acao: "listar" })
      .then((dados) => {
        if (!dados || !dados.ok) return;
        contatosCadastrados = dados.contatos || [];
        clientesDosContatos = dados.clientes || [];
        contatosCarregados = true;
      })
      .catch(() => {})
      .finally(() => { buscandoContatosSalvos = null; });
  }
  return buscandoContatosSalvos;
}

// Novo cadastro de contato por cima da tela do cliente. O formulário do
// Cadastro de contatos vem para dentro da janela (mesmos campos, máscara,
// sugestões e avisos) e volta pro lugar ao fechar. Devolve o contato salvo,
// ou null se a pessoa fechou sem salvar.
const sobrepostoContato = document.getElementById("sobreposto-contato");
const sobrepostoCorpo = document.getElementById("sobreposto-contato-corpo");
const lugarDoFormContato = { pai: formContato.parentElement, depois: formContato.nextSibling };
let aoSalvarNoSobreposto = null;

async function abrirCadastroContatoSobreposto(nomeDigitado) {
  // Contato pela metade no Cadastro de contatos: não joga fora sem querer.
  if (contatoEmAndamento()) {
    mostrarToast("Há um contato por salvar em Cadastro de contatos. Salve ou cancele lá primeiro.", null, "erro");
    return null;
  }
  // Os salvos são usados no aviso de telefone/e-mail repetido e nas sugestões.
  await Promise.all([buscarContatosSalvos(), buscarCadastrosDeEmpresas()]);
  prepararFormContato(null);
  ctNome.value = nomeDigitado || "";
  ctEstadoOriginal = fotografiaContato();
  sobrepostoCorpo.appendChild(formContato);
  sobrepostoContato.showModal();
  ctTelefones.querySelector(".canal-valor").focus();
  return new Promise((resolver) => { aoSalvarNoSobreposto = resolver; });
}

// Fechar (×, Esc ou depois de salvar): o formulário volta para a tela de
// contatos. Pode ser chamada mais de uma vez (o evento "close" também chama,
// no Esc): só a primeira conta.
function terminarSobrepostoContato(contato) {
  if (sobrepostoContato.open) sobrepostoContato.close();
  if (formContato.parentElement !== lugarDoFormContato.pai) {
    lugarDoFormContato.pai.insertBefore(formContato, lugarDoFormContato.depois);
    prepararFormContato(null);
  }
  const resolver = aoSalvarNoSobreposto;
  aoSalvarNoSobreposto = null;
  if (resolver) resolver(contato);
}
sobrepostoContato.addEventListener("close", () => terminarSobrepostoContato(null));
document.getElementById("sobreposto-contato-fechar").addEventListener("click", () => terminarSobrepostoContato(null));

function abrirContatoNoForm(id) {
  const contato = contatosCadastrados.find((c) => c.id === id);
  if (!contato || id === contatoEditandoId) return;
  if (contatoEmAndamento() && ctTrocaPendente !== id) {
    ctTrocaPendente = id;
    mostrarCtStatus("error", "Este contato tem alterações não salvas. Toque de novo no outro contato para descartar.");
    return;
  }
  prepararFormContato(contato);
  desenharContatos();
  // No celular o formulário fica embaixo da lista (08/11/2026): sem isso, tocar num
  // contato não mostraria nada mudando.
  const topoForm = formContato.getBoundingClientRect().top;
  if (topoForm < 0 || topoForm > window.innerHeight - 80) ctTitulo.scrollIntoView({ behavior: "smooth", block: "start" });
}

// Valores já usados nos contatos (função, empresa), o mais usado primeiro.
// "síndico" e "Síndico" são o mesmo: fica a grafia que mais aparece.
// `tirarIgual` esconde o que já está escrito igualzinho no campo;
// `jaEscolhidos` esconde as etiquetas que o contato já tem.
function valoresJaUsados(pegaValores, termo, { tirarIgual = false, jaEscolhidos = [] } = {}) {
  const porChave = new Map();
  contatosCadastrados.forEach((c) => {
    pegaValores(c).forEach((valor) => {
      const chave = normalizarTexto(valor);
      if (!chave) return;
      const grupo = porChave.get(chave) || { total: 0, grafias: new Map() };
      grupo.total += 1;
      grupo.grafias.set(valor, (grupo.grafias.get(valor) || 0) + 1);
      porChave.set(chave, grupo);
    });
  });
  const escolhidos = jaEscolhidos.map(normalizarTexto);
  return [...porChave.entries()]
    .filter(([chave]) => !(tirarIgual && chave === termo) && !escolhidos.includes(chave) && (!termo || chave.includes(termo)))
    .sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0], "pt-BR"))
    .map(([, grupo]) => {
      const grafia = [...grupo.grafias.entries()].sort((a, b) => b[1] - a[1])[0][0];
      return { rotulo: grafia, valor: grafia };
    });
}

ligarSugestoesContato(ctFuncao, ctFuncaoSugestao, (termo) => {
  return valoresJaUsados((c) => [c.funcao], termo, { tirarIgual: true });
}, (valor) => {
  ctFuncao.value = valor;
  ctFuncao.focus();
});

// Empresa = onde a pessoa trabalha, escrita à mão como a função: as já usadas
// em outros contatos viram sugestão, e o que for novo entra com "Adicionar".
// Até existir o cadastro de empresas, fica guardado só o nome.
// O "×" de uma sugestão exclui a empresa: o nome sai de todos os contatos que
// o têm, em qualquer grafia (como nas sugestões). Nada mais nos contatos muda.
async function excluirEmpresaDosContatos(nome) {
  mostrarCtStatus("", "");
  try {
    const resposta = await pedirAoN8n("contatos", { acao: "excluirEmpresa", empresa: nome });
    if (!resposta || !resposta.ok) {
      mostrarCtStatus("error", (resposta && resposta.mensagem) || "Não consegui excluir a empresa.");
      return;
    }
    const alterados = resposta.contatos || [];
    contatosCadastrados = contatosCadastrados.map((c) => alterados.find((a) => a.id === c.id) || c);
    // Contato aberto que perdeu o nome: o "como estava ao abrir" perde também,
    // senão o formulário pareceria ter algo por salvar.
    if (alterados.some((c) => c.id === contatoEditandoId)) {
      const original = JSON.parse(ctEstadoOriginal);
      original.empresas = original.empresas.filter((n) => normalizarTexto(n) !== normalizarTexto(nome));
      ctEstadoOriginal = JSON.stringify(original);
    }
    desenharContatos();
    mostrarToast(`Empresa "${nome}" excluída.`);
  } catch (err) {
    mostrarCtStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
  }
}

// As sindicaturas cadastradas vêm primeiro, marcadas, com o nome escrito como
// no cadastro delas (é por ele que cada uma acha quem trabalha nela). Depois,
// as outras empresas já usadas (ex.: uma indústria), com o "×". Nome novo
// pergunta antes: sindicatura ou empresa comum? (Administradora é do
// cliente, não do contato.)
let ctEmpresaPendente = "";

// Cadastros do campo Empresas em que o nome está (hoje só "Sindicatura").
function tiposDaEmpresa(nome) {
  return cadastrosDeEmpresas.filter((cad) => cad.comNome(nome)).map((cad) => cad.tipo);
}

// Nome que ainda não existe em lugar nenhum (nem cadastrado, nem empresa de
// outro contato, nem já escolhido neste).
function empresaNova(nome) {
  const chave = normalizarTexto(nome);
  return Boolean(chave) && !tiposDaEmpresa(nome).length
    && !ctEmpresas.some((n) => normalizarTexto(n) === chave)
    && !contatosCadastrados.some((c) => c.empresas.some((n) => normalizarTexto(n) === chave));
}

function perguntarTipoEmpresa(nome) {
  ctEmpresaPendente = nome;
  ctEmpresaPerguntaTexto.textContent = `"${nome}" é uma sindicatura ou uma empresa comum?`;
  ctEmpresaSugestao.classList.add("hidden");
  ctEmpresaPergunta.classList.remove("hidden");
  ctEmpresaSindicaturaBotao.focus();
}

function adicionarEmpresaNoContato(nome) {
  ctEmpresaPendente = "";
  definirEmpresasContato([...ctEmpresas, nome]);
  formContato.dispatchEvent(new Event("input"));
  ctEmpresaBusca.focus();
}

ctEmpresaComumBotao.addEventListener("click", () => adicionarEmpresaNoContato(ctEmpresaPendente));

// Sindicatura: cadastra na hora e entra no contato com o nome do cadastro. Se
// outro aparelho cadastrou o mesmo nome agora há pouco, usa o que já existe.
const botoesDaPergunta = [ctEmpresaSindicaturaBotao, ctEmpresaComumBotao];
async function cadastrarEmpresaComo(cadastro) {
  const nome = ctEmpresaPendente;
  botoesDaPergunta.forEach((b) => (b.disabled = true));
  try {
    const r = await cadastro.cadastrar(nome);
    if (!r.item || (!r.ok && !r.jaExiste)) {
      mostrarCtStatus("error", r.mensagem);
      return;
    }
    mostrarCtStatus("", "");
    if (r.ok) mostrarToast(`${cadastro.tipo} "${r.item.nome}" cadastrada.`);
    adicionarEmpresaNoContato(r.item.nome);
  } catch (err) {
    mostrarCtStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
  } finally {
    botoesDaPergunta.forEach((b) => (b.disabled = false));
  }
}
ctEmpresaSindicaturaBotao.addEventListener("click", () => cadastrarEmpresaComo(cadastroSindicaturas));

document.getElementById("ct-empresa-pergunta-fechar").addEventListener("click", () => {
  ctEmpresaPendente = "";
  ctEmpresaPergunta.classList.add("hidden");
  ctEmpresaBusca.focus();
});

// Digitar de novo no campo vale como desistir da pergunta.
ctEmpresaBusca.addEventListener("input", () => {
  if (!ctEmpresaPendente) return;
  ctEmpresaPendente = "";
  ctEmpresaPergunta.classList.add("hidden");
});

ligarSugestoesContato(ctEmpresaBusca, ctEmpresaSugestao, (termo) => {
  const escolhidas = ctEmpresas.map(normalizarTexto);
  // Cada nome cadastrado uma vez só, mesmo se estiver em mais de um cadastro.
  const cadastradas = new Map();
  cadastrosDeEmpresas.forEach((cad) => cad.lista().forEach((s) => {
    const chave = normalizarTexto(s.nome);
    if (escolhidas.includes(chave) || (termo && !chave.includes(termo)) || cadastradas.has(chave)) return;
    cadastradas.set(chave, { rotulo: s.nome, detalhe: tiposDaEmpresa(s.nome).join(" · "), valor: s.nome });
  }));
  const outras = valoresJaUsados((c) => c.empresas, termo, { jaEscolhidos: ctEmpresas })
    .filter((s) => !tiposDaEmpresa(s.valor).length)
    .map((s) => ({ ...s, excluir: "Excluir empresa?" }));
  const usadas = [...cadastradas.values()]
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt-BR", { sensitivity: "base" }))
    .concat(outras);
  const digitada = ctEmpresaBusca.value.trim().replace(/\s+/g, " ");
  const jaExiste = usadas.some((s) => normalizarTexto(s.valor) === termo)
    || ctEmpresas.some((nome) => normalizarTexto(nome) === termo);
  if (termo && !jaExiste) usadas.push({ rotulo: `Adicionar "${digitada}"`, valor: { novo: digitada } });
  return usadas;
}, (escolha) => {
  // "Adicionar …" (nome novo) pergunta o que é; o resto entra direto e o
  // campo fica pronto para a próxima empresa, se houver.
  if (escolha && escolha.novo) perguntarTipoEmpresa(escolha.novo);
  else adicionarEmpresaNoContato(escolha);
}, excluirEmpresaDosContatos);

formContato.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const dados = dadosDoFormContato();
  if (!dados.nome) {
    mostrarCtStatus("error", "Escreva o nome do contato.");
    ctNome.focus();
    return;
  }

  // Nome novo deixado escrito no campo Empresas: pergunta o que ele é antes.
  const empresaDigitada = ctEmpresaBusca.value.trim().replace(/\s+/g, " ");
  if (empresaNova(empresaDigitada)) {
    perguntarTipoEmpresa(empresaDigitada);
    mostrarCtStatus("error", `Antes de salvar, diga se "${empresaDigitada}" é uma sindicatura ou uma empresa comum.`);
    return;
  }

  const repetido = contatoRepetido(dados);
  const chave = JSON.stringify(dados);
  if (repetido && ctRepetidoAvisado !== chave) {
    ctRepetidoAvisado = chave;
    mostrarCtStatus("error", `${repetido.oque} já está no contato "${repetido.nome}". Toque em Salvar de novo para salvar assim mesmo.`);
    return;
  }

  ctSalvar.disabled = true;
  mostrarCtStatus("loading", "Salvando...");
  try {
    const resposta = await pedirAoN8n("contatos", {
      acao: "salvar",
      id: contatoEditandoId,
      nome: dados.nome,
      funcao: dados.funcao,
      empresas: JSON.stringify(dados.empresas),
      observacoes: dados.observacoes,
      telefones: JSON.stringify(dados.telefones),
      emails: JSON.stringify(dados.emails),
    });
    if (!resposta || !resposta.ok || !resposta.contato) {
      mostrarCtStatus("error", (resposta && resposta.mensagem) || "Não consegui salvar.");
      return;
    }
    const eraEdicao = Boolean(contatoEditandoId);
    contatosCadastrados = contatosCadastrados.filter((c) => c.id !== resposta.contato.id).concat(resposta.contato);
    contatosCadastrados.sort((a, b) => (a.nome || "~").localeCompare(b.nome || "~", "pt-BR"));
    // Os nomes de contato da lista de clientes mudaram: busca de novo na
    // próxima vez que ela for aberta.
    listaCarregada = false;
    desenharContatos();
    mostrarToast(eraEdicao ? "Contato atualizado." : "Contato salvo.");
    // Aberto por cima da tela do cliente: fecha e entrega o contato pra lá.
    if (aoSalvarNoSobreposto) {
      terminarSobrepostoContato(resposta.contato);
      return;
    }
    prepararFormContato(null);
    ctNome.focus();
  } catch (err) {
    mostrarCtStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
  } finally {
    ctSalvar.disabled = false;
  }
});

ctCancelar.addEventListener("click", () => {
  prepararFormContato(null);
  desenharContatos();
});

ligarExclusao(ctExcluir, "Excluir contato", "Confirmar exclusão", async () => {
  const id = contatoEditandoId;
  try {
    const resposta = await pedirAoN8n("contatos", { acao: "excluir", id });
    if (!resposta || !resposta.ok) {
      mostrarCtStatus("error", (resposta && resposta.mensagem) || "Não consegui excluir.");
      return;
    }
    contatosCadastrados = contatosCadastrados.filter((c) => c.id !== id);
    listaCarregada = false;
    prepararFormContato(null);
    desenharContatos();
    mostrarToast("Contato excluído.");
  } catch (err) {
    mostrarCtStatus("error", "Não foi possível falar com o n8n.");
  }
});

// Qualquer digitação desarma o "toque de novo" pendente (salvar repetido,
// trocar de contato, sair da tela).
formContato.addEventListener("input", () => {
  ctRepetidoAvisado = "";
  ctTrocaPendente = "";
  desarmarConfirmacao(ctExcluir, "Excluir contato");
  esquecerSaidaPendente();
});

ctBusca.addEventListener("input", desenharContatos);

// "Filtros" abre e fecha a barra. Com a barra fechada e algum filtro ligado,
// o botão fica com a borda acesa, pra lembrar que a lista está filtrada.
function atualizarBotaoFiltros() {
  const aberta = !ctFiltros.classList.contains("hidden");
  ctFiltrosBotao.setAttribute("aria-expanded", String(aberta));
  ctFiltrosBotao.classList.toggle("ligado", ctAgruparPorEmpresa);
  ctFiltrosBotao.textContent = ctAgruparPorEmpresa ? "Filtros (1)" : "Filtros";
}

ctFiltrosBotao.addEventListener("click", () => {
  ctFiltros.classList.toggle("hidden");
  atualizarBotaoFiltros();
});

ctFiltroAgrupar.addEventListener("click", () => {
  ctAgruparPorEmpresa = !ctAgruparPorEmpresa;
  ctFiltroAgrupar.setAttribute("aria-pressed", String(ctAgruparPorEmpresa));
  atualizarBotaoFiltros();
  desenharContatos();
});
document.getElementById("ct-atualizar").addEventListener("click", carregarContatos);
document.querySelector('.sidebar-item[data-page="contatos"]').addEventListener("click", () => {
  if (!contatosCarregados) carregarContatos();
  // As sugestões do campo Empresas: vêm de novo a cada abertura da tela.
  buscarCadastrosDeEmpresas();
});

// Sindicaturas e administradoras (as sugestões do campo Empresas do contato).
// Falhar aqui só deixa as sugestões sem elas.
function buscarCadastrosDeEmpresas() {
  return Promise.all(cadastrosDeEmpresas.map((cad) => cad.buscar().catch(() => {})));
}

// Campo Empresas usado antes de as listas chegarem: busca e mostra.
ctEmpresaBusca.addEventListener("focus", () => {
  if (cadastrosDeEmpresas.every((cad) => cad.carregadas())) return;
  buscarCadastrosDeEmpresas().then(() => {
    if (document.activeElement === ctEmpresaBusca) ctEmpresaBusca.dispatchEvent(new Event("input"));
  });
});

prepararFormContato(null);
