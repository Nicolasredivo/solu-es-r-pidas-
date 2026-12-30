// Cadastros > Adicionar: formulário do cliente (documento, endereços, contatos, Receita) e o Salvar.

// ----- Campo de CPF/CNPJ -----

const documentoInput = document.getElementById("documento");
const documentoHint = document.getElementById("documento-hint");
const tentarReceitaBotao = document.getElementById("tentar-receita");
const semDocumentoBotao = document.getElementById("sem-documento");
const tipoCnpjBox = document.getElementById("tipo-cnpj");

const avisoExiste = document.getElementById("aviso-existe");
const formEntidade = document.getElementById("form-entidade");
const razaoSocialInput = document.getElementById("razao-social");
const nomeFantasiaInput = document.getElementById("nome-fantasia");
const emailsInput = document.getElementById("emails");
const whatsappCnpjInput = document.getElementById("whatsapp-cnpj");
const administradoraInput = document.getElementById("administradora");
const empresaSindicosInput = document.getElementById("empresa-sindicos");
const observacoesInput = document.getElementById("observacoes");
const locaisBox = document.getElementById("locais");
const adicionarLocalBotao = document.getElementById("adicionar-local");
const modeloLocal = document.getElementById("modelo-local");
const contatosBox = document.getElementById("contatos");
const adicionarContatoBotao = document.getElementById("adicionar-contato");
const modeloContato = document.getElementById("modelo-contato");
const modeloCanal = document.getElementById("modelo-canal");
const salvarBotao = document.getElementById("salvar-entidade");
const cancelarCadastroBotao = document.getElementById("cancelar-cadastro");
const salvarStatus = document.getElementById("salvar-status");

// ----- Telefone -----

function mostrarDica(tipo, mensagem) {
  documentoHint.textContent = mensagem;
  documentoHint.className = `doc-hint ${tipo}`;
}

const grupoTipo = document.getElementById("grupo-tipo");
const grupoStatus = document.getElementById("grupo-status");
const grupoAtendidoPor = document.getElementById("grupo-atendido-por");

configurarGrupo(grupoTipo, (botao) => mostrarDica("ok", `CNPJ válido · ${botao.textContent}`));
configurarGrupo(grupoAtendidoPor);
configurarGrupo(grupoStatus);

// Chave liga/desliga (pedido do dono, 18/11/2026). Só pinta: quem grava decide fora.
// A chave fiscal (classe chave-fiscal) diz nota fiscal / apenas recibo; as outras, boletos.
function pintarChave(botao, ligada) {
  botao.setAttribute("aria-checked", ligada ? "true" : "false");
  const linha = botao.closest(".chave-linha");
  if (!linha) return;
  linha.classList.toggle("ligada", ligada);
  const estado = linha.querySelector(".chave-estado");
  const textos = botao.classList.contains("chave-fiscal")
    ? ["Exige nota fiscal", "Apenas recibo"]
    : ["Gera boletos", "Não gera boletos"];
  if (estado) estado.textContent = ligada ? textos[0] : textos[1];
}
const chaveLigada = (botao) => botao.getAttribute("aria-checked") === "true";

// Cliente novo: escolhe à vontade (sem pergunta) e vai junto ao salvar. Boleto começa desligado;
// a exigência fiscal começa em nota fiscal (todos os clientes de hoje são assim).
const chaveBoletoNovo = document.getElementById("gera-boleto-novo");
chaveBoletoNovo.closest(".chave-linha").addEventListener("click", () => pintarChave(chaveBoletoNovo, !chaveLigada(chaveBoletoNovo)));
const chaveExigenciaNovo = document.getElementById("exigencia-novo");
chaveExigenciaNovo.closest(".chave-linha").addEventListener("click", () => pintarChave(chaveExigenciaNovo, !chaveLigada(chaveExigenciaNovo)));

// "Tem certeza?" da chave num cliente que já existe. Resolve com a resposta do servidor quando
// gravou, ou null se a pessoa voltou. Erro fica na janela, para tentar de novo.
const dialogoBoleto = document.getElementById("dialogo-boleto");
const dialogoBoletoOk = document.getElementById("dialogo-boleto-ok");
const dialogoBoletoErro = document.getElementById("dialogo-boleto-erro");
let dialogoBoletoPedido = null;

function perguntarBoleto({ texto, botao, executar }) {
  document.getElementById("dialogo-boleto-texto").textContent = texto;
  dialogoBoletoOk.textContent = botao;
  dialogoBoletoOk.disabled = false;
  dialogoBoletoErro.textContent = "";
  return new Promise((resolver) => {
    dialogoBoletoPedido = { executar, resolver, botao, resposta: null };
    dialogoBoleto.showModal();
    document.getElementById("dialogo-boleto-voltar").focus();
  });
}

// Fechar por qualquer caminho (Voltar, Esc, depois de gravar) entrega o resultado uma vez só. Entrega
// na hora, sem esperar o evento "close" (que é assíncrono e, com a página em segundo plano, pode atrasar).
function terminarDialogoBoleto() {
  const pedido = dialogoBoletoPedido;
  dialogoBoletoPedido = null;
  if (dialogoBoleto.open) dialogoBoleto.close();
  if (pedido) pedido.resolver(pedido.resposta);
}
dialogoBoleto.addEventListener("close", terminarDialogoBoleto);
document.getElementById("dialogo-boleto-voltar").addEventListener("click", terminarDialogoBoleto);
dialogoBoletoOk.addEventListener("click", async () => {
  const pedido = dialogoBoletoPedido;
  if (!pedido || dialogoBoletoOk.disabled) return;
  dialogoBoletoOk.disabled = true;
  dialogoBoletoOk.textContent = "Gravando...";
  dialogoBoletoErro.textContent = "";
  try {
    const resposta = await pedido.executar();
    if (resposta && resposta.ok) {
      pedido.resposta = resposta;
      terminarDialogoBoleto();
      return;
    }
    dialogoBoletoErro.textContent = (resposta && resposta.mensagem) || "Não consegui gravar. Nada mudou.";
  } catch (err) {
    dialogoBoletoErro.textContent = "Não foi possível falar com o n8n. Nada mudou.";
  }
  dialogoBoletoOk.disabled = false;
  dialogoBoletoOk.textContent = pedido.botao;
});

