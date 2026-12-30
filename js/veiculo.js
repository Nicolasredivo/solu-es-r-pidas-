// Veículo: documento, consumo, manutenção, IPVA e seguro.

// ----- Veículo (08/11/2026; visual novo em 12/11/2026) -----
//
// O PDF do documento do carro (CRLV-e) e os dados dele, num registro só
// (fluxo "App - Veículo", webhook "veiculo"). Anexar o PDF lê o texto dele aqui
// no aparelho (pdf.js + ler-crlv.js, carregados só nessa hora) e manda junto o
// que achou; o fluxo grava os dados e guarda o PDF no PC. Tocar num dado edita
// (mesmo jeito do cliente aberto na Consulta).
// Visual (12/11/2026, pedido do dono: "tudo muito igual, difícil achar o que
// procuro"): cabeçalho do carro sempre à vista e três abas (Custos, Pneus,
// Documento). Cada tipo de informação tem um desenho próprio: números grandes,
// tabela, o carro visto de cima, o arquivo e a ficha do documento.

// Terceiro item: "largo" ocupa duas colunas, "texto" é texto comprido e
// "codigo" é número de identificação (letra de largura fixa, mais fácil de conferir).
const VEICULO_GRUPOS = [
  { titulo: "Veículo", campos: [
    ["Placa", "Placa", "codigo"], ["Marca_Modelo", "Marca / modelo / versão", "largo"],
    ["Ano_Fabricacao", "Ano de fabricação"], ["Ano_Modelo", "Ano do modelo"],
    ["Cor", "Cor predominante"], ["Combustivel", "Combustível"],
    ["Especie_Tipo", "Espécie / tipo"], ["Carroceria", "Carroceria"], ["Categoria", "Categoria"],
  ] },
  { titulo: "Identificação", campos: [
    ["Renavam", "Código RENAVAM", "codigo"], ["Chassi", "Chassi", "codigo"], ["Motor", "Motor", "codigo"],
    ["Numero_CRV", "Número do CRV", "codigo"], ["Codigo_Seguranca_CLA", "Código de segurança do CLA", "codigo"],
    ["CAT", "CAT", "codigo"], ["Placa_Anterior", "Placa anterior / UF", "codigo"],
  ] },
  { titulo: "Capacidade e potência", campos: [
    ["Potencia_Cilindrada", "Potência / cilindrada"], ["Capacidade", "Capacidade"],
    ["Lotacao", "Lotação"], ["Peso_Bruto_Total", "Peso bruto total"], ["CMT", "CMT"], ["Eixos", "Eixos"],
  ] },
  { titulo: "Proprietário", campos: [
    ["Proprietario_Nome", "Nome", "largo"], ["Proprietario_Documento", "CPF / CNPJ", "codigo"], ["Local", "Local"],
  ] },
  { titulo: "Licenciamento", campos: [
    ["Exercicio", "Exercício"], ["Data_Documento", "Data do documento"],
  ] },
  { titulo: "Observações", campos: [
    ["Observacoes", "Observações do veículo", "texto"],
  ] },
];

const veiculoDetalhe = document.getElementById("veiculo-detalhe");
const veiculoGrupos = document.getElementById("veiculo-grupos");
const veiculoStatus = document.getElementById("veiculo-status");
const veiculoAvisoGeral = document.getElementById("veiculo-aviso-geral");
const veiculoSalvar = veiculoDetalhe.querySelector(".acao-salvar");
const veiculoCancelar = veiculoDetalhe.querySelector(".acao-cancelar");
const veiculoCabNome = document.getElementById("veiculo-cab-nome");
const veiculoCabDetalhes = document.getElementById("veiculo-cab-detalhes");
const veiculoPlaca = document.getElementById("veiculo-placa");
const veiculoPlacaTexto = document.getElementById("veiculo-placa-texto");
const veiculoDocVazio = document.getElementById("veiculo-doc-vazio");
const veiculoDocAtual = document.getElementById("veiculo-doc-atual");
const veiculoDocLink = document.getElementById("veiculo-doc-link");
const veiculoDocInput = document.getElementById("veiculo-doc-input");
const veiculoDocStatus = document.getElementById("veiculo-doc-status");
const veiculoDocRemover = document.getElementById("veiculo-doc-remover");
const VEICULO_DICA_DOC = "Ao anexar, o sistema lê o documento e preenche os dados abaixo.";
const VEICULO_DICA_SUBSTITUIR = "Substituir lê o documento novo e atualiza os dados abaixo.";
const dicaDoDocumento = () => (veiculoAtual && veiculoAtual.documento ? VEICULO_DICA_SUBSTITUIR : VEICULO_DICA_DOC);
const VEICULO_LIMITE_PDF = 8 * 1024 * 1024;
let veiculoAtual = null;
let veiculoCarregado = false;
let veiculoOcupado = false;

veiculoGrupos.innerHTML = VEICULO_GRUPOS.map((g) => `
  <div class="veiculo-grupo">
    <h3 class="veiculo-grupo-titulo">${escapeHtml(g.titulo)}</h3>
    <div class="veiculo-campos">
      ${g.campos.map(([chave, rotulo, tipo]) => `
        <div class="veiculo-campo${tipo === "largo" || tipo === "texto" ? " veiculo-campo-largo" : ""}${tipo === "codigo" ? " veiculo-campo-codigo" : ""}">
          <label for="veiculo-${chave}">${escapeHtml(rotulo)}</label>
          ${tipo === "texto"
            ? `<textarea id="veiculo-${chave}" data-campo="${chave}" rows="2" disabled></textarea>`
            : `<input type="text" id="veiculo-${chave}" data-campo="${chave}" autocomplete="off" disabled />`}
        </div>`).join("")}
    </div>
  </div>`).join("");
const veiculoCampos = [...veiculoGrupos.querySelectorAll("[data-campo]")];

