// Financeiro: contas a receber lançadas à mão e o carregamento dos dados do Financeiro.

// ----- Financeiro -----

// As três listas ficam em memória depois do primeiro carregamento: filtrar,
// buscar e montar o resumo não custa nenhuma ida ao n8n.
let despesas = [];
let financeiroCarregado = false;

// ----- Tocar na conta é editar -----
//
// Sem botão "Editar" (pedido do dono, 31/10/2026): tocar numa conta, conta fixa,
// conta a receber ou cartão abre o formulário dela direto. Os atalhos da conta
// (marcar como paga, encerrar, excluir) vão para o alto do formulário enquanto
// ela está aberta ali; o formulário fechando, saem junto.
function abrirContaNoForm(form, linha, acoes, abrir) {
  // Tocar de novo na conta que já está aberta só leva até o formulário: abrir
  // outra vez jogaria fora o que já foi mexido nele.
  if (!form.classList.contains("hidden") && linha.classList.contains("aberta")) {
    form.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return;
  }
  // Outra conta aberta ali e mexida: pergunta antes se quer salvar. Salvando, a
  // lista é refeita e esta linha some; aí a pessoa toca de novo na conta.
  if (naTela(form) && fotoDoForm(form) !== form.fotoAbertura) {
    antesDeSair(() => {
      if (linha.isConnected) abrirContaNoForm(form, linha, acoes, abrir);
    });
    return;
  }
  abrir();
  // Ninguém pediu para digitar ainda: sem foco, o teclado do celular não pula.
  if (form.contains(document.activeElement)) document.activeElement.blur();
  linha.parentElement.querySelectorAll(".despesa.aberta").forEach((outra) => outra.classList.remove("aberta"));
  linha.classList.add("aberta");
  const vaga = form.querySelector(".form-acoes-conta");
  acoes.classList.remove("hidden");
  vaga.replaceChildren(acoes);
  vaga.classList.remove("hidden");
  form.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// O formulário fechou ou abriu outra conta: os atalhos da anterior saem dele.
function tirarContaDoForm(form, listaBox) {
  const vaga = form.querySelector(".form-acoes-conta");
  vaga.replaceChildren();
  vaga.classList.add("hidden");
  listaBox.querySelectorAll(".despesa.aberta").forEach((linha) => linha.classList.remove("aberta"));
}

// Retrato dos campos de um formulário do Financeiro ao abrir: só há o que perder
// ao sair da tela se algo mudou desde então (abrir uma conta para olhar não conta).
function fotoDoForm(form) {
  return [...form.querySelectorAll("input, select, textarea")]
    .map((campo) => (campo.type === "checkbox" ? String(campo.checked) : campo.value)).join("␞");
}

// ----- Financeiro: contas a receber -----

const receitaForm = document.getElementById("form-receita");
const novaReceitaBotao = document.getElementById("nova-receita");
const cancelarReceitaBotao = document.getElementById("cancelar-receita");
const salvarReceitaBotao = document.getElementById("salvar-receita");
const receitaStatusMsg = document.getElementById("receita-status-msg");
const buscaReceita = document.getElementById("busca-receita");
const filtroSituacaoReceita = document.getElementById("filtro-situacao-receita");
const filtroMesReceita = document.getElementById("filtro-mes-receita");
const recarregarReceitasBotao = document.getElementById("recarregar-receitas");
const listaReceitasStatus = document.getElementById("lista-receitas-status");
const listaReceitasBox = document.getElementById("lista-receitas");
const modeloReceita = document.getElementById("modelo-receita");
const resumoReceber = document.getElementById("resumo-receber");
const linhaDataRecebimento = document.getElementById("linha-data-recebimento");
const listaClientesDatalist = document.getElementById("lista-clientes");
const listaDescricoesReceitaDatalist = document.getElementById("lista-descricoes-receita");

const receitaCampos = {
  descricao: document.getElementById("receita-descricao"),
  valor: document.getElementById("receita-valor"),
  cliente: document.getElementById("receita-cliente"),
  material: document.getElementById("receita-material"),
  vencimento: document.getElementById("receita-vencimento"),
  forma: document.getElementById("receita-forma"),
  status: document.getElementById("receita-status"),
  dataRecebimento: document.getElementById("receita-data-recebimento"),
  observacoes: document.getElementById("receita-observacoes"),
};

let recebimentos = [];
let receitaEditando = "";
// Guarda o CPF/CNPJ do cliente escolhido: é ele que liga o recebimento ao
// cadastro, já que as duas tabelas vivem em bases diferentes do Airtable.
let documentoDoClienteEscolhido = "";

ligarMascaraDinheiro(receitaCampos.valor);

function mostrarReceitaStatus(tipo, mensagem) {
  receitaStatusMsg.textContent = mensagem;
  receitaStatusMsg.className = `status show ${tipo}`;
}

function mostrarListaReceitasStatus(tipo, mensagem) {
  listaReceitasStatus.textContent = mensagem;
  listaReceitasStatus.className = `doc-hint ${tipo}`;
}

// Atrasada é quem venceu e ainda não foi recebida.
function receitaAtrasada(receita) {
  if (receita.status !== "Pendente" || !receita.vencimento) return false;
  return String(receita.vencimento).slice(0, 10) < hojeISO();
}

// A lista de clientes vem dos cadastros que já foram carregados na aba
// Consultar. Sem eles, ainda dá para digitar o nome à mão.
function atualizarListaDeClientes() {
  const nomes = new Set();
  cadastros.forEach((c) => nomes.add(String(c.razaoSocial || "").trim()));
  recebimentos.forEach((r) => nomes.add(String(r.cliente || "").trim()));
  nomes.delete("");
  encherDatalist(listaClientesDatalist,
    Array.from(nomes).sort((a, b) => a.localeCompare(b, "pt-BR")));

  const descricoes = new Set();
  recebimentos.forEach((r) => descricoes.add(String(r.descricao || "").trim()));
  descricoes.delete("");
  encherDatalist(listaDescricoesReceitaDatalist,
    Array.from(descricoes).sort((a, b) => a.localeCompare(b, "pt-BR")));
}

// Mesma ideia do campo de fornecedor: aceita nome ou CPF/CNPJ e casa com quem
// já está cadastrado, para o mesmo cliente não entrar escrito de dois jeitos.
receitaCampos.cliente.addEventListener("blur", () => {
  const hint = document.getElementById("receita-cliente-hint");
  const digitado = receitaCampos.cliente.value.trim();
  documentoDoClienteEscolhido = "";

  if (!digitado) {
    hint.textContent = "";
    return;
  }

  const digitos = digitado.replace(/[^0-9]/g, "");
  const porDocumento = digitos.length >= 11
    ? cadastros.find((c) => String(c.documento || "") === digitos)
    : null;
  const porNome = cadastros.find(
    (c) => normalizarTexto(c.razaoSocial) === normalizarTexto(digitado)
  );
  const achado = porDocumento || porNome;

  hint.className = "doc-hint";
  if (achado) {
    receitaCampos.cliente.value = achado.razaoSocial;
    documentoDoClienteEscolhido = achado.documento || "";
    hint.textContent = "Cliente cadastrado.";
    return;
  }

  hint.textContent = cadastros.length
    ? "Não achei no Cadastro — vou salvar só o nome."
    : "Abra a aba Cadastro > Consultar uma vez para eu conhecer seus clientes.";
});

function ajustarLinhaDataRecebimento() {
  const recebido = receitaCampos.status.value === "Recebido";
  linhaDataRecebimento.classList.toggle("hidden", !recebido);
  if (recebido && !receitaCampos.dataRecebimento.value) {
    receitaCampos.dataRecebimento.value = hojeISO();
  }
}

receitaCampos.status.addEventListener("change", ajustarLinhaDataRecebimento);

function limparFormReceita() {
  tirarContaDoForm(receitaForm, listaReceitasBox);
  receitaEditando = "";
  documentoDoClienteEscolhido = "";
  Object.values(receitaCampos).forEach((campo) => (campo.value = ""));
  receitaCampos.status.value = "Pendente";
  receitaCampos.forma.value = "";
  document.getElementById("receita-cliente-hint").textContent = "";
  ajustarLinhaDataRecebimento();
  receitaStatusMsg.className = "status";
  salvarReceitaBotao.textContent = "Salvar";
}

function abrirFormReceita(receita) {
  // O bloco "Lançar à mão" fica fechado (28/11/2026): abrir o formulário abre o bloco junto.
  const blocoManual = document.getElementById("cob-manual");
  if (blocoManual) blocoManual.open = true;
  limparFormReceita();

  if (receita) {
    receitaEditando = receita.id;
    documentoDoClienteEscolhido = receita.clienteDocumento || "";
    receitaCampos.descricao.value = receita.descricao || "";
    porValorNoCampo(receitaCampos.valor, receita.valor);
    porValorNoCampo(receitaCampos.material, receita.materialValor);
    receitaCampos.cliente.value = receita.cliente || "";
    receitaCampos.vencimento.value = String(receita.vencimento || "").slice(0, 10);
    receitaCampos.forma.value = receita.forma || "";
    receitaCampos.status.value = receita.status || "Pendente";
    receitaCampos.dataRecebimento.value = String(receita.dataRecebimento || "").slice(0, 10);
    receitaCampos.observacoes.value = receita.observacoes || "";
    ajustarLinhaDataRecebimento();
    salvarReceitaBotao.textContent = "Salvar alterações";
  }

  receitaForm.classList.remove("hidden");
  novaReceitaBotao.classList.add("hidden");
  receitaCampos.descricao.focus();
  receitaForm.fotoAbertura = fotoDoForm(receitaForm);
}

function fecharFormReceita() {
  receitaForm.classList.add("hidden");
  novaReceitaBotao.classList.remove("hidden");
  limparFormReceita();
}

novaReceitaBotao.addEventListener("click", () => abrirFormReceita(null));
cancelarReceitaBotao.addEventListener("click", fecharFormReceita);

receitaForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!receitaCampos.descricao.value.trim()) {
    mostrarReceitaStatus("error", "Escreva uma descrição.");
    return;
  }

  const valor = valorDoCampo(receitaCampos.valor);
  if (valor <= 0) {
    mostrarReceitaStatus("error", "Informe um valor maior que zero.");
    return;
  }

  salvarReceitaBotao.disabled = true;
  mostrarReceitaStatus("loading", "Salvando...");

  try {
    const corpo = {
      descricao: receitaCampos.descricao.value.trim(),
      valor: String(valor),
      cliente: receitaCampos.cliente.value.trim(),
      clienteDocumento: documentoDoClienteEscolhido,
      vencimento: receitaCampos.vencimento.value,
      status: receitaCampos.status.value,
      dataRecebimento: receitaCampos.dataRecebimento.value,
      forma: receitaCampos.forma.value,
      materialValor: String(valorDoCampo(receitaCampos.material)),
      observacoes: receitaCampos.observacoes.value.trim(),
    };
    if (receitaEditando) corpo.id = receitaEditando;

    const resposta = await pedirAoN8n("salvar-recebimento", corpo);
    if (!resposta || !resposta.ok) {
      throw new Error((resposta && resposta.mensagem) || "Não consegui salvar.");
    }

    fecharFormReceita();
    await recarregarReceitas();
    mostrarListaReceitasStatus("ok", resposta.mensagem || "Salvo!");
  } catch (err) {
    mostrarReceitaStatus("error", err.message || "Não foi possível falar com o n8n.");
  } finally {
    salvarReceitaBotao.disabled = false;
  }
});

