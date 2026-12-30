// Cobranças: pedidos ao servidor e a janela de detalhe, baixa e data nova.

// --- Pedidos ao servidor ---
// Confirmação do e-mail automático (24/11/2026, dono): depois de criar o boleto, o sistema manda o e-mail ao
// financeiro do cliente em segundo plano. Aqui o app acompanha o histórico da conta e avisa se SAIU (e para quem),
// se o cliente não tem e-mail ou se deu erro. Nada aqui muda dados: só lê (e, se demorar, pede uma conferência).
function cobBaseDoGrupo(cobrancas) {
  const lista = (cobrancas || []).filter((c) => c && c.id);
  return lista.find((c) => c.parcela == null) || lista.sort((a, b) => Number(a.parcela) - Number(b.parcela))[0] || null;
}
async function cobConfirmarEmail(id, onde) {
  if (!id) return;
  const inicio = Date.now();
  let linha = null;
  if (onde) {
    linha = document.createElement("div");
    linha.className = "status show loading";
    linha.textContent = "Enviando o e-mail ao financeiro do cliente...";
    onde.append(linha);
  }
  const fim = (tipo, texto) => {
    if (linha) { linha.className = "status show " + (tipo === "ok" ? "ok" : "error"); linha.textContent = texto; }
    mostrarToast(texto, { rotulo: "Ok", aoClicar() {} }, tipo === "ok" ? "" : "erro");
  };
  let pediuConferencia = false;
  while (Date.now() - inicio < 4 * 60000) {
    await new Promise((r) => setTimeout(r, 10000));
    if (!pediuConferencia && Date.now() - inicio > 70000) {
      pediuConferencia = true;
      pedirAoN8n("cobrancas", { acao: "sincronizar" }).catch(() => {});
    }
    let r;
    try { r = await pedirAoN8n("cobrancas", { acao: "historico", id }); } catch (err) { continue; }
    const novos = ((r && r.eventos) || []).filter((e) => new Date(e.quando).getTime() >= inicio - 5 * 60000);
    const saiu = novos.find((e) => e.tipo === "email-criado");
    if (saiu) return fim("ok", "✓ " + saiu.texto);
    if (novos.some((e) => e.tipo === "sem-email")) return fim("erro", "O e-mail NÃO foi enviado: o cliente não tem e-mail do financeiro. Mande o boleto pelo WhatsApp.");
    const falhou = novos.find((e) => e.tipo === "erro" && /e-mail/i.test(e.texto || ""));
    if (falhou) return fim("erro", falhou.texto);
  }
  fim("erro", "O e-mail do boleto ainda não saiu. O sistema tenta de novo sozinho: a confirmação aparece no histórico da conta (Financeiro › A receber) e, se der erro, em Precisa de você.");
}

