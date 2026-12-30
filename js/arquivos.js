// Documentos > Arquivos: documentos guardados por cliente.

// ----- Arquivos por cliente (etapa 3, 13/11/2026) -----
//
// Terceira aba de Documentos: a lista de todos os clientes (só o nome); tocar num cliente abre as pastas dele
// (NFS-e, Orçamentos, Recibos, Comunicados, Laudos, Serviços e Relatório técnico, os dois últimos ainda a
// definir); tocar numa pasta lista os arquivos, do mais recente para o mais antigo; "Visualizar" abre o PDF
// por cima da tela. Dados do fluxo "App - Arquivos" (ações "resumo" e "cliente"); a busca por palavras e os
// filtros de período, ordem e valor entram na etapa 4. Só aparece para quem tem acesso total.

const arqTela = document.getElementById("arq-tela");
const arqModal = document.getElementById("arq-modal");
document.getElementById("veiculo-doc-link").addEventListener("click", (e) => {
  e.preventDefault();
  const href = e.currentTarget.getAttribute("href");
  if (href && href !== "#") abrirPdfEmNovaAba(href);
});
const ARQ_PASTAS = [
  { id: "nfs", nome: "NFS-e", cls: "arq-c-nfs", ic: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>' },
  { id: "orcamento", nome: "Orçamentos", cls: "arq-c-orc", ic: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h4"/>' },
  { id: "recibo", nome: "Recibos", cls: "arq-c-rec", ic: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>' },
  { id: "comunicado", nome: "Comunicados", cls: "arq-c-com", ic: '<path d="M4 10v4h3l6 4V6L7 10z"/><path d="M16 9a4 4 0 0 1 0 6"/>' },
  { id: "laudo", nome: "Laudos", cls: "arq-c-lau", ic: '<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>' },
  { id: "servico", nome: "Serviços", cls: "arq-c-ser", breve: true, ic: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L4 16.8V20h3.2l5.3-5.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>' },
  { id: "relatorio_tecnico", nome: "Relatório técnico", cls: "arq-c-rel", breve: true, ic: '<path d="M4 20V5"/><path d="M4 20h16"/><path d="M8 16v-5M12 16V8M16 16v-3"/>' },
];
const arq = { view: "lista", cliente: null, pasta: null, busca: "", resumo: null, itens: [], carregando: false, erro: "", qCliente: "", f: null };
const arqFiltrosLimpos = () => ({ q: "", per: "tudo", de: "", ate: "", ord: "novo", em: "", vmin: "", vmax: "", mais: false });
const arqPasta = (id) => ARQ_PASTAS.find((p) => p.id === id);
const arqIcone = (p) => `<svg viewBox="0 0 24 24" aria-hidden="true">${p.ic}</svg>`;
const arqNomeDoCliente = (c) => String(c.nomeFantasia || c.razaoSocial || "Cliente sem nome").trim();
const arqPlural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

async function arqCarregarResumo() {
  arq.erro = "";
  try {
    const r = await pedirAoN8n("arquivos", { acao: "resumo" });
    if (r && r.ok) arq.resumo = r.clientes || {};
    else arq.erro = (r && r.mensagem) || "Não consegui carregar os arquivos.";
  } catch (err) {
    arq.erro = "Não consegui falar com o servidor. O n8n está ligado?";
  }
}

async function arqAbrirAba() {
  arq.view = "lista";
  arq.carregando = true;
  arqDesenhar();
  await garantirCadastrosCarregados();
  await arqCarregarResumo();
  arq.carregando = false;
  arqDesenhar();
}

async function arqAbrirCliente(id) {
  arq.cliente = cadastros.find((c) => c.id === id) || null;
  if (!arq.cliente) return;
  arq.view = "cliente";
  arq.itens = [];
  arq.qCliente = "";
  arq.f = arqFiltrosLimpos();
  arq.carregando = true;
  arq.erro = "";
  arqDesenhar();
  try {
    const r = await pedirAoN8n("arquivos", { acao: "cliente", clienteId: id });
    if (r && r.ok) arq.itens = r.itens || [];
    else arq.erro = (r && r.mensagem) || "Não consegui carregar os arquivos deste cliente.";
  } catch (err) {
    arq.erro = "Não consegui falar com o servidor. O n8n está ligado?";
  }
  arq.carregando = false;
  arqDesenhar();
}

function arqMigalhas(itens) {
  return `<div class="arq-migalhas">${itens.map((i, k) => (i.acao
    ? `<button type="button" data-arq="${i.acao}">${escapeHtml(i.texto)}</button>`
    : `<span>${escapeHtml(i.texto)}</span>`) + (k < itens.length - 1 ? '<span class="arq-sep">›</span>' : "")).join("")}</div>`;
}

function arqDesenhar() {
  if (arq.carregando && arq.view === "lista") {
    arqTela.innerHTML = '<p class="placeholder-text">Carregando...</p>';
    return;
  }
  if (arq.view === "lista") return arqDesenharLista();
  if (arq.view === "cliente") return arqDesenharCliente();
  return arqDesenharPasta();
}

function arqDesenharLista() {
  const termo = normalizarTexto(arq.busca);
  const clientes = cadastros.map((c) => ({ id: c.id, nome: arqNomeDoCliente(c) }))
    .filter((c) => normalizarTexto(c.nome).includes(termo))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
  let html = `<div class="arq-busca"><input type="text" id="arq-busca" placeholder="Buscar cliente pelo nome" autocomplete="off" value="${escapeHtml(arq.busca)}" /></div>
    <div class="arq-conta">${arqPlural(clientes.length, "cliente", "clientes")}</div>`;
  if (arq.erro) html += `<p class="status show error">${escapeHtml(arq.erro)}</p>`;
  if (!clientes.length) html += `<div class="arq-vazio">${cadastros.length ? "Nenhum cliente com esse nome." : "Nenhum cliente cadastrado ainda."}</div>`;
  let letra = "";
  clientes.forEach((c) => {
    const inicial = (normalizarTexto(c.nome)[0] || "#").toUpperCase();
    if (inicial !== letra) { letra = inicial; html += `<div class="arq-letra">${escapeHtml(inicial)}</div>`; }
    const n = arq.resumo && arq.resumo[c.id] ? arq.resumo[c.id].total : 0;
    html += `<button type="button" class="arq-cliente" data-arq-cli="${escapeHtml(c.id)}"><span class="arq-av">${escapeHtml((c.nome[0] || "?").toUpperCase())}</span>
      <span class="arq-nome">${escapeHtml(c.nome)}</span><span class="arq-qt">${n ? arqPlural(n, "arquivo", "arquivos") : ""}</span><span class="arq-seta">›</span></button>`;
  });
  arqTela.innerHTML = html;
  const campo = document.getElementById("arq-busca");
  campo.addEventListener("input", () => {
    arq.busca = campo.value;
    const pos = campo.selectionStart;
    arqDesenharLista();
    const novo = document.getElementById("arq-busca");
    novo.focus();
    novo.setSelectionRange(pos, pos);
  });
  arqTela.querySelectorAll("[data-arq-cli]").forEach((b) => b.addEventListener("click", () => arqAbrirCliente(b.dataset.arqCli)));
}

// ---- busca e filtros (etapa 4) ----

const arqTermos = (q) => normalizarTexto(q).split(/\s+/).filter(Boolean);

// Palavras digitadas em destaque (sem diferenciar maiúscula; o acento precisa bater na parte destacada).
function arqMarcar(texto, termos) {
  let html = escapeHtml(texto);
  (termos || []).forEach((t) => {
    if (!t) return;
    html = html.replace(new RegExp("(" + escapeHtml(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "ig"), "<mark>$1</mark>");
  });
  return html;
}

function arqIntervalo(per) {
  const hoje = hojeParaCampoData();
  const dia = (n) => { const d = new Date(`${hoje}T12:00:00`); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
  const [a, m] = hoje.split("-").map(Number);
  const mesPassado = new Date(a, m - 2, 1);
  const ym = `${mesPassado.getFullYear()}-${String(mesPassado.getMonth() + 1).padStart(2, "0")}`;
  return {
    hoje: [hoje, hoje], "7": [dia(7), hoje], mes: [hoje.slice(0, 7) + "-01", hoje],
    ant: [ym + "-01", ym + "-31"], ano: [hoje.slice(0, 4) + "-01-01", hoje],
  }[per];
}

function arqFiltrar(lista, f) {
  const termos = arqTermos(f.q);
  let de = f.de, ate = f.ate;
  if (f.per !== "tudo" && f.per !== "custom") [de, ate] = arqIntervalo(f.per);
  const resultado = lista.filter((it) => {
    const alvo = normalizarTexto(`${it.titulo} ${it.descricao} ${it.emissor} ${nfData(it.data)} ${it.texto || ""}`);
    if (!termos.every((t) => alvo.includes(t))) return false;
    if (de && String(it.data) < de) return false;
    if (ate && String(it.data) > ate) return false;
    if (f.em && it.emissor !== f.em) return false;
    if (f.vmin !== "" && (it.valor == null || it.valor < Number(f.vmin))) return false;
    if (f.vmax !== "" && (it.valor == null || it.valor > Number(f.vmax))) return false;
    return true;
  });
  resultado.sort((a, b) => (f.ord === "velho" ? String(a.data).localeCompare(String(b.data)) : String(b.data).localeCompare(String(a.data))));
  return resultado;
}

// Redesenha mantendo o cursor no campo de busca (a tela é refeita a cada letra).
function arqRedesenharMantendoFoco(idCampo, desenhar) {
  const antes = document.getElementById(idCampo);
  let pos = null;
  try { pos = antes ? antes.selectionStart : null; } catch (err) { pos = null; } // campo numérico não tem posição de cursor
  desenhar();
  const depois = document.getElementById(idCampo);
  if (!depois) return;
  depois.focus();
  if (pos !== null) { try { depois.setSelectionRange(pos, pos); } catch (err) { /* campo sem cursor */ } }
}

function arqLinha(it, termos, mostrarPasta) {
  const p = arqPasta(it.pasta) || ARQ_PASTAS[0];
  const meta = [nfData(it.data), it.emissor].filter(Boolean).join(" · ");
  // Nota cancelada (16/11/2026): selo vermelho ao lado do título e o valor riscado.
  const selo = it.cancelada ? `<span class="nf-selo nf-selo-cancelada">${NF_ICONE_CANCELADA}Cancelada</span>` : "";
  // Documento trocado por outro (17/11/2026): o antigo fica na pasta com selo "Substituído" (no começo da linha de
  // baixo, para não sumir no fim de um título comprido), valor riscado e fora da soma; o novo diz qual substitui.
  const sub = it.substituidoPor || it.substitui;
  const troca = sub ? (it.substituidoPor ? `<span class="nf-selo nf-selo-substituido">Substituído</span> pelo de ` : "Substitui o de ")
    + escapeHtml(nfData(sub.data) + (sub.motivo ? " · " + sub.motivo : "")) : "";
  // Tocar no documento corrige os dados dele (22/11/2026, sem botão "Editar"); nota do sistema só explica por que não muda.
  const toque = it.nota ? ` data-arq-nota="${escapeHtml(it.id)}"`
    : ` data-arq-editar="${escapeHtml(it.id)}" title="${it.origem === "importado" ? "Toque para corrigir título, data, valor ou descrição" : "Toque para corrigir o título ou a descrição"}"`;
  return `<div class="arq-arquivo${it.nota ? "" : " arq-editavel"}${it.cancelada ? " arq-cancelada" : ""}${it.substituidoPor ? " arq-substituido" : ""}"${toque}><div class="arq-ic ${p.cls}">${arqIcone(p)}</div>
    <div class="arq-texto"><div class="arq-titulo">${arqMarcar(it.titulo, termos)}${selo}${mostrarPasta ? `<span class="arq-pasta-tag">${p.nome}</span>` : ""}</div><div class="arq-meta">${escapeHtml(meta)}</div>
    ${troca ? `<div class="arq-troca${it.substituidoPor ? " arq-troca-antigo" : ""}">${troca}</div>` : ""}
    ${it.descricao ? `<div class="arq-desc">${arqMarcar(it.descricao, termos)}</div>` : ""}</div>
    ${it.valor != null ? `<div class="arq-valor">${escapeHtml(nfReais(it.valor))}</div>` : ""}
    <div class="arq-acoes"><button type="button" data-arq-ver="${escapeHtml(it.id)}">Visualizar</button>${arqBotaoTroca(it)}</div></div>`;
}

// Botão da troca (17/11/2026): "Substituir" em qualquer PDF guardado que ainda vale; "Desfazer troca" no que já foi
// substituído. Nota fiscal do sistema não tem (ela se cancela pela página de notas).
function arqBotaoTroca(it) {
  if (it.nota || it.cancelada) return "";
  if (it.substituidoPor) return it.substituidoPor.id ? `<button type="button" class="botao-secundario" data-arq-desfazer="${escapeHtml(it.id)}">Desfazer troca</button>` : "";
  return `<button type="button" class="botao-secundario" data-arq-sub="${escapeHtml(it.id)}">Substituir</button>`;
}

function arqLigarBotoesDaLista() {
  arqTela.querySelectorAll("[data-arq-ver]").forEach((b) => b.addEventListener("click", () => arqVisualizar(b.dataset.arqVer)));
  arqTela.querySelectorAll("[data-arq-sub]").forEach((b) => b.addEventListener("click", () => arqAbrirSubstituicao(b.dataset.arqSub)));
  arqTela.querySelectorAll("[data-arq-desfazer]").forEach((b) => b.addEventListener("click", () => arqAbrirDesfazerTroca(b.dataset.arqDesfazer)));
  arqTela.querySelectorAll("[data-arq-editar], [data-arq-nota]").forEach((el) => el.addEventListener("click", (ev) => {
    if (ev.target.closest("button, a, input, select, textarea")) return;
    if (String(window.getSelection && window.getSelection()).trim()) return;
    if (el.dataset.arqNota) mostrarToast("Nota emitida não se altera: valor, data e descrição são os registrados na Prefeitura. Para corrigir, cancele em Notas fiscais e emita outra.");
    else arqAbrirEdicao(el.dataset.arqEditar);
  }));
}

// ---- corrigir os dados de um documento (22/11/2026, pedido do dono) ----
//
// Tocar no documento abre a correção. Importado: título, data, valor, descrição e emissor. Gerado pelo sistema: só
// título e descrição (data, valor e emissor estão escritos no PDF; para mudar, gerar outro e usar "Substituir").
// Muda só o que aparece na pasta e na busca: o PDF guardado continua o mesmo. O fluxo guarda o "antes" de cada correção.
function arqAbrirEdicao(id) {
  const it = arq.itens.find((i) => i.id === id);
  if (!it || it.nota) return;
  const p = arqPasta(it.pasta) || ARQ_PASTAS[0];
  const importado = it.origem === "importado";
  const comValor = ["nfs", "orcamento", "recibo"].includes(p.id);
  const dataAtual = String(it.data || "").slice(0, 10);
  const valorTexto = it.valor != null ? it.valor.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
  const fixos = [nfData(it.data), it.valor != null ? nfReais(it.valor) : "", it.emissor].filter(Boolean).join(" · ");
  arqModal.innerHTML = `<div class="arq-caixa"><header><div class="arq-tt">Corrigir documento · ${escapeHtml(p.nome)}</div></header>
    <form class="arq-form" id="arq-e-form" novalidate autocomplete="off">
      <div><label for="arq-e-titulo">Título</label><input type="text" id="arq-e-titulo" maxlength="200" value="${escapeHtml(it.titulo)}" /></div>
      ${importado ? `<div><label for="arq-e-data">Data do documento</label><input type="date" id="arq-e-data" value="${escapeHtml(dataAtual)}" /></div>
      ${comValor ? `<div><label for="arq-e-valor">Valor (vazio = sem valor)</label><input type="text" id="arq-e-valor" inputmode="decimal" placeholder="Ex: 1.290,50" value="${escapeHtml(valorTexto)}" /></div>` : ""}
      <div><label for="arq-e-emissor">Emitido por</label><select id="arq-e-emissor"><option>CNPJ 1</option><option>CNPJ 2</option></select></div>`
      : `<p class="arq-form-aviso">${escapeHtml(fixos)}: estão escritos no PDF gerado pelo sistema, por isso não mudam aqui. Para mudar, gere outro e use "Substituir".</p>`}
      <div><label for="arq-e-desc">Descrição (ajuda na busca)</label><textarea id="arq-e-desc" maxlength="500" rows="3">${escapeHtml(it.descricao)}</textarea></div>
      <p class="arq-form-aviso">Muda só o que aparece na pasta e na busca: o PDF guardado continua o mesmo.</p>
      <p class="status" id="arq-e-status" role="status"></p>
      <div class="arq-form-acoes"><button type="submit" id="arq-e-guardar">Guardar</button><button type="button" class="botao-secundario" id="arq-e-cancelar">Cancelar</button></div>
    </form></div>`;
  arqModal.dataset.item = "edicao";
  arqModal.classList.remove("hidden");
  const el = (x) => document.getElementById(x);
  if (el("arq-e-emissor")) el("arq-e-emissor").value = it.emissor === "CNPJ 2" ? "CNPJ 2" : "CNPJ 1";
  const status = (tipo, msg) => { el("arq-e-status").textContent = msg; el("arq-e-status").className = msg ? `status show ${tipo}` : "status"; };
  el("arq-e-cancelar").addEventListener("click", arqFecharModal);
  el("arq-e-form").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const titulo = el("arq-e-titulo").value.trim();
    if (!titulo) { status("error", "Escreva um título."); return; }
    const data = importado ? el("arq-e-data").value : dataAtual || hojeParaCampoData();
    if (!data) { status("error", "Escolha a data do documento."); return; }
    const botao = el("arq-e-guardar");
    botao.disabled = true;
    status("neutral", "Guardando...");
    try {
      const r = await pedirAoN8n("arquivos", {
        acao: "editar", clienteId: arq.cliente.id, id: it.id, titulo, descricao: el("arq-e-desc").value.trim(), dataDocumento: data,
        valor: el("arq-e-valor") ? el("arq-e-valor").value.trim() : (it.valor != null ? String(it.valor) : ""),
        emissor: el("arq-e-emissor") ? el("arq-e-emissor").value : it.emissor,
      });
      if (!r || !r.ok) { status("error", (r && r.mensagem) || "Não consegui guardar agora."); botao.disabled = false; return; }
      await arqAtualizarCliente();
      arqFecharModal();
      mostrarToast(r.mensagem || "Pronto.");
    } catch (err) {
      status("error", "Não consegui falar com o servidor. Tente de novo.");
      botao.disabled = false;
    }
  });
}

function arqDesenharCliente() {
  const nome = arqNomeDoCliente(arq.cliente);
  const busca = arq.qCliente.trim();
  let html = arqMigalhas([{ texto: "Arquivos", acao: "lista" }, { texto: nome }])
    + `<div class="arq-cab"><span class="arq-av grande">${escapeHtml((nome[0] || "?").toUpperCase())}</span><div><h2>${escapeHtml(nome)}</h2>
       <small>${arq.carregando ? "Carregando..." : arqPlural(arq.itens.length, "arquivo guardado", "arquivos guardados")}</small></div></div>
    <div class="arq-busca"><input type="text" id="arq-busca-cliente" autocomplete="off" placeholder="Buscar em todas as pastas deste cliente (ex.: caixa d'água, boia, 2026)" value="${escapeHtml(arq.qCliente)}" /></div>`;
  if (arq.erro) html += `<p class="status show error">${escapeHtml(arq.erro)}</p>`;
  if (busca) {
    const termos = arqTermos(busca);
    const achados = arqFiltrar(arq.itens, { ...arqFiltrosLimpos(), q: busca });
    html += `<div class="arq-conta">${arqPlural(achados.length, "resultado", "resultados")} em todas as pastas</div>`
      + (achados.length ? achados.map((it) => arqLinha(it, termos, true)).join("") : '<div class="arq-vazio">Nada encontrado com essas palavras.</div>');
  } else {
    html += '<div class="arq-pastas">' + ARQ_PASTAS.map((p) => {
      if (p.breve) {
        return `<button type="button" class="arq-pasta breve" data-arq-pasta="${p.id}"><div class="arq-ic ${p.cls}">${arqIcone(p)}</div><h3>${p.nome}</h3>
          <div><span class="arq-etiqueta">Em elaboração</span></div><div class="arq-ult">Ainda vamos definir como será</div></button>`;
      }
      const doTipo = arqFiltrar(arq.itens.filter((i) => i.pasta === p.id), arqFiltrosLimpos());
      return `<button type="button" class="arq-pasta" data-arq-pasta="${p.id}"><div class="arq-ic ${p.cls}">${arqIcone(p)}</div><h3>${p.nome}</h3>
        <div class="arq-n">${arq.carregando ? "…" : doTipo.length} <small>${doTipo.length === 1 ? "arquivo" : "arquivos"}</small></div>
        <div class="arq-ult">${doTipo.length ? "Último: " + nfData(doTipo[0].data) : "Vazia"}</div></button>`;
    }).join("") + "</div>";
  }
  arqTela.innerHTML = html;
  arqLigarCliques();
  const campo = document.getElementById("arq-busca-cliente");
  campo.addEventListener("input", () => { arq.qCliente = campo.value; arqRedesenharMantendoFoco("arq-busca-cliente", arqDesenharCliente); });
  arqTela.querySelectorAll("[data-arq-pasta]").forEach((b) => b.addEventListener("click", () => {
    arq.pasta = b.dataset.arqPasta;
    arq.f = arqFiltrosLimpos();
    arq.view = "pasta";
    arqDesenhar();
  }));
  arqLigarBotoesDaLista();
}

const ARQ_PERIODOS = [["tudo", "Todo o período"], ["hoje", "Hoje"], ["7", "Últimos 7 dias"], ["mes", "Este mês"], ["ant", "Mês passado"], ["ano", "Este ano"], ["custom", "Escolher datas…"]];

function arqDesenharPasta() {
  const p = arqPasta(arq.pasta);
  const nome = arqNomeDoCliente(arq.cliente);
  const base = arq.itens.filter((i) => i.pasta === p.id);
  const f = arq.f;
  const termos = arqTermos(f.q);
  const itens = p.breve ? [] : arqFiltrar(base, f);
  let html = arqMigalhas([{ texto: "Arquivos", acao: "lista" }, { texto: nome, acao: "cliente" }, { texto: p.nome }])
    + `<div class="arq-cab-linha"><div class="arq-cab"><span class="arq-ic ${p.cls}">${arqIcone(p)}</span><div><h2>${p.nome}</h2><small>${escapeHtml(nome)} · ${arqPlural(base.length, "arquivo", "arquivos")}</small></div></div>
       ${p.breve ? "" : '<button type="button" class="arq-adicionar" id="arq-adicionar">+ Adicionar arquivo</button>'}</div>`;
  if (p.breve) {
    html += `<div class="arq-vazio">Esta pasta ainda está em elaboração.<br>Quando definirmos como ${p.nome.toLowerCase()} será feito, ele passa a ser guardado aqui, com a mesma busca e os mesmos filtros das outras pastas.</div>`;
    arqTela.innerHTML = html;
    arqLigarCliques();
    return;
  }
  const temValor = base.some((i) => i.valor != null);
  const op = (lista, atual) => lista.map(([v, t]) => `<option value="${v}"${v === atual ? " selected" : ""}>${t}</option>`).join("");
  const chips = [];
  if (f.q.trim()) chips.push(["q", `“${f.q.trim()}”`]);
  if (f.per !== "tudo") chips.push(["per", f.per === "custom" ? `De ${nfData(f.de) || "…"} até ${nfData(f.ate) || "…"}` : ARQ_PERIODOS.find(([v]) => v === f.per)[1]]);
  if (f.em) chips.push(["em", f.em]);
  if (f.vmin !== "" || f.vmax !== "") chips.push(["v", `Valor ${f.vmin !== "" ? "de " + nfReais(Number(f.vmin)) : ""} ${f.vmax !== "" ? "até " + nfReais(Number(f.vmax)) : ""}`.replace(/\s+/g, " ").trim()]);
  html += `<div class="arq-busca"><input type="text" id="arq-busca-pasta" autocomplete="off" placeholder="Buscar nesta pasta por palavras (título, serviço, data)" value="${escapeHtml(f.q)}" /></div>
    <div class="arq-filtros">
      <div><label for="arq-f-per">Período</label><select id="arq-f-per">${op(ARQ_PERIODOS, f.per)}</select></div>
      <div><label for="arq-f-ord">Ordem</label><select id="arq-f-ord">${op([["novo", "Mais recente primeiro"], ["velho", "Mais antigo primeiro"]], f.ord)}</select></div>
      ${f.per === "custom" ? `<div><label for="arq-f-de">De</label><input type="date" id="arq-f-de" value="${f.de}" /></div><div><label for="arq-f-ate">Até</label><input type="date" id="arq-f-ate" value="${f.ate}" /></div>` : ""}
    </div>
    <button type="button" class="arq-mais" id="arq-f-mais">${f.mais ? "− Menos filtros" : "+ Mais filtros"}</button>
    ${f.mais ? `<div class="arq-filtros"><div><label for="arq-f-em">Emitido por</label><select id="arq-f-em">${op([["", "Os dois"], ["CNPJ 1", "CNPJ 1"], ["CNPJ 2", "CNPJ 2"]], f.em)}</select></div>
      ${temValor ? `<div><label for="arq-f-vmin">Valor mínimo (R$)</label><input type="number" id="arq-f-vmin" inputmode="decimal" value="${f.vmin}" /></div>
      <div><label for="arq-f-vmax">Valor máximo (R$)</label><input type="number" id="arq-f-vmax" inputmode="decimal" value="${f.vmax}" /></div>` : ""}</div>` : ""}
    ${chips.length ? `<div class="arq-chips">${chips.map(([k, t]) => `<span class="arq-chip">${escapeHtml(t)} <b data-arq-x="${k}" role="button" aria-label="Tirar este filtro">×</b></span>`).join("")}<button type="button" class="arq-limpar" id="arq-f-limpar">limpar filtros</button></div>` : ""}`;
  // Nota cancelada e documento substituído não entram na soma (16 e 17/11/2026).
  const soma = itens.reduce((s, i) => s + (i.cancelada || i.substituidoPor ? 0 : i.valor || 0), 0);
  const canceladas = itens.filter((i) => i.cancelada).length;
  const substituidos = itens.filter((i) => !i.cancelada && i.substituidoPor && i.valor != null).length;
  const fora = [canceladas ? arqPlural(canceladas, "cancelada", "canceladas") : "", substituidos ? arqPlural(substituidos, "substituído", "substituídos") : ""].filter(Boolean).join(" e ");
  html += `<div class="arq-conta">${itens.length} de ${arqPlural(base.length, "arquivo", "arquivos")}${itens.some((i) => i.valor != null) ? " · soma " + escapeHtml(nfReais(soma)) + (fora ? ` (sem ${fora})` : "") : ""}${itens.some((i) => !i.nota) ? '<span class="arq-dica-toque"> · toque no documento para corrigir</span>' : ""}</div>`;
  if (!itens.length) {
    html += `<div class="arq-vazio">${base.length ? 'Nenhum arquivo com esses filtros.<br><button type="button" class="arq-limpar" id="arq-f-limpar2">Limpar filtros</button>'
      : (p.id === "nfs" ? "Nenhuma nota emitida pelo sistema para este cliente ainda." : "Nada guardado nesta pasta ainda. Os PDFs gerados na aba PDFs, com este cliente escolhido na busca, aparecem aqui.")}</div>`;
  } else {
    html += itens.map((it) => arqLinha(it, termos, false)).join("");
  }
  arqTela.innerHTML = html;
  arqLigarCliques();
  const de = (id) => document.getElementById(id);
  const refazer = () => arqDesenharPasta();
  de("arq-adicionar").addEventListener("click", arqAbrirImportacao);
  de("arq-busca-pasta").addEventListener("input", (e) => { f.q = e.target.value; arqRedesenharMantendoFoco("arq-busca-pasta", refazer); });
  de("arq-f-per").addEventListener("change", (e) => { f.per = e.target.value; refazer(); });
  de("arq-f-ord").addEventListener("change", (e) => { f.ord = e.target.value; refazer(); });
  if (de("arq-f-de")) de("arq-f-de").addEventListener("change", (e) => { f.de = e.target.value; refazer(); });
  if (de("arq-f-ate")) de("arq-f-ate").addEventListener("change", (e) => { f.ate = e.target.value; refazer(); });
  de("arq-f-mais").addEventListener("click", () => { f.mais = !f.mais; refazer(); });
  if (de("arq-f-em")) de("arq-f-em").addEventListener("change", (e) => { f.em = e.target.value; refazer(); });
  if (de("arq-f-vmin")) de("arq-f-vmin").addEventListener("input", (e) => { f.vmin = e.target.value; arqRedesenharMantendoFoco("arq-f-vmin", refazer); });
  if (de("arq-f-vmax")) de("arq-f-vmax").addEventListener("input", (e) => { f.vmax = e.target.value; arqRedesenharMantendoFoco("arq-f-vmax", refazer); });
  const limpar = () => { Object.assign(f, { q: "", per: "tudo", de: "", ate: "", em: "", vmin: "", vmax: "" }); refazer(); };
  if (de("arq-f-limpar")) de("arq-f-limpar").addEventListener("click", limpar);
  if (de("arq-f-limpar2")) de("arq-f-limpar2").addEventListener("click", limpar);
  arqTela.querySelectorAll("[data-arq-x]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.arqX;
    if (k === "q") f.q = "";
    if (k === "per") { f.per = "tudo"; f.de = ""; f.ate = ""; }
    if (k === "em") f.em = "";
    if (k === "v") { f.vmin = ""; f.vmax = ""; }
    refazer();
  }));
  arqLigarBotoesDaLista();
}

function arqLigarCliques() {
  arqTela.querySelectorAll("[data-arq]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.arq === "lista") { arq.view = "lista"; arq.erro = ""; arqCarregarResumo().then(arqDesenhar); arqDesenhar(); }
    if (b.dataset.arq === "cliente") { arq.view = "cliente"; arqDesenhar(); }
  }));
}

