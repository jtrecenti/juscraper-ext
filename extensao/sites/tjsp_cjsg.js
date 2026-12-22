// TJSP, jurisprudência (cjsg): a pessoa faz a busca no site, e a extensão percorre as páginas do resultado.
// A busca passa pelo reCAPTCHA no navegador da pessoa; as páginas seguintes (``trocaDePagina.do``) saem da sessão.
(() => {
  "use strict";
  const { JE } = globalThis;
  const BASE = `${location.origin}/cjsg/`;
  const PAUSA_MS = 1000;
  const MAXIMO_PADRAO = 25;

  let painel = null;
  let campoPaginas = null;
  const abasComAcao = new Set();

  async function baixar(p, aba, nome, total) {
    const paginas = Math.ceil(total / JE.esajCjsg.POR_PAGINA);
    const ate = Math.min(paginas, Number(campoPaginas.value) || paginas);
    const decisoes = [];
    for (let pagina = 1; pagina <= ate; pagina++) {
      p.status(`${nome}: página ${pagina} de ${ate} (${decisoes.length} decisões até aqui)`);
      const { texto } = await JE.buscarTexto(`${BASE}trocaDePagina.do?tipoDeDecisao=${aba}&pagina=${pagina}`, {
        codificacao: "windows-1252",
        headers: { Accept: "text/html; charset=latin1;" },
      });
      const lidas = JE.esajCjsg.decisoes(JE.html(texto));
      if (!lidas.length) {
        throw new Error(
          `a página ${pagina} veio sem decisões. A sessão pode ter trocado de busca (outra aba do eSAJ?). ` +
            "Refaça a busca nesta aba e tente de novo."
        );
      }
      decisoes.push(...lidas.map((decisao) => ({ pagina, ...decisao })));
      if (pagina < ate) await p.pausa(PAUSA_MS);
    }
    p.status(`${nome}: ${decisoes.length} decisões. Abrindo os resultados...`);
    await JE.entregar({
      fonte: "TJSP cjsg",
      descricao: `${nome}: ${decisoes.length} de ${total} decisões (páginas 1 a ${ate} de ${paginas})`,
      tabelas: { decisoes },
    });
    p.status(`${nome}: ${decisoes.length} decisões baixadas.`);
  }

  function conferir() {
    // Na página da busca, ``totalResultadoAba-A``; nas respostas da paginação, ``totalResultadoAbaRetornoFiltro-A``.
    const entradas = document.querySelectorAll('input[id^="totalResultadoAba"]');
    if (!entradas.length) return;
    if (!painel) {
      painel = JE.criarPainel({ titulo: "TJSP, jurisprudência" });
      campoPaginas = painel.campo({ id: "ate-pagina", rotulo: "Baixar até a página", tipo: "number", valor: "" });
    }
    for (const entrada of entradas) {
      const aba = entrada.id.split("-").pop();
      if (abasComAcao.has(aba)) continue;
      abasComAcao.add(aba);
      const total = Number(entrada.value);
      const rotulo = document.getElementById(`nomeAba-${aba}`) || document.getElementById(`nomeAbaRetornoFiltro-${aba}`);
      const nome = JE.texto(rotulo).replace(/\(\d+\)$/, "") || aba;
      const paginas = Math.ceil(total / JE.esajCjsg.POR_PAGINA);
      if (!campoPaginas.value) campoPaginas.value = String(Math.min(paginas, MAXIMO_PADRAO));
      painel.acao({
        id: `baixar-${aba}`,
        rotulo: `Baixar ${nome} (${total.toLocaleString("pt-BR")}, ${paginas} páginas)`,
        executar: (p) => baixar(p, aba, nome, total),
      });
    }
  }

  // As abas do resultado podem chegar depois do carregamento da página.
  new MutationObserver(conferir).observe(document.documentElement, { childList: true, subtree: true });
  conferir();
})();