function esconderFormulario() {
  formEntidade.classList.add("hidden");
  avisoExiste.classList.add("hidden");
  tentarReceitaBotao.classList.add("hidden");
  semDocumentoBotao.classList.remove("hidden");
}

// Marcado pelo botão "cadastrar só com o nome" -- digitar de novo no campo
// de documento desiste dessa opção e volta ao fluxo normal (ver
// avaliarDocumento abaixo).
let semDocumento = false;

function avaliarDocumento(digitos) {
  semDocumento = false;
  tipoCnpjBox.classList.add("hidden");
  grupoTipo.querySelectorAll(".opcao").forEach((b) => b.classList.remove("active"));
  esconderFormulario();

  if (digitos.length === 11) {
    if (cpfValido(digitos)) {
      mostrarDica("ok", "CPF válido · Pessoa Física");
      consultarDocumento(digitos);
    } else {
      // Ainda pode ser um CNPJ em digitação, então não trato como erro.
      mostrarDica("neutral", "Se for CPF, confira os números. Se for CNPJ, continue digitando.");
    }
    return;
  }

  if (digitos.length === 14) {
    if (cnpjValido(digitos)) {
      mostrarDica("ok", "CNPJ válido");
      tipoCnpjBox.classList.remove("hidden");
      consultarDocumento(digitos);
    } else {
      mostrarDica("error", "CNPJ inválido — confira os números.");
    }
    return;
  }

  mostrarDica("neutral", digitos.length === 0 ? "" : "Continue digitando...");
}

documentoInput.addEventListener("input", () => {
  const digitos = documentoInput.value.replace(/\D/g, "").slice(0, 14);
  documentoInput.value = digitos.length <= 11 ? formatarCPF(digitos) : formatarCNPJ(digitos);
  avaliarDocumento(digitos);
});

// Pra quando a pessoa não tem o CPF em mãos: abre o formulário direto, sem
// consultar a Receita (não há o que consultar) e sem exigir documento —
// "Razão social / Nome" já é obrigatório pelo próprio campo (required),
// e o resto do cadastro (endereços, contatos etc.) continua igual. O CPF
// pode ser completado depois, editando o cadastro na Consulta.
semDocumentoBotao.addEventListener("click", () => {
  documentoInput.value = "";
  documentoAtual = "";
  semDocumento = true;
  tipoCnpjBox.classList.add("hidden");
  grupoTipo.querySelectorAll(".opcao").forEach((b) => b.classList.remove("active"));
  limparFormulario();
  avisoExiste.classList.add("hidden");
  tentarReceitaBotao.classList.add("hidden");
  mostrarDica("neutral", "Sem CPF por enquanto — dá para completar depois, editando o cadastro.");
  formEntidade.classList.remove("hidden");
  semDocumentoBotao.classList.add("hidden");
  // O bloco de endereço foi montado com o formulário escondido (altura zero).
  ajustarAlturasAuto(locaisBox);
  razaoSocialInput.focus();
});

// ----- Locais de atendimento (um bloco por endereço) -----

// Todas estas funções recebem a caixa onde os blocos ficam, porque as mesmas
// servem ao formulário de cadastro e à edição na aba Consultar.

// O número só aparece quando há mais de um: com um endereço só, "Endereço 1"
// seria informação sobrando.
function renumerarLocais(caixa) {
  const blocos = caixa.querySelectorAll(".local");
  blocos.forEach((bloco, i) => {
    bloco.querySelector(".local-titulo").textContent =
      blocos.length > 1 ? `Endereço ${i + 1}` : "Endereço";
    // Com um bloco só, remover deixaria a seção vazia e sem pista do que fazer.
    bloco.querySelector(".remover-local").classList.toggle("hidden", blocos.length < 2);
  });
}

// "RUA X, 123, CEP 89201-700" → "89201-700". Sem "CEP" escrito, vale o último número no formato 00000-000.
function cepDoEndereco(texto) {
  const t = String(texto || "");
  const m = t.match(/CEP\s*:?\s*(\d{2})\.?(\d{3})-?(\d{3})/i) || [...t.matchAll(/(\d{2})\.?(\d{3})-(\d{3})/g)].pop();
  return m ? `${m[1]}${m[2]}-${m[3]}` : "";
}

// Endereço colado do Google Maps (ou parecido) vira o padrão do sistema (23/11/2026, pedido do dono):
// "R. Anita Garibaldi, 2259 - Anita GaribaldiJoinville - SC, 89203-332" →
// endereço "RUA ANITA GARIBALDI, 2259, CEP 89203-332" e bairro/cidade "ANITA GARIBALDI / JOINVILLE - SC".
// Maiúsculas sem acento, como vem da Receita. Bairro, cidade e UF são confirmados pelo CEP (ViaCEP); sem internet,
// valem os do texto. Endereço já no padrão ("..., CEP 00000-000") não é mexido.
const LOGRADOURO_SIGLAS = [[/^R\.?\s+/i, "RUA "], [/^AV\.?\s+/i, "AVENIDA "], [/^AL\.?\s+/i, "ALAMEDA "], [/^TV\.?\s+/i, "TRAVESSA "],
  [/^ROD\.?\s+/i, "RODOVIA "], [/^EST\.?\s+/i, "ESTRADA "], [/^P(C|Ç)A\.?\s+/i, "PRACA "], [/^SERV\.?\s+/i, "SERVIDAO "]];