// ---- importar arquivo antigo (etapa 5) ----
//
// "+ Adicionar arquivo" na pasta: um ou vários PDFs que já existem fora do sistema (documentos antigos, notas
// feitas no portal) entram na pasta do cliente. Com um arquivo só dá para ajustar título, data, valor e
// descrição; com vários, cada um usa o nome do arquivo como título e a data do arquivo, e só o emissor é
// escolhido. Cada um vai pelo mesmo fluxo "App - Arquivos" (origem "importado"); o mesmo PDF não entra duas vezes.

const ARQ_LIMITE_PDF = 8 * 1024 * 1024;

function arqAbrirImportacao() {
  const p = arqPasta(arq.pasta);
  const nome = arqNomeDoCliente(arq.cliente);
  const comValor = ["nfs", "orcamento", "recibo"].includes(p.id);
  arqModal.innerHTML = `<div class="arq-caixa"><header><div class="arq-tt">Adicionar à pasta ${escapeHtml(p.nome)} · ${escapeHtml(nome)}</div></header>
    <form class="arq-form" id="arq-form" novalidate autocomplete="off">
      <div><label for="arq-i-arquivo">Arquivo(s) em PDF</label><input type="file" id="arq-i-arquivo" accept="application/pdf,.pdf" multiple /></div>
      <div id="arq-i-unico">
        <div><label for="arq-i-titulo">Título</label><input type="text" id="arq-i-titulo" maxlength="200" /></div>
        <div><label for="arq-i-data">Data do documento</label><input type="date" id="arq-i-data" /></div>
        ${comValor ? '<div><label for="arq-i-valor">Valor (opcional)</label><input type="text" id="arq-i-valor" inputmode="decimal" placeholder="Ex: 1.290,50" /></div>' : ""}
        <div><label for="arq-i-desc">Descrição (opcional, ajuda na busca)</label><input type="text" id="arq-i-desc" maxlength="500" /></div>
      </div>
      <p class="arq-form-aviso hidden" id="arq-i-varios">Com vários arquivos, cada um usa o nome do arquivo como título e a data do próprio arquivo. Dá para ajustar um a um depois, enviando de novo com um arquivo só.</p>
      <div><label for="arq-i-emissor">Emitido por</label><select id="arq-i-emissor"><option>CNPJ 1</option><option>CNPJ 2</option></select></div>
      <p class="status" id="arq-i-status" role="status"></p>
      <div class="arq-form-acoes"><button type="submit" id="arq-i-guardar">Guardar</button><button type="button" class="botao-secundario" id="arq-i-cancelar">Cancelar</button></div>
    </form></div>`;
  arqModal.dataset.item = "importacao";
  arqModal.classList.remove("hidden");
  const el = (id) => document.getElementById(id);
  el("arq-i-emissor").value = arq.cliente.atendidoPor === "CNPJ 2" ? "CNPJ 2" : "CNPJ 1";
  const status = (tipo, msg) => { el("arq-i-status").textContent = msg; el("arq-i-status").className = msg ? `status show ${tipo}` : "status"; };
  el("arq-i-cancelar").addEventListener("click", arqFecharModal);
  const dataDoArquivo = (a) => { const d = new Date(a.lastModified || Date.now()); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const tituloDoArquivo = (a) => a.name.replace(/\.pdf$/i, "").replace(/[_]+/g, " ").trim();
  el("arq-i-arquivo").addEventListener("change", () => {
    const arquivos = [...el("arq-i-arquivo").files];
    el("arq-i-unico").classList.toggle("hidden", arquivos.length > 1);
    el("arq-i-varios").classList.toggle("hidden", arquivos.length <= 1);
    if (arquivos.length === 1) {
      el("arq-i-titulo").value = tituloDoArquivo(arquivos[0]);
      el("arq-i-data").value = dataDoArquivo(arquivos[0]);
    }
    status("", "");
  });
  el("arq-form").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const arquivos = [...el("arq-i-arquivo").files];
    if (!arquivos.length) { status("error", "Escolha o arquivo em PDF."); return; }
    const ruins = arquivos.filter((a) => !/\.pdf$/i.test(a.name) || a.size > ARQ_LIMITE_PDF || a.size === 0);
    if (ruins.length) { status("error", `Só PDF de até 8 MB: ${ruins.map((a) => a.name).join(", ")}.`); return; }
    const unico = arquivos.length === 1;
    if (unico && !el("arq-i-titulo").value.trim()) { status("error", "Escreva um título."); return; }
    if (unico && !el("arq-i-data").value) { status("error", "Escolha a data do documento."); return; }
    const botao = el("arq-i-guardar");
    botao.disabled = true;
    let guardados = 0, repetidos = 0;
    const falhas = [];
    for (let i = 0; i < arquivos.length; i++) {
      const a = arquivos[i];
      status("neutral", `Guardando ${i + 1} de ${arquivos.length}...`);
      const titulo = unico ? el("arq-i-titulo").value.trim() : tituloDoArquivo(a);
      const descricao = unico ? el("arq-i-desc").value.trim() : "";
      const valorCampo = unico && el("arq-i-valor") ? el("arq-i-valor").value.trim() : "";
      try {
        const r = await pedirAoN8n("arquivos", {
          acao: "salvar", origem: "importado", clienteId: arq.cliente.id, clienteNome: arqNomeDoCliente(arq.cliente), tipo: p.id,
          titulo, descricao, textoBusca: [titulo, descricao, a.name].filter(Boolean).join(" | "), valor: valorCampo,
          dataDocumento: unico ? el("arq-i-data").value : dataDoArquivo(a), emissor: el("arq-i-emissor").value,
          hash: await impressaoDoPdf(a), dadosJson: JSON.stringify({ arquivoOriginal: a.name }), nomeArquivo: a.name, arquivo: await pdfEmBase64(a),
        });
        if (r && r.ok) { if (r.jaGuardado) repetidos++; else guardados++; } else falhas.push(`${a.name}: ${(r && r.mensagem) || "não guardou"}`);
      } catch (err) {
        falhas.push(`${a.name}: servidor fora?`);
      }
    }
    botao.disabled = false;
    await arqAtualizarCliente();
    if (!falhas.length) {
      arqFecharModal();
      mostrarToast(`${arqPlural(guardados, "arquivo guardado", "arquivos guardados")}` + (repetidos ? ` (${arqPlural(repetidos, "já estava guardado", "já estavam guardados")})` : "") + ".");
      return;
    }
    status("error", `${guardados ? guardados + " guardado(s). " : ""}Não consegui: ${falhas.join("; ")}`);
  });
}

