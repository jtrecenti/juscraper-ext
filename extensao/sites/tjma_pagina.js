// TJMA (Jurisconsult): roda no mundo da página ("world": "MAIN"), antes do app Angular, para ver as
// respostas que o próprio site recebe da API (``apijuris.tjma.jus.br``). Não faz pedido nenhum:
// - no captcha de texto (``/util/gera_captcha``), lê a resposta que vem no próprio token JWT e preenche
//   o campo, como se a pessoa tivesse digitado; a pessoa confere e clica em CONSULTAR;
// - nas respostas da busca, repassa o JSON ao content script da extensão (``window.postMessage``).
(() => {
  "use strict";
  const ORIGEM = "juscraper-tjma";

  /** A resposta do captcha de texto: o ``value`` do JWT é ``"<unix>.<resposta>"`` em base64. */
  function respostaDoCaptcha(jwt) {
    try {
      const base64url = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const carga = JSON.parse(atob(base64url));
      const valor = JSON.parse(atob(carga.value));
      return String(valor).split(".").pop();
    } catch {
      return null;
    }
  }

  function preencherCaptcha(resposta, tentativas = 40) {
    const campo = document.querySelector('ion-input[formcontrolname="recaptcha"] input, input[formcontrolname="recaptcha"]');
    if (!campo) {
      if (tentativas > 0) setTimeout(() => preencherCaptcha(resposta, tentativas - 1), 250);
      return;
    }
    campo.value = resposta;
    // O formulário do site só reavalia o botão CONSULTAR no ``keyup``, como se a pessoa tivesse digitado.
    for (const evento of ["input", "change", "keyup"]) campo.dispatchEvent(new Event(evento, { bubbles: true }));
    campo.title = "Preenchido pelo juscraper-ext";
  }

  function tratar(url, texto) {
    if (!url.includes("apijuris.tjma.jus.br")) return;
    let json;
    try {
      json = JSON.parse(texto);
    } catch {
      return;
    }
    if (url.includes("/util/gera_captcha")) {
      const token = json && json.response && json.response.captcha && json.response.captcha.tokenCaptcha;
      const resposta = token && respostaDoCaptcha(token);
      if (resposta) preencherCaptcha(resposta);
      return;
    }
    const lista = json && json.response && Object.values(json.response).find(Array.isArray);
    if (lista) window.postMessage({ origem: ORIGEM, tipo: "resultado", url, lista }, location.origin);
    else if (json && (json.error || (json.response && json.response.validacao))) {
      window.postMessage({ origem: ORIGEM, tipo: "erro", url, erro: json.error || json.response.validacao }, location.origin);
    }
  }

  const abrir = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (metodo, url, ...resto) {
    this.addEventListener("load", () => {
      try {
        tratar(String(url), this.responseText);
      } catch {
        // a página segue normal mesmo se a extensão não entender a resposta
      }
    });
    return abrir.call(this, metodo, url, ...resto);
  };
})();
