// Voltar e avançar: botão do celular, setas do sistema e o botão de atualizar.

// ----- Botão voltar do celular -----

// Duas camadas só: menu lateral e cadastro aberto na Consulta. Roteamento por
// URL seria mais do que este app precisa e mais fácil de quebrar.
let voltandoSozinho = false;

function empilharCamada() {
  history.pushState({ camada: true }, "");
}

function desempilharCamada() {
  if (history.state && history.state.camada) {
    voltandoSozinho = true;
    history.back();
  }
}

window.addEventListener("popstate", (ev) => {
  navPopVeio = true;
  // Volta/avança feito pelo próprio app para acertar o histórico: não é um pedido de quem usa.
  if (navIgnorarPop) { navIgnorarPop = false; return; }
  // Voltar disparado pelo próprio app ao fechar algo: já está tudo fechado.
  if (voltandoSozinho) {
    voltandoSozinho = false;
    return;
  }

  if (sidebar.classList.contains("open")) {
    fecharSidebarSemVoltar();
    return;
  }

  const aberto = listaBox.querySelector(".cadastro.aberto");
  if (aberto && aberto.offsetParent !== null) { fecharLinhaSemVoltar(aberto); return; }
  // Voltar do navegador = o mesmo "Voltar" do sistema (23/11/2026): volta para a tela anterior (página, aba, pasta,
  // Recebidos...). O "avançar" do navegador não refaz nada (cai numa tela de número maior que a pilha): é ignorado.
  // Número da tela maior que a pilha = "avançar" do navegador; igual = nada a fazer. Entradas de antes de recarregar
  // a página não são desta pilha (outra "sessão"): contam como voltar.
  const st = ev.state || {};
  if (st.s === NAV_SESSAO && typeof st.tela === "number") {
    if (st.tela > navPilha.length) { navAvancar({ doNavegador: true }); return; }
    if (st.tela === navPilha.length) return;
  }
  navVoltar({ doNavegador: true });
});

// ----- Botão "Voltar" do topo (16/11/2026) -----
//
// Pedido do dono: voltar para onde estava antes, em qualquer página e aba (ex.: dos Laudos de um cliente para as
// pastas dela). Cada "tela" é uma foto: a página aberta, as abas ativas dela e, em Documentos > Arquivos, a lista,
// o cliente ou a pasta. Depois de cada toque, se a tela mudou, a anterior entra na pilha; "Voltar" tira da pilha
// e refaz os mesmos toques (menu, abas), então os avisos de "salvar antes de sair?" continuam valendo.
// Desde 23/11/2026 o voltar do navegador/celular faz o mesmo (cada tela nova vira uma entrada do histórico); antes
// ele ainda fecha o menu e o cadastro aberto. Também entram as telas de dentro da página (ex.: Recebidos do Financeiro).
const navBotaoVoltar = document.getElementById("nav-voltar");
const navPilha = [];
const navFrente = []; // telas desfeitas pelo Voltar, para o Avançar refazer
const navBotaoAvancar = document.getElementById("nav-avancar");
const navSetas = document.getElementById("nav-setas");
let navIgnorarPop = false;
let navPopVeio = false;
const NAV_SESSAO = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
history.replaceState({ tela: 0, s: NAV_SESSAO }, "");
let navAtual = null;
let navRestaurando = false;
const NAV_ABAS = [["subtab", "subpage"], ["subtab-fin", "subfin"], ["subtab-doc", "subdoc"]];

function navFoto() {
  const pagina = [...document.querySelectorAll(".page")].find((p) => !p.classList.contains("hidden"));
  if (!pagina) return null;
  const abas = [];
  for (const [classe, atributo] of NAV_ABAS) {
    pagina.querySelectorAll(`.${classe}.active`).forEach((b) => {
      const valor = b.dataset[atributo];
      if (valor) abas.push(`.${classe}[data-${atributo}="${valor}"]`);
    });
  }
  const arquivosAberto = pagina.id === "page-documentos" && !document.getElementById("subdoc-arquivos").classList.contains("hidden");
  const recebidosAberto = pagina.id === "page-financeiro" && !recEls.pagina.classList.contains("hidden");
  return {
    pagina: pagina.id, abas,
    arq: arquivosAberto ? { view: arq.view, cliente: arq.cliente ? arq.cliente.id : "", pasta: arq.view === "pasta" ? arq.pasta : "" } : null,
    rec: recebidosAberto ? recMes || hojeISO().slice(0, 7) : "",
    // Extrato do Asaas aberto (28/11/2026: o Voltar não fechava o extrato).
    ext: pagina.id === "page-financeiro" && !extEls.pagina.classList.contains("hidden"),
    tudo: pagina.id === "page-financeiro" && !tudoEls.pagina.classList.contains("hidden"),
    exp: pagina.id === "page-financeiro" && !expEls.pagina.classList.contains("hidden"),
    anot: pagina.id === "page-financeiro" && !anotEls.pagina.classList.contains("hidden") ? (anotEls.volta ? { de: anotEls.volta } : true) : false,
  };
}