// Recarrega os arquivos do cliente aberto (depois de importar) e redesenha a tela em que a pessoa está.
async function arqAtualizarCliente() {
  try {
    const r = await pedirAoN8n("arquivos", { acao: "cliente", clienteId: arq.cliente.id });
    if (r && r.ok) arq.itens = r.itens || [];
  } catch (err) { /* fica com a lista de antes */ }
  arqDesenhar();
}

// ---- substituir um documento por outro (17/11/2026) ----
//
// Ex.: orçamento que mudou de valor depois do serviço. O novo precisa já estar na pasta (gerado na aba PDFs com
// o cliente escolhido, ou trazido por "+ Adicionar arquivo"). O antigo continua guardado, com o selo "Substituído",
// e sai da soma. O fluxo grava a ligação nos dois documentos juntos; "Desfazer troca" tira.

function arqResumoDoItem(it) {
  return [nfData(it.data), it.valor != null ? nfReais(it.valor) : ""].filter(Boolean).join(" · ");
}

function arqAbrirSubstituicao(id) {
  const antigo = arq.itens.find((i) => i.id === id);
  if (!antigo) return;
  const p = arqPasta(antigo.pasta) || ARQ_PASTAS[0];
  // Quem pode entrar no lugar: outro documento da mesma pasta que ainda vale e não substitui nenhum outro. Os mais
  // recentes primeiro; já vem marcado o mais recente que for da mesma data ou depois.
  const opcoes = arq.itens.filter((i) => i.id !== antigo.id && i.pasta === antigo.pasta && !i.nota && !i.cancelada && !i.substituidoPor && !i.substitui)
    .sort((a, b) => String(b.data).localeCompare(String(a.data)));
  const marcado = opcoes.find((i) => String(i.data) >= String(antigo.data)) || null;
  const lista = opcoes.map((i) => `<label class="arq-escolha"><input type="radio" name="arq-s-novo" value="${escapeHtml(i.id)}"${marcado && marcado.id === i.id ? " checked" : ""} />
      <span><b>${escapeHtml(i.titulo)}</b><small>${escapeHtml(arqResumoDoItem(i))}</small>${i.descricao ? `<small>${escapeHtml(i.descricao)}</small>` : ""}</span></label>`).join("");
  arqModal.innerHTML = `<div class="arq-caixa arq-caixa-troca"><header><div class="arq-tt">Substituir documento</div></header>
    <form class="arq-form" id="arq-s-form" novalidate autocomplete="off">
      <div class="arq-troca-sai"><span class="nf-selo nf-selo-substituido">Sai</span><div><b>${escapeHtml(antigo.titulo)}</b><small>${escapeHtml(arqResumoDoItem(antigo))}</small></div></div>
      ${opcoes.length ? `<div><span class="arq-rotulo" id="arq-s-rotulo">Fica no lugar</span><div class="arq-escolhas" role="radiogroup" aria-labelledby="arq-s-rotulo">${lista}</div></div>
      <div><label for="arq-s-motivo">Motivo (opcional, aparece na pasta)</label><input type="text" id="arq-s-motivo" maxlength="200" placeholder="Ex.: valor revisto depois do serviço" /></div>
      <p class="arq-form-aviso">O antigo continua guardado na pasta, com o selo "Substituído", e deixa de contar na soma. Dá para desfazer depois.</p>`
      : `<p class="arq-form-aviso">Ainda não há outro documento na pasta ${escapeHtml(p.nome)} deste cliente para ficar no lugar. Gere o novo na aba PDFs (com este cliente escolhido na busca) ou traga o PDF por "+ Adicionar arquivo", e depois toque em Substituir de novo.</p>`}
      <p class="status" id="arq-s-status" role="status"></p>
      <div class="arq-form-acoes">${opcoes.length ? '<button type="submit" id="arq-s-ok">Substituir</button>' : ""}<button type="button" class="botao-secundario" id="arq-s-cancelar">${opcoes.length ? "Cancelar" : "Fechar"}</button></div>
    </form></div>`;
  arqModal.dataset.item = "troca";
  arqModal.classList.remove("hidden");
  const el = (x) => document.getElementById(x);
  el("arq-s-cancelar").addEventListener("click", arqFecharModal);
  const status = (tipo, msg) => { el("arq-s-status").textContent = msg; el("arq-s-status").className = msg ? `status show ${tipo}` : "status"; };
  el("arq-s-form").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (!opcoes.length) return;
    const escolhido = arqModal.querySelector('input[name="arq-s-novo"]:checked');
    if (!escolhido) { status("error", "Escolha o documento que fica no lugar."); return; }
    const botao = el("arq-s-ok");
    botao.disabled = true;
    status("neutral", "Gravando...");
    try {
      const r = await pedirAoN8n("arquivos", { acao: "substituir", clienteId: arq.cliente.id, antigoId: antigo.id, novoId: escolhido.value, motivo: el("arq-s-motivo").value.trim() });
      if (r && r.ok) {
        arqFecharModal();
        mostrarToast(r.mensagem || "Documento substituído.");
        await arqAtualizarCliente();
        return;
      }
      status("error", (r && r.mensagem) || "Não consegui gravar a troca.");
    } catch (err) {
      status("error", "Não consegui falar com o servidor. Tente de novo em instantes.");
    }
    botao.disabled = false;
  });
}

