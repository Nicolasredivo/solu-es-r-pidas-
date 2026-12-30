// Notas fiscais: formulário, conferência, emissão, boleto junto e envio por e-mail.

// ----- Notas fiscais (NFS-e pela API, fluxo "App - Notas fiscais") -----
// Regras do dono para toda nota: descrição curta, valores no fim e o bloco de pagamento fixo por
// último, tudo em até 1100 caracteres; competência = hoje (o servidor calcula); obra = endereço
// do cliente por padrão. Nada é emitido sem passar pela conferência, e qualquer mudança no
// formulário esconde a conferência (o que vai é sempre o que foi conferido).

const NF_PAGAMENTO = "Dados para pagamento - chave PIX CNPJ = 11338567000199 ou ASAAS I.P S.A - 461 CIRLEI LUIS ZOMER Agência: 0001 Conta: 8023182-2";
const NF_LIMITE = 1100;
const formNota = document.getElementById("form-nota");
const nfCampos = {
  busca: document.getElementById("nf-cliente-busca"),
  servico: document.getElementById("nf-servico"),
  material: document.getElementById("nf-material"),
  valor: document.getElementById("nf-valor"),
  obra: document.getElementById("nf-obra"),
};
const nfTipoValor = document.getElementById("nf-tipo-valor");
const nfStatus = document.getElementById("nf-status");
const nfConferencia = document.getElementById("nf-conferencia");
const nfLista = document.getElementById("nf-lista");
const nfListaStatus = document.getElementById("nf-lista-status");
let nfCliente = null; // { id, nome, documento }
let nfAmbiente = "";
let nfEnviando = false;
// Texto do serviço para o qual os valores (campos escondidos) foram lidos. Mexeu no texto: valores pendentes.
let nfValoresDoTexto = null;
function nfAplicarValores(v, texto) {
  const tipo = v && ["total", "incluso", "separado"].includes(v.tipo) ? v.tipo : "total";
  nfTipoValor.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === tipo));
  porValorNoCampo(nfCampos.valor, Number((v && v.total) || 0));
  porValorNoCampo(nfCampos.material, tipo === "separado" ? Number(v.material || 0) : 0);
  nfValoresDoTexto = v && Number(v.total) > 0 ? String(texto || "").trim() : null;
}
function nfValoresValidos() {
  return nfValoresDoTexto !== null && nfCampos.servico.value.trim() === nfValoresDoTexto;
}

// Boleto junto com a nota (20/11/2026): para cliente com "Gera boletos". Primeiro sai o boleto (o link vai na
// descrição, no lugar dos dados do banco, como o dono aprovou), depois a nota; o boleto entra sozinho no A receber.
const nfBoleto = {
  bloco: document.getElementById("nf-boleto-bloco"),
  liga: document.getElementById("nf-boleto-liga"),
  campos: document.getElementById("nf-boleto-campos"),
  forma: document.getElementById("nf-boleto-forma"),
  parcelasBloco: document.getElementById("nf-boleto-parcelas-bloco"),
  parcelas: document.getElementById("nf-boleto-parcelas"),
  venc: document.getElementById("nf-boleto-venc"),
  prazos: document.getElementById("nf-boleto-prazos"),
  dica: document.getElementById("nf-boleto-dica"),
  lista: document.getElementById("nf-boleto-lista"),
  desligado: document.getElementById("nf-boleto-desligado"),
  taxa: document.getElementById("nf-boleto-taxa"),
  taxaTexto: document.getElementById("nf-boleto-taxa-texto"),
};
// Identificação do pedido de boleto: a mesma em toda nova tentativa, então uma queda de internet no meio nunca cria
// boleto em dobro (o servidor devolve o que já existe). Zera depois que nota e boleto saem.
let nfBoletoGrupo = "";
let nfBoletoCriado = null; // { grupo, assinatura, cobrancas, existente }
// Mesmo tamanho do link de verdade do Asaas, para a conta dos 1100 caracteres já valer na prévia.
const NF_LINK_MODELO = "https://www.asaas.com/i/xxxxxxxxxxxx";