async function cobPedir(dados, botao, ok) {
  if (botao) botao.disabled = true;
  try {
    const r = await pedirAoN8n("cobrancas", dados);
    if (!r || !r.ok) {
      mostrarToast((r && r.mensagem) || "Não deu certo. Nada mudou.", null, "erro");
      return null;
    }
    if (ok) mostrarToast(r.mensagem || ok);
    await cobCarregar({ sincronizar: false });
    return r;
  } catch (err) {
    mostrarToast("Não consegui falar com o servidor. Nada mudou.", null, "erro");
    return null;
  } finally {
    if (botao) botao.disabled = false;
  }
}
async function cobCancelar(x, botao) {
  const ok = await cobConfirmar("Cancelar esta cobrança?", x.asaasId
    ? `O boleto de ${dinheiro(x.valor)} de ${x.cliente} sai do Asaas (sem taxa) e o cliente não consegue mais pagar por ele.`
    : `A conta de ${dinheiro(x.valor)} de ${x.cliente} sai do A receber.`, "Sim, cancelar", true);
  if (ok) await cobPedir({ acao: "cancelar", id: x.id }, botao, "Cancelada.");
}
async function cobTentarDeNovo(x, botao) {
  await cobPedir({ acao: "criar", grupo: x.grupo, clienteId: x.clienteId, valor: String(x.valor), servico: x.descricao || "Serviço", parcelas: String(x.parcelas || 1), vencimentos: "[]" }, botao, "Pedido enviado ao Asaas.");
}
async function cobConciliar(c, x, botao) {
  await cobPedir({ acao: "conciliar", conciliacaoId: c.id, id: x.id }, botao, "Baixa feita.");
}
// PIX sem cobrança (28/11/2026). Três escolhas, sempre do dono:
//  - Serviço avulso: cliente CPF sem recibo nem nota. Vira conta já recebida ("Avulso – nome da conta que enviou") e
//    entra no Recebido no mês (o medidor do MEI continua só com as notas).
//  - Transferência minha: dinheiro dele mesmo (conta antiga → nova, entre os CNPJs). Ele escolhe se conta ou não.
//  - Anotar: outro motivo (devolução, empréstimo...). Fora dos recebidos.
const COB_TIPO_PIX = { avulso: "Serviço avulso", transferencia: "Transferência minha", anotar: "Anotado" };
function cobClassificar(c, tipo) {
  let texto, contar, chamado, sempre, dataServico;
  const quem = c.pagador || "este pagador";
  const titulos = { avulso: "Serviço avulso", transferencia: "Transferência minha", anotar: "Anotar esta entrada" };
  const explica = {
    avulso: `Fica registrado como serviço recebido de "Avulso – ${c.pagador || "sem nome"}" e entra no Recebido no mês. Não entra no medidor do MEI (só notas).`,
    transferencia: "Dinheiro seu, de outra conta sua. Você escolhe se conta nos recebidos do mês.",
    anotar: "Fica guardado com o seu texto, fora dos recebidos do mês.",
  };
  cobAbrirDialogo({
    titulo: titulos[tipo],
    texto: `Entrou ${dinheiro(c.valor)} no Asaas do ${c.conta}${c.pagador ? ` (${c.pagador})` : ""} em ${dataBonita(c.data)}. ${explica[tipo]}`,
    botaoOk: "Guardar",
    montar: (campos) => {
      if (tipo === "transferencia") {
        contar = cobCampo(campos, "Conta nos recebidos do mês?", "select");
        contar.append(new Option("Não conta", ""), new Option("Sim, conta", "sim"));
      }
      texto = cobCampo(campos, tipo === "avulso" ? "O que foi (opcional)" : tipo === "anotar" ? "De onde e por quê" : "Observação (opcional)", "text",
        tipo === "anotar" ? c.anotacao || "" : "", { maxLength: 300,
          placeholder: tipo === "avulso" ? "Ex.: troca de chuveiro" : tipo === "anotar" ? "Ex.: devolução de compra; empréstimo" : "Ex.: saldo da conta antiga" });
      const chs = c.chamados || [];
      // Quando o serviço foi feito (28/11/2026): começa no dia do PIX (ou do chamado escolhido); o pagamento continua
      // com a data do PIX.
      if (tipo === "avulso") dataServico = cobCampo(campos, "Quando o serviço foi feito", "date", c.data, { max: hojeISO() });
      if (tipo === "avulso" && chs.length) {
        chamado = cobCampo(campos, "Chamado deste serviço (opcional)", "select");
        chamado.append(new Option("Nenhum", ""));
        chs.forEach((h) => chamado.append(new Option(`nº ${h.numero || "?"} · ${h.cliente || "sem cliente"} · ${dataBonita(h.dia).slice(0, 5)}${h.bate ? " · mesmo valor" : ""}`, h.id)));
        const bate = chs.find((h) => h.bate);
        if (bate) { chamado.value = bate.id; dataServico.value = bate.dia; }
        chamado.addEventListener("change", () => { const h = chs.find((y) => y.id === chamado.value); if (h) dataServico.value = h.dia; });
      }
      const l = cobEl("label", "cob-check");
      sempre = cobEl("input");
      sempre.type = "checkbox";
      l.append(sempre, document.createTextNode(` Sempre tratar assim os próximos PIX de ${quem}`));
      campos.append(l);
    },
    aoConfirmar: async () => {
      const t = texto.value.trim();
      if (tipo === "anotar" && !t) return "Escreva de onde veio o dinheiro.";
      if (dataServico && (!dataServico.value || dataServico.value > hojeISO())) return "Escolha quando o serviço foi feito (hoje ou antes).";
      const r = await cobPedir({ acao: "classificar", conciliacaoId: c.id, tipo, texto: t, contar: contar ? contar.value : "",
        chamadoId: chamado ? chamado.value : "", sempre: sempre.checked ? "sim" : "", dataServico: dataServico ? dataServico.value : "" }, null, "Guardado.");
      return r ? "" : "Não deu certo: tente de novo.";
    },
  });
}
// Transferência e Anotar num botão só (28/11/2026, pedido do dono): conta ou não nos recebidos, de onde e por quê
// (opcional) e "sempre tratar assim". Contou = vira conta recebida (transferência que conta). Não contou: com texto
// fica anotada; sem texto, guardada como transferência sua.
function cobAnotarOuTransferir(c) {
  let contar, texto, sempre, ehTransf;
  const quem = c.pagador || "este pagador";
  cobAbrirDialogo({
    titulo: "Transferência / anotar",
    texto: `Entrou ${dinheiro(c.valor)} no Asaas do ${c.conta}${c.pagador ? ` (${c.pagador})` : ""} em ${dataBonita(c.data)}.`,
    botaoOk: "Guardar",
    montar: (campos) => {
      // 28/11/2026 (dono): o tipo é escolha dele (antes o texto decidia e a etiqueta "Transferência minha" sumia).
      ehTransf = cobCampo(campos, "É transferência sua?", "select");
      ehTransf.append(new Option("Sim, transferência minha", "sim"), new Option("Não, outro motivo (anotar)", ""));
      contar = cobCampo(campos, "Conta nos recebidos do mês?", "select");
      contar.append(new Option("Não conta", ""), new Option("Sim, conta", "sim"));
      texto = cobCampo(campos, "De onde e por quê (opcional)", "text", "", { maxLength: 300, placeholder: "Ex.: saldo da conta antiga; empréstimo; devolução" });
      const l = cobEl("label", "cob-check");
      sempre = cobEl("input");
      sempre.type = "checkbox";
      l.append(sempre, document.createTextNode(` Sempre tratar assim os próximos PIX de ${quem}`));
      campos.append(l);
    },
    aoConfirmar: async () => {
      const t = texto.value.trim();
      const conta = contar.value === "sim";
      const tipo = ehTransf.value === "sim" ? "transferencia" : "anotar";
      if (tipo === "anotar" && !t) return "Escreva de onde e por que veio o dinheiro.";
      const r = await cobPedir({ acao: "classificar", conciliacaoId: c.id, tipo, texto: t, contar: conta ? "sim" : "",
        sempre: sempre.checked ? "sim" : "" }, null, "Guardado.");
      return r ? "" : "Não deu certo: tente de novo.";
    },
  });
}
// Observação livre de qualquer conta (28/11/2026, dono).
function cobEditarObservacao(x) {
  let campo;
  cobAbrirDialogo({
    titulo: "Observação",
    texto: `${x.cliente || ""} · ${cobOrigemTexto(x)} · ${dinheiro(x.valor)}.`,
    botaoOk: "Salvar",
    montar: (campos) => { campo = cobCampo(campos, "Observação", "text", x.observacoes || "", { maxLength: 500, placeholder: "Ex.: recibo só da mão de obra; o PIX veio com o material junto" }); },
    aoConfirmar: async () => {
      const r = await cobPedir({ acao: "observacao-conta", id: x.id, texto: campo.value.trim() }, null, "Observação salva.");
      if (r && !recEls.pagina.classList.contains("hidden")) recAbrir(recMes);
      return r ? "" : "Não deu certo: tente de novo.";
    },
  });
}
// Editar depois de salvo (28/11/2026, dono): o que foi e, no avulso, quando o serviço foi feito.
function cobEditarAvulso(x) {
  let texto, data;
  const avulso = x.origem === "pix-avulso";
  cobAbrirDialogo({
    titulo: avulso ? "Editar serviço avulso" : "Editar transferência",
    texto: `${x.cliente || ""} · ${dinheiro(x.valorPago ?? x.valor)} pago em ${dataBonita(x.dataRecebimento)}.`,
    botaoOk: "Salvar",
    montar: (campos) => {
      const atual = /^(Serviço avulso \(PIX\)|Transferência entre contas próprias)$/.test(x.descricao || "") ? "" : (x.descricao || "");
      texto = cobCampo(campos, avulso ? "O que foi" : "De onde e por quê", "text", atual, { maxLength: 300, placeholder: avulso ? "Ex.: troca de chuveiro" : "Ex.: saldo da conta antiga" });
      if (avulso) data = cobCampo(campos, "Quando o serviço foi feito", "date", x.dataServico || x.dataRecebimento || "", { max: hojeISO() });
    },
    aoConfirmar: async () => {
      if (data && data.value && data.value > hojeISO()) return "A data do serviço não pode ser depois de hoje.";
      const r = await cobPedir({ acao: "editar-avulso", id: x.id, texto: texto.value.trim(), dataServico: data ? data.value : "" }, null, "Alterado.");
      if (r && typeof recAbrir === "function" && !recEls.pagina.classList.contains("hidden")) recAbrir(recMes);
      return r ? "" : "Não deu certo: tente de novo.";
    },
  });
}
// "Igual da última vez": a mesma escolha (e o mesmo texto) que o dono fez no PIX anterior deste pagador.
async function cobIgualAnterior(c, botao) {
  const a = c.anterior;
  if (!a) return;
  if (a.tipo === "anotar" && !a.texto) return cobClassificar(c, "anotar");
  await cobPedir({ acao: "classificar", conciliacaoId: c.id, tipo: a.tipo, texto: a.texto || "", contar: a.contar ? "sim" : "" }, botao, "Guardado.");
}
async function cobDesfazerEntrada(dados, botao) {
  const ok = await cobConfirmar("Desfazer esta escolha?", "A entrada volta para \"Precisa de você\" e sai dos recebidos (se estava lá). Se havia \"sempre tratar assim\" para este pagador, ele para.", "Sim, desfazer", true);
  if (!ok) return false;
  return !!(await cobPedir({ acao: "desfazer-entrada", ...dados }, botao, "Desfeito."));
}
async function cobEsquecerRegra(chave, botao) {
  await cobPedir({ acao: "esquecer-regra", chave }, botao, "Pronto.");
}
// "Virar cliente": abre o Adicionar cliente já com o CPF/CNPJ (ou o nome) do PIX. Ao salvar, os avulsos dele vão
// para o cadastro novo.
let cobVirarPendente = null;
function cobVirarCliente(x) {
  const nome = String(x.cliente || "").replace(/^Avulso – /, "");
  const doc = String(x.documento || "").replace(/\D/g, "");
  cobVirarPendente = { documento: doc, nome };
  if (cobDialogo.open) cobDialogo.close();
  painelIr("cadastro", '#page-cadastro .subtab[data-subpage="adicionar"]');
  if (doc.length === 11 || doc.length === 14) {
    documentoInput.value = doc;
    documentoInput.dispatchEvent(new Event("input", { bubbles: true }));
  } else {
    semDocumentoBotao.click();
  }
  // O formulário abre depois da consulta: o nome do PIX entra se o campo ainda estiver vazio.
  let n = 0;
  const t = setInterval(() => {
    n++;
    if (!formEntidade.classList.contains("hidden") && !razaoSocialInput.value.trim()) razaoSocialInput.value = nome;
    if (!formEntidade.classList.contains("hidden") || n > 40) clearInterval(t);
  }, 250);
  mostrarToast("Complete o cadastro e salve: os PIX avulsos dele passam para o cliente.");
}