function arqAbrirDesfazerTroca(id) {
  const antigo = arq.itens.find((i) => i.id === id);
  if (!antigo || !antigo.substituidoPor || !antigo.substituidoPor.id) return;
  const novo = arq.itens.find((i) => i.id === antigo.substituidoPor.id);
  arqModal.innerHTML = `<div class="arq-caixa arq-caixa-troca"><header><div class="arq-tt">Desfazer a troca?</div></header>
    <div class="arq-form">
      <p class="arq-form-aviso">O de ${escapeHtml(nfData(antigo.data))} volta a valer e a contar na soma${novo ? `, e o de ${escapeHtml(nfData(novo.data))} deixa de dizer que o substitui` : ""}. Os dois PDFs continuam na pasta.</p>
      <p class="status" id="arq-d-status" role="status"></p>
      <div class="arq-form-acoes"><button type="button" id="arq-d-ok">Desfazer troca</button><button type="button" class="botao-secundario" id="arq-d-cancelar">Cancelar</button></div>
    </div></div>`;
  arqModal.dataset.item = "troca";
  arqModal.classList.remove("hidden");
  const el = (x) => document.getElementById(x);
  el("arq-d-cancelar").addEventListener("click", arqFecharModal);
  el("arq-d-ok").addEventListener("click", async () => {
    const botao = el("arq-d-ok");
    const status = (tipo, msg) => { el("arq-d-status").textContent = msg; el("arq-d-status").className = `status show ${tipo}`; };
    botao.disabled = true;
    status("neutral", "Gravando...");
    try {
      const r = await pedirAoN8n("arquivos", { acao: "desfazer", clienteId: arq.cliente.id, antigoId: antigo.id, novoId: antigo.substituidoPor.id });
      if (r && r.ok) {
        arqFecharModal();
        mostrarToast(r.mensagem || "Troca desfeita.");
        await arqAtualizarCliente();
        return;
      }
      status("error", (r && r.mensagem) || "Não consegui desfazer a troca.");
    } catch (err) {
      status("error", "Não consegui falar com o servidor. Tente de novo em instantes.");
    }
    botao.disabled = false;
  });
}

