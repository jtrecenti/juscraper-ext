// TJMA, jurisprudência (Jurisconsult): a pessoa faz a busca no site (o captcha de texto já vem preenchido
// por ``tjma_pagina.js``, e o reCAPTCHA roda no navegador dela). A extensão guarda o JSON de cada página
// que o próprio site recebe e, para as seguintes, clica em "Próximo" na paginação do site, com pausa.
(() => {
  "use strict";
  const { JE } = globalThis;
  const ORIGEM = "juscraper-tjma";
  const POR_PAGINA = 20;
  const PAUSA_MS = 2000;
  const ESPERA_DA_PAGINA_MS = 60000;
  const MAXIMO_PADRAO = 20;

  let busca = null; // {chave, total, paginas: Map(inicio -> linhas)}
  let painel = null;
  let campoPaginas = null;
  let botao = null;
  let esperando = null; // {inicio, resolver, rejeitar}

  /** A busca sem os parâmetros de página e de token: identifica a pesquisa. */
  function chaveDaBusca(url) {
    const parametros = new URL(url).searchParams;
    for (const nome of ["inicioPagina", "fimPagina", "tokenG", "time", "validation", "loggedUser"]) parametros.delete(nome);
    return `${new URL(url).pathname.replace(/\/infinito$/, "")}?${parametros}`;
  }

  const inicioDaPagina = (url) => Number(new URL(url).searchParams.get("inicioPagina")) || 1;

  /** Uma linha por resultado, com o texto da ementa sem as quebras de linha repetidas. */
  function linha(registro, pagina) {
    const saida = { pagina };
    for (const [chave, valor] of Object.entries(registro)) {
      saida[chave] = typeof valor === "string" ? valor.replace(/\n{3,}/g, "\n\n").trim() : valor;
    }
    return saida;
  }

  function botaoDoSite(texto) {
    return [...document.querySelectorAll("button, a, li")].find(
      (el) => el.offsetParent !== null && JE.texto(el) === texto
    );
  }

  function esperarPagina(inicio) {
    if (busca.paginas.has(inicio)) return Promise.resolve();
    return new Promise((resolver, rejeitar) => {
      const prazo = setTimeout(
        () => rejeitar(new Error("o site não devolveu a página a tempo; refaça a busca e tente de novo")),
        ESPERA_DA_PAGINA_MS
      );
      esperando = { inicio, resolver: () => (clearTimeout(prazo), resolver()), rejeitar };
    });
  }

  async function baixar(p) {
    const paginas = Math.ceil(busca.total / POR_PAGINA);
    const ate = Math.min(paginas, Number(campoPaginas.value) || paginas);
    for (let pagina = 1; pagina <= ate; pagina++) {
      const inicio = (pagina - 1) * POR_PAGINA + 1;
      p.status(`Página ${pagina} de ${ate}`);
      p.progresso(pagina - 1, ate);
      if (!busca.paginas.has(inicio)) {
        await p.pausa(PAUSA_MS);
        // Pela paginação do próprio site: "Início" para a primeira, "Próximo" para as demais.
        const alvo = botaoDoSite(pagina === 1 ? "Início" : "Próximo");
        if (!alvo) throw new Error(`não achei o botão "${pagina === 1 ? "Início" : "Próximo"}" da paginação do site`);
        const chegou = esperarPagina(inicio);
        alvo.click();
        await chegou;
      }
    }
    const decisoes = [];
    for (let pagina = 1; pagina <= ate; pagina++) {
      const linhas = busca.paginas.get((pagina - 1) * POR_PAGINA + 1) || [];
      decisoes.push(...linhas.map((registro) => linha(registro, pagina)));
    }
    p.progresso(ate, ate);
    await JE.entregar(p, {
      fonte: "TJMA cjsg",
      descricao: `${decisoes.length} de ${busca.total} decisões (páginas 1 a ${ate} de ${paginas})`,
      tabelas: { decisoes },
    });
  }

  function mostrarPainel() {
    const paginas = Math.ceil(busca.total / POR_PAGINA);
    const rotulo = `Baixar dados desta pesquisa (${busca.total.toLocaleString("pt-BR")}, ${paginas} páginas)`;
    if (!painel) {
      painel = JE.criarPainel({ titulo: "TJMA, jurisprudência" });
      campoPaginas = painel.campo({ id: "ate-pagina", rotulo: "Baixar até a página", tipo: "number" });
      botao = painel.acao({ id: "baixar-pesquisa", rotulo, executar: baixar });
    }
    botao.textContent = rotulo;
    campoPaginas.value = String(Math.min(paginas, MAXIMO_PADRAO));
  }

  window.addEventListener("message", (evento) => {
    const dados = evento.data;
    if (evento.source !== window || !dados || dados.origem !== ORIGEM) return;
    if (dados.tipo === "erro") {
      if (painel) painel.status(`O site recusou a busca: ${JSON.stringify(dados.erro)}`, { erro: true });
      return;
    }
    const chave = chaveDaBusca(dados.url);
    const total = Number((dados.lista[0] || {}).int_count) || dados.lista.length;
    if (!busca || busca.chave !== chave) {
      busca = { chave, total, paginas: new Map() };
      mostrarPainel();
    }
    const inicio = inicioDaPagina(dados.url);
    busca.paginas.set(inicio, dados.lista);
    if (esperando && esperando.inicio === inicio) {
      const { resolver } = esperando;
      esperando = null;
      resolver();
    }
  });
})();
