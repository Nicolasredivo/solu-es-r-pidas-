// Cobranças: linha de cada cobrança, Tudo a receber por período e boletos expirados.

// --- Linha de uma cobrança (usada nas listas) ---
function cobLinha(x) {
  const s = cobSituacao(x);
  const linha = cobEl("button", "cob-linha");
  linha.type = "button";
  const txt = cobEl("span", "cob-linha-txt");
  const topo = cobEl("span", "cob-linha-topo");
  topo.append(cobEl("span", `cob-pilula cob-p-${s.classe}`, s.texto), cobEl("strong", "", x.cliente || "Cliente"));
  if (x.emissor) topo.append(cobEl("span", "cob-tag", x.emissor));
  const partes = [cobOrigemTexto(x)];
  const descricao = cobDescricaoCurta(x);
  if (descricao) partes.push(descricao);
  if (x.parcelas > 1) partes.push(`parcela ${x.parcela} de ${x.parcelas}`);
  txt.append(topo, cobEl("span", "cob-linha-sub", partes.join(" · ")));
  const email = cobEmailTexto(x);
  if (email) txt.append(cobEl("span", "cob-linha-email " + email.classe, email.texto));
  const valor = cobEl("span", "cob-linha-valor");
  // 25/11/2026 (dono): o vencimento fica em destaque no canto, em cima do valor (é a data que ordena as listas).
  if (x.vencimento && x.status === "Pendente" && x.asaasId) valor.append(cobEl("span", "cob-linha-vence" + (cobVencida(x) ? " vencido" : ""), `Vence ${cobDiaCurto(x.vencimento)}`));
  valor.append(cobEl("strong", "", dinheiro(x.valor)));
  if (cobExpirado(x)) valor.append(cobEl("span", "cob-vermelho", "expirado"));
  else if (cobVencida(x)) valor.append(cobEl("span", "cob-vermelho", `hoje ${dinheiro(cobValorHoje(x))}`));
  else if (x.status === "Recebido" && x.valorLiquido != null && Number(x.valorLiquido) !== Number(x.valorPago ?? x.valor)) valor.append(cobEl("span", "", `líquido ${dinheiro(x.valorLiquido)}`));
  linha.append(txt, valor);
  linha.addEventListener("click", () => cobAbrir(x));
  return linha;
}

// --- 3. Listas que abrem e fecham ---
// (25/11/2026: o cartão "Boletos por dia de vencimento" saiu; cada dia do "Tudo a receber" abre a lista dele.)
// Lista que abre e fecha (23/11/2026, pedido do dono): o cartão mostra só a frase de cima; a seta logo abaixo abre
// a lista (empurrando o resto para baixo) e vira para cima quando está aberta. Fica como estava ao atualizar a tela.
const cobListaAberta = { dias: false, sem: false, periodo: false, todas: false };
try { localStorage.removeItem("cob_listas_abertas"); } catch (err) { /* não lembra mais entre visitas (29/11/2026, dono): começa fechada */ }