function enderecoPadrao(t) {
  return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
}
function entenderEndereco(texto) {
  const t = String(texto || "").replace(/\s*\n\s*/g, ", ").replace(/\s+/g, " ").trim(); // quebra de linha = "Bairro, Cidade"
  const cep = cepDoEndereco(t);
  if (!cep || /,\s*CEP\s*:?\s*\d/i.test(t)) return null; // sem CEP, ou já está no padrão
  let resto = t.replace(/[,\s-]*(CEP\s*:?\s*)?\d{2}\.?\d{3}-?\d{3}\s*$/i, "").trim();
  let uf = "";
  const mUf = resto.match(/[-,]\s*([A-Za-z]{2})\s*$/);
  if (mUf) { uf = mUf[1].toUpperCase(); resto = resto.slice(0, mUf.index).trim(); }
  const partes = resto.split(/\s+-\s+/).map((p) => p.trim()).filter(Boolean);
  if (!partes.length) return null;
  const [ruaNumero, ...meio] = partes;
  const local = meio.length ? meio.pop() : "";
  const complemento = meio.join(" - ");
  const virgula = ruaNumero.indexOf(",");
  let rua = virgula >= 0 ? ruaNumero.slice(0, virgula) : ruaNumero;
  const numero = virgula >= 0 ? ruaNumero.slice(virgula + 1).trim() : "";
  for (const [sigla, nome] of LOGRADOURO_SIGLAS) if (sigla.test(rua)) { rua = rua.replace(sigla, nome); break; }
  // "Bairro, Cidade" ou colados ("Anita GaribaldiJoinville", quando a cópia perde a quebra de linha).
  let bairro = "", cidade = local, bairroSeguro = false;
  if (local.includes(",")) { const i = local.lastIndexOf(","); bairro = local.slice(0, i); cidade = local.slice(i + 1); bairroSeguro = true; }
  else {
    const m = [...local.matchAll(/[a-zà-ÿ](?=[A-ZÀ-Þ])/g)].pop();
    if (m) { bairro = local.slice(0, m.index + 1); cidade = local.slice(m.index + 1); }
  }
  return { rua: enderecoPadrao(rua), numero: enderecoPadrao(numero), complemento: enderecoPadrao(complemento), cep,
    bairro: enderecoPadrao(bairro), cidade: enderecoPadrao(cidade), uf, bairroSeguro };
}
async function confirmarPeloCep(e) {
  try {
    const ctrl = new AbortController();
    const espera = setTimeout(() => ctrl.abort(), 5000);
    const r = await fetch(`https://viacep.com.br/ws/${e.cep.replace(/\D/g, "")}/json/`, { signal: ctrl.signal });
    clearTimeout(espera);
    const v = r.ok ? await r.json() : null;
    if (!v || v.erro) return e;
    // Bairro escrito à parte no texto ("Bairro, Cidade") vale mais: CEP geral de cidade nem sempre traz o bairro certo.
    return { ...e, rua: e.rua || enderecoPadrao(v.logradouro), bairro: (e.bairroSeguro && e.bairro) || enderecoPadrao(v.bairro) || e.bairro,
      cidade: enderecoPadrao(v.localidade) || e.cidade, uf: String(v.uf || e.uf).toUpperCase() };
  } catch (err) {
    return e; // sem internet ou ViaCEP fora: fica o que veio no texto
  }
}
async function organizarEnderecoDoLocal(bloco) {
  const campo = bloco.querySelector(".local-endereco");
  const bairroCampo = bloco.querySelector(".local-bairro");
  const original = campo.value;
  let e = entenderEndereco(original);
  if (!e) return;
  e = await confirmarPeloCep(e);
  if (campo.value !== original) return; // mudou enquanto consultava o CEP: não atropela
  campo.value = [e.rua, e.numero, e.complemento, `CEP ${e.cep}`].filter(Boolean).join(", ");
  campo.dispatchEvent(new Event("input", { bubbles: true }));
  const bc = [e.bairro, [e.cidade, e.uf].filter(Boolean).join(" - ")].filter(Boolean).join(" / ");
  // Bairro/Cidade: preenche se estiver vazio ou se foi o próprio sistema que preencheu antes.
  if (bc && (!bairroCampo.value.trim() || bairroCampo.value === bairroCampo.dataset.auto)) {
    bairroCampo.value = bc;
    bairroCampo.dataset.auto = bc;
    bairroCampo.dispatchEvent(new Event("input", { bubbles: true }));
  }
  mostrarToast("Endereço organizado: rua, número, CEP, bairro e cidade separados.");
}

function adicionarLocal(caixa, comFoco, dados) {
  const bloco = modeloLocal.content.firstElementChild.cloneNode(true);

  if (dados) {
    // Guarda o código do registro no Airtable: é o que diz, na hora de salvar,
    // se este endereço deve ser alterado ou criado do zero.
    if (dados.id) bloco.dataset.id = dados.id;
    bloco.querySelector(".local-nome").value = dados.nome || "";
    bloco.querySelector(".local-endereco").value = dados.endereco || "";
    bloco.querySelector(".local-bairro").value = dados.bairroCidade || "";
    bloco.querySelector(".local-acesso").value = dados.acesso || "";
    bloco.querySelector(".local-status").value = dados.status || "Ativo";
  }

  bloco.querySelector(".remover-local").addEventListener("click", () => {
    bloco.remove();
    renumerarLocais(caixa);
  });

  // Endereço é uma informação só: o campo quebra linha para caber na tela, mas
  // Enter não deve virar quebra de linha guardada no Airtable.
  const campoEndereco = bloco.querySelector(".local-endereco");
  const campoCep = bloco.querySelector(".local-cep");
  // CEP sozinho para copiar: sai do endereço completo e acompanha o que se digita nele.
  const atualizarCep = () => { campoCep.value = cepDoEndereco(campoEndereco.value); };
  atualizarCep();
  campoEndereco.addEventListener("input", () => { ajustarAlturaAuto(campoEndereco); atualizarCep(); });
  campoEndereco.addEventListener("keydown", (evento) => {
    if (evento.key === "Enter") evento.preventDefault();
  });
  // Colou ou saiu do campo: tenta separar o endereço sozinho (ver entenderEndereco).
  campoEndereco.addEventListener("paste", () => setTimeout(() => organizarEnderecoDoLocal(bloco), 0));
  campoEndereco.addEventListener("change", () => organizarEnderecoDoLocal(bloco));

  caixa.appendChild(bloco);
  renumerarLocais(caixa);
  ajustarAlturasAuto(bloco);

  // Só puxa o cursor quando foi o usuário que pediu o bloco. Ao limpar o
  // formulário isso roubaria o foco de quem ainda está digitando o CPF/CNPJ.
  if (comFoco) bloco.querySelector(".local-nome").focus();
}

function reiniciarLocais(caixa, lista) {
  caixa.innerHTML = "";
  const itens = lista && lista.length ? lista : [null];
  itens.forEach((dados) => adicionarLocal(caixa, false, dados));
}

