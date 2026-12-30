// Partida: liga o sistema. Tem que ser o último arquivo, porque daqui em diante tudo o que os outros definem já é usado.

// Toda abertura passa pelo login por e-mail e senha (conta.html). O endereço
// antigo sistema.html#senha cai aqui também, e é levado para o Entrar.
iniciarComLogin();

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