// --- 5. Tudo a receber por dia, semana ou mês ---
const cobPeriodoAbertos = new Set();
let cobCancDias = 30, cobCancMais = null; // canceladas: até quantos dias mostrar e o que veio do "Mostrar mais"
function cobChavePeriodo(iso) {
  if (cobPeriodo === "mes") return iso.slice(0, 7);
  if (cobPeriodo === "semana") {
    const d = cobData(iso);
    const seg = cobSomaDias(iso, -((d.getDay() + 6) % 7));
    return seg;
  }
  return iso;
}
function cobRotuloPeriodo(chave) {
  if (cobPeriodo === "mes") return mesBonito(chave);
  if (cobPeriodo === "semana") return `semana de ${dataBonita(chave).slice(0, 5)} a ${dataBonita(cobSomaDias(chave, 6)).slice(0, 5)}`;
  return cobDiaCurto(chave);
}
// Entradas anotadas (25/11/2026): o que entrou no Asaas sem cobrança e o dono escreveu de onde veio. Só para ver;
// o que fazer com elas ainda vai ser decidido. Mesmas linhas do extrato (data | quem + CNPJ + anotação | valor).
function cobDesenharAnotadas(d) {
  const destino = cobEls.anotadas;
  const itens = d.anotadas || [];
  const regras = d.regras || [];
  destino.innerHTML = "";
  destino.classList.toggle("hidden", !itens.length && !regras.length);
  if (!itens.length && !regras.length) return;
  // Tocar no título abre e fecha (28/11/2026, pedido do dono). Começa fechada; o aparelho lembra a escolha.
  const lado = cobEl("span", "cob-fila-lado");
  if (itens.length) lado.append(cobEl("span", "cob-anotadas-resumo", `${itens.length} · ${dinheiro(itens.reduce((t, x) => t + Number(x.valor || 0), 0))}`));
  cobCab(destino, "Entradas anotadas", "245, 166, 35", COB_IC.barras, lado);
  if (itens.length) destino.append(cobEl("p", "doc-hint", `${cobPlural(itens.length, "entrada", "entradas")} no Asaas sem cobrança (anotadas ou transferências suas). Toque em "contou / não contou" para trocar: o Recebido no mês muda junto.`));
  const tabela = cobEl("div", "rec-tabela");
  for (const x of itens) {
    const linha = cobEl("div", "ext-item");
    const data = cobEl("span", "rec-data");
    data.append(cobEl("strong", "", dataBonita(x.data).slice(0, 5)), cobEl("small", "", COB_SEMANA[cobData(x.data).getDay()]));
    const meio = cobEl("span", "rec-cliente");
    const nome = cobEl("span", "rec-cliente-nome");
    nome.append(cobEl("strong", "", x.pagador || x.descricao || "Entrada"), cobEl("span", "cob-tag", x.conta));
    if (x.tipo === "transferencia") nome.append(cobEl("span", "cob-tag cob-tag-transf", "Transferência minha"));
    if (x.sempre) nome.append(cobEl("span", "cob-tag", "sempre assim"));
    // Contou ou não no Recebido no mês (28/11/2026, dono): tocar troca e o Recebido no mês muda junto.
    const conta = cobBotao(x.contou ? "Contou no recebido ✎" : "Não contou no recebido ✎", async (b) => {
      await cobPedir({ acao: "contar-entrada", conciliacaoId: x.id, contar: x.contou ? "" : "sim" }, b, x.contou ? "Não conta mais no Recebido no mês." : "Agora conta no Recebido no mês.");
    }, "cob-tag cob-tag-conta" + (x.contou ? " sim" : ""));
    conta.title = x.contou ? "Tocar para NÃO contar no Recebido no mês" : "Tocar para contar no Recebido no mês";
    nome.append(conta);
    meio.append(nome, cobEl("span", "cob-anotacao", "📝 " + (x.anotacao || "")));
    const fim = cobEl("span", "ext-fim");
    fim.append(cobEl("span", "ext-valor ext-credito", "+ " + dinheiro(Number(x.valor))), cobBotao("Desfazer", (b) => cobDesfazerEntrada({ conciliacaoId: x.id }, b), "link-button"));
    linha.append(data, meio, fim);
    tabela.append(linha);
  }
  const soma = cobEl("div", "rec-linha rec-soma");
  const somaContou = itens.filter((x) => x.contou).reduce((t, x) => t + Number(x.valor || 0), 0);
  soma.append(cobEl("span", "", `Total anotado${somaContou ? ` · ${dinheiro(somaContou)} contou no recebido` : ""}`), cobEl("strong", "", dinheiro(itens.reduce((t, x) => t + Number(x.valor || 0), 0))));
  if (itens.length) { tabela.append(soma); destino.append(tabela); }
  // "Sempre tratar assim" (28/11/2026): o que entra sozinho, e como parar.
  if (regras.length) {
    destino.append(cobEl("div", "moldura-titulo", "Sempre tratar assim"));
    const lista = cobEl("div", "rec-tabela");
    for (const g of regras) {
      const l = cobEl("div", "ext-item cob-regra");
      const txt = `${COB_TIPO_PIX[g.tipo] || g.tipo}${g.tipo === "transferencia" ? (g.contar ? " (conta)" : " (não conta)") : ""}${g.texto ? " · " + g.texto : ""}`;
      const meio = cobEl("span", "rec-cliente");
      meio.append(cobEl("strong", "", g.pagador || "?"), cobEl("span", "cob-anotacao", "PIX entra como: " + txt));
      l.append(meio, cobBotao("Parar", (b) => cobEsquecerRegra(g.chave, b), "link-button"));
      lista.append(l);
    }
    destino.append(lista);
  }
}