function nfBoletoDoCliente() {
  const c = nfCliente && cadastros.find((x) => x.id === nfCliente.id);
  return Boolean(c && c.geraBoleto);
}
function nfBoletoAtivo() {
  return nfBoletoDoCliente() && nfBoleto.liga.checked;
}
function nfBoletoPixDaConta() {
  const c = nfCliente && cadastros.find((x) => x.id === nfCliente.id);
  const conta = (c && c.atendidoPor) || "CNPJ 1";
  const estado = typeof cobDados !== "undefined" && cobDados && cobDados.contas && cobDados.contas[conta];
  return estado && estado.pix !== undefined ? Boolean(estado.pix) : null;
}
// Taxa do boleto somada ao valor (pedido do dono, 22/11/2026): o valor digitado é o do serviço; com boleto, entra a taxa
// de cada boleto da conta do cliente (o Asaas informa todo dia; sem a leitura, R$ 1,99). Na nota ela fica dentro do
// total (e da mão de obra), sem linha própria; só o dono vê a conta, na conferência.
const TAXA_BOLETO_PADRAO = 1.99;
let nfTaxasPedidas = false;
function taxaBoletoDoCliente(clienteId) {
  const c = clienteId && cadastros.find((x) => x.id === clienteId);
  const conta = (c && c.atendidoPor) || "CNPJ 1";
  const estado = typeof cobDados !== "undefined" && cobDados && cobDados.contas && cobDados.contas[conta];
  const v = estado && estado.taxaBoleto != null ? Number(estado.taxaBoleto) : NaN;
  if (!(v >= 0) && !nfTaxasPedidas && typeof cobCarregar === "function") {
    // Lê as taxas uma vez (sem conferir com o Asaas) e redesenha o que depende delas.
    nfTaxasPedidas = true;
    cobCarregar({ sincronizar: false }).then(() => { nfBoletoDesenhar(); nfAtualizarPrevia(); docAtualizarTaxa(); }).catch(() => {});
  }
  return v >= 0 ? v : TAXA_BOLETO_PADRAO;
}
function nfBoletoQuantos() {
  return escolhaDoGrupo(nfBoleto.forma) === "parcelado" ? Number(nfBoleto.parcelas.value) || 2 : 1;
}
function nfTaxaEmbutida() {
  if (!nfBoletoAtivo() || !nfBoleto.taxa.checked) return 0;
  return Math.round(nfBoletoQuantos() * taxaBoletoDoCliente(nfCliente && nfCliente.id) * 100) / 100;
}
// Valor da nota: o do serviço + a taxa do boleto (quando somada).
function nfValorTotal() {
  const v = valorDoCampo(nfCampos.valor);
  return v > 0 ? Math.round((v + nfTaxaEmbutida()) * 100) / 100 : v;
}
function nfBoletoPlano() {
  const total = nfValorTotal();
  const n = escolhaDoGrupo(nfBoleto.forma) === "parcelado" ? Number(nfBoleto.parcelas.value) || 2 : 1;
  const primeiro = nfBoleto.venc.value || cobDiaUtil(cobSomaDias(hojeISO(), 7));
  const vencimentos = [];
  for (let i = 0; i < n; i++) vencimentos.push(i === 0 ? primeiro : cobDiaUtil(cobMaisMeses(primeiro, i)));
  return { n, total, vencimentos, valores: total > 0 ? cobParcelas(total, n) : [] };
}
function nfBoletoAssinatura(plano) {
  return JSON.stringify([nfCliente && nfCliente.id, Number(plano.total || 0).toFixed(2), plano.vencimentos]);
}
// Fim da descrição da nota de cliente com boleto (ciclo do dono desde 21/11/2026: a nota sai ANTES do boleto, então
// não leva link). Desde 22/11/2026 (dono): sem a chave PIX, só "boleto bancário" + os dados da conta do Asaas.
function nfContaSemPix() {
  return nfPagamentoTexto().replace(/^Dados para pagamento - (?:chave PIX .*? ou )?/i, "Dados da conta: ");
}
function nfBoletoTexto(plano) {
  const datas = plano.vencimentos.map(dataBonita);
  const aviso = plano.n === 1
    ? `Pagamento por boleto bancário (vence ${datas[0]}).`
    : `Pagamento em ${plano.n} boletos bancários (vencimentos ${datas.slice(0, -1).join(", ")} e ${datas[datas.length - 1]}).`;
  const conta = nfContaSemPix();
  return [aviso, conta ? conta + "." : ""].filter(Boolean).join(" ");
}
function nfBoletoDesenhar() {
  const mostrar = nfBoletoDoCliente();
  nfBoleto.bloco.classList.toggle("hidden", !mostrar);
  if (!mostrar) return;
  const ligado = nfBoleto.liga.checked;
  nfBoleto.campos.classList.toggle("hidden", !ligado);
  nfBoleto.desligado.classList.toggle("hidden", ligado);
  if (!ligado) return;
  nfBoleto.parcelasBloco.classList.toggle("hidden", escolhaDoGrupo(nfBoleto.forma) !== "parcelado");
  nfBoleto.venc.min = hojeISO();
  if (!nfBoleto.venc.value) nfBoleto.venc.value = cobDiaUtil(cobSomaDias(hojeISO(), 7));
  const plano = nfBoletoPlano();
  const dicas = [];
  const util = cobDiaUtil(plano.vencimentos[0]);
  if (util !== plano.vencimentos[0]) dicas.push(`${cobDiaCurto(plano.vencimentos[0])} não é dia útil: o próximo é ${cobDiaCurto(util)}.`);
  if (plano.vencimentos[0] < hojeISO()) dicas.push("Essa data já passou.");
  dicas.push(nfBoletoPixDaConta() === false
    ? "Sai sem PIX por enquanto: a chave PIX desta conta ainda não está pronta no Asaas (quando ficar, entra sozinha)."
    : "Multa de 2% e juros de 1% ao mês depois do vencimento; dá para pagar até 30 dias depois.");
  dicas.push("O sistema manda ao cliente, do e-mail adm, o boleto e a nota na hora, um lembrete 1 dia antes e, se atrasar, um aviso a cada 3 dias.");
  nfBoleto.dica.textContent = dicas.join(" ");
  const taxaUm = taxaBoletoDoCliente(nfCliente && nfCliente.id);
  nfBoleto.taxaTexto.textContent = `Somar a taxa do boleto ao valor da nota (${nfReais(taxaUm)}${plano.n > 1 ? " por boleto, " + nfReais(nfTaxaEmbutida() || plano.n * taxaUm) + " no total" : ""})`;
  nfBoleto.lista.innerHTML = "";
  if (plano.total > 0) {
    plano.vencimentos.forEach((v, i) => {
      const linha = document.createElement("div");
      linha.className = "nf-boleto-parcela";
      const a = document.createElement("span");
      a.textContent = plano.n > 1 ? `${i + 1}º boleto · vence ${cobDiaCurto(v)}` : `Vence ${cobDiaCurto(v)}/${v.slice(0, 4)}`;
      const b = document.createElement("strong");
      b.textContent = nfReais(plano.valores[i]);
      linha.append(a, b);
      nfBoleto.lista.append(linha);
    });
  }
  nfBoleto.prazos.querySelectorAll(".opcao").forEach((o) => {
    o.classList.toggle("active", cobDiaUtil(cobSomaDias(hojeISO(), Number(o.dataset.dias))) === nfBoleto.venc.value);
  });
}
// Boleto que já existe (a nota dele não tinha saído): a próxima emissão usa este mesmo, sem criar outro.
function nfBoletoUsarExistente(grupo, cobrancas) {
  if (!grupo || !cobrancas.length) return;
  nfBoletoGrupo = grupo;
  nfBoleto.liga.checked = true;
  const parcelado = cobrancas.length > 1;
  nfBoleto.forma.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === (parcelado ? "parcelado" : "vista")));
  if (parcelado) nfBoleto.parcelas.value = String(cobrancas.length);
  nfBoleto.venc.value = cobrancas[0].vencimento || "";
  nfBoletoCriado = { grupo, cobrancas, existente: true, assinatura: "" };
  nfBoletoDesenhar();
}
function nfBoletoZerar() {
  nfBoletoGrupo = "";
  nfBoletoCriado = null;
}
// Volta o bloco do boleto ao padrão (à vista, 7 dias): cliente novo ou formulário limpo.
function nfBoletoPadrao() {
  nfBoleto.liga.checked = true;
  nfBoleto.forma.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === "vista"));
  nfBoleto.parcelas.value = "2";
  nfBoleto.venc.value = "";
}
// Nota cancelada que tinha boleto aberto: pergunta se cancela o boleto também (senão o cliente ainda pode pagar).
async function nfBoletosDaNotaCancelada(nota) {
  try {
    const r = await pedirAoN8n("cobrancas", { acao: "painel" });
    const abertos = ((r && r.recebimentos) || []).filter((x) => x.notaId === nota.id && (x.status || "Pendente") === "Pendente" && x.asaasId);
    if (!abertos.length) return;
    const total = abertos.reduce((s, x) => s + Number(x.valor || 0), 0);
    const ok = await cobConfirmar("Cancelar o boleto também?", `Esta nota tinha ${abertos.length === 1 ? "um boleto aberto" : abertos.length + " boletos abertos"} de ${dinheiro(total)}. Se não cancelar, o cliente ainda consegue pagar por ele.`, "Sim, cancelar o boleto", true);
    if (!ok) return;
    for (const x of abertos) await pedirAoN8n("cobrancas", { acao: "cancelar", id: x.id });
    mostrarToast(abertos.length === 1 ? "Boleto cancelado." : "Boletos cancelados.");
    cobCarregar({ sincronizar: false });
  } catch (err) {
    mostrarToast("A nota foi cancelada, mas não consegui conferir o boleto: veja em Financeiro › A receber.", null, "erro");
  }
}

// Conta que aparece nos dados de pagamento da descrição. Desde 19/11/2026 (pedido do dono) segue o cliente, sem
// escolha: cliente do CNPJ 1 = conta do CNPJ 1; cliente do CNPJ 2 = conta do CNPJ 2 (Asaas), montada no mesmo formato
// com os dados da tabela Empresas_Emissoras (chegam junto com a lista de clientes).
// CNPJ 1: bloco fixo do Inter só até a chave PIX do CNPJ 1 ficar ativa no Asaas. Aí a sincronização das cobranças
// troca a linha do CNPJ 1 em Empresas_Emissoras para a conta do Asaas (banco 461) e a nota passa a sair com ela,
// sem ninguém mexer (regra do dono, 20/11/2026: depois da portabilidade, nada mais do Inter).
const nfPagamentoBloco = document.getElementById("nf-pagamento-bloco");

