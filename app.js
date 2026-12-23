const appView = document.getElementById("app-view");

const CHAVE_URL = "n8n_base_url";

// Confirmação rápida e discreta, pra ações que já têm feedback óbvio na
// tela (a lista atualiza, o formulário fecha) mas ainda merecem um "deu
// certo" visível -- ex: criar um chamado. Some sozinha, não trava nada.
const toastEl = document.getElementById("toast");
let toastTimer = null;
// `acao` ({ rotulo, aoClicar }) põe um botão no aviso -- ex: "Desfazer" -- e
// deixa ele mais tempo na tela, pra dar tempo de tocar. `tipo` "erro" pinta
// de vermelho (o normal é verde, de confirmação).
function mostrarToast(mensagem, acao, tipo) {
  toastEl.textContent = mensagem;
  toastEl.classList.toggle("com-acao", Boolean(acao));
  toastEl.classList.toggle("erro", tipo === "erro");
  if (acao) {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "toast-acao";
    botao.textContent = acao.rotulo;
    botao.addEventListener("click", () => {
      clearTimeout(toastTimer);
      toastEl.classList.remove("show");
      acao.aoClicar();
    }, { once: true });
    toastEl.appendChild(botao);
  }
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), acao ? 7000 : tipo === "erro" ? 4500 : 2200);
}

// ----- Rede de segurança pra erro que ninguém previu -----
// Fica no topo do arquivo de propósito, pra pegar erro mesmo o mais cedo
// possível. Sem isso, um erro de JS não tratado travava a tela muda, sem
// nenhum aviso -- a pessoa ficava sem saber se precisava recarregar ou só
// esperar. Não muda nenhum comportamento normal do sistema: só aparece
// nesse caso raro.
const erroInesperadoEl = document.getElementById("erro-inesperado");
let erroInesperadoMostrado = false;
function mostrarErroInesperado(evento) {
  // "ResizeObserver loop..." é um aviso inofensivo do navegador (o layout mudou dentro do próprio observador): não é erro do app.
  const msg = String((evento && (evento.message || (evento.reason && evento.reason.message))) || "");
  if (/ResizeObserver loop/i.test(msg)) { if (evento.stopImmediatePropagation) evento.stopImmediatePropagation(); return; }
  if (erroInesperadoMostrado) return; // um aviso já basta, não empilha
  erroInesperadoMostrado = true;
  erroInesperadoEl.classList.remove("hidden");
}
document.getElementById("erro-inesperado-recarregar").addEventListener("click", () => window.location.reload());
document.getElementById("atualizacao-aplicar").addEventListener("click", () => window.location.reload());
window.addEventListener("error", mostrarErroInesperado);
window.addEventListener("unhandledrejection", mostrarErroInesperado);

// O endereço salvo no aparelho tem prioridade sobre o padrão do config.js,
// para você poder trocar o link do túnel sem depender de uma publicação.
function baseUrlN8n() {
  const salvo = localStorage.getItem(CHAVE_URL);
  // `typeof` em vez de usar N8N_BASE_URL direto: config.js é buscado sempre na
  // rede (o endereço do túnel muda), então sem internet ele não carrega, a
  // constante nunca chega a existir e a referência solta derrubaria o app.js
  // inteiro com ReferenceError -- inclusive a tela de entrada.
  const padrao = typeof N8N_BASE_URL === "string" ? N8N_BASE_URL : "";
  return (salvo || padrao || "").replace(/\/+$/, "");
}

function urlWebhook(caminho) {
  return `${baseUrlN8n()}/webhook/${caminho}`;
}

// Sobe junto com o CACHE_NAME do service-worker.js a cada publicação. Fica
// visível no rodapé do menu para dar uma resposta rápida à pergunta
// "será que a atualização já chegou neste aparelho?".
const APP_VERSION = "2026.12.23a";

// ----- Sessão (login por e-mail e senha) -----
//
// Um jeito só de estar dentro do sistema: entrar pela tela conta.html com
// e-mail e senha. Cada pedido leva o token de acesso (vale 30 min), renovado
// sozinho com o token de sessão (vale 60 dias) guardado neste aparelho. Quem
// confere é o n8n (verificar-sessao), nunca a tela.
// A senha de acesso única de antes (sistema.html#senha) foi tirada em
// 14/11/2026, a pedido do dono: a tela dela e o modo "senha" saíram daqui.
const CHAVE_SESSAO = "sr_sessao";
const RENOVAR_ANTES_MS = 60 * 1000;
let sessao = null;

function lerSessao() {
  try {
    const s = JSON.parse(localStorage.getItem(CHAVE_SESSAO));
    return s && s.tokenAcesso && s.tokenSessao ? s : null;
  } catch (e) {
    return null;
  }
}

function gravarSessao(nova) {
  sessao = nova;
  try {
    localStorage.setItem(CHAVE_SESSAO, JSON.stringify(nova));
  } catch (e) {
    /* segue só em memória; na próxima abertura pede o login de novo */
  }
}

function apagarSessao() {
  sessao = null;
  try {
    localStorage.removeItem(CHAVE_SESSAO);
    localStorage.removeItem("sr_painel_faturamento");
    localStorage.removeItem("sr_busca_recentes");
  } catch (e) {
    /* nada a fazer */
  }
}

// Várias ações ao mesmo tempo com o token vencido pedem UMA renovação só.
// Resposta: true (renovou), false (sessão acabou: precisa entrar de novo) ou
// null (sem rede -- não dá pra saber, então não desconecta ninguém).
let renovacaoEmAndamento = null;
function renovarAcesso() {
  if (renovacaoEmAndamento) return renovacaoEmAndamento;
  renovacaoEmAndamento = (async () => {
    const atual = sessao;
    if (!atual) return false;
    // Rede ruim não pode deixar a abertura presa em "Entrando…".
    const controle = new AbortController();
    const limite = setTimeout(() => controle.abort(), 10000);
    try {
      const resposta = await fetch(urlWebhook("renovar-token"), {
        method: "POST",
        body: new URLSearchParams({ tokenSessao: atual.tokenSessao }),
        signal: controle.signal,
      });
      const d = await resposta.json().catch(() => null);
      if (!d) return null;
      if (!d.ok || !d.tokenAcesso) return false;
      gravarSessao({
        ...atual,
        tokenAcesso: d.tokenAcesso,
        acessoExpiraEm: Date.now() + (Number(d.expiraEmSegundos) || 1800) * 1000,
      });
      return true;
    } catch (e) {
      return null;
    } finally {
      clearTimeout(limite);
    }
  })().finally(() => {
    renovacaoEmAndamento = null;
  });
  return renovacaoEmAndamento;
}

async function credenciais() {
  if (!sessao) return {};
  // Renova um pouco antes de vencer, pra ação não ser recusada à toa.
  if (sessao.acessoExpiraEm - Date.now() < RENOVAR_ANTES_MS) await renovarAcesso();
  return sessao ? { tokenAcesso: sessao.tokenAcesso } : {};
}

// A sessão acabou no meio do uso (senha trocada em outro aparelho, conta
// desativada, 60 dias sem abrir). Não tira a pessoa da tela na hora: dá pra
// copiar o que estava preenchendo antes de entrar de novo.
function sessaoExpirou() {
  apagarSessao();
  document.getElementById("sessao-expirada").classList.remove("hidden");
}

document.getElementById("sessao-expirada-entrar").addEventListener("click", () => {
  window.location.href = "conta.html#entrar";
});

// Toda conversa com o n8n passa por aqui: assim o indicador de conexão reflete
// as chamadas que o app já faz, sem ficar cutucando o servidor de tempos em
// tempos só para saber se ele está vivo. É aqui também que a credencial entra
// em cada pedido -- quem chama não precisa saber qual é.
// Pedidos ao n8n ainda em andamento. Cada um conta até um pouco depois da
// resposta, para quem esperava por ela ter tempo de tratá-la (o "Salvar" da
// pergunta "Salvar as alterações?" usa isto para saber se o salvamento acabou).
let pedidosEmCurso = 0;

async function fetchN8n(caminho, dados, jaRenovou) {
  pedidosEmCurso += 1;
  try {
    return await fetchN8nDeFato(caminho, dados, jaRenovou);
  } finally {
    setTimeout(() => { pedidosEmCurso -= 1; }, 400);
  }
}

async function fetchN8nDeFato(caminho, dados, jaRenovou) {
  let resposta;
  try {
    // Enviado como formulário simples de propósito: assim o navegador não
    // precisa fazer a verificação extra de segurança (CORS preflight).
    resposta = await fetch(urlWebhook(caminho), {
      method: "POST",
      body: new URLSearchParams({ ...dados, ...(await credenciais()) }),
    });
    marcarConexao(true);
  } catch (err) {
    marcarConexao(false);
    throw err;
  }

  const corpo = await resposta.clone().json().catch(() => null);
  // Os workflows de usuários respondem "sessaoExpirada" em vez de
  // "acessoNegado" -- os dois querem dizer token recusado.
  if (!corpo || (corpo.acessoNegado !== true && corpo.sessaoExpirada !== true)) return resposta;

  // Token recusado: renova uma vez e repete o pedido. Repetir é seguro --
  // o n8n confere o acesso antes de fazer qualquer coisa.
  const renovou = jaRenovou ? false : await renovarAcesso();
  if (renovou === true) return fetchN8n(caminho, dados, true);
  if (renovou === false) sessaoExpirou();
  return resposta;
}

const menuButton = document.getElementById("menu-button");
const sidebar = document.getElementById("sidebar");
const sidebarOverlay = document.getElementById("sidebar-overlay");

function openSidebar() {
  sidebar.classList.add("open");
  sidebarOverlay.classList.add("show");
  menuButton.setAttribute("aria-expanded", "true");
  empilharCamada();
}

// Fecha sem mexer no histórico — usado quando quem mandou fechar foi o próprio
// botão voltar do aparelho, que já desfez a camada.
function fecharSidebarSemVoltar() {
  sidebar.classList.remove("open");
  sidebarOverlay.classList.remove("show");
  menuButton.setAttribute("aria-expanded", "false");
}

function closeSidebar() {
  const estavaAberta = sidebar.classList.contains("open");
  fecharSidebarSemVoltar();
  if (estavaAberta) desempilharCamada();
}

menuButton.addEventListener("click", () => {
  sidebar.classList.contains("open") ? closeSidebar() : openSidebar();
});

sidebarOverlay.addEventListener("click", closeSidebar);

document.querySelectorAll(".sidebar-item[data-page]").forEach((item) => {
  item.addEventListener("click", () => {
    // Algo mexido e não salvo nesta tela: pergunta antes se quer salvar.
    if (pendenteDeSalvar()) closeSidebar();
    antesDeSair(() => {
      document.querySelectorAll(".sidebar-item[data-page]").forEach((i) =>
        i.classList.remove("active")
      );
      item.classList.add("active");

      const targetId = `page-${item.dataset.page}`;
      document.querySelectorAll(".page").forEach((page) => {
        page.classList.toggle("hidden", page.id !== targetId);
      });

      closeSidebar();
    });
  });
});

// Grupos do menu (Cadastro, Chamados): juntam telas que não cabem num botão
// só, então o "+" abre/fecha os itens por baixo dele -- mesmo padrão simples
// de outros toggles do app (ver toggleConfig).
document.querySelectorAll(".sidebar-grupo-cabecalho").forEach((botao) => {
  const itens = botao.nextElementSibling;
  botao.addEventListener("click", () => {
    const abrindo = itens.classList.contains("hidden");
    itens.classList.toggle("hidden", !abrindo);
    botao.setAttribute("aria-expanded", String(abrindo));
  });
});

// ----- Abas internas de uma página -----

// A busca é feita dentro da página da aba clicada, e não no documento inteiro:
// sem isso, trocar de aba no Cadastro escondia também os blocos do Financeiro,
// que ficava em branco quando aberto depois.
function ligarAbasInternas(classeAba, atributo, prefixoId, classeBloco) {
  document.querySelectorAll(`.${classeAba}`).forEach((aba) => {
    aba.addEventListener("click", () => antesDeSair(() => {
      const alvo = aba.dataset[atributo];

      const pagina = aba.closest(".page");
      pagina.querySelectorAll(`.${classeAba}`).forEach((t) => t.classList.remove("active"));
      aba.classList.add("active");

      const idAlvo = `${prefixoId}${alvo}`;
      pagina.querySelectorAll(`.${classeBloco}`).forEach((bloco) => {
        bloco.classList.toggle("hidden", bloco.id !== idAlvo);
      });

      // A aba que acabou de aparecer pode ter campos montados enquanto
      // estava escondida, e altura medida escondido sai zerada.
      ajustarAlturasAuto(pagina);
    }));
  });
}

ligarAbasInternas("subtab", "subpage", "subpage-", "subpage");
ligarAbasInternas("subtab-fin", "subfin", "subfin-", "subpage-fin");
// Documentos: PDFs e Notas fiscais na mesma página (13/11/2026).
ligarAbasInternas("subtab-doc", "subdoc", "subdoc-", "subpage-doc");

// ----- Largura do menu esquerdo (dono, 02/12/2026) -----
// Arrastar a alça na borda do menu muda --largura-menu (o menu e o conteúdo seguem juntos, em tempo real). Os itens do
// menu se adaptam por container query no CSS. A largura fica guardada neste aparelho; duplo clique volta ao padrão.
(function () {
  const alca = document.getElementById("sidebar-alca");
  if (!alca) return;
  const CHAVE = "sr_largura_menu", MIN = 72, MAX = 420;
  const aplicar = (px) => {
    const v = Math.max(MIN, Math.min(MAX, Math.round(px)));
    document.documentElement.style.setProperty("--largura-menu", v + "px");
    return v;
  };
  const guardada = Number(localStorage.getItem(CHAVE));
  if (guardada >= MIN && guardada <= MAX) aplicar(guardada);
  let arrastando = false;
  alca.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    arrastando = true;
    document.body.classList.add("menu-redimensionando");
    try { alca.setPointerCapture(ev.pointerId); } catch (e) { /* segue pelos ouvintes da janela */ }
    ev.preventDefault();
  });
  // Na janela inteira, e não só na alça (8px): se o navegador não prender o mouse na alça, o arraste segue e o soltar
  // não se perde (20/12/2026: sem isso o menu ficava "grudado", mudando de largura só de passar o mouse na borda).
  const terminar = () => { arrastando = false; document.body.classList.remove("menu-redimensionando"); };
  const guardar = () => { try { localStorage.setItem(CHAVE, String(parseInt(document.documentElement.style.getPropertyValue("--largura-menu"), 10))); } catch (e) { /* segue sem guardar */ } };
  window.addEventListener("pointermove", (ev) => {
    if (!arrastando) return;
    if (!(ev.buttons & 1)) { terminar(); guardar(); return; } // o botão já foi solto e o aviso se perdeu
    aplicar(ev.clientX);
  });
  window.addEventListener("pointerup", (ev) => { if (arrastando) { aplicar(ev.clientX); terminar(); guardar(); } });
  window.addEventListener("pointercancel", () => { if (arrastando) terminar(); });
  alca.addEventListener("dblclick", () => {
    document.documentElement.style.removeProperty("--largura-menu");
    try { localStorage.removeItem(CHAVE); } catch (e) { /* ok */ }
  });
})();

// Páginas de cadastro abrem na aba "Consultar" (pedido do dono, 08/11/2026). Vindo de outra tela,
// volta para ela; tocar no menu já estando na página não troca a aba (não esconde um cadastro
// sendo preenchido em "Adicionar"). aoMostrar roda quando a página aparece de fato nessa aba
// (a troca pode esperar a pergunta "salvar antes de sair?").
function abrirSempreNaAba(nomePagina, aba, aoMostrar) {
  const pagina = document.getElementById(`page-${nomePagina}`);
  const menu = document.querySelector(`.sidebar-item[data-page="${nomePagina}"]`);
  if (!pagina || !menu) return;
  menu.addEventListener("click", () => {
    if (!pagina.classList.contains("hidden")) return;
    pagina.querySelectorAll(".subtab").forEach((t) => t.classList.toggle("active", t.dataset.subpage === aba));
    pagina.querySelectorAll(".subpage").forEach((b) => b.classList.toggle("hidden", b.id !== `subpage-${aba}`));
  }, true); // captura: antes do ouvinte geral do menu, que mostra a página
  if (aoMostrar) {
    new MutationObserver(() => {
      if (pagina.classList.contains("hidden")) return;
      if (pagina.querySelector(`#subpage-${aba}`).classList.contains("hidden")) return;
      aoMostrar();
    }).observe(pagina, { attributes: true, attributeFilter: ["class"] });
  }
}

// ----- Campo de CPF/CNPJ -----

const documentoInput = document.getElementById("documento");
const documentoHint = document.getElementById("documento-hint");
const tentarReceitaBotao = document.getElementById("tentar-receita");
const semDocumentoBotao = document.getElementById("sem-documento");
const tipoCnpjBox = document.getElementById("tipo-cnpj");

const avisoExiste = document.getElementById("aviso-existe");
const formEntidade = document.getElementById("form-entidade");
const razaoSocialInput = document.getElementById("razao-social");
const nomeFantasiaInput = document.getElementById("nome-fantasia");
const emailsInput = document.getElementById("emails");
const whatsappCnpjInput = document.getElementById("whatsapp-cnpj");
const administradoraInput = document.getElementById("administradora");
const empresaSindicosInput = document.getElementById("empresa-sindicos");
const observacoesInput = document.getElementById("observacoes");
const locaisBox = document.getElementById("locais");
const adicionarLocalBotao = document.getElementById("adicionar-local");
const modeloLocal = document.getElementById("modelo-local");
const contatosBox = document.getElementById("contatos");
const adicionarContatoBotao = document.getElementById("adicionar-contato");
const modeloContato = document.getElementById("modelo-contato");
const modeloCanal = document.getElementById("modelo-canal");
const salvarBotao = document.getElementById("salvar-entidade");
const cancelarCadastroBotao = document.getElementById("cancelar-cadastro");
const salvarStatus = document.getElementById("salvar-status");

function formatarCPF(digitos) {
  const p = [digitos.slice(0, 3), digitos.slice(3, 6), digitos.slice(6, 9), digitos.slice(9, 11)];
  let saida = p[0];
  if (p[1]) saida += `.${p[1]}`;
  if (p[2]) saida += `.${p[2]}`;
  if (p[3]) saida += `-${p[3]}`;
  return saida;
}

function formatarCNPJ(digitos) {
  const p = [
    digitos.slice(0, 2),
    digitos.slice(2, 5),
    digitos.slice(5, 8),
    digitos.slice(8, 12),
    digitos.slice(12, 14),
  ];
  let saida = p[0];
  if (p[1]) saida += `.${p[1]}`;
  if (p[2]) saida += `.${p[2]}`;
  if (p[3]) saida += `/${p[3]}`;
  if (p[4]) saida += `-${p[4]}`;
  return saida;
}

// ----- Telefone -----
//
// Guardamos sempre com o código do país (55) na frente, porque é o formato que
// API de mensagem consome direto. Na tela mostramos "+55 (54) 99999-9999".

// Devolve só o DDD + número, sem o código do país.
function parteLocalTelefone(valor) {
  const texto = String(valor || "");
  const digitos = texto.replace(/\D/g, "");

  // O "+" só aparece no formato que o próprio app escreve, e ali os dois
  // primeiros dígitos são sempre o código do país.
  if (texto.trim().startsWith("+")) return digitos.slice(2, 13);

  // Sem o "+", quem decide é o tamanho, nunca o prefixo: 55 também é DDD
  // (Santa Maria/RS), então "55999999999" é DDD 55 com celular — e não um
  // número que já viesse com o código do país.
  if (digitos.length === 12 || digitos.length === 13) return digitos.slice(2);
  return digitos.slice(0, 11);
}

function normalizarTelefone(valor) {
  const local = parteLocalTelefone(valor);
  if (!local) return "";

  // Só acrescenta o país a um número com cara de brasileiro completo. O resto
  // vai como está: inventar um 55 em cima de algo incompleto seria pior, e o
  // aviso âmbar já apontou o problema para quem digitou.
  if (local.length === 10 || local.length === 11) return `55${local}`;
  return local;
}

function formatarTelefone(valor) {
  const local = parteLocalTelefone(valor);
  if (!local) return "";

  let saida = `+55 (${local.slice(0, 2)}`;
  if (local.length >= 2) saida += ")";

  const resto = local.slice(2);
  if (!resto) return saida;

  // Celular tem 9 dígitos depois do DDD; fixo tem 8.
  const corte = resto.length > 8 ? 5 : 4;
  saida += ` ${resto.slice(0, corte)}`;
  if (resto.length > corte) saida += `-${resto.slice(corte)}`;
  return saida;
}

// CPF e CNPJ têm dígitos verificadores: uma conta embutida no próprio
// número que denuncia erro de digitação.
function cpfValido(cpf) {
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;

  const digitoVerificador = (ate) => {
    let soma = 0;
    for (let i = 0; i < ate; i++) soma += Number(cpf[i]) * (ate + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };

  return digitoVerificador(9) === Number(cpf[9]) && digitoVerificador(10) === Number(cpf[10]);
}

function cnpjValido(cnpj) {
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;

  const digitoVerificador = (pesos) => {
    const soma = pesos.reduce((total, peso, i) => total + Number(cnpj[i]) * peso, 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };

  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  return (
    digitoVerificador(pesos1) === Number(cnpj[12]) &&
    digitoVerificador(pesos2) === Number(cnpj[13])
  );
}

function mostrarDica(tipo, mensagem) {
  documentoHint.textContent = mensagem;
  documentoHint.className = `doc-hint ${tipo}`;
}

// Cada grupo escolhe uma opção entre as suas — a escolha fica marcada no
// próprio botão, então não preciso guardar em variável separada.
function configurarGrupo(container, aoEscolher) {
  container.querySelectorAll(".opcao").forEach((botao) => {
    botao.addEventListener("click", () => {
      container.querySelectorAll(".opcao").forEach((b) => b.classList.remove("active"));
      botao.classList.add("active");
      if (aoEscolher) aoEscolher(botao);
    });
  });
}

function escolhaDoGrupo(container) {
  const ativo = container.querySelector(".opcao.active");
  return ativo ? ativo.dataset.valor : "";
}

const grupoTipo = document.getElementById("grupo-tipo");
const grupoStatus = document.getElementById("grupo-status");
const grupoAtendidoPor = document.getElementById("grupo-atendido-por");

configurarGrupo(grupoTipo, (botao) => mostrarDica("ok", `CNPJ válido · ${botao.textContent}`));
configurarGrupo(grupoAtendidoPor);
configurarGrupo(grupoStatus);

// Chave liga/desliga (pedido do dono, 18/11/2026). Só pinta: quem grava decide fora.
// A chave fiscal (classe chave-fiscal) diz nota fiscal / apenas recibo; as outras, boletos.
function pintarChave(botao, ligada) {
  botao.setAttribute("aria-checked", ligada ? "true" : "false");
  const linha = botao.closest(".chave-linha");
  if (!linha) return;
  linha.classList.toggle("ligada", ligada);
  const estado = linha.querySelector(".chave-estado");
  const textos = botao.classList.contains("chave-fiscal")
    ? ["Exige nota fiscal", "Apenas recibo"]
    : ["Gera boletos", "Não gera boletos"];
  if (estado) estado.textContent = ligada ? textos[0] : textos[1];
}
const chaveLigada = (botao) => botao.getAttribute("aria-checked") === "true";

// Cliente novo: escolhe à vontade (sem pergunta) e vai junto ao salvar. Boleto começa desligado;
// a exigência fiscal começa em nota fiscal (todos os clientes de hoje são assim).
const chaveBoletoNovo = document.getElementById("gera-boleto-novo");
chaveBoletoNovo.closest(".chave-linha").addEventListener("click", () => pintarChave(chaveBoletoNovo, !chaveLigada(chaveBoletoNovo)));
const chaveExigenciaNovo = document.getElementById("exigencia-novo");
chaveExigenciaNovo.closest(".chave-linha").addEventListener("click", () => pintarChave(chaveExigenciaNovo, !chaveLigada(chaveExigenciaNovo)));

// "Tem certeza?" da chave num cliente que já existe. Resolve com a resposta do servidor quando
// gravou, ou null se a pessoa voltou. Erro fica na janela, para tentar de novo.
const dialogoBoleto = document.getElementById("dialogo-boleto");
const dialogoBoletoOk = document.getElementById("dialogo-boleto-ok");
const dialogoBoletoErro = document.getElementById("dialogo-boleto-erro");
let dialogoBoletoPedido = null;

function perguntarBoleto({ texto, botao, executar }) {
  document.getElementById("dialogo-boleto-texto").textContent = texto;
  dialogoBoletoOk.textContent = botao;
  dialogoBoletoOk.disabled = false;
  dialogoBoletoErro.textContent = "";
  return new Promise((resolver) => {
    dialogoBoletoPedido = { executar, resolver, botao, resposta: null };
    dialogoBoleto.showModal();
    document.getElementById("dialogo-boleto-voltar").focus();
  });
}

// Fechar por qualquer caminho (Voltar, Esc, depois de gravar) entrega o resultado uma vez só. Entrega
// na hora, sem esperar o evento "close" (que é assíncrono e, com a página em segundo plano, pode atrasar).
function terminarDialogoBoleto() {
  const pedido = dialogoBoletoPedido;
  dialogoBoletoPedido = null;
  if (dialogoBoleto.open) dialogoBoleto.close();
  if (pedido) pedido.resolver(pedido.resposta);
}
dialogoBoleto.addEventListener("close", terminarDialogoBoleto);
document.getElementById("dialogo-boleto-voltar").addEventListener("click", terminarDialogoBoleto);
dialogoBoletoOk.addEventListener("click", async () => {
  const pedido = dialogoBoletoPedido;
  if (!pedido || dialogoBoletoOk.disabled) return;
  dialogoBoletoOk.disabled = true;
  dialogoBoletoOk.textContent = "Gravando...";
  dialogoBoletoErro.textContent = "";
  try {
    const resposta = await pedido.executar();
    if (resposta && resposta.ok) {
      pedido.resposta = resposta;
      terminarDialogoBoleto();
      return;
    }
    dialogoBoletoErro.textContent = (resposta && resposta.mensagem) || "Não consegui gravar. Nada mudou.";
  } catch (err) {
    dialogoBoletoErro.textContent = "Não foi possível falar com o n8n. Nada mudou.";
  }
  dialogoBoletoOk.disabled = false;
  dialogoBoletoOk.textContent = pedido.botao;
});

function esconderFormulario() {
  formEntidade.classList.add("hidden");
  avisoExiste.classList.add("hidden");
  tentarReceitaBotao.classList.add("hidden");
  semDocumentoBotao.classList.remove("hidden");
}

// Marcado pelo botão "cadastrar só com o nome" -- digitar de novo no campo
// de documento desiste dessa opção e volta ao fluxo normal (ver
// avaliarDocumento abaixo).
let semDocumento = false;

function avaliarDocumento(digitos) {
  semDocumento = false;
  tipoCnpjBox.classList.add("hidden");
  grupoTipo.querySelectorAll(".opcao").forEach((b) => b.classList.remove("active"));
  esconderFormulario();

  if (digitos.length === 11) {
    if (cpfValido(digitos)) {
      mostrarDica("ok", "CPF válido · Pessoa Física");
      consultarDocumento(digitos);
    } else {
      // Ainda pode ser um CNPJ em digitação, então não trato como erro.
      mostrarDica("neutral", "Se for CPF, confira os números. Se for CNPJ, continue digitando.");
    }
    return;
  }

  if (digitos.length === 14) {
    if (cnpjValido(digitos)) {
      mostrarDica("ok", "CNPJ válido");
      tipoCnpjBox.classList.remove("hidden");
      consultarDocumento(digitos);
    } else {
      mostrarDica("error", "CNPJ inválido — confira os números.");
    }
    return;
  }

  mostrarDica("neutral", digitos.length === 0 ? "" : "Continue digitando...");
}

documentoInput.addEventListener("input", () => {
  const digitos = documentoInput.value.replace(/\D/g, "").slice(0, 14);
  documentoInput.value = digitos.length <= 11 ? formatarCPF(digitos) : formatarCNPJ(digitos);
  avaliarDocumento(digitos);
});

// Pra quando a pessoa não tem o CPF em mãos: abre o formulário direto, sem
// consultar a Receita (não há o que consultar) e sem exigir documento —
// "Razão social / Nome" já é obrigatório pelo próprio campo (required),
// e o resto do cadastro (endereços, contatos etc.) continua igual. O CPF
// pode ser completado depois, editando o cadastro na Consulta.
semDocumentoBotao.addEventListener("click", () => {
  documentoInput.value = "";
  documentoAtual = "";
  semDocumento = true;
  tipoCnpjBox.classList.add("hidden");
  grupoTipo.querySelectorAll(".opcao").forEach((b) => b.classList.remove("active"));
  limparFormulario();
  avisoExiste.classList.add("hidden");
  tentarReceitaBotao.classList.add("hidden");
  mostrarDica("neutral", "Sem CPF por enquanto — dá para completar depois, editando o cadastro.");
  formEntidade.classList.remove("hidden");
  semDocumentoBotao.classList.add("hidden");
  // O bloco de endereço foi montado com o formulário escondido (altura zero).
  ajustarAlturasAuto(locaisBox);
  razaoSocialInput.focus();
});

// Textarea não cresce sozinho. Mede o conteúdo e ajusta a altura, para o
// endereço aparecer inteiro mesmo com o campo travado — travado ele nem deixa
// rolar por dentro, então quem tem que crescer é o campo.
function ajustarAlturaAuto(campo) {
  campo.style.height = "auto";
  // A altura aqui inclui a borda (box-sizing: border-box no projeto inteiro),
  // mas scrollHeight conta só conteúdo e espaçamento. Sem somar a borda de
  // volta, sobrariam 2px de texto cortado embaixo.
  const borda = campo.offsetHeight - campo.clientHeight;
  campo.style.height = campo.scrollHeight + borda + "px";
}

// Só mede certo com o campo à vista: escondido, tudo mede zero. Por isso esta
// varredura é chamada de novo a cada momento em que um bloco aparece na tela
// ou muda a largura que sobra para o texto.
function ajustarAlturasAuto(raiz) {
  raiz.querySelectorAll("textarea.auto-altura").forEach(ajustarAlturaAuto);
}

// Girar o celular ou mudar o tamanho da janela muda a largura, e com ela onde a
// linha quebra. Varrer a página inteira aqui é barato: são poucos campos.
window.addEventListener("resize", () => ajustarAlturasAuto(document));

// ----- Locais de atendimento (um bloco por endereço) -----

// Todas estas funções recebem a caixa onde os blocos ficam, porque as mesmas
// servem ao formulário de cadastro e à edição na aba Consultar.

// O número só aparece quando há mais de um: com um endereço só, "Endereço 1"
// seria informação sobrando.
function renumerarLocais(caixa) {
  const blocos = caixa.querySelectorAll(".local");
  blocos.forEach((bloco, i) => {
    bloco.querySelector(".local-titulo").textContent =
      blocos.length > 1 ? `Endereço ${i + 1}` : "Endereço";
    // Com um bloco só, remover deixaria a seção vazia e sem pista do que fazer.
    bloco.querySelector(".remover-local").classList.toggle("hidden", blocos.length < 2);
  });
}

// "RUA X, 123, CEP 89201-700" → "89201-700". Sem "CEP" escrito, vale o último número no formato 00000-000.
function cepDoEndereco(texto) {
  const t = String(texto || "");
  const m = t.match(/CEP\s*:?\s*(\d{2})\.?(\d{3})-?(\d{3})/i) || [...t.matchAll(/(\d{2})\.?(\d{3})-(\d{3})/g)].pop();
  return m ? `${m[1]}${m[2]}-${m[3]}` : "";
}

// Endereço colado do Google Maps (ou parecido) vira o padrão do sistema (23/11/2026, pedido do dono):
// "R. Anita Garibaldi, 2259 - Anita GaribaldiJoinville - SC, 89203-332" →
// endereço "RUA ANITA GARIBALDI, 2259, CEP 89203-332" e bairro/cidade "ANITA GARIBALDI / JOINVILLE - SC".
// Maiúsculas sem acento, como vem da Receita. Bairro, cidade e UF são confirmados pelo CEP (ViaCEP); sem internet,
// valem os do texto. Endereço já no padrão ("..., CEP 00000-000") não é mexido.
const LOGRADOURO_SIGLAS = [[/^R\.?\s+/i, "RUA "], [/^AV\.?\s+/i, "AVENIDA "], [/^AL\.?\s+/i, "ALAMEDA "], [/^TV\.?\s+/i, "TRAVESSA "],
  [/^ROD\.?\s+/i, "RODOVIA "], [/^EST\.?\s+/i, "ESTRADA "], [/^P(C|Ç)A\.?\s+/i, "PRACA "], [/^SERV\.?\s+/i, "SERVIDAO "]];
function enderecoPadrao(t) {
  return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
}
function entenderEndereco(texto) {
  const t = String(texto || "").replace(/\s*\n\s*/g, ", ").replace(/\s+/g, " ").trim(); // quebra de linha = "Bairro, Cidade"
  const cep = cepDoEndereco(t);
  if (!cep || /,\s*CEP\s*:?\s*\d/i.test(t)) return null; // sem CEP, ou já está no padrão
  let resto = t.replace(/[,\s-]*(CEP\s*:?\s*)?\d{2}\.?\d{3}-?\d{3}\s*$/i, "").trim();
  let uf = "";
  const mUf = resto.match(/[-,]\s*([A-Za-z]{2})\s*$/);
  if (mUf) { uf = mUf[1].toUpperCase(); resto = resto.slice(0, mUf.index).trim(); }
  const partes = resto.split(/\s+-\s+/).map((p) => p.trim()).filter(Boolean);
  if (!partes.length) return null;
  const [ruaNumero, ...meio] = partes;
  const local = meio.length ? meio.pop() : "";
  const complemento = meio.join(" - ");
  const virgula = ruaNumero.indexOf(",");
  let rua = virgula >= 0 ? ruaNumero.slice(0, virgula) : ruaNumero;
  const numero = virgula >= 0 ? ruaNumero.slice(virgula + 1).trim() : "";
  for (const [sigla, nome] of LOGRADOURO_SIGLAS) if (sigla.test(rua)) { rua = rua.replace(sigla, nome); break; }
  // "Bairro, Cidade" ou colados ("Anita GaribaldiJoinville", quando a cópia perde a quebra de linha).
  let bairro = "", cidade = local, bairroSeguro = false;
  if (local.includes(",")) { const i = local.lastIndexOf(","); bairro = local.slice(0, i); cidade = local.slice(i + 1); bairroSeguro = true; }
  else {
    const m = [...local.matchAll(/[a-zà-ÿ](?=[A-ZÀ-Þ])/g)].pop();
    if (m) { bairro = local.slice(0, m.index + 1); cidade = local.slice(m.index + 1); }
  }
  return { rua: enderecoPadrao(rua), numero: enderecoPadrao(numero), complemento: enderecoPadrao(complemento), cep,
    bairro: enderecoPadrao(bairro), cidade: enderecoPadrao(cidade), uf, bairroSeguro };
}
async function confirmarPeloCep(e) {
  try {
    const ctrl = new AbortController();
    const espera = setTimeout(() => ctrl.abort(), 5000);
    const r = await fetch(`https://viacep.com.br/ws/${e.cep.replace(/\D/g, "")}/json/`, { signal: ctrl.signal });
    clearTimeout(espera);
    const v = r.ok ? await r.json() : null;
    if (!v || v.erro) return e;
    // Bairro escrito à parte no texto ("Bairro, Cidade") vale mais: CEP geral de cidade nem sempre traz o bairro certo.
    return { ...e, rua: e.rua || enderecoPadrao(v.logradouro), bairro: (e.bairroSeguro && e.bairro) || enderecoPadrao(v.bairro) || e.bairro,
      cidade: enderecoPadrao(v.localidade) || e.cidade, uf: String(v.uf || e.uf).toUpperCase() };
  } catch (err) {
    return e; // sem internet ou ViaCEP fora: fica o que veio no texto
  }
}
async function organizarEnderecoDoLocal(bloco) {
  const campo = bloco.querySelector(".local-endereco");
  const bairroCampo = bloco.querySelector(".local-bairro");
  const original = campo.value;
  let e = entenderEndereco(original);
  if (!e) return;
  e = await confirmarPeloCep(e);
  if (campo.value !== original) return; // mudou enquanto consultava o CEP: não atropela
  campo.value = [e.rua, e.numero, e.complemento, `CEP ${e.cep}`].filter(Boolean).join(", ");
  campo.dispatchEvent(new Event("input", { bubbles: true }));
  const bc = [e.bairro, [e.cidade, e.uf].filter(Boolean).join(" - ")].filter(Boolean).join(" / ");
  // Bairro/Cidade: preenche se estiver vazio ou se foi o próprio sistema que preencheu antes.
  if (bc && (!bairroCampo.value.trim() || bairroCampo.value === bairroCampo.dataset.auto)) {
    bairroCampo.value = bc;
    bairroCampo.dataset.auto = bc;
    bairroCampo.dispatchEvent(new Event("input", { bubbles: true }));
  }
  mostrarToast("Endereço organizado: rua, número, CEP, bairro e cidade separados.");
}

function adicionarLocal(caixa, comFoco, dados) {
  const bloco = modeloLocal.content.firstElementChild.cloneNode(true);

  if (dados) {
    // Guarda o código do registro no Airtable: é o que diz, na hora de salvar,
    // se este endereço deve ser alterado ou criado do zero.
    if (dados.id) bloco.dataset.id = dados.id;
    bloco.querySelector(".local-nome").value = dados.nome || "";
    bloco.querySelector(".local-endereco").value = dados.endereco || "";
    bloco.querySelector(".local-bairro").value = dados.bairroCidade || "";
    bloco.querySelector(".local-acesso").value = dados.acesso || "";
    bloco.querySelector(".local-status").value = dados.status || "Ativo";
  }

  bloco.querySelector(".remover-local").addEventListener("click", () => {
    bloco.remove();
    renumerarLocais(caixa);
  });

  // Endereço é uma informação só: o campo quebra linha para caber na tela, mas
  // Enter não deve virar quebra de linha guardada no Airtable.
  const campoEndereco = bloco.querySelector(".local-endereco");
  const campoCep = bloco.querySelector(".local-cep");
  // CEP sozinho para copiar: sai do endereço completo e acompanha o que se digita nele.
  const atualizarCep = () => { campoCep.value = cepDoEndereco(campoEndereco.value); };
  atualizarCep();
  campoEndereco.addEventListener("input", () => { ajustarAlturaAuto(campoEndereco); atualizarCep(); });
  campoEndereco.addEventListener("keydown", (evento) => {
    if (evento.key === "Enter") evento.preventDefault();
  });
  // Colou ou saiu do campo: tenta separar o endereço sozinho (ver entenderEndereco).
  campoEndereco.addEventListener("paste", () => setTimeout(() => organizarEnderecoDoLocal(bloco), 0));
  campoEndereco.addEventListener("change", () => organizarEnderecoDoLocal(bloco));

  caixa.appendChild(bloco);
  renumerarLocais(caixa);
  ajustarAlturasAuto(bloco);

  // Só puxa o cursor quando foi o usuário que pediu o bloco. Ao limpar o
  // formulário isso roubaria o foco de quem ainda está digitando o CPF/CNPJ.
  if (comFoco) bloco.querySelector(".local-nome").focus();
}

function reiniciarLocais(caixa, lista) {
  caixa.innerHTML = "";
  const itens = lista && lista.length ? lista : [null];
  itens.forEach((dados) => adicionarLocal(caixa, false, dados));
}

// Bloco totalmente em branco não vira registro no Airtable — quem abriu um
// endereço a mais e desistiu não deve gerar lixo na tabela.
function locaisPreenchidos(caixa) {
  return [...caixa.querySelectorAll(".local")]
    .map((bloco) => ({
      id: bloco.dataset.id || "",
      nome: bloco.querySelector(".local-nome").value.trim(),
      endereco: bloco.querySelector(".local-endereco").value.trim(),
      bairroCidade: bloco.querySelector(".local-bairro").value.trim(),
      acesso: bloco.querySelector(".local-acesso").value.trim(),
      status: bloco.querySelector(".local-status").value,
    }))
    // O Status sozinho não conta como "preenchido": todo bloco em branco já
    // nasce com "Ativo" selecionado, então incluí-lo aqui faria um endereço
    // vazio virar registro no Airtable.
    .filter((local) => local.nome || local.endereco || local.bairroCidade || local.acesso);
}

adicionarLocalBotao.addEventListener("click", () => adicionarLocal(locaisBox, true));

// ----- Contatos / solicitantes -----
//
// Cada contato tem duas listas que crescem sem limite: WhatsApps e e-mails.
// No Airtable elas viram um campo só, com um valor por linha — assim nenhuma
// coluna nova precisa ser criada por causa de um cliente que tem dez telefones.

// Com uma linha só, tirar deixaria a lista vazia e o botão sem contexto.
function renumerarCanais(lista) {
  const linhas = lista.querySelectorAll(".canal");
  linhas.forEach((linha) => {
    linha.querySelector(".remover-canal").classList.toggle("hidden", linhas.length < 2);
  });
}

function botaoCopiar(aviso, rotulo) {
  const botao = document.createElement("button");
  botao.type = "button";
  botao.className = "campo-copiar";
  botao.dataset.aviso = aviso;
  botao.title = "Copiar";
  botao.setAttribute("aria-label", rotulo);
  botao.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>';
  return botao;
}

function adicionarCanal(lista, tipo, comFoco, valor) {
  const linha = modeloCanal.content.firstElementChild.cloneNode(true);
  const campo = linha.querySelector(".canal-valor");

  // Teclado do celular já abre no formato certo.
  if (tipo === "whatsapp") {
    campo.placeholder = "+55 (54) 99999-9999";
    campo.inputMode = "tel";
  } else {
    campo.placeholder = "nome@empresa.com.br";
    campo.inputMode = "email";
    // Sugere os e-mails do Cadastro de e-mails.
    campo.setAttribute("list", "lista-emails-cadastrados");
  }

  // O que vem do Airtable já tem o 55; na tela mostro formatado.
  if (valor) campo.value = tipo === "whatsapp" ? formatarTelefone(valor) : valor;

  // Copiar cada WhatsApp/e-mail (pedido do dono, 16/11/2026).
  linha.querySelector(".remover-canal").before(
    botaoCopiar(tipo === "whatsapp" ? "WhatsApp copiado." : "E-mail copiado.", tipo === "whatsapp" ? "Copiar WhatsApp" : "Copiar e-mail")
  );

  linha.querySelector(".remover-canal").addEventListener("click", () => {
    linha.remove();
    renumerarCanais(lista);
  });

  lista.appendChild(linha);
  renumerarCanais(lista);
  if (comFoco) campo.focus();
}

function preencherCanais(lista, tipo, valores) {
  lista.innerHTML = "";
  const itens = valores && valores.length ? valores : [""];
  itens.forEach((valor) => adicionarCanal(lista, tipo, false, valor));
}

function valoresDosCanais(lista) {
  // A mesma lista serve para WhatsApp e e-mail; quem diz qual é dos dois é o
  // container. Esta função é usada tanto no Adicionar quanto no detalhe da
  // Consulta, então padronizar aqui cobre as duas telas de uma vez.
  const ehWhatsapp = lista.classList.contains("contato-whatsapps");

  return [...lista.querySelectorAll(".canal-valor")]
    .map((campo) => {
      const valor = campo.value.trim();
      return ehWhatsapp ? normalizarTelefone(valor) : valor;
    })
    .filter(Boolean);
}

function renumerarContatos(caixa) {
  const blocos = caixa.querySelectorAll(".contato");
  blocos.forEach((bloco, i) => {
    bloco.querySelector(".contato-titulo").textContent =
      blocos.length > 1 ? `Contato ${i + 1}` : "Contato";
    bloco.querySelector(".remover-contato").classList.toggle("hidden", blocos.length < 2);
  });
}

// Põe no bloco os dados de um contato (o que já é do cliente, ou um escolhido
// entre os salvos). Com `id`, o Salvar do cliente liga este contato em vez de
// criar outro igual.
function preencherBlocoContato(bloco, dados) {
  if (dados.id) bloco.dataset.id = dados.id;
  bloco.querySelector(".contato-nome").value = dados.nome || "";
  // Função escrita no Cadastro de contatos pode não estar nesta lista fixa:
  // sem a opção, o select ficaria em branco e o próximo Salvar apagaria a
  // função do contato.
  const cargo = bloco.querySelector(".contato-cargo");
  if (dados.cargo && ![...cargo.options].some((opcao) => opcao.value === dados.cargo)) {
    cargo.add(new Option(dados.cargo, dados.cargo));
  }
  cargo.value = dados.cargo || "";
  bloco.querySelector(".contato-obs").value = dados.observacoes || "";
  bloco.querySelector(".contato-status").value = dados.status || "Ativo";
  // Cada contato já nasce com uma linha de cada, senão o campo fica invisível.
  preencherCanais(bloco.querySelector(".contato-whatsapps"), "whatsapp", dados.whatsapps);
  preencherCanais(bloco.querySelector(".contato-emails"), "email", dados.emails);
  mostrarEmpresasDoBloco(bloco);
}

// "Empresas: …" embaixo do nome do bloco: onde a pessoa trabalha, do Cadastro
// de contatos (pelo id do bloco). Só leitura; muda-se lá.
function mostrarEmpresasDoBloco(bloco) {
  const info = bloco.querySelector(".contato-empresas-info");
  const salvo = bloco.dataset.id ? contatosCadastrados.find((c) => c.id === bloco.dataset.id) : null;
  const empresas = salvo ? salvo.empresas : [];
  info.textContent = empresas.length ? `Empresas: ${empresas.join(", ")}` : "";
  info.classList.toggle("hidden", !empresas.length);
}

// Os blocos de contato de uma caixa, depois de a lista de contatos salvos chegar.
function mostrarEmpresasDosBlocos(caixa) {
  buscarContatosSalvos().then(() => caixa.querySelectorAll(".contato").forEach(mostrarEmpresasDoBloco));
}

// Contato do Cadastro de contatos no formato dos blocos do cliente.
function contatoSalvoParaBloco(c) {
  return { id: c.id, nome: c.nome, cargo: c.funcao, whatsapps: c.telefones, emails: c.emails, observacoes: c.observacoes, status: c.status };
}

// Nome do bloco de contato do cliente: sugere os contatos salvos (com função
// e telefone, pra separar homônimos) e, ao escolher, preenche tudo e liga o
// bloco a ele. Nome que não está salvo ganha a pergunta "Adicionar novo
// cadastro de contato?", que abre o cadastro completo por cima.
function ligarNomeDoContato(bloco, caixa) {
  const nome = bloco.querySelector(".contato-nome");
  const listaEl = bloco.querySelector(".sugestao-lista");
  const pergunta = bloco.querySelector(".contato-novo-pergunta");
  let perguntaFechada = false;

  function escolher(c) {
    preencherBlocoContato(bloco, contatoSalvoParaBloco(c));
    pergunta.classList.add("hidden");
    ajustarAlturasAuto(bloco);
  }

  function atualizarPergunta() {
    const termo = normalizarTexto(nome.value);
    const salvo = contatosCadastrados.some((c) => normalizarTexto(c.nome) === termo);
    // Bloco ligado a um contato (o que já era do cliente ou um escolhido):
    // mudar o nome ali é corrigir o nome dele, não um contato novo.
    const mostrar = !perguntaFechada && !bloco.dataset.id && termo.length >= 2 && contatosCarregados && !salvo;
    pergunta.classList.toggle("hidden", !mostrar);
  }

  ligarSugestoesContato(nome, listaEl, (termo) => {
    // Os que já estão noutro bloco deste cliente não aparecem de novo.
    const usados = [...caixa.querySelectorAll(".contato")].filter((b) => b !== bloco).map((b) => b.dataset.id).filter(Boolean);
    return contatosCadastrados
      .filter((c) => !usados.includes(c.id) && c.id !== bloco.dataset.id)
      .filter((c) => !termo || normalizarTexto(c.nome).includes(termo))
      .map((c) => ({
        rotulo: c.nome || "Contato sem nome",
        detalhe: [c.funcao, resumirNomes(c.empresas), c.telefones[0] ? formatarTelefone(c.telefones[0]) : ""].filter(Boolean).join(" · "),
        valor: c,
      }));
  }, escolher);

  // A lista de contatos salvos vem do servidor na primeira vez que o campo é usado.
  nome.addEventListener("focus", () => {
    if (contatosCarregados) return;
    buscarContatosSalvos().then(() => {
      if (document.activeElement === nome) nome.dispatchEvent(new Event("input"));
      atualizarPergunta();
    });
  });
  nome.addEventListener("input", atualizarPergunta);

  pergunta.querySelector(".contato-novo-fechar").addEventListener("click", () => {
    perguntaFechada = true;
    pergunta.classList.add("hidden");
  });
  pergunta.querySelector(".contato-novo-sim").addEventListener("click", async () => {
    const salvo = await abrirCadastroContatoSobreposto(nome.value.trim());
    if (!salvo) return;
    escolher(salvo);
    // Editando um cliente que já existe (28/11/2026, dono): o contato novo já fica ligado a ele, sem esperar o Salvar.
    // No cadastro de cliente novo ele liga quando o cliente for salvo (antes disso o cliente ainda não existe).
    const clienteId = caixa && caixa.dataset ? caixa.dataset.clienteId : "";
    if (!clienteId || !salvo.id) return;
    try {
      const r = await pedirAoN8n("contatos", { acao: "vincularCliente", id: salvo.id, clienteId });
      if (r && r.ok) { contatosCarregados = false; mostrarToast("Contato criado e já ligado a este cliente."); }
      else mostrarToast((r && r.mensagem) || "O contato foi criado, mas não consegui ligar ao cliente: salve o cliente para ligar.", null, "erro");
    } catch (err) {
      mostrarToast("O contato foi criado, mas não consegui ligar ao cliente agora: salve o cliente para ligar.", null, "erro");
    }
  });
}

function adicionarContato(caixa, comFoco, dados) {
  const bloco = modeloContato.content.firstElementChild.cloneNode(true);
  const whatsapps = bloco.querySelector(".contato-whatsapps");
  const emails = bloco.querySelector(".contato-emails");

  if (dados) preencherBlocoContato(bloco, dados);
  else {
    preencherCanais(whatsapps, "whatsapp");
    preencherCanais(emails, "email");
  }

  ligarNomeDoContato(bloco, caixa);

  bloco.querySelector(".adicionar-whatsapp")
    .addEventListener("click", () => adicionarCanal(whatsapps, "whatsapp", true));
  bloco.querySelector(".adicionar-email")
    .addEventListener("click", () => adicionarCanal(emails, "email", true));

  bloco.querySelector(".remover-contato").addEventListener("click", () => {
    bloco.remove();
    renumerarContatos(caixa);
  });

  caixa.appendChild(bloco);
  renumerarContatos(caixa);
  if (comFoco) bloco.querySelector(".contato-nome").focus();
}

function reiniciarContatos(caixa, lista) {
  caixa.innerHTML = "";
  const itens = lista && lista.length ? lista : [null];
  itens.forEach((dados) => adicionarContato(caixa, false, dados));
}

function contatosPreenchidos(caixa) {
  return [...caixa.querySelectorAll(".contato")]
    .map((bloco) => ({
      id: bloco.dataset.id || "",
      nome: bloco.querySelector(".contato-nome").value.trim(),
      cargo: bloco.querySelector(".contato-cargo").value,
      whatsapps: valoresDosCanais(bloco.querySelector(".contato-whatsapps")),
      emails: valoresDosCanais(bloco.querySelector(".contato-emails")),
      observacoes: bloco.querySelector(".contato-obs").value.trim(),
      status: bloco.querySelector(".contato-status").value,
    }))
    .filter((c) => c.nome || c.whatsapps.length || c.emails.length || c.observacoes);
}

adicionarContatoBotao.addEventListener("click", () => adicionarContato(contatosBox, true));

// "Contatos" no detalhe do cliente (Consultar) é um botão: abre a busca nos
// contatos salvos no Cadastro de contatos. Tocar num contato o liga a este
// cliente; os que já são dele ficam no topo, com "Tirar" (dois toques), que só
// desfaz o vínculo -- o contato continua no Cadastro de contatos. Grava na hora
// pelo fluxo "App - Contatos" e chama `recarregar(mensagem)`.
function ligarEscolhaDeContatos(bloco, clienteId, recarregar) {
  const botao = bloco.querySelector(".d-contatos-botao");
  const painel = bloco.querySelector(".d-contatos-escolha");
  const busca = bloco.querySelector(".d-contatos-busca");
  const status = bloco.querySelector(".d-contatos-escolha-status");
  const lista = bloco.querySelector(".d-contatos-opcoes");
  const pergunta = bloco.querySelector(".d-contatos-escolha .contato-novo-pergunta");
  let salvos = [];
  let ocupado = false;
  let perguntaFechada = false;

  // Nome que não está salvo: "Adicionar novo cadastro de contato?". O Sim abre
  // o cadastro completo por cima e, salvo, já liga o contato a este cliente.
  pergunta.querySelector(".contato-novo-fechar").addEventListener("click", () => {
    perguntaFechada = true;
    pergunta.classList.add("hidden");
  });
  pergunta.querySelector(".contato-novo-sim").addEventListener("click", async () => {
    const salvo = await abrirCadastroContatoSobreposto(busca.value.trim());
    if (salvo) gravar("vincularCliente", salvo);
  });

  function mostrarStatus(tipo, mensagem) {
    status.textContent = mensagem;
    status.className = `d-contatos-escolha-status doc-hint ${tipo}`;
  }

  async function gravar(acao, contato) {
    if (ocupado) return;
    ocupado = true;
    lista.querySelectorAll("button").forEach((b) => (b.disabled = true));
    mostrarStatus("neutral", acao === "vincularCliente" ? "Adicionando..." : "Tirando...");
    try {
      const resposta = await pedirAoN8n("contatos", { acao, id: contato.id, clienteId });
      if (!resposta || !resposta.ok) {
        mostrarStatus("error", (resposta && resposta.mensagem) || "Não consegui gravar.");
        desenhar();
        return;
      }
      // A tela de contatos e a lista de clientes mostram esses vínculos: buscam de novo.
      contatosCarregados = false;
      listaCarregada = false;
      await recarregar(acao === "vincularCliente"
        ? `${contato.nome || "Contato"} agora é contato deste cliente.`
        : `${contato.nome || "Contato"} saiu deste cliente (continua no Cadastro de contatos).`);
    } catch (err) {
      mostrarStatus("error", "Não foi possível falar com o n8n.");
      desenhar();
    } finally {
      ocupado = false;
    }
  }

  function desenhar() {
    const termo = normalizarTexto(busca.value);
    const digitos = busca.value.replace(/\D/g, "");
    const achados = salvos.filter((c) => {
      if (!termo) return true;
      const texto = normalizarTexto([c.nome, c.funcao, ...c.empresas, ...c.emails].join(" "));
      return texto.includes(termo) || (digitos.length >= 3 && c.telefones.some((t) => t.includes(digitos)));
    });
    // Os que já são deste cliente primeiro; depois em ordem de nome.
    const ehDeste = (c) => (c.clienteIds || []).includes(clienteId);
    achados.sort((a, b) => Number(ehDeste(b)) - Number(ehDeste(a)) || (a.nome || "").localeCompare(b.nome || "", "pt-BR"));
    const nomeSalvo = salvos.some((c) => normalizarTexto(c.nome) === termo);
    pergunta.classList.toggle("hidden", perguntaFechada || termo.length < 2 || nomeSalvo);

    lista.innerHTML = "";
    if (!salvos.length) mostrarStatus("neutral", "Nenhum contato salvo ainda. Cadastre em Cadastro > Cadastro de contatos.");
    else if (!achados.length) mostrarStatus("neutral", "Nenhum contato salvo com essa busca.");
    else mostrarStatus("", "");

    achados.forEach((c) => {
      const deste = ehDeste(c);
      const item = document.createElement("li");
      item.className = `d-contato-opcao${deste ? " ligado" : ""}`;
      const texto = document.createElement("span");
      texto.className = "d-contato-opcao-texto";
      const nome = document.createElement("span");
      nome.className = "d-contato-opcao-nome";
      nome.textContent = c.nome || "Contato sem nome";
      const detalhe = document.createElement("span");
      detalhe.className = "d-contato-opcao-detalhe";
      detalhe.textContent = [deste ? "Já é contato deste cliente" : "", c.funcao, resumirNomes(c.empresas),
        c.telefones[0] ? formatarTelefone(c.telefones[0]) : ""].filter(Boolean).join(" · ");
      texto.append(nome, detalhe);

      const acao = document.createElement("button");
      acao.type = "button";
      if (deste) {
        acao.className = "d-contato-tirar";
        acao.textContent = "Tirar";
        acao.addEventListener("click", () => {
          if (!acao.classList.contains("confirmando")) {
            acao.classList.add("confirmando");
            acao.textContent = "Tirar deste cliente?";
            return;
          }
          gravar("desvincularCliente", c);
        });
      } else {
        acao.className = "d-contato-adicionar";
        acao.textContent = "Adicionar";
        acao.addEventListener("click", () => gravar("vincularCliente", c));
      }
      item.append(texto, acao);
      lista.appendChild(item);
    });
  }

  async function abrir() {
    painel.classList.remove("hidden");
    botao.setAttribute("aria-expanded", "true");
    busca.value = "";
    lista.innerHTML = "";
    perguntaFechada = false;
    pergunta.classList.add("hidden");
    mostrarStatus("neutral", "Carregando os contatos salvos...");
    busca.focus();
    try {
      const dados = await pedirAoN8n("contatos", { acao: "listar" });
      if (!dados || !dados.ok) {
        mostrarStatus("error", (dados && dados.mensagem) || "Não consegui carregar os contatos.");
        return;
      }
      salvos = dados.contatos || [];
      desenhar();
    } catch (err) {
      mostrarStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
    }
  }

  function fechar() {
    painel.classList.add("hidden");
    botao.setAttribute("aria-expanded", "false");
  }

  botao.addEventListener("click", () => (painel.classList.contains("hidden") ? abrir() : fechar()));
  busca.addEventListener("input", desenhar);

  return {
    travar(travado) {
      botao.disabled = travado;
      botao.title = travado ? "Salve ou cancele a edição para escolher contatos salvos" : "Escolher entre os contatos salvos";
      if (travado) fechar();
    },
  };
}

// Trava ou destrava um pedaço da tela inteiro. Em modo leitura os botões somem
// pelo CSS, em vez de esconder um por um — assim a renumeração não briga com
// a visibilidade quando o bloco volta a ser editável.
function travarBlocos(caixa, travado) {
  caixa.classList.toggle("somente-leitura", travado);
  caixa.querySelectorAll("input, select, textarea").forEach((campo) => {
    campo.disabled = travado;
  });
  marcarVaziosNaLeitura(caixa.querySelectorAll("input, select, textarea"), travado);
  // Campo travado perde o espaçamento lateral (o CSS o zera para parecer
  // texto), então a linha passa a quebrar em outro ponto e a altura muda.
  ajustarAlturasAuto(caixa);
}

// Campo travado e vazio mostra "—": a dica de exemplo ("Ex: Torre A") lida
// assim parecia dado, e a lista sem escolha mostrava "Escolha...". Destravado,
// volta o texto original.
function marcarVaziosNaLeitura(campos, travado) {
  campos.forEach((campo) => {
    const alvo = campo.tagName === "SELECT"
      ? [...campo.options].find((opcao) => opcao.value === "")
      : (campo.type === "hidden" ? null : campo);
    if (!alvo) return;
    const atributo = campo.tagName === "SELECT" ? "textContent" : "placeholder";
    if (travado) {
      if (alvo.dataset.original === undefined) alvo.dataset.original = alvo[atributo];
      alvo[atributo] = "—";
    } else if (alvo.dataset.original !== undefined) {
      alvo[atributo] = alvo.dataset.original;
      delete alvo.dataset.original;
    }
  });
}

// Qual campo a pessoa tocou num bloco travado. Campo travado não recebe clique
// (o CSS deixa o toque passar para o bloco), então vale o nome do campo tocado
// ou, fora dele, o campo mais perto do toque (a distância na vertical pesa mais).
function campoNoPonto(zona, alvo, x, y) {
  const ehCampo = (el) => el.matches("input:not([type='hidden']), select, textarea");
  if (alvo.tagName === "LABEL") {
    for (let el = alvo.nextElementSibling; el; el = el.nextElementSibling) {
      if (ehCampo(el)) return el;
      const dentro = el.querySelector("input:not([type='hidden']), select, textarea");
      if (dentro) return dentro;
    }
  }
  let melhor = null;
  let menor = Infinity;
  zona.querySelectorAll("input:not([type='hidden']), select, textarea").forEach((campo) => {
    const r = campo.getBoundingClientRect();
    if (!r.width && !r.height) return; // escondido
    const distancia = 3 * Math.max(r.top - y, 0, y - r.bottom) + Math.max(r.left - x, 0, x - r.right);
    if (distancia < menor) {
      menor = distancia;
      melhor = campo;
    }
  });
  return melhor;
}

// Põe o cursor no campo: no fim do texto, ou já com a lista aberta.
function focarCampo(campo) {
  campo.focus();
  if (campo.tagName === "SELECT") {
    try { campo.showPicker(); } catch (erro) { /* navegador sem showPicker: fica só o foco */ }
  } else if (campo.tagName === "TEXTAREA" || /^(text|search|tel|email|url)$/.test(campo.type)) {
    const fim = campo.value.length;
    campo.setSelectionRange(fim, fim);
  }
}

// Altura da barra do topo: o que fica preso no alto ao rolar (a barra
// Salvar/Cancelar do cadastro em edição) para logo abaixo dela.
function medirTopo() {
  const topo = document.querySelector(".topbar");
  if (topo && topo.offsetHeight) document.documentElement.style.setProperty("--altura-topo", `${topo.offsetHeight}px`);
}
window.addEventListener("resize", medirTopo);

// Retrato dos campos do cadastro aberto. Comparado com o de quando a edição
// começou, diz se há mesmo o que perder: tocar num campo só para olhar já
// destrava a edição, e isso sozinho não deve virar aviso ao sair da tela.
function fotoDoDetalhe(bloco) {
  return [...bloco.querySelectorAll("input, select, textarea")]
    .filter((campo) => !campo.closest(".d-contatos-escolha"))
    .map((campo) => campo.value).join("␞")
    + `|${bloco.querySelectorAll(".local").length}|${bloco.querySelectorAll(".contato").length}`;
}

// ----- Consulta ao n8n: já existe? e dados da Receita -----

let documentoAtual = "";

function limparFormulario() {
  [razaoSocialInput, nomeFantasiaInput, emailsInput, whatsappCnpjInput, administradoraInput,
   empresaSindicosInput, observacoesInput].forEach((campo) => (campo.value = ""));
  pintarChave(chaveExigenciaNovo, true);
  // Cliente novo começa no CNPJ 1 (o de sempre); trocar é um toque.
  grupoAtendidoPor.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === "CNPJ 1"));
  // Cliente novo começa sem gerar boleto (pedido do dono, 18/11/2026).
  pintarChave(chaveBoletoNovo, false);
  reiniciarLocais(locaisBox);
  reiniciarContatos(contatosBox);
  desarmarCancelamento();
  salvarStatus.className = "status";
  campoAdmNovoCliente.atualizar();
  campoSindNovoCliente.atualizar();
  emailsFinNovoCliente.atualizar();
}

async function consultarDocumento(digitos) {
  documentoAtual = digitos;
  limparFormulario();
  // O clique em "Tentar de novo" cai aqui direto, sem passar por
  // avaliarDocumento — então o botão precisa sumir por conta própria.
  tentarReceitaBotao.classList.add("hidden");
  mostrarDica("neutral", "Consultando...");

  try {
    const resposta = await fetchN8n("consultar-documento", { documento: digitos });

    const dados = await resposta.json().catch(() => null);

    // O campo pode ter mudado enquanto a consulta acontecia.
    if (documentoAtual !== digitos) return;

    if (!dados || !dados.ok) {
      mostrarDica("error", (dados && dados.mensagem) || "Não consegui consultar. Tente de novo.");
      return;
    }

    if (dados.jaExiste) {
      const nome = dados.entidade && dados.entidade.nome;
      avisoExiste.textContent = nome
        ? `Já cadastrado como "${nome}".`
        : "Esse CPF/CNPJ já está cadastrado.";
      avisoExiste.classList.remove("hidden");
      mostrarDica("neutral", "");
      return;
    }

    // O endereço da Receita vira o primeiro bloco, já preenchido. Continua
    // dando para apagá-lo ou acrescentar outros normalmente.
    if (dados.endereco) reiniciarLocais(locaisBox, [dados.endereco]);

    if (dados.receita) {
      razaoSocialInput.value = dados.receita.razaoSocial || "";
      nomeFantasiaInput.value = dados.receita.nomeFantasia || "";
      emailsInput.value = dados.receita.email || "";
      emailsFinNovoCliente.atualizar();
      whatsappCnpjInput.value = formatarTelefone(dados.receita.telefone);
      mostrarDica("ok", "Dados encontrados na Receita — confira antes de salvar.");
    } else if (dados.avisoReceita) {
      // A Receita não preencheu e o n8n explicou por quê. Só ofereço tentar de
      // novo quando insistir resolve (excesso de consultas) — num CNPJ que não
      // existe, o botão só criaria esperança à toa.
      mostrarDica("aviso", dados.avisoReceita);
      tentarReceitaBotao.classList.toggle("hidden", !dados.podeTentarDeNovo);
    } else {
      mostrarDica("ok", digitos.length === 11 ? "CPF válido · Pessoa Física" : "CNPJ válido");
    }

    formEntidade.classList.remove("hidden");
    semDocumentoBotao.classList.add("hidden");
    // O endereço da Receita foi preenchido com o formulário ainda escondido.
    ajustarAlturasAuto(locaisBox);
  } catch (err) {
    if (documentoAtual !== digitos) return;
    mostrarDica("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
  }
}

tentarReceitaBotao.addEventListener("click", () => consultarDocumento(documentoAtual));

// ----- Salvar a entidade -----

// Cancelar pede dois cliques, como o Excluir: o cadastro costuma ter bastante
// coisa digitada, e um toque sem querer apagaria tudo.
function desarmarCancelamento() {
  cancelarCadastroBotao.classList.remove("confirmando");
  cancelarCadastroBotao.textContent = "Cancelar";
}

cancelarCadastroBotao.addEventListener("click", () => {
  if (!cancelarCadastroBotao.classList.contains("confirmando")) {
    cancelarCadastroBotao.classList.add("confirmando");
    cancelarCadastroBotao.textContent = "Confirmar cancelamento";
    salvarStatus.textContent = "Isto apaga o que você digitou. Clique de novo para confirmar.";
    salvarStatus.className = "status show error";
    return;
  }

  descartarCadastroNovo();
});

// Joga fora o cliente novo que estava sendo preenchido (Cancelar, ou "Não
// salvar" na pergunta ao sair).
function descartarCadastroNovo() {
  limparFormulario();
  esconderFormulario();
  documentoInput.value = "";
  documentoAtual = "";
  semDocumento = false;
  tipoCnpjBox.classList.add("hidden");
  mostrarDica("neutral", "");
}

formEntidade.addEventListener("submit", async (event) => {
  event.preventDefault();
  desarmarCancelamento();

  const tipo =
    semDocumento || documentoAtual.length === 11 ? "CPF - Pessoa Física" : escolhaDoGrupo(grupoTipo);

  if (!tipo) {
    salvarStatus.textContent = "Escolha se é condomínio ou empresa.";
    salvarStatus.className = "status show error";
    return;
  }

  salvarBotao.disabled = true;
  salvarStatus.textContent = "Salvando...";
  salvarStatus.className = "status show loading";

  try {
    const resposta = await fetchN8n("salvar-entidade", {
      documento: documentoAtual,
      tipo,
      razaoSocial: razaoSocialInput.value.trim(),
      nomeFantasia: nomeFantasiaInput.value.trim(),
      exigenciaFiscal: chaveLigada(chaveExigenciaNovo) ? "Exige Nota Fiscal" : "Apenas Recibo",
      atendidoPor: escolhaDoGrupo(grupoAtendidoPor) || "CNPJ 1",
      geraBoleto: chaveLigada(chaveBoletoNovo) ? "sim" : "nao",
      emails: emailsInput.value.trim(),
      whatsappCnpj: normalizarTelefone(whatsappCnpjInput.value),
      administradora: administradoraInput.value.trim(),
      empresaSindicos: empresaSindicosInput.value.trim(),
      status: escolhaDoGrupo(grupoStatus),
      observacoes: observacoesInput.value.trim(),
      // Vai como texto JSON dentro de um campo só, para o envio continuar
      // sendo um formulário simples (sem a verificação extra do navegador).
      locais: JSON.stringify(locaisPreenchidos(locaisBox)),
      contatos: JSON.stringify(contatosPreenchidos(contatosBox)),
    });

    const dados = await resposta.json().catch(() => null);

    if (dados && dados.ok) {
      salvarStatus.textContent = dados.mensagem || "Cadastro salvo!";
      salvarStatus.className = /Atenção:/.test(dados.mensagem || "") ? "status show error" : "status show ok";
      // Contatos novos ou ligados agora: as sugestões e a tela de contatos buscam de novo.
      contatosCarregados = false;
      // O cliente novo já aparece no resto do sistema (Chamados, Documentos, Notas...), sem "Atualizar".
      cadastrosMudaram({ redesenhar: true });
      // Veio do "Virar cliente" de um PIX avulso (28/11/2026): os avulsos dele passam para este cadastro.
      if (cobVirarPendente) {
        const v = cobVirarPendente;
        cobVirarPendente = null;
        pedirAoN8n("cobrancas", { acao: "ligar-avulsos", documento: documentoAtual || v.documento, nome: razaoSocialInput.value.trim() || v.nome })
          .then((r) => { if (r && r.ok && r.ligados) mostrarToast(r.mensagem); }).catch(() => {});
      }
      formEntidade.classList.add("hidden");
      documentoInput.value = "";
      documentoAtual = "";
      semDocumento = false;
      tipoCnpjBox.classList.add("hidden");
      semDocumentoBotao.classList.remove("hidden");
      mostrarDica("neutral", "");
    } else {
      salvarStatus.textContent = (dados && dados.mensagem) || "Não consegui salvar. Tente de novo.";
      salvarStatus.className = "status show error";
    }
  } catch (err) {
    salvarStatus.textContent = "Não foi possível falar com o n8n. Ele está ligado?";
    salvarStatus.className = "status show error";
  } finally {
    salvarBotao.disabled = false;
  }
});

// ----- Consultar cadastros -----

const buscaInput = document.getElementById("busca-cadastro");
const recarregarBotao = document.getElementById("recarregar-lista");
const listaStatus = document.getElementById("lista-status");
const listaBox = document.getElementById("lista-cadastros");
const modeloLinha = document.getElementById("modelo-linha");
const modeloDetalhe = document.getElementById("modelo-detalhe");
const filtroDocTipo = document.getElementById("filtro-doc-tipo");
const filtroAtendidoPor = document.getElementById("filtro-atendido-por");
const filtroStatus = document.getElementById("filtro-status");
const filtroContato = document.getElementById("filtro-contato");
const filtroAdministradora = document.getElementById("filtro-administradora");
const filtroEmpresaSindicos = document.getElementById("filtro-empresa-sindicos");
const limparFiltrosCadastroBotao = document.getElementById("limpar-filtros-cadastro");

let cadastros = [];
let listaCarregada = false;
// Os dois CNPJs (código, CNPJ, titular, banco, agência, conta, PIX): vêm junto com a lista de clientes.
let empresasEmissoras = [];

function mostrarListaStatus(tipo, mensagem) {
  listaStatus.textContent = mensagem;
  listaStatus.className = `doc-hint ${tipo}`;
}

// Toda ação leva a credencial junto (fetchN8n põe): o n8n é quem confere,
// nunca a tela.
async function pedirAoN8n(caminho, dados) {
  const resposta = await fetchN8n(caminho, dados);
  const json = await resposta.json();
  // Gravou algo: as outras telas já abertas buscam de novo sozinhas (ver "Atualização automática entre telas").
  if (json && json.ok && autoMudaDados(caminho, dados)) autoAtualizarTudo();
  return json;
}

function formatarDocumento(digitos) {
  if (digitos.length === 11) return formatarCPF(digitos);
  if (digitos.length === 14) return formatarCNPJ(digitos);
  return digitos;
}

function documentoValido(digitos) {
  // Cadastro antigo pode estar sem documento; não trava por causa disso.
  if (!digitos) return true;
  if (digitos.length === 11) return cpfValido(digitos);
  if (digitos.length === 14) return cnpjValido(digitos);
  return false;
}

// Carrega os cadastros sem mexer na tela da Consulta -- usado pelas
// sugestões e buscas de cliente (Adicionar, Documentos, Notas, Arquivos), que
// precisam da mesma lista mas não devem disparar "Carregando..."/erros na
// lista de baixo. Se a Consulta já carregou antes, não busca de novo.
async function garantirCadastrosCarregados() {
  if (listaCarregada) return;
  try {
    const dados = await pedirAoN8n("listar-cadastros", {});
    if (dados && dados.ok) {
      cadastros = dados.cadastros || [];
      if (Array.isArray(dados.empresas)) empresasEmissoras = dados.empresas;
      listaCarregada = true;
      atualizaFiltrosCadastro();
    }
  } catch (err) {
    // Sugestão é um extra -- não trava o formulário se o n8n estiver fora.
  }
}

// Cadastro novo, alterado ou excluído (23/11/2026, pedido do dono): todas as listas de clientes do sistema (Consulta,
// Chamados, Documentos, Notas, Arquivos, Financeiro, busca rápida) buscam de novo sozinhas, em segundo plano, sem
// precisar tocar em "Atualizar". A Consulta só é redesenhada quando pedido (com um cadastro aberto, fecharia ele).
async function cadastrosMudaram(opcoes = {}) {
  chamadosCadastrosCarregados = false;
  carregarCadastrosParaChamados();
  try {
    const dados = await pedirAoN8n("listar-cadastros", {});
    if (!dados || !dados.ok) { listaCarregada = false; return; } // na próxima vez que precisar, busca de novo
    cadastros = dados.cadastros || [];
    if (Array.isArray(dados.empresas)) empresasEmissoras = dados.empresas;
    listaCarregada = true;
    atualizaFiltrosCadastro();
    try { atualizarListaDeClientes(); } catch (err) { /* lista do Financeiro ainda não montada */ }
    if (opcoes.redesenhar && listaBox.offsetParent !== null) desenharLista();
  } catch (err) {
    listaCarregada = false;
  }
}

async function carregarLista() {
  mostrarListaStatus("neutral", "Carregando...");
  listaBox.innerHTML = "";
  listaCarregada = false; // "Atualizar" força buscar de novo, mesmo já tendo carregado

  try {
    const dados = await pedirAoN8n("listar-cadastros", {});

    if (!dados || !dados.ok) {
      mostrarListaStatus("error", (dados && dados.mensagem) || "Não consegui carregar a lista.");
      return;
    }

    cadastros = dados.cadastros || [];
    if (Array.isArray(dados.empresas)) empresasEmissoras = dados.empresas;
    listaCarregada = true;
    atualizaFiltrosCadastro();
    desenharLista();
  } catch (err) {
    mostrarListaStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
  }
}

// Um `<select>` de filtro por valor: monta as opções a partir do que existe
// de verdade nos cadastros carregados (nada de lista fixa, que ficaria
// desatualizada). Preserva a escolha atual se ela continuar valendo.
function valoresDistintosCadastro(campo) {
  const vistos = new Set();
  cadastros.forEach((c) => {
    if (campo === "contato") {
      // "contato" vem como "Fulano, Beltrano" -- um nome por vírgula.
      (c.contato || "").split(",").map((v) => v.trim()).filter(Boolean).forEach((v) => vistos.add(v));
    } else {
      const v = (c[campo] || "").trim();
      if (v) vistos.add(v);
    }
  });
  return [...vistos].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

function preencherFiltroSelect(select, valores, rotuloTodos) {
  const atual = select.value;
  select.innerHTML = `<option value="">${rotuloTodos}</option>` +
    valores.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
  if (valores.includes(atual)) select.value = atual;
}

function atualizaFiltrosCadastro() {
  preencherFiltroSelect(filtroContato, valoresDistintosCadastro("contato"), "Todos");
  preencherFiltroSelect(filtroAdministradora, valoresDistintosCadastro("administradora"), "Todas");
  preencherFiltroSelect(filtroEmpresaSindicos, valoresDistintosCadastro("empresaSindicos"), "Todas");
}

// ----- E-mails do financeiro / NF-e do cliente -----
//
// Vários e-mails, guardados no mesmo campo de antes (um por linha, num input
// escondido que o Salvar já lê). Na tela: uma etiqueta por e-mail (toque para
// editar, × para tirar) e, editando, uma busca com todos os e-mails já usados
// no sistema (clientes, contatos e administradoras) ou "Adicionar …" um novo.
const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function separarEmails(texto) {
  const vistos = [];
  String(texto || "").split(/[\n,;]+/).map((e) => e.trim()).filter(Boolean).forEach((e) => {
    if (!vistos.some((x) => x.toLowerCase() === e.toLowerCase())) vistos.push(e);
  });
  return vistos;
}

// Todos os e-mails conhecidos, para a sugestão. Embaixo de cada um, só a quem
// pertence (do Cadastro de e-mails), quando preenchido -- o cliente ou contato de
// onde o e-mail veio não aparece (pedido do dono, 31/10/2026: só poluía a lista).
function emailsDoSistema() {
  const mapa = new Map();
  const guardar = (email) => {
    const chave = email.toLowerCase();
    if (EMAIL_VALIDO.test(email) && !mapa.has(chave)) mapa.set(chave, { email, origem: "" });
  };
  cadastros.forEach((c) => separarEmails(c.emails).forEach(guardar));
  if (contatosCarregados) contatosCadastrados.forEach((c) => c.emails.forEach(guardar));
  cadastroAdministradoras.lista().forEach((a) => (a.emails || []).forEach(guardar));
  cadastroEmails.lista().forEach((x) => {
    guardar(x.email);
    const item = mapa.get(x.email.toLowerCase());
    if (item && x.pertence) item.origem = x.pertence;
  });
  return [...mapa.values()].sort((a, b) => a.email.localeCompare(b.email));
}

function ligarEmailsFinanceiro(campo, caixa) {
  const lista = document.createElement("ul");
  lista.className = "emails-fin-lista";
  const busca = document.createElement("input");
  busca.type = "text";
  busca.autocomplete = "off";
  busca.inputMode = "email";
  busca.placeholder = "Buscar ou adicionar e-mail";
  busca.setAttribute("aria-label", "Buscar ou adicionar e-mail do financeiro");
  const sugestoes = document.createElement("div");
  sugestoes.className = "sugestao-lista hidden";
  const aviso = document.createElement("p");
  aviso.className = "doc-hint";
  caixa.append(lista, busca, sugestoes, aviso);

  const atuais = () => separarEmails(campo.value);
  function gravar(emails) {
    campo.value = emails.join("\n");
    // O formulário acompanha alterações não salvas pelo "input".
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    desenhar();
  }

  function adicionar(email) {
    const limpo = email.trim();
    if (!EMAIL_VALIDO.test(limpo)) {
      aviso.textContent = `"${limpo}" não parece um e-mail. Confira e tente de novo.`;
      aviso.className = "doc-hint error";
      return;
    }
    aviso.textContent = "";
    aviso.className = "doc-hint";
    if (!atuais().some((e) => e.toLowerCase() === limpo.toLowerCase())) gravar([...atuais(), limpo]);
    busca.value = "";
    busca.focus();
  }

  function desenhar() {
    const editando = !campo.disabled;
    const emails = atuais();
    lista.innerHTML = "";
    if (!emails.length) {
      const vazio = document.createElement("li");
      vazio.className = "emails-fin-vazio";
      vazio.textContent = "Nenhum e-mail cadastrado.";
      lista.appendChild(vazio);
    }
    emails.forEach((email) => {
      const item = document.createElement("li");
      item.className = "emails-fin-item";
      // Copiar não destrava o cadastro: o toque para editar ignora botões.
      const copiar = document.createElement("button");
      copiar.type = "button";
      copiar.className = "emails-fin-copiar";
      copiar.title = "Copiar";
      copiar.setAttribute("aria-label", `Copiar ${email}`);
      copiar.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>';
      copiar.addEventListener("click", () => copiarTexto(email, "E-mail copiado."));
      if (!editando) {
        const texto = document.createElement("span");
        texto.className = "emails-fin-leitura";
        texto.textContent = email;
        item.append(texto, copiar);
      } else {
        // Toque no e-mail: volta para a busca, para corrigir.
        const texto = document.createElement("button");
        texto.type = "button";
        texto.className = "emails-fin-texto";
        texto.textContent = email;
        texto.title = "Editar este e-mail";
        texto.addEventListener("click", () => {
          gravar(atuais().filter((e) => e !== email));
          busca.value = email;
          busca.focus();
          busca.dispatchEvent(new Event("input"));
        });
        const tirar = document.createElement("button");
        tirar.type = "button";
        tirar.className = "emails-fin-tirar";
        tirar.textContent = "×";
        tirar.setAttribute("aria-label", `Tirar ${email}`);
        tirar.addEventListener("click", () => gravar(atuais().filter((e) => e !== email)));
        item.append(texto, copiar, tirar);
      }
      lista.appendChild(item);
    });
    busca.classList.toggle("hidden", !editando);
    if (!editando) {
      busca.value = "";
      sugestoes.classList.add("hidden");
      aviso.textContent = "";
    }
  }

  ligarSugestoesContato(busca, sugestoes, (termo) => {
    const ja = atuais().map((e) => e.toLowerCase());
    const digitado = busca.value.trim();
    const itens = emailsDoSistema()
      .filter((x) => !ja.includes(x.email.toLowerCase()) && (!termo || normalizarTexto(x.email).includes(termo)))
      .map((x) => ({ rotulo: x.email, detalhe: x.origem, valor: x.email }));
    const existe = digitado && (ja.includes(digitado.toLowerCase()) || itens.some((x) => x.valor.toLowerCase() === digitado.toLowerCase()));
    if (digitado && !existe) itens.unshift({ rotulo: `Adicionar "${digitado}"`, valor: digitado });
    return itens;
  }, adicionar);

  // As listas de onde vêm as sugestões chegam na primeira vez que a busca é usada.
  busca.addEventListener("focus", () => {
    Promise.all([garantirCadastrosCarregados(), buscarContatosSalvos(), cadastroAdministradoras.buscar().catch(() => {}),
      cadastroEmails.buscar().catch(() => {})])
      .then(() => { if (document.activeElement === busca) busca.dispatchEvent(new Event("input")); })
      .catch(() => {});
  });
  // Enter adiciona o que foi digitado (sem enviar o formulário).
  busca.addEventListener("keydown", (evento) => {
    if (evento.key !== "Enter") return;
    evento.preventDefault();
    if (busca.value.trim()) adicionar(busca.value);
  });

  desenhar();
  return { atualizar: desenhar };
}

// Cadastro novo de cliente.
const emailsFinNovoCliente = ligarEmailsFinanceiro(emailsInput, emailsInput.parentElement.querySelector(".emails-fin"));
// O campo Administradora tem sugestões próprias (ligarCampoDeCadastro).
// O campo Empresa de síndicos tem sugestões próprias (ligarCampoDeCadastro).

function desenharLista() {
  const termo = buscaInput.value.trim().toLowerCase();
  const digitos = termo.replace(/\D/g, "");
  const docTipo = escolhaDoGrupo(filtroDocTipo);
  const atendidoPor = escolhaDoGrupo(filtroAtendidoPor);
  const status = filtroStatus.value;
  const contato = filtroContato.value;
  const administradora = filtroAdministradora.value;
  const empresaSindicos = filtroEmpresaSindicos.value;

  const visiveis = cadastros.filter((c) => {
    if (termo) {
      const texto = `${c.razaoSocial} ${c.nomeFantasia} ${c.contato}`.toLowerCase();
      // Rua: confere o endereço dos locais de atendimento, sem ligar para acento ou maiúscula ("sao" acha "São").
      const naRua = Boolean(c.enderecos) && normalizarTexto(c.enderecos).includes(normalizarTexto(termo));
      // Procurar por número ignora a pontuação do CPF/CNPJ.
      if (!(texto.includes(termo) || naRua || (digitos !== "" && c.documento.includes(digitos)))) return false;
    }
    if (docTipo === "cpf" && c.documento.length !== 11) return false;
    if (docTipo === "cnpj" && c.documento.length !== 14) return false;
    // Sem a informação (lista antiga no cache), o cliente é do CNPJ 1.
    if (atendidoPor && (c.atendidoPor || "CNPJ 1") !== atendidoPor) return false;
    if (status && c.status !== status) return false;
    if (contato && !(c.contato || "").split(",").map((v) => v.trim()).includes(contato)) return false;
    if (administradora && (c.administradora || "") !== administradora) return false;
    if (empresaSindicos && (c.empresaSindicos || "") !== empresaSindicos) return false;
    return true;
  });

  listaBox.innerHTML = "";

  if (!cadastros.length) {
    mostrarListaStatus("neutral", "Nenhum cadastro ainda.");
    return;
  }

  if (!visiveis.length) {
    mostrarListaStatus("neutral", termo
      ? `Nada encontrado para "${buscaInput.value.trim()}".`
      : "Nada encontrado com esse filtro.");
    return;
  }

  mostrarListaStatus(
    "neutral",
    visiveis.length === cadastros.length
      ? `${cadastros.length} cadastro${cadastros.length > 1 ? "s" : ""}.`
      : `${visiveis.length} de ${cadastros.length} cadastros.`
  );

  visiveis.forEach((cadastro) => listaBox.appendChild(montarLinha(cadastro)));
}

configurarGrupo(filtroDocTipo, () => desenharLista());
configurarGrupo(filtroAtendidoPor, () => desenharLista());
[filtroStatus, filtroContato, filtroAdministradora, filtroEmpresaSindicos].forEach((select) =>
  select.addEventListener("change", desenharLista)
);
limparFiltrosCadastroBotao.addEventListener("click", () => {
  filtroDocTipo.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === ""));
  filtroAtendidoPor.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === ""));
  filtroStatus.value = "";
  filtroContato.value = "";
  filtroAdministradora.value = "";
  filtroEmpresaSindicos.value = "";
  desenharLista();
});

// Iniciais do cliente para o quadradinho da lista (visual v2, 17/11/2026): palavras genéricas do nome
// ("Condomínio", "Residencial", "Edifício"...) não contam, para "CONDOMINIO JARDIM DAS FLORES" virar "JF".
const PALAVRAS_GENERICAS = new Set(["condominio", "residencial", "edificio", "ed", "predio", "de", "da", "do", "das", "dos", "e",
  "ltda", "me", "sa", "s/a", "eireli", "associacao", "empresa"]);

function iniciaisDoNome(nome) {
  const palavras = String(nome || "").trim().split(/\s+/).filter(Boolean);
  const boas = palavras.filter((p) => !PALAVRAS_GENERICAS.has(normalizarTexto(p).replace(/\s+/g, "")) && /[\p{L}\d]/u.test(p));
  const usar = boas.length ? boas : palavras;
  if (!usar.length) return "?";
  const letra = (p) => (p.match(/[\p{L}\d]/u) || ["?"])[0].toUpperCase();
  return usar.length === 1 ? usar[0].replace(/[^\p{L}\d]/gu, "").slice(0, 2).toUpperCase() || "?" : letra(usar[0]) + letra(usar[1]);
}

// Cor fixa por cliente: o mesmo nome dá sempre a mesma cor (o olho acha o cliente pela cor também).
function corDoNome(nome) {
  let h = 0;
  for (const ch of normalizarTexto(nome)) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

function atualizarResumo(linha, cadastro) {
  linha.querySelector(".cadastro-doc").textContent =
    formatarDocumento(cadastro.documento) || "(sem CPF/CNPJ)";
  linha.querySelector(".cadastro-razao").textContent = cadastro.razaoSocial || "(sem nome)";
  linha.querySelector(".cadastro-extra").textContent =
    [cadastro.nomeFantasia, cadastro.contato].filter(Boolean).join(" · ");
  let avatar = linha.querySelector(".cadastro-avatar");
  if (!avatar) {
    avatar = document.createElement("span");
    avatar.className = "cadastro-avatar";
    avatar.setAttribute("aria-hidden", "true");
    linha.querySelector(".cadastro-resumo").prepend(avatar);
  }
  const nome = cadastro.nomeFantasia || cadastro.razaoSocial || "";
  avatar.textContent = iniciaisDoNome(nome);
  avatar.style.setProperty("--av-h", String(corDoNome(nome)));
}

function montarLinha(cadastro) {
  const linha = modeloLinha.content.firstElementChild.cloneNode(true);
  atualizarResumo(linha, cadastro);

  const caixa = linha.querySelector(".cadastro-detalhe");
  // Com outro cadastro aberto e mexido, pergunta antes se quer salvar.
  linha.querySelector(".cadastro-resumo").addEventListener("click", () => antesDeSair(() => {
    if (linha.classList.contains("aberto")) fecharLinha(linha);
    else abrirLinha(linha, caixa, cadastro);
  }));

  return linha;
}

function fecharLinhaSemVoltar(linha) {
  linha.classList.remove("aberto");
  const caixa = linha.querySelector(".cadastro-detalhe");
  caixa.classList.add("hidden");
  caixa.innerHTML = "";
}

function fecharLinha(linha) {
  fecharLinhaSemVoltar(linha);
  desempilharCamada();
}

async function abrirLinha(linha, caixa, cadastro, avisoDepois) {
  // Um aberto por vez: dois cadastros abertos ao mesmo tempo confundem mais do
  // que ajudam, ainda mais no celular.
  const jaHaviaAberto = Boolean(listaBox.querySelector(".cadastro.aberto"));
  listaBox.querySelectorAll(".cadastro.aberto").forEach(fecharLinhaSemVoltar);
  if (!jaHaviaAberto) empilharCamada();

  linha.classList.add("aberto");
  caixa.classList.remove("hidden");
  caixa.textContent = "Abrindo...";

  let dados;
  try {
    // As três saem ao mesmo tempo de propósito. O n8n executa um nó de cada vez,
    // então buscar cadastro, endereços e contatos em fila dentro de um workflow
    // só custava a soma das três (~2s). O navegador espera as três em paralelo,
    // e o tempo passa a ser o da mais lenta.
    const [detalhe, deLocais, deContatos] = await Promise.all([
      pedirAoN8n("detalhe-cadastro", { id: cadastro.id, documento: cadastro.documento }),
      pedirAoN8n("listar-locais", { entidadeId: cadastro.id }),
      pedirAoN8n("listar-contatos", { entidadeId: cadastro.id }),
    ]);

    // Se qualquer uma das três falhar, o cadastro não abre. Abrir sem os
    // endereços que existem seria pior do que não abrir: a tela mostraria o
    // cadastro como se ele não tivesse nenhum, e quem salvasse assim acharia
    // que estava tudo certo.
    if (detalhe && detalhe.ok && (!deLocais || !deLocais.ok || !deContatos || !deContatos.ok)) {
      dados = { ok: false, mensagem: "Não consegui carregar os endereços e contatos. Tente de novo." };
    } else {
      // Remonta o mesmo formato de antes, para o resto da tela não mudar nada.
      dados = detalhe && detalhe.ok
        ? { ...detalhe, locais: deLocais.locais || [], contatos: deContatos.contatos || [] }
        : detalhe;
    }
  } catch (err) {
    caixa.textContent = "Não consegui abrir. O n8n está ligado?";
    return;
  }

  if (!dados || !dados.ok) {
    caixa.textContent = (dados && dados.mensagem) || "Não consegui abrir este cadastro.";
    return;
  }

  caixa.textContent = "";
  caixa.appendChild(montarDetalhe(linha, cadastro, dados, avisoDepois));
  // Só agora o bloco está na tela: montarDetalhe monta tudo solto da página, e
  // ali qualquer altura medida daria zero.
  ajustarAlturasAuto(caixa);
  // Empresas de cada contato: vêm do Cadastro de contatos, que pode ainda não ter chegado.
  mostrarEmpresasDosBlocos(caixa);
}

function montarDetalhe(linha, resumo, dados, avisoDepois) {
  const bloco = modeloDetalhe.content.firstElementChild.cloneNode(true);
  const cadastro = dados.cadastro;

  const campos = {
    documento: bloco.querySelector(".d-documento"),
    razaoSocial: bloco.querySelector(".d-razao"),
    nomeFantasia: bloco.querySelector(".d-fantasia"),
    tipo: bloco.querySelector(".d-tipo"),
    atendidoPor: bloco.querySelector(".d-atendido-por"),
    emails: bloco.querySelector(".d-emails"),
    whatsappCnpj: bloco.querySelector(".d-whatsapp-cnpj"),
    administradora: bloco.querySelector(".d-administradora"),
    empresaSindicos: bloco.querySelector(".d-empresa-sindicos"),
    status: bloco.querySelector(".d-status"),
    observacoes: bloco.querySelector(".d-observacoes"),
  };

  // "Atendido por": o número de cada CNPJ ao lado do nome (vem do banco, não fica no código).
  (dados.empresas || []).forEach((empresa) => {
    const opcao = [...campos.atendidoPor.options].find((o) => o.value === empresa.codigo);
    const digitos = String(empresa.cnpj || "").replace(/\D/g, "");
    if (opcao && digitos.length === 14) opcao.textContent = `${empresa.codigo} — ${formatarCNPJ(digitos)}`;
  });

  // Repõe o que está salvo — serve para abrir e para desistir da edição.
  function preencher() {
    campos.documento.value = formatarDocumento(cadastro.documento);
    campos.razaoSocial.value = cadastro.razaoSocial;
    campos.nomeFantasia.value = cadastro.nomeFantasia;
    campos.tipo.value = cadastro.tipo;
    campos.atendidoPor.value = cadastro.atendidoPor === "CNPJ 2" ? "CNPJ 2" : "CNPJ 1";
    campos.emails.value = cadastro.emails;
    campos.whatsappCnpj.value = formatarTelefone(cadastro.whatsappCnpj);
    campos.administradora.value = cadastro.administradora;
    campos.empresaSindicos.value = cadastro.empresaSindicos || "";
    campos.status.value = cadastro.status || "Ativo";
    campos.observacoes.value = cadastro.observacoes;
    if (camposDeCadastro) camposDeCadastro.forEach((campo) => campo.atualizar());
  }
  // Administradora e Empresa de síndicos: sugestões dos cadastros delas. Na
  // administradora, embaixo, o nome e os e-mails da escolhida (aparecem também
  // fora da edição).
  const camposDeCadastro = [
    ligarCampoDeCadastro(cadastroAdministradoras, campos.administradora, bloco.querySelector(".d-administradora-sugestao"),
      bloco.querySelector(".adm-cliente-info"), bloco.querySelector(".adm-cliente-pergunta")),
    ligarCampoDeCadastro(cadastroSindicaturas, campos.empresaSindicos, bloco.querySelector(".d-empresa-sindicos-sugestao"),
      bloco.querySelector(".sind-cliente-info"), bloco.querySelector(".sind-cliente-pergunta")),
    // E-mails do financeiro: etiquetas + busca (a busca só aparece editando).
    ligarEmailsFinanceiro(campos.emails, bloco.querySelector(".emails-fin")),
  ];
  preencher();

  // Chave "Gera boletos" (18/11/2026): fora da edição de propósito. Pergunta "Tem certeza?" e grava
  // só ela, na hora; o Salvar do cadastro não mexe nela.
  const chaveBoleto = bloco.querySelector(".d-gera-boleto");
  pintarChave(chaveBoleto, cadastro.geraBoleto === true);
  chaveBoleto.closest(".chave-linha").addEventListener("click", async () => {
    if (dialogoBoleto.open) return;
    const ligar = !chaveLigada(chaveBoleto);
    const nome = cadastro.nomeFantasia || cadastro.razaoSocial || "este cliente";
    const resposta = await perguntarBoleto({
      texto: ligar ? `Passar a GERAR boletos para ${nome}?` : `Parar de gerar boletos para ${nome}?`,
      botao: ligar ? "Sim, gerar boletos" : "Sim, não gerar",
      executar: () => pedirAoN8n("gera-boleto", { id: cadastro.id, geraBoleto: ligar ? "sim" : "nao" }),
    });
    if (!resposta) return;
    cadastro.geraBoleto = resposta.geraBoleto === true;
    resumo.geraBoleto = cadastro.geraBoleto;
    pintarChave(chaveBoleto, cadastro.geraBoleto);
    mostrarToast(resposta.mensagem || "Escolha salva.");
  });

  // Chave "Nota fiscal / Apenas recibo" (18/11/2026): mesma lógica da de boletos. O Salvar do
  // cadastro manda o valor guardado aqui, então nunca desfaz a escolha.
  const chaveExigencia = bloco.querySelector(".d-exigencia");
  pintarChave(chaveExigencia, cadastro.exigenciaFiscal !== "Apenas Recibo");
  chaveExigencia.closest(".chave-linha").addEventListener("click", async () => {
    if (dialogoBoleto.open) return;
    const nota = !chaveLigada(chaveExigencia);
    const nome = cadastro.nomeFantasia || cadastro.razaoSocial || "este cliente";
    const resposta = await perguntarBoleto({
      texto: nota ? `Passar ${nome} para NOTA FISCAL?` : `Passar ${nome} para APENAS RECIBO?`,
      botao: nota ? "Sim, nota fiscal" : "Sim, apenas recibo",
      executar: () => pedirAoN8n("exigencia-fiscal", { id: cadastro.id, exigencia: nota ? "nota" : "recibo" }),
    });
    if (!resposta) return;
    cadastro.exigenciaFiscal = resposta.exigenciaFiscal || cadastro.exigenciaFiscal;
    pintarChave(chaveExigencia, cadastro.exigenciaFiscal !== "Apenas Recibo");
    mostrarToast(resposta.mensagem || "Escolha salva.");
  });

  [cadastroAdministradoras, cadastroSindicaturas].forEach((cad, i) => {
    if (!cad.carregadas()) cad.buscar().then(camposDeCadastro[i].atualizar).catch(() => {});
  });

  campos.documento.addEventListener("input", () => {
    const digitos = campos.documento.value.replace(/\D/g, "").slice(0, 14);
    campos.documento.value = digitos.length <= 11 ? formatarCPF(digitos) : formatarCNPJ(digitos);
  });

  const caixaLocais = bloco.querySelector(".d-locais");
  const caixaContatos = bloco.querySelector(".d-contatos");
  // O contato criado por aqui já fica ligado a este cliente na hora (28/11/2026, dono).
  caixaContatos.dataset.clienteId = cadastro.id;
  const botaoNovoLocal = bloco.querySelector(".d-adicionar-local");
  const botaoNovoContato = bloco.querySelector(".d-adicionar-contato");

  // Os códigos que já existem no Airtable. O que sumir desta lista na hora de
  // salvar é o que o usuário removeu — e precisa ser apagado lá também.
  const idsLocaisOriginais = dados.locais.map((local) => local.id);
  const idsContatosOriginais = dados.contatos.map((contato) => contato.id);

  function avisarSeVazio(caixa, seletor, texto) {
    caixa.querySelectorAll(".vazio-leitura").forEach((aviso) => aviso.remove());
    if (caixa.querySelector(seletor)) return;

    const vazio = document.createElement("p");
    vazio.className = "vazio-leitura";
    vazio.textContent = texto;
    caixa.appendChild(vazio);
  }

  function mostrarVazios() {
    avisarSeVazio(caixaLocais, ".local", "Nenhum endereço cadastrado.");
    avisarSeVazio(caixaContatos, ".contato", "Nenhum contato cadastrado.");
  }

  // Repõe endereços e contatos como estão salvos — abrir e desistir usam isto.
  function preencherLigados() {
    caixaLocais.innerHTML = "";
    dados.locais.forEach((local) => adicionarLocal(caixaLocais, false, local));

    caixaContatos.innerHTML = "";
    dados.contatos.forEach((contato) => adicionarContato(caixaContatos, false, contato));

    mostrarVazios();
  }
  preencherLigados();

  botaoNovoLocal.addEventListener("click", () => adicionarLocal(caixaLocais, true));
  botaoNovoContato.addEventListener("click", () => adicionarContato(caixaContatos, true));

  // Ligar/tirar um contato salvo grava na hora e reabre o cadastro para
  // mostrar a lista nova.
  const escolhaContatos = ligarEscolhaDeContatos(bloco, cadastro.id, (mensagem) =>
    abrirLinha(linha, linha.querySelector(".cadastro-detalhe"), resumo, mensagem));

  const botaoSalvar = bloco.querySelector(".acao-salvar");
  const botaoCancelar = bloco.querySelector(".acao-cancelar");
  const botaoExcluir = bloco.querySelector(".acao-excluir");
  const botaoFechar = bloco.querySelector(".acao-fechar");
  const statusBox = bloco.querySelector(".detalhe-status");

  const editaveis = Object.values(campos);

  // Mantém "detalhe-status" na frente: sem ela o elemento perderia o nome pelo
  // qual é encontrado, e passaria a existir só na memória deste bloco.
  function mostrarStatus(tipo, mensagem) {
    statusBox.textContent = mensagem;
    statusBox.className = `detalhe-status status show ${tipo}`;
  }

  function limparStatus() {
    statusBox.textContent = "";
    statusBox.className = "detalhe-status status";
  }

  // Excluir só apaga no segundo clique; qualquer outra ação desarma.
  function desarmarExclusao() {
    botaoExcluir.classList.remove("confirmando");
    botaoExcluir.textContent = "Excluir";
  }

  // `focar`: o campo (ou uma função que o devolve, para campo que só aparece
  // editando) onde o cursor vai; sem ele, a razão social.
  function modoEdicao(ligado, focar) {
    editaveis.forEach((campo) => (campo.disabled = !ligado));
    marcarVaziosNaLeitura(editaveis, !ligado);
    bloco.classList.toggle("editando", ligado);
    bloco.classList.toggle("leitura", !ligado);
    // A pergunta de administradora/sindicatura nova só aparece editando.
    camposDeCadastro.forEach((campo) => campo.atualizar());
    botaoSalvar.classList.toggle("hidden", !ligado);
    botaoCancelar.classList.toggle("hidden", !ligado);
    botaoNovoLocal.classList.toggle("hidden", !ligado);
    botaoNovoContato.classList.toggle("hidden", !ligado);

    travarBlocos(caixaLocais, !ligado);
    travarBlocos(caixaContatos, !ligado);
    // Escolher um contato grava na hora e reabre o cadastro: no meio de uma
    // edição isso jogaria fora o que ainda não foi salvo.
    escolhaContatos.travar(ligado);

    if (ligado) {
      // Sem nenhum endereço ainda, entrar em edição já abre um bloco em branco:
      // senão o botão "+ Adicionar" seria a única pista do que fazer.
      caixaLocais.querySelectorAll(".vazio-leitura").forEach((aviso) => aviso.remove());
      caixaContatos.querySelectorAll(".vazio-leitura").forEach((aviso) => aviso.remove());
      if (!caixaLocais.querySelector(".local")) adicionarLocal(caixaLocais, false);
      if (!caixaContatos.querySelector(".contato")) adicionarContato(caixaContatos, false);
    } else {
      mostrarVazios();
    }

    desarmarExclusao();
    ajustarAlturasAuto(bloco);
    if (ligado) {
      medirTopo();
      bloco.fotoEdicao = fotoDoDetalhe(bloco);
      focarCampo((typeof focar === "function" ? focar() : focar) || campos.razaoSocial);
    }
  }

  // Sem lápis (pedido do dono, 31/10/2026): tocar em qualquer campo, ou no
  // bloco dele, destrava o cadastro e já põe o cursor ali.
  bloco.addEventListener("click", (evento) => {
    if (bloco.classList.contains("editando")) return;
    const alvo = evento.target;
    if (alvo.closest("button, a, .detalhe-acoes, .d-contatos-escolha, .sugestao-lista, .contato-novo-pergunta, .chave-linha")) return;
    const vazio = alvo.closest(".vazio-leitura");
    const zona = vazio ? null : alvo.closest(".moldura, .local, .contato");
    if (!vazio && !zona) return;
    const tocado = zona ? campoNoPonto(zona, alvo, evento.clientX, evento.clientY) : null;
    const caixaVazia = vazio && vazio.parentElement;
    limparStatus();
    modoEdicao(true, () => {
      // Seção sem nada: o bloco em branco que a edição abre ali.
      if (caixaVazia) return caixaVazia.querySelector("input, textarea");
      // E-mails do financeiro: a busca, que só aparece editando.
      if (zona.classList.contains("moldura-emails")) return zona.querySelector(".emails-fin input[type='text']");
      return tocado;
    });
  });

  botaoCancelar.addEventListener("click", () => {
    preencher();
    preencherLigados();
    modoEdicao(false);
    limparStatus();
  });

  botaoFechar.addEventListener("click", () => antesDeSair(() => fecharLinha(linha)));

  botaoSalvar.addEventListener("click", async () => {
    const digitos = campos.documento.value.replace(/\D/g, "");

    if (!campos.razaoSocial.value.trim()) {
      mostrarStatus("error", "A razão social não pode ficar em branco.");
      return;
    }

    if (!documentoValido(digitos)) {
      mostrarStatus("error", "CPF/CNPJ inválido — confira os números.");
      return;
    }

    botaoSalvar.disabled = true;
    mostrarStatus("loading", "Salvando...");

    try {
      const locais = locaisPreenchidos(caixaLocais);
      const contatos = contatosPreenchidos(caixaContatos);
      const locaisAgora = locais.map((local) => local.id).filter(Boolean);
      const contatosAgora = contatos.map((contato) => contato.id).filter(Boolean);

      const resposta = await pedirAoN8n("atualizar-cadastro", {
        id: cadastro.id,
        documento: digitos,
        razaoSocial: campos.razaoSocial.value.trim(),
        nomeFantasia: campos.nomeFantasia.value.trim(),
        tipo: campos.tipo.value,
        exigenciaFiscal: cadastro.exigenciaFiscal,
        atendidoPor: campos.atendidoPor.value,
        emails: campos.emails.value.trim(),
        whatsappCnpj: normalizarTelefone(campos.whatsappCnpj.value),
        administradora: campos.administradora.value.trim(),
        empresaSindicos: campos.empresaSindicos.value.trim(),
        status: campos.status.value,
        observacoes: campos.observacoes.value.trim(),
        locais: JSON.stringify(locais),
        contatos: JSON.stringify(contatos),
        // O que existia antes e sumiu da tela foi removido pelo usuário.
        locaisApagar: idsLocaisOriginais.filter((id) => !locaisAgora.includes(id)).join(","),
        contatosApagar: idsContatosOriginais.filter((id) => !contatosAgora.includes(id)).join(","),
      });

      if (!resposta || !resposta.ok) {
        mostrarStatus("error", (resposta && resposta.mensagem) || "Não consegui salvar.");
        return;
      }

      Object.assign(resumo, {
        documento: digitos,
        razaoSocial: campos.razaoSocial.value.trim(),
        nomeFantasia: campos.nomeFantasia.value.trim(),
        // Para o filtro "Atendido por" da lista valer na hora, sem recarregar.
        atendidoPor: campos.atendidoPor.value,
      });
      atualizarResumo(linha, resumo);
      // Contatos novos, ligados ou tirados agora: sugestões e tela de contatos buscam de novo.
      contatosCarregados = false;
      cadastrosMudaram(); // nome, CNPJ... novos no resto do sistema (a Consulta aberta fica como está)

      // Relê do n8n: é o que traz os códigos dos endereços e contatos recém
      // criados. Sem isso, salvar duas vezes seguidas criaria tudo de novo.
      await abrirLinha(linha, linha.querySelector(".cadastro-detalhe"), resumo,
        resposta.mensagem || "Alterações salvas!");
    } catch (err) {
      mostrarStatus("error", "Não foi possível falar com o n8n.");
    } finally {
      botaoSalvar.disabled = false;
    }
  });

  botaoExcluir.addEventListener("click", async () => {
    if (!botaoExcluir.classList.contains("confirmando")) {
      botaoExcluir.classList.add("confirmando");
      botaoExcluir.textContent = "Confirmar exclusão";

      const n = dados.locais.length;
      // Os contatos não vão junto: só saem deste cliente e continuam no
      // Cadastro de contatos.
      const contatosFicam = dados.contatos.length
        ? " Os contatos continuam no Cadastro de contatos." : "";
      mostrarStatus("error", (n
        ? `Isto apaga o cadastro e mais ${n} endereço${n > 1 ? "s" : ""}.`
        : "Isto apaga o cadastro de vez.") + contatosFicam + " Clique de novo para confirmar.");
      return;
    }

    botaoExcluir.disabled = true;
    mostrarStatus("loading", "Excluindo...");

    try {
      const resposta = await pedirAoN8n("excluir-cadastro", {
        id: cadastro.id,
        locaisIds: dados.locais.map((local) => local.id).join(","),
        contatosIds: dados.contatos.map((contato) => contato.id).join(","),
      });

      if (!resposta || !resposta.ok) {
        mostrarStatus("error", (resposta && resposta.mensagem) || "Não consegui excluir.");
        desarmarExclusao();
        return;
      }

      cadastros = cadastros.filter((item) => item.id !== cadastro.id);
      desenharLista();
      cadastrosMudaram(); // sai também das outras listas (Chamados...)
      mostrarListaStatus("ok", resposta.mensagem || "Cadastro excluído.");
    } catch (err) {
      mostrarStatus("error", "Não foi possível falar com o n8n.");
      desarmarExclusao();
    } finally {
      botaoExcluir.disabled = false;
    }
  });

  // Nasce travado: tocar num campo é que destrava.
  modoEdicao(false);
  // "Atenção:" vem do Asaas (cliente que não pôde ser movido de conta, por exemplo): fica em destaque.
  if (avisoDepois) mostrarStatus(/Atenção:/.test(avisoDepois) ? "error" : "ok", avisoDepois);

  return bloco;
}

buscaInput.addEventListener("input", () => {
  if (listaCarregada) desenharLista();
});

recarregarBotao.addEventListener("click", carregarLista);

// Carrega sozinho na primeira vez que a aba é aberta.
document.querySelector('.subtab[data-subpage="consultar"]').addEventListener("click", () => {
  if (!listaCarregada) carregarLista();
  else desenharLista();
});

abrirSempreNaAba("cadastro", "consultar", () => {
  if (!listaCarregada) carregarLista();
  else desenharLista();
});

// ----- Financeiro -----

const despesaForm = document.getElementById("form-despesa");
const novaDespesaBotao = document.getElementById("nova-despesa");
const cancelarDespesaBotao = document.getElementById("cancelar-despesa");
const salvarDespesaBotao = document.getElementById("salvar-despesa");
const despesaStatusMsg = document.getElementById("despesa-status-msg");
const buscaDespesa = document.getElementById("busca-despesa");
const filtroSituacao = document.getElementById("filtro-situacao");
const filtroMes = document.getElementById("filtro-mes");
const recarregarDespesasBotao = document.getElementById("recarregar-despesas");
const listaDespesasStatus = document.getElementById("lista-despesas-status");
const listaDespesasBox = document.getElementById("lista-despesas");
const modeloDespesa = document.getElementById("modelo-despesa");
const resumoDespesas = document.getElementById("resumo-despesas");
const linhaDataPagamento = document.getElementById("linha-data-pagamento");
const linhaCategoriaOutra = document.getElementById("linha-categoria-outra");
const linhaParcelas = document.getElementById("linha-parcelas");
const parcelasHint = document.getElementById("despesa-parcelas-hint");
const descricaoHint = document.getElementById("despesa-descricao-hint");

const recorrenteForm = document.getElementById("form-recorrente");
const novaRecorrenteBotao = document.getElementById("nova-recorrente");
const cancelarRecorrenteBotao = document.getElementById("cancelar-recorrente");
const salvarRecorrenteBotao = document.getElementById("salvar-recorrente");
const recorrenteStatusMsg = document.getElementById("recorrente-status-msg");
const listaRecorrentesStatus = document.getElementById("lista-recorrentes-status");
const listaRecorrentesBox = document.getElementById("lista-recorrentes");
const modeloRecorrente = document.getElementById("modelo-recorrente");
const linhaRestantes = document.getElementById("linha-restantes");
const linhaRecorrenteCategoriaOutra = document.getElementById("linha-recorrente-categoria-outra");

const modeloBarra = document.getElementById("modelo-barra");
const modeloFatura = document.getElementById("modelo-fatura");
const listaFornecedoresDatalist = document.getElementById("lista-fornecedores");
const listaDescricoesDatalist = document.getElementById("lista-descricoes");
const listaCategoriasDatalist = document.getElementById("lista-categorias");

const despesaCampos = {
  descricao: document.getElementById("despesa-descricao"),
  valor: document.getElementById("despesa-valor"),
  fornecedor: document.getElementById("despesa-fornecedor"),
  vencimento: document.getElementById("despesa-vencimento"),
  categoria: document.getElementById("despesa-categoria"),
  categoriaOutra: document.getElementById("despesa-categoria-outra"),
  forma: document.getElementById("despesa-forma"),
  parcelas: document.getElementById("despesa-parcelas"),
  status: document.getElementById("despesa-status"),
  dataPagamento: document.getElementById("despesa-data-pagamento"),
  observacoes: document.getElementById("despesa-observacoes"),
  servico: document.getElementById("despesa-servico"),
  cartao: document.getElementById("despesa-cartao"),
};

const recorrenteCampos = {
  descricao: document.getElementById("recorrente-descricao"),
  valor: document.getElementById("recorrente-valor"),
  fornecedor: document.getElementById("recorrente-fornecedor"),
  dia: document.getElementById("recorrente-dia"),
  semFim: document.getElementById("recorrente-sem-fim"),
  restantes: document.getElementById("recorrente-restantes"),
  categoria: document.getElementById("recorrente-categoria"),
  categoriaOutra: document.getElementById("recorrente-categoria-outra"),
  forma: document.getElementById("recorrente-forma"),
  observacoes: document.getElementById("recorrente-observacoes"),
};

// As três listas ficam em memória depois do primeiro carregamento: filtrar,
// buscar e montar o resumo não custa nenhuma ida ao n8n.
let despesas = [];
let fornecedores = [];
let recorrentes = [];
let financeiroCarregado = false;

// Guardam o código quando um formulário está editando algo que já existe;
// vazio significa item novo.
let despesaEditando = "";
let recorrenteEditando = "";

// Formas de pagamento que costumam ser parceladas — só nelas o campo de
// quantidade de vezes aparece, para não poluir um PIX à vista.
const FORMAS_PARCELAVEIS = ["Cartão de crédito", "Boleto"];

// ----- Números, datas e dinheiro -----

function dinheiro(valor) {
  return Number(valor || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

// Data vem do Airtable como "2026-09-10"; na tela mostramos "10/09/2026".
function dataBonita(iso) {
  if (!iso) return "";
  const [ano, mes, dia] = String(iso).slice(0, 10).split("-");
  return dia && mes && ano ? `${dia}/${mes}/${ano}` : iso;
}

function hojeISO() {
  const agora = new Date();
  const mes = String(agora.getMonth() + 1).padStart(2, "0");
  const dia = String(agora.getDate()).padStart(2, "0");
  return `${agora.getFullYear()}-${mes}-${dia}`;
}

const NOMES_DOS_MESES = ["jan", "fev", "mar", "abr", "mai", "jun",
  "jul", "ago", "set", "out", "nov", "dez"];

function mesBonito(anoMes) {
  const [ano, mes] = String(anoMes).split("-");
  return `${NOMES_DOS_MESES[Number(mes) - 1] || mes}/${String(ano).slice(2)}`;
}

// Monta uma data escolhendo o dia sem estourar o mês: dia 31 em fevereiro vira
// 28 (ou 29), não 3 de março. Mesma regra que o n8n usa ao gerar as contas.
function diaNoMes(ano, mesIndex, dia) {
  const base = new Date(Date.UTC(ano, mesIndex, 1));
  const ultimo = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  const dd = String(Math.min(Math.max(1, dia), ultimo)).padStart(2, "0");
  const mm = String(base.getUTCMonth() + 1).padStart(2, "0");
  return `${base.getUTCFullYear()}-${mm}-${dd}`;
}

function somaUmMes(iso, diaDoMes) {
  const [ano, mes] = String(iso).slice(0, 10).split("-").map(Number);
  return diaNoMes(ano, mes, diaDoMes);
}

// Vencida é quem tem data no passado E ainda não foi paga.
function despesaVencida(despesa) {
  if (despesa.status === "Pago" || !despesa.vencimento) return false;
  return String(despesa.vencimento).slice(0, 10) < hojeISO();
}

// Tira os acentos que o NFD separa do caractere base (chamados de
// "combinantes"). Feito por CONTA do código do caractere (0x0300-0x036f), não
// por uma faixa escrita com os caracteres em si dentro de uma regex: digitar
// ou colar esse acento cru é fácil de fazer sem querer -- foi exatamente o que
// aconteceu numa correção anterior desta mesma função, que continuou com o
// caractere de verdade apesar do comentário dizer o contrário -- e ele é
// invisível no editor. Comparar números não tem esse risco.
function semAcento(texto) {
  let saida = "";
  for (const ch of String(texto)) {
    const cp = ch.codePointAt(0);
    if (cp < 0x0300 || cp > 0x036f) saida += ch;
  }
  return saida;
}

// Acentuação e pontuação fora, para "Cimento CP-II" e "cimento cp ii" caírem
// no mesmo texto e a gente conseguir avisar que é a mesma coisa escrita de
// outro jeito.
function normalizarTexto(texto) {
  const semAcentos = semAcento(String(texto || "").toLowerCase().normalize("NFD"));
  return semAcentos.replace(/[^a-z0-9]+/g, " ").trim();
}

// O campo de valor se comporta como calculadora: os dígitos entram pela
// direita e o R$, o ponto de milhar e a vírgula aparecem sozinhos.
function mascaraDinheiro(bruto) {
  const digitos = String(bruto).replace(/\D/g, "").slice(0, 11);
  if (!digitos) return "";
  return (Number(digitos) / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function ligarMascaraDinheiro(campo) {
  campo.addEventListener("input", () => {
    campo.value = mascaraDinheiro(campo.value);
    // Cursor sempre no fim: como os dígitos entram pela direita, não existe
    // posição no meio para preservar.
    campo.setSelectionRange(campo.value.length, campo.value.length);
  });
}

function valorDoCampo(campo) {
  const digitos = String(campo.value).replace(/\D/g, "");
  return digitos ? Number(digitos) / 100 : 0;
}

function porValorNoCampo(campo, valor) {
  const centavos = Math.round(Number(valor || 0) * 100);
  campo.value = centavos > 0 ? mascaraDinheiro(String(centavos)) : "";
}

ligarMascaraDinheiro(despesaCampos.valor);
ligarMascaraDinheiro(recorrenteCampos.valor);

// ----- Avisos das duas telas -----

function mostrarDespesaStatus(tipo, mensagem) {
  despesaStatusMsg.textContent = mensagem;
  despesaStatusMsg.className = `status show ${tipo}`;
}

function mostrarListaDespesasStatus(tipo, mensagem) {
  listaDespesasStatus.textContent = mensagem;
  listaDespesasStatus.className = `doc-hint ${tipo}`;
}

function mostrarRecorrenteStatus(tipo, mensagem) {
  recorrenteStatusMsg.textContent = mensagem;
  recorrenteStatusMsg.className = `status show ${tipo}`;
}

function mostrarListaRecorrentesStatus(tipo, mensagem) {
  listaRecorrentesStatus.textContent = mensagem;
  listaRecorrentesStatus.className = `doc-hint ${tipo}`;
}

// ----- Campo de fornecedor (aceita nome ou CNPJ) -----

// Os dois formulários têm o mesmo campo, então a lógica mora aqui uma vez só:
// se o que foi digitado é um CNPJ, busca o nome na Receita; depois confere se
// esse fornecedor já existe para não cadastrar o mesmo duas vezes.
function ligarCampoFornecedor(campo, hint) {
  const estado = { id: "", cnpj: "" };

  function dizer(tipo, texto) {
    hint.textContent = texto;
    hint.className = `doc-hint ${tipo}`;
  }

  function casarComCadastrado() {
    const alvo = normalizarTexto(campo.value);
    if (!alvo) {
      estado.id = "";
      dizer("", "");
      return;
    }

    const achado = fornecedores.find((f) => normalizarTexto(f.nome) === alvo);
    estado.id = achado ? achado.id : "";

    if (achado) {
      // Adota a grafia já salva, para a lista não encher de variações.
      campo.value = achado.nome;
      dizer("", achado.cnpj ? `Já cadastrado · CNPJ ${achado.cnpj}` : "Já cadastrado.");
    } else {
      dizer("", "Fornecedor novo — vou cadastrar junto ao salvar.");
    }
  }

  async function resolver() {
    const texto = campo.value.trim();
    if (!texto) {
      estado.id = "";
      estado.cnpj = "";
      dizer("", "");
      return;
    }

    const digitos = texto.replace(/\D/g, "");
    // Só trata como CNPJ o que é número puro com 14 dígitos: um nome de
    // empresa com número no meio continua sendo nome.
    if (digitos.length === 14 && !/[a-zA-ZÀ-ÿ]/.test(texto)) {
      // Se esse CNPJ já está salvo, nem precisa incomodar a Receita.
      const jaSalvo = fornecedores.find((f) => f.cnpj === digitos);
      if (jaSalvo) {
        campo.value = jaSalvo.nome;
        estado.id = jaSalvo.id;
        estado.cnpj = digitos;
        dizer("", `Já cadastrado · CNPJ ${digitos}`);
        return;
      }

      dizer("", "Procurando na Receita...");
      try {
        const r = await pedirAoN8n("consultar-cnpj", { cnpj: digitos });
        if (r && r.ok && r.achou) {
          campo.value = r.razaoSocial;
          estado.cnpj = digitos;
          casarComCadastrado();
          return;
        }
        dizer("error", (r && (r.aviso || r.mensagem)) || "Não achei este CNPJ. Escreva o nome à mão.");
      } catch (err) {
        dizer("error", "Não consegui falar com o n8n para buscar o CNPJ.");
      }
      return;
    }

    estado.cnpj = "";
    casarComCadastrado();
  }

  campo.addEventListener("change", resolver);
  campo.addEventListener("blur", resolver);

  return {
    limpar() {
      campo.value = "";
      estado.id = "";
      estado.cnpj = "";
      dizer("", "");
    },
    preencher(id, nome) {
      campo.value = nome || "";
      estado.id = id || "";
      estado.cnpj = "";
      dizer("", nome && id ? "Já cadastrado." : "");
    },
    // Garante que o fornecedor digitado existe no Airtable e devolve o código.
    // Cadastra só quando é mesmo novo, então salvar duas despesas do mesmo
    // fornecedor não cria dois registros.
    async garantirId() {
      // Salvar logo depois de digitar pode chegar aqui antes de o campo ter
      // sido resolvido; resolver de novo é barato e evita cadastrar um CNPJ
      // como se fosse o nome da empresa.
      await resolver();

      const nome = campo.value.trim();
      if (!nome) return "";
      if (estado.id) return estado.id;

      const r = await pedirAoN8n("salvar-fornecedor", { nome, cnpj: estado.cnpj });
      if (!r || !r.ok) throw new Error((r && r.mensagem) || "Não consegui salvar o fornecedor.");

      estado.id = r.fornecedor.id;
      if (!fornecedores.some((f) => f.id === estado.id)) {
        fornecedores.push({ id: estado.id, nome: r.fornecedor.nome, cnpj: r.fornecedor.cnpj });
        atualizarListasDeApoio();
      }
      return estado.id;
    },
  };
}

const fornecedorDaDespesa = ligarCampoFornecedor(
  despesaCampos.fornecedor,
  document.getElementById("despesa-fornecedor-hint")
);
const fornecedorDaRecorrente = ligarCampoFornecedor(
  recorrenteCampos.fornecedor,
  document.getElementById("recorrente-fornecedor-hint")
);

// As despesas já chegam com o nome do fornecedor pronto do Airtable, mas as
// contas fixas trazem só o código — o cruzamento é feito aqui, com a lista que
// já está em memória, em vez de custar mais uma ida ao servidor.
function ligarNomesDosFornecedores() {
  const nomePorId = {};
  fornecedores.forEach((f) => (nomePorId[f.id] = f.nome));
  recorrentes.forEach((r) => (r.fornecedor = nomePorId[r.fornecedorId] || ""));
}

// ----- Listas de sugestão (evitam o mesmo dado escrito de vários jeitos) -----

function encherDatalist(datalist, valores) {
  datalist.innerHTML = "";
  valores.forEach((valor) => {
    const opcao = document.createElement("option");
    opcao.value = valor;
    datalist.appendChild(opcao);
  });
}

const CATEGORIAS_FIXAS = ["Material", "Veículo", "Salário", "Aluguel", "Outros"];

function atualizarListasDeApoio() {
  encherDatalist(
    listaFornecedoresDatalist,
    fornecedores.map((f) => f.nome).filter(Boolean).sort((a, b) => a.localeCompare(b, "pt-BR"))
  );

  // Descrições sem o "(1/3)" das parcelas: sugerir "Compra de material (2/3)"
  // não ajudaria ninguém a repetir um lançamento.
  const descricoes = new Set();
  despesas.forEach((d) => descricoes.add(String(d.descricao || "").replace(/\s*\(\d+\/\d+\)\s*$/, "").trim()));
  recorrentes.forEach((r) => descricoes.add(String(r.descricao || "").trim()));
  descricoes.delete("");
  encherDatalist(listaDescricoesDatalist, Array.from(descricoes).sort((a, b) => a.localeCompare(b, "pt-BR")));

  // Categorias digitadas à mão em "Outros" viram sugestão nas próximas vezes.
  const categorias = new Set();
  despesas.forEach((d) => categorias.add(String(d.categoria || "").trim()));
  recorrentes.forEach((r) => categorias.add(String(r.categoria || "").trim()));
  CATEGORIAS_FIXAS.forEach((c) => categorias.delete(c));
  categorias.delete("");
  encherDatalist(listaCategoriasDatalist, Array.from(categorias).sort((a, b) => a.localeCompare(b, "pt-BR")));
}

// Avisa quando o que está sendo digitado é a mesma coisa que já existe escrita
// de outro jeito. Só avisa — quem decide se é o mesmo item é você, porque
// "Cimento" e "Cimento CP-II" podem ser produtos diferentes de verdade.
function conferirDescricaoParecida(campo, hint) {
  const digitado = campo.value.trim();
  const alvo = normalizarTexto(digitado);
  if (!alvo || alvo.length < 3) {
    hint.textContent = "";
    return;
  }

  const anteriores = new Set();
  despesas.forEach((d) => anteriores.add(String(d.descricao || "").replace(/\s*\(\d+\/\d+\)\s*$/, "").trim()));
  recorrentes.forEach((r) => anteriores.add(String(r.descricao || "").trim()));

  const parecida = Array.from(anteriores).find(
    (texto) => texto && texto !== digitado && normalizarTexto(texto) === alvo
  );

  hint.className = "doc-hint";
  hint.textContent = parecida ? `Você já lançou isto como "${parecida}".` : "";
}

despesaCampos.descricao.addEventListener("blur", () =>
  conferirDescricaoParecida(despesaCampos.descricao, descricaoHint)
);

// ----- Formulário de despesa -----

// Data do pagamento só faz sentido quando a despesa está paga.
function ajustarLinhaDataPagamento() {
  const pago = despesaCampos.status.value === "Pago";
  linhaDataPagamento.classList.toggle("hidden", !pago);
  if (pago && !despesaCampos.dataPagamento.value) {
    despesaCampos.dataPagamento.value = hojeISO();
  }
}

function ajustarCategoriaOutra(select, linha, campoTexto) {
  const outros = select.value === "Outros";
  linha.classList.toggle("hidden", !outros);
  if (!outros) campoTexto.value = "";
}

// Parcelamento só aparece nas formas em que ele existe, e some ao editar: cada
// parcela já é uma conta própria, então mudar o número de vezes depois teria
// que remexer em todas as outras.
function ajustarLinhaParcelas() {
  const podeParcelar =
    FORMAS_PARCELAVEIS.includes(despesaCampos.forma.value) && !despesaEditando;
  linhaParcelas.classList.toggle("hidden", !podeParcelar);
  if (!podeParcelar) {
    despesaCampos.parcelas.value = "1";
    parcelasHint.textContent = "";
    return;
  }
  mostrarContaDasParcelas();
}

function mostrarContaDasParcelas() {
  const vezes = Math.max(1, Math.min(60, Number(despesaCampos.parcelas.value) || 1));
  const total = valorDoCampo(despesaCampos.valor);

  if (vezes <= 1 || total <= 0) {
    parcelasHint.textContent = "";
    return;
  }

  // Mesma divisão em centavos que o n8n faz, para a tela mostrar exatamente o
  // que vai ser salvo.
  const centavos = Math.round(total * 100);
  const base = Math.floor(centavos / vezes);
  const ultima = base + (centavos - base * vezes);
  const primeira = dataBonita(despesaCampos.vencimento.value);

  parcelasHint.className = "doc-hint";
  parcelasHint.textContent =
    base === ultima
      ? `${vezes}x de ${dinheiro(base / 100)}${primeira ? `, a partir de ${primeira}` : ""}.`
      : `${vezes - 1}x de ${dinheiro(base / 100)} + ${dinheiro(ultima / 100)}` +
        `${primeira ? `, a partir de ${primeira}` : ""}.`;
}

despesaCampos.status.addEventListener("change", ajustarLinhaDataPagamento);
despesaCampos.categoria.addEventListener("change", () =>
  ajustarCategoriaOutra(despesaCampos.categoria, linhaCategoriaOutra, despesaCampos.categoriaOutra)
);
despesaCampos.forma.addEventListener("change", ajustarLinhaParcelas);
despesaCampos.forma.addEventListener("change", ajustarLinhaCartao);
// A data também muda em qual fatura a compra cai.
despesaCampos.vencimento.addEventListener("change", mostrarFaturaDaCompra);
despesaCampos.parcelas.addEventListener("input", mostrarContaDasParcelas);
despesaCampos.valor.addEventListener("input", mostrarContaDasParcelas);
despesaCampos.vencimento.addEventListener("change", mostrarContaDasParcelas);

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

function limparFormDespesa() {
  tirarContaDoForm(despesaForm, listaDespesasBox);
  despesaEditando = "";
  Object.values(despesaCampos).forEach((campo) => {
    if (campo.type !== "checkbox") campo.value = "";
  });
  fornecedorDaDespesa.limpar();
  despesaCampos.categoria.value = "Outros";
  despesaCampos.status.value = "Pendente";
  despesaCampos.forma.value = "";
  despesaCampos.servico.value = "";
  despesaCampos.cartao.value = "";
  despesaCampos.parcelas.value = "1";
  descricaoHint.textContent = "";
  ajustarLinhaDataPagamento();
  ajustarCategoriaOutra(despesaCampos.categoria, linhaCategoriaOutra, despesaCampos.categoriaOutra);
  ajustarLinhaParcelas();
  ajustarLinhaCartao();
  despesaStatusMsg.className = "status";
  salvarDespesaBotao.textContent = "Salvar despesa";
}

function abrirFormDespesa(despesa) {
  limparFormDespesa();

  if (despesa) {
    despesaEditando = despesa.id;
    despesaCampos.descricao.value = despesa.descricao || "";
    porValorNoCampo(despesaCampos.valor, despesa.valor);
    fornecedorDaDespesa.preencher(despesa.fornecedorId, despesa.fornecedor);
    despesaCampos.vencimento.value = String(despesa.vencimento || "").slice(0, 10);
    despesaCampos.forma.value = despesa.formaPagamento || "";
    despesaCampos.status.value = despesa.status || "Pendente";
    despesaCampos.dataPagamento.value = String(despesa.dataPagamento || "").slice(0, 10);
    despesaCampos.observacoes.value = despesa.observacoes || "";
    despesaCampos.servico.value = despesa.servicoId || "";
    despesaCampos.cartao.value = despesa.cartaoId || "";

    // Categoria fora da lista fixa entrou como texto livre; devolve o campo
    // "Outros" preenchido, para editar sem perder o que foi escrito.
    const categoria = despesa.categoria || "Outros";
    if (CATEGORIAS_FIXAS.includes(categoria)) {
      despesaCampos.categoria.value = categoria;
    } else {
      despesaCampos.categoria.value = "Outros";
      despesaCampos.categoriaOutra.value = categoria;
    }

    ajustarLinhaDataPagamento();
    ajustarCategoriaOutra(despesaCampos.categoria, linhaCategoriaOutra, despesaCampos.categoriaOutra);
    ajustarLinhaParcelas();
    ajustarLinhaCartao();
    salvarDespesaBotao.textContent = "Salvar alterações";
  }

  despesaForm.classList.remove("hidden");
  novaDespesaBotao.classList.add("hidden");
  despesaCampos.descricao.focus();
  despesaForm.fotoAbertura = fotoDoForm(despesaForm);
}

function fecharFormDespesa() {
  despesaForm.classList.add("hidden");
  novaDespesaBotao.classList.remove("hidden");
  limparFormDespesa();
}

novaDespesaBotao.addEventListener("click", () => abrirFormDespesa(null));
cancelarDespesaBotao.addEventListener("click", fecharFormDespesa);

function categoriaEscolhida(select, campoTexto) {
  return select.value === "Outros" && campoTexto.value.trim()
    ? campoTexto.value.trim()
    : select.value;
}

despesaForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!despesaCampos.descricao.value.trim()) {
    mostrarDespesaStatus("error", "Escreva uma descrição para a despesa.");
    return;
  }

  const valor = valorDoCampo(despesaCampos.valor);
  if (valor <= 0) {
    mostrarDespesaStatus("error", "Informe um valor maior que zero.");
    return;
  }

  const vezes = linhaParcelas.classList.contains("hidden")
    ? 1
    : Math.max(1, Math.min(60, Number(despesaCampos.parcelas.value) || 1));

  if (vezes > 1 && !despesaCampos.vencimento.value) {
    mostrarDespesaStatus("error", "Para parcelar, informe a data da primeira parcela.");
    return;
  }

  salvarDespesaBotao.disabled = true;
  mostrarDespesaStatus("loading", "Salvando...");

  try {
    const fornecedorId = await fornecedorDaDespesa.garantirId();

    const corpo = {
      descricao: despesaCampos.descricao.value.trim(),
      valor: String(valor),
      fornecedorId,
      vencimento: despesaCampos.vencimento.value,
      status: despesaCampos.status.value,
      categoria: categoriaEscolhida(despesaCampos.categoria, despesaCampos.categoriaOutra),
      formaPagamento: despesaCampos.forma.value,
      dataPagamento: despesaCampos.dataPagamento.value,
      observacoes: despesaCampos.observacoes.value.trim(),
      servicoId: despesaCampos.servico.value,
      cartaoId: despesaCampos.cartao.value,
    };
    if (despesaEditando) corpo.id = despesaEditando;
    else corpo.parcelas = String(vezes);

    const resposta = await pedirAoN8n(
      despesaEditando ? "atualizar-despesa" : "salvar-despesa",
      corpo
    );

    if (!resposta || !resposta.ok) {
      throw new Error((resposta && resposta.mensagem) || "Não consegui salvar.");
    }

    fecharFormDespesa();
    await recarregarDespesas();
    mostrarListaDespesasStatus("ok", resposta.mensagem || "Despesa salva!");
  } catch (err) {
    mostrarDespesaStatus("error", err.message || "Não foi possível falar com o n8n.");
  } finally {
    salvarDespesaBotao.disabled = false;
  }
});

// ----- Lista de despesas -----

function atualizarResumoDespesas() {
  const emAberto = despesas.filter((d) => d.status !== "Pago");
  const totalAberto = emAberto.reduce((soma, d) => soma + Number(d.valor || 0), 0);
  const totalVencidas = emAberto
    .filter(despesaVencida)
    .reduce((soma, d) => soma + Number(d.valor || 0), 0);

  // "Pago no mês" olha a data do pagamento, não a do vencimento: o que importa
  // aqui é quanto de dinheiro saiu neste mês.
  const mesAtual = hojeISO().slice(0, 7);
  const totalPago = despesas
    .filter((d) => d.status === "Pago" && String(d.dataPagamento || "").slice(0, 7) === mesAtual)
    .reduce((soma, d) => soma + Number(d.valor || 0), 0);

  document.getElementById("resumo-aberto").textContent = dinheiro(totalAberto);
  document.getElementById("resumo-vencidas").textContent = dinheiro(totalVencidas);
  document.getElementById("resumo-pago").textContent = dinheiro(totalPago);
  resumoDespesas.classList.toggle("hidden", despesas.length === 0);
}

// O filtro de mês só oferece meses que existem na lista, para não virar um
// menu quilométrico de datas vazias.
function atualizarFiltroDeMeses() {
  const escolhido = filtroMes.value;
  const meses = Array.from(
    new Set(despesas.map((d) => String(d.vencimento || "").slice(0, 7)).filter(Boolean))
  ).sort();

  filtroMes.innerHTML = '<option value="">Qualquer mês</option>';
  meses.forEach((mes) => {
    const opcao = document.createElement("option");
    opcao.value = mes;
    opcao.textContent = mesBonito(mes);
    filtroMes.appendChild(opcao);
  });

  filtroMes.value = meses.includes(escolhido) ? escolhido : "";
}

function despesaPassaNosFiltros(despesa, termo) {
  if (termo && !`${despesa.descricao} ${despesa.fornecedor} ${despesa.categoria}`
    .toLowerCase().includes(termo)) {
    return false;
  }

  if (filtroMes.value && String(despesa.vencimento || "").slice(0, 7) !== filtroMes.value) {
    return false;
  }

  const situacao = filtroSituacao.value;
  if (situacao === "abertas") return despesa.status !== "Pago";
  if (situacao === "vencidas") return despesaVencida(despesa);
  if (situacao === "pagas") return despesa.status === "Pago";
  return true;
}

function desenharDespesas() {
  const termo = buscaDespesa.value.trim().toLowerCase();
  const visiveis = despesas.filter((d) => despesaPassaNosFiltros(d, termo));

  listaDespesasBox.innerHTML = "";
  atualizarResumoDespesas();

  if (!despesas.length) {
    mostrarListaDespesasStatus("neutral", "Nenhuma despesa ainda.");
    return;
  }

  if (!visiveis.length) {
    mostrarListaDespesasStatus("neutral", "Nenhuma conta com esses filtros.");
    return;
  }

  const soma = visiveis.reduce((total, d) => total + Number(d.valor || 0), 0);
  mostrarListaDespesasStatus(
    "neutral",
    `${visiveis.length} de ${despesas.length} · ${dinheiro(soma)}`
  );

  visiveis.forEach((despesa) => listaDespesasBox.appendChild(montarLinhaDespesa(despesa)));
}

function montarLinhaDespesa(despesa) {
  const linha = modeloDespesa.content.firstElementChild.cloneNode(true);
  const vencida = despesaVencida(despesa);
  const paga = despesa.status === "Pago";

  linha.classList.toggle("paga", paga);
  linha.classList.toggle("vencida", vencida);

  linha.querySelector(".despesa-descricao").textContent = despesa.descricao || "(sem descrição)";
  linha.querySelector(".despesa-valor").textContent = dinheiro(despesa.valor);

  const partes = [];
  if (despesa.vencimento) {
    // "Vence" só faz sentido no futuro: data no passado é "venceu", mesmo que
    // a despesa já tenha sido paga.
    const passou = String(despesa.vencimento).slice(0, 10) < hojeISO();
    partes.push((passou ? "Venceu em " : "Vence em ") + dataBonita(despesa.vencimento));
  }
  if (paga) partes.push("Pago" + (despesa.dataPagamento ? " em " + dataBonita(despesa.dataPagamento) : ""));
  if (despesa.fornecedor) partes.push(despesa.fornecedor);
  if (despesa.categoria) partes.push(despesa.categoria);
  if (despesa.formaPagamento) partes.push(despesa.formaPagamento);
  if (despesa.recorrenteId) partes.push("conta fixa");
  linha.querySelector(".despesa-extra").textContent = partes.join(" · ");

  const acoes = linha.querySelector(".despesa-acoes");
  const botaoPagar = linha.querySelector(".despesa-pagar");
  const botaoExcluir = linha.querySelector(".despesa-excluir");
  const botaoExcluirGrupo = linha.querySelector(".despesa-excluir-grupo");

  // Despesa já paga não precisa do botão de pagar.
  botaoPagar.classList.toggle("hidden", paga);

  // Parcelas irmãs: dá para apagar a compra inteira sem caçar uma por uma.
  const irmas = despesa.grupo ? despesas.filter((d) => d.grupo === despesa.grupo) : [];
  botaoExcluirGrupo.classList.toggle("hidden", irmas.length < 2);
  if (irmas.length >= 2) {
    botaoExcluirGrupo.textContent = `Excluir as ${irmas.length} parcelas`;
  }

  linha.querySelector(".despesa-resumo").addEventListener("click", () => {
    desarmarConfirmacao(botaoExcluir, "Excluir");
    abrirContaNoForm(despesaForm, linha, acoes, () => abrirFormDespesa(despesa));
  });

  botaoPagar.addEventListener("click", async () => {
    botaoPagar.disabled = true;
    mostrarListaDespesasStatus("neutral", "Salvando...");
    try {
      const resposta = await pedirAoN8n("atualizar-despesa", {
        id: despesa.id,
        descricao: despesa.descricao,
        valor: String(despesa.valor),
        fornecedorId: despesa.fornecedorId || "",
        vencimento: despesa.vencimento || "",
        status: "Pago",
        categoria: despesa.categoria || "Outros",
        formaPagamento: despesa.formaPagamento || "",
        dataPagamento: hojeISO(),
        observacoes: despesa.observacoes || "",
      });

      if (!resposta || !resposta.ok) {
        mostrarListaDespesasStatus("error", (resposta && resposta.mensagem) || "Não consegui salvar.");
        return;
      }
      // Paga pelo atalho no alto do formulário: o formulário mostrava ela ainda em aberto.
      if (despesaEditando === despesa.id) fecharFormDespesa();
      await recarregarDespesas();
      mostrarListaDespesasStatus("ok", "Marcada como paga.");
    } catch (err) {
      mostrarListaDespesasStatus("error", "Não foi possível falar com o n8n.");
    } finally {
      botaoPagar.disabled = false;
    }
  });

  ligarExclusao(botaoExcluir, "Excluir", "Confirmar exclusão", async () =>
    excluirDespesas([despesa.id], "Despesa excluída.")
  );

  ligarExclusao(
    botaoExcluirGrupo,
    botaoExcluirGrupo.textContent,
    "Confirmar: apagar todas",
    async () => excluirDespesas(irmas.map((d) => d.id), "Parcelas excluídas.")
  );

  return linha;
}

// O primeiro toque avisa, o segundo confirma — mesmo padrão do resto do app,
// em vez do alerta do navegador.
function ligarExclusao(botao, textoNormal, textoConfirmar, acao) {
  botao.addEventListener("click", async () => {
    if (!botao.classList.contains("confirmando")) {
      botao.classList.add("confirmando");
      botao.textContent = textoConfirmar;
      return;
    }

    botao.disabled = true;
    try {
      await acao();
    } finally {
      botao.disabled = false;
      desarmarConfirmacao(botao, textoNormal);
    }
  });
}

function desarmarConfirmacao(botao, textoNormal) {
  if (!botao) return;
  botao.classList.remove("confirmando");
  if (textoNormal) botao.textContent = textoNormal;
}

async function excluirDespesas(ids, mensagemOk) {
  try {
    const resposta = await pedirAoN8n("excluir-despesa", { ids: ids.join(",") });
    if (!resposta || !resposta.ok) {
      mostrarListaDespesasStatus("error", (resposta && resposta.mensagem) || "Não consegui excluir.");
      return;
    }
    // Excluída pelo atalho no alto do formulário: não sobra formulário de uma conta que sumiu.
    if (ids.includes(despesaEditando)) fecharFormDespesa();
    despesas = despesas.filter((d) => !ids.includes(d.id));
    atualizarFiltroDeMeses();
    atualizarListasDeApoio();
    desenharDespesas();
    desenharPainel();
    mostrarListaDespesasStatus("ok", mensagemOk);
  } catch (err) {
    mostrarListaDespesasStatus("error", "Não foi possível falar com o n8n.");
  }
}

// ----- Contas fixas -----

function ajustarLinhaRestantes() {
  linhaRestantes.classList.toggle("hidden", recorrenteCampos.semFim.checked);
}

recorrenteCampos.semFim.addEventListener("change", ajustarLinhaRestantes);
recorrenteCampos.categoria.addEventListener("change", () =>
  ajustarCategoriaOutra(
    recorrenteCampos.categoria,
    linhaRecorrenteCategoriaOutra,
    recorrenteCampos.categoriaOutra
  )
);

function limparFormRecorrente() {
  tirarContaDoForm(recorrenteForm, listaRecorrentesBox);
  recorrenteEditando = "";
  recorrenteCampos.descricao.value = "";
  recorrenteCampos.valor.value = "";
  recorrenteCampos.observacoes.value = "";
  recorrenteCampos.categoriaOutra.value = "";
  recorrenteCampos.dia.value = "10";
  recorrenteCampos.restantes.value = "12";
  recorrenteCampos.semFim.checked = false;
  recorrenteCampos.categoria.value = "Aluguel";
  recorrenteCampos.forma.value = "";
  fornecedorDaRecorrente.limpar();
  ajustarLinhaRestantes();
  ajustarCategoriaOutra(
    recorrenteCampos.categoria,
    linhaRecorrenteCategoriaOutra,
    recorrenteCampos.categoriaOutra
  );
  recorrenteStatusMsg.className = "status";
  salvarRecorrenteBotao.textContent = "Salvar conta fixa";
}

function abrirFormRecorrente(recorrente) {
  limparFormRecorrente();

  if (recorrente) {
    recorrenteEditando = recorrente.id;
    recorrenteCampos.descricao.value = recorrente.descricao || "";
    porValorNoCampo(recorrenteCampos.valor, recorrente.valor);
    fornecedorDaRecorrente.preencher(recorrente.fornecedorId, recorrente.fornecedor);
    recorrenteCampos.dia.value = String(recorrente.diaDoMes || 1);
    recorrenteCampos.semFim.checked = Boolean(recorrente.semFim);
    recorrenteCampos.restantes.value = String(recorrente.restantes || 1);
    recorrenteCampos.forma.value = recorrente.formaPagamento || "";
    recorrenteCampos.observacoes.value = recorrente.observacoes || "";

    const categoria = recorrente.categoria || "Outros";
    if (CATEGORIAS_FIXAS.includes(categoria)) {
      recorrenteCampos.categoria.value = categoria;
    } else {
      recorrenteCampos.categoria.value = "Outros";
      recorrenteCampos.categoriaOutra.value = categoria;
    }

    ajustarLinhaRestantes();
    ajustarCategoriaOutra(
      recorrenteCampos.categoria,
      linhaRecorrenteCategoriaOutra,
      recorrenteCampos.categoriaOutra
    );
    salvarRecorrenteBotao.textContent = "Salvar alterações";
  }

  recorrenteForm.classList.remove("hidden");
  novaRecorrenteBotao.classList.add("hidden");
  recorrenteCampos.descricao.focus();
  recorrenteForm.fotoAbertura = fotoDoForm(recorrenteForm);
}

function fecharFormRecorrente() {
  recorrenteForm.classList.add("hidden");
  novaRecorrenteBotao.classList.remove("hidden");
  limparFormRecorrente();
}

novaRecorrenteBotao.addEventListener("click", () => abrirFormRecorrente(null));
cancelarRecorrenteBotao.addEventListener("click", fecharFormRecorrente);

recorrenteForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!recorrenteCampos.descricao.value.trim()) {
    mostrarRecorrenteStatus("error", "Escreva uma descrição para a conta fixa.");
    return;
  }

  const valor = valorDoCampo(recorrenteCampos.valor);
  if (valor <= 0) {
    mostrarRecorrenteStatus("error", "Informe um valor maior que zero.");
    return;
  }

  salvarRecorrenteBotao.disabled = true;
  mostrarRecorrenteStatus("loading", "Salvando...");

  try {
    const fornecedorId = await fornecedorDaRecorrente.garantirId();

    const corpo = {
      descricao: recorrenteCampos.descricao.value.trim(),
      valor: String(valor),
      fornecedorId,
      diaDoMes: String(Math.max(1, Math.min(31, Number(recorrenteCampos.dia.value) || 1))),
      semFim: recorrenteCampos.semFim.checked ? "sim" : "",
      restantes: recorrenteCampos.semFim.checked ? "" : String(recorrenteCampos.restantes.value || ""),
      categoria: categoriaEscolhida(recorrenteCampos.categoria, recorrenteCampos.categoriaOutra),
      formaPagamento: recorrenteCampos.forma.value,
      observacoes: recorrenteCampos.observacoes.value.trim(),
    };
    if (recorrenteEditando) corpo.id = recorrenteEditando;

    const resposta = await pedirAoN8n("salvar-recorrente", corpo);
    if (!resposta || !resposta.ok) {
      throw new Error((resposta && resposta.mensagem) || "Não consegui salvar.");
    }

    fecharFormRecorrente();
    await recarregarFinanceiro();
    mostrarListaRecorrentesStatus("ok", resposta.mensagem || "Conta fixa salva!");
  } catch (err) {
    mostrarRecorrenteStatus("error", err.message || "Não foi possível falar com o n8n.");
  } finally {
    salvarRecorrenteBotao.disabled = false;
  }
});

function desenharRecorrentes() {
  listaRecorrentesBox.innerHTML = "";

  if (!recorrentes.length) {
    mostrarListaRecorrentesStatus("neutral", "Nenhuma conta fixa cadastrada.");
    return;
  }

  const ativas = recorrentes.filter((r) => r.ativo);
  const porMes = ativas.reduce((soma, r) => soma + Number(r.valor || 0), 0);
  mostrarListaRecorrentesStatus(
    "neutral",
    `${ativas.length} ativa${ativas.length === 1 ? "" : "s"} · ${dinheiro(porMes)} por mês`
  );

  // Ativas primeiro: as encerradas ficam no fim só como histórico.
  const ordenadas = [...recorrentes].sort((a, b) => Number(b.ativo) - Number(a.ativo));
  ordenadas.forEach((r) => listaRecorrentesBox.appendChild(montarLinhaRecorrente(r)));
}

function montarLinhaRecorrente(recorrente) {
  const linha = modeloRecorrente.content.firstElementChild.cloneNode(true);
  linha.classList.toggle("paga", !recorrente.ativo);

  linha.querySelector(".despesa-descricao").textContent = recorrente.descricao || "(sem descrição)";
  linha.querySelector(".despesa-valor").textContent = dinheiro(recorrente.valor) + "/mês";

  const partes = [`todo dia ${recorrente.diaDoMes}`];
  if (!recorrente.ativo) partes.push("encerrada");
  else if (recorrente.semFim) partes.push("sem data para acabar");
  else partes.push(`faltam ${recorrente.restantes}`);
  if (recorrente.ativo && recorrente.proximaGeracao) {
    partes.push("próxima em " + dataBonita(recorrente.proximaGeracao));
  }
  if (recorrente.fornecedor) partes.push(recorrente.fornecedor);
  if (recorrente.formaPagamento) partes.push(recorrente.formaPagamento);
  linha.querySelector(".despesa-extra").textContent = partes.join(" · ");

  const acoes = linha.querySelector(".despesa-acoes");
  const botaoEncerrar = linha.querySelector(".recorrente-encerrar");
  const botaoExcluir = linha.querySelector(".recorrente-excluir");

  // Encerrar uma que já está encerrada não faria nada.
  botaoEncerrar.classList.toggle("hidden", !recorrente.ativo);

  linha.querySelector(".despesa-resumo").addEventListener("click", () => {
    desarmarConfirmacao(botaoExcluir, "Excluir");
    desarmarConfirmacao(botaoEncerrar, "Encerrar");
    abrirContaNoForm(recorrenteForm, linha, acoes, () => abrirFormRecorrente(recorrente));
  });

  // Encerrar guarda o histórico das contas que já saíram; excluir apaga a
  // regra de vez, para quando foi cadastro errado.
  ligarExclusao(botaoEncerrar, "Encerrar", "Confirmar: parar de gerar", async () =>
    mexerNaRecorrente(recorrente.id, "")
  );
  ligarExclusao(botaoExcluir, "Excluir", "Confirmar exclusão", async () =>
    mexerNaRecorrente(recorrente.id, "sim")
  );

  return linha;
}

async function mexerNaRecorrente(id, apagarDeVez) {
  try {
    const resposta = await pedirAoN8n("excluir-recorrente", { id, apagarDeVez });
    if (!resposta || !resposta.ok) {
      mostrarListaRecorrentesStatus("error", (resposta && resposta.mensagem) || "Não consegui alterar.");
      return;
    }
    // Encerrada/excluída pelo atalho no alto do formulário: ele mostrava a regra como era.
    if (recorrenteEditando === id) fecharFormRecorrente();
    await recarregarFinanceiro();
    mostrarListaRecorrentesStatus("ok", resposta.mensagem);
  } catch (err) {
    mostrarListaRecorrentesStatus("error", "Não foi possível falar com o n8n.");
  }
}

// ----- Resumo -----

function proximosMeses(quantos) {
  const meses = [];
  let ano = Number(hojeISO().slice(0, 4));
  let mes = Number(hojeISO().slice(5, 7));
  for (let i = 0; i < quantos; i += 1) {
    meses.push(`${ano}-${String(mes).padStart(2, "0")}`);
    mes += 1;
    if (mes > 12) {
      mes = 1;
      ano += 1;
    }
  }
  return meses;
}

// Junta o que já está lançado e em aberto com o que as contas fixas ainda vão
// gerar. Não conta duas vezes porque "próxima geração" sempre aponta para a
// primeira conta que ainda não foi lançada.
function somarPor(chave) {
  const soma = {};
  despesas
    .filter((d) => d.status !== "Pago")
    .forEach((d) => {
      const rotulo = String(d[chave] || "").trim();
      if (!rotulo) return;
      soma[rotulo] = (soma[rotulo] || 0) + Number(d.valor || 0);
    });

  return Object.entries(soma)
    .map(([rotulo, valor]) => ({ rotulo, valor }))
    .sort((a, b) => b.valor - a.valor);
}

function desenharBarras(container, itens) {
  container.innerHTML = "";
  const maior = itens.reduce((m, i) => Math.max(m, i.valor), 0);

  itens.forEach((item) => {
    const linha = modeloBarra.content.firstElementChild.cloneNode(true);
    linha.querySelector(".barra-rotulo").textContent = item.rotulo;
    linha.querySelector(".barra-valor").textContent = dinheiro(item.valor);
    // Barra proporcional ao maior valor da lista: o que importa aqui é
    // comparar entre si, não com um teto fixo.
    linha.querySelector(".barra-cheia").style.width =
      maior > 0 ? `${Math.round((item.valor / maior) * 100)}%` : "0%";
    container.appendChild(linha);
  });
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
      desenharPainel();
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

// ----- Financeiro: ajustes do painel -----

const ajustesForm = document.getElementById("form-ajustes");
const ajustesStatusMsg = document.getElementById("ajustes-status-msg");
const linhaMei = document.getElementById("linha-mei");
const linhaSimples = document.getElementById("linha-simples");

const ajustesCampos = {
  saldoInicial: document.getElementById("aj-saldo-inicial"),
  dataSaldo: document.getElementById("aj-data-saldo"),
  reserva: document.getElementById("aj-reserva"),
  giro: document.getElementById("aj-giro"),
  regime: document.getElementById("aj-regime"),
  das: document.getElementById("aj-das"),
  teto: document.getElementById("aj-teto"),
  aliquota: document.getElementById("aj-aliquota"),
  folha: document.getElementById("aj-folha"),
  provisiona: document.getElementById("aj-provisiona"),
  socio1Nome: document.getElementById("aj-socio1-nome"),
  socio1Pct: document.getElementById("aj-socio1-pct"),
  socio2Nome: document.getElementById("aj-socio2-nome"),
  socio2Pct: document.getElementById("aj-socio2-pct"),
};

// O que sobra das duas fatias fica com a empresa. Mostrar a conta enquanto
// se digita evita passar de 100% sem perceber.
function mostrarFatiaDaEmpresa() {
  const porcento = (campo) => Number(String(campo.value).replace(",", ".")) || 0;
  const usado = porcento(ajustesCampos.socio1Pct) + porcento(ajustesCampos.socio2Pct);
  const alvo = document.getElementById("aj-empresa-fatia");
  const comVirgula = (n) => n.toFixed(2).replace(".", ",");

  if (usado > 100) {
    alvo.className = "doc-hint error";
    alvo.textContent = "As duas fatias somam " + comVirgula(usado)
      + "% — passa de 100%. Não sobraria nada para a empresa.";
    return;
  }

  alvo.className = "doc-hint";
  alvo.textContent = "Fica com a empresa: " + comVirgula(100 - usado)
    + "% do lucro de cada serviço.";
}

[ajustesCampos.socio1Pct, ajustesCampos.socio2Pct].forEach((campo) =>
  campo.addEventListener("input", mostrarFatiaDaEmpresa)
);

// Uma linha só na tabela; guardo o código para o salvar alterar em vez de criar.
let configFin = null;

["saldoInicial", "reserva", "giro", "das", "teto", "folha"].forEach((nome) =>
  ligarMascaraDinheiro(ajustesCampos[nome])
);

// Regime muda o que faz sentido perguntar: MEI paga valor fixo, Simples paga
// porcentagem do que fatura.
function ajustarCamposDoRegime() {
  const regime = ajustesCampos.regime.value;
  linhaMei.classList.toggle("hidden", regime !== "MEI");
  linhaSimples.classList.toggle("hidden", regime !== "Simples Nacional");
}

ajustesCampos.regime.addEventListener("change", ajustarCamposDoRegime);

// Custo fixo real = as contas fixas ativas. Seis meses disso é a régua mais
// usada para reserva de emergência.
document.getElementById("sugerir-reserva").addEventListener("click", () => {
  const porMes = recorrentes
    .filter((r) => r.ativo)
    .reduce((s, r) => s + Number(r.valor || 0), 0);

  if (porMes <= 0) {
    mostrarAjustesStatus("error", "Cadastre suas contas fixas primeiro, na aba Contas fixas.");
    return;
  }

  porValorNoCampo(ajustesCampos.reserva, porMes * 6);
  mostrarAjustesStatus("ok",
    `Sugeri 6 meses do seu custo fixo (${dinheiro(porMes)} por mês). Ajuste se quiser.`);
});

function mostrarAjustesStatus(tipo, mensagem) {
  ajustesStatusMsg.textContent = mensagem;
  ajustesStatusMsg.className = `status show ${tipo}`;
}

function preencherAjustes() {
  if (!configFin) return;
  porValorNoCampo(ajustesCampos.saldoInicial, configFin.saldoInicial);
  ajustesCampos.dataSaldo.value = String(configFin.dataSaldoInicial || "").slice(0, 10);
  porValorNoCampo(ajustesCampos.reserva, configFin.reservaMeta);
  porValorNoCampo(ajustesCampos.giro, configFin.giroMeta);
  ajustesCampos.regime.value = configFin.regime || "MEI";
  porValorNoCampo(ajustesCampos.das, configFin.impostoFixoMensal);
  porValorNoCampo(ajustesCampos.teto, configFin.tetoAnual);
  ajustesCampos.aliquota.value = configFin.aliquotaImposto
    ? String(configFin.aliquotaImposto).replace(".", ",")
    : "";
  porValorNoCampo(ajustesCampos.folha, configFin.folhaMensal);
  ajustesCampos.provisiona.checked = Boolean(configFin.provisionaDecimoFerias);
  ajustesCampos.socio1Nome.value = configFin.socio1Nome || "";
  ajustesCampos.socio2Nome.value = configFin.socio2Nome || "";
  // 33.3333 vira "33,3333": vírgula é como o brasileiro lê.
  const comVirgula = (n) => Number(n || 0).toFixed(4).replace(".", ",");
  ajustesCampos.socio1Pct.value = comVirgula(configFin.socio1Percentual);
  ajustesCampos.socio2Pct.value = comVirgula(configFin.socio2Percentual);
  ajustarCamposDoRegime();
  mostrarFatiaDaEmpresa();
}

ajustesForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const salvar = document.getElementById("salvar-ajustes");
  salvar.disabled = true;
  mostrarAjustesStatus("loading", "Salvando...");

  try {
    const resposta = await pedirAoN8n("salvar-config", {
      id: (configFin && configFin.id) || "",
      saldoInicial: String(valorDoCampo(ajustesCampos.saldoInicial)),
      dataSaldoInicial: ajustesCampos.dataSaldo.value,
      reservaMeta: String(valorDoCampo(ajustesCampos.reserva)),
      giroMeta: String(valorDoCampo(ajustesCampos.giro)),
      regime: ajustesCampos.regime.value,
      impostoFixoMensal: String(valorDoCampo(ajustesCampos.das)),
      tetoAnual: String(valorDoCampo(ajustesCampos.teto)),
      aliquotaImposto: ajustesCampos.aliquota.value.replace(",", ".") || "0",
      folhaMensal: String(valorDoCampo(ajustesCampos.folha)),
      provisionaDecimoFerias: ajustesCampos.provisiona.checked ? "sim" : "",
      socio1Nome: ajustesCampos.socio1Nome.value.trim(),
      socio2Nome: ajustesCampos.socio2Nome.value.trim(),
      socio1Percentual: ajustesCampos.socio1Pct.value.replace(",", ".") || "0",
      socio2Percentual: ajustesCampos.socio2Pct.value.replace(",", ".") || "0",
    });

    if (!resposta || !resposta.ok) {
      throw new Error((resposta && resposta.mensagem) || "Não consegui salvar.");
    }

    const lido = await pedirAoN8n("listar-config", {});
    if (lido && lido.ok) configFin = lido.config;
    preencherAjustes();
    desenharDivisao();
    desenharPainel();
    mostrarAjustesStatus("ok", "Ajustes salvos! O painel já está usando eles.");
  } catch (err) {
    mostrarAjustesStatus("error", err.message || "Não foi possível falar com o n8n.");
  } finally {
    salvar.disabled = false;
  }
});

// ----- Financeiro: o painel -----

let conferencias = [];

// Saldo em caixa: o ponto de partida informado nos Ajustes, mais tudo que foi
// recebido depois, menos tudo que foi pago depois. É o item 1 da lista.
function saldoEmCaixa() {
  if (!configFin) return 0;
  const desde = String(configFin.dataSaldoInicial || "").slice(0, 10);
  if (!desde) return 0;

  const entrou = recebimentos
    .filter((r) => r.status === "Recebido" && String(r.dataRecebimento || "").slice(0, 10) >= desde)
    .reduce((s, r) => s + Number(r.valor || 0), 0);

  const saiu = despesas
    .filter((d) => d.status === "Pago" && String(d.dataPagamento || "").slice(0, 10) >= desde)
    .reduce((s, d) => s + Number(d.valor || 0), 0);

  // A parte que os sócios tiraram também saiu da conta. Sem contar isto, o
  // saldo mostraria dinheiro que já não está lá.
  const tirado = retiradas
    .filter((r) => String(r.data || "").slice(0, 10) >= desde)
    .reduce((s, r) => s + Number(r.valor || 0), 0);

  return Number(configFin.saldoInicial || 0) + entrou - saiu - tirado;
}

// MEI paga um boleto fixo por mês. No Simples, a fatia sai de cada recebimento,
// então acompanha o faturamento do mês sozinha.
function impostosProvisionados() {
  if (!configFin) return 0;

  if (configFin.regime === "Simples Nacional") {
    const mes = hojeISO().slice(0, 7);
    const faturado = recebimentos
      .filter((r) => r.status === "Recebido" && String(r.dataRecebimento || "").slice(0, 7) === mes)
      .reduce((s, r) => s + Number(r.valor || 0), 0);
    return faturado * (Number(configFin.aliquotaImposto || 0) / 100);
  }

  return Number(configFin.impostoFixoMensal || 0);
}

// Com funcionário registrado, além do salário do mês há o 13º e as férias
// crescendo por baixo: 1/12 de um salário e 1/12 de um salário e um terço.
function folhaProvisionada() {
  if (!configFin) return 0;
  const base = Number(configFin.folhaMensal || 0);
  return configFin.provisionaDecimoFerias ? base * (1 + (1 + 4 / 3) / 12) : base;
}

function faturamentoDoAno() {
  const ano = hojeISO().slice(0, 4);
  return recebimentos
    .filter((r) => r.status === "Recebido" && String(r.dataRecebimento || "").slice(0, 4) === ano)
    .reduce((s, r) => s + Number(r.valor || 0), 0);
}

// O que ainda vai sair em cada mês: o que está lançado e em aberto, mais o que
// as contas fixas ainda vão gerar. Atrasado entra no mês corrente, que é quando
// precisa ser pago.
function saidasPorMes(meses) {
  const total = {};
  meses.forEach((m) => (total[m] = 0));
  const primeiro = meses[0];
  const ultimo = meses[meses.length - 1];

  despesas.forEach((d) => {
    if (d.status === "Pago") return;
    const mes = String(d.vencimento || "").slice(0, 7);
    const alvo = mes && mes in total ? mes : mes && mes > ultimo ? null : primeiro;
    if (alvo) total[alvo] += Number(d.valor || 0);
  });

  recorrentes.forEach((r) => {
    if (!r.ativo || !r.proximaGeracao) return;
    let data = String(r.proximaGeracao).slice(0, 10);
    let restam = r.semFim ? Infinity : Number(r.restantes || 0);
    let voltas = 0;

    while (data.slice(0, 7) <= ultimo && restam > 0 && voltas < 120) {
      const mes = data.slice(0, 7);
      if (mes in total) total[mes] += Number(r.valor || 0);
      restam -= 1;
      voltas += 1;
      data = somaUmMes(data, r.diaDoMes);
    }
  });

  return total;
}

// Mesma ideia do lado das entradas, sem contas fixas: recebimento só entra
// quando existe de verdade.
function entradasPorMes(meses) {
  const total = {};
  meses.forEach((m) => (total[m] = 0));
  const primeiro = meses[0];
  const ultimo = meses[meses.length - 1];

  recebimentos.forEach((r) => {
    if (r.status !== "Pendente") return;
    const mes = String(r.vencimento || "").slice(0, 7);
    const alvo = mes && mes in total ? mes : mes && mes > ultimo ? null : primeiro;
    if (alvo) total[alvo] += Number(r.valor || 0);
  });

  return total;
}

// Fluxo de caixa: o que de fato aconteceu, e não o previsto.
function fluxoRealizado(quantosMeses) {
  const meses = [];
  let ano = Number(hojeISO().slice(0, 4));
  let mes = Number(hojeISO().slice(5, 7));
  for (let i = 0; i < quantosMeses; i += 1) {
    meses.unshift(`${ano}-${String(mes).padStart(2, "0")}`);
    mes -= 1;
    if (mes < 1) {
      mes = 12;
      ano -= 1;
    }
  }

  return meses.map((m) => {
    const entrou = recebimentos
      .filter((r) => r.status === "Recebido" && String(r.dataRecebimento || "").slice(0, 7) === m)
      .reduce((s, r) => s + Number(r.valor || 0), 0);
    const saiu = despesas
      .filter((d) => d.status === "Pago" && String(d.dataPagamento || "").slice(0, 7) === m)
      .reduce((s, d) => s + Number(d.valor || 0), 0);
    // As retiradas entram no "saiu" porque saem da conta como qualquer outra
    // despesa — o que esta tabela mostra é movimento de dinheiro, não lucro.
    const tirado = retiradas
      .filter((r) => String(r.data || "").slice(0, 7) === m)
      .reduce((s, r) => s + Number(r.valor || 0), 0);
    return { mes: m, entrou, saiu: saiu + tirado };
  });
}

function desenharPainel() {
  painelDesenhar(); // o painel do Início mostra as contas a pagar: acompanha toda mudança do Financeiro
  const configurado = Boolean(configFin && configFin.dataSaldoInicial);
  document.getElementById("painel-configurar").classList.toggle("hidden", configurado);
  document.getElementById("painel-conteudo").classList.toggle("hidden", !configurado);
  document.getElementById("painel-status").textContent = "";
  if (!configurado) return;

  desenharFaturas();

  // --- itens 1, 2, 3, 6 e 7: quanto tem e quanto já tem dono ---
  const saldo = saldoEmCaixa();
  const impostos = impostosProvisionados();
  const folha = folhaProvisionada();
  const reserva = Number(configFin.reservaMeta || 0);
  const giro = Number(configFin.giroMeta || 0);
  const livre = saldo - impostos - folha - reserva - giro;

  document.getElementById("p-saldo").textContent = dinheiro(saldo);
  document.getElementById("p-impostos").textContent = dinheiro(impostos);
  document.getElementById("p-folha").textContent = dinheiro(folha);
  document.getElementById("p-reserva").textContent = dinheiro(reserva);
  document.getElementById("p-giro").textContent = dinheiro(giro);

  const caixaLivre = document.getElementById("p-livre");
  caixaLivre.textContent = dinheiro(livre);
  caixaLivre.classList.toggle("valor-negativo", livre < 0);
  caixaLivre.classList.toggle("valor-positivo", livre >= 0);

  document.getElementById("p-impostos-nota").textContent =
    configFin.regime === "Simples Nacional"
      ? ` (${configFin.aliquotaImposto}% do que entrou este mês)`
      : " (DAS do mês)";

  // Guardar o suficiente para os imprevistos é meta, não obrigação — vale dizer
  // o quanto já foi alcançado em vez de só mostrar o número cheio.
  const custoFixo = recorrentes.filter((r) => r.ativo)
    .reduce((s, r) => s + Number(r.valor || 0), 0);
  document.getElementById("p-reserva-nota").textContent =
    custoFixo > 0 && reserva > 0
      ? ` (${(reserva / custoFixo).toFixed(1)} meses de custo fixo)`
      : "";

  const aviso = document.getElementById("p-livre-aviso");
  if (livre < 0) {
    aviso.className = "doc-hint error";
    aviso.textContent = "O caixa não cobre o que já tem destino. Reveja as metas de reserva e giro, ou segure gastos.";
  } else if (saldo > 0 && livre < saldo * 0.1) {
    aviso.className = "doc-hint aviso";
    aviso.textContent = "Sobra pouco livre. Quase tudo que está na conta já tem dono.";
  } else {
    aviso.className = "doc-hint ok";
    aviso.textContent = "Este é o dinheiro que dá para usar sem mexer no que já tem destino.";
  }

  // --- itens 4 e 5 ---
  const aReceber = recebimentos.filter((r) => r.status === "Pendente");
  const aPagar = despesas.filter((d) => d.status !== "Pago");
  const totalReceber = aReceber.reduce((s, r) => s + Number(r.valor || 0), 0);
  const totalPagar = aPagar.reduce((s, d) => s + Number(d.valor || 0), 0);
  const atrasadasReceber = aReceber.filter(receitaAtrasada).length;
  const vencidasPagar = aPagar.filter(despesaVencida).length;

  document.getElementById("p-receber").textContent = dinheiro(totalReceber);
  document.getElementById("p-pagar").textContent = dinheiro(totalPagar);
  document.getElementById("p-receber-atraso").textContent =
    atrasadasReceber ? `${atrasadasReceber} atrasada${atrasadasReceber > 1 ? "s" : ""}` : "em dia";
  document.getElementById("p-pagar-atraso").textContent =
    vencidasPagar ? `${vencidasPagar} vencida${vencidasPagar > 1 ? "s" : ""}` : "em dia";

  const mesAtual = hojeISO().slice(0, 7);
  const doMes = fluxoRealizado(1)[0];
  const sobrouNoMes = doMes.entrou - doMes.saiu;
  const caixaMes = document.getElementById("p-mes");
  caixaMes.textContent = dinheiro(sobrouNoMes);
  caixaMes.classList.toggle("valor-negativo", sobrouNoMes < 0);
  caixaMes.classList.toggle("valor-positivo", sobrouNoMes > 0);
  document.getElementById("p-mes-nota").textContent =
    `entrou ${dinheiro(doMes.entrou)} · saiu ${dinheiro(doMes.saiu)}`;

  // --- item 11: onde o dinheiro acaba, se acabar ---
  const meses = proximosMeses(6);
  const entradas = entradasPorMes(meses);
  const saidas = saidasPorMes(meses);
  const corpoPrevisao = document.getElementById("p-previsao");
  corpoPrevisao.innerHTML = "";

  let acumulado = saldo;
  let primeiroMesNegativo = "";
  meses.forEach((m) => {
    acumulado += entradas[m] - saidas[m];
    if (acumulado < 0 && !primeiroMesNegativo) primeiroMesNegativo = mesBonito(m);

    const tr = document.createElement("tr");
    if (acumulado < 0) tr.className = "linha-negativa";
    [
      mesBonito(m) + (m === mesAtual ? " (agora)" : ""),
      dinheiro(entradas[m]),
      dinheiro(saidas[m]),
      dinheiro(acumulado),
    ].forEach((texto, i) => {
      const td = document.createElement("td");
      td.textContent = texto;
      if (i === 3) td.className = acumulado < 0 ? "valor-negativo" : "valor-positivo";
      tr.appendChild(td);
    });
    corpoPrevisao.appendChild(tr);
  });

  // --- item 8 ---
  const corpoFluxo = document.getElementById("p-fluxo");
  corpoFluxo.innerHTML = "";
  fluxoRealizado(6).forEach((f) => {
    const resultado = f.entrou - f.saiu;
    const tr = document.createElement("tr");
    [mesBonito(f.mes), dinheiro(f.entrou), dinheiro(f.saiu), dinheiro(resultado)]
      .forEach((texto, i) => {
        const td = document.createElement("td");
        td.textContent = texto;
        if (i === 3) td.className = resultado < 0 ? "valor-negativo" : "valor-positivo";
        tr.appendChild(td);
      });
    corpoFluxo.appendChild(tr);
  });

  // --- item 6, parte MEI: o limite do ano ---
  const teto = Number(configFin.tetoAnual || 0);
  const blocoTeto = document.getElementById("p-teto-bloco");
  const mostrarTeto = configFin.regime === "MEI" && teto > 0;
  blocoTeto.classList.toggle("hidden", !mostrarTeto);

  if (mostrarTeto) {
    const faturado = faturamentoDoAno();
    const usado = Math.min(100, Math.round((faturado / teto) * 100));
    document.getElementById("p-teto-ano").textContent = hojeISO().slice(0, 4);
    document.getElementById("p-teto-barra").style.width = `${usado}%`;
    document.getElementById("p-teto-valor").textContent = `${dinheiro(faturado)} de ${dinheiro(teto)}`;

    const notaTeto = document.getElementById("p-teto-nota");
    if (faturado > teto) {
      notaTeto.className = "doc-hint error";
      notaTeto.textContent = "Você passou do limite. Procure seu contador: isso obriga a migrar de regime e cobra imposto para trás.";
    } else if (usado >= 80) {
      notaTeto.className = "doc-hint aviso";
      notaTeto.textContent = `Já usou ${usado}% do limite. Vale conversar com o contador antes de fechar mais serviço este ano.`;
    } else {
      notaTeto.className = "doc-hint";
      notaTeto.textContent = `Usou ${usado}% do limite deste ano.`;
    }
  }

  // --- item 9 ---
  const ultima = conferencias[0];
  const textoConferencia = document.getElementById("p-conferencia");
  if (!ultima) {
    textoConferencia.className = "doc-hint";
    textoConferencia.textContent = "Você ainda não conferiu com o banco. Vale fazer de vez em quando para achar o que não foi lançado.";
  } else {
    const diferente = Math.abs(Number(ultima.diferenca || 0)) >= 0.01;
    textoConferencia.className = diferente ? "doc-hint aviso" : "doc-hint ok";
    // O sinal já está na palavra "a mais"/"a menos". Mostrar o número negativo
    // junto viraria "tinha menos R$ 150,00 a menos".
    textoConferencia.textContent = diferente
      ? `Última em ${dataBonita(ultima.data)}: o banco tinha ${dinheiro(Math.abs(Number(ultima.diferenca)))} ${
          Number(ultima.diferenca) > 0 ? "a mais" : "a menos"
        } que o sistema.`
      : `Última em ${dataBonita(ultima.data)}: bateu certinho.`;
  }

  // --- o que veio da antiga aba Resumo ---
  desenharBarras(document.getElementById("grafico-categorias"), somarPor("categoria"));
  const porFornecedor = somarPor("fornecedor").slice(0, 8);
  document.getElementById("sem-fornecedores").classList.toggle("hidden", porFornecedor.length > 0);
  desenharBarras(document.getElementById("grafico-fornecedores"), porFornecedor);
}

// ----- Conferência com o banco (item 9) -----

const conferenciaForm = document.getElementById("form-conferencia");
const conferenciaStatusMsg = document.getElementById("conferencia-status-msg");
const conferenciaInformado = document.getElementById("conf-informado");

ligarMascaraDinheiro(conferenciaInformado);

document.getElementById("abrir-conferencia").addEventListener("click", () => {
  document.getElementById("conf-calculado").textContent = dinheiro(saldoEmCaixa());
  conferenciaInformado.value = "";
  document.getElementById("conf-observacoes").value = "";
  conferenciaStatusMsg.className = "status";
  conferenciaForm.classList.remove("hidden");
  document.getElementById("abrir-conferencia").classList.add("hidden");
  conferenciaInformado.focus();
});

document.getElementById("cancelar-conferencia").addEventListener("click", () => {
  conferenciaForm.classList.add("hidden");
  document.getElementById("abrir-conferencia").classList.remove("hidden");
});

conferenciaForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const informado = valorDoCampo(conferenciaInformado);
  if (informado <= 0) {
    conferenciaStatusMsg.textContent = "Informe o saldo que o banco mostra.";
    conferenciaStatusMsg.className = "status show error";
    return;
  }

  const botao = document.getElementById("salvar-conferencia");
  botao.disabled = true;
  conferenciaStatusMsg.textContent = "Salvando...";
  conferenciaStatusMsg.className = "status show loading";

  try {
    const calculado = saldoEmCaixa();
    const resposta = await pedirAoN8n("salvar-conferencia", {
      data: hojeISO(),
      informado: String(informado),
      calculado: String(calculado),
      observacoes: document.getElementById("conf-observacoes").value.trim(),
    });

    if (!resposta || !resposta.ok) {
      throw new Error((resposta && resposta.mensagem) || "Não consegui registrar.");
    }

    const lidas = await pedirAoN8n("listar-conferencias", {});
    if (lidas && lidas.ok) conferencias = lidas.conferencias || [];

    conferenciaForm.classList.add("hidden");
    document.getElementById("abrir-conferencia").classList.remove("hidden");
    desenharPainel();
  } catch (err) {
    conferenciaStatusMsg.textContent = err.message || "Não foi possível falar com o n8n.";
    conferenciaStatusMsg.className = "status show error";
  } finally {
    botao.disabled = false;
  }
});

// ----- Financeiro: divisão do lucro entre os sócios e a empresa -----

// O lucro de cada serviço é o que o cliente pagou menos o material. Cada sócio
// tem uma fatia; o que sobra fica com a empresa. O direito de cada um é sempre
// CALCULADO, nunca gravado — assim corrigir um serviço corrige a divisão junto.

const retiradaForm = document.getElementById("form-retirada");
const listaRetiradasBox = document.getElementById("lista-retiradas");
const listaRetiradasStatus = document.getElementById("lista-retiradas-status");
const modeloRetirada = document.getElementById("modelo-retirada");
const modeloSocio = document.getElementById("modelo-socio");
const retiradaStatusMsg = document.getElementById("retirada-status-msg");
const retiradaValor = document.getElementById("ret-valor");
const retiradaSocio = document.getElementById("ret-socio");

let retiradas = [];

ligarMascaraDinheiro(retiradaValor);

// Quantos dias à frente ainda contam como "conta que não pode esperar".
const DIAS_DE_COMPROMISSO = 30;

function somaDias(iso, dias) {
  const [ano, mes, dia] = String(iso).slice(0, 10).split("-").map(Number);
  const d = new Date(Date.UTC(ano, mes - 1, dia + dias));
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${d.getUTCFullYear()}-${mm}-${dd}`;
}

function socios() {
  if (!configFin) return [];
  return [
    { nome: configFin.socio1Nome || "Sócio 1", fatia: Number(configFin.socio1Percentual || 0) / 100 },
    { nome: configFin.socio2Nome || "Sócio 2", fatia: Number(configFin.socio2Percentual || 0) / 100 },
  ].filter((s) => s.fatia > 0);
}

function fatiaDaEmpresa() {
  return Math.max(0, 1 - socios().reduce((s, x) => s + x.fatia, 0));
}

// Material do serviço = o que foi digitado nele mais as compras amarradas a ele.
// São dois caminhos de propósito: o valor rápido para o que não virou despesa,
// e o vínculo para a compra que foi lançada em "A pagar".
function materialDoServico(servico) {
  const vinculado = despesas
    .filter((d) => d.servicoId === servico.id)
    .reduce((s, d) => s + Number(d.valor || 0), 0);
  return Number(servico.materialValor || 0) + vinculado;
}

function lucroDoServico(servico) {
  return Number(servico.valor || 0) - materialDoServico(servico);
}

// Só serviço recebido entra na divisão: não se reparte dinheiro que não entrou.
function servicosRecebidos() {
  return recebimentos.filter((r) => r.status === "Recebido");
}

function direitoAcumulado() {
  const lista = socios();
  const porSocio = lista.map(() => 0);
  let empresa = 0;

  servicosRecebidos().forEach((servico) => {
    const lucro = lucroDoServico(servico);
    lista.forEach((s, i) => (porSocio[i] += lucro * s.fatia));
    empresa += lucro * fatiaDaEmpresa();
  });

  return {
    socios: lista.map((s, i) => ({ ...s, direito: porSocio[i] })),
    empresa,
  };
}

function jaRetiradoPor(nome) {
  return retiradas
    .filter((r) => normalizarTexto(r.socio) === normalizarTexto(nome))
    .reduce((s, r) => s + Number(r.valor || 0), 0);
}

// Contas que não podem esperar: o que já venceu, o que vence nos próximos 30
// dias, e o imposto e a folha do mês. É o piso que o caixa precisa segurar.
function compromissosProximos() {
  const limite = somaDias(hojeISO(), DIAS_DE_COMPROMISSO);
  const contas = despesas
    .filter((d) => d.status !== "Pago")
    .filter((d) => !d.vencimento || String(d.vencimento).slice(0, 10) <= limite)
    .reduce((s, d) => s + Number(d.valor || 0), 0);
  return contas + impostosProvisionados() + folhaProvisionada();
}

// Quanto dá para tirar sem deixar conta descoberta. Nunca negativo: quando o
// caixa já não cobre os compromissos, a resposta é simplesmente zero.
function podeTirarAgora() {
  return Math.max(0, saldoEmCaixa() - compromissosProximos());
}

// ----- Registrar retirada -----

document.getElementById("abrir-retirada").addEventListener("click", () => {
  const lista = direitoAcumulado().socios;
  retiradaSocio.innerHTML = "";
  lista.forEach((s) => {
    const opcao = document.createElement("option");
    opcao.value = s.nome;
    opcao.textContent = s.nome;
    retiradaSocio.appendChild(opcao);
  });

  retiradaValor.value = "";
  document.getElementById("ret-data").value = hojeISO();
  document.getElementById("ret-observacoes").value = "";
  retiradaStatusMsg.className = "status";
  atualizarDicaDaRetirada();

  retiradaForm.classList.remove("hidden");
  document.getElementById("abrir-retirada").classList.add("hidden");
});

document.getElementById("cancelar-retirada").addEventListener("click", () => {
  retiradaForm.classList.add("hidden");
  document.getElementById("abrir-retirada").classList.remove("hidden");
});

// Avisa antes de gravar, sem impedir: o dono pode ter motivo para tirar mesmo
// assim, e quem decide isso é ele.
function atualizarDicaDaRetirada() {
  const hint = document.getElementById("ret-valor-hint");
  const escolhido = direitoAcumulado().socios.find((s) => s.nome === retiradaSocio.value);
  if (!escolhido) {
    hint.textContent = "";
    return;
  }

  const aRetirar = escolhido.direito - jaRetiradoPor(escolhido.nome);
  const valor = valorDoCampo(retiradaValor);
  const aguenta = podeTirarAgora();

  if (valor <= 0) {
    hint.className = "doc-hint";
    hint.textContent = `${escolhido.nome} tem ${dinheiro(aRetirar)} a retirar. O caixa aguenta ${dinheiro(aguenta)}.`;
    return;
  }

  if (valor > aguenta) {
    hint.className = "doc-hint error";
    hint.textContent = `Isso passa em ${dinheiro(valor - aguenta)} do que o caixa aguenta. Vai faltar para as contas dos próximos 30 dias.`;
    return;
  }

  if (valor > aRetirar) {
    hint.className = "doc-hint aviso";
    hint.textContent = `Passa em ${dinheiro(valor - aRetirar)} do que ${escolhido.nome} tem direito — vira adiantamento.`;
    return;
  }

  hint.className = "doc-hint ok";
  hint.textContent = `Depois disso sobram ${dinheiro(aRetirar - valor)} a retirar, e o caixa fica com ${dinheiro(aguenta - valor)} de folga.`;
}

retiradaValor.addEventListener("input", atualizarDicaDaRetirada);
retiradaSocio.addEventListener("change", atualizarDicaDaRetirada);

retiradaForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const valor = valorDoCampo(retiradaValor);
  if (valor <= 0) {
    retiradaStatusMsg.textContent = "Informe um valor maior que zero.";
    retiradaStatusMsg.className = "status show error";
    return;
  }

  const botao = document.getElementById("salvar-retirada");
  botao.disabled = true;
  retiradaStatusMsg.textContent = "Salvando...";
  retiradaStatusMsg.className = "status show loading";

  try {
    const resposta = await pedirAoN8n("salvar-retirada", {
      data: document.getElementById("ret-data").value || hojeISO(),
      socio: retiradaSocio.value,
      valor: String(valor),
      observacoes: document.getElementById("ret-observacoes").value.trim(),
    });

    if (!resposta || !resposta.ok) {
      throw new Error((resposta && resposta.mensagem) || "Não consegui registrar.");
    }

    retiradaForm.classList.add("hidden");
    document.getElementById("abrir-retirada").classList.remove("hidden");
    await recarregarRetiradas();
  } catch (err) {
    retiradaStatusMsg.textContent = err.message || "Não foi possível falar com o n8n.";
    retiradaStatusMsg.className = "status show error";
  } finally {
    botao.disabled = false;
  }
});

async function recarregarRetiradas() {
  const resposta = await pedirAoN8n("listar-retiradas", {});
  if (resposta && resposta.ok) retiradas = resposta.retiradas || [];
  desenharDivisao();
  // Retirada é dinheiro saindo do caixa: o saldo e a previsão mudam junto.
  desenharPainel();
}

// ----- Desenhar a tela -----

function desenharDivisao() {
  const temServico = servicosRecebidos().length > 0;
  document.getElementById("divisao-vazio").classList.toggle("hidden", temServico);
  document.getElementById("divisao-conteudo").classList.toggle("hidden", !temServico);
  if (!temServico) return;

  const { socios: lista, empresa } = direitoAcumulado();

  // --- um cartão por sócio ---
  const caixaSocios = document.getElementById("divisao-socios");
  caixaSocios.innerHTML = "";
  let totalAretirar = 0;

  lista.forEach((s) => {
    const retirado = jaRetiradoPor(s.nome);
    const aRetirar = s.direito - retirado;
    totalAretirar += Math.max(0, aRetirar);

    const cartao = modeloSocio.content.firstElementChild.cloneNode(true);
    cartao.querySelector(".socio-nome").textContent =
      `${s.nome} · ${(s.fatia * 100).toFixed(2).replace(".", ",")}% do lucro`;
    cartao.querySelector(".socio-direito").textContent = dinheiro(s.direito);
    cartao.querySelector(".socio-retirado").textContent = dinheiro(retirado);

    const alvo = cartao.querySelector(".socio-a-retirar");
    alvo.textContent = dinheiro(aRetirar);
    // Negativo aqui quer dizer que já tirou mais do que rendeu — adiantamento.
    alvo.classList.toggle("valor-negativo", aRetirar < 0);
    alvo.classList.toggle("valor-positivo", aRetirar > 0);

    caixaSocios.appendChild(cartao);
  });

  // --- quanto o caixa aguenta pagar disso agora ---
  const aguenta = podeTirarAgora();
  const caixaAguenta = document.getElementById("d-pode-tirar");
  caixaAguenta.textContent = dinheiro(aguenta);
  caixaAguenta.classList.toggle("valor-negativo", aguenta <= 0);
  caixaAguenta.classList.toggle("valor-positivo", aguenta > 0);

  const nota = document.getElementById("d-pode-tirar-nota");
  const compromissos = compromissosProximos();
  if (aguenta <= 0) {
    nota.className = "doc-hint error";
    nota.textContent = `O caixa tem ${dinheiro(saldoEmCaixa())} e ${dinheiro(compromissos)} de contas nos próximos ${DIAS_DE_COMPROMISSO} dias. Tirar agora deixa conta descoberta.`;
  } else if (aguenta < totalAretirar) {
    nota.className = "doc-hint aviso";
    nota.textContent = `Há ${dinheiro(totalAretirar)} a retirar no total, mas só ${dinheiro(aguenta)} sobra depois das contas dos próximos ${DIAS_DE_COMPROMISSO} dias. O resto fica para quando entrar mais dinheiro.`;
  } else {
    nota.className = "doc-hint ok";
    nota.textContent = `Já descontadas as contas dos próximos ${DIAS_DE_COMPROMISSO} dias, o imposto e a folha.`;
  }

  // --- a parte da empresa: onde o buraco aparece ---
  // Contas pagas que não são material de serviço são o que o terço da empresa
  // precisa cobrir. Se não cobre, a empresa encolhe mesmo com serviço dando lucro.
  const gastouEmpresa = despesas
    .filter((d) => d.status === "Pago" && !d.servicoId)
    .reduce((s, d) => s + Number(d.valor || 0), 0);
  const sobrouEmpresa = empresa - gastouEmpresa;

  document.getElementById("d-empresa-coube").textContent = dinheiro(empresa);
  document.getElementById("d-empresa-gastou").textContent = dinheiro(gastouEmpresa);
  const alvoEmpresa = document.getElementById("d-empresa-sobrou");
  alvoEmpresa.textContent = dinheiro(sobrouEmpresa);
  alvoEmpresa.classList.toggle("valor-negativo", sobrouEmpresa < 0);
  alvoEmpresa.classList.toggle("valor-positivo", sobrouEmpresa >= 0);

  const notaEmpresa = document.getElementById("d-empresa-nota");
  if (sobrouEmpresa < 0) {
    notaEmpresa.className = "doc-hint error";
    notaEmpresa.textContent = `A fatia da empresa não cobriu as contas dela em ${dinheiro(-sobrouEmpresa)}. A diferença saiu do caixa — é por isso que sobra menos do que parece.`;
  } else {
    notaEmpresa.className = "doc-hint ok";
    notaEmpresa.textContent = "A fatia da empresa está cobrindo as contas dela.";
  }

  // --- lucro serviço a serviço ---
  const corpo = document.getElementById("d-servicos");
  corpo.innerHTML = "";
  const porSocio = lista.length ? lista[0].fatia : 0;

  servicosRecebidos().forEach((servico) => {
    const material = materialDoServico(servico);
    const lucro = lucroDoServico(servico);
    const tr = document.createElement("tr");
    if (lucro < 0) tr.className = "linha-negativa";

    [
      servico.descricao || "(sem descrição)",
      dinheiro(servico.valor),
      dinheiro(material),
      dinheiro(lucro),
      dinheiro(lucro * porSocio),
    ].forEach((texto, i) => {
      const td = document.createElement("td");
      td.textContent = texto;
      if (i === 3) td.className = lucro < 0 ? "valor-negativo" : "valor-positivo";
      tr.appendChild(td);
    });
    corpo.appendChild(tr);
  });

  desenharRetiradas();
}

function desenharRetiradas() {
  listaRetiradasBox.innerHTML = "";

  if (!retiradas.length) {
    listaRetiradasStatus.className = "doc-hint neutral";
    listaRetiradasStatus.textContent = "Nenhuma retirada registrada ainda.";
    return;
  }

  const total = retiradas.reduce((s, r) => s + Number(r.valor || 0), 0);
  listaRetiradasStatus.className = "doc-hint neutral";
  listaRetiradasStatus.textContent = `${retiradas.length} retirada${retiradas.length > 1 ? "s" : ""} · ${dinheiro(total)}`;

  retiradas.forEach((r) => listaRetiradasBox.appendChild(montarLinhaRetirada(r)));
}

function montarLinhaRetirada(retirada) {
  const linha = modeloRetirada.content.firstElementChild.cloneNode(true);
  linha.querySelector(".despesa-descricao").textContent = retirada.socio || "(sem nome)";
  linha.querySelector(".despesa-valor").textContent = dinheiro(retirada.valor);

  const partes = [dataBonita(retirada.data)];
  if (retirada.observacoes) partes.push(retirada.observacoes);
  linha.querySelector(".despesa-extra").textContent = partes.join(" · ");

  const acoes = linha.querySelector(".despesa-acoes");
  const botaoExcluir = linha.querySelector(".retirada-excluir");

  linha.querySelector(".despesa-resumo").addEventListener("click", () => {
    const abrindo = acoes.classList.contains("hidden");
    listaRetiradasBox.querySelectorAll(".despesa").forEach((outra) => {
      outra.classList.remove("aberta");
      outra.querySelector(".despesa-acoes").classList.add("hidden");
      desarmarConfirmacao(outra.querySelector(".retirada-excluir"), "Excluir");
    });
    acoes.classList.toggle("hidden", !abrindo);
    linha.classList.toggle("aberta", abrindo);
  });

  ligarExclusao(botaoExcluir, "Excluir", "Confirmar exclusão", async () => {
    try {
      const resposta = await pedirAoN8n("excluir-retirada", { id: retirada.id });
      if (!resposta || !resposta.ok) {
        listaRetiradasStatus.className = "doc-hint error";
        listaRetiradasStatus.textContent = (resposta && resposta.mensagem) || "Não consegui excluir.";
        return;
      }
      retiradas = retiradas.filter((x) => x.id !== retirada.id);
      desenharDivisao();
      desenharPainel();
    } catch (err) {
      listaRetiradasStatus.className = "doc-hint error";
      listaRetiradasStatus.textContent = "Não foi possível falar com o n8n.";
    }
  });

  return linha;
}

// O campo "é material de qual serviço?" da despesa só pode oferecer serviços
// que existem, então é preenchido depois que a lista chega.
function atualizarListaDeServicos() {
  const campo = document.getElementById("despesa-servico");
  const escolhido = campo.value;
  campo.innerHTML = '<option value="">Não — é despesa da empresa</option>';

  recebimentos.forEach((r) => {
    const opcao = document.createElement("option");
    opcao.value = r.id;
    opcao.textContent = `${r.descricao}${r.cliente ? " · " + r.cliente : ""}`;
    campo.appendChild(opcao);
  });

  campo.value = recebimentos.some((r) => r.id === escolhido) ? escolhido : "";
}

// ----- Financeiro: cartões de crédito e pagamento da fatura -----

const listaCartoesBox = document.getElementById("lista-cartoes");
const listaCartoesStatus = document.getElementById("lista-cartoes-status");
const modeloCartao = document.getElementById("modelo-cartao");
const cartaoForm = document.getElementById("form-cartao");
const cartaoStatusMsg = document.getElementById("cartao-status-msg");

const cartaoCampos = {
  nome: document.getElementById("cartao-nome"),
  banco: document.getElementById("cartao-banco"),
  bandeira: document.getElementById("cartao-bandeira"),
  final: document.getElementById("cartao-final"),
  fechamento: document.getElementById("cartao-fechamento"),
  vencimento: document.getElementById("cartao-vencimento"),
  chave: document.getElementById("cartao-chave"),
  tipoChave: document.getElementById("cartao-tipo-chave"),
  limite: document.getElementById("cartao-limite"),
  observacoes: document.getElementById("cartao-observacoes"),
};

let cartoes = [];
let cartaoEditando = "";

ligarMascaraDinheiro(cartaoCampos.limite);

function mostrarCartaoStatus(tipo, mensagem) {
  cartaoStatusMsg.textContent = mensagem;
  cartaoStatusMsg.className = `status show ${tipo}`;
}

// Em qual fatura uma compra cai. Comprou até o dia do fechamento, entra na
// fatura que fecha neste mês; depois disso, na do mês seguinte. E quando o
// vencimento é anterior ao fechamento, a fatura só vence no mês seguinte.
function faturaDaCompra(cartao, dataCompra) {
  const [ano, mes, dia] = String(dataCompra).slice(0, 10).split("-").map(Number);
  if (!ano || !mes || !dia) return "";

  let mesFatura = dia <= Number(cartao.diaFechamento) ? mes : mes + 1;
  let anoFatura = ano;

  if (Number(cartao.diaVencimento) <= Number(cartao.diaFechamento)) mesFatura += 1;

  while (mesFatura > 12) {
    mesFatura -= 12;
    anoFatura += 1;
  }

  return diaNoMes(anoFatura, mesFatura - 1, Number(cartao.diaVencimento));
}

function cartaoPorId(id) {
  return cartoes.find((c) => c.id === id) || null;
}

// ----- Cadastro dos cartões (dentro de Ajustes) -----

function mostrarCicloDoCartao() {
  const fecha = Number(cartaoCampos.fechamento.value) || 1;
  const vence = Number(cartaoCampos.vencimento.value) || 1;
  const hint = document.getElementById("cartao-ciclo-hint");

  const fingido = { diaFechamento: fecha, diaVencimento: vence };
  const exemplo = faturaDaCompra(fingido, hojeISO());
  hint.className = "doc-hint";
  hint.textContent = exemplo
    ? `Uma compra feita hoje cairia na fatura que vence em ${dataBonita(exemplo)}.`
    : "";
}

[cartaoCampos.fechamento, cartaoCampos.vencimento].forEach((campo) =>
  campo.addEventListener("input", mostrarCicloDoCartao)
);

function limparFormCartao() {
  tirarContaDoForm(cartaoForm, listaCartoesBox);
  cartaoEditando = "";
  Object.values(cartaoCampos).forEach((campo) => (campo.value = ""));
  cartaoCampos.fechamento.value = "1";
  cartaoCampos.vencimento.value = "10";
  cartaoStatusMsg.className = "status";
  document.getElementById("salvar-cartao").textContent = "Salvar cartão";
  mostrarCicloDoCartao();
}

function abrirFormCartao(cartao) {
  limparFormCartao();

  if (cartao) {
    cartaoEditando = cartao.id;
    cartaoCampos.nome.value = cartao.nome || "";
    cartaoCampos.banco.value = cartao.banco || "";
    cartaoCampos.bandeira.value = cartao.bandeira || "";
    cartaoCampos.final.value = cartao.final || "";
    cartaoCampos.fechamento.value = String(cartao.diaFechamento || 1);
    cartaoCampos.vencimento.value = String(cartao.diaVencimento || 10);
    cartaoCampos.chave.value = cartao.chavePix || "";
    cartaoCampos.tipoChave.value = cartao.tipoChavePix || "";
    porValorNoCampo(cartaoCampos.limite, cartao.limite);
    cartaoCampos.observacoes.value = cartao.observacoes || "";
    document.getElementById("salvar-cartao").textContent = "Salvar alterações";
    mostrarCicloDoCartao();
  }

  cartaoForm.classList.remove("hidden");
  document.getElementById("novo-cartao").classList.add("hidden");
  cartaoCampos.nome.focus();
}

function fecharFormCartao() {
  cartaoForm.classList.add("hidden");
  document.getElementById("novo-cartao").classList.remove("hidden");
  limparFormCartao();
}

document.getElementById("novo-cartao").addEventListener("click", () => abrirFormCartao(null));
document.getElementById("cancelar-cartao").addEventListener("click", fecharFormCartao);

document.getElementById("salvar-cartao").addEventListener("click", async () => {
  if (!cartaoCampos.nome.value.trim()) {
    mostrarCartaoStatus("error", "Dê um nome ao cartão.");
    return;
  }

  const botao = document.getElementById("salvar-cartao");
  botao.disabled = true;
  mostrarCartaoStatus("loading", "Salvando...");

  try {
    const corpo = {
      nome: cartaoCampos.nome.value.trim(),
      banco: cartaoCampos.banco.value.trim(),
      bandeira: cartaoCampos.bandeira.value,
      final: cartaoCampos.final.value.trim(),
      chavePix: cartaoCampos.chave.value.trim(),
      tipoChavePix: cartaoCampos.tipoChave.value,
      diaFechamento: cartaoCampos.fechamento.value,
      diaVencimento: cartaoCampos.vencimento.value,
      limite: String(valorDoCampo(cartaoCampos.limite)),
      observacoes: cartaoCampos.observacoes.value.trim(),
    };
    if (cartaoEditando) corpo.id = cartaoEditando;

    const resposta = await pedirAoN8n("salvar-cartao", corpo);
    if (!resposta || !resposta.ok) {
      throw new Error((resposta && resposta.mensagem) || "Não consegui salvar.");
    }

    fecharFormCartao();
    await recarregarCartoes();
  } catch (err) {
    mostrarCartaoStatus("error", err.message || "Não foi possível falar com o n8n.");
  } finally {
    botao.disabled = false;
  }
});

async function recarregarCartoes() {
  const resposta = await pedirAoN8n("listar-cartoes", {});
  if (resposta && resposta.ok) cartoes = resposta.cartoes || [];
  desenharCartoes();
  atualizarListaDeCartoesNaDespesa();
  desenharPainel();
}

function desenharCartoes() {
  listaCartoesBox.innerHTML = "";

  if (!cartoes.length) {
    listaCartoesStatus.className = "doc-hint neutral";
    listaCartoesStatus.textContent = "Nenhum cartão cadastrado ainda.";
    return;
  }

  listaCartoesStatus.className = "doc-hint neutral";
  listaCartoesStatus.textContent = `${cartoes.length} cartão${cartoes.length > 1 ? "ões" : ""}.`;
  cartoes.forEach((c) => listaCartoesBox.appendChild(montarLinhaCartao(c)));
}

function montarLinhaCartao(cartao) {
  const linha = modeloCartao.content.firstElementChild.cloneNode(true);
  linha.classList.toggle("paga", !cartao.ativo);

  linha.querySelector(".despesa-descricao").textContent =
    cartao.nome + (cartao.final ? ` ····${cartao.final}` : "");
  linha.querySelector(".despesa-valor").textContent =
    cartao.limite > 0 ? dinheiro(cartao.limite) : "";

  const partes = [`fecha dia ${cartao.diaFechamento} · vence dia ${cartao.diaVencimento}`];
  if (cartao.banco) partes.push(cartao.banco);
  if (cartao.bandeira) partes.push(cartao.bandeira);
  // Sem chave PIX o sistema só avisa; não consegue pagar sozinho.
  partes.push(cartao.chavePix ? "PIX cadastrado" : "sem chave PIX");
  linha.querySelector(".despesa-extra").textContent = partes.join(" · ");

  const acoes = linha.querySelector(".despesa-acoes");
  linha.querySelector(".despesa-resumo").addEventListener("click", () => {
    desarmarConfirmacao(acoes.querySelector(".cartao-excluir"), "Excluir");
    abrirContaNoForm(cartaoForm, linha, acoes, () => abrirFormCartao(cartao));
  });

  ligarExclusao(linha.querySelector(".cartao-excluir"), "Excluir", "Confirmar exclusão", async () => {
    try {
      const resposta = await pedirAoN8n("excluir-cartao", { id: cartao.id });
      if (!resposta || !resposta.ok) {
        listaCartoesStatus.className = "doc-hint error";
        listaCartoesStatus.textContent = (resposta && resposta.mensagem) || "Não consegui excluir.";
        return;
      }
      if (cartaoEditando === cartao.id) fecharFormCartao();
      cartoes = cartoes.filter((c) => c.id !== cartao.id);
      desenharCartoes();
      atualizarListaDeCartoesNaDespesa();
      desenharPainel();
    } catch (err) {
      listaCartoesStatus.className = "doc-hint error";
      listaCartoesStatus.textContent = "Não foi possível falar com o n8n.";
    }
  });

  return linha;
}

// ----- O cartão no formulário de despesa -----

function atualizarListaDeCartoesNaDespesa() {
  const campo = document.getElementById("despesa-cartao");
  const escolhido = campo.value;
  campo.innerHTML = '<option value="">Não informado</option>';

  cartoes.filter((c) => c.ativo).forEach((c) => {
    const opcao = document.createElement("option");
    opcao.value = c.id;
    opcao.textContent = c.nome + (c.final ? ` ····${c.final}` : "");
    campo.appendChild(opcao);
  });

  campo.value = cartoes.some((c) => c.id === escolhido) ? escolhido : "";
}

// O campo de cartão só faz sentido quando a compra foi no cartão de crédito.
function ajustarLinhaCartao() {
  const noCartao = despesaCampos.forma.value === "Cartão de crédito";
  document.getElementById("linha-cartao").classList.toggle("hidden", !noCartao);
  if (!noCartao) document.getElementById("despesa-cartao").value = "";
  mostrarFaturaDaCompra();
}

// Ao escolher cartão e data, o vencimento vira a data da FATURA — é assim que
// a compra entra no grupo certo, sem o dono ter que calcular de cabeça.
function mostrarFaturaDaCompra() {
  const hint = document.getElementById("despesa-cartao-hint");
  const cartao = cartaoPorId(document.getElementById("despesa-cartao").value);
  const data = despesaCampos.vencimento.value;

  if (!cartao || !data) {
    hint.textContent = "";
    return;
  }

  const fatura = faturaDaCompra(cartao, data);
  hint.className = "doc-hint";
  hint.textContent = fatura
    ? `Essa compra entra na fatura que vence em ${dataBonita(fatura)}.`
    : "";
}

document.getElementById("despesa-cartao").addEventListener("change", mostrarFaturaDaCompra);

// ----- A fatura no Painel -----

// Uma fatura por cartão: as despesas ainda não pagas daquele cartão, agrupadas
// pela data de vencimento da fatura em que caem.
function faturasDosCartoes() {
  const hoje = hojeISO();
  const grupos = [];

  cartoes.filter((c) => c.ativo).forEach((cartao) => {
    const doCartao = despesas.filter((d) => d.status !== "Pago" && d.cartaoId === cartao.id);

    const porFatura = {};
    doCartao.forEach((d) => {
      // A despesa já foi salva com o vencimento da fatura; se veio sem data,
      // calcula na hora para não sumir da tela.
      const dia = String(d.vencimento || "").slice(0, 10) || faturaDaCompra(cartao, hoje);
      (porFatura[dia] = porFatura[dia] || []).push(d);
    });

    Object.entries(porFatura).forEach(([dia, itens]) => {
      // Só entra na tela um dia antes de vencer — antes disso é só previsão.
      if (somaDias(dia, -1) > hoje) return;
      grupos.push({
        cartao,
        dia,
        itens,
        total: itens.reduce((s, i) => s + Number(i.valor || 0), 0),
      });
    });
  });

  return grupos.sort((a, b) => a.dia.localeCompare(b.dia));
}

// Compras no cartão que não têm cartão escolhido continuam funcionando: viram
// um grupo pela data, sem PIX — só dá para marcar como pago à mão.
function faturasSemCartao() {
  const hoje = hojeISO();
  const soltas = despesas.filter(
    (d) => d.status !== "Pago" && d.formaPagamento === "Cartão de crédito"
      && !d.cartaoId && d.vencimento && String(d.vencimento).slice(0, 10) <= hoje
  );

  const porData = {};
  soltas.forEach((d) => {
    const dia = String(d.vencimento).slice(0, 10);
    (porData[dia] = porData[dia] || []).push(d);
  });

  return Object.entries(porData)
    .map(([dia, itens]) => ({
      cartao: null, dia, itens,
      total: itens.reduce((s, i) => s + Number(i.valor || 0), 0),
    }))
    .sort((a, b) => a.dia.localeCompare(b.dia));
}

function desenharFaturas() {
  const grupos = [...faturasDosCartoes(), ...faturasSemCartao()];
  const bloco = document.getElementById("faturas-bloco");
  const lista = document.getElementById("faturas-lista");

  bloco.classList.toggle("hidden", grupos.length === 0);
  // Limpa antes de sair: escondido com conteudo velho dentro reaparece errado
  // se o bloco voltar a ser mostrado por outro motivo.
  lista.innerHTML = "";
  if (!grupos.length) return;
  grupos.forEach((grupo) => lista.appendChild(montarLinhaFatura(grupo)));
}

function montarLinhaFatura(grupo) {
  const bloco = modeloFatura.content.firstElementChild.cloneNode(true);
  const hoje = hojeISO();
  const atrasada = grupo.dia < hoje;
  const venceHoje = grupo.dia === hoje;
  const cartao = grupo.cartao;

  bloco.querySelector(".fatura-titulo").textContent =
    `${cartao ? cartao.nome : "Cartão de crédito"} · ${atrasada ? "venceu" : "vence"} em ${dataBonita(grupo.dia)}`;

  const subtitulo = bloco.querySelector(".fatura-subtitulo");
  if (atrasada) {
    subtitulo.className = "fatura-subtitulo doc-hint error";
    subtitulo.textContent = "Já passou do vencimento.";
  } else if (venceHoje) {
    subtitulo.className = "fatura-subtitulo doc-hint aviso";
    subtitulo.textContent = "Vence hoje.";
  } else {
    subtitulo.className = "fatura-subtitulo doc-hint aviso";
    subtitulo.textContent = "Vence amanhã — o PIX precisa sair.";
  }

  const itensBox = bloco.querySelector(".fatura-itens");
  grupo.itens.forEach((item) => {
    const li = document.createElement("li");
    li.textContent = `${item.descricao || "(sem descrição)"} — ${dinheiro(item.valor)}`;
    itensBox.appendChild(li);
  });

  const campoValor = bloco.querySelector(".fatura-valor-campo");
  ligarMascaraDinheiro(campoValor);
  porValorNoCampo(campoValor, grupo.total);

  const diferenca = bloco.querySelector(".fatura-diferenca");
  function mostrarDiferenca() {
    const informado = valorDoCampo(campoValor);
    const delta = Math.round((informado - grupo.total) * 100) / 100;

    if (Math.abs(delta) < 0.01) {
      diferenca.className = "fatura-diferenca doc-hint";
      diferenca.textContent = `Somei ${dinheiro(grupo.total)} das compras lançadas.`;
      return;
    }
    // Diferença é normal: pode haver compra que ainda não foi lançada aqui.
    diferenca.className = "fatura-diferenca doc-hint aviso";
    diferenca.textContent = delta > 0
      ? `${dinheiro(delta)} a mais do que somei — vou lançar a diferença como despesa.`
      : `${dinheiro(-delta)} a menos do que somei — vou lançar a diferença como despesa.`;
  }
  campoValor.addEventListener("input", mostrarDiferenca);
  mostrarDiferenca();

  const status = bloco.querySelector(".fatura-status");
  const botaoPagar = bloco.querySelector(".fatura-pagar");
  const botaoPagarBoleto = bloco.querySelector(".fatura-pagar-boleto");
  const campoBoleto = bloco.querySelector(".fatura-boleto-campo");
  const botaoConfirmar = bloco.querySelector(".fatura-confirmar");

  // Sem cartão escolhido ou sem chave PIX, o sistema não tem para onde mandar
  // por PIX — mas o boleto continua disponível, porque o código vem colado
  // na hora, não precisa de nada salvo.
  const podePagarPix = Boolean(cartao && cartao.chavePix && cartao.tipoChavePix);
  const podePagarBoleto = Boolean(cartao);
  botaoPagar.classList.toggle("hidden", !podePagarPix);
  bloco.querySelector(".fatura-boleto-bloco").classList.toggle("hidden", !podePagarBoleto);
  bloco.querySelector(".fatura-valor-linha").classList.toggle("hidden", !podePagarPix && !podePagarBoleto);
  diferenca.classList.toggle("hidden", !podePagarPix && !podePagarBoleto);

  if (cartao && !podePagarPix) {
    subtitulo.textContent += " Este cartão não tem chave PIX fixa — cole o código da fatura para pagar por boleto.";
  }

  function travar(travado, texto) {
    botaoPagar.disabled = travado;
    botaoPagarBoleto.disabled = travado;
    botaoConfirmar.disabled = travado;
    if (texto) {
      status.textContent = texto;
      status.className = "fatura-status status show loading";
    }
  }

  // --- pagar por PIX (move dinheiro de verdade) ---
  botaoPagar.addEventListener("click", async () => {
    const valor = valorDoCampo(campoValor);
    if (valor <= 0) {
      status.textContent = "Informe o valor da fatura.";
      status.className = "fatura-status status show error";
      return;
    }

    // Dois toques, e o segundo diz exatamente o que vai acontecer e para onde.
    if (!botaoPagar.classList.contains("confirmando")) {
      botaoPagar.classList.add("confirmando");
      botaoPagar.textContent = `Confirmar: enviar ${dinheiro(valor)} para ${cartao.chavePix}`;
      return;
    }

    travar(true, "Enviando o PIX...");
    try {
      const resposta = await pedirAoN8n("pagar-fatura", {
        cartaoId: cartao.id,
        vencimentoFatura: grupo.dia,
        valor: String(valor),
        valorCalculado: String(grupo.total),
        ids: grupo.itens.map((i) => i.id).join(","),
      });

      if (!resposta || !resposta.ok) {
        status.textContent = (resposta && resposta.mensagem) || "Não consegui pagar.";
        status.className = "fatura-status status show error";
        travar(false);
        botaoPagar.classList.remove("confirmando");
        botaoPagar.textContent = "Pagar por PIX agora";
        return;
      }

      await recarregarAposFatura();
    } catch (err) {
      status.textContent = "Não foi possível falar com o n8n. Confira no Asaas se o PIX saiu antes de tentar de novo.";
      status.className = "fatura-status status show error";
      travar(false);
      botaoPagar.classList.remove("confirmando");
      botaoPagar.textContent = "Pagar por PIX agora";
    }
  });

  // --- pagar por boleto (move dinheiro de verdade, para cartão sem chave fixa) ---
  botaoPagarBoleto.addEventListener("click", async () => {
    const valor = valorDoCampo(campoValor);
    if (valor <= 0) {
      status.textContent = "Informe o valor da fatura.";
      status.className = "fatura-status status show error";
      return;
    }

    const linha = campoBoleto.value.replace(/[^0-9]/g, "");
    if (linha.length < 40) {
      status.textContent = "Cole o código de barras ou a linha digitável completa da fatura.";
      status.className = "fatura-status status show error";
      return;
    }

    // Dois toques, e o segundo confirma o valor exato antes de pagar.
    if (!botaoPagarBoleto.classList.contains("confirmando")) {
      botaoPagarBoleto.classList.add("confirmando");
      botaoPagarBoleto.textContent = `Confirmar: pagar ${dinheiro(valor)} deste boleto`;
      return;
    }

    travar(true, "Pagando o boleto...");
    try {
      const resposta = await pedirAoN8n("pagar-fatura-boleto", {
        cartaoId: cartao.id,
        vencimentoFatura: grupo.dia,
        valor: String(valor),
        valorCalculado: String(grupo.total),
        linhaDigitavel: linha,
        ids: grupo.itens.map((i) => i.id).join(","),
      });

      if (!resposta || !resposta.ok) {
        status.textContent = (resposta && resposta.mensagem) || "Não consegui pagar o boleto.";
        status.className = "fatura-status status show error";
        travar(false);
        botaoPagarBoleto.classList.remove("confirmando");
        botaoPagarBoleto.textContent = "Pagar este boleto agora";
        return;
      }

      await recarregarAposFatura();
    } catch (err) {
      status.textContent = "Não foi possível falar com o n8n. Confira no Asaas se o boleto saiu antes de tentar de novo.";
      status.className = "fatura-status status show error";
      travar(false);
      botaoPagarBoleto.classList.remove("confirmando");
      botaoPagarBoleto.textContent = "Pagar este boleto agora";
    }
  });

  // --- só marcar como pago, sem mover dinheiro ---
  botaoConfirmar.addEventListener("click", async () => {
    if (!botaoConfirmar.classList.contains("confirmando")) {
      botaoConfirmar.classList.add("confirmando");
      botaoConfirmar.textContent = "Confirmar — marcar tudo como pago";
      return;
    }

    travar(true, "Confirmando...");
    try {
      const resposta = await pedirAoN8n("confirmar-fatura", {
        ids: grupo.itens.map((i) => i.id).join(","),
        dataPagamento: hojeISO(),
      });

      if (!resposta || !resposta.ok) {
        status.textContent = (resposta && resposta.mensagem) || "Não consegui confirmar.";
        status.className = "fatura-status status show error";
        travar(false);
        botaoConfirmar.classList.remove("confirmando");
        botaoConfirmar.textContent = "Já paguei por fora — só marcar como pago";
        return;
      }

      await recarregarDespesas();
    } catch (err) {
      status.textContent = "Não foi possível falar com o n8n.";
      status.className = "fatura-status status show error";
      travar(false);
      botaoConfirmar.classList.remove("confirmando");
      botaoConfirmar.textContent = "Já paguei por fora — só marcar como pago";
    }
  });

  return bloco;
}

// Depois de pagar uma fatura muda a despesa (virou paga). O histórico de
// pagamentos (a trava contra pagar duas vezes) é conferido pelo servidor na
// hora de pagar; a tela nunca usou essa lista, então não a busca mais
// (auditoria de 13/11/2026: uma ida a menos ao servidor).
async function recarregarAposFatura() {
  const resDespesas = await pedirAoN8n("listar-despesas", {});
  if (resDespesas && resDespesas.ok) despesas = resDespesas.despesas || [];
  atualizarListasDeApoio();
  atualizarFiltroDeMeses();
  desenharDespesas();
  desenharDivisao();
  desenharPainel();
}

// ----- Carregar tudo -----

// As três listas saem ao mesmo tempo de propósito: cada ida ao Airtable custa
// quase um segundo, e o navegador dá conta de esperar as três em paralelo — o
// n8n, não (ele executa um nó de cada vez).
async function carregarFinanceiro() {
  mostrarListaDespesasStatus("neutral", "Carregando...");
  listaDespesasBox.innerHTML = "";

  try {
    // Duas ondas de propósito. O navegador só faz cerca de SEIS chamadas ao
    // mesmo tempo; a sétima espera a primeira terminar, e aí o tempo dobra.
    // Então a primeira onda traz só o que a tela precisa para aparecer.
    const [resDespesas, resRecebimentos, resRecorrentes, resConfig, resRetiradas] =
      await Promise.all([
        pedirAoN8n("listar-despesas", {}),
        pedirAoN8n("listar-recebimentos", {}),
        pedirAoN8n("listar-recorrentes", {}),
        pedirAoN8n("listar-config", {}),
        pedirAoN8n("listar-retiradas", {}),
      ]);

    if (!resDespesas || !resDespesas.ok) {
      mostrarListaDespesasStatus("error", (resDespesas && resDespesas.mensagem) || "Não consegui carregar.");
      return;
    }

    despesas = resDespesas.despesas || [];
    recebimentos = (resRecebimentos && resRecebimentos.recebimentos) || [];
    recorrentes = (resRecorrentes && resRecorrentes.recorrentes) || [];
    configFin = (resConfig && resConfig.config) || null;
    retiradas = (resRetiradas && resRetiradas.retiradas) || [];

    financeiroCarregado = true;
    atualizarListasDeApoio();
    atualizarListaDeClientes();
    atualizarFiltroDeMeses();
    atualizarFiltroDeMesesReceita();
    preencherAjustes();
    desenharDespesas();
    desenharReceitas();
    desenharRecorrentes();
    atualizarListaDeServicos();
    desenharDivisao();
    desenharPainel();

    // Segunda onda, sem segurar a tela: nada aqui muda os números do painel.
    // Os nomes de fornecedor e a última conferência aparecem um instante depois.
    segundaOndaDoFinanceiro();
  } catch (err) {
    mostrarListaDespesasStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
  }
}

// O que pode chegar atrasado sem atrapalhar: a lista de fornecedores (só serve
// para sugerir nomes), a última conferência com o banco, e o lançamento das
// contas fixas vencidas.
async function segundaOndaDoFinanceiro() {
  try {
    const [resFornecedores, resConferencias, resCadastros, resCartoes, resGeracao] = await Promise.all([
      pedirAoN8n("listar-fornecedores", {}),
      pedirAoN8n("listar-conferencias", {}),
      // Cadastros já carregados nesta sessão (pela Consulta ou por uma busca de
      // cliente) servem: não vai ao servidor de novo só para tê-los aqui.
      listaCarregada ? null : pedirAoN8n("listar-cadastros", {}),
      pedirAoN8n("listar-cartoes", {}),
      pedirAoN8n("gerar-recorrentes", {}).catch(() => null),
    ]);

    fornecedores = (resFornecedores && resFornecedores.fornecedores) || [];
    conferencias = (resConferencias && resConferencias.conferencias) || [];
    cartoes = (resCartoes && resCartoes.cartoes) || [];
    desenharCartoes();
    atualizarListaDeCartoesNaDespesa();
    ligarNomesDosFornecedores();
    atualizarListasDeApoio();

    // Sem os cadastros, escolher o cliente numa conta a receber só funcionaria
    // depois de passar pela aba Consultar. De quebra, a Consulta já abre pronta.
    if (resCadastros && resCadastros.ok) {
      cadastros = resCadastros.cadastros || [];
      listaCarregada = true;
      atualizarListaDeClientes();
      desenharLista();
    }

    // A geração rodou junto com a leitura, então o que ela criou não estava na
    // lista que já chegou. Só quando gerou algo vale a pena reler.
    if (resGeracao && resGeracao.gerou > 0) {
      const [novasDespesas, novosRecorrentes] = await Promise.all([
        pedirAoN8n("listar-despesas", {}),
        pedirAoN8n("listar-recorrentes", {}),
      ]);
      if (novasDespesas && novasDespesas.ok) despesas = novasDespesas.despesas || [];
      if (novosRecorrentes && novosRecorrentes.ok) recorrentes = novosRecorrentes.recorrentes || [];
      ligarNomesDosFornecedores();
      atualizarFiltroDeMeses();
      desenharDespesas();
    }

    desenharRecorrentes();
    desenharPainel();
  } catch (err) {
    // Falhar aqui não estraga a tela: ela já está montada com o essencial.
  }
}

// Depois de salvar uma despesa não é preciso reler fornecedores nem contas
// fixas: só a lista que mudou.
async function recarregarDespesas() {
  const resposta = await pedirAoN8n("listar-despesas", {});
  if (!resposta || !resposta.ok) {
    mostrarListaDespesasStatus("error", (resposta && resposta.mensagem) || "Não consegui recarregar.");
    return;
  }
  despesas = resposta.despesas || [];
  atualizarListasDeApoio();
  atualizarFiltroDeMeses();
  desenharDespesas();
  // Uma despesa pode ser material de um serviço, e aí mexe no lucro dividido.
  desenharDivisao();
  desenharPainel();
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
  atualizarListaDeServicos();
  atualizarFiltroDeMesesReceita();
  desenharReceitas();
  desenharDivisao();
  desenharPainel();
}

// Mexer numa conta fixa muda também as despesas que ela gerou.
async function recarregarFinanceiro() {
  const [resDespesas, resRecorrentes] = await Promise.all([
    pedirAoN8n("listar-despesas", {}),
    pedirAoN8n("listar-recorrentes", {}),
  ]);
  if (resDespesas && resDespesas.ok) despesas = resDespesas.despesas || [];
  if (resRecorrentes && resRecorrentes.ok) recorrentes = resRecorrentes.recorrentes || [];
  ligarNomesDosFornecedores();
  atualizarListasDeApoio();
  atualizarFiltroDeMeses();
  desenharDespesas();
  desenharRecorrentes();
  desenharPainel();
}

buscaDespesa.addEventListener("input", () => {
  if (financeiroCarregado) desenharDespesas();
});
filtroSituacao.addEventListener("change", () => {
  if (financeiroCarregado) desenharDespesas();
});
filtroMes.addEventListener("change", () => {
  if (financeiroCarregado) desenharDespesas();
});

recarregarDespesasBotao.addEventListener("click", carregarFinanceiro);

// Carrega sozinho na primeira vez que a página é aberta.
document.querySelector('.sidebar-item[data-page="financeiro"]').addEventListener("click", () => {
  if (!financeiroCarregado) carregarFinanceiro();
});

// ----- Entrada no sistema -----

// Backup: uma cópia de tudo, uma vez por dia.
//
// O n8n já roda isso sozinho às 22h, mas só se o computador estiver ligado
// naquela hora — e não está sempre. Aqui é o contrário: roda quando você abre
// o sistema, que é justamente quando os dados mudam. Um dos dois pega.
//
// Roda solto, sem travar a tela: se falhar, você entra do mesmo jeito. Um
// backup que atrasa é melhor que um app que não abre.
const CHAVE_ULTIMO_BACKUP = "solucoes-rapidas:ultimo-backup";

function backupDoDia() {
  const hoje = new Date().toISOString().slice(0, 10);
  try {
    if (localStorage.getItem(CHAVE_ULTIMO_BACKUP) === hoje) return;
  } catch (e) {
    // Sem localStorage (aba anônima), faz o backup mesmo. Repetir não estraga.
  }

  fetchN8n("fazer-backup", {})
    .then((r) => r.json())
    .then((d) => {
      if (!d || !d.ok) return;
      try {
        localStorage.setItem(CHAVE_ULTIMO_BACKUP, hoje);
      } catch (e) {
        /* sem onde anotar; no máximo faz de novo amanhã */
      }
    })
    .catch(() => {
      // Silencioso de propósito: backup é tarefa de fundo. Se não deu hoje,
      // não marca a data e a próxima abertura tenta de novo.
    });
}

// Mostra o sistema (a sessão já foi conferida ou renovada).
function entrarNoApp() {
  document.getElementById("entrando").classList.add("hidden");
  appView.classList.remove("hidden");
  mostrarUsuarioConectado();
  // Backup diário desligado por decisão do dono até chegar o SSD (27/10/2026):
  // o fluxo "App - Backup de tudo" está desativado, e chamar o webhook dele a
  // cada abertura só piscava "sem conexão" na barra. Para religar, volte esta
  // linha junto com o fluxo.
  // backupDoDia();
  // Carrega os chamados em segundo plano já ao entrar, sem esperar a
  // pessoa abrir Consultar chamados ou a Agenda -- os lembretes flutuantes
  // precisam disso pra funcionar em qualquer aba, desde o início.
  carregarChamadosSeNecessario();
}

function mostrarUsuarioConectado() {
  // "Usuários" só existe pra quem tem acesso total.
  const dono = Boolean(sessao && sessao.usuario && sessao.usuario.papel === "Dono");
  document.getElementById("menu-usuarios").classList.toggle("hidden", !dono);
  // Notas fiscais (aba de Documentos): o servidor só atende o Dono.
  // Sem a aba das notas, a barra de abas inteira some: sobra só os PDFs.
  document.getElementById("abas-doc").classList.toggle("hidden", !dono);
  desenharInicio(dono);

  const el = document.getElementById("usuario-conectado");
  const nome = sessao && sessao.usuario && String(sessao.usuario.nome || "").trim().split(/\s+/)[0];
  if (!nome) {
    el.classList.add("hidden");
    return;
  }
  el.textContent = `Conectado como ${nome.charAt(0).toUpperCase()}${nome.slice(1)}`;
  el.classList.remove("hidden");
}

// ----- Início (visual v2, 16/11/2026) -----
// Saudação com o nome de quem entrou, a data de hoje e atalhos para as telas mais usadas. Os atalhos só fazem
// o mesmo toque do menu (e da aba, quando há): nenhuma regra nova. Notas fiscais e Arquivos só aparecem para
// quem tem acesso total, igual às abas de Documentos. O painel com os dados do dia continua anotado para depois.
function desenharInicio(dono) {
  const hora = new Date().getHours();
  const saudacao = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
  const nome = sessao && sessao.usuario && String(sessao.usuario.nome || "").trim().split(/\s+/)[0];
  document.getElementById("inicio-sauda").textContent = nome ? `${saudacao}, ${nome.charAt(0).toUpperCase()}${nome.slice(1)}` : saudacao;
  document.getElementById("inicio-data").textContent = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  document.querySelectorAll(".inicio-atalho[data-so-dono]").forEach((b) => b.classList.toggle("hidden", !dono));
  painelIniciar(dono);
}

document.querySelectorAll(".inicio-atalho").forEach((botao) => {
  botao.addEventListener("click", () => {
    const item = document.querySelector(`.sidebar-item[data-page="${botao.dataset.atalho}"]`);
    if (!item) return;
    item.click();
    if (!botao.dataset.aba) return;
    // A aba (Notas fiscais, Arquivos) é tocada logo depois de a página aparecer.
    setTimeout(() => {
      const aba = document.getElementById(botao.dataset.aba);
      if (aba && !document.getElementById("page-documentos").classList.contains("hidden")) aba.click();
    }, 60);
  });
});

function irParaLogin() {
  window.location.replace("conta.html#entrar");
}

async function iniciarComLogin() {
  sessao = lerSessao();
  if (!sessao || !baseUrlN8n()) {
    irParaLogin();
    return;
  }
  if (sessao.acessoExpiraEm - Date.now() < RENOVAR_ANTES_MS) {
    document.getElementById("entrando").classList.remove("hidden");
    const renovou = await renovarAcesso();
    if (renovou === false) {
      apagarSessao();
      irParaLogin();
      return;
    }
    // null = sem rede agora: entra assim mesmo, e cada ação mostra o erro de
    // conexão de sempre até a rede voltar.
  }
  entrarNoApp();
}

// Sair também encerra a sessão no servidor: sem isso o token de sessão
// guardado continuaria valendo 60 dias. keepalive deixa o pedido terminar
// mesmo com a página já trocando pra tela de login.
function encerrarSessaoNoServidor(tokenSessao) {
  try {
    fetch(urlWebhook("encerrar-sessao"), {
      method: "POST",
      body: new URLSearchParams({ tokenSessao }),
      keepalive: true,
    }).catch(() => {});
  } catch (e) {
    /* sem rede: a sessão vence sozinha */
  }
}

// O endereço do servidor é ajustado na tela de Entrar (conta.html); a caixinha
// que existia na tela antiga da senha saiu junto com ela (14/11/2026).

// ----- Indicador de conexão -----

let avisoServidorFechado = false;
const conexaoBox = document.getElementById("conexao");
const conexaoTexto = conexaoBox.querySelector(".conexao-texto");

function marcarConexao(ok) {
  const online = ok && navigator.onLine;
  conexaoBox.classList.toggle("offline", !online);
  conexaoTexto.textContent = online ? "conectado" : "sem conexão";
  conexaoBox.title = online
    ? "O app está falando com o n8n"
    : "Sem resposta do n8n — confira se ele e o túnel estão ligados";
  // Aviso claro do que fazer (22/11/2026): sem internet no aparelho, ou o servidor do PC sem responder.
  // X no aviso (dono, 30/11/2026): fechado fica fechado até a conexão voltar; a bolinha do menu continua mostrando "sem conexão".
  if (online) avisoServidorFechado = false;
  document.getElementById("aviso-servidor").classList.toggle("hidden", online || avisoServidorFechado);
  if (!online) {
    document.getElementById("aviso-servidor-texto").textContent = !navigator.onLine
      ? "Sem internet neste aparelho. Os números na tela podem estar desatualizados."
      : "O servidor do PC não está respondendo. Se o computador estiver ligado, abra o atalho \"Servidor n8n\". Os números na tela podem estar desatualizados.";
  }
}

const avisoServidor = document.getElementById("aviso-servidor");
// "Tentar de novo": um pedido leve; se o servidor respondeu, recarrega a tela para tudo vir atualizado.
async function servidorTentarDeNovo() {
  const botao = document.getElementById("aviso-servidor-tentar");
  botao.disabled = true;
  botao.textContent = "Tentando...";
  try {
    await fetchN8n("cobrancas", { acao: "painel" });
    location.reload();
  } catch (err) {
    marcarConexao(false);
  } finally {
    botao.disabled = false;
    botao.textContent = "Tentar de novo";
  }
}
document.getElementById("aviso-servidor-tentar").addEventListener("click", servidorTentarDeNovo);
document.getElementById("aviso-servidor-fechar").addEventListener("click", () => {
  avisoServidorFechado = true;
  avisoServidor.classList.add("hidden");
});
// A internet voltou: tenta sozinho uma vez.
window.addEventListener("online", () => { if (!avisoServidor.classList.contains("hidden") || avisoServidorFechado) servidorTentarDeNovo(); });

// ----- Barra de baixo no celular (22/11/2026) -----
// Mesmo toque do menu (com o aviso de "salvar antes de sair?" que ele já tem); os ícones são os do próprio menu.
// Some o que o menu esconde (permissão) e acende a tela aberta.
const barraBaixo = document.getElementById("barra-baixo");
const barraItemDoMenu = (b) => document.querySelector(`.sidebar-item[data-page="${b.dataset.ir}"]`);
barraBaixo.querySelectorAll("[data-ir]").forEach((b) => {
  const item = barraItemDoMenu(b);
  const icone = item && item.querySelector(".sidebar-icone");
  if (icone) b.prepend(icone.cloneNode(true));
  b.addEventListener("click", () => { if (item) item.click(); });
});
document.getElementById("barra-novo-chamado").addEventListener("click", () => painelAcao("novo-chamado"));
function barraSincronizar() {
  barraBaixo.querySelectorAll("[data-ir]").forEach((b) => {
    const item = barraItemDoMenu(b);
    b.classList.toggle("active", Boolean(item) && item.classList.contains("active"));
    b.classList.toggle("hidden", !item || item.classList.contains("hidden"));
  });
}
new MutationObserver(barraSincronizar).observe(document.getElementById("sidebar"), { subtree: true, attributes: true, attributeFilter: ["class"] });
barraSincronizar();

// Ficar sem internet é motivo suficiente para avisar, sem esperar uma chamada
// falhar. Voltar a ter internet não garante que o n8n subiu, então a volta ao
// verde só acontece quando uma chamada de verdade dá certo.
window.addEventListener("offline", () => marcarConexao(false));

// ----- Versão do app -----

document.getElementById("versao-app").textContent = `versão ${APP_VERSION}`;

// ----- Proteger cadastro em andamento -----

// Só vale a pena avisar se há mesmo o que perder — e só quando o formulário
// está à vista. Voltar para a aba dele não descarta nada, então entrar nunca
// deve ser barrado; sair, sim.
function cadastroEmAndamento() {
  if (formEntidade.closest(".hidden")) return false;
  if (documentoInput.value.trim()) return true;
  return Array.from(formEntidade.querySelectorAll("input, textarea, select"))
    .some((campo) => campo.value.trim());
}

// A mesma proteção vale para um cadastro existente que está sendo editado na
// Consulta. Como tocar num campo já destrava a edição (sem lápis), só conta se
// algo mudou desde então -- quem tocou só para olhar sai sem aviso.
function edicaoDaConsultaAbertaEmEdicao() {
  const detalhe = listaBox.querySelector(".cadastro.aberto .detalhe.editando");
  return Boolean(detalhe) && fotoDoDetalhe(detalhe) !== detalhe.fotoEdicao;
}

// Mesma ideia do cadastro: formulário do Financeiro aberto e mexido é trabalho
// que se perde ao sair da tela. Conta só o que mudou desde que ele abriu (o
// retrato de fotoDoForm): abrir uma conta só para olhar, ou um formulário novo
// com os números que já nascem preenchidos, não trava a saída.
function formularioFinanceiroEmAndamento() {
  return [despesaForm, recorrenteForm, receitaForm].some((form) =>
    !form.classList.contains("hidden") && fotoDoForm(form) !== form.fotoAbertura);
}

function haAlgoParaPerder() {
  return cadastroEmAndamento() || edicaoDaConsultaAbertaEmEdicao() || formularioFinanceiroEmAndamento()
    || contatoEmAndamento() || veiculoEmAndamento() || consumoEmAndamento() || manutEmAndamento() || ipvaEmAndamento() || seguroEmAndamento() || pneuEmAndamento();
}

// Usado quando o usuário confirma que quer sair mesmo assim: devolve o bloco
// da Consulta ao estado salvo, clicando no próprio Cancelar dele — reaproveita
// a reversão que já existe, em vez de duplicá-la aqui.
function descartarEdicaoDaConsulta() {
  const cancelar = listaBox.querySelector(".cadastro.aberto .acao-cancelar");
  if (cancelar && !cancelar.classList.contains("hidden")) cancelar.click();
}

// ----- "Salvar as alterações?" -----
//
// Pedido do dono (31/10/2026): sair de algo mexido e não salvo (outra tela, outra
// aba, fechar ou trocar de cadastro, abrir outra conta) pergunta se quer salvar.
// Antes era um aviso de "toque de novo para sair", que descartava no 2º toque.

const dialogoSalvar = document.getElementById("dialogo-salvar");

// Só conta o que está à vista: um formulário numa tela que ficou para trás não
// é o que a pessoa está largando agora.
const naTela = (el) => !el.closest(".hidden");

// O que está mexido e não salvo, como salvar (o mesmo botão Salvar dele) e
// como desistir (o mesmo Cancelar).
function pendenteDeSalvar() {
  if (contatoEmAndamento()) {
    return { pendente: contatoEmAndamento, salvar: () => formContato.requestSubmit(), descartar: () => ctCancelar.click() };
  }
  const financeiro = [
    [despesaForm, fecharFormDespesa], [recorrenteForm, fecharFormRecorrente], [receitaForm, fecharFormReceita],
  ].find(([form]) => naTela(form) && fotoDoForm(form) !== form.fotoAbertura);
  if (financeiro) {
    const [form, fechar] = financeiro;
    return { pendente: () => naTela(form) && fotoDoForm(form) !== form.fotoAbertura, salvar: () => form.requestSubmit(), descartar: fechar };
  }
  if (naTela(listaBox) && edicaoDaConsultaAbertaEmEdicao()) {
    return {
      pendente: edicaoDaConsultaAbertaEmEdicao,
      salvar: () => listaBox.querySelector(".cadastro.aberto .acao-salvar").click(),
      descartar: descartarEdicaoDaConsulta,
    };
  }
  if (pneuEmAndamento()) {
    const cartao = pneuEditando();
    return { pendente: pneuEmAndamento, salvar: () => cartao.querySelector(".acao-salvar").click(), descartar: () => cartao.querySelector(".acao-cancelar").click() };
  }
  if (consumoEmAndamento()) {
    return { pendente: consumoEmAndamento, salvar: () => consumoSalvar.click(), descartar: () => consumoCancelar.click() };
  }
  if (manutEmAndamento()) {
    return { pendente: manutEmAndamento, salvar: () => manutSalvar.click(), descartar: () => manutCancelar.click() };
  }
  if (ipvaEmAndamento()) {
    return { pendente: ipvaEmAndamento, salvar: () => ipvaSalvar.click(), descartar: () => ipvaCancelar.click() };
  }
  if (seguroEmAndamento()) {
    return { pendente: seguroEmAndamento, salvar: () => seguroSalvar.click(), descartar: () => seguroCancelar.click() };
  }
  if (veiculoEmAndamento()) {
    return { pendente: veiculoEmAndamento, salvar: () => veiculoSalvar.click(), descartar: () => veiculoCancelar.click() };
  }
  if (cadastroEmAndamento()) {
    return { pendente: cadastroEmAndamento, salvar: () => formEntidade.requestSubmit(), descartar: descartarCadastroNovo };
  }
  return null;
}

function perguntarSalvar() {
  return new Promise((resolver) => {
    const botoes = [...dialogoSalvar.querySelectorAll("[data-escolha]")];
    const aoClicar = (evento) => terminar(evento.currentTarget.dataset.escolha);
    // Esc = continuar editando.
    const aoCancelar = (evento) => {
      evento.preventDefault();
      terminar("voltar");
    };
    function terminar(escolha) {
      botoes.forEach((b) => b.removeEventListener("click", aoClicar));
      dialogoSalvar.removeEventListener("cancel", aoCancelar);
      if (dialogoSalvar.open) dialogoSalvar.close();
      resolver(escolha);
    }
    botoes.forEach((b) => b.addEventListener("click", aoClicar));
    dialogoSalvar.addEventListener("cancel", aoCancelar);
    dialogoSalvar.showModal();
  });
}

// Aperta o Salvar de quem está pendente e espera: true se salvou (não há mais o
// que perder ali); false se não deu -- o aviso de erro fica na tela e a pessoa
// continua onde estava.
async function salvarPendente(p) {
  p.salvar();
  const inicio = Date.now();
  while (Date.now() - inicio < 30000) {
    await new Promise((resolver) => setTimeout(resolver, 150));
    if (!p.pendente()) return true;
    if (!pedidosEmCurso && Date.now() - inicio > 300) return false;
  }
  return false;
}

// Antes de sair de algo: sem nada mexido, segue na hora (uma edição aberta sem
// mudança só volta a ficar travada). Com algo mexido, pergunta; `seguir` roda se
// salvou (e deu certo) ou se a pessoa escolheu não salvar.
async function antesDeSair(seguir) {
  const p = pendenteDeSalvar();
  if (!p) {
    descartarEdicaoDaConsulta();
    seguir();
    return;
  }
  const escolha = await perguntarSalvar();
  if (escolha === "voltar") return;
  if (escolha === "salvar") {
    if (!(await salvarPendente(p))) return;
  } else {
    p.descartar();
  }
  seguir();
}

// Digitar de novo (no cadastro novo ou numa edição aberta na Consulta)
// significa que a pessoa desistiu de sair.
function esquecerSaidaPendente() {
  desarmarSaida();
}

formEntidade.addEventListener("input", esquecerSaidaPendente);
listaBox.addEventListener("input", esquecerSaidaPendente);
despesaForm.addEventListener("input", esquecerSaidaPendente);

window.addEventListener("beforeunload", (event) => {
  if (!haAlgoParaPerder()) return;
  // Aqui quem decide o texto é o navegador; só sinalizo que há o que perder.
  event.preventDefault();
  event.returnValue = "";
});

// ===================== Chamados =====================
//
// Criação e agendamento inicial: escolher o cliente, descrever o pedido,
// marcar (ou não) uma data, e o sistema avisar quando dois chamados batem
// horário. Atendimento/execução, materiais, conclusão e cobrança ficam para
// uma etapa futura — decisão do dono, para não inchar o escopo agora.

// A tabela fica fora da função de propósito: antes ela era um objeto novo
// criado a CADA caractere trocado. Com a busca de chamados redesenhando a
// lista inteira a cada tecla, isso virava milhares de objetos descartáveis
// por segundo só pra escapar texto.
const HTML_ESCAPES = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};

function escapeHtml(texto) {
  return String(texto ?? "").replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

const chamadosStatusEl = document.getElementById("chamados-status");
const chamadosSemDataBloco = document.getElementById("chamados-sem-data-bloco");
const listaChamadosSemData = document.getElementById("lista-chamados-sem-data");
const listaChamadosComData = document.getElementById("lista-chamados-com-data");
const recarregarChamadosBotao = document.getElementById("recarregar-chamados");
const chamadosComDataBloco = document.getElementById("chamados-com-data-bloco");
const chamadosBuscaInput = document.getElementById("chamados-busca");
const chamadosBuscaLimpar = document.getElementById("chamados-busca-limpar");
const chamadosFiltrosEl = document.getElementById("chamados-filtros");
const chamadosContagemEl = document.getElementById("chamados-contagem");
const chamadosVazioEl = document.getElementById("chamados-vazio");
const chamadosVazioTexto = document.getElementById("chamados-vazio-texto");
const chamadosLimparTudoBotao = document.getElementById("chamados-limpar-tudo");
const agendaAtualizarBotao = document.getElementById("agenda-atualizar");
const agendaListaEl = document.getElementById("agenda-lista");
const agendaPainelEl = agendaListaEl.closest(".agenda-painel");
const agendaViewport = document.getElementById("agenda-viewport");
const agendaConteudo = document.getElementById("agenda-conteudo");
const agendaAvisoEl = document.getElementById("agenda-aviso");
const agendaFantasmaEl = document.getElementById("agenda-fantasma");
const agendaMenuEl = document.getElementById("agenda-menu");
const agendaAgoraBotao = document.getElementById("agenda-agora");
const agendaDesfazerBotao = document.getElementById("agenda-desfazer");
const agendaRefazerBotao = document.getElementById("agenda-refazer");
const agendaZoomMenosBotao = document.getElementById("agenda-zoom-menos");
const agendaZoomMaisBotao = document.getElementById("agenda-zoom-mais");

const chamadoEditarBox = document.getElementById("chamado-editar-box");
const chamadoEditarTitulo = document.getElementById("chamado-editar-titulo");
const editChamadoContatoEscolhaBox = document.getElementById("edit-chamado-contato-escolha");
const editChamadoListaContatos = document.getElementById("edit-chamado-lista-contatos");
const editChamadoLocalEscolhaBox = document.getElementById("edit-chamado-local-escolha");
const editChamadoListaLocais = document.getElementById("edit-chamado-lista-locais");
const editChamadoLocalExato = document.getElementById("edit-chamado-local-exato");
const editChamadoChegada = document.getElementById("edit-chamado-chegada");
const editChamadoMotivos = document.getElementById("edit-chamado-motivos");
const editChamadoObservacoes = document.getElementById("edit-chamado-observacoes");
const editChamadoAnexosAtuaisBloco = document.getElementById("edit-chamado-anexos-atuais-bloco");
const editChamadoAnexosAtuais = document.getElementById("edit-chamado-anexos-atuais");
const editChamadoSalvarBotao = document.getElementById("edit-chamado-salvar");
const editChamadoStatus = document.getElementById("edit-chamado-status");

const orcamentoBox = document.getElementById("orcamento-box");
const orcamentoTitulo = document.getElementById("orcamento-titulo");
const orcamentoValorMaterialInput = document.getElementById("orcamento-valor-material");
const orcamentoValorMaoObraInput = document.getElementById("orcamento-valor-mao-obra");
const orcamentoValorAproximadoInput = document.getElementById("orcamento-valor-aproximado");
const orcamentoFormaPagamentoInput = document.getElementById("orcamento-forma-pagamento");
const orcamentoDetalhesInput = document.getElementById("orcamento-detalhes");
const orcamentoSalvarBotao = document.getElementById("orcamento-salvar");
const orcamentoCancelarFormBotao = document.getElementById("orcamento-cancelar-form");
const orcamentoStatus = document.getElementById("orcamento-status");
ligarMascaraDinheiro(orcamentoValorMaterialInput);
ligarMascaraDinheiro(orcamentoValorMaoObraInput);
ligarMascaraDinheiro(orcamentoValorAproximadoInput);

const chamadosBusca = document.getElementById("chamado-busca-cliente");
const chamadosListaClientes = document.getElementById("chamado-lista-clientes");
const chamadoClienteStatus = document.getElementById("chamado-cliente-status");
const chamadoPassoCliente = document.getElementById("chamado-passo-cliente");
const chamadoClienteEscolhidoBox = document.getElementById("chamado-cliente-escolhido");
const chamadoClienteNomeEl = document.getElementById("chamado-cliente-nome");
const chamadoClienteEnderecoEl = document.getElementById("chamado-cliente-endereco");
const chamadoTrocarClienteBotao = document.getElementById("chamado-trocar-cliente");
const chamadoContatoEscolhaBox = document.getElementById("chamado-contato-escolha");
const chamadoListaContatos = document.getElementById("chamado-lista-contatos");
const chamadoLocalEscolhaBox = document.getElementById("chamado-local-escolha");
const chamadoListaLocais = document.getElementById("chamado-lista-locais");
const chamadoLocalExatoInput = document.getElementById("chamado-local-exato");
const chamadoChegadaInput = document.getElementById("chamado-chegada");
// Quadradinho "Sim" do horário combinado: marcado mostra o campo da hora; desmarcado esvazia e esconde.
function chegadaSincronizar(campo) {
  const tem = !!(campo.value || document.getElementById(campo.id + "-fim").value);
  document.getElementById(campo.id + "-sim").checked = tem;
  document.getElementById(campo.id + "-horas").classList.toggle("hidden", !tem);
}
// Lista própria de horários (de 15 em 15 min): o reloginho do navegador rolava rápido demais na rodinha do mouse.
document.querySelectorAll("select.chegada-hora").forEach((s) => {
  s.add(new Option("--:--", ""));
  // Manhã das 08:00 às 11:30 e tarde das 13:30 às 18:00.
  for (let m = 8 * 60; m <= 18 * 60; m += 15) if (m <= 11 * 60 + 30 || m >= 13 * 60 + 30) s.add(new Option(String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0")));
});
// Horário salvo fora dessa lista entra nela, para não se perder.
function horaPor(campo, hora) {
  if (hora && ![...campo.options].some((o) => o.value === hora)) {
    campo.add(new Option(hora), [...campo.options].find((o) => o.value > hora) || null);
  }
  campo.value = hora;
}
// Texto do horário combinado: início e fim são independentes (pode ter só um).
function horarioCombinadoTexto(c) {
  const ini = c.horarioCombinadoCliente || "";
  const fim = c.horarioCombinadoFim || "";
  if (ini && fim) return `${ini} às ${fim}`;
  return ini || (fim ? `até ${fim}` : "");
}
["chamado-chegada", "edit-chamado-chegada"].forEach((id) => {
  const campo = document.getElementById(id);
  const sim = document.getElementById(id + "-sim");
  const fim = document.getElementById(id + "-fim");
  sim.addEventListener("change", () => {
    if (!sim.checked) campo.value = fim.value = "";
    document.getElementById(id + "-horas").classList.toggle("hidden", !sim.checked);
    if (sim.checked) campo.focus();
  });
});
const chamadoDescricaoInput = document.getElementById("chamado-descricao");
// Campo "Descreva o motivo": comeca com 1 linha e cresce sozinho conforme o texto (sem arrastar manual).
function chamadoMotivoAjustar(t) {
  t.style.height = "auto";
  t.style.height = t.scrollHeight + (t.offsetHeight - t.clientHeight) + "px";
}
function chamadoDescricaoAjustar() {
  document.querySelectorAll("#chamado-campos textarea").forEach(chamadoMotivoAjustar);
}
const chamadoMotivos = document.getElementById("chamado-motivos");
document.getElementById("chamado-campos").addEventListener("input", (e) => { if (e.target.matches("textarea")) chamadoMotivoAjustar(e.target); });
window.addEventListener("resize", chamadoDescricaoAjustar);
// A altura certa só dá para medir com o campo na tela: reajusta quando a lista de motivos aparece ou muda de largura.
new ResizeObserver(() => requestAnimationFrame(chamadoDescricaoAjustar)).observe(chamadoMotivos);
// Botao + na borda direita: abre outro campo igual logo abaixo (empurra o resto). Nos extras o botao vira "-" e remove o campo.
function chamadoMotivoAdicionar(focar, destino = chamadoMotivos, statusFn = mostrarChamadoStatus) {
  const linha = document.createElement("div");
  linha.className = "chamado-motivo-linha chamado-motivo-extra";
  linha.innerHTML = '<textarea rows="1" placeholder="Descreva o motivo do chamado e o local exato em que deve ser realizado o serviço dentro do condomínio ou empresa" aria-label="Outro motivo do chamado"></textarea>' +
    '<button type="button" class="chamado-motivo-botao" title="Remover este campo" aria-label="Remover este campo">−</button>';
  destino.appendChild(linha);
  linha.querySelector("button").addEventListener("click", () => { soltarAnexos(linha.chamadoAnexos); linha.remove(); });
  chamadoMotivoMontarAnexos(linha, statusFn);
  if (focar) linha.querySelector("textarea").focus();
  return linha;
}
// Cada campo de motivo tem os próprios botões de foto e PDF e a própria lista de arquivos.
function chamadoMotivoMontarAnexos(linha, statusFn = mostrarChamadoStatus) {
  linha.chamadoAnexos = [];
  const botoes = document.createElement("div");
  botoes.className = "chamado-motivo-anexo-botoes";
  const lista = document.createElement("div");
  lista.className = "chamado-motivo-anexos";
  const desenhar = () => {
    lista.innerHTML = "";
    linha.chamadoAnexos.forEach((a, i) => {
      const item = document.createElement("div");
      item.className = "chamado-anexo-item";
      item.innerHTML = (a.contentType.startsWith("image/") ? `<img src="${a.url}" alt="" />` : `<span class="chamado-anexo-icone">📄</span>`) +
        `<span class="chamado-anexo-nome">${escapeHtml(a.filename)}</span>` +
        `<button type="button" class="chamado-anexo-remover" title="Remover ${escapeHtml(a.filename)}" aria-label="Remover ${escapeHtml(a.filename)}">×</button>`;
      item.querySelector("button").addEventListener("click", () => {
        soltarAnexo(linha.chamadoAnexos[i]);
        linha.chamadoAnexos.splice(i, 1);
        desenhar();
      });
      lista.appendChild(item);
    });
  };
  [["📷 Adicionar foto", "image/*"], ["📄 Adicionar PDF", "application/pdf"]].forEach(([texto, aceita]) => {
    const rotulo = document.createElement("label");
    rotulo.className = "chamado-motivo-anexo";
    rotulo.tabIndex = 0;
    rotulo.textContent = texto;
    const entrada = document.createElement("input");
    entrada.type = "file";
    entrada.accept = aceita;
    entrada.multiple = true;
    entrada.className = "hidden";
    entrada.addEventListener("change", () =>
      processaArquivosSelecionados(entrada, linha.chamadoAnexos, statusFn, desenhar));
    rotulo.appendChild(entrada);
    ligarBotaoAnexoTeclado(rotulo);
    botoes.appendChild(rotulo);
  });
  linha.querySelector("textarea").after(botoes);
  linha.appendChild(lista);
  linha.desenharAnexos = desenhar;
}
function chamadoMotivosAnexos(destino = chamadoMotivos) {
  return [...destino.children].flatMap((l) => l.chamadoAnexos || []);
}
// Na edição os motivos voltam um por campo (cada linha do texto salvo), com pelo menos dois.
function edicaoMotivosMontar(texto) {
  soltarAnexos(chamadoMotivosAnexos(editChamadoMotivos));
  editChamadoMotivos.innerHTML = "";
  const partes = String(texto || "").split("\n").map((t) => t.trim()).filter(Boolean);
  for (let i = 0; i < Math.max(2, partes.length); i++) {
    const linha = chamadoMotivoAdicionar(false, editChamadoMotivos, mostrarEditChamadoStatus);
    linha.querySelector("textarea").value = partes[i] || "";
    if (i) continue;
    const botao = linha.querySelector(".chamado-motivo-botao");
    const mais = botao.cloneNode();
    mais.textContent = "+";
    mais.title = "Adicionar outro campo";
    mais.setAttribute("aria-label", "Adicionar outro campo");
    mais.addEventListener("click", () => chamadoMotivoAdicionar(true, editChamadoMotivos, mostrarEditChamadoStatus));
    botao.replaceWith(mais);
  }
}
function edicaoMotivosTexto() {
  return [...editChamadoMotivos.querySelectorAll("textarea")].map((t) => t.value.trim().replace(/\s*\n\s*/g, " ")).filter(Boolean).join("\n");
}
editChamadoMotivos.addEventListener("input", (e) => { if (e.target.matches("textarea")) chamadoMotivoAjustar(e.target); });
chamadoMotivoMontarAnexos(chamadoMotivos.querySelector(".chamado-motivo-linha"));
document.getElementById("chamado-motivo-mais").addEventListener("click", () => chamadoMotivoAdicionar(true));
chamadoMotivoAdicionar(false); // padrao: dois campos abertos
function chamadoMotivosTexto() {
  return [...chamadoMotivos.querySelectorAll("textarea")].map((t) => t.value.trim().replace(/\s*\n\s*/g, " ")).filter(Boolean).join("\n");
}
const chamadoObservacoesInput = document.getElementById("chamado-observacoes");
const chamadoForm = document.getElementById("chamado-form");
const chamadoSalvarBotao = document.getElementById("chamado-salvar-botao");
const chamadoStatus = document.getElementById("chamado-status");
const chamadoGrupoTipo = document.getElementById("chamado-grupo-tipo");
const chamadoTipoDica = document.getElementById("chamado-tipo-dica");

// A dica só existe pra explicar o que muda ao escolher Orçamento -- em
// Atendimento (o padrão de sempre) o formulário fica exatamente como já era.
configurarGrupo(chamadoGrupoTipo, (botao) => {
  chamadoTipoDica.classList.toggle("hidden", botao.dataset.valor !== "Orçamento");
});

let chamadosCadastros = [];
let chamadosCadastrosCarregados = false;
let chamadosPaginaCarregada = false;
let chamadoClienteEscolhido = null;
let chamadoContatoEscolhidoId = "";
let chamadoLocalEscolhidoId = "";
let chamadosSemData = [];
let chamadosComData = [];

// Concluídos antigos (08/12/2026): o servidor manda os abertos de qualquer data e os concluídos do mês passado em
// diante. Os mais antigos vêm só quando o calendário chega neles (ou na consulta) e ficam guardados nesta sessão.
const chamadosAntigos = new Map(); // id -> chamado concluído antigo já buscado
const chamadosMesesPedidos = new Set(); // "AAAA-MM"
let chamadosConcluidosDesde = ""; // vazio = ainda não carregou
let chamadosTemMaisAntigos = false;
let chamadosTudoPedido = false;

function chamadosJuntarAntigos() {
  const ids = new Set(chamadosSemData.concat(chamadosComData).map((c) => c.id));
  chamadosAntigos.forEach((c, id) => { if (!ids.has(id)) (c.reservadoInicio ? chamadosComData : chamadosSemData).push(c); });
  chamadosComData.sort((a, b) => new Date(a.reservadoInicio) - new Date(b.reservadoInicio));
}

async function chamadosBuscarAntigos(pedido) {
  // O envio é um formulário: objeto vai como texto JSON.
  const dados = await pedirAoN8n("listar-chamados", { concluidos: typeof pedido === "string" ? pedido : JSON.stringify(pedido) });
  if (!dados || !dados.ok) throw new Error("sem resposta");
  const vieram = (dados.semData || []).concat(dados.comData || []).filter((c) => c.status === "Concluído");
  const novos = vieram.filter((c) => !chamadosAntigos.has(c.id));
  if (!novos.length) return vieram.length;
  novos.forEach((c) => chamadosAntigos.set(c.id, c));
  chamadosJuntarAntigos();
  desenharListaChamados();
  desenharAgenda();
  return vieram.length;
}

// Consulta: o servidor manda os concluídos de 10 em 10, do mais antigo para o mais novo (dono, 08/12/2026).
// chamadosPrefixo = quantos dos mais antigos já vieram; a lista não passa disso enquanto houver mais.
let chamadosTotalConcluidos = 0;
let chamadosPrefixo = 0;
let chamadosPaginaEmCurso = false;

function chamadosFaltamAntigos() { return chamadosTemMaisAntigos && !chamadosTudoPedido; }

async function chamadosBuscarPagina() {
  const falta = Math.min(chamadosLimite.concluidos, chamadosTotalConcluidos) - chamadosPrefixo;
  if (!chamadosFaltamAntigos() || chamadosPaginaEmCurso || falta <= 0) return;
  chamadosPaginaEmCurso = true;
  let vieram = 0;
  try {
    vieram = await chamadosBuscarAntigos({ pular: chamadosPrefixo, limite: falta });
    chamadosPrefixo += vieram;
  } catch (err) {
    mostrarChamadosListaStatus("error", "Não consegui buscar os concluídos antigos.");
  }
  chamadosPaginaEmCurso = false;
  desenharListaChamados();
}

// Chamado pelo desenho do calendário: busca os meses visíveis e os vizinhos que ainda não vieram.
function chamadosPedirPeriodo(ini, fim) {
  if (!chamadosTemMaisAntigos || chamadosTudoPedido) return;
  const folga = 28 * 24 * 3600 * 1000;
  [ini - folga, ini, fim, fim + folga].forEach((t) => {
    const mes = new Date(t).toISOString().slice(0, 7);
    if (mes + "-01" >= chamadosConcluidosDesde || chamadosMesesPedidos.has(mes)) return;
    chamadosMesesPedidos.add(mes);
    chamadosBuscarAntigos({ de: mes + "-01", ate: mes + "-31" }).catch(() => chamadosMesesPedidos.delete(mes));
  });
}

async function chamadosBuscarTudo() {
  if (!chamadosTemMaisAntigos || chamadosTudoPedido) return;
  chamadosTudoPedido = true;
  try {
    await chamadosBuscarAntigos("todos");
  } catch (err) {
    chamadosTudoPedido = false;
    mostrarChamadosListaStatus("error", "Não consegui buscar os concluídos antigos.");
  }
  desenharListaChamados();
}
let chamadoEditandoAtual = null;
let chamadoEditContatoEscolhidoId = "";
let chamadoEditLocalEscolhidoId = "";

function mostrarChamadoStatus(tipo, mensagem) {
  chamadoStatus.textContent = mensagem;
  chamadoStatus.className = `status show ${tipo}`;
}
function mostrarEditChamadoStatus(tipo, mensagem) {
  editChamadoStatus.textContent = mensagem;
  editChamadoStatus.className = `status show ${tipo}`;
}
function mostrarOrcamentoStatus(tipo, mensagem) {
  orcamentoStatus.textContent = mensagem;
  orcamentoStatus.className = `status show ${tipo}`;
}
function mostrarChamadosListaStatus(tipo, mensagem) {
  chamadosStatusEl.textContent = mensagem;
  chamadosStatusEl.className = `doc-hint ${tipo}`;
}

// ----- passo 1: busca de cliente, 100% no navegador -----

function pontuaTexto(termo, alvo) {
  const t = termo.toLowerCase();
  const a = String(alvo || "").toLowerCase();
  if (!t || !a) return 0;
  if (a === t) return 100;
  if (a.startsWith(t)) return 80;
  if (a.includes(t)) return 50;
  return 0;
}

function pontuaCadastroChamado(c, termo) {
  return Math.max(
    pontuaTexto(termo, c.razaoSocial), pontuaTexto(termo, c.nomeFantasia),
    pontuaTexto(termo, c.documento), pontuaTexto(termo, c.contato)
  );
}

async function carregarCadastrosParaChamados() {
  if (chamadosCadastrosCarregados) return;
  try {
    const dados = await pedirAoN8n("listar-cadastros", {});
    if (dados && dados.ok) {
      chamadosCadastros = dados.cadastros || [];
      chamadosCadastrosCarregados = true;
    }
  } catch (err) {
    // Falhar aqui só deixa a lista de clientes vazia -- quem chama segue em
    // frente. O que não pode é a promessa rejeitada escapar sem dono.
  }
}

// A lista só aparece depois de digitar (dono, 08/12/2026), com os 15 melhores resultados.
function desenharResultadosBuscaChamado(termo) {
  const encontrados = chamadosCadastros
    .map((c) => ({ c, pontos: pontuaCadastroChamado(c, termo) }))
    .filter((x) => x.pontos > 0)
    .sort((a, b) => b.pontos - a.pontos)
    .slice(0, 15);

  chamadosListaClientes.innerHTML = "";
  // Menu flutuante com × para fechar (como o balão do navegador): não empurra o formulário.
  const fechar = document.createElement("button");
  fechar.type = "button";
  fechar.className = "chamado-lista-fechar";
  fechar.setAttribute("aria-label", "Fechar a lista");
  fechar.textContent = "×";
  fechar.addEventListener("click", () => { chamadoListaClientesMostrar(false); chamadosBusca.blur(); });
  chamadosListaClientes.appendChild(fechar);

  if (!encontrados.length) {
    chamadosListaClientes.insertAdjacentHTML("beforeend", `<p class="doc-hint">Nenhum cliente encontrado.</p>`);
    return;
  }

  encontrados.forEach(({ c }) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "chamado-resultado-item";
    item.innerHTML = `<strong>${escapeHtml(c.razaoSocial || c.nomeFantasia)}</strong>` +
      `<span>${escapeHtml(c.documento)}${c.contato ? " · " + escapeHtml(c.contato) : ""}</span>`;
    item.addEventListener("click", () => escolherClienteChamado(c.id));
    chamadosListaClientes.appendChild(item);
  });
}

// A lista de clientes é um menu que aparece só enquanto a busca está em uso: abre ao focar/digitar e fecha ao escolher um cliente,
// apertar Esc, clicar fora ou passar o foco (Tab) para outro campo. Fica com altura máxima e rola, para não empurrar o formulário.
function chamadoListaClientesMostrar(mostrar) {
  chamadosListaClientes.classList.toggle("hidden", !mostrar);
}
chamadoListaClientesMostrar(false);
function chamadoBuscaAtualizar() {
  const termo = chamadosBusca.value.trim();
  if (termo) desenharResultadosBuscaChamado(termo);
  chamadoListaClientesMostrar(Boolean(termo) && document.activeElement === chamadosBusca);
}
chamadosBusca.addEventListener("focus", async () => {
  await carregarCadastrosParaChamados();
  chamadoBuscaAtualizar();
});
chamadosBusca.addEventListener("input", chamadoBuscaAtualizar);
chamadosBusca.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { chamadoListaClientesMostrar(false); chamadosBusca.blur(); } });
document.addEventListener("pointerdown", (ev) => {
  if (chamadosListaClientes.classList.contains("hidden")) return;
  if (ev.target.closest && ev.target.closest("#chamado-busca-cliente, #chamado-lista-clientes, .campo-x:has(#chamado-busca-cliente)")) return;
  chamadoListaClientesMostrar(false);
}, true);
document.addEventListener("focusin", (ev) => {
  if (chamadosListaClientes.classList.contains("hidden")) return;
  if (ev.target.closest && ev.target.closest("#chamado-busca-cliente, #chamado-lista-clientes")) return;
  chamadoListaClientesMostrar(false);
});

async function escolherClienteChamado(entidadeId) {
  chamadoClienteStatus.classList.remove("chamado-aviso-erro");
  chamadoClienteStatus.textContent = "Carregando dados do cliente...";
  chamadosBusca.value = "";
  chamadosListaClientes.innerHTML = "";
  chamadoListaClientesMostrar(false);

  const cad = chamadosCadastros.find((c) => c.id === entidadeId);

  let locaisResp, contatosResp;
  try {
    [locaisResp, contatosResp] = await Promise.all([
      pedirAoN8n("listar-locais", { entidadeId }),
      pedirAoN8n("listar-contatos", { entidadeId }),
    ]);
  } catch (err) {
    // Sem isto, cair a rede aqui deixava "Carregando dados do cliente..."
    // na tela pra sempre e o passo do cliente nunca terminava.
    chamadoClienteStatus.textContent = "Não consegui carregar os dados desse cliente. Tente de novo.";
    return;
  }

  const listaLocais = (locaisResp && locaisResp.locais) || [];
  const listaContatos = (contatosResp && contatosResp.contatos) || [];

  chamadoClienteEscolhido = {
    id: entidadeId,
    nome: cad ? (cad.razaoSocial || cad.nomeFantasia) : "",
    endereco: (listaLocais[0] && listaLocais[0].endereco) || "",
  };

  chamadoClienteNomeEl.textContent = chamadoClienteEscolhido.nome;
  chamadoClienteEnderecoEl.textContent = chamadoClienteEscolhido.endereco || "Sem endereço cadastrado.";

  chamadoListaLocais.innerHTML = "";
  if (listaLocais.length > 1) {
    chamadoLocalEscolhaBox.classList.remove("hidden");
    listaLocais.forEach((loc, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chamado-contato-item" + (i === 0 ? " active" : "");
      btn.textContent = loc.nome || loc.endereco || "Sem nome";
      btn.addEventListener("click", () => {
        chamadoLocalEscolhidoId = loc.id;
        chamadoClienteEscolhido.endereco = loc.endereco || "";
        chamadoClienteEnderecoEl.textContent = chamadoClienteEscolhido.endereco || "Sem endereço cadastrado.";
        chamadoListaLocais.querySelectorAll(".chamado-contato-item").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
      });
      chamadoListaLocais.appendChild(btn);
    });
    chamadoLocalEscolhidoId = listaLocais[0].id;
  } else {
    chamadoLocalEscolhaBox.classList.add("hidden");
    chamadoLocalEscolhidoId = listaLocais[0] ? listaLocais[0].id : "";
  }

  chamadoListaContatos.innerHTML = "";
  if (listaContatos.length > 1) {
    chamadoContatoEscolhaBox.classList.remove("hidden");
    listaContatos.forEach((ct, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chamado-contato-item" + (i === 0 ? " active" : "");
      btn.textContent = ct.nome || ct.whatsapps[0] || ct.emails[0] || "Sem nome";
      btn.addEventListener("click", () => {
        chamadoContatoEscolhidoId = ct.id;
        chamadoListaContatos.querySelectorAll(".chamado-contato-item").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
      });
      chamadoListaContatos.appendChild(btn);
    });
    chamadoContatoEscolhidoId = listaContatos[0].id;
  } else {
    chamadoContatoEscolhaBox.classList.add("hidden");
    chamadoContatoEscolhidoId = listaContatos[0] ? listaContatos[0].id : "";
  }

  chamadoClienteStatus.textContent = "";
  chamadoPassoCliente.classList.add("hidden");
  chamadoClienteEscolhidoBox.classList.remove("hidden");
  chamadoCamposBloqueio();

  ajustarAlturasAuto(chamadoForm.closest(".page"));
}

chamadoTrocarClienteBotao.addEventListener("click", () => {
  limparFormularioChamado();
  chamadosBusca.focus();
});

// ----- anexos -----

// A miniatura de cada anexo é um endereço de blob criado por
// URL.createObjectURL, e o navegador segura o arquivo inteiro na memória até
// alguém devolver esse endereço. Sem isso, cada foto de 5MB tirada da lista
// (ou deixada pra trás ao trocar de chamado) ficava presa até fechar o app.
function soltarAnexo(anexo) {
  if (anexo && anexo.url) URL.revokeObjectURL(anexo.url);
}

function soltarAnexos(lista) {
  (lista || []).forEach(soltarAnexo);
}

function arquivoParaBase64(arquivo) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(",")[1] || "");
    leitor.onerror = () => reject(new Error("Não consegui ler o arquivo."));
    leitor.readAsDataURL(arquivo);
  });
}

// Um input pra foto (accept="image/*") e outro pra PDF (accept="application/
// pdf"), em vez de um só misturando os dois tipos: no celular, um "accept"
// puro de imagem é o que faz o navegador abrir a galeria de fotos direto,
// em vez do gerenciador de arquivos genérico.
async function processaArquivosSelecionados(inputEl, listaArquivos, statusFn, redesenhaFn) {
  const arquivos = Array.from(inputEl.files || []);
  for (const arquivo of arquivos) {
    if (arquivo.size > 5 * 1024 * 1024) {
      statusFn("error", `"${arquivo.name}" passa de 5MB e não foi adicionado.`);
      continue;
    }
    try {
      const base64 = await arquivoParaBase64(arquivo);
      listaArquivos.push({
        filename: arquivo.name, contentType: arquivo.type || "application/octet-stream",
        base64, url: URL.createObjectURL(arquivo),
      });
    } catch (err) {
      statusFn("error", `Não consegui ler "${arquivo.name}".`);
    }
  }
  inputEl.value = "";
  redesenhaFn();
}

// O botão de anexo é um <label> disfarçado (o input de arquivo de verdade
// fica escondido) — <label> não entra na navegação por Tab nem responde a
// Enter/Espaço sozinho, então isso completa manualmente.
function ligarBotaoAnexoTeclado(labelEl) {
  labelEl.addEventListener("keydown", (evento) => {
    if (evento.key === "Enter" || evento.key === " ") {
      evento.preventDefault();
      labelEl.click();
    }
  });
}



// ----- conflito de horário -----

function formatarHoraIso(iso) {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

// ----- criar chamado -----

// Os campos do chamado ficam sempre abertos; sem cliente escolhido, tocar neles só avisa para escolher o cliente antes.
const chamadoCamposEl = document.getElementById("chamado-campos");
function chamadoCamposBloqueio() {
  if (chamadoCamposEl) chamadoCamposEl.classList.toggle("sem-cliente", !chamadoClienteEscolhido);
}
function chamadoAvisoSemCliente() {
  chamadoClienteStatus.textContent = "Selecione o cliente antes de preencher o chamado.";
  chamadoClienteStatus.classList.add("chamado-aviso-erro");
  const busca = document.getElementById("chamado-busca-cliente");
  if (busca && !chamadoPassoCliente.classList.contains("hidden")) { busca.focus(); busca.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
}
if (chamadoCamposEl) {
  chamadoCamposEl.addEventListener("pointerdown", (ev) => {
    if (chamadoClienteEscolhido) return;
    ev.preventDefault();
    chamadoAvisoSemCliente();
  }, true);
  chamadoCamposEl.addEventListener("focusin", (ev) => {
    if (chamadoClienteEscolhido) return;
    ev.target.blur();
    chamadoAvisoSemCliente();
  });
  document.getElementById("chamado-busca-cliente").addEventListener("input", () => {
    chamadoClienteStatus.classList.remove("chamado-aviso-erro");
    if (chamadoClienteStatus.textContent.startsWith("Selecione o cliente")) chamadoClienteStatus.textContent = "";
  });
}

function limparFormularioChamado() {
  chamadoClienteEscolhido = null;
  chamadoContatoEscolhidoId = "";
  chamadoLocalEscolhidoId = "";
  chamadoClienteEscolhidoBox.classList.add("hidden");
  chamadoPassoCliente.classList.remove("hidden");
  chamadoCamposBloqueio();
  chamadosBusca.value = "";
  chamadoLocalExatoInput.value = "";
  chamadoChegadaInput.value = "";
  document.getElementById("chamado-chegada-fim").value = "";
  chegadaSincronizar(chamadoChegadaInput);
  soltarAnexos(chamadoMotivosAnexos());
  [...chamadoMotivos.children].forEach((l) => { l.chamadoAnexos.length = 0; l.desenharAnexos(); });
  chamadoMotivos.querySelectorAll(".chamado-motivo-extra").forEach((l) => l.remove());
  chamadoMotivoAdicionar(false);
  chamadoDescricaoInput.value = "";
  chamadoDescricaoAjustar();
  chamadoObservacoesInput.value = "";
  chamadoDescricaoAjustar();
  mostrarChamadoStatus("neutral", "");
  // Volta pro padrão (Atendimento) -- não deixa o próximo chamado nascer
  // Orçamento só porque foi o último tipo escolhido.
  chamadoGrupoTipo.querySelectorAll(".opcao").forEach((b) => b.classList.toggle("active", b.dataset.valor === "Atendimento"));
  chamadoTipoDica.classList.add("hidden");
}

async function criarChamadoDeVerdade() {
  chamadoSalvarBotao.disabled = true;
  mostrarChamadoStatus("neutral", "Salvando...");

  const corpo = {
    clienteId: chamadoClienteEscolhido.id,
    contatoId: chamadoContatoEscolhidoId,
    localId: chamadoLocalEscolhidoId,
    tipoChamado: escolhaDoGrupo(chamadoGrupoTipo) || "Atendimento",
    localExato: chamadoLocalExatoInput.value.trim(),
    descricaoSolicitacao: chamadoMotivosTexto(),
    observacoesServico: chamadoObservacoesInput.value.trim(),
    // Chamado nasce sem agendamento -- ver CONTEXTO.md "Agendamento tirado
    // de Criar chamado" (14/09/2026). Data/horário continuam existindo no
    // registro (usados por Consultar chamados / editar), só não são mais
    // preenchidos na criação.
    data: "",
    reservadoInicio: "",
    reservadoFim: "",
    // Hora em que precisa estar no local (opcional). Não é agendamento: a
    // Agenda continua sendo quem reserva o bloco.
    horarioCombinadoCliente: chamadoChegadaInput.value,
    horarioCombinadoFim: document.getElementById("chamado-chegada-fim").value,
    // Viaja como texto JSON num campo só, mesmo padrão de "locais"/"contatos"
    // no Cadastro: URLSearchParams não sabe serializar um array de verdade.
    anexos: JSON.stringify(chamadoMotivosAnexos().map((a) => ({ filename: a.filename, contentType: a.contentType, base64: a.base64 }))),
  };

  let resposta;
  try {
    resposta = await pedirAoN8n("criar-chamado", corpo);
  } catch (err) {
    chamadoSalvarBotao.disabled = false;
    mostrarChamadoStatus("error", "Não consegui falar com o servidor.");
    return;
  }

  chamadoSalvarBotao.disabled = false;
  if (!resposta || !resposta.ok) {
    mostrarChamadoStatus("error", (resposta && resposta.mensagem) || "Não consegui criar o chamado.");
    return;
  }

  mostrarToast(resposta.mensagem);
  limparFormularioChamado();
  await carregarChamados();
}

chamadoForm.addEventListener("submit", async (evento) => {
  evento.preventDefault();

  if (!chamadoClienteEscolhido) {
    mostrarChamadoStatus("error", "Escolha um cliente primeiro.");
    return;
  }

  await criarChamadoDeVerdade();
});

// ----- lista da Agenda -----

function statusClasseChamado(status) {
  if (status === "Aguardando confirmação de data") return "chamado-status-aguardando";
  if (status === "Agendado") return "chamado-status-agendado";
  if (status === "Em andamento") return "chamado-status-andamento";
  if (status === "Cancelado") return "chamado-status-cancelado";
  if (status === "Concluído") return "chamado-status-concluido";
  return "";
}

function chamadoMenusFechar() {
  document.querySelectorAll(".chamado-card.menu-aberto").forEach((k) => k.classList.remove("menu-aberto"));
}
document.addEventListener("click", (e) => { if (!e.target.closest(".chamado-menu-botao")) chamadoMenusFechar(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") chamadoMenusFechar(); });
function montarCardChamado(c, comData, termos = [], opcoes = {}) {
  const card = document.createElement("div");
  card.className = "chamado-card";

  let horarioTexto = "";
  if (comData && c.reservadoInicio) {
    const dataFmt = new Date(c.reservadoInicio).toLocaleDateString("pt-BR");
    // Dia marcado na Agenda mas sem horário exato ainda: o registro fica com
    // Reservado_Inicio e SEM Reservado_Fim (ver CONTEXTO.md, Agenda
    // operacional). Sem esse caso, a linha saía como "Invalid Date".
    const horas = c.reservadoFim
      ? `${formatarHoraIso(c.reservadoInicio)} às ${formatarHoraIso(c.reservadoFim)}`
      : "horário ainda não definido";
    horarioTexto = `<p class="chamado-card-horario">${dataFmt} · ${horas}` +
      `${horarioCombinadoTexto(c) ? ` (combinado: ${escapeHtml(horarioCombinadoTexto(c))})` : ""}</p>`;
  }

  const criadoTexto = c.criadoEm
    ? `<p class="doc-hint chamado-card-criado">Criado em ${new Date(c.criadoEm).toLocaleDateString("pt-BR")} às ${formatarHoraIso(c.criadoEm)}${horarioCombinadoTexto(c) ? `<span class="chamado-card-combinado"><span class="chamado-card-relogio">⏰</span> ${escapeHtml(horarioCombinadoTexto(c))}</span>` : ""}</p>`
    : "";

  // Cancelado e Concluído continuam aparecendo na lista -- só não fazem
  // sentido os botões de novo pra quem já chegou num dos dois.
  const jaCancelado = c.status === "Cancelado";
  const jaConcluido = c.status === "Concluído";
  // Em andamento: concluir/cancelar/orçamento ficam pro fim do atendimento,
  // na aba Atendimento -- aqui só abre ele.
  const emAndamento = c.status === "Em andamento";
  const podeAgir = !jaCancelado && !jaConcluido && !emAndamento;
  const podeIniciar = comData && podeIniciarAtendimento(c);

  // Orçamento é o mesmo registro, só com um campo de tipo a mais -- em
  // branco conta como Atendimento (chamado de antes deste campo existir).
  // "Concluir" não faz sentido pra um orçamento que ainda não virou
  // atendimento de verdade (ver CONTEXTO.md, chamado de orçamento).
  const ehOrcamento = c.tipoChamado === "Orçamento";
  const orcamentoPronto = c.orcamentoSituacao === "Finalizado";

  // realcar() = escapeHtml() + <mark> nos trechos que a busca encontrou. Com
  // a busca vazia ele se comporta igual ao escapeHtml de antes.
  const rc = (t) => realcar(t, termos);

  let orcamentoTexto = "";
  if (ehOrcamento && orcamentoPronto) {
    const material = Number(c.orcamentoValorMaterial) || 0;
    const maoDeObra = Number(c.orcamentoValorMaoDeObra) || 0;
    const quebrado = material + maoDeObra;
    const valor = quebrado > 0 ? quebrado : (Number(c.orcamentoValorAproximado) || 0);
    orcamentoTexto = `<p class="chamado-card-orcamento">${escapeHtml(dinheiro(valor))}` +
      `${c.orcamentoFormaPagamento ? " · " + rc(c.orcamentoFormaPagamento) : ""}</p>`;
    if (c.orcamentoDetalhes) orcamentoTexto += `<p class="doc-hint">${rc(c.orcamentoDetalhes)}</p>`;
  }

  card.innerHTML = `
    ${ehOrcamento ? `<span class="chamado-tipo-badge">Orçamento${orcamentoPronto ? "" : " · em aberto"}</span>` : ""}
    <div class="chamado-card-nome-linha"><div class="chamado-card-linha1"><span class="chamado-numero">#${rc(c.numero)}</span><strong>${rc(c.clienteNome)}</strong><span class="chamado-status-badge ${statusClasseChamado(c.status)}">${escapeHtml(c.status === "Aguardando confirmação de data" ? "Aguardando agendamento" : c.status)}</span>${(emAndamento || podeIniciar || podeAgir) ? `<button type="button" class="chamado-menu-botao" aria-label="Mais opções" aria-haspopup="true" title="Mais opções"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="19" r="1.9"/></svg></button>` : ""}</div><div class="chamado-card-linha2">${c.contatoNome ? (() => { const nome = String(c.contatoNome); const m = nome.match(/^([^([]*?)(\s*[([].*)?$/); return `<p class="doc-hint chamado-card-contato">Contato: <b class="chamado-contato-nome">${rc((m[1] || nome).trim())}</b>${m[2] ? rc(m[2]) : ""}</p>`; })() : ""}${criadoTexto}</div></div>
    <p class="doc-hint chamado-card-endereco">${rc(c.enderecoCopia)}${c.localExato ? " · " + rc(c.localExato) : ""}</p>
    <div class="chamado-card-descricao">${String(c.descricaoSolicitacao || "").split("\n").map((t) => t.trim()).filter(Boolean).map((t) => `<p>${rc(t)}</p>`).join("")}</div>
    ${horarioTexto}
    ${orcamentoTexto}
    <div class="chamado-card-acoes">
      ${emAndamento ? `<button type="button" class="botao-abrir-atendimento">▶ Abrir atendimento</button>` : ""}
      ${podeIniciar ? `<button type="button" class="botao-iniciar-atendimento">${escapeHtml(rotuloIniciarAtendimento(c))}</button>` : ""}
      ${ehOrcamento && podeAgir ? `<button type="button" class="botao-secundario botao-finalizar-orcamento">${orcamentoPronto ? "Editar orçamento" : "Finalizar orçamento"}</button>` : ""}
      ${ehOrcamento && podeAgir && orcamentoPronto ? `<button type="button" class="botao-secundario botao-transformar-atendimento">Transformar em atendimento</button>` : ""}
      ${!ehOrcamento && podeAgir ? `<button type="button" class="botao-secundario botao-concluir-chamado">Marcar concluído</button>` : ""}
      ${podeAgir ? `<button type="button" class="botao-secundario botao-perigo botao-cancelar-chamado">Cancelar chamado</button>` : ""}
    </div>
  `;

  // Botao de 3 pontinhos (canto superior direito): abre a lista com as acoes que antes eram botoes no rodape do cartao.
  const menuBotao = card.querySelector(".chamado-menu-botao");
  if (menuBotao) {
    card.querySelector(".chamado-card-nome-linha").classList.add("tem-menu");
    menuBotao.addEventListener("click", (evento) => {
      evento.stopPropagation();
      const abrir = !card.classList.contains("menu-aberto");
      chamadoMenusFechar();
      card.classList.toggle("menu-aberto", abrir);
      menuBotao.setAttribute("aria-expanded", abrir ? "true" : "false");
    });
    card.querySelector(".chamado-card-acoes").addEventListener("click", () => chamadoMenusFechar());
  }

  // Tocar no cartão edita o chamado (sem botão "Editar", pedido do dono 31/10/2026).
  // Os botões do cartão continuam fazendo só o que dizem; selecionar texto não abre.
  if (!opcoes.semEditar) { // na fila da Agenda o clique tem outro papel (arrastar / pular para o bloco)
    card.classList.add("chamado-card-editavel");
    card.title = "Toque para editar o chamado";
    card.addEventListener("click", (evento) => {
      if (evento.target.closest("button, a, input, select, textarea")) return;
      if (String(window.getSelection && window.getSelection()).trim()) return;
      abrirEdicaoChamado(c);
    });
  }

  const abrirAtendimentoBotao = card.querySelector(".botao-abrir-atendimento");
  if (abrirAtendimentoBotao) abrirAtendimentoBotao.addEventListener("click", () => abrirAtendimentoDoChamado(c.id));
  const iniciarBotao = card.querySelector(".botao-iniciar-atendimento");
  if (iniciarBotao) iniciarBotao.addEventListener("click", () => iniciarAtendimento(c));

  const finalizarBotao = card.querySelector(".botao-finalizar-orcamento");
  if (finalizarBotao) finalizarBotao.addEventListener("click", () => abrirFinalizarOrcamento(c));

  const transformarBotao = card.querySelector(".botao-transformar-atendimento");
  if (transformarBotao) {
    transformarBotao.addEventListener("click", () => {
      if (!confirm(`Cliente aceitou o orçamento do Chamado #${c.numero} (${c.clienteNome})? Ele vai virar um atendimento normal.`)) return;
      transformarBotao.disabled = true;
      transformarBotao.textContent = "Transformando...";
      transformarEmAtendimento(c.id, transformarBotao);
    });
  }

  const concluirBotao = card.querySelector(".botao-concluir-chamado");
  if (concluirBotao) {
    concluirBotao.addEventListener("click", () => {
      if (!confirm(`Marcar o Chamado #${c.numero} (${c.clienteNome}) como concluído?`)) return;
      concluirBotao.disabled = true;
      concluirBotao.textContent = "Marcando...";
      concluirChamado(c.id, concluirBotao);
    });
  }

  const cancelarBotao = card.querySelector(".botao-cancelar-chamado");
  if (cancelarBotao) {
    cancelarBotao.addEventListener("click", () => {
      // Pergunta de verdade (confirm nativo) em vez do botão virar vermelho
      // esperando um segundo toque -- esse formato ficava parecendo travado
      // quando a pessoa não completava o segundo toque na hora (voltava
      // depois e via só um botão vermelho sem explicação nenhuma).
      if (!confirm(`Cancelar o Chamado #${c.numero} (${c.clienteNome})?`)) return;
      cancelarBotao.disabled = true;
      cancelarBotao.textContent = "Cancelando...";
      cancelarChamado(c.id, cancelarBotao);
    });
  }

  return card;
}

// Mesmo formato do cancelar: muda na tela na hora (sem esperar outra rodada
// de rede) e ainda assim recarrega de verdade em seguida.
async function concluirChamado(id, botao) {
  let resposta;
  try {
    resposta = await pedirAoN8n("reagendar-chamado", { chamadoId: id, concluir: "true" });
  } catch (err) {
    resposta = null;
  }
  if (resposta && resposta.ok) {
    const alvo = chamadosSemData.find((c) => c.id === id) || chamadosComData.find((c) => c.id === id);
    if (alvo) alvo.status = "Concluído";
    desenharListaChamados();
    if (chamadosPaginaCarregada) agendaRedesenhar();
    await carregarChamados();
  } else {
    if (botao) {
      botao.disabled = false;
      botao.textContent = "Marcar concluído";
    }
    mostrarChamadosListaStatus("error", (resposta && resposta.mensagem) || "Não consegui marcar como concluído.");
  }
}

// Mesmo formato de cancelar/concluir -- muda na tela na hora, recarrega de
// verdade em seguida. Sem volta por aqui de propósito (ver comentário no
// workflow reagendar-chamado.json).
async function transformarEmAtendimento(id, botao) {
  let resposta;
  try {
    resposta = await pedirAoN8n("reagendar-chamado", { chamadoId: id, transformarEmAtendimento: "true" });
  } catch (err) {
    resposta = null;
  }
  if (resposta && resposta.ok) {
    const alvo = chamadosSemData.find((c) => c.id === id) || chamadosComData.find((c) => c.id === id);
    if (alvo) alvo.tipoChamado = "Atendimento";
    desenharListaChamados();
    if (chamadosPaginaCarregada) agendaRedesenhar();
    await carregarChamados();
  } else {
    if (botao) {
      botao.disabled = false;
      botao.textContent = "Transformar em atendimento";
    }
    mostrarChamadosListaStatus("error", (resposta && resposta.mensagem) || "Não consegui transformar em atendimento.");
  }
}

async function cancelarChamado(id, botao) {
  let resposta;
  try {
    resposta = await pedirAoN8n("reagendar-chamado", { chamadoId: id, cancelar: "true" });
  } catch (err) {
    resposta = null;
  }
  if (resposta && resposta.ok) {
    // Continua na tela, só muda de status (o dono pediu explicitamente: um
    // chamado cancelado não some, fica marcado "Cancelado" em vermelho --
    // ver CONTEXTO.md 16/09/2026). Atualiza na hora, sem esperar uma
    // segunda rodada de rede, e ainda assim recarrega de verdade em
    // seguida, pra pegar qualquer outra mudança.
    const alvo = chamadosSemData.find((c) => c.id === id) || chamadosComData.find((c) => c.id === id);
    if (alvo) alvo.status = "Cancelado";
    desenharListaChamados();
    if (chamadosPaginaCarregada) agendaRedesenhar();
    await carregarChamados();
  } else {
    // Se deu errado, o botão precisa voltar a funcionar -- senão fica
    // preso em "Cancelando..." pra sempre.
    if (botao) {
      botao.disabled = false;
      botao.textContent = "Cancelar chamado";
    }
    mostrarChamadosListaStatus("error", (resposta && resposta.mensagem) || "Não consegui cancelar.");
  }
}

// ----- Busca e filtros de "Consultar chamados" -----
// Peneira no navegador, em cima das listas que já vieram do n8n: digitar
// não pede nada pela rede. Por isso a busca continua funcionando com o
// túnel fora do ar, e responde na hora.

let chamadosFiltroAtivo = "todos";
// Legenda de status (igual a da Agenda): liga/desliga cada grupo. Cancelado nao aparece em lugar nenhum.
const chamadosFiltroStatus = { confirmado: true, aguardando: true, andamento: true, concluido: true };
function chamadoStatusLigado(c) {
  if (c.status === "Cancelado") return false; // cancelado some da lista (dono, 03/12/2026); o registro continua guardado
  return chamadosFiltroStatus[agendaClasseStatus(c.status, Boolean(c.reservadoInicio))];
}
function chamadosCanceladosLista() {
  return chamadosSemData.concat(chamadosComData)
    .filter((c) => c.status === "Cancelado")
    .sort((x, y) => (Number(x.numero) || 0) - (Number(y.numero) || 0));
}
function chamadosCanceladosDesenhar() {
  const lista = chamadosCanceladosLista();
  const alvo = document.getElementById("lista-chamados-cancelados");
  alvo.innerHTML = "";
  lista.forEach((c) => alvo.appendChild(montarCardChamado(c, Boolean(c.reservadoInicio), [], { semEditar: true })));
  document.getElementById("chamados-cancelados-vazio").classList.toggle("hidden", lista.length > 0);
}
function chamadosCanceladosAbrir(abrir) {
  document.getElementById("subpage-ch-consultar").classList.toggle("vendo-cancelados", abrir);
  document.getElementById("chamados-cancelados-vista").classList.toggle("hidden", !abrir);
  if (abrir) { chamadosCanceladosDesenhar(); window.scrollTo(0, 0); }
}
document.getElementById("chamados-cancelados-botao").addEventListener("click", () => chamadosCanceladosAbrir(true));
document.getElementById("chamados-cancelados-voltar").addEventListener("click", () => chamadosCanceladosAbrir(false));
function chamadosLegendaAtualizar() {
  const contagem = { confirmado: 0, aguardando: 0, andamento: 0, concluido: 0 };
  chamadosComData.concat(chamadosSemData).forEach((c) => {
    if (c.status !== "Cancelado") contagem[agendaClasseStatus(c.status, Boolean(c.reservadoInicio))]++;
  });
  document.querySelector("#chamados-cancelados-botao b").textContent = String(chamadosCanceladosLista().length);
  if (document.getElementById("subpage-ch-consultar").classList.contains("vendo-cancelados")) chamadosCanceladosDesenhar();
  document.querySelectorAll("#chamados-legenda .agenda-chip").forEach((b) => {
    const k = b.dataset.status, ligado = Boolean(chamadosFiltroStatus[k]);
    b.classList.toggle("on", ligado);
    b.setAttribute("aria-pressed", String(ligado));
    // Com concluídos antigos ainda no servidor, o número é o total de lá.
    b.querySelector("b").textContent = String(k === "concluido" && chamadosFaltamAntigos() ? chamadosTotalConcluidos : contagem[k]);
  });
}

// Tira acento e caixa. "sao" acha "São", "MONTE" acha "monte". (semAcento()
// está definida lá em cima, perto de normalizarTexto -- mesma função, os dois
// lugares que precisavam disso.)
function normalizarBusca(texto) {
  return semAcento(String(texto ?? "").normalize("NFD")).toLowerCase();
}

// Mesma normalização, mas devolvendo junto o mapa de posições: cada letra do
// texto normalizado aponta pra letra que a originou. Tirar acento muda o
// tamanho da string ("ç" vira "c" + um acento que some), então sem esse mapa
// os índices do trecho encontrado não serviriam pra realçar o texto original.
function normalizarComMapa(original) {
  let normal = "";
  const mapa = [];
  for (let i = 0; i < original.length; i++) {
    const limpo = semAcento(original[i].normalize("NFD")).toLowerCase();
    for (let j = 0; j < limpo.length; j++) {
      normal += limpo[j];
      mapa.push(i);
    }
  }
  return { normal, mapa };
}

// Cada palavra digitada é um termo, e todos precisam bater (não é "ou").
// O "#" some porque "#11" e "11" são a mesma busca pra quem digita.
function termosDaBusca(texto) {
  return normalizarBusca(texto)
    .split(/\s+/)
    .map((t) => t.replace(/^#/, ""))
    .filter(Boolean);
}

// Tudo que dá pra procurar num chamado, junto. A data entra já formatada
// (dd/mm/aaaa) pra quem digita "16/09" achar o dia, e o status entra pra
// "cancelado"/"agendado" funcionarem como busca sem precisar de botão.
function textoBuscavelChamado(c) {
  return [
    "#" + c.numero,
    c.clienteNome,
    c.enderecoCopia,
    c.localExato,
    c.descricaoSolicitacao,
    c.contatoNome,
    c.contatoWhatsApp,
    c.status,
    c.tipoChamado === "Orçamento" ? "Orçamento" : "",
    c.horarioCombinadoCliente,
    c.horarioCombinadoFim,
    c.reservadoInicio ? new Date(c.reservadoInicio).toLocaleDateString("pt-BR") : "",
  ].filter(Boolean).join(" ");
}

// Só os dígitos do que foi digitado, tudo junto. É o que faz um telefone
// copiado com máscara -- "(47) 98417-1428", que o split por espaço quebraria
// em dois pedaços inúteis -- achar "5547984171428" mesmo assim.
function digitosDaBusca(texto) {
  return String(texto ?? "").replace(/\D/g, "");
}

function chamadoCombina(c, termos, digitosBusca) {
  if (!termos.length) return true;
  const alvo = normalizarBusca(textoBuscavelChamado(c));
  const digitos = alvo.replace(/\D/g, "");

  // Atalho pra número digitado com pontuação: vale sozinho, antes da regra
  // palavra por palavra. A partir de 3 dígitos pra "47" não casar com meia
  // lista por acaso.
  if (digitosBusca.length >= 3 && digitos.includes(digitosBusca)) return true;

  return termos.every((t) => {
    if (alvo.includes(t)) return true;
    const so = t.replace(/\D/g, "");
    return so.length >= 3 && digitos.includes(so);
  });
}

function chamadoPassaFiltro(c) {
  if (chamadosFiltroAtivo === "todos") return true;
  if (chamadosFiltroAtivo === "cancelado") return c.status === "Cancelado";
  if (chamadosFiltroAtivo === "sem-data") return !c.reservadoInicio && c.status !== "Cancelado";

  // Daqui pra baixo são os filtros por tempo. Cancelado e Concluído nunca
  // entram: nenhum dos dois ocupa mais espaço na agenda, então não são "o
  // que tem pra hoje".
  if (c.status === "Cancelado" || c.status === "Concluído" || !c.reservadoInicio) return false;
  const inicio = new Date(c.reservadoInicio);
  const dia = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate());
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  if (chamadosFiltroAtivo === "hoje") return dia.getTime() === hoje.getTime();
  if (chamadosFiltroAtivo === "mes") return dia.getFullYear() === hoje.getFullYear() && dia.getMonth() === hoje.getMonth();
  if (chamadosFiltroAtivo === "semana") {
    const limite = new Date(hoje);
    limite.setDate(limite.getDate() + 7);
    return dia >= hoje && dia < limite;
  }
  return true;
}

// Escapa o texto e marca o que a busca encontrou, numa passada só. Tem que
// ser junto: escapar depois comeria as marcas, e marcar depois de escapar
// poderia acertar dentro de um "&amp;" e quebrar o HTML.
function realcar(texto, termos) {
  const bruto = String(texto ?? "");
  if (!termos || !termos.length || !bruto) return escapeHtml(bruto);

  const { normal, mapa } = normalizarComMapa(bruto);
  const faixas = [];
  termos.forEach((t) => {
    let de = 0;
    for (;;) {
      const achou = normal.indexOf(t, de);
      if (achou < 0) break;
      const fim = mapa[achou + t.length - 1];
      faixas.push([mapa[achou], (fim === undefined ? bruto.length - 1 : fim) + 1]);
      de = achou + 1;
    }
  });
  if (!faixas.length) return escapeHtml(bruto);

  // Termos que se sobrepõem virariam <mark> dentro de <mark>: junta antes.
  faixas.sort((a, b) => a[0] - b[0]);
  const juntas = [faixas[0]];
  for (let i = 1; i < faixas.length; i++) {
    const ultima = juntas[juntas.length - 1];
    if (faixas[i][0] <= ultima[1]) ultima[1] = Math.max(ultima[1], faixas[i][1]);
    else juntas.push(faixas[i]);
  }

  let saida = "";
  let pos = 0;
  juntas.forEach(([ini, fim]) => {
    saida += escapeHtml(bruto.slice(pos, ini)) + "<mark>" + escapeHtml(bruto.slice(ini, fim)) + "</mark>";
    pos = fim;
  });
  return saida + escapeHtml(bruto.slice(pos));
}

function limparBuscaEFiltros() {
  chamadosBuscaInput.value = "";
  chamadosFiltroAtivo = "todos";
  Object.keys(chamadosFiltroStatus).forEach((k) => { chamadosFiltroStatus[k] = true; });
  marcarFiltroAtivo();
  desenharListaChamados();
}

function marcarFiltroAtivo() {
  const menu = document.getElementById("chamados-filtro-menu");
  menu.querySelectorAll("button").forEach((b) => {
    const ativo = b.dataset.filtro === chamadosFiltroAtivo;
    b.classList.toggle("ativo", ativo);
    if (ativo) document.getElementById("chamados-filtro-rotulo").textContent = b.textContent;
  });
}

// Em andamento, Agendados e Concluídos desenham 10 por vez, os mais antigos primeiro (dono, 08/12/2026).
const CHAMADOS_POR_VEZ = 10;
const chamadosLimite = { andamento: CHAMADOS_POR_VEZ, agendados: CHAMADOS_POR_VEZ, concluidos: CHAMADOS_POR_VEZ };

function chamadosDesenharGrupo(grupo, lista, chamados, termos) {
  const pedaco = document.createDocumentFragment();
  chamados.slice(0, chamadosLimite[grupo]).forEach((c) => pedaco.appendChild(montarCardChamado(c, true, termos)));
  lista.innerHTML = "";
  lista.appendChild(pedaco);
  document.querySelector(`.chamados-exibir-mais[data-grupo="${grupo}"]`).classList.toggle("hidden", chamados.length <= chamadosLimite[grupo]);
}

document.querySelectorAll(".chamados-exibir-mais").forEach((botao) => botao.addEventListener("click", () => {
  chamadosLimite[botao.dataset.grupo] += CHAMADOS_POR_VEZ;
  desenharListaChamados();
  if (botao.dataset.grupo === "concluidos") chamadosBuscarPagina();
}));

function desenharListaChamados() {
  const termos = termosDaBusca(chamadosBuscaInput.value);
  const digitosBusca = digitosDaBusca(chamadosBuscaInput.value);
  const peneirando = termos.length > 0 || chamadosFiltroAtivo !== "todos" || Object.values(chamadosFiltroStatus).some((v) => !v);
  const cabe = (c) => chamadoPassaFiltro(c) && chamadoStatusLigado(c) && chamadoCombina(c, termos, digitosBusca);
  chamadosLegendaAtualizar();

  const porNumero = (x, y) => (Number(x.numero) || 0) - (Number(y.numero) || 0); // do mais antigo (menor número) ao mais recente
  const semData = chamadosSemData.filter((c) => c.status !== "Concluído" && cabe(c)).sort(porNumero);
  const comDataTodos = chamadosComData.filter(cabe).sort(porNumero);
  const concluidos = chamadosSemData.filter(cabe).concat(comDataTodos).filter((c) => c.status === "Concluído").sort(porNumero);
  const emAndamento = comDataTodos.filter((c) => c.status === "Em andamento"); // seção própria (dono, 08/12/2026)
  const comData = comDataTodos.filter((c) => c.status !== "Concluído" && c.status !== "Em andamento");

  // Monta fora da tela e encaixa de uma vez: com a lista inteira sendo
  // redesenhada a cada tecla, um appendChild por card faria o navegador
  // recalcular o layout N vezes por letra digitada.
  chamadosSemDataBloco.classList.toggle("hidden", semData.length === 0);
  const pedacoSemData = document.createDocumentFragment();
  semData.forEach((c) => pedacoSemData.appendChild(montarCardChamado(c, false, termos)));
  listaChamadosSemData.innerHTML = "";
  listaChamadosSemData.appendChild(pedacoSemData);

  chamadosComDataBloco.classList.toggle("hidden", comData.length === 0);
  chamadosDesenharGrupo("agendados", listaChamadosComData, comData, termos);

  document.getElementById("chamados-andamento-bloco").classList.toggle("hidden", emAndamento.length === 0);
  chamadosDesenharGrupo("andamento", document.getElementById("lista-chamados-andamento"), emAndamento, termos);

  const blocoConcluidos = document.getElementById("chamados-concluidos-bloco");
  const maisAntigos = chamadosFaltamAntigos() && chamadosFiltroStatus.concluido;
  blocoConcluidos.classList.toggle("hidden", concluidos.length === 0 && !maisAntigos);
  chamadosDesenharGrupo("concluidos", document.getElementById("lista-chamados-concluidos"),
    maisAntigos ? concluidos.slice(0, chamadosPrefixo) : concluidos, termos);
  if (maisAntigos) document.querySelector('.chamados-exibir-mais[data-grupo="concluidos"]').classList.toggle("hidden", chamadosTotalConcluidos <= chamadosLimite.concluidos);

  const total = chamadosSemData.concat(chamadosComData).filter((c) => c.status !== "Cancelado").length;
  const mostrando = semData.length + comData.length + emAndamento.length + concluidos.length;

  // "Não achei" e "não tem nenhum" são situações diferentes, e quem lê
  // precisa saber qual das duas é -- senão parece que sumiu tudo.
  chamadosVazioEl.classList.toggle("hidden", mostrando > 0);
  chamadosVazioTexto.textContent = peneirando
    ? "Nenhum chamado bate com essa busca."
    : "Nenhum chamado por aqui ainda.";
  chamadosLimparTudoBotao.classList.toggle("hidden", !peneirando);

  chamadosContagemEl.textContent = peneirando && total
    ? `${mostrando} de ${total} ${total === 1 ? "chamado" : "chamados"}`
    : "";

  chamadosBuscaLimpar.classList.toggle("hidden", !chamadosBuscaInput.value);
}

chamadosBuscaInput.addEventListener("input", () => {
  desenharListaChamados();
  if (chamadosBuscaInput.value.trim()) chamadosBuscarTudo(); // a busca alcança também os concluídos antigos
});

chamadosBuscaInput.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !chamadosBuscaInput.value) return;
  chamadosBuscaInput.value = "";
  desenharListaChamados();
});

chamadosBuscaLimpar.addEventListener("click", () => {
  chamadosBuscaInput.value = "";
  chamadosBuscaInput.focus();
  desenharListaChamados();
});

// Um ouvinte no grupo todo, não um por botão: assim não sobra listener
// pendurado se algum filtro for adicionado ou tirado do HTML depois.
function chamadosFiltroMenuFechar() {
  document.getElementById("chamados-filtro-menu").classList.add("hidden");
  document.getElementById("chamados-filtro-botao").setAttribute("aria-expanded", "false");
}
document.getElementById("chamados-legenda").addEventListener("click", (ev) => {
  const chip = ev.target.closest(".agenda-chip");
  if (!chip) return;
  chamadosFiltroStatus[chip.dataset.status] = !chamadosFiltroStatus[chip.dataset.status];
  desenharListaChamados();
});
chamadosFiltrosEl.addEventListener("click", (event) => {
  const botao = document.getElementById("chamados-filtro-botao");
  const menu = document.getElementById("chamados-filtro-menu");
  if (event.target.closest("#chamados-filtro-botao")) {
    const abrir = menu.classList.contains("hidden");
    menu.classList.toggle("hidden", !abrir);
    botao.setAttribute("aria-expanded", abrir ? "true" : "false");
    return;
  }
  const item = event.target.closest("#chamados-filtro-menu button");
  if (!item) return;
  chamadosFiltroAtivo = item.dataset.filtro;
  marcarFiltroAtivo();
  chamadosFiltroMenuFechar();
  desenharListaChamados();
});
document.addEventListener("click", (e) => { if (!e.target.closest("#chamados-filtros")) chamadosFiltroMenuFechar(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") chamadosFiltroMenuFechar(); });

chamadosLimparTudoBotao.addEventListener("click", limparBuscaEFiltros);

// Rótulo de grupo pra Agenda -- identifica o quão perto de hoje o chamado
// foi criado, do jeito mais grosso que ainda faz sentido (dia/semana/mês/
// ano). A lista está em ordem crescente (mais antigo primeiro), então o
// rótulo muda conforme desenharAgenda percorre -- não é um calendário de
// verdade, só o suficiente pra situar sem virar outra tela.
function rotuloAgendaGrupo(iso, agora) {
  const d = new Date(iso);
  const inicioDia = (data) => new Date(data.getFullYear(), data.getMonth(), data.getDate());
  const diffDias = Math.round((inicioDia(agora) - inicioDia(d)) / 86400000);
  if (diffDias <= 0) return "Hoje";
  if (diffDias === 1) return "Ontem";
  if (diffDias < 7) return "Esta semana";
  if (d.getFullYear() === agora.getFullYear() && d.getMonth() === agora.getMonth()) return "Este mês";
  if (d.getFullYear() === agora.getFullYear()) return "Este ano";
  return String(d.getFullYear());
}

// ===================== Agenda: linha do tempo =====================
//
// Uma linha do tempo vertical só, contínua, que MUDA DE ESCALA (ano até
// minuto) em vez de trocar de tela. Nada é desenhado "pro tempo todo": a
// tela desenha uma JANELA de tempo em volta de onde a pessoa está olhando,
// e essa janela anda junto com a rolagem (ver agendaConferirBordas). Por
// isso a quantidade de coisa na tela fica sempre parecida, em qualquer
// escala e em qualquer ano.
//
// Tudo é contado no relógio de Brasília (-03:00), o mesmo fuso que o n8n
// grava no Airtable -- não no fuso do aparelho. "Parede" abaixo quer dizer
// justamente isso: o instante deslocado pro fuso fixo, pra poder usar
// getUTCHours()/etc. sem depender de onde o aparelho acha que está.

const AGENDA_FUSO_MIN = -180;
const MS_MIN = 60000, MS_HORA = 3600000, MS_DIA = 86400000;

const AGENDA_SNAP_MIN = 15;            // o encaixe pedido: 15 em 15 minutos
const AGENDA_DURACAO_PADRAO_MIN = 60;  // chamado sem duração nasce com 1h
const AGENDA_DIA_INICIO_H = 8;         // só pra SUGERIR horário livre
const AGENDA_DIA_FIM_H = 18;
const AGENDA_MARGEM_AUTO_PX = 70;      // perto da borda = rola sozinho
const AGENDA_AUTO_ESPERA_MAX_MS = 70;  // longe da borda: devagar
const AGENDA_AUTO_ESPERA_MIN_MS = 16;  // colado na borda: rápido
const AGENDA_ESPERA_TROCA_MS = 900;    // segurar em cima de outro bloco
const AGENDA_ESPERA_ZOOM_MS = 450;     // segurar em cima de um nível de zoom
const AGENDA_ARRASTE_MINIMO_PX = 4;    // menos que isso ainda é um clique
const AGENDA_TELAS_JANELA = 3;         // telas de tempo desenhadas por lado
const AGENDA_HISTORICO_MAX = 60;

// px por minuto de cada escala. Pensado como "o que cabe numa tela de ~640px":
// um ano inteiro, um mês, uma semana, um dia -- e daí pra baixo o horário vai
// abrindo até dar pra pegar de 15 em 15 minutos com folga.
// `precisa` diz se naquela escala dá pra escolher HORÁRIO; nas escalas largas
// só dá pra escolher o DIA, e aí o chamado fica marcado sem horário (o pedido
// foi explícito: não inventar um horário que a pessoa não escolheu).
const AGENDA_NIVEIS = [
  { id: "ano", rotulo: "Ano", pxPorMin: 640 / (365 * 1440), precisa: false },
  { id: "mes", rotulo: "Mês", pxPorMin: 640 / (30 * 1440), precisa: false },
  { id: "semana", rotulo: "Semana", pxPorMin: 640 / (7 * 1440), precisa: false },
  { id: "dia", rotulo: "Dia", pxPorMin: 640 / 1440, precisa: true },
  { id: "hora", rotulo: "Hora", pxPorMin: 2, precisa: true },
  { id: "minuto", rotulo: "Minuto", pxPorMin: 4, precisa: true },
];

// ----- relógio de Brasília -----

function agParede(ms) { return ms + AGENDA_FUSO_MIN * MS_MIN; }
function agAgora() { return agParede(Date.now()); }
function agDeIso(iso) { return agParede(new Date(iso).getTime()); }
function agDia(parede) { return Math.floor(parede / MS_DIA) * MS_DIA; }
function agDataStr(parede) { return new Date(parede).toISOString().slice(0, 10); }
function agHoraStr(parede) {
  const d = new Date(parede);
  return String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
}
// Formata sempre em UTC de propósito: "parede" já é o horário de Brasília
// deslocado, então deixar o navegador aplicar o fuso dele de novo erraria.
function agFmt(parede, opcoes) {
  return new Date(parede).toLocaleDateString("pt-BR", Object.assign({ timeZone: "UTC" }, opcoes));
}
function agendaDuracaoTexto(ms) {
  const min = Math.max(0, Math.round(ms / MS_MIN));
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m}min`;
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

// ----- estado da tela -----

let agendaNivelId = "hora";
let agendaJanelaInicio = 0;   // parede ms
let agendaJanelaFim = 0;      // parede ms
let agendaAjustandoJanela = false;
let agendaPosicionada = false;
let agArraste = null;
let agendaHistorico = [];
let agendaHistoricoPos = 0;
// AGENDA FUNCOES ROBSON: estado das funções novas (visão em semana, filtros). Ver o bloco "AGENDA FUNCOES ROBSON" mais abaixo.
// LINHA DO TEMPO DESLIGADA (religar: trocar AGENDA_LINHA_LIGADA para true aqui, tirar o "display: none" de
// .agenda-vista, .agenda-zoom, .agenda-dia-barra e .agenda-viewport no bloco "LINHA DO TEMPO DESLIGADA" do style.css e
// começar com agendaVista = "linha"). O código da linha do tempo continua todo aí, só não é mostrado.
const AGENDA_LINHA_LIGADA = false;
let agendaVista = AGENDA_LINHA_LIGADA ? "linha" : "semana"; // "linha" (a de sempre) | "semana" (colunas seg a dom)
let agendaSemanaIni = 0;              // segunda-feira 00:00 (relógio de Brasília) da semana mostrada
let agendaFiltroPeriodo = "todos";    // fila da direita: "todos" | "hoje" | "semana" | "mes"
const agendaFiltroStatus = { confirmado: true, aguardando: true, andamento: true, concluido: true };

// Duas camadas dentro do container que rola: a grade (linhas de tempo, só
// muda quando a janela/escala mudam) e os itens (blocos, prévia do arrasto,
// linha do "agora" -- redesenhados a cada movimento do mouse). Separar as
// duas evita refazer centenas de linhas a cada pixel arrastado.
const agendaGradeEl = document.createElement("div");
const agendaItensEl = document.createElement("div");
agendaConteudo.appendChild(agendaGradeEl);
agendaConteudo.appendChild(agendaItensEl);

function agendaNivel() {
  // AGENDA FUNCOES ROBSON: na semana em colunas o encaixe é de 15 em 15 minutos, como na escala "Hora".
  if (agendaVista === "semana") return AGENDA_NIVEIS[4];
  return AGENDA_NIVEIS.find((n) => n.id === agendaNivelId) || AGENDA_NIVEIS[4];
}
function agendaPxPorMin() { return agendaNivel().pxPorMin; }
function agendaPxDoTempo(parede) { return ((parede - agendaJanelaInicio) / MS_MIN) * agendaPxPorMin(); }
function agendaTempoDoPx(px) { return agendaJanelaInicio + (px / agendaPxPorMin()) * MS_MIN; }
function agendaAlturaTela() { return Math.max(320, agendaViewport.clientHeight || 520); }

// Encaixe: nas escalas com horário, de 15 em 15 minutos; nas escalas largas,
// no dia (o epoch começa numa borda de 15min, então o arredondamento é exato).
function agendaEncaixar(parede) {
  if (!agendaNivel().precisa) return agDia(parede);
  const passo = AGENDA_SNAP_MIN * MS_MIN;
  return Math.round(parede / passo) * passo;
}

// ----- janela de tempo desenhada -----

function agendaMontarJanela(centroParede) {
  const minutosPorTela = agendaAlturaTela() / agendaPxPorMin();
  const folga = minutosPorTela * AGENDA_TELAS_JANELA * MS_MIN;
  agendaJanelaInicio = agDia(centroParede - folga);
  agendaJanelaFim = agDia(centroParede + folga) + MS_DIA;
}

// Leva a tela pra um instante, deixando ele numa altura escolhida da janela
// (por padrão no meio). É o que faz o zoom "não perder o lugar".
function agendaIrPara(parede, ancoraPx) {
  if (agendaVista === "semana") { agendaSemanaIrPara(parede, ancoraPx); return; } // AGENDA FUNCOES ROBSON
  const ancora = ancoraPx === undefined ? agendaAlturaTela() / 2 : ancoraPx;
  agendaMontarJanela(parede);
  agendaDesenharGrade();
  agendaDesenharItens();
  agendaAjustandoJanela = true;
  agendaViewport.scrollTop = agendaPxDoTempo(parede) - ancora;
  agendaAjustandoJanela = false;
  agendaPosicionada = true;
  agendaDiaBarraAtualizar(); // AGENDA FUNCOES ROBSON
}

// Chegou perto da borda do que está desenhado: refaz a janela em volta de
// onde a pessoa está e recoloca a rolagem no MESMO instante de antes, pra
// não dar solavanco na tela.
function agendaConferirBordas() {
  if (agendaAjustandoJanela || agendaVista === "semana") return; // AGENDA FUNCOES ROBSON: semana não tem janela infinita
  const v = agendaViewport;
  const margem = v.clientHeight;
  const sobraBaixo = v.scrollHeight - v.scrollTop - v.clientHeight;
  if (v.scrollTop > margem && sobraBaixo > margem) return;

  const paredeDoTopo = agendaTempoDoPx(v.scrollTop);
  agendaMontarJanela(agendaTempoDoPx(v.scrollTop + v.clientHeight / 2));
  agendaDesenharGrade();
  agendaDesenharItens();
  agendaAjustandoJanela = true;
  v.scrollTop = agendaPxDoTempo(paredeDoTopo);
  agendaAjustandoJanela = false;
}

// ----- linhas da grade -----

function agendaMarcas() {
  const ini = agendaJanelaInicio, fim = agendaJanelaFim;
  const marcas = [];
  const add = (t, forte, texto) => { if (t >= ini && t <= fim) marcas.push({ t, forte, texto }); };

  if (agendaNivelId === "ano") {
    const d0 = new Date(ini);
    let t = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), 1);
    while (t <= fim) {
      const d = new Date(t);
      const janeiro = d.getUTCMonth() === 0;
      add(t, janeiro, janeiro ? String(d.getUTCFullYear()) : agFmt(t, { month: "short" }));
      t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    }
    return marcas;
  }

  if (agendaNivelId === "mes") {
    for (let t = agDia(ini); t <= fim; t += MS_DIA) {
      const d = new Date(t);
      const primeiro = d.getUTCDate() === 1;
      add(t, primeiro || d.getUTCDay() === 1,
        primeiro ? agFmt(t, { day: "2-digit", month: "short" }) : agFmt(t, { day: "2-digit", month: "2-digit" }));
    }
    return marcas;
  }

  if (agendaNivelId === "semana") {
    for (let t = agDia(ini); t <= fim; t += MS_HORA * 6) {
      const meiaNoite = new Date(t).getUTCHours() === 0;
      add(t, meiaNoite, meiaNoite ? agFmt(t, { weekday: "short", day: "2-digit", month: "2-digit" }) : "");
    }
    return marcas;
  }

  if (agendaNivelId === "dia") {
    for (let t = agDia(ini); t <= fim; t += MS_HORA) {
      const h = new Date(t).getUTCHours();
      add(t, h === 0,
        h === 0 ? agFmt(t, { weekday: "long", day: "2-digit", month: "2-digit" })
          : (h % 2 === 0 ? `${String(h).padStart(2, "0")}h` : ""));
    }
    return marcas;
  }

  if (agendaNivelId === "hora") {
    for (let t = agDia(ini); t <= fim; t += MS_MIN * 15) {
      const d = new Date(t), h = d.getUTCHours(), m = d.getUTCMinutes();
      if (!h && !m) add(t, true, agFmt(t, { weekday: "short", day: "2-digit", month: "2-digit" }));
      else add(t, false, m === 0 ? agHoraStr(t) : "");
    }
    return marcas;
  }

  for (let t = agDia(ini); t <= fim; t += MS_MIN * 15) {
    add(t, new Date(t).getUTCMinutes() === 0, agHoraStr(t));
  }
  return marcas;
}

function agendaDesenharGrade() {
  if (agendaVista === "semana") return; // AGENDA FUNCOES ROBSON
  const alturaTotal = ((agendaJanelaFim - agendaJanelaInicio) / MS_MIN) * agendaPxPorMin();
  agendaConteudo.style.height = `${Math.round(alturaTotal)}px`;

  let html = "";
  // Sábado/domingo ganham um fundo levemente diferente, só pra dar ritmo. Na
  // escala de ano seriam centenas de faixas de 2px -- não compensa.
  if (agendaNivelId !== "ano") {
    const alturaDia = (MS_DIA / MS_MIN) * agendaPxPorMin();
    for (let t = agDia(agendaJanelaInicio); t < agendaJanelaFim; t += MS_DIA) {
      const diaSemana = new Date(t).getUTCDay();
      if (diaSemana !== 0 && diaSemana !== 6) continue;
      html += `<div class="agenda-fimdesemana" style="top:${agendaPxDoTempo(t).toFixed(1)}px;height:${alturaDia.toFixed(1)}px"></div>`;
    }
  }

  agendaMarcas().forEach((m) => {
    html += `<div class="agenda-marca${m.forte ? " agenda-marca-forte" : ""}" style="top:${agendaPxDoTempo(m.t).toFixed(1)}px">` +
      (m.texto ? `<span class="agenda-marca-rotulo">${escapeHtml(m.texto)}</span>` : "") +
      `</div>`;
  });

  agendaGradeEl.innerHTML = html;
}

// ----- blocos -----

// Quem tem dia e hora na agenda conta como Agendado, mesmo que o status antigo seja "Aguardando" (02/12/2026): o laranja
// fica só na fila de chamados, sem horário.
function agendaClasseStatus(status, temHorario) {
  if (status === "Agendado" || (temHorario && status !== "Em andamento" && status !== "Concluído" && status !== "Cancelado")) return "confirmado";
  if (status === "Em andamento") return "andamento";
  if (status === "Concluído") return "concluido";
  return "aguardando";
}

// Quanto mais espaço o bloco tem, mais ele conta. Em escala larga não adianta
// espremer horário e número dentro de um retângulo de 8px de altura.
function agendaConteudoBloco(c, ini, fim, alturaPx) {
  const nome = escapeHtml(c.clienteNome || "Sem nome");
  // Concluído continua na Agenda (dá pra corrigir horário e detalhes), mas
  // com a palavra bem maior que o resto, pra ler de longe que já aconteceu.
  const concluido = c.status === "Concluído";
  const selo = concluido ? `<span class="agenda-bloco-selo-inline">✔ CONCLUÍDO</span> · ` : "";
  if (agendaNivelId === "ano") return `<div class="agenda-bloco-titulo">${selo}${nome}</div>`;
  if (agendaNivelId === "mes") {
    return `<div class="agenda-bloco-titulo">${selo}${agFmt(ini, { day: "2-digit", month: "2-digit" })} · ${nome}</div>`;
  }
  if (agendaNivelId === "semana") {
    return `<div class="agenda-bloco-titulo">${selo}${agHoraStr(ini)} · ${nome}</div>`;
  }

  // Os cortes abaixo são a altura que cada linha a mais precisa de verdade
  // (linha de ~15px + os 4px de recheio do bloco) -- antes a segunda linha
  // entrava e ficava cortada pela metade num bloco de 1h na escala "Dia".
  // O concluído gasta uma linha maior a mais (o selo), então os cortes sobem.
  const seloGrande = concluido && alturaPx >= 40;
  if (seloGrande) alturaPx -= 18;
  let html = (seloGrande ? `<div class="agenda-bloco-selo-concluido">✔ CONCLUÍDO</div>` : "")
    + `<div class="agenda-bloco-titulo">${seloGrande ? "" : selo}${nome}</div>`;
  if (alturaPx >= 34) {
    // A data do agendamento (dd/mm/aa) vem junto do horário, no mesmo estilo.
    const dataCurta = agFmt(ini, { day: "2-digit", month: "2-digit", year: "2-digit" });
    html += `<div class="agenda-bloco-linha">${dataCurta} · ${agHoraStr(ini)} → ${agHoraStr(fim)} · ${agendaDuracaoTexto(fim - ini)}</div>`;
    if (horarioCombinadoTexto(c)) html += `<div class="agenda-bloco-linha agenda-bloco-chegada">⏰ Combinado: ${escapeHtml(horarioCombinadoTexto(c))}</div>`;
  }
  if (alturaPx >= 49) {
    html += `<div class="agenda-bloco-linha">Chamado #${escapeHtml(String(c.numero))}` +
      `${c.localExato ? ` · ${escapeHtml(c.localExato)}` : ""}</div>`;
  }
  if (alturaPx >= 64 && c.descricaoSolicitacao) {
    html += `<div class="agenda-bloco-linha">${escapeHtml(c.descricaoSolicitacao)}</div>`;
  }
  return html;
}

function agendaDesenharItens() {
  if (agendaVista === "semana") { agendaSemanaDesenhar(); return; } // AGENDA FUNCOES ROBSON
  chamadosPedirPeriodo(agendaJanelaInicio, agendaJanelaFim);
  const arrastando = agArraste && agArraste.ativo ? agArraste : null;
  const idArrastado = arrastando && arrastando.tipo !== "novo" ? arrastando.chamado.id : "";
  let html = "";

  // Se um chamado que já começou estica o fim, o plano diz quem é empurrado e
  // pra onde: os blocos dessa lista aparecem já no lugar novo, tracejados.
  const plano = arrastando && arrastando.tipo === "base" && arrastando.plano ? arrastando.plano : null;

  chamadosComData.forEach((c) => {
    // Cancelado não ocupa mais lugar na agenda (continua em "Consultar
    // chamados", ver CONTEXTO.md 16 e 17/09/2026). Concluído continua
    // aparecendo -- com cor própria e o selo "CONCLUÍDO" -- e continua
    // editável, pra corrigir horário ou detalhes; só não bloqueia horário de
    // ninguém (ver agendaOcupados).
    if (!c.reservadoInicio || c.status === "Cancelado") return;
    if (agendaStatusEscondido(c)) return; // AGENDA FUNCOES ROBSON: legenda que filtra
    const concluido = c.status === "Concluído";
    let ini = agDeIso(c.reservadoInicio);

    // Dia marcado, horário ainda não definido: fica preso na linha do dia,
    // com cara de pendência. Não ocupa faixa de horário nenhuma.
    if (!c.reservadoFim) {
      if (concluido) return;
      if (ini + MS_DIA < agendaJanelaInicio || ini > agendaJanelaFim) return;
      html += `<div class="agenda-bloco-semhora" data-id="${escapeHtml(c.id)}" data-semhora="1"` +
        `${c.id === idArrastado ? ' style="opacity:.3;' : ' style="'}top:${(agendaPxDoTempo(ini) + 2).toFixed(1)}px">` +
        `${escapeHtml(c.clienteNome || "Sem nome")} · horário a definir</div>`;
      return;
    }

    let fim = agDeIso(c.reservadoFim);
    const empurrado = plano && plano.mapa[c.id] ? plano.mapa[c.id] : null;
    if (empurrado) { ini = empurrado.ini; fim = empurrado.fim; }
    if (fim < agendaJanelaInicio || ini > agendaJanelaFim) return;
    const topo = agendaPxDoTempo(ini);
    const altura = Math.max(14, agendaPxDoTempo(fim) - topo);
    const classes = ["agenda-bloco", agendaClasseStatus(c.status, Boolean(c.reservadoInicio))];
    if (c.id === idArrastado) classes.push("arrastando");
    if (empurrado) classes.push("empurrado");
    if (arrastando && arrastando.trocaPronta && arrastando.trocaAlvo === c.id) classes.push("alvo-troca");

    // Alça de baixo (mexe só no FIM, que é uma estimativa): sempre que o bloco
    // tem altura. Alça de cima (mexe no início): não existe pra quem já está em
    // andamento -- o início de algo que já está acontecendo não muda.
    const podeAlca = agendaNivel().precisa && altura >= 26 && c.id !== idArrastado && !empurrado;
    const podeAlcaTopo = podeAlca && c.status !== "Em andamento";
    html += `<div class="${classes.join(" ")}" data-id="${escapeHtml(c.id)}" ` +
      `style="top:${topo.toFixed(1)}px;height:${altura.toFixed(1)}px">` +
      agendaConteudoBloco(c, ini, fim, altura) +
      (podeAlcaTopo ? `<div class="agenda-bloco-alca topo" data-alca="topo"></div>` : "") +
      (podeAlca ? `<div class="agenda-bloco-alca base" data-alca="base"></div>` : "") +
      `</div>`;
  });

  // Prévia: onde o chamado cai se soltar agora, já dizendo se bate em alguém.
  if (arrastando && arrastando.alvo) {
    const a = arrastando.alvo;
    const topo = agendaPxDoTempo(a.ini);
    const invalido = (arrastando.conflitos.length > 0 && !arrastando.trocaPronta && !arrastando.sobreFila)
      || (a.noPassado && !arrastando.sobreFila);
    let complemento = "";
    if (plano && plano.empurrados.length) {
      complemento += ` · empurra ${plano.empurrados.map((p) => `#${p.c.numero} (+${agendaDuracaoTexto(p.deslocMin * MS_MIN)})`).join(", ")}`;
    }
    if (plano && plano.sobrepostos.length) {
      complemento += ` · fica sobre ${plano.sobrepostos.map((s) => `#${s.numero}`).join(", ")} (em andamento)`;
    }
    const texto = a.noPassado
      ? "Não dá pra marcar no passado"
      : (a.semHorario
        ? `${agFmt(a.ini, { day: "2-digit", month: "2-digit", year: "numeric" })} · horário a definir`
        : `${agHoraStr(a.ini)} → ${agHoraStr(a.fim)} · ${agendaDuracaoTexto(a.fim - a.ini)}${complemento}`);
    const altura = a.semHorario ? 22 : Math.max(18, agendaPxDoTempo(a.fim) - topo);
    html += `<div class="agenda-previa${invalido ? " conflito" : ""}" ` +
      `style="top:${topo.toFixed(1)}px;height:${altura.toFixed(1)}px">${escapeHtml(texto)}</div>`;
  }

  const agora = agAgora();
  if (agora >= agendaJanelaInicio && agora <= agendaJanelaFim) {
    html += `<div class="agenda-agora" style="top:${agendaPxDoTempo(agora).toFixed(1)}px">` +
      `<span>AGORA · ${agFmt(agora, { day: "2-digit", month: "2-digit" })} · ${agHoraStr(agora)}</span></div>`;
  }

  agendaItensEl.innerHTML = html;
}

// ----- conflito e sugestão -----

// Um dia sem horário exato não entra: ele ainda não reservou faixa nenhuma.
// Aguardando confirmação entra sim -- horário reservado é horário ocupado.
function agendaOcupados(excluir) {
  const fora = excluir || [];
  // Concluído libera o horário igual Cancelado (mesmo ele aparecendo na
  // Agenda, ver agendaDesenharItens) -- é o mesmo filtro que o backend já usa
  // pra achar quem está "ativo" (ver reagendar-chamado.json).
  return chamadosComData
    .filter((c) => c.reservadoInicio && c.reservadoFim
      && c.status !== "Cancelado" && c.status !== "Concluído" && !fora.includes(c.id))
    .map((c) => ({ c, ini: agDeIso(c.reservadoInicio), fim: agDeIso(c.reservadoFim) }));
}

// Encostado não é conflito: um termina 10:00 e o outro começa 10:00 pode.
function agendaConflitos(ini, fim, excluir) {
  return agendaOcupados(excluir).filter((o) => ini < o.fim && o.ini < fim);
}

// Primeira folga com a duração pedida, olhando a partir de um instante e
// andando dia a dia. Só sugere dentro do horário de trabalho -- é sugestão,
// marcar fora continua permitido.
function agendaProximoLivre(desde, duracaoMs, excluir) {
  const ocupados = agendaOcupados(excluir).sort((a, b) => a.ini - b.ini);
  const passo = AGENDA_SNAP_MIN * MS_MIN;
  for (let d = 0; d < 60; d++) {
    const dia = agDia(desde) + d * MS_DIA;
    const abre = dia + AGENDA_DIA_INICIO_H * MS_HORA;
    const fecha = dia + AGENDA_DIA_FIM_H * MS_HORA;
    let cursor = d === 0 ? Math.max(abre, Math.ceil(desde / passo) * passo) : abre;
    const doDia = ocupados.filter((o) => o.fim > dia && o.ini < dia + MS_DIA);
    for (const o of doDia) {
      if (o.ini - cursor >= duracaoMs) return { ini: cursor, fim: cursor + duracaoMs };
      if (o.fim > cursor) cursor = Math.ceil(o.fim / passo) * passo;
    }
    if (fecha - cursor >= duracaoMs) return { ini: cursor, fim: cursor + duracaoMs };
  }
  return null;
}

// ----- fim esticado que empurra os seguintes -----

function agendaPlanoVazio() { return { empurrados: [], sobrepostos: [], mapa: {} }; }

// O fim de um chamado é uma estimativa: quando o serviço atrasa e o fim estica
// por cima do próximo chamado, o próximo anda pra frente EXATAMENTE o tempo
// que foi invadido, mantendo a duração dele. Se isso invadir o seguinte, ele
// anda também, em cadeia, até achar folga. Quem já está "Em andamento" não
// anda (já está acontecendo): a cadeia passa por cima dele e a tela só avisa.
// Quem calcula é a tela; o servidor só confere o resultado final (modo "lote"
// do reagendar-chamado).
function agendaPlanoEmpurrao(c, novoFim) {
  const plano = agendaPlanoVazio();
  const ini = agDeIso(c.reservadoInicio);
  const depois = agendaOcupados([c.id]).filter((o) => o.ini >= ini).sort((x, y) => x.ini - y.ini);
  let corte = novoFim;
  for (const o of depois) {
    if (o.ini >= corte) break;
    if (o.c.status === "Em andamento") { plano.sobrepostos.push(o.c); continue; }
    const desloc = corte - o.ini;
    const item = { c: o.c, ini: o.ini + desloc, fim: o.fim + desloc, deslocMin: Math.round(desloc / MS_MIN) };
    plano.empurrados.push(item);
    plano.mapa[o.c.id] = item;
    corte = item.fim;
  }
  return plano;
}

// Solta a alça do fim de um chamado que não está concluído: grava o fim novo e,
// se der, os empurrados -- tudo de uma vez (ou nada), e dá pra desfazer tudo.
async function agendaAplicarFim(c, novoFim, plano) {
  if (plano.empurrados.length > 9) {
    agendaMostrarAviso("erro", "Isso empurraria mais de 9 chamados de uma vez. Mexa em menos horários.");
    return;
  }
  const alteracoes = [{
    chamado: c, antes: agendaEstado(c),
    depois: agendaEstadoDeIntervalo(agDeIso(c.reservadoInicio), novoFim, c.status),
  }];
  plano.empurrados.forEach((p) => alteracoes.push({
    chamado: p.c, antes: agendaEstado(p.c), depois: agendaEstadoDeIntervalo(p.ini, p.fim, p.c.status),
  }));
  const empurroes = plano.empurrados.map((p) => `#${p.c.numero} +${agendaDuracaoTexto(p.deslocMin * MS_MIN)}`);
  const descricao = `Chamado #${c.numero} termina às ${agHoraStr(novoFim)}` +
    (empurroes.length ? ` · empurrou ${empurroes.join(", ")}` : "");
  const ok = await agendaAplicar(alteracoes, descricao, undefined, {
    lote: true,
    motivo: empurroes.length ? `atraso do chamado #${c.numero}` : "",
  });
  if (ok && plano.sobrepostos.length) {
    agendaMostrarAviso("", `Ficou por cima de ${plano.sobrepostos.map((s) => `#${s.numero}`).join(", ")}, que já está em andamento e não dá pra empurrar.`);
  }
}

// ----- faixa de recado -----

function agendaEsconderAviso() {
  agendaAvisoEl.className = "agenda-aviso hidden";
  agendaAvisoEl.innerHTML = "";
}

function agendaMostrarAviso(tipo, texto, acoes) {
  agendaAvisoEl.className = `agenda-aviso ${tipo || ""}`;
  const span = document.createElement("span");
  span.textContent = texto;
  agendaAvisoEl.innerHTML = "";
  agendaAvisoEl.appendChild(span);
  (acoes || []).forEach((acao) => {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "botao-secundario";
    botao.textContent = acao.rotulo;
    botao.addEventListener("click", () => { agendaEsconderAviso(); acao.aoClicar(); });
    agendaAvisoEl.appendChild(botao);
  });
}

// ----- salvar de verdade (com volta atrás se o servidor recusar) -----

function agendaEstado(c) {
  return {
    reservadoInicio: c.reservadoInicio || "",
    reservadoFim: c.reservadoFim || "",
    status: c.status || "",
  };
}

function agendaEstadoDeIntervalo(ini, fim, status) {
  if (!ini) return { reservadoInicio: "", reservadoFim: "", status: "Aguardando confirmação de data" };
  const iso = (parede) => new Date(parede - AGENDA_FUSO_MIN * MS_MIN).toISOString();
  return {
    reservadoInicio: iso(ini),
    reservadoFim: fim ? iso(fim) : "",
    // Soltar na agenda já confirma a data (dono, 02/12/2026): só fica "Aguardando" quem está na fila, sem horário.
    status: fim ? (status && status !== "Aguardando confirmação de data" ? status : "Agendado") : "Aguardando confirmação de data",
  };
}

// Espelha o estado na memória da tela. O card muda de lista (fila <-> agenda)
// conforme ganha ou perde horário.
function agendaAplicarLocal(c, estado) {
  c.reservadoInicio = estado.reservadoInicio;
  c.reservadoFim = estado.reservadoFim;
  c.status = estado.status;

  const naComData = chamadosComData.indexOf(c);
  const naSemData = chamadosSemData.indexOf(c);
  if (c.reservadoInicio) {
    if (naSemData >= 0) chamadosSemData.splice(naSemData, 1);
    if (naComData < 0) chamadosComData.push(c);
    chamadosComData.sort((a, b) => new Date(a.reservadoInicio) - new Date(b.reservadoInicio));
  } else {
    if (naComData >= 0) chamadosComData.splice(naComData, 1);
    if (naSemData < 0) chamadosSemData.push(c);
    chamadosSemData.sort((a, b) => new Date(a.criadoEm) - new Date(b.criadoEm));
  }
}

// Vira o estado num pedido pro n8n. dataFim vai junto de propósito: sem ele,
// um serviço que atravessa a meia-noite viraria "fim antes do início".
function agendaPedidoDoEstado(c, estado) {
  if (!estado.reservadoInicio) return { chamadoId: c.id, desagendar: "true" };
  const ini = agDeIso(estado.reservadoInicio);
  if (!estado.reservadoFim) return { chamadoId: c.id, data: agDataStr(ini), semHorario: "true" };
  const fim = agDeIso(estado.reservadoFim);
  return {
    chamadoId: c.id,
    data: agDataStr(ini),
    dataFim: agDataStr(fim),
    reservadoInicio: agHoraStr(ini),
    reservadoFim: agHoraStr(fim),
    statusAgendamento: estado.status === "Agendado" ? "confirmado" : "aguardando",
  };
}

function agendaPedidoDaTroca(c, estado) {
  const p = agendaPedidoDoEstado(c, estado);
  if (p.desagendar) return { trocarComId: c.id, trocaDesagendar: "true" };
  const corpo = { trocarComId: c.id, trocaData: p.data };
  if (p.semHorario) { corpo.trocaSemHorario = "true"; return corpo; }
  corpo.trocaDataFim = p.dataFim;
  corpo.trocaInicio = p.reservadoInicio;
  corpo.trocaFim = p.reservadoFim;
  corpo.trocaStatus = p.statusAgendamento;
  return corpo;
}

// Coração da persistência: muda na tela na hora (pra não ficar lento), manda
// pro n8n e, se o servidor recusar, VOLTA tudo pro que era. Nunca fica
// mostrando que deu certo quando não deu.
// opcoes.lote: vários chamados de uma vez (fim esticado que empurra os
// seguintes, e o desfazer/refazer disso) -- o servidor confere o resultado
// final e grava tudo ou nada. Sem isso, é o caso de sempre: um chamado, ou dois
// numa troca.
async function agendaAplicar(alteracoes, descricao, registrar, opcoes) {
  const op = opcoes || {};
  alteracoes.forEach(({ chamado, depois }) => agendaAplicarLocal(chamado, depois));
  agendaRedesenhar();

  let corpo;
  if (op.lote) {
    corpo = {
      chamadoId: alteracoes[0].chamado.id,
      lote: JSON.stringify(alteracoes.map(({ chamado, depois }) => ({
        id: chamado.id, reservadoInicio: depois.reservadoInicio, reservadoFim: depois.reservadoFim,
      }))),
    };
    if (op.motivo) corpo.motivo = op.motivo;
  } else {
    corpo = agendaPedidoDoEstado(alteracoes[0].chamado, alteracoes[0].depois);
    if (alteracoes[1]) Object.assign(corpo, agendaPedidoDaTroca(alteracoes[1].chamado, alteracoes[1].depois));
  }

  let resposta;
  try {
    resposta = await pedirAoN8n("reagendar-chamado", corpo);
  } catch (err) {
    resposta = null;
  }

  if (!resposta || !resposta.ok) {
    alteracoes.forEach(({ chamado, antes }) => agendaAplicarLocal(chamado, antes));
    agendaRedesenhar();
    const acoes = [];
    if (resposta && resposta.sugestao && resposta.sugestao.inicioIso) {
      const s = resposta.sugestao;
      acoes.push({
        rotulo: `Usar ${agHoraStr(agDeIso(s.inicioIso))}`,
        aoClicar: () => agendaMover(alteracoes[0].chamado, agDeIso(s.inicioIso), agDeIso(s.fimIso)),
      });
    }
    agendaMostrarAviso("erro", (resposta && resposta.mensagem) || "Não consegui salvar — nada foi mudado.", acoes);
    return false;
  }

  if (registrar !== false) {
    agendaHistorico = agendaHistorico.slice(0, agendaHistoricoPos);
    agendaHistorico.push({ descricao, alteracoes, lote: Boolean(op.lote), motivo: op.motivo || "" });
    if (agendaHistorico.length > AGENDA_HISTORICO_MAX) agendaHistorico.shift();
    agendaHistoricoPos = agendaHistorico.length;
  }
  agendaAtualizarBotoesHistorico();
  agendaEsconderAviso();
  mostrarToast(descricao);
  return true;
}

function agendaMover(c, ini, fim) {
  return agendaAplicar(
    [{ chamado: c, antes: agendaEstado(c), depois: agendaEstadoDeIntervalo(ini, fim, c.status) }],
    `Chamado #${c.numero} agendado`
  );
}

// ----- desfazer / refazer -----

function agendaAtualizarBotoesHistorico() {
  agendaDesfazerBotao.disabled = agendaHistoricoPos === 0;
  agendaRefazerBotao.disabled = agendaHistoricoPos >= agendaHistorico.length;
}

async function agendaDesfazer() {
  if (agendaHistoricoPos === 0) return;
  const entrada = agendaHistorico[agendaHistoricoPos - 1];
  const inverso = entrada.alteracoes.map((a) => ({ chamado: a.chamado, antes: a.depois, depois: a.antes }));
  if (await agendaAplicar(inverso, `Desfeito: ${entrada.descricao}`, false, { lote: entrada.lote, motivo: entrada.motivo && `desfeito: ${entrada.motivo}` })) {
    agendaHistoricoPos--;
    agendaAtualizarBotoesHistorico();
  }
}

async function agendaRefazer() {
  if (agendaHistoricoPos >= agendaHistorico.length) return;
  const entrada = agendaHistorico[agendaHistoricoPos];
  if (await agendaAplicar(entrada.alteracoes, `Refeito: ${entrada.descricao}`, false, { lote: entrada.lote, motivo: entrada.motivo })) {
    agendaHistoricoPos++;
    agendaAtualizarBotoesHistorico();
  }
}

// ----- arrastar: um motor só pra tudo -----

function agendaAcharChamado(id) {
  return chamadosComData.find((c) => c.id === id) || chamadosSemData.find((c) => c.id === id) || null;
}

function agendaParedeDoPonteiro(clientY, deslocPx) {
  if (agendaVista === "semana") return agendaSemanaParede(clientY, deslocPx); // AGENDA FUNCOES ROBSON
  const r = agendaViewport.getBoundingClientRect();
  return agendaTempoDoPx(agendaViewport.scrollTop + (clientY - r.top) - (deslocPx || 0));
}

// Um novo início não pode cair no passado -- nem em outro dia, nem mais cedo
// hoje do que agora. A alça de baixo (só muda o fim) fica de fora: ela nunca
// move o início, então nunca cria um agendamento novo pra trás; é só editar a
// duração de um chamado que pode já estar no passado de antes desta regra
// existir, e isso continua permitido.
function agendaCalcularAlvo() {
  const a = agArraste;
  if (!a) return;
  const passo = AGENDA_SNAP_MIN * MS_MIN;
  const agora = agAgora();
  // Concluído é histórico: o horário dele é (quase sempre) do passado e pode
  // ser corrigido à vontade -- sem regra de passado, sem conflito, sem empurrar.
  const concl = a.chamado.status === "Concluído";
  a.plano = null;

  if (a.tipo === "base") {
    const fim = Math.max(a.iniOriginal + passo, agendaEncaixar(agendaParedeDoPonteiro(a.ponteiro.y, 0)));
    a.alvo = { ini: a.iniOriginal, fim, semHorario: false, noPassado: false };
    // Esticou por cima do próximo: ele (e os seguintes) andam pra frente.
    a.plano = !concl && fim > a.fimOriginal ? agendaPlanoEmpurrao(a.chamado, fim) : agendaPlanoVazio();
  } else if (a.tipo === "topo") {
    const ini = Math.min(a.fimOriginal - passo, agendaEncaixar(agendaParedeDoPonteiro(a.ponteiro.y, 0)));
    a.alvo = { ini, fim: a.fimOriginal, semHorario: false, noPassado: !concl && ini < agora };
  } else if (agendaNivel().precisa) {
    const ini = agendaEncaixar(agendaParedeDoPonteiro(a.ponteiro.y, a.deslocPx));
    a.alvo = { ini, fim: ini + a.duracaoMin * MS_MIN, semHorario: false, noPassado: !concl && ini < agora };
  } else {
    // Escala larga: só dá pra escolher o dia. Não inventa horário -- e "hoje"
    // conta como válido inteiro, só um dia ANTES de hoje é que é passado.
    const dia = agDia(agendaParedeDoPonteiro(a.ponteiro.y, a.deslocPx));
    a.alvo = { ini: dia, fim: dia, semHorario: true, noPassado: dia < agDia(agora) };
  }

  // Esticar o fim não é conflito: vira empurrão (a.plano). Concluído nunca bate.
  a.conflitos = (a.alvo.semHorario || a.alvo.noPassado || concl || a.tipo === "base")
    ? [] : agendaConflitos(a.alvo.ini, a.alvo.fim, [a.chamado.id]);
}

function agendaComecarArraste(c, evento, tipo, deslocPx) {
  const ini = c.reservadoInicio ? agDeIso(c.reservadoInicio) : 0;
  const fim = c.reservadoFim ? agDeIso(c.reservadoFim) : 0;
  agArraste = {
    tipo, chamado: c,
    duracaoMin: ini && fim ? Math.round((fim - ini) / MS_MIN) : AGENDA_DURACAO_PADRAO_MIN,
    iniOriginal: ini, fimOriginal: fim,
    pegouEm: { x: evento.clientX, y: evento.clientY },
    ponteiro: { x: evento.clientX, y: evento.clientY },
    deslocPx: deslocPx || 0,
    ativo: false, alvo: null, conflitos: [],
    trocaAlvo: null, trocaDesde: 0, trocaPronta: false,
    zoomHover: null, zoomDesde: 0,
    sobreFila: false, autoTimer: null,
  };
  window.addEventListener("pointermove", agendaAoMover);
  window.addEventListener("pointerup", agendaAoSoltar);
  window.addEventListener("pointercancel", agendaCancelarArraste);
}

function agendaAtivarArraste() {
  const a = agArraste;
  a.ativo = true;
  agendaFecharMenu();
  agendaFantasmaEl.classList.remove("hidden");
  a.autoTimer = setTimeout(agendaPassoAuto, AGENDA_AUTO_ESPERA_MAX_MS);
  agendaMarcarCardsArrastando();
}

function agendaMarcarCardsArrastando() {
  agendaListaEl.querySelectorAll(".agenda-fila-card").forEach((el) => {
    el.classList.toggle("arrastando", Boolean(agArraste && agArraste.ativo && el.dataset.id === agArraste.chamado.id));
  });
}

function agendaAoMover(evento) {
  const a = agArraste;
  if (!a) return;
  a.ponteiro = { x: evento.clientX, y: evento.clientY };

  if (!a.ativo) {
    const dist = Math.abs(evento.clientX - a.pegouEm.x) + Math.abs(evento.clientY - a.pegouEm.y);
    if (dist < AGENDA_ARRASTE_MINIMO_PX) return;
    // Em andamento já está acontecendo: não muda de dia nem de início. Só o
    // FIM (que é uma estimativa) pode esticar ou encolher, pela alça de baixo.
    // Qualquer outro arrasto vira um clique normal (abre o menu, com "Abrir
    // atendimento").
    if (a.chamado.status === "Em andamento" && a.tipo !== "base") return;
    // Concluído só corrige horário com a escala que mostra horas; nas escalas
    // largas (semana/mês/ano) arrastar só escolheria um dia, e ele precisa de
    // horário exato.
    if (a.chamado.status === "Concluído" && !agendaNivel().precisa) return;
    agendaAtivarArraste();
  }
  evento.preventDefault();
  agendaAvaliarAlvoSobPonteiro();
  agendaCalcularAlvo();
  agendaDesenharItens();
  agendaDesenharFantasma();
}

// O que está debaixo do cursor decide o que "soltar" vai significar: a fila
// (tirar da agenda), um nível de zoom (trocar de escala sem largar o
// chamado) ou outro bloco (trocar horários).
//
// Precisa ser chamado TAMBÉM pelo tique do arrasto, não só pelo pointermove:
// as duas esperas abaixo são de segurar parado, e mouse parado não dispara
// pointermove nenhum -- sem o tique, a espera nunca completava.
// Devolve true quando alguma coisa mudou (pra evitar redesenho à toa).
function agendaAvaliarAlvoSobPonteiro() {
  const a = agArraste;
  if (!a || !a.ativo) return false;
  const antes = `${a.sobreFila}|${a.trocaAlvo}|${a.trocaPronta}`;

  const sob = document.elementFromPoint(a.ponteiro.x, a.ponteiro.y);
  const achar = (seletor) => (sob && sob.closest ? sob.closest(seletor) : null);

  // Concluído não volta pra fila: ele já aconteceu.
  // Chamado vindo da fila ("novo") também pode ser devolvido: soltar no painel só cancela, ele continua na fila.
  a.sobreFila = Boolean(achar(".agenda-painel")) && ((a.tipo === "mover" && a.chamado.status !== "Concluído") || a.tipo === "novo");
  agendaPainelEl.classList.toggle("alvo-solta", a.sobreFila);

  // Segurar o chamado em cima do botão "Agora" leva a linha do tempo pro
  // agora sem largar o chamado (13/11/2026); só uma vez por vez que passa por lá.
  const nivelEl = achar(".agenda-nivel, #agenda-agora");
  document.querySelectorAll(".agenda-nivel.alvo-arraste, #agenda-agora.alvo-arraste").forEach((el) => el.classList.remove("alvo-arraste"));
  if (nivelEl) {
    nivelEl.classList.add("alvo-arraste");
    const chave = nivelEl.dataset.nivel || "agora";
    if (a.zoomHover !== chave) {
      a.zoomHover = chave;
      a.zoomDesde = Date.now();
      a.zoomFeito = false;
    } else if (chave === "agora") {
      if (!a.zoomFeito && Date.now() - a.zoomDesde > AGENDA_ESPERA_ZOOM_MS) {
        a.zoomFeito = true;
        agendaIrPara(agAgora(), agendaAlturaTela() * 0.35);
        return true;
      }
    } else if (Date.now() - a.zoomDesde > AGENDA_ESPERA_ZOOM_MS && agendaNivelId !== a.zoomHover) {
      agendaDefinirNivel(a.zoomHover);
      a.zoomHover = null;
      return true;
    }
  } else {
    a.zoomHover = null;
  }

  // "Ir para o dia" com o chamado na mão: segurar em cima do botão abre o calendário; segurar em cima de um dia leva a
  // agenda até ele (sem soltar o chamado); segurar nas setas ‹ › troca o mês. Sair do calendário fecha.
  const miniWrap = achar(".agenda-mini-wrap");
  a.miniSobre = Boolean(miniWrap);
  let miniMudou = false;
  if (miniWrap) {
    a.miniForaDesde = 0;
    const alvoMini = achar("[data-mini]") || achar("[data-dia]") || achar("#agenda-mini-abrir");
    const chaveMini = alvoMini ? (alvoMini.dataset.mini ? "m" + alvoMini.dataset.mini : alvoMini.dataset.dia ? "d" + alvoMini.dataset.dia : "botao") : "";
    const agoraMs = Date.now();
    if (a.miniChave !== chaveMini) { a.miniChave = chaveMini; a.miniDesde = agoraMs; a.miniUltimo = 0; }
    else if (chaveMini && agoraMs - (a.miniUltimo || a.miniDesde) > (a.miniUltimo ? 700 : 450)) {
      a.miniUltimo = agoraMs;
      if (chaveMini === "botao") {
        if (agendaMiniEl.classList.contains("hidden")) { agendaMiniAbrirFechar(true); a.miniAbertoPorArraste = true; miniMudou = true; }
      } else if (chaveMini[0] === "m") {
        const d = new Date(agendaMiniMes);
        agendaMiniMes = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + Number(alvoMini.dataset.mini), 1);
        agendaMiniDesenhar();
        miniMudou = true;
      } else {
        const dia = Number(alvoMini.dataset.dia);
        if (agendaVista === "semana" || !agendaNivel().precisa) agendaIrPara(dia + 12 * MS_HORA);
        else agendaIrPara(dia + AGENDA_DIA_INICIO_H * MS_HORA, agendaAlturaTela() * 0.15);
        agendaMiniDesenhar();
        a.miniUltimo = agoraMs + 100000; // só uma vez por dia em que passa
        miniMudou = true;
      }
    }
  } else {
    a.miniChave = "";
    // Só fecha depois de ficar fora um tempinho: o caminho do botão até o calendário passa por um vão.
    if (a.miniAbertoPorArraste && !agendaMiniEl.classList.contains("hidden")) {
      if (!a.miniForaDesde) a.miniForaDesde = Date.now();
      else if (Date.now() - a.miniForaDesde > 900) { agendaMiniAbrirFechar(false); a.miniAbertoPorArraste = false; a.miniForaDesde = 0; miniMudou = true; }
    }
  }

  if (a.miniAbertoPorArraste && !agendaMiniEl.classList.contains("hidden")) a.miniSobre = true; // sem rolar a agenda no vão até o calendário

  // Trocar horários só depois de segurar de propósito quase um segundo em
  // cima do outro bloco -- passar por cima correndo não pode fazer nada.
  const blocoEl = achar(".agenda-bloco");
  const outroCandidato = blocoEl && blocoEl.dataset.id !== a.chamado.id ? blocoEl.dataset.id : null;
  // Trocar de lugar com um chamado em andamento o tiraria do horário dele; com
  // um concluído (histórico) não faz sentido, nem partindo dele.
  const outroChamado = outroCandidato ? agendaAcharChamado(outroCandidato) : null;
  const outroId = outroChamado && (outroChamado.status === "Em andamento" || outroChamado.status === "Concluído")
    ? null : outroCandidato;
  if (a.tipo === "mover" && a.chamado.status !== "Concluído" && a.iniOriginal && a.fimOriginal && outroId) {
    if (a.trocaAlvo !== outroId) { a.trocaAlvo = outroId; a.trocaDesde = Date.now(); }
    a.trocaPronta = Date.now() - a.trocaDesde > AGENDA_ESPERA_TROCA_MS;
  } else {
    a.trocaAlvo = null;
    a.trocaPronta = false;
  }

  return miniMudou || antes !== `${a.sobreFila}|${a.trocaAlvo}|${a.trocaPronta}`;
}

function agendaDesenharFantasma() {
  const a = agArraste;
  if (!a || !a.ativo) return;
  const c = a.chamado;
  let texto;
  if (a.sobreFila) texto = a.tipo === "novo" ? "Soltar aqui: devolver ao menu" : "Soltar aqui: tirar da agenda";
  else if (a.trocaPronta) texto = "Soltar aqui: trocar horários";
  else if (a.alvo && a.alvo.semHorario) {
    texto = `${agFmt(a.alvo.ini, { day: "2-digit", month: "2-digit", year: "numeric" })} · horário a definir`;
  } else if (a.alvo) {
    texto = `${agFmt(a.alvo.ini, { day: "2-digit", month: "2-digit" })} · ${agHoraStr(a.alvo.ini)} → ${agHoraStr(a.alvo.fim)}`;
  } else texto = "";

  agendaFantasmaEl.innerHTML = `<strong>${escapeHtml(c.clienteNome || "Sem nome")}</strong><br>${escapeHtml(texto)}`;
  agendaFantasmaEl.classList.toggle("conflito", a.conflitos.length > 0 && !a.trocaPronta && !a.sobreFila);
  agendaFantasmaEl.style.left = `${a.ponteiro.x + 16}px`;
  agendaFantasmaEl.style.top = `${a.ponteiro.y + 16}px`;
}

// Segurar o chamado perto da borda faz a linha do tempo andar sozinha: perto
// de baixo avança no tempo, perto de cima volta. Quanto mais colado na borda,
// mais rápido. Cadeia de setTimeout (não requestAnimationFrame) porque é o
// mesmo mecanismo que já funcionava aqui e é testável sem depender de frames.
function agendaPassoAuto() {
  const a = agArraste;
  if (!a || !a.ativo) return;
  agendaViraSemanaNoArraste(a); // AGENDA FUNCOES ROBSON: segurar na borda/setas vira a semana

  // Mouse parado em cima de um alvo também conta: ver agendaAvaliarAlvoSobPonteiro.
  const mudouAlvo = agendaAvaliarAlvoSobPonteiro();

  const rolagem = agendaVista === "semana" ? agendaSemanaEl : agendaViewport; // AGENDA FUNCOES ROBSON
  const r = rolagem.getBoundingClientRect();
  const y = a.ponteiro.y;
  let direcao = 0, proximidade = 0;
  // Em cima do botão "Agora" a tela fica parada no agora (sem rolar pela borda).
  if (a.zoomHover === "agora" || a.miniSobre) {
    // nada: direcao continua 0
  } else if (y < r.top + AGENDA_MARGEM_AUTO_PX && y > r.top - 200) {
    direcao = -1;
    proximidade = (r.top + AGENDA_MARGEM_AUTO_PX - y) / AGENDA_MARGEM_AUTO_PX;
  } else if (y > r.bottom - AGENDA_MARGEM_AUTO_PX && y < r.bottom + 200) {
    direcao = 1;
    proximidade = (y - (r.bottom - AGENDA_MARGEM_AUTO_PX)) / AGENDA_MARGEM_AUTO_PX;
  }

  if (!direcao) {
    if (mudouAlvo) { agendaCalcularAlvo(); agendaDesenharItens(); agendaDesenharFantasma(); }
    a.autoTimer = setTimeout(agendaPassoAuto, AGENDA_AUTO_ESPERA_MAX_MS);
    return;
  }

  proximidade = Math.min(1, Math.max(0.05, proximidade));
  rolagem.scrollTop += direcao * (6 + proximidade * 36); // AGENDA FUNCOES ROBSON (era agendaViewport)
  agendaConferirBordas();
  agendaCalcularAlvo();
  agendaDesenharItens();
  agendaDesenharFantasma();

  const espera = AGENDA_AUTO_ESPERA_MAX_MS - proximidade * (AGENDA_AUTO_ESPERA_MAX_MS - AGENDA_AUTO_ESPERA_MIN_MS);
  a.autoTimer = setTimeout(agendaPassoAuto, espera);
}

// Todo jeito de sair do arrasto passa por aqui: senão sobra temporizador
// rodando sozinho depois que o chamado já foi solto.
function agendaLimparArraste() {
  const a = agArraste;
  agArraste = null;
  if (a && a.autoTimer) clearTimeout(a.autoTimer);
  agendaViraSemanaSinal(0); // AGENDA FUNCOES ROBSON: apaga o brilho das bordas/setas
  window.removeEventListener("pointermove", agendaAoMover);
  window.removeEventListener("pointerup", agendaAoSoltar);
  window.removeEventListener("pointercancel", agendaCancelarArraste);
  agendaFantasmaEl.classList.add("hidden");
  if (a && a.miniAbertoPorArraste && !agendaMiniEl.classList.contains("hidden")) agendaMiniAbrirFechar(false);
  agendaPainelEl.classList.remove("alvo-solta");
  document.querySelectorAll(".agenda-nivel.alvo-arraste, #agenda-agora.alvo-arraste").forEach((el) => el.classList.remove("alvo-arraste"));
  agendaMarcarCardsArrastando();
  return a;
}

function agendaCancelarArraste() {
  agendaLimparArraste();
  agendaDesenharItens();
}

async function agendaAoSoltar(evento) {
  const a = agendaLimparArraste();
  if (!a) return;

  // Não chegou a virar arrasto: foi um clique. Abre o menu do chamado.
  if (!a.ativo) {
    agendaAbrirMenu(a.chamado, evento.clientX, evento.clientY);
    return;
  }
  agendaDesenharItens();

  const c = a.chamado;

  if (a.sobreFila && a.tipo === "novo") return; // devolvido ao menu: nada muda
  if (a.sobreFila) {
    await agendaAplicar(
      [{ chamado: c, antes: agendaEstado(c), depois: agendaEstadoDeIntervalo(0) }],
      `Chamado #${c.numero} voltou pra fila`
    );
    return;
  }

  if (a.trocaPronta && a.trocaAlvo) {
    const outro = agendaAcharChamado(a.trocaAlvo);
    if (outro) agendaPerguntarTroca(c, outro);
    return;
  }

  if (!a.alvo) return;

  // Esticar/encolher o fim de quem não está concluído: grava o fim e empurra os
  // seguintes que ele invadir (tudo de uma vez, com um desfazer só).
  if (a.tipo === "base" && c.status !== "Concluído") {
    if (a.alvo.fim === a.fimOriginal) return; // soltou onde estava
    await agendaAplicarFim(c, a.alvo.fim, a.plano || agendaPlanoVazio());
    return;
  }

  if (a.alvo.noPassado) {
    agendaMostrarAviso("erro", a.alvo.semHorario
      ? "Não dá pra marcar num dia que já passou."
      : "Não dá pra marcar num horário que já passou.");
    return;
  }

  if (a.conflitos.length) {
    const nomes = a.conflitos.map((o) => `#${o.c.numero}`).join(", ");
    const livre = agendaProximoLivre(a.alvo.ini, a.alvo.fim - a.alvo.ini, [c.id]);
    const acoes = livre ? [{
      rotulo: `Usar ${agFmt(livre.ini, { day: "2-digit", month: "2-digit" })} ${agHoraStr(livre.ini)}`,
      aoClicar: () => agendaMover(c, livre.ini, livre.fim),
    }] : [];
    agendaMostrarAviso("", `Conflito com ${nomes}. ${livre ? "Próximo horário livre sugerido ao lado." : "Não achei horário livre por perto."}`, acoes);
    return;
  }

  const antes = agendaEstado(c);
  const depois = a.alvo.semHorario
    ? agendaEstadoDeIntervalo(a.alvo.ini, 0)
    : agendaEstadoDeIntervalo(a.alvo.ini, a.alvo.fim, c.status);
  const descricao = a.tipo === "novo" ? `Chamado #${c.numero} agendado`
    : (a.tipo === "mover" ? `Chamado #${c.numero} movido` : `Chamado #${c.numero} redimensionado`);
  await agendaAplicar([{ chamado: c, antes, depois }], descricao);
}

// A troca nunca acontece sozinha: sempre pergunta antes, e só depois de
// conferir se os dois horários novos cabem de verdade.
function agendaPerguntarTroca(a, b) {
  const aIni = agDeIso(a.reservadoInicio), aFim = agDeIso(a.reservadoFim);
  const bIni = agDeIso(b.reservadoInicio), bFim = b.reservadoFim ? agDeIso(b.reservadoFim) : 0;
  if (!bFim) {
    agendaMostrarAviso("erro", `Chamado #${b.numero} ainda não tem horário exato — não dá pra trocar.`);
    return;
  }

  // Durações diferentes podem fazer o novo intervalo invadir um terceiro.
  const novoA = { ini: bIni, fim: bIni + (aFim - aIni) };
  const novoB = { ini: aIni, fim: aIni + (bFim - bIni) };

  // Um dos dois pode já estar no passado de antes desta regra existir (ela só
  // trava agendamento NOVO, não obriga mover o que já estava lá) -- mas
  // trocar não pode usar essa folga pra empurrar o OUTRO chamado pra trás.
  if (novoA.ini < agAgora() || novoB.ini < agAgora()) {
    agendaMostrarAviso("erro", "Não dá pra trocar: um dos horários resultantes já passou.");
    return;
  }

  const bate = agendaConflitos(novoA.ini, novoA.fim, [a.id, b.id])
    .concat(agendaConflitos(novoB.ini, novoB.fim, [a.id, b.id]));
  if (bate.length) {
    agendaMostrarAviso("erro", `Não dá pra trocar: as durações são diferentes e o resultado bateria em #${bate[0].c.numero}.`);
    return;
  }
  if (novoA.ini < novoB.fim && novoB.ini < novoA.fim) {
    agendaMostrarAviso("erro", "Não dá pra trocar: com essas durações os dois acabariam se cruzando.");
    return;
  }

  agendaMostrarAviso("", `Trocar horários de #${a.numero} e #${b.numero}?`, [{
    rotulo: "Trocar",
    aoClicar: () => agendaAplicar([
      { chamado: a, antes: agendaEstado(a), depois: agendaEstadoDeIntervalo(novoA.ini, novoA.fim, a.status) },
      { chamado: b, antes: agendaEstado(b), depois: agendaEstadoDeIntervalo(novoB.ini, novoB.fim, b.status) },
    ], `Horários de #${a.numero} e #${b.numero} trocados`),
  }, {
    rotulo: "Cancelar",
    aoClicar: () => {},
  }]);
}

// ----- menu de um chamado (clique sem arrastar) -----

function agendaFecharMenu() {
  agendaMenuEl.classList.add("hidden");
  agendaMenuEl.innerHTML = "";
}

function agendaAbrirMenu(c, x, y) {
  agendaMenuEl.innerHTML = `<strong><span class="agenda-menu-numero">#${escapeHtml(String(c.numero))}</span> ${escapeHtml(c.clienteNome || "")}</strong>` +
    `<p>${escapeHtml(c.status || "")}</p>`;

  const opcao = (rotulo, aoClicar, classeExtra) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = rotulo;
    if (classeExtra) b.classList.add(classeExtra);
    b.addEventListener("click", () => { agendaFecharMenu(); aoClicar(); });
    agendaMenuEl.appendChild(b);
  };

  const verCard = () => opcao("Ver card completo", () => abrirEdicaoChamado(c, { somenteVer: true }));

  // Acontecendo agora: início, confirmação, concluir e cancelar ficam pro fim
  // do atendimento -- mexer nisso aqui deixaria a visita pendurada. O FIM
  // previsto é só uma estimativa e pode esticar (empurrando os seguintes) ou
  // encolher pela alça de baixo do bloco.
  if (c.status === "Em andamento") {
    opcao("▶ Abrir atendimento", () => abrirAtendimentoDoChamado(c.id), "agenda-menu-principal");
    verCard();
    const dica = document.createElement("p");
    dica.className = "doc-hint";
    dica.textContent = "Pra mudar o fim previsto, arraste a borda de baixo do bloco.";
    agendaMenuEl.appendChild(dica);
    return agendaPosicionarMenu(x, y);
  }
  // Concluído já aconteceu, mas continua editável: dá pra corrigir o horário
  // (arrastando o bloco ou as bordas) e os detalhes.
  // Aqui só dá para ver (editar fica na aba Chamados).
  if (c.status === "Concluído") {
    verCard();
    return agendaPosicionarMenu(x, y);
  }
  if (podeIniciarAtendimento(c)) {
    opcao(rotuloIniciarAtendimento(c), () => iniciarAtendimento(c), "agenda-menu-principal");
  }

  verCard();
  opcao("Marcar concluído", () => {
    if (!confirm(`Marcar o Chamado #${c.numero} (${c.clienteNome}) como concluído?`)) return;
    concluirChamado(c.id, null);
  });
  opcao("Cancelar chamado", () => {
    if (!confirm(`Cancelar o Chamado #${c.numero} (${c.clienteNome})?`)) return;
    cancelarChamado(c.id, null);
  }, "botao-perigo");

  agendaPosicionarMenu(x, y);
}

function agendaPosicionarMenu(x, y) {
  agendaMenuEl.classList.remove("hidden");
  const larg = agendaMenuEl.offsetWidth, alt = agendaMenuEl.offsetHeight;
  agendaMenuEl.style.left = `${Math.min(x, window.innerWidth - larg - 10)}px`;
  agendaMenuEl.style.top = `${Math.min(y, window.innerHeight - alt - 10)}px`;
}

document.addEventListener("pointerdown", (evento) => {
  if (agendaMenuEl.classList.contains("hidden")) return;
  if (!agendaMenuEl.contains(evento.target)) agendaFecharMenu();
}, true);

// ----- pegar com o mouse -----

agendaConteudo.addEventListener("pointerdown", (evento) => {
  if (evento.button !== 0) return;
  const alcaEl = evento.target.closest(".agenda-bloco-alca");
  const blocoEl = evento.target.closest(".agenda-bloco, .agenda-bloco-semhora");
  if (!blocoEl) return;
  const c = agendaAcharChamado(blocoEl.dataset.id);
  if (!c) return;

  evento.preventDefault();
  if (alcaEl) {
    agendaComecarArraste(c, evento, alcaEl.dataset.alca, 0);
  } else {
    const r = blocoEl.getBoundingClientRect();
    agendaComecarArraste(c, evento, "mover", evento.clientY - r.top);
  }
});

agendaListaEl.addEventListener("pointerdown", (evento) => {
  if (evento.button !== 0) return;
  if (evento.target.closest(".chamado-menu-botao, .chamado-card-acoes")) return; // o menu de 3 pontinhos nao inicia arraste
  const cardEl = evento.target.closest(".agenda-fila-card");
  // Já agendado: não arrasta daqui (arrastar é no próprio bloco da linha do
  // tempo) -- o clique dele é tratado no listener de "click" logo abaixo.
  if (!cardEl || cardEl.dataset.agendado === "1") return;
  const c = agendaAcharChamado(cardEl.dataset.id);
  if (!c) return;
  evento.preventDefault();
  agendaComecarArraste(c, evento, "novo", 0);
});

agendaListaEl.addEventListener("click", (evento) => {
  if (evento.target.closest(".chamado-menu-botao, .chamado-card-acoes")) return;
  const cardEl = evento.target.closest(".agenda-fila-card");
  if (!cardEl || cardEl.dataset.agendado !== "1") return;
  const c = agendaAcharChamado(cardEl.dataset.id);
  if (c) agendaPularPara(c);
});

// ----- zoom e navegação -----

function agendaMarcarNivel() {
  document.querySelectorAll(".agenda-nivel").forEach((b) => {
    b.classList.toggle("active", b.dataset.nivel === agendaNivelId);
  });
}

// Trocar de escala mantém o mesmo instante debaixo do mesmo ponto da tela --
// é o que faz "aproximar" parecer aproximar, e não pular pra outro lugar.
function agendaDefinirNivel(id, paredeAlvo, ancoraPx) {
  if (!AGENDA_NIVEIS.some((n) => n.id === id)) return;
  if (agendaVista === "semana" && !AGENDA_LINHA_LIGADA) return; // LINHA DO TEMPO DESLIGADA: a semana é a única visão
  if (agendaVista === "semana") { // AGENDA FUNCOES ROBSON: pedir uma escala sai da semana e volta pra linha do tempo
    const alvoSemana = agendaSemanaIni + 3 * MS_DIA + 12 * MS_HORA;
    agendaVista = "linha";
    agendaVistaAplicar();
    if (paredeAlvo === undefined) paredeAlvo = alvoSemana;
  }
  const ancora = ancoraPx === undefined ? agendaViewport.clientHeight / 2 : ancoraPx;
  const alvo = paredeAlvo === undefined ? agendaTempoDoPx(agendaViewport.scrollTop + ancora) : paredeAlvo;
  agendaNivelId = id;
  agendaMarcarNivel();
  agendaIrPara(alvo, ancora);
  if (agArraste && agArraste.ativo) {
    agendaCalcularAlvo();
    agendaDesenharItens();
    agendaDesenharFantasma();
  }
}

function agendaMudarZoom(passo, paredeAlvo, ancoraPx) {
  if (agendaVista === "semana") return; // AGENDA FUNCOES ROBSON: a semana em colunas tem escala fixa
  const i = AGENDA_NIVEIS.findIndex((n) => n.id === agendaNivelId);
  const novo = Math.min(AGENDA_NIVEIS.length - 1, Math.max(0, i + passo));
  if (novo !== i) agendaDefinirNivel(AGENDA_NIVEIS[novo].id, paredeAlvo, ancoraPx);
}

document.querySelectorAll(".agenda-nivel").forEach((botao) => {
  botao.addEventListener("click", () => agendaDefinirNivel(botao.dataset.nivel));
});
agendaZoomMaisBotao.addEventListener("click", () => agendaMudarZoom(1));
agendaZoomMenosBotao.addEventListener("click", () => agendaMudarZoom(-1));
agendaAgoraBotao.addEventListener("click", () => {
  agendaIrPara(agAgora(), agendaAlturaTela() * 0.35);
  // Com um chamado sendo arrastado (ex.: outro dedo tocou em "Agora"), o amarelo
  // flutuante acompanha a tela: refaz a prévia no lugar novo (13/11/2026).
  if (agArraste && agArraste.ativo) {
    agendaCalcularAlvo();
    agendaDesenharItens();
    agendaDesenharFantasma();
  }
});
agendaDesfazerBotao.addEventListener("click", agendaDesfazer);
agendaRefazerBotao.addEventListener("click", agendaRefazer);

agendaViewport.addEventListener("scroll", () => {
  agendaConferirBordas();
  agendaFecharMenu();
});

// Ctrl + roda aproxima/afasta em volta do ponto onde o mouse está; a roda
// sozinha continua rolando o tempo normalmente (inclusive durante o arrasto).
agendaViewport.addEventListener("wheel", (evento) => {
  if (!evento.ctrlKey) return;
  evento.preventDefault();
  const r = agendaViewport.getBoundingClientRect();
  const ancora = evento.clientY - r.top;
  agendaMudarZoom(evento.deltaY < 0 ? 1 : -1, agendaTempoDoPx(agendaViewport.scrollTop + ancora), ancora);
}, { passive: false });

document.addEventListener("keydown", (evento) => {
  if (document.getElementById("page-agenda").classList.contains("hidden")) return;

  if (evento.key === "Escape" && agArraste) {
    agendaCancelarArraste();
    return;
  }
  // Com o chamado na mão dá pra mudar de escala pelo teclado também.
  if (agArraste && agArraste.ativo && (evento.key === "+" || evento.key === "=" || evento.key === "-")) {
    evento.preventDefault();
    agendaMudarZoom(evento.key === "-" ? -1 : 1);
    return;
  }

  const alvo = evento.target;
  const digitando = alvo && (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA" || alvo.isContentEditable);
  if (digitando || !(evento.ctrlKey || evento.metaKey)) return;
  if (evento.key.toLowerCase() !== "z") return;
  evento.preventDefault();
  if (evento.shiftKey) agendaRefazer(); else agendaDesfazer();
});

/* ================================================================================================================
   AGENDA FUNCOES ROBSON (01/12/2026): seis funções novas na Agenda. Para DESFAZER: apagar este bloco inteiro
   (até "FIM AGENDA FUNCOES ROBSON"), as linhas marcadas "AGENDA FUNCOES ROBSON" espalhadas na Agenda (ganchos de
   2 a 3 linhas), o bloco "AGENDA FUNCOES ROBSON" do sistema.html e o do style.css. A Agenda volta ao que era.
     1) barra do dia fixa no topo da linha do tempo   2) visão de semana em colunas (seg a dom)
     3) legenda de cores que filtra                   4) mini-calendário do mês para pular de dia
     5) contador por dia ("3 chamados · 5h30 ocupadas")   6) filtros "Hoje" e "Esta semana" na fila
   Nada aqui grava no servidor: tudo é só desenho e filtro. Quem grava continua sendo o motor de arrasto de sempre.
   ================================================================================================================ */

const agendaDiaBarraEl = document.getElementById("agenda-dia-barra");
const agendaSemanaEl = document.getElementById("agenda-semana");
const agendaSemanaNavEl = document.getElementById("agenda-semana-nav");
const agendaMiniEl = document.getElementById("agenda-mini");
const agendaMiniBotao = document.getElementById("agenda-mini-abrir");
const agendaPaginaEl = document.getElementById("page-agenda");
const AS_PX_MIN = 0.8;            // px por minuto na semana em colunas (48px por hora)
let agendaMiniMes = 0;            // dia 1 do mês mostrado no mini-calendário (relógio de Brasília)

// Segunda-feira 00:00 da semana que contém o instante.
function agendaSemanaDe(parede) {
  const d = agDia(parede);
  return d - ((new Date(d).getUTCDay() + 6) % 7) * MS_DIA;
}

// ----- filtros (3 e 6) -----

function agendaStatusEscondido(c) { return !agendaFiltroStatus[agendaClasseStatus(c.status, Boolean(c.reservadoInicio))]; }

// "Hoje" e "Esta semana" olham o DIA DO AGENDAMENTO: quem ainda está sem data (fila pura) fica de fora.
function agendaPeriodoOk(c) {
  if (agendaFiltroPeriodo === "todos") return true;
  if (!c.reservadoInicio) return false;
  const dia = agDia(agDeIso(c.reservadoInicio));
  const hoje = agDia(agAgora());
  if (agendaFiltroPeriodo === "hoje") return dia === hoje;
  if (agendaFiltroPeriodo === "mes") { const mesDe = (d) => agFmt(d, { month: "numeric", year: "numeric" }); return mesDe(dia) === mesDe(hoje); }
  const semana = agendaSemanaDe(hoje);
  return dia >= semana && dia < semana + 7 * MS_DIA;
}

function agendaLegendaAtualizar() {
  const contagem = { confirmado: 0, aguardando: 0, andamento: 0, concluido: 0 };
  chamadosComData.concat(chamadosSemData).forEach((c) => {
    if (c.status !== "Cancelado") contagem[agendaClasseStatus(c.status, Boolean(c.reservadoInicio))]++;
  });
  document.querySelectorAll("#agenda-legenda .agenda-chip").forEach((b) => {
    const k = b.dataset.status, ligado = Boolean(agendaFiltroStatus[k]);
    b.classList.toggle("on", ligado);
    b.setAttribute("aria-pressed", String(ligado));
    b.querySelector("b").textContent = String(contagem[k]);
  });
}

document.getElementById("agenda-legenda").addEventListener("click", (ev) => {
  const chip = ev.target.closest(".agenda-chip");
  if (chip) agendaFiltroStatus[chip.dataset.status] = !agendaFiltroStatus[chip.dataset.status];
  else return;
  agendaRedesenhar();
});

function agendaPeriodoMenuFechar() {
  document.getElementById("agenda-periodo-menu").classList.add("hidden");
  document.getElementById("agenda-periodo-botao").setAttribute("aria-expanded", "false");
}
document.getElementById("agenda-periodo").addEventListener("click", (ev) => {
  const menu = document.getElementById("agenda-periodo-menu");
  if (ev.target.closest("#agenda-periodo-botao")) {
    const abrir = menu.classList.contains("hidden");
    menu.classList.toggle("hidden", !abrir);
    document.getElementById("agenda-periodo-botao").setAttribute("aria-expanded", abrir ? "true" : "false");
    return;
  }
  const b = ev.target.closest("#agenda-periodo-menu button");
  if (!b) return;
  agendaFiltroPeriodo = b.dataset.periodo;
  menu.querySelectorAll("button").forEach((x) => x.classList.toggle("ativo", x === b));
  document.getElementById("agenda-periodo-rotulo").textContent = b.textContent;
  agendaPeriodoMenuFechar();
  agendaDesenharFila();
});
document.addEventListener("click", (e) => { if (!e.target.closest("#agenda-periodo")) agendaPeriodoMenuFechar(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") agendaPeriodoMenuFechar(); });

// ----- contador por dia (5) e barra do dia fixa (1) -----

// Quantos chamados e quanto tempo ocupam num intervalo [ini, fim). Respeita a legenda (o que está escondido não conta).
function agendaResumo(ini, fim) {
  let n = 0, ms = 0, sem = 0;
  chamadosComData.forEach((c) => {
    if (!c.reservadoInicio || c.status === "Cancelado" || agendaStatusEscondido(c)) return;
    const a = agDeIso(c.reservadoInicio);
    if (!c.reservadoFim) { if (a >= ini && a < fim) { n++; sem++; } return; }
    const b = agDeIso(c.reservadoFim);
    if (b <= ini || a >= fim) return;
    n++;
    ms += Math.min(b, fim) - Math.max(a, ini);
  });
  return { n, ms, sem };
}

function agendaResumoTexto(r) {
  if (!r.n) return "Nenhum chamado";
  let t = `${r.n} ${r.n === 1 ? "chamado" : "chamados"}`;
  if (r.ms) t += ` · ${agendaDuracaoTexto(r.ms)} ${r.ms > MS_HORA ? "ocupadas" : "ocupada"}`;
  if (r.sem) t += ` · ${r.sem} sem horário`;
  return t;
}

let agendaDiaBarraChave = "";
function agendaDiaBarraAtualizar() {
  if (agendaVista !== "linha") return;
  const topo = agendaTempoDoPx(agendaViewport.scrollTop + 1);
  const d = new Date(topo);
  let ini, fim, rotulo;
  if (agendaNivelId === "ano") {
    ini = Date.UTC(d.getUTCFullYear(), 0, 1); fim = Date.UTC(d.getUTCFullYear() + 1, 0, 1);
    rotulo = String(d.getUTCFullYear());
  } else if (agendaNivelId === "mes") {
    ini = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); fim = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    rotulo = agFmt(ini, { month: "long", year: "numeric" });
  } else {
    ini = agDia(topo); fim = ini + MS_DIA;
    rotulo = agFmt(ini, { weekday: "long", day: "2-digit", month: "long", year: "numeric" }) + (ini === agDia(agAgora()) ? " · hoje" : "");
  }
  const texto = agendaResumoTexto(agendaResumo(ini, fim));
  const chave = rotulo + "|" + texto;
  if (chave === agendaDiaBarraChave) return;
  agendaDiaBarraChave = chave;
  agendaDiaBarraEl.innerHTML = `<strong>${escapeHtml(rotulo)}</strong><span>${escapeHtml(texto)}</span>`;
}

agendaViewport.addEventListener("scroll", agendaDiaBarraAtualizar);

// ----- mini-calendário (4) -----

function agendaMiniDesenhar() {
  const m0 = agendaMiniMes;
  const d0 = new Date(m0);
  const primeiraCol = (d0.getUTCDay() + 6) % 7;                  // segunda = 0
  const diasNoMes = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + 1, 0)).getUTCDate();
  const hoje = agDia(agAgora());
  const porDia = {};
  chamadosComData.forEach((c) => {
    if (!c.reservadoInicio || c.status === "Cancelado") return;
    const k = agDia(agDeIso(c.reservadoInicio));
    porDia[k] = (porDia[k] || 0) + 1;
  });
  const emTela = agendaVista === "semana" ? agendaSemanaIni : agDia(agendaTempoDoPx(agendaViewport.scrollTop + 1));
  const tituloMes = agFmt(m0, { month: "long", year: "numeric" });
  let html = `<div class="agenda-mini-topo"><button type="button" data-mini="-1" aria-label="Mês anterior">‹</button>` +
    `<strong>${escapeHtml(tituloMes)}</strong><button type="button" data-mini="1" aria-label="Próximo mês">›</button></div>` +
    `<div class="agenda-mini-grade">` + ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map((s) => `<span class="agenda-mini-sem">${s}</span>`).join("");
  for (let i = 0; i < primeiraCol; i++) html += `<span></span>`;
  for (let dia = 1; dia <= diasNoMes; dia++) {
    const t = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), dia);
    const n = porDia[t] || 0;
    const emSemana = agendaVista === "semana" ? (t >= agendaSemanaIni && t < agendaSemanaIni + 7 * MS_DIA) : t === emTela;
    html += `<button type="button" class="agenda-mini-dia${t === hoje ? " hoje" : ""}${emSemana ? " em-tela" : ""}${n ? " tem" : ""}" data-dia="${t}"` +
      `${n ? ` title="${n} ${n === 1 ? "chamado" : "chamados"}"` : ""}>${dia}</button>`;
  }
  agendaMiniEl.innerHTML = html + `</div><button type="button" class="agenda-mini-hoje" data-dia="${hoje}">Hoje</button>`;
}

function agendaMiniAbrirFechar(abrir) {
  agendaMiniEl.classList.toggle("hidden", !abrir);
  agendaMiniBotao.setAttribute("aria-expanded", String(abrir));
  if (abrir) {
    const ref = agendaVista === "semana" ? agendaSemanaIni + 3 * MS_DIA : agendaTempoDoPx(agendaViewport.scrollTop + 1);
    const d = new Date(ref);
    agendaMiniMes = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    agendaMiniDesenhar();
  }
}

agendaMiniBotao.addEventListener("click", () => agendaMiniAbrirFechar(agendaMiniEl.classList.contains("hidden")));
agendaMiniEl.addEventListener("click", (ev) => {
  const nav = ev.target.closest("[data-mini]");
  if (nav) {
    const d = new Date(agendaMiniMes);
    agendaMiniMes = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + Number(nav.dataset.mini), 1);
    agendaMiniDesenhar();
    return;
  }
  const botao = ev.target.closest("[data-dia]");
  if (!botao) return;
  const dia = Number(botao.dataset.dia);
  agendaMiniAbrirFechar(false);
  // Escalas largas mostram o dia inteiro: centraliza no meio dele. As com horário abrem perto do começo do expediente.
  if (agendaVista === "semana" || !agendaNivel().precisa) agendaIrPara(dia + 12 * MS_HORA);
  else agendaIrPara(dia + AGENDA_DIA_INICIO_H * MS_HORA, agendaAlturaTela() * 0.15);
});
document.addEventListener("pointerdown", (ev) => {
  if (agendaMiniEl.classList.contains("hidden")) return;
  if (!ev.target.closest(".agenda-mini-wrap")) agendaMiniAbrirFechar(false);
}, true);
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && !agendaMiniEl.classList.contains("hidden")) agendaMiniAbrirFechar(false);
});

// ----- semana em colunas (2) -----

function agendaVistaAplicar() {
  const semana = agendaVista === "semana";
  agendaPaginaEl.classList.toggle("agenda-vista-semana", semana);
  agendaViewport.classList.toggle("hidden", semana);
  agendaDiaBarraEl.classList.toggle("hidden", semana);
  agendaSemanaEl.classList.toggle("hidden", !semana);
  agendaSemanaNavEl.classList.toggle("hidden", !semana);
  document.querySelectorAll(".agenda-vista-btn").forEach((b) => b.classList.toggle("active", b.dataset.vista === agendaVista));
}

function agendaDefinirVista(vista) {
  if (vista === agendaVista) return;
  if (agArraste) return;
  // Leva o mesmo instante de uma visão para a outra.
  const ref = agendaVista === "semana"
    ? agendaSemanaIni + 3 * MS_DIA + 12 * MS_HORA
    : agendaTempoDoPx(agendaViewport.scrollTop + agendaViewport.clientHeight / 2);
  agendaVista = vista;
  agendaVistaAplicar();
  agendaMiniAbrirFechar(false);
  if (vista === "semana") {
    const agora = agAgora();
    const alvo = agendaSemanaDe(ref) === agendaSemanaDe(agora) ? agora : ref;
    agendaSemanaIrPara(alvo, agendaAlturaTela() * 0.35);
  } else {
    agendaIrPara(ref);
  }
  agendaFuncoesAtualizar();
}

document.querySelectorAll(".agenda-vista-btn").forEach((b) => b.addEventListener("click", () => agendaDefinirVista(b.dataset.vista)));
document.getElementById("agenda-sem-ant").addEventListener("click", () => { agendaSemanaIni -= 7 * MS_DIA; agendaSemanaDesenhar(); agendaFuncoesAtualizar(); });
document.getElementById("agenda-sem-prox").addEventListener("click", () => { agendaSemanaIni += 7 * MS_DIA; agendaSemanaDesenhar(); agendaFuncoesAtualizar(); });

// Esqueleto fixo (horas e linhas); só a camada de blocos e o cabeçalho dos dias são refeitos a cada desenho,
// senão a rolagem voltava ao topo a cada pixel arrastado.
function agendaSemanaEsqueleto() {
  if (agendaSemanaEl.dataset.pronto) return;
  agendaSemanaEl.dataset.pronto = "1";
  let horas = "", linhas = "", cols = "";
  for (let h = 0; h < 24; h++) {
    horas += `<span class="as-hora" style="top:${h * 60 * AS_PX_MIN}px">${String(h).padStart(2, "0")}:00</span>`;
    linhas += `<div class="as-linha" style="top:${h * 60 * AS_PX_MIN}px"></div>`;
  }
  for (let i = 0; i < 7; i++) cols += `<div class="as-col${i > 4 ? " as-fds" : ""}"></div>`;
  agendaSemanaEl.innerHTML = `<div class="as-cab" id="as-cab"></div>` +
    `<div class="as-corpo" style="height:${1440 * AS_PX_MIN}px"><div class="as-horas">${horas}</div>` +
    `<div class="as-colunas" id="as-colunas"><div class="as-grade">${cols}<div id="as-passados"></div>${linhas}</div><div class="as-itens" id="as-itens"></div></div></div>`;
  agendaLinhaObs.observe(document.getElementById("as-cab"));
}

function agendaSemanaIrPara(parede, ancoraPx) {
  agendaSemanaIni = agendaSemanaDe(parede);
  agendaSemanaDesenhar();
  const minutos = (parede - agDia(parede)) / MS_MIN;
  const ancora = ancoraPx === undefined ? agendaSemanaEl.clientHeight / 2 : ancoraPx;
  agendaSemanaEl.scrollTop = Math.max(0, minutos * AS_PX_MIN - ancora);
  agendaPosicionada = true;
  agendaFuncoesAtualizar();
}

// O ponteiro virou um instante: a coluna sob o mouse dá o dia e a altura dá a hora. Alça de cima/baixo só mexe na
// hora, no dia do próprio chamado (esticar para outro dia seria outra coisa).
// Largura relativa de cada coluna da semana (seg a dom): sábado e domingo mais estreitos. Igual ao CSS (.as-dias/.as-grade).
let AS_PESOS = [1, 1, 1, 1, 1, 0.5, 0.5];
let AS_PESO_TOTAL = AS_PESOS.reduce((x, y) => x + y, 0);
// Dias que já passaram ficam estreitos como o fim de semana; o dia de hoje e os próximos mantêm a largura cheia.
function agendaPesosDaSemana(sem, hoje) {
  AS_PESOS = [0, 1, 2, 3, 4, 5, 6].map((i) => (i > 4 || sem + i * MS_DIA < hoje ? 0.5 : 1));
  AS_PESO_TOTAL = AS_PESOS.reduce((x, y) => x + y, 0);
  const tpl = AS_PESOS.map((p) => p + "fr").join(" ");
  document.querySelectorAll("#page-agenda .as-dias, #page-agenda .as-grade").forEach((e) => { e.style.gridTemplateColumns = tpl; });
}

function agendaSemanaParede(clientY, deslocPx) {
  const a = agArraste;
  const r = document.getElementById("as-colunas").getBoundingClientRect();
  // Nunca passa das bordas do dia (arrastar para além do fim da coluna cola em 24:00, não pula para o dia seguinte).
  const minutos = Math.max(0, Math.min(1440, (clientY - r.top - (deslocPx || 0)) / AS_PX_MIN));
  let dia;
  if (a && (a.tipo === "base" || a.tipo === "topo")) dia = agDia(a.iniOriginal);
  else {
    const fr = Math.max(0, Math.min(0.9999, ((a ? a.ponteiro.x : r.left) - r.left) / r.width)) * AS_PESO_TOTAL;
    let col = 0, acum = 0;
    while (col < 6 && fr >= acum + AS_PESOS[col]) { acum += AS_PESOS[col]; col++; }
    dia = agendaSemanaIni + col * MS_DIA;
  }
  return dia + minutos * MS_MIN;
}

function agendaSemanaConteudo(c, ini, fim, altura, inicioAqui) {
  const nome = escapeHtml(c.clienteNome || "Sem nome");
  const concluido = c.status === "Concluído";
  // O número do chamado fica pequeno no canto de cima à direita (dono, 02/12/2026); o local exato segue numa linha de baixo.
  let html = `<span class="agenda-bloco-num">#${escapeHtml(String(c.numero))}</span><div class="agenda-bloco-titulo">${concluido ? "✔ " : ""}${nome}</div>`;
  if (altura >= 41) html += `<div class="agenda-bloco-linha">${agHoraStr(ini)} → ${agHoraStr(fim)}</div>`;
  // (O local exato saiu do bloco a pedido do dono, 02/12/2026; para voltar: linha "agenda-bloco-meta" com c.localExato.)
  if (altura >= 60 && horarioCombinadoTexto(c)) html += `<div class="agenda-bloco-linha agenda-bloco-chegada">⏰ ${escapeHtml(horarioCombinadoTexto(c))}</div>`;
  return html;
}

// A linha da fila fica na mesma altura da linha de baixo do cabeçalho dos dias (só com os dois lado a lado).
function agendaAlinharLinha() {
  const vao = document.querySelector("#page-agenda .agenda-fila-titulo");
  const cab = document.querySelector("#page-agenda .as-cab");
  if (!vao || !cab || !cab.offsetHeight) return;
  const topo = cab.getBoundingClientRect().bottom - 1 - vao.getBoundingClientRect().top;
  const cabe = topo >= 0 && topo < vao.offsetHeight;
  vao.classList.toggle("com-linha", cabe);
  if (cabe) vao.style.setProperty("--linha-topo", `${topo}px`);
  // "Criar chamado" no meio, entre o topo do painel e a linha; a margem de baixo compensa e o resto não se mexe.
  const botao = document.getElementById("agenda-criar-chamado");
  botao.style.marginTop = botao.style.marginBottom = "";
  if (!cabe || !botao.offsetHeight) return;
  const r = botao.getBoundingClientRect();
  const sobra = (r.top - vao.parentElement.getBoundingClientRect().top - 1 - (cab.getBoundingClientRect().bottom - 1 - r.bottom)) / 2;
  const estilo = getComputedStyle(botao);
  const [cima, baixo] = [parseFloat(estilo.marginTop) - sobra, parseFloat(estilo.marginBottom) + sobra];
  botao.style.marginTop = `${cima}px`;
  botao.style.marginBottom = `${baixo}px`;
}
// Avisa quando o cabeçalho aparece ou muda de tamanho (a página pode ainda estar escondida na hora de desenhar).
const agendaLinhaObs = new ResizeObserver(() => agendaAlinharLinha());

function agendaSemanaDesenhar() {
  agendaSemanaEsqueleto();
  const sem = agendaSemanaIni || (agendaSemanaIni = agendaSemanaDe(agAgora()));
  chamadosPedirPeriodo(sem, sem + 7 * MS_DIA);
  const arrastando = agArraste && agArraste.ativo ? agArraste : null;
  const idArrastado = arrastando && arrastando.tipo !== "novo" ? arrastando.chamado.id : "";
  const plano = arrastando && arrastando.tipo === "base" && arrastando.plano ? arrastando.plano : null;
  const hoje = agDia(agAgora());
  agendaPesosDaSemana(sem, hoje);

  // Cabeçalho: um por dia, com o contador e os chamados "horário a definir" daquele dia.
  let cab = `<div class="as-cab-calha"></div><div class="as-dias">`;
  for (let i = 0; i < 7; i++) {
    const dia = sem + i * MS_DIA;
    const r = agendaResumo(dia, dia + MS_DIA);
    const semHora = chamadosComData.filter((c) => c.reservadoInicio && !c.reservadoFim && c.status !== "Cancelado"
      && !agendaStatusEscondido(c) && agDia(agDeIso(c.reservadoInicio)) === dia);
    cab += `<div class="as-dia-cab${dia === hoje ? " hoje" : ""}${i > 4 ? " as-fds" : ""}${i <= 4 && dia < hoje ? " as-estreito" : ""}">` +
      `<div class="as-dia-nome">${escapeHtml(agFmt(dia, { weekday: "short" }).replace(".", ""))} <b>${agFmt(dia, { day: "2-digit" })}</b>` +
      `<small>${agFmt(dia, { month: "short" }).replace(".", "")}</small></div>` +
      `<div class="as-dia-resumo">${r.n ? `<span>${r.n} ${r.n === 1 ? "chamado" : "chamados"}</span>${r.ms ? `<span>${agendaDuracaoTexto(r.ms)} ${r.ms > MS_HORA ? "ocupadas" : "ocupada"}</span>` : ""}` : `<span>Livre</span>`}</div>` +
      semHora.map((c) => `<div class="as-semhora${c.id === idArrastado ? " arrastando" : ""}" data-id="${escapeHtml(c.id)}" data-semhora="1" title="Horário a definir: arraste para um horário">` +
        `${escapeHtml(c.clienteNome || "Sem nome")} · a definir</div>`).join("") +
      `</div>`;
  }
  document.getElementById("as-cab").innerHTML = cab + `</div>`;
  document.querySelectorAll("#page-agenda .as-dias, #page-agenda .as-grade").forEach((e) => { e.style.gridTemplateColumns = AS_PESOS.map((p) => p + "fr").join(" "); });
  const faixaSemana = (ini) => `${agFmt(ini, { day: "2-digit", month: "2-digit" })} a ${agFmt(ini + 6 * MS_DIA, { day: "2-digit", month: "2-digit" })}`;
  document.getElementById("agenda-sem-rotulo").textContent = faixaSemana(sem) + (sem === agendaSemanaDe(agAgora()) ? " · esta semana" : "");
  // As setas mostram para onde vão (semana anterior à esquerda, seguinte à direita).
  document.getElementById("agenda-sem-ant").innerHTML = `<span class="sem-seta">‹</span><span class="sem-txt">${faixaSemana(sem - 7 * MS_DIA)}</span>`;
  document.getElementById("agenda-sem-prox").innerHTML = `<span class="sem-txt">${faixaSemana(sem + 7 * MS_DIA)}</span><span class="sem-seta">›</span>`;

  // Blocos: um pedaço por dia que o chamado toca (quase sempre um só).
  const pos = (i) => `left:calc(${AS_PESOS.slice(0, i).reduce((x, y) => x + y, 0)} * 100% / ${AS_PESO_TOTAL} + 3px);width:calc(${AS_PESOS[i]} * 100% / ${AS_PESO_TOTAL} - 6px)`;
  let html = "";
  // Horário que já passou (e dias anteriores): fundo preto igual ao do fim de semana, pois não aceita mais agendamento.
  // Fica na grade (atrás dos riscos das horas e dos blocos), por isso os riscos continuam aparecendo.
  {
    const agoraP = agAgora();
    let passados = "";
    for (let i = 0; i < 5; i++) {
      const d0 = sem + i * MS_DIA;
      const alt = Math.min(MS_DIA, agoraP - d0) / MS_MIN * AS_PX_MIN;
      if (alt <= 0) continue;
      passados += `<div class="as-passado" style="left:calc(${AS_PESOS.slice(0, i).reduce((x, y) => x + y, 0)} * 100% / ${AS_PESO_TOTAL} + ${i ? 1 : 0}px);width:calc(${AS_PESOS[i]} * 100% / ${AS_PESO_TOTAL} - ${i ? 1 : 0}px);top:0;height:${alt.toFixed(1)}px"></div>`;
    }
    const passadosEl = document.getElementById("as-passados");
    if (passadosEl) passadosEl.innerHTML = passados;
  }
  chamadosComData.forEach((c) => {
    if (!c.reservadoInicio || !c.reservadoFim || c.status === "Cancelado" || agendaStatusEscondido(c)) return;
    let ini = agDeIso(c.reservadoInicio), fim = agDeIso(c.reservadoFim);
    const empurrado = plano && plano.mapa[c.id] ? plano.mapa[c.id] : null;
    if (empurrado) { ini = empurrado.ini; fim = empurrado.fim; }
    for (let i = 0; i < 7; i++) {
      const d0 = sem + i * MS_DIA, d1 = d0 + MS_DIA;
      if (fim <= d0 || ini >= d1) continue;
      const a = Math.max(ini, d0), b = Math.min(fim, d1);
      const topo = (a - d0) / MS_MIN * AS_PX_MIN;
      const altura = Math.max(16, (b - a) / MS_MIN * AS_PX_MIN);
      const classes = ["agenda-bloco", agendaClasseStatus(c.status, Boolean(c.reservadoInicio))];
      if (c.id === idArrastado) classes.push("arrastando");
      if (empurrado) classes.push("empurrado");
      if (arrastando && arrastando.trocaPronta && arrastando.trocaAlvo === c.id) classes.push("alvo-troca");
      const podeAlca = altura >= 26 && c.id !== idArrastado && !empurrado;
      html += `<div class="${classes.join(" ")}" data-id="${escapeHtml(c.id)}" style="${pos(i)};top:${topo.toFixed(1)}px;height:${altura.toFixed(1)}px">` +
        agendaSemanaConteudo(c, ini, fim, altura) +
        (podeAlca && a === ini && c.status !== "Em andamento" ? `<div class="agenda-bloco-alca topo" data-alca="topo"></div>` : "") +
        (podeAlca && b === fim ? `<div class="agenda-bloco-alca base" data-alca="base"></div>` : "") + `</div>`;
    }
  });

  // Prévia do arrasto (mesma regra de cor e texto da linha do tempo).
  if (arrastando && arrastando.alvo && !arrastando.alvo.semHorario) {
    const al = arrastando.alvo;
    const invalido = (arrastando.conflitos.length > 0 && !arrastando.trocaPronta && !arrastando.sobreFila)
      || (al.noPassado && !arrastando.sobreFila);
    let complemento = "";
    if (plano && plano.empurrados.length) complemento += ` · empurra ${plano.empurrados.map((p) => `#${p.c.numero} (+${agendaDuracaoTexto(p.deslocMin * MS_MIN)})`).join(", ")}`;
    if (plano && plano.sobrepostos.length) complemento += ` · fica sobre ${plano.sobrepostos.map((s) => `#${s.numero}`).join(", ")} (em andamento)`;
    const texto = al.noPassado ? "Não dá pra marcar no passado"
      : `${agHoraStr(al.ini)} → ${agHoraStr(al.fim)} · ${agendaDuracaoTexto(al.fim - al.ini)}${complemento}`;
    for (let i = 0; i < 7; i++) {
      const d0 = sem + i * MS_DIA, d1 = d0 + MS_DIA;
      if (al.fim <= d0 || al.ini >= d1) continue;
      const a = Math.max(al.ini, d0), b = Math.min(al.fim, d1);
      html += `<div class="agenda-previa${invalido ? " conflito" : ""}" style="${pos(i)};top:${((a - d0) / MS_MIN * AS_PX_MIN).toFixed(1)}px;` +
        `height:${Math.max(18, (b - a) / MS_MIN * AS_PX_MIN).toFixed(1)}px">${escapeHtml(texto)}</div>`;
    }
  }

  const agora = agAgora();
  if (agora >= sem && agora < sem + 7 * MS_DIA) {
    const i = Math.floor((agora - sem) / MS_DIA);
    html += `<div class="agenda-agora as-agora" style="${pos(i)};top:${((agora - (sem + i * MS_DIA)) / MS_MIN * AS_PX_MIN).toFixed(1)}px"><span>${agHoraStr(agora)}</span></div>`;
  }
  document.getElementById("as-itens").innerHTML = html;
}

// Pegar um bloco (ou um "a definir") da semana: o mesmo motor de arrasto da linha do tempo.
agendaSemanaEl.addEventListener("pointerdown", (evento) => {
  if (evento.button !== 0) return;
  const alcaEl = evento.target.closest(".agenda-bloco-alca");
  const blocoEl = evento.target.closest(".agenda-bloco, .as-semhora");
  if (!blocoEl) return;
  const c = agendaAcharChamado(blocoEl.dataset.id);
  if (!c) return;
  evento.preventDefault();
  if (alcaEl) agendaComecarArraste(c, evento, alcaEl.dataset.alca, 0);
  else agendaComecarArraste(c, evento, "mover", blocoEl.classList.contains("as-semhora") ? 0 : evento.clientY - blocoEl.getBoundingClientRect().top);
});

// ----- tudo junto -----

// "Ir para o dia" no PC: centralizado em cima do botão "Agora" e na altura do título "Agenda" (no celular fica onde estava).
function agendaMiniPosicionar() {
  const wrap = agendaMiniBotao.closest(".agenda-mini-wrap");
  const cab = wrap && wrap.closest(".agenda-cabecalho");
  const agora = document.getElementById("agenda-agora");
  const titulo = cab && cab.querySelector("h1");
  if (!wrap || !cab || !agora || !titulo) return;
  if (window.innerWidth < 768 || agendaPaginaEl.classList.contains("hidden")) {
    wrap.style.left = wrap.style.top = "";
    wrap.classList.remove("agenda-mini-centrado");
    return;
  }
  const c = cab.getBoundingClientRect(), a = agora.getBoundingClientRect(), t = titulo.getBoundingClientRect();
  if (!a.width) return;
  wrap.classList.add("agenda-mini-centrado");
  wrap.style.left = `${a.left + a.width / 2 - c.left - wrap.offsetWidth / 2}px`;
  wrap.style.top = `${t.top + t.height / 2 - c.top - wrap.offsetHeight / 2}px`;
}
window.addEventListener("resize", agendaMiniPosicionar);

function agendaFuncoesAtualizar() {
  agendaMiniPosicionar();
  agendaLegendaAtualizar();
  agendaDiaBarraAtualizar();
  if (!agendaMiniEl.classList.contains("hidden")) agendaMiniDesenhar();
}
agendaVistaAplicar(); // LINHA DO TEMPO DESLIGADA: já abre na semana (a visão não é guardada em lugar nenhum, então nada antigo volta)
// ----- arrastar de uma semana para outra -----
// Com um chamado na mão (mover ou vindo da fila), segurar ~0,5 s perto da borda esquerda/direita da tabela da semana, ou em
// cima da seta "semana anterior/próxima", vira a semana; segurando, continua virando a cada ~0,7 s. Roda no mesmo tique
// da rolagem automática (agendaPassoAuto). A borda e a seta acendem de leve enquanto isso.
const AGENDA_VIRA_ESPERA_MS = 500;
const AGENDA_VIRA_REPETE_MS = 700;
const AGENDA_VIRA_BORDA_PX = 40;

function agendaViraSemanaSinal(dir) {
  agendaSemanaEl.classList.toggle("vira-ant", dir < 0);
  agendaSemanaEl.classList.toggle("vira-prox", dir > 0);
  document.getElementById("agenda-sem-ant").classList.toggle("vira-aceso", dir < 0);
  document.getElementById("agenda-sem-prox").classList.toggle("vira-aceso", dir > 0);
}

function agendaViraSemanaNoArraste(a) {
  if (agendaVista !== "semana" || (a.tipo !== "mover" && a.tipo !== "novo")) { agendaViraSemanaSinal(0); return false; }
  const r = agendaSemanaEl.getBoundingClientRect();
  const x = a.ponteiro.x, y = a.ponteiro.y;
  let dir = 0;
  const sob = document.elementFromPoint(x, y);
  const seta = sob && sob.closest ? sob.closest("#agenda-sem-ant, #agenda-sem-prox") : null;
  if (seta) dir = seta.id === "agenda-sem-ant" ? -1 : 1;
  else if (y >= r.top && y <= r.bottom) {
    if (x >= r.left && x <= r.left + AGENDA_VIRA_BORDA_PX) dir = -1;
    else if (x <= r.right && x >= r.right - AGENDA_VIRA_BORDA_PX) dir = 1;
  }
  const agora = Date.now();
  if (dir !== a.viraDir) { a.viraDir = dir; a.viraDesde = agora; a.viraUltima = 0; }
  agendaViraSemanaSinal(dir);
  if (!dir) return false;
  const espera = a.viraUltima ? AGENDA_VIRA_REPETE_MS : AGENDA_VIRA_ESPERA_MS;
  if (agora - (a.viraUltima || a.viraDesde) < espera) return false;
  a.viraUltima = agora;
  agendaSemanaIni += dir * 7 * MS_DIA;
  agendaSemanaDesenhar();
  agendaFuncoesAtualizar();
  agendaCalcularAlvo();
  agendaDesenharItens();
  agendaDesenharFantasma();
  return true;
}
/* ===== FIM AGENDA FUNCOES ROBSON ===== */

// ----- fila da direita -----

function montarCardFila(c, termos = []) {
  // Mesmo cartao de "Consultar chamados" (visual e menu de 3 pontinhos); aqui so ganha o que a fila da Agenda precisa
  // para arrastar e para pular ate o bloco. Quem ja tem lugar na agenda nao arrasta daqui.
  const agendado = Boolean(c.reservadoInicio);
  const card = montarCardChamado(c, agendado, termos, { semEditar: true });
  card.classList.add("agenda-fila-card");
  if (agendado) card.classList.add("agendado");
  card.dataset.id = c.id;
  if (agendado) card.dataset.agendado = "1";
  return card;
}

// TODOS os chamados ativos (fila + já agendados), não só quem ainda não tem
// lugar -- o dono apontou isso direto na tela: precisa continuar vendo o que
// já foi marcado por aqui, só que agora como "agendado", não pra arrastar de
// novo (isso se faz no próprio bloco da linha do tempo). Clicar num já
// marcado pula pra ele (ver agendaPularPara); clicar/arrastar um da fila
// continua igual. Cancelado não entra aqui -- continua só em "Consultar
// chamados" (ver CONTEXTO.md 16/09/2026).
const agendaFilaBuscaInput = document.getElementById("agenda-fila-busca");
const agendaFilaBuscaLimpar = document.getElementById("agenda-fila-busca-limpar");

// Mesmo motor de busca de "Consultar chamados" (termosDaBusca/chamadoCombina/
// realcar, lá em cima) -- só muda ONDE ele filtra. Concluído some daqui igual
// Cancelado: já não é mais "chamado ativo" pra agendar/ajustar.
const agendaGrupoFila = (c) => (c.status === "Em andamento" ? 1 : c.status === "Aguardando confirmação de data" || !c.reservadoInicio ? 0 : 2);
function agendaDesenharFila() {
  const termos = termosDaBusca(agendaFilaBuscaInput.value);
  const digitosBusca = digitosDaBusca(agendaFilaBuscaInput.value);
  agendaFilaBuscaLimpar.classList.toggle("hidden", !agendaFilaBuscaInput.value);

  const ativos = chamadosSemData.concat(chamadosComData)
    .filter((c) => c.status !== "Cancelado" && c.status !== "Concluído"); // concluídos só no calendário e em "Consultar" (dono, 08/12/2026)
  document.getElementById("agenda-criar-chamado").classList.remove("hidden"); // sempre visível, com ou sem chamados
  const todos = ativos
    .filter((c) => chamadoCombina(c, termos, digitosBusca))
    .filter((c) => !agendaStatusEscondido(c) && agendaPeriodoOk(c)) // AGENDA FUNCOES ROBSON: legenda e "Hoje / Esta semana"
    // Primeiro os aguardando, depois os em andamento e por fim os agendados; em cada grupo, do mais antigo (menor número) ao mais recente.
    .sort((a, b) => agendaGrupoFila(a) - agendaGrupoFila(b) || (Number(a.numero) || 0) - (Number(b.numero) || 0));

  agendaListaEl.innerHTML = "";
  if (!todos.length) {
    const filtrado = agendaFiltroPeriodo !== "todos" || Object.values(agendaFiltroStatus).some((v) => !v);
    agendaListaEl.innerHTML = `<p class="doc-hint">${
      ativos.length ? (filtrado && !agendaFilaBuscaInput.value ? "Nenhum chamado nesse filtro." : "Nenhum chamado bate com essa busca.") : "Nenhum chamado ainda."
    }</p>`;
    return;
  }

  // Sem títulos por período ("Este ano"...): no lugar fica o filtro (dono, 08/12/2026).
  todos.forEach((c) => agendaListaEl.appendChild(montarCardFila(c, termos)));
  agendaMarcarCardsArrastando();
}

document.getElementById("agenda-criar-chamado").addEventListener("click", () => painelAcao("novo-chamado"));
agendaFilaBuscaInput.addEventListener("input", agendaDesenharFila);
agendaFilaBuscaLimpar.addEventListener("click", () => {
  agendaFilaBuscaInput.value = "";
  agendaFilaBuscaInput.focus();
  agendaDesenharFila();
});

// Clique num card já agendado, na lista: pula pra ele na linha do tempo (em
// vez de precisar rolar/procurar) e pisca o bloco um instante pra achar mais
// fácil onde ele caiu.
function agendaPularPara(c) {
  if (!c.reservadoInicio) return;
  const ini = agDeIso(c.reservadoInicio);
  const ancora = agendaAlturaTela() * 0.4;

  if (agendaVista === "semana") { // AGENDA FUNCOES ROBSON: na semana em colunas ele vai para a semana do chamado
    agendaSemanaIrPara(c.reservadoFim ? ini + (agDeIso(c.reservadoFim) - ini) / 2 : ini + 8 * MS_HORA, ancora);
    agendaFecharMenu();
    const el = agendaSemanaEl.querySelector(`[data-id="${escapeCssAttr(c.id)}"]`);
    if (el) {
      el.classList.add("agenda-bloco-piscar");
      setTimeout(() => el.classList.remove("agenda-bloco-piscar"), 1500);
    }
    return;
  }

  if (c.reservadoFim) {
    const fim = agDeIso(c.reservadoFim);
    const alvo = ini + (fim - ini) / 2;
    if (!agendaNivel().precisa) agendaDefinirNivel("hora", alvo, ancora);
    else agendaIrPara(alvo, ancora);
  } else {
    // Dia sem horário exato: não existe zoom "certo" pra ele, só centraliza
    // no meio do dia marcado, na escala em que já estava.
    agendaIrPara(ini + 12 * MS_HORA, ancora);
  }

  agendaFecharMenu();
  const alvoEl = agendaItensEl.querySelector(`[data-id="${escapeCssAttr(c.id)}"]`);
  if (alvoEl) {
    alvoEl.classList.add("agenda-bloco-piscar");
    setTimeout(() => alvoEl.classList.remove("agenda-bloco-piscar"), 1500);
  }
}

// Escapa um valor pra uso dentro de um seletor [attr="valor"] -- os ids do
// Airtable só têm letras/dígitos, mas mais vale não confiar nisso pra sempre.
function escapeCssAttr(valor) {
  return window.CSS && CSS.escape ? CSS.escape(valor) : String(valor).replace(/["\\]/g, "\\$&");
}

// "Consultar chamados" lê as MESMAS listas (chamadosSemData/chamadosComData),
// então redesenha junto: sem isso, agendar aqui deixava a outra tela mostrando
// o chamado no bloco errado até alguém apertar "Atualizar".
function agendaRedesenhar() {
  agendaDesenharFila();
  agendaDesenharItens();
  desenharListaChamados();
  agendaFuncoesAtualizar(); // AGENDA FUNCOES ROBSON
}

// Chamada por carregarChamados(): é o ponto de entrada da Agenda inteira.
function desenharAgenda() {
  if (!agendaJanelaFim) agendaMontarJanela(agAgora());
  agendaMarcarNivel();
  agendaDesenharGrade();
  agendaRedesenhar();
  agendaAtualizarBotoesHistorico();
}

// Ao abrir a aba: só aí a tela tem altura de verdade (escondida ela mede 0),
// então é o momento certo de posicionar a linha do tempo no "agora".
function agendaAoAbrir() {
  agendaMarcarNivel();
  if (!agendaPosicionada) agendaIrPara(agAgora(), agendaAlturaTela() * 0.35);
  else { agendaDesenharGrade(); agendaRedesenhar(); }
}

// A linha do "agora" precisa andar sozinha — sem isso ela envelhece na tela.
setInterval(() => {
  if (document.getElementById("page-agenda").classList.contains("hidden")) return;
  if (agArraste) return;
  agendaDesenharItens();
}, 30000);

window.addEventListener("resize", () => {
  if (document.getElementById("page-agenda").classList.contains("hidden")) return;
  agendaConferirBordas();
});

async function carregarChamados() {
  mostrarChamadosListaStatus("neutral", "Carregando...");
  let dados;
  try {
    dados = await pedirAoN8n("listar-chamados", {});
  } catch (err) {
    // Sem isto a falha de rede virava uma promessa rejeitada sem dono e a
    // tela ficava presa em "Carregando..." pra sempre, sem dizer o que houve.
    mostrarChamadosListaStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
    painelChamadosChegaram("erro");
    return;
  }
  if (!dados || !dados.ok) {
    mostrarChamadosListaStatus("error", (dados && dados.mensagem) || "Não consegui carregar os chamados.");
    painelChamadosChegaram("erro");
    return;
  }
  chamadosSemData = dados.semData || [];
  chamadosComData = dados.comData || [];
  chamadosConcluidosDesde = dados.concluidosDesde || "";
  chamadosTemMaisAntigos = Boolean(dados.temMaisAntigos);
  chamadosTotalConcluidos = Number(dados.totalConcluidos) || 0;
  chamadosPrefixo = 0;
  chamadosJuntarAntigos();
  desenharListaChamados();
  if (!document.getElementById("page-chamados").classList.contains("hidden")) chamadosBuscarPagina();
  desenharAgenda();
  lembreteAtualizar();
  painelChamadosChegaram("ok");
  mostrarChamadosListaStatus("neutral", "");
  // Quais estão sendo atendidos agora: depende dos chamados já carregados
  // (a visita só conta se o chamado estiver mesmo "Em andamento").
  carregarAtendimentos();
}

recarregarChamadosBotao.addEventListener("click", carregarChamados);
agendaAtualizarBotao.addEventListener("click", carregarChamados);

// ----- lembretes flutuantes -----
//
// Só funciona com o app aberto -- decisão explícita (ver CONTEXTO.md
// 17/09/2026): nada de notificação do celular, o balão só existe enquanto a
// aba está de pé. Olha só pro que já está em chamadosComData (carregado por
// carregarChamados, mais abaixo isso passa a rodar já ao entrar, não só ao
// abrir Consultar/Agenda) -- não bate no n8n de novo pra isso.
//
// Três avisos, um único balão:
//   - "atrasado": confirmado (Agendado) e o horário já passou de verdade.
//   - "chegando": confirmado, faltam 2h ou 1h pro início (o mais próximo
//     ganha, não os dois juntos pro mesmo chamado).
//   - "resumo diário": uma vez por dia a partir das 6h, com tudo de hoje.
//
// "Ainda não executado" hoje é só "status = Agendado": não existe outro jeito
// de sair desse status a não ser Cancelado (que já não entra, filtrado em
// lembreteElegivel) ou o novo Concluído (idem).

// Do mais perto pro mais longe de propósito: um chamado a 45min do início
// bate tanto em "<= 60" quanto em "<= 120", e quem tem que ganhar é o mais
// perto (senão o aviso de 2h nunca aparecia atualizado pra 1h -- ficava
// preso no primeiro que a busca encontrasse na ordem errada).
const LEMBRETE_ANTECEDENCIA_MIN = [60, 120]; // 1h e 2h antes
const CHAVE_LEMBRETE_RESUMO = "lembrete_resumo_diario_ultimo";
const CHAVE_LEMBRETE_MINIMIZADO = "lembrete_minimizado";

const lembreteBalaoEl = document.getElementById("lembrete-balao");
const lembreteListaEl = document.getElementById("lembrete-lista");
const lembretePillEl = document.getElementById("lembrete-pill");
const lembretePillContagemEl = document.getElementById("lembrete-pill-contagem");
const lembreteMinimizarBotao = document.getElementById("lembrete-minimizar");
const lembreteFecharBotao = document.getElementById("lembrete-fechar");

let lembreteAtivos = [];
// Chaves de lembrete já mostradas nesta sessão -- é o que diferencia "ainda é
// o mesmo aviso de antes" (não reabre sozinho se foi fechado) de "isso é
// novo" (reabre mesmo fechado, exceto se só estava minimizado).
let lembreteChavesVistas = new Set();
let lembreteEstado = sessionStorage.getItem(CHAVE_LEMBRETE_MINIMIZADO) === "1" ? "minimizado" : "expandido";

function lembreteElegivel(c) {
  return c.status === "Agendado" && c.reservadoInicio && c.reservadoFim;
}

function lembreteCalcularAtivos() {
  const agora = agAgora();
  const hojeBrasilia = agDataStr(agDia(agora));
  const itens = [];

  chamadosComData.filter(lembreteElegivel).forEach((c) => {
    const ini = agDeIso(c.reservadoInicio);
    const fim = agDeIso(c.reservadoFim);

    if (fim < agora) {
      itens.push({
        chave: `atrasado:${c.id}`,
        classe: "atrasado",
        texto: `Chamado #${c.numero} (${c.clienteNome || "sem nome"}) era pra ter acontecido às ${agHoraStr(ini)}. Foi?`,
        chamado: c,
      });
      return;
    }

    const faltamMin = (ini - agora) / MS_MIN;
    // O mais próximo primeiro: se faltam 90min, já passou dos 120 mas não
    // dos 60 -- não faz sentido os dois avisos juntos pro mesmo chamado.
    for (const antecedenciaMin of LEMBRETE_ANTECEDENCIA_MIN) {
      if (faltamMin > 0 && faltamMin <= antecedenciaMin) {
        itens.push({
          chave: `chegando:${antecedenciaMin}:${c.id}`,
          classe: "chegando",
          texto: `Chamado #${c.numero} (${c.clienteNome || "sem nome"}) às ${agHoraStr(ini)} — em ${agendaDuracaoTexto(ini - agora)}.`,
          chamado: c,
        });
        break;
      }
    }
  });

  // Resumo diário: a partir das 6h da manhã (hora de Brasília), o dia
  // inteiro -- fica na lista até acabar o dia (não só no instante em que
  // apareceu). Quem decide se ele conta como "novidade" pra reabrir um balão
  // fechado é lembreteAtualizar(), olhando o localStorage; aqui ele SEMPRE
  // entra depois das 6h, senão sumia da lista sozinho no próximo recálculo.
  const horaAgora = new Date(agora).getUTCHours();
  if (horaAgora >= 6) {
    const doDia = chamadosComData
      .filter((c) => lembreteElegivel(c) && agDataStr(agDia(agDeIso(c.reservadoInicio))) === hojeBrasilia)
      .sort((a, b) => agDeIso(a.reservadoInicio) - agDeIso(b.reservadoInicio));
    itens.push({
      chave: `resumo:${hojeBrasilia}`,
      classe: "resumo",
      resumoDiario: true,
      // Dia sem nenhum chamado: aviso sem nada a fazer (o balão começa recolhido, ver lembreteAplicarEstado).
      vazio: !doDia.length,
      texto: doDia.length
        ? `Hoje: ${doDia.length} chamado${doDia.length > 1 ? "s" : ""} confirmado${doDia.length > 1 ? "s" : ""} na agenda — ${
            doDia.map((c) => `#${c.numero} às ${agHoraStr(agDeIso(c.reservadoInicio))}`).join(", ")
          }.`
        : "Hoje não tem nenhum chamado confirmado na agenda.",
    });
  }

  return itens;
}

// Pedido do dono (16/11/2026): em dia sem chamado, o único aviso é "hoje não tem nada" e ele cobria o canto das
// listas. Nesses dias o balão começa recolhido no sininho; tocar nele abre normalmente. Qualquer aviso de verdade
// (chamado chegando, atrasado, resumo com chamados) continua abrindo o balão como antes.
let lembreteAbertoAMao = false;
const lembreteSoAvisoVazio = () => lembreteAtivos.length > 0 && lembreteAtivos.every((item) => item.vazio);

function lembreteAplicarEstado() {
  const temItens = lembreteAtivos.length > 0;
  const estado = lembreteEstado === "expandido" && lembreteSoAvisoVazio() && !lembreteAbertoAMao ? "minimizado" : lembreteEstado;
  lembreteBalaoEl.classList.toggle("hidden", !temItens || estado !== "expandido");
  lembretePillEl.classList.toggle("hidden", !temItens || estado !== "minimizado");
}

function lembreteDesenhar() {
  // Só o sininho quando não há nada a fazer: um "1" ali parecia um aviso pendente.
  lembretePillContagemEl.textContent = lembreteSoAvisoVazio() ? "" : String(lembreteAtivos.length);
  lembretePillContagemEl.classList.toggle("hidden", lembreteSoAvisoVazio());
  lembreteListaEl.innerHTML = "";
  lembreteAtivos.forEach((item) => {
    const el = document.createElement(item.chamado ? "div" : "p");
    el.className = `lembrete-item ${item.classe}`;
    if (!item.chamado) {
      el.textContent = item.texto;
      lembreteListaEl.appendChild(el);
      return;
    }
    // O texto pula direto pro chamado na Agenda -- reaproveita o clique do
    // menu lateral (troca de página + agendaAoAbrir()) e depois centraliza nele.
    const texto = document.createElement("button");
    texto.type = "button";
    texto.className = "lembrete-texto";
    texto.textContent = item.texto;
    texto.addEventListener("click", () => {
      const itemMenu = document.querySelector('.sidebar-item[data-page="agenda"]');
      if (itemMenu) itemMenu.click();
      agendaPularPara(item.chamado);
    });
    el.appendChild(texto);
    // "Chegando" e "atrasado" aparecem justo na hora de começar: atalho.
    if (podeIniciarAtendimento(item.chamado)) {
      const iniciar = document.createElement("button");
      iniciar.type = "button";
      iniciar.className = "lembrete-iniciar";
      iniciar.textContent = "▶ Iniciar";
      iniciar.title = rotuloIniciarAtendimento(item.chamado).replace("▶ ", "");
      iniciar.addEventListener("click", () => iniciarAtendimento(item.chamado));
      el.appendChild(iniciar);
    }
    lembreteListaEl.appendChild(el);
  });
  lembreteAplicarEstado();
}

// "Já visto antes" pra decidir se algo é novidade de verdade (reabre um balão
// fechado) ou só continua na lista de sempre. Os avisos de horário usam só
// lembreteChavesVistas (na memória, reseta a cada sessão -- reabrir o app com
// um chamado agora dentro de 1h deve avisar de novo, e é o que se espera). O
// resumo diário é diferente: ele tem que sobreviver a um fechar/abrir do app
// no MESMO dia sem reabrir o balão de novo, então também olha o localStorage.
function lembreteJaVistoAntes(chave) {
  if (lembreteChavesVistas.has(chave)) return true;
  if (chave.startsWith("resumo:")) return localStorage.getItem(CHAVE_LEMBRETE_RESUMO) === chave.slice(7);
  return false;
}

function lembreteAtualizar() {
  const novos = lembreteCalcularAtivos();
  const temNovidade = novos.some((item) => !lembreteJaVistoAntes(item.chave));
  novos.forEach((item) => lembreteChavesVistas.add(item.chave));
  novos.filter((item) => item.resumoDiario).forEach((item) => {
    localStorage.setItem(CHAVE_LEMBRETE_RESUMO, item.chave.slice(7));
  });

  lembreteAtivos = novos;

  // Fechar é "por enquanto", não "pra sempre": um lembrete de verdade novo
  // reabre o balão. Minimizado não é forçado a expandir -- só a contagem
  // muda, pra não incomodar quem escolheu deixar pequeno.
  if (temNovidade && lembreteEstado === "fechado") lembreteEstado = "expandido";

  lembreteDesenhar();
}

lembreteMinimizarBotao.addEventListener("click", () => {
  lembreteEstado = "minimizado";
  sessionStorage.setItem(CHAVE_LEMBRETE_MINIMIZADO, "1");
  lembreteAplicarEstado();
});

lembreteFecharBotao.addEventListener("click", () => {
  lembreteEstado = "fechado";
  sessionStorage.removeItem(CHAVE_LEMBRETE_MINIMIZADO);
  lembreteAplicarEstado();
});

lembretePillEl.addEventListener("click", () => {
  lembreteAbertoAMao = true;
  lembreteEstado = "expandido";
  sessionStorage.removeItem(CHAVE_LEMBRETE_MINIMIZADO);
  lembreteAplicarEstado();
});

// A cada minuto é granularidade de sobra pra avisos pensados em horas -- e
// roda sempre, em qualquer aba (diferente do refresco da linha "AGORA" da
// Agenda, que só roda com a página da Agenda visível).
setInterval(lembreteAtualizar, 60000);

// ----- editar chamado -----
//
// Uma tela só cobre tudo: endereço/local/descrição/observações/anexos/
// contato (via "App - Editar chamado"). Agendamento não é feito por aqui
// (ver CONTEXTO.md 14/09/2026) — o cliente em si também não muda, só o que
// foi pedido, onde, e pra quem.

// Ao lado do nome do cliente: contato, cargo (se tiver) e data de abertura.
function edicaoCabecalhoInfo(chamado, cadastro) {
  const alvo = chamadoEditarTitulo.querySelector(".chamado-editar-info");
  if (!alvo) return;
  edicaoContatoEsconder();
  const contato = String(chamado.contatoNome || "").trim();
  const cargo = cadastro && cadastro.cargo && !/[([]/.test(contato) ? ` (${cadastro.cargo})` : "";
  const aberto = chamado.criadoEm ? `Aberto em ${new Date(chamado.criadoEm).toLocaleDateString("pt-BR")}` : "";
  alvo.innerHTML = "";
  if (contato) {
    const nome = document.createElement("span");
    nome.className = "chamado-editar-contato";
    nome.tabIndex = 0;
    nome.textContent = contato;
    edicaoContatoLigar(nome, cadastro || { nome: contato, whatsapps: chamado.contatoWhatsApp ? [chamado.contatoWhatsApp] : [] });
    alvo.append(nome, cargo);
    if (aberto) alvo.append(" · ");
  }
  alvo.append(aberto);
}

// Balãozinho com o cadastro do contato: no computador aparece com o mouse em cima; no celular, um toque mostra e outro esconde.
function edicaoContatoEsconder() {
  const aberto = document.getElementById("chamado-contato-flutuante");
  if (aberto) aberto.remove();
}
function edicaoContatoMostrar(alvo, ct) {
  edicaoContatoEsconder();
  const caixa = document.createElement("div");
  caixa.id = "chamado-contato-flutuante";
  const linha = (rotulo, valor) => {
    if (!valor) return;
    const p = document.createElement("p");
    const r = document.createElement("span");
    r.textContent = rotulo;
    p.append(r, valor);
    caixa.appendChild(p);
  };
  linha("Nome", ct.nome);
  linha("Cargo", ct.cargo);
  linha("Empresa", (ct.empresas || []).join("\n"));
  linha("WhatsApp", (ct.whatsapps || []).join("\n"));
  linha("E-mail", (ct.emails || []).join("\n"));
  linha("Observações", ct.observacoes);
  chamadoEditarBox.appendChild(caixa);
  const a = alvo.getBoundingClientRect();
  const b = chamadoEditarBox.getBoundingClientRect();
  caixa.style.top = a.bottom - b.top + chamadoEditarBox.scrollTop + 6 + "px";
  caixa.style.left = Math.max(12, Math.min(a.left - b.left, chamadoEditarBox.clientWidth - caixa.offsetWidth - 12)) + "px";
}
function edicaoContatoLigar(nome, ct) {
  let toque = false;
  nome.addEventListener("pointerdown", (e) => { toque = e.pointerType !== "mouse"; });
  nome.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") edicaoContatoMostrar(nome, ct); });
  nome.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") edicaoContatoEsconder(); });
  nome.addEventListener("click", () => {
    if (!toque) return;
    if (document.getElementById("chamado-contato-flutuante")) edicaoContatoEsconder();
    else edicaoContatoMostrar(nome, ct);
  });
}
document.addEventListener("click", (e) => {
  if (!e.target.closest(".chamado-editar-contato, #chamado-contato-flutuante")) edicaoContatoEsconder();
});

async function abrirEdicaoChamado(chamado, { somenteVer = false } = {}) {
  chamadoEditarBox.style.translate = ""; // abre sempre no meio da tela
  chamadoEditandoAtual = chamado;
  chamadoEditarTitulo.innerHTML = `<small class="chamado-editar-numero">#${escapeHtml(String(chamado.numero))}</small> ${escapeHtml(chamado.clienteNome || "")}<span class="chamado-editar-info"></span>`;
  edicaoCabecalhoInfo(chamado, null);

  editChamadoLocalExato.value = chamado.localExato || "";
  // O campo é de hora (HH:MM). Texto livre antigo ("depois das 14h") não cabe
  // nele: fica em branco e, se continuar em branco, o valor antigo não é tocado.
  horaPor(editChamadoChegada, /^\d{2}:\d{2}$/.test(chamado.horarioCombinadoCliente || "") ? chamado.horarioCombinadoCliente : "");
  horaPor(document.getElementById("edit-chamado-chegada-fim"), /^\d{2}:\d{2}$/.test(chamado.horarioCombinadoFim || "") ? chamado.horarioCombinadoFim : "");
  chegadaSincronizar(editChamadoChegada);
  edicaoMotivosMontar(chamado.descricaoSolicitacao);
  editChamadoObservacoes.value = chamado.observacoesServico || "";

  if (chamado.anexos && chamado.anexos.length) {
    editChamadoAnexosAtuaisBloco.classList.remove("hidden");
    editChamadoAnexosAtuais.innerHTML = chamado.anexos
      .map((a) => `<p class="doc-hint">📎 ${a.url ? `<a href="${escapeHtml(a.url)}" target="_blank" rel="noopener">${escapeHtml(a.filename)}</a>` : escapeHtml(a.filename)}</p>`).join("");
  } else {
    editChamadoAnexosAtuaisBloco.classList.add("hidden");
    editChamadoAnexosAtuais.innerHTML = "";
  }

  mostrarEditChamadoStatus("neutral", "");

  edicaoModoVer(somenteVer);
  chamadoEditarBox.classList.remove("hidden");
  chamadoEditarBox.scrollTop = 0;
  editChamadoMotivos.querySelectorAll("textarea").forEach(chamadoMotivoAjustar);

  // Endereço e contato: só mostra escolha se o cliente tiver mais de um.
  // Carrega depois de abrir a caixa, pra não atrasar a abertura da tela.
  editChamadoLocalEscolhaBox.classList.add("hidden");
  editChamadoListaLocais.innerHTML = "";
  chamadoEditLocalEscolhidoId = "";
  editChamadoContatoEscolhaBox.classList.add("hidden");
  editChamadoListaContatos.innerHTML = "";
  chamadoEditContatoEscolhidoId = "";
  if (chamado.clienteId) {
    const [locaisResp, contatosResp] = await Promise.all([
      pedirAoN8n("listar-locais", { entidadeId: chamado.clienteId }),
      pedirAoN8n("listar-contatos", { entidadeId: chamado.clienteId }),
    ]);
    const listaLocais = (locaisResp && locaisResp.locais) || [];
    const listaContatos = (contatosResp && contatosResp.contatos) || [];
    // O chamado guarda só o nome do contato; o cargo vem do cadastro dele.
    const doChamado = listaContatos.find((ct) => ct.nome === chamado.contatoNome);
    if (doChamado && chamadoEditandoAtual === chamado) {
      edicaoCabecalhoInfo(chamado, doChamado);
      // A empresa onde o contato trabalha só vem no cadastro de contatos (sem atrasar o resto da tela).
      buscarContatosSalvos().then(() => {
        const completo = contatosCadastrados.find((ct) => ct.id === doChamado.id);
        if (completo) doChamado.empresas = completo.empresas;
      });
    }

    if (!somenteVer && listaLocais.length > 1) {
      editChamadoLocalEscolhaBox.classList.remove("hidden");
      listaLocais.forEach((loc) => {
        const nomeLoc = loc.nome || loc.endereco || "Sem nome";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chamado-contato-item" + (loc.endereco === chamado.enderecoCopia ? " active" : "");
        btn.textContent = nomeLoc;
        if (loc.endereco === chamado.enderecoCopia) chamadoEditLocalEscolhidoId = loc.id;
        btn.addEventListener("click", () => {
          chamadoEditLocalEscolhidoId = loc.id;
          editChamadoListaLocais.querySelectorAll(".chamado-contato-item").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
        });
        editChamadoListaLocais.appendChild(btn);
      });
    }

    if (!somenteVer && listaContatos.length > 1) {
      editChamadoContatoEscolhaBox.classList.remove("hidden");
      listaContatos.forEach((ct) => {
        const nomeCt = ct.nome || ct.whatsapps[0] || ct.emails[0] || "Sem nome";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chamado-contato-item" + (nomeCt === chamado.contatoNome ? " active" : "");
        btn.textContent = nomeCt;
        if (nomeCt === chamado.contatoNome) chamadoEditContatoEscolhidoId = ct.id;
        btn.addEventListener("click", () => {
          chamadoEditContatoEscolhidoId = ct.id;
          editChamadoListaContatos.querySelectorAll(".chamado-contato-item").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
        });
        editChamadoListaContatos.appendChild(btn);
      });
    }
  }
}

// "Ver card completo": o mesmo balão, só para olhar (sem campos vazios, botões de arquivo nem Salvar).
function edicaoModoVer(ver) {
  chamadoEditarBox.classList.toggle("somente-ver", ver);
  editChamadoObservacoes.readOnly = ver;
  editChamadoObservacoes.classList.toggle("hidden", ver && !editChamadoObservacoes.value.trim());
  const sim = document.getElementById("edit-chamado-chegada-sim");
  [sim, editChamadoChegada, document.getElementById("edit-chamado-chegada-fim")].forEach((c) => { c.disabled = ver; });
  chamadoEditarBox.querySelector('label[for="edit-chamado-chegada-sim"]').classList.toggle("hidden", ver && !sim.checked);
  if (!ver) return;
  [...editChamadoMotivos.children].forEach((linha, i) => {
    const campo = linha.querySelector("textarea");
    campo.readOnly = true;
    if (i && !campo.value) linha.remove();
    else if (!campo.value) linha.classList.add("hidden");
  });
}

// O balão fica no meio da tela, por cima de tudo (o fundo some junto quando ele está escondido).
const chamadoEditarFundo = document.createElement("div");
chamadoEditarFundo.id = "chamado-editar-fundo";
chamadoEditarFundo.appendChild(chamadoEditarBox);
document.body.appendChild(chamadoEditarFundo);
function fecharEdicaoChamado() {
  edicaoContatoEsconder();
  chamadoEditarBox.classList.add("hidden");
  chamadoEditandoAtual = null;
}
document.getElementById("chamado-editar-x").addEventListener("click", fecharEdicaoChamado);
// Clicar e segurar numa parte vazia do balão arrasta ele pela tela (só com o mouse; no celular o dedo continua rolando).
chamadoEditarBox.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "mouse" || e.button !== 0) return;
  if (e.target.closest("button, input, textarea, select, label, a, .chamado-editar-contato, #chamado-contato-flutuante")) return;
  const caixa = chamadoEditarBox.getBoundingClientRect();
  if (e.clientX - caixa.left - chamadoEditarBox.clientLeft >= chamadoEditarBox.clientWidth) return; // barra de rolagem
  e.preventDefault();
  const [x0, y0] = (chamadoEditarBox.style.translate || "0px 0px").split(" ").map(parseFloat).concat(0);
  const mover = (m) => {
    // Sempre sobra um pedaço do alto do balão na tela para pegar de volta.
    const dx = Math.min(Math.max(m.clientX - e.clientX, 80 - caixa.right), innerWidth - 80 - caixa.left);
    const dy = Math.min(Math.max(m.clientY - e.clientY, -caixa.top), innerHeight - 60 - caixa.top);
    chamadoEditarBox.style.translate = `${x0 + dx}px ${y0 + dy}px`;
  };
  const soltar = () => {
    window.removeEventListener("pointermove", mover);
    window.removeEventListener("pointerup", soltar);
    window.removeEventListener("pointercancel", soltar);
  };
  window.addEventListener("pointermove", mover);
  window.addEventListener("pointerup", soltar);
  window.addEventListener("pointercancel", soltar);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !chamadoEditarBox.classList.contains("hidden")) fecharEdicaoChamado();
});

async function salvarEdicaoChamado() {
  editChamadoSalvarBotao.disabled = true;
  mostrarEditChamadoStatus("neutral", "Salvando...");

  const corpoEdicao = {
    chamadoId: chamadoEditandoAtual.id,
    contatoId: chamadoEditContatoEscolhidoId,
    localId: chamadoEditLocalEscolhidoId,
    localExato: editChamadoLocalExato.value.trim(),
    descricaoSolicitacao: edicaoMotivosTexto(),
    ...(editChamadoChegada.value || /^\d{2}:\d{2}$/.test(chamadoEditandoAtual.horarioCombinadoCliente || "")
      ? { horarioCombinadoCliente: editChamadoChegada.value } : {}),
    ...(document.getElementById("edit-chamado-chegada-fim").value || chamadoEditandoAtual.horarioCombinadoFim
      ? { horarioCombinadoFim: document.getElementById("edit-chamado-chegada-fim").value } : {}),
    observacoesServico: editChamadoObservacoes.value.trim(),
    anexosNovos: JSON.stringify(chamadoMotivosAnexos(editChamadoMotivos).map((a) => ({ filename: a.filename, contentType: a.contentType, base64: a.base64 }))),
  };

  let respostaEdicao;
  try {
    respostaEdicao = await pedirAoN8n("editar-chamado", corpoEdicao);
  } catch (err) {
    editChamadoSalvarBotao.disabled = false;
    mostrarEditChamadoStatus("error", "Não consegui falar com o servidor.");
    return;
  }
  editChamadoSalvarBotao.disabled = false;
  if (!respostaEdicao || !respostaEdicao.ok) {
    mostrarEditChamadoStatus("error", (respostaEdicao && respostaEdicao.mensagem) || "Não consegui salvar.");
    return;
  }

  chamadoEditarBox.classList.add("hidden");
  chamadoEditandoAtual = null;
  await carregarChamados();
}

editChamadoSalvarBotao.addEventListener("click", async () => {
  await salvarEdicaoChamado();
});

// ----- finalizar orçamento -----
//
// Preenche o preço/detalhes combinados. Reaproveita o MESMO webhook de
// editar-chamado (flag finalizarOrcamento=true) -- por isso manda de volta
// o endereço/descrição/observações sem mudar nada: esse webhook sempre
// regrava os três a partir do que vier no pedido, e sem reenviar o valor
// atual eles seriam apagados.
let orcamentoEditando = null;

function abrirFinalizarOrcamento(chamado) {
  orcamentoEditando = chamado;
  orcamentoTitulo.textContent = `Orçamento #${chamado.numero} — ${chamado.clienteNome}`;
  porValorNoCampo(orcamentoValorMaterialInput, chamado.orcamentoValorMaterial);
  porValorNoCampo(orcamentoValorMaoObraInput, chamado.orcamentoValorMaoDeObra);
  porValorNoCampo(orcamentoValorAproximadoInput, chamado.orcamentoValorAproximado);
  orcamentoFormaPagamentoInput.value = chamado.orcamentoFormaPagamento || "";
  orcamentoDetalhesInput.value = chamado.orcamentoDetalhes || "";
  mostrarOrcamentoStatus("neutral", "");
  orcamentoBox.classList.remove("hidden");
  orcamentoBox.scrollIntoView({ behavior: "smooth", block: "start" });
}

orcamentoCancelarFormBotao.addEventListener("click", () => {
  orcamentoBox.classList.add("hidden");
  orcamentoEditando = null;
});

async function salvarOrcamento() {
  const material = valorDoCampo(orcamentoValorMaterialInput);
  const maoDeObra = valorDoCampo(orcamentoValorMaoObraInput);
  const aproximado = valorDoCampo(orcamentoValorAproximadoInput);
  // Finalizar sem preço nenhum não faz sentido -- é justamente o que essa
  // tela existe pra registrar. Confere aqui, na hora, sem ida nenhuma ao
  // servidor: mais rápido pra quem digitou errado perceber.
  if (!material && !maoDeObra && !aproximado) {
    mostrarOrcamentoStatus("error", "Informe pelo menos um valor (material, mão de obra ou aproximado).");
    return;
  }

  orcamentoSalvarBotao.disabled = true;
  mostrarOrcamentoStatus("neutral", "Salvando...");

  const corpo = {
    chamadoId: orcamentoEditando.id,
    finalizarOrcamento: "true",
    orcamentoValorMaterial: String(material),
    orcamentoValorMaoDeObra: String(maoDeObra),
    orcamentoValorAproximado: String(aproximado),
    orcamentoFormaPagamento: orcamentoFormaPagamentoInput.value.trim(),
    orcamentoDetalhes: orcamentoDetalhesInput.value.trim(),
    // Reenviados sem mudar -- ver comentário acima.
    localExato: orcamentoEditando.localExato || "",
    descricaoSolicitacao: orcamentoEditando.descricaoSolicitacao || "",
    observacoesServico: orcamentoEditando.observacoesServico || "",
  };

  let resposta;
  try {
    resposta = await pedirAoN8n("editar-chamado", corpo);
  } catch (err) {
    orcamentoSalvarBotao.disabled = false;
    mostrarOrcamentoStatus("error", "Não consegui falar com o servidor.");
    return;
  }
  orcamentoSalvarBotao.disabled = false;
  if (!resposta || !resposta.ok) {
    mostrarOrcamentoStatus("error", (resposta && resposta.mensagem) || "Não consegui salvar.");
    return;
  }

  mostrarToast("Orçamento finalizado!");
  orcamentoBox.classList.add("hidden");
  orcamentoEditando = null;
  await carregarChamados();
}

orcamentoSalvarBotao.addEventListener("click", async () => {
  await salvarOrcamento();
});

// "Consultar chamados" e "Agenda" mostram o mesmo dado carregado uma vez só
// (chamadosSemData/chamadosComData), cada um do seu jeito -- qualquer um dos
// dois dispara o carregamento na primeira vez.
function carregarChamadosSeNecessario() {
  if (!chamadosPaginaCarregada) {
    chamadosPaginaCarregada = true;
    carregarChamados();
  }
}

// Chamados: uma página só, com as abas "Consultar" e "Criar chamado" (08/11/2026). Vindo de
// outra tela, ela abre sempre em "Consultar" (pedido do dono). Tocar no menu já estando nela não
// troca a aba, para não esconder um chamado sendo criado.
const paginaChamados = document.getElementById("page-chamados");
const menuChamados = document.querySelector('.sidebar-item[data-page="chamados"]');

function mostrarAbaChamados(alvo) {
  paginaChamados.querySelectorAll(".subtab").forEach((aba) => aba.classList.toggle("active", aba.dataset.subpage === alvo));
  paginaChamados.querySelectorAll(".subpage").forEach((bloco) => bloco.classList.toggle("hidden", bloco.id !== `subpage-${alvo}`));
  ajustarAlturasAuto(paginaChamados);
}

// Leva para a lista (Agenda, atendimento, avisos de horário): abre a página e a aba Consultar.
function irParaConsultarChamados() {
  menuChamados.click();
  mostrarAbaChamados("ch-consultar");
}

// Botão da fila na Agenda, acima de "Concluído" (dono, 08/12/2026).
// Por ele abre só a consulta, sem as abas (o menu volta ao normal).
document.getElementById("agenda-fila-janela").addEventListener("click", () => {
  irParaConsultarChamados();
  paginaChamados.classList.add("so-consultar");
});

// Captura: roda antes do ouvinte geral do menu, que é quem mostra a página.
menuChamados.addEventListener("click", () => {
  paginaChamados.classList.remove("so-consultar", "so-criar");
  if (paginaChamados.classList.contains("hidden")) mostrarAbaChamados("ch-consultar");
}, true);
menuChamados.addEventListener("click", carregarChamadosSeNecessario);
menuChamados.addEventListener("click", () => {
  Object.keys(chamadosLimite).forEach((g) => { chamadosLimite[g] = CHAMADOS_POR_VEZ; });
  desenharListaChamados();
  chamadosBuscarPagina();
});
document.querySelector('.sidebar-item[data-page="agenda"]').addEventListener("click", () => {
  // A ordem importa: quem troca de página é o ouvinte lá de cima, que roda
  // antes deste. Então aqui a #page-agenda já está visível e tem altura de
  // verdade -- é o que a linha do tempo precisa pra se posicionar direito.
  agendaAoAbrir();
  carregarChamadosSeNecessario();
});

// ----- Sair -----

const sairBotao = document.getElementById("sair");
// Só o texto muda: o ícone do botão fica.
const sairTexto = document.getElementById("sair-texto");

function desarmarSaida() {
  sairBotao.classList.remove("confirmando");
  sairTexto.textContent = "Sair";
}

// Dois toques: o primeiro mostra "Confirmar saída", o segundo sai. Com algo
// mexido e não salvo, o primeiro toque antes pergunta "Salvar as alterações?".
sairBotao.addEventListener("click", () => {
  if (!sairBotao.classList.contains("confirmando")) {
    const armar = () => {
      sairBotao.classList.add("confirmando");
      sairTexto.textContent = "Confirmar saída";
    };
    if (pendenteDeSalvar()) {
      closeSidebar();
      antesDeSair(armar);
    } else {
      armar();
    }
    return;
  }

  descartarEdicaoDaConsulta();

  // A sessão guardada tem que ir embora, senão o app entraria sozinho de
  // novo e o Sair não teria efeito nenhum. O endereço do n8n fica: é ajuste
  // do aparelho, não da sessão.
  if (sessao) encerrarSessaoNoServidor(sessao.tokenSessao);
  apagarSessao();

  limparFormulario();
  esconderFormulario();
  documentoInput.value = "";
  documentoAtual = "";
  semDocumento = false;
  tipoCnpjBox.classList.add("hidden");
  mostrarDica("neutral", "");

  // A lista da Consulta some junto: o próximo login começa com dados
  // frescos do n8n, em vez do que ficou em memória desta sessão.
  listaBox.innerHTML = "";
  listaCarregada = false;
  buscaInput.value = "";
  mostrarListaStatus("neutral", "");

  // O Financeiro também: valores em aberto não devem ficar na tela depois de
  // sair, nem sobrar em memória para o próximo login.
  fecharFormDespesa();
  fecharFormRecorrente();
  fecharFormReceita();
  despesas = [];
  fornecedores = [];
  recorrentes = [];
  recebimentos = [];
  conferencias = [];
  retiradas = [];
  cartoes = [];
  configFin = null;
  financeiroCarregado = false;
  listaDespesasBox.innerHTML = "";
  listaRecorrentesBox.innerHTML = "";
  listaReceitasBox.innerHTML = "";
  buscaDespesa.value = "";
  buscaReceita.value = "";
  filtroSituacao.value = "abertas";
  filtroSituacaoReceita.value = "abertas";
  resumoDespesas.classList.add("hidden");
  resumoReceber.classList.add("hidden");
  document.getElementById("painel-conteudo").classList.add("hidden");
  document.getElementById("divisao-conteudo").classList.add("hidden");
  listaRetiradasBox.innerHTML = "";
  listaCartoesBox.innerHTML = "";
  atualizarListasDeApoio();
  atualizarFiltroDeMeses();
  mostrarListaDespesasStatus("neutral", "");
  mostrarListaRecorrentesStatus("neutral", "");

  // Chamados também: dados de um dono não devem sobrar em memória pro
  // próximo login neste aparelho.
  chamadosCadastros = [];
  chamadosCadastrosCarregados = false;
  chamadosPaginaCarregada = false;
  chamadosSemData = [];
  chamadosComData = [];
  chamadosAntigos.clear();
  chamadosMesesPedidos.clear();
  chamadosTemMaisAntigos = false;
  chamadosTudoPedido = false;
  chamadosTotalConcluidos = 0;
  chamadosPrefixo = 0;
  chamadoEditandoAtual = null;
  chamadoEditContatoEscolhidoId = "";
  soltarAnexos(chamadoMotivosAnexos(editChamadoMotivos));
  editChamadoMotivos.innerHTML = "";
  listaChamadosSemData.innerHTML = "";
  listaChamadosComData.innerHTML = "";
  document.getElementById("lista-chamados-andamento").innerHTML = "";
  document.getElementById("lista-chamados-concluidos").innerHTML = "";
  chamadosListaClientes.innerHTML = "";

  // Agenda: fila, linha do tempo e o histórico de desfazer somem junto — o
  // próximo login não pode desfazer coisa do dono anterior.
  agendaHistorico = [];
  agendaHistoricoPos = 0;
  agendaPosicionada = false;
  agendaLimparArraste();
  agendaFecharMenu();
  agendaEsconderAviso();
  agendaListaEl.innerHTML = "";
  agendaItensEl.innerHTML = "";
  agendaAtualizarBotoesHistorico();
  chamadoEditarBox.classList.add("hidden");
  mostrarChamadosListaStatus("neutral", "");
  limparFormularioChamado();

  // Lembretes também: nada do dono anterior deve continuar avisando (ou
  // "já mostrado hoje") pro próximo login neste aparelho.
  lembreteAtivos = [];
  lembreteChavesVistas = new Set();
  lembreteEstado = "expandido";
  lembreteAbertoAMao = false;
  sessionStorage.removeItem(CHAVE_LEMBRETE_MINIMIZADO);
  lembreteDesenhar();

  // Usuários: a lista de pessoas não fica na tela nem em memória.
  limparUsuarios();
  // Atendimentos e rascunhos do que estava sendo escrito também saem.
  limparAtendimentos();

  desarmarSaida();
  closeSidebar();
  appView.classList.add("hidden");
  irParaLogin();
});

// ----- Atendimento (fase 1: iniciar, acompanhar, concluir) -----
//
// Cada ida ao local é uma Visita (tabela própria no Airtable), ligada ao
// chamado. Iniciar deixa o chamado "Em andamento" e abre a aba Atendimento;
// concluir fecha a visita e, num atendimento, conclui o chamado -- numa visita
// de orçamento, o chamado volta pra fila até o orçamento ser enviado. Tudo
// pelo webhook "atendimento" (ver CONTEXTO.md, 28/09/2026).

const atendimentoConteudo = document.getElementById("atendimento-conteudo");
const faixaAtendimento = document.getElementById("faixa-atendimento");
const menuAtendimentoContagem = document.getElementById("menu-atendimento-contagem");
const CHAVE_RASCUNHO_ATENDIMENTO = "atendimento_rascunho:";
let atendimentos = []; // visitas "Em andamento": { id, chamadoId, inicioReal, iniciadoPor }
let atendimentoAbertoId = "";
let iniciandoAtendimento = false;

function podeIniciarAtendimento(c) {
  return Boolean(c && c.reservadoInicio
    && (c.status === "Agendado" || c.status === "Aguardando confirmação de data"));
}

// Data ainda não confirmada não bloqueia: o mesmo toque confirma e inicia
// (acontece de esquecer de confirmar antes de ir).
function rotuloIniciarAtendimento(c) {
  if (c.status !== "Agendado") return "▶ Confirmar e iniciar";
  return c.tipoChamado === "Orçamento" ? "▶ Iniciar visita" : "▶ Iniciar atendimento";
}

function chamadoPorId(id) {
  return chamadosComData.find((c) => c.id === id) || chamadosSemData.find((c) => c.id === id) || null;
}

// Só conta visita cujo chamado está mesmo em andamento: uma visita que
// sobrou de uma falha no meio do caminho não aparece como atendimento.
function atendimentosValidos() {
  return atendimentos.filter((v) => {
    const c = chamadoPorId(v.chamadoId);
    return c && c.status === "Em andamento";
  });
}

function tempoDecorrido(iso) {
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")} min` : `${h} h`;
}

function digitosComDdi(numero) {
  const d = String(numero || "").replace(/\D/g, "");
  if (!d) return "";
  return d.length <= 11 ? "55" + d : d;
}

async function carregarAtendimentos() {
  try {
    const resposta = await pedirAoN8n("atendimento", { acao: "listar" });
    if (!resposta || !resposta.ok) return;
    atendimentos = resposta.visitas || [];
    atualizarAtendimentoNaTela();
  } catch (err) {
    // Silencioso: sem isso a faixa só não aparece; o resto do app segue.
  }
}

function atendimentoNaTela() {
  return !document.getElementById("page-atendimento").classList.contains("hidden");
}

function atualizarFaixaAtendimento() {
  const validos = atendimentosValidos();
  menuAtendimentoContagem.textContent = String(validos.length);
  menuAtendimentoContagem.classList.toggle("hidden", !validos.length);
  faixaAtendimento.classList.toggle("hidden", !validos.length || atendimentoNaTela());
  if (!validos.length) return;
  if (validos.length === 1) {
    const c = chamadoPorId(validos[0].chamadoId);
    faixaAtendimento.textContent =
      `▶ Em atendimento: #${c.numero} ${c.clienteNome || ""} · há ${tempoDecorrido(validos[0].inicioReal)}`;
  } else {
    faixaAtendimento.textContent = `▶ ${validos.length} atendimentos em andamento`;
  }
}

function atualizarAtendimentoNaTela() {
  atualizarFaixaAtendimento();
  painelDesenhar();
  if (atendimentoNaTela()) desenharAtendimento();
}

// O relógio anda sozinho; só o texto do tempo muda, nunca o formulário (senão
// apagaria o que a pessoa está digitando).
function atualizarTemposAtendimento() {
  document.querySelectorAll("[data-tempo-desde]").forEach((el) => {
    el.textContent = tempoDecorrido(el.dataset.tempoDesde);
  });
  atualizarFaixaAtendimento();
}
setInterval(atualizarTemposAtendimento, 30000);

function redesenharDepoisDoAtendimento() {
  desenharListaChamados();
  if (chamadosPaginaCarregada) agendaRedesenhar();
  lembreteAtualizar();
  atualizarFaixaAtendimento();
  painelDesenhar();
}

async function iniciarAtendimento(c) {
  if (iniciandoAtendimento || !podeIniciarAtendimento(c)) return;
  const hoje = agDataStr(agDia(agAgora()));
  const diaMarcado = agDataStr(agDia(agDeIso(c.reservadoInicio)));
  if (diaMarcado !== hoje && !confirm(
    `O Chamado #${c.numero} está marcado pra ${new Date(c.reservadoInicio).toLocaleDateString("pt-BR")}, não pra hoje. Iniciar agora mesmo assim?`
  )) return;

  iniciandoAtendimento = true;
  mostrarToast(`Iniciando o Chamado #${c.numero}...`);
  let resposta;
  try {
    resposta = await pedirAoN8n("atendimento", {
      acao: "iniciar", chamadoId: c.id, confirmarData: c.status === "Agendado" ? "" : "true",
    });
  } catch (err) {
    resposta = null;
  } finally {
    iniciandoAtendimento = false;
  }
  if (!resposta || !resposta.ok || !resposta.visita) {
    mostrarToast((resposta && resposta.mensagem) || "Não foi possível falar com o n8n.", null, "erro");
    return;
  }

  const visita = resposta.visita;
  c.status = "Em andamento";
  // O bloco da Agenda passa a começar na hora real (mesma duração). Se atrasou,
  // quem foi empurrado já vem na resposta; se adiantou, ninguém mais se mexe.
  const mudouHorario = Boolean(resposta.horario);
  if (resposta.horario) {
    c.reservadoInicio = resposta.horario.reservadoInicio;
    c.reservadoFim = resposta.horario.reservadoFim;
  }
  const movidos = resposta.movidos || [];
  movidos.forEach((m) => {
    const x = chamadoPorId(m.id);
    if (x) { x.reservadoInicio = m.reservadoInicio; x.reservadoFim = m.reservadoFim; }
  });
  atendimentos = atendimentos.filter((v) => v.id !== visita.id).concat(visita);
  redesenharDepoisDoAtendimento();
  abrirAtendimento(visita.id);
  mostrarAlertaHorarioCombinado(movidos);
  const textoHorario = mudouHorario
    ? ` Horário real: ${formatarHoraIso(c.reservadoInicio)} às ${formatarHoraIso(c.reservadoFim)}.` : "";
  const textoMovidos = movidos.length ? ` Empurrou ${movidos.map((m) => "#" + m.numero).join(", ")}.` : "";
  // Sem pergunta antes de iniciar: o "Desfazer" cobre o toque errado.
  mostrarToast(`Chamado #${c.numero} em andamento.${textoHorario}${textoMovidos}`, {
    rotulo: "Desfazer",
    aoClicar: () => desfazerInicioAtendimento(visita.id),
  });
}

// Alerta persistente (não some sozinho) quando o atraso empurrou um chamado que
// tem horário de chegada combinado com o cliente. Não impede nada: a cascata
// já foi feita. O botão abre a edição do chamado com a mesma folga sugerida.
function fecharAlertaHorarioCombinado() {
  const antigo = document.getElementById("alerta-horario-combinado");
  if (antigo) antigo.remove();
}

function mostrarAlertaHorarioCombinado(movidos) {
  fecharAlertaHorarioCombinado();
  const afetados = (movidos || []).filter((m) => m.horarioCombinado);
  if (!afetados.length) return;
  const caixa = document.createElement("div");
  caixa.id = "alerta-horario-combinado";
  caixa.className = "alerta-horario-combinado";
  caixa.setAttribute("role", "alert");
  const titulo = document.createElement("strong");
  titulo.textContent = "Atenção: horário combinado com o cliente";
  caixa.appendChild(titulo);
  afetados.forEach((m) => {
    const linha = document.createElement("div");
    linha.className = "alerta-horario-combinado-linha";
    const texto = document.createElement("span");
    texto.textContent = `Chamado #${m.numero}${m.cliente ? " — " + m.cliente : ""} foi empurrado pra ${formatarHoraIso(m.reservadoInicio)}, mas a chegada combinada é ${m.horarioCombinado}.`;
    linha.appendChild(texto);
    const ajustar = document.createElement("button");
    ajustar.type = "button";
    ajustar.textContent = m.sugestaoHorarioCombinado ? `Ajustar (sugestão ${m.sugestaoHorarioCombinado})` : "Ajustar";
    ajustar.addEventListener("click", async () => {
      const x = chamadoPorId(m.id);
      if (!x) return;
      irParaConsultarChamados();
      await abrirEdicaoChamado(x);
      if (m.sugestaoHorarioCombinado) horaPor(editChamadoChegada, m.sugestaoHorarioCombinado);
      chegadaSincronizar(editChamadoChegada);
      editChamadoChegada.focus();
      linha.remove();
      if (!caixa.querySelector(".alerta-horario-combinado-linha")) caixa.remove();
    });
    linha.appendChild(ajustar);
    caixa.appendChild(linha);
  });
  const manter = document.createElement("button");
  manter.type = "button";
  manter.className = "alerta-horario-combinado-fechar";
  manter.textContent = "Entendi, manter os horários combinados";
  manter.addEventListener("click", fecharAlertaHorarioCombinado);
  caixa.appendChild(manter);
  document.body.appendChild(caixa);
}

async function desfazerInicioAtendimento(visitaId) {
  const visita = atendimentos.find((v) => v.id === visitaId);
  let resposta;
  try {
    resposta = await pedirAoN8n("atendimento", { acao: "desfazer", visitaId });
  } catch (err) {
    resposta = null;
  }
  if (!resposta || !resposta.ok) {
    mostrarToast((resposta && resposta.mensagem) || "Não consegui desfazer.", null, "erro");
    return;
  }
  atendimentos = atendimentos.filter((v) => v.id !== visitaId);
  apagarRascunhoAtendimento(visitaId);
  (resposta.restaurados || []).forEach((m) => {
    const x = chamadoPorId(m.id);
    if (x) { x.reservadoInicio = m.reservadoInicio; x.reservadoFim = m.reservadoFim; }
  });
  fecharAlertaHorarioCombinado();
  const c = visita && chamadoPorId(visita.chamadoId);
  if (c && c.status === "Em andamento") c.status = "Agendado";
  redesenharDepoisDoAtendimento();
  // Desfazer devolve pra onde a pessoa estava: a Agenda.
  if (atendimentoNaTela() && !atendimentosValidos().length) {
    const agenda = document.querySelector('.sidebar-item[data-page="agenda"]');
    if (agenda) agenda.click();
  } else if (atendimentoNaTela()) {
    desenharAtendimento();
  }
  mostrarToast("Início desfeito.");
}

function abrirAtendimento(visitaId) {
  atendimentoAbertoId = visitaId;
  const item = document.querySelector('.sidebar-item[data-page="atendimento"]');
  if (item) item.click();
}

async function abrirAtendimentoDoChamado(chamadoId) {
  let visita = atendimentos.find((v) => v.chamadoId === chamadoId);
  if (!visita) {
    await carregarAtendimentos();
    visita = atendimentos.find((v) => v.chamadoId === chamadoId);
  }
  if (!visita) {
    mostrarToast("Não achei o atendimento desse chamado. Toque em Atualizar na Agenda.", null, "erro");
    return;
  }
  abrirAtendimento(visita.id);
}

// Rascunho do que a pessoa está escrevendo, por visita: sobrevive a trocar
// de aba, a um recarregar e ao sinal que cai no meio do serviço.
function lerRascunhoAtendimento(visitaId) {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_RASCUNHO_ATENDIMENTO + visitaId)) || {};
  } catch (err) {
    return {};
  }
}

function guardarRascunhoAtendimento(visitaId, rascunho) {
  try {
    localStorage.setItem(CHAVE_RASCUNHO_ATENDIMENTO + visitaId, JSON.stringify(rascunho));
  } catch (err) {
    /* sem onde guardar: só não sobrevive a um recarregar */
  }
}

function apagarRascunhoAtendimento(visitaId) {
  try {
    localStorage.removeItem(CHAVE_RASCUNHO_ATENDIMENTO + visitaId);
  } catch (err) {
    /* nada a fazer */
  }
}

function desenharAtendimento() {
  const validos = atendimentosValidos();
  if (!validos.length) {
    atendimentoConteudo.innerHTML = `
      <p class="subtitle">Nenhum atendimento em andamento.</p>
      <p class="placeholder-text">Pra começar, toque no chamado na Agenda e em <strong>▶ Iniciar atendimento</strong>.</p>
      <button type="button" class="botao-secundario atendimento-ir-agenda">Ir pra Agenda</button>`;
    atendimentoConteudo.querySelector(".atendimento-ir-agenda").addEventListener("click", () => {
      const agenda = document.querySelector('.sidebar-item[data-page="agenda"]');
      if (agenda) agenda.click();
    });
    return;
  }

  if (!validos.some((v) => v.id === atendimentoAbertoId)) atendimentoAbertoId = validos[0].id;
  const v = validos.find((x) => x.id === atendimentoAbertoId);
  const c = chamadoPorId(v.chamadoId);
  const orcamento = c.tipoChamado === "Orçamento";

  const abas = validos.length > 1
    ? `<div class="atendimento-abas">${validos.map((x) => {
        const cx = chamadoPorId(x.chamadoId);
        return `<button type="button" class="atendimento-aba${x.id === v.id ? " ativa" : ""}" data-visita="${escapeHtml(x.id)}">` +
          `#${escapeHtml(String(cx.numero))} · ${escapeHtml(cx.clienteNome || "")}</button>`;
      }).join("")}</div>`
    : "";

  const telefone = digitosComDdi(c.contatoWhatsApp);
  const mapa = c.enderecoCopia
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.enderecoCopia)}`
    : "";
  const atalhos = [
    mapa ? `<a class="atalho" href="${escapeHtml(mapa)}" target="_blank" rel="noopener">📍 Abrir no mapa</a>` : "",
    telefone ? `<a class="atalho" href="https://wa.me/${telefone}" target="_blank" rel="noopener">💬 WhatsApp</a>` : "",
    telefone ? `<a class="atalho" href="tel:+${telefone}">📞 Ligar</a>` : "",
  ].join("");
  const anexos = (c.anexos || []).map((a) =>
    `<a href="${escapeHtml(a.url)}" target="_blank" rel="noopener">${escapeHtml(a.filename)}</a>`).join("<br>");

  atendimentoConteudo.innerHTML = `
    ${abas}
    <div class="atendimento-topo">
      <div class="atendimento-topo-linha">
        <span class="chamado-numero">#${escapeHtml(String(c.numero))}</span>
        ${orcamento ? `<span class="chamado-tipo-badge">Visita de orçamento</span>` : ""}
      </div>
      <p class="atendimento-tempo"><span class="atendimento-ponto" aria-hidden="true"></span>Em andamento há
        <strong data-tempo-desde="${escapeHtml(v.inicioReal)}">${tempoDecorrido(v.inicioReal)}</strong></p>
      <p class="doc-hint neutral">Iniciado às ${formatarHoraIso(v.inicioReal)}${v.iniciadoPor ? " por " + escapeHtml(v.iniciadoPor) : ""}</p>
    </div>

    <h2 class="atendimento-cliente">${escapeHtml(c.clienteNome || "Sem nome")}</h2>
    ${atalhos ? `<div class="atendimento-atalhos">${atalhos}</div>` : ""}

    <dl class="atendimento-dados">
      ${horarioCombinadoTexto(c) ? `<dt>Horário combinado</dt><dd><strong>${escapeHtml(horarioCombinadoTexto(c))}</strong></dd>` : ""}
      <dt>Endereço</dt>
      <dd>${escapeHtml(c.enderecoCopia || "—")}${c.localExato ? `<span class="atendimento-local">${escapeHtml(c.localExato)}</span>` : ""}</dd>
      ${c.contatoNome ? `<dt>Contato</dt><dd>${escapeHtml(c.contatoNome)}${c.contatoWhatsApp ? " · " + escapeHtml(c.contatoWhatsApp) : ""}</dd>` : ""}
      <dt>Pedido</dt>
      <dd class="atendimento-texto">${escapeHtml(c.descricaoSolicitacao || "—")}</dd>
      ${c.observacoesServico ? `<dt>Observações internas</dt><dd class="atendimento-texto">${escapeHtml(c.observacoesServico)}</dd>` : ""}
      ${anexos ? `<dt>Anexos</dt><dd>${anexos}</dd>` : ""}
    </dl>

    <form class="atendimento-encerrar bloco-cartao" novalidate>
      <h2 class="titulo-bloco">${orcamento ? "Encerrar visita" : "Concluir atendimento"}</h2>
      <label for="atendimento-resumo">${orcamento ? "O que foi visto no local" : "O que foi feito"}</label>
      <textarea id="atendimento-resumo" rows="4"></textarea>
      <label for="atendimento-recebido">Quem recebeu (opcional)</label>
      <input type="text" id="atendimento-recebido" autocomplete="off" maxlength="120" placeholder="Nome de quem acompanhou no local" />
      <button type="submit" class="atendimento-concluir">${orcamento ? "Encerrar visita" : "Concluir atendimento"}</button>
      ${orcamento ? `<p class="doc-hint neutral">Depois de encerrar, abre o formulário do orçamento pra preencher os valores.</p>` : ""}
      <div class="status atendimento-status"></div>
    </form>`;

  atendimentoConteudo.querySelectorAll(".atendimento-aba").forEach((aba) => {
    aba.addEventListener("click", () => {
      atendimentoAbertoId = aba.dataset.visita;
      desenharAtendimento();
    });
  });

  const form = atendimentoConteudo.querySelector(".atendimento-encerrar");
  const campoResumo = form.querySelector("#atendimento-resumo");
  const campoRecebido = form.querySelector("#atendimento-recebido");
  const rascunho = lerRascunhoAtendimento(v.id);
  campoResumo.value = rascunho.resumo || "";
  campoRecebido.value = rascunho.recebidoPor || "";
  const guardar = () => guardarRascunhoAtendimento(v.id, { resumo: campoResumo.value, recebidoPor: campoRecebido.value });
  campoResumo.addEventListener("input", guardar);
  campoRecebido.addEventListener("input", guardar);
  form.addEventListener("submit", (evento) => {
    evento.preventDefault();
    concluirAtendimento(v, form);
  });
}

async function concluirAtendimento(v, form) {
  const campoResumo = form.querySelector("#atendimento-resumo");
  const resumo = campoResumo.value.trim();
  const recebidoPor = form.querySelector("#atendimento-recebido").value.trim();
  const status = form.querySelector(".atendimento-status");
  const botao = form.querySelector(".atendimento-concluir");
  const mostrar = (tipo, texto) => {
    status.textContent = texto;
    status.className = `status show ${tipo} atendimento-status`;
  };
  if (!resumo) {
    mostrar("error", "Escreva o que foi feito antes de concluir.");
    campoResumo.focus();
    return;
  }

  botao.disabled = true;
  mostrar("loading", "Salvando...");
  let resposta;
  try {
    resposta = await pedirAoN8n("atendimento", { acao: "concluir", visitaId: v.id, resumo, recebidoPor });
  } catch (err) {
    resposta = null;
  }
  if (!resposta || !resposta.ok) {
    botao.disabled = false;
    mostrar("error", (resposta && resposta.mensagem) || "Não foi possível falar com o n8n. O texto continua salvo aqui.");
    return;
  }

  atendimentos = atendimentos.filter((x) => x.id !== v.id);
  apagarRascunhoAtendimento(v.id);
  const c = chamadoPorId(v.chamadoId);
  if (c) {
    c.status = resposta.novoStatus || c.status;
    // Atendimento concluído continua na Agenda (cinza, editável) e o bloco
    // passa a mostrar o horário REAL da visita; o servidor devolve os dois.
    if (resposta.reservadoInicio && resposta.reservadoFim) {
      c.reservadoInicio = resposta.reservadoInicio;
      c.reservadoFim = resposta.reservadoFim;
    }
    // Visita de orçamento volta pra fila, sem data (o servidor já tirou).
    if (resposta.orcamento) {
      c.reservadoInicio = "";
      c.reservadoFim = "";
      chamadosComData = chamadosComData.filter((x) => x.id !== c.id);
      if (!chamadosSemData.includes(c)) chamadosSemData.push(c);
    }
  }
  redesenharDepoisDoAtendimento();
  desenharAtendimento();

  if (resposta.orcamento && c) {
    mostrarToast(`Visita do #${c.numero} encerrada. Agora os valores do orçamento.`);
    irParaConsultarChamados();
    abrirFinalizarOrcamento(c);
  } else {
    mostrarToast(c ? `Chamado #${c.numero} concluído.` : "Atendimento concluído.");
  }
  // Confere com o servidor em segundo plano (pega qualquer outra mudança).
  carregarChamados();
}

document.getElementById("menu-atendimento").addEventListener("click", desenharAtendimento);
faixaAtendimento.addEventListener("click", () => {
  const validos = atendimentosValidos();
  if (validos.length) abrirAtendimento(atendimentoAbertoId && validos.some((v) => v.id === atendimentoAbertoId) ? atendimentoAbertoId : validos[0].id);
});
// A faixa some na própria aba Atendimento e volta nas outras. Este ouvinte
// roda depois do que troca de página (registrado antes), então já vê a aba nova.
document.querySelectorAll(".sidebar-item[data-page]").forEach((item) => {
  item.addEventListener("click", atualizarFaixaAtendimento);
});

function limparAtendimentos() {
  atendimentos.forEach((v) => apagarRascunhoAtendimento(v.id));
  atendimentos = [];
  atendimentoAbertoId = "";
  atendimentoConteudo.innerHTML = "";
  atualizarFaixaAtendimento();
}

// ----- Confirmar com a própria senha -----
//
// Convidar, mudar nível, desativar e cancelar convite pedem a senha da conta
// de quem está usando, mesmo já logado. Quem confere é o n8n; aqui é só a
// janela. Resolve com a resposta do servidor quando dá certo, ou null se a
// pessoa desistir. Erro (senha errada, regra do sistema) fica na janela, pra
// dar pra tentar de novo sem perder o que foi escolhido.
const dialogoSenha = document.getElementById("confirmar-senha");
const dialogoSenhaForm = document.getElementById("confirmar-senha-form");
const dialogoSenhaCampo = document.getElementById("confirmar-senha-campo");
const dialogoSenhaErro = document.getElementById("confirmar-senha-erro");
const dialogoSenhaOk = document.getElementById("confirmar-senha-ok");
let dialogoSenhaPedido = null;

function confirmarComSenha({ texto, botao, perigo, executar }) {
  document.getElementById("confirmar-senha-texto").textContent = texto;
  dialogoSenhaOk.textContent = botao;
  dialogoSenhaOk.classList.toggle("botao-perigo-cheio", Boolean(perigo));
  dialogoSenhaCampo.value = "";
  dialogoSenhaErro.textContent = "";
  return new Promise((resolver) => {
    dialogoSenhaPedido = { executar, resolver, textoBotao: botao };
    dialogoSenha.showModal();
    dialogoSenhaCampo.focus();
  });
}

function fecharDialogoSenha(resultado) {
  if (dialogoSenha.open) dialogoSenha.close();
  // A senha não fica esperando no campo depois de usada.
  dialogoSenhaCampo.value = "";
  const pedido = dialogoSenhaPedido;
  dialogoSenhaPedido = null;
  if (pedido) pedido.resolver(resultado);
}

dialogoSenhaForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const pedido = dialogoSenhaPedido;
  if (!pedido || dialogoSenhaOk.disabled) return;
  const senha = dialogoSenhaCampo.value;
  if (!senha) {
    dialogoSenhaErro.textContent = "Digite sua senha.";
    dialogoSenhaCampo.focus();
    return;
  }

  dialogoSenhaOk.disabled = true;
  dialogoSenhaOk.textContent = "Conferindo...";
  dialogoSenhaErro.textContent = "";
  try {
    const resposta = await pedido.executar(senha);
    if (resposta && resposta.ok) {
      fecharDialogoSenha(resposta);
      return;
    }
    dialogoSenhaErro.textContent = (resposta && resposta.mensagem) || "Não foi possível concluir agora.";
    if (resposta && resposta.senhaIncorreta) dialogoSenhaCampo.value = "";
    dialogoSenhaCampo.focus();
  } catch (err) {
    dialogoSenhaErro.textContent = "Não foi possível falar com o n8n.";
  } finally {
    dialogoSenhaOk.disabled = false;
    dialogoSenhaOk.textContent = pedido.textoBotao;
  }
});

document.getElementById("confirmar-senha-cancelar").addEventListener("click", () => fecharDialogoSenha(null));
// Esc (ou o botão voltar do Android) fecha a janela: conta como desistir.
dialogoSenha.addEventListener("cancel", (event) => {
  event.preventDefault();
  if (!dialogoSenhaOk.disabled) fecharDialogoSenha(null);
});

// ----- Usuários (só quem tem acesso total) -----

const listaUsuariosBox = document.getElementById("lista-usuarios");
const usuariosStatus = document.getElementById("usuarios-status");
const modeloUsuario = document.getElementById("modelo-usuario");
const formConvite = document.getElementById("form-convite");
const conviteCampos = {
  nome: document.getElementById("convite-nome"),
  email: document.getElementById("convite-email"),
  papel: document.getElementById("convite-papel"),
};
const convitePronto = document.getElementById("convite-pronto");
let usuarios = [];

const NOME_DO_NIVEL = { Dono: "Acesso total", Usuario: "Acesso padrão" };
const DICA_DO_NIVEL = {
  Dono: "Acesso total: vê e altera tudo no sistema, inclusive esta tela de usuários.",
  Usuario: "Acesso padrão: por enquanto ainda não entra no sistema — o que esse nível pode fazer vai ser definido depois.",
};

function mostrarUsuariosStatus(tipo, mensagem) {
  usuariosStatus.className = `doc-hint ${tipo}`;
  usuariosStatus.textContent = mensagem;
}

async function carregarUsuarios() {
  mostrarUsuariosStatus("neutral", "Carregando...");
  try {
    const resposta = await pedirAoN8n("listar-usuarios", {});
    if (!resposta || !resposta.ok) {
      mostrarUsuariosStatus("error", (resposta && resposta.mensagem) || "Não consegui carregar a lista.");
      return false;
    }
    usuarios = resposta.usuarios || [];
    desenharUsuarios();
    return true;
  } catch (err) {
    mostrarUsuariosStatus("error", "Não foi possível falar com o n8n.");
    return false;
  }
}

function desenharUsuarios() {
  listaUsuariosBox.innerHTML = "";
  const pendentes = usuarios.filter((u) => u.situacao === "pendente").length;
  const contas = usuarios.length - pendentes;
  const partes = [`${contas} conta${contas === 1 ? "" : "s"}`];
  if (pendentes) partes.push(`${pendentes} convite${pendentes === 1 ? "" : "s"} esperando a pessoa criar a conta`);
  mostrarUsuariosStatus("neutral", partes.join(" · ") + ".");
  usuarios.forEach((u) => listaUsuariosBox.appendChild(montarLinhaUsuario(u)));
}

// Texto pronto pra mandar pra pessoa convidada: o sistema não manda nada
// sozinho, quem convida escolhe o canal.
function mensagemDeConvite(nome, email) {
  const link = new URL("conta.html#criar", window.location.href).href;
  const primeiro = String(nome || "").trim().split(/\s+/)[0];
  return `Olá${primeiro ? ", " + primeiro : ""}! Você foi convidado(a) para o sistema da Soluções Rápidas. `
    + `Para criar sua conta, abra ${link} e use o e-mail ${email}.`;
}

async function copiarTexto(texto, aviso = "Mensagem copiada.") {
  try {
    await navigator.clipboard.writeText(texto);
    mostrarToast(aviso);
  } catch (err) {
    mostrarToast("Não consegui copiar sozinho — selecione o texto e copie.");
  }
}

function montarLinhaUsuario(u) {
  const linha = modeloUsuario.content.firstElementChild.cloneNode(true);
  linha.classList.toggle("desativada", u.situacao === "desativada");

  linha.querySelector(".usuario-nome").textContent = u.nome || u.email;
  const nivel = linha.querySelector(".usuario-nivel");
  nivel.textContent = NOME_DO_NIVEL[u.papel];
  nivel.classList.toggle("total", u.papel === "Dono");

  const extra = linha.querySelector(".usuario-extra");
  extra.textContent = u.email + (u.voce ? " · você" : "");
  if (u.situacao !== "ativa") {
    const situacao = document.createElement("span");
    situacao.className = u.situacao === "pendente" ? "usuario-pendente" : "";
    situacao.textContent = u.situacao === "pendente" ? " · convite pendente" : " · conta desativada";
    extra.appendChild(situacao);
  }

  const detalhe = linha.querySelector(".usuario-detalhe");
  const aviso = linha.querySelector(".usuario-aviso");
  const botoes = linha.querySelector(".usuario-botoes");
  const botao = (texto, aoClicar, classe) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "botao-secundario" + (classe ? " " + classe : "");
    b.textContent = texto;
    b.addEventListener("click", aoClicar);
    botoes.appendChild(b);
  };
  const quem = u.nome || u.email;
  const outroNivel = u.papel === "Dono" ? "Usuario" : "Dono";

  if (u.voce) {
    // Mudar o próprio nível daqui é a forma mais fácil de se trancar pra fora.
    aviso.textContent = "Esta é a sua conta. Para mudar o seu próprio nível, peça pra outra pessoa com acesso total.";
    aviso.classList.remove("hidden");
  } else {
    if (u.situacao === "pendente") {
      aviso.textContent = "Ainda não criou a conta. Mande a mensagem de convite pra pessoa.";
      aviso.classList.remove("hidden");
      botao("Copiar convite", () => copiarTexto(mensagemDeConvite(u.nome, u.email)));
    }
    botao(outroNivel === "Dono" ? "Dar acesso total" : "Mudar para acesso padrão", () =>
      executarAcaoUsuario({
        texto: outroNivel === "Dono"
          ? `Dar acesso total a ${quem}. ${DICA_DO_NIVEL.Dono}`
          : `Mudar ${quem} para acesso padrão. ${DICA_DO_NIVEL.Usuario}`,
        botao: "Confirmar",
        dados: { usuarioId: u.id, papel: outroNivel },
      })
    );
    if (u.situacao === "pendente") {
      botao("Cancelar convite", () =>
        executarAcaoUsuario({
          texto: `Cancelar o convite de ${quem}. O e-mail ${u.email} deixa de poder criar conta.`,
          botao: "Cancelar convite",
          perigo: true,
          dados: { usuarioId: u.id, acao: "cancelar_convite" },
        }), "botao-perigo");
    } else if (u.situacao === "ativa") {
      botao("Desativar conta", () =>
        executarAcaoUsuario({
          texto: `Desativar a conta de ${quem}. A pessoa sai de todos os aparelhos e não consegue mais entrar, até você reativar.`,
          botao: "Desativar",
          perigo: true,
          dados: { usuarioId: u.id, ativo: "false" },
        }), "botao-perigo");
    } else {
      botao("Reativar conta", () =>
        executarAcaoUsuario({
          texto: `Reativar a conta de ${quem}. A pessoa volta a conseguir entrar com a senha dela.`,
          botao: "Reativar",
          dados: { usuarioId: u.id, ativo: "true" },
        }));
    }
  }

  if (u.historico) {
    linha.querySelector(".usuario-historico-texto").textContent = u.historico;
    linha.querySelector(".usuario-historico").classList.remove("hidden");
  }

  linha.querySelector(".despesa-resumo").addEventListener("click", () => {
    const abrindo = detalhe.classList.contains("hidden");
    listaUsuariosBox.querySelectorAll(".usuario-item").forEach((outra) => {
      outra.classList.remove("aberta");
      outra.querySelector(".usuario-detalhe").classList.add("hidden");
    });
    detalhe.classList.toggle("hidden", !abrindo);
    linha.classList.toggle("aberta", abrindo);
  });

  return linha;
}

async function executarAcaoUsuario({ texto, botao, perigo, dados }) {
  const resposta = await confirmarComSenha({
    texto,
    botao,
    perigo,
    executar: (senha) => pedirAoN8n("gerenciar-usuario", { ...dados, senhaConfirmacao: senha }),
  });
  if (!resposta) return;
  await carregarUsuarios();
  mostrarUsuariosStatus("ok", resposta.mensagem || "Alteração salva.");
}

// Convite

function mostrarConviteStatus(tipo, mensagem) {
  const el = document.getElementById("convite-status");
  el.textContent = mensagem;
  el.className = mensagem ? `status show ${tipo}` : "status";
}

function atualizarDicaDoConvite() {
  document.getElementById("convite-papel-dica").textContent = DICA_DO_NIVEL[conviteCampos.papel.value];
}

function abrirConvite() {
  convitePronto.classList.add("hidden");
  formConvite.classList.remove("hidden");
  document.getElementById("usuarios-convidar").classList.add("hidden");
  atualizarDicaDoConvite();
  conviteCampos.nome.focus();
}

function fecharConvite() {
  formConvite.classList.add("hidden");
  document.getElementById("usuarios-convidar").classList.remove("hidden");
  conviteCampos.nome.value = "";
  conviteCampos.email.value = "";
  conviteCampos.papel.value = "Usuario";
  mostrarConviteStatus("", "");
}

document.getElementById("usuarios-convidar").addEventListener("click", abrirConvite);
document.getElementById("convite-cancelar").addEventListener("click", fecharConvite);
conviteCampos.papel.addEventListener("change", atualizarDicaDoConvite);
document.getElementById("usuarios-atualizar").addEventListener("click", carregarUsuarios);

formConvite.addEventListener("submit", async (event) => {
  event.preventDefault();
  const nome = conviteCampos.nome.value.trim().replace(/\s+/g, " ");
  const email = conviteCampos.email.value.trim().toLowerCase();
  const papel = conviteCampos.papel.value;
  if (nome.length < 2) {
    mostrarConviteStatus("error", "Digite o nome da pessoa.");
    conviteCampos.nome.focus();
    return;
  }
  if (!pareceEmail(email)) {
    mostrarConviteStatus("error", "Digite um e-mail válido.");
    conviteCampos.email.focus();
    return;
  }
  mostrarConviteStatus("", "");

  const resposta = await confirmarComSenha({
    texto: `Convidar ${nome} (${email}) com ${NOME_DO_NIVEL[papel].toLowerCase()}.`,
    botao: "Convidar",
    executar: (senha) => pedirAoN8n("convidar-usuario", { nome, email, papel, senhaConfirmacao: senha }),
  });
  if (!resposta) return;

  fecharConvite();
  document.getElementById("convite-pronto-texto").textContent = `Convite criado para ${nome}.`;
  document.getElementById("convite-pronto-mensagem").textContent = mensagemDeConvite(nome, email);
  convitePronto.classList.remove("hidden");
  carregarUsuarios();
});

document.getElementById("convite-copiar").addEventListener("click", () =>
  copiarTexto(document.getElementById("convite-pronto-mensagem").textContent)
);
document.getElementById("convite-fechar").addEventListener("click", () => convitePronto.classList.add("hidden"));

// Lista sempre fresca ao abrir: é pequena, e pode ter mudado em outro aparelho.
document.getElementById("menu-usuarios").addEventListener("click", carregarUsuarios);

function limparUsuarios() {
  usuarios = [];
  listaUsuariosBox.innerHTML = "";
  mostrarUsuariosStatus("neutral", "");
  fecharConvite();
  convitePronto.classList.add("hidden");
  document.getElementById("convite-pronto-mensagem").textContent = "";
}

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

// ----- Cadastro de contatos -----
//
// Pessoas, com ou sem empresa (fluxo "App - Contatos": listar / salvar /
// excluir). Grava na mesma tabela dos contatos do Cadastro de clientes, então
// quem tem empresa aparece lá e no Criar chamado. A função é texto livre, mas
// toda função já usada vira sugestão nos próximos cadastros.

const formContato = document.getElementById("form-contato");
const ctTitulo = document.getElementById("ct-form-titulo");
const ctNome = document.getElementById("ct-nome");
const ctTelefones = document.getElementById("ct-telefones");
const ctEmails = document.getElementById("ct-emails");
const ctFuncao = document.getElementById("ct-funcao");
const ctFuncaoSugestao = document.getElementById("ct-funcao-sugestao");
const ctEmpresaBusca = document.getElementById("ct-empresa-busca");
const ctEmpresaSugestao = document.getElementById("ct-empresa-sugestao");
const ctEmpresasEscolhidas = document.getElementById("ct-empresas-escolhidas");
const ctEmpresaAjuda = document.getElementById("ct-empresa-ajuda");
const ctEmpresaPergunta = document.getElementById("ct-empresa-pergunta");
const ctEmpresaPerguntaTexto = document.getElementById("ct-empresa-pergunta-texto");
const ctEmpresaSindicaturaBotao = document.getElementById("ct-empresa-sindicatura");
const ctEmpresaComumBotao = document.getElementById("ct-empresa-comum");
const ctClientesInfo = document.getElementById("ct-clientes-info");
const ctNotas = document.getElementById("ct-notas");
const ctSalvar = document.getElementById("ct-salvar");
const ctCancelar = document.getElementById("ct-cancelar");
const ctExcluir = document.getElementById("ct-excluir");
const ctStatus = document.getElementById("ct-status");
const ctBusca = document.getElementById("ct-busca");
const ctLista = document.getElementById("ct-lista");
const ctListaStatus = document.getElementById("ct-lista-status");
const ctTotal = document.getElementById("ct-total");
const ctFiltrosBotao = document.getElementById("ct-filtros-botao");
const ctFiltros = document.getElementById("ct-filtros");
const ctFiltroAgrupar = document.getElementById("ct-filtro-agrupar");

let contatosCadastrados = [];
// Filtro "Agrupar por empresa" da lista (liga e desliga no mesmo botão).
let ctAgruparPorEmpresa = false;
// Clientes (só para mostrar o nome de quem a pessoa é contato).
let clientesDosContatos = [];
let contatosCarregados = false;
let contatoEditandoId = "";
// Empresas onde a pessoa trabalha, por nome (pode ser mais de uma). Não são
// os clientes: esses o Cadastro de clientes cuida, e esta tela não mexe.
let ctEmpresas = [];
let ctEstadoOriginal = "";
// Telefones/e-mails que o contato já tinha ao abrir: só os novos passam pelo
// aviso de repetido (a mesma síndica em vários condomínios já é repetida).
let ctCanaisOriginais = { telefones: [], emails: [] };
// Aviso de telefone/e-mail repetido já dado para estes dados: o 2º Salvar grava.
let ctRepetidoAvisado = "";
// Contato da lista tocado com o formulário por salvar: o 2º toque descarta.
let ctTrocaPendente = "";
let ctLinhasCriadas = 0;

function mostrarCtStatus(tipo, mensagem) {
  ctStatus.textContent = mensagem;
  ctStatus.className = mensagem ? `status show ${tipo}` : "status";
}

function nomeDoCliente(id) {
  const cliente = clientesDosContatos.find((e) => e.id === id);
  if (!cliente) return "";
  return cliente.nomeFantasia || cliente.razaoSocial || "Cliente sem nome";
}

function nomesDosClientes(ids) {
  return (ids || []).map(nomeDoCliente).filter(Boolean);
}

// Muitos nomes numa linha só: mostra dois e quantos faltam.
function resumirNomes(nomes) {
  return nomes.length > 2 ? `${nomes.slice(0, 2).join(", ")} e mais ${nomes.length - 2}` : nomes.join(", ");
}

// Telefone: uma linha só (contato antigo com mais de um mostra todos).
// E-mail: o "+" ao lado da primeira linha abre outra, quantas precisar.
function adicionarLinhaContato(lista, tipo, valor, comFoco) {
  const linha = modeloCanal.content.firstElementChild.cloneNode(true);
  const campo = linha.querySelector(".canal-valor");
  const botao = linha.querySelector(".remover-canal");
  const primeira = !lista.querySelector(".canal");

  // A primeira linha tem id fixo: é para onde o rótulo do campo aponta.
  campo.id = primeira ? `ct-${tipo}-0` : `ct-${tipo}-${++ctLinhasCriadas}`;
  if (tipo === "telefone") {
    campo.placeholder = "+55 (47) 99999-9999";
    campo.inputMode = "tel";
    campo.maxLength = 25;
  } else {
    campo.placeholder = "nome@empresa.com.br";
    campo.inputMode = "email";
    campo.maxLength = 254;
    campo.autocapitalize = "off";
    // Sugere os e-mails do Cadastro de e-mails.
    campo.setAttribute("list", "lista-emails-cadastrados");
    campo.spellcheck = false;
  }
  if (valor) campo.value = tipo === "telefone" ? formatarTelefone(valor) : valor;

  if (primeira && tipo === "email") {
    botao.textContent = "+";
    botao.classList.add("ct-mais");
    botao.title = "Adicionar outro e-mail";
    botao.setAttribute("aria-label", "Adicionar outro e-mail");
    botao.addEventListener("click", () => adicionarLinhaContato(lista, tipo, "", true));
  } else if (primeira) {
    botao.remove();
  } else {
    const rotulo = tipo === "email" ? "Tirar este e-mail" : "Tirar este telefone";
    botao.title = rotulo;
    botao.setAttribute("aria-label", rotulo);
    botao.addEventListener("click", () => {
      linha.remove();
      lista.querySelector(".canal-valor").focus();
    });
  }

  lista.appendChild(linha);
  if (comFoco) campo.focus();
}

function preencherLinhasContato(lista, tipo, valores) {
  lista.innerHTML = "";
  const itens = valores && valores.length ? valores : [""];
  itens.forEach((valor) => adicionarLinhaContato(lista, tipo, valor, false));
}

// Cada empresa vira uma etiqueta com "×". "acme" e "Acme" são a
// mesma: a segunda não entra.
function definirEmpresasContato(nomes) {
  ctEmpresas = [];
  (nomes || []).map((n) => String(n).trim().replace(/\s+/g, " ")).filter(Boolean).forEach((nome) => {
    if (!ctEmpresas.some((outra) => normalizarTexto(outra) === normalizarTexto(nome))) ctEmpresas.push(nome);
  });
  ctEmpresasEscolhidas.innerHTML = "";
  ctEmpresas.forEach((nome) => {
    const etiqueta = document.createElement("li");
    etiqueta.className = "ct-empresa-escolhida";
    const texto = document.createElement("span");
    texto.className = "ct-empresa-nome";
    texto.textContent = nome;
    const tirar = document.createElement("button");
    tirar.type = "button";
    tirar.className = "remover-canal";
    tirar.textContent = "×";
    tirar.title = `Tirar ${nome}`;
    tirar.setAttribute("aria-label", tirar.title);
    tirar.addEventListener("click", () => {
      definirEmpresasContato(ctEmpresas.filter((outra) => outra !== nome));
      // A mudança não passa por um campo de texto: avisa o formulário à mão.
      formContato.dispatchEvent(new Event("input"));
      ctEmpresaBusca.focus();
    });
    etiqueta.append(texto, tirar);
    ctEmpresasEscolhidas.appendChild(etiqueta);
  });
  ctEmpresasEscolhidas.classList.toggle("hidden", !ctEmpresas.length);
  ctEmpresaAjuda.classList.toggle("hidden", Boolean(ctEmpresas.length));
  ctEmpresaPergunta.classList.add("hidden");
  ctEmpresaBusca.placeholder = ctEmpresas.length ? "Adicionar outra empresa" : "Ex: Administradora Exemplo";
  ctEmpresaBusca.value = "";
  ctEmpresaSugestao.classList.add("hidden");
}

// O que ficou digitado no campo de empresa sem virar etiqueta também conta
// (quem digita o nome e vai direto no Salvar não perde a empresa).
function empresasDoFormContato() {
  const digitada = ctEmpresaBusca.value.trim().replace(/\s+/g, " ");
  const todas = digitada ? [...ctEmpresas, digitada] : [...ctEmpresas];
  return todas.filter((nome, i) => todas.findIndex((outra) => normalizarTexto(outra) === normalizarTexto(nome)) === i);
}

function dadosDoFormContato() {
  return {
    nome: ctNome.value.trim().replace(/\s+/g, " "),
    telefones: valoresDosCanais(ctTelefones),
    emails: valoresDosCanais(ctEmails),
    funcao: ctFuncao.value.trim().replace(/\s+/g, " "),
    empresas: empresasDoFormContato(),
    observacoes: ctNotas.value.trim(),
  };
}

// Compara o formulário com o que estava ao abrir: só o que mudou de verdade
// conta como "por salvar" (abrir um contato e não mexer não trava a saída).
function fotografiaContato() {
  return JSON.stringify(dadosDoFormContato());
}

function contatoEmAndamento() {
  if (formContato.closest(".hidden")) return false;
  return fotografiaContato() !== ctEstadoOriginal;
}

function limparAvisosContato() {
  formContato.querySelectorAll(".campo-aviso").forEach((aviso) => aviso.remove());
}

function prepararFormContato(contato) {
  contatoEditandoId = contato ? contato.id : "";
  ctTitulo.textContent = contato ? "Editar contato" : "Novo contato";
  ctNome.value = contato ? contato.nome : "";
  preencherLinhasContato(ctTelefones, "telefone", contato && contato.telefones);
  preencherLinhasContato(ctEmails, "email", contato && contato.emails);
  ctFuncao.value = contato ? contato.funcao : "";
  ctFuncaoSugestao.classList.add("hidden");
  definirEmpresasContato(contato ? contato.empresas : []);
  // Clientes de quem a pessoa é contato: só informação, quem cuida é o
  // Cadastro de clientes.
  const clientes = contato ? nomesDosClientes(contato.clienteIds) : [];
  ctClientesInfo.textContent = clientes.length
    ? `Aparece como contato de ${clientes.length === 1 ? "1 cliente" : `${clientes.length} clientes`} no Cadastro de clientes: ${resumirNomes(clientes)}.`
    : "";
  ctClientesInfo.classList.toggle("hidden", !clientes.length);
  ctNotas.value = contato ? contato.observacoes : "";
  ctSalvar.textContent = contato ? "Salvar alterações" : "Salvar contato";
  ctCancelar.classList.toggle("hidden", !contato);
  ctExcluir.classList.toggle("hidden", !contato);
  desarmarConfirmacao(ctExcluir, "Excluir contato");
  limparAvisosContato();
  mostrarCtStatus("", "");
  ctRepetidoAvisado = "";
  ctTrocaPendente = "";
  ctEstadoOriginal = fotografiaContato();
  const original = dadosDoFormContato();
  ctCanaisOriginais = { telefones: original.telefones, emails: original.emails.map((e) => e.toLowerCase()) };
}

// Mesmo telefone ou e-mail já guardado noutro contato quase sempre é a mesma
// pessoa cadastrada duas vezes. Avisa, mas não impede (o celular da portaria,
// por exemplo, pode ser de mais de um).
function contatoRepetido(dados) {
  const telefones = dados.telefones.filter((t) => !ctCanaisOriginais.telefones.includes(t));
  const emails = dados.emails.map((e) => e.toLowerCase()).filter((e) => !ctCanaisOriginais.emails.includes(e));
  for (const outro of contatosCadastrados) {
    if (outro.id === contatoEditandoId) continue;
    if (telefones.some((t) => outro.telefones.includes(t))) return { nome: outro.nome, oque: "Esse telefone" };
    if (outro.emails.some((e) => emails.includes(e.toLowerCase()))) return { nome: outro.nome, oque: "Esse e-mail" };
  }
  return null;
}

function mostrarEsqueletoContatos() {
  ctLista.setAttribute("aria-busy", "true");
  ctLista.innerHTML = Array.from({ length: 4 }, () =>
    `<li class="contato-esqueleto" aria-hidden="true"><span></span><span></span></li>`
  ).join("");
}

function desenharContatos() {
  ctLista.setAttribute("aria-busy", "false");
  const termo = normalizarTexto(ctBusca.value);
  const digitos = ctBusca.value.replace(/\D/g, "");

  const visiveis = contatosCadastrados.filter((c) => {
    if (!termo) return true;
    // Acha também pelo cliente: "aurora" traz quem é contato do Edifício Aurora.
    const texto = normalizarTexto([c.nome, c.funcao, ...c.empresas, ...nomesDosClientes(c.clienteIds), ...c.emails, c.observacoes].join(" "));
    // Procurar por número ignora a pontuação; com menos de 3 dígitos, "47"
    // casaria com quase todo telefone.
    return texto.includes(termo) || (digitos.length >= 3 && c.telefones.some((t) => t.includes(digitos)));
  });

  ctTotal.textContent = contatosCadastrados.length ? `(${contatosCadastrados.length})` : "";
  if (!contatosCadastrados.length) {
    ctListaStatus.textContent = "Nenhum contato ainda.";
    ctListaStatus.className = "doc-hint neutral";
  } else if (!visiveis.length) {
    ctListaStatus.textContent = "Nenhum contato encontrado com essa busca.";
    ctListaStatus.className = "doc-hint neutral";
  } else {
    ctListaStatus.textContent = "";
    ctListaStatus.className = "doc-hint";
  }

  ctLista.innerHTML = "";
  if (!ctAgruparPorEmpresa) {
    visiveis.forEach((c) => ctLista.appendChild(itemDeContato(c)));
    return;
  }
  // Agrupado: cada empresa com os seus contatos embaixo, em ordem alfabética;
  // quem é de duas empresas aparece nas duas, e quem não tem empresa fica no
  // fim. "Acme" e "ACME" são o mesmo grupo (fica a grafia que aparecer antes).
  const grupos = new Map();
  const semEmpresa = [];
  visiveis.forEach((c) => {
    if (!c.empresas.length) semEmpresa.push(c);
    c.empresas.forEach((nome) => {
      const chave = normalizarTexto(nome);
      const grupo = grupos.get(chave) || { nome, contatos: [] };
      if (!grupo.contatos.includes(c)) grupo.contatos.push(c);
      grupos.set(chave, grupo);
    });
  });
  const ordenados = [...grupos.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }));
  if (semEmpresa.length) ordenados.push({ nome: "Sem empresa", contatos: semEmpresa });
  ordenados.forEach((grupo) => {
    const cabecalho = document.createElement("li");
    cabecalho.className = "contatos-grupo";
    cabecalho.textContent = grupo.nome;
    const total = document.createElement("span");
    total.className = "contatos-grupo-total";
    total.textContent = `(${grupo.contatos.length})`;
    cabecalho.appendChild(total);
    ctLista.appendChild(cabecalho);
    grupo.contatos.forEach((c) => ctLista.appendChild(itemDeContato(c)));
  });
}

function itemDeContato(c) {
  const item = document.createElement("li");
  const linha1 = [c.funcao, resumirNomes(c.empresas)].filter(Boolean).map(escapeHtml).join(" · ");
  const linha2 = [c.telefones[0] ? formatarTelefone(c.telefones[0]) : "", c.emails[0] || ""].filter(Boolean).map(escapeHtml).join(" · ");
  const clientes = nomesDosClientes(c.clienteIds);
  const linha3 = clientes.length ? `Contato de: ${escapeHtml(resumirNomes(clientes))}` : "";
  const inativo = c.status && c.status !== "Ativo" ? ` <span class="contato-item-tag">${escapeHtml(c.status)}</span>` : "";
  item.innerHTML = `<button type="button" class="contato-item${c.id === contatoEditandoId ? " editando" : ""}">
    <span class="contato-item-nome">${escapeHtml(c.nome || "Contato sem nome")}${inativo}</span>
    ${linha1 ? `<span class="contato-item-linha">${linha1}</span>` : ""}
    ${linha2 ? `<span class="contato-item-linha">${linha2}</span>` : ""}
    ${linha3 ? `<span class="contato-item-linha contato-item-clientes">${linha3}</span>` : ""}
  </button>`;
  item.querySelector("button").addEventListener("click", () => abrirContatoNoForm(c.id));
  return item;
}

async function carregarContatos() {
  ctListaStatus.textContent = "";
  ctListaStatus.className = "doc-hint";
  mostrarEsqueletoContatos();
  try {
    const dados = await pedirAoN8n("contatos", { acao: "listar" });
    if (!dados || !dados.ok) {
      ctLista.innerHTML = "";
      ctListaStatus.textContent = (dados && dados.mensagem) || "Não consegui carregar os contatos.";
      ctListaStatus.className = "doc-hint error";
      return;
    }
    contatosCadastrados = dados.contatos || [];
    clientesDosContatos = dados.clientes || [];
    contatosCarregados = true;
    desenharContatos();
  } catch (err) {
    ctLista.innerHTML = "";
    ctListaStatus.textContent = "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?";
    ctListaStatus.className = "doc-hint error";
  }
}

// Os contatos salvos sem desenhar a lista: usados pelas sugestões dos blocos
// de contato do cliente. Dois pedidos ao mesmo tempo viram um só.
let buscandoContatosSalvos = null;
function buscarContatosSalvos() {
  if (contatosCarregados) return Promise.resolve();
  if (!buscandoContatosSalvos) {
    buscandoContatosSalvos = pedirAoN8n("contatos", { acao: "listar" })
      .then((dados) => {
        if (!dados || !dados.ok) return;
        contatosCadastrados = dados.contatos || [];
        clientesDosContatos = dados.clientes || [];
        contatosCarregados = true;
      })
      .catch(() => {})
      .finally(() => { buscandoContatosSalvos = null; });
  }
  return buscandoContatosSalvos;
}

// Novo cadastro de contato por cima da tela do cliente. O formulário do
// Cadastro de contatos vem para dentro da janela (mesmos campos, máscara,
// sugestões e avisos) e volta pro lugar ao fechar. Devolve o contato salvo,
// ou null se a pessoa fechou sem salvar.
const sobrepostoContato = document.getElementById("sobreposto-contato");
const sobrepostoCorpo = document.getElementById("sobreposto-contato-corpo");
const lugarDoFormContato = { pai: formContato.parentElement, depois: formContato.nextSibling };
let aoSalvarNoSobreposto = null;

async function abrirCadastroContatoSobreposto(nomeDigitado) {
  // Contato pela metade no Cadastro de contatos: não joga fora sem querer.
  if (contatoEmAndamento()) {
    mostrarToast("Há um contato por salvar em Cadastro de contatos. Salve ou cancele lá primeiro.", null, "erro");
    return null;
  }
  // Os salvos são usados no aviso de telefone/e-mail repetido e nas sugestões.
  await Promise.all([buscarContatosSalvos(), buscarCadastrosDeEmpresas()]);
  prepararFormContato(null);
  ctNome.value = nomeDigitado || "";
  ctEstadoOriginal = fotografiaContato();
  sobrepostoCorpo.appendChild(formContato);
  sobrepostoContato.showModal();
  ctTelefones.querySelector(".canal-valor").focus();
  return new Promise((resolver) => { aoSalvarNoSobreposto = resolver; });
}

// Fechar (×, Esc ou depois de salvar): o formulário volta para a tela de
// contatos. Pode ser chamada mais de uma vez (o evento "close" também chama,
// no Esc): só a primeira conta.
function terminarSobrepostoContato(contato) {
  if (sobrepostoContato.open) sobrepostoContato.close();
  if (formContato.parentElement !== lugarDoFormContato.pai) {
    lugarDoFormContato.pai.insertBefore(formContato, lugarDoFormContato.depois);
    prepararFormContato(null);
  }
  const resolver = aoSalvarNoSobreposto;
  aoSalvarNoSobreposto = null;
  if (resolver) resolver(contato);
}
sobrepostoContato.addEventListener("close", () => terminarSobrepostoContato(null));
document.getElementById("sobreposto-contato-fechar").addEventListener("click", () => terminarSobrepostoContato(null));

function abrirContatoNoForm(id) {
  const contato = contatosCadastrados.find((c) => c.id === id);
  if (!contato || id === contatoEditandoId) return;
  if (contatoEmAndamento() && ctTrocaPendente !== id) {
    ctTrocaPendente = id;
    mostrarCtStatus("error", "Este contato tem alterações não salvas. Toque de novo no outro contato para descartar.");
    return;
  }
  prepararFormContato(contato);
  desenharContatos();
  // No celular o formulário fica embaixo da lista (08/11/2026): sem isso, tocar num
  // contato não mostraria nada mudando.
  const topoForm = formContato.getBoundingClientRect().top;
  if (topoForm < 0 || topoForm > window.innerHeight - 80) ctTitulo.scrollIntoView({ behavior: "smooth", block: "start" });
}

// Sugestões que buscam enquanto digita, sem diferenciar acento nem
// maiúscula ("sindico" acha "Síndico"). `coleta(termo)` devolve
// [{ rotulo, detalhe, valor, excluir }]; `aoEscolher(valor)` faz o resto.
// Item com `excluir` (o aviso, ex. "Excluir empresa?") ganha um "×"
// vermelho: o 1º toque mostra o aviso, o 2º chama `aoExcluir(valor)`.
function ligarSugestoesContato(input, listaEl, coleta, aoEscolher, aoExcluir) {
  function atualizar() {
    const itens = coleta(normalizarTexto(input.value)).slice(0, 8);
    listaEl.innerHTML = "";
    listaEl.classList.toggle("hidden", !itens.length);
    itens.forEach(({ rotulo, detalhe, valor, excluir }) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "sugestao-item";
      item.textContent = rotulo;
      if (detalhe) {
        const extra = document.createElement("span");
        extra.className = "sugestao-detalhe";
        extra.textContent = detalhe;
        item.appendChild(extra);
      }
      // mousedown (não click) dispara antes do blur do campo, senão a lista
      // já teria sumido quando o clique chegasse.
      item.addEventListener("mousedown", (evento) => {
        evento.preventDefault();
        listaEl.classList.add("hidden");
        aoEscolher(valor);
      });
      if (!aoExcluir || !excluir) {
        listaEl.appendChild(item);
        return;
      }
      const linha = document.createElement("div");
      linha.className = "sugestao-linha";
      const tirar = document.createElement("button");
      tirar.type = "button";
      tirar.className = "sugestao-excluir";
      tirar.textContent = "×";
      tirar.title = `Excluir ${valor}`;
      tirar.setAttribute("aria-label", tirar.title);
      // mousedown pelo mesmo motivo dos itens: o campo não perde o foco.
      tirar.addEventListener("mousedown", async (evento) => {
        evento.preventDefault();
        if (!tirar.classList.contains("confirmando")) {
          listaEl.querySelectorAll(".sugestao-excluir.confirmando").forEach((outro) => {
            outro.classList.remove("confirmando");
            outro.textContent = "×";
          });
          tirar.classList.add("confirmando");
          tirar.textContent = excluir;
          return;
        }
        tirar.disabled = true;
        tirar.textContent = "Excluindo...";
        try {
          await aoExcluir(valor);
        } finally {
          if (document.activeElement === input) atualizar();
        }
      });
      linha.append(item, tirar);
      listaEl.appendChild(linha);
    });
  }

  input.addEventListener("focus", atualizar);
  input.addEventListener("input", atualizar);
  input.addEventListener("blur", () => listaEl.classList.add("hidden"));
  // Enter escolhe a primeira sugestão, em vez de mandar o formulário.
  input.addEventListener("keydown", (evento) => {
    if (evento.key !== "Enter") return;
    const primeira = listaEl.classList.contains("hidden") ? null : listaEl.querySelector(".sugestao-item");
    if (!primeira) return;
    evento.preventDefault();
    primeira.dispatchEvent(new MouseEvent("mousedown"));
  });
}

// Valores já usados nos contatos (função, empresa), o mais usado primeiro.
// "síndico" e "Síndico" são o mesmo: fica a grafia que mais aparece.
// `tirarIgual` esconde o que já está escrito igualzinho no campo;
// `jaEscolhidos` esconde as etiquetas que o contato já tem.
function valoresJaUsados(pegaValores, termo, { tirarIgual = false, jaEscolhidos = [] } = {}) {
  const porChave = new Map();
  contatosCadastrados.forEach((c) => {
    pegaValores(c).forEach((valor) => {
      const chave = normalizarTexto(valor);
      if (!chave) return;
      const grupo = porChave.get(chave) || { total: 0, grafias: new Map() };
      grupo.total += 1;
      grupo.grafias.set(valor, (grupo.grafias.get(valor) || 0) + 1);
      porChave.set(chave, grupo);
    });
  });
  const escolhidos = jaEscolhidos.map(normalizarTexto);
  return [...porChave.entries()]
    .filter(([chave]) => !(tirarIgual && chave === termo) && !escolhidos.includes(chave) && (!termo || chave.includes(termo)))
    .sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0], "pt-BR"))
    .map(([, grupo]) => {
      const grafia = [...grupo.grafias.entries()].sort((a, b) => b[1] - a[1])[0][0];
      return { rotulo: grafia, valor: grafia };
    });
}

ligarSugestoesContato(ctFuncao, ctFuncaoSugestao, (termo) => {
  return valoresJaUsados((c) => [c.funcao], termo, { tirarIgual: true });
}, (valor) => {
  ctFuncao.value = valor;
  ctFuncao.focus();
});

// Empresa = onde a pessoa trabalha, escrita à mão como a função: as já usadas
// em outros contatos viram sugestão, e o que for novo entra com "Adicionar".
// Até existir o cadastro de empresas, fica guardado só o nome.
// O "×" de uma sugestão exclui a empresa: o nome sai de todos os contatos que
// o têm, em qualquer grafia (como nas sugestões). Nada mais nos contatos muda.
async function excluirEmpresaDosContatos(nome) {
  mostrarCtStatus("", "");
  try {
    const resposta = await pedirAoN8n("contatos", { acao: "excluirEmpresa", empresa: nome });
    if (!resposta || !resposta.ok) {
      mostrarCtStatus("error", (resposta && resposta.mensagem) || "Não consegui excluir a empresa.");
      return;
    }
    const alterados = resposta.contatos || [];
    contatosCadastrados = contatosCadastrados.map((c) => alterados.find((a) => a.id === c.id) || c);
    // Contato aberto que perdeu o nome: o "como estava ao abrir" perde também,
    // senão o formulário pareceria ter algo por salvar.
    if (alterados.some((c) => c.id === contatoEditandoId)) {
      const original = JSON.parse(ctEstadoOriginal);
      original.empresas = original.empresas.filter((n) => normalizarTexto(n) !== normalizarTexto(nome));
      ctEstadoOriginal = JSON.stringify(original);
    }
    desenharContatos();
    mostrarToast(`Empresa "${nome}" excluída.`);
  } catch (err) {
    mostrarCtStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
  }
}

// As sindicaturas cadastradas vêm primeiro, marcadas, com o nome escrito como
// no cadastro delas (é por ele que cada uma acha quem trabalha nela). Depois,
// as outras empresas já usadas (ex.: uma indústria), com o "×". Nome novo
// pergunta antes: sindicatura ou empresa comum? (Administradora é do
// cliente, não do contato.)
let ctEmpresaPendente = "";

// Cadastros do campo Empresas em que o nome está (hoje só "Sindicatura").
function tiposDaEmpresa(nome) {
  return cadastrosDeEmpresas.filter((cad) => cad.comNome(nome)).map((cad) => cad.tipo);
}

// Nome que ainda não existe em lugar nenhum (nem cadastrado, nem empresa de
// outro contato, nem já escolhido neste).
function empresaNova(nome) {
  const chave = normalizarTexto(nome);
  return Boolean(chave) && !tiposDaEmpresa(nome).length
    && !ctEmpresas.some((n) => normalizarTexto(n) === chave)
    && !contatosCadastrados.some((c) => c.empresas.some((n) => normalizarTexto(n) === chave));
}

function perguntarTipoEmpresa(nome) {
  ctEmpresaPendente = nome;
  ctEmpresaPerguntaTexto.textContent = `"${nome}" é uma sindicatura ou uma empresa comum?`;
  ctEmpresaSugestao.classList.add("hidden");
  ctEmpresaPergunta.classList.remove("hidden");
  ctEmpresaSindicaturaBotao.focus();
}

function adicionarEmpresaNoContato(nome) {
  ctEmpresaPendente = "";
  definirEmpresasContato([...ctEmpresas, nome]);
  formContato.dispatchEvent(new Event("input"));
  ctEmpresaBusca.focus();
}

ctEmpresaComumBotao.addEventListener("click", () => adicionarEmpresaNoContato(ctEmpresaPendente));

// Sindicatura: cadastra na hora e entra no contato com o nome do cadastro. Se
// outro aparelho cadastrou o mesmo nome agora há pouco, usa o que já existe.
const botoesDaPergunta = [ctEmpresaSindicaturaBotao, ctEmpresaComumBotao];
async function cadastrarEmpresaComo(cadastro) {
  const nome = ctEmpresaPendente;
  botoesDaPergunta.forEach((b) => (b.disabled = true));
  try {
    const r = await cadastro.cadastrar(nome);
    if (!r.item || (!r.ok && !r.jaExiste)) {
      mostrarCtStatus("error", r.mensagem);
      return;
    }
    mostrarCtStatus("", "");
    if (r.ok) mostrarToast(`${cadastro.tipo} "${r.item.nome}" cadastrada.`);
    adicionarEmpresaNoContato(r.item.nome);
  } catch (err) {
    mostrarCtStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
  } finally {
    botoesDaPergunta.forEach((b) => (b.disabled = false));
  }
}
ctEmpresaSindicaturaBotao.addEventListener("click", () => cadastrarEmpresaComo(cadastroSindicaturas));

document.getElementById("ct-empresa-pergunta-fechar").addEventListener("click", () => {
  ctEmpresaPendente = "";
  ctEmpresaPergunta.classList.add("hidden");
  ctEmpresaBusca.focus();
});

// Digitar de novo no campo vale como desistir da pergunta.
ctEmpresaBusca.addEventListener("input", () => {
  if (!ctEmpresaPendente) return;
  ctEmpresaPendente = "";
  ctEmpresaPergunta.classList.add("hidden");
});

ligarSugestoesContato(ctEmpresaBusca, ctEmpresaSugestao, (termo) => {
  const escolhidas = ctEmpresas.map(normalizarTexto);
  // Cada nome cadastrado uma vez só, mesmo se estiver em mais de um cadastro.
  const cadastradas = new Map();
  cadastrosDeEmpresas.forEach((cad) => cad.lista().forEach((s) => {
    const chave = normalizarTexto(s.nome);
    if (escolhidas.includes(chave) || (termo && !chave.includes(termo)) || cadastradas.has(chave)) return;
    cadastradas.set(chave, { rotulo: s.nome, detalhe: tiposDaEmpresa(s.nome).join(" · "), valor: s.nome });
  }));
  const outras = valoresJaUsados((c) => c.empresas, termo, { jaEscolhidos: ctEmpresas })
    .filter((s) => !tiposDaEmpresa(s.valor).length)
    .map((s) => ({ ...s, excluir: "Excluir empresa?" }));
  const usadas = [...cadastradas.values()]
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt-BR", { sensitivity: "base" }))
    .concat(outras);
  const digitada = ctEmpresaBusca.value.trim().replace(/\s+/g, " ");
  const jaExiste = usadas.some((s) => normalizarTexto(s.valor) === termo)
    || ctEmpresas.some((nome) => normalizarTexto(nome) === termo);
  if (termo && !jaExiste) usadas.push({ rotulo: `Adicionar "${digitada}"`, valor: { novo: digitada } });
  return usadas;
}, (escolha) => {
  // "Adicionar …" (nome novo) pergunta o que é; o resto entra direto e o
  // campo fica pronto para a próxima empresa, se houver.
  if (escolha && escolha.novo) perguntarTipoEmpresa(escolha.novo);
  else adicionarEmpresaNoContato(escolha);
}, excluirEmpresaDosContatos);

formContato.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const dados = dadosDoFormContato();
  if (!dados.nome) {
    mostrarCtStatus("error", "Escreva o nome do contato.");
    ctNome.focus();
    return;
  }

  // Nome novo deixado escrito no campo Empresas: pergunta o que ele é antes.
  const empresaDigitada = ctEmpresaBusca.value.trim().replace(/\s+/g, " ");
  if (empresaNova(empresaDigitada)) {
    perguntarTipoEmpresa(empresaDigitada);
    mostrarCtStatus("error", `Antes de salvar, diga se "${empresaDigitada}" é uma sindicatura ou uma empresa comum.`);
    return;
  }

  const repetido = contatoRepetido(dados);
  const chave = JSON.stringify(dados);
  if (repetido && ctRepetidoAvisado !== chave) {
    ctRepetidoAvisado = chave;
    mostrarCtStatus("error", `${repetido.oque} já está no contato "${repetido.nome}". Toque em Salvar de novo para salvar assim mesmo.`);
    return;
  }

  ctSalvar.disabled = true;
  mostrarCtStatus("loading", "Salvando...");
  try {
    const resposta = await pedirAoN8n("contatos", {
      acao: "salvar",
      id: contatoEditandoId,
      nome: dados.nome,
      funcao: dados.funcao,
      empresas: JSON.stringify(dados.empresas),
      observacoes: dados.observacoes,
      telefones: JSON.stringify(dados.telefones),
      emails: JSON.stringify(dados.emails),
    });
    if (!resposta || !resposta.ok || !resposta.contato) {
      mostrarCtStatus("error", (resposta && resposta.mensagem) || "Não consegui salvar.");
      return;
    }
    const eraEdicao = Boolean(contatoEditandoId);
    contatosCadastrados = contatosCadastrados.filter((c) => c.id !== resposta.contato.id).concat(resposta.contato);
    contatosCadastrados.sort((a, b) => (a.nome || "~").localeCompare(b.nome || "~", "pt-BR"));
    // Os nomes de contato da lista de clientes mudaram: busca de novo na
    // próxima vez que ela for aberta.
    listaCarregada = false;
    desenharContatos();
    mostrarToast(eraEdicao ? "Contato atualizado." : "Contato salvo.");
    // Aberto por cima da tela do cliente: fecha e entrega o contato pra lá.
    if (aoSalvarNoSobreposto) {
      terminarSobrepostoContato(resposta.contato);
      return;
    }
    prepararFormContato(null);
    ctNome.focus();
  } catch (err) {
    mostrarCtStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
  } finally {
    ctSalvar.disabled = false;
  }
});

ctCancelar.addEventListener("click", () => {
  prepararFormContato(null);
  desenharContatos();
});

ligarExclusao(ctExcluir, "Excluir contato", "Confirmar exclusão", async () => {
  const id = contatoEditandoId;
  try {
    const resposta = await pedirAoN8n("contatos", { acao: "excluir", id });
    if (!resposta || !resposta.ok) {
      mostrarCtStatus("error", (resposta && resposta.mensagem) || "Não consegui excluir.");
      return;
    }
    contatosCadastrados = contatosCadastrados.filter((c) => c.id !== id);
    listaCarregada = false;
    prepararFormContato(null);
    desenharContatos();
    mostrarToast("Contato excluído.");
  } catch (err) {
    mostrarCtStatus("error", "Não foi possível falar com o n8n.");
  }
});

// Qualquer digitação desarma o "toque de novo" pendente (salvar repetido,
// trocar de contato, sair da tela).
formContato.addEventListener("input", () => {
  ctRepetidoAvisado = "";
  ctTrocaPendente = "";
  desarmarConfirmacao(ctExcluir, "Excluir contato");
  esquecerSaidaPendente();
});

ctBusca.addEventListener("input", desenharContatos);

// "Filtros" abre e fecha a barra. Com a barra fechada e algum filtro ligado,
// o botão fica com a borda acesa, pra lembrar que a lista está filtrada.
function atualizarBotaoFiltros() {
  const aberta = !ctFiltros.classList.contains("hidden");
  ctFiltrosBotao.setAttribute("aria-expanded", String(aberta));
  ctFiltrosBotao.classList.toggle("ligado", ctAgruparPorEmpresa);
  ctFiltrosBotao.textContent = ctAgruparPorEmpresa ? "Filtros (1)" : "Filtros";
}

ctFiltrosBotao.addEventListener("click", () => {
  ctFiltros.classList.toggle("hidden");
  atualizarBotaoFiltros();
});

ctFiltroAgrupar.addEventListener("click", () => {
  ctAgruparPorEmpresa = !ctAgruparPorEmpresa;
  ctFiltroAgrupar.setAttribute("aria-pressed", String(ctAgruparPorEmpresa));
  atualizarBotaoFiltros();
  desenharContatos();
});
document.getElementById("ct-atualizar").addEventListener("click", carregarContatos);
document.querySelector('.sidebar-item[data-page="contatos"]').addEventListener("click", () => {
  if (!contatosCarregados) carregarContatos();
  // As sugestões do campo Empresas: vêm de novo a cada abertura da tela.
  buscarCadastrosDeEmpresas();
});

// Sindicaturas e administradoras (as sugestões do campo Empresas do contato).
// Falhar aqui só deixa as sugestões sem elas.
function buscarCadastrosDeEmpresas() {
  return Promise.all(cadastrosDeEmpresas.map((cad) => cad.buscar().catch(() => {})));
}

// Campo Empresas usado antes de as listas chegarem: busca e mostra.
ctEmpresaBusca.addEventListener("focus", () => {
  if (cadastrosDeEmpresas.every((cad) => cad.carregadas())) return;
  buscarCadastrosDeEmpresas().then(() => {
    if (document.activeElement === ctEmpresaBusca) ctEmpresaBusca.dispatchEvent(new Event("input"));
  });
});

prepararFormContato(null);

// ----- Sindicaturas e Administradoras -----
//
// Duas telas iguais (fluxos "App - Sindicaturas" e "App - Administradoras":
// listar / salvar), sem repetir nome. A sindicatura é só o nome, e quem
// trabalha nela vem do campo Empresas do contato. A administradora tem nome e
// e-mails, e os clientes dela vêm do campo Administradora do cliente. O
// servidor junta na hora de listar. `c` traz o que muda de uma tela para a
// outra (prefixo dos ids, webhook, textos, e-mails, janela por cima).
function ligarCadastroDeEmpresas(c) {
  const el = (sufixo) => document.getElementById(`${c.prefixo}-${sufixo}`);
  const form = el("form");
  const campoNome = el("nome");
  const aviso = el("aviso");
  const salvar = el("salvar");
  const status = el("status");
  const busca = el("busca");
  const listaEl = el("lista");
  const listaStatus = el("lista-status");
  const total = el("total");
  const emailsEl = c.comEmails ? el("emails") : null;

  let itens = [];
  let carregadas = false;
  let buscando = null;
  // Administradora com os e-mails abertos para editar na lista ("" = nenhuma).
  let editandoId = "";
  // Com o nome aberto para trocar, e com o "Excluir" armado (segundo toque apaga).
  let renomeandoId = "";
  let excluindoId = "";

  if (emailsEl) {
    preencherCanais(emailsEl, "email");
    el("mais-email").addEventListener("click", () => adicionarCanal(emailsEl, "email", true));
  }

  // Também usada pelos campos que escolhem uma delas. Dois pedidos juntos viram um.
  function buscar() {
    if (!buscando) {
      buscando = pedirAoN8n(c.webhook, { acao: "listar" })
        .then((dados) => {
          if (!dados || !dados.ok) return dados;
          itens = dados[c.webhook] || [];
          carregadas = true;
          return dados;
        })
        .finally(() => { buscando = null; });
    }
    return buscando;
  }

  function comNome(nome) {
    const chave = normalizarTexto(nome);
    return chave ? itens.find((s) => normalizarTexto(s.nome) === chave) : null;
  }

  function guardar(item) {
    if (comNome(item.nome)) return;
    itens.push({ [c.vinculos.campo]: [], emails: [], ...item });
    itens.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }));
  }

  function mostrarStatus(tipo, mensagem) {
    status.textContent = mensagem;
    status.className = mensagem ? `status show ${tipo}` : "status";
  }

  // Aviso enquanto digita: o nome já existe (sem diferenciar acento nem maiúscula).
  function avisarRepetida() {
    const igual = comNome(campoNome.value);
    aviso.textContent = igual ? `Já existe a ${c.singular} "${igual.nome}".` : "";
    aviso.className = igual ? "doc-hint error" : "doc-hint";
    return igual;
  }

  function limparForm(nome) {
    campoNome.value = nome || "";
    if (emailsEl) preencherCanais(emailsEl, "email");
    avisarRepetida();
    mostrarStatus("", "");
  }

  function desenhar() {
    listaEl.setAttribute("aria-busy", "false");
    const termo = normalizarTexto(busca.value);
    const vinculados = (s) => s[c.vinculos.campo] || [];
    const visiveis = itens.filter((s) => !termo
      || normalizarTexto([s.nome, ...(s.emails || []), ...vinculados(s).map((p) => p.nome)].join(" ")).includes(termo));

    total.textContent = itens.length ? `(${itens.length})` : "";
    if (!itens.length) {
      listaStatus.textContent = `Nenhuma ${c.singular} ainda. Cadastre em Adicionar ${c.singular}.`;
      listaStatus.className = "doc-hint neutral";
    } else if (!visiveis.length) {
      listaStatus.textContent = `Nenhuma ${c.singular} encontrada com essa busca.`;
      listaStatus.className = "doc-hint neutral";
    } else {
      listaStatus.textContent = "";
      listaStatus.className = "doc-hint";
    }

    listaEl.innerHTML = "";
    visiveis.forEach((s) => {
      const item = document.createElement("li");
      item.className = "sind-item";
      item.appendChild(s.id === renomeandoId ? editorDeNome(s) : topoDoItem(s));
      if (c.comEmails && s.id === editandoId) item.appendChild(editorDeEmails(s));
      else if (c.comEmails) {
        const linha = document.createElement("div");
        linha.className = "adm-emails-linha";
        const abrirEmails = () => {
          editandoId = s.id;
          desenhar();
          const primeiro = listaEl.querySelector(".adm-editor .canal-valor");
          if (primeiro) primeiro.focus();
        };
        // Tocar nos e-mails edita (sem botão "Editar e-mails", pedido do dono 31/10/2026).
        const emails = document.createElement("button");
        emails.type = "button";
        emails.className = "sind-item-vazio editavel";
        emails.title = "Toque para editar os e-mails";
        emails.textContent = s.emails && s.emails.length ? `E-mails: ${s.emails.join(", ")}` : "Nenhum e-mail cadastrado.";
        emails.addEventListener("click", abrirEmails);
        linha.appendChild(emails);
        // Sem nenhum ainda, o convite para acrescentar continua à vista.
        if (!s.emails || !s.emails.length) {
          const mais = document.createElement("button");
          mais.type = "button";
          mais.className = "link-button";
          mais.textContent = "+ Adicionar e-mail";
          mais.addEventListener("click", abrirEmails);
          linha.appendChild(mais);
        }
        item.appendChild(linha);
      }
      const pessoas = vinculados(s);
      if (!pessoas.length) {
        const vazio = document.createElement("span");
        vazio.className = "sind-item-vazio";
        vazio.textContent = c.vinculos.vazio;
        item.appendChild(vazio);
      } else {
        const titulo = document.createElement("span");
        titulo.className = "sind-item-vazio";
        titulo.textContent = c.vinculos.titulo(pessoas.length);
        const chips = document.createElement("ul");
        chips.className = "sind-item-contatos";
        pessoas.forEach((p) => {
          const chip = document.createElement("li");
          chip.textContent = p.nome || "Sem nome";
          if (p.funcao) {
            const funcao = document.createElement("span");
            funcao.className = "sind-item-funcao";
            funcao.textContent = ` · ${p.funcao}`;
            chip.appendChild(funcao);
          }
          chips.appendChild(chip);
        });
        item.append(titulo, chips);
      }
      listaEl.appendChild(item);
    });
  }

  // Renomear e excluir mexem em outras telas também (o nome sai ou muda nos
  // contatos e clientes que o usam): o servidor faz tudo, e a lista vem de novo.
  async function mudarNoServidor(dados, botao, aviso) {
    botao.disabled = true;
    aviso.textContent = dados.acao === "excluir" ? "Excluindo..." : "Salvando...";
    aviso.className = "doc-hint neutral";
    try {
      const resposta = await pedirAoN8n(c.webhook, dados);
      if (!resposta || !resposta.ok) {
        aviso.textContent = (resposta && resposta.mensagem) || "Não consegui salvar.";
        aviso.className = "doc-hint error";
        return;
      }
      renomeandoId = "";
      excluindoId = "";
      // Contatos e clientes mudaram: as outras telas buscam de novo.
      contatosCarregados = false;
      listaCarregada = false;
      mostrarToast(resposta.mensagem || "Pronto.");
      await carregar();
    } catch (err) {
      aviso.textContent = "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?";
      aviso.className = "doc-hint error";
    } finally {
      botao.disabled = false;
    }
  }

  // Nome (tocar nele troca o nome; sem botão "Editar nome", pedido do dono
  // 31/10/2026) e "Excluir" (dois toques).
  function topoDoItem(s) {
    const topo = document.createElement("div");
    topo.className = "sind-item-topo";
    const nome = document.createElement("button");
    nome.type = "button";
    nome.className = "sind-item-nome editavel";
    nome.title = "Toque para editar o nome";
    nome.textContent = s.nome;
    nome.addEventListener("click", () => {
      renomeandoId = s.id;
      excluindoId = "";
      desenhar();
      const campo = listaEl.querySelector(".sind-renomear input");
      if (campo) { campo.focus(); campo.select(); }
    });
    const acoes = document.createElement("span");
    acoes.className = "sind-item-acoes";
    const excluir = document.createElement("button");
    excluir.type = "button";
    excluir.className = `link-button sind-excluir${s.id === excluindoId ? " confirmando" : ""}`;
    excluir.textContent = s.id === excluindoId ? "Confirmar exclusão" : "Excluir";
    const aviso = document.createElement("p");
    aviso.className = "doc-hint";
    excluir.addEventListener("click", () => {
      if (s.id !== excluindoId) {
        excluindoId = s.id;
        renomeandoId = "";
        desenhar();
        return;
      }
      mudarNoServidor({ acao: "excluir", id: s.id }, excluir, aviso);
    });
    acoes.append(excluir);
    topo.append(nome, acoes);
    if (s.id !== excluindoId) return topo;
    // Armado: diz o que vai acontecer antes do segundo toque.
    const caixa = document.createElement("div");
    aviso.className = "doc-hint error sind-item-aviso";
    aviso.textContent = `Excluir "${s.nome}"? O nome sai também ${c.excluiDe}. Toque em "Confirmar exclusão" para apagar.`;
    caixa.append(topo, aviso);
    return caixa;
  }

  // Trocar o nome ali mesmo na lista.
  function editorDeNome(s) {
    const form = document.createElement("form");
    form.className = "sind-renomear";
    form.noValidate = true;
    const campo = document.createElement("input");
    campo.type = "text";
    campo.maxLength = 120;
    campo.value = s.nome;
    campo.setAttribute("aria-label", `Novo nome da ${c.singular}`);
    const aviso = document.createElement("p");
    aviso.className = "doc-hint";
    aviso.textContent = `O nome muda também ${c.excluiDe}.`;
    const botoes = document.createElement("div");
    botoes.className = "adm-editor-botoes";
    const cancelar = document.createElement("button");
    cancelar.type = "button";
    cancelar.className = "botao-secundario";
    cancelar.textContent = "Cancelar";
    cancelar.addEventListener("click", () => {
      renomeandoId = "";
      desenhar();
    });
    const salvarNome = document.createElement("button");
    salvarNome.type = "submit";
    salvarNome.textContent = "Salvar nome";
    form.addEventListener("submit", (evento) => {
      evento.preventDefault();
      const novo = campo.value.trim().replace(/\s+/g, " ");
      if (!novo) {
        aviso.textContent = "Escreva o novo nome.";
        aviso.className = "doc-hint error";
        return;
      }
      mudarNoServidor({ acao: "renomear", id: s.id, nome: novo }, salvarNome, aviso);
    });
    botoes.append(cancelar, salvarNome);
    form.append(campo, aviso, botoes);
    return form;
  }

  // Editar os e-mails de uma já cadastrada, ali mesmo na lista (só os e-mails:
  // o nome é o que liga os clientes a ela). Uma de cada vez.
  function editorDeEmails(s) {
    const caixa = document.createElement("div");
    caixa.className = "adm-editor";
    const lista = document.createElement("div");
    lista.className = "contato-emails";
    preencherCanais(lista, "email", s.emails);
    const mais = document.createElement("button");
    mais.type = "button";
    mais.className = "link-button";
    mais.textContent = "+ Adicionar e-mail";
    mais.addEventListener("click", () => adicionarCanal(lista, "email", true));
    const botoes = document.createElement("div");
    botoes.className = "adm-editor-botoes";
    const cancelar = document.createElement("button");
    cancelar.type = "button";
    cancelar.className = "botao-secundario";
    cancelar.textContent = "Cancelar";
    cancelar.addEventListener("click", () => {
      editandoId = "";
      desenhar();
    });
    const salvarEmails = document.createElement("button");
    salvarEmails.type = "button";
    salvarEmails.textContent = "Salvar e-mails";
    const aviso = document.createElement("p");
    aviso.className = "doc-hint";
    salvarEmails.addEventListener("click", async () => {
      salvarEmails.disabled = true;
      aviso.textContent = "Salvando...";
      aviso.className = "doc-hint neutral";
      try {
        const emails = valoresDosCanais(lista);
        const resposta = await pedirAoN8n(c.webhook, { acao: "editar", id: s.id, emails: JSON.stringify(emails) });
        if (!resposta || !resposta.ok) {
          aviso.textContent = (resposta && resposta.mensagem) || "Não consegui salvar.";
          aviso.className = "doc-hint error";
          return;
        }
        s.emails = (resposta[c.chaveItem] && resposta[c.chaveItem].emails) || emails;
        editandoId = "";
        desenhar();
        mostrarToast(`E-mails da ${s.nome} salvos.`);
      } catch (err) {
        aviso.textContent = "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?";
        aviso.className = "doc-hint error";
      } finally {
        salvarEmails.disabled = false;
      }
    });
    botoes.append(cancelar, salvarEmails);
    caixa.append(lista, mais, botoes, aviso);
    return caixa;
  }

  async function carregar() {
    listaStatus.textContent = "";
    listaStatus.className = "doc-hint";
    listaEl.setAttribute("aria-busy", "true");
    listaEl.innerHTML = Array.from({ length: 3 }, () =>
      `<li class="contato-esqueleto" aria-hidden="true"><span></span><span></span></li>`).join("");
    try {
      const dados = await buscar();
      if (!dados || !dados.ok) {
        listaEl.innerHTML = "";
        listaStatus.textContent = (dados && dados.mensagem) || `Não consegui carregar as ${c.plural}.`;
        listaStatus.className = "doc-hint error";
        return;
      }
      desenhar();
      avisarRepetida();
    } catch (err) {
      listaEl.innerHTML = "";
      listaStatus.textContent = "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?";
      listaStatus.className = "doc-hint error";
    }
  }

  // Cadastra um nome (tela própria ou a pergunta de outro campo). Se outro
  // aparelho cadastrou o mesmo nome agora há pouco, a resposta traz o que já
  // existe, que também entra na lista.
  async function cadastrar(nome, emails = []) {
    const resposta = await pedirAoN8n(c.webhook, { acao: "salvar", nome, emails: JSON.stringify(emails) });
    const item = resposta && resposta[c.chaveItem];
    if (item) guardar(item);
    return { ok: Boolean(resposta && resposta.ok && item), jaExiste: Boolean(resposta && resposta.jaExiste), item,
      mensagem: (resposta && resposta.mensagem) || "Não consegui salvar." };
  }

  // Janela por cima (cadastrar sem sair da tela do cliente): o mesmo
  // formulário vem para dentro dela e volta pro lugar ao fechar. Devolve o
  // que foi salvo, ou null se fechou sem salvar.
  const dialogo = c.sobreposto ? document.getElementById(c.sobreposto) : null;
  const lugarDoForm = { pai: form.parentElement, depois: form.nextSibling };
  let aoSalvarNoSobreposto = null;
  function abrirSobreposto(nome) {
    limparForm(nome);
    document.getElementById(`${c.sobreposto}-corpo`).appendChild(form);
    dialogo.showModal();
    (emailsEl ? emailsEl.querySelector(".canal-valor") : campoNome).focus();
    return new Promise((resolver) => { aoSalvarNoSobreposto = resolver; });
  }
  // Fecha, devolve o formulário e entrega o resultado. Pode ser chamada mais
  // de uma vez (o evento "close" também chama, no Esc): só a primeira conta.
  function terminarSobreposto(item) {
    if (dialogo.open) dialogo.close();
    if (form.parentElement !== lugarDoForm.pai) {
      lugarDoForm.pai.insertBefore(form, lugarDoForm.depois);
      limparForm("");
    }
    const resolver = aoSalvarNoSobreposto;
    aoSalvarNoSobreposto = null;
    if (resolver) resolver(item);
  }
  if (dialogo) {
    dialogo.addEventListener("close", () => terminarSobreposto(null));
    document.getElementById(`${c.sobreposto}-fechar`).addEventListener("click", () => terminarSobreposto(null));
  }

  campoNome.addEventListener("input", () => {
    avisarRepetida();
    mostrarStatus("", "");
  });

  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const nome = campoNome.value.trim().replace(/\s+/g, " ");
    if (!nome) {
      mostrarStatus("error", `Escreva o nome da ${c.singular}.`);
      campoNome.focus();
      return;
    }
    if (avisarRepetida()) {
      campoNome.focus();
      return;
    }
    salvar.disabled = true;
    mostrarStatus("loading", "Salvando...");
    try {
      const r = await cadastrar(nome, emailsEl ? valoresDosCanais(emailsEl) : []);
      if (!r.ok) {
        if (r.jaExiste) avisarRepetida();
        mostrarStatus("error", r.mensagem);
        return;
      }
      desenhar();
      mostrarToast(`${c.Singular} "${r.item.nome}" salva.`);
      if (aoSalvarNoSobreposto) {
        terminarSobreposto(r.item);
        return;
      }
      limparForm("");
      campoNome.focus();
    } catch (err) {
      mostrarStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
    } finally {
      salvar.disabled = false;
    }
  });

  busca.addEventListener("input", desenhar);
  el("atualizar").addEventListener("click", carregar);
  // A lista sempre vem de novo ao abrir: quem é de cada uma muda por outras telas.
  document.querySelector(`.sidebar-item[data-page="${c.pagina}"]`).addEventListener("click", carregar);
  document.querySelector(`[data-subpage="${c.prefixo}-consultar"]`).addEventListener("click", carregar);
  abrirSempreNaAba(c.pagina, `${c.prefixo}-consultar`);

  return {
    tipo: c.Singular,
    buscar,
    comNome,
    cadastrar,
    abrirSobreposto,
    lista: () => itens,
    carregadas: () => carregadas,
  };
}

const cadastroSindicaturas = ligarCadastroDeEmpresas({
  prefixo: "sind", pagina: "sindicatura", webhook: "sindicaturas", chaveItem: "sindicatura",
  singular: "sindicatura", Singular: "Sindicatura", plural: "sindicaturas",
  excluiDe: "dos contatos (campo Empresas) e dos clientes (campo Empresa de síndicos) que o usam",
  sobreposto: "sobreposto-sindicatura",
  vinculos: {
    campo: "contatos",
    titulo: (n) => (n === 1 ? "1 contato trabalha nela:" : `${n} contatos trabalham nela:`),
    vazio: "Nenhum contato trabalha nela ainda. Ela aparece no campo Empresas do Cadastro de contatos.",
  },
});
const cadastroAdministradoras = ligarCadastroDeEmpresas({
  prefixo: "adm", pagina: "administradoras", webhook: "administradoras", chaveItem: "administradora",
  singular: "administradora", Singular: "Administradora", plural: "administradoras",
  excluiDe: "dos clientes que o usam (campo Administradora)",
  comEmails: true, sobreposto: "sobreposto-administradora",
  vinculos: {
    campo: "clientes",
    titulo: (n) => (n === 1 ? "1 cliente usa esta administradora:" : `${n} clientes usam esta administradora:`),
    vazio: "Nenhum cliente usa esta administradora ainda. Ela aparece no campo Administradora do Cadastro de clientes.",
  },
});
// O campo Empresas do contato usa só as sindicaturas: as administradoras são
// dos clientes (campo Administradora do cliente).
const cadastrosDeEmpresas = [cadastroSindicaturas];

// ----- Cadastro de e-mails (31/10/2026) -----
//
// Todo e-mail do sistema, com "a quem pertence" opcional. O fluxo "App - E-mails"
// (webhook "emails") acrescenta sozinho, ao listar, os que aparecem nos clientes,
// contatos, administradoras e chamados. Editar ou excluir aqui troca / tira o e-mail
// também onde ele é usado. A lista vira sugestão em todo campo de e-mail do sistema
// (datalist #lista-emails-cadastrados).
const cadastroEmails = (() => {
  const el = (sufixo) => document.getElementById(`em-${sufixo}`);
  const form = el("form");
  const campoEmail = el("email");
  const campoPertence = el("pertence");
  const aviso = el("aviso");
  const salvar = el("salvar");
  const status = el("status");
  const busca = el("busca");
  const listaEl = el("lista");
  const listaStatus = el("lista-status");
  const total = el("total");
  const sugestoes = document.getElementById("lista-emails-cadastrados");
  const nomesPertence = document.getElementById("lista-nomes-pertence");

  let itens = [];
  let carregadoEm = 0;
  let buscando = null;
  // Aberto para editar, e com o "Excluir" armado (o segundo toque apaga).
  let editandoId = "";
  let excluindoId = "";

  const chave = (t) => String(t || "").trim().toLowerCase();
  const comEmail = (email) => (chave(email) ? itens.find((x) => chave(x.email) === chave(email)) : null);
  const ondeUsado = (x) => (x.usadoEm || []).map((u) => `${u.tipo} ${u.nome}`).join(", ");

  // As sugestões de todo campo de e-mail do sistema.
  function atualizarSugestoes() {
    sugestoes.replaceChildren(...itens.map((x) => {
      const opcao = document.createElement("option");
      opcao.value = x.email;
      if (x.pertence) opcao.label = x.pertence;
      return opcao;
    }));
  }

  // Dois pedidos juntos viram um. Lista com mais de 2 minutos é buscada de novo:
  // um e-mail novo salvo num cliente ou contato entra no cadastro nessa busca.
  function buscar(forcar) {
    if (!forcar && carregadoEm && Date.now() - carregadoEm < 120000) return Promise.resolve();
    if (!buscando) {
      buscando = pedirAoN8n("emails", { acao: "listar" })
        .then((dados) => {
          if (!dados || !dados.ok) throw new Error((dados && dados.mensagem) || "Não consegui carregar os e-mails.");
          itens = dados.emails || [];
          carregadoEm = Date.now();
          atualizarSugestoes();
        })
        .finally(() => { buscando = null; });
    }
    return buscando;
  }

  // Nomes para "a quem pertence": contatos, clientes, administradoras e sindicaturas.
  function preencherNomes() {
    const nomes = new Set();
    const guardar = (nome) => { if (String(nome || "").trim()) nomes.add(String(nome).trim()); };
    contatosCadastrados.forEach((c) => guardar(c.nome));
    cadastros.forEach((c) => guardar(c.nomeFantasia || c.razaoSocial));
    cadastroAdministradoras.lista().forEach((a) => guardar(a.nome));
    cadastroSindicaturas.lista().forEach((s) => guardar(s.nome));
    nomesPertence.replaceChildren(...[...nomes].sort((a, b) => a.localeCompare(b, "pt-BR")).map((nome) => new Option(nome)));
  }
  function carregarNomes() {
    preencherNomes();
    Promise.all([buscarContatosSalvos(), garantirCadastrosCarregados(), cadastroAdministradoras.buscar(), cadastroSindicaturas.buscar()]
      .map((p) => Promise.resolve(p).catch(() => {}))).then(preencherNomes);
  }

  function mostrarStatus(tipo, mensagem) {
    status.textContent = mensagem;
    status.className = mensagem ? `status show ${tipo}` : "status";
  }

  // Aviso enquanto digita: esse e-mail já está no cadastro.
  function avisarRepetido() {
    const igual = comEmail(campoEmail.value);
    aviso.textContent = igual ? `Esse e-mail já está cadastrado${igual.pertence ? ` (${igual.pertence})` : ""}.` : "";
    aviso.className = igual ? "doc-hint error" : "doc-hint";
    return igual;
  }

  async function carregar() {
    listaStatus.textContent = "Carregando...";
    listaStatus.className = "doc-hint neutral";
    listaEl.setAttribute("aria-busy", "true");
    try {
      await buscar(true);
      desenhar();
    } catch (err) {
      listaEl.setAttribute("aria-busy", "false");
      listaStatus.textContent = err.message && !/fetch/i.test(err.message)
        ? err.message : "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?";
      listaStatus.className = "doc-hint error";
    }
  }

  function desenhar() {
    listaEl.setAttribute("aria-busy", "false");
    const termo = normalizarTexto(busca.value);
    const visiveis = itens.filter((x) => !termo
      || normalizarTexto([x.email, x.pertence, ondeUsado(x)].join(" ")).includes(termo));

    total.textContent = itens.length ? `(${itens.length})` : "";
    if (!itens.length) {
      listaStatus.textContent = "Nenhum e-mail ainda. Cadastre em Adicionar e-mail.";
      listaStatus.className = "doc-hint neutral";
    } else if (!visiveis.length) {
      listaStatus.textContent = "Nenhum e-mail encontrado com essa busca.";
      listaStatus.className = "doc-hint neutral";
    } else {
      listaStatus.textContent = "";
      listaStatus.className = "doc-hint";
    }

    listaEl.innerHTML = "";
    visiveis.forEach((x) => {
      const item = document.createElement("li");
      item.className = "sind-item";
      if (x.id && x.id === editandoId) item.appendChild(editor(x));
      else item.append(...linhasDoItem(x));
      listaEl.appendChild(item);
    });
  }

  // E-mail (tocar edita) + "Excluir"; a quem pertence (tocar edita); onde é usado.
  function linhasDoItem(x) {
    const abrirEditor = (foco) => {
      editandoId = x.id;
      excluindoId = "";
      desenhar();
      const campo = listaEl.querySelector(`.em-editor .${foco}`);
      if (campo) campo.focus();
    };
    const editavel = (classe, texto, foco) => {
      const botao = document.createElement("button");
      botao.type = "button";
      botao.className = `${classe} editavel`;
      botao.title = "Toque para editar";
      botao.textContent = texto;
      botao.disabled = !x.id;
      botao.addEventListener("click", () => abrirEditor(foco));
      return botao;
    };

    const topo = document.createElement("div");
    topo.className = "sind-item-topo";
    const acoes = document.createElement("span");
    acoes.className = "sind-item-acoes";
    const excluir = document.createElement("button");
    excluir.type = "button";
    excluir.className = `link-button sind-excluir${x.id === excluindoId ? " confirmando" : ""}`;
    excluir.textContent = x.id === excluindoId ? "Confirmar exclusão" : "Excluir";
    excluir.disabled = !x.id;
    const avisoItem = document.createElement("p");
    avisoItem.className = "doc-hint";
    excluir.addEventListener("click", () => {
      if (x.id !== excluindoId) {
        excluindoId = x.id;
        editandoId = "";
        desenhar();
        return;
      }
      mudar({ acao: "excluir", id: x.id }, excluir, avisoItem);
    });
    // Copiar o e-mail (dono, 24/11/2026): o mesmo botão dos e-mails do financeiro no cadastro do cliente.
    const copiar = document.createElement("button");
    copiar.type = "button";
    copiar.className = "emails-fin-copiar em-copiar";
    copiar.title = "Copiar";
    copiar.setAttribute("aria-label", `Copiar ${x.email}`);
    copiar.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>';
    copiar.addEventListener("click", (ev) => { ev.stopPropagation(); copiarTexto(x.email, "E-mail copiado."); });
    acoes.append(copiar, excluir);
    topo.append(editavel("sind-item-nome", x.email, "em-editor-email"), acoes);

    const dono = editavel("sind-item-vazio", x.pertence ? `Pertence a: ${x.pertence}` : "A quem pertence: —", "em-editor-pertence");
    const usos = document.createElement("span");
    usos.className = "sind-item-vazio";
    usos.textContent = x.usadoEm && x.usadoEm.length ? `Usado em: ${ondeUsado(x)}` : "Não está em nenhum cadastro.";

    // Armado: diz o que vai acontecer antes do segundo toque (vazio, o aviso não aparece).
    if (x.id === excluindoId) {
      avisoItem.className = "doc-hint error sind-item-aviso";
      avisoItem.textContent = `Excluir "${x.email}"?${x.usadoEm && x.usadoEm.length ? ` Ele sai também de: ${ondeUsado(x)}.` : ""} Toque em "Confirmar exclusão" para apagar.`;
    }
    return [topo, avisoItem, dono, usos];
  }

  // Editar ali mesmo na lista: o e-mail e a quem pertence.
  function editor(x) {
    const caixa = document.createElement("form");
    caixa.className = "adm-editor em-editor";
    caixa.noValidate = true;
    caixa.autocomplete = "off";
    const rotulo = (texto, campo) => {
      const r = document.createElement("label");
      r.textContent = texto;
      r.htmlFor = campo.id;
      return r;
    };
    const email = document.createElement("input");
    email.type = "text";
    email.id = `em-editor-email-${x.id}`;
    email.className = "em-editor-email";
    email.inputMode = "email";
    email.maxLength = 254;
    email.value = x.email;
    const pertence = document.createElement("input");
    pertence.type = "text";
    pertence.id = `em-editor-pertence-${x.id}`;
    pertence.className = "em-editor-pertence";
    pertence.maxLength = 120;
    pertence.value = x.pertence || "";
    pertence.setAttribute("list", "lista-nomes-pertence");
    pertence.placeholder = "Opcional";
    pertence.addEventListener("focus", carregarNomes);
    const avisoEditor = document.createElement("p");
    avisoEditor.className = "doc-hint";
    if (x.usadoEm && x.usadoEm.length) avisoEditor.textContent = `Trocar o e-mail troca também em: ${ondeUsado(x)}.`;
    const botoes = document.createElement("div");
    botoes.className = "adm-editor-botoes";
    const cancelar = document.createElement("button");
    cancelar.type = "button";
    cancelar.className = "botao-secundario";
    cancelar.textContent = "Cancelar";
    cancelar.addEventListener("click", () => {
      editandoId = "";
      desenhar();
    });
    const salvarEditor = document.createElement("button");
    salvarEditor.type = "submit";
    salvarEditor.textContent = "Salvar";
    botoes.append(cancelar, salvarEditor);
    caixa.append(rotulo("E-mail", email), email, avisoEditor, rotulo("A quem pertence", pertence), pertence, botoes);
    caixa.addEventListener("submit", (evento) => {
      evento.preventDefault();
      const novo = email.value.trim();
      if (!EMAIL_VALIDO.test(novo)) {
        avisoEditor.textContent = `"${novo}" não parece um e-mail. Confira e tente de novo.`;
        avisoEditor.className = "doc-hint error";
        return;
      }
      mudar({ acao: "editar", id: x.id, email: novo, pertence: pertence.value.trim() }, salvarEditor, avisoEditor);
    });
    return caixa;
  }

  // Editar e excluir mexem nos outros cadastros também (o e-mail muda ou sai de
  // onde é usado): o servidor faz tudo, e a lista vem de novo.
  async function mudar(dados, botao, avisoEl) {
    botao.disabled = true;
    avisoEl.textContent = dados.acao === "excluir" ? "Excluindo..." : "Salvando...";
    avisoEl.className = "doc-hint neutral";
    try {
      const resposta = await pedirAoN8n("emails", dados);
      if (!resposta || !resposta.ok) {
        avisoEl.textContent = (resposta && resposta.mensagem) || "Não consegui salvar.";
        avisoEl.className = "doc-hint error";
        return;
      }
      editandoId = "";
      excluindoId = "";
      // Clientes, contatos e administradoras podem ter mudado: as outras telas buscam de novo.
      contatosCarregados = false;
      listaCarregada = false;
      mostrarToast(resposta.mensagem || "Pronto.");
      await carregar();
    } catch (err) {
      avisoEl.textContent = "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?";
      avisoEl.className = "doc-hint error";
    } finally {
      botao.disabled = false;
    }
  }

  campoEmail.addEventListener("focus", () => buscar().then(avisarRepetido).catch(() => {}));
  campoEmail.addEventListener("input", () => {
    avisarRepetido();
    mostrarStatus("", "");
  });
  campoPertence.addEventListener("focus", carregarNomes);

  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const email = campoEmail.value.trim();
    if (!EMAIL_VALIDO.test(email)) {
      mostrarStatus("error", "Esse e-mail não parece certo. Confira e tente de novo.");
      return;
    }
    if (avisarRepetido()) {
      mostrarStatus("error", "Esse e-mail já está cadastrado.");
      return;
    }
    salvar.disabled = true;
    mostrarStatus("loading", "Salvando...");
    try {
      const resposta = await pedirAoN8n("emails", { acao: "salvar", email, pertence: campoPertence.value.trim() });
      if (!resposta || !resposta.ok) {
        mostrarStatus("error", (resposta && resposta.mensagem) || "Não consegui salvar.");
        return;
      }
      if (resposta.email && !comEmail(resposta.email.email)) {
        itens.push(resposta.email);
        itens.sort((a, b) => a.email.localeCompare(b.email, "pt-BR", { sensitivity: "base" }));
        atualizarSugestoes();
      }
      campoEmail.value = "";
      campoPertence.value = "";
      avisarRepetido();
      mostrarStatus("ok", resposta.mensagem || "E-mail cadastrado.");
    } catch (err) {
      mostrarStatus("error", "Não foi possível falar com o n8n. Ele está ligado e o túnel ativo?");
    } finally {
      salvar.disabled = false;
    }
  });

  busca.addEventListener("input", () => {
    if (carregadoEm) desenhar();
  });
  el("atualizar").addEventListener("click", carregar);
  document.querySelector('.subtab[data-subpage="em-consultar"]').addEventListener("click", carregar);
  abrirSempreNaAba("emails", "em-consultar", carregar);

  // Todo campo de e-mail do sistema com a lista: ela chega no primeiro toque num deles.
  document.addEventListener("focusin", (evento) => {
    if (evento.target.matches && evento.target.matches('input[list="lista-emails-cadastrados"]')) buscar().catch(() => {});
  });

  return { buscar, lista: () => itens };
})();

// Campos do cliente ligados a um cadastro (Administradora e Empresa de
// síndicos, no cadastro novo e na edição): sugerem os nomes cadastrados e,
// para nome novo, perguntam "Cadastrar nova …?" (abre o cadastro por cima e,
// salvo, já põe o nome no campo). Na administradora, embaixo aparecem o nome
// e os e-mails da escolhida.
function ligarCampoDeCadastro(cadastro, input, listaEl, info, pergunta) {
  let perguntaFechada = false;

  function atualizar() {
    const item = cadastro.comNome(input.value);
    const comEmails = Boolean(item && item.emails);
    info.textContent = !comEmails ? ""
      : item.emails.length ? `${item.nome} · e-mails: ${item.emails.join(", ")}` : `${item.nome} · nenhum e-mail cadastrado.`;
    info.classList.toggle("hidden", !comEmails);
    const novo = Boolean(normalizarTexto(input.value)) && !item && cadastro.carregadas();
    pergunta.classList.toggle("hidden", perguntaFechada || input.disabled || !novo);
  }

  ligarSugestoesContato(input, listaEl, (termo) => cadastro.lista()
    .filter((a) => !termo || normalizarTexto(a.nome).includes(termo))
    .map((a) => ({ rotulo: a.nome, detalhe: (a.emails || []).join(" · "), valor: a.nome })), (nome) => {
    input.value = nome;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

  input.addEventListener("focus", () => {
    if (cadastro.carregadas()) return;
    cadastro.buscar().then(() => {
      if (document.activeElement === input) input.dispatchEvent(new Event("input"));
      atualizar();
    }).catch(() => {});
  });
  input.addEventListener("input", () => {
    perguntaFechada = false;
    atualizar();
  });

  pergunta.querySelector(".contato-novo-fechar").addEventListener("click", () => {
    perguntaFechada = true;
    pergunta.classList.add("hidden");
  });
  pergunta.querySelector(".contato-novo-sim").addEventListener("click", async () => {
    const item = await cadastro.abrirSobreposto(input.value.trim());
    if (item) {
      input.value = item.nome;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });

  return { atualizar };
}

// Cadastro novo de cliente: os campos do formulário de Adicionar.
const campoAdmNovoCliente = ligarCampoDeCadastro(cadastroAdministradoras,
  administradoraInput,
  document.getElementById("administradora-sugestao"),
  administradoraInput.parentElement.querySelector(".adm-cliente-info"),
  administradoraInput.parentElement.querySelector(".adm-cliente-pergunta"),
);
const campoSindNovoCliente = ligarCampoDeCadastro(cadastroSindicaturas,
  empresaSindicosInput,
  document.getElementById("empresa-sindicos-sugestao"),
  empresaSindicosInput.parentElement.querySelector(".sind-cliente-info"),
  empresaSindicosInput.parentElement.querySelector(".sind-cliente-pergunta"),
);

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

// ---- gerar ----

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

// ----- Pneus (09/11/2026; desenho do carro em 12/11/2026) -----
// Os 5 pneus em volta do carro visto de cima (as 5 posições vêm sempre do
// fluxo, salvas ou não). Tocar num pneu abre o formulário dele embaixo do
// desenho; Salvar grava, Excluir (com confirmação) apaga aquele pneu.
// Ação "pneu" do fluxo "App - Veículo"; tudo vazio = excluir.

const pneusLista = document.getElementById("veiculo-pneus-lista");
const pneusResumo = document.getElementById("veiculo-pneus-resumo");
const pneusAviso = document.getElementById("veiculo-pneus-aviso");
const pneuEditor = document.getElementById("veiculo-pneu-editor");
const pneuEditorTitulo = document.getElementById("veiculo-pneu-editor-titulo");
const pneuStatus = pneuEditor.querySelector(".pneu-status");
const pneuSalvar = pneuEditor.querySelector(".acao-salvar");
const pneuCancelar = pneuEditor.querySelector(".acao-cancelar");
const pneuExcluir = pneuEditor.querySelector(".acao-excluir");
const POSICOES_PNEU = ["Dianteiro esquerdo", "Dianteiro direito", "Traseiro esquerdo", "Traseiro direito", "Estepe"];
const AREA_DO_PNEU = { "Dianteiro esquerdo": "de", "Dianteiro direito": "dd", "Traseiro esquerdo": "te", "Traseiro direito": "td", Estepe: "estepe" };
let pneusAtuais = [];
let pneuAberto = null; // posição do pneu com o formulário aberto

const formatarReais = (n) => (typeof n === "number" && isFinite(n)
  ? n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
const formatarDesgaste = (n) => (typeof n === "number" && isFinite(n)
  ? n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 4 }) : "");
const dataBR = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? iso.split("-").reverse().join("/") : "");

function valoresDoPneu(p) {
  return {
    marca: p.marca || "",
    modelo: p.modelo || "",
    valor: formatarReais(p.valor),
    dataTroca: p.dataTroca || "",
    desgaste: formatarDesgaste(p.desgaste),
  };
}

const camposDoEditor = () => [...pneuEditor.querySelectorAll("[data-campo-pneu]")];
const fotoDoPneu = () => JSON.stringify(camposDoEditor().map((c) => c.value.trim()));

// O formulário aberto (ou null): é o que a pergunta "Salvar as alterações?" aperta.
function pneuEditando() {
  return pneuAberto ? pneuEditor : null;
}

function pneuEmAndamento() {
  return Boolean(pneuAberto) && naTela(pneuEditor) && fotoDoPneu() !== pneuEditor.fotoEdicao;
}

// O carro visto de cima, no meio dos pneus (só desenho).
const CARRO_DE_CIMA = `
  <div class="pneus-carro" aria-hidden="true">
    <span class="pneus-frente">▲ Frente</span>
    <svg viewBox="0 0 80 172">
      <rect class="pneus-carro-roda" x="6" y="30" width="9" height="26" rx="3"/>
      <rect class="pneus-carro-roda" x="65" y="30" width="9" height="26" rx="3"/>
      <rect class="pneus-carro-roda" x="6" y="118" width="9" height="26" rx="3"/>
      <rect class="pneus-carro-roda" x="65" y="118" width="9" height="26" rx="3"/>
      <rect class="pneus-carro-corpo" x="13" y="8" width="54" height="156" rx="18"/>
      <path class="pneus-carro-vidro" d="M22 50h36l-5 18H27z"/>
      <rect class="pneus-carro-teto" x="25" y="72" width="30" height="24" rx="5"/>
      <rect class="pneus-carro-cacamba" x="20" y="104" width="40" height="52" rx="4"/>
    </svg>
  </div>`;

// Carrinho pequeno com a roda do pneu em destaque (aparece no celular, onde o
// desenho grande não cabe e os pneus viram uma lista).
function glifoDoPneu(posicao) {
  const area = AREA_DO_PNEU[posicao];
  const rodas = { de: [1, 6], dd: [16, 6], te: [1, 21], td: [16, 21] };
  const desenho = Object.entries(rodas)
    .map(([k, [x, y]]) => `<rect x="${x}" y="${y}" width="3" height="7" rx="1"${k === area ? ' class="ativa"' : ""}/>`).join("")
    + (area === "estepe" ? '<circle class="ativa" cx="10" cy="24" r="3"/>' : "");
  return `<svg class="pneu-tile-glifo" viewBox="0 0 20 34" aria-hidden="true"><rect class="corpo" x="4" y="2" width="12" height="30" rx="4"/>${desenho}</svg>`;
}

function tileDoPneu(p) {
  const area = AREA_DO_PNEU[p.posicao];
  const aberto = pneuAberto === p.posicao;
  const classes = ["pneu-tile"];
  if (area) classes.push(`pneu-area-${area}`);
  if (!p.salvo) classes.push("vazio");
  if (aberto) classes.push("selecionado");
  let corpo = '<span class="pneu-tile-vazio">+ Preencher</span>';
  if (p.salvo) {
    const nome = [p.marca, p.modelo].filter(Boolean).join(" ") || "Sem marca";
    const meta = [
      p.dataTroca ? `Trocado em ${dataBR(p.dataTroca)}` : "",
      typeof p.valor === "number" ? `Pago R$ ${formatarReais(p.valor)}` : "",
    ].filter(Boolean);
    corpo = `<span class="pneu-tile-nome">${escapeHtml(nome)}</span>`
      + meta.map((m) => `<span class="pneu-tile-meta">${escapeHtml(m)}</span>`).join("")
      + (typeof p.desgaste === "number" ? `<span class="pneu-tile-valor">R$ ${escapeHtml(formatarDesgaste(p.desgaste))}/km</span>` : "");
  }
  return `<button type="button" class="${classes.join(" ")}" data-posicao="${escapeHtml(p.posicao)}" aria-pressed="${aberto}">
    ${glifoDoPneu(p.posicao)}<span class="pneu-tile-posicao">${escapeHtml(p.posicao)}</span>${corpo}</button>`;
}

function desenharPneus() {
  const lista = pneusAtuais.length ? pneusAtuais : POSICOES_PNEU.map((posicao) => ({ posicao }));
  pneusLista.innerHTML = CARRO_DE_CIMA + lista.map(tileDoPneu).join("");
  // O estepe não roda: fica fora da soma (igual ao cálculo da noite).
  const rodando = lista.filter((p) => p.posicao !== "Estepe" && typeof p.desgaste === "number");
  const soma = rodando.reduce((a, p) => a + p.desgaste, 0);
  pneusResumo.innerHTML = rodando.length
    ? `Desgaste somado <strong>R$ ${escapeHtml(formatarDesgaste(soma))}/km</strong>` : "";
}

function marcarPneuAberto() {
  pneusLista.querySelectorAll(".pneu-tile").forEach((tile) => {
    const aberto = tile.dataset.posicao === pneuAberto;
    tile.classList.toggle("selecionado", aberto);
    tile.setAttribute("aria-pressed", String(aberto));
  });
}

function mostrarStatusPneu(tipo, mensagem) {
  mostrarVeiculoStatus(pneuStatus, tipo, mensagem);
}

function desarmarExcluirPneu() {
  pneuExcluir.classList.remove("confirmando");
  pneuExcluir.textContent = "Excluir";
}

function abrirPneu(posicao) {
  const p = pneusAtuais.find((x) => x.posicao === posicao) || { posicao };
  const v = valoresDoPneu(p);
  camposDoEditor().forEach((campo) => (campo.value = v[campo.dataset.campoPneu]));
  pneuAberto = posicao;
  pneuEditorTitulo.textContent = posicao;
  pneuExcluir.classList.toggle("hidden", !p.salvo);
  desarmarExcluirPneu();
  mostrarStatusPneu(null, "");
  mostrarVeiculoStatus(pneusAviso, null, "");
  pneuEditor.classList.remove("hidden");
  marcarPneuAberto();
  pneuEditor.fotoEdicao = fotoDoPneu();
}

function fecharPneu() {
  pneuAberto = null;
  pneuEditor.classList.add("hidden");
  desarmarExcluirPneu();
  marcarPneuAberto();
}

// Tocar num pneu abre o formulário dele. Com outro pneu mexido e não salvo,
// pergunta antes se quer salvar.
pneusLista.addEventListener("click", (evento) => {
  const tile = evento.target.closest(".pneu-tile");
  if (!tile || veiculoOcupado || !veiculoCarregado) return;
  const posicao = tile.dataset.posicao;
  if (posicao === pneuAberto) return;
  antesDeSair(() => {
    abrirPneu(posicao);
    pneuEditor.scrollIntoView({ block: "nearest", behavior: "smooth" });
    focarCampo(pneuEditor.querySelector('[data-campo-pneu="marca"]'));
  });
});

async function gravarPneu(excluir) {
  if (veiculoOcupado || !pneuAberto) return;
  const posicao = pneuAberto;
  const dados = { acao: "pneu", posicao };
  camposDoEditor().forEach((c) => (dados[c.dataset.campoPneu] = excluir ? "" : c.value.trim()));
  veiculoOcupado = true;
  pneuEditor.querySelectorAll(".pneu-acoes button").forEach((b) => (b.disabled = true));
  mostrarStatusPneu("neutral", excluir ? "Excluindo..." : "Salvando...");
  try {
    const resposta = await pedirAoN8n("veiculo", dados);
    if (!resposta || !resposta.ok) {
      mostrarStatusPneu("error", (resposta && resposta.mensagem) || "Não foi possível salvar.");
      return;
    }
    pneusAtuais = resposta.pneus || pneusAtuais;
    if (resposta.veiculo !== undefined) veiculoAtual = resposta.veiculo;
    fecharPneu();
    mostrarStatusPneu(null, "");
    desenharPneus();
    desenharCustoKm();
    const mensagem = resposta.mensagem || (excluir ? "Pneu excluído." : "Pneu salvo.");
    mostrarVeiculoStatus(pneusAviso, "ok", `${posicao}: ${mensagem.charAt(0).toLowerCase()}${mensagem.slice(1)}`);
  } catch (err) {
    mostrarStatusPneu("error", "Não foi possível falar com o n8n.");
  } finally {
    veiculoOcupado = false;
    pneuEditor.querySelectorAll(".pneu-acoes button").forEach((b) => (b.disabled = false));
  }
}

pneuCancelar.addEventListener("click", () => {
  fecharPneu();
  mostrarStatusPneu(null, "");
});

pneuSalvar.addEventListener("click", () => {
  const vals = camposDoEditor().map((c) => c.value.trim());
  const p = pneusAtuais.find((x) => x.posicao === pneuAberto) || {};
  if (vals.every((v) => !v) && !p.salvo) {
    fecharPneu();
    return;
  }
  gravarPneu(false);
});

pneuExcluir.addEventListener("click", () => {
  if (!pneuExcluir.classList.contains("confirmando")) {
    pneuExcluir.classList.add("confirmando");
    pneuExcluir.textContent = "Confirmar exclusão";
    mostrarStatusPneu("error", "Apaga os dados deste pneu. Clique de novo para confirmar.");
    return;
  }
  gravarPneu(true);
});

pneuEditor.addEventListener("keydown", (evento) => {
  if (!evento.target.matches("input")) return;
  if (evento.key === "Enter") { evento.preventDefault(); pneuSalvar.click(); }
  if (evento.key === "Escape") { evento.preventDefault(); pneuCancelar.click(); }
});

// Clicar fora do "Confirmar exclusão" desarma.
document.addEventListener("click", (evento) => {
  if (pneuExcluir.classList.contains("confirmando") && evento.target !== pneuExcluir) {
    desarmarExcluirPneu();
    mostrarStatusPneu(null, "");
  }
});

pneuEditor.addEventListener("input", esquecerSaidaPendente);
desenharPneus();

// ----- Gasto de deslocamento (09/11/2026) -----
// Só mostra: o cálculo roda toda noite às 23h no fluxo "Veículo - Gasto do dia"
// (rota base -> clientes -> base; custo do km = litro ÷ consumo + pneus).
// O "App - Veículo" devolve o resumo do mês pedido (ação carregar, campo "mes").

const deslocMesNome = document.getElementById("veiculo-mes-nome");
const deslocTotal = document.getElementById("veiculo-desloc-total");
const deslocLista = document.getElementById("veiculo-desloc-lista");
const deslocMesSeguinte = document.getElementById("veiculo-mes-seguinte");
const custoKmValor = document.getElementById("veiculo-custo-km-valor");
const custoKmBarra = document.getElementById("veiculo-custo-km-barra");
const custoKmPartes = document.getElementById("veiculo-custo-km-partes");
const custoKmFalta = document.getElementById("veiculo-custo-km");
const pneusCustoQtd = document.getElementById("veiculo-pneus-qtd");
const pneusCustoKm = document.getElementById("veiculo-pneus-km");
const pneusCustoQtdValor = document.getElementById("veiculo-pneus-qtd-valor");
const pneusCustoKmValor = document.getElementById("veiculo-pneus-km-valor");
const pneusCustoConta = document.getElementById("veiculo-pneus-custo-conta");
const pneusCustoBloco = document.getElementById("veiculo-pneus-custo");
// Tocar no bloco Pneus leva para a aba Pneus.
const abrirAbaPneus = () => document.querySelector('.subtab[data-subpage="veic-pneus"]').click();
pneusCustoBloco.addEventListener("click", abrirAbaPneus);
pneusCustoBloco.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); abrirAbaPneus(); }
});
let deslocamentoAtual = null;
let deslocMes = "";

const mesAtualBR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7);
const nomeDoMes = (mes) => {
  const [a, m] = mes.split("-").map(Number);
  const nome = new Date(Date.UTC(a, m - 1, 15)).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
  return nome.charAt(0).toUpperCase() + nome.slice(1);
};
const somarMes = (mes, n) => {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 15));
  return d.toISOString().slice(0, 7);
};
const reais = (n) => (typeof n === "number" && isFinite(n)
  ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—");
const reaisKm = (n) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 3, maximumFractionDigits: 3 });
const kmTexto = (n) => `${(Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;

// Custo do km com o que está salvo hoje (o mesmo jeito do cálculo da noite).
// Cada parte vira um pedaço da barra e uma linha da legenda: um custo novo no
// futuro é só mais uma parte aqui (e no nó "Calcula" do fluxo).
function desenharCustoKm() {
  const consumo = veiculoAtual && veiculoAtual.consumo;
  const preco = veiculoAtual && veiculoAtual.precoLitro;
  const partes = [];
  if (consumo && preco) partes.push({ nome: "Combustível", valor: preco / consumo, cor: "combustivel" });
  const desg = (pneusAtuais || []).filter((p) => p.posicao !== "Estepe" && typeof p.desgaste === "number");
  if (desg.length) {
    partes.push({ nome: `Pneus (${desg.length})`, valor: desg.reduce((a, p) => a + p.desgaste, 0), cor: "pneu" });
  }
  const manutencao = veiculoAtual && veiculoAtual.manutencaoKm;
  if (typeof manutencao === "number" && manutencao > 0) partes.push({ nome: "Manutenção", valor: manutencao, cor: "manutencao" });
  const ipva = veiculoAtual && veiculoAtual.ipvaKm;
  if (typeof ipva === "number" && ipva > 0) partes.push({ nome: "IPVA", valor: ipva, cor: "ipva" });
  const seguro = veiculoAtual && veiculoAtual.seguroKm;
  if (typeof seguro === "number" && seguro > 0) partes.push({ nome: "Seguro", valor: seguro, cor: "seguro" });
  const total = partes.reduce((a, p) => a + p.valor, 0);
  // Bloco "Pneus" (só leitura): quantos pneus entram na conta e o desgaste somado por km.
  const somaPneus = desg.reduce((a, p) => a + p.desgaste, 0);
  pneusCustoQtd.textContent = desg.length ? String(desg.length) : "—";
  pneusCustoKm.textContent = desg.length ? reaisKm(somaPneus) : "—";
  pneusCustoQtdValor.classList.toggle("vazio", !desg.length);
  pneusCustoKmValor.classList.toggle("vazio", !desg.length);
  pneusCustoConta.innerHTML = desg.length
    ? `Soma do desgaste dos ${desg.length} pneus em uso = <strong>${reaisKm(somaPneus)} de pneus por km</strong>`
    : "Preencha o desgaste por km dos pneus na aba Pneus. O estepe não entra na conta.";
  custoKmValor.textContent = total > 0 ? reaisKm(total) : "—";
  custoKmBarra.classList.toggle("hidden", !(total > 0));
  custoKmBarra.innerHTML = total > 0
    ? partes.map((p) => `<span class="veiculo-barra-parte cor-${p.cor}" style="flex-grow: ${p.valor}"></span>`).join("") : "";
  custoKmPartes.innerHTML = partes.map((p) => `<li><span class="veiculo-legenda-cor cor-${p.cor}"></span>`
    + `<span class="veiculo-legenda-nome">${escapeHtml(p.nome)}</span><strong>${reaisKm(p.valor)}</strong></li>`).join("");
  const faltando = [];
  if (!consumo) faltando.push("o consumo");
  if (!preco) faltando.push("o preço do litro");
  custoKmFalta.textContent = faltando.length
    ? `Falta preencher ${faltando.join(" e ")} (no bloco Combustível) para o combustível entrar na conta.` : "";
}

function desenharDeslocamento() {
  const d = deslocamentoAtual;
  deslocMes = (d && d.mes) || deslocMes || mesAtualBR();
  deslocMesNome.textContent = nomeDoMes(deslocMes);
  deslocMesSeguinte.disabled = deslocMes >= mesAtualBR();
  desenharCustoKm();
  const itens = (d && d.itens) || [];
  if (!itens.length) {
    deslocTotal.innerHTML = "";
    deslocLista.innerHTML = `<p class="veiculo-vazio">Nenhum atendimento calculado neste mês.<br>`
      + `O cálculo roda toda noite às 23h, com os atendimentos iniciados no dia.</p>`;
    return;
  }
  deslocTotal.innerHTML = [
    ["Gasto no mês", reais(d.custo)],
    ["Rodados", kmTexto(d.km)],
    ["Atendimentos", String(d.atendimentos)],
  ].map(([rotulo, valor]) => `<div class="veiculo-mini"><span class="veiculo-mini-rotulo">${rotulo}</span>`
    + `<strong class="veiculo-mini-valor">${escapeHtml(valor)}</strong></div>`).join("");
  deslocLista.innerHTML = `<div class="vd-linha vd-cabeca" aria-hidden="true"><span class="vd-dia">Dia</span>`
    + `<span class="vd-quem">Chamado</span><span class="vd-km">Km</span><span class="vd-custo">Custo</span></div>`
    + itens.map((i) => {
      const dia = String(i.dia || "").split("-").reverse().slice(0, 2).join("/");
      const numero = i.numero ? `<span class="vd-num">#${escapeHtml(String(i.numero))}</span> ` : "";
      const tipo = i.tipo === "Orçamento" ? ' <span class="chamado-tipo-badge">Orçamento</span>' : "";
      const fim = i.motivo
        ? `<span class="vd-aviso">${escapeHtml(i.motivo)}</span>`
        : `<span class="vd-km">${kmTexto(i.km)}</span><span class="vd-custo">${reais(i.custo)}</span>`;
      return `<div class="vd-linha${i.motivo ? " com-aviso" : ""}"><span class="vd-dia">${dia}</span>`
        + `<span class="vd-quem">${numero}${escapeHtml(i.cliente || "")}${tipo}</span>${fim}</div>`;
    }).join("");
}

async function trocarMesDeslocamento(n) {
  if (veiculoOcupado) return;
  const alvo = somarMes(deslocMes || mesAtualBR(), n);
  if (alvo > mesAtualBR()) return;
  deslocMes = alvo;
  deslocMesNome.textContent = nomeDoMes(alvo);
  deslocMesSeguinte.disabled = alvo >= mesAtualBR();
  deslocTotal.innerHTML = "";
  deslocLista.innerHTML = '<p class="veiculo-vazio">Carregando...</p>';
  try {
    const dados = await pedirAoN8n("veiculo", { acao: "carregar", mes: alvo });
    if (!dados || !dados.ok) {
      deslocLista.innerHTML = `<p class="veiculo-vazio error">${escapeHtml((dados && dados.mensagem) || "Não foi possível carregar.")}</p>`;
      return;
    }
    deslocamentoAtual = dados.deslocamento || { mes: alvo, itens: [] };
    desenharDeslocamento();
  } catch (err) {
    deslocLista.innerHTML = '<p class="veiculo-vazio error">Não foi possível falar com o n8n.</p>';
  }
}

document.getElementById("veiculo-mes-anterior").addEventListener("click", () => trocarMesDeslocamento(-1));
deslocMesSeguinte.addEventListener("click", () => trocarMesDeslocamento(1));
desenharDeslocamento();

document.querySelector('.sidebar-item[data-page="veiculo"]').addEventListener("click", () => {
  carregarVeiculo();
  carregarLeitorPdf().catch(() => {});
});
desenharVeiculo();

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

// Abre um PDF do n8n numa aba nova pelo mesmo caminho (a janela é aberta já no toque, senão o bloqueador de
// pop-up barra). Usado pelo documento do Veículo (13/11/2026).
async function abrirPdfEmNovaAba(url) {
  const janela = window.open("", "_blank");
  if (!janela) { window.location.href = url; return; }
  try {
    const resposta = await fetch(url, { cache: "no-store" });
    if (!resposta.ok) throw new Error("HTTP " + resposta.status);
    const blobUrl = URL.createObjectURL(new Blob([await resposta.arrayBuffer()], { type: "application/pdf" }));
    janela.location.href = blobUrl;
    setTimeout(() => URL.revokeObjectURL(blobUrl), 120000);
  } catch (err) {
    janela.close();
    mostrarToast("Não consegui abrir o PDF agora.");
  }
}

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
  "recarregar-despesas", "recarregar-receitas", "recarregar-chamados", "agenda-atualizar", "usuarios-atualizar"];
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

// ----- Aviso de e-mail e telefone com jeito de errado -----

function pareceEmail(valor) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valor.trim());
}

function pareceTelefone(valor) {
  // Conta só o DDD + número: o "+55" que aparece na tela somaria dois dígitos
  // e deixaria passar um número curto demais.
  const local = parteLocalTelefone(valor);
  return local.length === 10 || local.length === 11;
}

// O que decide a regra é onde o campo está, não o que ele é.
function tipoDoCampo(campo) {
  if (campo.id === "emails" || campo.classList.contains("d-emails")) return "emails";
  if (campo.id === "whatsapp-cnpj" || campo.classList.contains("d-whatsapp-cnpj")) {
    return "telefone";
  }

  if (campo.classList.contains("canal-valor")) {
    if (campo.closest(".contato-emails")) return "email";
    if (campo.closest(".contato-whatsapps")) return "telefone";
  }

  return null;
}

function mostrarAvisoCampo(campo, mensagem) {
  let aviso = campo.nextElementSibling;
  if (!aviso || !aviso.classList.contains("campo-aviso")) {
    if (!mensagem) return;
    aviso = document.createElement("p");
    aviso.className = "campo-aviso";
    campo.insertAdjacentElement("afterend", aviso);
  }

  aviso.textContent = mensagem;
  aviso.classList.toggle("hidden", !mensagem);
}

// Avisa, não impede: pode existir um caso legítimo que a regra não prevê, e
// travar o cadastro por causa disso seria pior que o erro de digitação.
function conferirCampo(campo) {
  const tipo = tipoDoCampo(campo);
  if (!tipo) return;

  const valor = campo.value.trim();
  if (!valor) {
    mostrarAvisoCampo(campo, "");
    return;
  }

  if (tipo === "telefone") {
    mostrarAvisoCampo(campo, pareceTelefone(valor) ? "" : "Isso não parece um telefone.");
    return;
  }

  if (tipo === "email") {
    mostrarAvisoCampo(campo, pareceEmail(valor) ? "" : "Isso não parece um e-mail.");
    return;
  }

  // Campo de vários e-mails: aponto quais das partes não passaram.
  const partes = valor.split(/[,;]/).map((parte) => parte.trim()).filter(Boolean);
  const ruins = partes.filter((parte) => !pareceEmail(parte));
  mostrarAvisoCampo(
    campo,
    ruins.length === 0
      ? ""
      : `Não parece e-mail: ${ruins.join(", ")}`
  );
}

document.addEventListener("input", (event) => {
  const campo = event.target;
  if (!(campo instanceof HTMLInputElement)) return;
  if (tipoDoCampo(campo) !== "telefone") return;
  campo.value = formatarTelefone(campo.value);
});

// Um ouvinte só, no documento: os campos de contato nascem depois, clonados
// dos moldes, e assim não preciso ligar nada em cada um que aparece.
document.addEventListener(
  "focusout",
  (event) => {
    if (event.target instanceof HTMLInputElement) conferirCampo(event.target);
  },
  true
);

if ("serviceWorker" in navigator) {
  // Só avisa quando um service worker ATIVO é substituído por um novo
  // (atualização de verdade) — não na primeira vez que o app é aberto, que
  // também dispara este evento mas não deve interromper o que o usuário
  // está fazendo (ex: acabou de digitar a senha).
  let hadController = Boolean(navigator.serviceWorker.controller);

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // Antes recarregava sozinho, na hora -- se a atualização chegasse
    // enquanto alguém estava no meio de preencher algo, perdia sem nenhum
    // aviso (diferente de fechar a aba, que já avisa). Agora só mostra o
    // aviso; quem decide a hora de recarregar é a pessoa.
    if (hadController) {
      document.getElementById("atualizacao-disponivel").classList.remove("hidden");
    }
    hadController = true;
  });

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("service-worker.js")
      .then((registration) => registration.update())
      // Sem o .catch, falhar aqui (arquivo fora do ar, origem sem HTTPS) vira
      // promessa rejeitada sem dono. O app funciona sem service worker --
      // só perde o cache --, então não vale interromper nada por isso.
      .catch(() => {});
  });
}

// ----- Rótulo ligado ao campo (acessibilidade, auditoria de 13/11/2026) -----
//
// Nos moldes (endereço, contato, edição do cadastro, linhas do Financeiro) o
// rótulo vem logo antes do campo, mas sem "for", porque o mesmo molde se repete
// na tela e um id fixo se repetiria. Resultado: o leitor de tela não dizia o
// nome do campo, e tocar no rótulo não levava a ele. Aqui cada rótulo solto é
// ligado ao campo que vem logo depois dele, com um id próprio, inclusive nos
// blocos que nascem depois (clonados dos moldes).
// Caixinha de marcar, opção e arquivo ficam de fora: tocar no texto passaria a
// marcar/abrir, e isso mudaria o comportamento de hoje.
const CAMPO_ROTULAVEL = "input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]), select, textarea";
let rotulosLigados = 0;
function ligarRotulos(raiz) {
  raiz.querySelectorAll("label:not([for])").forEach((rotulo) => {
    const campo = rotulo.nextElementSibling;
    if (!campo || !campo.matches(CAMPO_ROTULAVEL) || rotulo.querySelector("input, select, textarea")) return;
    if (!campo.id) campo.id = `campo-rotulado-${++rotulosLigados}`;
    rotulo.htmlFor = campo.id;
  });
}
ligarRotulos(document);

// Botão de copiar no nome de um campo (documento, nomes, endereço do cliente) ou
// ao lado de cada WhatsApp/e-mail. Copia o que está escrito no campo (o de logo
// abaixo do nome, ou o da mesma linha); não destrava o cadastro, porque o toque
// para editar ignora botões (e botão dentro do rótulo não foca o campo).
document.addEventListener("click", (evento) => {
  const botao = evento.target.closest && evento.target.closest(".campo-copiar");
  if (!botao) return;
  const rotulo = botao.closest("label");
  const campo = rotulo ? rotulo.nextElementSibling : botao.parentElement.querySelector("input, textarea");
  const valor = campo && "value" in campo ? String(campo.value).trim() : "";
  if (valor) copiarTexto(valor, botao.dataset.aviso || "Copiado.");
});

new MutationObserver((mudancas) => {
  mudancas.forEach((m) => m.addedNodes.forEach((no) => {
    if (no.nodeType !== 1) return;
    ligarRotulos(no.matches("label") && no.parentElement ? no.parentElement : no);
  }));
}).observe(document.body, { childList: true, subtree: true });

// ----- Desfazer (↺) -----
//
// Pedido do dono (12/11/2026): em toda área onde se altera algum dado, um botão
// redondo de voltar que desfaz a última ação. Ele só aparece, e só funciona,
// enquanto algo está sendo editado.
// No mesmo dia ele pediu o botão DENTRO do bloco que está sendo alterado (não no
// campo, no bloco). Cada bloco mexido (moldura, cartão, formulário) ganha o seu
// botão no canto de cima à direita, que desfaz a última alteração daquele bloco.
// Num bloco comprido o botão acompanha a rolagem (fica preso no alto do bloco).
// É um só código, genérico: acompanha qualquer campo que a pessoa mexe (texto,
// lista, data, caixinha), em qualquer tela, sem ligar tela por tela.
// Uma "ação" é o que se digitou num campo de uma vez (até sair dele), ou cada
// escolha numa lista ou caixinha. Desfazer devolve o valor de antes e avisa a
// tela (input/change), como se a pessoa tivesse mudado de volta. Assim a
// detecção de "não salvo" e os campos que dependem dele acompanham.
// Uma ação deixa de valer quando o campo trava ou some (salvou ou cancelou)
// ou quando o bloco é salvo, cancelado ou excluído.
// Busca e filtro ficam de fora, porque não são dado. Senha também fica de fora.

// O bloco de um campo: a moldura/cartão/formulário mais perto dele.
// `.bloco-editavel` marca um bloco à mão quando a tela não usa as classes de sempre.
const SELETOR_BLOCO = ".bloco-editavel, .pneu, .local, .contato, .moldura-parte, .moldura, "
  + ".chamado-editar-box, .bloco-cartao, .cadastro, form, .card";
const blocoDoCampo = (el) => el.closest(SELETOR_BLOCO) || el.parentElement;

let pilhaDesfazer = []; // { el, antes, bloco } — a última no fim
const ultimoValor = new WeakMap(); // valor do campo quando a pessoa entrou nele
let campoDigitando = null; // campo com a ação aberta (ainda digitando nele)
let desfazendo = false;
const botoesDesfazer = new Map(); // bloco -> o botão dele

const lerCampo = (el) => (el.type === "checkbox" ? el.checked : el.value);

function campoDesfazivel(el) {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) return false;
  if (el instanceof HTMLInputElement && /^(file|password|search|hidden|button|submit|reset|image|range|color|radio)$/.test(el.type)) return false;
  const nome = `${el.id} ${typeof el.className === "string" ? el.className : ""} ${el.getAttribute("aria-label") || ""}`;
  if (/busca|filtro|buscar/i.test(nome)) return false;
  return !el.closest("dialog, [data-sem-desfazer]");
}

// Ainda dá para desfazer: o campo está na tela e liberado para edição.
const acaoValendo = (p) => p.el.isConnected && !p.el.disabled && !p.el.readOnly
  && p.el.getClientRects().length > 0;

function criarBotaoDesfazer() {
  const botao = document.createElement("button");
  botao.type = "button";
  botao.className = "botao-desfazer";
  botao.title = "Desfazer a última alteração deste bloco";
  botao.setAttribute("aria-label", "Desfazer a última alteração deste bloco");
  botao.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';
  return botao;
}

// Endereço e contato já têm o "Remover" no canto: o desfazer entra ao lado dele.
// Bloco com barra de ações (Salvar/Cancelar no alto): entra no fim da barra.
// Nos outros, fica no canto de cima à direita do bloco.
function porBotaoNoBloco(botao, bloco) {
  const canto = bloco.querySelector(":scope > .local-topo, :scope > .contato-topo");
  // No chamado (criar e balão) ele vai ao lado do botão de salvar, para não cair em cima dos campos.
  const barra = bloco.querySelector(":scope > .detalhe-acoes") || bloco.querySelector(".chamado-acoes-linha");
  if (canto) {
    botao.classList.add("na-barra");
    canto.prepend(botao);
  } else if (barra) {
    botao.classList.add("na-barra");
    barra.append(botao);
  } else {
    bloco.prepend(botao);
  }
}

let observadorDesfazer = null;
let conferenciaMarcada = false;
function atualizarBotaoDesfazer() {
  pilhaDesfazer = pilhaDesfazer.filter(acaoValendo);
  const blocos = new Set(pilhaDesfazer.map((p) => p.bloco));
  // Tira o botão dos blocos que não têm mais o que desfazer.
  botoesDesfazer.forEach((botao, bloco) => {
    if (blocos.has(bloco) && bloco.isConnected && botao.isConnected) return;
    botao.remove();
    botoesDesfazer.delete(bloco);
  });
  // Põe nos que têm (sem mexer em quem já tem: evita mexer na tela à toa).
  blocos.forEach((bloco) => {
    if (botoesDesfazer.has(bloco)) return;
    const botao = criarBotaoDesfazer();
    porBotaoNoBloco(botao, bloco);
    botoesDesfazer.set(bloco, botao);
  });
  // Só observa a tela (campo travando/sumindo) enquanto há o que desfazer.
  if (pilhaDesfazer.length && !observadorDesfazer) {
    observadorDesfazer = new MutationObserver(() => {
      if (conferenciaMarcada) return;
      conferenciaMarcada = true;
      requestAnimationFrame(() => { conferenciaMarcada = false; atualizarBotaoDesfazer(); });
    });
    observadorDesfazer.observe(document.body, {
      subtree: true, childList: true, attributes: true, attributeFilter: ["disabled", "readonly", "class", "hidden", "style"],
    });
  } else if (!pilhaDesfazer.length && observadorDesfazer) {
    observadorDesfazer.disconnect();
    observadorDesfazer = null;
  }
}

document.addEventListener("focusin", (evento) => {
  const el = evento.target;
  if (campoDesfazivel(el)) ultimoValor.set(el, lerCampo(el));
});

document.addEventListener("focusout", (evento) => {
  if (evento.target === campoDigitando) campoDigitando = null;
});

function registrarAlteracao(evento) {
  const el = evento.target;
  if (desfazendo || !campoDesfazivel(el)) return;
  const agora = lerCampo(el);
  if (el.type === "checkbox") {
    if (evento.type !== "change") return; // a caixinha dispara os dois: conta uma vez só
    pilhaDesfazer.push({ el, antes: !agora, bloco: blocoDoCampo(el) });
  } else if (campoDigitando === el && pilhaDesfazer.length && pilhaDesfazer[pilhaDesfazer.length - 1].el === el) {
    // Continua a mesma ação (ainda digitando no mesmo campo).
    // Se voltou ao que era antes, a ação deixa de existir.
    const topo = pilhaDesfazer[pilhaDesfazer.length - 1];
    if (topo.antes === agora) pilhaDesfazer.pop();
  } else {
    if (!ultimoValor.has(el)) return; // sem saber o valor de antes, não há como voltar
    const antes = ultimoValor.get(el);
    if (antes === agora) return;
    pilhaDesfazer.push({ el, antes, bloco: blocoDoCampo(el) });
    if (!(el instanceof HTMLSelectElement)) campoDigitando = el;
  }
  ultimoValor.set(el, agora);
  atualizarBotaoDesfazer();
}
document.addEventListener("input", registrarAlteracao);
document.addEventListener("change", registrarAlteracao);

// Salvar, cancelar, excluir ou fechar encerra a edição daquele bloco: o que foi
// alterado nele não é mais "a última ação" a desfazer.
const BOTAO_QUE_ENCERRA = /^\s*(salvar|cancelar|excluir|remover|fechar|descartar|confirmar|emitir|criar|cadastrar|gravar|enviar|concluir)/i;
function encerrarEdicaoDa(area) {
  if (!area) return;
  pilhaDesfazer = pilhaDesfazer.filter((p) => !area.contains(p.el));
  if (campoDigitando && area.contains(campoDigitando)) campoDigitando = null;
  atualizarBotaoDesfazer();
}
document.addEventListener("submit", (evento) => encerrarEdicaoDa(evento.target), true);
document.addEventListener("click", (evento) => {
  const botao = evento.target.closest && evento.target.closest("button");
  if (!botao || botao.classList.contains("botao-desfazer") || !pilhaDesfazer.length) return;
  if (botao.type === "submit" && botao.form) return; // o "submit" acima cuida
  // A pergunta "Salvar as alterações?" aperta o próprio botão do bloco depois.
  if (botao.closest("dialog")) return;
  const encerra = /\bacao-(salvar|cancelar|excluir|fechar)\b/.test(botao.className) || BOTAO_QUE_ENCERRA.test(botao.textContent || "");
  if (encerra) encerrarEdicaoDa(botao.closest(SELETOR_BLOCO) || botao.closest(".page") || document.body);
}, true);

// Tocar no botão não tira o foco do campo (no celular o teclado não fecha e
// abre) e não chega ao bloco (que, lendo, abriria a edição).
["pointerdown", "mousedown"].forEach((tipo) => document.addEventListener(tipo, (evento) => {
  if (evento.target.closest && evento.target.closest(".botao-desfazer")) evento.preventDefault();
}, true));

document.addEventListener("click", (evento) => {
  const botao = evento.target.closest && evento.target.closest(".botao-desfazer");
  if (!botao) return;
  evento.preventDefault();
  evento.stopPropagation();
  atualizarBotaoDesfazer();
  const bloco = [...botoesDesfazer.entries()].find(([, b]) => b === botao)?.[0];
  let indice = -1;
  for (let i = pilhaDesfazer.length - 1; i >= 0; i--) {
    if (pilhaDesfazer[i].bloco === bloco) { indice = i; break; }
  }
  if (indice < 0) return;
  const [acao] = pilhaDesfazer.splice(indice, 1);
  const el = acao.el;
  desfazendo = true;
  try {
    if (el.type === "checkbox") el.checked = acao.antes;
    else el.value = acao.antes;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  } finally {
    desfazendo = false;
  }
  ultimoValor.set(el, lerCampo(el));
  if (campoDigitando === el) campoDigitando = null;
  el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  el.classList.remove("campo-desfeito");
  void el.offsetWidth; // reinicia a piscada se desfizer o mesmo campo de novo
  el.classList.add("campo-desfeito");
  setTimeout(() => el.classList.remove("campo-desfeito"), 1000);
  atualizarBotaoDesfazer();
}, true);

// A senha de acesso única antiga podia ficar guardada no aparelho, em texto
// puro ("Lembrar neste aparelho"). Ela não vale mais nada: some daqui também.
try {
  localStorage.removeItem("senha_salva");
} catch (e) {
  /* sem acesso ao armazenamento: não há o que limpar */
}

// =====================================================================================================
// PAINEL DO INÍCIO E BUSCA RÁPIDA (rodada 2 do visual, 16/11/2026)
//
// Pedido do dono: "dá pra colocar mais coisa" no Início e "novas funções que ajudem". O que entrou:
//  - Painel do dia: quatro números-chave e cinco cartões (hoje na agenda, limite do MEI, contas a pagar,
//    faturamento por mês e últimas notas). Só LÊ o que o sistema já tem: nada aqui grava dado.
//  - Limite do MEI: a soma do ano de cada CNPJ vem do governo, pelo fluxo "App - Notas fiscais" (ação
//    "faturamento"; ver banco/nfse-local.js). A última resposta fica guardada no aparelho para o painel
//    abrir na hora, e é apagada ao sair.
//  - Busca rápida (Ctrl+K ou a lupa): cliente, chamado, nota, tela ou ação, de qualquer lugar. Escolher um
//    cliente mostra o que dá para fazer com ele (abrir cadastro, emitir nota, gerar documento, arquivos).
//  - Selos no menu: chamados de hoje (Agenda) e contas vencidas (Financeiro).
// Tudo o que navega faz o MESMO toque do menu e das abas (painelIr): "salvar antes de sair?" e o botão
// Voltar continuam valendo. Cada cartão só é redesenhado quando o conteúdo dele muda.
// =====================================================================================================

const CHAVE_PAINEL_FAT = "sr_painel_faturamento";
const PAINEL_VALIDADE_MS = 3 * 60 * 1000;
const PAINEL_MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const PAINEL_MESES_LONGOS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const PAINEL_IC = {
  agenda: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  medidor: '<path d="M4.5 16a8 8 0 1 1 15 0"/><path d="m12 13 3.5-4"/><circle cx="12" cy="13" r="1"/>',
  contas: '<path d="M4 7.5h14.5a1.5 1.5 0 0 1 1.5 1.5v9.5a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M4 7.5 15.5 4v3.5"/><path d="M15.5 13.75h1.5"/>',
  barras: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  nota: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  certo: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16 9.5"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  cliente: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.7-3.6 3.4-5.8 7-5.8s6.3 2.2 7 5.8"/>',
  chamado: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9 3h6v3H9z"/><path d="M9 11.5h6M9 15.5h4"/>',
  documento: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
  pasta: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  copiar: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  seta: '<path d="m9 6 6 6-6 6"/>',
  atualizar: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/>',
};
const painelSvg = (nome) => `<svg viewBox="0 0 24 24" aria-hidden="true">${PAINEL_IC[nome] || ""}</svg>`;

const painelInicio = {
  meiAberto: false, // o Limite do MEI começa fechado: abre pelo cartão "Cabe no MEI"
  dono: false,
  chamados: "", // "" = ainda carregando | "ok" | "erro"
  fat: null, // { ano, ambiente, emissores, quando }: a última soma do governo
  fatAviso: "",
  fatCarregando: false,
  fatMes: -1, // mês escolhido no gráfico (-1 = o mês de hoje)
  rec: null, // { ano, contas: { "CNPJ 1": [{ mes, valor, qtd, tipos: { notas|recibos|avulsos|outros: { valor, qtd } } }] } }: o que contou no Recebido no mês, ano todo (29/11/2026)
  fatTipos: [], // filtro do gráfico: [] = Tudo; senão os tipos marcados ("notas", "recibos", "avulsos"); só vale na memória (29/11/2026)
  recCarregando: false,
  recAviso: "",
  notas: null,
  notasAviso: "",
  despesas: null, // cópia própria enquanto o Financeiro não foi aberto (depois valem as listas dele)
  recebimentos: null,
  finAviso: "",
  finCarregando: false,
  carregadoEm: 0,
};

// Vai para uma tela (e uma aba dela) fazendo o mesmo toque do menu. Devolve false se a tela não abriu
// (parou na pergunta "salvar antes de sair?"): quem chamou não continua.
function painelIr(pagina, seletorAba) {
  const item = document.querySelector(`.sidebar-item[data-page="${pagina}"]`);
  const alvo = document.getElementById(`page-${pagina}`);
  if (!item || !alvo) return false;
  item.click();
  if (alvo.classList.contains("hidden")) return false;
  if (seletorAba) {
    const aba = document.querySelector(seletorAba);
    if (aba && !aba.classList.contains("active")) aba.click();
  }
  window.scrollTo({ top: 0 });
  return true;
}

function painelAcao(nome) {
  // Atalho de novo chamado abre só o formulário, sem a consulta (dono, 08/12/2026).
  if (nome === "novo-chamado") {
    if (painelIr("chamados", '#page-chamados .subtab[data-subpage="ch-criar"]')) document.getElementById("page-chamados").classList.add("so-criar");
  }
  else if (nome === "novo-cliente") painelIr("cadastro", '#page-cadastro .subtab[data-subpage="adicionar"]');
  else if (nome === "novo-documento") painelIr("documentos", '.subtab-doc[data-subdoc="pdfs"]');
  else if (nome === "emitir-nota" && painelIr("documentos", "#aba-doc-notas")) setTimeout(() => nfCampos.busca.focus(), 150);
}

// "há 5 min", "há 2 h", "em 14/11": de quando é a última leitura no governo.
function painelHa(iso) {
  const ms = Date.now() - new Date(iso).getTime();
  if (!iso || !isFinite(ms)) return "";
  const min = Math.floor(ms / 60000);
  if (min < 2) return "agora mesmo";
  if (min < 60) return `há ${min} min`;
  if (min < 24 * 60) return `há ${Math.floor(min / 60)} h`;
  return `em ${new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}`;
}

const painelNumero = (v) => Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const painelMilhar = (v) => (v >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k` : String(Math.round(v)));

// ---- de onde vêm os dados ----

async function painelCarregarFinanceiro() {
  if (financeiroCarregado || painelInicio.finCarregando) return;
  painelInicio.finCarregando = true;
  try {
    const [resDespesas, resReceber] = await Promise.all([pedirAoN8n("listar-despesas", {}), pedirAoN8n("listar-recebimentos", {})]);
    if (resDespesas && resDespesas.ok) {
      painelInicio.despesas = resDespesas.despesas || [];
      painelInicio.finAviso = "";
    } else painelInicio.finAviso = (resDespesas && resDespesas.mensagem) || "Não consegui carregar as contas.";
    if (resReceber && resReceber.ok) painelInicio.recebimentos = resReceber.recebimentos || [];
  } catch (err) {
    painelInicio.finAviso = "Sem conexão com o servidor para carregar as contas.";
  }
  painelInicio.finCarregando = false;
  painelDesenhar();
}

async function painelCarregarNotas() {
  try {
    const r = await pedirAoN8n("notas-fiscais", { acao: "listar" });
    if (r && r.ok) {
      painelInicio.notas = (r.notas || []).filter((n) => r.ambiente === "Testes" || n.ambiente !== "Testes");
      painelInicio.notasAviso = "";
    } else painelInicio.notasAviso = (r && r.mensagem) || "Não consegui carregar as notas.";
  } catch (err) {
    painelInicio.notasAviso = "Sem conexão com o servidor para carregar as notas.";
  }
  painelDesenhar();
}

// A soma do ano vem do governo (só leitura). "atualizar" pede uma leitura nova agora; sem ele, o serviço
// responde o que leu na última meia hora.
async function painelCarregarFaturamento(atualizar) {
  if (painelInicio.fatCarregando) return;
  painelInicio.fatCarregando = true;
  painelDesenhar();
  try {
    const r = await pedirAoN8n("notas-fiscais", { acao: "faturamento", ...(atualizar ? { atualizar: "1" } : {}) });
    if (r && r.ok && r.emissores) {
      painelInicio.fat = { ano: r.ano, ambiente: r.ambiente || "", emissores: r.emissores, quando: Date.now() };
      painelInicio.fatAviso = "";
      try {
        localStorage.setItem(CHAVE_PAINEL_FAT, JSON.stringify(painelInicio.fat));
      } catch (e) {
        /* sem onde guardar: só não abre na hora da próxima vez */
      }
    } else painelInicio.fatAviso = (r && r.mensagem) || "Não consegui somar o faturamento agora.";
  } catch (err) {
    painelInicio.fatAviso = "Sem conexão com o servidor para atualizar o faturamento.";
  }
  painelInicio.fatCarregando = false;
  painelDesenhar();
}

// Gráfico do Início (29/11/2026, dono): soma o mesmo que o cartão "Recebido no mês", mês a mês.
async function painelCarregarRecebido() {
  if (painelInicio.recCarregando) return;
  painelInicio.recCarregando = true;
  try {
    const r = await pedirAoN8n("cobrancas", { acao: "recebido-ano", ano: String(new Date().getFullYear()) });
    if (r && r.ok && r.contas) { painelInicio.rec = { ano: r.ano, contas: r.contas }; painelInicio.recAviso = ""; }
    else painelInicio.recAviso = (r && r.mensagem) || "Não consegui somar o recebido agora.";
  } catch (err) {
    painelInicio.recAviso = "Sem conexão com o servidor para somar o recebido.";
  }
  painelInicio.recCarregando = false;
  painelDesenhar();
}

function painelCarregar(forcar) {
  if (!painelInicio.dono) return;
  if (!forcar && Date.now() - painelInicio.carregadoEm < PAINEL_VALIDADE_MS) return;
  painelInicio.carregadoEm = Date.now();
  painelCarregarFinanceiro();
  painelCarregarNotas();
  painelCarregarFaturamento(false);
  painelCarregarRecebido();
}

// Chamado pelo carregarChamados quando a lista chega ("ok") ou quando não deu ("erro").
function painelChamadosChegaram(estado) {
  painelInicio.chamados = estado;
  painelDesenhar();
}

// Chamado pelo desenharInicio, quando a pessoa entra no sistema.
function painelIniciar(dono) {
  painelInicio.dono = dono;
  setTimeout(() => cobSinoVigiar(dono), 0); // depois: as variáveis das cobranças ficam mais abaixo no arquivo
  try {
    const guardado = JSON.parse(localStorage.getItem(CHAVE_PAINEL_FAT) || "null");
    if (dono && guardado && guardado.emissores) painelInicio.fat = guardado;
  } catch (e) {
    /* guardado ilegível: busca de novo */
  }
  painelDesenhar();
  painelCarregar(true);
}

// ---- contas feitas em cima dos dados ----

function painelDados() {
  const agora = agAgora();
  const hojeStr = agDataStr(agDia(agora));
  const diaDe = (c) => agDataStr(agDia(agDeIso(c.reservadoInicio)));
  const porHora = (a, b) => agDeIso(a.reservadoInicio) - agDeIso(b.reservadoInicio);
  const comData = chamadosComData.filter((c) => c.reservadoInicio && c.status !== "Cancelado");
  const emAndamento = atendimentosValidos();
  const idsEmAndamento = new Set(emAndamento.map((v) => v.chamadoId));
  const doDia = comData.filter((c) => diaDe(c) === hojeStr && !idsEmAndamento.has(c.id)).sort(porHora);
  const proximos = comData.filter((c) => diaDe(c) > hojeStr && c.status !== "Concluído").sort(porHora).slice(0, 3);
  const semData = chamadosSemData.filter((c) => c.status !== "Cancelado" && c.status !== "Concluído").length;

  // Contas: as listas do Financeiro quando ele já foi aberto (mais novas); senão, a cópia do painel.
  const listaDespesas = financeiroCarregado ? despesas : painelInicio.despesas;
  const listaReceber = financeiroCarregado ? recebimentos : painelInicio.recebimentos;
  let contas = null;
  if (listaDespesas) {
    const hoje = hojeISO();
    const limite = new Date();
    limite.setDate(limite.getDate() + 7);
    const em7 = `${limite.getFullYear()}-${String(limite.getMonth() + 1).padStart(2, "0")}-${String(limite.getDate()).padStart(2, "0")}`;
    const venc = (d) => String(d.vencimento).slice(0, 10);
    const soma = (lista) => lista.reduce((s, d) => s + Number(d.valor || 0), 0);
    const abertas = listaDespesas.filter((d) => d.status !== "Pago" && d.vencimento);
    const vencidas = abertas.filter((d) => venc(d) < hoje);
    const deHoje = abertas.filter((d) => venc(d) === hoje);
    const semana = abertas.filter((d) => venc(d) > hoje && venc(d) <= em7);
    const pendentes = (listaReceber || []).filter((r) => r.status === "Pendente");
    contas = {
      vencidas, deHoje, semana,
      totalVencidas: soma(vencidas), totalHoje: soma(deHoje), totalSemana: soma(semana),
      proximas: [...vencidas, ...deHoje, ...semana].sort((a, b) => venc(a).localeCompare(venc(b))).slice(0, 5),
      receber: { total: soma(pendentes), quantas: pendentes.length, atrasadas: pendentes.filter(receitaAtrasada).length },
    };
  }

  // Faturamento: soma dos CNPJs por mês e a conta do limite de cada um.
  let fat = null;
  if (painelInicio.fat && painelInicio.fat.emissores) {
    const ano = Number(painelInicio.fat.ano);
    const hoje = new Date();
    const mesAtual = hoje.getFullYear() === ano ? hoje.getMonth() : 11;
    const emissores = Object.entries(painelInicio.fat.emissores).map(([nome, e]) => {
      const porMes = Array.isArray(e.porMes) ? e.porMes : Array(12).fill(0);
      const total = Number(e.total || 0);
      const limite = Number(e.limite || 0);
      // Ritmo: média dos três últimos meses fechados. O mês de hoje conta como se fosse chegar nessa média.
      const fechados = porMes.slice(Math.max(0, mesAtual - 3), mesAtual);
      const media = fechados.length ? fechados.reduce((s, v) => s + v, 0) / fechados.length : 0;
      const projecao = total + Math.max(0, media - porMes[mesAtual]) + media * (11 - mesAtual);
      const usado = limite > 0 ? total / limite : 0;
      return {
        nome, total, limite, porMes, usado, media, projecao,
        notasPorMes: Array.isArray(e.notasPorMes) ? e.notasPorMes : Array(12).fill(0),
        notas: Number(e.notas || 0), canceladas: Number(e.canceladas || 0),
        sobra: limite - total, sincronizadoEm: e.sincronizadoEm || "", erro: e.erro || "",
        nivel: usado >= 0.9 ? "perigo" : usado >= 0.7 ? "aviso" : "ok",
      };
    });
    const totais = PAINEL_MESES.map((_, m) => emissores.reduce((s, e) => s + Number(e.porMes[m] || 0), 0));
    fat = { ano, mesAtual, emissores, totais, totalAno: totais.reduce((s, v) => s + v, 0), ambiente: painelInicio.fat.ambiente || "" };
  }

  // Gráfico: o que contou no Recebido no mês, por CNPJ (29/11/2026). O medidor do MEI continua só com as notas.
  let rec = null;
  if (painelInicio.rec && painelInicio.rec.contas) {
    const ano = Number(painelInicio.rec.ano);
    const hoje = new Date();
    const mesAtual = hoje.getFullYear() === ano ? hoje.getMonth() : 11;
    const emissores = ["CNPJ 1", "CNPJ 2"].map((nome) => {
      const porMes = Array(12).fill(0), notasPorMes = Array(12).fill(0), tipos = Array(12).fill(null);
      for (const x of painelInicio.rec.contas[nome] || []) { porMes[x.mes - 1] = Number(x.valor || 0); notasPorMes[x.mes - 1] = Number(x.qtd || 0); tipos[x.mes - 1] = x.tipos || null; }
      return { nome, porMes, notasPorMes, tipos };
    });
    // Antes do A receber existir (começou em nov/2026) não há recebido: esses meses mostram as notas, em barra clara.
    let primeiro = PAINEL_MESES.findIndex((_, m) => emissores.some((e) => e.porMes[m]));
    if (primeiro < 0) primeiro = mesAtual;
    const soNotas = Array(12).fill(false);
    if (fat && fat.ano === ano) {
      for (let m = 0; m < primeiro; m++) {
        emissores.forEach((e) => {
          const n = fat.emissores.find((x) => x.nome === e.nome);
          if (n) {
            e.porMes[m] = Number(n.porMes[m] || 0); e.notasPorMes[m] = Number(n.notasPorMes[m] || 0);
            e.tipos[m] = { notas: { valor: e.porMes[m], qtd: e.notasPorMes[m] } }; // meses sem A receber contam como Notas no filtro
          }
        });
        soNotas[m] = emissores.some((e) => e.porMes[m]);
      }
    }
    const totais = PAINEL_MESES.map((_, m) => emissores.reduce((s, e) => s + e.porMes[m], 0));
    rec = { ano, mesAtual, emissores, totais, soNotas, totalAno: totais.reduce((s, v) => s + v, 0) };
  }

  const notas = painelInicio.notas ? painelInicio.notas.filter((n) => n.status === "Emitida" || n.status === "Cancelada") : null;
  return { hojeStr, doDia, proximos, semData, emAndamento, contas, fat, rec, notas };
}

// Só mexe na tela quando o conteúdo do cartão mudou: redesenhar igual reiniciaria as animações à toa.
function painelPor(id, html) {
  const el = document.getElementById(id);
  if (!el || el.dataset.conteudo === html) return false;
  el.dataset.conteudo = html;
  el.innerHTML = html;
  return true;
}

const painelCab = (icone, titulo, extra) =>
  `<header class="painel-cab"><span class="painel-ic">${painelSvg(icone)}</span><h2>${escapeHtml(titulo)}</h2>${extra || ""}</header>`;
const painelLink = (texto, pagina, aba) =>
  `<button type="button" class="painel-link" data-ir="${pagina}"${aba ? ` data-aba="${escapeHtml(aba)}"` : ""}>${escapeHtml(texto)}${painelSvg("seta")}</button>`;
const painelEsqueleto = (linhas) => `<div class="painel-esqueleto">${'<span class="esqueleto"></span>'.repeat(linhas)}</div>`;
const painelVazio = (icone, texto, extra) => `<div class="painel-vazio">${painelSvg(icone)}<p>${escapeHtml(texto)}</p>${extra || ""}</div>`;

// ---- números-chave ----

function painelDesenharKpis(d) {
  const kpi = (k) => `<button type="button" class="kpi${k.abre ? " kpi-abre" : ""}" style="--cor: ${k.cor}" data-ir="${k.ir}"${k.aba ? ` data-aba="${escapeHtml(k.aba)}"` : ""}${k.abre ? ` aria-expanded="${painelInicio.meiAberto ? "true" : "false"}" aria-controls="painel-mei" title="${painelInicio.meiAberto ? "Esconder" : "Ver"} o limite do MEI"` : ""}>
      ${k.abre ? `<span class="kpi-seta" aria-hidden="true">${painelSvg("seta")}</span>` : ""}<span class="kpi-rotulo">${escapeHtml(k.rotulo)}</span>
      ${k.html ? k.html : k.carregando ? '<span class="esqueleto kpi-esqueleto"></span>'
    : `<strong class="kpi-valor"${k.contar !== undefined ? ` data-contar="${k.contar}"${k.moeda ? ' data-moeda="1"' : ""}` : ""}>${
      k.moeda && k.contar !== undefined ? `<span class="kpi-moeda">R$</span><span class="kpi-num">${escapeHtml(painelNumero(k.contar))}</span>` : `<span class="kpi-num">${escapeHtml(k.valor)}</span>`}</strong>`}
      ${k.html ? "" : `<span class="kpi-nota${k.classe ? " " + k.classe : ""}">${escapeHtml(k.nota || "")}</span>`}
    </button>`;

  const pendentesHoje = d.doDia.filter((c) => c.status !== "Concluído").length + d.emAndamento.length;
  const itens = [{
    rotulo: "Chamados hoje", cor: "34, 211, 238", ir: "agenda",
    carregando: !painelInicio.chamados, valor: painelInicio.chamados === "erro" ? "—" : String(pendentesHoje),
    contar: painelInicio.chamados === "ok" ? pendentesHoje : undefined,
    nota: painelInicio.chamados === "erro" ? "não carregou" : d.emAndamento.length ? `${d.emAndamento.length} em atendimento agora`
      : d.semData ? `${d.semData} aguardando data` : "nenhum aguardando data",
  }];

  if (painelInicio.dono) {
    const c = d.contas;
    const aPagar = c ? c.totalVencidas + c.totalHoje + c.totalSemana : 0;
    itens.push({
      // O número grande é o que precisa ser pago já: as vencidas mais as que vencem até daqui a 7 dias.
      rotulo: "Contas a pagar", cor: "52, 211, 153", ir: "financeiro", aba: '.subtab-fin[data-subfin="despesas"]',
      carregando: !c && !painelInicio.finAviso, valor: c ? dinheiro(aPagar) : "—", contar: c ? aPagar : undefined, moeda: true,
      nota: !c ? painelInicio.finAviso || "" : [
        c.vencidas.length ? `${c.vencidas.length} vencida${c.vencidas.length > 1 ? "s" : ""}` : "",
        c.deHoje.length + c.semana.length ? `${c.deHoje.length + c.semana.length} até 7 dias` : "",
      ].filter(Boolean).join(" · ") || "nada vencendo",
      classe: c && c.vencidas.length ? "kpi-perigo" : "",
    });

    const f = d.fat;
    const semFat = !f && !painelInicio.fatCarregando;
    const notasMes = f ? f.emissores.reduce((s, e) => s + Number(e.notasPorMes[f.mesAtual] || 0), 0) : 0;
    itens.push({
      rotulo: f ? `Faturado em ${PAINEL_MESES_LONGOS[f.mesAtual].toLowerCase()}` : "Faturado no mês", cor: "129, 140, 248",
      ir: "documentos", aba: "#aba-doc-notas",
      carregando: !f && painelInicio.fatCarregando, valor: f ? dinheiro(f.totais[f.mesAtual]) : "—",
      contar: f ? f.totais[f.mesAtual] : undefined, moeda: true,
      nota: f ? `${notasMes} nota${notasMes === 1 ? "" : "s"} emitida${notasMes === 1 ? "" : "s"}` : semFat ? "veja o cartão do MEI" : "",
    });
    const e1 = f && f.emissores[0];
    // Com os dois CNPJs, o mesmo cartão mostra quanto cabe em cada um, lado a lado (pedido do dono, 23/11/2026).
    // A cor do cartão é a do CNPJ mais apertado.
    const NIVEL_COR = { perigo: "229, 72, 77", aviso: "245, 166, 35" };
    const nivelClasse = (e) => (e.nivel === "perigo" ? "kpi-perigo" : e.nivel === "aviso" ? "kpi-aviso" : "");
    if (f && f.emissores.length > 1) {
      const pior = f.emissores.find((e) => e.nivel === "perigo") || f.emissores.find((e) => e.nivel === "aviso");
      itens.push({
        rotulo: "Cabe no MEI", cor: pior ? NIVEL_COR[pior.nivel] : "52, 211, 153", ir: "inicio", abre: true,
        html: `<span class="kpi-mei">${f.emissores.slice(0, 2).map((e) => {
          const sobra = Math.max(0, e.sobra);
          return `<span class="kpi-mei-col">
            <span class="kpi-mei-nome">${escapeHtml(e.nome)}</span>
            <strong class="kpi-valor" data-contar="${sobra}" data-moeda="1"><span class="kpi-moeda">R$</span><span class="kpi-num">${escapeHtml(painelNumero(sobra))}</span></strong>
            <span class="kpi-nota ${nivelClasse(e)}">${Math.round(e.usado * 100)}% do limite usado</span>
          </span>`;
        }).join("")}</span>`,
      });
    } else itens.push({
      rotulo: e1 ? `Cabe no MEI · ${e1.nome}` : "Cabe no MEI", cor: e1 && e1.nivel === "perigo" ? "229, 72, 77" : e1 && e1.nivel === "aviso" ? "245, 166, 35" : "52, 211, 153",
      ir: "inicio", abre: true,
      carregando: !f && painelInicio.fatCarregando, valor: e1 ? dinheiro(Math.max(0, e1.sobra)) : "—",
      contar: e1 ? Math.max(0, e1.sobra) : undefined, moeda: true,
      nota: e1 ? `${Math.round(e1.usado * 100)}% do limite usado` : semFat ? "veja o cartão do MEI" : "",
      classe: e1 && e1.nivel === "perigo" ? "kpi-perigo" : e1 && e1.nivel === "aviso" ? "kpi-aviso" : "",
    });
  }

  if (painelPor("painel-kpis", itens.map(kpi).join(""))) painelAnimarNumeros(document.getElementById("painel-kpis"));
}

// Os números sobem de zero até o valor (meio segundo). O texto final já está na tela antes: se o aparelho
// pediu menos movimento, ou a aba não está à vista, nada se mexe e o valor certo continua lá.
function painelAnimarNumeros(raiz) {
  if (document.visibilityState !== "visible" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  raiz.querySelectorAll("[data-contar]").forEach((el) => {
    const alvo = Number(el.dataset.contar);
    if (!isFinite(alvo) || alvo <= 0) return;
    const num = el.querySelector(".kpi-num");
    if (!num) return;
    const final = num.textContent;
    const moeda = el.dataset.moeda === "1";
    const inicio = performance.now();
    const passo = (agora) => {
      const p = Math.min(1, (agora - inicio) / 600);
      const v = alvo * (1 - Math.pow(1 - p, 3));
      num.textContent = p >= 1 ? final : moeda ? painelNumero(v) : String(Math.round(v));
      if (p < 1) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  });
}

// ---- hoje na agenda ----

function painelDesenharHoje(d) {
  let corpo;
  if (!painelInicio.chamados) corpo = painelEsqueleto(3);
  else if (painelInicio.chamados === "erro") corpo = painelVazio("agenda", "Não consegui carregar os chamados. O servidor está ligado?");
  else {
    const linhas = [];
    d.emAndamento.forEach((v) => {
      const c = chamadoPorId(v.chamadoId);
      if (!c) return;
      linhas.push(`<li class="hoje-item hoje-andamento" data-ir="atendimento" tabindex="0" role="button">
          <span class="hoje-hora">agora</span>
          <div class="hoje-texto"><strong>#${escapeHtml(String(c.numero))} ${escapeHtml(c.clienteNome || "Sem nome")}</strong>
            <span>Em atendimento há <span data-tempo-desde="${escapeHtml(v.inicioReal || "")}">${escapeHtml(tempoDecorrido(v.inicioReal))}</span></span></div>
          <span class="chamado-status-badge chamado-status-andamento">Em andamento</span>
        </li>`);
    });
    d.doDia.forEach((c) => {
      linhas.push(`<li class="hoje-item${c.status === "Concluído" ? " hoje-feito" : ""}" data-chamado="${escapeHtml(c.id)}" tabindex="0" role="button">
          <span class="hoje-hora">${escapeHtml(agHoraStr(agDeIso(c.reservadoInicio)))}</span>
          <div class="hoje-texto"><strong>#${escapeHtml(String(c.numero))} ${escapeHtml(c.clienteNome || "Sem nome")}</strong>
            <span>${escapeHtml(c.enderecoCopia || c.descricaoSolicitacao || "")}</span></div>
          <span class="chamado-status-badge ${statusClasseChamado(c.status)}">${escapeHtml(c.status)}</span>
          ${podeIniciarAtendimento(c) ? `<button type="button" class="hoje-iniciar" data-iniciar="${escapeHtml(c.id)}">▶ Iniciar</button>` : ""}
        </li>`);
    });
    corpo = linhas.length ? `<ul class="hoje-lista">${linhas.join("")}</ul>`
      : painelVazio("certo", "Nenhum chamado marcado para hoje.", '<button type="button" class="botao-secundario painel-vazio-botao" data-acao="novo-chamado">+ Novo chamado</button>');
    const rodape = [];
    if (d.proximos.length) {
      rodape.push(`<div class="hoje-proximos"><span class="painel-sub">Próximos</span>${d.proximos.map((c) => {
        const ini = agDeIso(c.reservadoInicio);
        return `<button type="button" class="hoje-prox" data-chamado="${escapeHtml(c.id)}"><b>${escapeHtml(agFmt(ini, { weekday: "short", day: "2-digit", month: "2-digit" }))} · ${escapeHtml(agHoraStr(ini))}</b> #${escapeHtml(String(c.numero))} ${escapeHtml(c.clienteNome || "Sem nome")}</button>`;
      }).join("")}</div>`);
    }
    if (d.semData) rodape.push(`<button type="button" class="painel-link painel-link-solto" data-ir="agenda">${d.semData} chamado${d.semData > 1 ? "s" : ""} aguardando data${painelSvg("seta")}</button>`);
    corpo += rodape.join("");
  }
  painelPor("painel-hoje", painelCab("agenda", "Hoje na agenda", painelLink("Ver agenda", "agenda")) + corpo);
}

// ---- limite do MEI ----

function painelTextoDoRitmo(e) {
  if (!(e.media > 0)) return "Ainda sem histórico para estimar o fim do ano.";
  const redondo = dinheiro(Math.round(e.projecao / 100) * 100).replace(/,00$/, "");
  if (e.projecao > e.limite) return `No ritmo dos últimos meses, fecha o ano em ≈ ${redondo}: acima do limite.`;
  if (e.projecao > e.limite * 0.9) return `No ritmo dos últimos meses, fecha o ano em ≈ ${redondo}: bem perto do limite.`;
  return `No ritmo dos últimos meses, fecha o ano em ≈ ${redondo}.`;
}

function painelDesenharMei(d) {
  const f = d.fat;
  let corpo;
  if (!f) {
    corpo = painelInicio.fatCarregando ? painelEsqueleto(3)
      : painelVazio("medidor", painelInicio.fatAviso || "Ainda não somei o faturamento do ano.",
        '<button type="button" class="botao-secundario painel-vazio-botao" data-fat-atualizar>Tentar agora</button>');
  } else {
    const C = 2 * Math.PI * 50;
    const selo = { ok: "dentro do limite", aviso: "atenção", perigo: "no limite" };
    corpo = '<div class="mei-itens">' + f.emissores.map((e) => {
      const pct = Math.round(e.usado * 100);
      return `<div class="mei-item mei-${e.nivel}">
          <svg class="mei-anel" viewBox="0 0 120 120" role="img" aria-label="${pct}% do limite usado">
            <circle class="mei-trilho" cx="60" cy="60" r="50"/>
            <circle class="mei-arco" cx="60" cy="60" r="50" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${(C * (1 - Math.min(1, e.usado))).toFixed(2)}" transform="rotate(-90 60 60)"/>
            <text x="60" y="60" class="mei-pct">${pct}%</text><text x="60" y="78" class="mei-pct-rotulo">usado</text>
          </svg>
          <div class="mei-dados">
            <div class="mei-nome">${escapeHtml(e.nome)}<span class="mei-selo">${selo[e.nivel]}</span></div>
            <div class="mei-usado"><strong>${escapeHtml(dinheiro(e.total))}</strong> de ${escapeHtml(dinheiro(e.limite).replace(/,00$/, ""))}</div>
            <div class="mei-cabe">${e.sobra >= 0 ? `Cabem <strong>${escapeHtml(dinheiro(e.sobra))}</strong> até dezembro` : `Passou <strong>${escapeHtml(dinheiro(-e.sobra))}</strong> do limite`}</div>
            <div class="mei-ritmo">${escapeHtml(painelTextoDoRitmo(e))}</div>
          </div>
        </div>`;
    }).join("") + "</div>";
    const notas = f.emissores.reduce((s, e) => s + e.notas, 0);
    const canceladas = f.emissores.reduce((s, e) => s + e.canceladas, 0);
    const quando = f.emissores.map((e) => e.sincronizadoEm).filter(Boolean).sort()[0] || "";
    const erro = painelInicio.fatAviso || (f.emissores.find((e) => e.erro) || {}).erro || "";
    corpo += `<footer class="painel-rodape">
        <span>${notas} nota${notas === 1 ? "" : "s"} em ${f.ano}${canceladas ? ` · ${canceladas} cancelada${canceladas > 1 ? "s" : ""} (não conta${canceladas > 1 ? "m" : ""})` : ""}${quando ? ` · lido no governo ${escapeHtml(painelHa(quando))}` : ""}${f.ambiente === "restrita" ? " · AMBIENTE DE TESTES" : ""}</span>
        <button type="button" class="painel-atualizar${painelInicio.fatCarregando ? " girando" : ""}" data-fat-atualizar title="Ler de novo no governo"${painelInicio.fatCarregando ? " disabled" : ""}>${painelSvg("atualizar")}Atualizar</button>
      </footer>${erro ? `<p class="painel-aviso">${escapeHtml(erro)}</p>` : ""}`;
  }
  painelPor("painel-mei", painelCab("medidor", "Limite do MEI", (f ? `<span class="painel-etiqueta">${f.ano}</span>` : "")
    + '<button type="button" class="painel-fechar" data-mei-fechar title="Esconder o limite do MEI" aria-label="Esconder o limite do MEI">×</button>') + corpo);
}

// ---- faturamento por mês ----

function painelDesenharFat(d) {
  // Desde 29/11/2026 (dono): soma o que conta no "Recebido no mês" (notas, recibos, avulsos e o que ele marcou que conta).
  const f = d.rec;
  let corpo;
  if (!f) corpo = painelInicio.recCarregando || !painelInicio.recAviso ? painelEsqueleto(4) : painelVazio("barras", painelInicio.recAviso);
  else {
    // Filtro (29/11/2026, dono): Tudo ou qualquer mistura de Notas / Recibos / Avulsos; a cor por CNPJ continua.
    const tipos = painelInicio.fatTipos;
    const parte = (e, m) => {
      if (!tipos.length) return { valor: e.porMes[m], qtd: e.notasPorMes[m] };
      const t = (e.tipos && e.tipos[m]) || {};
      return tipos.reduce((a, k) => ({ valor: a.valor + Number((t[k] && t[k].valor) || 0), qtd: a.qtd + Number((t[k] && t[k].qtd) || 0) }), { valor: 0, qtd: 0 });
    };
    const val = f.emissores.map((e) => PAINEL_MESES.map((_, m) => parte(e, m)));
    const totais = PAINEL_MESES.map((_, m) => val.reduce((s, v) => s + v[m].valor, 0));
    const totalAno = totais.reduce((s, v) => s + v, 0);
    const maior = Math.max(...totais, 1);
    const sel = painelInicio.fatMes >= 0 ? painelInicio.fatMes : f.mesAtual;
    const colunas = totais.map((total, m) => `<button type="button" class="fat-col${f.soNotas[m] ? " fat-so-notas" : ""}${m === f.mesAtual ? " fat-atual" : ""}${m === sel ? " fat-sel" : ""}${m > f.mesAtual ? " fat-futuro" : ""}" data-fat-mes="${m}" aria-label="${PAINEL_MESES_LONGOS[m]}: ${escapeHtml(dinheiro(total))}">
          <span class="fat-area"><span class="fat-valor">${total ? escapeHtml(painelMilhar(total)) : ""}</span><span class="fat-pilha" style="height: ${total ? Math.max(3, (total / maior) * 86).toFixed(1) : 0}%">${
  f.emissores.map((e, i) => (val[i][m].valor ? `<i class="fat-b${i + 1}" style="flex-grow: ${val[i][m].valor}"></i>` : "")).join("")}</span></span>
          <span class="fat-mes">${PAINEL_MESES[m]}</span>
        </button>`).join("");
    const palavra = f.soNotas[sel] ? ["nota", "notas"] : ["recebimento", "recebimentos"];
    const partes = f.emissores.map((e, i) => ({ e, v: val[i][sel] })).filter((x) => x.v.valor).map((x) => `${x.e.nome} ${dinheiro(x.v.valor)} (${x.v.qtd} ${palavra[x.v.qtd === 1 ? 0 : 1]})`);
    if (f.soNotas[sel] && totais[sel]) partes.push("antes do A receber: só notas");
    const mesesContados = f.mesAtual + 1;
    const mostraClaro = f.soNotas.some((v, m) => v && totais[m]);
    const chips = [["todos", "Tudo"], ["notas", "Notas"], ["recibos", "Recibos"], ["avulsos", "Avulsos"]].map(([k, nome]) => {
      const on = k === "todos" ? !tipos.length : tipos.includes(k);
      return `<button type="button" class="fat-filtro${on ? " ativo" : ""}" data-fat-tipo="${k}" aria-pressed="${on}">${nome}</button>`;
    }).join("");
    corpo = `<div class="fat-filtros" role="group" aria-label="Filtrar por tipo de recebimento">${chips}</div>
      <div class="fat-barras">${colunas}</div>
      <p class="fat-detalhe"><strong>${PAINEL_MESES_LONGOS[sel]}: ${escapeHtml(dinheiro(totais[sel]))}</strong>${partes.length ? ` · ${escapeHtml(partes.join(" · "))}` : sel > f.mesAtual ? " · ainda não chegou" : " · nada recebido"}</p>
      <footer class="painel-rodape"><span class="fat-legenda">${f.emissores.map((e, i) => `<i class="fat-b${i + 1}"></i>${escapeHtml(e.nome)}`).join("")}${mostraClaro ? '<span class="fat-claro">barra clara = só notas (antes do A receber)</span>' : ""}</span>
        <span>Total de ${f.ano}: <strong>${escapeHtml(dinheiro(totalAno))}</strong> · média de ${escapeHtml(dinheiro(totalAno / mesesContados))} por mês</span></footer>`;
  }
  painelPor("painel-fat", painelCab("barras", "Faturamento por mês", f ? '<span class="painel-etiqueta">recebido no mês</span>' : "") + corpo);
}

// ---- contas a pagar ----

function painelDesenharContas(d) {
  const c = d.contas;
  let corpo;
  if (!c) corpo = painelInicio.finAviso ? painelVazio("contas", painelInicio.finAviso) : painelEsqueleto(3);
  else {
    const num = (n, rotulo, total, classe) => `<div class="contas-num${classe && n ? " " + classe : ""}"><strong>${n}</strong><span>${rotulo}</span><small>${n ? escapeHtml(dinheiro(total)) : "—"}</small></div>`;
    corpo = `<div class="contas-resumo">${num(c.vencidas.length, c.vencidas.length === 1 ? "vencida" : "vencidas", c.totalVencidas, "contas-perigo")}${
      num(c.deHoje.length, "vence hoje", c.totalHoje, "contas-aviso")}${num(c.semana.length, "em 7 dias", c.totalSemana, "")}</div>`;
    const hoje = hojeISO();
    corpo += c.proximas.length
      ? `<ul class="contas-lista">${c.proximas.map((x) => {
        const v = String(x.vencimento).slice(0, 10);
        return `<li><span class="contas-data${v < hoje ? " contas-vencida" : v === hoje ? " contas-hoje" : ""}">${escapeHtml(dataBonita(v).slice(0, 5))}</span><span class="contas-desc">${escapeHtml(x.descricao || "Conta sem descrição")}</span><strong>${escapeHtml(dinheiro(x.valor))}</strong></li>`;
      }).join("")}</ul>`
      : painelVazio("certo", "Nada vencido nem vencendo nos próximos 7 dias.");
    if (c.receber.quantas) {
      corpo += `<p class="contas-receber">A receber: <strong>${escapeHtml(dinheiro(c.receber.total))}</strong> em ${c.receber.quantas} conta${c.receber.quantas > 1 ? "s" : ""}${
        c.receber.atrasadas ? ` · <span class="contas-atraso">${c.receber.atrasadas} atrasada${c.receber.atrasadas > 1 ? "s" : ""}</span>` : ""}</p>`;
    }
  }
  painelPor("painel-contas", painelCab("contas", "Contas a pagar", painelLink("Ver contas", "financeiro", '.subtab-fin[data-subfin="despesas"]')) + corpo);
}

// ---- últimas notas ----

function painelDesenharNotas(d) {
  let corpo;
  if (!d.notas) corpo = painelInicio.notasAviso ? painelVazio("nota", painelInicio.notasAviso) : painelEsqueleto(3);
  else if (!d.notas.length) corpo = painelVazio("nota", "Nenhuma nota emitida pelo sistema ainda.", '<button type="button" class="botao-secundario painel-vazio-botao" data-acao="emitir-nota">Emitir a primeira</button>');
  else {
    corpo = `<ul class="pn-lista">${d.notas.slice(0, 5).map((n) => {
      const cancelada = n.status === "Cancelada";
      const pdf = n.pdf && n.pdf.url ? n.pdf.url : "";
      return `<li class="pn-item${cancelada ? " pn-cancelada" : ""}">
          <span class="pn-num">nº ${escapeHtml(String(n.numeroNota || "?"))}</span>
          <span class="pn-quem"><b>${escapeHtml(n.tomadorNome || "Sem nome")}</b><small>${escapeHtml([nfData(n.competencia), n.emissor].filter(Boolean).join(" · "))}</small></span>
          ${cancelada ? `<span class="nf-selo nf-selo-cancelada">${NF_ICONE_CANCELADA}Cancelada</span>` : ""}
          <strong class="pn-valor">${escapeHtml(nfReais(Number(n.valor || 0)))}</strong>
          ${pdf ? `<button type="button" class="pn-pdf" data-pdf="${escapeHtml(pdf)}" title="Ver o PDF da nota">PDF</button>` : ""}
        </li>`;
    }).join("")}</ul>`;
  }
  painelPor("painel-notas", painelCab("nota", "Últimas notas fiscais", painelLink("Ver notas", "documentos", "#aba-doc-notas")) + corpo);
}

// ---- selos do menu ----

function painelSelosDoMenu(d) {
  const selo = (id, n) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = n ? String(n) : "";
    el.classList.toggle("hidden", !n);
  };
  selo("menu-agenda-contagem", painelInicio.chamados === "ok" ? d.doDia.filter((c) => c.status !== "Concluído").length : 0);
  selo("menu-financeiro-contagem", d.contas ? d.contas.vencidas.length : 0);
}

function painelDesenhar() {
  if (!document.getElementById("painel-kpis")) return;
  const dono = painelInicio.dono;
  document.querySelectorAll("#page-inicio [data-so-dono]").forEach((b) => b.classList.toggle("hidden", !dono));
  // Quem não tem acesso total não recebe os cartões de dinheiro e de notas (o servidor também não entrega).
  ["painel-contas", "painel-fat", "painel-notas"].forEach((id) => document.getElementById(id).classList.toggle("hidden", !dono));
  // O Limite do MEI só aparece quando o dono toca no cartão "Cabe no MEI".
  document.getElementById("painel-mei").classList.toggle("hidden", !dono || !painelInicio.meiAberto);
  const d = painelDados();
  painelDesenharKpis(d);
  painelDesenharHoje(d);
  if (dono) {
    painelDesenharMei(d);
    painelDesenharContas(d);
    painelDesenharFat(d);
    painelDesenharNotas(d);
  }
  painelSelosDoMenu(d);
}

// ---- toques dentro do Início ----

const paginaInicio = document.getElementById("page-inicio");

function painelAbrirChamado(id) {
  const c = chamadoPorId(id);
  if (!c) return;
  if (painelIr("agenda")) agendaPularPara(c);
}

paginaInicio.addEventListener("click", (evento) => {
  const alvo = (seletor) => evento.target.closest && evento.target.closest(seletor);
  const iniciar = alvo("[data-iniciar]");
  if (iniciar) {
    const c = chamadoPorId(iniciar.dataset.iniciar);
    if (c) iniciarAtendimento(c);
    return;
  }
  const pdf = alvo("[data-pdf]");
  if (pdf) return void abrirPdfEmNovaAba(pdf.dataset.pdf);
  if (alvo("[data-fat-atualizar]")) { painelCarregarRecebido(); return void painelCarregarFaturamento(true); }
  const tipoFat = alvo("[data-fat-tipo]");
  if (tipoFat) {
    // "Tudo" limpa; os outros ligam/desligam cada um; os três ligados (ou nenhum) = Tudo (29/11/2026).
    const k = tipoFat.dataset.fatTipo;
    let t = k === "todos" ? [] : painelInicio.fatTipos.includes(k) ? painelInicio.fatTipos.filter((x) => x !== k) : [...painelInicio.fatTipos, k];
    // Os três juntos só viram "Tudo" quando o ano não tem "outros" (transferência que contou, lançado à mão); senão o
    // "Tudo" somaria mais do que os três marcados (30/11/2026).
    const temOutros = JSON.stringify((painelInicio.rec && painelInicio.rec.contas) || []).includes('"outros":');
    if (t.length >= 3 && !temOutros) t = [];
    painelInicio.fatTipos = t;
    return void painelDesenhar();
  }
  const mes = alvo("[data-fat-mes]");
  if (mes) {
    painelInicio.fatMes = Number(mes.dataset.fatMes);
    return void painelDesenhar();
  }
  const acao = alvo("[data-acao]");
  if (acao) return void painelAcao(acao.dataset.acao);
  const chamado = alvo("[data-chamado]");
  if (chamado) return void painelAbrirChamado(chamado.dataset.chamado);
  const ir = alvo("[data-ir]");
  if (alvo("[data-mei-fechar]")) return void painelAlternarMei(false);
  if (ir && ir.dataset.ir !== "inicio") painelIr(ir.dataset.ir, ir.dataset.aba || "");
  else if (ir) painelAlternarMei(!painelInicio.meiAberto);
});

// "Cabe no MEI" abre e fecha o Limite do MEI logo abaixo dos números-chave (pedido do dono, 23/11/2026).
function painelAlternarMei(abrir) {
  painelInicio.meiAberto = abrir;
  // Sem redesenhar o painel todo: os números de cima não podem "contar de novo" a cada toque.
  document.getElementById("painel-mei").classList.toggle("hidden", !abrir || !painelInicio.dono);
  document.querySelectorAll("#painel-kpis .kpi-abre").forEach((k) => {
    k.setAttribute("aria-expanded", abrir ? "true" : "false");
    k.title = (abrir ? "Esconder" : "Ver") + " o limite do MEI";
  });
  if (abrir) document.getElementById("painel-mei").scrollIntoView({ behavior: "smooth", block: "nearest" });
  else { const k = document.querySelector("#painel-kpis .kpi-abre"); if (k) k.focus({ preventScroll: true }); }
}

// Linha da lista de hoje também abre pelo teclado (Enter), como um botão.
paginaInicio.addEventListener("keydown", (evento) => {
  if (evento.key !== "Enter" || !evento.target.matches || !evento.target.matches(".hoje-item")) return;
  evento.target.click();
});

// Voltar ao Início redesenha (o relógio andou) e busca de novo se o que está na tela já tem alguns minutos.
document.querySelector('.sidebar-item[data-page="inicio"]').addEventListener("click", () => {
  painelDesenhar();
  painelCarregar(false);
});

// Luz que acompanha o mouse nos cartões (só em computador): dá a sensação de que o cartão "responde".
if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
  paginaInicio.addEventListener("pointermove", (evento) => {
    const cartao = evento.target.closest && evento.target.closest(".kpi, .painel-cartao, .inicio-atalho, .painel-acao");
    if (!cartao) return;
    const r = cartao.getBoundingClientRect();
    cartao.style.setProperty("--mx", `${Math.round(evento.clientX - r.left)}px`);
    cartao.style.setProperty("--my", `${Math.round(evento.clientY - r.top)}px`);
  });
}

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

// =====================================================================================================
// COBRANÇAS PELO ASAAS (20/11/2026): boleto junto com a nota, as duas contas do Asaas somadas como uma só, o que
// precisa de você, o total a receber por dia/semana/mês e a baixa sozinha quando o dinheiro entra.
// Fluxos "App - Cobrancas" (webhook cobrancas) e "Cobrancas - Sincronizar" (de 30 em 30 min). As regras ficam no
// banco (banco/cobrancas.sql): aqui o app só mostra e pede.
// =====================================================================================================

function cobEsc(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// --- Datas: iguais às do banco (fim de semana e feriados nacionais/bancários e de Joinville não são dia útil). ---
function cobIso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function cobData(iso) {
  const [a, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(a, m - 1, d, 12);
}
function cobSomaDias(iso, n) {
  const d = cobData(iso);
  d.setDate(d.getDate() + n);
  return cobIso(d);
}
function cobMaisMeses(iso, n) {
  const d = cobData(iso);
  const alvo = new Date(d.getFullYear(), d.getMonth() + n, 1, 12);
  alvo.setDate(Math.min(d.getDate(), new Date(alvo.getFullYear(), alvo.getMonth() + 1, 0).getDate()));
  return cobIso(alvo);
}
function cobPascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}
function cobFeriado(iso) {
  if (["01-01", "03-09", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"].includes(iso.slice(5, 10))) return true;
  const p = cobPascoa(Number(iso.slice(0, 4)));
  return [-48, -47, -2, 60].some((n) => cobSomaDias(p, n) === iso);
}
function cobDiaUtil(iso) {
  let d = iso;
  for (let i = 0; i < 15; i++) {
    const dia = cobData(d).getDay();
    if (dia !== 0 && dia !== 6 && !cobFeriado(d)) return d;
    d = cobSomaDias(d, 1);
  }
  return d;
}
const COB_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
function cobDiaCurto(iso) {
  return `${COB_SEMANA[cobData(iso).getDay()]}, ${dataBonita(iso).slice(0, 5)}`;
}
function cobDias(de, ate) {
  return Math.round((cobData(ate) - cobData(de)) / 86400000);
}
// Parcelas em centavos: as primeiras arredondadas e a última com a sobra (a soma bate sempre).
function cobParcelas(total, n) {
  const c = Math.round(total * 100), base = Math.floor(c / n), v = [];
  for (let i = 0; i < n; i++) v.push((i === n - 1 ? c - base * (n - 1) : base) / 100);
  return v;
}
// Quanto um boleto vencido vale hoje: multa de 2% + juros de 1% ao mês, proporcional aos dias (conta do Asaas).
function cobValorHoje(x) {
  const dias = Math.max(0, cobDias(x.vencimento, hojeISO()));
  const v = Number(x.valor || 0);
  return dias ? Math.round((v + v * 0.02 + (v * 0.01 * dias) / 30) * 100) / 100 : v;
}
const COB_TEL = "(47) 99208-1047";

// --- Situação de cada cobrança ---
function cobTemBoleto(x) { return Boolean(x.asaasId) || x.asaasStatus === "CRIANDO" || x.asaasStatus === "ERRO"; }
function cobAberta(x) { return (x.status || "Pendente") === "Pendente"; }
// Sem previsão = em aberto sem boleto com vencimento. Desde 25/11/2026 ficam só no "Tudo a receber" (linha que abre a lista).
function cobSemPrevisao(x) { return cobAberta(x) && !(x.asaasId && x.vencimento); }
function cobVencida(x) { return cobAberta(x) && Boolean(x.asaasId) && Boolean(x.vencimento) && x.vencimento < hojeISO(); }
// Boleto pagável até 30 dias depois do vencimento; depois disso está expirado (28/11/2026).
function cobExpirado(x) { return cobVencida(x) && cobDias(x.vencimento, hojeISO()) > 30; }
// O que entra de fato: vencido (ainda pagável) já com multa e juros de hoje; o resto, o valor da conta.
function cobValorAReceber(x) { return cobVencida(x) && !cobExpirado(x) ? cobValorHoje(x) : Number(x.valor || 0); }
function cobSoma(lista, f) { return lista.reduce((s, x) => s + Number((f ? f(x) : x.valor) || 0), 0); }
function cobPlural(n, um, varios) { return `${n} ${n === 1 ? um : varios}`; }
function cobSituacao(x) {
  if (x.status === "Recebido") {
    const como = x.baixaPor === "manual" ? " · por fora" : x.baixaPor === "conciliacao" ? " · entrada no Asaas" : "";
    return { texto: `Pago ${dataBonita(x.dataRecebimento).slice(0, 5)}${como}`, classe: "ok" };
  }
  if (x.status === "Cancelado") return { texto: "Cancelado", classe: "neutro" };
  if (x.asaasStatus === "ERRO") return { texto: "Não foi criado", classe: "erro" };
  if (x.asaasStatus === "CRIANDO") return { texto: "Criando…", classe: "neutro" };
  if (!cobTemBoleto(x)) return x.vencimento ? { texto: `Previsto ${dataBonita(x.vencimento).slice(0, 5)}`, classe: "aviso" } : { texto: "Sem previsão", classe: "aviso" };
  if (cobExpirado(x)) return { texto: `Expirado (venceu há ${cobPlural(cobDias(x.vencimento, hojeISO()), "dia", "dias")})`, classe: "erro" };
  if (cobVencida(x)) {
    const d = cobDias(x.vencimento, hojeISO());
    return { texto: `Vencido há ${cobPlural(d, "dia", "dias")}`, classe: "erro" };
  }
  if (x.vistoEm) return { texto: `Visto ${dataBonita(String(x.vistoEm).slice(0, 10)).slice(0, 5)}`, classe: "visto" };
  if (x.lembrete) return { texto: "Lembrete enviado", classe: "info" };
  return { texto: "Aguardando", classe: "info" };
}
// A descrição guardada já traz "NFS-e nº", "Recibo ·" e a parcela: aqui sai só o serviço (sem repetir o que a linha mostra).
function cobDescricaoCurta(x) {
  return String(x.descricao || "").replace(/^NFS-e nº \S+( · )?/, "").replace(/^Recibo · /, "").replace(/ · parcela \d+ de \d+$/, "").trim();
}
function cobOrigemTexto(x) {
  if (x.notaNumero) return `NFS-e nº ${x.notaNumero}`;
  const deFora = x.arquivoId && x.origem === "nota" ? /^NFS-e nº (\S+)/.exec(x.descricao || "") : null; // NFS-e adicionada de fora
  if (deFora) return `NFS-e nº ${deFora[1]}`;
  if (x.origem === "recibo") return "Recibo";
  if (x.origem === "asaas") return "Feito no Asaas";
  if (x.origem === "avulsa") return "Boleto avulso";
  if (x.origem === "pix-avulso") return "Serviço avulso (PIX)";
  if (x.origem === "transferencia") return "Transferência minha";
  if (x.origem === "entrada-anotada") return "Entrada anotada";
  return x.origem === "nota" ? "Nota" : "Lançada à mão";
}

// --- Elementos ---
function cobEl(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto != null) e.textContent = texto;
  return e;
}
function cobBotao(rotulo, aoClicar, classe = "botao-secundario") {
  const b = cobEl("button", classe, rotulo);
  b.type = "button";
  b.addEventListener("click", (ev) => { ev.stopPropagation(); aoClicar(b); });
  return b;
}

const cobEls = {
  status: document.getElementById("cob-status"),
  conteudo: document.getElementById("cob-conteudo"),
  asaas: document.getElementById("cob-asaas"),
  fila: document.getElementById("cob-fila"),
  pagos: document.getElementById("cob-pagos"),
  periodo: document.getElementById("cob-periodo"),
  lista: document.getElementById("cob-lista-bloco"),
  anotadas: document.getElementById("cob-anotadas"),
  expirados: document.getElementById("cob-expirados"),
};
let cobDados = null;
let cobPedido = null;
let cobUltimaSinc = 0;
let cobPeriodo = "dia";
let cobFiltro = { status: "abertas", cnpj: "", busca: "" };
let cobFilaTudo = false;

function cobMostrarStatus(texto, tipo) {
  cobEls.status.textContent = texto || "";
  cobEls.status.className = "doc-hint" + (tipo ? " " + tipo : "");
}

let cobDeNovo = false;
async function cobCarregar({ sincronizar = true } = {}) {
  if (cobPedido) { cobDeNovo = true; return cobPedido; }
  cobPedido = (async () => {
    if (!cobDados) cobMostrarStatus("Carregando as cobranças...");
    try {
      const r = await pedirAoN8n("cobrancas", { acao: "painel" });
      if (!r || !r.ok) {
        cobMostrarStatus((r && r.mensagem) || "Não consegui carregar as cobranças agora.", "error");
        return null;
      }
      cobDados = r;
      cobDesenhar();
      // Confere com o Asaas em segundo plano se a última conferência tem mais de 5 minutos.
      const ultima = r.sinc && r.sinc.quando ? new Date(r.sinc.quando).getTime() : 0;
      if (sincronizar && Date.now() - ultima > 5 * 60000 && Date.now() - cobUltimaSinc > 60000) cobSincronizar(false);
      return r;
    } catch (err) {
      cobMostrarStatus("Não consegui falar com o servidor para ver as cobranças.", "error");
      return null;
    } finally {
      cobPedido = null;
      if (cobDeNovo) { cobDeNovo = false; cobCarregar({ sincronizar: false }).catch(() => {}); }
    }
  })();
  return cobPedido;
}

// Botão "Atualizar" do Início e do Financeiro (pedido do dono, 22/11/2026): confere com o Asaas agora (saldos,
// pagamentos, entradas de PIX), espera essa conferência terminar e recarrega todos os números das duas telas.
// A conferência automática de 30 em 30 minutos continua a mesma.
let atualizandoTudo = false;
async function atualizarTudo() {
  if (atualizandoTudo) return;
  atualizandoTudo = true;
  const botoes = [...document.querySelectorAll(".botao-atualizar-tudo")];
  botoes.forEach((b) => { b.disabled = true; b.classList.add("girando"); b.innerHTML = COB_IC_ATUALIZAR + "<span>Atualizando...</span>"; });
  const inicio = Date.now();
  let conferiu = false;
  try {
    try {
      await pedirAoN8n("cobrancas", { acao: "sincronizar" });
      cobUltimaSinc = Date.now();
    } catch (err) { /* sem conferência agora: recarrega o que já está no banco */ }
    // A conferência leva uns 20 a 60 segundos; olha a cada 3 segundos se terminou (no máximo 90 segundos).
    for (let i = 0; i < 30; i++) {
      await new Promise((ok) => setTimeout(ok, 3000));
      let r = null;
      try { r = await pedirAoN8n("cobrancas", { acao: "painel" }); } catch (err) { r = null; }
      const fim = r && r.sinc && r.sinc.fim ? new Date(r.sinc.fim).getTime() : 0;
      if (fim >= inicio - 2000) { conferiu = true; break; }
    }
    await Promise.all([
      financeiroCarregado ? carregarFinanceiro() : Promise.resolve(),
      cobCarregar({ sincronizar: false }),
    ].map((p) => Promise.resolve(p).catch(() => {})));
    painelCarregar(true);
    painelCarregarFaturamento(true);
    const hora = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    mostrarToast(conferiu ? `Tudo atualizado às ${hora}, já com o Asaas.` : `Números recarregados às ${hora}. A conferência com o Asaas ainda não terminou: toque de novo daqui a pouco.`);
  } finally {
    atualizandoTudo = false;
    botoes.forEach((b) => { b.disabled = false; b.classList.remove("girando"); b.innerHTML = COB_IC_ATUALIZAR + "<span>Atualizar</span>"; });
  }
}
const COB_IC_ATUALIZAR = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';
// 28/11/2026 (dono): botão com o símbolo e em destaque; o "Conferir agora" do Financeiro saiu (faziam a mesma coisa).
document.querySelectorAll(".botao-atualizar-tudo").forEach((b) => {
  b.innerHTML = COB_IC_ATUALIZAR + "<span>Atualizar</span>";
  b.addEventListener("click", (e) => { e.stopPropagation(); atualizarTudo(); });
});

async function cobSincronizar(avisar) {
  cobUltimaSinc = Date.now();
  try {
    await pedirAoN8n("cobrancas", { acao: "sincronizar" });
  } catch (err) {
    if (avisar) mostrarToast("Não consegui pedir a conferência agora.", null, "erro");
    return;
  }
  if (avisar) mostrarToast("Conferindo com o Asaas: os números se atualizam em alguns segundos.");
  setTimeout(() => cobCarregar({ sincronizar: false }), 20000);
  return true;
}

// O botão gira até os números novos chegarem (a linha é redesenhada e o botão volta ao normal sozinho).
async function cobConferirAgora(b) {
  const rotulo = b.querySelector("span");
  const volta = () => { b.disabled = false; b.classList.remove("girando"); rotulo.textContent = "Conferir agora"; };
  b.disabled = true;
  b.classList.add("girando");
  rotulo.textContent = "Conferindo...";
  if (await cobSincronizar(true)) setTimeout(volta, 30000);
  else volta();
}

function cobDesenhar() {
  const d = cobDados;
  if (!d) return;
  cobMostrarStatus("");
  cobEls.conteudo.classList.remove("hidden");
  // O resumo antigo do A receber repetia os mesmos números: a central assume.
  document.getElementById("resumo-receber").classList.add("cob-escondido");
  cobDesenharAsaas(d);
  cobDesenharPagos(d);
  cobDesenharFila(d);
  cobDesenharPeriodo(d);
  cobDesenharExpCartao(d);
  cobDesenharExpirados(d);
  // 28/11/2026: o "Todas as cobranças" foi para dentro do "Tudo a receber" (filtros, recebidas, canceladas).
  cobEls.lista.classList.add("hidden");
  cobDesenharAnotadas(d);
  // A lista de baixo (lançadas à mão) deixa de mostrar o que agora está aqui.
  if (financeiroCarregado) desenharReceitas();
}

function cobCab(destino, titulo, cor, icone, extra) {
  destino.style.setProperty("--cor", cor);
  const cab = cobEl("div", "painel-cab");
  const ic = cobEl("span", "painel-ic");
  ic.innerHTML = icone;
  const h = cobEl("h2", "", titulo);
  cab.append(ic, h);
  if (extra) cab.append(extra);
  destino.append(cab);
}
const COB_IC = {
  banco: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 10h18M5 10v8M9 10v8M15 10v8M19 10v8M3 21h18M12 3l9 5H3z"/></svg>',
  sino: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 21h4"/></svg>',
  calendario: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  nota: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6"/></svg>',
  barras: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  lista: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
};

// --- 1. As duas contas do Asaas como uma só ---
function cobDesenharAsaas(d) {
  const destino = cobEls.asaas;
  destino.innerHTML = "";
  const contas = d.contas || {};
  const itens = d.recebimentos || [];
  const saldo = cobSoma(["CNPJ 1", "CNPJ 2"].map((k) => contas[k] || {}), (c) => c.saldo);
  const abertos = itens.filter((x) => cobAberta(x) && x.asaasId && !cobExpirado(x));
  const vencidos = itens.filter((x) => cobVencida(x) && !cobExpirado(x));
  // Tudo o que está em aberto sem boleto no Asaas (nota, recibo, conta à mão, boleto que não chegou a ser criado):
  // a mesma conta do "Total a receber" lá embaixo.
  const semBoleto = itens.filter((x) => cobAberta(x) && !x.asaasId);
  const mes = hojeISO().slice(0, 7);
  const doMes = itens.filter((x) => x.status === "Recebido" && String(x.dataRecebimento || "").slice(0, 7) === mes);
  const recebido = cobSoma(doMes, (x) => x.valorPago ?? x.valor);
  const liquido = cobSoma(doMes, (x) => x.valorLiquido ?? x.valorPago ?? x.valor);
  const grade = cobEl("div", "painel-kpis cob-kpis");
  const kpi = (cor, rotulo, valor, nota, classeNota) => {
    const k = cobEl("div", "kpi");
    k.style.setProperty("--cor", cor);
    k.append(cobEl("span", "kpi-rotulo", rotulo), cobEl("span", "kpi-valor", dinheiro(valor)), cobEl("span", "kpi-nota" + (classeNota ? " " + classeNota : ""), nota));
    return k;
  };
  const erros = ["CNPJ 1", "CNPJ 2"].filter((k) => contas[k] && contas[k].erro);
  grade.append(
    kpi("62, 207, 142", "Saldo", saldo, erros.length ? `sem leitura do ${erros.join(" e ")}` : "", erros.length ? "kpi-aviso" : ""),
    // Vencido até 30 dias entra já com multa e juros de hoje; expirado fica de fora (28/11/2026).
    kpi("91, 141, 239", "Recebido no mês", recebido, recebido ? `líquido ${dinheiro(liquido)}` : "nada ainda neste mês"),
    // Cartão "Vencido" saiu por enquanto (28/11/2026, dono; talvez volte). Vencidos ficam no "Tudo a receber". Recebido no mês em azul e Tudo a receber em laranja, nessa ordem (29/11/2026, dono).
    kpi("255, 106, 0", "Tudo a receber", cobSoma(abertos, cobValorAReceber) + cobSoma(semBoleto), `${cobPlural(abertos.length, "boleto", "boletos")} + ${cobPlural(semBoleto.length, "sem boleto", "sem boleto")}`));
  // Tocar no "Recebido no mês" abre a página dos recebidos (23/11/2026).
  // Cartão "Tudo a receber" abre a página dele (28/11/2026).
  const kTudo = grade.children[2];
  kTudo.classList.add("kpi-clicavel");
  kTudo.setAttribute("role", "button");
  kTudo.tabIndex = 0;
  kTudo.title = "Ver tudo o que falta receber";
  kTudo.append(cobEl("span", "kpi-ver", "Ver lista ›"));
  kTudo.addEventListener("click", () => tudoAbrir());
  kTudo.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); tudoAbrir(); } });
  const kRec = grade.children[1];
  kRec.classList.add("kpi-clicavel");
  kRec.setAttribute("role", "button");
  kRec.tabIndex = 0;
  kRec.title = "Ver todos os recebidos do mês";
  kRec.append(cobEl("span", "kpi-ver", "Ver todos ›"));
  kRec.addEventListener("click", () => recAbrir(mes));
  kRec.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); recAbrir(mes); } });
  // Tocar no "Saldo no Asaas" abre o extrato das duas contas juntas (25/11/2026).
  const kSaldo = grade.firstElementChild;
  kSaldo.classList.add("kpi-clicavel");
  kSaldo.setAttribute("role", "button");
  kSaldo.tabIndex = 0;
  kSaldo.title = "Ver o extrato do Asaas (CNPJ 1 + CNPJ 2)";
  kSaldo.append(cobEl("span", "kpi-ver", "Ver extrato ›"));
  kSaldo.addEventListener("click", () => extAbrir());
  kSaldo.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); extAbrir(); } });
  destino.append(grade);
  // Linha das contas: PIX, taxa e a última conferência com o Asaas.
  const pix1 = (contas["CNPJ 1"] || {}).pix, pix2 = (contas["CNPJ 2"] || {}).pix;
  const notas1 = (contas["CNPJ 1"] || {}).notasPeloAsaas;
  const pix = pix1 && pix2 ? "PIX ativo nas duas contas." + (notas1 ? " Notas e recibos dos dois CNPJs já saem com a conta do Asaas." : "")
    : pix2 ? "PIX ativo no CNPJ 2. No CNPJ 1 o boleto sai sem PIX até a chave ficar pronta; quando ficar, o PIX entra sozinho e as notas e recibos do CNPJ 1 passam a sair com a conta do Asaas (sem o Inter)."
      : pix1 ? "PIX ativo no CNPJ 1. No CNPJ 2 o boleto sai sem PIX até a chave ficar pronta." : "Os boletos saem sem PIX até as chaves ficarem prontas.";
  const taxas = ["CNPJ 1", "CNPJ 2"].map((k) => {
    const c = contas[k] || {};
    if (c.taxaBoleto == null) return "";
    const promo = c.promoAte && c.promoAte > hojeISO() ? ` até ${dataBonita(c.promoAte).slice(0, 5)}` : "";
    return `${k}: ${dinheiro(c.taxaBoleto)}${promo}`;
  }).filter(Boolean).join(" · ");
  const quando = d.sinc && d.sinc.quando ? new Date(d.sinc.quando) : null;
  const ha = quando ? Math.max(0, Math.round((Date.now() - quando.getTime()) / 60000)) : null;
  const linha = cobEl("div", "cob-contas-linha");
  linha.append(cobEl("span", "", pix));
  // Sem a taxa do aviso: os avisos do Asaas estão desligados desde 22/11/2026 (quem manda os e-mails é o sistema).
  if (taxas) linha.append(cobEl("span", "", `Taxa por boleto pago: ${taxas} (já somada no valor da nota; vira gasto em "Taxas do Asaas" quando o boleto é pago).`));
  // 28/11/2026 (dono): o "Conferido há X min" + "Conferir agora" saiu da tela; o "Atualizar" do título faz a mesma
  // conferência (e mais), e a automática continua. Quando foi a última conferência fica na dica do botão.
  const quandoTexto = ha === null ? "Ainda não conferido com o Asaas." : ha < 1 ? "Conferido com o Asaas agora." : `Conferido com o Asaas há ${ha < 60 ? cobPlural(ha, "minuto", "minutos") : cobPlural(Math.round(ha / 60), "hora", "horas")}.`;
  document.querySelectorAll("#page-financeiro .botao-atualizar-tudo").forEach((b) => { b.title = `Confere com o Asaas agora e atualiza todos os números. ${quandoTexto} (O sistema também confere sozinho a cada 30 minutos.)`; });
  // 28/11/2026 (dono): PIX e taxa já são automáticos, então a linha sai da tela. Só volta se uma conta ficar sem PIX
  // (aí é coisa que precisa de atenção), e mesmo assim sem a linha da taxa.
  // 08/12/2026 (dono): com PIX nas duas contas, nenhuma frase aparece.
  if (!(pix1 && pix2)) { linha.innerHTML = ""; linha.append(cobEl("span", "", pix)); destino.append(linha); }
}

// --- Recebidos do mês (23/11/2026, pedido do dono) ---
// Página aberta pelo cartão "Recebido no mês": todos os recebidos do mês, com a nota, como e quando foi pago e os
// PDFs (boleto, comprovante do Asaas e nota). As setas trocam de mês. Dados: ação "recebidos" (cob_recebidos no banco).
const REC_MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const REC_SETA = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const recEls = { pagina: document.getElementById("cob-recebidos"), receber: document.getElementById("subfin-receber") };
let recMes = "";
let recPrimeiro = "";
let recVez = 0;
function recSomaMes(mes, n) {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(a, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function recNomeMes(mes) { const [a, m] = mes.split("-"); return `${REC_MESES[Number(m) - 1]} de ${a}`; }
function recUrl(u) { return String(u || "").startsWith("/") ? baseUrlN8n() + u : u; }
function recComoPagou(x) {
  const forma = x.forma || "";
  if (x.baixaPor === "asaas") return forma === "PIX" ? "PIX do boleto, no Asaas" : "Boleto pago, no Asaas";
  if (x.baixaPor === "conciliacao") return `${forma ? forma + " · " : ""}entrada no Asaas${x.pagador ? " de " + x.pagador : ""}`;
  return forma ? `${forma} · marcado por você` : "Marcado como recebido por você";
}
function recQuandoMarcou(x) {
  if (!x.registradoEm) return "";
  const q = new Date(x.registradoEm);
  const dd = (n) => String(n).padStart(2, "0");
  return `${x.baixaPor === "manual" ? "marcado" : "baixa"} em ${dd(q.getDate())}/${dd(q.getMonth() + 1)} às ${dd(q.getHours())}:${dd(q.getMinutes())}`;
}
function recFechar() {
  recVez++;
  recEls.receber.classList.remove("vendo-recebidos");
  recEls.pagina.classList.add("hidden");
}
// --- Tudo a receber como página (28/11/2026, dono): abre pelo cartão, igual ao extrato e aos recebidos ---
const tudoEls = { pagina: document.getElementById("cob-tudo"), cab: document.getElementById("cob-tudo-cab"), receber: document.getElementById("subfin-receber") };
function tudoFechar() {
  tudoEls.receber.classList.remove("vendo-tudo");
  tudoEls.pagina.classList.add("hidden");
}
function tudoAbrir() {
  recFechar();
  extFechar();
  expFechar();
  anotFechar();
  const estavaFechada = tudoEls.pagina.classList.contains("hidden");
  tudoEls.receber.classList.add("vendo-tudo");
  tudoEls.pagina.classList.remove("hidden");
  tudoEls.cab.innerHTML = "";
  const cab = cobEl("div", "rec-cab");
  const voltar = cobBotao("", tudoFechar, "rec-voltar");
  voltar.innerHTML = REC_SETA("M15 18l-6-6 6-6") + "<span>A receber</span>";
  cab.append(voltar);
  tudoEls.cab.append(cab);
  if (cobDados) cobDesenharPeriodo(cobDados);
  if (estavaFechada) tudoEls.pagina.scrollIntoView({ block: "start" });
}
// --- Boletos expirados como página (29/11/2026, dono): abre pelo cartão vermelho ---
const expEls = { pagina: document.getElementById("cob-exp"), cab: document.getElementById("cob-exp-cab"), receber: document.getElementById("subfin-receber") };
// --- Entradas anotadas como página (29/11/2026, dono) ---
const anotEls = { pagina: document.getElementById("cob-anot"), cab: document.getElementById("cob-anot-cab"), receber: document.getElementById("subfin-receber") };
function anotFechar() {
  anotEls.receber.classList.remove("vendo-anot");
  anotEls.pagina.classList.add("hidden");
}
function anotAbrir(deRecebidos, mes) {
  const mesVolta = mes || recMes;
  // Lembrado para o Voltar/Avançar do aparelho (30/11/2026): reabrir com o mesmo "voltar para Recebidos".
  anotEls.volta = deRecebidos ? mesVolta || hojeISO().slice(0, 7) : "";
  recFechar();
  extFechar();
  tudoFechar();
  expFechar();
  const estavaFechada = anotEls.pagina.classList.contains("hidden");
  anotEls.receber.classList.add("vendo-anot");
  anotEls.pagina.classList.remove("hidden");
  anotEls.cab.innerHTML = "";
  const cab = cobEl("div", "rec-cab");
  const voltar = cobBotao("", () => { anotFechar(); if (deRecebidos) recAbrir(mesVolta); }, "rec-voltar");
  voltar.innerHTML = REC_SETA("M15 18l-6-6 6-6") + `<span>${deRecebidos ? "Recebidos" : "A receber"}</span>`;
  cab.append(voltar);
  anotEls.cab.append(cab);
  if (cobDados) cobDesenharAnotadas(cobDados);
  if (estavaFechada) anotEls.pagina.scrollIntoView({ block: "start" });
}
function expFechar() {
  expEls.receber.classList.remove("vendo-exp");
  expEls.pagina.classList.add("hidden");
}
function expAbrir() {
  recFechar();
  extFechar();
  tudoFechar();
  anotFechar();
  const estavaFechada = expEls.pagina.classList.contains("hidden");
  expEls.receber.classList.add("vendo-exp");
  expEls.pagina.classList.remove("hidden");
  expEls.cab.innerHTML = "";
  const cab = cobEl("div", "rec-cab");
  const voltar = cobBotao("", expFechar, "rec-voltar");
  voltar.innerHTML = REC_SETA("M15 18l-6-6 6-6") + "<span>A receber</span>";
  cab.append(voltar);
  expEls.cab.append(cab);
  if (cobDados) cobDesenharExpirados(cobDados);
  if (estavaFechada) expEls.pagina.scrollIntoView({ block: "start" });
}
async function recAbrir(mes) {
  extFechar();
  tudoFechar();
  expFechar();
  anotFechar();
  recMes = /^\d{4}-\d{2}$/.test(mes || "") ? mes : hojeISO().slice(0, 7);
  const vez = ++recVez;
  const estavaFechada = recEls.pagina.classList.contains("hidden");
  recEls.receber.classList.add("vendo-recebidos");
  recEls.pagina.classList.remove("hidden");
  recDesenhar(null);
  if (estavaFechada) recEls.pagina.scrollIntoView({ block: "start" });
  let r;
  try { r = await pedirAoN8n("cobrancas", { acao: "recebidos", mes: recMes }); } catch (err) { r = null; }
  if (vez !== recVez) return;
  recDesenhar(r || { ok: false, mensagem: "Não consegui buscar os recebidos agora. Confira a internet e o servidor do PC e tente de novo." });
}
// Filtro dos recebidos (28/11/2026, pedido do dono): Todos, Notas, Recibos, Avulsos (PIX sem recibo nem nota) e
// Outros (transferências que contam, boletos avulsos, lançados à mão...), cada um com quantos e o total.
let recFiltro = "todos";
let recUltimo = null;
function recTipo(x) {
  if (x.origem === "pix-avulso") return "avulsos";
  if (x.origem === "recibo" || (x.arquivoId && x.arquivoTipo === "recibo")) return "recibos";
  if (x.origem === "nota" || x.notaId || x.notaNumero) return "notas";
  return "outros";
}
const REC_FILTROS = [["todos", "Todos"], ["notas", "Notas"], ["recibos", "Recibos"], ["avulsos", "Avulsos"], ["outros", "Outros"]];
function recDesenhar(r) {
  recUltimo = r;
  const p = recEls.pagina;
  p.innerHTML = "";
  const esteMes = hojeISO().slice(0, 7);
  if (r && r.primeiroMes) recPrimeiro = r.primeiroMes;
  // Cabeçalho: voltar, título e o mês com as setas.
  const cab = cobEl("div", "rec-cab");
  const voltar = cobBotao("", recFechar, "rec-voltar");
  voltar.innerHTML = REC_SETA("M15 18l-6-6 6-6") + "<span>A receber</span>";
  const nav = cobEl("div", "rec-nav");
  const ant = cobBotao("", () => recAbrir(recSomaMes(recMes, -1)), "rec-seta");
  ant.innerHTML = REC_SETA("M15 18l-6-6 6-6");
  ant.setAttribute("aria-label", "Mês anterior");
  ant.disabled = recMes <= "2026-01"; // dá para voltar mesmo antes do primeiro registro (o mês aparece vazio)
  const prox = cobBotao("", () => recAbrir(recSomaMes(recMes, 1)), "rec-seta");
  prox.innerHTML = REC_SETA("M9 18l6-6-6-6");
  prox.setAttribute("aria-label", "Próximo mês");
  prox.disabled = recMes >= esteMes;
  const nomeMes = recNomeMes(recMes);
  nav.append(ant, cobEl("strong", "rec-mes", nomeMes[0].toUpperCase() + nomeMes.slice(1)), prox);
  cab.append(voltar, cobEl("h2", "rec-titulo", "Recebidos"), nav);
  p.append(cab);
  if (!r) { p.append(cobEl("p", "doc-hint", `Buscando os recebidos de ${recNomeMes(recMes)}...`)); return; }
  if (!r.ok) {
    const erro = cobEl("p", "doc-hint cob-vermelho", r.mensagem || "Não consegui buscar os recebidos agora.");
    erro.append(" ", cobBotao("Tentar de novo", () => recAbrir(recMes), "cob-link"));
    p.append(erro);
    return;
  }
  const itens = r.itens || [];
  // Números do mês: quanto entrou, quanto ficou depois das taxas e quanto foi de taxa.
  const bruto = cobSoma(itens, (x) => x.valorPago ?? x.valor);
  const liquido = cobSoma(itens, (x) => x.valorLiquido ?? x.valorPago ?? x.valor);
  const taxas = cobSoma(itens, (x) => x.taxa);
  const multa = cobSoma(itens, (x) => x.multaJuros);
  const grade = cobEl("div", "painel-kpis rec-kpis rec-kpis-2");
  const kpi = (cor, rotulo, valor, nota) => {
    const k = cobEl("div", "kpi");
    k.style.setProperty("--cor", cor);
    k.append(cobEl("span", "kpi-rotulo", rotulo), cobEl("span", "kpi-valor", dinheiro(valor)), cobEl("span", "kpi-nota", nota));
    return k;
  };
  grade.append(
    kpi("91, 141, 239", "Recebido", bruto, itens.length ? cobPlural(itens.length, "recebimento", "recebimentos") : "nada neste mês"),
    // Taxas e o que ficou num cartão só (28/11/2026, pedido do dono).
    kpi("91, 141, 239", "Após desconto de taxa Asaas", liquido, multa ? `multa e juros recebidos: ${dinheiro(multa)}` : ""));
  // Ao lado do valor, quanto foi de taxa no mês (dono, 28/11/2026).
  const vLiq = grade.lastElementChild.querySelector(".kpi-valor");
  vLiq.classList.add("rec-kpi-com-taxa");
  vLiq.append(cobEl("span", "rec-kpi-taxa", `− ${dinheiro(taxas)} de taxa`));
  p.append(grade);
  const bloco = cobEl("div", "painel-cartao rec-bloco");
  if (!itens.length) {
    bloco.append(cobEl("p", "rec-vazio", `Nenhum recebimento registrado em ${recNomeMes(recMes)}.`));
    if (recPrimeiro && recMes < recPrimeiro) bloco.append(cobEl("p", "doc-hint", `O sistema passou a registrar os recebimentos em ${recNomeMes(recPrimeiro)}.`));
    p.append(bloco);
    return;
  }
  // Filtro: um botão por tipo, com quantos e o total (Outros só aparece se tiver algum).
  const filtro = cobEl("div", "rec-filtro");
  for (const [k, rotulo] of REC_FILTROS) {
    const lista = k === "todos" ? itens : itens.filter((x) => recTipo(x) === k);
    if (k === "outros" && !lista.length) continue;
    const b = cobBotao("", () => { recFiltro = k; recDesenhar(recUltimo); }, "rec-filtro-botao" + (recFiltro === k ? " ativo" : ""));
    b.setAttribute("aria-pressed", recFiltro === k ? "true" : "false");
    b.append(cobEl("span", "rec-filtro-nome", `${rotulo} (${lista.length})`), cobEl("strong", "", dinheiro(cobSoma(lista, (x) => x.valorPago ?? x.valor))));
    filtro.append(b);
  }
  // Entradas anotadas (29/11/2026, dono): atalho pequeno, em cor própria. Só conta no recebido o que ele marca
  // "Contou"; o resto (ex.: saldo de conta antiga) fica só anotado, fora do recebido e do gráfico.
  const anot = (cobDados && cobDados.anotadas) || [];
  // (30/11/2026) Também aparece quando só há regras "Sempre tratar assim": é o único caminho até o "Parar" delas.
  const regrasAnot = (cobDados && cobDados.regras) || [];
  if (anot.length || regrasAnot.length) {
    const contou = anot.filter((x) => x.contou).length;
    const atalho = cobBotao("", () => anotAbrir(true), "rec-anot");
    atalho.title = "Entradas no Asaas sem cobrança: ver e escolher se contam no recebido";
    atalho.append(cobEl("span", "rec-anot-nome", "Entradas anotadas"),
      cobEl("span", "rec-anot-valor", anot.length
        ? `${anot.length} · ${dinheiro(cobSoma(anot))}${contou ? ` · ${contou} contou` : ""} ›`
        : `${regrasAnot.length} ${regrasAnot.length === 1 ? "regra" : "regras"} ›`));
    filtro.append(atalho);
  }
  p.append(filtro);
  const vistos = recFiltro === "todos" ? itens : itens.filter((x) => recTipo(x) === recFiltro);
  if (!vistos.length) {
    bloco.append(cobEl("p", "rec-vazio", `Nenhum recebimento deste tipo em ${recNomeMes(recMes)}.`));
    p.append(bloco);
    return;
  }
  // Tabela: no computador, colunas; no celular, cada recebimento vira um cartão.
  const tabela = cobEl("div", "rec-tabela");
  const topo = cobEl("div", "rec-linha rec-topo");
  ["Pago em", "Cliente", "Nota", "Como foi pago", "Valor", "Documentos"].forEach((t) => topo.append(cobEl("span", "", t)));
  tabela.append(topo);
  for (const x of vistos) {
    const linha = cobEl("div", "rec-linha rec-item");
    linha.tabIndex = 0;
    linha.setAttribute("role", "button");
    linha.title = "Ver os detalhes e o histórico";
    const data = cobEl("span", "rec-data");
    data.append(cobEl("strong", "", dataBonita(x.dataRecebimento).slice(0, 5)), cobEl("small", "", COB_SEMANA[cobData(x.dataRecebimento).getDay()]));
    const cli = cobEl("span", "rec-cliente");
    const nome = cobEl("span", "rec-cliente-nome");
    nome.append(cobEl("strong", "", x.cliente || "Cliente"));
    if (x.emissor) nome.append(cobEl("span", "cob-tag", x.emissor));
    cli.append(nome);
    const desc = cobDescricaoCurta(x);
    if (desc) cli.append(cobEl("small", "", desc + (x.parcelas > 1 ? ` · parcela ${x.parcela} de ${x.parcelas}` : "")));
    const nota = cobEl("span", "rec-nota", cobOrigemTexto(x));
    // Serviço avulso: quando foi feito, embaixo do tipo (a coluna da data segue sendo a do pagamento). 28/11/2026.
    if (x.dataServico) nota.append(cobEl("small", "rec-feito", `serviço feito em ${dataBonita(x.dataServico).slice(0, 5)}`));
    const como = cobEl("span", "rec-como");
    como.append(cobEl("span", "", recComoPagou(x)));
    const marcou = recQuandoMarcou(x);
    if (marcou) como.append(cobEl("small", "", marcou));
    const valor = cobEl("span", "rec-valor");
    valor.append(cobEl("strong", "", dinheiro(x.valorPago ?? x.valor)));
    const liq = x.valorLiquido ?? x.valorPago ?? x.valor;
    if (Number(liq) !== Number(x.valorPago ?? x.valor)) valor.append(cobEl("small", "", `ficou ${dinheiro(liq)}`));
    const docs = cobEl("span", "rec-docs");
    const doc = (rotulo, abrir) => docs.append(cobBotao(rotulo, abrir, "rec-doc"));
    if (x.boletoUrl) doc("Boleto", () => window.open(x.boletoUrl, "_blank", "noopener"));
    if (x.baixaPor === "asaas" && x.link) doc("Comprovante", () => window.open(x.link, "_blank", "noopener"));
    if (x.notaPdf) doc("Nota", () => abrirPdfEmNovaAba(recUrl(x.notaPdf)));
    else if (x.arquivoPdf) doc(x.arquivoTipo === "recibo" ? "Recibo" : "Nota", () => abrirPdfEmNovaAba(recUrl(x.arquivoPdf)));
    if (!docs.childElementCount) docs.append(cobEl("span", "rec-sem", "—"));
    linha.append(data, cli, nota, como, valor, docs);
    linha.addEventListener("click", () => cobAbrir(x));
    linha.addEventListener("keydown", (ev) => { if (ev.target === linha && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); cobAbrir(x); } });
    tabela.append(linha);
  }
  const soma = cobEl("div", "rec-linha rec-soma");
  const nomeFiltro = recFiltro === "todos" ? "" : ` · ${REC_FILTROS.find((f) => f[0] === recFiltro)[1].toLowerCase()}`;
  soma.append(cobEl("span", "", `Total de ${recNomeMes(recMes)}${nomeFiltro}`), cobEl("strong", "", dinheiro(recFiltro === "todos" ? bruto : cobSoma(vistos, (x) => x.valorPago ?? x.valor))));
  tabela.append(soma);
  bloco.append(tabela);
  p.append(bloco);
}
// --- Extrato do Asaas (25/11/2026, pedido do dono) ---
// Página aberta pelo cartão "Saldo no Asaas": as movimentações das duas contas (CNPJ 1 e CNPJ 2) numa lista só,
// mais nova primeiro, com o que entrou, o que saiu e o saldo do período. Só leitura: o fluxo "App - Asaas Extrato"
// (webhook asaas-extrato) só consulta o extrato do Asaas e o nome do cliente no banco. Padrão: últimos 30 dias.
const extEls = { pagina: document.getElementById("cob-extrato"), receber: document.getElementById("subfin-receber") };
let extPeriodo = { inicio: "", fim: "" };
let extVez = 0;
function extPadrao() { const hoje = hojeISO(); return { inicio: cobSomaDias(hoje, -29), fim: hoje }; }
// Padrão: só os últimos 30 dias; "Exibir mais" busca os 30 dias de antes e junta embaixo (09/12/2026, dono).
// Com data escolhida no calendário (extCustom), carrega o período escolhido inteiro e não tem "Exibir mais".
let extCustom = false;
let extExtra = [];
let extBusca = ""; // texto da pesquisa do extrato
let extCampoBuscaEl = null;
let extSemMais = ""; // dia a partir do qual não há movimentações mais antigas (acabou o "Exibir mais")
let extCarregandoMais = false;
let extFalhouMais = false; // a busca automática falhou: espera o dono tocar em "Tentar de novo"
// Soma do que se mexeu DEPOIS do fim do período mostrado (só preciso quando o período termina antes de hoje):
// o saldo do fim de cada dia = saldo de agora menos tudo que entrou/saiu nos dias seguintes (09/12/2026, dono).
let extPosterior = 0;
const EXT_MAX_DIAS = 366;
function extFechar() {
  extCustom = false;
  extVez++;
  extEls.receber.classList.remove("vendo-extrato");
  extEls.pagina.classList.add("hidden");
}
async function extAbrir(periodo) {
  recFechar();
  tudoFechar();
  expFechar();
  anotFechar();
  if (periodo) extCustom = true;
  extPeriodo = periodo || (extCustom && extPeriodo.inicio ? extPeriodo : extPadrao());
  extExtra = [];
  extSemMais = "";
  extFalhouMais = false;
  const vez = ++extVez;
  const estavaFechada = extEls.pagina.classList.contains("hidden");
  extEls.receber.classList.add("vendo-extrato");
  extEls.pagina.classList.remove("hidden");
  extDesenhar(null);
  if (estavaFechada) extEls.pagina.scrollIntoView({ block: "start" });
  let r;
  const hoje = hojeISO();
  const depois = extPeriodo.fim < hoje
    ? pedirAoN8n("asaas-extrato", { inicio: cobSomaDias(extPeriodo.fim, 1), fim: hoje }).catch(() => null)
    : Promise.resolve({ ok: true, itens: [] });
  try { r = await pedirAoN8n("asaas-extrato", { inicio: extPeriodo.inicio, fim: extPeriodo.fim }); } catch (err) { r = null; }
  const rDepois = await depois;
  if (vez !== extVez) return;
  extPosterior = rDepois && rDepois.ok ? (rDepois.itens || []).reduce((t, x) => t + Number(x.valor || 0), 0) : null;
  extDesenhar(r || { ok: false, mensagem: "Não consegui buscar o extrato agora. Confira a internet e o servidor do PC e tente de novo." });
}
// Carrega sozinho ao rolar (20/12/2026, dono): perto do fim da lista, busca os 30 dias anteriores sem precisar tocar no botão.
// O botão "Exibir mais" continua lá para quando a lista é curta (não há o que rolar) ou a busca falha.
// Observação sendo escrita ou salvando: a lista espera para se redesenhar (o que não salvou fica em x.obsRascunho).
function extEscrevendo() {
  const a = document.activeElement;
  if (a && a.tagName === "TEXTAREA" && extEls.pagina.contains(a)) return true;
  return [...extEls.pagina.querySelectorAll(".ext-obs")].some((c) => c.extSalvando);
}
let extRolagemAntes = 0;
document.addEventListener("scroll", () => {
  const y = window.scrollY, desceu = y > extRolagemAntes;
  extRolagemAntes = y;
  if (!desceu || extCarregandoMais || extFalhouMais || extEls.pagina.classList.contains("hidden")) return;
  const botao = extEls.pagina.querySelector(".ext-mais");
  if (!botao || !botao.getClientRects().length) return;
  const lista = extEls.pagina.querySelector(".rec-bloco");
  if ((lista || botao).getBoundingClientRect().bottom > window.innerHeight + 300) return;
  if (extEscrevendo() || extEls.pagina.querySelector(".ext-cal:not(.hidden), .cob-ordenar-menu:not([hidden])")) return;
  extMaisAntigos(botao);
}, { passive: true });
async function extMaisAntigos(botao) {
  if (extCarregandoMais) return;
  extCarregandoMais = true;
  extFalhouMais = false;
  botao.disabled = true;
  botao.textContent = "Carregando...";
  const inicio = cobSomaDias(extPeriodo.inicio, -30), fim = cobSomaDias(extPeriodo.inicio, -1);
  const vez = extVez;
  let r;
  try { r = await pedirAoN8n("asaas-extrato", { inicio, fim }); } catch (err) { r = null; }
  if (vez !== extVez) { extCarregandoMais = false; return; }
  if (!r || !r.ok) {
    extCarregandoMais = false;
    extFalhouMais = true;
    botao.disabled = false;
    botao.textContent = "Não consegui carregar. Tentar de novo";
    return;
  }
  let itensNovos = r.itens || [];
  let novoInicio = inicio;
  if (!itensNovos.length) {
    // Janela de 30 dias vazia: olha o resto do ano de uma vez, antes de dizer que acabou.
    const limite = cobSomaDias(hojeISO(), -EXT_MAX_DIAS);
    if (limite < inicio) {
      let r2 = null;
      try { r2 = await pedirAoN8n("asaas-extrato", { inicio: limite, fim: fim }); } catch (err) { r2 = null; }
      if (vez !== extVez) { extCarregandoMais = false; return; }
      if (!r2 || !r2.ok) {
        extCarregandoMais = false;
        extFalhouMais = true;
        botao.disabled = false;
        botao.textContent = "Não consegui carregar. Tentar de novo";
        return;
      }
      itensNovos = r2.itens || [];
      if (itensNovos.length) novoInicio = itensNovos.reduce((m, x) => (x.data < m ? x.data : m), inicio);
    }
  }
  while (vez === extVez && extEscrevendo()) await new Promise((ok) => setTimeout(ok, 400));
  extCarregandoMais = false;
  if (vez !== extVez) return;
  if (!itensNovos.length) {
    extSemMais = extPeriodo.inicio;
  } else {
    extExtra = extExtra.concat(itensNovos);
    extPeriodo = { inicio: novoInicio, fim: extPeriodo.fim };
  }
  // Quem estava pesquisando continua com o cursor no campo.
  const busca = document.activeElement === extCampoBuscaEl ? extCampoBuscaEl : null;
  if (extCampoBuscaEl) extBusca = extCampoBuscaEl.value;
  extDesenhar(extUltimo);
  if (busca) busca.focus({ preventScroll: true });
}
// Observação do dono em cada movimentação (28/11/2026): escreve e ela se salva sozinha ao sair do campo (ou no Enter).
// Fica no banco (Extrato_Observacoes), presa à conta e à transação; apagar o texto apaga a observação.
function extCampoObs(x) {
  const caixa = cobEl("span", "ext-obs");
  // Caixa que cresce com o texto (28/11/2026: no campo de uma linha o texto longo ficava cortado).
  const campo = cobEl("textarea", "auto-altura");
  campo.rows = 1;
  campo.maxLength = 300;
  campo.placeholder = "Observação";
  campo.value = x.obs || "";
  campo.setAttribute("aria-label", "Observação desta movimentação");
  const estado = cobEl("small", "ext-obs-estado");
  let salvo = campo.value.trim();
  // Escrito e não salvo antes de a lista se redesenhar: o texto volta para o campo.
  if (x.obsRascunho !== undefined && x.obsRascunho.trim() !== salvo) {
    campo.value = x.obsRascunho;
    estado.textContent = "não salvou — toque fora de novo";
    estado.className = "ext-obs-estado cob-vermelho";
  }
  const salvar = async () => {
    const texto = campo.value.trim();
    if (texto === salvo) { delete x.obsRascunho; return; }
    caixa.extSalvando = true;
    estado.textContent = "salvando...";
    estado.className = "ext-obs-estado";
    try {
      const r = await pedirAoN8n("cobrancas", { acao: "observacao-extrato", conta: x.conta, transacaoId: x.id, texto });
      if (!r || !r.ok) throw new Error((r && r.mensagem) || "");
      salvo = texto;
      x.obs = texto;
      if ((x.obsRascunho || "").trim() === texto) delete x.obsRascunho;
      estado.textContent = texto ? "salvo ✓" : "apagado";
      estado.className = "ext-obs-estado ext-obs-ok";
      setTimeout(() => { if (/salvo|apagado/.test(estado.textContent)) estado.textContent = ""; }, 2500);
    } catch (err) {
      estado.textContent = "não salvou — toque fora de novo";
      estado.className = "ext-obs-estado cob-vermelho";
    } finally {
      caixa.extSalvando = false;
    }
  };
  campo.addEventListener("blur", salvar);
  campo.addEventListener("input", () => { x.obsRascunho = campo.value; ajustarAlturaAuto(campo); });
  requestAnimationFrame(() => ajustarAlturaAuto(campo));
  campo.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); campo.blur(); } });
  caixa.append(campo, estado);
  // Fotos e PDFs que o dono anexou ao explicar a saída no "Precisa de você" (29/11/2026): tocar abre.
  if ((x.anexos || []).length) {
    const anexos = cobEl("span", "ext-anexos");
    for (const a of x.anexos) {
      const foto = /^image\//.test(a.tipo || "");
      const b = cobBotao("", () => (foto ? window.open(recUrl(a.url), "_blank", "noopener") : abrirPdfEmNovaAba(recUrl(a.url))), "ext-anexo");
      if (foto) { const img = cobEl("img"); img.src = recUrl(a.url); img.alt = ""; img.loading = "lazy"; b.append(img); }
      else b.append(cobEl("span", "ext-anexo-icone", "📄"));
      b.append(cobEl("span", "ext-anexo-nome", a.nome || "anexo"));
      b.title = `Abrir ${a.nome || "anexo"}`;
      anexos.append(b);
    }
    caixa.append(anexos);
  }
  return caixa;
}
// Calendário de período do extrato: o 1º toque marca o início, o 2º o fim e já busca.
function extCalendario() {
  const caixa = cobEl("div", "ext-periodo");
  const botao = cobBotao("", () => (pop.classList.contains("hidden") ? abrir() : fechar()), "ext-periodo-botao");
  botao.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/></svg>';
  botao.append(cobEl("span", "", dataBonita(extPeriodo.inicio)), cobEl("span", "ext-periodo-ate", "até"), cobEl("span", "", dataBonita(extPeriodo.fim)));
  const pop = cobEl("div", "ext-cal hidden");
  caixa.append(botao, pop);
  let mes = "", de = "", ate = "";
  const iso = (ano, m, dia) => `${ano}-${String(m).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
  const mudarMes = (passo) => {
    const [ano, m] = mes.split("-").map(Number);
    const d = new Date(ano, m - 1 + passo, 1);
    mes = iso(d.getFullYear(), d.getMonth() + 1, 1).slice(0, 7);
    desenhar();
  };
  const escolher = (dia) => {
    if (!de || ate) { de = dia; ate = ""; return desenhar(); }
    ate = dia < de ? de : dia;
    de = dia < de ? dia : de;
    fechar();
    extAbrir({ inicio: de, fim: ate });
  };
  function desenhar() {
    pop.innerHTML = "";
    const [ano, m] = mes.split("-").map(Number);
    const hoje = hojeISO();
    const topo = cobEl("div", "ext-cal-topo");
    const antes = cobBotao("", () => mudarMes(-1), "ext-cal-seta");
    antes.innerHTML = REC_SETA("M15 18l-6-6 6-6");
    antes.title = "Mês anterior";
    const depois = cobBotao("", () => mudarMes(1), "ext-cal-seta");
    depois.innerHTML = REC_SETA("M9 18l6-6-6-6");
    depois.title = "Próximo mês";
    depois.disabled = mes >= hoje.slice(0, 7);
    topo.append(antes, cobEl("strong", "", `${REC_MESES[m - 1]} ${ano}`), depois);
    const grade = cobEl("div", "ext-cal-grade");
    ["D", "S", "T", "Q", "Q", "S", "S"].forEach((s) => grade.append(cobEl("span", "ext-cal-semana", s)));
    for (let i = new Date(ano, m - 1, 1).getDay(); i > 0; i--) grade.append(cobEl("span"));
    for (let dia = 1; dia <= new Date(ano, m, 0).getDate(); dia++) {
      const d = iso(ano, m, dia);
      const b = cobBotao(String(dia), () => escolher(d), "ext-cal-dia");
      if (d === de || d === ate) b.classList.add("ponta");
      else if (ate && d > de && d < ate) b.classList.add("meio");
      b.disabled = d > hoje;
      grade.append(b);
    }
    pop.append(topo, grade, cobEl("p", "ext-cal-dica", de && !ate ? "Agora toque no dia final." : "Toque no dia inicial e depois no final."));
  }
  const fora = (ev) => { if (!caixa.isConnected || !caixa.contains(ev.target)) fechar(); };
  const tecla = (ev) => { if (ev.key === "Escape") fechar(); };
  function abrir() {
    de = extPeriodo.inicio;
    ate = extPeriodo.fim;
    mes = ate.slice(0, 7);
    desenhar();
    pop.classList.remove("hidden");
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", tecla);
  }
  function fechar() {
    pop.classList.add("hidden");
    document.removeEventListener("pointerdown", fora);
    document.removeEventListener("keydown", tecla);
  }
  return caixa;
}
let extOrdem = "recente";
let extFiltro = "todos";
// Limpar (09/12/2026, dono): volta ordem, filtro e período ao padrão (mais recente primeiro, tudo, últimos 30 dias).
// Pesquisa (09/12/2026, dono): embaixo do filtro de data, solta sobre o espaço livre (não mexe em nenhum espaçamento).
// Acha por cliente, tipo, observação, conta, valor ou data.
const extSemAcento = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function extBate(x, termo) {
  const alvo = extSemAcento([x.cliente, x.descricao, x.obs, x.conta, dataBonita(x.data), dinheiro(Math.abs(x.valor)), String(Math.abs(x.valor)).replace(".", ",")].join(" "));
  return termo.split(/\s+/).filter(Boolean).every((pedaco) => alvo.includes(pedaco));
}
function extCampoBusca() {
  if (!extCampoBuscaEl) {
    const c = cobEl("input", "ext-busca");
    c.type = "search";
    c.placeholder = "Pesquisar";
    c.autocomplete = "off";
    c.setAttribute("aria-label", "Pesquisar no extrato");
    // X sempre visível, igual ao "Buscar" do menu (20/12/2026, dono). É desenhado no próprio campo (style.css) porque a lista
    // se redesenha e recoloca só o campo: o X geral do sistema se perdia aqui.
    c.dataset.semX = "1";
    c.classList.add("campo-x-entrada");
    const noX = (ev) => ev.clientX > c.getBoundingClientRect().right - 36;
    c.addEventListener("mousemove", (ev) => { c.style.cursor = noX(ev) ? "pointer" : ""; });
    c.addEventListener("click", (ev) => {
      if (!noX(ev) || !c.value) return;
      c.value = "";
      c.dispatchEvent(new Event("input", { bubbles: true }));
    });
    let espera = null;
    c.addEventListener("input", () => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        extBusca = c.value;
        const fim = c.selectionStart;
        extDesenhar(extUltimo);
        c.focus();
        try { c.setSelectionRange(fim, fim); } catch (e) {}
      }, 180);
    });
    extCampoBuscaEl = c;
  }
  extCampoBuscaEl.value = extBusca;
  return extCampoBuscaEl;
}
function extLimparBotao() {
  const botao = cobBotao("", () => {
    extOrdem = "recente";
    extFiltro = "todos";
    extBusca = "";
    extCustom = false;
    extAbrir();
  }, "cob-ordenar-botao");
  botao.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  botao.append(cobEl("span", "", "Limpar"));
  botao.title = "Voltar ao padrão: mais recente primeiro, sem filtro, últimos 30 dias";
  return botao;
}
function extFiltrarBotao() {
  const caixa = cobEl("div", "cob-ordenar");
  const botao = cobBotao("", () => { menu.hidden = !menu.hidden; }, "cob-ordenar-botao");
  botao.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></svg>';
  botao.append(cobEl("span", "", "Filtrar"));
  const menu = cobEl("div", "cob-ordenar-menu");
  menu.hidden = true;
  [["todos", "Tudo"], ["entradas", "Entradas"], ["saidas", "Saídas"], ["CNPJ 1", "CNPJ 1"], ["CNPJ 2", "CNPJ 2"]].forEach(([v, r]) => {
    menu.append(cobBotao(r, () => { extFiltro = v; extDesenhar(extUltimo); }, "cob-ordenar-item" + (extFiltro === v ? " ativo" : "")));
  });
  caixa.append(botao, menu);
  const fora = (ev) => {
    if (!caixa.isConnected) { document.removeEventListener("pointerdown", fora, true); return; }
    if (!menu.hidden && !caixa.contains(ev.target)) menu.hidden = true;
  };
  document.addEventListener("pointerdown", fora, true);
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") menu.hidden = true; });
  return caixa;
}
let extUltimo = null;
function extOrdenarBotao() {
  const caixa = cobEl("div", "cob-ordenar");
  const botao = cobBotao("", () => { menu.hidden = !menu.hidden; }, "cob-ordenar-botao");
  botao.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/></svg>';
  botao.append(cobEl("span", "", "Ordenar por"));
  const menu = cobEl("div", "cob-ordenar-menu");
  menu.hidden = true;
  [["recente", "Mais recente"], ["antiga", "Mais antiga"], ["maior", "Maior valor"], ["menor", "Menor valor"], ["cliente", "Cliente (A a Z)"]].forEach(([v, r]) => {
    menu.append(cobBotao(r, () => { extOrdem = v; extDesenhar(extUltimo); }, "cob-ordenar-item" + (extOrdem === v ? " ativo" : "")));
  });
  caixa.append(botao, menu);
  // Clicar fora fecha, igual ao calendário.
  const fora = (ev) => {
    if (!caixa.isConnected) { document.removeEventListener("pointerdown", fora, true); return; }
    if (!menu.hidden && !caixa.contains(ev.target)) menu.hidden = true;
  };
  document.addEventListener("pointerdown", fora, true);
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") menu.hidden = true; });
  return caixa;
}
// Alinha as colunas "Mov." e "Saldo dia" da lista exatamente embaixo das duas tabelinhas do alto (09/12/2026, dono):
// mede as tabelinhas e a lista e passa as medidas para o CSS (muda com a largura da tela).
function extAlinharColunas() {
  const pag = extEls.pagina;
  const calBtn = pag.querySelector(".ext-periodo-botao");
  const busca = pag.querySelector(".ext-busca");
  if (calBtn && busca) {
    const largura = calBtn.getBoundingClientRect().width;
    if (largura) busca.style.width = largura + "px";
  }
  const cols = [...pag.querySelectorAll(".ext-cols .ext-mini-card:not(.ext-obs-rot)")];
  const item = pag.querySelector(".ext-item");
  if (cols.length < 2 || !item) return;
  const a = cols[0].getBoundingClientRect(), b = cols[1].getBoundingClientRect(), it = item.getBoundingClientRect();
  if (!a.width || !it.width) return;
  pag.style.setProperty("--ext-w1", a.width + "px");
  pag.style.setProperty("--ext-w2", b.width + "px");
  pag.style.setProperty("--ext-gap", Math.max(0, b.left - a.right) + "px");
  // O que conta é a borda de dentro da linha (sem o respiro da direita).
  const direita = it.right - (parseFloat(getComputedStyle(item).paddingRight) || 0);
  pag.style.setProperty("--ext-desl", b.right - direita + "px");
  // A tabelinha "Observação" é medida por último, depois das outras medidas já aplicadas (elas mexem na posição do campo).
  const rot = pag.querySelector(".ext-cols");
  const obs = pag.querySelector(".ext-item .ext-obs");
  if (rot && obs) {
    const ro = rot.getBoundingClientRect(), ob = obs.getBoundingClientRect();
    if (ob.width) {
      pag.style.setProperty("--ext-obs-x", ob.left - ro.left + "px");
      pag.style.setProperty("--ext-obs-w", ob.width + "px");
    }
  }
}
window.addEventListener("resize", () => extAlinharColunas());
// Também re-mede quando o tamanho da página muda sem a janela mudar (barra de rolagem que aparece, menu lateral, fonte que carrega).
let extObservador = null;
function extObservarAlinhamento() {
  if (extObservador || typeof ResizeObserver === "undefined" || !extEls.pagina) return;
  extObservador = new ResizeObserver(() => { extAlinharColunas(); requestAnimationFrame(extAlinharColunas); });
  extObservador.observe(extEls.pagina);
  extObservador.observe(document.body);
}
// Tipo da transação sem as palavras "recebido/recebida" e "pago/paga" (09/12/2026, dono; "enviado" também); as de taxa ficam como estão.
function extDescricaoLimpa(t) {
  const txt = String(t || "");
  if (/taxa/i.test(txt)) return txt;
  return txt.replace(/\b(recebid[oa]s?|pag[oa]s?|enviad[oa]s?)\b/gi, " ").replace(/\s+/g, " ").replace(/^[\s\-–·:]+|[\s\-–·:]+$/g, "").trim();
}
function extDesenhar(r) {
  extUltimo = r;
  extObservarAlinhamento();
  setTimeout(extAlinharColunas, 0);
  setTimeout(extAlinharColunas, 300);
  setTimeout(extAlinharColunas, 1000);
  setTimeout(extAlinharColunas, 2500);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => extAlinharColunas());
  const p = extEls.pagina;
  p.innerHTML = "";
  // 08/12/2026 (dono): sem o botão "A receber" aqui; tocar em Financeiro no menu volta. "Extrato" vai ao lado do título (style.css).
  // Filtro: um botão pequeno com o período; o calendário abre para tocar no dia inicial e no final (08/12/2026, dono).
  // No canto direito, o saldo de agora, só para olhar (08/12/2026, dono): o mesmo número do cartão do Financeiro.
  const topo = cobEl("div", "ext-topo");
  const esq = cobEl("div", "ext-esq");
  esq.append(extCalendario(), extOrdenarBotao(), extFiltrarBotao(), extLimparBotao(), extCampoBusca());
  topo.append(esq);
  if (cobDados) {
    const contas = ["CNPJ 1", "CNPJ 2"].map((k) => (cobDados.contas || {})[k] || {});
    const semLeitura = ["CNPJ 1", "CNPJ 2"].filter((k, i) => contas[i].erro);
    const cartao = cobEl("div", "ext-saldo");
    cartao.append(cobEl("small", "", "Saldo"), cobEl("strong", "", dinheiro(cobSoma(contas, (c) => c.saldo))));
    if (semLeitura.length) cartao.append(cobEl("em", "", `sem leitura do ${semLeitura.join(" e ")}`));
    // Coluna do canto: o saldo em cima e, embaixo, Entrou e Saiu do período (09/12/2026, dono).
    const lado = cobEl("div", "ext-lado");
    lado.append(cartao);
    // Embaixo, o saldo de cada conta (09/12/2026, dono).
    const mini = cobEl("div", "ext-mini");
    ["CNPJ 1", "CNPJ 2"].forEach((k, n) => {
      const c = cobEl("div", "ext-mini-card");
      c.append(cobEl("small", "", k), cobEl("strong", "", dinheiro(contas[n].saldo)));
      mini.append(c);
    });
    lado.append(mini);
    // Dois rótulos pequenos acima da lista, sobre as colunas de valores (09/12/2026, dono).
    const cols = cobEl("div", "ext-mini ext-cols");
    // "Observação" também vira tabelinha, em cima da coluna das observações (só em tela larga; o CSS posiciona).
    cols.append(cobEl("div", "ext-mini-card ext-obs-rot", "Observação"));
    ["Mov. ($)", "Saldo dia ($)"].forEach((t) => cols.append(cobEl("div", "ext-mini-card", t)));
    lado.append(cols);
    topo.append(lado);
  }
  p.append(topo);
  const periodoTexto = `${dataBonita(extPeriodo.inicio)} a ${dataBonita(extPeriodo.fim)}`;
  if (!r) { p.append(cobEl("p", "doc-hint", `Buscando as movimentações de ${periodoTexto}...`)); return; }
  if (!r.ok) {
    const erro = cobEl("p", "doc-hint cob-vermelho", r.mensagem || "Não consegui buscar o extrato agora.");
    erro.append(" ", cobBotao("Tentar de novo", () => extAbrir(), "cob-link"));
    p.append(erro);
    return;
  }
  // Filtrar (09/12/2026, dono): tudo, só entradas, só saídas ou uma das contas.
  const itens = (r.itens || []).concat(extExtra).filter((x) => extFiltro === "todos" || (extFiltro === "entradas" ? x.valor > 0 : extFiltro === "saidas" ? x.valor < 0 : x.conta === extFiltro))
    .filter((x) => !extBusca.trim() || extBate(x, extSemAcento(extBusca.trim())));
  // Ordenar por (09/12/2026, dono): sem escolha, a ordem que veio (mais recente primeiro).
  if (extOrdem === "antiga") itens.reverse();
  else if (extOrdem === "maior") itens.sort((a, b) => Number(b.valor) - Number(a.valor));
  else if (extOrdem === "menor") itens.sort((a, b) => Number(a.valor) - Number(b.valor));
  else if (extOrdem === "cliente") itens.sort((a, b) => String(a.cliente || a.descricao || "").localeCompare(String(b.cliente || b.descricao || ""), "pt-BR"));
  const tot = r.totais || {};
  // Saldo do fim de cada dia (todas as movimentações, sem filtro), de trás para frente a partir do saldo de agora.
  let saldoDoDia = null;
  const contasSaldo = cobDados ? ["CNPJ 1", "CNPJ 2"].map((k) => (cobDados.contas || {})[k] || {}) : [];
  if (contasSaldo.length && !contasSaldo.some((c) => c.erro) && extPosterior !== null) {
    saldoDoDia = {};
    const porDia = {};
    for (const x of (r.itens || []).concat(extExtra)) porDia[x.data] = (porDia[x.data] || 0) + Number(x.valor || 0);
    let corrente = cobSoma(contasSaldo, (c) => c.saldo) - extPosterior;
    for (const d of Object.keys(porDia).sort().reverse()) { saldoDoDia[d] = corrente; corrente -= porDia[d]; }
  }
  // 08/12/2026 (dono): os cartões Entrou, Saiu e Saldo do período saíram; o extrato é só a lista.
  const erros = r.erros || [];
  if (erros.length) p.append(cobEl("p", "doc-hint cob-vermelho", `Sem leitura do ${erros.join(" e ")} agora: a lista mostra só a outra conta.`));
  if (r.incompleto) p.append(cobEl("p", "doc-hint cob-vermelho", "Período grande demais: nem todas as movimentações couberam. Escolha um período menor."));
  // Sem movimentação no período, não mostra nada (08/12/2026, dono).
  // "Exibir mais": só no modo padrão (sem data escolhida), até um ano para trás.
  const botaoMais = () => {
    if (extCustom || extSemMais || cobDias(extPeriodo.inicio, hojeISO()) >= EXT_MAX_DIAS) return;
    const b = cobBotao("Exibir mais", () => extMaisAntigos(b), "ext-mais");
    p.append(b);
  };
  if (!itens.length) { botaoMais(); return; }
  const bloco = cobEl("div", "painel-cartao rec-bloco");
  const tabela = cobEl("div", "rec-tabela");
  for (const x of itens) {
    const linha = cobEl("div", "ext-item");
    const data = cobEl("span", "rec-data");
    data.append(cobEl("strong", "", dataBonita(x.data).slice(0, 5)), cobEl("small", "", COB_SEMANA[cobData(x.data).getDay()]));
    const meio = cobEl("span", "rec-cliente");
    const nome = cobEl("span", "rec-cliente-nome");
    nome.append(cobEl("strong", "", x.cliente || x.descricao || "Movimentação"), cobEl("span", "cob-tag", x.conta));
    meio.append(nome);
    // Dia em que o cliente pagou (30/11/2026, pedido do dono): o boleto entra no Asaas ~1 dia útil depois do pagamento.
    // Só aparece quando é outro dia que não o da entrada (PIX cai no mesmo dia: nada muda).
    // Desligado por enquanto (09/12/2026, dono): "Pago em ..." não aparece. Para voltar, troque false por true.
    if (false && x.pagoEm && x.pagoEm !== x.data) {
      const pago = cobEl("small", "ext-pago", `Pago em ${cobDiaCurto(x.pagoEm)}`);
      pago.title = `O cliente pagou em ${dataBonita(x.pagoEm)}; o dinheiro entrou no Asaas em ${dataBonita(x.data)}.`;
      meio.append(pago);
    }
    const descTexto = extDescricaoLimpa(x.descricao);
    if (x.cliente && descTexto) meio.append(cobEl("small", "", descTexto));
    const valor = cobEl("span", "ext-valor " + (x.valor < 0 ? "ext-debito" : "ext-credito"), (x.valor < 0 ? "− " : "+ ") + dinheiro(Math.abs(x.valor)));
    linha.classList.add("ext-com-obs");
    const sdia = cobEl("span", "ext-saldodia", saldoDoDia && x.data in saldoDoDia ? dinheiro(saldoDoDia[x.data]) : "—");
    linha.append(data, meio, extCampoObs(x), valor, sdia);
    tabela.append(linha);
  }
  const soma = cobEl("div", "rec-linha rec-soma");
  soma.append(cobEl("span", "", extSemMais ? `Não há movimentações anteriores a ${dataBonita(extSemMais)}.` : `Saldo de ${periodoTexto} · ${cobPlural(itens.length, "movimentação", "movimentações")}`), cobEl("strong", Number(tot.saldo) < 0 ? "cob-vermelho" : "", dinheiro(extFiltro === "todos" && !extExtra.length && !extBusca.trim() ? tot.saldo : cobSoma(itens, (x) => x.valor))));
  tabela.append(soma);
  bloco.append(tabela);
  p.append(bloco);
  botaoMais();
}

// Trocar de tela pelo menu (ou pela barra de baixo) fecha a página dos recebidos e a do extrato.
document.getElementById("sidebar").addEventListener("click", (ev) => { if (ev.target.closest(".sidebar-item")) { recFechar(); extFechar(); tudoFechar(); expFechar(); anotFechar(); } });
document.getElementById("barra-baixo").addEventListener("click", (ev) => { if (ev.target.closest(".barra-item")) { recFechar(); extFechar(); tudoFechar(); expFechar(); anotFechar(); } });

// --- Saída do Asaas sem explicação (29/11/2026, pedido do dono) ---
// Toda saída do Asaas que não foi informada (nem é taxa do próprio Asaas) aparece no "Precisa de você" perguntando do
// que se trata. A resposta vira a observação daquela linha no extrato; foto (galeria ou câmera) e PDF vão junto e
// aparecem na linha do extrato. O que já foi escrito ou anexado fica guardado aqui enquanto a tela recarrega.
const SAIDA_MAX_ANEXOS = 5, SAIDA_MAX_ARQUIVO = 5 * 1024 * 1024, SAIDA_MAX_TOTAL = 9 * 1024 * 1024;
const saidaRascunhos = new Map(); // id da saída -> { texto, anexos: [{ filename, contentType, base64, url, tamanho }] }
function saidaRascunho(id) {
  if (!saidaRascunhos.has(id)) saidaRascunhos.set(id, { texto: "", anexos: [] });
  return saidaRascunhos.get(id);
}
function saidaTamanho(bytes) {
  return bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB";
}
// Foto grande da câmera (3 a 8 MB) fica com no máximo 1600 px e em JPEG antes de subir: chega rápido pelo celular e
// continua legível. Se o aparelho não conseguir (formato que o navegador não abre), vai o arquivo original.
// Fotos que o servidor aceita (o mesmo filtro do fluxo "App - Cobrancas"). 30/11/2026: outro formato (GIF, BMP, AVIF...)
// vira JPEG aqui; se não der para converter, devolve null e a foto fica de fora antes de enviar.
const SAIDA_FOTO_OK = /^image\/(jpeg|png|webp|heic|heif)$/;
async function saidaComprimirFoto(original) {
  let tipo = (original.type || "").toLowerCase();
  if (tipo === "image/jpg" || (!tipo && /\.jpe?g$/i.test(original.name || ""))) tipo = "image/jpeg";
  const aceito = SAIDA_FOTO_OK.test(tipo);
  const arquivo = aceito && tipo !== original.type ? new File([original], original.name || "foto.jpg", { type: tipo }) : original;
  const grande = /^image\/(jpeg|png|webp)$/.test(tipo) && arquivo.size > 1.5 * 1024 * 1024;
  if (aceito && !grande) return arquivo;
  if (typeof createImageBitmap !== "function") return aceito ? arquivo : null;
  try {
    const img = await createImageBitmap(arquivo, { imageOrientation: "from-image" });
    const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
    const tela = document.createElement("canvas");
    tela.width = Math.round(img.width * escala);
    tela.height = Math.round(img.height * escala);
    tela.getContext("2d").drawImage(img, 0, 0, tela.width, tela.height);
    if (img.close) img.close();
    const blob = await new Promise((ok) => tela.toBlob(ok, "image/jpeg", 0.82));
    if (!blob) return aceito ? arquivo : null;
    if (aceito && blob.size >= arquivo.size) return arquivo;
    return new File([blob], (arquivo.name || "foto").replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch (err) {
    return aceito ? arquivo : null;
  }
}
async function saidaAdicionarArquivos(s, input, avisar) {
  const r = saidaRascunho(s.id);
  for (const original of Array.from(input.files || [])) {
    if (r.anexos.length >= SAIDA_MAX_ANEXOS) { avisar(`No máximo ${SAIDA_MAX_ANEXOS} anexos por saída.`); break; }
    const ehPdf = original.type === "application/pdf" || /\.pdf$/i.test(original.name);
    const ehFoto = /^image\//i.test(original.type) || (!original.type && /\.(jpe?g|png|webp|heic|heif)$/i.test(original.name || ""));
    if (!ehPdf && !ehFoto) { avisar(`"${original.name}" não é foto nem PDF.`); continue; }
    const arquivo = ehPdf ? original : await saidaComprimirFoto(original);
    if (!arquivo) { avisar(`"${original.name}": formato de foto não aceito. Use JPG, PNG, WEBP ou HEIC.`); continue; }
    if (arquivo.size > SAIDA_MAX_ARQUIVO) { avisar(`"${original.name}" passa de 5 MB e não foi adicionado.`); continue; }
    if (r.anexos.reduce((t, a) => t + a.tamanho, 0) + arquivo.size > SAIDA_MAX_TOTAL) { avisar("Os anexos juntos passariam de 9 MB: este ficou de fora."); continue; }
    try {
      r.anexos.push({ filename: arquivo.name || (ehPdf ? "documento.pdf" : "foto.jpg"), contentType: ehPdf ? "application/pdf" : (arquivo.type || "image/jpeg").toLowerCase(),
        base64: await arquivoParaBase64(arquivo), url: URL.createObjectURL(arquivo), tamanho: arquivo.size });
    } catch (err) {
      avisar(`Não consegui ler "${original.name}".`);
    }
  }
  input.value = "";
}
function saidaEsquecer(id) {
  const r = saidaRascunhos.get(id);
  if (r) soltarAnexos(r.anexos);
  saidaRascunhos.delete(id);
}
function cobSaidaItem(s) {
  const r = saidaRascunho(s.id);
  const item = cobEl("div", "cob-fila-item cob-saida");
  // Topo: "Saiu", valor com "−", de qual CNPJ e o dia.
  const topo = cobEl("div", "cob-saida-topo");
  topo.append(cobEl("span", "cob-saida-selo", "↑ Saiu"), cobEl("strong", "cob-saida-valor", "− " + dinheiro(Math.abs(Number(s.valor) || 0))), cobEl("span", "cob-tag", s.conta));
  if (s.data) topo.append(cobEl("span", "cob-saida-dia", `${dataBonita(s.data).slice(0, 5)} · ${COB_SEMANA[cobData(s.data).getDay()]}`));
  item.append(topo);
  if (s.descricao) item.append(cobEl("p", "cob-saida-desc", s.descricao));
  // Pergunta com o nome colado no campo.
  const idCampo = "saida-texto-" + s.id;
  const rotulo = cobEl("label", "cob-saida-pergunta", "Do que se trata esta saída?");
  rotulo.htmlFor = idCampo;
  const campo = cobEl("textarea", "auto-altura cob-saida-campo");
  campo.id = idCampo;
  campo.rows = 2;
  campo.maxLength = 300;
  campo.placeholder = "Ex.: pagamento do ajudante da obra do Ed. Aurora";
  campo.value = r.texto;
  campo.dataset.saida = s.id;
  campo.addEventListener("input", () => { r.texto = campo.value; ajustarAlturaAuto(campo); });
  requestAnimationFrame(() => ajustarAlturaAuto(campo));
  const status = cobEl("small", "cob-saida-status");
  const avisar = (texto, tipo = "erro") => { status.textContent = texto; status.className = "cob-saida-status" + (tipo ? " " + tipo : ""); };
  // Anexos: galeria, câmera e PDF (inputs separados: no celular o "accept" de imagem abre a galeria direto e o
  // "capture" abre a câmera traseira).
  const lista = cobEl("div", "cob-saida-anexos");
  const desenharAnexos = () => {
    lista.innerHTML = "";
    r.anexos.forEach((a, i) => {
      const linha = cobEl("div", "chamado-anexo-item");
      if (a.contentType.startsWith("image/")) { const img = cobEl("img"); img.src = a.url; img.alt = ""; linha.append(img); }
      else linha.append(cobEl("span", "chamado-anexo-icone", "📄"));
      linha.append(cobEl("span", "chamado-anexo-nome", a.filename), cobEl("small", "cob-saida-tam", saidaTamanho(a.tamanho)));
      const tirar = cobBotao("×", () => { soltarAnexo(r.anexos[i]); r.anexos.splice(i, 1); desenharAnexos(); }, "chamado-anexo-remover");
      tirar.title = `Remover ${a.filename}`;
      tirar.setAttribute("aria-label", `Remover ${a.filename}`);
      linha.append(tirar);
      lista.append(linha);
    });
    lista.classList.toggle("hidden", !r.anexos.length);
  };
  const botoes = cobEl("div", "chamado-anexos-botoes cob-saida-botoes");
  const botaoArquivo = (rotulo, accept, captura, multiplo) => {
    const input = cobEl("input");
    input.type = "file";
    input.accept = accept;
    if (captura) input.setAttribute("capture", "environment");
    input.multiple = multiplo;
    input.className = "hidden";
    input.id = `saida-${captura ? "camera" : accept === "application/pdf" ? "pdf" : "galeria"}-${s.id}`;
    const lab = cobEl("label", "botao-secundario chamado-anexo-botao", rotulo);
    lab.htmlFor = input.id;
    lab.tabIndex = 0;
    ligarBotaoAnexoTeclado(lab);
    input.addEventListener("change", async () => {
      avisar("Preparando o anexo...", "");
      await saidaAdicionarArquivos(s, input, avisar);
      if (status.textContent === "Preparando o anexo...") avisar("", "");
      // A tela recarregou enquanto a foto era preparada: desenha de novo (o anexo está no rascunho).
      if (!item.isConnected && cobDados) cobDesenharFila(cobDados); else desenharAnexos();
    });
    botoes.append(input, lab);
  };
  botaoArquivo("🖼️ Galeria", "image/*", false, true);
  botaoArquivo("📷 Câmera", "image/*", true, false);
  botaoArquivo("📄 PDF", "application/pdf", false, true);
  desenharAnexos();
  const acoes = cobEl("div", "cob-fila-acoes cob-saida-acoes");
  const salvar = cobBotao("Salvar", async (b) => {
    const texto = campo.value.trim();
    if (!texto) { avisar("Escreva do que se trata esta saída."); campo.focus(); return; }
    b.disabled = true;
    avisar(r.anexos.length ? `Salvando com ${cobPlural(r.anexos.length, "anexo", "anexos")}...` : "Salvando...", "");
    let resp;
    try {
      resp = await pedirAoN8n("cobrancas", { acao: "responder-saida", saidaId: s.id, texto,
        anexos: JSON.stringify(r.anexos.map((a) => ({ filename: a.filename, contentType: a.contentType, base64: a.base64 }))) });
    } catch (err) {
      resp = { ok: false, mensagem: "Não consegui falar com o servidor. Nada foi perdido: toque em Salvar de novo." };
    }
    b.disabled = false;
    if (!resp || !resp.ok) { avisar((resp && resp.mensagem) || "Não consegui salvar agora. Tente de novo."); return; }
    saidaEsquecer(s.id);
    if (cobDados && Array.isArray(cobDados.saidas)) cobDados.saidas = cobDados.saidas.filter((x) => x.id !== s.id);
    mostrarToast(resp.mensagem || "Pronto: anotado no extrato.");
    if (cobDados) cobDesenharFila(cobDados);
    cobCarregar({ sincronizar: false }).catch(() => {});
  }, "");
  acoes.append(salvar);
  item.append(rotulo, campo, botoes, lista, acoes, status);
  return item;
}

// --- 2. Precisa de você ---
function cobFilaItens(d) {
  const itens = d.recebimentos || [];
  const porId = Object.fromEntries(itens.map((x) => [x.id, x]));
  const hoje = hojeISO();
  const fila = [];
  const add = (nivel, texto, botoes, ordem) => fila.push({ nivel, texto, botoes, ordem });
  for (const x of itens) {
    if (!cobAberta(x)) continue;
    const quem = x.cliente || "Cliente";
    if (x.asaasStatus === "ERRO") {
      add("erro", `${quem}: o boleto de ${dinheiro(x.valor)} não foi criado no Asaas${x.aviso ? ` (${x.aviso})` : ""}.`,
        [["Tentar de novo", (b) => cobTentarDeNovo(x, b)], ["Cancelar", (b) => cobCancelar(x, b)]], 0);
      continue;
    }
    if (x.aviso) {
      const botoes = [];
      if (/nota deste boleto foi cancelada/i.test(x.aviso) && x.asaasId) botoes.push(["Cancelar o boleto", (b) => cobCancelar(x, b)]);
      if (/por fora/i.test(x.aviso)) botoes.push(["Dar baixa", () => cobAbrirBaixa(x)]);
      botoes.push(["Ver", () => cobAbrir(x)]);
      add("aviso", `${quem}: ${x.aviso}`, botoes, 1);
    }
    // Expirado (mais de 30 dias): o aviso do servidor "Venceu há mais de 30 dias..." já cobre.
    if (cobVencida(x) && !cobExpirado(x)) {
      const dias = cobDias(x.vencimento, hoje);
      add("erro", `${quem}: boleto de ${dinheiro(x.valor)} venceu há ${cobPlural(dias, "dia", "dias")}. Hoje sai por ${dinheiro(cobValorHoje(x))}, com multa e juros.`,
        [["Lembrar no WhatsApp", () => cobWhatsapp(x)], ["Recebi por fora", () => cobAbrirBaixa(x)]], 2);
    } else if (x.asaasId && !cobExpirado(x) && !x.vistoEm && x.vencimento && cobDias(hoje, x.vencimento) <= 2) {
      const quando = x.vencimento === hoje ? "vence hoje" : x.vencimento === cobSomaDias(hoje, 1) ? "vence amanhã" : `vence ${cobDiaCurto(x.vencimento)}`;
      add("aviso", `${quem}: ${quando} e ninguém abriu o boleto ainda.`, [["Mandar no WhatsApp", () => cobWhatsapp(x)]], 3);
    }
    if (x.asaasId && x.origem === "nota" && !x.notaId && !x.arquivoId && Date.now() - new Date(x.criadoEm).getTime() > 10 * 60000) {
      add("aviso", `${quem}: boleto de ${dinheiro(x.valor)} criado, mas a nota fiscal não saiu.`,
        [["Emitir a nota", () => cobEmitirNotaDoBoleto(x)], ["Cancelar o boleto", (b) => cobCancelar(x, b)]], 1);
    }
  }
  for (const c of d.conciliacao || []) {
    const de = `${dinheiro(c.valor)} no Asaas do ${c.conta}${c.pagador ? ` (${c.pagador})` : ""} em ${dataBonita(c.data).slice(0, 5)}`;
    const s = c.sugestao && porId[c.sugestao];
    if (c.status === "pendente" && s) {
      add("info", `Entrou ${de}. É de ${s.cliente || "?"} · ${cobOrigemTexto(s)}?`,
        [["Sim, dar baixa", (b) => cobConciliar(c, s, b)], ["É de outra", () => cobEscolherPar(c)], ["Não é de nenhuma", () => cobClassificar(c, "avulso")]], 4);
    } else {
      // PIX sem cobrança (28/11/2026): quem diz o que é o dinheiro é sempre o dono. Da 2ª vez do mesmo pagador, sugere igual.
      const ant = c.anterior;
      const bate = (c.chamados || []).find((h) => h.bate);
      const dica = ant ? ` Da última vez: ${COB_TIPO_PIX[ant.tipo] || ant.tipo}${ant.tipo === "transferencia" ? (ant.contar ? " (contou)" : " (não contou)") : ""}${ant.texto ? ` · ${ant.texto}` : ""}.`
        : bate ? ` Parece o chamado nº ${bate.numero}${bate.cliente ? ` (${bate.cliente})` : ""}.` : "";
      const botoes = [];
      if (ant) botoes.push(["Igual da última vez", (b) => cobIgualAnterior(c, b)]);
      botoes.push(["Serviço avulso", () => cobClassificar(c, "avulso")], ["Transferência / anotar", () => cobAnotarOuTransferir(c)],
        ["Ligar a uma cobrança", () => cobEscolherPar(c)]);
      add("info", `Entrou ${de} sem cobrança no sistema.${dica}`, botoes, 5);
    }
  }
  // Saídas do Asaas sem explicação (29/11/2026): cartão próprio, com a pergunta, o campo e os anexos.
  for (const s of d.saidas || []) fila.push({ nivel: "saida", texto: "", botoes: [], ordem: 3.5, montar: () => cobSaidaItem(s) });
  if ((d.notasSemConta || []).length) {
    // Também as NFS-e trazidas de fora (PDF adicionado na pasta do cliente, 22/11/2026).
    const n = d.notasSemConta.length;
    const fora = d.notasSemConta.filter((x) => x.importada).length;
    const quais = fora === n ? cobPlural(n, "nota adicionada de fora", "notas adicionadas de fora")
      : fora ? `${cobPlural(n, "nota", "notas")} (${fora} adicionada${fora === 1 ? "" : "s"} de fora)` : cobPlural(n, "nota emitida antes das cobranças", "notas emitidas antes das cobranças");
    add("info", `${quais} ${n === 1 ? "ainda não está" : "ainda não estão"} no A receber. Diga o que já recebeu.`,
      [["Organizar", () => cobOrganizarAntigas()]], 6);
  }
  return fila.sort((a, b) => a.ordem - b.ordem);
}

// Sininho do menu Financeiro (dono, 24/11/2026): aparece quando o "Precisa de você" tem algo e some quando zera.
// Desde 29/11/2026 conta também os boletos pagos que o dono ainda não marcou como vistos.
function cobSinoDoMenu(n, pagos = 0) {
  const total = n + pagos;
  const partes = [];
  if (n) partes.push(`${n === 1 ? "1 coisa precisa" : n + " coisas precisam"} de você`);
  if (pagos) partes.push(pagos === 1 ? "1 boleto pago para ver" : `${pagos} boletos pagos para ver`);
  document.querySelectorAll("[data-sino-financeiro]").forEach((el) => {
    el.classList.toggle("hidden", !total);
    el.title = total ? `${partes.join(" e ")} no Financeiro` : "";
  });
}
// O dono vê o sininho sem abrir o Financeiro: lê as cobranças ao entrar e de 5 em 5 minutos (só a leitura do banco;
// a conferência com o Asaas continua a de sempre).
let cobSinoTimer = null;
function cobSinoVigiar(dono) {
  clearInterval(cobSinoTimer);
  cobSinoTimer = null;
  if (!dono) { cobSinoDoMenu(0); return; }
  cobCarregar({ sincronizar: false }).catch(() => {});
  cobSinoTimer = setInterval(() => { if (!document.hidden) cobCarregar({ sincronizar: false }).catch(() => {}); }, 5 * 60000);
}

let cobFilaAberta = false; // "Precisa de você" começa fechada toda vez (29/11/2026, dono); não lembra entre visitas
try { localStorage.removeItem("cob_fila_aberta"); } catch (e) {}
function cobDesenharFila(d) {
  const destino = cobEls.fila;
  // Escrevendo a resposta de uma saída quando a tela recarrega sozinha: o texto está no rascunho; o cursor volta ao campo.
  const ativo = document.activeElement;
  const voltarPara = ativo && destino.contains(ativo) && ativo.dataset && ativo.dataset.saida ? { id: ativo.id, ini: ativo.selectionStart, fim: ativo.selectionEnd } : null;
  destino.innerHTML = "";
  const fila = cobFilaItens(d);
  // Saída que já sumiu da fila (respondida em outro aparelho ou direto no extrato): o rascunho dela sai também.
  for (const id of [...saidaRascunhos.keys()]) if (!(d.saidas || []).some((s) => s.id === id)) saidaEsquecer(id);
  cobSinoDoMenu(fila.length, (d.pagosNaoVistos || []).length);
  destino.classList.toggle("hidden", !fila.length);
  if (!fila.length) return;
  destino.className = "painel-cartao cob-fila";
  // Tocar no título abre e fecha a lista (28/11/2026, pedido do dono). Lembra a escolha neste aparelho.
  const lado = cobEl("span", "cob-fila-lado");
  const seta = cobEl("span", "cob-fila-seta" + (cobFilaAberta ? " aberta" : ""));
  seta.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  // O número faz parte da frase, sempre antes dela (20/12/2026, dono), igual ao "3 boletos expirados".
  lado.append(seta);
  cobCab(destino, `${fila.length} ${fila.length === 1 ? "precisa" : "precisam"} de você`, "245, 166, 35", COB_IC.sino, lado);
  const cab = destino.lastElementChild;
  cab.classList.add("cob-cab-abre");
  cab.tabIndex = 0;
  cab.setAttribute("role", "button");
  cab.setAttribute("aria-expanded", cobFilaAberta ? "true" : "false");
  cab.title = cobFilaAberta ? "Fechar a lista" : "Abrir a lista";
  const alternar = () => {
    cobFilaAberta = !cobFilaAberta;
    cobDesenharFila(cobDados);
  };
  cab.addEventListener("click", alternar);
  cab.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); alternar(); } });
  if (!cobFilaAberta) return;
  const mostrar = cobFilaTudo ? fila : fila.slice(0, 6);
  for (const f of mostrar) {
    if (f.montar) { destino.append(f.montar()); continue; }
    const linha = cobEl("div", `cob-fila-item cob-${f.nivel}`);
    linha.append(cobEl("p", "cob-fila-texto", f.texto));
    const acoes = cobEl("div", "cob-fila-acoes");
    f.botoes.forEach(([rotulo, fn], i) => acoes.append(cobBotao(rotulo, fn, i === 0 ? "" : "botao-secundario")));
    linha.append(acoes);
    destino.append(linha);
  }
  if (fila.length > 6) destino.append(cobBotao(cobFilaTudo ? "Mostrar menos" : `Mostrar todos (${fila.length})`, () => { cobFilaTudo = !cobFilaTudo; cobDesenharFila(cobDados); }, "cob-link"));
  const campo = voltarPara && document.getElementById(voltarPara.id);
  if (campo) { campo.focus(); try { campo.setSelectionRange(voltarPara.ini, voltarPara.fim); } catch (err) { /* campo sem seleção */ } }
}

// --- Boletos pagos (29/11/2026, pedido do dono) ---
// Bloco verde próprio, logo abaixo dos cartões e separado do "Precisa de você": cada boleto do Asaas que o cliente
// pagou (no boleto ou no PIX do próprio boleto; ou entrada no Asaas ligada a ele), do pagamento mais recente para o
// mais antigo, até o dono tocar "Visto ✓". Baixa feita à mão, PIX avulso e transferência não entram (o banco decide:
// cob_pagos_nao_vistos). Sem nenhum, o bloco some.
const COB_IC_PAGO = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.6 2.6L16 9.6"/></svg>';
function cobPagoPrazo(x) {
  if (x.atrasoDias == null) return null;
  if (!x.atrasoDias) return { texto: "pago no prazo", classe: "ok" };
  return { texto: `pago com ${cobPlural(x.atrasoDias, "dia", "dias")} de atraso`, classe: "atraso" };
}
function cobLinhaPago(x) {
  const linha = cobEl("div", "cob-pago-item");
  linha.tabIndex = 0;
  linha.setAttribute("role", "button");
  linha.title = "Ver os detalhes e o histórico";
  // Data do pagamento, como na página Recebidos.
  const data = cobEl("span", "rec-data cob-pago-data");
  if (x.dataRecebimento) data.append(cobEl("strong", "", dataBonita(x.dataRecebimento).slice(0, 5)), cobEl("small", "", COB_SEMANA[cobData(x.dataRecebimento).getDay()]));
  // Quem pagou e do quê.
  const meio = cobEl("span", "cob-pago-meio");
  const nome = cobEl("span", "rec-cliente-nome");
  nome.append(cobEl("strong", "", x.cliente || "Cliente"));
  if (x.emissor) nome.append(cobEl("span", "cob-tag", x.emissor));
  if (x.parcelas > 1) nome.append(cobEl("span", "cob-pago-parcela", `${x.parcela} de ${x.parcelas}`));
  meio.append(nome);
  const partes = [cobOrigemTexto(x)];
  const servico = cobDescricaoCurta(x);
  if (servico) partes.push(servico);
  meio.append(cobEl("small", "cob-pago-servico", partes.join(" · ")));
  // Vencimento e se foi no prazo (com multa e juros recebidos, quando houver).
  const prazo = cobEl("span", "cob-pago-prazo");
  if (x.vencimento) prazo.append(cobEl("span", "cob-pago-venc", `${x.vencimento < hojeISO() ? "Venceu" : "Vence"} em ${dataBonita(x.vencimento).slice(0, 5)}`));
  const p = cobPagoPrazo(x);
  if (p) prazo.append(cobEl("span", "cob-pago-selo " + p.classe, p.texto));
  if (Number(x.multaJuros) > 0) prazo.append(cobEl("span", "cob-pago-multa", `+ ${dinheiro(x.multaJuros)} de multa e juros`));
  if (prazo.childElementCount) meio.append(prazo);
  // Como pagou e quando a baixa entrou no sistema.
  const como = cobEl("small", "cob-pago-como", recComoPagou(x));
  const marcou = recQuandoMarcou(x);
  if (marcou) como.append(" · " + marcou);
  meio.append(como);
  // Valor pago, o que ficou depois da taxa e o "Visto ✓".
  const lado = cobEl("span", "cob-pago-lado");
  const valor = cobEl("span", "rec-valor cob-pago-valor");
  valor.append(cobEl("strong", "", dinheiro(x.valorPago ?? x.valor)));
  const liq = x.valorLiquido ?? x.valorPago ?? x.valor;
  if (Number(liq) !== Number(x.valorPago ?? x.valor)) valor.append(cobEl("small", "", `ficou ${dinheiro(liq)}`));
  const visto = cobBotao("Visto ✓", (b) => cobMarcarPago({ id: x.id }, b), "cob-pago-visto");
  visto.setAttribute("aria-label", `Marcar como visto o pagamento de ${x.cliente || "cliente"}`);
  lado.append(valor, visto);
  linha.append(data, meio, lado);
  linha.addEventListener("click", () => cobAbrir(x));
  linha.addEventListener("keydown", (ev) => { if (ev.target === linha && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); cobAbrir(x); } });
  return linha;
}
function cobDesenharPagos(d) {
  const destino = cobEls.pagos;
  if (!destino) return;
  destino.innerHTML = "";
  const lista = d.pagosNaoVistos || [];
  destino.className = "painel-cartao cob-pagos" + (lista.length ? "" : " hidden");
  if (!lista.length) return;
  const lado = cobEl("span", "cob-fila-lado");
  lado.append(cobEl("span", "cob-contagem cob-pagos-contagem", String(lista.length)));
  cobCab(destino, "Boletos pagos", "62, 207, 142", COB_IC_PAGO, lado);
  const topo = cobEl("div", "cob-pagos-topo");
  topo.append(cobEl("span", "cob-pagos-total", `${cobPlural(lista.length, "boleto pago", "boletos pagos")} · ${dinheiro(cobSoma(lista, (x) => x.valorPago ?? x.valor))}`));
  // Com um só, o "Visto ✓" da linha já resolve.
  if (lista.length > 1) topo.append(cobBotao("Marcar todos como vistos", (b) => cobMarcarPago({ todos: "sim" }, b), "cob-pagos-todos"));
  destino.append(topo);
  const caixa = cobEl("div", "cob-pagos-lista");
  for (const x of lista) caixa.append(cobLinhaPago(x));
  destino.append(caixa);
}
// Some na hora da tela (e do sininho); se o servidor não aceitar, a lista volta como estava no banco.
async function cobMarcarPago(dados, botao) {
  if (cobDados) {
    cobDados.pagosNaoVistos = dados.todos ? [] : (cobDados.pagosNaoVistos || []).filter((x) => x.id !== dados.id);
    cobDesenharPagos(cobDados);
    cobSinoDoMenu(cobFilaItens(cobDados).length, cobDados.pagosNaoVistos.length);
  }
  const r = await cobPedir({ acao: "marcar-visto-pago", ...dados }, botao, null);
  if (!r) cobCarregar({ sincronizar: false }).catch(() => {});
}

// --- Se foi por e-mail (25/11/2026): o último envio pelo sistema, automático ou manual ---
function cobEmailTexto(x) {
  if (x.status !== "Pendente") return null;
  const e = x.email;
  const dia = e && e.quando ? " em " + dataBonita(String(e.quando).slice(0, 10)).slice(0, 5) : "";
  if (!e) return cobTemBoleto(x) || x.origem === "nota" ? { texto: "✉ Não enviado por e-mail pelo sistema", classe: "" } : null;
  const t = { "email-criado": ["Boleto enviado por e-mail", "automático"], "lembrete": ["Lembrete de véspera enviado por e-mail", "automático"],
    "email-atraso": ["Aviso de atraso enviado por e-mail", "automático"], "email-nota": ["Nota enviada por e-mail", "manual"] }[e.tipo];
  if (t) return { texto: `✉ ${t[0]}${dia} · ${t[1]}`, classe: "ok" };
  if (e.tipo === "sem-email") return { texto: "✉ Não enviado: cliente sem e-mail do financeiro", classe: "erro" };
  return { texto: `✉ O e-mail falhou${dia} · o sistema tenta de novo`, classe: "erro" };
}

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
function cobRecolher(destino, chave, quantos) {
  const botao = cobEl("button", "cob-abre-lista");
  botao.type = "button";
  const caixa = cobEl("div", "cob-lista-recolhe");
  const mostrar = () => {
    const aberta = Boolean(cobListaAberta[chave]);
    caixa.hidden = !aberta;
    botao.setAttribute("aria-expanded", String(aberta));
    botao.innerHTML = `<span>${aberta ? "Esconder a lista" : "Ver a lista (" + escapeHtml(quantos) + ")"}</span>`
      + '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
    botao.classList.toggle("aberta", aberta);
  };
  botao.addEventListener("click", () => {
    cobListaAberta[chave] = !cobListaAberta[chave];
    mostrar();
  });
  mostrar();
  destino.append(botao, caixa);
  return caixa;
}
// --- 4. (25/11/2026) O cartão "Notas e recibos sem boleto" saiu: tudo dele está no "Sem previsão" do Tudo a receber. ---

// --- 5. Tudo a receber por dia, semana ou mês ---
const cobPeriodoAbertos = new Set();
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
let cobAnotadasAberta = true; // desde 29/11/2026 é página própria (aberta pelo cartãozinho do Recebido no mês)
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
  textos.append(rotulo, cobEl("span", "kpi-valor", dinheiro(cobSoma(lista))));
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
  lista.forEach((x) => caixa.append(cobLinha(x)));
  destino.append(caixa);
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
  lista.forEach((x) => caixa.append(cobLinha(x)));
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
  if (cobTudoAberto) lado.append(seletor);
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
  filtros.append(segCnpj, busca);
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
  const canceladas = todos.filter((x) => x.status === "Cancelado");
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
  resumo.textContent = itens.length
    // 28/11/2026 (dono): deixar claro que o vencido já está DENTRO do total.
    ? `${cobPlural(itens.length, "conta", "contas")} a receber: ${dinheiro(cobSoma(itens, cobValorAReceber))} no total${vencidos.length ? `, já incluindo ${dinheiro(cobSoma(vencidos, cobValorHoje))} de vencidos (com multa e juros de hoje)` : ""}${filtrando ? " (com o filtro)" : ""}.`
    : filtrando ? "Nada a receber com esse filtro." : "Nada a receber agora.";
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
    caixa("previstos", linhaDe("Previstos para receber (boletos)", previstos.length ? cobPlural(previstos.length, "boleto", "boletos") : "nenhum", cobSoma(previstos), totalGeral), tabela, "cob-l-previsto");
  }
  {
    const corpo = cobEl("div", "cob-t-corpo");
    if (!semPrevisao.length) corpo.append(cobEl("p", "doc-hint", "Nenhuma nota ou recibo sem boleto a receber."));
    // A explicação da baixa e "há N dias" em cada conta.
    const interAinda = !((d.contas || {})["CNPJ 1"] || {}).notasPeloAsaas;
    corpo.append(cobEl("p", "doc-hint cob-t-explica", "Dá baixa sozinho quando o próprio cliente paga no Asaas o valor exato; se quem paga é outro (a administradora, por exemplo), aparece em \"Precisa de você\" para você confirmar"
      + (interAinda ? "; o que cai no Inter, marque você." : ".")));
    semPrevisao.slice().sort(porData).forEach((x) => {
      const linha = cobLinha(x);
      const dias = Math.max(0, cobDias(String(x.criadoEm).slice(0, 10), hojeISO()));
      linha.querySelector(".cob-linha-sub").textContent += ` · há ${cobPlural(dias, "dia", "dias")}`;
      corpo.append(linha);
    });
    caixa("sem", linhaDe("Sem previsão (notas e recibos sem boleto)", semPrevisao.length ? cobPlural(semPrevisao.length, "conta", "contas") : "nenhuma", cobSoma(semPrevisao), totalGeral), corpo, "cob-l-sem");
  }
  // Vencidos sempre à vista (28/11/2026, dono), mesmo sem nenhum; por último desde 29/11/2026 (dono).
  {
    const corpoV = vencidos.length ? listaSimples(vencidos) : cobEl("div", "cob-t-corpo");
    if (!vencidos.length) corpoV.append(cobEl("p", "doc-hint", "Nenhum boleto vencido."));
    if (vencidos.length) corpoV.prepend(cobEl("p", "doc-hint cob-t-explica", "Ainda podem ser pagos (até 30 dias depois do vencimento). O total já está com a multa e os juros de hoje."));
    caixa("vencidos", linhaDe("Vencidos (cobrar)", vencidos.length ? cobPlural(vencidos.length, "boleto", "boletos") : "nenhum", cobSoma(vencidos, cobValorHoje), totalGeral), corpoV, "cob-l-vencido");
  }
  // Recebidas (últimos 2 a 3 meses) e canceladas (últimos 45 dias): mais nova primeiro.
  const maisNova = (a, b) => String(b.dataRecebimento || b.criadoEm).localeCompare(String(a.dataRecebimento || a.criadoEm));
  // Recebidas saíram daqui (28/11/2026, dono): ficam só na página do cartão "Recebido no mês".
  if (canceladas.length) {
    caixa("canceladas", linhaDe("Canceladas (últimos 45 dias)", cobPlural(canceladas.length, "conta", "contas"), cobSoma(canceladas), totalGeral),
      listaSimples(canceladas, maisNova), "cob-l-cancelado");
  }
  destino.append(caixas);
}

// --- 6. Lista completa com filtros ---
function cobDesenharLista(d) {
  const destino = cobEls.lista;
  destino.innerHTML = "";
  cobCab(destino, "Todas as cobranças", "154, 160, 180", COB_IC.lista);
  const filtros = cobEl("div", "cob-filtros");
  const seg = (opcoes, atual, aoEscolher) => {
    const s = cobEl("div", "cob-seg");
    opcoes.forEach(([v, r]) => s.append(cobBotao(r, () => { aoEscolher(v); cobDesenharLista(cobDados); }, atual === v ? "cob-seg-ativo" : "")));
    return s;
  };
  filtros.append(
    seg([["abertas", "A receber"], ["vencidas", "Vencidas"], ["recebidas", "Recebidas"], ["canceladas", "Canceladas"], ["todas", "Todas"]], cobFiltro.status, (v) => { cobFiltro.status = v; }),
    seg([["", "Os dois CNPJs"], ["CNPJ 1", "CNPJ 1"], ["CNPJ 2", "CNPJ 2"]], cobFiltro.cnpj, (v) => { cobFiltro.cnpj = v; }));
  const busca = cobEl("input", "cob-busca");
  busca.type = "text";
  busca.setAttribute("aria-label", "Buscar cobrança");
  busca.placeholder = "Buscar por cliente, nota ou serviço";
  busca.value = cobFiltro.busca;
  busca.addEventListener("input", () => { cobFiltro.busca = busca.value; cobDesenharLinhasDaLista(cobDados, caixa, rodape); });
  filtros.append(busca);
  const abertas = (d.recebimentos || []).filter((x) => cobAberta(x) && !cobSemPrevisao(x));
  const semPrev = (d.recebimentos || []).filter(cobSemPrevisao).length;
  const recebidas = (d.recebimentos || []).filter((x) => x.status === "Recebido").length;
  destino.append(cobEl("p", "doc-hint cob-sem-previsao", `${cobPlural(abertas.length, "boleto", "boletos")} a receber, somando ${dinheiro(cobSoma(abertas))}`
    + (recebidas ? `, e ${cobPlural(recebidas, "recebida", "recebidas")} nos últimos meses.` : ".")
    + (semPrev ? (semPrev === 1 ? ' A conta sem previsão fica no "Tudo a receber".' : ` As ${semPrev} contas sem previsão ficam no "Tudo a receber".`) : "")));
  const recolhe = cobRecolher(destino, "todas", "com filtros e busca");
  const caixa = cobEl("div", "cob-lista");
  const rodape = cobEl("p", "doc-hint cob-rodape");
  recolhe.append(filtros, caixa, rodape);
  cobDesenharLinhasDaLista(d, caixa, rodape);
}
function cobDesenharLinhasDaLista(d, caixa, rodape) {
  const termo = normalizarTexto(cobFiltro.busca || "");
  const lista = (d.recebimentos || []).filter((x) => {
    if (cobSemPrevisao(x)) return false; // ficam no "Tudo a receber"
    if (cobFiltro.cnpj && x.emissor !== cobFiltro.cnpj) return false;
    if (cobFiltro.status === "abertas" && !cobAberta(x)) return false;
    if (cobFiltro.status === "vencidas" && !cobVencida(x)) return false;
    if (cobFiltro.status === "recebidas" && x.status !== "Recebido") return false;
    if (cobFiltro.status === "canceladas" && x.status !== "Cancelado") return false;
    if (termo && !normalizarTexto(`${x.cliente} ${x.descricao} ${x.notaNumero || ""} ${x.documento || ""}`).includes(termo)) return false;
    return true;
  });
  caixa.innerHTML = "";
  lista.forEach((x) => caixa.append(cobLinha(x)));
  if (!lista.length) caixa.append(cobEl("p", "doc-hint", "Nada com esses filtros."));
  rodape.textContent = `${cobPlural(lista.length, "cobrança", "cobranças")} · ${dinheiro(cobSoma(lista))}`;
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

// Entrada sem cobrança (22/11/2026): o dono escreve de onde e por que veio o dinheiro (ex.: "saldo do Inter").
// Fica guardada e sai da fila, sem entrar no faturamento.
function cobAnotar(c) {
  let campo;
  cobAbrirDialogo({
    titulo: "De onde veio este dinheiro?",
    texto: `Entrou ${dinheiro(c.valor)} no Asaas do ${c.conta}${c.pagador ? ` (${c.pagador})` : ""} em ${dataBonita(c.data)}. Escreva de onde e por que veio. Não entra no faturamento; se for pagamento de uma nota, use "Ligar a uma cobrança".`,
    botaoOk: "Guardar",
    montar: (campos) => {
      campo = cobCampo(campos, "De onde e por quê", "text", c.anotacao || "", { maxLength: 300, placeholder: "Ex.: saldo do Inter; pagamento da NF 438 recebido no Inter" });
    },
    aoConfirmar: async () => {
      const texto = campo.value.trim();
      if (!texto) return "Escreva de onde veio o dinheiro.";
      const r = await cobPedir({ acao: "ignorar", conciliacaoId: c.id, texto }, null, "Entrada anotada.");
      return r ? "" : "Não deu certo: tente de novo.";
    },
  });
}
async function cobIgnorar(c, botao) {
  await cobPedir({ acao: "ignorar", conciliacaoId: c.id }, botao, "Deixada de lado.");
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

// Toda abertura passa pelo login por e-mail e senha (conta.html). O endereço
// antigo sistema.html#senha cai aqui também, e é levado para o Entrar.
iniciarComLogin();

// ----- "Aprimorar descrição" (23/11/2026, pedido do dono) -----
// Só ao clicar: o texto vai ao fluxo "App - Aprimorar texto" (Claude Haiku 5.5, o modelo mais barato, resposta curta)
// e volta corrigido e mais técnico, direto no campo. "Desfazer" no aviso devolve o que estava escrito. Para não gastar
// à toa: não manda campo vazio, nem de novo o texto que acabou de voltar aprimorado. Vale para o recibo, a nota
// (Serviço feito), os itens do orçamento (um por um, de uma vez só) e o "O que está incluso" do orçamento do chamado.
const aprimorados = new WeakMap(); // campo -> último texto que voltou aprimorado
function ligarAprimorar(botao, campos, opcoes = {}) {
  const rotulo = botao.querySelector("span");
  const rotuloOriginal = rotulo.textContent;
  botao.addEventListener("click", async () => {
    const lista = campos().filter((c) => c.value.trim().length >= 3 && (aprimorados.get(c) !== c.value.trim() || (opcoes.precisa && opcoes.precisa(c))));
    if (!lista.length) {
      const algum = campos().some((c) => c.value.trim().length >= 3);
      if (algum) mostrarToast(campos().length > 1 ? "Estas descrições já foram aprimoradas." : "Este texto já foi aprimorado.");
      else { mostrarToast("Escreva a descrição primeiro.", null, "erro"); const c = campos()[0]; if (c) c.focus(); }
      return;
    }
    botao.disabled = true;
    botao.classList.add("trabalhando");
    rotulo.textContent = "Aprimorando...";
    const antes = new Map();
    let erro = "";
    try {
      for (const campo of lista) {
        const original = campo.value.trim();
        let r;
        try { r = await pedirAoN8n("aprimorar-texto", { texto: original, ...(opcoes.corpo || {}) }); } catch (err) { erro = "Não foi possível falar com o servidor do PC."; break; }
        if (!r || !r.ok || !r.texto) { erro = (r && r.mensagem) || "Não consegui aprimorar agora."; break; }
        if (campo.value.trim() !== original) continue; // mudou enquanto aprimorava: não atropela
        antes.set(campo, campo.value);
        campo.value = r.texto;
        aprimorados.set(campo, r.texto);
        if (opcoes.aoVoltar) opcoes.aoVoltar(campo, r);
        campo.dispatchEvent(new Event("input", { bubbles: true }));
      }
      if (antes.size) {
        mostrarToast(antes.size > 1 ? `${antes.size} descrições aprimoradas.` : "Descrição aprimorada.", { rotulo: "Desfazer", aoClicar: () => {
          for (const [campo, valor] of antes) { campo.value = valor; campo.dispatchEvent(new Event("input", { bubbles: true })); }
        } });
      }
      if (erro) setTimeout(() => mostrarToast(erro, null, "erro"), antes.size ? 2500 : 0);
    } finally {
      botao.disabled = false;
      botao.classList.remove("trabalhando");
      rotulo.textContent = rotuloOriginal;
    }
  });
}
document.querySelectorAll("[data-aprimorar]").forEach((botao) => {
  const campo = document.getElementById(botao.dataset.aprimorar);
  if (campo) ligarAprimorar(botao, () => [campo]);
});
// Nota (26/11/2026): a mesma chamada devolve também os valores lidos do texto (só total, material incluso ou
// separado). A IA só copia os números; o n8n confere que cada um está no texto e faz as somas.
document.querySelectorAll("[data-aprimorar-nota]").forEach((botao) => {
  const campo = document.getElementById(botao.dataset.aprimorarNota);
  if (campo) ligarAprimorar(botao, () => [campo], { corpo: { modo: "nota" }, precisa: () => !nfValoresValidos(), aoVoltar: (c, r) => nfAplicarValores(r.valores, r.texto) });
});
// Microfone (pedido do dono, 26/11/2026): fala em vez de digitar, pelo reconhecimento de voz do próprio navegador (grátis,
// sem IA paga). Toca: grava (botão vermelho piscando) e o texto vai aparecendo no campo, depois do que já estava escrito.
// Toca de novo: para e já toca no botão de aprimorar (data-depois). Navegador sem reconhecimento de voz: o botão some.
const ReconhecedorDeVoz = window.SpeechRecognition || window.webkitSpeechRecognition;
// data-microfone-lista (orçamento, 27/11/2026): vários campos iguais; a fala vai para o tocado por último ou o primeiro vazio.
document.querySelectorAll("[data-microfone], [data-microfone-lista]").forEach((botao) => {
  const lista = botao.dataset.microfoneLista;
  if (!lista && !document.getElementById(botao.dataset.microfone)) return;
  let ultimoTocado = null;
  if (lista) document.addEventListener("focusin", (e) => { if (e.target.matches && e.target.matches(lista)) ultimoTocado = e.target; });
  const acharCampo = () => {
    if (!lista) return document.getElementById(botao.dataset.microfone);
    const todos = [...document.querySelectorAll(lista)];
    if (ultimoTocado && todos.includes(ultimoTocado)) return ultimoTocado;
    return todos.find((c) => !c.value.trim()) || todos[todos.length - 1] || null;
  };
  let campo = null;
  if (!ReconhecedorDeVoz) { botao.classList.add("hidden"); return; }
  const rotulo = botao.querySelector("span");
  const juntar = (a, b) => [String(a).trim(), String(b).trim()].filter(Boolean).join(" ");
  let rec = null, gravando = false, base = "", falado = "", negado = false;
  const mostrar = (provisorio) => {
    campo.value = juntar(base, juntar(falado, provisorio || ""));
    campo.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const visual = (ligado) => {
    botao.classList.toggle("gravando", ligado);
    botao.setAttribute("aria-pressed", String(ligado));
    rotulo.textContent = ligado ? "Gravando... toque para parar" : "Falar";
  };
  const terminar = () => {
    rec = null;
    visual(false);
    mostrar("");
    if (falado && !negado) {
      const depois = botao.dataset.depois && document.querySelector(botao.dataset.depois);
      if (depois && !depois.disabled) depois.click();
    }
  };
  const comecar = () => {
    rec = new ReconhecedorDeVoz();
    rec.lang = "pt-BR";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let provisorio = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) falado = juntar(falado, t); else provisorio += t;
      }
      mostrar(provisorio);
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        negado = true;
        gravando = false;
        mostrarToast("O microfone está bloqueado. Libere o microfone para o sistema nas permissões do navegador.", null, "erro");
      } else if (e.error === "network") {
        gravando = false;
        mostrarToast("Sem internet para reconhecer a fala. Tente de novo ou digite.", null, "erro");
      }
    };
    // O navegador para sozinho depois de um silêncio: se a pessoa não tocou em parar, continua gravando.
    rec.onend = () => {
      if (gravando) { try { rec.start(); return; } catch (err) { gravando = false; } }
      terminar();
    };
    rec.start();
  };
  botao.addEventListener("click", () => {
    if (gravando || rec) {
      gravando = false;
      if (rec) rec.stop();
      return;
    }
    campo = acharCampo();
    if (!campo) return;
    base = campo.value;
    falado = "";
    negado = false;
    gravando = true;
    visual(true);
    try { comecar(); } catch (err) { gravando = false; terminar(); }
  });
});
document.querySelectorAll("[data-aprimorar-lista]").forEach((botao) => {
  ligarAprimorar(botao, () => [...document.querySelectorAll(botao.dataset.aprimorarLista)]);
});

// ----- Atualização automática entre telas (26/11/2026, pedido do dono) -----
// Terminou uma ação que grava algo (emitir nota, criar boleto, salvar, excluir...): uns segundos depois, as outras
// telas que já foram abertas e estão escondidas buscam os dados de novo sozinhas, em segundo plano (a da frente já se
// atualiza pelo próprio botão que gravou). Na volta ao app, a da frente também, se não houver nada sendo digitado nela;
// senão, fica marcada e recarrega quando for aberta de novo.
// Voltar ao app depois de 1 minuto fora (ex.: mexeu pelo celular) faz o mesmo, para pegar o que mudou em outro aparelho.
// "gerar-recorrentes" grava, mas roda sozinho toda vez que o Financeiro carrega: contar ele faria as telas recarregarem sem parar.
const AUTO_LEITURA_CAMINHO = /^(listar-|detalhe-|consultar-|aprimorar-|asaas-extrato|gerar-recorrentes)/;
// (30/11/2026: "recebido-ano", do gráfico do Início, é só leitura; antes recarregava todas as telas a cada abertura.)
const AUTO_LEITURA_ACAO = new Set(["listar", "painel", "historico", "cliente", "carregar", "preparar", "faturamento",
  "conferir", "recebidos", "recebido-ano", "preparar-email", "resumo", "sincronizar"]);
function autoMudaDados(caminho, dados) {
  if (AUTO_LEITURA_CAMINHO.test(caminho)) return false;
  const acao = dados && typeof dados.acao === "string" ? dados.acao : "";
  return !AUTO_LEITURA_ACAO.has(acao);
}
// Chamados e Agenda usam a mesma lista: busca uma vez só por rodada.
let autoChamadosEm = 0;
function autoChamados() {
  if (!chamadosPaginaCarregada || Date.now() - autoChamadosEm < 1000) return;
  autoChamadosEm = Date.now();
  carregarChamados();
}
// O que cada tela recarrega (só o que já foi carregado alguma vez; tela nunca aberta carrega ao abrir, como sempre).
const AUTO_TELAS = {
  inicio: () => painelCarregar(true),
  financeiro: () => {
    if (cobDados) cobCarregar({ sincronizar: false }).catch(() => {});
    if (financeiroCarregado) carregarFinanceiro();
  },
  documentos: () => { if (nfLista.children.length || nfAmbiente) carregarNotas(); },
  chamados: autoChamados,
  agenda: autoChamados,
  veiculo: () => { if (veiculoCarregado) carregarVeiculo(); },
};
const autoPendentes = new Set();
let autoTimer = null;
function autoTelaVisivel(nome) {
  const p = document.getElementById(`page-${nome}`);
  return !!p && !p.classList.contains("hidden");
}
function autoPodeMexer(nome) {
  if (!autoTelaVisivel(nome)) return true; // escondida: redesenhar não atrapalha ninguém
  const p = document.getElementById(`page-${nome}`);
  const foco = document.activeElement;
  if (foco && p.contains(foco) && foco.matches("input, textarea, select, [contenteditable]")) return false;
  try { if (pendenteDeSalvar()) return false; } catch (e) { /* sem formulário aberto */ }
  return true;
}
function autoRodar(nome) {
  if (!autoPodeMexer(nome)) { autoPendentes.add(nome); return; }
  autoPendentes.delete(nome);
  try { AUTO_TELAS[nome](); } catch (e) { /* tela ainda não montada: abre carregando, como sempre */ }
}
let autoComVisivel = false;
let autoRodouEm = 0;
function autoAtualizarTudo(atraso = 1500, comVisivel = false) {
  // Trava: gravação que chega logo depois de uma recarga automática veio da própria recarga; não recarrega de novo.
  if (!comVisivel && Date.now() - autoRodouEm < 4000) return;
  clearTimeout(autoTimer);
  autoComVisivel = autoComVisivel || comVisivel;
  autoTimer = setTimeout(() => {
    const visivel = autoComVisivel;
    autoComVisivel = false;
    autoRodouEm = Date.now();
    Object.keys(AUTO_TELAS).forEach((nome) => { if (visivel || !autoTelaVisivel(nome)) autoRodar(nome); });
  }, atraso);
}
// A tela marcada recarrega quando aparece de novo.
Object.keys(AUTO_TELAS).forEach((nome) => {
  const p = document.getElementById(`page-${nome}`);
  if (!p) return;
  new MutationObserver(() => { if (autoPendentes.has(nome) && autoTelaVisivel(nome)) autoRodar(nome); })
    .observe(p, { attributes: true, attributeFilter: ["class"] });
});
let autoSaiuEm = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { autoSaiuEm = Date.now(); return; }
  if (autoSaiuEm && Date.now() - autoSaiuEm > 60000) autoAtualizarTudo(300, true);
});

// Chamados (tela larga): alinha ao pixel, com o menu da esquerda, a busca de cliente (e a busca da lista) com a caixa "Buscar" do
// menu, a palavra "Cliente" com as setas ← → ↻, e o título "Novo chamado" com o "Chamados". O resto da página desce junto.
(function chamadosAlinhar() {
  const pagina = document.getElementById("page-chamados");
  if (!pagina) return;
  const centro = (el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
  const px = (v) => parseFloat(v) || 0;
  function alinhar() {
    const criar = document.getElementById("subpage-ch-criar");
    const passo = document.getElementById("chamado-passo-cliente");
    const esq = document.getElementById("chamados-busca");
    const dir = document.getElementById("chamado-busca-cliente");
    const h1 = pagina.querySelector("h1");
    // As três caixas de busca (menu, lista, cliente) ficam na altura da mais fina entre as que estão na tela.
    const caixaMenuAlt = document.querySelector("#busca-rapida .busca-topo");
    const trio = [caixaMenuAlt, esq, dir].filter(Boolean);
    trio.forEach((e) => { e.style.height = ""; });
    const alturas = trio.filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().height);
    if (alturas.length > 1) { const menor = Math.min(...alturas); trio.forEach((e) => { if (e.offsetParent) e.style.height = menor + "px"; }); }
    if (!criar || !passo || !esq || !dir || !h1 || !criar.offsetParent || !esq.offsetParent) return;
    const rotulo = passo.querySelector("label");
    const faixa = esq.closest(".chamados-busca");
    criar.style.removeProperty("--ch-titulo");
    if (rotulo) { rotulo.style.marginTop = ""; rotulo.style.marginBottom = ""; }
    if (faixa) faixa.style.marginTop = "";
    if (!window.matchMedia("(min-width: 2200px)").matches) return;
    const caixaMenu = document.querySelector("#busca-rapida .busca-topo");
    const setas = document.getElementById("nav-setas-menu");
    const sy = window.scrollY;
    criar.style.setProperty("--ch-titulo", (h1.getBoundingClientRect().top - criar.getBoundingClientRect().top) + "px");
    if (!caixaMenu || !setas || !caixaMenu.offsetHeight || !setas.offsetHeight || !rotulo || !faixa) return;
    const alvoBusca = centro(caixaMenu) + sy;
    const alvoRotulo = centro(setas) + sy;
    faixa.style.marginTop = (px(getComputedStyle(faixa).marginTop) + alvoBusca - (centro(esq) + sy)) + "px";
    rotulo.style.marginTop = (px(getComputedStyle(rotulo).marginTop) + alvoRotulo - (centro(rotulo) + sy)) + "px";
    rotulo.style.marginBottom = (px(getComputedStyle(rotulo).marginBottom) + alvoBusca - (centro(dir) + sy)) + "px";
  }
  const rodar = () => { alinhar(); setTimeout(alinhar, 300); setTimeout(alinhar, 1100); };
  new MutationObserver(rodar).observe(pagina, { attributes: true, attributeFilter: ["class", "style", "hidden"] });
  window.addEventListener("resize", rodar);
  pagina.addEventListener("click", () => setTimeout(alinhar, 50));
  pagina.addEventListener("animationend", alinhar);
  if (window.ResizeObserver) {
    let quadro = 0;
    const ro = new ResizeObserver(() => { cancelAnimationFrame(quadro); quadro = requestAnimationFrame(alinhar); }); // fora do ciclo do observador, sem "loop"
    ro.observe(pagina);
    const menu = document.getElementById("sidebar");
    if (menu) ro.observe(menu);
  }
})();

// X para limpar em todo campo de busca do sistema. Os dois campos que já têm o seu (Chamados e fila da Agenda) e a busca
// do menu ficam como estão; os demais ganham o botão no canto direito, que aparece só com algo digitado.
(function campoBuscaComX() {
  const ehBusca = (el) => {
    if (!el || el.tagName !== "INPUT" || el.dataset.semX || el.dataset.comX) return false;
    if (el.type !== "text" && el.type !== "search") return false;
    if (el.closest(".campo-busca") && el.parentElement.querySelector(".campo-busca-limpar")) return false;
    if (el.id === "busca-rapida-campo") return false;
    const texto = `${el.id} ${el.placeholder || ""} ${el.getAttribute("aria-label") || ""}`;
    return el.type === "search" || /(^|[\s-])(busca|pesquisa)|^\s*(buscar|pesquisar)|\sbuscar\s|buscar\s/i.test(texto);
  };
  const instancias = [];
  function posicionar(i) {
    const { el, botao } = i;
    botao.style.top = `${el.offsetTop + (el.offsetHeight - 26) / 2}px`;
    botao.style.left = `${el.offsetLeft + el.offsetWidth - 26 - 7}px`;
  }
  function atualizar(i) {
    const mostrar = Boolean(i.el.value) && !i.el.disabled && i.el.offsetParent !== null;
    if (mostrar === !i.botao.hidden) { if (mostrar) posicionar(i); return; }
    i.botao.hidden = !mostrar;
    if (mostrar) posicionar(i);
  }
  function ligar(el) {
    if (!ehBusca(el) || !el.parentNode) return;
    el.dataset.comX = "1";
    const caixa = document.createElement("span");
    caixa.className = "campo-x";
    const cs = getComputedStyle(el);
    if (cs.flexGrow !== "0" || cs.flexBasis !== "auto") { caixa.style.flex = `${cs.flexGrow} ${cs.flexShrink} ${cs.flexBasis}`; caixa.style.minWidth = "0"; }
    if (cs.width && el.style.width) caixa.style.width = el.style.width;
    el.parentNode.insertBefore(caixa, el);
    const pai = getComputedStyle(el.parentNode === caixa ? caixa.parentNode : el.parentNode);
    // Numa linha (flex) o campo ocupava a largura que sobrava; a caixa nova faz o mesmo.
    if (!caixa.style.flex && pai.display.includes("flex") && pai.flexDirection.startsWith("row")) { caixa.style.flex = "1 1 0%"; caixa.style.minWidth = "0"; }
    // Mudar o campo de lugar tira o foco: telas que redesenham a busca a cada letra (Arquivos) paravam de escrever.
    const focado = document.activeElement === el;
    const cursor = focado ? [el.selectionStart, el.selectionEnd] : null;
    caixa.appendChild(el);
    if (focado) { el.focus({ preventScroll: true }); el.setSelectionRange(cursor[0], cursor[1]); }
    el.classList.add("campo-x-entrada");
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "campo-x-botao";
    botao.setAttribute("aria-label", "Limpar o que foi digitado");
    botao.title = "Limpar";
    botao.textContent = "×";
    botao.hidden = true;
    botao.addEventListener("mousedown", (ev) => ev.preventDefault());
    botao.addEventListener("click", () => {
      el.value = "";
      el.dispatchEvent(new Event("input", { bubbles: true }));
      botao.hidden = true;
      el.focus();
    });
    caixa.appendChild(botao);
    const inst = { el, botao };
    instancias.push(inst);
    el.addEventListener("input", () => atualizar(inst));
    el.addEventListener("focus", () => atualizar(inst));
    atualizar(inst);
  }
  function varrer(raiz) {
    if (raiz.nodeType !== 1) return;
    if (raiz.tagName === "INPUT") ligar(raiz);
    else raiz.querySelectorAll && raiz.querySelectorAll("input").forEach(ligar);
  }
  varrer(document.body);
  new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach(varrer))).observe(document.body, { childList: true, subtree: true });
  // Valor mudado pelo programa (limpar filtros, trocar de tela) não dispara "input": confere de vez em quando.
  setInterval(() => { if (!document.hidden) instancias.forEach(atualizar); }, 500);
  window.addEventListener("resize", () => instancias.forEach((i) => { if (!i.botao.hidden) posicionar(i); }));
})();
