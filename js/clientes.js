// Cadastros > Consultar: lista de clientes, detalhe, edição, e-mails do financeiro e as chaves de boleto e nota.

// ----- Consultar cadastros -----

const buscaInput = document.getElementById("busca-cadastro");
const recarregarBotao = document.getElementById("recarregar-lista");
const listaStatus = document.getElementById("lista-status");
const listaBox = document.getElementById("lista-cadastros");
const modeloLinha = document.getElementById("modelo-linha");
const modeloDetalhe = document.getElementById("modelo-detalhe");
const filtroDocTipo = document.getElementById("filtro-doc-tipo");
const filtroAtendidoPor = document.getElementById("filtro-atendido-por");
const filtroStatus = document.getElementById("filtro-status");
const filtroContato = document.getElementById("filtro-contato");
const filtroAdministradora = document.getElementById("filtro-administradora");
const filtroEmpresaSindicos = document.getElementById("filtro-empresa-sindicos");
const limparFiltrosCadastroBotao = document.getElementById("limpar-filtros-cadastro");

let cadastros = [];
let listaCarregada = false;
// Os dois CNPJs (código, CNPJ, titular, banco, agência, conta, PIX): vêm junto com a lista de clientes.
let empresasEmissoras = [];

function mostrarListaStatus(tipo, mensagem) {
  listaStatus.textContent = mensagem;
  listaStatus.className = `doc-hint ${tipo}`;
}

// Carrega os cadastros sem mexer na tela da Consulta -- usado pelas
// sugestões e buscas de cliente (Adicionar, Documentos, Notas, Arquivos), que
// precisam da mesma lista mas não devem disparar "Carregando..."/erros na
// lista de baixo. Se a Consulta já carregou antes, não busca de novo.
async function garantirCadastrosCarregados() {
  if (listaCarregada) return;
  try {
    const dados = await pedirAoN8n("listar-cadastros", {});
    if (dados && dados.ok) {
      cadastros = dados.cadastros || [];
      if (Array.isArray(dados.empresas)) empresasEmissoras = dados.empresas;
      listaCarregada = true;
      atualizaFiltrosCadastro();
    }
  } catch (err) {
    // Sugestão é um extra -- não trava o formulário se o n8n estiver fora.
  }
}

// Sugestões de cliente enquanto digita (Documentos e Notas fiscais), para o ligarSugestoesContato.
function sugestoesDeCliente(termo) {
  if (!termo) return [];
  return cadastros
    .filter((c) => normalizarTexto(`${c.razaoSocial} ${c.nomeFantasia} ${c.documento}`).includes(termo))
    .map((c) => {
      const nome = c.nomeFantasia || c.razaoSocial || "Cliente sem nome";
      return { rotulo: nome, detalhe: c.razaoSocial && c.razaoSocial !== nome ? c.razaoSocial : "", valor: c.id };
    });
}

// Cadastro novo, alterado ou excluído (23/11/2026, pedido do dono): todas as listas de clientes do sistema (Consulta,
// Chamados, Documentos, Notas, Arquivos, Financeiro, busca rápida) buscam de novo sozinhas, em segundo plano, sem
// precisar tocar em "Atualizar". A Consulta só é redesenhada quando pedido (com um cadastro aberto, fecharia ele).
async function cadastrosMudaram(opcoes = {}) {
  chamadosCadastrosCarregados = false;
  carregarCadastrosParaChamados();
  try {
    const dados = await pedirAoN8n("listar-cadastros", {});
    if (!dados || !dados.ok) { listaCarregada = false; return; } // na próxima vez que precisar, busca de novo
    cadastros = dados.cadastros || [];
    if (Array.isArray(dados.empresas)) empresasEmissoras = dados.empresas;
    listaCarregada = true;
    atualizaFiltrosCadastro();
    try { atualizarListaDeClientes(); } catch (err) { /* lista do Financeiro ainda não montada */ }
    if (opcoes.redesenhar && listaBox.offsetParent !== null) desenharLista();
  } catch (err) {
    listaCarregada = false;
  }
}

async function carregarLista() {
  mostrarListaStatus("neutral", "Carregando...");
  listaBox.innerHTML = "";
  listaCarregada = false; // "Atualizar" força buscar de novo, mesmo já tendo carregado

  try {
    const dados = await pedirAoN8n("listar-cadastros", {});

    if (!dados || !dados.ok) {
      mostrarListaStatus("error", (dados && dados.mensagem) || "Não consegui carregar a lista.");
      return;
    }

    cadastros = dados.cadastros || [];
    if (Array.isArray(dados.empresas)) empresasEmissoras = dados.empresas;
    listaCarregada = true;
    atualizaFiltrosCadastro();
    desenharLista();
  } catch (err) {
    mostrarListaStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
  }
}

