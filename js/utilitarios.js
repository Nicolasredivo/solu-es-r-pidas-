// Utilitários usados por várias telas: CPF/CNPJ, telefone, dinheiro, datas, texto, campos, anexos e sugestões.
// Carrega cedo: os outros arquivos já usam estas funções na hora em que são lidos.

// ----- CPF, CNPJ e telefone -----

function formatarCPF(digitos) {
  const p = [digitos.slice(0, 3), digitos.slice(3, 6), digitos.slice(6, 9), digitos.slice(9, 11)];
  let saida = p[0];
  if (p[1]) saida += `.${p[1]}`;
  if (p[2]) saida += `.${p[2]}`;
  if (p[3]) saida += `-${p[3]}`;
  return saida;
}

function formatarCNPJ(digitos) {
  const p = [
    digitos.slice(0, 2),
    digitos.slice(2, 5),
    digitos.slice(5, 8),
    digitos.slice(8, 12),
    digitos.slice(12, 14),
  ];
  let saida = p[0];
  if (p[1]) saida += `.${p[1]}`;
  if (p[2]) saida += `.${p[2]}`;
  if (p[3]) saida += `/${p[3]}`;
  if (p[4]) saida += `-${p[4]}`;
  return saida;
}

function formatarDocumento(digitos) {
  if (digitos.length === 11) return formatarCPF(digitos);
  if (digitos.length === 14) return formatarCNPJ(digitos);
  return digitos;
}

// CPF e CNPJ têm dígitos verificadores: uma conta embutida no próprio
// número que denuncia erro de digitação.
function cpfValido(cpf) {
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;

  const digitoVerificador = (ate) => {
    let soma = 0;
    for (let i = 0; i < ate; i++) soma += Number(cpf[i]) * (ate + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };

  return digitoVerificador(9) === Number(cpf[9]) && digitoVerificador(10) === Number(cpf[10]);
}

function cnpjValido(cnpj) {
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;

  const digitoVerificador = (pesos) => {
    const soma = pesos.reduce((total, peso, i) => total + Number(cnpj[i]) * peso, 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };

  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  return (
    digitoVerificador(pesos1) === Number(cnpj[12]) &&
    digitoVerificador(pesos2) === Number(cnpj[13])
  );
}

function documentoValido(digitos) {
  // Cadastro antigo pode estar sem documento; não trava por causa disso.
  if (!digitos) return true;
  if (digitos.length === 11) return cpfValido(digitos);
  if (digitos.length === 14) return cnpjValido(digitos);
  return false;
}

// Guardamos sempre com o código do país (55) na frente, porque é o formato que
// API de mensagem consome direto. Na tela mostramos "+55 (54) 99999-9999".

// Devolve só o DDD + número, sem o código do país.
function parteLocalTelefone(valor) {
  const texto = String(valor || "");
  const digitos = texto.replace(/\D/g, "");

  // O "+" só aparece no formato que o próprio app escreve, e ali os dois
  // primeiros dígitos são sempre o código do país.
  if (texto.trim().startsWith("+")) return digitos.slice(2, 13);

  // Sem o "+", quem decide é o tamanho, nunca o prefixo: 55 também é DDD
  // (Santa Maria/RS), então "55999999999" é DDD 55 com celular — e não um
  // número que já viesse com o código do país.
  if (digitos.length === 12 || digitos.length === 13) return digitos.slice(2);
  return digitos.slice(0, 11);
}

function normalizarTelefone(valor) {
  const local = parteLocalTelefone(valor);
  if (!local) return "";

  // Só acrescenta o país a um número com cara de brasileiro completo. O resto
  // vai como está: inventar um 55 em cima de algo incompleto seria pior, e o
  // aviso âmbar já apontou o problema para quem digitou.
  if (local.length === 10 || local.length === 11) return `55${local}`;
  return local;
}

function formatarTelefone(valor) {
  const local = parteLocalTelefone(valor);
  if (!local) return "";

  let saida = `+55 (${local.slice(0, 2)}`;
  if (local.length >= 2) saida += ")";

  const resto = local.slice(2);
  if (!resto) return saida;

  // Celular tem 9 dígitos depois do DDD; fixo tem 8.
  const corte = resto.length > 8 ? 5 : 4;
  saida += ` ${resto.slice(0, corte)}`;
  if (resto.length > corte) saida += `-${resto.slice(corte)}`;
  return saida;
}

function pareceTelefone(valor) {
  // Conta só o DDD + número: o "+55" que aparece na tela somaria dois dígitos
  // e deixaria passar um número curto demais.
  const local = parteLocalTelefone(valor);
  return local.length === 10 || local.length === 11;
}

function pareceEmail(valor) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valor.trim());
}

// ----- Números, datas e dinheiro -----