function nfContaDoCnpj2() {
  return !nfPagamentoBloco.classList.contains("hidden");
}

// A linha da empresa (Empresas_Emissoras) já é a conta do Asaas (banco 461)?
function nfContaNoAsaas(e) {
  return Boolean(e) && /^\s*461\b/.test(String(e.banco || ""));
}

// "461 - Asaas I.P S.A" + titular → "ASAAS I.P S.A - 461 NICOLAS ..." (igual ao "INTER - 077 CIRLEI ..." do CNPJ 1).
function nfPagamentoTexto() {
  const codigo = nfContaDoCnpj2() ? "CNPJ 2" : "CNPJ 1";
  const e = empresasEmissoras.find((x) => x.codigo === codigo);
  if (codigo === "CNPJ 1" && !nfContaNoAsaas(e)) return NF_PAGAMENTO;
  if (!e || !String(e.conta || "").trim()) return "";
  const banco = String(e.banco || "").trim();
  const m = /^(\d{3})\s*-\s*(.+)$/.exec(banco);
  const bancoTexto = m ? `${m[2].toUpperCase()} - ${m[1]}` : banco.toUpperCase();
  const pix = String(e.pix || "").trim();
  const pixDigitos = pix.replace(/\D/g, "");
  // Desde 22/11/2026 (dono): a chave PIX vem primeiro, logo depois de "Dados para pagamento", nos dois CNPJs.
  const pixTexto = !pix ? "" : pixDigitos.length === 14 && pixDigitos === pix.replace(/[.\-/\s]/g, "")
    ? `chave PIX CNPJ = ${pixDigitos} ou ` : `chave PIX = ${pix} ou `;
  return `Dados para pagamento - ${pixTexto}${bancoTexto} ${String(e.titular || "").toUpperCase()} Agência: ${e.agencia || ""} Conta: ${e.conta || ""}`;
}

// Mostra (ou esconde) o aviso "cliente do CNPJ 2", que também decide a conta.
function nfMostrarPagamento(mostrar) {
  nfPagamentoBloco.classList.toggle("hidden", !mostrar);
  nfAtualizarPrevia();
}

const nfReais = (v) => dinheiro(v).replace(/\s/g, " ");
const nfData = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso || "") ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const nfPortal = (chave) => `https://www.nfse.gov.br/EmissorNacional/Notas/Visualizar/Index/${encodeURIComponent(chave)}`;

function nfMostrarStatus(tipo, mensagem) {
  nfStatus.textContent = mensagem;
  nfStatus.className = mensagem ? `status show ${tipo}` : "status";
}

// Valores por serviço escritos no texto ("... - R$ 120,00.") com a taxa do boleto embutida (dono, 02/12/2026): a taxa
// inteira entra no ÚLTIMO valor, para a soma fechar com o total (que já sai com a taxa). Só mexe quando os valores do
// texto somam exatamente o valor digitado; o campo do dono não muda (só a descrição montada). Igual em nota-sistema.js.
function nfTaxaNosValoresDoTexto(frase, valorServico, taxa) {
  if (!(taxa > 0) || !(valorServico > 0)) return frase;
  const achados = [...frase.matchAll(/R\$\s*(\d[\d.]*(?:,\d{1,2})?)/g)];
  if (!achados.length) return frase;
  const centavos = (s) => Math.round(Number(s.replace(/\./g, "").replace(",", ".")) * 100);
  const soma = achados.reduce((t, m) => t + centavos(m[1]), 0);
  if (soma !== Math.round(valorServico * 100)) return frase;
  const ultimo = achados[achados.length - 1];
  const novo = nfReais((centavos(ultimo[1]) + Math.round(taxa * 100)) / 100);
  return frase.slice(0, ultimo.index) + novo + frase.slice(ultimo.index + ultimo[0].length);
}

// Descrição escrita à mão pelo dono (botão "Editar descrição", 02/12/2026): quando existe, é ela que vai na nota.
// Qualquer mudança nos campos (nfDesfazerConferencia) a descarta e volta ao texto automático, para não sobrar valor velho.
let nfDescricaoManual = null;
const nfDescEdicao = document.getElementById("nf-descricao-edicao");
function nfDescricao(pagamento) {
  return nfDescricaoManual !== null && pagamento === undefined ? nfDescricaoManual : nfDescricaoAuto(pagamento);
}
function nfDescricaoMostrar() {
  const manual = nfDescricaoManual !== null;
  document.getElementById("nf-descricao").classList.toggle("hidden", manual);
  nfDescEdicao.classList.toggle("hidden", !manual);
  document.getElementById("nf-descricao-editar").classList.toggle("hidden", manual);
  document.getElementById("nf-descricao-voltar").classList.toggle("hidden", !manual);
  document.getElementById("nf-descricao-aviso").classList.toggle("hidden", !manual);
}
function nfDescricaoVoltarAuto(avisar) {
  if (nfDescricaoManual === null) return;
  nfDescricaoManual = null;
  nfDescricaoMostrar();
  nfAtualizarPrevia();
  if (avisar) mostrarToast("A descrição voltou ao texto automático porque você mudou um campo.");
}
document.getElementById("nf-descricao-editar").addEventListener("click", () => {
  nfDescricaoManual = nfDescricaoAuto();
  nfDescEdicao.value = nfDescricaoManual;
  nfDescricaoMostrar();
  ajustarAlturaAuto(nfDescEdicao);
  nfDescEdicao.focus();
});
document.getElementById("nf-descricao-voltar").addEventListener("click", () => nfDescricaoVoltarAuto(false));
nfDescEdicao.addEventListener("input", () => {
  nfDescricaoManual = nfDescEdicao.value;
  ajustarAlturaAuto(nfDescEdicao);
  nfEsconderConferencia();
  nfAtualizarPrevia();
});

// Contrário de nfTaxaNosValoresDoTexto: o texto de uma nota antiga cujos valores somam o total COM taxa perde a taxa no último.
function nfTiraTaxaDoTexto(frase, totalComTaxa, taxa) {
  const achados = [...frase.matchAll(/R\$\s*(\d[\d.]*(?:,\d{1,2})?)/g)];
  if (!achados.length) return frase;
  const centavos = (s) => Math.round(Number(s.replace(/\./g, "").replace(",", ".")) * 100);
  if (achados.reduce((t, m) => t + centavos(m[1]), 0) !== Math.round(totalComTaxa * 100)) return frase;
  const ultimo = achados[achados.length - 1];
  const novo = nfReais((centavos(ultimo[1]) - Math.round(taxa * 100)) / 100);
  return frase.slice(0, ultimo.index) + novo + frase.slice(ultimo.index + ultimo[0].length);
}

