"""A planilha que a extensão gera no navegador (``JE.xlsx``), lida pelo openpyxl."""
from __future__ import annotations

import base64
import io
import zipfile
from collections.abc import Callable
from typing import Any

import openpyxl
import pytest

GERAR = """async (tabelas) => {
  const { blob, cortadas, linhasForaDaPlanilha } = await JE.xlsx(tabelas);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binario = "";
  for (const byte of bytes) binario += String.fromCharCode(byte);
  return { base64: btoa(binario), cortadas, linhasForaDaPlanilha, tipo: blob.type };
}"""


@pytest.fixture
def gerar(ler: Callable[[str, Any], Any]) -> Callable[[dict[str, Any]], tuple[openpyxl.Workbook, dict[str, Any]]]:
    def rodar(tabelas: dict[str, Any]) -> tuple[openpyxl.Workbook, dict[str, Any]]:
        saida = ler(GERAR, tabelas)
        conteudo = base64.b64decode(saida["base64"])
        assert zipfile.ZipFile(io.BytesIO(conteudo)).testzip() is None
        return openpyxl.load_workbook(io.BytesIO(conteudo)), saida

    return rodar


def _linhas(aba) -> list[tuple[Any, ...]]:
    return [tuple(linha) for linha in aba.iter_rows(values_only=True)]


def test_uma_aba_por_tabela_com_os_tipos_de_cada_celula(gerar):
    planilha, saida = gerar({
        "decisoes": [
            {"processo": "1000000-00.2024.8.26.0100", "pagina": 1, "ementa": "  com espaço  ", "sigilo": False},
            {"processo": "2000000-00.2024.8.26.0100", "pagina": 2, "relator": "Fulano", "ementa": None},
        ],
        "partes": [{"nome": "A & B <ltda>", "extra": {"tipo": "autor"}}],
    })
    assert saida["tipo"].endswith("spreadsheetml.sheet")
    assert planilha.sheetnames == ["decisoes", "partes"]
    decisoes = planilha["decisoes"]
    assert _linhas(decisoes) == [
        ("processo", "pagina", "ementa", "sigilo", "relator"),
        ("1000000-00.2024.8.26.0100", 1, "  com espaço  ", False, None),
        ("2000000-00.2024.8.26.0100", 2, None, None, "Fulano"),
    ]
    assert decisoes["A1"].font.b
    assert decisoes.freeze_panes == "A2"
    assert decisoes.auto_filter.ref == "A1:E3"
    assert _linhas(planilha["partes"]) == [("nome", "extra"), ("A & B <ltda>", '{"tipo":"autor"}')]


def test_texto_maior_que_a_celula_do_excel_e_cortado_e_contado(gerar):
    planilha, saida = gerar({"documentos": [{"texto": "a" * 40000}, {"texto": "curto"}]})
    assert saida["cortadas"] == 1
    assert len(planilha["documentos"]["A2"].value) == 32767
    assert planilha["documentos"]["A3"].value == "curto"


def test_nomes_de_aba_que_o_excel_recusa_e_caracteres_de_controle(gerar):
    planilha, _ = gerar({
        "a/b:c": [{"x": "antes\x07depois"}],
        "A/B:C": [{"x": 1}],
        "nome de tabela com mais de trinta e um caracteres": [],
    })
    assert planilha.sheetnames == ["a_b_c", "A_B_C_2", "nome de tabela com mais de trin"]
    assert planilha["a_b_c"]["A2"].value == "antesdepois"
    assert _linhas(planilha["nome de tabela com mais de trin"]) in ([], [()], [(None,)])