function dinheiro(valor) {
  return Number(valor || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

// O campo de valor se comporta como calculadora: os dígitos entram pela
// direita e o R$, o ponto de milhar e a vírgula aparecem sozinhos.
function mascaraDinheiro(bruto) {
  const digitos = String(bruto).replace(/\D/g, "").slice(0, 11);
  if (!digitos) return "";
  return (Number(digitos) / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function ligarMascaraDinheiro(campo) {
  campo.addEventListener("input", () => {
    campo.value = mascaraDinheiro(campo.value);
    // Cursor sempre no fim: como os dígitos entram pela direita, não existe
    // posição no meio para preservar.
    campo.setSelectionRange(campo.value.length, campo.value.length);
  });
}

function valorDoCampo(campo) {
  const digitos = String(campo.value).replace(/\D/g, "");
  return digitos ? Number(digitos) / 100 : 0;
}

function porValorNoCampo(campo, valor) {
  const centavos = Math.round(Number(valor || 0) * 100);
  campo.value = centavos > 0 ? mascaraDinheiro(String(centavos)) : "";
}

// Data vem do Airtable como "2026-09-10"; na tela mostramos "10/09/2026".
function dataBonita(iso) {
  if (!iso) return "";
  const [ano, mes, dia] = String(iso).slice(0, 10).split("-");
  return dia && mes && ano ? `${dia}/${mes}/${ano}` : iso;
}

function hojeISO() {
  const agora = new Date();
  const mes = String(agora.getMonth() + 1).padStart(2, "0");
  const dia = String(agora.getDate()).padStart(2, "0");
  return `${agora.getFullYear()}-${mes}-${dia}`;
}

const NOMES_DOS_MESES = ["jan", "fev", "mar", "abr", "mai", "jun",
  "jul", "ago", "set", "out", "nov", "dez"];

function mesBonito(anoMes) {
  const [ano, mes] = String(anoMes).split("-");
  return `${NOMES_DOS_MESES[Number(mes) - 1] || mes}/${String(ano).slice(2)}`;
}

function formatarHoraIso(iso) {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

// ----- Texto -----

// A tabela fica fora da função de propósito: antes ela era um objeto novo
// criado a CADA caractere trocado. Com a busca de chamados redesenhando a
// lista inteira a cada tecla, isso virava milhares de objetos descartáveis
// por segundo só pra escapar texto.
const HTML_ESCAPES = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};

function escapeHtml(texto) {
  return String(texto ?? "").replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

// Tira os acentos que o NFD separa do caractere base (chamados de
// "combinantes"). Feito por CONTA do código do caractere (0x0300-0x036f), não
// por uma faixa escrita com os caracteres em si dentro de uma regex: digitar
// ou colar esse acento cru é fácil de fazer sem querer -- foi exatamente o que
// aconteceu numa correção anterior desta mesma função, que continuou com o
// caractere de verdade apesar do comentário dizer o contrário -- e ele é
// invisível no editor. Comparar números não tem esse risco.
function semAcento(texto) {
  let saida = "";
  for (const ch of String(texto)) {
    const cp = ch.codePointAt(0);
    if (cp < 0x0300 || cp > 0x036f) saida += ch;
  }
  return saida;
}

// Acentuação e pontuação fora, para "Cimento CP-II" e "cimento cp ii" caírem
// no mesmo texto e a gente conseguir avisar que é a mesma coisa escrita de
// outro jeito.
function normalizarTexto(texto) {
  const semAcentos = semAcento(String(texto || "").toLowerCase().normalize("NFD"));
  return semAcentos.replace(/[^a-z0-9]+/g, " ").trim();
}

async function copiarTexto(texto, aviso = "Mensagem copiada.") {
  try {
    await navigator.clipboard.writeText(texto);
    mostrarToast(aviso);
  } catch (err) {
    mostrarToast("Não consegui copiar sozinho — selecione o texto e copie.");
  }
}

// ----- Campos e botões -----

// Cada grupo escolhe uma opção entre as suas — a escolha fica marcada no
// próprio botão, então não preciso guardar em variável separada.
function configurarGrupo(container, aoEscolher) {
  container.querySelectorAll(".opcao").forEach((botao) => {
    botao.addEventListener("click", () => {
      container.querySelectorAll(".opcao").forEach((b) => b.classList.remove("active"));
      botao.classList.add("active");
      if (aoEscolher) aoEscolher(botao);
    });
  });
}

function escolhaDoGrupo(container) {
  const ativo = container.querySelector(".opcao.active");
  return ativo ? ativo.dataset.valor : "";
}

// Textarea não cresce sozinho. Mede o conteúdo e ajusta a altura, para o
// endereço aparecer inteiro mesmo com o campo travado — travado ele nem deixa
// rolar por dentro, então quem tem que crescer é o campo.
function ajustarAlturaAuto(campo) {
  campo.style.height = "auto";
  // A altura aqui inclui a borda (box-sizing: border-box no projeto inteiro),
  // mas scrollHeight conta só conteúdo e espaçamento. Sem somar a borda de
  // volta, sobrariam 2px de texto cortado embaixo.
  const borda = campo.offsetHeight - campo.clientHeight;
  campo.style.height = campo.scrollHeight + borda + "px";
}

// Só mede certo com o campo à vista: escondido, tudo mede zero. Por isso esta
// varredura é chamada de novo a cada momento em que um bloco aparece na tela
// ou muda a largura que sobra para o texto.
function ajustarAlturasAuto(raiz) {
  raiz.querySelectorAll("textarea.auto-altura").forEach(ajustarAlturaAuto);
}

// Girar o celular ou mudar o tamanho da janela muda a largura, e com ela onde a
// linha quebra. Varrer a página inteira aqui é barato: são poucos campos.
window.addEventListener("resize", () => ajustarAlturasAuto(document));

// Campo travado e vazio mostra "—": a dica de exemplo ("Ex: Torre A") lida
// assim parecia dado, e a lista sem escolha mostrava "Escolha...". Destravado,
// volta o texto original.
function marcarVaziosNaLeitura(campos, travado) {
  campos.forEach((campo) => {
    const alvo = campo.tagName === "SELECT"
      ? [...campo.options].find((opcao) => opcao.value === "")
      : (campo.type === "hidden" ? null : campo);
    if (!alvo) return;
    const atributo = campo.tagName === "SELECT" ? "textContent" : "placeholder";
    if (travado) {
      if (alvo.dataset.original === undefined) alvo.dataset.original = alvo[atributo];
      alvo[atributo] = "—";
    } else if (alvo.dataset.original !== undefined) {
      alvo[atributo] = alvo.dataset.original;
      delete alvo.dataset.original;
    }
  });
}

// Põe o cursor no campo: no fim do texto, ou já com a lista aberta.
function focarCampo(campo) {
  campo.focus();
  if (campo.tagName === "SELECT") {
    try { campo.showPicker(); } catch (erro) { /* navegador sem showPicker: fica só o foco */ }
  } else if (campo.tagName === "TEXTAREA" || /^(text|search|tel|email|url)$/.test(campo.type)) {
    const fim = campo.value.length;
    campo.setSelectionRange(fim, fim);
  }
}

function encherDatalist(datalist, valores) {
  datalist.innerHTML = "";
  valores.forEach((valor) => {
    const opcao = document.createElement("option");
    opcao.value = valor;
    datalist.appendChild(opcao);
  });
}

// Sugestões que buscam enquanto digita, sem diferenciar acento nem
// maiúscula ("sindico" acha "Síndico"). `coleta(termo)` devolve
// [{ rotulo, detalhe, valor, excluir }]; `aoEscolher(valor)` faz o resto.
// Item com `excluir` (o aviso, ex. "Excluir empresa?") ganha um "×"
// vermelho: o 1º toque mostra o aviso, o 2º chama `aoExcluir(valor)`.
function ligarSugestoesContato(input, listaEl, coleta, aoEscolher, aoExcluir) {
  function atualizar() {
    const itens = coleta(normalizarTexto(input.value)).slice(0, 8);
    listaEl.innerHTML = "";
    listaEl.classList.toggle("hidden", !itens.length);
    itens.forEach(({ rotulo, detalhe, valor, excluir }) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "sugestao-item";
      item.textContent = rotulo;
      if (detalhe) {
        const extra = document.createElement("span");
        extra.className = "sugestao-detalhe";
        extra.textContent = detalhe;
        item.appendChild(extra);
      }
      // mousedown (não click) dispara antes do blur do campo, senão a lista
      // já teria sumido quando o clique chegasse.
      item.addEventListener("mousedown", (evento) => {
        evento.preventDefault();
        listaEl.classList.add("hidden");
        aoEscolher(valor);
      });
      if (!aoExcluir || !excluir) {
        listaEl.appendChild(item);
        return;
      }
      const linha = document.createElement("div");
      linha.className = "sugestao-linha";
      const tirar = document.createElement("button");
      tirar.type = "button";
      tirar.className = "sugestao-excluir";
      tirar.textContent = "×";
      tirar.title = `Excluir ${valor}`;
      tirar.setAttribute("aria-label", tirar.title);
      // mousedown pelo mesmo motivo dos itens: o campo não perde o foco.
      tirar.addEventListener("mousedown", async (evento) => {
        evento.preventDefault();
        if (!tirar.classList.contains("confirmando")) {
          listaEl.querySelectorAll(".sugestao-excluir.confirmando").forEach((outro) => {
            outro.classList.remove("confirmando");
            outro.textContent = "×";
          });
          tirar.classList.add("confirmando");
          tirar.textContent = excluir;
          return;
        }
        tirar.disabled = true;
        tirar.textContent = "Excluindo...";
        try {
          await aoExcluir(valor);
        } finally {
          if (document.activeElement === input) atualizar();
        }
      });
      linha.append(item, tirar);
      listaEl.appendChild(linha);
    });
  }

  input.addEventListener("focus", atualizar);
  input.addEventListener("input", atualizar);
  input.addEventListener("blur", () => listaEl.classList.add("hidden"));
  // Enter escolhe a primeira sugestão, em vez de mandar o formulário.
  input.addEventListener("keydown", (evento) => {
    if (evento.key !== "Enter") return;
    const primeira = listaEl.classList.contains("hidden") ? null : listaEl.querySelector(".sugestao-item");
    if (!primeira) return;
    evento.preventDefault();
    primeira.dispatchEvent(new MouseEvent("mousedown"));
  });
}

// O primeiro toque avisa, o segundo confirma — mesmo padrão do resto do app,
// em vez do alerta do navegador.
function ligarExclusao(botao, textoNormal, textoConfirmar, acao) {
  botao.addEventListener("click", async () => {
    if (!botao.classList.contains("confirmando")) {
      botao.classList.add("confirmando");
      botao.textContent = textoConfirmar;
      return;
    }

    botao.disabled = true;
    try {
      await acao();
    } finally {
      botao.disabled = false;
      desarmarConfirmacao(botao, textoNormal);
    }
  });
}

function desarmarConfirmacao(botao, textoNormal) {
  if (!botao) return;
  botao.classList.remove("confirmando");
  if (textoNormal) botao.textContent = textoNormal;
}

// ----- Anexos e PDF -----

// A miniatura de cada anexo é um endereço de blob criado por
// URL.createObjectURL, e o navegador segura o arquivo inteiro na memória até
// alguém devolver esse endereço. Sem isso, cada foto de 5MB tirada da lista
// (ou deixada pra trás ao trocar de chamado) ficava presa até fechar o app.
function soltarAnexo(anexo) {
  if (anexo && anexo.url) URL.revokeObjectURL(anexo.url);
}

function soltarAnexos(lista) {
  (lista || []).forEach(soltarAnexo);
}

function arquivoParaBase64(arquivo) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(",")[1] || "");
    leitor.onerror = () => reject(new Error("Não consegui ler o arquivo."));
    leitor.readAsDataURL(arquivo);
  });
}