// "pagamento" (opcional) troca o fim da descrição: com boleto, vai o link do boleto no lugar dos dados do banco.
function nfDescricaoAuto(pagamento) {
  const servico = nfCampos.servico.value.trim().replace(/\s+/g, " ");
  const frase = nfTaxaNosValoresDoTexto(servico && !/[.!?]$/.test(servico) ? servico + "." : servico, valorDoCampo(nfCampos.valor), nfTaxaEmbutida());
  const total = nfValorTotal();
  const tipo = escolhaDoGrupo(nfTipoValor);
  let valores = "";
  if (total > 0) {
    if (tipo === "incluso") valores = `Materiais incluídos no valor. Valor total = ${nfReais(total)}.`;
    else if (tipo === "separado") {
      const material = valorDoCampo(nfCampos.material);
      valores = `Valor material = ${nfReais(material)}. Valor mão de obra = ${nfReais(total - material)}. Valor total = ${nfReais(total)}.`;
    } else valores = `Valor total = ${nfReais(total)}.`;
  }
  const fim = pagamento !== undefined ? pagamento : nfBoletoAtivo() ? nfBoletoTexto(nfBoletoPlano()) : nfPagamentoTexto();
  return [frase, valores, fim].filter(Boolean).join(" ");
}

function nfAtualizarPrevia() {
  const texto = nfDescricao();
  if (nfDescricaoManual === null) document.getElementById("nf-descricao").textContent = texto;
  const contador = document.getElementById("nf-contador");
  contador.textContent = `${texto.length} de ${NF_LIMITE} caracteres`;
  contador.classList.toggle("nf-contador-passou", texto.length > NF_LIMITE);
  const lidos = document.getElementById("nf-valores-lidos");
  if (nfValoresValidos()) {
    // Os mesmos números da descrição (02/12/2026): com a taxa do boleto já somada, quando ela é embutida.
    const total = nfValorTotal();
    const taxa = nfTaxaEmbutida();
    const comTaxa = taxa > 0 ? ` (com taxa do boleto de ${nfReais(taxa)})` : "";
    const tipo = escolhaDoGrupo(nfTipoValor);
    const material = valorDoCampo(nfCampos.material);
    lidos.textContent = tipo === "separado" ? `Valores lidos: material ${nfReais(material)} · mão de obra ${nfReais(total - material)} · total ${nfReais(total)}${comTaxa}`
      : `Valores lidos: total ${nfReais(total)}${tipo === "incluso" ? " (material incluso)" : ""}${comTaxa}`;
    lidos.classList.remove("nf-valores-pendentes");
  } else {
    lidos.textContent = nfCampos.servico.value.trim() ? "Valores: toque em \"Aprimorar e ler valores\" para ler o valor escrito no texto." : "";
    lidos.classList.add("nf-valores-pendentes");
  }
}

// Qualquer mudança invalida a conferência.
function nfEsconderConferencia() {
  if (nfEnviando) return;
  nfConferencia.classList.add("hidden");
  nfConferencia.innerHTML = "";
  nfMostrarStatus("", "");
}
function nfDesfazerConferencia() {
  if (nfEnviando) return;
  nfDescricaoVoltarAuto(true);
  nfEsconderConferencia();
}

async function nfEscolherCliente(id) {
  const c = cadastros.find((x) => x.id === id);
  if (!c) return;
  nfCliente = { id: c.id, nome: c.nomeFantasia || c.razaoSocial || "Cliente sem nome", documento: String(c.documento || "") };
  nfCampos.busca.value = "";
  nfCampos.busca.classList.add("hidden");
  document.getElementById("nf-cliente-nome").textContent = nfCliente.nome;
  document.getElementById("nf-cliente-doc").textContent = nfCliente.documento ? formatarDocumento(nfCliente.documento.replace(/\D/g, "")) : "Sem CPF/CNPJ no cadastro";
  document.getElementById("nf-cliente-escolhido").classList.remove("hidden");
  nfBoletoZerar();
  nfBoletoPadrao();
  nfBoletoDesenhar();
  // Se o cliente gera boleto, as contas do Asaas (PIX pronto ou não) vêm junto, para a prévia já sair certa.
  if (c.geraBoleto && !cobDados) cobCarregar({ sincronizar: false }).then(() => { nfBoletoDesenhar(); nfAtualizarPrevia(); }).catch(() => {});
  nfMostrarPagamento(c.atendidoPor === "CNPJ 2");
  nfDesfazerConferencia();
  const bloco = document.getElementById("nf-obra-bloco");
  nfCampos.obra.innerHTML = "<option>Buscando endereços...</option>";
  bloco.classList.remove("hidden");
  try {
    const r = await pedirAoN8n("listar-locais", { entidadeId: id });
    if (!nfCliente || nfCliente.id !== id) return; // trocou de cliente nesse meio-tempo
    const locais = ((r && r.ok && r.locais) || []).filter((l) => l.status !== "Arquivado" && l.status !== "Inativo");
    nfCampos.obra.innerHTML = "";
    locais.sort((a, b) => (b.nome === "Endereço do CNPJ") - (a.nome === "Endereço do CNPJ"));
    locais.forEach((l) => {
      const opcao = document.createElement("option");
      opcao.value = l.id;
      opcao.textContent = enderecoDoLocal(l) || l.nome || "Endereço sem nome";
      nfCampos.obra.appendChild(opcao);
    });
    if (!locais.length) nfCampos.obra.innerHTML = '<option value="">Cliente sem endereço no cadastro</option>';
  } catch (err) {
    nfCampos.obra.innerHTML = '<option value="">Não consegui buscar os endereços</option>';
  }
}

function nfTirarCliente() {
  nfCliente = null;
  nfBoletoZerar();
  nfBoletoDesenhar();
  nfMostrarPagamento(false);
  document.getElementById("nf-cliente-escolhido").classList.add("hidden");
  document.getElementById("nf-obra-bloco").classList.add("hidden");
  nfCampos.obra.innerHTML = "";
  nfCampos.busca.classList.remove("hidden");
  nfDesfazerConferencia();
}

ligarSugestoesContato(nfCampos.busca, document.getElementById("nf-cliente-sugestao"), (termo) => {
  if (!termo) return [];
  return cadastros
    .filter((c) => normalizarTexto(`${c.razaoSocial} ${c.nomeFantasia} ${c.documento}`).includes(termo))
    .map((c) => {
      const nome = c.nomeFantasia || c.razaoSocial || "Cliente sem nome";
      return { rotulo: nome, detalhe: c.razaoSocial && c.razaoSocial !== nome ? c.razaoSocial : "", valor: c.id };
    });
}, nfEscolherCliente);
nfCampos.busca.addEventListener("focus", () => garantirCadastrosCarregados());
document.getElementById("nf-cliente-tirar").addEventListener("click", () => {
  nfTirarCliente();
  nfCampos.busca.focus();
});
ligarMascaraDinheiro(nfCampos.valor);
nfBoleto.taxa.addEventListener("change", () => { nfDesfazerConferencia(); nfBoletoDesenhar(); nfAtualizarPrevia(); });
ligarMascaraDinheiro(nfCampos.material);
configurarGrupo(nfTipoValor, () => {
  document.getElementById("nf-material-bloco").classList.toggle("hidden", escolhaDoGrupo(nfTipoValor) !== "separado");
  nfAtualizarPrevia();
  nfDesfazerConferencia();
});
formNota.addEventListener("input", () => {
  if (document.activeElement === nfCampos.busca) return;
  if (nfValoresDoTexto !== null && !nfValoresValidos()) nfAplicarValores(null);
  nfBoletoDesenhar();
  nfAtualizarPrevia();
  nfDesfazerConferencia();
});
// Boleto: forma de pagar, parcelas, data e os atalhos de prazo (7, 15, 30 dias, já no dia útil).
configurarGrupo(nfBoleto.forma, () => {
  nfBoletoDesenhar();
  nfAtualizarPrevia();
  nfDesfazerConferencia();
});
nfBoleto.parcelas.addEventListener("change", () => {
  nfBoletoDesenhar();
  nfAtualizarPrevia();
  nfDesfazerConferencia();
});
nfBoleto.liga.addEventListener("change", () => {
  nfBoletoDesenhar();
  nfAtualizarPrevia();
  nfDesfazerConferencia();
});
nfBoleto.prazos.addEventListener("click", (ev) => {
  const b = ev.target.closest(".opcao");
  if (!b) return;
  nfBoleto.venc.value = cobDiaUtil(cobSomaDias(hojeISO(), Number(b.dataset.dias)));
  nfBoletoDesenhar();
  nfAtualizarPrevia();
  nfDesfazerConferencia();
});
nfCampos.obra.addEventListener("change", nfDesfazerConferencia);
nfCampos.servico.addEventListener("input", () => ajustarAlturaAuto(nfCampos.servico));

