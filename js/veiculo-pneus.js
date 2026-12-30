// Veículo: pneus e gasto de deslocamento.

// ----- Pneus (09/11/2026; desenho do carro em 12/11/2026) -----
// Os 5 pneus em volta do carro visto de cima (as 5 posições vêm sempre do
// fluxo, salvas ou não). Tocar num pneu abre o formulário dele embaixo do
// desenho; Salvar grava, Excluir (com confirmação) apaga aquele pneu.
// Ação "pneu" do fluxo "App - Veículo"; tudo vazio = excluir.

const pneusLista = document.getElementById("veiculo-pneus-lista");
const pneusResumo = document.getElementById("veiculo-pneus-resumo");
const pneusAviso = document.getElementById("veiculo-pneus-aviso");
const pneuEditor = document.getElementById("veiculo-pneu-editor");
const pneuEditorTitulo = document.getElementById("veiculo-pneu-editor-titulo");
const pneuStatus = pneuEditor.querySelector(".pneu-status");
const pneuSalvar = pneuEditor.querySelector(".acao-salvar");
const pneuCancelar = pneuEditor.querySelector(".acao-cancelar");
const pneuExcluir = pneuEditor.querySelector(".acao-excluir");
const POSICOES_PNEU = ["Dianteiro esquerdo", "Dianteiro direito", "Traseiro esquerdo", "Traseiro direito", "Estepe"];
const AREA_DO_PNEU = { "Dianteiro esquerdo": "de", "Dianteiro direito": "dd", "Traseiro esquerdo": "te", "Traseiro direito": "td", Estepe: "estepe" };
let pneusAtuais = [];
let pneuAberto = null; // posição do pneu com o formulário aberto

const formatarReais = (n) => (typeof n === "number" && isFinite(n)
  ? n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
const formatarDesgaste = (n) => (typeof n === "number" && isFinite(n)
  ? n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 4 }) : "");
const dataBR = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? iso.split("-").reverse().join("/") : "");

function valoresDoPneu(p) {
  return {
    marca: p.marca || "",
    modelo: p.modelo || "",
    valor: formatarReais(p.valor),
    dataTroca: p.dataTroca || "",
    desgaste: formatarDesgaste(p.desgaste),
  };
}

const camposDoEditor = () => [...pneuEditor.querySelectorAll("[data-campo-pneu]")];
const fotoDoPneu = () => JSON.stringify(camposDoEditor().map((c) => c.value.trim()));

// O formulário aberto (ou null): é o que a pergunta "Salvar as alterações?" aperta.
function pneuEditando() {
  return pneuAberto ? pneuEditor : null;
}

function pneuEmAndamento() {
  return Boolean(pneuAberto) && naTela(pneuEditor) && fotoDoPneu() !== pneuEditor.fotoEdicao;
}

// O carro visto de cima, no meio dos pneus (só desenho).
const CARRO_DE_CIMA = `
  <div class="pneus-carro" aria-hidden="true">
    <span class="pneus-frente">▲ Frente</span>
    <svg viewBox="0 0 80 172">
      <rect class="pneus-carro-roda" x="6" y="30" width="9" height="26" rx="3"/>
      <rect class="pneus-carro-roda" x="65" y="30" width="9" height="26" rx="3"/>
      <rect class="pneus-carro-roda" x="6" y="118" width="9" height="26" rx="3"/>
      <rect class="pneus-carro-roda" x="65" y="118" width="9" height="26" rx="3"/>
      <rect class="pneus-carro-corpo" x="13" y="8" width="54" height="156" rx="18"/>
      <path class="pneus-carro-vidro" d="M22 50h36l-5 18H27z"/>
      <rect class="pneus-carro-teto" x="25" y="72" width="30" height="24" rx="5"/>
      <rect class="pneus-carro-cacamba" x="20" y="104" width="40" height="52" rx="4"/>
    </svg>
  </div>`;

// Carrinho pequeno com a roda do pneu em destaque (aparece no celular, onde o
// desenho grande não cabe e os pneus viram uma lista).
function glifoDoPneu(posicao) {
  const area = AREA_DO_PNEU[posicao];
  const rodas = { de: [1, 6], dd: [16, 6], te: [1, 21], td: [16, 21] };
  const desenho = Object.entries(rodas)
    .map(([k, [x, y]]) => `<rect x="${x}" y="${y}" width="3" height="7" rx="1"${k === area ? ' class="ativa"' : ""}/>`).join("")
    + (area === "estepe" ? '<circle class="ativa" cx="10" cy="24" r="3"/>' : "");
  return `<svg class="pneu-tile-glifo" viewBox="0 0 20 34" aria-hidden="true"><rect class="corpo" x="4" y="2" width="12" height="30" rx="4"/>${desenho}</svg>`;
}