// --- Janela das cobranças (detalhe, baixa, data nova, escolher o par, notas antigas) ---
const cobDialogo = document.getElementById("cob-dialogo");
const cobDialogoForm = document.getElementById("cob-dialogo-form");
let cobDialogoAoConfirmar = null;
function cobAbrirDialogo({ titulo, texto, montar, botaoOk = "Confirmar", perigo = false, semOk = false, aoConfirmar }) {
  document.getElementById("cob-dialogo-titulo").textContent = titulo;
  document.getElementById("cob-dialogo-texto").textContent = texto || "";
  const campos = document.getElementById("cob-dialogo-campos");
  campos.innerHTML = "";
  if (montar) montar(campos);
  const ok = document.getElementById("cob-dialogo-ok");
  ok.textContent = botaoOk;
  ok.classList.toggle("botao-perigo", perigo);
  ok.classList.toggle("hidden", semOk);
  ok.disabled = false;
  document.getElementById("cob-dialogo-voltar").textContent = semOk ? "Fechar" : "Voltar";
  document.getElementById("cob-dialogo-erro").textContent = "";
  cobDialogoAoConfirmar = aoConfirmar || null;
  if (!cobDialogo.open) cobDialogo.showModal();
}
function cobFecharDialogo() {
  if (cobDialogo.open) cobDialogo.close();
}
document.getElementById("cob-dialogo-voltar").addEventListener("click", cobFecharDialogo);
cobDialogoForm.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  if (!cobDialogoAoConfirmar) return cobFecharDialogo();
  const ok = document.getElementById("cob-dialogo-ok");
  ok.disabled = true;
  try {
    const erro = await cobDialogoAoConfirmar();
    if (erro) document.getElementById("cob-dialogo-erro").textContent = erro;
    else cobFecharDialogo();
  } finally {
    ok.disabled = false;
  }
});
function cobConfirmar(titulo, texto, botaoOk, perigo) {
  return new Promise((resolver) => {
    let respondeu = false;
    cobAbrirDialogo({ titulo, texto, botaoOk, perigo, aoConfirmar: () => { respondeu = true; resolver(true); } });
    cobDialogo.addEventListener("close", () => { if (!respondeu) resolver(false); }, { once: true });
  });
}
function cobCampo(campos, rotulo, tipo, valor, extra = {}) {
  const id = "cob-campo-" + Math.random().toString(36).slice(2, 8);
  const l = cobEl("label", "", rotulo);
  l.htmlFor = id;
  const i = cobEl(tipo === "select" ? "select" : "input");
  i.id = id;
  if (tipo !== "select") i.type = tipo;
  Object.assign(i, extra);
  if (valor != null) i.value = valor;
  campos.append(l, i);
  return i;
}

