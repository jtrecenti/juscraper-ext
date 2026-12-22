// TJGO, jurisprudência (Projudi): a pessoa faz a busca no site, e o Cloudflare Turnstile resolve no navegador dela.
// A extensão percorre as páginas seguintes como a paginação do próprio site (``submitForm(pos)``), que não pede
// token: ``PaginaAtual=2`` e ``PosicaoPaginaAtual`` com a posição da página, o resto do formulário igual.
(() => {
  "use strict";
  const { JE } = globalThis;
  const URL_BUSCA = `${location.origin}/ConsultaJurisprudencia`;
  const PAUSA_MS = 2000;
  const MAXIMO_PADRAO = 20;
  const CAMPOS_DO_TOKEN = ["g-recaptcha-response", "cf-turnstile-response"];

  function paresDoFormulario(formulario, posicao) {
    const pares = [];
    for (const [nome, valor] of new FormData(formulario)) {
      if (typeof valor !== "string" || CAMPOS_DO_TOKEN.includes(nome)) continue;
      if (nome === "PaginaAtual" || nome === "PosicaoPaginaAtual") continue;
      pares.push([nome, valor]);
    }
    pares.unshift(["PaginaAtual", "2"], ["PosicaoPaginaAtual", String(posicao)]);
    return pares;
  }

  async function baixar(p, formulario, total, campoPaginas) {
    const primeira = JE.tjgoCjsg.decisoes(document);
    const porPagina = primeira.length || 10;
    const paginas = Math.ceil(total / porPagina);
    const ate = Math.min(paginas, Number(campoPaginas.value) || paginas);
    // A página aberta já é a primeira; as demais vêm pelo formulário da busca.
    const decisoes = primeira.map((decisao) => ({ pagina: 1, ...decisao }));
    for (let pagina = 2; pagina <= ate; pagina++) {
      await p.pausa(PAUSA_MS);
      p.status(`Página ${pagina} de ${ate} (${decisoes.length} decisões até aqui)`);
      p.progresso(pagina - 1, ate);
      const { texto } = await JE.buscarTexto(URL_BUSCA, {
        method: "POST",
        codificacao: "windows-1252",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: JE.formularioCp1252(paresDoFormulario(formulario, pagina - 1)),
      });
      const lidas = JE.tjgoCjsg.decisoes(JE.html(texto));
      if (!lidas.length) {
        throw new Error(
          `a página ${pagina} veio sem decisões. O portal pode ter pedido um novo desafio do Turnstile: ` +
            "refaça a busca nesta aba e tente de novo."
        );
      }
      decisoes.push(...lidas.map((decisao) => ({ pagina, ...decisao })));
    }
    p.progresso(ate, ate);
    await JE.entregar(p, {
      fonte: "TJGO cjsg",
      descricao: `${decisoes.length} de ${total} decisões (páginas 1 a ${ate} de ${paginas})`,
      tabelas: { decisoes },
    });
  }

  const total = JE.tjgoCjsg.total(document);
  const formulario = document.getElementById("Formulario");
  if (total === null || !formulario) return;
  const painel = JE.criarPainel({ titulo: "TJGO, jurisprudência" });
  const porPagina = JE.tjgoCjsg.decisoes(document).length || 10;
  const paginas = Math.ceil(total / porPagina);
  const campoPaginas = painel.campo({
    id: "ate-pagina",
    rotulo: "Baixar até a página",
    tipo: "number",
    valor: String(Math.min(paginas, MAXIMO_PADRAO)),
  });
  painel.acao({
    id: "baixar-pesquisa",
    rotulo: `Baixar dados desta pesquisa (${total.toLocaleString("pt-BR")}, ${paginas} páginas)`,
    executar: (p) => baixar(p, formulario, total, campoPaginas),
  });
})();