// --- Boletos expirados (28/11/2026, dono): passaram de 30 dias do vencimento; o boleto não aceita mais pagamento.
// Bloco próprio embaixo do "Tudo a receber", só aparece quando há algum. Abre e fecha no título. A aprimorar.
let cobExpiradosAberto = false; // também começa fechado ao abrir o Financeiro
// Cartão no Financeiro, embaixo do "Precisa de você": a seta abre a lista ali mesmo, sem trocar de página (20/12/2026, dono).
function cobDesenharExpCartao(d) {
  const destino = document.getElementById("cob-exp-cartao");
  const lista = (d.recebimentos || []).filter(cobExpirado).sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento)));
  const aberto = cobExpiradosAberto && lista.length > 0;
  destino.innerHTML = "";
  const topo = cobEl("div", "cob-cab-abre cob-exp-topo");
  const textos = cobEl("span", "cob-exp-textos");
  // Quantidade na frente do título, no mesmo quadrado (20/12/2026, dono); sai da mesma lista, então se atualiza sozinha.
  // Na mesma frase, sem bolinha separada: "3 Boletos expirados" / "1 Boleto expirado" (23/12/2026, dono).
  const rotulo = cobEl("span", "kpi-rotulo", !lista.length ? "Boletos expirados" : lista.length === 1 ? "1 Boleto expirado" : `${lista.length} Boletos expirados`);
  textos.append(rotulo); // o valor aparece só na lista (31/12/2026, dono)
  if (!lista.length) textos.append(cobEl("span", "kpi-nota", "nenhum"));
  // Sino na frente do título (23/12/2026, dono).
  const sino = cobEl("span", "painel-ic cob-exp-sino");
  sino.innerHTML = COB_IC.sino;
  topo.append(sino, textos);
  topo.setAttribute("aria-expanded", String(aberto));
  destino.append(topo);
  if (!lista.length) { topo.classList.add("cob-exp-vazio"); return; }
  const lado = cobEl("span", "cob-fila-lado");
  const seta = cobEl("span", "cob-fila-seta" + (aberto ? " aberta" : ""));
  seta.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  lado.append(seta);
  topo.append(lado);
  topo.tabIndex = 0;
  topo.setAttribute("role", "button");
  topo.title = aberto ? "Fechar a lista" : "Abrir a lista";
  const alternar = (foco) => { cobExpiradosAberto = !cobExpiradosAberto; cobDesenharExpCartao(cobDados); if (foco) destino.firstElementChild.focus(); };
  topo.addEventListener("click", () => alternar(false));
  topo.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); alternar(true); } });
  if (!aberto) return;
  const caixa = cobEl("div", "cob-lista");
  lista.forEach((x) => caixa.append(cobLinhaExpirada(x)));
  destino.append(caixa);
}
// Nas listas de expirados a etiqueta diz só há quanto venceu: o título já diz que são os expirados (31/12/2026, dono).
function cobLinhaExpirada(x) {
  const linha = cobLinha(x);
  linha.classList.add("cob-linha-exp");
  linha.querySelector(".cob-pilula").textContent = cobPlural(cobDias(x.vencimento, hojeISO()), "dia", "dias");
  const vence = linha.querySelector(".cob-linha-vence");
  if (vence) vence.classList.add("cob-pilula"); // mesmo visual da etiqueta da esquerda
  if (vence) vence.textContent = cobDiaCurto(x.vencimento); // só a data, sem a palavra "Vence"
  return linha;
}
function cobDesenharExpirados(d) {
  const destino = cobEls.expirados;
  destino.innerHTML = "";
  const lista = (d.recebimentos || []).filter(cobExpirado).sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento)));
  // Desde 29/11/2026 (dono) é a página aberta pelo cartão vermelho: sem abre/fecha.
  const lado = cobEl("span", "cob-fila-lado");
  lado.append(cobEl("span", "cob-anotadas-resumo", lista.length ? `${lista.length} · ${dinheiro(cobSoma(lista))}` : "nenhum"));
  cobCab(destino, "Boletos expirados", "255, 77, 79", COB_IC.sino, lado);
  if (!lista.length) { destino.append(cobEl("p", "doc-hint", "Boletos que passaram de 30 dias do vencimento sem pagamento.")); return; }
  destino.append(cobEl("p", "doc-hint", "Passaram de 30 dias do vencimento: o boleto não aceita mais pagamento e não entra no a receber. Combine com o cliente (PIX, boleto novo) ou cancele."));
  const caixa = cobEl("div", "cob-lista");
  lista.forEach((x) => caixa.append(cobLinhaExpirada(x)));
  destino.append(caixa);
}

