// Documentos > PDFs: recibo, orçamento, laudo e comunicado, com a prévia ao lado.

// ----- Documentos (PDF) -----
//
// Os 4 PDFs padrão (orçamento, recibo, comunicado, laudo) gerados no próprio
// aparelho, sem passar pelo servidor: funciona no celular e até sem internet.
// O desenho mora em pdf-documentos.js (cópia fiel do gerador em Python da
// skill "pdf-solucoes-rapidas"); aqui fica só o formulário. O jsPDF (pesado)
// e as duas logos só carregam quando a aba é aberta.

const docTipoGrupo = document.getElementById("doc-tipo");
const formDocumento = document.getElementById("form-documento");
const docClienteBusca = document.getElementById("doc-cliente-busca");
const docClienteStatus = document.getElementById("doc-cliente-status");
const docEnderecoRotulo = document.getElementById("doc-endereco-rotulo");
const docDataRotulo = document.getElementById("doc-data-rotulo");
const docResponsavelAjuda = document.getElementById("doc-responsavel-ajuda");
const docItens = document.getElementById("doc-itens");
const docTotal = document.getElementById("doc-total");
const docGerar = document.getElementById("doc-gerar");
const docStatus = document.getElementById("doc-status");
const modeloDocItem = document.getElementById("modelo-doc-item");
const docCampos = {
  referente: document.getElementById("doc-referente"),
  cliente: document.getElementById("doc-cliente"),
  edificio: document.getElementById("doc-edificio"),
  cnpjCliente: document.getElementById("doc-cnpj-cliente"),
  caixa: document.getElementById("doc-caixa"),
  solicitante: document.getElementById("doc-solicitante"),
  endereco: document.getElementById("doc-endereco"),
  data: document.getElementById("doc-data"),
  valor: document.getElementById("doc-valor"),
  validade: document.getElementById("doc-validade"),
  semValidade: document.getElementById("doc-sem-validade"),
  condicoes: document.getElementById("doc-condicoes"),
  obs: document.getElementById("doc-obs"),
  responsavel: document.getElementById("doc-responsavel"),
};
const RESPONSAVEL_PADRAO = DocumentosPdf.RESPONSAVEL_PADRAO;

// Endereços e contatos do cliente puxado do cadastro: viram sugestão nos
// campos, caso ele tenha mais de um.
let docEnderecosCliente = [];
let docContatosCliente = [];
// Cliente do cadastro escolhido na busca (13/11/2026): é para a pasta dele que a cópia do PDF vai. Se o nome
// do cliente for trocado à mão depois, o vínculo cai (não pode guardar o PDF na pasta errada).
let docClienteId = "";
let docClienteNomePuxado = "";

function mostrarDocStatus(tipo, mensagem) {
  docStatus.textContent = mensagem;
  docStatus.className = mensagem ? `status show ${tipo}` : "status";
}

function tipoDocumento() {
  return escolhaDoGrupo(docTipoGrupo);
}