function atualizarResumoReceber() {
  const emAberto = recebimentos.filter((r) => r.status === "Pendente");
  const total = emAberto.reduce((s, r) => s + Number(r.valor || 0), 0);
  const atrasado = emAberto.filter(receitaAtrasada).reduce((s, r) => s + Number(r.valor || 0), 0);

  const mes = hojeISO().slice(0, 7);
  const recebidoNoMes = recebimentos
    .filter((r) => r.status === "Recebido" && String(r.dataRecebimento || "").slice(0, 7) === mes)
    .reduce((s, r) => s + Number(r.valor || 0), 0);

  document.getElementById("r-aberto").textContent = dinheiro(total);
  document.getElementById("r-atrasadas").textContent = dinheiro(atrasado);
  document.getElementById("r-recebido").textContent = dinheiro(recebidoNoMes);
  resumoReceber.classList.toggle("hidden", recebimentos.length === 0);
}

function atualizarFiltroDeMesesReceita() {
  const escolhido = filtroMesReceita.value;
  const meses = Array.from(
    new Set(recebimentos.map((r) => String(r.vencimento || "").slice(0, 7)).filter(Boolean))
  ).sort();

  filtroMesReceita.innerHTML = '<option value="">Qualquer mês</option>';
  meses.forEach((mes) => {
    const opcao = document.createElement("option");
    opcao.value = mes;
    opcao.textContent = mesBonito(mes);
    filtroMesReceita.appendChild(opcao);
  });
  filtroMesReceita.value = meses.includes(escolhido) ? escolhido : "";
}