// Começa fechado toda vez que o Financeiro é aberto (28/11/2026, dono: não abrir sem ele tocar).
let cobTudoAberto = true; // na página (28/11/2026) fica sempre aberto
function cobDesenharPeriodo(d) {
  const destino = cobEls.periodo;
  destino.innerHTML = "";
  const seletor = cobEl("div", "cob-seg");
  [["dia", "Dia"], ["semana", "Semana"], ["mes", "Mês"]].forEach(([v, r]) => {
    const b = cobBotao(r, () => { cobPeriodo = v; cobDesenharPeriodo(cobDados); }, cobPeriodo === v ? "cob-seg-ativo" : "");
    seletor.append(b);
  });
  // Tocar no título abre e fecha (28/11/2026, dono); os botões Dia/Semana/Mês continuam só trocando a visão.
  const lado = cobEl("span", "cob-fila-lado");
  const seta = cobEl("span", "cob-fila-seta" + (cobTudoAberto ? " aberta" : ""));
  seta.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  if (cobTudoAberto) { /* sem o filtro Dia/Semana/Mês (31/12/2026, dono): os previstos vêm por dia */ }
  else { const abertos = (d.recebimentos || []).filter((x) => cobAberta(x) && !cobExpirado(x)); lado.append(cobEl("span", "cob-anotadas-resumo", `${abertos.length} · ${dinheiro(cobSoma(abertos, cobValorAReceber))}`)); }
  cobCab(destino, "Tudo a receber", "91, 141, 239", COB_IC.barras, lado); // azul igual ao cartão (28/11/2026)
  // 28/11/2026 (dono): CNPJ e busca valem para todas as caixas (antes só no "Todas as cobranças", que saiu).
  const filtros = cobEl("div", "cob-filtros cob-t-filtros");
  const segCnpj = cobEl("div", "cob-seg");
  [["", "Os dois CNPJs"], ["CNPJ 1", "CNPJ 1"], ["CNPJ 2", "CNPJ 2"]].forEach(([v, r]) => {
    segCnpj.append(cobBotao(r, () => { cobFiltro.cnpj = v; cobDesenharPeriodo(cobDados); }, cobFiltro.cnpj === v ? "cob-seg-ativo" : ""));
  });
  const busca = cobEl("input", "cob-busca");
  busca.type = "text";
  busca.setAttribute("aria-label", "Buscar cobrança");
  busca.placeholder = "Buscar por cliente, nota, serviço ou CPF/CNPJ";
  busca.value = cobFiltro.busca;
  filtros.append(busca, segCnpj);
  const resumo = cobEl("p", "doc-hint cob-sem-previsao");
  const corpo = cobEl("div");
  destino.append(resumo, filtros, corpo);
  busca.addEventListener("input", () => { cobFiltro.busca = busca.value; cobDesenharCaixasReceber(d, resumo, corpo); });
  cobDesenharCaixasReceber(d, resumo, corpo);
}
function cobDesenharCaixasReceber(d, resumo, destino) {
  destino.innerHTML = "";
  const hoje = hojeISO();
  const termo = normalizarTexto(cobFiltro.busca || "");
  const todos = (d.recebimentos || []).filter((x) => {
    if (cobFiltro.cnpj && x.emissor !== cobFiltro.cnpj) return false;
    if (termo && !normalizarTexto(`${x.cliente} ${x.descricao} ${x.notaNumero || ""} ${x.documento || ""}`).includes(termo)) return false;
    return true;
  });
  const itens = todos.filter((x) => cobAberta(x) && !cobExpirado(x));
  const comData = itens.filter((x) => !cobSemPrevisao(x));
  const semPrevisao = itens.filter(cobSemPrevisao);
  const vencidos = comData.filter((x) => x.vencimento < hoje);
  const previstos = comData.filter((x) => x.vencimento >= hoje);
  // Só as criadas nos últimos 30 dias (31/12/2026, dono); as mais antigas vêm pelo "Mostrar mais".
  const doPainel = todos.filter((x) => x.status === "Cancelado");
  const antigas = (cobCancMais ? cobCancMais.itens : []).filter((x) => !termo || normalizarTexto(`${x.cliente} ${x.descricao}`).includes(termo)).filter((x) => !cobFiltro.cnpj || x.emissor === cobFiltro.cnpj);
  const todasCanc = doPainel.concat(antigas.filter((x) => !doPainel.some((y) => y.id === x.id)));
  const canceladas = todasCanc.filter((x) => !x.criadoEm || cobDias(String(x.criadoEm).slice(0, 10), hoje) <= cobCancDias);
  // O botão só aparece se existir cancelada mais antiga que o período mostrado.
  const temMaisAntigas = canceladas.length < todasCanc.length || Boolean(cobCancMais ? cobCancMais.temMais : d.temCanceladasAntigas);
  const grupos = new Map();
  for (const x of previstos.slice().sort((a, b) => a.vencimento.localeCompare(b.vencimento))) {
    const k = cobChavePeriodo(x.vencimento);
    grupos.set(k, (grupos.get(k) || []).concat(x));
  }
  const linhas = [];
  for (const [k, lista] of grupos) linhas.push({ chave: k, lista, rotulo: cobRotuloPeriodo(k), qtd: lista.length, total: cobSoma(lista) });
  // Toque abre e fecha o que está embaixo; fica como estava ao atualizar a tela.
  const abreFecha = (row, corpo, chave) => {
    row.classList.add("cob-t-abre");
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    const mostrar = () => { const ab = cobPeriodoAbertos.has(chave); corpo.hidden = !ab; row.classList.toggle("aberta", ab); row.setAttribute("aria-expanded", String(ab)); };
    const alternar = () => { if (cobPeriodoAbertos.has(chave)) cobPeriodoAbertos.delete(chave); else cobPeriodoAbertos.add(chave); mostrar(); };
    row.addEventListener("click", alternar);
    row.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); alternar(); } });
    mostrar();
  };
  const linhaDe = (rotulo, qtdTexto, total, maior, classe) => {
    const row = cobEl("div", "cob-t-linha " + (classe || ""));
    const barra = cobEl("span", "cob-t-barra");
    barra.style.width = `${Math.max(2, Math.round((total / Math.max(1, maior)) * 100))}%`;
    const nome = cobEl("span", "cob-t-nome");
    nome.append(cobEl("span", "", rotulo), barra);
    row.append(nome, cobEl("span", "cob-t-qtd", qtdTexto), cobEl("strong", "cob-t-total", dinheiro(total)));
    return row;
  };
  const porData = (a, b) => String(a.vencimento || a.criadoEm).localeCompare(String(b.vencimento || b.criadoEm));
  const filtrando = Boolean(cobFiltro.cnpj || termo);
  // Resumo em tabelinha (31/12/2026, dono). O vencido já está dentro do total.
  resumo.textContent = itens.length ? "" : filtrando ? "Nada a receber com esse filtro." : "Nada a receber agora.";
  resumo.classList.toggle("cob-resumo-tabela", itens.length > 0);
  if (itens.length) {
    const pares = [["Contas", String(itens.length)], ["Total", dinheiro(cobSoma(itens, cobValorAReceber))]];
    if (vencidos.length) pares.push(["Vencidos (com juros)", dinheiro(cobSoma(vencidos, cobValorHoje))]);
    if (filtrando) pares.push(["Filtro", "ligado"]);
    pares.forEach(([r, v]) => resumo.append(cobEl("span", "", r), cobEl("strong", "", v)));
  }
  // Caixas, uma embaixo da outra: Previstos (abre os dias, semanas ou meses), Sem previsão, Vencidos e
  // Canceladas. Cada uma mostra quantas e o total (o que era o rodapé do "Todas as cobranças").
  const caixas = cobEl("div", "cob-t-caixas");
  const totalGeral = Math.max(1, cobSoma(itens, cobValorAReceber), cobSoma(canceladas));
  const caixa = (chave, row, corpo, classe) => {
    const box = cobEl("div", "cob-t-caixa " + classe);
    box.append(row, corpo);
    abreFecha(row, corpo, "caixa:" + chave);
    caixas.append(box);
  };
  const listaSimples = (lista, ordem) => {
    const corpo = cobEl("div", "cob-t-corpo");
    lista.slice().sort(ordem || porData).forEach((x) => corpo.append(cobLinha(x)));
    return corpo;
  };
  // Boletos expirados ficam no bloco próprio, embaixo (cobDesenharExpirados).
  // Previstos e Sem previsão sempre à vista, com zero quando vazios (28/11/2026, dono).
  {
    const tabela = cobEl("div", "cob-tabela cob-t-corpo");
    if (!previstos.length) tabela.append(cobEl("p", "doc-hint", "Nenhum boleto previsto."));
    const maiorDia = Math.max(1, ...linhas.map((l) => l.total));
    for (const l of linhas) {
      const row = linhaDe(l.rotulo, cobPlural(l.qtd, "boleto", "boletos"), l.total, maiorDia, l.classe);
      const detalhe = cobEl("div", "cob-t-detalhe");
      l.lista.slice().sort(porData).forEach((x) => detalhe.append(cobLinha(x)));
      tabela.append(row, detalhe);
      abreFecha(row, detalhe, cobPeriodo + ":" + l.chave);
    }
    caixa("previstos", linhaDe("Previstos para receber", previstos.length ? cobPlural(previstos.length, "boleto", "boletos") : "nenhum", cobSoma(previstos), totalGeral), tabela, "cob-l-previsto");
  }
  {
    const corpo = cobEl("div", "cob-t-corpo");
    if (!semPrevisao.length) corpo.append(cobEl("p", "doc-hint", "Nenhuma nota ou recibo sem boleto a receber."));
    semPrevisao.slice().sort(porData).forEach((x) => {
      const linha = cobLinha(x);
      const dias = Math.max(0, cobDias(String(x.criadoEm).slice(0, 10), hojeISO()));
      linha.querySelector(".cob-linha-sub").textContent += ` · há ${cobPlural(dias, "dia", "dias")}`;
      corpo.append(linha);
    });
    caixa("sem", linhaDe("Sem previsão", semPrevisao.length ? cobPlural(semPrevisao.length, "conta", "contas") : "nenhuma", cobSoma(semPrevisao), totalGeral), corpo, "cob-l-sem");
  }
  // Vencidos sempre à vista (28/11/2026, dono), mesmo sem nenhum; por último desde 29/11/2026 (dono).
  {
    const corpoV = vencidos.length ? listaSimples(vencidos) : cobEl("div", "cob-t-corpo");
    // Na etiqueta, só "há N dias": já está dentro de Vencidos (31/12/2026, dono).
    corpoV.querySelectorAll(".cob-linha").forEach((l) => {
      const p = l.querySelector(".cob-pilula"), vence = l.querySelector(".cob-linha-vence");
      p.textContent = p.textContent.replace(/^Vencido /, "");
      // À direita, ao lado da data de vencimento (31/12/2026, dono).
      if (vence) vence.textContent = vence.textContent.replace(/^Vence /, "Venceu ");
      const topo = cobEl("span", "cob-venc-topo");
      topo.append(p, ...(vence ? [vence] : []));
      l.querySelector(".cob-linha-valor").prepend(topo);
    });
    if (!vencidos.length) corpoV.append(cobEl("p", "doc-hint", "Nenhum boleto vencido."));
    if (vencidos.length) corpoV.prepend(cobEl("p", "doc-hint cob-t-explica", "Ainda podem ser pagos (até 30 dias). Total com multa e juros de hoje."));
    caixa("vencidos", linhaDe("Vencidos", vencidos.length ? cobPlural(vencidos.length, "boleto", "boletos") : "nenhum", cobSoma(vencidos, cobValorHoje), totalGeral), corpoV, "cob-l-vencido");
  }
  // Recebidas (últimos 2 a 3 meses) e canceladas (últimos 30 dias): mais nova primeiro.
  const maisNova = (a, b) => String(b.dataRecebimento || b.criadoEm).localeCompare(String(a.dataRecebimento || a.criadoEm));
  // Recebidas saíram daqui (28/11/2026, dono): ficam só na página do cartão "Recebido no mês".
  if (canceladas.length || temMaisAntigas) {
    const corpoC = listaSimples(canceladas, maisNova);
    if (temMaisAntigas) {
      // Só busca no servidor quando o dono toca (31/12/2026, dono): 60, 90, 120 dias...
      const mais = cobBotao(`Mostrar mais (${cobCancDias + 30} dias)`, async () => {
        mais.disabled = true;
        mais.textContent = "Carregando…";
        let r;
        try { r = await pedirAoN8n("cobrancas", { acao: "canceladas", dias: cobCancDias + 30 }); } catch (err) { r = null; }
        if (!r || !r.ok) { mais.disabled = false; mais.textContent = "Não consegui carregar. Tentar de novo"; return; }
        cobCancDias += 30;
        cobCancMais = r;
        cobDesenharPeriodo(cobDados);
      }, "cob-canc-mais");
      corpoC.append(mais);
    }
    caixa("canceladas", linhaDe(`Canceladas (últimos ${cobCancDias} dias)`, cobPlural(canceladas.length, "conta", "contas"), cobSoma(canceladas), totalGeral),
      corpoC, "cob-l-cancelado");
  }
  destino.append(caixas);
}