// Bloco totalmente em branco não vira registro no Airtable — quem abriu um
// endereço a mais e desistiu não deve gerar lixo na tabela.
function locaisPreenchidos(caixa) {
  return [...caixa.querySelectorAll(".local")]
    .map((bloco) => ({
      id: bloco.dataset.id || "",
      nome: bloco.querySelector(".local-nome").value.trim(),
      endereco: bloco.querySelector(".local-endereco").value.trim(),
      bairroCidade: bloco.querySelector(".local-bairro").value.trim(),
      acesso: bloco.querySelector(".local-acesso").value.trim(),
      status: bloco.querySelector(".local-status").value,
    }))
    // O Status sozinho não conta como "preenchido": todo bloco em branco já
    // nasce com "Ativo" selecionado, então incluí-lo aqui faria um endereço
    // vazio virar registro no Airtable.
    .filter((local) => local.nome || local.endereco || local.bairroCidade || local.acesso);
}

adicionarLocalBotao.addEventListener("click", () => adicionarLocal(locaisBox, true));

// ----- Contatos / solicitantes -----
//
// Cada contato tem duas listas que crescem sem limite: WhatsApps e e-mails.
// No Airtable elas viram um campo só, com um valor por linha — assim nenhuma
// coluna nova precisa ser criada por causa de um cliente que tem dez telefones.

// Com uma linha só, tirar deixaria a lista vazia e o botão sem contexto.
function renumerarCanais(lista) {
  const linhas = lista.querySelectorAll(".canal");
  linhas.forEach((linha) => {
    linha.querySelector(".remover-canal").classList.toggle("hidden", linhas.length < 2);
  });
}

function botaoCopiar(aviso, rotulo) {
  const botao = document.createElement("button");
  botao.type = "button";
  botao.className = "campo-copiar";
  botao.dataset.aviso = aviso;
  botao.title = "Copiar";
  botao.setAttribute("aria-label", rotulo);
  botao.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>';
  return botao;
}

function adicionarCanal(lista, tipo, comFoco, valor) {
  const linha = modeloCanal.content.firstElementChild.cloneNode(true);
  const campo = linha.querySelector(".canal-valor");

  // Teclado do celular já abre no formato certo.
  if (tipo === "whatsapp") {
    campo.placeholder = "+55 (54) 99999-9999";
    campo.inputMode = "tel";
  } else {
    campo.placeholder = "nome@empresa.com.br";
    campo.inputMode = "email";
    // Sugere os e-mails do Cadastro de e-mails.
    campo.setAttribute("list", "lista-emails-cadastrados");
  }

  // O que vem do Airtable já tem o 55; na tela mostro formatado.
  if (valor) campo.value = tipo === "whatsapp" ? formatarTelefone(valor) : valor;

  // Copiar cada WhatsApp/e-mail (pedido do dono, 16/11/2026).
  linha.querySelector(".remover-canal").before(
    botaoCopiar(tipo === "whatsapp" ? "WhatsApp copiado." : "E-mail copiado.", tipo === "whatsapp" ? "Copiar WhatsApp" : "Copiar e-mail")
  );

  linha.querySelector(".remover-canal").addEventListener("click", () => {
    linha.remove();
    renumerarCanais(lista);
  });

  lista.appendChild(linha);
  renumerarCanais(lista);
  if (comFoco) campo.focus();
}

function preencherCanais(lista, tipo, valores) {
  lista.innerHTML = "";
  const itens = valores && valores.length ? valores : [""];
  itens.forEach((valor) => adicionarCanal(lista, tipo, false, valor));
}

function valoresDosCanais(lista) {
  // A mesma lista serve para WhatsApp e e-mail; quem diz qual é dos dois é o
  // container. Esta função é usada tanto no Adicionar quanto no detalhe da
  // Consulta, então padronizar aqui cobre as duas telas de uma vez.
  const ehWhatsapp = lista.classList.contains("contato-whatsapps");

  return [...lista.querySelectorAll(".canal-valor")]
    .map((campo) => {
      const valor = campo.value.trim();
      return ehWhatsapp ? normalizarTelefone(valor) : valor;
    })
    .filter(Boolean);
}

function renumerarContatos(caixa) {
  const blocos = caixa.querySelectorAll(".contato");
  blocos.forEach((bloco, i) => {
    bloco.querySelector(".contato-titulo").textContent =
      blocos.length > 1 ? `Contato ${i + 1}` : "Contato";
    bloco.querySelector(".remover-contato").classList.toggle("hidden", blocos.length < 2);
  });
}

// Põe no bloco os dados de um contato (o que já é do cliente, ou um escolhido
// entre os salvos). Com `id`, o Salvar do cliente liga este contato em vez de
// criar outro igual.
function preencherBlocoContato(bloco, dados) {
  if (dados.id) bloco.dataset.id = dados.id;
  bloco.querySelector(".contato-nome").value = dados.nome || "";
  // Função escrita no Cadastro de contatos pode não estar nesta lista fixa:
  // sem a opção, o select ficaria em branco e o próximo Salvar apagaria a
  // função do contato.
  const cargo = bloco.querySelector(".contato-cargo");
  if (dados.cargo && ![...cargo.options].some((opcao) => opcao.value === dados.cargo)) {
    cargo.add(new Option(dados.cargo, dados.cargo));
  }
  cargo.value = dados.cargo || "";
  bloco.querySelector(".contato-obs").value = dados.observacoes || "";
  bloco.querySelector(".contato-status").value = dados.status || "Ativo";
  // Cada contato já nasce com uma linha de cada, senão o campo fica invisível.
  preencherCanais(bloco.querySelector(".contato-whatsapps"), "whatsapp", dados.whatsapps);
  preencherCanais(bloco.querySelector(".contato-emails"), "email", dados.emails);
  mostrarEmpresasDoBloco(bloco);
}