function tileDoPneu(p) {
  const area = AREA_DO_PNEU[p.posicao];
  const aberto = pneuAberto === p.posicao;
  const classes = ["pneu-tile"];
  if (area) classes.push(`pneu-area-${area}`);
  if (!p.salvo) classes.push("vazio");
  if (aberto) classes.push("selecionado");
  let corpo = '<span class="pneu-tile-vazio">+ Preencher</span>';
  if (p.salvo) {
    const nome = [p.marca, p.modelo].filter(Boolean).join(" ") || "Sem marca";
    const meta = [
      p.dataTroca ? `Trocado em ${dataBR(p.dataTroca)}` : "",
      typeof p.valor === "number" ? `Pago R$ ${formatarReais(p.valor)}` : "",
    ].filter(Boolean);
    corpo = `<span class="pneu-tile-nome">${escapeHtml(nome)}</span>`
      + meta.map((m) => `<span class="pneu-tile-meta">${escapeHtml(m)}</span>`).join("")
      + (typeof p.desgaste === "number" ? `<span class="pneu-tile-valor">R$ ${escapeHtml(formatarDesgaste(p.desgaste))}/km</span>` : "");
  }
  return `<button type="button" class="${classes.join(" ")}" data-posicao="${escapeHtml(p.posicao)}" aria-pressed="${aberto}">
    ${glifoDoPneu(p.posicao)}<span class="pneu-tile-posicao">${escapeHtml(p.posicao)}</span>${corpo}</button>`;
}

function desenharPneus() {
  const lista = pneusAtuais.length ? pneusAtuais : POSICOES_PNEU.map((posicao) => ({ posicao }));
  pneusLista.innerHTML = CARRO_DE_CIMA + lista.map(tileDoPneu).join("");
  // O estepe não roda: fica fora da soma (igual ao cálculo da noite).
  const rodando = lista.filter((p) => p.posicao !== "Estepe" && typeof p.desgaste === "number");
  const soma = rodando.reduce((a, p) => a + p.desgaste, 0);
  pneusResumo.innerHTML = rodando.length
    ? `Desgaste somado <strong>R$ ${escapeHtml(formatarDesgaste(soma))}/km</strong>` : "";
}

function marcarPneuAberto() {
  pneusLista.querySelectorAll(".pneu-tile").forEach((tile) => {
    const aberto = tile.dataset.posicao === pneuAberto;
    tile.classList.toggle("selecionado", aberto);
    tile.setAttribute("aria-pressed", String(aberto));
  });
}

function mostrarStatusPneu(tipo, mensagem) {
  mostrarVeiculoStatus(pneuStatus, tipo, mensagem);
}

function desarmarExcluirPneu() {
  pneuExcluir.classList.remove("confirmando");
  pneuExcluir.textContent = "Excluir";
}

function abrirPneu(posicao) {
  const p = pneusAtuais.find((x) => x.posicao === posicao) || { posicao };
  const v = valoresDoPneu(p);
  camposDoEditor().forEach((campo) => (campo.value = v[campo.dataset.campoPneu]));
  pneuAberto = posicao;
  pneuEditorTitulo.textContent = posicao;
  pneuExcluir.classList.toggle("hidden", !p.salvo);
  desarmarExcluirPneu();
  mostrarStatusPneu(null, "");
  mostrarVeiculoStatus(pneusAviso, null, "");
  pneuEditor.classList.remove("hidden");
  marcarPneuAberto();
  pneuEditor.fotoEdicao = fotoDoPneu();
}

function fecharPneu() {
  pneuAberto = null;
  pneuEditor.classList.add("hidden");
  desarmarExcluirPneu();
  marcarPneuAberto();
}

