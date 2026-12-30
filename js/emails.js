// Cadastro de e-mails.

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