function nfLinha(rotulo, valor, classe) {
  const bloco = document.createElement("div");
  bloco.className = "nf-conf-linha";
  const r = document.createElement("span");
  r.className = "nf-conf-rotulo";
  r.textContent = rotulo;
  const v = document.createElement("span");
  v.className = "nf-conf-valor" + (classe ? " " + classe : "");
  v.textContent = valor || "—";
  bloco.append(r, v);
  return bloco;
}

function nfBotao(texto, classe, aoClicar) {
  const b = document.createElement("button");
  b.type = "button";
  if (classe) b.className = classe;
  b.textContent = texto;
  b.addEventListener("click", aoClicar);
  return b;
}

function nfAviso(titulo, texto) {
  const a = document.createElement("div");
  a.className = "aviso-caixa";
  const s = document.createElement("strong");
  s.textContent = titulo;
  a.append(s, document.createTextNode(texto));
  return a;
}

// PDF da nota (16/11/2026): o sistema guarda o PDF de cada nota emitida (gerado do XML do governo, no mesmo modelo
// do "Download DANFS-e" do portal). "Ver PDF" abre numa aba; "Baixar PDF" baixa no computador e, no celular, abre o
// compartilhar (WhatsApp, e-mail, salvar). Nota sem PDF (não deveria acontecer) continua com o link do portal.
async function baixarPdfDaNota(pdf, botao) {
  if (botao) botao.disabled = true;
  try {
    const resposta = await fetch(pdf.url, { cache: "no-store" });
    if (!resposta.ok) throw new Error("HTTP " + resposta.status);
    const blob = new Blob([await resposta.arrayBuffer()], { type: "application/pdf" });
    if ((await entregarPdf(blob, pdf.nome || "NFS-e.pdf")) === "baixado") mostrarToast("PDF baixado.");
  } catch (err) {
    mostrarToast("Não consegui baixar o PDF agora.", null, "erro");
  } finally {
    if (botao) botao.disabled = false;
  }
}

function nfBotoesDaNota(acoes, nota, ambiente) {
  const pdf = nota.pdf && nota.pdf.url ? nota.pdf : null;
  if (pdf) {
    acoes.append(nfBotao("Ver PDF", "", () => abrirPdfEmNovaAba(pdf.url)));
    const baixar = nfBotao("Baixar PDF", "botao-secundario", () => baixarPdfDaNota(pdf, baixar));
    acoes.append(baixar);
  }
  acoes.append(nfBotao("Copiar chave", "botao-secundario", () => copiarTexto(nota.chave, "Chave copiada.")));
  if (!pdf && ambiente !== "Testes") {
    const a = document.createElement("a");
    a.href = nfPortal(nota.chave);
    a.target = "_blank";
    a.rel = "noopener";
    a.className = "botao-link";
    a.textContent = "Abrir no portal (PDF)";
    acoes.append(a);
  }
}

// Resultado de uma nota emitida: número, chave e o PDF.
function nfQuadroEmitida(nota, ambiente) {
  const q = document.createElement("div");
  q.className = "moldura nf-emitida";
  const t = document.createElement("div");
  t.className = "moldura-titulo";
  t.textContent = `Nota nº ${nota.numeroNota || "?"} emitida` + (ambiente === "Testes" ? " (teste, sem validade)" : "");
  q.append(t, nfLinha("Chave de acesso", nota.chave, "nf-chave"), nfLinha("Valor", nfReais(nota.valor)));
  const acoes = document.createElement("div");
  acoes.className = "nf-acoes";
  nfBotoesDaNota(acoes, nota, ambiente);
  q.append(acoes);
  return q;
}

async function nfConferir(evento) {
  evento.preventDefault();
  if (nfEnviando) return;
  const total = nfValorTotal();
  const material = valorDoCampo(nfCampos.material);
  const descricao = nfDescricao();
  let erro = "";
  if (!nfCliente) erro = "Escolha o cliente.";
  else if (!nfCampos.servico.value.trim()) erro = "Escreva o serviço feito.";
  else if (!nfValoresValidos()) erro = "Toque em \"Aprimorar e ler valores\" para ler o valor escrito no texto.";
  else if (!(total > 0)) erro = "Falta o valor total.";
  else if (escolhaDoGrupo(nfTipoValor) === "separado" && !(material > 0 && material < total)) erro = "O material precisa ser maior que zero e menor que o total.";
  else if (!nfPagamentoTexto()) erro = `Não achei os dados da conta do ${nfContaDoCnpj2() ? "CNPJ 2" : "CNPJ 1"} (servidor fora?). Tente de novo daqui a pouco.`;
  else if (descricao.length > NF_LIMITE) erro = `A descrição passou de ${NF_LIMITE} caracteres: encurte o serviço.`;
  else if (nfDescricaoManual !== null && !descricao.includes(nfReais(total))) erro = `A descrição editada precisa trazer o valor total (${nfReais(total)}). Confira o texto ou volte ao automático.`;
  const comBoleto = nfBoletoAtivo();
  const plano = comBoleto ? nfBoletoPlano() : null;
  if (!erro && comBoleto) {
    if (plano.vencimentos[0] < hojeISO()) erro = "O vencimento do boleto já passou: escolha outra data.";
    else if (plano.valores.some((v) => v < 5)) erro = "Cada boleto precisa ser de pelo menos R$ 5,00 (regra do Asaas).";
    else if (nfBoletoCriado && !nfBoletoCriado.existente && nfBoletoCriado.grupo === nfBoletoGrupo && nfBoletoCriado.assinatura !== nfBoletoAssinatura(plano)) {
      erro = "Já foi criado um boleto desta nota com outro valor ou outra data. Volte o valor e a data de antes, ou cancele esse boleto em Financeiro › A receber e escolha o cliente de novo.";
    }
  }
  if (erro) {
    nfMostrarStatus("error", erro);
    return;
  }
  const pedido = { clienteId: nfCliente.id, localId: nfCampos.obra.value || "", descricao, valor: total.toFixed(2) };
  nfMostrarStatus("loading", comBoleto ? "Conferindo a nota e o boleto..." : "Conferindo os dados...");
  let r, rb = null;
  try {
    [r, rb] = await Promise.all([
      pedirAoN8n("notas-fiscais", { acao: "preparar", ...pedido }),
      comBoleto ? pedirAoN8n("cobrancas", { acao: "preparar", clienteId: nfCliente.id, valor: total.toFixed(2),
        material: (escolhaDoGrupo(nfTipoValor) === "separado" ? material : 0).toFixed(2), parcelas: String(plano.n),
        vencimentos: JSON.stringify(plano.vencimentos) }) : null,
    ]);
  } catch (err) {
    nfMostrarStatus("error", "Não consegui falar com o servidor. O n8n está ligado?");
    return;
  }
  if (!r || !r.ok) {
    nfMostrarStatus("error", (r && r.mensagem) || "Não consegui conferir agora.");
    return;
  }
  if (comBoleto && (!rb || !rb.ok)) {
    nfMostrarStatus("error", (rb && rb.mensagem) || "Não consegui conferir o boleto agora. Tente de novo em instantes.");
    return;
  }
  nfMostrarStatus("", "");
  nfMostrarConferencia(r, pedido, comBoleto ? { rb, plano, material: escolhaDoGrupo(nfTipoValor) === "separado" ? material : 0,
    taxa: nfTaxaEmbutida(), servico: valorDoCampo(nfCampos.valor) } : null);
}

