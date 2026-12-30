// Notas fiscais: emitir outra igual, cancelar e a lista de notas.

// ----- Emitir outra igual (16/11/2026) -----
// O dono pede muito "emite outra igual, só muda tal coisa". O botão em cada nota da lista preenche o formulário
// com o cliente, o serviço e os valores dela; nada é enviado: ele ajusta, confere e emite como sempre.
// A descrição guardada é "<serviço> <valores> <dados de pagamento>": aqui ela é separada de volta nessas partes.
function nfSepararDescricao(descricao) {
  const texto = String(descricao || "").replace(/\s+/g, " ").trim();
  // O fim é o bloco do banco ou, desde 20/11/2026, o link do boleto ("Pagamento por boleto..." / "Pagamento em N boletos...").
  const marcas = ["Dados para pagamento - ", "Pagamento por boleto", "Pagamento em "].map((m) => texto.indexOf(m)).filter((i) => i >= 0);
  const iPagamento = marcas.length ? Math.min(...marcas) : -1;
  let corpo = (iPagamento >= 0 ? texto.slice(0, iPagamento) : texto).trim();
  const numero = (s) => Number(String(s).replace(/\./g, "").replace(",", "."));
  const reais = "R\\$\\s*[\\d.]+,\\d{2}";
  const separado = corpo.match(new RegExp(`\\s*Valor material = R\\$\\s*([\\d.]+,\\d{2})\\.\\s*Valor mão de obra = ${reais}\\.\\s*Valor total = ${reais}\\.?$`));
  const incluso = corpo.match(new RegExp(`\\s*Materiais incluídos no valor\\.\\s*Valor total = ${reais}\\.?$`));
  const soTotal = corpo.match(new RegExp(`\\s*Valor total = ${reais}\\.?$`));
  let tipo = "total";
  let material = 0;
  if (separado) {
    tipo = "separado";
    material = numero(separado[1]);
    corpo = corpo.slice(0, separado.index);
  } else if (incluso) {
    tipo = "incluso";
    corpo = corpo.slice(0, incluso.index);
  } else if (soTotal) corpo = corpo.slice(0, soTotal.index);
  return { servico: corpo.trim(), tipo, material };
}

async function nfRepetirNota(n) {
  if (nfEnviando) return;
  await garantirCadastrosCarregados();
  if (!cadastros.some((c) => c.id === n.clienteId)) {
    mostrarToast("O cliente desta nota não está mais no cadastro.", null, "erro");
    return;
  }
  const partes = nfSepararDescricao(n.descricao);
  await nfEscolherCliente(n.clienteId);
  // O valor e os valores do texto da nota antiga já trazem a taxa do boleto (quando ela foi somada): tira, senão o
  // formulário soma de novo (02/12/2026). Nota com boleto = descrição com "Pagamento por boleto" / "Pagamento em N boletos".
  let valorBase = Number(n.valor || 0);
  const boletosAntigos = /Pagamento por boleto/.test(n.descricao || "") ? 1 : Number((/Pagamento em (\d+) boletos/.exec(n.descricao || "") || [])[1] || 0);
  if (boletosAntigos > 0) {
    const taxaAntiga = Math.round(boletosAntigos * taxaBoletoDoCliente(n.clienteId) * 100) / 100;
    if (taxaAntiga > 0 && valorBase > taxaAntiga) {
      partes.servico = nfTiraTaxaDoTexto(partes.servico, valorBase, taxaAntiga);
      valorBase = Math.round((valorBase - taxaAntiga) * 100) / 100;
    }
  }
  nfCampos.servico.value = partes.servico;
  porValorNoCampo(nfCampos.valor, valorBase);
  nfTipoValor.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === partes.tipo));
  document.getElementById("nf-material-bloco").classList.toggle("hidden", partes.tipo !== "separado");
  porValorNoCampo(nfCampos.material, partes.tipo === "separado" ? partes.material : 0);
  // Valores da nota antiga valem para este texto; mexeu no texto, escreve o valor nele e aprimora de novo.
  nfValoresDoTexto = partes.servico.trim();
  ajustarAlturaAuto(nfCampos.servico);
  nfAtualizarPrevia();
  nfDesfazerConferencia();
  formNota.scrollIntoView({ behavior: "smooth", block: "start" });
  mostrarToast(`Formulário preenchido com a nota nº ${n.numeroNota || "?"}. Ajuste o que mudou e confira antes de emitir.`);
}

