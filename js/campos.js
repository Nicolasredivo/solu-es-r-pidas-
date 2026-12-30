// Aviso de e-mail e telefone com jeito de errado, rótulos ligados aos campos e botão de copiar.

// ----- Aviso de e-mail e telefone com jeito de errado -----

// O que decide a regra é onde o campo está, não o que ele é.
function tipoDoCampo(campo) {
  if (campo.id === "emails" || campo.classList.contains("d-emails")) return "emails";
  if (campo.id === "whatsapp-cnpj" || campo.classList.contains("d-whatsapp-cnpj")) {
    return "telefone";
  }

  if (campo.classList.contains("canal-valor")) {
    if (campo.closest(".contato-emails")) return "email";
    if (campo.closest(".contato-whatsapps")) return "telefone";
  }

  return null;
}

function mostrarAvisoCampo(campo, mensagem) {
  let aviso = campo.nextElementSibling;
  if (!aviso || !aviso.classList.contains("campo-aviso")) {
    if (!mensagem) return;
    aviso = document.createElement("p");
    aviso.className = "campo-aviso";
    campo.insertAdjacentElement("afterend", aviso);
  }

  aviso.textContent = mensagem;
  aviso.classList.toggle("hidden", !mensagem);
}

// Avisa, não impede: pode existir um caso legítimo que a regra não prevê, e
// travar o cadastro por causa disso seria pior que o erro de digitação.
function conferirCampo(campo) {
  const tipo = tipoDoCampo(campo);
  if (!tipo) return;

  const valor = campo.value.trim();
  if (!valor) {
    mostrarAvisoCampo(campo, "");
    return;
  }

  if (tipo === "telefone") {
    mostrarAvisoCampo(campo, pareceTelefone(valor) ? "" : "Isso não parece um telefone.");
    return;
  }

  if (tipo === "email") {
    mostrarAvisoCampo(campo, pareceEmail(valor) ? "" : "Isso não parece um e-mail.");
    return;
  }

  // Campo de vários e-mails: aponto quais das partes não passaram.
  const partes = valor.split(/[,;]/).map((parte) => parte.trim()).filter(Boolean);
  const ruins = partes.filter((parte) => !pareceEmail(parte));
  mostrarAvisoCampo(
    campo,
    ruins.length === 0
      ? ""
      : `Não parece e-mail: ${ruins.join(", ")}`
  );
}

document.addEventListener("input", (event) => {
  const campo = event.target;
  if (!(campo instanceof HTMLInputElement)) return;
  if (tipoDoCampo(campo) !== "telefone") return;
  campo.value = formatarTelefone(campo.value);
});

// Um ouvinte só, no documento: os campos de contato nascem depois, clonados
// dos moldes, e assim não preciso ligar nada em cada um que aparece.
document.addEventListener(
  "focusout",
  (event) => {
    if (event.target instanceof HTMLInputElement) conferirCampo(event.target);
  },
  true
);

// ----- Rótulo ligado ao campo (acessibilidade, auditoria de 13/11/2026) -----
//
// Nos moldes (endereço, contato, edição do cadastro, linhas do Financeiro) o
// rótulo vem logo antes do campo, mas sem "for", porque o mesmo molde se repete
// na tela e um id fixo se repetiria. Resultado: o leitor de tela não dizia o
// nome do campo, e tocar no rótulo não levava a ele. Aqui cada rótulo solto é
// ligado ao campo que vem logo depois dele, com um id próprio, inclusive nos
// blocos que nascem depois (clonados dos moldes).
// Caixinha de marcar, opção e arquivo ficam de fora: tocar no texto passaria a
// marcar/abrir, e isso mudaria o comportamento de hoje.
const CAMPO_ROTULAVEL = "input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]), select, textarea";
let rotulosLigados = 0;
function ligarRotulos(raiz) {
  raiz.querySelectorAll("label:not([for])").forEach((rotulo) => {
    const campo = rotulo.nextElementSibling;
    if (!campo || !campo.matches(CAMPO_ROTULAVEL) || rotulo.querySelector("input, select, textarea")) return;
    if (!campo.id) campo.id = `campo-rotulado-${++rotulosLigados}`;
    rotulo.htmlFor = campo.id;
  });
}
ligarRotulos(document);

// Botão de copiar no nome de um campo (documento, nomes, endereço do cliente) ou
// ao lado de cada WhatsApp/e-mail. Copia o que está escrito no campo (o de logo
// abaixo do nome, ou o da mesma linha); não destrava o cadastro, porque o toque
// para editar ignora botões (e botão dentro do rótulo não foca o campo).
document.addEventListener("click", (evento) => {
  const botao = evento.target.closest && evento.target.closest(".campo-copiar");
  if (!botao) return;
  const rotulo = botao.closest("label");
  const campo = rotulo ? rotulo.nextElementSibling : botao.parentElement.querySelector("input, textarea");
  const valor = campo && "value" in campo ? String(campo.value).trim() : "";
  if (valor) copiarTexto(valor, botao.dataset.aviso || "Copiado.");
});

new MutationObserver((mudancas) => {
  mudancas.forEach((m) => m.addedNodes.forEach((no) => {
    if (no.nodeType !== 1) return;
    ligarRotulos(no.matches("label") && no.parentElement ? no.parentElement : no);
  }));
}).observe(document.body, { childList: true, subtree: true });
