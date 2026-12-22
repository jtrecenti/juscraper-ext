// Service worker: guarda as coletas e abre a aba dos resultados; lê o token do JusBR nos pedidos do próprio portal.
"use strict";

const CHAVE_TOKEN = "tokenPdpj";

/** O ``exp`` do JWT, em milissegundos, sem conferir a assinatura (só para avisar que expirou). */
function expiracao(jwt) {
  try {
    const carga = JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return carga.exp ? carga.exp * 1000 : null;
  } catch {
    return null;
  }
}

// O portal do JusBR manda ``Authorization: Bearer <jwt>`` às APIs do PDPJ depois do login.
// O token fica só na memória da sessão do navegador (``storage.session``), e nunca vai para o log.
chrome.webRequest.onSendHeaders.addListener(
  (pedido) => {
    const cabecalho = (pedido.requestHeaders || []).find((h) => h.name.toLowerCase() === "authorization");
    const valor = cabecalho && cabecalho.value;
    if (!valor || !valor.startsWith("Bearer ") || valor === "Bearer undefined") return;
    const token = valor.slice("Bearer ".length);
    chrome.storage.session.set({ [CHAVE_TOKEN]: { token, expiraEm: expiracao(token), vistoEm: Date.now() } });
  },
  { urls: ["https://*.pdpj.jus.br/*"] },
  ["requestHeaders", "extraHeaders"]
);

chrome.runtime.onMessage.addListener((mensagem, remetente, responder) => {
  if (mensagem.tipo === "abrir-resultados") {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    chrome.storage.local
      .set({ [`coleta:${id}`]: mensagem.coleta })
      .then(() => {
        // Ao lado da aba da busca (e no mesmo grupo dela), não no fim da janela.
        const origem = remetente.tab;
        const onde = origem ? { index: origem.index + 1, openerTabId: origem.id, windowId: origem.windowId } : {};
        return chrome.tabs.create({ url: chrome.runtime.getURL(`resultados/resultados.html?id=${id}`), ...onde });
      })
      .then(() => responder({ id }));
    return true;
  }
  if (mensagem.tipo === "token-pdpj") {
    // Só para o content script do próprio portal.
    const origem = remetente.origin || (remetente.url && new URL(remetente.url).origin);
    if (origem !== "https://portaldeservicos.pdpj.jus.br") {
      responder({});
      return false;
    }
    chrome.storage.session.get(CHAVE_TOKEN).then((guardado) => responder(guardado[CHAVE_TOKEN] || {}));
    return true;
  }
  return false;
});