async function nfConferirNota(id, botao) {
  botao.disabled = true;
  botao.textContent = "Consultando o governo...";
  let r;
  try {
    r = await pedirAoN8n("notas-fiscais", { acao: "conferir", notaId: id });
  } catch (err) {
    r = { ok: false, mensagem: "Não consegui falar com o servidor." };
  }
  mostrarToast((r && r.mensagem) || "Não consegui conferir agora.", null, r && r.ok ? undefined : "erro");
  carregarNotas();
}

const NF_ROTULOS = { Emitida: "Emitida", Recusada: "Recusada", "Sem resposta": "Sem resposta", Enviando: "Enviando", Cancelada: "Cancelada" };

// ----- Cancelar nota (16/11/2026) -----
// "Cancelar nota" em cada nota emitida abre, ali mesmo, o motivo que o governo pede (erro na emissão, serviço não
// prestado ou outros) e a justificativa (15 a 255 caracteres, regra do governo). O fluxo assina o cancelamento com
// o certificado do CNPJ que emitiu. A nota não some: fica na lista com o selo vermelho "Cancelada", a data e o motivo.
// Nota já cancelada no portal: cancelar por aqui faz o governo avisar que já está, e o sistema só marca.
const NF_ICONE_CANCELADA = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>';
const NF_MOTIVOS = [
  { valor: "1", texto: "Erro na emissão" },
  { valor: "2", texto: "Serviço não prestado" },
  { valor: "9", texto: "Outros" },
];
let nfCancelando = false;

function nfSeloCancelada(texto) {
  const selo = document.createElement("span");
  selo.className = "nf-selo nf-selo-cancelada";
  selo.innerHTML = NF_ICONE_CANCELADA;
  selo.append(document.createTextNode(texto || "Cancelada"));
  return selo;
}

