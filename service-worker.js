// Sobe junto com o APP_VERSION do js/nucleo.js a cada publicação.
const CACHE_NAME = "solucoes-rapidas-2026.12.30a";
// "./" e "./index.html" são a landing institucional; "./sistema.html" é o
// app de verdade (painel), que antes ocupava a raiz; "./conta.html" é a
// entrada por e-mail e senha, criar conta e recuperar senha.
const APP_SHELL = [
  "./",
  "./index.html",
  "./landing.css",
  "./landing.js",
  "./imagens/logo.png",
  "./sistema.html",
  "./css/base.css",
  "./css/cadastro.css",
  "./css/avisos.css",
  "./css/usuarios.css",
  "./css/receitas.css",
  "./css/chamados-base.css",
  "./css/agenda-base.css",
  "./css/atendimento.css",
  "./css/contatos.css",
  "./css/documentos.css",
  "./css/notas.css",
  "./css/veiculo.css",
  "./css/desfazer.css",
  "./css/arquivos.css",
  "./css/visual.css",
  "./css/inicio.css",
  "./css/clientes.css",
  "./css/cobrancas.css",
  "./css/telas.css",
  "./css/cobrancas-paginas.css",
  "./css/agenda.css",
  "./css/chamados.css",
  "./css/financeiro.css",
  "./js/nucleo.js",
  "./js/utilitarios.js",
  "./js/menu.js",
  "./js/cadastro.js",
  "./js/clientes.js",
  "./js/receitas.js",
  "./js/entrada.js",
  "./js/salvar-antes.js",
  "./js/chamado-novo.js",
  "./js/chamados.js",
  "./js/agenda.js",
  "./js/agenda-semana.js",
  "./js/lembretes.js",
  "./js/chamado-editar.js",
  "./js/atendimento.js",
  "./js/usuarios.js",
  "./js/contatos.js",
  "./js/administradoras.js",
  "./js/emails.js",
  "./js/documentos.js",
  "./js/veiculo.js",
  "./js/veiculo-pneus.js",
  "./js/notas.js",
  "./js/notas-lista.js",
  "./js/arquivos.js",
  "./js/navegacao.js",
  "./js/campos.js",
  "./js/desfazer.js",
  "./js/inicio.js",
  "./js/busca.js",
  "./js/cobrancas.js",
  "./js/cobrancas-paginas.js",
  "./js/extrato.js",
  "./js/cobrancas-fila.js",
  "./js/cobrancas-lista.js",
  "./js/cobrancas-janela.js",
  "./js/voz-e-texto.js",
  "./js/atualizacao.js",
  "./js/partida.js",
  // Aba Documentos: o gerador de PDF funciona sem internet.
  "./pdf-documentos.js",
  "./vendor/jspdf.umd.min.js",
  "./imagens/pdf-logo-principal.jpg",
  "./imagens/pdf-logo-selo.jpg",
  "./conta.html",
  "./conta.css",
  "./conta.js",
  "./manifest.json",
  "./icons/icon-192.png?v=20261119",
  "./icons/icon-512.png?v=20261119",
  "./icons/favicon.png?v=20261119",
];

self.addEventListener("install", (event) => {
  // cache.addAll() busca cada arquivo com o modo padrão de cache, que
  // respeita o Cache-Control do CDN do GitHub Pages -- descoberto que
  // isso podia trazer uma cópia velha do código pro cache novo mesmo
  // logo depois de um deploy de verdade (o service worker reinstala,
  // mas busca o arquivo errado). Corrigido buscando cada arquivo com um
  // parâmetro de versão na URL (força o CDN a tratar como pedido novo,
  // nunca visto antes) e guardando no cache sob a chave normal (sem o
  // parâmetro), pra bater certinho com os pedidos reais no fetch abaixo.
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(APP_SHELL.map(async (url) => {
        const urlComVersao = url.includes("?") ? `${url}&v=${CACHE_NAME}` : `${url}?v=${CACHE_NAME}`;
        const resposta = await fetch(urlComVersao, { cache: "no-store" });
        // cache.put() aceita qualquer resposta, inclusive um 404 ou a página
        // de erro do CDN. Guardar isso sob a chave do arquivo envenenava o
        // cache: como o fetch abaixo serve o cache primeiro, o app passava a
        // carregar a página de erro em vez do código -- e só saía disso na
        // próxima virada de versão. Melhor a instalação falhar aqui e o
        // service worker antigo continuar valendo.
        if (!resposta.ok) {
          throw new Error(`Não consegui baixar ${url} (HTTP ${resposta.status})`);
        }
        await cache.put(url, resposta);
      }))
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // config.js muda com frequência (endereço do túnel): sempre busca na rede,
  // nunca serve do cache.
  if (url.pathname.endsWith("/config.js")) {
    event.respondWith(fetch(event.request, { cache: "no-store" }));
    return;
  }

  // Nunca cacheia chamadas para o n8n: sempre precisam ser em tempo real.
  // O .svg entra na lista porque o logo da landing está no APP_SHELL: sem ele
  // aqui, o arquivo era baixado e guardado na instalação e mesmo assim toda
  // visita ia buscar na rede -- e sem internet a marca do topo não aparecia.
  // O .jpg entrou pelo mesmo motivo (auditoria de 13/11/2026): as duas imagens
  // do PDF (logo e selo) estão no APP_SHELL, mas eram buscadas sempre na rede,
  // então sem internet o "Gerar PDF" falhava ao carregar o logo.
  if (event.request.method !== "GET" || !url.pathname.match(/\.(html|css|js|json|png|svg|jpg)$|\/$/)) {
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
