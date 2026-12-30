// Aprimorar descrição e microfone.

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