// Tocar num pneu abre o formulário dele. Com outro pneu mexido e não salvo,
// pergunta antes se quer salvar.
pneusLista.addEventListener("click", (evento) => {
  const tile = evento.target.closest(".pneu-tile");
  if (!tile || veiculoOcupado || !veiculoCarregado) return;
  const posicao = tile.dataset.posicao;
  if (posicao === pneuAberto) return;
  antesDeSair(() => {
    abrirPneu(posicao);
    pneuEditor.scrollIntoView({ block: "nearest", behavior: "smooth" });
    focarCampo(pneuEditor.querySelector('[data-campo-pneu="marca"]'));
  });
});

async function gravarPneu(excluir) {
  if (veiculoOcupado || !pneuAberto) return;
  const posicao = pneuAberto;
  const dados = { acao: "pneu", posicao };
  camposDoEditor().forEach((c) => (dados[c.dataset.campoPneu] = excluir ? "" : c.value.trim()));
  veiculoOcupado = true;
  pneuEditor.querySelectorAll(".pneu-acoes button").forEach((b) => (b.disabled = true));
  mostrarStatusPneu("neutral", excluir ? "Excluindo..." : "Salvando...");
  try {
    const resposta = await pedirAoN8n("veiculo", dados);
    if (!resposta || !resposta.ok) {
      mostrarStatusPneu("error", (resposta && resposta.mensagem) || "Não foi possível salvar.");
      return;
    }
    pneusAtuais = resposta.pneus || pneusAtuais;
    if (resposta.veiculo !== undefined) veiculoAtual = resposta.veiculo;
    fecharPneu();
    mostrarStatusPneu(null, "");
    desenharPneus();
    desenharCustoKm();
    const mensagem = resposta.mensagem || (excluir ? "Pneu excluído." : "Pneu salvo.");
    mostrarVeiculoStatus(pneusAviso, "ok", `${posicao}: ${mensagem.charAt(0).toLowerCase()}${mensagem.slice(1)}`);
  } catch (err) {
    mostrarStatusPneu("error", "Não foi possível falar com o n8n.");
  } finally {
    veiculoOcupado = false;
    pneuEditor.querySelectorAll(".pneu-acoes button").forEach((b) => (b.disabled = false));
  }
}

pneuCancelar.addEventListener("click", () => {
  fecharPneu();
  mostrarStatusPneu(null, "");
});

pneuSalvar.addEventListener("click", () => {
  const vals = camposDoEditor().map((c) => c.value.trim());
  const p = pneusAtuais.find((x) => x.posicao === pneuAberto) || {};
  if (vals.every((v) => !v) && !p.salvo) {
    fecharPneu();
    return;
  }
  gravarPneu(false);
});

pneuExcluir.addEventListener("click", () => {
  if (!pneuExcluir.classList.contains("confirmando")) {
    pneuExcluir.classList.add("confirmando");
    pneuExcluir.textContent = "Confirmar exclusão";
    mostrarStatusPneu("error", "Apaga os dados deste pneu. Clique de novo para confirmar.");
    return;
  }
  gravarPneu(true);
});

pneuEditor.addEventListener("keydown", (evento) => {
  if (!evento.target.matches("input")) return;
  if (evento.key === "Enter") { evento.preventDefault(); pneuSalvar.click(); }
  if (evento.key === "Escape") { evento.preventDefault(); pneuCancelar.click(); }
});

// Clicar fora do "Confirmar exclusão" desarma.
document.addEventListener("click", (evento) => {
  if (pneuExcluir.classList.contains("confirmando") && evento.target !== pneuExcluir) {
    desarmarExcluirPneu();
    mostrarStatusPneu(null, "");
  }
});

pneuEditor.addEventListener("input", esquecerSaidaPendente);
desenharPneus();

// ----- Gasto de deslocamento (09/11/2026) -----
// Só mostra: o cálculo roda toda noite às 23h no fluxo "Veículo - Gasto do dia"
// (rota base -> clientes -> base; custo do km = litro ÷ consumo + pneus).
// O "App - Veículo" devolve o resumo do mês pedido (ação carregar, campo "mes").