function mostrarVeiculoStatus(el, tipo, mensagem) {
  el.textContent = mensagem;
  el.classList.remove("ok", "error", "neutral", "aviso");
  if (tipo) el.classList.add(tipo);
}

function fotoDoVeiculo() {
  return JSON.stringify(veiculoCampos.map((c) => c.value));
}

function veiculoEditando() {
  return veiculoDetalhe.classList.contains("editando");
}

function veiculoEmAndamento() {
  return naTela(veiculoDetalhe) && veiculoEditando() && fotoDoVeiculo() !== veiculoDetalhe.fotoEdicao;
}

function travarVeiculo(travar) {
  veiculoCampos.forEach((c) => (c.disabled = travar));
  marcarVaziosNaLeitura(veiculoCampos, travar);
  veiculoDetalhe.classList.toggle("leitura", travar);
  veiculoDetalhe.classList.toggle("editando", !travar);
  veiculoSalvar.classList.toggle("hidden", travar);
  veiculoCancelar.classList.toggle("hidden", travar);
}

// "BRANCA" -> "Branca"; "ALCOOL/GASOLINA" -> "Álcool/gasolina" (o documento vem todo em maiúsculas).
function comoFrase(texto) {
  const t = String(texto || "").trim().toLowerCase().replace(/\balcool\b/g, "álcool");
  return t ? t[0].toUpperCase() + t.slice(1) : "";
}

// Cabeçalho: quem é o carro, com os dados salvos do documento.
function desenharCabecalhoVeiculo() {
  const c = (veiculoAtual && veiculoAtual.campos) || {};
  veiculoCabNome.textContent = c.Marca_Modelo || "Carro sem dados";
  const anos = [c.Ano_Fabricacao, c.Ano_Modelo].filter(Boolean).join("/");
  const partes = [anos, comoFrase(c.Cor), comoFrase(c.Combustivel)].filter(Boolean);
  veiculoCabDetalhes.textContent = partes.length ? partes.join(" · ") : "Anexe o PDF do documento na aba Documento para preencher.";
  const placa = String(c.Placa || "").trim().toUpperCase();
  veiculoPlaca.classList.toggle("hidden", !placa);
  veiculoPlacaTexto.textContent = placa;
}

function desenharVeiculo() {
  const campos = (veiculoAtual && veiculoAtual.campos) || {};
  veiculoCampos.forEach((c) => (c.value = campos[c.dataset.campo] || ""));
  travarVeiculo(true);
  desenharCabecalhoVeiculo();
  const doc = veiculoAtual && veiculoAtual.documento;
  veiculoDocVazio.classList.toggle("hidden", Boolean(doc));
  veiculoDocAtual.classList.toggle("hidden", !doc);
  if (doc) {
    veiculoDocLink.textContent = doc.nome;
    veiculoDocLink.href = doc.url;
  }
  desarmarRemoverDoc();
}

async function carregarVeiculo() {
  if (veiculoOcupado) return;
  if (!veiculoCarregado) mostrarVeiculoStatus(veiculoAvisoGeral, "neutral", "Carregando...");
  try {
    const dados = await pedirAoN8n("veiculo", { acao: "carregar" });
    if (!dados || !dados.ok) {
      mostrarVeiculoStatus(veiculoAvisoGeral, "error", (dados && dados.mensagem) || "Não foi possível carregar o veículo.");
      return;
    }
    // Quem já está editando não perde o que digitou.
    if (veiculoEditando() || consumoEditando() || manutEditando() || ipvaEditando() || seguroEditando() || pneuEditando()) return;
    veiculoAtual = dados.veiculo;
    pneusAtuais = dados.pneus || [];
    veiculoCarregado = true;
    mostrarVeiculoStatus(veiculoAvisoGeral, null, "");
    desenharVeiculo();
    desenharConsumo();
    desenharManutencao();
    desenharIpva();
    desenharSeguro();
    desenharPneus();
    deslocamentoAtual = dados.deslocamento || null;
    desenharDeslocamento();
    if (!veiculoDocStatus.classList.contains("ok")) mostrarVeiculoStatus(veiculoDocStatus, null, dicaDoDocumento());
  } catch (err) {
    mostrarVeiculoStatus(veiculoAvisoGeral, "error", "Não foi possível falar com o n8n.");
  }
}

// Tocar em qualquer dado da ficha destrava a edição e põe o cursor no dado tocado.
veiculoDetalhe.addEventListener("click", (evento) => {
  if (!veiculoDetalhe.classList.contains("leitura") || veiculoOcupado || !veiculoCarregado) return;
  const alvo = evento.target;
  if (alvo.closest("button, a, .detalhe-acoes")) return;
  const grupo = alvo.closest(".veiculo-grupo");
  if (!grupo) return;
  if (String(window.getSelection ? window.getSelection() : "").trim()) return; // selecionando texto
  const campo = campoNoPonto(grupo, alvo, evento.clientX, evento.clientY);
  travarVeiculo(false);
  veiculoDetalhe.fotoEdicao = fotoDoVeiculo();
  medirTopo();
  if (campo) focarCampo(campo);
});

veiculoCancelar.addEventListener("click", () => {
  desenharVeiculo();
  mostrarVeiculoStatus(veiculoStatus, null, "");
});

veiculoSalvar.addEventListener("click", async () => {
  if (veiculoOcupado) return;
  const campos = {};
  veiculoCampos.forEach((c) => (campos[c.dataset.campo] = c.value.trim()));
  veiculoOcupado = true;
  veiculoSalvar.disabled = true;
  mostrarVeiculoStatus(veiculoStatus, "neutral", "Salvando...");
  try {
    const dados = await pedirAoN8n("veiculo", { acao: "salvar", campos: JSON.stringify(campos) });
    if (!dados || !dados.ok) {
      mostrarVeiculoStatus(veiculoStatus, "error", (dados && dados.mensagem) || "Não foi possível salvar.");
      return;
    }
    veiculoAtual = dados.veiculo;
    desenharVeiculo();
    mostrarVeiculoStatus(veiculoStatus, "ok", "Salvo.");
  } catch (err) {
    mostrarVeiculoStatus(veiculoStatus, "error", "Não foi possível falar com o n8n.");
  } finally {
    veiculoOcupado = false;
    veiculoSalvar.disabled = false;
  }
});