function hojeParaCampoData() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Nome vindo da Receita em maiúsculas ("CONDOMINIO RESIDENCIAL BELLA CITTA")
// fica com cara de documento: "Condominio Residencial Bella Citta".
function nomeComIniciais(nome) {
  const texto = String(nome || "").trim();
  if (!texto || texto !== texto.toUpperCase()) return texto;
  const pequenas = ["de", "da", "do", "das", "dos", "e", "di"];
  return texto.toLowerCase().split(/\s+/)
    .map((p, i) => (i > 0 && pequenas.includes(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(" ");
}

// No laudo o modelo já escreve "no Edifício ...": o nome vai sem o prefixo.
function nomeDoEdificio(nome) {
  let texto = String(nome || "").trim();
  const prefixo = /^(condom[ií]nio|residencial|edif[ií]cio|ed\.)\s+/i;
  while (prefixo.test(texto)) texto = texto.replace(prefixo, "");
  return texto;
}

// Laudo para edifício ou para empresa (16/11/2026): muda só o rótulo e a ajuda do campo do nome; no PDF,
// "no Edifício X" vira "na empresa X".
const docLaudoLocal = document.getElementById("doc-laudo-local");
function laudoParaEmpresa() {
  return escolhaDoGrupo(docLaudoLocal) === "empresa";
}
function atualizarLaudoLocal() {
  const empresa = laudoParaEmpresa();
  document.getElementById("doc-edificio-rotulo").textContent = empresa ? "Nome da empresa" : "Nome do edifício";
  document.getElementById("doc-edificio-ajuda").textContent = empresa
    ? 'No laudo vira "na empresa Nome da Empresa S/A".'
    : 'Sem "Residencial": no laudo vira "no Edifício Jardim das Flores".';
  docCampos.edificio.placeholder = empresa ? "Ex: Empresa Exemplo S/A" : "Ex: Jardim das Flores";
  document.getElementById("doc-caixa-bloco").classList.toggle("hidden", !empresa);
}
function escolherLaudoLocal(valor) {
  docLaudoLocal.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === valor));
  atualizarLaudoLocal();
}
configurarGrupo(docLaudoLocal, atualizarLaudoLocal);
docCampos.cnpjCliente.addEventListener("input", () => {
  const d = docCampos.cnpjCliente.value.replace(/\D/g, "").slice(0, 14);
  docCampos.cnpjCliente.value = d.length === 14 ? formatarCNPJ(d) : d;
});

function mostrarCamposDoTipo() {
  const tipo = tipoDocumento();
  docAtualizarTaxa();
  formDocumento.querySelectorAll("[data-tipos]").forEach((bloco) => {
    bloco.classList.toggle("hidden", !bloco.dataset.tipos.split(" ").includes(tipo));
  });
  docEnderecoRotulo.textContent = tipo === "recibo" ? "Endereço do serviço prestado" : "Endereço";
  docDataRotulo.textContent = tipo === "comunicado" ? "Data da limpeza (dia sem água)" : tipo === "laudo" ? "Data da limpeza" : "Data";
  // Comunicado e laudo sempre têm responsável (padrão: Cirlei). No orçamento
  // ele é opcional e só sai no PDF se preenchido, então o padrão não vem junto.
  const opcional = tipo === "orcamento";
  const valor = docCampos.responsavel.value.trim();
  if (opcional && valor === RESPONSAVEL_PADRAO) docCampos.responsavel.value = "";
  if (!opcional && !valor) docCampos.responsavel.value = RESPONSAVEL_PADRAO;
  docCampos.responsavel.placeholder = opcional ? "Opcional" : "";
  docResponsavelAjuda.classList.toggle("hidden", !opcional);
  mostrarDocStatus("", "");
  ajustarAlturasAuto(formDocumento);
}

// ---- itens do orçamento ----

function quantidadeDoItem(campo) {
  const texto = campo.value.trim();
  const numero = texto ? DocumentosPdf.paraNumero(texto) : 1;
  return Number.isFinite(numero) && numero > 0 ? numero : 0;
}

function itensDoDocumento() {
  return [...docItens.querySelectorAll(".doc-item")].map((linha) => ({
    desc: linha.querySelector(".doc-item-desc").value.trim().replace(/\s+/g, " "),
    qtd: quantidadeDoItem(linha.querySelector(".doc-item-qtd")),
    unit: valorDoCampo(linha.querySelector(".doc-item-unit")),
  })).filter((item) => item.desc || item.unit);
}

function atualizarTotalDocumento() {
  docItens.querySelectorAll(".doc-item").forEach((linha) => {
    const qtd = quantidadeDoItem(linha.querySelector(".doc-item-qtd"));
    const unit = valorDoCampo(linha.querySelector(".doc-item-unit"));
    linha.querySelector(".doc-item-total").textContent = unit ? DocumentosPdf.reais(qtd * unit) : "";
  });
  const total = itensDoDocumento().reduce((soma, item) => soma + item.qtd * item.unit, 0);
  docTotal.textContent = `Total geral: ${DocumentosPdf.reais(total)}`;
}

// Com um item só, tirar deixaria a lista vazia e sem pista do que fazer.
function renumerarItensDocumento() {
  const linhas = docItens.querySelectorAll(".doc-item");
  linhas.forEach((linha) => linha.querySelector(".doc-item-tirar").classList.toggle("hidden", linhas.length < 2));
}

function adicionarItemDocumento(comFoco) {
  const linha = modeloDocItem.content.firstElementChild.cloneNode(true);
  const desc = linha.querySelector(".doc-item-desc");
  const qtd = linha.querySelector(".doc-item-qtd");
  const unit = linha.querySelector(".doc-item-unit");
  ligarMascaraDinheiro(unit);
  // A descrição quebra sozinha no PDF: Enter aqui viraria quebra perdida.
  desc.addEventListener("keydown", (evento) => {
    if (evento.key === "Enter") evento.preventDefault();
  });
  desc.addEventListener("input", () => ajustarAlturaAuto(desc));
  qtd.addEventListener("input", () => {
    qtd.value = qtd.value.replace(/[^\d,]/g, "");
  });
  [desc, qtd, unit].forEach((campo) => campo.addEventListener("input", atualizarTotalDocumento));
  linha.querySelector(".doc-item-tirar").addEventListener("click", () => {
    linha.remove();
    renumerarItensDocumento();
    atualizarTotalDocumento();
  });
  docItens.appendChild(linha);
  renumerarItensDocumento();
  ajustarAlturaAuto(desc);
  if (comFoco) desc.focus();
}

document.getElementById("doc-adicionar-item").addEventListener("click", () => adicionarItemDocumento(true));

// ---- puxar dados de um cliente do cadastro ----

// Endereço da Receita vem em maiúsculas: fica com iniciais, mas "CEP" e a
// sigla do estado ("SC") continuam em maiúsculas.
function enderecoComIniciais(texto) {
  const valor = String(texto || "").trim();
  if (!valor || valor !== valor.toUpperCase()) return valor;
  const UFS = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR",
    "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"];
  const pequenas = ["de", "da", "do", "das", "dos", "e"];
  return valor.replace(/[A-ZÀ-Ý]+/g, (palavra, posicao) => {
    if (palavra === "CEP" || UFS.includes(palavra)) return palavra;
    const minuscula = palavra.toLowerCase();
    if (posicao > 0 && pequenas.includes(minuscula)) return minuscula;
    return minuscula.charAt(0).toUpperCase() + minuscula.slice(1);
  });
}