// "Empresas: …" embaixo do nome do bloco: onde a pessoa trabalha, do Cadastro
// de contatos (pelo id do bloco). Só leitura; muda-se lá.
function mostrarEmpresasDoBloco(bloco) {
  const info = bloco.querySelector(".contato-empresas-info");
  const salvo = bloco.dataset.id ? contatosCadastrados.find((c) => c.id === bloco.dataset.id) : null;
  const empresas = salvo ? salvo.empresas : [];
  info.textContent = empresas.length ? `Empresas: ${empresas.join(", ")}` : "";
  info.classList.toggle("hidden", !empresas.length);
}

// Os blocos de contato de uma caixa, depois de a lista de contatos salvos chegar.
function mostrarEmpresasDosBlocos(caixa) {
  buscarContatosSalvos().then(() => caixa.querySelectorAll(".contato").forEach(mostrarEmpresasDoBloco));
}

// Contato do Cadastro de contatos no formato dos blocos do cliente.
function contatoSalvoParaBloco(c) {
  return { id: c.id, nome: c.nome, cargo: c.funcao, whatsapps: c.telefones, emails: c.emails, observacoes: c.observacoes, status: c.status };
}

// Nome do bloco de contato do cliente: sugere os contatos salvos (com função
// e telefone, pra separar homônimos) e, ao escolher, preenche tudo e liga o
// bloco a ele. Nome que não está salvo ganha a pergunta "Adicionar novo
// cadastro de contato?", que abre o cadastro completo por cima.
function ligarNomeDoContato(bloco, caixa) {
  const nome = bloco.querySelector(".contato-nome");
  const listaEl = bloco.querySelector(".sugestao-lista");
  const pergunta = bloco.querySelector(".contato-novo-pergunta");
  let perguntaFechada = false;

  function escolher(c) {
    preencherBlocoContato(bloco, contatoSalvoParaBloco(c));
    pergunta.classList.add("hidden");
    ajustarAlturasAuto(bloco);
  }

  function atualizarPergunta() {
    const termo = normalizarTexto(nome.value);
    const salvo = contatosCadastrados.some((c) => normalizarTexto(c.nome) === termo);
    // Bloco ligado a um contato (o que já era do cliente ou um escolhido):
    // mudar o nome ali é corrigir o nome dele, não um contato novo.
    const mostrar = !perguntaFechada && !bloco.dataset.id && termo.length >= 2 && contatosCarregados && !salvo;
    pergunta.classList.toggle("hidden", !mostrar);
  }

  ligarSugestoesContato(nome, listaEl, (termo) => {
    // Os que já estão noutro bloco deste cliente não aparecem de novo.
    const usados = [...caixa.querySelectorAll(".contato")].filter((b) => b !== bloco).map((b) => b.dataset.id).filter(Boolean);
    return contatosCadastrados
      .filter((c) => !usados.includes(c.id) && c.id !== bloco.dataset.id)
      .filter((c) => !termo || normalizarTexto(c.nome).includes(termo))
      .map((c) => ({
        rotulo: c.nome || "Contato sem nome",
        detalhe: [c.funcao, resumirNomes(c.empresas), c.telefones[0] ? formatarTelefone(c.telefones[0]) : ""].filter(Boolean).join(" · "),
        valor: c,
      }));
  }, escolher);

  // A lista de contatos salvos vem do servidor na primeira vez que o campo é usado.
  nome.addEventListener("focus", () => {
    if (contatosCarregados) return;
    buscarContatosSalvos().then(() => {
      if (document.activeElement === nome) nome.dispatchEvent(new Event("input"));
      atualizarPergunta();
    });
  });
  nome.addEventListener("input", atualizarPergunta);

  pergunta.querySelector(".contato-novo-fechar").addEventListener("click", () => {
    perguntaFechada = true;
    pergunta.classList.add("hidden");
  });
  pergunta.querySelector(".contato-novo-sim").addEventListener("click", async () => {
    const salvo = await abrirCadastroContatoSobreposto(nome.value.trim());
    if (!salvo) return;
    escolher(salvo);
    // Editando um cliente que já existe (28/11/2026, dono): o contato novo já fica ligado a ele, sem esperar o Salvar.
    // No cadastro de cliente novo ele liga quando o cliente for salvo (antes disso o cliente ainda não existe).
    const clienteId = caixa && caixa.dataset ? caixa.dataset.clienteId : "";
    if (!clienteId || !salvo.id) return;
    try {
      const r = await pedirAoN8n("contatos", { acao: "vincularCliente", id: salvo.id, clienteId });
      if (r && r.ok) { contatosCarregados = false; mostrarToast("Contato criado e já ligado a este cliente."); }
      else mostrarToast((r && r.mensagem) || "O contato foi criado, mas não consegui ligar ao cliente: salve o cliente para ligar.", null, "erro");
    } catch (err) {
      mostrarToast("O contato foi criado, mas não consegui ligar ao cliente agora: salve o cliente para ligar.", null, "erro");
    }
  });
}

function adicionarContato(caixa, comFoco, dados) {
  const bloco = modeloContato.content.firstElementChild.cloneNode(true);
  const whatsapps = bloco.querySelector(".contato-whatsapps");
  const emails = bloco.querySelector(".contato-emails");

  if (dados) preencherBlocoContato(bloco, dados);
  else {
    preencherCanais(whatsapps, "whatsapp");
    preencherCanais(emails, "email");
  }

  ligarNomeDoContato(bloco, caixa);

  bloco.querySelector(".adicionar-whatsapp")
    .addEventListener("click", () => adicionarCanal(whatsapps, "whatsapp", true));
  bloco.querySelector(".adicionar-email")
    .addEventListener("click", () => adicionarCanal(emails, "email", true));

  bloco.querySelector(".remover-contato").addEventListener("click", () => {
    bloco.remove();
    renumerarContatos(caixa);
  });

  caixa.appendChild(bloco);
  renumerarContatos(caixa);
  if (comFoco) bloco.querySelector(".contato-nome").focus();
}

function reiniciarContatos(caixa, lista) {
  caixa.innerHTML = "";
  const itens = lista && lista.length ? lista : [null];
  itens.forEach((dados) => adicionarContato(caixa, false, dados));
}