function cobAbrirBaixa(x) {
  let data, valor, forma;
  cobAbrirDialogo({
    titulo: x.asaasId ? "Recebi por fora" : "Recebi esta conta",
    texto: x.asaasId ? `O cliente pagou sem usar o boleto (PIX no Inter, transferência, dinheiro). O sistema dá baixa no Asaas, sem mexer no saldo e sem taxa do boleto, e os avisos de vencido param.` : `Marca como recebida a conta de ${x.cliente}.`,
    botaoOk: "Registrar recebimento",
    montar: (campos) => {
      data = cobCampo(campos, "Quando o dinheiro entrou", "date", hojeISO(), { max: hojeISO() });
      valor = cobCampo(campos, "Valor recebido", "text", "", { inputMode: "numeric" });
      ligarMascaraDinheiro(valor);
      porValorNoCampo(valor, Number(x.valor));
      forma = cobCampo(campos, "Como pagou", "select");
      ["PIX", "Transferência", "Dinheiro", "Boleto", "Cartão"].forEach((f) => forma.append(new Option(f, f)));
    },
    aoConfirmar: async () => {
      if (!data.value || data.value > hojeISO()) return "Escolha a data, de hoje para trás.";
      if (!(valorDoCampo(valor) > 0)) return "Falta o valor.";
      const r = await cobPedir({ acao: "baixa", id: x.id, data: data.value, valor: valorDoCampo(valor).toFixed(2), forma: forma.value }, null, "Recebimento registrado.");
      return r ? "" : "Não deu certo: tente de novo.";
    },
  });
}