const deslocMesNome = document.getElementById("veiculo-mes-nome");
const deslocTotal = document.getElementById("veiculo-desloc-total");
const deslocLista = document.getElementById("veiculo-desloc-lista");
const deslocMesSeguinte = document.getElementById("veiculo-mes-seguinte");
const custoKmValor = document.getElementById("veiculo-custo-km-valor");
const custoKmBarra = document.getElementById("veiculo-custo-km-barra");
const custoKmPartes = document.getElementById("veiculo-custo-km-partes");
const custoKmFalta = document.getElementById("veiculo-custo-km");
const pneusCustoQtd = document.getElementById("veiculo-pneus-qtd");
const pneusCustoKm = document.getElementById("veiculo-pneus-km");
const pneusCustoQtdValor = document.getElementById("veiculo-pneus-qtd-valor");
const pneusCustoKmValor = document.getElementById("veiculo-pneus-km-valor");
const pneusCustoConta = document.getElementById("veiculo-pneus-custo-conta");
const pneusCustoBloco = document.getElementById("veiculo-pneus-custo");
// Tocar no bloco Pneus leva para a aba Pneus.
const abrirAbaPneus = () => document.querySelector('.subtab[data-subpage="veic-pneus"]').click();
pneusCustoBloco.addEventListener("click", abrirAbaPneus);
pneusCustoBloco.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); abrirAbaPneus(); }
});
let deslocamentoAtual = null;
let deslocMes = "";

const mesAtualBR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7);
const nomeDoMes = (mes) => {
  const [a, m] = mes.split("-").map(Number);
  const nome = new Date(Date.UTC(a, m - 1, 15)).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
  return nome.charAt(0).toUpperCase() + nome.slice(1);
};
const somarMes = (mes, n) => {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 15));
  return d.toISOString().slice(0, 7);
};
const reais = (n) => (typeof n === "number" && isFinite(n)
  ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—");
const reaisKm = (n) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 3, maximumFractionDigits: 3 });
const kmTexto = (n) => `${(Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;

// Custo do km com o que está salvo hoje (o mesmo jeito do cálculo da noite).
// Cada parte vira um pedaço da barra e uma linha da legenda: um custo novo no
// futuro é só mais uma parte aqui (e no nó "Calcula" do fluxo).
function desenharCustoKm() {
  const consumo = veiculoAtual && veiculoAtual.consumo;
  const preco = veiculoAtual && veiculoAtual.precoLitro;
  const partes = [];
  if (consumo && preco) partes.push({ nome: "Combustível", valor: preco / consumo, cor: "combustivel" });
  const desg = (pneusAtuais || []).filter((p) => p.posicao !== "Estepe" && typeof p.desgaste === "number");
  if (desg.length) {
    partes.push({ nome: `Pneus (${desg.length})`, valor: desg.reduce((a, p) => a + p.desgaste, 0), cor: "pneu" });
  }
  const manutencao = veiculoAtual && veiculoAtual.manutencaoKm;
  if (typeof manutencao === "number" && manutencao > 0) partes.push({ nome: "Manutenção", valor: manutencao, cor: "manutencao" });
  const ipva = veiculoAtual && veiculoAtual.ipvaKm;
  if (typeof ipva === "number" && ipva > 0) partes.push({ nome: "IPVA", valor: ipva, cor: "ipva" });
  const seguro = veiculoAtual && veiculoAtual.seguroKm;
  if (typeof seguro === "number" && seguro > 0) partes.push({ nome: "Seguro", valor: seguro, cor: "seguro" });
  const total = partes.reduce((a, p) => a + p.valor, 0);
  // Bloco "Pneus" (só leitura): quantos pneus entram na conta e o desgaste somado por km.
  const somaPneus = desg.reduce((a, p) => a + p.desgaste, 0);
  pneusCustoQtd.textContent = desg.length ? String(desg.length) : "—";
  pneusCustoKm.textContent = desg.length ? reaisKm(somaPneus) : "—";
  pneusCustoQtdValor.classList.toggle("vazio", !desg.length);
  pneusCustoKmValor.classList.toggle("vazio", !desg.length);
  pneusCustoConta.innerHTML = desg.length
    ? `Soma do desgaste dos ${desg.length} pneus em uso = <strong>${reaisKm(somaPneus)} de pneus por km</strong>`
    : "Preencha o desgaste por km dos pneus na aba Pneus. O estepe não entra na conta.";
  custoKmValor.textContent = total > 0 ? reaisKm(total) : "—";
  custoKmBarra.classList.toggle("hidden", !(total > 0));
  custoKmBarra.innerHTML = total > 0
    ? partes.map((p) => `<span class="veiculo-barra-parte cor-${p.cor}" style="flex-grow: ${p.valor}"></span>`).join("") : "";
  custoKmPartes.innerHTML = partes.map((p) => `<li><span class="veiculo-legenda-cor cor-${p.cor}"></span>`
    + `<span class="veiculo-legenda-nome">${escapeHtml(p.nome)}</span><strong>${reaisKm(p.valor)}</strong></li>`).join("");
  const faltando = [];
  if (!consumo) faltando.push("o consumo");
  if (!preco) faltando.push("o preço do litro");
  custoKmFalta.textContent = faltando.length
    ? `Falta preencher ${faltando.join(" e ")} (no bloco Combustível) para o combustível entrar na conta.` : "";
}

function desenharDeslocamento() {
  const d = deslocamentoAtual;
  deslocMes = (d && d.mes) || deslocMes || mesAtualBR();
  deslocMesNome.textContent = nomeDoMes(deslocMes);
  deslocMesSeguinte.disabled = deslocMes >= mesAtualBR();
  desenharCustoKm();
  const itens = (d && d.itens) || [];
  if (!itens.length) {
    deslocTotal.innerHTML = "";
    deslocLista.innerHTML = `<p class="veiculo-vazio">Nenhum atendimento calculado neste mês.<br>`
      + `O cálculo roda toda noite às 23h, com os atendimentos iniciados no dia.</p>`;
    return;
  }
  deslocTotal.innerHTML = [
    ["Gasto no mês", reais(d.custo)],
    ["Rodados", kmTexto(d.km)],
    ["Atendimentos", String(d.atendimentos)],
  ].map(([rotulo, valor]) => `<div class="veiculo-mini"><span class="veiculo-mini-rotulo">${rotulo}</span>`
    + `<strong class="veiculo-mini-valor">${escapeHtml(valor)}</strong></div>`).join("");
  deslocLista.innerHTML = `<div class="vd-linha vd-cabeca" aria-hidden="true"><span class="vd-dia">Dia</span>`
    + `<span class="vd-quem">Chamado</span><span class="vd-km">Km</span><span class="vd-custo">Custo</span></div>`
    + itens.map((i) => {
      const dia = String(i.dia || "").split("-").reverse().slice(0, 2).join("/");
      const numero = i.numero ? `<span class="vd-num">#${escapeHtml(String(i.numero))}</span> ` : "";
      const tipo = i.tipo === "Orçamento" ? ' <span class="chamado-tipo-badge">Orçamento</span>' : "";
      const fim = i.motivo
        ? `<span class="vd-aviso">${escapeHtml(i.motivo)}</span>`
        : `<span class="vd-km">${kmTexto(i.km)}</span><span class="vd-custo">${reais(i.custo)}</span>`;
      return `<div class="vd-linha${i.motivo ? " com-aviso" : ""}"><span class="vd-dia">${dia}</span>`
        + `<span class="vd-quem">${numero}${escapeHtml(i.cliente || "")}${tipo}</span>${fim}</div>`;
    }).join("");
}