function contatosPreenchidos(caixa) {
  return [...caixa.querySelectorAll(".contato")]
    .map((bloco) => ({
      id: bloco.dataset.id || "",
      nome: bloco.querySelector(".contato-nome").value.trim(),
      cargo: bloco.querySelector(".contato-cargo").value,
      whatsapps: valoresDosCanais(bloco.querySelector(".contato-whatsapps")),
      emails: valoresDosCanais(bloco.querySelector(".contato-emails")),
      observacoes: bloco.querySelector(".contato-obs").value.trim(),
      status: bloco.querySelector(".contato-status").value,
    }))
    .filter((c) => c.nome || c.whatsapps.length || c.emails.length || c.observacoes);
}

adicionarContatoBotao.addEventListener("click", () => adicionarContato(contatosBox, true));

// "Contatos" no detalhe do cliente (Consultar) é um botão: abre a busca nos
// contatos salvos no Cadastro de contatos. Tocar num contato o liga a este
// cliente; os que já são dele ficam no topo, com "Tirar" (dois toques), que só
// desfaz o vínculo -- o contato continua no Cadastro de contatos. Grava na hora
// pelo fluxo "App - Contatos" e chama `recarregar(mensagem)`.
function ligarEscolhaDeContatos(bloco, clienteId, recarregar) {
  const botao = bloco.querySelector(".d-contatos-botao");
  const painel = bloco.querySelector(".d-contatos-escolha");
  const busca = bloco.querySelector(".d-contatos-busca");
  const status = bloco.querySelector(".d-contatos-escolha-status");
  const lista = bloco.querySelector(".d-contatos-opcoes");
  const pergunta = bloco.querySelector(".d-contatos-escolha .contato-novo-pergunta");
  let salvos = [];
  let ocupado = false;
  let perguntaFechada = false;

  // Nome que não está salvo: "Adicionar novo cadastro de contato?". O Sim abre
  // o cadastro completo por cima e, salvo, já liga o contato a este cliente.
  pergunta.querySelector(".contato-novo-fechar").addEventListener("click", () => {
    perguntaFechada = true;
    pergunta.classList.add("hidden");
  });
  pergunta.querySelector(".contato-novo-sim").addEventListener("click", async () => {
    const salvo = await abrirCadastroContatoSobreposto(busca.value.trim());
    if (salvo) gravar("vincularCliente", salvo);
  });

  function mostrarStatus(tipo, mensagem) {
    status.textContent = mensagem;
    status.className = `d-contatos-escolha-status doc-hint ${tipo}`;
  }

  async function gravar(acao, contato) {
    if (ocupado) return;
    ocupado = true;
    lista.querySelectorAll("button").forEach((b) => (b.disabled = true));
    mostrarStatus("neutral", acao === "vincularCliente" ? "Adicionando..." : "Tirando...");
    try {
      const resposta = await pedirAoN8n("contatos", { acao, id: contato.id, clienteId });
      if (!resposta || !resposta.ok) {
        mostrarStatus("error", (resposta && resposta.mensagem) || "Não consegui gravar.");
        desenhar();
        return;
      }
      // A tela de contatos e a lista de clientes mostram esses vínculos: buscam de novo.
      contatosCarregados = false;
      listaCarregada = false;
      await recarregar(acao === "vincularCliente"
        ? `${contato.nome || "Contato"} agora é contato deste cliente.`
        : `${contato.nome || "Contato"} saiu deste cliente (continua no Cadastro de contatos).`);
    } catch (err) {
      mostrarStatus("error", "Não foi possível falar com o n8n.");
      desenhar();
    } finally {
      ocupado = false;
    }
  }

  function desenhar() {
    const termo = normalizarTexto(busca.value);
    const digitos = busca.value.replace(/\D/g, "");
    const achados = salvos.filter((c) => {
      if (!termo) return true;
      const texto = normalizarTexto([c.nome, c.funcao, ...c.empresas, ...c.emails].join(" "));
      return texto.includes(termo) || (digitos.length >= 3 && c.telefones.some((t) => t.includes(digitos)));
    });
    // Os que já são deste cliente primeiro; depois em ordem de nome.
    const ehDeste = (c) => (c.clienteIds || []).includes(clienteId);
    achados.sort((a, b) => Number(ehDeste(b)) - Number(ehDeste(a)) || (a.nome || "").localeCompare(b.nome || "", "pt-BR"));
    const nomeSalvo = salvos.some((c) => normalizarTexto(c.nome) === termo);
    pergunta.classList.toggle("hidden", perguntaFechada || termo.length < 2 || nomeSalvo);

    lista.innerHTML = "";
    if (!salvos.length) mostrarStatus("neutral", "Nenhum contato salvo ainda. Cadastre em Cadastro > Cadastro de contatos.");
    else if (!achados.length) mostrarStatus("neutral", "Nenhum contato salvo com essa busca.");
    else mostrarStatus("", "");

    achados.forEach((c) => {
      const deste = ehDeste(c);
      const item = document.createElement("li");
      item.className = `d-contato-opcao${deste ? " ligado" : ""}`;
      const texto = document.createElement("span");
      texto.className = "d-contato-opcao-texto";
      const nome = document.createElement("span");
      nome.className = "d-contato-opcao-nome";
      nome.textContent = c.nome || "Contato sem nome";
      const detalhe = document.createElement("span");
      detalhe.className = "d-contato-opcao-detalhe";
      detalhe.textContent = [deste ? "Já é contato deste cliente" : "", c.funcao, resumirNomes(c.empresas),
        c.telefones[0] ? formatarTelefone(c.telefones[0]) : ""].filter(Boolean).join(" · ");
      texto.append(nome, detalhe);

      const acao = document.createElement("button");
      acao.type = "button";
      if (deste) {
        acao.className = "d-contato-tirar";
        acao.textContent = "Tirar";
        acao.addEventListener("click", () => {
          if (!acao.classList.contains("confirmando")) {
            acao.classList.add("confirmando");
            acao.textContent = "Tirar deste cliente?";
            return;
          }
          gravar("desvincularCliente", c);
        });
      } else {
        acao.className = "d-contato-adicionar";
        acao.textContent = "Adicionar";
        acao.addEventListener("click", () => gravar("vincularCliente", c));
      }
      item.append(texto, acao);
      lista.appendChild(item);
    });
  }

  async function abrir() {
    painel.classList.remove("hidden");
    botao.setAttribute("aria-expanded", "true");
    busca.value = "";
    lista.innerHTML = "";
    perguntaFechada = false;
    pergunta.classList.add("hidden");
    mostrarStatus("neutral", "Carregando os contatos salvos...");
    busca.focus();
    try {
      const dados = await pedirAoN8n("contatos", { acao: "listar" });
      if (!dados || !dados.ok) {
        mostrarStatus("error", (dados && dados.mensagem) || "Não consegui carregar os contatos.");
        return;
      }
      salvos = dados.contatos || [];
      desenhar();
    } catch (err) {
      mostrarStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
    }
  }

  function fechar() {
    painel.classList.add("hidden");
    botao.setAttribute("aria-expanded", "false");
  }

  botao.addEventListener("click", () => (painel.classList.contains("hidden") ? abrir() : fechar()));
  busca.addEventListener("input", desenhar);

  return {
    travar(travado) {
      botao.disabled = travado;
      botao.title = travado ? "Salve ou cancele a edição para escolher contatos salvos" : "Escolher entre os contatos salvos";
      if (travado) fechar();
    },
  };
}

