// Atualização automática entre telas.

// ----- Atualização automática entre telas (26/11/2026, pedido do dono) -----
// Terminou uma ação que grava algo (emitir nota, criar boleto, salvar, excluir...): uns segundos depois, as outras
// telas que já foram abertas e estão escondidas buscam os dados de novo sozinhas, em segundo plano (a da frente já se
// atualiza pelo próprio botão que gravou). Na volta ao app, a da frente também, se não houver nada sendo digitado nela;
// senão, fica marcada e recarrega quando for aberta de novo.
// Voltar ao app depois de 1 minuto fora (ex.: mexeu pelo celular) faz o mesmo, para pegar o que mudou em outro aparelho.
// Só leitura não conta como mudança, para as telas não recarregarem sem parar.
const AUTO_LEITURA_CAMINHO = /^(listar-|detalhe-|consultar-|aprimorar-|asaas-extrato)/;
// (30/11/2026: "recebido-ano", do gráfico do Início, é só leitura; antes recarregava todas as telas a cada abertura.)
const AUTO_LEITURA_ACAO = new Set(["listar", "painel", "historico", "cliente", "carregar", "preparar", "faturamento",
  "conferir", "recebidos", "recebido-ano", "preparar-email", "resumo", "sincronizar"]);
function autoMudaDados(caminho, dados) {
  if (AUTO_LEITURA_CAMINHO.test(caminho)) return false;
  const acao = dados && typeof dados.acao === "string" ? dados.acao : "";
  return !AUTO_LEITURA_ACAO.has(acao);
}
// Chamados e Agenda usam a mesma lista: busca uma vez só por rodada.
let autoChamadosEm = 0;
function autoChamados() {
  if (!chamadosPaginaCarregada || Date.now() - autoChamadosEm < 1000) return;
  autoChamadosEm = Date.now();
  carregarChamados();
}
// O que cada tela recarrega (só o que já foi carregado alguma vez; tela nunca aberta carrega ao abrir, como sempre).
const AUTO_TELAS = {
  inicio: () => painelCarregar(true),
  financeiro: () => {
    if (cobDados) cobCarregar({ sincronizar: false }).catch(() => {});
    if (financeiroCarregado) carregarFinanceiro();
  },
  documentos: () => { if (nfLista.children.length || nfAmbiente) carregarNotas(); },
  chamados: autoChamados,
  agenda: autoChamados,
  veiculo: () => { if (veiculoCarregado) carregarVeiculo(); },
};
const autoPendentes = new Set();
let autoTimer = null;
function autoTelaVisivel(nome) {
  const p = document.getElementById(`page-${nome}`);
  return !!p && !p.classList.contains("hidden");
}
function autoPodeMexer(nome) {
  if (!autoTelaVisivel(nome)) return true; // escondida: redesenhar não atrapalha ninguém
  const p = document.getElementById(`page-${nome}`);
  const foco = document.activeElement;
  if (foco && p.contains(foco) && foco.matches("input, textarea, select, [contenteditable]")) return false;
  try { if (pendenteDeSalvar()) return false; } catch (e) { /* sem formulário aberto */ }
  return true;
}
function autoRodar(nome) {
  if (!autoPodeMexer(nome)) { autoPendentes.add(nome); return; }
  autoPendentes.delete(nome);
  try { AUTO_TELAS[nome](); } catch (e) { /* tela ainda não montada: abre carregando, como sempre */ }
}
let autoComVisivel = false;
let autoRodouEm = 0;
function autoAtualizarTudo(atraso = 1500, comVisivel = false) {
  // Trava: gravação que chega logo depois de uma recarga automática veio da própria recarga; não recarrega de novo.
  if (!comVisivel && Date.now() - autoRodouEm < 4000) return;
  clearTimeout(autoTimer);
  autoComVisivel = autoComVisivel || comVisivel;
  autoTimer = setTimeout(() => {
    const visivel = autoComVisivel;
    autoComVisivel = false;
    autoRodouEm = Date.now();
    Object.keys(AUTO_TELAS).forEach((nome) => { if (visivel || !autoTelaVisivel(nome)) autoRodar(nome); });
  }, atraso);
}
// A tela marcada recarrega quando aparece de novo.
Object.keys(AUTO_TELAS).forEach((nome) => {
  const p = document.getElementById(`page-${nome}`);
  if (!p) return;
  new MutationObserver(() => { if (autoPendentes.has(nome) && autoTelaVisivel(nome)) autoRodar(nome); })
    .observe(p, { attributes: true, attributeFilter: ["class"] });
});
let autoSaiuEm = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { autoSaiuEm = Date.now(); return; }
  if (autoSaiuEm && Date.now() - autoSaiuEm > 60000) autoAtualizarTudo(300, true);
});
