"""Os arquivos da extensão passam na checagem de UTF-8 do Chrome.

O Chrome recusa um content script com UTF-8 inválido ou com os não caracteres U+FFFE e U+FFFF (que
um editor grava sem avisar), e aí não carrega a extensão inteira, sem mensagem na página.
"""
from __future__ import annotations

import json

import pytest

from conftest import EXTENSAO

ARQUIVOS = sorted(p for p in EXTENSAO.rglob("*") if p.suffix in {".js", ".json", ".html", ".css"})


@pytest.mark.parametrize("arquivo", ARQUIVOS, ids=lambda p: p.relative_to(EXTENSAO).as_posix())
def test_utf8_que_o_chrome_aceita(arquivo):
    texto = arquivo.read_bytes().decode("utf-8")
    assert not texto.startswith("﻿"), "BOM no começo do arquivo"
    assert "￾" not in texto and "￿" not in texto, "use o escape \\uFFFE/\\uFFFF no lugar do caractere"


def test_o_manifesto_so_aponta_para_arquivos_que_existem():
    manifesto = json.loads((EXTENSAO / "manifest.json").read_text(encoding="utf-8"))
    citados = {manifesto["background"]["service_worker"]}
    for script in manifesto["content_scripts"]:
        citados.update(script["js"])
    assert [nome for nome in sorted(citados) if not (EXTENSAO / nome).is_file()] == []
