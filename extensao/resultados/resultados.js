// A aba dos resultados: mostra as tabelas da coleta e baixa em CSV (uma tabela) ou JSON (tudo).
"use strict";

const LINHAS_NA_TELA = 200;
const id = new URLSearchParams(location.search).get("id");
const chave = `coleta:${id}`;
let coleta = null;
let atual = null;

/** As colunas na ordem em que aparecem nas linhas. */
function colunas(linhas) {
  const vistas = new Set();
  for (const linha of linhas) for (const nome of Object.keys(linha)) vistas.add(nome);
  return [...vistas];
}

function celulaCsv(valor) {
  if (valor === null || valor === undefined) return "";
  const texto = typeof valor === "object" ? JSON.stringify(valor) : String(valor);
  return /[",\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

function csv(linhas) {
  const nomes = colunas(linhas);
  const corpo = linhas.map((linha) => nomes.map((nome) => celulaCsv(linha[nome])).join(","));
  // O BOM faz o Excel abrir em UTF-8.
  return `﻿${[nomes.join(","), ...corpo].join("\r\n")}\r\n`;
}

function baixarArquivo(nome, conteudo, tipo) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function nomeDoArquivo(sufixo) {
  const fonte = coleta.fonte.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  return `juscraper_${fonte}_${coleta.criadaEm.slice(0, 19).replace(/[:T]/g, "-")}_${sufixo}`;
}

function mostrar(nome) {
  atual = nome;
  const linhas = coleta.tabelas[nome] || [];
  for (const aba of document.querySelectorAll("#abas button")) aba.setAttribute("aria-selected", aba.dataset.tabela === nome);
  document.getElementById("contagem").textContent =
    linhas.length > LINHAS_NA_TELA
      ? `${linhas.length} linhas (mostrando as ${LINHAS_NA_TELA} primeiras)`
      : `${linhas.length} linhas`;
  const destino = document.getElementById("tabela");
  destino.replaceChildren();
  if (!linhas.length) {
    destino.innerHTML = '<p class="vazio">Tabela vazia.</p>';
    return;
  }
  const nomes = colunas(linhas);
  const tabela = document.createElement("table");
  const cabeca = tabela.createTHead().insertRow();
  for (const coluna of nomes) cabeca.appendChild(document.createElement("th")).textContent = coluna;
  const corpo = tabela.createTBody();
  for (const linha of linhas.slice(0, LINHAS_NA_TELA)) {
    const tr = corpo.insertRow();
    for (const coluna of nomes) {
      const valor = linha[coluna];
      const div = tr.insertCell().appendChild(document.createElement("div"));
      div.textContent = valor === null || valor === undefined ? "" : typeof valor === "object" ? JSON.stringify(valor) : String(valor);
    }
  }
  destino.appendChild(tabela);
}

async function iniciar() {
  coleta = (await chrome.storage.local.get(chave))[chave];
  if (!coleta) {
    document.getElementById("descricao").textContent = "Coleta não encontrada (talvez apagada).";
    document.getElementById("acoes").hidden = true;
    return;
  }
  document.title = `juscraper: ${coleta.fonte}`;
  document.getElementById("fonte").textContent = coleta.fonte;
  document.getElementById("descricao").textContent = coleta.descricao || "";
  const origem = document.getElementById("origem");
  origem.textContent = `Coletada em ${new Date(coleta.criadaEm).toLocaleString("pt-BR")} a partir de `;
  const link = origem.appendChild(document.createElement("a"));
  link.href = coleta.url;
  link.textContent = new URL(coleta.url).host;
  const abas = document.getElementById("abas");
  for (const nome of Object.keys(coleta.tabelas)) {
    const aba = abas.appendChild(document.createElement("button"));
    aba.dataset.tabela = nome;
    aba.textContent = `${nome} (${coleta.tabelas[nome].length})`;
    aba.addEventListener("click", () => mostrar(nome));
  }
  mostrar(Object.keys(coleta.tabelas)[0]);
}

document.getElementById("baixar-csv").addEventListener("click", () =>
  baixarArquivo(nomeDoArquivo(`${atual}.csv`), csv(coleta.tabelas[atual] || []), "text/csv;charset=utf-8")
);
document.getElementById("baixar-json").addEventListener("click", () =>
  baixarArquivo(nomeDoArquivo("coleta.json"), JSON.stringify(coleta, null, 2), "application/json")
);
document.getElementById("apagar").addEventListener("click", async () => {
  await chrome.storage.local.remove(chave);
  document.getElementById("tabela").replaceChildren();
  document.getElementById("abas").replaceChildren();
  document.getElementById("acoes").hidden = true;
  document.getElementById("descricao").textContent = "Coleta apagada.";
});

iniciar();
