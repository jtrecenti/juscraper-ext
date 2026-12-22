// Leitor da página de resultados da busca de jurisprudência do TJGO (Projudi), como o antigo ``cjsg_parse``.
(() => {
  "use strict";
  const JE = (globalThis.JE = globalThis.JE || {});

  const RE_CNJ = /\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}/;
  const RE_ARQUIVO = /abrirArquivo\('ConsultaJurisprudencia',\s*'(\d+)'\)/;
  const RE_DATA = /^(?:Publicado|Julgado) em\s*(\d{2}\/\d{2}\/\d{4}(?:\s+\d{2}:\d{2}:\d{2})?)?/;

  function decisao(bloco) {
    const dados = {
      processo: (JE.texto(bloco).match(RE_CNJ) || [null])[0],
      id_arquivo: (bloco.innerHTML.match(RE_ARQUIVO) || [null, null])[1],
      serventia: null,
      relator: null,
      tipo_ato: null,
      data: null,
      texto: null,
    };
    for (const paragrafo of bloco.querySelectorAll("p")) {
      // Depois do texto vêm os trechos do inteiro teor, que não entram.
      if (paragrafo.classList.contains("conteudoTexto")) {
        dados.texto = paragrafo.innerText !== undefined ? paragrafo.innerText.trim() : JE.texto(paragrafo);
        break;
      }
      const texto = JE.texto(paragrafo);
      if (!texto) continue;
      const data = texto.match(RE_DATA);
      if (data) dados.data = data[1] || null;
      else if (dados.serventia === null) dados.serventia = texto;
      else if (dados.relator === null) dados.relator = texto;
      else if (dados.tipo_ato === null) dados.tipo_ato = texto;
    }
    return dados;
  }

  JE.tjgoCjsg = {
    /** Total anunciado na legenda ("1.234 resultados encontrados"), ou ``null`` fora da página de resultados. */
    total(doc) {
      const legenda = JE.texto(doc.querySelector("legend.formLocalizarLegenda"));
      const m = legenda.match(/(\d[\d.]*)\s*resultados?\s+encontrados?/i);
      return m ? Number(m[1].replace(/\./g, "")) : null;
    },
    decisoes(doc) {
      return [...doc.querySelectorAll("div.search-result")].map(decisao);
    },
  };
})();