// --- WhatsApp: a mensagem fica pronta e sai do WhatsApp do dono (o do Asaas continua desligado) ---
function cobWhatsapp(x) {
  const pix = ((cobDados && cobDados.contas && cobDados.contas[x.emissor]) || {}).pix;
  const como = pix ? "boleto ou PIX" : "boleto";
  const texto = cobVencida(x)
    ? `Olá! Tudo bem? O boleto de ${dinheiro(x.valor)} (${x.descricao || "serviço"}) venceu em ${dataBonita(x.vencimento)}. Pelo link ele já sai com o valor de hoje, ${dinheiro(cobValorHoje(x))} com multa e juros, e pode ser pago por ${como}:\n${x.link}\nSe já pagou, pode desconsiderar. Obrigado!\nSoluções Rápidas · ${COB_TEL}`
    : `Olá! Tudo bem? Segue o boleto de ${dinheiro(x.valor)} (${x.descricao || "serviço"}), com vencimento em ${dataBonita(x.vencimento)}. Pode ser pago por ${como}:\n${x.link}\nQualquer dúvida, estou à disposição.\nSoluções Rápidas · ${COB_TEL}`;
  const numero = String(x.whatsapp || "").replace(/\D/g, "");
  window.open(`https://wa.me/${numero.length >= 12 ? numero : ""}?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
}
