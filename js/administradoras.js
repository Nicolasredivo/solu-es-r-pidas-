// Sindicaturas e administradoras.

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
