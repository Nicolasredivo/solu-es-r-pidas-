// Menu lateral, abas internas das páginas e largura do menu.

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
