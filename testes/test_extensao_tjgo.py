"""A extensão no TJGO real, com o Cloudflare Turnstile (``-m ao_vivo``).

O teste abre o Chromium como um processo comum, com a extensão, e fala com a aba pelo protocolo de
depuração (CDP), comando a comando, para fazer a busca e clicar no botão da extensão, como uma pessoa
faria. O Turnstile é da pessoa: no Chromium do Playwright ele costuma pedir o clique em "Confirme que é
humano", e o teste espera ``ESPERA_DO_CLIQUE`` segundos que alguém clique na janela. Sem o token, o
teste é pulado. O teste não clica no captcha.

O ``connect_over_cdp`` do Playwright não serve aqui: ligado tarde ao Chromium do próprio Playwright,
ele não volta (nem sem a extensão). Por isso o teste usa um cliente de CDP mínimo, que só manda
``Runtime.evaluate`` e não liga o domínio ``Runtime`` inteiro.
"""
from __future__ import annotations

import itertools
import json
import subprocess
import time
import urllib.request
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import openpyxl
import pytest
import websocket
from playwright.sync_api import sync_playwright

from conftest import EXTENSAO

pytestmark = pytest.mark.ao_vivo

URL = "https://projudi.tjgo.jus.br/ConsultaJurisprudencia"
ESPERA_DO_CLIQUE = 120
PAINEL = "document.getElementById('juscraper-ext')?.shadowRoot"


class Aba:
    """Uma aba do navegador, pelo websocket de depuração dela."""

    def __init__(self, ws_url: str) -> None:
        self._ws = websocket.create_connection(ws_url, timeout=60, suppress_origin=True)
        self._ids = itertools.count(1)

    def comando(self, metodo: str, params: dict[str, Any]) -> dict[str, Any]:
        id_ = next(self._ids)
        self._ws.send(json.dumps({"id": id_, "method": metodo, "params": params}))
        while True:
            resposta = json.loads(self._ws.recv())
            if resposta.get("id") == id_:
                return resposta.get("result", {})

    def avaliar(self, expressao: str) -> Any:
        """Roda ``expressao`` na página e devolve o valor (promessas são esperadas)."""
        resultado = self.comando("Runtime.evaluate", {
            "expression": expressao, "awaitPromise": True, "returnByValue": True, "userGesture": True,
        })
        if "exceptionDetails" in resultado:
            raise RuntimeError(resultado["exceptionDetails"]["exception"]["description"])
        return resultado["result"].get("value")

    def fechar(self) -> None:
        self._ws.close()


class Navegador:
    def __init__(self, porta: int, downloads: Path) -> None:
        self.porta = porta
        self.downloads = downloads

    def _json(self, caminho: str) -> Any:
        with urllib.request.urlopen(f"http://127.0.0.1:{self.porta}{caminho}") as resposta:  # noqa: S310
            return json.load(resposta)

    def alvos(self) -> list[dict[str, Any]]:
        return self._json("/json/list")

    def baixar_na_pasta(self) -> None:
        """Os downloads (a planilha que a extensão baixa) vão para ``self.downloads``, não para a do usuário."""
        self.downloads.mkdir(parents=True, exist_ok=True)
        conexao = Aba(self._json("/json/version")["webSocketDebuggerUrl"])
        conexao.comando("Browser.setDownloadBehavior", {"behavior": "allow", "downloadPath": str(self.downloads)})
        conexao.fechar()

    def aba(self, condicao: Callable[[str], bool], prazo: float = 60) -> Aba:
        limite = time.monotonic() + prazo
        while time.monotonic() < limite:
            for alvo in self.alvos():
                if alvo["type"] == "page" and condicao(alvo["url"]):
                    return Aba(alvo["webSocketDebuggerUrl"])
            time.sleep(0.5)
        raise TimeoutError("a aba esperada não abriu")


def _porta(perfil: Path, prazo: float = 30) -> int:
    arquivo = perfil / "DevToolsActivePort"
    limite = time.monotonic() + prazo
    while time.monotonic() < limite:
        try:
            return int(arquivo.read_text().splitlines()[0])
        except (OSError, IndexError, ValueError):
            time.sleep(0.2)
    raise TimeoutError("o Chromium não abriu a porta de depuração")


