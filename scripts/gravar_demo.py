"""Grava o vídeo de demonstração: a extensão na jurisprudência do TJSP, da busca à planilha.

    uv run python scripts/gravar_demo.py

Sai em ``docs/demo-tjsp-cjsg.mp4`` (e ``.gif``, para a issue). Precisa do ffmpeg no PATH.
"""
from __future__ import annotations

import html
import shutil
import subprocess
import tempfile
from pathlib import Path

import openpyxl
from playwright.sync_api import Page, sync_playwright

RAIZ = Path(__file__).resolve().parents[1]
EXTENSAO = RAIZ / "extensao"
SAIDA = RAIZ / "docs"
TAMANHO = {"width": 1280, "height": 720}

LEGENDA = """(texto) => {
  let caixa = document.getElementById('legenda-demo');
  if (!caixa) {
    caixa = document.createElement('div');
    caixa.id = 'legenda-demo';
    caixa.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:2147483647;' +
      'background:rgba(11,83,148,.95);color:#fff;font:600 20px/1.35 system-ui,sans-serif;padding:10px 18px;' +
      'border-radius:10px;box-shadow:0 6px 18px rgba(0,0,0,.25);max-width:1100px;text-align:center';
    document.body.appendChild(caixa);
  }
  caixa.textContent = texto;
}"""


def legenda(pagina: Page, texto: str, espera: int = 2200) -> None:
    pagina.evaluate(LEGENDA, texto)
    pagina.wait_for_timeout(espera)


def tabela_da_planilha(caminho: Path, linhas: int = 12) -> str:
    planilha = openpyxl.load_workbook(caminho, read_only=True)
    aba = planilha["decisoes"]
    todas = list(aba.iter_rows(values_only=True))
    abas = ", ".join(planilha.sheetnames)
    planilha.close()
    colunas = ["pagina", "processo", "classe_assunto", "relator", "comarca", "data_julgamento"]
    indices = [todas[0].index(c) for c in colunas if c in todas[0]]
    cabecalho = "".join(f"<th>{html.escape(str(todas[0][i]))}</th>" for i in indices)
    corpo = "".join(
        "<tr>" + "".join(f"<td>{html.escape(str(linha[i] or ''))[:60]}</td>" for i in indices) + "</tr>"
        for linha in todas[1 : linhas + 1]
    )
    return f"""<!DOCTYPE html><meta charset="utf-8"><title>{html.escape(caminho.name)}</title>
<style>body{{font:14px system-ui,sans-serif;margin:70px 24px 24px;color:#1f2328}}
h1{{font-size:18px}} table{{border-collapse:collapse;width:100%}}
th{{background:#1a7f37;color:#fff;text-align:left;padding:6px}} td{{border-bottom:1px solid #d0d7de;padding:5px 6px}}</style>
<h1>{html.escape(caminho.name)}: aba "decisoes", {len(todas) - 1} linhas (abas: {abas})</h1>
<table><tr>{cabecalho}</tr>{corpo}</table>"""


def gravar(pasta: Path) -> Path:
    with sync_playwright() as pw:
        contexto = pw.chromium.launch_persistent_context(
            str(pasta / "perfil"),
            channel="chromium",
            headless=True,
            accept_downloads=True,
            viewport=TAMANHO,
            record_video_dir=str(pasta / "video"),
            record_video_size=TAMANHO,
            args=[f"--disable-extensions-except={EXTENSAO}", f"--load-extension={EXTENSAO}"],
        )
        pagina = contexto.pages[0] if contexto.pages else contexto.new_page()
        pagina.goto("https://esaj.tjsp.jus.br/cjsg/consultaCompleta.do", wait_until="domcontentloaded")
        legenda(pagina, "1. A pessoa entra no site do TJSP e faz a busca como sempre")
        pagina.locator("#iddados\\.buscaInteiroTeor").press_sequentially("usucapião extraordinária", delay=60)
        pagina.locator("#iddados\\.dtJulgamentoInicio").press_sequentially("01/01/2025", delay=40)
        pagina.locator("#iddados\\.dtJulgamentoFim").press_sequentially("31/03/2025", delay=40)
        pagina.wait_for_timeout(800)
        with pagina.expect_navigation(timeout=60_000):
            pagina.click("#pbSubmit")
        botao = pagina.locator("[data-juscraper-acao='baixar-A']")
        botao.wait_for(timeout=30_000)
        legenda(pagina, "2. Na página de resultados, a extensão mostra o painel do juscraper (canto inferior direito)", 3500)
        pagina.locator("#ate-pagina").fill("")
        pagina.locator("#ate-pagina").press_sequentially("6", delay=120)
        legenda(pagina, "3. Escolhe até que página baixar e clica: a extensão percorre as páginas com a sessão aberta", 2500)
        with pagina.expect_download(timeout=300_000) as baixado:
            botao.click()
            pagina.wait_for_timeout(2500)
            legenda(pagina, "4. Barra de progresso no painel; uma página por segundo, do computador da pessoa", 0)
        planilha = pasta / baixado.value.suggested_filename
        baixado.value.save_as(planilha)
        legenda(pagina, "5. No fim, a planilha .xlsx baixa sozinha (e o painel oferece também o .json)", 4000)
        resultado = contexto.new_page()
        resultado.set_content(tabela_da_planilha(planilha))
        legenda(resultado, "6. A planilha: uma aba por tabela, no formato do juscraper", 5000)
        video = Path(resultado.video.path()) if resultado.video else None
        videos = [Path(p.video.path()) for p in (pagina, resultado) if p.video]
        contexto.close()
    return concatenar(videos, pasta) if len(videos) > 1 else (video or videos[0])


def concatenar(videos: list[Path], pasta: Path) -> Path:
    lista = pasta / "lista.txt"
    lista.write_text("".join(f"file '{v.as_posix()}'\n" for v in videos), encoding="utf-8")
    saida = pasta / "junto.webm"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lista),
                    "-c", "copy", str(saida)], check=True)
    return saida


def converter(video: Path) -> None:
    SAIDA.mkdir(exist_ok=True)
    mp4 = SAIDA / "demo-tjsp-cjsg.mp4"
    gif = SAIDA / "demo-tjsp-cjsg.gif"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(video), "-c:v", "libx264", "-pix_fmt", "yuv420p",
                    "-crf", "28", "-movflags", "+faststart", str(mp4)], check=True)
    filtro = "fps=6,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(video), "-vf", filtro, str(gif)], check=True)
    for arquivo in (mp4, gif):
        print(f"{arquivo}: {arquivo.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    if not shutil.which("ffmpeg"):
        raise SystemExit("precisa do ffmpeg no PATH")
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temporaria:
        converter(gravar(Path(temporaria)))
