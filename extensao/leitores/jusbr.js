// Leitor do detalhe de processo da API do JusBR (``/api/v2/processos/{numero}``): uma linha por tramitação.
(() => {
  "use strict";
  const JE = (globalThis.JE = globalThis.JE || {});

  const descricoes = (lista) => (lista || []).map((item) => item.descricao).filter(Boolean).join("; ") || null;

  /** O UUID do documento, o trecho depois de ``/documentos/`` no ``hrefTexto`` (ou no ``hrefBinario``). */
  function uuidDoDocumento(documento) {
    const href = documento.hrefTexto || documento.hrefBinario || "";
    const m = href.match(/\/documentos\/([^/?]+)/);
    return m ? m[1] : null;
  }

  function tramitacao(numero, sigla, t, atual) {
    const distribuicao = (t.distribuicao || t.distribuicoes || [])[0] || {};
    const orgao = (distribuicao.orgaoJulgador || [])[0] || {};
    const id = { id_processo: numero, grau: (t.grau && t.grau.sigla) || t.instancia || null };
    return {
      processo: {
        ...id,
        tribunal: (t.tribunal && t.tribunal.sigla) || sigla,
        tramitacao_atual: atual,
        ativo: t.ativo ?? null,
        classe: descricoes(t.classe),
        assunto: descricoes(t.assunto),
        valor_acao: t.valorAcao ?? null,
        data_ajuizamento: t.dataHoraAjuizamento || null,
        data_distribuicao: distribuicao.dataHora || null,
        orgao_julgador: orgao.nome || null,
        n_movimentos: (t.movimentos || []).length,
        n_documentos: (t.documentos || []).length,
      },
      movimentos: (t.movimentos || []).map((m) => ({ ...id, data_hora: m.dataHora || null, descricao: m.descricao || null })),
      partes: (t.partes || []).map((parte) => ({
        ...id,
        polo: parte.polo || null,
        tipo_parte: parte.tipoParte || null,
        nome: parte.nome || null,
        tipo_pessoa: parte.tipoPessoa || null,
        sigilosa: parte.sigilosa ?? null,
      })),
      documentos: (t.documentos || []).map((d) => ({
        ...id,
        sequencia: d.sequencia ?? null,
        data_juntada: d.dataHoraJuntada || null,
        nome: d.nome || null,
        tipo: (d.tipo && d.tipo.nome) || null,
        nivel_sigilo: d.nivelSigilo ?? null,
        paginas: (d.arquivo && d.arquivo.quantidadePaginas) ?? null,
        id_documento: uuidDoDocumento(d),
        tem_arquivo: Boolean(d.arquivo),
      })),
    };
  }

  JE.jusbr = {
    uuidDoDocumento,
    /** As tabelas de um detalhe (objeto ou lista com um objeto). A tramitação atual vem primeiro. */
    tabelas(detalhe) {
      const p = Array.isArray(detalhe) ? detalhe[0] : detalhe;
      const saida = { processos: [], movimentos: [], partes: [], documentos: [] };
      if (!p) return saida;
      const numero = p.numeroProcesso;
      const vistas = [];
      if (p.tramitacaoAtual) vistas.push([p.tramitacaoAtual, true]);
      for (const t of p.tramitacoes || []) {
        // A tramitação atual também aparece na lista; a mesma origem não entra duas vezes.
        if (p.tramitacaoAtual && t.idOrigem && t.idOrigem === p.tramitacaoAtual.idOrigem) continue;
        vistas.push([t, false]);
      }
      for (const [t, atual] of vistas) {
        const lida = tramitacao(numero, p.siglaTribunal, t, atual);
        saida.processos.push({ ...lida.processo, nivel_sigilo: p.nivelSigilo ?? null });
        saida.movimentos.push(...lida.movimentos);
        saida.partes.push(...lida.partes);
        saida.documentos.push(...lida.documentos);
      }
      return saida;
    },
  };
})();