function cobAbrirProrrogar(x) {
  let campo, dica;
  cobAbrirDialogo({
    titulo: "Mudar o vencimento",
    texto: `Hoje vence em ${dataBonita(x.vencimento)}. O Asaas troca a data no mesmo boleto (sem taxa), e os avisos do sistema passam a seguir a data nova: lembrete 1 dia antes e, se atrasar, um aviso a cada 3 dias.`,
    botaoOk: "Trocar a data",
    montar: (campos) => {
      campo = cobCampo(campos, "Nova data de vencimento", "date", cobDiaUtil(cobSomaDias(hojeISO(), 7)), { min: hojeISO() });
      dica = cobEl("p", "doc-hint");
      campos.append(dica);
      const mostrar = () => { const u = campo.value ? cobDiaUtil(campo.value) : ""; dica.textContent = u && u !== campo.value ? `${cobDiaCurto(campo.value)} não é dia útil: o próximo é ${cobDiaCurto(u)}.` : ""; };
      campo.addEventListener("input", mostrar);
      mostrar();
    },
    aoConfirmar: async () => {
      if (!campo.value || campo.value < hojeISO()) return "Escolha uma data de hoje em diante.";
      const r = await cobPedir({ acao: "prorrogar", id: x.id, vencimento: campo.value }, null, "Vencimento trocado.");
      return r ? "" : "Não deu certo: tente de novo.";
    },
  });
}

