"""A extensão carregada no Chromium, no portal real do TJSP (``-m ao_vivo``).

No cjsg, o teste faz a busca pelo formulário, como uma pessoa (o reCAPTCHA invisível do TJSP decide se
passa), e daí em diante usa só a extensão. No fim, a extensão baixa a planilha sozinha.
"""
from __future__ import annotations

import json
import re
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import openpyxl
import pytest
from playwright.sync_api import BrowserContext, Page, sync_playwright

from conftest import EXTENSAO

pytestmark = pytest.mark.ao_vivo

CNJ_CPOPG = "1502870-48.2020.8.26.0161"


@pytest.fixture
def contexto(tmp_path: Path) -> Iterator[BrowserContext]:
    with sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context(
            str(tmp_path / "perfil"),
            channel="chromium",
            headless=True,
            accept_downloads=True,
            args=[f"--disable-extensions-except={EXTENSAO}", f"--load-extension={EXTENSAO}"],
        )
        yield ctx
        ctx.close()


def _baixar(pagina: Page, clicar: Callable[[], None], pasta: Path) -> tuple[openpyxl.Workbook, dict[str, Any]]:
    """Clica na ação da extensão, espera a planilha que ela baixa sozinha e pega também o .json do painel."""
    with pagina.expect_download(timeout=300_000) as baixado:
        clicar()
    assert baixado.value.suggested_filename.startswith("juscraper - ")
    assert baixado.value.suggested_filename.endswith(".xlsx")
    planilha = pasta / baixado.value.suggested_filename
    baixado.value.save_as(planilha)
    with pagina.expect_download() as json_baixado:
        pagina.click("[data-juscraper-acao='baixar-json']")
    caminho_json = pasta / json_baixado.value.suggested_filename
    json_baixado.value.save_as(caminho_json)
    return openpyxl.load_workbook(planilha), json.loads(caminho_json.read_text(encoding="utf-8"))


def _linhas(aba) -> list[dict[str, Any]]:
    cabecalho, *linhas = aba.iter_rows(values_only=True)
    return [dict(zip(cabecalho, linha, strict=True)) for linha in linhas]


def test_cjsg_baixa_tres_paginas(contexto: BrowserContext, tmp_path: Path):
    pagina = contexto.new_page()
    pagina.goto("https://esaj.tjsp.jus.br/cjsg/consultaCompleta.do", wait_until="domcontentloaded")
    pagina.fill("#iddados\\.buscaInteiroTeor", "usucapião extraordinária")
    pagina.fill("#iddados\\.dtJulgamentoInicio", "01/01/2025")
    pagina.fill("#iddados\\.dtJulgamentoFim", "31/01/2025")
    pagina.wait_for_timeout(1500)
    with pagina.expect_navigation(timeout=60_000):
        pagina.click("#pbSubmit")
    if "problema de validação" in pagina.content():
        pytest.skip("o reCAPTCHA do TJSP recusou a busca deste navegador automatizado")
    pagina.wait_for_selector("[data-juscraper-acao='baixar-A']", timeout=30_000)
    pagina.fill("#ate-pagina", "3")
    planilha, completo = _baixar(pagina, lambda: pagina.click("[data-juscraper-acao='baixar-A']"), tmp_path)

    assert planilha.sheetnames == ["decisoes", "sobre"]
    decisoes = _linhas(planilha["decisoes"])
    assert 40 < len(decisoes) <= 60
    assert {"processo", "cd_acordao", "relator", "data_julgamento", "ementa"} <= set(decisoes[0])
    assert {linha["pagina"] for linha in decisoes} == {1, 2, 3}
    # Texto decodificado certo (a paginação vem em UTF-8): acentos inteiros, sem "Ã§" de UTF-8 lido como latin-1.
    textos = [str(v) for linha in decisoes for v in [*linha, *linha.values()] if v]
    assert not [t for t in textos if re.search("[\u00c3\u00c2][\u0080-\u00bf]", t)]
    assert any("Apelação" in t for t in textos)
    assert len(completo["tabelas"]["decisoes"]) == len(decisoes)
    sobre = {linha["campo"]: linha["valor"] for linha in _linhas(planilha["sobre"])}
    assert sobre["fonte"] == "TJSP cjsg"
    assert pagina.get_attribute("#juscraper-ext progress", "value") == pagina.get_attribute("#juscraper-ext progress", "max")


def test_cpopg_baixa_um_processo(contexto: BrowserContext, tmp_path: Path):
    pagina = contexto.new_page()
    pagina.goto("https://esaj.tjsp.jus.br/cpopg/open.do", wait_until="domcontentloaded")
    pagina.fill("#lista-cnj", f"{CNJ_CPOPG}\n0000000-00.2099.8.26.0100")
    planilha, _ = _baixar(pagina, lambda: pagina.click("[data-juscraper-acao='baixar-processos']"), tmp_path)

    assert planilha.sheetnames == ["basicos", "partes", "movimentacoes", "sobre"]
    basicos = _linhas(planilha["basicos"])
    assert [(b["cnj_pesquisado"], b["motivo_falha"]) for b in basicos] == [
        (CNJ_CPOPG, None),
        ("0000000-00.2099.8.26.0100", "nao_encontrado"),
    ]
    assert basicos[0]["classe"]
    assert len(_linhas(planilha["partes"])) >= 2
    assert len(_linhas(planilha["movimentacoes"])) > 5