// Um input pra foto (accept="image/*") e outro pra PDF (accept="application/
// pdf"), em vez de um só misturando os dois tipos: no celular, um "accept"
// puro de imagem é o que faz o navegador abrir a galeria de fotos direto,
// em vez do gerenciador de arquivos genérico.
async function processaArquivosSelecionados(inputEl, listaArquivos, statusFn, redesenhaFn) {
  const arquivos = Array.from(inputEl.files || []);
  for (const arquivo of arquivos) {
    if (arquivo.size > 5 * 1024 * 1024) {
      statusFn("error", `"${arquivo.name}" passa de 5MB e não foi adicionado.`);
      continue;
    }
    try {
      const base64 = await arquivoParaBase64(arquivo);
      listaArquivos.push({
        filename: arquivo.name, contentType: arquivo.type || "application/octet-stream",
        base64, url: URL.createObjectURL(arquivo),
      });
    } catch (err) {
      statusFn("error", `Não consegui ler "${arquivo.name}".`);
    }
  }
  inputEl.value = "";
  redesenhaFn();
}

// O botão de anexo é um <label> disfarçado (o input de arquivo de verdade
// fica escondido) — <label> não entra na navegação por Tab nem responde a
// Enter/Espaço sozinho, então isso completa manualmente.
function ligarBotaoAnexoTeclado(labelEl) {
  labelEl.addEventListener("keydown", (evento) => {
    if (evento.key === "Enter" || evento.key === " ") {
      evento.preventDefault();
      labelEl.click();
    }
  });
}

// Abre um PDF do n8n numa aba nova pelo mesmo caminho (a janela é aberta já no toque, senão o bloqueador de
// pop-up barra). Usado pelo documento do Veículo (13/11/2026).
async function abrirPdfEmNovaAba(url) {
  const janela = window.open("", "_blank");
  if (!janela) { window.location.href = url; return; }
  try {
    const resposta = await fetch(url, { cache: "no-store" });
    if (!resposta.ok) throw new Error("HTTP " + resposta.status);
    const blobUrl = URL.createObjectURL(new Blob([await resposta.arrayBuffer()], { type: "application/pdf" }));
    janela.location.href = blobUrl;
    setTimeout(() => URL.revokeObjectURL(blobUrl), 120000);
  } catch (err) {
    janela.close();
    mostrarToast("Não consegui abrir o PDF agora.");
  }
}