// Boleto de uma nota ou recibo que já está no A receber (o recibo logo depois de gerado, ou a nota cujo boleto
// falhou). A própria conta vira o boleto: "Referente à NFS-e nº X" ou "Referente ao recibo de <data>".
function cobAbrirGerarBoleto(x) {
  let venc, parcelas, dica;
  const grupo = crypto.randomUUID();
  cobAbrirDialogo({
    titulo: "Gerar boleto",
    texto: `${x.cliente} · ${cobOrigemTexto(x)} · ${dinheiro(x.valor)}. O sistema manda o boleto por e-mail na hora (com o ${x.origem === "recibo" ? "recibo" : "PDF da nota"}); lembrete 1 dia antes e, se atrasar, um aviso a cada 3 dias. Multa 2% e juros 1% ao mês; dá para pagar até 30 dias depois.`,
    botaoOk: "Gerar boleto",
    montar: (campos) => {
      venc = cobCampo(campos, "Vencimento (1º boleto)", "date", cobDiaUtil(cobSomaDias(hojeISO(), 7)), { min: hojeISO() });
      parcelas = cobCampo(campos, "Quantos boletos", "select");
      for (let i = 1; i <= 12; i++) parcelas.append(new Option(i === 1 ? "1 (à vista)" : `${i} (mês a mês)`, String(i)));
      if (x.boletos > 1) parcelas.value = String(Math.min(12, x.boletos)); // recibo com "Quantos boletos" (24/11/2026)
      dica = cobEl("p", "doc-hint");
      campos.append(dica);
      const mostrar = () => {
        const n = Number(parcelas.value) || 1;
        const v = cobParcelas(Number(x.valor || 0), n);
        const u = venc.value ? cobDiaUtil(venc.value) : "";
        dica.textContent = (u && u !== venc.value ? `${cobDiaCurto(venc.value)} não é dia útil: vai para ${cobDiaCurto(u)}. ` : "")
          + (n > 1 ? `${n} boletos de ${dinheiro(v[0])}${v[n - 1] !== v[0] ? " (o último " + dinheiro(v[n - 1]) + ")" : ""}.` : "");
      };
      venc.addEventListener("input", mostrar);
      parcelas.addEventListener("change", mostrar);
      mostrar();
    },
    aoConfirmar: async () => {
      if (!venc.value || venc.value < hojeISO()) return "Escolha um vencimento de hoje em diante.";
      const n = Number(parcelas.value) || 1;
      const primeiro = cobDiaUtil(venc.value);
      const vencimentos = [];
      for (let i = 0; i < n; i++) vencimentos.push(i === 0 ? primeiro : cobDiaUtil(cobMaisMeses(primeiro, i)));
      if (cobParcelas(Number(x.valor || 0), n).some((v) => v < 5)) return "Cada boleto precisa ser de pelo menos R$ 5,00.";
      const r = await cobPedir({ acao: "criar", grupo, clienteId: x.clienteId, origem: x.origem, recebimentoId: x.id,
        servico: cobDescricaoCurta(x) || cobOrigemTexto(x), valor: Number(x.valor).toFixed(2), material: "0.00",
        parcelas: String(n), vencimentos: JSON.stringify(vencimentos) }, null, n > 1 ? "Boletos criados no Asaas." : "Boleto criado no Asaas.");
      // Confirmação do e-mail automático (aparece em aviso no canto, mesmo com o diálogo já fechado).
      if (r && r.ok) cobConfirmarEmail((cobBaseDoGrupo(r.cobrancas) || x).id);
      return r ? "" : "O boleto não saiu: tente de novo (nunca cria em dobro).";
    },
  });
}

function cobEscolherPar(c) {
  let sel;
  const candidatas = (cobDados.recebimentos || []).filter((x) => cobAberta(x) && (x.emissor || "CNPJ 1") === c.conta)
    .sort((a, b) => Math.abs(Number(a.valor) - Number(c.valor)) - Math.abs(Number(b.valor) - Number(c.valor)));
  cobAbrirDialogo({
    titulo: "De qual cobrança é esta entrada?",
    texto: `Entrou ${dinheiro(c.valor)} no Asaas do ${c.conta}${c.pagador ? ` (${c.pagador})` : ""} em ${dataBonita(c.data)}.`,
    botaoOk: "Ligar e dar baixa",
    montar: (campos) => {
      sel = cobCampo(campos, "Cobrança", "select");
      candidatas.forEach((x) => sel.append(new Option(`${x.cliente} · ${cobOrigemTexto(x)} · ${dinheiro(x.valor)}`, x.id)));
      if (!candidatas.length) campos.append(cobEl("p", "doc-hint", `Nenhuma cobrança aberta no ${c.conta}.`));
    },
    aoConfirmar: async () => {
      if (!sel || !sel.value) return "Escolha a cobrança.";
      const x = candidatas.find((y) => y.id === sel.value);
      const r = await cobPedir({ acao: "conciliar", conciliacaoId: c.id, id: x.id }, null, "Baixa feita.");
      return r ? "" : "Não deu certo: tente de novo.";
    },
  });
}

function cobOrganizarAntigas() {
  const notas = (cobDados && cobDados.notasSemConta) || [];
  const escolhas = new Map();
  cobAbrirDialogo({
    titulo: "Notas fora do A receber",
    texto: "Estas notas não entraram sozinhas no A receber (emitidas antes das cobranças ou adicionadas de fora). Para cada uma, diga se ainda vai receber ou se já recebeu.",
    botaoOk: "Organizar",
    montar: (campos) => {
      const lista = cobEl("div", "cob-antigas");
      for (const n of notas) {
        const linha = cobEl("div", "cob-antiga");
        linha.append(cobEl("span", "cob-antiga-txt", `Nº ${n.numero} · ${n.cliente || "Cliente"} · ${dinheiro(n.valor)} · ${dataBonita(String(n.emitidaEm).slice(0, 10))}${n.importada ? " · adicionada de fora" : ""}`));
        const s = cobEl("select", "cob-antiga-sel");
        [["", "Deixar como está"], ["receber", "Ainda vou receber"], ["recebida", "Já recebi"]].forEach(([v, r]) => s.append(new Option(r, v)));
        s.addEventListener("change", () => escolhas.set(n.id, s.value));
        linha.append(s);
        lista.append(linha);
      }
      campos.append(lista);
    },
    aoConfirmar: async () => {
      const receber = [...escolhas].filter(([, v]) => v === "receber").map(([k]) => k);
      const recebidas = [...escolhas].filter(([, v]) => v === "recebida").map(([k]) => k);
      if (!receber.length && !recebidas.length) return "Escolha pelo menos uma nota.";
      const r = await cobPedir({ acao: "incluir-antigas", receber: JSON.stringify(receber), recebidas: JSON.stringify(recebidas) }, null, "Notas organizadas.");
      return r ? "" : "Não deu certo: tente de novo.";
    },
  });
}

