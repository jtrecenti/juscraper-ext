"""A extensão carregada no Chromium, no portal real do TJSP (``-m ao_vivo``).

No cjsg, o teste faz a busca pelo formulário, como uma pessoa (o reCAPTCHA invisível do TJSP decide se
passa), e daí em diante usa só a extensão.
"""
from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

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


def _resultados(contexto: BrowserContext, clicar) -> Page:
    """Clica na ação da extensão e devolve a aba dos resultados, que ela abre no fim."""
    with contexto.expect_page(timeout=300_000) as aberta:
        clicar()
    aba = aberta.value
    aba.wait_for_selector("#abas button", timeout=30_000)
    return aba


def _tabelas(aba: Page) -> dict[str, int]:
    return aba.evaluate(
        "() => Object.fromEntries([...document.querySelectorAll('#abas button')]"
        ".map(b => [b.dataset.tabela, Number(b.textContent.match(/\\((\\d+)\\)/)[1])]))"
    )


def test_cjsg_baixa_tres_paginas(contexto: BrowserContext):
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
    aba = _resultados(contexto, lambda: pagina.click("[data-juscraper-acao='baixar-A']"))
    tabelas = _tabelas(aba)
    assert 40 < tabelas["decisoes"] <= 60
    colunas = aba.evaluate("() => [...document.querySelectorAll('th')].map(th => th.textContent)")
    assert {"processo", "cd_acordao", "relator", "data_julgamento", "ementa"} <= set(colunas)
    with aba.expect_download() as baixado:
        aba.click("#baixar-csv")
    assert baixado.value.suggested_filename.endswith("_decisoes.csv")


def test_cpopg_baixa_um_processo(contexto: BrowserContext):
    pagina = contexto.new_page()
    pagina.goto("https://esaj.tjsp.jus.br/cpopg/open.do", wait_until="domcontentloaded")
    pagina.fill("#lista-cnj", f"{CNJ_CPOPG}\n0000000-00.2099.8.26.0100")
    aba = _resultados(contexto, lambda: pagina.click("[data-juscraper-acao='baixar-processos']"))
    tabelas = _tabelas(aba)
    assert tabelas["basicos"] == 2
    assert tabelas["partes"] >= 2
    assert tabelas["movimentacoes"] > 5
    motivos = aba.evaluate(
        "async () => { const id = new URLSearchParams(location.search).get('id');"
        " const c = (await chrome.storage.local.get('coleta:' + id))['coleta:' + id];"
        " return c.tabelas.basicos.map(b => [b.cnj_pesquisado, b.motivo_falha, b.classe || null]); }"
    )
    assert motivos[0][0] == CNJ_CPOPG and motivos[0][1] is None and motivos[0][2]
    assert motivos[1][1] == "nao_encontrado"
