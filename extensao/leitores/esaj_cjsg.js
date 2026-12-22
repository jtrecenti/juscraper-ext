// Leitor da página de resultados do cjsg do eSAJ (``trocaDePagina.do``), como o ``cjsg_parse`` do juscraper.
(() => {
  "use strict";
  const JE = (globalThis.JE = globalThis.JE || {});

  // Como o eSAJ grava a data que falta.
  const DATA_AUSENTE = "30/12/1899";
  const CORRECOES = { argapso_julgador: "orgao_julgador" };

  /** "Relator(a):" vira ``relator``; "Data de publicação:" vira ``data_publicacao``. */
  function chave(rotulo) {
    let texto = rotulo.replace(/:/g, "").trim().toLowerCase().replace(/\s*\(a\)/g, "");
    texto = JE.semAcento(texto).replace(/ /g, "_").replace(/[()]/g, "").replace(/\//g, "_");
    texto = texto.replace(/_de_/g, "_").replace(/_do_/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "");
    return CORRECOES[texto] || texto;
  }

  function ementa(linha) {
    // Ementa longa vem em duas divs: a prévia visível e a completa, oculta.
    const divs = [...linha.querySelectorAll('div[align="justify"]')];
    const oculta = divs.find((div) => (div.getAttribute("style") || "").includes("display: none"));
    const fonte = oculta || divs[0] || linha;
    return JE.texto(fonte).replace(/^Ementa:/, "").trim() || null;
  }

  function decisao(linha) {
    const celulas = [...linha.children].filter((no) => no.tagName === "TD");
    const tabela = celulas[1] && celulas[1].querySelector("table");
    if (!tabela) return null;
    const dados = {};
    const link = tabela.querySelector("a.esajLinkLogin.downloadEmenta");
    if (link) {
      dados.processo = JE.texto(link);
      dados.cd_acordao = link.getAttribute("cdacordao");
      dados.cd_foro = link.getAttribute("cdforo");
    }
    for (const campo of tabela.querySelectorAll("tr.ementaClass2")) {
      const rotulo = JE.texto(campo.querySelector("strong"));
      if (!rotulo) continue;
      if (rotulo.toLowerCase().includes("ementa:")) {
        dados.ementa = ementa(campo);
        continue;
      }
      const nome = chave(rotulo);
      if (nome === "outros_numeros") continue;
      let valor = JE.texto(campo).replace(rotulo, "").trim().replace(/^:/, "").trim();
      if (nome.startsWith("data_") && valor === DATA_AUSENTE) valor = null;
      dados[nome] = valor;
    }
    if (!("ementa" in dados)) dados.ementa = null;
    return dados;
  }

  JE.esajCjsg = {
    POR_PAGINA: 20,
    chave,
    /** Total de decisões da aba (``A`` acórdãos, ``D`` monocráticas...), ou ``null`` fora da página de resultados. */
    total(doc) {
      const entrada = doc.querySelector('input[id^="totalResultadoAbaRetornoFiltro-"]');
      return entrada ? Number(entrada.value) : null;
    },
    /** As decisões de uma página, uma por ``tr.fundocinza1``. */
    decisoes(doc) {
      return [...doc.querySelectorAll("tr.fundocinza1")].map(decisao).filter(Boolean);
    },
  };
})();