// ---- visualizar ----

// O n8n manda "Content-Security-Policy: sandbox" nas respostas dos webhooks, e o visualizador de PDF do
// navegador não abre PDF assim (fica em branco). Por isso o PDF é buscado aqui e mostrado por um endereço
// local temporário (blob:), que o navegador abre normalmente. Vale também para "Abrir em outra aba".
let arqBlobUrl = "";

function arqFecharModal() {
  arqModal.classList.add("hidden");
  arqModal.innerHTML = "";
  arqModal.dataset.item = "";
  if (arqBlobUrl) { URL.revokeObjectURL(arqBlobUrl); arqBlobUrl = ""; }
}

async function arqCarregarPdf(it, areaDoPdf, link) {
  try {
    // "no-store": uma carga anterior desse endereço (sem os cabeçalhos de acesso) ficaria no cache e quebraria a leitura.
    const resposta = await fetch(it.arquivo.url, { cache: "no-store" });
    if (!resposta.ok) throw new Error("HTTP " + resposta.status);
    const url = URL.createObjectURL(new Blob([await resposta.arrayBuffer()], { type: "application/pdf" }));
    if (arqModal.dataset.item !== it.id) { URL.revokeObjectURL(url); return; } // fechou ou trocou enquanto carregava
    arqBlobUrl = url;
    link.href = url;
    areaDoPdf.innerHTML = `<iframe class="arq-pdf" src="${url}#view=FitH&navpanes=0" title="${escapeHtml(it.titulo)}"></iframe>`;
  } catch (err) {
    if (arqModal.dataset.item === it.id) areaDoPdf.innerHTML = '<div class="arq-vazio">Não consegui abrir o PDF aqui. Tente "Abrir em outra aba".</div>';
  }
}

