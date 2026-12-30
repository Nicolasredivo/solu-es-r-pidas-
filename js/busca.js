// Busca rápida do menu (Ctrl+K).

// ----- Busca rápida (Ctrl+K) -----

const buscaRapida = { aberta: false, itens: [], indice: 0, cliente: null, focoAntes: null };
const buscaRapidaEl = document.getElementById("busca-rapida");
const buscaRapidaCampo = document.getElementById("busca-rapida-campo");
const buscaRapidaLista = document.getElementById("busca-rapida-lista");
const buscaRapidaContexto = document.getElementById("busca-rapida-contexto");

const BUSCA_TELAS = [
  { nome: "Início", chaves: "painel home", pagina: "inicio" },
  { nome: "Clientes", chaves: "cadastro consultar", pagina: "cadastro", aba: '#page-cadastro .subtab[data-subpage="consultar"]' },
  { nome: "Contatos", chaves: "cadastro sindico zelador", pagina: "contatos" },
  { nome: "Administradoras", chaves: "cadastro", pagina: "administradoras" },
  { nome: "Sindicatura", chaves: "cadastro sindicos", pagina: "sindicatura" },
  { nome: "E-mails", chaves: "cadastro email", pagina: "emails" },
  // Painel, A pagar e Contas fixas saíram do Financeiro (22/11/2026): fica só o A receber.
  { nome: "Financeiro · A receber", chaves: "contas recebimentos boletos", pagina: "financeiro", aba: '.subtab-fin[data-subfin="receber"]' },
  { nome: "Chamados", chaves: "consultar servicos", pagina: "chamados", aba: '#page-chamados .subtab[data-subpage="ch-consultar"]' },
  { nome: "Agenda", chaves: "calendario horarios", pagina: "agenda" },
  { nome: "Atendimento", chaves: "servico em andamento visita", pagina: "atendimento" },
  { nome: "Documentos · PDFs", chaves: "orcamento recibo laudo comunicado", pagina: "documentos", aba: '.subtab-doc[data-subdoc="pdfs"]' },
  { nome: "Notas fiscais", chaves: "nf nfse emitir", pagina: "documentos", aba: "#aba-doc-notas", dono: true },
  { nome: "Arquivos", chaves: "pastas pdf guardados", pagina: "documentos", aba: "#aba-doc-arquivos", dono: true },
  { nome: "Veículo", chaves: "carro pneus combustivel", pagina: "veiculo" },
  { nome: "Usuários", chaves: "acessos convites", pagina: "usuarios", dono: true },
];
const BUSCA_ACOES = [
  { nome: "Novo chamado", chaves: "criar abrir servico", acao: "novo-chamado", ic: "mais", cor: "251, 191, 36" },
  { nome: "Novo cliente", chaves: "cadastrar adicionar", acao: "novo-cliente", ic: "mais", cor: "192, 132, 252" },
  { nome: "Emitir nota fiscal", chaves: "nf nfse nota", acao: "emitir-nota", ic: "nota", cor: "129, 140, 248", dono: true },
  { nome: "Gerar documento", chaves: "pdf orcamento recibo laudo comunicado", detalhe: "Orçamento, recibo, laudo ou comunicado", acao: "novo-documento", ic: "documento", cor: "129, 140, 248" },
];

// Ícone e cor de cada tela são os do próprio menu (lidos da tela: não há uma segunda lista para manter igual).
function buscaIconeDaTela(pagina) {
  const item = document.querySelector(`.sidebar-item[data-page="${pagina}"]`);
  if (!item) return { ic: "", cor: "91, 141, 239" };
  const desenho = item.querySelector(".sidebar-icone") || (item.closest(".sidebar-grupo") || document).querySelector(".sidebar-grupo-cabecalho .sidebar-icone");
  return { ic: desenho ? desenho.innerHTML : "", cor: getComputedStyle(item).getPropertyValue("--sec-rgb").trim() || "91, 141, 239" };
}