veiculoDetalhe.addEventListener("input", esquecerSaidaPendente);

// ----- O PDF do documento -----

let pdfjsCarregado = null;
async function carregarLeitorPdf() {
  if (!pdfjsCarregado) {
    pdfjsCarregado = (async () => {
      const [pdfjs] = await Promise.all([
        import(new URL("vendor/pdf.min.mjs", location.href).href),
        window.LerCRLV ? null : carregarScript("ler-crlv.js"),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("vendor/pdf.worker.min.mjs", location.href).href;
      return pdfjs;
    })();
    pdfjsCarregado.catch(() => { pdfjsCarregado = null; });
  }
  return pdfjsCarregado;
}

// Lê os dados do documento. Se não der (PDF de foto, sem texto), segue sem eles.
async function lerDadosDoPdf(arquivo) {
  try {
    const pdfjs = await carregarLeitorPdf();
    const bytes = new Uint8Array(await arquivo.arrayBuffer());
    const paginas = await window.LerCRLV.paginasDoPdf(pdfjs, bytes);
    return window.LerCRLV.lerCRLV(paginas);
  } catch (err) {
    return { campos: {}, achados: 0, temTexto: false, falhou: true };
  }
}

function escolherPdfDoVeiculo() {
  if (veiculoOcupado) return;
  antesDeSair(() => veiculoDocInput.click());
}

document.getElementById("veiculo-doc-anexar").addEventListener("click", escolherPdfDoVeiculo);
document.getElementById("veiculo-doc-substituir").addEventListener("click", escolherPdfDoVeiculo);

veiculoDocInput.addEventListener("change", async () => {
  const arquivo = veiculoDocInput.files && veiculoDocInput.files[0];
  veiculoDocInput.value = "";
  if (!arquivo || veiculoOcupado) return;
  if (!/pdf$/i.test(arquivo.type) && !/\.pdf$/i.test(arquivo.name)) {
    mostrarVeiculoStatus(veiculoDocStatus, "error", "Escolha o arquivo em PDF do documento.");
    return;
  }
  if (arquivo.size > VEICULO_LIMITE_PDF) {
    mostrarVeiculoStatus(veiculoDocStatus, "error", "O PDF passa de 8 MB. Tente um arquivo menor.");
    return;
  }
  veiculoOcupado = true;
  if (veiculoEditando()) desenharVeiculo();
  mostrarVeiculoStatus(veiculoDocStatus, "neutral", "Lendo o documento...");
  try {
    const lido = await lerDadosDoPdf(arquivo);
    mostrarVeiculoStatus(veiculoDocStatus, "neutral", "Enviando o PDF...");
    const dados = await pedirAoN8n("veiculo", {
      acao: "documento",
      arquivo: await arquivoParaBase64(arquivo),
      nomeArquivo: arquivo.name,
      campos: JSON.stringify(lido.campos || {}),
    });
    if (!dados || !dados.ok) {
      mostrarVeiculoStatus(veiculoDocStatus, "error", (dados && dados.mensagem) || "Não foi possível anexar o documento.");
      return;
    }
    veiculoAtual = dados.veiculo;
    veiculoCarregado = true;
    desenharVeiculo();
    mostrarVeiculoStatus(veiculoStatus, null, "");
    mostrarVeiculoStatus(veiculoDocStatus, lido.achados ? "ok" : "aviso", lido.achados
      ? `Documento anexado. Li ${lido.achados} dado${lido.achados > 1 ? "s" : ""} do PDF: confira abaixo e toque num dado para corrigir.`
      : "Documento anexado, mas não deu para ler os dados dele (parece uma foto). Toque nos dados abaixo para preencher.");
  } catch (err) {
    mostrarVeiculoStatus(veiculoDocStatus, "error", "Não foi possível falar com o n8n.");
  } finally {
    veiculoOcupado = false;
  }
});

function desarmarRemoverDoc() {
  veiculoDocRemover.classList.remove("confirmando");
  veiculoDocRemover.textContent = "Remover";
}

veiculoDocRemover.addEventListener("click", async () => {
  if (veiculoOcupado) return;
  if (!veiculoDocRemover.classList.contains("confirmando")) {
    veiculoDocRemover.classList.add("confirmando");
    veiculoDocRemover.textContent = "Confirmar remoção";
    mostrarVeiculoStatus(veiculoDocStatus, "error", "Tira o PDF do sistema. Os dados abaixo continuam. Clique de novo para confirmar.");
    return;
  }
  veiculoOcupado = true;
  veiculoDocRemover.disabled = true;
  mostrarVeiculoStatus(veiculoDocStatus, "neutral", "Removendo...");
  try {
    const dados = await pedirAoN8n("veiculo", { acao: "remover-documento" });
    if (!dados || !dados.ok) {
      mostrarVeiculoStatus(veiculoDocStatus, "error", (dados && dados.mensagem) || "Não foi possível remover.");
      return;
    }
    veiculoAtual = dados.veiculo;
    desenharVeiculo();
    mostrarVeiculoStatus(veiculoDocStatus, "ok", "Documento removido.");
  } catch (err) {
    mostrarVeiculoStatus(veiculoDocStatus, "error", "Não foi possível falar com o n8n.");
  } finally {
    veiculoOcupado = false;
    veiculoDocRemover.disabled = false;
  }
});

// Clicar fora do "Confirmar remoção" desarma.
document.addEventListener("click", (evento) => {
  if (veiculoDocRemover.classList.contains("confirmando") && evento.target !== veiculoDocRemover) {
    desarmarRemoverDoc();
    mostrarVeiculoStatus(veiculoDocStatus, null, dicaDoDocumento());
  }
});

// ----- Consumo do veículo (km/l) e preço do litro, digitados pelo dono -----
// Bloco "Combustível" da aba Custos (consumo 08/11/2026, preço 09/11/2026).
// Lendo, mostra os dois números grandes; tocar no bloco edita os dois. Salvar
// grava os dois (campo vazio = apaga aquele); Excluir (com confirmação) apaga os
// dois. Ação "consumo" do fluxo "App - Veículo".

const consumoBloco = document.getElementById("veiculo-consumo");
const consumoCampo = document.getElementById("veiculo-consumo-valor");
const precoLitroCampo = document.getElementById("veiculo-preco-litro");
const consumoVer = document.getElementById("veiculo-consumo-ver");
const precoVer = document.getElementById("veiculo-preco-ver");
const consumoConta = document.getElementById("veiculo-consumo-conta");
const consumoCamposTodos = [consumoCampo, precoLitroCampo];
const consumoAcoes = consumoBloco.querySelector(".veiculo-consumo-acoes");
const consumoSalvar = consumoBloco.querySelector(".acao-salvar");
const consumoCancelar = consumoBloco.querySelector(".acao-cancelar");
const consumoExcluir = consumoBloco.querySelector(".acao-excluir");
const consumoStatus = document.getElementById("veiculo-consumo-status");

const formatarConsumo = (n) => (typeof n === "number" && isFinite(n) ? String(n).replace(".", ",") : "");
const formatarPrecoLitro = (n) => (typeof n === "number" && isFinite(n)
  ? n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 3 }) : "");
