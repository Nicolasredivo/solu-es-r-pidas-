// Lembretes flutuantes dos chamados.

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
