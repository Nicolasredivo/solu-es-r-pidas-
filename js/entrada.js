// Entrada no sistema (login guardado), indicador de conexão, barra de baixo do celular e versão instalada.

// ----- Entrada no sistema -----

// Mostra o sistema (a sessão já foi conferida ou renovada).
function entrarNoApp() {
  document.getElementById("entrando").classList.add("hidden");
  appView.classList.remove("hidden");
  mostrarUsuarioConectado();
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
