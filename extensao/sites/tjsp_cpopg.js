// TJSP, consulta de processos de 1º grau (cpopg): a pessoa cola ou envia a lista de números CNJ, e a
// extensão consulta um por um na sessão da página, com as partes e todas as movimentações.
(() => {
  "use strict";
  const { JE } = globalThis;
  const BASE = `${location.origin}/cpopg/`;
  const PAUSA_MS = 1000;
  const CODIFICACAO = "utf-8";

  function parametrosDaBusca(cnj) {
    const digitos = JE.soDigitos(cnj);
    return new URLSearchParams({
      conversationId: "",
      cbPesquisa: "NUMPROC",
      numeroDigitoAnoUnificado: `${digitos.slice(0, 7)}-${digitos.slice(7, 9)}.${digitos.slice(9, 13)}`,
      foroNumeroUnificado: digitos.slice(16),
      "dadosConsulta.valorConsultaNuUnificado": cnj,
      "dadosConsulta.valorConsulta": "",
      "dadosConsulta.tipoNuProcesso": "UNIFICADO",
    });
  }

  async function movimentacoes(p, codigo) {
    // Só funciona logo depois do show.do do mesmo processo, na mesma sessão.
    const lidas = [];
    const vistos = new Set();
    let cursor = null;
    for (let pagina = 1; ; pagina++) {
      const consulta = new URLSearchParams({ "processo.codigo": codigo });
      if (cursor) consulta.set("cursor", cursor);
      const { texto } = await JE.buscarTexto(`${BASE}carregarMovimentacoesAjax.do?${consulta}`, {
        codificacao: CODIFICACAO,
      });
      if (texto.includes("mensagemErroMovimentacoes")) throw new Error("o portal recusou as movimentações");
      // As páginas depois da primeira são só linhas ``<tr>``, que o DOMParser descarta fora de uma tabela.
      const doc = JE.html(pagina === 1 ? texto : `<table>${texto}</table>`);
      lidas.push(...JE.esajCpopg.movimentacoes(doc));
      cursor = JE.esajCpopg.proximoCursor(doc);
      if (!cursor) return lidas;
      if (vistos.has(cursor)) throw new Error("o cursor das movimentações se repetiu");
      vistos.add(cursor);
      await p.pausa(300);
    }
  }

  async function processo(p, cnj, url, texto, tabelas) {
    const doc = JE.html(texto);
    const basicos = { cnj_pesquisado: cnj, ...JE.esajCpopg.basicos(doc), url };
    if (JE.esajCpopg.pedeSenha(texto) && !basicos.classe) {
      tabelas.basicos.push({ ...basicos, motivo_falha: "segredo_de_justica" });
      return;
    }
    tabelas.basicos.push({ ...basicos, motivo_falha: null });
    const id = basicos.id_processo;
    tabelas.partes.push(...JE.esajCpopg.partes(doc).map((parte) => ({ id_processo: id, ...parte })));
    let movs = JE.esajCpopg.movimentacoes(doc);
    const codigo = JE.esajCpopg.codigo(doc);
    if (JE.esajCpopg.movimentacoesPorAjax(doc) && codigo) movs = await movimentacoes(p, codigo);
    tabelas.movimentacoes.push(...movs.map((mov) => ({ id_processo: id, ...mov })));
  }

  async function consultar(p, cnj, tabelas) {
    const { texto, url } = await JE.buscarTexto(`${BASE}search.do?${parametrosDaBusca(cnj)}`, {
      codificacao: CODIFICACAO,
    });
    if (texto.toLowerCase().includes("multiplas consultas simult")) {
      throw new Error("o portal recusou por consultas simultâneas: feche outras abas do eSAJ e tente de novo");
    }
    const doc = JE.html(texto);
    const tipo = JE.esajCpopg.tipoDaPagina(doc, texto);
    if (tipo === "nao_encontrado") {
      tabelas.basicos.push({ cnj_pesquisado: cnj, motivo_falha: "nao_encontrado" });
    } else if (tipo === "processo") {
      await processo(p, cnj, url, texto, tabelas);
    } else if (tipo === "lista") {
      // O número com mais de um processo (principal e incidentes): cada um tem a sua página.
      for (const href of JE.esajCpopg.linksDaLista(doc)) {
        await p.pausa(PAUSA_MS);
        const pagina = await JE.buscarTexto(new URL(href, location.origin).href, { codificacao: CODIFICACAO });
        await processo(p, cnj, pagina.url, pagina.texto, tabelas);
      }
    } else {
      tabelas.basicos.push({ cnj_pesquisado: cnj, motivo_falha: "resposta_inesperada" });
    }
  }

  async function baixar(p, campoLista, campoArquivo) {
    const cnjs = JE.cnjs(`${campoLista.value}\n${await JE.lerArquivo(campoArquivo)}`);
    if (!cnjs.length) throw new Error("nenhum número CNJ na lista nem no arquivo");
    const tabelas = { basicos: [], partes: [], movimentacoes: [] };
    for (const [i, cnj] of cnjs.entries()) {
      p.status(`Processo ${i + 1} de ${cnjs.length}: ${cnj}`);
      p.progresso(i, cnjs.length);
      try {
        await consultar(p, cnj, tabelas);
      } catch (erro) {
        if (erro instanceof JE.Cancelado) throw erro;
        tabelas.basicos.push({ cnj_pesquisado: cnj, motivo_falha: "erro", erro: erro.message });
      }
      if (i < cnjs.length - 1) await p.pausa(PAUSA_MS);
    }
    const falhas = tabelas.basicos.filter((linha) => linha.motivo_falha).length;
    p.progresso(cnjs.length, cnjs.length);
    await JE.entregar(p, {
      fonte: "TJSP cpopg",
      descricao: `${cnjs.length} números pesquisados, ${tabelas.basicos.length - falhas} processos lidos, ${falhas} falhas`,
      tabelas,
    });
  }

  const painel = JE.criarPainel({ titulo: "TJSP, processos de 1º grau" });
  const campoLista = painel.campo({
    id: "lista-cnj",
    rotulo: "Números CNJ (um por linha, com ou sem máscara)",
    tipo: "textarea",
    dica: "1000000-00.2024.8.26.0100",
  });
  const campoArquivo = painel.campo({ id: "arquivo-cnj", rotulo: "Ou um arquivo .txt/.csv com os números", tipo: "file" });
  campoArquivo.accept = ".txt,.csv,text/plain,text/csv";
  painel.acao({
    id: "baixar-processos",
    rotulo: "Baixar processos com juscraper",
    executar: (p) => baixar(p, campoLista, campoArquivo),
  });
})();