const fotoDoConsumo = () => JSON.stringify(consumoCamposTodos.map((c) => c.value.trim()));

function consumoEditando() {
  return consumoBloco.classList.contains("editando");
}

function consumoEmAndamento() {
  return naTela(consumoBloco) && consumoEditando() && fotoDoConsumo() !== consumoBloco.valorEdicao;
}

function desarmarExcluirConsumo() {
  consumoExcluir.classList.remove("confirmando");
  consumoExcluir.textContent = "Excluir";
}

// Número grande da leitura; vazio mostra "—" sem a unidade.
function mostrarNumeroDoConsumo(el, texto) {
  el.textContent = texto || "—";
  el.parentElement.classList.toggle("vazio", !texto);
}

function desenharConsumo() {
  const consumo = veiculoAtual && veiculoAtual.consumo;
  const preco = veiculoAtual && veiculoAtual.precoLitro;
  consumoCampo.value = formatarConsumo(consumo);
  precoLitroCampo.value = formatarPrecoLitro(preco);
  mostrarNumeroDoConsumo(consumoVer, formatarConsumo(consumo));
  mostrarNumeroDoConsumo(precoVer, formatarPrecoLitro(preco) ? `R$ ${formatarPrecoLitro(preco)}` : "");
  // A conta à vista: quanto de combustível cada km gasta.
  consumoConta.innerHTML = consumo && preco
    ? `R$ ${escapeHtml(formatarPrecoLitro(preco))} ÷ ${escapeHtml(formatarConsumo(consumo))} km/l = <strong>${reaisKm(preco / consumo)} de combustível por km</strong>`
    : "";
  consumoCamposTodos.forEach((c) => (c.disabled = true));
  marcarVaziosNaLeitura(consumoCamposTodos, true);
  consumoBloco.classList.add("leitura");
  consumoBloco.classList.remove("editando");
  consumoAcoes.classList.add("hidden");
  desarmarExcluirConsumo();
}

consumoBloco.addEventListener("click", (evento) => {
  if (!consumoBloco.classList.contains("leitura") || veiculoOcupado || !veiculoCarregado) return;
  if (evento.target.closest("button, a")) return;
  // Lendo, os campos estão escondidos: vale o número tocado (consumo ou preço).
  const item = evento.target.closest(".veiculo-consumo-item");
  const campo = (item && item.querySelector("input")) || consumoCampo;
  consumoCamposTodos.forEach((c) => (c.disabled = false));
  marcarVaziosNaLeitura(consumoCamposTodos, false);
  consumoBloco.classList.remove("leitura");
  consumoBloco.classList.add("editando");
  consumoAcoes.classList.remove("hidden");
  // Excluir só faz sentido quando já há algo salvo.
  const temAlgo = veiculoAtual && (typeof veiculoAtual.consumo === "number" || typeof veiculoAtual.precoLitro === "number");
  consumoExcluir.classList.toggle("hidden", !temAlgo);
  consumoBloco.valorEdicao = fotoDoConsumo();
  mostrarVeiculoStatus(consumoStatus, null, "");
  focarCampo(campo);
});

async function gravarConsumo(consumo, precoLitro) {
  if (veiculoOcupado) return;
  veiculoOcupado = true;
  [consumoSalvar, consumoExcluir].forEach((b) => (b.disabled = true));
  mostrarVeiculoStatus(consumoStatus, "neutral", consumo || precoLitro ? "Salvando..." : "Excluindo...");
  try {
    const dados = await pedirAoN8n("veiculo", { acao: "consumo", consumo, precoLitro });
    if (!dados || !dados.ok) {
      mostrarVeiculoStatus(consumoStatus, "error", (dados && dados.mensagem) || "Não foi possível salvar.");
      return;
    }
    veiculoAtual = dados.veiculo;
    veiculoCarregado = true;
    desenharConsumo();
    desenharCustoKm();
    mostrarVeiculoStatus(consumoStatus, "ok", dados.mensagem || "Salvo.");
  } catch (err) {
    mostrarVeiculoStatus(consumoStatus, "error", "Não foi possível falar com o n8n.");
  } finally {
    veiculoOcupado = false;
    [consumoSalvar, consumoExcluir].forEach((b) => (b.disabled = false));
  }
}