async function trocarMesDeslocamento(n) {
  if (veiculoOcupado) return;
  const alvo = somarMes(deslocMes || mesAtualBR(), n);
  if (alvo > mesAtualBR()) return;
  deslocMes = alvo;
  deslocMesNome.textContent = nomeDoMes(alvo);
  deslocMesSeguinte.disabled = alvo >= mesAtualBR();
  deslocTotal.innerHTML = "";
  deslocLista.innerHTML = '<p class="veiculo-vazio">Carregando...</p>';
  try {
    const dados = await pedirAoN8n("veiculo", { acao: "carregar", mes: alvo });
    if (!dados || !dados.ok) {
      deslocLista.innerHTML = `<p class="veiculo-vazio error">${escapeHtml((dados && dados.mensagem) || "Não foi possível carregar.")}</p>`;
      return;
    }
    deslocamentoAtual = dados.deslocamento || { mes: alvo, itens: [] };
    desenharDeslocamento();
  } catch (err) {
    deslocLista.innerHTML = '<p class="veiculo-vazio error">Não foi possível falar com o n8n.</p>';
  }
}

document.getElementById("veiculo-mes-anterior").addEventListener("click", () => trocarMesDeslocamento(-1));
deslocMesSeguinte.addEventListener("click", () => trocarMesDeslocamento(1));
desenharDeslocamento();

document.querySelector('.sidebar-item[data-page="veiculo"]').addEventListener("click", () => {
  carregarVeiculo();
  carregarLeitorPdf().catch(() => {});
});
desenharVeiculo();