// Trava ou destrava um pedaço da tela inteiro. Em modo leitura os botões somem
// pelo CSS, em vez de esconder um por um — assim a renumeração não briga com
// a visibilidade quando o bloco volta a ser editável.
function travarBlocos(caixa, travado) {
  caixa.classList.toggle("somente-leitura", travado);
  caixa.querySelectorAll("input, select, textarea").forEach((campo) => {
    campo.disabled = travado;
  });
  marcarVaziosNaLeitura(caixa.querySelectorAll("input, select, textarea"), travado);
  // Campo travado perde o espaçamento lateral (o CSS o zera para parecer
  // texto), então a linha passa a quebrar em outro ponto e a altura muda.
  ajustarAlturasAuto(caixa);
}

// Qual campo a pessoa tocou num bloco travado. Campo travado não recebe clique
// (o CSS deixa o toque passar para o bloco), então vale o nome do campo tocado
// ou, fora dele, o campo mais perto do toque (a distância na vertical pesa mais).
function campoNoPonto(zona, alvo, x, y) {
  const ehCampo = (el) => el.matches("input:not([type='hidden']), select, textarea");
  if (alvo.tagName === "LABEL") {
    for (let el = alvo.nextElementSibling; el; el = el.nextElementSibling) {
      if (ehCampo(el)) return el;
      const dentro = el.querySelector("input:not([type='hidden']), select, textarea");
      if (dentro) return dentro;
    }
  }
  let melhor = null;
  let menor = Infinity;
  zona.querySelectorAll("input:not([type='hidden']), select, textarea").forEach((campo) => {
    const r = campo.getBoundingClientRect();
    if (!r.width && !r.height) return; // escondido
    const distancia = 3 * Math.max(r.top - y, 0, y - r.bottom) + Math.max(r.left - x, 0, x - r.right);
    if (distancia < menor) {
      menor = distancia;
      melhor = campo;
    }
  });
  return melhor;
}

// Altura da barra do topo: o que fica preso no alto ao rolar (a barra
// Salvar/Cancelar do cadastro em edição) para logo abaixo dela.
function medirTopo() {
  const topo = document.querySelector(".topbar");
  if (topo && topo.offsetHeight) document.documentElement.style.setProperty("--altura-topo", `${topo.offsetHeight}px`);
}
window.addEventListener("resize", medirTopo);

// Retrato dos campos do cadastro aberto. Comparado com o de quando a edição
// começou, diz se há mesmo o que perder: tocar num campo só para olhar já
// destrava a edição, e isso sozinho não deve virar aviso ao sair da tela.
function fotoDoDetalhe(bloco) {
  return [...bloco.querySelectorAll("input, select, textarea")]
    .filter((campo) => !campo.closest(".d-contatos-escolha"))
    .map((campo) => campo.value).join("␞")
    + `|${bloco.querySelectorAll(".local").length}|${bloco.querySelectorAll(".contato").length}`;
}

// ----- Consulta ao n8n: já existe? e dados da Receita -----

let documentoAtual = "";

function limparFormulario() {
  [razaoSocialInput, nomeFantasiaInput, emailsInput, whatsappCnpjInput, administradoraInput,
   empresaSindicosInput, observacoesInput].forEach((campo) => (campo.value = ""));
  pintarChave(chaveExigenciaNovo, true);
  // Cliente novo começa no CNPJ 1 (o de sempre); trocar é um toque.
  grupoAtendidoPor.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === "CNPJ 1"));
  // Cliente novo começa sem gerar boleto (pedido do dono, 18/11/2026).
  pintarChave(chaveBoletoNovo, false);
  reiniciarLocais(locaisBox);
  reiniciarContatos(contatosBox);
  desarmarCancelamento();
  salvarStatus.className = "status";
  campoAdmNovoCliente.atualizar();
  campoSindNovoCliente.atualizar();
  emailsFinNovoCliente.atualizar();
}

