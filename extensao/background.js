// Service worker: guarda as coletas e abre a aba dos resultados; lê o token do JusBR nos pedidos do próprio portal.
"use strict";

const CHAVE_TOKEN = "tokenPdpj";
const CLIENTE_DO_PORTAL = "portalexterno-frontend";

/** As declarações do JWT, sem conferir a assinatura (só para saber de quem é e quando expira). */
function declaracoes(jwt) {
  try {
    return JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return null;
  }
}

// O portal do JusBR manda ``Authorization: Bearer <jwt>`` ao ``userinfo`` do SSO logo ao abrir, e às APIs
// do PDPJ quando a pessoa consulta. Só vale o token do cliente do portal (``azp``), não o de outros
// sistemas do PJe que usem o mesmo SSO. O token fica só na memória da sessão do navegador
// (``storage.session``), e nunca vai para o log.
chrome.webRequest.onSendHeaders.addListener(
  (pedido) => {
    const cabecalho = (pedido.requestHeaders || []).find((h) => h.name.toLowerCase() === "authorization");
    const valor = cabecalho && cabecalho.value;
    if (!valor || !valor.startsWith("Bearer ")) return;
    const token = valor.slice("Bearer ".length);
    const carga = declaracoes(token);
    if (!carga || carga.azp !== CLIENTE_DO_PORTAL) return;
    const expiraEm = carga.exp ? carga.exp * 1000 : null;
    chrome.storage.session.set({ [CHAVE_TOKEN]: { token, expiraEm, vistoEm: Date.now() } });
  },
  { urls: ["https://*.pdpj.jus.br/*", "https://sso.cloud.pje.jus.br/auth/realms/pje/protocol/openid-connect/userinfo"] },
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