consumoSalvar.addEventListener("click", () => {
  const consumo = consumoCampo.value.trim().replace(/\s+/g, "");
  const preco = precoLitroCampo.value.trim().replace(/\s+/g, "").replace(/^R\$/i, "");
  if (consumo && (!/^\d{1,2}([.,]\d{1,2})?$/.test(consumo) || Number(consumo.replace(",", ".")) <= 0)) {
    mostrarVeiculoStatus(consumoStatus, "error", "Consumo: use só o número de km por litro, por exemplo 9,5.");
    consumoCampo.focus();
    return;
  }
  if (preco && (!/^\d{1,2}([.,]\d{1,3})?$/.test(preco) || Number(preco.replace(",", ".")) <= 0)) {
    mostrarVeiculoStatus(consumoStatus, "error", "Preço do litro: use só o número, por exemplo 6,49.");
    precoLitroCampo.focus();
    return;
  }
  gravarConsumo(consumo, preco);
});

consumoBloco.addEventListener("keydown", (evento) => {
  if (!evento.target.matches("input")) return;
  if (evento.key === "Enter") { evento.preventDefault(); consumoSalvar.click(); }
  if (evento.key === "Escape") { evento.preventDefault(); consumoCancelar.click(); }
});

consumoCancelar.addEventListener("click", () => {
  desenharConsumo();
  mostrarVeiculoStatus(consumoStatus, null, "");
});

consumoExcluir.addEventListener("click", () => {
  if (!consumoExcluir.classList.contains("confirmando")) {
    consumoExcluir.classList.add("confirmando");
    consumoExcluir.textContent = "Confirmar exclusão";
    mostrarVeiculoStatus(consumoStatus, "error", "Apaga o consumo e o preço do litro salvos. Clique de novo para confirmar.");
    return;
  }
  gravarConsumo("", "");
});

// Clicar fora do "Confirmar exclusão" desarma.
document.addEventListener("click", (evento) => {
  if (consumoExcluir.classList.contains("confirmando") && evento.target !== consumoExcluir) {
    desarmarExcluirConsumo();
    mostrarVeiculoStatus(consumoStatus, null, "");
  }
});

consumoBloco.addEventListener("input", esquecerSaidaPendente);
desenharConsumo();

// ----- Manutenção por km (13/11/2026) -----
// Bloco "Manutenção" da aba Custos: um número só (R$ por km), digitado pelo dono.
// Lendo, mostra o número grande; tocar edita. Salvar grava (vazio = apaga); Excluir
// (com confirmação) apaga. Ação "manutencao" do fluxo "App - Veículo". Entra na conta
// do "Custo por km" (desenharCustoKm) e no cálculo das 23h (nó "Calcula").

const manutBloco = document.getElementById("veiculo-manutencao");
const manutCampo = document.getElementById("veiculo-manutencao-valor");
const manutVer = document.getElementById("veiculo-manutencao-ver");
const manutConta = document.getElementById("veiculo-manutencao-conta");
const manutAcoes = manutBloco.querySelector(".veiculo-consumo-acoes");
const manutSalvar = manutBloco.querySelector(".acao-salvar");
const manutCancelar = manutBloco.querySelector(".acao-cancelar");
const manutExcluir = manutBloco.querySelector(".acao-excluir");
const manutStatus = document.getElementById("veiculo-manutencao-status");

const formatarManutencao = (n) => (typeof n === "number" && isFinite(n)
  ? n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 3 }) : "");

function manutEditando() {
  return manutBloco.classList.contains("editando");
}

function manutEmAndamento() {
  return naTela(manutBloco) && manutEditando() && manutCampo.value.trim() !== manutBloco.valorEdicao;
}

function desarmarExcluirManut() {
  manutExcluir.classList.remove("confirmando");
  manutExcluir.textContent = "Excluir";
}

function desenharManutencao() {
  const valor = veiculoAtual && veiculoAtual.manutencaoKm;
  manutCampo.value = formatarManutencao(valor);
  mostrarNumeroDoConsumo(manutVer, formatarManutencao(valor) ? `R$ ${formatarManutencao(valor)}` : "");
  manutConta.innerHTML = typeof valor === "number"
    ? `Somado ao custo do km: <strong>${reaisKm(valor)} de manutenção por km</strong>` : "";
  manutCampo.disabled = true;
  marcarVaziosNaLeitura([manutCampo], true);
  manutBloco.classList.add("leitura");
  manutBloco.classList.remove("editando");
  manutAcoes.classList.add("hidden");
  desarmarExcluirManut();
}

manutBloco.addEventListener("click", (evento) => {
  if (!manutBloco.classList.contains("leitura") || veiculoOcupado || !veiculoCarregado) return;
  if (evento.target.closest("button, a")) return;
  manutCampo.disabled = false;
  marcarVaziosNaLeitura([manutCampo], false);
  manutBloco.classList.remove("leitura");
  manutBloco.classList.add("editando");
  manutAcoes.classList.remove("hidden");
  manutExcluir.classList.toggle("hidden", !(veiculoAtual && typeof veiculoAtual.manutencaoKm === "number"));
  manutBloco.valorEdicao = manutCampo.value.trim();
  mostrarVeiculoStatus(manutStatus, null, "");
  focarCampo(manutCampo);
});

async function gravarManutencao(valor) {
  if (veiculoOcupado) return;
  veiculoOcupado = true;
  [manutSalvar, manutExcluir].forEach((b) => (b.disabled = true));
  mostrarVeiculoStatus(manutStatus, "neutral", valor ? "Salvando..." : "Excluindo...");
  try {
    const dados = await pedirAoN8n("veiculo", { acao: "manutencao", manutencaoKm: valor });
    if (!dados || !dados.ok) {
      mostrarVeiculoStatus(manutStatus, "error", (dados && dados.mensagem) || "Não foi possível salvar.");
      return;
    }
    veiculoAtual = dados.veiculo;
    veiculoCarregado = true;
    desenharManutencao();
    desenharCustoKm();
    mostrarVeiculoStatus(manutStatus, "ok", dados.mensagem || "Salvo.");
  } catch (err) {
    mostrarVeiculoStatus(manutStatus, "error", "Não foi possível falar com o n8n.");
  } finally {
    veiculoOcupado = false;
    [manutSalvar, manutExcluir].forEach((b) => (b.disabled = false));
  }
}

