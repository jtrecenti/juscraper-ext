// Leitor da consulta de processos de 1º grau do eSAJ (``search.do``, ``show.do`` e as movimentações por AJAX).
(() => {
  "use strict";
  const JE = (globalThis.JE = globalThis.JE || {});

  const FIXOS = {
    id_processo: "#numeroProcesso",
    classe: "#classeProcesso",
    assunto: "#assuntoProcesso",
    foro: "#foroProcesso",
    vara: "#varaProcesso",
    juiz: "#juizProcesso",
    distribuicao: "#dataHoraDistribuicaoProcesso",
    valor_acao: "#valorAcaoProcesso",
    situacao: "#labelSituacaoProcesso",
  };

  function basicos(doc) {
    const dados = {};
    for (const [nome, seletor] of Object.entries(FIXOS)) dados[nome] = JE.texto(doc.querySelector(seletor)) || null;
    // Os demais campos rotulados ("Área", "Controle", "Outros assuntos"...).
    for (const rotulo of doc.querySelectorAll(
      "#containerDadosPrincipaisProcesso span.unj-label, #maisDetalhes span.unj-label"
    )) {
      const coluna = rotulo.closest('div[class*="col-"]');
      const valor = coluna && [...coluna.children].find((no) => no.tagName === "DIV");
      const nome = chave(JE.texto(rotulo));
      if (valor && nome && !(nome in dados)) dados[nome] = JE.texto(valor) || null;
    }
    return dados;
  }

  function chave(rotulo) {
    return JE.semAcento(rotulo.replace(/:/g, "").trim().toLowerCase())
      .replace(/[()]/g, "")
      .replace(/[\s/]+/g, "_")
      .replace(/_(de|do|da)_/g, "_")
      .replace(/^_|_$/g, "");
  }

  function partes(doc) {
    const tabelas = ["#tableTodasPartes", "#tablePartesPrincipais"]
      .map((seletor) => doc.querySelector(seletor))
      .filter(Boolean);
    const tabela = tabelas.sort((a, b) => b.rows.length - a.rows.length)[0];
    if (!tabela) return [];
    return [...tabela.rows].map((linha) => {
      const [tipoCelula, nomeCelula] = linha.cells;
      // Na célula do nome, cada "Advogado:" (span.mensagemExibindo) abre um representante.
      const pedacos = [];
      let atual = { rotulo: "parte", texto: "" };
      for (const no of nomeCelula ? nomeCelula.childNodes : []) {
        if (no.nodeType === Node.ELEMENT_NODE && no.matches("span.mensagemExibindo")) {
          pedacos.push(atual);
          atual = { rotulo: JE.texto(no).replace(/:$/, ""), texto: "" };
        } else {
          atual.texto += ` ${no.textContent}`;
        }
      }
      pedacos.push(atual);
      const [parte, ...representantes] = pedacos.map((p) => ({ ...p, texto: p.texto.replace(/\s+/g, " ").trim() }));
      return {
        tipo: JE.texto(tipoCelula).replace(/ /g, "").trim() || null,
        nome: parte.texto || null,
        representantes: representantes.map((r) => `${r.rotulo}: ${r.texto}`).join("; ") || null,
        reu_preso: Boolean(nomeCelula && nomeCelula.querySelector("span.reuPreso")),
      };
    });
  }

  function movimentacao(linha) {
    const celulas = linha.cells;
    if (!celulas || celulas.length < 3) return null;
    const descricao = celulas[2].cloneNode(true);
    const italico = descricao.querySelector('span[style*="italic"]');
    const observacao = italico ? JE.texto(italico) : "";
    if (italico) italico.remove();
    const link = celulas[2].querySelector("a.linkMovVincProc");
    return {
      data: JE.texto(celulas[0]),
      movimento: JE.texto(link) || JE.texto(descricao),
      observacao: observacao || null,
      documento: link ? link.getAttribute("href") : null,
    };
  }

  JE.esajCpopg = {
    /** ``nao_encontrado``, ``lista`` (vários processos), ``processo`` ou ``desconhecida``. */
    tipoDaPagina(doc, texto) {
      if (JE.texto(doc.querySelector("#mensagemRetorno")).includes("Não existem informações disponíveis")) {
        return "nao_encontrado";
      }
      if (doc.querySelector("#listagemDeProcessos")) return "lista";
      if (/class=["'][^"']*\bunj-entity-header\b/.test(texto)) return "processo";
      return "desconhecida";
    },
    /** Links ``show.do`` de cada processo de uma lista. */
    linksDaLista(doc) {
      return [...doc.querySelectorAll("#listagemDeProcessos a[href]")]
        .map((a) => a.getAttribute("href"))
        .filter((href) => href.includes("show.do"));
    },
    /** O ``processo.codigo`` da página do processo, que abre as movimentações. */
    codigo(doc) {
      for (const no of doc.querySelectorAll('form#popupSenha[action], a[href*="processo.codigo="]')) {
        const endereco = no.getAttribute("action") || no.getAttribute("href");
        const codigo = new URL(endereco, "https://esaj.invalid/").searchParams.get("processo.codigo");
        if (codigo) return codigo;
      }
      return null;
    },
    pedeSenha(texto) {
      return /popupSenha:\s*\{\s*mostrar:\s*'true'\s*==\s*'true'/.test(texto);
    },
    basicos,
    partes,
    /** Movimentações de uma página (do processo, da primeira página por AJAX ou de um fragmento de ``<tr>``). */
    movimentacoes(doc) {
      const linhas = doc.querySelectorAll("#tabelaTodasMovimentacoes tr, tr.containerMovimentacao");
      return [...new Set(linhas)].map(movimentacao).filter(Boolean);
    },
    /** O cursor da próxima página de movimentações, ou ``null`` na última. */
    proximoCursor(doc) {
      const primeira = doc.querySelector("#cursorMovimentacoesPaginado");
      if (primeira) return primeira.value || null;
      const seguinte = doc.querySelector("#trCursorMovimentacoes");
      return seguinte ? seguinte.getAttribute("data-cursor") || null : null;
    },
    /** As movimentações ficam para o botão "Exibir" (AJAX), e não na página. */
    movimentacoesPorAjax(doc) {
      const container = doc.querySelector("#containerMovimentacoes");
      return Boolean(container && !container.querySelector("tr") && doc.querySelector("#btnExibirMovimentacoes"));
    },
  };
})();
