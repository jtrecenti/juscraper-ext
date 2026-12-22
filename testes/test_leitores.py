"""Os leitores da extensão contra os samples do juscraper; no cjsg do TJSP, comparados com o parser do juscraper."""
from __future__ import annotations

import re

import pandas as pd
import pytest
from juscraper.courts._esaj.parse import _parse_html, _texto_do_html

from conftest import SAMPLES, json_sample, sample

LER_CJSG = "(texto) => { const doc = JE.html(texto); return { total: JE.esajCjsg.total(doc), decisoes: JE.esajCjsg.decisoes(doc) }; }"


@pytest.mark.parametrize("arquivo", ["results_normal_page_01.html", "sem_ementa.html"])
def test_cjsg_tjsp_igual_ao_juscraper(ler, arquivo):
    texto = _texto_do_html((SAMPLES / "tjsp_cjsg" / arquivo).read_bytes())
    lido = ler(LER_CJSG, texto)
    esperado = _parse_html(texto)
    extensao = pd.DataFrame(lido["decisoes"])
    assert len(extensao) == len(esperado) > 0
    # A extensão junta os espaços repetidos e não põe espaço entre o fim de um negrito e a pontuação
    # ("MORAIS</b>." sai "MORAIS."); o juscraper mantém os espaços e põe esse ("MORAIS .").
    def normalizar(valores):
        return [re.sub(r"\s+([.,;:])", r"\1", " ".join(v.split())) if isinstance(v, str) else v for v in valores]

    for coluna in esperado.columns:
        assert coluna in extensao.columns, coluna
        a = extensao[coluna].where(extensao[coluna].notna(), None).tolist()
        b = esperado[coluna].where(esperado[coluna].notna(), None).tolist()
        assert normalizar(a) == normalizar(b), coluna


def test_cjsg_tjsp_total(ler):
    lido = ler(LER_CJSG, _texto_do_html((SAMPLES / "tjsp_cjsg/results_normal_page_01.html").read_bytes()))
    assert lido["total"] == 2571077


def test_cpopg_tjsp_pagina_do_processo(ler):
    lido = ler(
        """(texto) => { const doc = JE.html(texto); return {
            tipo: JE.esajCpopg.tipoDaPagina(doc, texto), basicos: JE.esajCpopg.basicos(doc),
            partes: JE.esajCpopg.partes(doc), codigo: JE.esajCpopg.codigo(doc),
            ajax: JE.esajCpopg.movimentacoesPorAjax(doc) }; }""",
        sample("tjsp_cpopg/show_principal.html"),
    )
    assert lido["tipo"] == "processo"
    assert lido["codigo"]
    assert lido["ajax"] is True
    basicos = lido["basicos"]
    assert basicos["id_processo"]
    assert basicos["classe"] and basicos["foro"] and basicos["vara"]
    assert len(lido["partes"]) >= 2
    assert all(parte["tipo"] and parte["nome"] for parte in lido["partes"])
    assert any(parte["representantes"] for parte in lido["partes"])


def test_cpopg_tjsp_lista_e_nao_encontrado(ler):
    codigo = "(texto) => { const doc = JE.html(texto); return [JE.esajCpopg.tipoDaPagina(doc, texto), JE.esajCpopg.linksDaLista(doc)]; }"
    tipo, links = ler(codigo, sample("tjsp_cpopg/search_lista.html"))
    assert tipo == "lista"
    assert len(links) == 2
    assert all("show.do" in link for link in links)
    assert ler(codigo, sample("tjsp_cpopg/search_sem_informacoes.html"))[0] == "nao_encontrado"


def test_cpopg_tjsp_movimentacoes_paginadas(ler):
    codigo = """([texto, fragmento]) => { const doc = JE.html(fragmento ? `<table>${texto}</table>` : texto);
        return { movs: JE.esajCpopg.movimentacoes(doc), cursor: JE.esajCpopg.proximoCursor(doc) }; }"""
    primeira = ler(codigo, [sample("tjsp_cpopg/movimentacoes_pagina_1.html"), False])
    segunda = ler(codigo, [sample("tjsp_cpopg/movimentacoes_pagina_2.html"), True])
    terceira = ler(codigo, [sample("tjsp_cpopg/movimentacoes_pagina_3.html"), True])
    assert len(primeira["movs"]) == 5 and primeira["cursor"]
    assert len(segunda["movs"]) == 5 and segunda["cursor"]
    assert terceira["movs"] and terceira["cursor"] is None
    todas = primeira["movs"] + segunda["movs"] + terceira["movs"]
    assert all(mov["data"] and mov["movimento"] for mov in todas)
    assert any(mov["observacao"] and "Publica" in mov["observacao"] for mov in todas)
    assert any(mov["documento"] for mov in todas)


def test_jusbr_tabelas_do_detalhe(ler):
    detalhe = json_sample("jusbr/typical_single_details.json")
    lido = ler("(detalhe) => JE.jusbr.tabelas(detalhe)", detalhe)
    atual = detalhe[0]["tramitacaoAtual"]
    assert lido["processos"][0]["tramitacao_atual"] is True
    assert lido["processos"][0]["id_processo"] == detalhe[0]["numeroProcesso"]
    assert len(lido["processos"]) == 1 + sum(
        1 for t in detalhe[0]["tramitacoes"] if t.get("idOrigem") != atual.get("idOrigem")
    )
    assert len(lido["movimentos"]) == sum(len(t.get("movimentos", [])) for t in [atual, *detalhe[0]["tramitacoes"]]
                                          if t is atual or t.get("idOrigem") != atual.get("idOrigem"))
    com_arquivo = [d for d in lido["documentos"] if d["tem_arquivo"]]
    assert com_arquivo and all(d["id_documento"] for d in com_arquivo)


def test_cnjs_e_formulario_cp1252(ler):
    cnjs = ler("(t) => JE.cnjs(t)", "10000001020248260100; 1000000-10.2024.8.26.0100\n0805675-94.2020.8.12.0002 x 123")
    assert cnjs == ["1000000-10.2024.8.26.0100", "0805675-94.2020.8.12.0002"]
    corpo = ler("(p) => JE.formularioCp1252(p)", [["Texto", "usucapião \u2013 rural"], ["a b", "€✓"]])
    assert corpo == "Texto=usucapi%E3o+%96+rural&a+b=%80%26%2310003%3B"

def test_decodifica_utf8_e_cai_no_windows_1252(ler):
    decodificar = "(b) => JE.decodificar(new Uint8Array(b))"
    assert ler(decodificar, list("Apelação Cível".encode())) == "Apelação Cível"
    assert ler(decodificar, list("Apelação Cível".encode("cp1252"))) == "Apelação Cível"
    assert ler(decodificar, list("sem acento".encode())) == "sem acento"