function enderecoDoLocal(local) {
  return enderecoComIniciais([local.endereco, local.bairroCidade].map((parte) => String(parte || "").trim()).filter(Boolean).join(" - "));
}

async function puxarClienteNoDocumento(id) {
  const cliente = cadastros.find((c) => c.id === id);
  if (!cliente) return;
  const nome = nomeComIniciais(cliente.nomeFantasia || cliente.razaoSocial);
  // O campo Cliente leva a razão social, não o nome fantasia (09/12/2026, dono); sem razão social, cai no fantasia.
  const nomeCliente = nomeComIniciais(cliente.razaoSocial || cliente.nomeFantasia);
  docCampos.cliente.value = nomeCliente;
  docClienteId = id;
  docClienteNomePuxado = nomeCliente;
  // Laudo: cliente "CNPJ - Empresa" vira laudo de empresa, com a razão social; os outros, edifício. O CNPJ do
  // cliente (só CNPJ, nunca CPF) já vem preenchido. Dá para trocar tudo à mão depois.
  const ehEmpresa = cliente.tipo === "CNPJ - Empresa";
  escolherLaudoLocal(ehEmpresa ? "empresa" : "edificio");
  docCampos.edificio.value = ehEmpresa ? nomeComIniciais(cliente.razaoSocial || cliente.nomeFantasia) : nomeDoEdificio(nome);
  const docDigitos = String(cliente.documento || "").replace(/\D/g, "");
  docCampos.cnpjCliente.value = docDigitos.length === 14 ? formatarCNPJ(docDigitos) : "";
  // O documento sai pelo CNPJ que atende o cliente (sem troca à mão desde 19/11/2026).
  atualizarEmissorDoDocumento();
  docClienteBusca.value = "";
  docClienteStatus.textContent = `Buscando endereço e contatos de ${nome}...`;
  try {
    const [deLocais, deContatos] = await Promise.all([
      pedirAoN8n("listar-locais", { entidadeId: id }),
      pedirAoN8n("listar-contatos", { entidadeId: id }),
    ]);
    docEnderecosCliente = ((deLocais && deLocais.ok && deLocais.locais) || [])
      .filter((local) => local.status !== "Arquivado").map(enderecoDoLocal).filter(Boolean);
    docContatosCliente = ((deContatos && deContatos.ok && deContatos.contatos) || [])
      .filter((contato) => contato.status !== "Arquivado").map((contato) => contato.nome).filter(Boolean);
    if (docEnderecosCliente.length) docCampos.endereco.value = docEnderecosCliente[0];
    if (docContatosCliente.length) docCampos.solicitante.value = docContatosCliente[0];
    ajustarAlturasAuto(formDocumento);
    const extras = [
      docEnderecosCliente.length > 1 ? "endereço" : "",
      docContatosCliente.length > 1 ? "solicitante" : "",
    ].filter(Boolean);
    docClienteStatus.textContent = `Dados de ${nome} preenchidos.`
      + (extras.length ? ` Tem mais de uma opção de ${extras.join(" e de ")}: toque no campo para trocar.` : "");
  } catch (err) {
    docClienteStatus.textContent = "Não consegui buscar o endereço e os contatos agora. Preencha à mão.";
  }
}

// Mesma busca das sugestões do Cadastro de contatos (sem acento, enquanto digita).
ligarSugestoesContato(docClienteBusca, document.getElementById("doc-cliente-sugestao"), (termo) => {
  if (!termo) return [];
  return cadastros
    .filter((c) => normalizarTexto(`${c.razaoSocial} ${c.nomeFantasia} ${c.documento}`).includes(termo))
    .map((c) => {
      const nome = c.nomeFantasia || c.razaoSocial || "Cliente sem nome";
      return { rotulo: nome, detalhe: c.razaoSocial && c.razaoSocial !== nome ? c.razaoSocial : "", valor: c.id };
    });
}, puxarClienteNoDocumento);
docClienteBusca.addEventListener("focus", () => garantirCadastrosCarregados());