function nfMostrarConferencia(r, pedido, boleto) {
  nfAmbiente = r.ambiente || nfAmbiente;
  // Ambiente de testes do governo: a nota não vale, então boleto de verdade não sai junto.
  if (boleto && nfAmbiente === "Testes") boleto = null;
  document.getElementById("nf-aviso-testes").classList.toggle("hidden", nfAmbiente !== "Testes");
  nfConferencia.innerHTML = "";
  const caixa = document.createElement("div");
  caixa.className = "moldura moldura-emails nf-conf";
  const titulo = document.createElement("div");
  titulo.className = "moldura-titulo";
  titulo.textContent = nfAmbiente === "Testes" ? "Conferência (ambiente de testes)" : "Conferência: confira tudo antes de emitir";
  // Fase 4 (13/11/2026): quem emite (MEI) vem do "Atendido por" do cliente; aqui só se confere.
  caixa.append(titulo,
    nfLinha("Emitir por", r.emissor || "CNPJ 1"),
    nfLinha("Cliente", r.tomador.nome),
    nfLinha(r.tomador.tipo || "CPF/CNPJ", formatarDocumento(r.tomador.documento)),
    nfLinha("Endereço do cliente", r.tomador.endereco),
    nfLinha("Endereço da obra", r.obra),
    nfLinha("Competência", nfData(r.competencia)),
    nfLinha("Valor", nfReais(Number(r.valor))),
    nfLinha("Descrição", boleto ? r.descricao.replace(NF_LINK_MODELO, "(link do boleto, criado ao emitir)") : r.descricao, "nf-conf-descricao"));
  if (r.problemas && r.problemas.length) {
    const p = document.createElement("div");
    p.className = "status show error";
    p.textContent = "Não dá para emitir: " + r.problemas.join(" ");
    caixa.append(p);
  }
  // Boleto (20/11/2026): o que vai ser criado no Asaas, junto com a nota.
  if (boleto) {
    const { rb, plano } = boleto;
    const sub = document.createElement("div");
    sub.className = "moldura-titulo nf-conf-sub";
    sub.textContent = plano.n > 1 ? `Boletos (${plano.n} parcelas)` : "Boleto";
    const conta = rb.conta || {};
    caixa.append(sub, nfLinha("Conta do Asaas", `${conta.codigo || ""}${conta.pix === false ? " · boleto sem PIX por enquanto" : conta.pix ? " · boleto com PIX" : ""}`));
    (rb.parcelas || []).forEach((p) => caixa.append(nfLinha(plano.n > 1 ? `${p.n}º boleto` : "Valor e vencimento",
      `${nfReais(Number(p.valor))} · vence ${cobDiaCurto(String(p.vencimento))}/${String(p.vencimento).slice(0, 4)}`)));
    const emails = (rb.cliente && rb.cliente.emails) || [];
    caixa.append(
      nfLinha("E-mails do boleto", emails.length ? `${emails.join(", ")} (pelo sistema, do e-mail adm: boleto e nota anexos na hora, lembrete 1 dia antes e, se atrasar, um aviso a cada 3 dias)` : "Cliente sem e-mail: mande o link pelo WhatsApp"),
      nfLinha("Descrição no boleto", "Referente à NFS-e nº (o desta nota) e o serviço; o boleto sai logo depois da nota"),
      nfLinha("Regras", "Multa de 2% e juros de 1% ao mês depois do vencimento; dá para pagar até 30 dias depois"),
      nfLinha("Taxa do boleto", boleto.taxa > 0
        ? `${nfReais(boleto.servico)} do serviço + ${nfReais(boleto.taxa)} da taxa${plano.n > 1 ? ` (${plano.n} boletos)` : ""} = ${nfReais(boleto.servico + boleto.taxa)} na nota (só você vê esta conta)`
        : `Não somada: ${conta.taxaBoleto != null ? nfReais(Number(conta.taxaBoleto)) + " por boleto pago" : "cobrada só se for pago"}, descontada do que entrar`));
    if (rb.problemas && rb.problemas.length) {
      const p = document.createElement("div");
      p.className = "status show error";
      p.textContent = "Não dá para gerar o boleto: " + rb.problemas.join(" ");
      caixa.append(p);
    }
    (rb.avisos || []).forEach((a) => caixa.append(nfAviso("Atenção", a)));
  }
  (r.avisos || []).forEach((a) => caixa.append(nfAviso("Atenção", a)));
  let confirmaRepetida = null;
  if (r.repetida) {
    caixa.append(nfAviso("Já existe uma nota igual hoje",
      `Nota ${r.repetida.numeroNota ? "nº " + r.repetida.numeroNota : "de número " + r.repetida.numeroDps} (${r.repetida.status}), mesmo cliente, valor e descrição.`));
    const linha = document.createElement("label");
    linha.className = "checkbox-linha";
    confirmaRepetida = document.createElement("input");
    confirmaRepetida.type = "checkbox";
    const s = document.createElement("span");
    s.textContent = "Emitir outra mesmo assim";
    linha.append(confirmaRepetida, s);
    caixa.append(linha);
  }
  const status = document.createElement("div");
  status.className = "status";
  status.setAttribute("role", "status");
  const acoes = document.createElement("div");
  acoes.className = "nf-acoes";
  const rotuloEmitir = boleto ? (nfAmbiente === "Testes" ? "Emitir nota de teste e boleto" : "Emitir nota e boleto")
    : nfAmbiente === "Testes" ? "Emitir nota de teste" : "Emitir nota";
  const emitir = nfBotao(rotuloEmitir, "", () => nfEmitir(pedido, { emitir, voltar, status, confirmaRepetida, caixa, boleto }));
  emitir.disabled = !r.podeEmitir || Boolean(boleto && !boleto.rb.podeGerar);
  const voltar = nfBotao("Voltar e corrigir", "botao-secundario", () => {
    nfDesfazerConferencia();
    nfCampos.servico.focus();
  });
  acoes.append(emitir, voltar);
  caixa.append(acoes, status);
  nfConferencia.append(caixa);
  nfConferencia.classList.remove("hidden");
  caixa.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function nfEmitir(pedido, tela) {
  if (nfEnviando) return;
  if (tela.confirmaRepetida && !tela.confirmaRepetida.checked) {
    tela.status.textContent = 'Marque "Emitir outra mesmo assim" ou volte e corrija.';
    tela.status.className = "status show error";
    return;
  }
  nfEnviando = true;
  tela.emitir.disabled = true;
  tela.voltar.disabled = true;
  // Ciclo do dono (21/11/2026): primeiro a nota; o boleto nasce dela, já com "Referente à NFS-e nº X" (o e-mail do
  // sistema, que sai logo depois do boleto, leva o boleto e a nota em PDF).
  tela.status.textContent = "Enviando a nota ao governo... não feche esta tela.";
  tela.status.className = "status show loading";
  let r;
  try {
    r = await pedirAoN8n("notas-fiscais", { acao: "emitir", confirmar: "1", confirmarRepetida: tela.confirmaRepetida ? "1" : "", ...pedido });
  } catch (err) {
    r = { ok: false, semResposta: true, mensagem: "A conexão caiu durante o envio. A nota pode ter saído: veja a lista abaixo antes de tentar de novo." };
  }
  nfEnviando = false;
  carregarNotas();
  if (!(r && r.ok && r.nota)) {
    tela.voltar.disabled = false;
    tela.status.className = "status show error";
    if (r && r.semResposta) {
      tela.status.textContent = (r.mensagem || "Não sei se a nota saiu. Confira antes de tentar de novo.") + (tela.boleto ? " O boleto ainda não foi criado." : "");
      tela.emitir.disabled = true; // só depois de conferir, pela lista
      return;
    }
    tela.status.textContent = ((r && r.mensagem) || "A nota não foi emitida.") + (tela.boleto ? " Nenhum boleto foi criado." : "");
    // Recusada: a mesma conferência pode ser corrigida e emitida de novo (o número muda sozinho).
    tela.emitir.disabled = !(r && r.recusada);
    return;
  }
  nfConferencia.innerHTML = "";
  nfConferencia.append(nfQuadroEmitida(r.nota, r.ambiente));
  const boletoArea = document.createElement("div");
  nfConferencia.append(boletoArea);
  if (tela.boleto && r.ambiente !== "Testes") {
    await nfBoletoDaNota(r.nota, tela.boleto, boletoArea);
  } else if (r.ambiente !== "Testes") {
    // Nota sem boleto também vai para o A receber (sem previsão de pagamento).
    pedirAoN8n("cobrancas", { acao: "registrar-nota", notaId: r.nota.id }).then(() => cobCarregar({ sincronizar: false })).catch(() => {});
    // E pergunta se manda a nota por e-mail ao financeiro do cliente (22/11/2026).
    nfMontarEnvioEmail(boletoArea, { ...r.nota, clienteId: (nfCliente && nfCliente.id) || r.nota.clienteId });
  }
  const outra = nfBotao("Emitir outra nota", "botao-secundario", () => {
    nfLimparFormulario();
    nfConferencia.classList.add("hidden");
    nfConferencia.innerHTML = "";
    nfCampos.busca.focus();
  });
  nfConferencia.append(outra);
  if (r.avisoRegistro) nfConferencia.append(nfAviso("Atenção", r.avisoRegistro));
  mostrarToast(`Nota nº ${r.nota.numeroNota} emitida.`);
  painelCarregarNotas();
  painelCarregarFaturamento(true);
}

// Boleto da nota que acabou de sair: a conta da nota no A receber vira o boleto (sem contar em dobro). Se o Asaas
// falhar, a nota continua valendo e o botão tenta de novo com o mesmo pedido (nunca cria boleto em dobro).
async function nfBoletoDaNota(nota, boleto, area) {
  const plano = boleto.plano;
  if (!nfBoletoGrupo) nfBoletoGrupo = crypto.randomUUID();
  const grupo = nfBoletoGrupo;
  const existente = nfBoletoCriado && nfBoletoCriado.existente && nfBoletoCriado.grupo === grupo;
  const servico = nfCampos.servico.value.trim().replace(/\s+/g, " ").slice(0, 300);
  const tentar = async () => {
    area.innerHTML = "";
    const st = document.createElement("div");
    st.className = "status show loading";
    st.textContent = "Nota emitida. Criando o boleto no Asaas...";
    area.append(st);
    let rb;
    try {
      if (existente) {
        // Boleto antigo, criado antes da nota (ciclo de antes de 21/11): só liga os dois.
        rb = await pedirAoN8n("cobrancas", { acao: "ligar-nota", grupo, notaId: nota.id });
      } else {
        const rn = await pedirAoN8n("cobrancas", { acao: "registrar-nota", notaId: nota.id });
        if (!rn || !rn.ok || !rn.id) throw new Error((rn && rn.mensagem) || "a nota não entrou no A receber");
        rb = await pedirAoN8n("cobrancas", { acao: "criar", grupo, clienteId: nfCliente ? nfCliente.id : "", origem: "nota", recebimentoId: rn.id,
          servico, valor: Number(plano.total || 0).toFixed(2), material: Number(boleto.material || 0).toFixed(2),
          parcelas: String(plano.n), vencimentos: JSON.stringify(plano.vencimentos) });
      }
    } catch (err) {
      rb = { ok: false, mensagem: "a conexão caiu. Tente de novo: o sistema confere antes e nunca cria boleto em dobro." };
    }
    area.innerHTML = "";
    if (rb && rb.ok && (rb.cobrancas || []).length) {
      area.append(nfQuadroBoleto(rb.cobrancas));
      nfBoletoZerar();
      cobCarregar({ sincronizar: false });
      // Boleto novo: o e-mail sai sozinho; aqui aparece a confirmação (ou o motivo de não ter saído).
      if (!existente) cobConfirmarEmail((cobBaseDoGrupo(rb.cobrancas) || {}).id, area);
      return;
    }
    const erro = document.createElement("div");
    erro.className = "status show error";
    erro.textContent = "A nota saiu, mas o boleto não: " + ((rb && rb.mensagem) || "o Asaas não respondeu.") + " A nota já está em Financeiro › A receber.";
    area.append(erro, nfBotao("Tentar o boleto de novo", "", tentar));
    cobCarregar({ sincronizar: false });
  };
  await tentar();
}

// Nota por e-mail ao financeiro do cliente (pedido do dono, 22/11/2026). Cliente sem boleto: depois de emitir, o
// sistema pergunta se manda a nota (PDF) e quais documentos da pasta do cliente vão junto. Sai do e-mail adm: 1º e-mail
// no Para e todos os outros no Cc, juntos (sem cópia oculta). Também pela lista ("Enviar por e-mail").
const NF_PASTAS_EMAIL = { orcamento: "Orçamento", recibo: "Recibo", comunicado: "Comunicado", laudo: "Laudo" };
async function nfMontarEnvioEmail(area, nota) {
  area.innerHTML = "";
  const caixa = document.createElement("div");
  caixa.className = "moldura nf-emitida nf-envio";
  const titulo = document.createElement("div");
  titulo.className = "moldura-titulo";
  titulo.textContent = "Enviar a nota por e-mail ao financeiro?";
  const carregando = document.createElement("div");
  carregando.className = "status show loading";
  carregando.textContent = "Vendo os e-mails do cliente e os documentos da pasta...";
  caixa.append(titulo, carregando);
  area.append(caixa);
  let pe = null, arqs = null;
  try {
    [pe, arqs] = await Promise.all([
      pedirAoN8n("cobrancas", { acao: "preparar-email", notaId: nota.id }),
      nota.clienteId ? pedirAoN8n("arquivos", { acao: "cliente", clienteId: nota.clienteId }).catch(() => null) : null,
    ]);
  } catch (err) {
    pe = { ok: false, mensagem: "Não consegui falar com o servidor. O n8n está ligado?" };
  }
  carregando.remove();
  if (!pe || !pe.ok) {
    caixa.append(nfAviso("Não dá para enviar: ", (pe && pe.mensagem) || "tente de novo em instantes."));
    return;
  }
  const d = pe.destinos || {};
  caixa.append(nfLinha("Para", d.para));
  if (d.cc) caixa.append(nfLinha("Cc", d.cc));
  if (d.cco) caixa.append(nfLinha("Cco (cópia oculta)", d.cco));
  caixa.append(nfLinha("Sempre vai", `Nota fiscal nº ${pe.numero || nota.numeroNota || "?"} (PDF)`));
  const docs = ((arqs && arqs.ok && arqs.itens) || [])
    .filter((x) => NF_PASTAS_EMAIL[x.pasta] && x.arquivo && !x.substituidoPor)
    .sort((a, b) => String(b.data || "").localeCompare(String(a.data || "")))
    .slice(0, 12);
  const sub = document.createElement("div");
  sub.className = "moldura-titulo nf-conf-sub";
  sub.textContent = "Anexar também (opcional)";
  caixa.append(sub);
  const marcas = [];
  if (!docs.length) {
    const p = document.createElement("p");
    p.className = "doc-hint";
    p.textContent = arqs && arqs.ok ? "Nenhum outro documento na pasta deste cliente." : "Não consegui ler a pasta do cliente: dá para mandar só a nota.";
    caixa.append(p);
  }
  for (const x of docs) {
    const l = document.createElement("label");
    l.className = "checkbox-linha";
    const c = document.createElement("input");
    c.type = "checkbox";
    c.value = x.id;
    const sp = document.createElement("span");
    // O título do app já começa com o tipo ("Laudo · Cliente"); só acrescenta quando não começa.
    const nomeTipo = NF_PASTAS_EMAIL[x.pasta];
    const tituloDoc = x.titulo || "sem título";
    sp.textContent = `${tituloDoc.startsWith(nomeTipo) ? tituloDoc : nomeTipo + " · " + tituloDoc}${x.data ? " · " + nfData(x.data) : ""}`;
    l.append(c, sp);
    caixa.append(l);
    marcas.push(c);
  }
  const status = document.createElement("div");
  status.className = "status";
  const acoes = document.createElement("div");
  acoes.className = "nf-acoes";
  // Um pedido por painel: clique duplo não manda duas vezes; se falhar, o mesmo pedido tenta de novo.
  const pedido = crypto.randomUUID();
  const enviar = nfBotao("Enviar e-mail", "", async () => {
    enviar.disabled = true;
    naoAgora.disabled = true;
    marcas.forEach((m) => (m.disabled = true));
    status.className = "status show loading";
    status.textContent = "Enviando o e-mail...";
    let r;
    try {
      r = await pedirAoN8n("cobrancas", { acao: "enviar-nota", notaId: nota.id, pedido,
        documentos: JSON.stringify(marcas.filter((m) => m.checked).map((m) => m.value)) });
    } catch (err) {
      r = { ok: false, mensagem: "A conexão caiu. Veja o histórico da conta em Financeiro › A receber antes de tentar de novo." };
    }
    status.className = `status show ${r && r.ok ? "ok" : "error"}`;
    status.textContent = (r && r.mensagem) || "Não sei se o e-mail saiu.";
    if (r && r.ok) {
      acoes.remove();
      mostrarToast("E-mail da nota enviado.");
      return;
    }
    if (!/já foi pedido/.test((r && r.mensagem) || "")) {
      enviar.disabled = false;
      naoAgora.disabled = false;
      marcas.forEach((m) => (m.disabled = false));
    }
  });
  const naoAgora = nfBotao("Agora não", "botao-secundario", () => {
    area.innerHTML = "";
    mostrarToast("A nota não foi enviada. Dá para enviar depois pela lista de notas (Enviar por e-mail).");
  });
  acoes.append(enviar, naoAgora);
  caixa.append(status, acoes);
}

// Os boletos que saíram junto com a nota, com o link para mandar.
function nfQuadroBoleto(cobrancas) {
  const q = document.createElement("div");
  q.className = "moldura nf-emitida nf-boleto-feito";
  const t = document.createElement("div");
  t.className = "moldura-titulo";
  t.textContent = cobrancas.length > 1 ? `${cobrancas.length} boletos criados no Asaas` : "Boleto criado no Asaas";
  q.append(t);
  cobrancas.forEach((c, i) => {
    q.append(nfLinha(cobrancas.length > 1 ? `${i + 1}º boleto` : "Boleto", `${nfReais(Number(c.valor))} · vence ${dataBonita(c.vencimento)}`));
    const acoes = document.createElement("div");
    acoes.className = "nf-acoes";
    if (c.link) {
      acoes.append(nfBotao("Abrir boleto", "", () => window.open(c.link, "_blank", "noopener")));
      acoes.append(nfBotao("Copiar link", "botao-secundario", () => copiarTexto(c.link, "Link do boleto copiado.")));
      acoes.append(nfBotao("Mandar no WhatsApp", "botao-secundario", () => cobWhatsapp(c)));
    }
    q.append(acoes);
  });
  const dica = document.createElement("p");
  dica.className = "doc-hint";
  dica.textContent = "Já está em Financeiro › A receber, com a descrição \"Referente à NFS-e nº …\" desta nota. O sistema manda ao cliente, do e-mail adm, o boleto e a nota em PDF em instantes; depois um lembrete 1 dia antes de vencer e, se atrasar, um aviso a cada 3 dias.";
  q.append(dica);
  return q;
}

function nfLimparFormulario() {
  nfTirarCliente();
  nfBoletoPadrao();
  nfCampos.servico.value = "";
  nfCampos.valor.value = "";
  nfCampos.material.value = "";
  nfValoresDoTexto = null;
  nfTipoValor.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === "total"));
  document.getElementById("nf-material-bloco").classList.add("hidden");
  ajustarAlturaAuto(nfCampos.servico);
  nfAtualizarPrevia();
}

document.getElementById("nf-cancelar").addEventListener("click", () => {
  if (nfEnviando) return;
  nfLimparFormulario();
  nfDesfazerConferencia();
  mostrarToast("Formulário limpo.");
});
