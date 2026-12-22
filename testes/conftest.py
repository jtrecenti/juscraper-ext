"""Uma página do Chromium com os leitores da extensão, para rodá-los contra os samples do juscraper."""
from __future__ import annotations

import json
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from playwright.sync_api import Page, sync_playwright

RAIZ = Path(__file__).resolve().parents[1]
EXTENSAO = RAIZ / "extensao"
SAMPLES = Path(__file__).resolve().parent / "samples"
LEITORES = ["comum/base.js", "comum/xlsx.js", "leitores/esaj_cjsg.js", "leitores/esaj_cpopg.js", "leitores/tjgo_cjsg.js", "leitores/jusbr.js"]


def sample(caminho: str, codificacao: str = "utf-8") -> str:
    """O sample como texto: o eSAJ do cjsg manda windows-1252; o cpopg, UTF-8."""
    return (SAMPLES / caminho).read_bytes().decode(codificacao)


@pytest.fixture(scope="session")
def pagina() -> Iterator[Page]:
    with sync_playwright() as pw:
        navegador = pw.chromium.launch(headless=True)
        aba = navegador.new_page()
        aba.set_content("<!DOCTYPE html><html><body></body></html>")
        for arquivo in LEITORES:
            aba.add_script_tag(content=(EXTENSAO / arquivo).read_text(encoding="utf-8"))
        yield aba
        navegador.close()


@pytest.fixture
def ler(pagina: Page) -> Callable[[str, Any], Any]:
    """Roda ``codigo`` (uma função JS de ``entrada``) na página com os leitores e devolve o resultado."""

    def rodar(codigo: str, entrada: Any) -> Any:
        return pagina.evaluate(f"(entrada) => ({codigo})(entrada)", entrada)

    return rodar


def json_sample(caminho: str) -> Any:
    return json.loads(sample(caminho))