function buscaAcoesDoCliente(c) {
  const doc = String(c.documento || "");
  return [
    { titulo: "Abrir o cadastro", detalhe: "Dados, endereços e contatos", ic: PAINEL_IC.cliente, cor: "192, 132, 252", executar: () => buscaAbrirCadastro(c) },
    painelInicio.dono && { titulo: "Emitir nota fiscal", detalhe: `Sai pelo ${c.atendidoPor === "CNPJ 2" ? "CNPJ 2" : "CNPJ 1"}`, ic: PAINEL_IC.nota, cor: "129, 140, 248",
      executar: () => { if (painelIr("documentos", "#aba-doc-notas")) nfEscolherCliente(c.id); } },
    { titulo: "Gerar documento (PDF)", detalhe: "Orçamento, recibo, laudo ou comunicado", ic: PAINEL_IC.documento, cor: "129, 140, 248",
      executar: () => { if (painelIr("documentos", '.subtab-doc[data-subdoc="pdfs"]')) puxarClienteNoDocumento(c.id); } },
    painelInicio.dono && { titulo: "Ver os arquivos", detalhe: "Notas, laudos, recibos e orçamentos guardados", ic: PAINEL_IC.pasta, cor: "129, 140, 248",
      executar: () => { if (painelIr("documentos", "#aba-doc-arquivos")) setTimeout(() => arqAbrirCliente(c.id), 60); } },
    doc && { titulo: `Copiar o ${doc.length === 11 ? "CPF" : "CNPJ"}`, detalhe: formatarDocumento(doc), ic: PAINEL_IC.copiar, cor: "148, 163, 184",
      executar: () => copiarTexto(formatarDocumento(doc), `${doc.length === 11 ? "CPF" : "CNPJ"} copiado.`) },
  ].filter(Boolean);
}

// Abre o cadastro do cliente na Consulta: filtra a lista pelo documento (ou pelo nome) e toca na linha dele.
async function buscaAbrirCadastro(c) {
  if (!painelIr("cadastro", '#page-cadastro .subtab[data-subpage="consultar"]')) return;
  await garantirCadastrosCarregados();
  for (let i = 0; i < 40 && !listaCarregada; i += 1) await new Promise((ok) => setTimeout(ok, 150));
  buscaInput.value = c.documento ? formatarDocumento(c.documento) : c.razaoSocial || c.nomeFantasia || "";
  const abrir = () => {
    desenharLista();
    const linha = listaBox.querySelector(".cadastro");
    if (linha && !linha.classList.contains("aberto")) linha.querySelector(".cadastro-resumo").click();
  };
  abrir();
  // Se a Consulta ainda estava chegando do servidor, ela se redesenha fechada: abre de novo, uma vez.
  setTimeout(() => {
    if (!document.getElementById("page-cadastro").classList.contains("hidden") && !listaBox.querySelector(".cadastro.aberto")) abrir();
  }, 1500);
}

// Pesquisas recentes (17/11/2026, pedido do dono): as 3 últimas que levaram a abrir algo, a mais nova primeiro,
// sem repetir (a mesma pesquisa, mesmo com outra caixa ou acento, sobe para o topo). Ficam só neste aparelho e
// saem ao "Sair". Tocar numa delas escreve a pesquisa de novo no campo.
const CHAVE_BUSCA_RECENTES = "sr_busca_recentes";
const BUSCA_MAX_RECENTES = 3; // só os 3 últimos (pedido do dono, 30/11/2026)

function buscaRecentes() {
  try {
    const lista = JSON.parse(localStorage.getItem(CHAVE_BUSCA_RECENTES) || "[]");
    return Array.isArray(lista) ? lista.filter((t) => typeof t === "string" && t.trim()).slice(0, BUSCA_MAX_RECENTES) : [];
  } catch (e) {
    return [];
  }
}

