// O painel da extensão na página do tribunal: título, campos, botões de ação, progresso, cancelamento e,
// no fim, a planilha .xlsx baixada (e os botões para baixar de novo ou pegar o .json completo).
// Os botões levam ``data-juscraper-acao``, para uma pessoa ou um agente de IA (Playwright) acharem a ação.
(() => {
  "use strict";
  const JE = (globalThis.JE = globalThis.JE || {});

  class Cancelado extends Error {
    constructor() {
      super("coleta cancelada");
    }
  }
  JE.Cancelado = Cancelado;

  const ESTILO = `
    :host { all: initial; }
    .painel { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; width: 340px;
      font: 13px/1.4 system-ui, sans-serif; color: #1f2328; background: #fff; border: 1px solid #d0d7de;
      border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,.18); }
    header { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid #d0d7de; }
    header strong { color: #0b5394; }
    header .titulo { flex: 1; color: #57606a; }
    header button { border: 0; background: none; font-size: 16px; cursor: pointer; color: #57606a; }
    .corpo { padding: 8px 12px; display: grid; gap: 8px; }
    .corpo:empty { display: none; }
    label { display: grid; gap: 2px; color: #57606a; }
    input, textarea { font: inherit; padding: 4px 6px; border: 1px solid #d0d7de; border-radius: 4px; }
    textarea { min-height: 70px; resize: vertical; }
    .acoes { display: grid; gap: 6px; padding: 8px 12px; }
    .acoes button { font: inherit; padding: 6px 10px; border-radius: 6px; border: 1px solid #0b5394;
      background: #0b5394; color: #fff; cursor: pointer; text-align: left; }
    .acoes button.secundario { background: #fff; color: #0b5394; }
    .acoes button:disabled { opacity: .5; cursor: default; }
    .progresso { padding: 0 12px 6px; }
    .progresso progress { width: 100%; height: 8px; accent-color: #0b5394; }
    .arquivos { display: grid; gap: 6px; padding: 0 12px 10px; }
    .arquivos:empty { display: none; }
    .arquivos a { padding: 6px 10px; border-radius: 6px; border: 1px solid #1a7f37; color: #1a7f37;
      text-decoration: none; background: #fff; }
    .arquivos a.principal { background: #1a7f37; color: #fff; }
    .status { margin: 0; padding: 0 12px 10px; color: #57606a; white-space: pre-wrap; }
    .status:empty { display: none; }
    .status.erro { color: #cf222e; }
    .minimizado .corpo, .minimizado .acoes, .minimizado .arquivos { display: none; }
  `;

  /** Cria o painel (um só por página) e devolve os métodos para preenchê-lo. */
  JE.criarPainel = ({ titulo }) => {
    const existente = document.getElementById("juscraper-ext");
    if (existente) existente.remove();
    const host = document.createElement("div");
    host.id = "juscraper-ext";
    const raiz = host.attachShadow({ mode: "open" });
    raiz.innerHTML = `<style>${ESTILO}</style>
      <section class="painel" aria-label="juscraper">
        <header><strong>juscraper</strong><span class="titulo"></span>
          <button class="minimizar" title="Minimizar" aria-label="Minimizar">_</button></header>
        <div class="corpo"></div>
        <div class="acoes"></div>
        <div class="progresso" hidden><progress max="1" value="0"></progress></div>
        <p class="status" role="status"></p>
        <div class="arquivos"></div>
      </section>`;
    raiz.querySelector(".titulo").textContent = titulo;
    const secao = raiz.querySelector(".painel");
    raiz.querySelector(".minimizar").addEventListener("click", () => secao.classList.toggle("minimizado"));
    (document.body || document.documentElement).appendChild(host);

    const corpo = raiz.querySelector(".corpo");
    const acoes = raiz.querySelector(".acoes");
    const linhaStatus = raiz.querySelector(".status");
    const caixaProgresso = raiz.querySelector(".progresso");
    const barra = raiz.querySelector("progress");
    const caixaArquivos = raiz.querySelector(".arquivos");
    let enderecos = [];
    let cancelado = false;
    let rodando = false;

    const cancelar = document.createElement("button");
    cancelar.textContent = "Cancelar";
    cancelar.className = "secundario";
    cancelar.dataset.juscraperAcao = "cancelar";
    cancelar.hidden = true;
    cancelar.addEventListener("click", () => {
      cancelado = true;
      painel.status("Cancelando...");
    });

    const painel = {
      raiz,
      status(texto, { erro = false } = {}) {
        linhaStatus.textContent = texto;
        linhaStatus.classList.toggle("erro", erro);
      },
      /** A barra de progresso: ``feito`` de ``total`` (páginas, processos). */
      progresso(feito, total) {
        caixaProgresso.hidden = false;
        barra.max = Math.max(total, 1);
        barra.value = Math.min(feito, total);
      },
      /** Os links dos arquivos gerados (``[{id, rotulo, blob, nome, principal}]``); troca os anteriores. */
      arquivos(lista) {
        enderecos.forEach((endereco) => URL.revokeObjectURL(endereco));
        enderecos = [];
        caixaArquivos.replaceChildren();
        for (const { id, rotulo, blob, nome, principal } of lista) {
          const link = document.createElement("a");
          link.href = URL.createObjectURL(blob);
          link.download = nome;
          link.textContent = rotulo;
          link.dataset.juscraperAcao = id;
          if (principal) link.className = "principal";
          enderecos.push(link.href);
          caixaArquivos.appendChild(link);
        }
        return [...caixaArquivos.querySelectorAll("a")];
      },
      /** Levanta ``JE.Cancelado`` quando a pessoa pediu para parar; chame entre um pedido e outro. */
      conferir() {
        if (cancelado) throw new Cancelado();
      },
      /** Espera ``ms`` sem perder o cancelamento. */
      async pausa(ms) {
        painel.conferir();
        await JE.pausa(ms);
        painel.conferir();
      },
      campo({ id, rotulo, tipo = "text", valor = "", dica = "" }) {
        const rotuloEl = document.createElement("label");
        rotuloEl.textContent = rotulo;
        const campo = document.createElement(tipo === "textarea" ? "textarea" : "input");
        if (tipo !== "textarea") campo.type = tipo;
        campo.id = id;
        campo.name = id;
        if (tipo !== "file") campo.value = valor;
        if (dica) campo.placeholder = dica;
        rotuloEl.appendChild(campo);
        corpo.appendChild(rotuloEl);
        return campo;
      },
      acao({ id, rotulo, executar }) {
        const botao = document.createElement("button");
        botao.textContent = rotulo;
        botao.dataset.juscraperAcao = id;
        botao.addEventListener("click", async () => {
          if (rodando) return;
          rodando = true;
          cancelado = false;
          acoes.querySelectorAll("button").forEach((b) => (b.disabled = b !== cancelar));
          cancelar.hidden = false;
          caixaProgresso.hidden = true;
          barra.value = 0;
          painel.arquivos([]);
          try {
            await executar(painel);
          } catch (erro) {
            if (erro instanceof Cancelado) painel.status("Coleta cancelada.");
            else painel.status(`Erro: ${erro.message}`, { erro: true });
            console.error("[juscraper]", erro);
          } finally {
            rodando = false;
            cancelar.hidden = true;
            acoes.querySelectorAll("button").forEach((b) => (b.disabled = false));
          }
        });
        acoes.insertBefore(botao, cancelar);
        return botao;
      },
    };
    acoes.appendChild(cancelar);
    return painel;
  };

  const doisDigitos = (n) => String(n).padStart(2, "0");

  /**
   * Fecha a coleta: gera a planilha (uma aba por tabela, mais a aba ``sobre``), baixa o .xlsx e deixa no
   * painel os botões para baixá-lo de novo e para o .json completo (com os textos inteiros e os ``brutos``).
   */
  JE.entregar = async (p, { fonte, descricao, tabelas, brutos }) => {
    p.conferir();
    p.status(`${descricao}. Gerando a planilha...`);
    const agora = new Date();
    const carimbo =
      `${agora.getFullYear()}-${doisDigitos(agora.getMonth() + 1)}-${doisDigitos(agora.getDate())} ` +
      `${doisDigitos(agora.getHours())}h${doisDigitos(agora.getMinutes())}`;
    const versao = globalThis.chrome && chrome.runtime && chrome.runtime.getManifest ? chrome.runtime.getManifest().version : "";
    const sobre = { fonte, descricao, pagina: location.href, gerada_em: agora.toISOString(), ferramenta: `juscraper-ext ${versao}`.trim() };
    const { blob, cortadas, linhasForaDaPlanilha } = await JE.xlsx({
      ...tabelas,
      sobre: Object.entries(sobre).map(([campo, valor]) => ({ campo, valor })),
    });
    const json = new Blob([JSON.stringify({ ...sobre, tabelas, ...(brutos ? { brutos } : {}) }, null, 1)], {
      type: "application/json",
    });
    const nome = `juscraper - ${fonte} - ${carimbo}`;
    const [principal] = p.arquivos([
      { id: "baixar-xlsx", rotulo: "Baixar a planilha de novo (.xlsx)", blob, nome: `${nome}.xlsx`, principal: true },
      { id: "baixar-json", rotulo: "Baixar tudo em .json", blob: json, nome: `${nome}.json` },
    ]);
    principal.click();
    const avisos = [];
    if (cortadas) avisos.push(`${cortadas} textos passaram do limite do Excel (32.767 caracteres) e foram cortados na planilha; o .json tem o texto inteiro.`);
    if (linhasForaDaPlanilha) avisos.push(`${linhasForaDaPlanilha} linhas não couberam na planilha; o .json tem todas.`);
    p.status([`${descricao}.`, `Planilha baixada: ${nome}.xlsx`, ...avisos].join("\n"));
  };

  /** Lê o arquivo escolhido num ``input[type=file]`` como texto; "" sem arquivo. */
  JE.lerArquivo = (campo) => (campo.files && campo.files[0] ? campo.files[0].text() : Promise.resolve(""));
})();
