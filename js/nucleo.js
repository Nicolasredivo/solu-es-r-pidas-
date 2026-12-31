// Núcleo: aviso rápido (toast), rede de segurança para erros, versão do app, sessão e conversa com o n8n.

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
  // constante nunca chega a existir e a referência solta derrubaria este arquivo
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
const APP_VERSION = "2026.12.31b";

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

// Toda ação leva a credencial junto (fetchN8n põe): o n8n é quem confere,
// nunca a tela.
async function pedirAoN8n(caminho, dados) {
  const resposta = await fetchN8n(caminho, dados);
  const json = await resposta.json();
  // Gravou algo: as outras telas já abertas buscam de novo sozinhas (ver "Atualização automática entre telas").
  if (json && json.ok && autoMudaDados(caminho, dados)) autoAtualizarTudo();
  return json;
}
