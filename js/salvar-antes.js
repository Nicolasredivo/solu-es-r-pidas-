// "Salvar as alterações?": o que está mexido e não salvo, e a pergunta antes de sair.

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
  return [receitaForm].some((form) =>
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
    [receitaForm, fecharFormReceita],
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

window.addEventListener("beforeunload", (event) => {
  if (!haAlgoParaPerder()) return;
  // Aqui quem decide o texto é o navegador; só sinalizo que há o que perder.
  event.preventDefault();
  event.returnValue = "";
});