// Trocar o mês dentro de Recebidos não conta como outra tela (o Voltar sai de Recebidos de uma vez).
const navChave = (f) => JSON.stringify({ ...f, rec: Boolean(f.rec) });

function navAtualizarBotao() {
  const pagina = [...document.querySelectorAll(".page")].find((p) => !p.classList.contains("hidden"));
  // 30/11/2026: as setas moram fixas na barra do topo; ficam apagadas quando não há para onde ir.
  navBotaoVoltar.disabled = !navPilha.length || !pagina;
  navBotaoAvancar.disabled = !navFrente.length || !pagina;
}

function navConferir() {
  if (navRestaurando) return;
  const agora = navFoto();
  if (!agora) return;
  if (navAtual && navChave(agora) !== navChave(navAtual)) {
    navPilha.push(navAtual);
    if (navPilha.length > 40) navPilha.shift();
    navFrente.length = 0; // caminho novo: o que tinha para avançar deixa de valer (igual ao navegador)
    history.pushState({ tela: navPilha.length, s: NAV_SESSAO }, "");
  }
  navAtual = agora;
  navAtualizarBotao();
}

// Depois de cada toque (e de cada tecla que aciona botão), confere se a tela mudou. A espera deixa terminar a troca.
document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("#nav-setas")) return; setTimeout(navConferir, 350); });
document.addEventListener("keyup", (e) => { if (e.key === "Enter" || e.key === " ") setTimeout(navConferir, 350); });

const navEsperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Refaz uma tela guardada (página, abas, pasta de Arquivos, Recebidos). Devolve false se ficou parado na pergunta
// "salvar antes de sair?" (a pessoa decide; nada muda de lugar).
async function navIrPara(alvo) {
  const pagina = document.getElementById(alvo.pagina);
  if (!pagina) return false;
  if (pagina.classList.contains("hidden")) {
    const item = document.querySelector(`.sidebar-item[data-page="${alvo.pagina.replace(/^page-/, "")}"]`);
    if (item) item.click();
    // A troca de página pode levar um instante (algumas abas carregam algo antes): espera até 1,5 s.
    for (let i = 0; i < 30 && pagina.classList.contains("hidden"); i++) await navEsperar(50);
    if (pagina.classList.contains("hidden")) return false;
  }
  for (const seletor of alvo.abas) {
    const aba = pagina.querySelector(seletor);
    if (aba && !aba.classList.contains("active")) { aba.click(); await navEsperar(30); }
  }
  if (alvo.arq) {
    const a = alvo.arq;
    if (a.view === "lista") {
      if (arq.view !== "lista") { arq.view = "lista"; arq.erro = ""; arqDesenhar(); arqCarregarResumo().then(arqDesenhar); }
    } else {
      if (!arq.cliente || arq.cliente.id !== a.cliente) await arqAbrirCliente(a.cliente);
      if (a.view === "pasta") { arq.pasta = a.pasta; arq.f = arqFiltrosLimpos(); }
      arq.view = a.view;
      arqDesenhar();
    }
  }
  // Recebidos (Financeiro): abre no mês em que estava, ou fecha.
  if (alvo.pagina === "page-financeiro") {
    const aberta = !recEls.pagina.classList.contains("hidden");
    if (alvo.rec && (!aberta || recMes !== alvo.rec)) recAbrir(alvo.rec);
    else if (!alvo.rec && aberta) recFechar();
    const extAberto = !extEls.pagina.classList.contains("hidden");
    if (alvo.ext && !extAberto) extAbrir();
    else if (!alvo.ext && extAberto) extFechar();
    const tudoAberto = !tudoEls.pagina.classList.contains("hidden");
    if (alvo.tudo && !tudoAberto) tudoAbrir();
    else if (!alvo.tudo && tudoAberto) tudoFechar();
    const expAberto = !expEls.pagina.classList.contains("hidden");
    if (alvo.exp && !expAberto) expAbrir();
    else if (!alvo.exp && expAberto) expFechar();
    const anotAberto = !anotEls.pagina.classList.contains("hidden");
    if (alvo.anot && !anotAberto) anotAbrir(!!alvo.anot.de, alvo.anot.de);
    else if (!alvo.anot && anotAberto) anotFechar();
  }
  window.scrollTo({ top: 0 });
  return true;
}