// Um `<select>` de filtro por valor: monta as opções a partir do que existe
// de verdade nos cadastros carregados (nada de lista fixa, que ficaria
// desatualizada). Preserva a escolha atual se ela continuar valendo.
function valoresDistintosCadastro(campo) {
  const vistos = new Set();
  cadastros.forEach((c) => {
    if (campo === "contato") {
      // "contato" vem como "Fulano, Beltrano" -- um nome por vírgula.
      (c.contato || "").split(",").map((v) => v.trim()).filter(Boolean).forEach((v) => vistos.add(v));
    } else {
      const v = (c[campo] || "").trim();
      if (v) vistos.add(v);
    }
  });
  return [...vistos].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

function preencherFiltroSelect(select, valores, rotuloTodos) {
  const atual = select.value;
  select.innerHTML = `<option value="">${rotuloTodos}</option>` +
    valores.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
  if (valores.includes(atual)) select.value = atual;
}

function atualizaFiltrosCadastro() {
  preencherFiltroSelect(filtroContato, valoresDistintosCadastro("contato"), "Todos");
  preencherFiltroSelect(filtroAdministradora, valoresDistintosCadastro("administradora"), "Todas");
  preencherFiltroSelect(filtroEmpresaSindicos, valoresDistintosCadastro("empresaSindicos"), "Todas");
}

// ----- E-mails do financeiro / NF-e do cliente -----
//
// Vários e-mails, guardados no mesmo campo de antes (um por linha, num input
// escondido que o Salvar já lê). Na tela: uma etiqueta por e-mail (toque para
// editar, × para tirar) e, editando, uma busca com todos os e-mails já usados
// no sistema (clientes, contatos e administradoras) ou "Adicionar …" um novo.
const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function separarEmails(texto) {
  const vistos = [];
  String(texto || "").split(/[\n,;]+/).map((e) => e.trim()).filter(Boolean).forEach((e) => {
    if (!vistos.some((x) => x.toLowerCase() === e.toLowerCase())) vistos.push(e);
  });
  return vistos;
}

// Todos os e-mails conhecidos, para a sugestão. Embaixo de cada um, só a quem
// pertence (do Cadastro de e-mails), quando preenchido -- o cliente ou contato de
// onde o e-mail veio não aparece (pedido do dono, 31/10/2026: só poluía a lista).
function emailsDoSistema() {
  const mapa = new Map();
  const guardar = (email) => {
    const chave = email.toLowerCase();
    if (EMAIL_VALIDO.test(email) && !mapa.has(chave)) mapa.set(chave, { email, origem: "" });
  };
  cadastros.forEach((c) => separarEmails(c.emails).forEach(guardar));
  if (contatosCarregados) contatosCadastrados.forEach((c) => c.emails.forEach(guardar));
  cadastroAdministradoras.lista().forEach((a) => (a.emails || []).forEach(guardar));
  cadastroEmails.lista().forEach((x) => {
    guardar(x.email);
    const item = mapa.get(x.email.toLowerCase());
    if (item && x.pertence) item.origem = x.pertence;
  });
  return [...mapa.values()].sort((a, b) => a.email.localeCompare(b.email));
}

function ligarEmailsFinanceiro(campo, caixa) {
  const lista = document.createElement("ul");
  lista.className = "emails-fin-lista";
  const busca = document.createElement("input");
  busca.type = "text";
  busca.autocomplete = "off";
  busca.inputMode = "email";
  busca.placeholder = "Buscar ou adicionar e-mail";
  busca.setAttribute("aria-label", "Buscar ou adicionar e-mail do financeiro");
  const sugestoes = document.createElement("div");
  sugestoes.className = "sugestao-lista hidden";
  const aviso = document.createElement("p");
  aviso.className = "doc-hint";
  caixa.append(lista, busca, sugestoes, aviso);

  const atuais = () => separarEmails(campo.value);
  function gravar(emails) {
    campo.value = emails.join("\n");
    // O formulário acompanha alterações não salvas pelo "input".
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    desenhar();
  }

  function adicionar(email) {
    const limpo = email.trim();
    if (!EMAIL_VALIDO.test(limpo)) {
      aviso.textContent = `"${limpo}" não parece um e-mail. Confira e tente de novo.`;
      aviso.className = "doc-hint error";
      return;
    }
    aviso.textContent = "";
    aviso.className = "doc-hint";
    if (!atuais().some((e) => e.toLowerCase() === limpo.toLowerCase())) gravar([...atuais(), limpo]);
    busca.value = "";
    busca.focus();
  }

  function desenhar() {
    const editando = !campo.disabled;
    const emails = atuais();
    lista.innerHTML = "";
    if (!emails.length) {
      const vazio = document.createElement("li");
      vazio.className = "emails-fin-vazio";
      vazio.textContent = "Nenhum e-mail cadastrado.";
      lista.appendChild(vazio);
    }
    emails.forEach((email) => {
      const item = document.createElement("li");
      item.className = "emails-fin-item";
      // Copiar não destrava o cadastro: o toque para editar ignora botões.
      const copiar = document.createElement("button");
      copiar.type = "button";
      copiar.className = "emails-fin-copiar";
      copiar.title = "Copiar";
      copiar.setAttribute("aria-label", `Copiar ${email}`);
      copiar.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>';
      copiar.addEventListener("click", () => copiarTexto(email, "E-mail copiado."));
      if (!editando) {
        const texto = document.createElement("span");
        texto.className = "emails-fin-leitura";
        texto.textContent = email;
        item.append(texto, copiar);
      } else {
        // Toque no e-mail: volta para a busca, para corrigir.
        const texto = document.createElement("button");
        texto.type = "button";
        texto.className = "emails-fin-texto";
        texto.textContent = email;
        texto.title = "Editar este e-mail";
        texto.addEventListener("click", () => {
          gravar(atuais().filter((e) => e !== email));
          busca.value = email;
          busca.focus();
          busca.dispatchEvent(new Event("input"));
        });
        const tirar = document.createElement("button");
        tirar.type = "button";
        tirar.className = "emails-fin-tirar";
        tirar.textContent = "×";
        tirar.setAttribute("aria-label", `Tirar ${email}`);
        tirar.addEventListener("click", () => gravar(atuais().filter((e) => e !== email)));
        item.append(texto, copiar, tirar);
      }
      lista.appendChild(item);
    });
    busca.classList.toggle("hidden", !editando);
    if (!editando) {
      busca.value = "";
      sugestoes.classList.add("hidden");
      aviso.textContent = "";
    }
  }

  ligarSugestoesContato(busca, sugestoes, (termo) => {
    const ja = atuais().map((e) => e.toLowerCase());
    const digitado = busca.value.trim();
    const itens = emailsDoSistema()
      .filter((x) => !ja.includes(x.email.toLowerCase()) && (!termo || normalizarTexto(x.email).includes(termo)))
      .map((x) => ({ rotulo: x.email, detalhe: x.origem, valor: x.email }));
    const existe = digitado && (ja.includes(digitado.toLowerCase()) || itens.some((x) => x.valor.toLowerCase() === digitado.toLowerCase()));
    if (digitado && !existe) itens.unshift({ rotulo: `Adicionar "${digitado}"`, valor: digitado });
    return itens;
  }, adicionar);

  // As listas de onde vêm as sugestões chegam na primeira vez que a busca é usada.
  busca.addEventListener("focus", () => {
    Promise.all([garantirCadastrosCarregados(), buscarContatosSalvos(), cadastroAdministradoras.buscar().catch(() => {}),
      cadastroEmails.buscar().catch(() => {})])
      .then(() => { if (document.activeElement === busca) busca.dispatchEvent(new Event("input")); })
      .catch(() => {});
  });
  // Enter adiciona o que foi digitado (sem enviar o formulário).
  busca.addEventListener("keydown", (evento) => {
    if (evento.key !== "Enter") return;
    evento.preventDefault();
    if (busca.value.trim()) adicionar(busca.value);
  });

  desenhar();
  return { atualizar: desenhar };
}

// Cadastro novo de cliente.
const emailsFinNovoCliente = ligarEmailsFinanceiro(emailsInput, emailsInput.parentElement.querySelector(".emails-fin"));
// O campo Administradora tem sugestões próprias (ligarCampoDeCadastro).
// O campo Empresa de síndicos tem sugestões próprias (ligarCampoDeCadastro).

function desenharLista() {
  const termo = buscaInput.value.trim().toLowerCase();
  const digitos = termo.replace(/\D/g, "");
  const docTipo = escolhaDoGrupo(filtroDocTipo);
  const atendidoPor = escolhaDoGrupo(filtroAtendidoPor);
  const status = filtroStatus.value;
  const contato = filtroContato.value;
  const administradora = filtroAdministradora.value;
  const empresaSindicos = filtroEmpresaSindicos.value;

  const visiveis = cadastros.filter((c) => {
    if (termo) {
      const texto = `${c.razaoSocial} ${c.nomeFantasia} ${c.contato}`.toLowerCase();
      // Rua: confere o endereço dos locais de atendimento, sem ligar para acento ou maiúscula ("sao" acha "São").
      const naRua = Boolean(c.enderecos) && normalizarTexto(c.enderecos).includes(normalizarTexto(termo));
      // Procurar por número ignora a pontuação do CPF/CNPJ.
      if (!(texto.includes(termo) || naRua || (digitos !== "" && c.documento.includes(digitos)))) return false;
    }
    if (docTipo === "cpf" && c.documento.length !== 11) return false;
    if (docTipo === "cnpj" && c.documento.length !== 14) return false;
    // Sem a informação (lista antiga no cache), o cliente é do CNPJ 1.
    if (atendidoPor && (c.atendidoPor || "CNPJ 1") !== atendidoPor) return false;
    if (status && c.status !== status) return false;
    if (contato && !(c.contato || "").split(",").map((v) => v.trim()).includes(contato)) return false;
    if (administradora && (c.administradora || "") !== administradora) return false;
    if (empresaSindicos && (c.empresaSindicos || "") !== empresaSindicos) return false;
    return true;
  });

  listaBox.innerHTML = "";

  if (!cadastros.length) {
    mostrarListaStatus("neutral", "Nenhum cadastro ainda.");
    return;
  }

  if (!visiveis.length) {
    mostrarListaStatus("neutral", termo
      ? `Nada encontrado para "${buscaInput.value.trim()}".`
      : "Nada encontrado com esse filtro.");
    return;
  }

  mostrarListaStatus(
    "neutral",
    visiveis.length === cadastros.length
      ? `${cadastros.length} cadastro${cadastros.length > 1 ? "s" : ""}.`
      : `${visiveis.length} de ${cadastros.length} cadastros.`
  );

  visiveis.forEach((cadastro) => listaBox.appendChild(montarLinha(cadastro)));
}

configurarGrupo(filtroDocTipo, () => desenharLista());
configurarGrupo(filtroAtendidoPor, () => desenharLista());
[filtroStatus, filtroContato, filtroAdministradora, filtroEmpresaSindicos].forEach((select) =>
  select.addEventListener("change", desenharLista)
);
limparFiltrosCadastroBotao.addEventListener("click", () => {
  filtroDocTipo.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === ""));
  filtroAtendidoPor.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === ""));
  filtroStatus.value = "";
  filtroContato.value = "";
  filtroAdministradora.value = "";
  filtroEmpresaSindicos.value = "";
  desenharLista();
});