function receitaPassaNosFiltros(receita, termo) {
  if (termo && !`${receita.descricao} ${receita.cliente}`.toLowerCase().includes(termo)) {
    return false;
  }
  if (filtroMesReceita.value && String(receita.vencimento || "").slice(0, 7) !== filtroMesReceita.value) {
    return false;
  }

  const situacao = filtroSituacaoReceita.value;
  if (situacao === "abertas") return receita.status === "Pendente";
  if (situacao === "atrasadas") return receitaAtrasada(receita);
  if (situacao === "recebidas") return receita.status === "Recebido";
  return true;
}

function desenharReceitas() {
  const termo = buscaReceita.value.trim().toLowerCase();
  // Desde 20/11/2026 notas, recibos e boletos aparecem na central de cobranças, lá em cima; aqui ficam só as contas
  // lançadas à mão (o painel e a divisão continuam somando todas).
  const automaticas = new Set(((typeof cobDados !== "undefined" && cobDados && cobDados.recebimentos) || [])
    .filter((x) => x.origem && x.origem !== "manual").map((x) => x.id));
  const manuais = recebimentos.filter((r) => !r.asaasId && !automaticas.has(r.id));
  const visiveis = manuais.filter((r) => receitaPassaNosFiltros(r, termo));

  listaReceitasBox.innerHTML = "";
  atualizarResumoReceber();

  if (!manuais.length) {
    mostrarListaReceitasStatus("neutral", "Nenhuma conta lançada à mão.");
    return;
  }
  if (!visiveis.length) {
    mostrarListaReceitasStatus("neutral", "Nenhuma conta com esses filtros.");
    return;
  }

  const soma = visiveis.reduce((t, r) => t + Number(r.valor || 0), 0);
  mostrarListaReceitasStatus("neutral",
    `${visiveis.length} de ${manuais.length} · ${dinheiro(soma)}`);

  visiveis.forEach((r) => listaReceitasBox.appendChild(montarLinhaReceita(r)));
}