// Voltar (direcao -1) ou Avançar (+1). A tela de onde se sai vai para a outra pilha. Se o navegador já andou e a
// troca não aconteceu (pergunta de salvar), ele é devolvido ao lugar sem virar um novo pedido.
async function navAndar(direcao, opcoes = {}) {
  const de = direcao < 0 ? navPilha : navFrente;
  const para = direcao < 0 ? navFrente : navPilha;
  if (navRestaurando || !de.length) return;
  const alvo = de.pop();
  const saindo = navAtual;
  navRestaurando = true;
  try {
    if (await navIrPara(alvo)) {
      if (saindo) para.push(saindo);
    } else {
      de.push(alvo);
      if (opcoes.doNavegador) {
        navIgnorarPop = true;
        if (direcao < 0) history.forward(); else history.back();
        setTimeout(() => { navIgnorarPop = false; }, 1000);
      }
    }
  } finally {
    await navEsperar(400);
    navAtual = navFoto();
    navRestaurando = false;
    navAtualizarBotao();
  }
}
const navVoltar = (opcoes) => navAndar(-1, opcoes);
const navAvancar = (opcoes) => navAndar(1, opcoes);

// Os botões andam junto com o histórico do navegador (o popstate chama navAndar), assim as setas do navegador e as
// do sistema nunca se desencontram. Se o histórico não tiver a entrada (raro), anda direto.
function navPeloHistorico(direcao) {
  navPopVeio = false;
  if (direcao < 0) history.back(); else history.forward();
  setTimeout(() => { if (!navPopVeio) navAndar(direcao); }, 400);
}
navBotaoVoltar.addEventListener("click", () => {
  if (history.state && history.state.s === NAV_SESSAO && history.state.tela > 0) navPeloHistorico(-1);
  else navVoltar();
});
navBotaoAvancar.addEventListener("click", () => {
  if (history.state && history.state.s === NAV_SESSAO) navPeloHistorico(1);
  else navAvancar();
});
setTimeout(() => { navAtual = navFoto(); }, 1500);

// Botão ↻ do topo (30/11/2026): faz o mesmo que o "Atualizar" que a tela aberta tinha. Início e Financeiro: confere
// com o Asaas e recarrega tudo. Telas com lista: busca a lista de novo. Tela sem nada para buscar: igual ao Início.
const NAV_ATUALIZAR_LISTAS = ["ct-atualizar", "recarregar-lista", "adm-atualizar", "sind-atualizar", "em-atualizar",
  "recarregar-receitas", "recarregar-chamados", "agenda-atualizar", "usuarios-atualizar"];
// 01/12/2026 (dono): no computador as setas moram no menu da esquerda (acima da busca); no celular, na barra do topo.
const navSetasNoMenu = window.matchMedia("(min-width: 768px)");
// Aviso do servidor: no computador vai para o menu (perto do Sair); no celular fica na barra de cima (01/12/2026).
function avisoServidorLugar() {
  const aviso = document.getElementById("aviso-servidor");
  if (navSetasNoMenu.matches) document.getElementById("aviso-servidor-menu").appendChild(aviso);
  else document.querySelector(".topbar").appendChild(aviso);
}
function navSetasLugar() {
  avisoServidorLugar();
  const destino = navSetasNoMenu.matches ? document.getElementById("nav-setas-menu") : document.querySelector(".topbar");
  if (navSetas.parentElement === destino) return;
  if (navSetasNoMenu.matches) destino.appendChild(navSetas);
  else destino.insertBefore(navSetas, destino.querySelector("#aviso-servidor"));
}
navSetasLugar();
navSetasNoMenu.addEventListener("change", navSetasLugar);
const navBotaoAtualizar = document.getElementById("nav-atualizar");
navBotaoAtualizar.addEventListener("click", async () => {
  if (navBotaoAtualizar.disabled) return;
  const pagina = [...document.querySelectorAll(".page")].find((p) => !p.classList.contains("hidden"));
  const daLista = pagina && !pagina.querySelector(".botao-atualizar-tudo")
    ? NAV_ATUALIZAR_LISTAS.map((id) => document.getElementById(id))
      .find((b) => b && pagina.contains(b) && !(b.parentElement && b.parentElement.closest(".hidden")))
    : null;
  navBotaoAtualizar.disabled = true;
  navBotaoAtualizar.classList.add("girando");
  try {
    if (daLista) { daLista.click(); await navEsperar(900); }
    else await atualizarTudo();
  } finally {
    navBotaoAtualizar.disabled = false;
    navBotaoAtualizar.classList.remove("girando");
  }
});
