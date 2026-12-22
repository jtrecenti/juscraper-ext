// Utilidades comuns: os leitores e os scripts de cada site usam o objeto global JE.
// O arquivo roda no content script e, nos testes, numa página em branco.
(() => {
  "use strict";
  const JE = (globalThis.JE = globalThis.JE || {});

  JE.pausa = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

  /** Texto do nó com os espaços juntados; "" sem nó. */
  JE.texto = (no) => (no ? no.textContent.replace(/\s+/g, " ").trim() : "");

  JE.semAcento = (texto) => texto.normalize("NFD").replace(/[̀-ͯ]/g, "");

  JE.html = (texto) => new DOMParser().parseFromString(texto, "text/html");

  /**
   * Os bytes como texto: UTF-8 se forem UTF-8 válido, senão ``reserva`` (o windows-1252 dos portais
   * antigos). Os portais nem sempre dizem a codificação certa, e o mesmo portal muda de uma página para
   * outra; texto em windows-1252 com acento quase nunca é UTF-8 válido, então a ordem é segura.
   */
  JE.decodificar = (bytes, reserva = "windows-1252") => {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return new TextDecoder(reserva).decode(bytes);
    }
  };

  /** GET ou POST na sessão da página; devolve o texto já decodificado (``codificacao`` é a reserva). */
  JE.buscarTexto = async (url, { codificacao = "windows-1252", ...opcoes } = {}) => {
    const resposta = await fetch(url, { credentials: "include", ...opcoes });
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status} em ${new URL(url).pathname}`);
    const texto = JE.decodificar(new Uint8Array(await resposta.arrayBuffer()), codificacao);
    return { texto, url: resposta.url };
  };

  const RE_CNJ = /(?<!\d)(\d{7})-?(\d{2})\.?(\d{4})\.?(\d)\.?(\d{2})\.?(\d{4})(?!\d)/g;

  /** Os números CNJ de um texto livre (com ou sem máscara), formatados e sem repetição. */
  JE.cnjs = (texto) => {
    const vistos = new Set();
    for (const m of texto.matchAll(RE_CNJ)) vistos.add(`${m[1]}-${m[2]}.${m[3]}.${m[4]}.${m[5]}.${m[6]}`);
    return [...vistos];
  };

  JE.soDigitos = (texto) => texto.replace(/\D/g, "");

  // O byte de cada caractere do windows-1252 acima de 0x7F, como os navegadores
  // codificam o formulário de uma página em iso-8859-1 (o U+2013 vira o byte 0x96).
  const BYTE_CP1252 = new Map();
  const decodificador = new TextDecoder("windows-1252");
  for (let byte = 0x80; byte <= 0xff; byte++) BYTE_CP1252.set(decodificador.decode(new Uint8Array([byte])), byte);

  const hexa = (byte) => `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;

  function porcentoCp1252(valor) {
    let saida = "";
    for (const caractere of String(valor)) {
      const codigo = caractere.codePointAt(0);
      if (/[A-Za-z0-9*\-._]/.test(caractere)) saida += caractere;
      else if (caractere === " ") saida += "+";
      else if (codigo < 0x80) saida += hexa(codigo);
      else if (BYTE_CP1252.has(caractere)) saida += hexa(BYTE_CP1252.get(caractere));
      // Fora do windows-1252, o navegador manda a referência numérica do HTML.
      else saida += porcentoCp1252(`&#${codigo};`);
    }
    return saida;
  }

  /** Corpo ``application/x-www-form-urlencoded`` em windows-1252, como o formulário de uma página iso-8859-1. */
  JE.formularioCp1252 = (pares) =>
    pares.map(([chave, valor]) => `${porcentoCp1252(chave)}=${porcentoCp1252(valor)}`).join("&");
})();