manutSalvar.addEventListener("click", () => {
  const valor = manutCampo.value.trim().replace(/\s+/g, "").replace(/^R\$/i, "");
  if (valor && (!/^\d{1,2}([.,]\d{1,3})?$/.test(valor) || Number(valor.replace(",", ".")) <= 0)) {
    mostrarVeiculoStatus(manutStatus, "error", "Manutenção: use só o número, por exemplo 0,50.");
    manutCampo.focus();
    return;
  }
  gravarManutencao(valor);
});

manutBloco.addEventListener("keydown", (evento) => {
  if (!evento.target.matches("input")) return;
  if (evento.key === "Enter") { evento.preventDefault(); manutSalvar.click(); }
  if (evento.key === "Escape") { evento.preventDefault(); manutCancelar.click(); }
});

manutCancelar.addEventListener("click", () => {
  desenharManutencao();
  mostrarVeiculoStatus(manutStatus, null, "");
});

manutExcluir.addEventListener("click", () => {
  if (!manutExcluir.classList.contains("confirmando")) {
    manutExcluir.classList.add("confirmando");
    manutExcluir.textContent = "Confirmar exclusão";
    mostrarVeiculoStatus(manutStatus, "error", "Apaga o gasto de manutenção salvo. Clique de novo para confirmar.");
    return;
  }
  gravarManutencao("");
});

// Clicar fora do "Confirmar exclusão" desarma.
document.addEventListener("click", (evento) => {
  if (manutExcluir.classList.contains("confirmando") && evento.target !== manutExcluir) {
    desarmarExcluirManut();
    mostrarVeiculoStatus(manutStatus, null, "");
  }
});

manutBloco.addEventListener("input", esquecerSaidaPendente);
desenharManutencao();

// ----- IPVA (13/11/2026) -----
// Bloco "IPVA" da aba Custos: valor por ano e custo por km, digitados pelo dono.
// Só o custo por km entra na conta (desenharCustoKm e nó "Calcula" das 23h); o valor
// por ano é para o dono conferir (km por ano = valor ÷ custo por km). Lendo, mostra os
// números grandes; tocar edita. Salvar grava os dois (vazio = apaga aquele); Excluir
// (com confirmação) apaga os dois. Ação "ipva" do fluxo "App - Veículo".

const ipvaBloco = document.getElementById("veiculo-ipva");
const ipvaAnoCampo = document.getElementById("veiculo-ipva-ano");
const ipvaKmCampo = document.getElementById("veiculo-ipva-km");
const ipvaAnoVer = document.getElementById("veiculo-ipva-ano-ver");
const ipvaKmVer = document.getElementById("veiculo-ipva-km-ver");
const ipvaConta = document.getElementById("veiculo-ipva-conta");
const ipvaCampos = [ipvaAnoCampo, ipvaKmCampo];
const ipvaAcoes = ipvaBloco.querySelector(".veiculo-consumo-acoes");
const ipvaSalvar = ipvaBloco.querySelector(".acao-salvar");
const ipvaCancelar = ipvaBloco.querySelector(".acao-cancelar");
const ipvaExcluir = ipvaBloco.querySelector(".acao-excluir");
const ipvaStatus = document.getElementById("veiculo-ipva-status");

const fotoDoIpva = () => JSON.stringify(ipvaCampos.map((c) => c.value.trim()));

function ipvaEditando() {
  return ipvaBloco.classList.contains("editando");
}

function ipvaEmAndamento() {
  return naTela(ipvaBloco) && ipvaEditando() && fotoDoIpva() !== ipvaBloco.valorEdicao;
}

function desarmarExcluirIpva() {
  ipvaExcluir.classList.remove("confirmando");
  ipvaExcluir.textContent = "Excluir";
}

function desenharIpva() {
  const ano = veiculoAtual && veiculoAtual.ipvaAno;
  const km = veiculoAtual && veiculoAtual.ipvaKm;
  ipvaAnoCampo.value = typeof ano === "number" ? formatarReais(ano) : "";
  ipvaKmCampo.value = formatarManutencao(km);
  mostrarNumeroDoConsumo(ipvaAnoVer, typeof ano === "number" ? `R$ ${formatarReais(ano)}` : "");
  mostrarNumeroDoConsumo(ipvaKmVer, formatarManutencao(km) ? `R$ ${formatarManutencao(km)}` : "");
  const kmAno = ano && km ? Math.round(ano / km) : 0;
  ipvaConta.innerHTML = typeof km === "number"
    ? `Somado ao custo do km: <strong>${reaisKm(km)} de IPVA por km</strong>`
      + (kmAno ? ` (R$ ${escapeHtml(formatarReais(ano))} ÷ ${kmAno.toLocaleString("pt-BR")} km por ano)` : "")
    : "";
  ipvaCampos.forEach((c) => (c.disabled = true));
  marcarVaziosNaLeitura(ipvaCampos, true);
  ipvaBloco.classList.add("leitura");
  ipvaBloco.classList.remove("editando");
  ipvaAcoes.classList.add("hidden");
  desarmarExcluirIpva();
}

ipvaBloco.addEventListener("click", (evento) => {
  if (!ipvaBloco.classList.contains("leitura") || veiculoOcupado || !veiculoCarregado) return;
  if (evento.target.closest("button, a")) return;
  // Lendo, os campos estão escondidos: vale o número tocado (ano ou km).
  const item = evento.target.closest(".veiculo-consumo-item");
  const campo = (item && item.querySelector("input")) || ipvaAnoCampo;
  ipvaCampos.forEach((c) => (c.disabled = false));
  marcarVaziosNaLeitura(ipvaCampos, false);
  ipvaBloco.classList.remove("leitura");
  ipvaBloco.classList.add("editando");
  ipvaAcoes.classList.remove("hidden");
  const temAlgo = veiculoAtual && (typeof veiculoAtual.ipvaAno === "number" || typeof veiculoAtual.ipvaKm === "number");
  ipvaExcluir.classList.toggle("hidden", !temAlgo);
  ipvaBloco.valorEdicao = fotoDoIpva();
  mostrarVeiculoStatus(ipvaStatus, null, "");
  focarCampo(campo);
});