const termoCasa = (valor, termo) => !termo || normalizarTexto(valor).includes(termo);
ligarSugestoesContato(docCampos.endereco, document.getElementById("doc-endereco-sugestao"),
  (termo) => (docEnderecosCliente.length > 1 ? docEnderecosCliente.filter((e) => termoCasa(e, termo)).map((e) => ({ rotulo: e, valor: e })) : []),
  (valor) => {
    docCampos.endereco.value = valor;
    ajustarAlturaAuto(docCampos.endereco);
  });
ligarSugestoesContato(docCampos.solicitante, document.getElementById("doc-solicitante-sugestao"),
  (termo) => (docContatosCliente.length > 1 ? docContatosCliente.filter((n) => termoCasa(n, termo)).map((n) => ({ rotulo: n, valor: n })) : []),
  (valor) => {
    docCampos.solicitante.value = valor;
  });
docCampos.endereco.addEventListener("input", () => ajustarAlturaAuto(docCampos.endereco));
docCampos.cliente.addEventListener("input", () => {
  if (docCampos.cliente.value.trim() !== docClienteNomePuxado.trim()) docClienteId = "";
  atualizarEmissorDoDocumento();
});
ligarMascaraDinheiro(docCampos.valor);
// Valores do recibo (24/11/2026, dono): as mesmas três opções da nota. "Separar material" pede o valor do
// material; a mão de obra é o resto (com a taxa do boleto, se somada). No PDF só muda o texto do "Valor total".
const docTipoValor = document.getElementById("doc-tipo-valor");
const docMaterial = document.getElementById("doc-material");
ligarMascaraDinheiro(docMaterial);
configurarGrupo(docTipoValor, () => {
  document.getElementById("doc-material-bloco").classList.toggle("hidden", escolhaDoGrupo(docTipoValor) !== "separado");
});

// ---- quem emite (CNPJ 1 ou CNPJ 2) ----

const docEmissor = document.getElementById("doc-emissor");

// Pedido do dono (19/11/2026): o modelo com os dados do CNPJ 2 só vale para cliente cadastrado no CNPJ 2.
// O emissor segue o cliente puxado; nome digitado à mão (ou mexido depois) sai pelo CNPJ 1.
function codigoEmissorDoDocumento() {
  const cliente = docClienteId ? cadastros.find((c) => c.id === docClienteId) : null;
  return cliente && cliente.atendidoPor === "CNPJ 2" ? "CNPJ 2" : "CNPJ 1";
}
function atualizarEmissorDoDocumento() {
  docEmissor.textContent = codigoEmissorDoDocumento();
  docAtualizarTaxa(); // muda de cliente: a taxa do boleto no recibo vale (ou não) e pode ser outra
}

// Dados do CNPJ escolhido no formato do PDF. CNPJ 1 = null (o gerador já sabe os dados de sempre, do Inter) até a
// chave PIX do CNPJ 1 ir para o Asaas; depois disso, a conta do Asaas, como o CNPJ 2 (regra do dono, 20/11/2026).
// O CNPJ 2 vem do banco (lista de clientes); sem conseguir buscar, dá erro em vez de sair com dado errado.
async function emissorDoDocumento() {
  const codigo = codigoEmissorDoDocumento();
  if (!empresasEmissoras.some((e) => e.codigo === codigo)) {
    try {
      const dados = await pedirAoN8n("listar-cadastros", {});
      if (dados && dados.ok && Array.isArray(dados.empresas)) empresasEmissoras = dados.empresas;
    } catch (err) {
      if (codigo !== "CNPJ 1") throw err;
    }
  }
  const e = empresasEmissoras.find((x) => x.codigo === codigo);
  if (codigo === "CNPJ 1" && !nfContaNoAsaas(e)) return null;
  const cnpj = String((e && e.cnpj) || "").replace(/\D/g, "");
  if (cnpj.length !== 14) throw new Error("sem dados do " + codigo);
  const banco = String(e.banco || "").trim();
  const mBanco = /^(\d{3})\s*-\s*(.+)$/.exec(banco);
  const pix = String(e.pix || "").trim();
  const pixDigitos = pix.replace(/\D/g, "");
  let pixRotulo = "Chave Pix: ", pixTexto = pix;
  if (pixDigitos.length === 14 && pixDigitos === pix.replace(/[.\-/\s]/g, "")) { pixRotulo = "Chave Pix (CNPJ): "; pixTexto = formatarCNPJ(pixDigitos); }
  return {
    cnpj: formatarCNPJ(cnpj),
    titular: nomeComIniciais(e.titular || ""),
    banco: mBanco ? `${mBanco[2]} (${mBanco[1]})` : banco,
    agencia: e.agencia || "",
    conta: e.conta || "",
    pix: pixTexto,
    pixRotulo,
  };
}