function buscaGuardarRecente(texto) {
  const limpo = String(texto || "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!limpo) return;
  const lista = [limpo, ...buscaRecentes().filter((t) => normalizarTexto(t) !== normalizarTexto(limpo))].slice(0, BUSCA_MAX_RECENTES);
  try { localStorage.setItem(CHAVE_BUSCA_RECENTES, JSON.stringify(lista)); } catch (e) { /* sem espaço ou bloqueado: segue sem histórico */ }
}

const BUSCA_IC_RELOGIO = '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>';

function buscaMontar() {
  const termo = normalizarTexto(buscaRapidaCampo.value);
  const digitos = buscaRapidaCampo.value.replace(/\D/g, "");
  const dono = painelInicio.dono;
  const grupos = [];
  const casa = (texto) => !termo || normalizarTexto(texto).includes(termo);

  if (buscaRapida.cliente) {
    grupos.push({ titulo: "O que fazer com este cliente", itens: buscaAcoesDoCliente(buscaRapida.cliente).filter((a) => casa(`${a.titulo} ${a.detalhe}`)) });
  } else {
    if (!termo) {
      const recentes = buscaRecentes().map((t) => ({
        titulo: t, detalhe: "", semIcone: true, cor: "148, 163, 184", segue: true, recente: true,
        executar: () => { buscaRapidaCampo.value = t; buscaAtualizar(); },
      }));
      if (recentes.length) grupos.push({ titulo: "Recentes", ic: BUSCA_IC_RELOGIO, itens: recentes });
    }
    // Campo vazio: só os recentes (as telas e ações já estão no menu; aparecem quando digita). Pedido do dono, 30/11/2026.
    const acoes = !termo ? [] : BUSCA_ACOES.filter((a) => (dono || !a.dono) && casa(`${a.nome} ${a.chaves}`))
      .map((a) => ({ titulo: a.nome, detalhe: a.detalhe || "", ic: PAINEL_IC[a.ic], cor: a.cor, executar: () => painelAcao(a.acao) }));
    if (acoes.length) grupos.push({ titulo: "Ações", itens: acoes });

    // "#12" procura só chamado; número solto procura chamado e nota com exatamente esse número.
    const soChamado = /^\s*#\d+\s*$/.test(buscaRapidaCampo.value);
    if (termo) {
      const clientes = soChamado ? [] : cadastros.filter((c) => normalizarTexto([c.razaoSocial, c.nomeFantasia, c.contato].filter(Boolean).join(" ")).includes(termo)
        || (digitos.length >= 3 && String(c.documento || "").includes(digitos))).slice(0, 7)
        .map((c) => ({
          titulo: c.nomeFantasia || c.razaoSocial || "Cliente sem nome",
          detalhe: [c.razaoSocial && c.razaoSocial !== c.nomeFantasia ? c.razaoSocial : "", c.documento ? formatarDocumento(c.documento) : "", c.atendidoPor === "CNPJ 2" ? "CNPJ 2" : ""].filter(Boolean).join(" · "),
          ic: PAINEL_IC.cliente, cor: "192, 132, 252", segue: true,
          executar: () => { buscaRapida.cliente = c; buscaRapidaCampo.value = ""; buscaAtualizar(); },
        }));
      if (clientes.length) grupos.push({ titulo: "Clientes", itens: clientes });

      const numero = (buscaRapidaCampo.value.match(/^\s*#?(\d{1,6})\s*$/) || [])[1];
      const chamadosAchados = [...chamadosComData, ...chamadosSemData].filter((c) => c.status !== "Cancelado").filter((c) => (numero ? String(c.numero) === numero
        : normalizarTexto([c.clienteNome, c.enderecoCopia, c.descricaoSolicitacao].filter(Boolean).join(" ")).includes(termo))).slice(0, 5)
        .map((c) => ({
          titulo: `Chamado #${c.numero} · ${c.clienteNome || "Sem nome"}`,
          detalhe: [c.status, c.reservadoInicio ? `${agFmt(agDeIso(c.reservadoInicio), { day: "2-digit", month: "2-digit" })} às ${agHoraStr(agDeIso(c.reservadoInicio))}` : "sem data", c.enderecoCopia].filter(Boolean).join(" · "),
          ic: PAINEL_IC.chamado, cor: "251, 191, 36",
          executar: () => { if (c.reservadoInicio) { if (painelIr("agenda")) agendaPularPara(c); } else painelIr("chamados", '#page-chamados .subtab[data-subpage="ch-consultar"]'); },
        }));
      if (chamadosAchados.length) grupos.push({ titulo: "Chamados", itens: chamadosAchados });

      const notasAchadas = dono && painelInicio.notas && !soChamado ? painelInicio.notas.filter((n) => n.numeroNota && (numero ? String(n.numeroNota) === numero
        : normalizarTexto(n.tomadorNome || "").includes(termo))).slice(0, 4)
        .map((n) => ({
          titulo: `Nota nº ${n.numeroNota} · ${n.tomadorNome || "Sem nome"}`,
          detalhe: [n.status, nfData(n.competencia), nfReais(Number(n.valor || 0)), n.emissor].filter(Boolean).join(" · "),
          ic: PAINEL_IC.nota, cor: "129, 140, 248",
          executar: () => { if (n.pdf && n.pdf.url) abrirPdfEmNovaAba(n.pdf.url); else painelIr("documentos", "#aba-doc-notas"); },
        })) : [];
      if (notasAchadas.length) grupos.push({ titulo: "Notas fiscais", itens: notasAchadas });
    }

    const telas = !termo ? [] : BUSCA_TELAS.filter((t) => (dono || !t.dono) && casa(`${t.nome} ${t.chaves}`))
      .map((t) => ({ titulo: t.nome, detalhe: "", ...buscaIconeDaTela(t.pagina), executar: () => painelIr(t.pagina, t.aba || "") }));
    if (telas.length) grupos.push({ titulo: "Ir para", itens: telas });
  }
  return grupos;
}

function buscaAtualizar() {
  const grupos = buscaMontar();
  buscaRapida.itens = grupos.flatMap((g) => g.itens);
  buscaRapida.indice = Math.min(buscaRapida.indice, Math.max(0, buscaRapida.itens.length - 1));
  const c = buscaRapida.cliente;
  buscaRapidaContexto.textContent = c ? c.nomeFantasia || c.razaoSocial || "Cliente" : "";
  buscaRapidaContexto.classList.toggle("hidden", !c);
  buscaRapidaCampo.placeholder = c ? "O que fazer?" : "Buscar";
  // Nada para mostrar com o campo vazio (sem recentes): a lista nem aparece.
  buscaRapidaLista.classList.toggle("hidden", !buscaRapida.aberta || (!buscaRapida.itens.length && !buscaRapidaCampo.value.trim()));
  let n = 0;
  buscaRapidaLista.innerHTML = buscaRapida.itens.length
    ? grupos.map((g) => (g.itens.length ? `<div class="busca-grupo">${g.ic ? `<svg viewBox="0 0 24 24" aria-hidden="true">${g.ic}</svg>` : ""}${escapeHtml(g.titulo)}</div>${g.itens.map((item) => {
      const i = n++;
      return `<button type="button" class="busca-item${i === buscaRapida.indice ? " ativo" : ""}" data-busca-i="${i}" role="option" aria-selected="${i === buscaRapida.indice}" style="--cor: ${item.cor || "91, 141, 239"}">
          ${item.semIcone ? "" : `<span class="busca-ic"><svg viewBox="0 0 24 24" aria-hidden="true">${item.ic || ""}</svg></span>`}
          <span class="busca-texto"><b>${escapeHtml(item.titulo)}</b>${item.detalhe ? `<small>${escapeHtml(item.detalhe)}</small>` : ""}</span>
          ${item.recente ? `<span class="busca-remover" data-busca-remover="${escapeHtml(item.titulo)}" role="button" aria-label="Tirar dos recentes" title="Tirar dos recentes"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></span>` : item.segue ? painelSvg("seta") : ""}
        </button>`;
    }).join("")}` : "")).join("")
    : `<div class="busca-nada">Nada encontrado para “${escapeHtml(buscaRapidaCampo.value.trim())}”.</div>`;
}

function buscaMarcar(indice) {
  if (!buscaRapida.itens.length) return;
  buscaRapida.indice = (indice + buscaRapida.itens.length) % buscaRapida.itens.length;
  buscaRapidaLista.querySelectorAll(".busca-item").forEach((el) => {
    const ativo = Number(el.dataset.buscaI) === buscaRapida.indice;
    el.classList.toggle("ativo", ativo);
    el.setAttribute("aria-selected", String(ativo));
    if (ativo) el.scrollIntoView({ block: "nearest" });
  });
}

function buscaExecutar(indice) {
  const item = buscaRapida.itens[indice];
  if (!item) return;
  // Guarda o que foi digitado quando leva a algum lugar (no cliente, o texto que achou o cliente; dentro das ações
  // de um cliente o campo só filtra as ações e não conta).
  if (!item.recente && !buscaRapida.cliente) buscaGuardarRecente(buscaRapidaCampo.value);
  // O item de cliente devolve true: a janela continua aberta, agora com as ações dele.
  if (item.segue) {
    buscaRapida.indice = 0;
    item.executar();
    return;
  }
  buscaFechar();
  item.executar();
}

function buscaAbrir() {
  if (buscaRapida.aberta || appView.classList.contains("hidden") || document.querySelector("dialog[open]")) return;
  buscaRapida.aberta = true;
  buscaRapida.cliente = null;
  buscaRapida.indice = 0;
  buscaRapidaLista.classList.remove("hidden");
  // No celular o menu é gaveta: o Ctrl+K (teclado ligado ao celular) abre a gaveta para mostrar o campo.
  if (window.matchMedia("(max-width: 767px)").matches && !sidebar.classList.contains("open")) openSidebar();
  // Menu estreito (só ícones): o campo não cabe. O menu abre na largura normal enquanto busca e volta ao fechar (20/12/2026, dono).
  const raiz = document.documentElement.style;
  if (window.matchMedia("(min-width: 1024px)").matches && getComputedStyle(buscaRapidaCampo).display === "none") {
    buscaRapida.larguraAntes = raiz.getPropertyValue("--largura-menu");
    raiz.removeProperty("--largura-menu");
  }
  buscaAtualizar();
  if (document.activeElement !== buscaRapidaCampo) buscaRapidaCampo.focus();
  // A lista de clientes pode ainda não ter vindo nesta sessão: busca e refaz o resultado quando chegar.
  garantirCadastrosCarregados().then(() => { if (buscaRapida.aberta) buscaAtualizar(); }).catch(() => {});
}

function buscaFechar() {
  if (!buscaRapida.aberta) return;
  buscaRapida.aberta = false;
  buscaRapida.cliente = null;
  buscaRapidaCampo.value = "";
  buscaRapidaLista.classList.add("hidden");
  buscaRapidaContexto.classList.add("hidden");
  buscaRapidaCampo.placeholder = "Buscar";
  if (document.activeElement === buscaRapidaCampo) buscaRapidaCampo.blur();
  // Se o dono arrastou o menu no meio da busca, vale a largura nova.
  const raiz = document.documentElement.style;
  if (buscaRapida.larguraAntes && !raiz.getPropertyValue("--largura-menu")) raiz.setProperty("--largura-menu", buscaRapida.larguraAntes);
  buscaRapida.larguraAntes = "";
}

// X do campo: apaga o que foi digitado e fecha a lista.
document.getElementById("busca-limpar").addEventListener("click", buscaFechar);

// Tocar no campo abre a lista; tocar fora dela fecha.
buscaRapidaCampo.addEventListener("focus", buscaAbrir);
buscaRapidaCampo.addEventListener("click", buscaAbrir);
// Com o menu estreito só a lupa aparece: tocar nela também abre a busca.
buscaRapidaEl.querySelector(".busca-topo").addEventListener("click", (ev) => { if (!ev.target.closest("button")) buscaAbrir(); });
document.addEventListener("pointerdown", (evento) => {
  if (buscaRapida.aberta && !buscaRapidaEl.contains(evento.target)) buscaFechar();
});

buscaRapidaCampo.addEventListener("input", () => {
  if (!buscaRapida.aberta) buscaAbrir();
  buscaRapida.indice = 0;
  buscaAtualizar();
});
buscaRapidaLista.addEventListener("click", (evento) => {
  // X de um recente: tira só ele do histórico, sem abrir nada.
  const remover = evento.target.closest && evento.target.closest("[data-busca-remover]");
  if (remover) {
    const alvo = normalizarTexto(remover.dataset.buscaRemover);
    try { localStorage.setItem(CHAVE_BUSCA_RECENTES, JSON.stringify(buscaRecentes().filter((t) => normalizarTexto(t) !== alvo))); } catch (e) { /* segue */ }
    buscaRapida.indice = 0;
    buscaAtualizar();
    buscaRapidaCampo.focus();
    return;
  }
  const item = evento.target.closest && evento.target.closest("[data-busca-i]");
  if (item) buscaExecutar(Number(item.dataset.buscaI));
});
buscaRapidaLista.addEventListener("pointermove", (evento) => {
  const item = evento.target.closest && evento.target.closest("[data-busca-i]");
  if (item && Number(item.dataset.buscaI) !== buscaRapida.indice) buscaMarcar(Number(item.dataset.buscaI));
});

// Na fase de captura: com a busca aberta, as teclas são dela (Esc não fecha outra janela por baixo).
document.addEventListener("keydown", (evento) => {
  if ((evento.ctrlKey || evento.metaKey) && !evento.altKey && !evento.shiftKey && evento.key.toLowerCase() === "k") {
    evento.preventDefault();
    evento.stopPropagation();
    if (buscaRapida.aberta) buscaFechar();
    else buscaAbrir();
    return;
  }
  if (!buscaRapida.aberta) return;
  if (evento.key === "Escape") {
    evento.preventDefault();
    evento.stopPropagation();
    if (buscaRapida.cliente) {
      buscaRapida.cliente = null;
      buscaRapida.indice = 0;
      buscaAtualizar();
    } else buscaFechar();
  } else if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
    evento.preventDefault();
    buscaMarcar(buscaRapida.indice + (evento.key === "ArrowDown" ? 1 : -1));
  } else if (evento.key === "Enter") {
    evento.preventDefault();
    evento.stopPropagation();
    buscaExecutar(buscaRapida.indice);
  } else if (evento.key === "Backspace" && buscaRapida.cliente && !buscaRapidaCampo.value) {
    evento.preventDefault();
    buscaRapida.cliente = null;
    buscaRapida.indice = 0;
    buscaAtualizar();
  } else if (evento.key === "Tab") {
    // Sair do campo com Tab fecha a lista.
    buscaFechar();
  }
}, true);