function montarLinhaReceita(receita) {
  const linha = modeloReceita.content.firstElementChild.cloneNode(true);
  const atrasada = receitaAtrasada(receita);
  const recebida = receita.status === "Recebido";

  linha.classList.toggle("paga", recebida || receita.status === "Cancelado");
  linha.classList.toggle("vencida", atrasada);

  linha.querySelector(".despesa-descricao").textContent = receita.descricao || "(sem descrição)";
  linha.querySelector(".despesa-valor").textContent = dinheiro(receita.valor);

  const partes = [];
  if (receita.vencimento) {
    const passou = String(receita.vencimento).slice(0, 10) < hojeISO();
    partes.push((passou ? "Venceu em " : "Vence em ") + dataBonita(receita.vencimento));
  }
  if (recebida) {
    partes.push("Recebido" + (receita.dataRecebimento ? " em " + dataBonita(receita.dataRecebimento) : ""));
  }
  if (receita.status === "Cancelado") partes.push("Cancelado");
  if (receita.cliente) partes.push(receita.cliente);
  if (receita.forma) partes.push(receita.forma);
  linha.querySelector(".despesa-extra").textContent = partes.join(" · ");

  const acoes = linha.querySelector(".despesa-acoes");
  const botaoReceber = linha.querySelector(".receita-receber");
  const botaoExcluir = linha.querySelector(".receita-excluir");

  botaoReceber.classList.toggle("hidden", recebida);
  // Boleto do Asaas (20/11/2026): receber, mudar ou cancelar passa pela central de cobranças, senão o boleto seguiria
  // aberto no Asaas e o cliente continuaria recebendo aviso de vencido.
  if (receita.asaasId) {
    botaoReceber.classList.add("hidden");
    botaoExcluir.classList.add("hidden");
  }

  linha.querySelector(".despesa-resumo").addEventListener("click", () => {
    if (receita.asaasId) {
      const x = cobDados && (cobDados.recebimentos || []).find((y) => y.id === receita.id);
      if (x) cobAbrir(x);
      else mostrarToast("Este é um boleto do Asaas: abra-o na central de cobranças, aqui em cima.");
      return;
    }
    desarmarConfirmacao(botaoExcluir, "Excluir");
    abrirContaNoForm(receitaForm, linha, acoes, () => abrirFormReceita(receita));
  });

  botaoReceber.addEventListener("click", async () => {
    botaoReceber.disabled = true;
    mostrarListaReceitasStatus("neutral", "Salvando...");
    try {
      const resposta = await pedirAoN8n("salvar-recebimento", {
        id: receita.id,
        descricao: receita.descricao,
        valor: String(receita.valor),
        cliente: receita.cliente || "",
        clienteDocumento: receita.clienteDocumento || "",
        vencimento: receita.vencimento || "",
        status: "Recebido",
        dataRecebimento: hojeISO(),
        forma: receita.forma || "",
        materialValor: String(receita.materialValor || 0),
        observacoes: receita.observacoes || "",
      });
      if (!resposta || !resposta.ok) {
        mostrarListaReceitasStatus("error", (resposta && resposta.mensagem) || "Não consegui salvar.");
        return;
      }
      // Recebida pelo atalho no alto do formulário: ele mostrava ela ainda em aberto.
      if (receitaEditando === receita.id) fecharFormReceita();
      await recarregarReceitas();
      mostrarListaReceitasStatus("ok", "Marcada como recebida.");
    } catch (err) {
      mostrarListaReceitasStatus("error", "Não foi possível falar com o n8n.");
    } finally {
      botaoReceber.disabled = false;
    }
  });

  ligarExclusao(botaoExcluir, "Excluir", "Confirmar exclusão", async () => {
    try {
      const resposta = await pedirAoN8n("excluir-recebimento", { id: receita.id });
      if (!resposta || !resposta.ok) {
        mostrarListaReceitasStatus("error", (resposta && resposta.mensagem) || "Não consegui excluir.");
        return;
      }
      if (receitaEditando === receita.id) fecharFormReceita();
      recebimentos = recebimentos.filter((r) => r.id !== receita.id);
      atualizarFiltroDeMesesReceita();
      atualizarListaDeClientes();
      desenharReceitas();
      mostrarListaReceitasStatus("ok", resposta.mensagem || "Excluída.");
    } catch (err) {
      mostrarListaReceitasStatus("error", "Não foi possível falar com o n8n.");
    }
  });

  return linha;
}