// Nome do arquivo ao baixar: o título (que já diz o tipo e o cliente) + a data, sem caracteres que o Windows recusa.
function arqNomeParaBaixar(it) {
  const pasta = arqPasta(it.pasta);
  const base = String(it.titulo || "").trim() || [pasta && pasta.nome, arqNomeDoCliente(arq.cliente)].filter(Boolean).join(" · ");
  const data = nfData(it.data);
  const nome = [base.replace(/\s*·\s*/g, " - "), data && !base.includes(data) ? data.replace(/\//g, "-") : ""].filter(Boolean).join(" - ");
  return nome.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 150) + ".pdf";
}

function arqVisualizar(id) {
  const it = arq.itens.find((i) => i.id === id);
  if (!it) return;
  const titulo = `${it.titulo}${it.cancelada ? " (CANCELADA)" : it.substituidoPor ? " (SUBSTITUÍDO)" : ""} · ${arqNomeDoCliente(arq.cliente)}`;
  let corpo;
  if (it.arquivo) {
    corpo = '<div class="arq-vazio">Carregando o PDF...</div>';
  } else if (it.nota) {
    const n = it.nota || {};
    corpo = `<div class="arq-nota"><div class="arq-nota-linha"><span>Cliente</span><strong>${escapeHtml(n.tomador || "—")}</strong></div>
      <div class="arq-nota-linha"><span>CPF/CNPJ</span><strong>${escapeHtml(formatarDocumento(n.documento || "") || "—")}</strong></div>
      <div class="arq-nota-linha"><span>Obra</span><strong>${escapeHtml(n.obra || "—")}</strong></div>
      <div class="arq-nota-linha"><span>Competência</span><strong>${escapeHtml(nfData(it.data) || "—")}</strong></div>
      <div class="arq-nota-linha"><span>Valor</span><strong>${escapeHtml(nfReais(it.valor))}</strong></div>
      <div class="arq-nota-linha"><span>Emitida por</span><strong>${escapeHtml(it.emissor)}</strong></div>
      <div class="arq-nota-linha"><span>Descrição</span><strong class="arq-nota-desc">${escapeHtml(it.descricao || "—")}</strong></div>
      <div class="arq-nota-linha"><span>Chave de acesso</span><strong class="arq-chave">${escapeHtml(n.chave || "—")}</strong></div></div>`;
  } else {
    corpo = '<div class="arq-vazio">Este registro não tem arquivo.</div>';
  }
  arqModal.innerHTML = `<div class="arq-caixa${it.arquivo ? " arq-caixa-pdf" : ""}"><header><div class="arq-tt">${escapeHtml(titulo)}</div><div class="arq-botoes"></div></header><div class="arq-corpo">${corpo}</div></div>`;
  const botoes = arqModal.querySelector(".arq-botoes");
  let linkPdf = null;
  const botao = (txt, cls, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = txt; if (cls) b.className = cls; b.addEventListener("click", fn); botoes.append(b); };
  if (it.nota && it.arquivo) {
    // Nota com PDF: o PDF aparece aqui mesmo; baixar e copiar a chave ficam à mão.
    const n = it.nota || {};
    botao("Baixar PDF", "", (e) => baixarPdfDaNota({ url: it.arquivo.url, nome: it.arquivo.nome }, e.currentTarget));
    if (n.chave) botao("Copiar chave", "botao-secundario", () => copiarTexto(n.chave, "Chave copiada."));
    linkPdf = document.createElement("a");
    linkPdf.href = it.arquivo.url; linkPdf.target = "_blank"; linkPdf.rel = "noopener"; linkPdf.className = "botao-link"; linkPdf.textContent = "Abrir em outra aba";
    botoes.append(linkPdf);
  } else if (it.nota) {
    const n = it.nota || {};
    if (n.chave) botao("Copiar chave", "", () => copiarTexto(n.chave, "Chave copiada."));
    if (n.chave && n.ambiente !== "Testes") {
      const a = document.createElement("a");
      a.href = nfPortal(n.chave); a.target = "_blank"; a.rel = "noopener"; a.className = "botao-link"; a.textContent = "Abrir no portal (PDF)";
      botoes.append(a);
    }
  } else if (it.arquivo) {
    // "Baixar PDF" com nome que diz o que é e de quem (16/11/2026, pedido do dono): o baixar do leitor do navegador
    // usa o endereço temporário (um código) como nome. Ex.: "Laudo · Caixa da cozinha · Empresa X" → "Laudo - Caixa da cozinha - Empresa X - 14-11-2026.pdf".
    botao("Baixar PDF", "", (e) => baixarPdfDaNota({ url: it.arquivo.url, nome: arqNomeParaBaixar(it) }, e.currentTarget));
    linkPdf = document.createElement("a");
    linkPdf.href = it.arquivo.url; linkPdf.target = "_blank"; linkPdf.rel = "noopener"; linkPdf.className = "botao-link"; linkPdf.textContent = "Abrir em outra aba";
    botoes.append(linkPdf);
  }
  botao("Fechar", "botao-secundario", arqFecharModal);
  arqModal.dataset.item = it.id;
  arqModal.classList.remove("hidden");
  if (linkPdf) arqCarregarPdf(it, arqModal.querySelector(".arq-corpo"), linkPdf);
}

arqModal.addEventListener("click", (e) => { if (e.target === arqModal) arqFecharModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !arqModal.classList.contains("hidden")) arqFecharModal(); });
document.getElementById("aba-doc-arquivos").addEventListener("click", arqAbrirAba);