async function gravarIpva(ano, km) {
  if (veiculoOcupado) return;
  veiculoOcupado = true;
  [ipvaSalvar, ipvaExcluir].forEach((b) => (b.disabled = true));
  mostrarVeiculoStatus(ipvaStatus, "neutral", ano || km ? "Salvando..." : "Excluindo...");
  try {
    const dados = await pedirAoN8n("veiculo", { acao: "ipva", ipvaAno: ano, ipvaKm: km });
    if (!dados || !dados.ok) {
      mostrarVeiculoStatus(ipvaStatus, "error", (dados && dados.mensagem) || "Não foi possível salvar.");
      return;
    }
    veiculoAtual = dados.veiculo;
    veiculoCarregado = true;
    desenharIpva();
    desenharCustoKm();
    mostrarVeiculoStatus(ipvaStatus, "ok", dados.mensagem || "Salvo.");
  } catch (err) {
    mostrarVeiculoStatus(ipvaStatus, "error", "Não foi possível falar com o n8n.");
  } finally {
    veiculoOcupado = false;
    [ipvaSalvar, ipvaExcluir].forEach((b) => (b.disabled = false));
  }
}

ipvaSalvar.addEventListener("click", () => {
  const limpo = (c) => c.value.trim().replace(/\s+/g, "").replace(/^R\$/i, "");
  const ano = limpo(ipvaAnoCampo);
  const km = limpo(ipvaKmCampo);
  // Valor por ano pode ter ponto de milhar (1.500,00); o do km, no máximo 3 casas.
  const anoOk = !ano || (/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(ano) || /^\d{1,7}([.,]\d{1,2})?$/.test(ano));
  if (!anoOk || (ano && Number(ano.replace(/\./g, "").replace(",", ".")) <= 0)) {
    mostrarVeiculoStatus(ipvaStatus, "error", "Valor por ano: use só o número, por exemplo 1500.");
    ipvaAnoCampo.focus();
    return;
  }
  if (km && (!/^\d{1,2}([.,]\d{1,3})?$/.test(km) || Number(km.replace(",", ".")) <= 0)) {
    mostrarVeiculoStatus(ipvaStatus, "error", "Custo por km: use só o número, por exemplo 0,10.");
    ipvaKmCampo.focus();
    return;
  }
  gravarIpva(ano, km);
});

ipvaBloco.addEventListener("keydown", (evento) => {
  if (!evento.target.matches("input")) return;
  if (evento.key === "Enter") { evento.preventDefault(); ipvaSalvar.click(); }
  if (evento.key === "Escape") { evento.preventDefault(); ipvaCancelar.click(); }
});

ipvaCancelar.addEventListener("click", () => {
  desenharIpva();
  mostrarVeiculoStatus(ipvaStatus, null, "");
});

ipvaExcluir.addEventListener("click", () => {
  if (!ipvaExcluir.classList.contains("confirmando")) {
    ipvaExcluir.classList.add("confirmando");
    ipvaExcluir.textContent = "Confirmar exclusão";
    mostrarVeiculoStatus(ipvaStatus, "error", "Apaga o IPVA por ano e por km salvos. Clique de novo para confirmar.");
    return;
  }
  gravarIpva("", "");
});

// Clicar fora do "Confirmar exclusão" desarma.
document.addEventListener("click", (evento) => {
  if (ipvaExcluir.classList.contains("confirmando") && evento.target !== ipvaExcluir) {
    desarmarExcluirIpva();
    mostrarVeiculoStatus(ipvaStatus, null, "");
  }
});

ipvaBloco.addEventListener("input", esquecerSaidaPendente);
desenharIpva();

// ----- Seguro (13/11/2026) -----
// Bloco "Seguro" da aba Custos: valor por mês e custo por km, digitados pelo dono.
// Só o custo por km entra na conta (desenharCustoKm e nó "Calcula" das 23h); o valor
// por ano é para o dono conferir (km por mês = valor ÷ custo por km). Lendo, mostra os
// números grandes; tocar edita. Salvar grava os dois (vazio = apaga aquele); Excluir
// (com confirmação) apaga os dois. Ação "seguro" do fluxo "App - Veículo".

const seguroBloco = document.getElementById("veiculo-seguro");
const seguroMesCampo = document.getElementById("veiculo-seguro-mes");
const seguroKmCampo = document.getElementById("veiculo-seguro-km");
const seguroMesVer = document.getElementById("veiculo-seguro-mes-ver");
const seguroKmVer = document.getElementById("veiculo-seguro-km-ver");
const seguroConta = document.getElementById("veiculo-seguro-conta");
const seguroCampos = [seguroMesCampo, seguroKmCampo];
const seguroAcoes = seguroBloco.querySelector(".veiculo-consumo-acoes");
const seguroSalvar = seguroBloco.querySelector(".acao-salvar");
const seguroCancelar = seguroBloco.querySelector(".acao-cancelar");
const seguroExcluir = seguroBloco.querySelector(".acao-excluir");
const seguroStatus = document.getElementById("veiculo-seguro-status");

const fotoDoSeguro = () => JSON.stringify(seguroCampos.map((c) => c.value.trim()));

function seguroEditando() {
  return seguroBloco.classList.contains("editando");
}

function seguroEmAndamento() {
  return naTela(seguroBloco) && seguroEditando() && fotoDoSeguro() !== seguroBloco.valorEdicao;
}

function desarmarExcluirSeguro() {
  seguroExcluir.classList.remove("confirmando");
  seguroExcluir.textContent = "Excluir";
}