// Iniciais do cliente para o quadradinho da lista (visual v2, 17/11/2026): palavras genéricas do nome
// ("Condomínio", "Residencial", "Edifício"...) não contam, para "CONDOMINIO JARDIM DAS FLORES" virar "JF".
const PALAVRAS_GENERICAS = new Set(["condominio", "residencial", "edificio", "ed", "predio", "de", "da", "do", "das", "dos", "e",
  "ltda", "me", "sa", "s/a", "eireli", "associacao", "empresa"]);

function iniciaisDoNome(nome) {
  const palavras = String(nome || "").trim().split(/\s+/).filter(Boolean);
  const boas = palavras.filter((p) => !PALAVRAS_GENERICAS.has(normalizarTexto(p).replace(/\s+/g, "")) && /[\p{L}\d]/u.test(p));
  const usar = boas.length ? boas : palavras;
  if (!usar.length) return "?";
  const letra = (p) => (p.match(/[\p{L}\d]/u) || ["?"])[0].toUpperCase();
  return usar.length === 1 ? usar[0].replace(/[^\p{L}\d]/gu, "").slice(0, 2).toUpperCase() || "?" : letra(usar[0]) + letra(usar[1]);
}

// Cor fixa por cliente: o mesmo nome dá sempre a mesma cor (o olho acha o cliente pela cor também).
function corDoNome(nome) {
  let h = 0;
  for (const ch of normalizarTexto(nome)) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

function atualizarResumo(linha, cadastro) {
  linha.querySelector(".cadastro-doc").textContent =
    formatarDocumento(cadastro.documento) || "(sem CPF/CNPJ)";
  linha.querySelector(".cadastro-razao").textContent = cadastro.razaoSocial || "(sem nome)";
  linha.querySelector(".cadastro-extra").textContent =
    [cadastro.nomeFantasia, cadastro.contato].filter(Boolean).join(" · ");
  let avatar = linha.querySelector(".cadastro-avatar");
  if (!avatar) {
    avatar = document.createElement("span");
    avatar.className = "cadastro-avatar";
    avatar.setAttribute("aria-hidden", "true");
    linha.querySelector(".cadastro-resumo").prepend(avatar);
  }
  const nome = cadastro.nomeFantasia || cadastro.razaoSocial || "";
  avatar.textContent = iniciaisDoNome(nome);
  avatar.style.setProperty("--av-h", String(corDoNome(nome)));
}

function montarLinha(cadastro) {
  const linha = modeloLinha.content.firstElementChild.cloneNode(true);
  atualizarResumo(linha, cadastro);

  const caixa = linha.querySelector(".cadastro-detalhe");
  // Com outro cadastro aberto e mexido, pergunta antes se quer salvar.
  linha.querySelector(".cadastro-resumo").addEventListener("click", () => antesDeSair(() => {
    if (linha.classList.contains("aberto")) fecharLinha(linha);
    else abrirLinha(linha, caixa, cadastro);
  }));

  return linha;
}

function fecharLinhaSemVoltar(linha) {
  linha.classList.remove("aberto");
  const caixa = linha.querySelector(".cadastro-detalhe");
  caixa.classList.add("hidden");
  caixa.innerHTML = "";
}

function fecharLinha(linha) {
  fecharLinhaSemVoltar(linha);
  desempilharCamada();
}

async function abrirLinha(linha, caixa, cadastro, avisoDepois) {
  // Um aberto por vez: dois cadastros abertos ao mesmo tempo confundem mais do
  // que ajudam, ainda mais no celular.
  const jaHaviaAberto = Boolean(listaBox.querySelector(".cadastro.aberto"));
  listaBox.querySelectorAll(".cadastro.aberto").forEach(fecharLinhaSemVoltar);
  if (!jaHaviaAberto) empilharCamada();

  linha.classList.add("aberto");
  caixa.classList.remove("hidden");
  caixa.textContent = "Abrindo...";

  let dados;
  try {
    // As três saem ao mesmo tempo de propósito. O n8n executa um nó de cada vez,
    // então buscar cadastro, endereços e contatos em fila dentro de um workflow
    // só custava a soma das três (~2s). O navegador espera as três em paralelo,
    // e o tempo passa a ser o da mais lenta.
    const [detalhe, deLocais, deContatos] = await Promise.all([
      pedirAoN8n("detalhe-cadastro", { id: cadastro.id, documento: cadastro.documento }),
      pedirAoN8n("listar-locais", { entidadeId: cadastro.id }),
      pedirAoN8n("listar-contatos", { entidadeId: cadastro.id }),
    ]);

    // Se qualquer uma das três falhar, o cadastro não abre. Abrir sem os
    // endereços que existem seria pior do que não abrir: a tela mostraria o
    // cadastro como se ele não tivesse nenhum, e quem salvasse assim acharia
    // que estava tudo certo.
    if (detalhe && detalhe.ok && (!deLocais || !deLocais.ok || !deContatos || !deContatos.ok)) {
      dados = { ok: false, mensagem: "Não consegui carregar os endereços e contatos. Tente de novo." };
    } else {
      // Remonta o mesmo formato de antes, para o resto da tela não mudar nada.
      dados = detalhe && detalhe.ok
        ? { ...detalhe, locais: deLocais.locais || [], contatos: deContatos.contatos || [] }
        : detalhe;
    }
  } catch (err) {
    caixa.textContent = "Não consegui abrir. O n8n está ligado?";
    return;
  }

  if (!dados || !dados.ok) {
    caixa.textContent = (dados && dados.mensagem) || "Não consegui abrir este cadastro.";
    return;
  }

  caixa.textContent = "";
  caixa.appendChild(montarDetalhe(linha, cadastro, dados, avisoDepois));
  // Só agora o bloco está na tela: montarDetalhe monta tudo solto da página, e
  // ali qualquer altura medida daria zero.
  ajustarAlturasAuto(caixa);
  // Empresas de cada contato: vêm do Cadastro de contatos, que pode ainda não ter chegado.
  mostrarEmpresasDosBlocos(caixa);
}

function montarDetalhe(linha, resumo, dados, avisoDepois) {
  const bloco = modeloDetalhe.content.firstElementChild.cloneNode(true);
  const cadastro = dados.cadastro;

  const campos = {
    documento: bloco.querySelector(".d-documento"),
    razaoSocial: bloco.querySelector(".d-razao"),
    nomeFantasia: bloco.querySelector(".d-fantasia"),
    tipo: bloco.querySelector(".d-tipo"),
    atendidoPor: bloco.querySelector(".d-atendido-por"),
    emails: bloco.querySelector(".d-emails"),
    whatsappCnpj: bloco.querySelector(".d-whatsapp-cnpj"),
    administradora: bloco.querySelector(".d-administradora"),
    empresaSindicos: bloco.querySelector(".d-empresa-sindicos"),
    status: bloco.querySelector(".d-status"),
    observacoes: bloco.querySelector(".d-observacoes"),
  };

  // "Atendido por": o número de cada CNPJ ao lado do nome (vem do banco, não fica no código).
  (dados.empresas || []).forEach((empresa) => {
    const opcao = [...campos.atendidoPor.options].find((o) => o.value === empresa.codigo);
    const digitos = String(empresa.cnpj || "").replace(/\D/g, "");
    if (opcao && digitos.length === 14) opcao.textContent = `${empresa.codigo} — ${formatarCNPJ(digitos)}`;
  });

  // Repõe o que está salvo — serve para abrir e para desistir da edição.
  function preencher() {
    campos.documento.value = formatarDocumento(cadastro.documento);
    campos.razaoSocial.value = cadastro.razaoSocial;
    campos.nomeFantasia.value = cadastro.nomeFantasia;
    campos.tipo.value = cadastro.tipo;
    campos.atendidoPor.value = cadastro.atendidoPor === "CNPJ 2" ? "CNPJ 2" : "CNPJ 1";
    campos.emails.value = cadastro.emails;
    campos.whatsappCnpj.value = formatarTelefone(cadastro.whatsappCnpj);
    campos.administradora.value = cadastro.administradora;
    campos.empresaSindicos.value = cadastro.empresaSindicos || "";
    campos.status.value = cadastro.status || "Ativo";
    campos.observacoes.value = cadastro.observacoes;
    if (camposDeCadastro) camposDeCadastro.forEach((campo) => campo.atualizar());
  }
  // Administradora e Empresa de síndicos: sugestões dos cadastros delas. Na
  // administradora, embaixo, o nome e os e-mails da escolhida (aparecem também
  // fora da edição).
  const camposDeCadastro = [
    ligarCampoDeCadastro(cadastroAdministradoras, campos.administradora, bloco.querySelector(".d-administradora-sugestao"),
      bloco.querySelector(".adm-cliente-info"), bloco.querySelector(".adm-cliente-pergunta")),
    ligarCampoDeCadastro(cadastroSindicaturas, campos.empresaSindicos, bloco.querySelector(".d-empresa-sindicos-sugestao"),
      bloco.querySelector(".sind-cliente-info"), bloco.querySelector(".sind-cliente-pergunta")),
    // E-mails do financeiro: etiquetas + busca (a busca só aparece editando).
    ligarEmailsFinanceiro(campos.emails, bloco.querySelector(".emails-fin")),
  ];
  preencher();

  // Chave "Gera boletos" (18/11/2026): fora da edição de propósito. Pergunta "Tem certeza?" e grava
  // só ela, na hora; o Salvar do cadastro não mexe nela.
  const chaveBoleto = bloco.querySelector(".d-gera-boleto");
  pintarChave(chaveBoleto, cadastro.geraBoleto === true);
  chaveBoleto.closest(".chave-linha").addEventListener("click", async () => {
    if (dialogoBoleto.open) return;
    const ligar = !chaveLigada(chaveBoleto);
    const nome = cadastro.nomeFantasia || cadastro.razaoSocial || "este cliente";
    const resposta = await perguntarBoleto({
      texto: ligar ? `Passar a GERAR boletos para ${nome}?` : `Parar de gerar boletos para ${nome}?`,
      botao: ligar ? "Sim, gerar boletos" : "Sim, não gerar",
      executar: () => pedirAoN8n("gera-boleto", { id: cadastro.id, geraBoleto: ligar ? "sim" : "nao" }),
    });
    if (!resposta) return;
    cadastro.geraBoleto = resposta.geraBoleto === true;
    resumo.geraBoleto = cadastro.geraBoleto;
    pintarChave(chaveBoleto, cadastro.geraBoleto);
    mostrarToast(resposta.mensagem || "Escolha salva.");
  });

  // Chave "Nota fiscal / Apenas recibo" (18/11/2026): mesma lógica da de boletos. O Salvar do
  // cadastro manda o valor guardado aqui, então nunca desfaz a escolha.
  const chaveExigencia = bloco.querySelector(".d-exigencia");
  pintarChave(chaveExigencia, cadastro.exigenciaFiscal !== "Apenas Recibo");
  chaveExigencia.closest(".chave-linha").addEventListener("click", async () => {
    if (dialogoBoleto.open) return;
    const nota = !chaveLigada(chaveExigencia);
    const nome = cadastro.nomeFantasia || cadastro.razaoSocial || "este cliente";
    const resposta = await perguntarBoleto({
      texto: nota ? `Passar ${nome} para NOTA FISCAL?` : `Passar ${nome} para APENAS RECIBO?`,
      botao: nota ? "Sim, nota fiscal" : "Sim, apenas recibo",
      executar: () => pedirAoN8n("exigencia-fiscal", { id: cadastro.id, exigencia: nota ? "nota" : "recibo" }),
    });
    if (!resposta) return;
    cadastro.exigenciaFiscal = resposta.exigenciaFiscal || cadastro.exigenciaFiscal;
    pintarChave(chaveExigencia, cadastro.exigenciaFiscal !== "Apenas Recibo");
    mostrarToast(resposta.mensagem || "Escolha salva.");
  });

  [cadastroAdministradoras, cadastroSindicaturas].forEach((cad, i) => {
    if (!cad.carregadas()) cad.buscar().then(camposDeCadastro[i].atualizar).catch(() => {});
  });

  campos.documento.addEventListener("input", () => {
    const digitos = campos.documento.value.replace(/\D/g, "").slice(0, 14);
    campos.documento.value = digitos.length <= 11 ? formatarCPF(digitos) : formatarCNPJ(digitos);
  });

  const caixaLocais = bloco.querySelector(".d-locais");
  const caixaContatos = bloco.querySelector(".d-contatos");
  // O contato criado por aqui já fica ligado a este cliente na hora (28/11/2026, dono).
  caixaContatos.dataset.clienteId = cadastro.id;
  const botaoNovoLocal = bloco.querySelector(".d-adicionar-local");
  const botaoNovoContato = bloco.querySelector(".d-adicionar-contato");

  // Os códigos que já existem no Airtable. O que sumir desta lista na hora de
  // salvar é o que o usuário removeu — e precisa ser apagado lá também.
  const idsLocaisOriginais = dados.locais.map((local) => local.id);
  const idsContatosOriginais = dados.contatos.map((contato) => contato.id);

  function avisarSeVazio(caixa, seletor, texto) {
    caixa.querySelectorAll(".vazio-leitura").forEach((aviso) => aviso.remove());
    if (caixa.querySelector(seletor)) return;

    const vazio = document.createElement("p");
    vazio.className = "vazio-leitura";
    vazio.textContent = texto;
    caixa.appendChild(vazio);
  }

  function mostrarVazios() {
    avisarSeVazio(caixaLocais, ".local", "Nenhum endereço cadastrado.");
    avisarSeVazio(caixaContatos, ".contato", "Nenhum contato cadastrado.");
  }

  // Repõe endereços e contatos como estão salvos — abrir e desistir usam isto.
  function preencherLigados() {
    caixaLocais.innerHTML = "";
    dados.locais.forEach((local) => adicionarLocal(caixaLocais, false, local));

    caixaContatos.innerHTML = "";
    dados.contatos.forEach((contato) => adicionarContato(caixaContatos, false, contato));

    mostrarVazios();
  }
  preencherLigados();

  botaoNovoLocal.addEventListener("click", () => adicionarLocal(caixaLocais, true));
  botaoNovoContato.addEventListener("click", () => adicionarContato(caixaContatos, true));

  // Ligar/tirar um contato salvo grava na hora e reabre o cadastro para
  // mostrar a lista nova.
  const escolhaContatos = ligarEscolhaDeContatos(bloco, cadastro.id, (mensagem) =>
    abrirLinha(linha, linha.querySelector(".cadastro-detalhe"), resumo, mensagem));

  const botaoSalvar = bloco.querySelector(".acao-salvar");
  const botaoCancelar = bloco.querySelector(".acao-cancelar");
  const botaoExcluir = bloco.querySelector(".acao-excluir");
  const botaoFechar = bloco.querySelector(".acao-fechar");
  const statusBox = bloco.querySelector(".detalhe-status");

  const editaveis = Object.values(campos);

  // Mantém "detalhe-status" na frente: sem ela o elemento perderia o nome pelo
  // qual é encontrado, e passaria a existir só na memória deste bloco.
  function mostrarStatus(tipo, mensagem) {
    statusBox.textContent = mensagem;
    statusBox.className = `detalhe-status status show ${tipo}`;
  }

  function limparStatus() {
    statusBox.textContent = "";
    statusBox.className = "detalhe-status status";
  }

  // Excluir só apaga no segundo clique; qualquer outra ação desarma.
  function desarmarExclusao() {
    botaoExcluir.classList.remove("confirmando");
    botaoExcluir.textContent = "Excluir";
  }

  // `focar`: o campo (ou uma função que o devolve, para campo que só aparece
  // editando) onde o cursor vai; sem ele, a razão social.
  function modoEdicao(ligado, focar) {
    editaveis.forEach((campo) => (campo.disabled = !ligado));
    marcarVaziosNaLeitura(editaveis, !ligado);
    bloco.classList.toggle("editando", ligado);
    bloco.classList.toggle("leitura", !ligado);
    // A pergunta de administradora/sindicatura nova só aparece editando.
    camposDeCadastro.forEach((campo) => campo.atualizar());
    botaoSalvar.classList.toggle("hidden", !ligado);
    botaoCancelar.classList.toggle("hidden", !ligado);
    botaoNovoLocal.classList.toggle("hidden", !ligado);
    botaoNovoContato.classList.toggle("hidden", !ligado);

    travarBlocos(caixaLocais, !ligado);
    travarBlocos(caixaContatos, !ligado);
    // Escolher um contato grava na hora e reabre o cadastro: no meio de uma
    // edição isso jogaria fora o que ainda não foi salvo.
    escolhaContatos.travar(ligado);

    if (ligado) {
      // Sem nenhum endereço ainda, entrar em edição já abre um bloco em branco:
      // senão o botão "+ Adicionar" seria a única pista do que fazer.
      caixaLocais.querySelectorAll(".vazio-leitura").forEach((aviso) => aviso.remove());
      caixaContatos.querySelectorAll(".vazio-leitura").forEach((aviso) => aviso.remove());
      if (!caixaLocais.querySelector(".local")) adicionarLocal(caixaLocais, false);
      if (!caixaContatos.querySelector(".contato")) adicionarContato(caixaContatos, false);
    } else {
      mostrarVazios();
    }

    desarmarExclusao();
    ajustarAlturasAuto(bloco);
    if (ligado) {
      medirTopo();
      bloco.fotoEdicao = fotoDoDetalhe(bloco);
      focarCampo((typeof focar === "function" ? focar() : focar) || campos.razaoSocial);
    }
  }

  // Sem lápis (pedido do dono, 31/10/2026): tocar em qualquer campo, ou no
  // bloco dele, destrava o cadastro e já põe o cursor ali.
  bloco.addEventListener("click", (evento) => {
    if (bloco.classList.contains("editando")) return;
    const alvo = evento.target;
    if (alvo.closest("button, a, .detalhe-acoes, .d-contatos-escolha, .sugestao-lista, .contato-novo-pergunta, .chave-linha")) return;
    const vazio = alvo.closest(".vazio-leitura");
    const zona = vazio ? null : alvo.closest(".moldura, .local, .contato");
    if (!vazio && !zona) return;
    const tocado = zona ? campoNoPonto(zona, alvo, evento.clientX, evento.clientY) : null;
    const caixaVazia = vazio && vazio.parentElement;
    limparStatus();
    modoEdicao(true, () => {
      // Seção sem nada: o bloco em branco que a edição abre ali.
      if (caixaVazia) return caixaVazia.querySelector("input, textarea");
      // E-mails do financeiro: a busca, que só aparece editando.
      if (zona.classList.contains("moldura-emails")) return zona.querySelector(".emails-fin input[type='text']");
      return tocado;
    });
  });

  botaoCancelar.addEventListener("click", () => {
    preencher();
    preencherLigados();
    modoEdicao(false);
    limparStatus();
  });

  botaoFechar.addEventListener("click", () => antesDeSair(() => fecharLinha(linha)));

  botaoSalvar.addEventListener("click", async () => {
    const digitos = campos.documento.value.replace(/\D/g, "");

    if (!campos.razaoSocial.value.trim()) {
      mostrarStatus("error", "A razão social não pode ficar em branco.");
      return;
    }

    if (!documentoValido(digitos)) {
      mostrarStatus("error", "CPF/CNPJ inválido — confira os números.");
      return;
    }

    botaoSalvar.disabled = true;
    mostrarStatus("loading", "Salvando...");

    try {
      const locais = locaisPreenchidos(caixaLocais);
      const contatos = contatosPreenchidos(caixaContatos);
      const locaisAgora = locais.map((local) => local.id).filter(Boolean);
      const contatosAgora = contatos.map((contato) => contato.id).filter(Boolean);

      const resposta = await pedirAoN8n("atualizar-cadastro", {
        id: cadastro.id,
        documento: digitos,
        razaoSocial: campos.razaoSocial.value.trim(),
        nomeFantasia: campos.nomeFantasia.value.trim(),
        tipo: campos.tipo.value,
        exigenciaFiscal: cadastro.exigenciaFiscal,
        atendidoPor: campos.atendidoPor.value,
        emails: campos.emails.value.trim(),
        whatsappCnpj: normalizarTelefone(campos.whatsappCnpj.value),
        administradora: campos.administradora.value.trim(),
        empresaSindicos: campos.empresaSindicos.value.trim(),
        status: campos.status.value,
        observacoes: campos.observacoes.value.trim(),
        locais: JSON.stringify(locais),
        contatos: JSON.stringify(contatos),
        // O que existia antes e sumiu da tela foi removido pelo usuário.
        locaisApagar: idsLocaisOriginais.filter((id) => !locaisAgora.includes(id)).join(","),
        contatosApagar: idsContatosOriginais.filter((id) => !contatosAgora.includes(id)).join(","),
      });

      if (!resposta || !resposta.ok) {
        mostrarStatus("error", (resposta && resposta.mensagem) || "Não consegui salvar.");
        return;
      }

      Object.assign(resumo, {
        documento: digitos,
        razaoSocial: campos.razaoSocial.value.trim(),
        nomeFantasia: campos.nomeFantasia.value.trim(),
        // Para o filtro "Atendido por" da lista valer na hora, sem recarregar.
        atendidoPor: campos.atendidoPor.value,
      });
      atualizarResumo(linha, resumo);
      // Contatos novos, ligados ou tirados agora: sugestões e tela de contatos buscam de novo.
      contatosCarregados = false;
      cadastrosMudaram(); // nome, CNPJ... novos no resto do sistema (a Consulta aberta fica como está)

      // Relê do n8n: é o que traz os códigos dos endereços e contatos recém
      // criados. Sem isso, salvar duas vezes seguidas criaria tudo de novo.
      await abrirLinha(linha, linha.querySelector(".cadastro-detalhe"), resumo,
        resposta.mensagem || "Alterações salvas!");
    } catch (err) {
      mostrarStatus("error", "Não foi possível falar com o n8n.");
    } finally {
      botaoSalvar.disabled = false;
    }
  });

  botaoExcluir.addEventListener("click", async () => {
    if (!botaoExcluir.classList.contains("confirmando")) {
      botaoExcluir.classList.add("confirmando");
      botaoExcluir.textContent = "Confirmar exclusão";

      const n = dados.locais.length;
      // Os contatos não vão junto: só saem deste cliente e continuam no
      // Cadastro de contatos.
      const contatosFicam = dados.contatos.length
        ? " Os contatos continuam no Cadastro de contatos." : "";
      mostrarStatus("error", (n
        ? `Isto apaga o cadastro e mais ${n} endereço${n > 1 ? "s" : ""}.`
        : "Isto apaga o cadastro de vez.") + contatosFicam + " Clique de novo para confirmar.");
      return;
    }

    botaoExcluir.disabled = true;
    mostrarStatus("loading", "Excluindo...");

    try {
      const resposta = await pedirAoN8n("excluir-cadastro", {
        id: cadastro.id,
        locaisIds: dados.locais.map((local) => local.id).join(","),
        contatosIds: dados.contatos.map((contato) => contato.id).join(","),
      });

      if (!resposta || !resposta.ok) {
        mostrarStatus("error", (resposta && resposta.mensagem) || "Não consegui excluir.");
        desarmarExclusao();
        return;
      }

      cadastros = cadastros.filter((item) => item.id !== cadastro.id);
      desenharLista();
      cadastrosMudaram(); // sai também das outras listas (Chamados...)
      mostrarListaStatus("ok", resposta.mensagem || "Cadastro excluído.");
    } catch (err) {
      mostrarStatus("error", "Não foi possível falar com o n8n.");
      desarmarExclusao();
    } finally {
      botaoExcluir.disabled = false;
    }
  });

  // Nasce travado: tocar num campo é que destrava.
  modoEdicao(false);
  // "Atenção:" vem do Asaas (cliente que não pôde ser movido de conta, por exemplo): fica em destaque.
  if (avisoDepois) mostrarStatus(/Atenção:/.test(avisoDepois) ? "error" : "ok", avisoDepois);

  return bloco;
}

buscaInput.addEventListener("input", () => {
  if (listaCarregada) desenharLista();
});

recarregarBotao.addEventListener("click", carregarLista);

// Carrega sozinho na primeira vez que a aba é aberta.
document.querySelector('.subtab[data-subpage="consultar"]').addEventListener("click", () => {
  if (!listaCarregada) carregarLista();
  else desenharLista();
});

abrirSempreNaAba("cadastro", "consultar", () => {
  if (!listaCarregada) carregarLista();
  else desenharLista();
});