buscaReceita.addEventListener("input", () => {
  if (financeiroCarregado) desenharReceitas();
});
filtroSituacaoReceita.addEventListener("change", () => {
  if (financeiroCarregado) desenharReceitas();
});
filtroMesReceita.addEventListener("change", () => {
  if (financeiroCarregado) desenharReceitas();
});
recarregarReceitasBotao.addEventListener("click", () => carregarFinanceiro());

// ----- Financeiro: divisão do lucro entre os sócios e a empresa -----

// O lucro de cada serviço é o que o cliente pagou menos o material. Cada sócio
// tem uma fatia; o que sobra fica com a empresa. O direito de cada um é sempre
// CALCULADO, nunca gravado — assim corrigir um serviço corrige a divisão junto.

// ----- Carregar tudo -----

// As três listas saem ao mesmo tempo de propósito: cada ida ao Airtable custa
// quase um segundo, e o navegador dá conta de esperar as três em paralelo — o
// n8n, não (ele executa um nó de cada vez).
async function carregarFinanceiro() {
  mostrarListaReceitasStatus("neutral", "Carregando...");

  try {
    // As despesas continuam sendo lidas: o cartão "Contas a pagar" do Início usa.
    // Sem os cadastros, escolher o cliente numa conta a receber só funcionaria depois de passar pela Consulta.
    const [resRecebimentos, resDespesas, resCadastros] = await Promise.all([
      pedirAoN8n("listar-recebimentos", {}),
      pedirAoN8n("listar-despesas", {}),
      listaCarregada ? null : pedirAoN8n("listar-cadastros", {}),
    ]);

    if (!resRecebimentos || !resRecebimentos.ok) {
      mostrarListaReceitasStatus("error", (resRecebimentos && resRecebimentos.mensagem) || "Não consegui carregar.");
      return;
    }

    recebimentos = resRecebimentos.recebimentos || [];
    despesas = (resDespesas && resDespesas.despesas) || [];
    financeiroCarregado = true;

    if (resCadastros && resCadastros.ok) {
      cadastros = resCadastros.cadastros || [];
      listaCarregada = true;
      desenharLista();
    }

    atualizarListaDeClientes();
    atualizarFiltroDeMesesReceita();
    desenharReceitas();
  } catch (err) {
    mostrarListaReceitasStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
  }
}

// Depois de mexer numa conta a receber, só ela precisa ser relida.
async function recarregarReceitas() {
  const resposta = await pedirAoN8n("listar-recebimentos", {});
  if (!resposta || !resposta.ok) {
    mostrarListaReceitasStatus("error", (resposta && resposta.mensagem) || "Não consegui recarregar.");
    return;
  }
  recebimentos = resposta.recebimentos || [];
  atualizarListaDeClientes();
  atualizarFiltroDeMesesReceita();
  desenharReceitas();
}

// Carrega sozinho na primeira vez que a página é aberta.
document.querySelector('.sidebar-item[data-page="financeiro"]').addEventListener("click", () => {
  if (!financeiroCarregado) carregarFinanceiro();
});