function desenharSeguro() {
  const ano = veiculoAtual && veiculoAtual.seguroMes;
  const km = veiculoAtual && veiculoAtual.seguroKm;
  seguroMesCampo.value = typeof ano === "number" ? formatarReais(ano) : "";
  seguroKmCampo.value = formatarManutencao(km);
  mostrarNumeroDoConsumo(seguroMesVer, typeof ano === "number" ? `R$ ${formatarReais(ano)}` : "");
  mostrarNumeroDoConsumo(seguroKmVer, formatarManutencao(km) ? `R$ ${formatarManutencao(km)}` : "");
  const kmAno = ano && km ? Math.round(ano / km) : 0;
  seguroConta.innerHTML = typeof km === "number"
    ? `Somado ao custo do km: <strong>${reaisKm(km)} de seguro por km</strong>`
      + (kmAno ? ` (R$ ${escapeHtml(formatarReais(ano))} ÷ ${kmAno.toLocaleString("pt-BR")} km por mês)` : "")
    : "";
  seguroCampos.forEach((c) => (c.disabled = true));
  marcarVaziosNaLeitura(seguroCampos, true);
  seguroBloco.classList.add("leitura");
  seguroBloco.classList.remove("editando");
  seguroAcoes.classList.add("hidden");
  desarmarExcluirSeguro();
}

seguroBloco.addEventListener("click", (evento) => {
  if (!seguroBloco.classList.contains("leitura") || veiculoOcupado || !veiculoCarregado) return;
  if (evento.target.closest("button, a")) return;
  // Lendo, os campos estão escondidos: vale o número tocado (mês ou km).
  const item = evento.target.closest(".veiculo-consumo-item");
  const campo = (item && item.querySelector("input")) || seguroMesCampo;
  seguroCampos.forEach((c) => (c.disabled = false));
  marcarVaziosNaLeitura(seguroCampos, false);
  seguroBloco.classList.remove("leitura");
  seguroBloco.classList.add("editando");
  seguroAcoes.classList.remove("hidden");
  const temAlgo = veiculoAtual && (typeof veiculoAtual.seguroMes === "number" || typeof veiculoAtual.seguroKm === "number");
  seguroExcluir.classList.toggle("hidden", !temAlgo);
  seguroBloco.valorEdicao = fotoDoSeguro();
  mostrarVeiculoStatus(seguroStatus, null, "");
  focarCampo(campo);
});

async function gravarSeguro(ano, km) {
  if (veiculoOcupado) return;
  veiculoOcupado = true;
  [seguroSalvar, seguroExcluir].forEach((b) => (b.disabled = true));
  mostrarVeiculoStatus(seguroStatus, "neutral", ano || km ? "Salvando..." : "Excluindo...");
  try {
    const dados = await pedirAoN8n("veiculo", { acao: "seguro", seguroMes: ano, seguroKm: km });
    if (!dados || !dados.ok) {
      mostrarVeiculoStatus(seguroStatus, "error", (dados && dados.mensagem) || "Não foi possível salvar.");
      return;
    }
    veiculoAtual = dados.veiculo;
    veiculoCarregado = true;
    desenharSeguro();
    desenharCustoKm();
    mostrarVeiculoStatus(seguroStatus, "ok", dados.mensagem || "Salvo.");
  } catch (err) {
    mostrarVeiculoStatus(seguroStatus, "error", "Não foi possível falar com o n8n.");
  } finally {
    veiculoOcupado = false;
    [seguroSalvar, seguroExcluir].forEach((b) => (b.disabled = false));
  }
}

seguroSalvar.addEventListener("click", () => {
  const limpo = (c) => c.value.trim().replace(/\s+/g, "").replace(/^R\$/i, "");
  const ano = limpo(seguroMesCampo);
  const km = limpo(seguroKmCampo);
  // Valor por mês pode ter ponto de milhar (1.500,00); o do km, no máximo 3 casas.
  const anoOk = !ano || (/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(ano) || /^\d{1,7}([.,]\d{1,2})?$/.test(ano));
  if (!anoOk || (ano && Number(ano.replace(/\./g, "").replace(",", ".")) <= 0)) {
    mostrarVeiculoStatus(seguroStatus, "error", "Valor por mês: use só o número, por exemplo 196.");
    seguroMesCampo.focus();
    return;
  }
  if (km && (!/^\d{1,2}([.,]\d{1,3})?$/.test(km) || Number(km.replace(",", ".")) <= 0)) {
    mostrarVeiculoStatus(seguroStatus, "error", "Custo por km: use só o número, por exemplo 0,16.");
    seguroKmCampo.focus();
    return;
  }
  gravarSeguro(ano, km);
});

seguroBloco.addEventListener("keydown", (evento) => {
  if (!evento.target.matches("input")) return;
  if (evento.key === "Enter") { evento.preventDefault(); seguroSalvar.click(); }
  if (evento.key === "Escape") { evento.preventDefault(); seguroCancelar.click(); }
});

seguroCancelar.addEventListener("click", () => {
  desenharSeguro();
  mostrarVeiculoStatus(seguroStatus, null, "");
});

seguroExcluir.addEventListener("click", () => {
  if (!seguroExcluir.classList.contains("confirmando")) {
    seguroExcluir.classList.add("confirmando");
    seguroExcluir.textContent = "Confirmar exclusão";
    mostrarVeiculoStatus(seguroStatus, "error", "Apaga o seguro por mês e por km salvos. Clique de novo para confirmar.");
    return;
  }
  gravarSeguro("", "");
});

// Clicar fora do "Confirmar exclusão" desarma.
document.addEventListener("click", (evento) => {
  if (seguroExcluir.classList.contains("confirmando") && evento.target !== seguroExcluir) {
    desarmarExcluirSeguro();
    mostrarVeiculoStatus(seguroStatus, null, "");
  }
});

seguroBloco.addEventListener("input", esquecerSaidaPendente);
desenharSeguro();