async function consultarDocumento(digitos) {
  documentoAtual = digitos;
  limparFormulario();
  // O clique em "Tentar de novo" cai aqui direto, sem passar por
  // avaliarDocumento — então o botão precisa sumir por conta própria.
  tentarReceitaBotao.classList.add("hidden");
  mostrarDica("neutral", "Consultando...");

  try {
    const resposta = await fetchN8n("consultar-documento", { documento: digitos });

    const dados = await resposta.json().catch(() => null);

    // O campo pode ter mudado enquanto a consulta acontecia.
    if (documentoAtual !== digitos) return;

    if (!dados || !dados.ok) {
      mostrarDica("error", (dados && dados.mensagem) || "Não consegui consultar. Tente de novo.");
      return;
    }

    if (dados.jaExiste) {
      const nome = dados.entidade && dados.entidade.nome;
      avisoExiste.textContent = nome
        ? `Já cadastrado como "${nome}".`
        : "Esse CPF/CNPJ já está cadastrado.";
      avisoExiste.classList.remove("hidden");
      mostrarDica("neutral", "");
      return;
    }

    // O endereço da Receita vira o primeiro bloco, já preenchido. Continua
    // dando para apagá-lo ou acrescentar outros normalmente.
    if (dados.endereco) reiniciarLocais(locaisBox, [dados.endereco]);

    if (dados.receita) {
      razaoSocialInput.value = dados.receita.razaoSocial || "";
      nomeFantasiaInput.value = dados.receita.nomeFantasia || "";
      emailsInput.value = dados.receita.email || "";
      emailsFinNovoCliente.atualizar();
      whatsappCnpjInput.value = formatarTelefone(dados.receita.telefone);
      mostrarDica("ok", "Dados encontrados na Receita — confira antes de salvar.");
    } else if (dados.avisoReceita) {
      // A Receita não preencheu e o n8n explicou por quê. Só ofereço tentar de
      // novo quando insistir resolve (excesso de consultas) — num CNPJ que não
      // existe, o botão só criaria esperança à toa.
      mostrarDica("aviso", dados.avisoReceita);
      tentarReceitaBotao.classList.toggle("hidden", !dados.podeTentarDeNovo);
    } else {
      mostrarDica("ok", digitos.length === 11 ? "CPF válido · Pessoa Física" : "CNPJ válido");
    }

    formEntidade.classList.remove("hidden");
    semDocumentoBotao.classList.add("hidden");
    // O endereço da Receita foi preenchido com o formulário ainda escondido.
    ajustarAlturasAuto(locaisBox);
  } catch (err) {
    if (documentoAtual !== digitos) return;
    mostrarDica("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
  }
}

tentarReceitaBotao.addEventListener("click", () => consultarDocumento(documentoAtual));

// ----- Salvar a entidade -----

// Cancelar pede dois cliques, como o Excluir: o cadastro costuma ter bastante
// coisa digitada, e um toque sem querer apagaria tudo.
function desarmarCancelamento() {
  cancelarCadastroBotao.classList.remove("confirmando");
  cancelarCadastroBotao.textContent = "Cancelar";
}

cancelarCadastroBotao.addEventListener("click", () => {
  if (!cancelarCadastroBotao.classList.contains("confirmando")) {
    cancelarCadastroBotao.classList.add("confirmando");
    cancelarCadastroBotao.textContent = "Confirmar cancelamento";
    salvarStatus.textContent = "Isto apaga o que você digitou. Clique de novo para confirmar.";
    salvarStatus.className = "status show error";
    return;
  }

  descartarCadastroNovo();
});

// Joga fora o cliente novo que estava sendo preenchido (Cancelar, ou "Não
// salvar" na pergunta ao sair).
function descartarCadastroNovo() {
  limparFormulario();
  esconderFormulario();
  documentoInput.value = "";
  documentoAtual = "";
  semDocumento = false;
  tipoCnpjBox.classList.add("hidden");
  mostrarDica("neutral", "");
}

formEntidade.addEventListener("submit", async (event) => {
  event.preventDefault();
  desarmarCancelamento();

  const tipo =
    semDocumento || documentoAtual.length === 11 ? "CPF - Pessoa Física" : escolhaDoGrupo(grupoTipo);

  if (!tipo) {
    salvarStatus.textContent = "Escolha se é condomínio ou empresa.";
    salvarStatus.className = "status show error";
    return;
  }

  salvarBotao.disabled = true;
  salvarStatus.textContent = "Salvando...";
  salvarStatus.className = "status show loading";

  try {
    const resposta = await fetchN8n("salvar-entidade", {
      documento: documentoAtual,
      tipo,
      razaoSocial: razaoSocialInput.value.trim(),
      nomeFantasia: nomeFantasiaInput.value.trim(),
      exigenciaFiscal: chaveLigada(chaveExigenciaNovo) ? "Exige Nota Fiscal" : "Apenas Recibo",
      atendidoPor: escolhaDoGrupo(grupoAtendidoPor) || "CNPJ 1",
      geraBoleto: chaveLigada(chaveBoletoNovo) ? "sim" : "nao",
      emails: emailsInput.value.trim(),
      whatsappCnpj: normalizarTelefone(whatsappCnpjInput.value),
      administradora: administradoraInput.value.trim(),
      empresaSindicos: empresaSindicosInput.value.trim(),
      status: escolhaDoGrupo(grupoStatus),
      observacoes: observacoesInput.value.trim(),
      // Vai como texto JSON dentro de um campo só, para o envio continuar
      // sendo um formulário simples (sem a verificação extra do navegador).
      locais: JSON.stringify(locaisPreenchidos(locaisBox)),
      contatos: JSON.stringify(contatosPreenchidos(contatosBox)),
    });

    const dados = await resposta.json().catch(() => null);

    if (dados && dados.ok) {
      salvarStatus.textContent = dados.mensagem || "Cadastro salvo!";
      salvarStatus.className = /Atenção:/.test(dados.mensagem || "") ? "status show error" : "status show ok";
      // Contatos novos ou ligados agora: as sugestões e a tela de contatos buscam de novo.
      contatosCarregados = false;
      // O cliente novo já aparece no resto do sistema (Chamados, Documentos, Notas...), sem "Atualizar".
      cadastrosMudaram({ redesenhar: true });
      // Veio do "Virar cliente" de um PIX avulso (28/11/2026): os avulsos dele passam para este cadastro.
      if (cobVirarPendente) {
        const v = cobVirarPendente;
        cobVirarPendente = null;
        pedirAoN8n("cobrancas", { acao: "ligar-avulsos", documento: documentoAtual || v.documento, nome: razaoSocialInput.value.trim() || v.nome })
          .then((r) => { if (r && r.ok && r.ligados) mostrarToast(r.mensagem); }).catch(() => {});
      }
      formEntidade.classList.add("hidden");
      documentoInput.value = "";
      documentoAtual = "";
      semDocumento = false;
      tipoCnpjBox.classList.add("hidden");
      semDocumentoBotao.classList.remove("hidden");
      mostrarDica("neutral", "");
    } else {
      salvarStatus.textContent = (dados && dados.mensagem) || "Não consegui salvar. Tente de novo.";
      salvarStatus.className = "status show error";
    }
  } catch (err) {
    salvarStatus.textContent = "Não foi possível falar com o n8n. Ele está ligado?";
    salvarStatus.className = "status show error";
  } finally {
    salvarBotao.disabled = false;
  }
});