// Boleto que saiu sem nota (a nota foi recusada): abre Notas fiscais com o cliente e o valor; o boleto vai junto.
async function cobEmitirNotaDoBoleto(x) {
  cobFecharDialogo();
  const aba = document.querySelector('.sidebar-item[data-page="documentos"]');
  if (aba) aba.click();
  const sub = document.querySelector('.subtab-doc[data-subdoc="notas"]');
  if (sub) sub.click();
  await garantirCadastrosCarregados();
  await nfEscolherCliente(x.clienteId);
  nfCampos.servico.value = String(x.descricao || "").replace(/ · parcela \d+ de \d+$/, "");
  const grupo = (cobDados.recebimentos || []).filter((y) => y.grupo && y.grupo === x.grupo);
  porValorNoCampo(nfCampos.valor, cobSoma(grupo.length ? grupo : [x]));
  nfBoletoUsarExistente(x.grupo, grupo.length ? grupo : [x]);
  ajustarAlturaAuto(nfCampos.servico);
  nfAtualizarPrevia();
  mostrarToast("Confira o serviço e emita a nota: o boleto que já existe vai junto, sem criar outro.");
}

// Detalhe de uma cobrança: dados, histórico e o que dá para fazer.
async function cobAbrir(x) {
  const s = cobSituacao(x);
  cobAbrirDialogo({
    titulo: x.cliente || "Cobrança",
    texto: "",
    semOk: true,
    montar: (campos) => {
      const ficha = cobEl("div", "cob-ficha");
      const linha = (r, v, cls) => { if (v === "" || v == null) return; const l = cobEl("div", "cob-ficha-linha"); l.append(cobEl("span", "", r), cobEl("strong", cls || "", v)); ficha.append(l); };
      linha("Situação", s.texto, `cob-pilula cob-p-${s.classe}`);
      linha("Valor", dinheiro(x.valor));
      if (cobVencida(x)) linha("Valor de hoje", dinheiro(cobValorHoje(x)), "cob-vermelho");
      linha("Referente a", `${cobOrigemTexto(x)}${cobDescricaoCurta(x) ? " · " + cobDescricaoCurta(x) : ""}`);
      if (x.dataServico) linha("Serviço feito em", dataBonita(x.dataServico));
      // Avulso e transferência: tocar no "Referente a" ou na data edita (28/11/2026, dono).
      if (["pix-avulso", "transferencia"].includes(x.origem)) {
        [...ficha.querySelectorAll(".cob-ficha-linha")].filter((l) => /^(Referente a|Serviço feito em)$/.test(l.firstChild.textContent)).forEach((l) => {
          l.classList.add("cob-ficha-editavel");
          l.tabIndex = 0;
          l.setAttribute("role", "button");
          l.title = "Tocar para editar";
          l.lastChild.append(cobEl("span", "cob-ficha-lapis", " ✎"));
          l.addEventListener("click", () => cobEditarAvulso(x));
          l.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); cobEditarAvulso(x); } });
        });
      }
      if (x.parcelas > 1) linha("Parcela", `${x.parcela} de ${x.parcelas}`);
      if (x.vencimento && !["pix-avulso", "transferencia"].includes(x.origem)) linha(x.asaasId ? "Vencimento" : "Previsão", `${cobDiaCurto(x.vencimento)}/${x.vencimento.slice(0, 4)}`);
      linha("Conta", x.emissor || "");
      if (x.status === "Recebido") {
        linha("Recebido", `${dinheiro(x.valorPago ?? x.valor)} em ${dataBonita(x.dataRecebimento)}`);
        if (x.taxa) linha("Taxa do Asaas", dinheiro(x.taxa));
        if (x.multaJuros) linha("Multa e juros", dinheiro(x.multaJuros));
      }
      if (x.aviso) linha("Atenção", x.aviso, "cob-amarelo");
      // Observação livre (28/11/2026, dono): tocar edita.
      {
        const l = cobEl("div", "cob-ficha-linha cob-ficha-editavel");
        l.tabIndex = 0;
        l.setAttribute("role", "button");
        l.title = "Tocar para editar";
        const v = cobEl("strong", x.observacoes ? "" : "cob-ficha-vazio", x.observacoes || "adicionar");
        v.append(cobEl("span", "cob-ficha-lapis", " ✎"));
        l.append(cobEl("span", "", "Observação"), v);
        l.addEventListener("click", () => cobEditarObservacao(x));
        l.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); cobEditarObservacao(x); } });
        ficha.append(l);
      }
      campos.append(ficha);
      const acoes = cobEl("div", "cob-acoes");
      if (x.link) {
        acoes.append(cobBotao("Abrir boleto", () => window.open(x.link, "_blank", "noopener"), ""));
        acoes.append(cobBotao("Copiar link", () => copiarTexto(x.link, "Link do boleto copiado.")));
        acoes.append(cobBotao("WhatsApp", () => cobWhatsapp(x)));
      }
      if (x.boletoUrl) acoes.append(cobBotao("PDF do boleto", () => window.open(x.boletoUrl, "_blank", "noopener")));
      if (cobAberta(x) && x.asaasStatus !== "ERRO" && x.asaasStatus !== "CRIANDO") {
        acoes.append(cobBotao(x.asaasId ? "Recebi por fora" : "Recebi", () => cobAbrirBaixa(x)));
        if (x.asaasId) acoes.append(cobBotao("Mudar vencimento", () => cobAbrirProrrogar(x)));
      }
      if (cobAberta(x) && !x.asaasId && !x.grupo && x.clienteId && ["nota", "recibo"].includes(x.origem)) acoes.append(cobBotao("Gerar boleto", () => cobAbrirGerarBoleto(x), ""));
      if (cobAberta(x)) acoes.append(cobBotao("Cancelar", (b) => cobCancelar(x, b), "botao-secundario botao-perigo"));
      // PIX classificado pelo dono (28/11/2026).
      if (x.origem === "pix-avulso" && !x.clienteId) acoes.append(cobBotao("Virar cliente", () => cobVirarCliente(x), ""));
      if (["pix-avulso", "transferencia"].includes(x.origem)) {
        acoes.append(cobBotao("Desfazer", async (b) => { if (await cobDesfazerEntrada({ id: x.id }, b) && cobDialogo.open) cobDialogo.close(); }, "botao-secundario botao-perigo"));
      }
      campos.append(acoes);
      const hist = cobEl("div", "cob-historico");
      hist.append(cobEl("p", "doc-hint", "Buscando o histórico..."));
      campos.append(hist);
      pedirAoN8n("cobrancas", { acao: "historico", id: x.id }).then((r) => {
        hist.innerHTML = "";
        const eventos = (r && r.eventos) || [];
        if (!eventos.length) { hist.append(cobEl("p", "doc-hint", "Sem histórico ainda.")); return; }
        hist.append(cobEl("div", "moldura-titulo", "Histórico"));
        for (const e of eventos) {
          const l = cobEl("div", "cob-evento");
          const q = new Date(e.quando);
          l.append(cobEl("span", "cob-evento-quando", `${String(q.getDate()).padStart(2, "0")}/${String(q.getMonth() + 1).padStart(2, "0")} ${String(q.getHours()).padStart(2, "0")}:${String(q.getMinutes()).padStart(2, "0")}`), cobEl("span", "", e.texto || e.tipo));
          hist.append(l);
        }
      }).catch(() => { hist.innerHTML = ""; hist.append(cobEl("p", "doc-hint", "Não consegui buscar o histórico.")); });
    },
  });
}

// Abrir o Financeiro ou a aba A receber carrega (e confere) as cobranças.
// Entrar no Financeiro (menu ou barra de baixo): "Tudo a receber" e "Boletos expirados" voltam fechados (28/11/2026,
// dono). Na fase de captura, antes da troca de tela, para saber se o Financeiro estava escondido.
document.addEventListener("click", (ev) => {
  const alvo = ev.target.closest && ev.target.closest('[data-page="financeiro"]');
  // "Entradas anotadas" também volta fechada (29/11/2026, dono: antes o aparelho lembrava aberta).
  if (alvo && document.getElementById("page-financeiro").classList.contains("hidden")) {
    cobExpiradosAberto = false; cobFilaAberta = false;
    Object.keys(cobListaAberta).forEach((k) => { cobListaAberta[k] = false; });
    cobPeriodoAbertos.clear();
    const manual = document.getElementById("cob-manual");
    if (manual) manual.open = false;
  }
}, true);
document.querySelector('.sidebar-item[data-page="financeiro"]').addEventListener("click", () => cobCarregar());
document.querySelectorAll('.subtab-fin[data-subfin="receber"]').forEach((b) => b.addEventListener("click", () => cobCarregar()));
