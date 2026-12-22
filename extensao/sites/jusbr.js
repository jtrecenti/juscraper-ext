// JusBR (portal de serviços do PDPJ): com a pessoa logada pelo gov.br, a extensão consulta uma lista de
// processos na API que o próprio portal usa. O token é o do cabeçalho ``Authorization`` que o portal já
// manda, lido pelo background; a extensão não vê senha nem pede login.
(() => {
  "use strict";
  const { JE } = globalThis;
  const API = `${location.origin}/api/v2/processos/`;
  const TEXTO = "https://api-processo.data-lake.pdpj.jus.br/processo-api/api/v1/processos/";
  const PAUSA_MS = 1000;

  async function token() {
    const resposta = await chrome.runtime.sendMessage({ tipo: "token-pdpj" });
    if (!resposta || !resposta.token) {
      throw new Error(
        "a extensão ainda não viu o login. Entre com o gov.br e abra a página de consulta do portal; " +
          "depois tente de novo."
      );
    }
    if (resposta.expiraEm && resposta.expiraEm < Date.now() + 30000) {
      throw new Error("o login expirou. Recarregue a página do portal e tente de novo.");
    }
    return resposta.token;
  }

  async function json(url, bearer) {
    const resposta = await fetch(url, { headers: { Authorization: `Bearer ${bearer}`, Accept: "application/json" } });
    if (resposta.status === 404) return null;
    if (resposta.status === 401 || resposta.status === 403) {
      throw new Error(`o portal recusou o login (HTTP ${resposta.status}): recarregue a página e tente de novo`);
    }
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status} em ${new URL(url).pathname}`);
    return resposta.json();
  }

  async function textoDoDocumento(cnj, documento, bearer) {
    const digitos = JE.soDigitos(cnj);
    const consulta = new URLSearchParams({ numeroProcesso: cnj, idDocumento: documento.id_documento });
    const url = `${TEXTO}${digitos}/documentos/${documento.id_documento}/texto?${consulta}`;
    const resposta = await fetch(url, { headers: { Authorization: `Bearer ${bearer}` } });
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    return resposta.text();
  }

  async function baixar(p, campoLista, campoArquivo, campoTextos) {
    const cnjs = JE.cnjs(`${campoLista.value}\n${await JE.lerArquivo(campoArquivo)}`);
    if (!cnjs.length) throw new Error("nenhum número CNJ na lista nem no arquivo");
    const tabelas = { processos: [], movimentos: [], partes: [], documentos: [], falhas: [] };
    const brutos = [];
    for (const [i, cnj] of cnjs.entries()) {
      p.status(`Processo ${i + 1} de ${cnjs.length}: ${cnj}`);
      const bearer = await token();
      try {
        const busca = await json(`${API}?numeroProcesso=${JE.soDigitos(cnj)}`, bearer);
        const achados = (busca && busca.content) || [];
        if (!achados.length) tabelas.falhas.push({ cnj_pesquisado: cnj, motivo_falha: "nao_encontrado" });
        for (const achado of achados) {
          await p.pausa(PAUSA_MS);
          const detalhe = await json(`${API}${encodeURIComponent(achado.numeroProcesso)}`, bearer);
          if (!detalhe) continue;
          brutos.push(detalhe);
          const lidas = JE.jusbr.tabelas(detalhe);
          for (const nome of ["processos", "movimentos", "partes", "documentos"]) tabelas[nome].push(...lidas[nome]);
          if (campoTextos.checked) {
            for (const documento of lidas.documentos.filter((d) => d.tem_arquivo && d.id_documento)) {
              await p.pausa(500);
              p.status(`Processo ${i + 1} de ${cnjs.length}: texto de "${documento.nome || documento.id_documento}"`);
              try {
                documento.texto = await textoDoDocumento(cnj, documento, bearer);
              } catch (erro) {
                documento.texto = null;
                documento.erro_texto = erro.message;
              }
            }
          }
        }
      } catch (erro) {
        if (erro instanceof JE.Cancelado) throw erro;
        tabelas.falhas.push({ cnj_pesquisado: cnj, motivo_falha: "erro", erro: erro.message });
      }
      if (i < cnjs.length - 1) await p.pausa(PAUSA_MS);
    }
    await JE.entregar({
      fonte: "JusBR cpopg",
      descricao: `${cnjs.length} números pesquisados, ${tabelas.processos.length} tramitações, ${tabelas.falhas.length} falhas`,
      tabelas,
      brutos,
    });
    p.status(`${cnjs.length} números pesquisados; ${tabelas.falhas.length} falhas.`);
  }

  const painel = JE.criarPainel({ titulo: "JusBR, processos" });
  const campoLista = painel.campo({
    id: "lista-cnj",
    rotulo: "Números CNJ (um por linha, com ou sem máscara)",
    tipo: "textarea",
    dica: "0000000-00.0000.0.00.0000",
  });
  const campoArquivo = painel.campo({ id: "arquivo-cnj", rotulo: "Ou um arquivo .txt/.csv com os números", tipo: "file" });
  campoArquivo.accept = ".txt,.csv,text/plain,text/csv";
  const campoTextos = painel.campo({ id: "baixar-textos", rotulo: "Baixar também o texto dos documentos", tipo: "checkbox" });
  painel.acao({
    id: "baixar-processos",
    rotulo: "Baixar processos com juscraper",
    executar: (p) => baixar(p, campoLista, campoArquivo, campoTextos),
  });
})();