def _esperar(aba: Aba, expressao: str, prazo: float) -> Any:
    limite = time.monotonic() + prazo
    while time.monotonic() < limite:
        try:
            valor = aba.avaliar(expressao)
        except (RuntimeError, websocket.WebSocketException):
            valor = None
        if valor:
            return valor
        time.sleep(0.5)
    raise TimeoutError(f"não apareceu: {expressao}")


def _esperar_arquivo(pasta: Path, padrao: str, prazo: float = 60) -> Path:
    limite = time.monotonic() + prazo
    while time.monotonic() < limite:
        prontos = [p for p in pasta.glob(padrao) if not p.name.endswith(".crdownload")]
        if prontos:
            return prontos[0]
        time.sleep(0.5)
    raise TimeoutError(f"nenhum {padrao} em {pasta}")


@pytest.fixture
def navegador(tmp_path: Path) -> Iterator[Navegador]:
    with sync_playwright() as pw:
        executavel = pw.chromium.executable_path
    perfil = tmp_path / "perfil"
    processo = subprocess.Popen([  # noqa: S603 - executável do Playwright, lista sem shell
        executavel, f"--user-data-dir={perfil}", "--remote-debugging-port=0",
        "--no-first-run", "--no-default-browser-check", "--lang=pt-BR",
        f"--disable-extensions-except={EXTENSAO}", f"--load-extension={EXTENSAO}",
    ])
    try:
        navegador = Navegador(_porta(perfil), tmp_path / "downloads")
        navegador.baixar_na_pasta()
        # Com a URL na linha de comando, a aba fica em about:blank; pedida pelo CDP, ela carrega.
        aba = navegador.aba(lambda url: True)
        aba.comando("Page.navigate", {"url": URL})
        aba.fechar()
        yield navegador
    finally:
        processo.terminate()
        processo.wait(10)


@pytest.mark.parametrize("termo", ["usucapião extraordinária"])
def test_busca_com_turnstile_e_paginas_pela_extensao(navegador: Navegador, termo: str):
    busca = navegador.aba(lambda url: url.startswith(URL))
    try:
        _esperar(busca, "document.querySelector('[name=cf-turnstile-response]')?.value.length > 0",
                 prazo=ESPERA_DO_CLIQUE)
    except TimeoutError:
        pytest.skip("o Turnstile não deu o token: ele pede o clique de uma pessoa na janela do Chromium")
    busca.avaliar(f"document.querySelector('#Texto').value = {json.dumps(termo)};"
                  " document.querySelector('#btnBuscar').click()")
    busca.fechar()

    # A busca recarrega a página: o websocket da aba continua, mas a página é outra.
    resultado = navegador.aba(lambda url: url.startswith(URL))
    botao = f"{PAINEL}?.querySelector(\"[data-juscraper-acao='baixar-pesquisa']\")"
    rotulo = _esperar(resultado, f"{botao}?.textContent", prazo=60)
    resultado.avaliar(f"{PAINEL}.querySelector('#ate-pagina').value = '3'; {botao}.click()")

    _esperar(resultado, f"{PAINEL}.querySelector('.status').textContent.includes('Planilha baixada')", prazo=300)
    resultado.fechar()
    planilha = _esperar_arquivo(navegador.downloads, "*.xlsx")
    cabecalho, *valores = openpyxl.load_workbook(planilha)["decisoes"].iter_rows(values_only=True)
    linhas = [dict(zip(cabecalho, valor, strict=True)) for valor in valores]

    assert "páginas" in rotulo
    assert len(linhas) > 20
    assert {linha["pagina"] for linha in linhas} == {1, 2, 3}
    assert all(linha["processo"] for linha in linhas)
    # As páginas 2 e 3 vêm da paginação sem token, e não repetem a 1.
    assert len({(linha["processo"], linha["id_arquivo"]) for linha in linhas}) == len(linhas)