function dadosDoDocumento() {
  const [ano, mes, dia] = docCampos.data.value.split("-");
  const texto = (campo) => campo.value.trim().replace(/\s+/g, " ");
  return {
    data: docCampos.data.value ? `${dia}/${mes}/${ano}` : "",
    referente: texto(docCampos.referente),
    cliente: texto(docCampos.cliente),
    edificio: laudoParaEmpresa() ? "" : texto(docCampos.edificio),
    empresa: laudoParaEmpresa() ? texto(docCampos.edificio) : "",
    // CNPJ do cliente e "qual caixa" só existem no laudo: fora dele ficam vazios (revisão de 16/11/2026: um CNPJ
    // digitado num laudo ia junto no texto de busca de um recibo feito em seguida).
    cnpjCliente: tipoDocumento() === "laudo" ? texto(docCampos.cnpjCliente) : "",
    // "da cozinha" (ou "cozinha": o "da" entra sozinho). Só vale no laudo de empresa.
    caixa: tipoDocumento() === "laudo" && laudoParaEmpresa() && texto(docCampos.caixa) ? (/^(da|do|de|das|dos)\s/i.test(texto(docCampos.caixa)) ? texto(docCampos.caixa) : "da " + texto(docCampos.caixa)) : "",
    solicitante: texto(docCampos.solicitante),
    endereco: texto(docCampos.endereco),
    valor: docValorComTaxa(),
    tipoValor: tipoDocumento() === "recibo" ? escolhaDoGrupo(docTipoValor) : "total",
    material: tipoDocumento() === "recibo" && escolhaDoGrupo(docTipoValor) === "separado" ? valorDoCampo(docMaterial) : 0,
    itens: itensDoDocumento(),
    validade: texto(docCampos.validade),
    semValidade: docCampos.semValidade.checked,
    condicoes: texto(docCampos.condicoes),
    obs: texto(docCampos.obs),
    responsavel: texto(docCampos.responsavel),
  };
}

// Documento de verdade não sai com campo em branco para preencher à mão.
const CAMPOS_DO_DOCUMENTO = {
  orcamento: [["cliente", "cliente"], ["solicitante", "solicitante"], ["endereco", "endereço"], ["data", "data"], ["condicoes", "condições de pagamento"]],
  recibo: [["referente", "referente a"], ["data", "data"], ["solicitante", "solicitante"], ["cliente", "cliente"], ["endereco", "endereço"], ["valor", "valor total"]],
  comunicado: [["data", "data"], ["solicitante", "solicitante"], ["endereco", "endereço"], ["cliente", "cliente"], ["responsavel", "responsável"]],
  laudo: [["data", "data"], ["endereco", "endereço"], ["responsavel", "responsável"]],
};

function camposFaltando(tipo, dados) {
  const faltando = CAMPOS_DO_DOCUMENTO[tipo].filter(([chave]) => !dados[chave]).map(([, nome]) => nome);
  if (tipo === "laudo" && !dados.edificio && !dados.empresa) faltando.splice(1, 0, laudoParaEmpresa() ? "nome da empresa" : "nome do edifício");
  if (tipo === "laudo" && dados.cnpjCliente && !cnpjValido(dados.cnpjCliente.replace(/\D/g, ""))) faltando.push("CNPJ do cliente válido (ou deixe em branco)");
  if (tipo === "recibo" && dados.tipoValor === "separado" && dados.valor > 0 && !(dados.material > 0 && dados.material < dados.valor))
    faltando.push("valor do material (maior que zero e menor que o total)");
  if (tipo === "orcamento") {
    if (!dados.itens.length) faltando.push("pelo menos um item");
    else if (dados.itens.some((item) => !item.desc || !item.unit || !item.qtd)) faltando.push("descrição, quantidade e valor de cada item");
  }
  return faltando;
}

function carregarScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Não carregou ${src}`));
    document.head.appendChild(script);
  });
}

async function lerImagemComoDataUrl(caminho) {
  const resposta = await fetch(caminho);
  if (!resposta.ok) throw new Error(`Não carregou ${caminho}`);
  const blob = await resposta.blob();
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(leitor.result);
    leitor.onerror = () => reject(new Error(`Não li ${caminho}`));
    leitor.readAsDataURL(blob);
  });
}

// Carrega uma vez só (ao abrir a aba), para o "Gerar PDF" ser instantâneo: o
// compartilhar do celular só funciona logo depois do toque.
let geradorPdf = null;
function carregarGeradorPdf() {
  if (!geradorPdf) {
    geradorPdf = Promise.all([
      window.jspdf ? null : carregarScript("vendor/jspdf.umd.min.js"),
      lerImagemComoDataUrl("imagens/pdf-logo-principal.jpg"),
      lerImagemComoDataUrl("imagens/pdf-logo-selo.jpg"),
    ]).then(([, principal, selo]) => {
      const { width, height } = new window.jspdf.jsPDF().getImageProperties(principal);
      return { principal: { img: principal, largura: width, altura: height }, selo: { img: selo } };
    }).catch((err) => {
      geradorPdf = null; // tenta de novo no próximo toque
      throw err;
    });
  }
  return geradorPdf;
}

// Celular: abre o "compartilhar" (WhatsApp, e-mail, salvar). Computador:
// baixa o arquivo direto.
async function entregarPdf(blob, nomeArquivo) {
  const arquivo = new File([blob], nomeArquivo, { type: "application/pdf" });
  const toque = window.matchMedia("(pointer: coarse)").matches;
  if (toque && navigator.canShare && navigator.canShare({ files: [arquivo] })) {
    try {
      await navigator.share({ files: [arquivo], title: nomeArquivo });
      return "compartilhado";
    } catch (err) {
      if (err && err.name === "AbortError") return "cancelado";
      // Sem permissão para compartilhar agora: baixa, que sempre funciona.
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return "baixado";
}

// ---- cópia na pasta do cliente (13/11/2026) ----
// Cada PDF gerado e entregue (baixado ou compartilhado) também é guardado no PC, na pasta do cliente do
// cadastro (fluxo "App - Arquivos"), para ver e buscar depois. Se não guardar, o PDF já foi entregue:
// só avisa. Sem cliente escolhido da lista do cadastro, não há pasta: avisa e não guarda.

const ROTULO_TIPO_DOCUMENTO = { orcamento: "Orçamento", recibo: "Recibo", comunicado: "Comunicado", laudo: "Laudo" };

async function impressaoDoPdf(blob) {
  try {
    const bytes = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch (err) {
    return ""; // sem isso só perde a conferência de duplicado
  }
}

function pdfEmBase64(blob) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).replace(/^data:[^,]*,/, ""));
    leitor.onerror = () => reject(new Error("Não li o PDF"));
    leitor.readAsDataURL(blob);
  });
}

function resumoDoDocumento(tipo, dados) {
  const rotulo = ROTULO_TIPO_DOCUMENTO[tipo];
  const quem = dados.cliente || dados.edificio || dados.empresa || dados.solicitante;
  const titulo = [rotulo, quem].filter(Boolean).join(" · ");
  const itens = (dados.itens || []).map((i) => i.desc).filter(Boolean);
  const descricao = { orcamento: itens.join("; "), recibo: dados.referente, comunicado: dados.obs || dados.endereco, laudo: [dados.edificio || dados.empresa, dados.obs].filter(Boolean).join(" · ") }[tipo] || "";
  const textoBusca = [dados.cliente, dados.edificio, dados.empresa, dados.caixa ? "caixa " + dados.caixa : "", dados.cnpjCliente, dados.solicitante, dados.endereco, dados.referente, dados.condicoes, dados.obs, dados.responsavel, ...itens]
    .filter(Boolean).join(" | ");
  const valor = tipo === "recibo" ? dados.valor : tipo === "orcamento" ? (dados.itens || []).reduce((soma, i) => soma + i.qtd * i.unit, 0) : 0;
  return { titulo, descricao, textoBusca, valor: valor > 0 ? valor.toFixed(2) : "" };
}

// Devolve { ok, mensagem }: nunca lança erro (o PDF já foi entregue).
async function guardarCopiaDoDocumento(tipo, dados, blob, nomeArquivo) {
  if (!docClienteId) return { ok: false, mensagem: "Sem cliente escolhido na lista do cadastro: esta cópia não foi guardada na pasta de nenhum cliente." };
  try {
    const resumo = resumoDoDocumento(tipo, dados);
    const iso = docCampos.data.value;
    const r = await pedirAoN8n("arquivos", {
      acao: "salvar", clienteId: docClienteId, clienteNome: dados.cliente || dados.edificio || dados.empresa || "", tipo,
      titulo: resumo.titulo, descricao: resumo.descricao, textoBusca: resumo.textoBusca, valor: resumo.valor,
      dataDocumento: iso, emissor: codigoEmissorDoDocumento(), hash: await impressaoDoPdf(blob),
      dadosJson: JSON.stringify({ ...dados, emissor: codigoEmissorDoDocumento() }), nomeArquivo, arquivo: await pdfEmBase64(blob),
    });
    if (r && r.ok) return { ok: true, id: r.id || "", mensagem: r.jaGuardado ? "Esta cópia já estava guardada na pasta do cliente." : "Cópia guardada na pasta do cliente." };
    return { ok: false, mensagem: (r && r.mensagem) || "Não consegui guardar a cópia na pasta do cliente." };
  } catch (err) {
    return { ok: false, mensagem: "Não consegui guardar a cópia na pasta do cliente (servidor fora?)." };
  }
}

formDocumento.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const tipo = tipoDocumento();
  const dados = dadosDoDocumento();
  const boletosDoRecibo = docBoletosQuantos(); // lido já, antes de qualquer espera (o formulário pode mudar)
  const faltando = camposFaltando(tipo, dados);
  if (faltando.length) {
    mostrarDocStatus("error", `Falta preencher: ${faltando.join(", ")}.`);
    return;
  }

  docGerar.disabled = true;
  try {
    try {
      dados.emissor = await emissorDoDocumento();
    } catch (err) {
      mostrarDocStatus("error", `Não consegui buscar os dados do ${codigoEmissorDoDocumento()} (servidor fora?). Tente de novo daqui a pouco.`);
      return;
    }
    const logos = await carregarGeradorPdf();
    const { doc, nomeArquivo } = DocumentosPdf.gerar(tipo, dados, logos);
    const blob = doc.output("blob");
    const resultado = await entregarPdf(blob, nomeArquivo);
    if (resultado === "cancelado") {
      mostrarDocStatus("", "");
    } else {
      mostrarDocStatus("ok", `PDF pronto: ${nomeArquivo}`);
      // dados.emissor: dados da conta do CNPJ (null = os de sempre, no gerador); quem emite é codigoEmissorDoDocumento().
      const copia = await guardarCopiaDoDocumento(tipo, dados, blob, nomeArquivo);
      mostrarDocStatus(copia.ok ? "ok" : "error", `PDF pronto: ${nomeArquivo}. ${copia.mensagem}`);
      if (tipo === "recibo" && copia.ok && copia.id) docReciboNoAReceber(copia.id, dados, boletosDoRecibo);
    }
  } catch (err) {
    mostrarDocStatus("error", "Não consegui gerar o PDF. Confira a internet e tente de novo.");
  } finally {
    docGerar.disabled = false;
  }
});

// ----- Prévia do PDF ao lado do formulário (tela larga, 22/11/2026) -----
// O mesmo gerador do "Gerar PDF", só que sem baixar nem guardar nada: a prévia é refeita 0,7 s depois da última
// mudança no formulário. Só trabalha quando a prévia está à vista (tela de 1800px ou mais, aba PDFs aberta).
const docPrevia = document.getElementById("doc-previa");
let docPreviaQuadro = document.getElementById("doc-previa-quadro");
const docPreviaStatus = document.getElementById("doc-previa-status");
let docPreviaUrl = "";
let docPreviaTimer = null;
let docPreviaVez = 0;
const docPreviaVisivel = () => docPrevia.offsetParent !== null;
async function docAtualizarPrevia() {
  if (!docPreviaVisivel()) return;
  const vez = ++docPreviaVez;
  try {
    const tipo = tipoDocumento();
    const dados = dadosDoDocumento();
    try { dados.emissor = await emissorDoDocumento(); } catch (err) { dados.emissor = null; }
    const logos = await carregarGeradorPdf();
    if (vez !== docPreviaVez) return;
    const { doc } = DocumentosPdf.gerar(tipo, dados, logos);
    const url = URL.createObjectURL(doc.output("blob"));
    if (vez !== docPreviaVez) { URL.revokeObjectURL(url); return; }
    const antiga = docPreviaUrl;
    docPreviaUrl = url;
    // Quadro novo a cada prévia (23/11/2026): trocar o src do mesmo quadro cria entradas no histórico do navegador e
    // o "Voltar" passava a voltar a prévia em vez da tela. O primeiro endereço de um quadro novo não entra no histórico.
    const novo = docPreviaQuadro.cloneNode(false);
    novo.src = url + "#toolbar=0&navpanes=0&view=FitH";
    docPreviaQuadro.replaceWith(novo);
    docPreviaQuadro = novo;
    if (antiga) setTimeout(() => URL.revokeObjectURL(antiga), 3000);
    docPreviaStatus.textContent = "atualiza enquanto você preenche";
  } catch (err) {
    docPreviaStatus.textContent = "não consegui montar a prévia agora (o Gerar PDF continua valendo)";
  }
}
function docPreviaAgendar() {
  clearTimeout(docPreviaTimer);
  docPreviaTimer = setTimeout(docAtualizarPrevia, 700);
}
["input", "change", "click"].forEach((ev) => formDocumento.addEventListener(ev, docPreviaAgendar));
document.getElementById("doc-tipo").addEventListener("click", docPreviaAgendar);
// Apareceu (abriu a aba, alargou a janela): monta a prévia.
if (typeof ResizeObserver === "function") new ResizeObserver(() => { if (docPreviaVisivel()) docPreviaAgendar(); }).observe(docPrevia);

// Taxa do boleto no recibo (22/11/2026): cliente com "Gera boletos" ganha a taxa de UM boleto somada ao valor
// (à vista, o padrão). Parcelado: desmarque e ponha o valor à mão, se quiser somar mais taxas.
// (Elementos lidos na hora: estas funções também rodam na abertura da tela, antes desta linha.)
function docTaxaVale() {
  const cli = docClienteId && cadastros.find((c) => c.id === docClienteId);
  return tipoDocumento() === "recibo" && Boolean(cli && cli.geraBoleto);
}
// Quantos boletos (24/11/2026, dono): a taxa de CADA boleto entra no recibo, e o "Gerar boleto" já abre com esse número.
function docBoletosQuantos() {
  const sel = document.getElementById("doc-boletos");
  return Math.min(12, Math.max(1, Number(sel && sel.value) || 1));
}
function docTaxaTotal() {
  return Math.round(docBoletosQuantos() * taxaBoletoDoCliente(docClienteId) * 100) / 100;
}
function docAtualizarTaxa() {
  const linha = document.getElementById("doc-taxa-linha");
  if (!linha) return;
  const vale = docTaxaVale();
  linha.classList.toggle("hidden", !vale);
  document.getElementById("doc-boletos-bloco").classList.toggle("hidden", !vale);
  if (!vale) return;
  const n = docBoletosQuantos();
  const t = docTaxaTotal();
  const v = valorDoCampo(docCampos.valor);
  const quais = n > 1 ? `das ${n} taxas de boleto (${n} × ${dinheiro(taxaBoletoDoCliente(docClienteId))} = ${dinheiro(t)})` : `da taxa do boleto (${dinheiro(t)})`;
  document.getElementById("doc-taxa-texto").textContent =
    `Somar o valor ${quais}${v > 0 && document.getElementById("doc-taxa").checked ? ` · o recibo sai com ${dinheiro(v + t)}` : ""}`;
}
function docValorComTaxa() {
  const v = valorDoCampo(docCampos.valor);
  if (!(v > 0) || !docTaxaVale() || !document.getElementById("doc-taxa").checked) return v;
  return Math.round((v + docTaxaTotal()) * 100) / 100;
}
document.getElementById("doc-taxa").addEventListener("change", docAtualizarTaxa);
document.getElementById("doc-boletos").addEventListener("change", docAtualizarTaxa);
docCampos.valor.addEventListener("input", docAtualizarTaxa);

// Recibo antes do boleto (regra do dono, 21/11/2026): o recibo entra no A receber na hora e, se o cliente tem
// "Gera boletos", já abre o "Gerar boleto" desta conta ("Referente ao recibo de <data>"). Falhar aqui não atrapalha
// o recibo: a conferência com o Asaas põe ele no A receber de qualquer jeito.
async function docReciboNoAReceber(arquivoId, dados, boletos) {
  try {
    const r = await pedirAoN8n("cobrancas", { acao: "registrar-recibo", arquivoId });
    if (!r || !r.ok || !r.id) return;
    const cli = cadastros.find((c) => c.id === docClienteId);
    if (!cli || !cli.geraBoleto) return;
    cobAbrirGerarBoleto({ id: r.id, clienteId: docClienteId, cliente: dados.cliente || cli.nomeFantasia || cli.razaoSocial || "Cliente",
      valor: Number(dados.valor || 0), origem: "recibo", descricao: "Recibo · " + (dados.referente || "serviço"), status: "Pendente",
      boletos: boletos || 1 });
  } catch (err) { /* fica para a conferência */ }
}

function limparDocumento() {
  formDocumento.querySelectorAll('input[type="text"], textarea').forEach((campo) => (campo.value = ""));
  docCampos.validade.value = "10 dias";
  docCampos.semValidade.checked = false;
  document.getElementById("doc-boletos").value = "1";
  docTipoValor.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === "total"));
  document.getElementById("doc-material-bloco").classList.add("hidden");
  docCampos.data.value = hojeParaCampoData();
  docEnderecosCliente = [];
  docContatosCliente = [];
  docClienteId = "";
  docClienteNomePuxado = "";
  atualizarEmissorDoDocumento();
  escolherLaudoLocal("edificio");
  docClienteStatus.textContent = "Preenche cliente, endereço e solicitante. Dá para mudar tudo depois.";
  docItens.innerHTML = "";
  adicionarItemDocumento(false);
  atualizarTotalDocumento();
  mostrarCamposDoTipo();
}

document.getElementById("doc-limpar").addEventListener("click", limparDocumento);
configurarGrupo(docTipoGrupo, mostrarCamposDoTipo);
document.querySelector('.sidebar-item[data-page="documentos"]').addEventListener("click", () => {
  carregarGeradorPdf().catch(() => {});
  garantirCadastrosCarregados();
  // A aba estava escondida: só agora os campos de altura automática medem certo.
  requestAnimationFrame(() => ajustarAlturasAuto(formDocumento));
});
limparDocumento();