function nfAbrirCancelamento(li, nota, botaoAbrir) {
  document.querySelectorAll(".nf-cancelar").forEach((f) => f.remove());
  document.querySelectorAll(".nf-botao-cancelar").forEach((b) => b.classList.remove("hidden"));
  botaoAbrir.classList.add("hidden");
  const caixa = document.createElement("div");
  caixa.className = "moldura nf-cancelar";
  const titulo = document.createElement("div");
  titulo.className = "moldura-titulo";
  titulo.textContent = `Cancelar a nota nº ${nota.numeroNota || "?"}` + (nota.ambiente === "Testes" ? " (teste)" : "");
  const aviso = document.createElement("p");
  aviso.className = "nf-cancelar-aviso";
  aviso.textContent = "O cancelamento vai para o governo e não tem volta. A nota continua aqui, marcada como cancelada.";

  const rotuloMotivo = document.createElement("label");
  rotuloMotivo.textContent = "Motivo";
  const grupo = document.createElement("div");
  grupo.className = "opcoes nf-tipo-valor";
  NF_MOTIVOS.forEach((m) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "opcao";
    b.dataset.valor = m.valor;
    b.textContent = m.texto;
    grupo.append(b);
  });

  const idCampo = "nf-justificativa-" + nota.id;
  const rotuloJust = document.createElement("label");
  rotuloJust.htmlFor = idCampo;
  rotuloJust.textContent = "Justificativa (vai para o governo)";
  const campo = document.createElement("textarea");
  campo.id = idCampo;
  campo.rows = 2;
  campo.maxLength = 255;
  campo.placeholder = "Ex.: faltou o número do pedido de compra; será emitida outra nota no lugar.";
  const contador = document.createElement("p");
  contador.className = "placeholder-text nf-contador";
  const contar = () => {
    const n = campo.value.trim().replace(/\s+/g, " ").length;
    contador.textContent = n < 15 ? `${n} de 255 caracteres (mínimo 15)` : `${n} de 255 caracteres`;
  };
  contar();
  campo.addEventListener("input", () => { contar(); ajustarAlturaAuto(campo); });

  const linha = document.createElement("label");
  linha.className = "checkbox-linha";
  const certeza = document.createElement("input");
  certeza.type = "checkbox";
  const s = document.createElement("span");
  s.textContent = "Entendo que o cancelamento não tem volta";
  linha.append(certeza, s);

  const status = document.createElement("div");
  status.className = "status";
  status.setAttribute("role", "status");
  const mostrar = (tipo, msg) => { status.textContent = msg; status.className = msg ? `status show ${tipo}` : "status"; };
  configurarGrupo(grupo, () => mostrar("", ""));

  const acoes = document.createElement("div");
  acoes.className = "nf-acoes";
  const fechar = () => { caixa.remove(); botaoAbrir.classList.remove("hidden"); };
  const confirmar = nfBotao("Cancelar a nota", "botao-perigo-cheio", async () => {
    if (nfCancelando) return;
    const motivo = escolhaDoGrupo(grupo);
    const justificativa = campo.value.trim().replace(/\s+/g, " ");
    if (!motivo) return mostrar("error", "Escolha o motivo.");
    if (justificativa.length < 15) return mostrar("error", "A justificativa precisa ter pelo menos 15 caracteres (regra do governo).");
    if (!certeza.checked) return mostrar("error", 'Marque "Entendo que o cancelamento não tem volta".');
    nfCancelando = true;
    confirmar.disabled = true;
    voltar.disabled = true;
    mostrar("loading", "Enviando o cancelamento ao governo... não feche esta tela.");
    let r;
    try {
      r = await pedirAoN8n("notas-fiscais", { acao: "cancelar", confirmar: "1", notaId: nota.id, motivo, justificativa });
    } catch (err) {
      r = { ok: false, mensagem: "A conexão caiu. Tente de novo: se o cancelamento já tiver sido registrado, o sistema reconhece." };
    }
    nfCancelando = false;
    if (r && r.ok) {
      mostrarToast(r.mensagem || "Nota cancelada.");
      carregarNotas();
      painelCarregarNotas();
      painelCarregarFaturamento(true);
      nfBoletosDaNotaCancelada(nota);
      return;
    }
    confirmar.disabled = false;
    voltar.disabled = false;
    mostrar("error", (r && r.mensagem) || "O cancelamento não foi feito.");
  });
  const voltar = nfBotao("Voltar", "botao-secundario", fechar);
  acoes.append(confirmar, voltar);
  caixa.append(titulo, aviso, rotuloMotivo, grupo, rotuloJust, campo, contador, linha, acoes, status);
  li.append(caixa);
  ajustarAlturaAuto(campo);
  caixa.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function carregarNotas() {
  nfListaStatus.textContent = "Carregando...";
  let r;
  try {
    r = await pedirAoN8n("notas-fiscais", { acao: "listar" });
  } catch (err) {
    nfListaStatus.textContent = "Não consegui carregar as notas. O n8n está ligado?";
    return;
  }
  if (!r || !r.ok) {
    nfListaStatus.textContent = (r && r.mensagem) || "Não consegui carregar as notas.";
    return;
  }
  nfAmbiente = r.ambiente || "";
  document.getElementById("nf-aviso-testes").classList.toggle("hidden", nfAmbiente !== "Testes");
  // Em produção, as notas de teste não aparecem; no ambiente de testes, aparecem marcadas.
  // Da mais recente para a mais antiga pela data de emissão (cada CNPJ tem a própria numeração).
  // Sem data de emissão (erro ou em andamento) fica no topo.
  const quando = (n) => String(n.emitidaEm || "9999");
  const notas = (r.notas || [])
    .filter((n) => nfAmbiente === "Testes" || n.ambiente !== "Testes")
    .sort((a, b) => quando(b).localeCompare(quando(a)))
    .slice(0, 50);
  nfLista.innerHTML = "";
  nfListaStatus.textContent = notas.length ? "" : "Nenhuma nota emitida pelo sistema ainda.";
  notas.forEach((n) => {
    const li = document.createElement("li");
    const cancelada = n.status === "Cancelada";
    li.className = "nf-item" + (cancelada ? " nf-item-cancelada" : "");
    const topo = document.createElement("div");
    topo.className = "nf-item-topo";
    const numero = document.createElement("strong");
    numero.textContent = n.numeroNota ? `Nota nº ${n.numeroNota}` : `Pedido nº ${n.numeroDps}`;
    const rotulo = (NF_ROTULOS[n.status] || n.status) + (n.ambiente === "Testes" ? " · teste" : "");
    let selo;
    if (cancelada) selo = nfSeloCancelada(rotulo);
    else {
      selo = document.createElement("span");
      selo.className = "nf-selo nf-selo-" + String(n.status || "").toLowerCase().replace(/\s+/g, "-");
      selo.textContent = rotulo;
    }
    const valor = document.createElement("span");
    valor.className = "nf-item-valor";
    valor.textContent = nfReais(Number(n.valor || 0));
    topo.append(numero, selo, valor);
    const quem = document.createElement("div");
    quem.className = "nf-item-quem";
    quem.textContent = [n.tomadorNome, nfData(n.competencia), n.emissor].filter(Boolean).join(" · ");
    li.append(topo, quem);
    if (n.status === "Recusada" && n.erro) {
      const e = document.createElement("div");
      e.className = "placeholder-text nf-item-erro";
      e.textContent = n.erro;
      li.append(e);
    }
    if (cancelada) {
      const c = document.createElement("div");
      c.className = "nf-item-cancelamento";
      c.textContent = ["Cancelada" + (n.canceladaEm ? " em " + nfData(new Date(new Date(n.canceladaEm).getTime() - 3 * 3600 * 1000).toISOString()) : ""), n.motivoCancelamento].filter(Boolean).join(" · ");
      li.append(c);
    }
    const acoes = document.createElement("div");
    acoes.className = "nf-acoes";
    if ((n.status === "Emitida" || cancelada) && n.chave) nfBotoesDaNota(acoes, n, n.ambiente);
    if ((n.status === "Emitida" || cancelada) && n.clienteId) {
      acoes.append(nfBotao("Emitir outra igual", "botao-secundario", () => nfRepetirNota(n)));
    }
    if (n.status === "Emitida" && n.chave && n.clienteId && n.ambiente !== "Testes") {
      acoes.append(nfBotao("Enviar por e-mail", "botao-secundario", () => {
        let area = li.querySelector(".nf-envio-area");
        if (area) { area.remove(); return; }
        area = document.createElement("div");
        area.className = "nf-envio-area";
        li.append(area);
        nfMontarEnvioEmail(area, n);
      }));
    }
    if (n.status === "Emitida" && n.chave) {
      const b = nfBotao("Cancelar nota", "botao-secundario botao-perigo nf-botao-cancelar", () => nfAbrirCancelamento(li, n, b));
      acoes.append(b);
    }
    if (n.status === "Sem resposta" || n.status === "Enviando") {
      const b = nfBotao("Conferir no governo", "", () => nfConferirNota(n.id, b));
      acoes.append(b);
    }
    if (acoes.children.length) li.append(acoes);
    nfLista.append(li);
  });
}

formNota.addEventListener("submit", nfConferir);
document.getElementById("aba-doc-notas").addEventListener("click", () => {
  garantirCadastrosCarregados();
  carregarNotas();
  requestAnimationFrame(() => ajustarAlturaAuto(nfCampos.servico));
});
nfAtualizarPrevia();
