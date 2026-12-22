// Planilha .xlsx gerada no navegador, sem biblioteca: um zip (deflate pelo ``CompressionStream`` do
// navegador) com o XML mínimo do Office Open XML. Uma aba da planilha por tabela, com o cabeçalho em
// negrito, a primeira linha congelada e o filtro ligado.
(() => {
  "use strict";
  const JE = (globalThis.JE = globalThis.JE || {});

  /** O Excel não guarda mais que isto numa célula; o texto maior é cortado (o .json tem o inteiro). */
  const LIMITE_DA_CELULA = 32767;
  const LIMITE_DE_LINHAS = 1048576;

  // ------------------------------------------------------------------ zip
  const TABELA_CRC = (() => {
    const tabela = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      tabela[n] = c >>> 0;
    }
    return tabela;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = TABELA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  async function comprimir(bytes) {
    const fluxo = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(fluxo).arrayBuffer());
  }

  /** Um zip com os arquivos ``[[nome, texto], ...]``, todos comprimidos. */
  async function zip(arquivos) {
    const codificador = new TextEncoder();
    const partes = [];
    const central = [];
    let posicao = 0;
    const agora = new Date();
    const hora = (agora.getHours() << 11) | (agora.getMinutes() << 5) | Math.floor(agora.getSeconds() / 2);
    const data = ((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate();
    for (const [nome, texto] of arquivos) {
      const bruto = codificador.encode(texto);
      const comprimido = await comprimir(bruto);
      const nomeBytes = codificador.encode(nome);
      const crc = crc32(bruto);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);
      local.setUint16(8, 8, true);
      local.setUint16(10, hora, true);
      local.setUint16(12, data, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, comprimido.length, true);
      local.setUint32(22, bruto.length, true);
      local.setUint16(26, nomeBytes.length, true);
      const registro = new DataView(new ArrayBuffer(46));
      registro.setUint32(0, 0x02014b50, true);
      registro.setUint16(4, 20, true);
      registro.setUint16(6, 20, true);
      registro.setUint16(8, 0x0800, true);
      registro.setUint16(10, 8, true);
      registro.setUint16(12, hora, true);
      registro.setUint16(14, data, true);
      registro.setUint32(16, crc, true);
      registro.setUint32(20, comprimido.length, true);
      registro.setUint32(24, bruto.length, true);
      registro.setUint16(28, nomeBytes.length, true);
      registro.setUint32(42, posicao, true);
      partes.push(new Uint8Array(local.buffer), nomeBytes, comprimido);
      central.push(new Uint8Array(registro.buffer), nomeBytes);
      posicao += 30 + nomeBytes.length + comprimido.length;
    }
    const tamanhoCentral = central.reduce((soma, parte) => soma + parte.length, 0);
    const fim = new DataView(new ArrayBuffer(22));
    fim.setUint32(0, 0x06054b50, true);
    fim.setUint16(8, arquivos.length, true);
    fim.setUint16(10, arquivos.length, true);
    fim.setUint32(12, tamanhoCentral, true);
    fim.setUint32(16, posicao, true);
    return new Blob([...partes, ...central, new Uint8Array(fim.buffer)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  }

  // ------------------------------------------------------------------ planilha
  // Caracteres de controle que o XML 1.0 não aceita (o texto dos documentos às vezes traz).
  const INVALIDOS_NO_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

  const escapar = (texto) =>
    texto.replace(INVALIDOS_NO_XML, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  /** A letra da coluna: 0 é A, 26 é AA. */
  function letra(indice) {
    let saida = "";
    for (let n = indice + 1; n > 0; n = Math.floor((n - 1) / 26)) saida = String.fromCharCode(65 + ((n - 1) % 26)) + saida;
    return saida;
  }

  /** O nome da aba: até 31 caracteres, sem ``[]:*?/\``, sem repetir. */
  function nomeDaAba(nome, usados) {
    const base = String(nome).replace(/[[\]:*?/\\]/g, "_").slice(0, 31) || "tabela";
    let candidato = base;
    for (let i = 2; usados.has(candidato.toLowerCase()); i++) candidato = `${base.slice(0, 28)}_${i}`;
    usados.add(candidato.toLowerCase());
    return candidato;
  }

  /** As colunas na ordem em que aparecem pela primeira vez nas linhas. */
  function colunas(linhas) {
    const vistas = new Set();
    for (const linha of linhas) for (const chave of Object.keys(linha)) vistas.add(chave);
    return [...vistas];
  }

  function celula(referencia, valor, contagem, estilo = "") {
    if (valor === null || valor === undefined || valor === "") return "";
    if (typeof valor === "number" && Number.isFinite(valor)) return `<c r="${referencia}"${estilo}><v>${valor}</v></c>`;
    if (typeof valor === "boolean") return `<c r="${referencia}"${estilo} t="b"><v>${valor ? 1 : 0}</v></c>`;
    let texto = typeof valor === "object" ? JSON.stringify(valor) : String(valor);
    if (texto.length > LIMITE_DA_CELULA) {
      texto = texto.slice(0, LIMITE_DA_CELULA);
      contagem.cortadas++;
    }
    const espaco = /^\s|\s$/.test(texto) ? ' xml:space="preserve"' : "";
    return `<c r="${referencia}"${estilo} t="inlineStr"><is><t${espaco}>${escapar(texto)}</t></is></c>`;
  }

  function aba(linhas, contagem) {
    const nomes = colunas(linhas);
    const ultima = letra(Math.max(nomes.length, 1) - 1);
    const cabecalho = nomes.map((nome, i) => celula(`${letra(i)}1`, nome, contagem, ' s="1"')).join("");
    const corpo = [];
    const quantas = Math.min(linhas.length, LIMITE_DE_LINHAS - 1);
    if (quantas < linhas.length) contagem.linhasForaDaPlanilha += linhas.length - quantas;
    for (let i = 0; i < quantas; i++) {
      const numero = i + 2;
      const celulas = nomes.map((nome, j) => celula(`${letra(j)}${numero}`, linhas[i][nome], contagem)).join("");
      corpo.push(`<row r="${numero}">${celulas}</row>`);
    }
    const larguras = nomes
      .map((nome, j) => {
        const amostra = linhas.slice(0, 200).map((linha) => String(linha[nome] ?? "").length);
        const largura = Math.min(60, Math.max(8, nome.length + 2, ...amostra.map((n) => n + 1)));
        return `<col min="${j + 1}" max="${j + 1}" width="${largura}" customWidth="1"/>`;
      })
      .join("");
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
      "</sheetView></sheetViews>" +
      (larguras ? `<cols>${larguras}</cols>` : "") +
      `<sheetData><row r="1">${cabecalho}</row>${corpo.join("")}</sheetData>` +
      (nomes.length ? `<autoFilter ref="A1:${ultima}${quantas + 1}"/>` : "") +
      "</worksheet>"
    );
  }

  const ESTILOS =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    "</styleSheet>";

  /**
   * A planilha das ``tabelas`` (``{nome: [linhas]}``), uma aba por tabela, na ordem dada.
   * Devolve ``{blob, cortadas, linhasForaDaPlanilha}``: quantas células passaram do limite do Excel
   * e foram cortadas, e quantas linhas não couberam.
   */
  JE.xlsx = async (tabelas) => {
    const contagem = { cortadas: 0, linhasForaDaPlanilha: 0 };
    const usados = new Set();
    const abas = Object.entries(tabelas).map(([nome, linhas]) => ({ nome: nomeDaAba(nome, usados), linhas }));
    const arquivos = [
      [
        "[Content_Types].xml",
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
          abas
            .map(
              (_, i) =>
                `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ` +
                'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            )
            .join("") +
          "</Types>",
      ],
      [
        "_rels/.rels",
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          "</Relationships>",
      ],
      [
        "xl/workbook.xml",
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
          'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
          abas.map((a, i) => `<sheet name="${escapar(a.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") +
          "</sheets>" +
          // O filtro de cada aba precisa do nome definido ``_xlnm._FilterDatabase``.
          "<definedNames>" +
          abas
            .map((a, i) => {
              const nomes = colunas(a.linhas);
              if (!nomes.length) return "";
              const ultima = letra(nomes.length - 1);
              const linhas = Math.min(a.linhas.length, LIMITE_DE_LINHAS - 1) + 1;
              const aspas = `'${escapar(a.nome).replace(/'/g, "''")}'`;
              return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${aspas}!$A$1:$${ultima}$${linhas}</definedName>`;
            })
            .join("") +
          "</definedNames></workbook>",
      ],
      [
        "xl/_rels/workbook.xml.rels",
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          abas
            .map(
              (_, i) =>
                `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" ` +
                `Target="worksheets/sheet${i + 1}.xml"/>`
            )
            .join("") +
          `<Relationship Id="rId${abas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
          "</Relationships>",
      ],
      ["xl/styles.xml", ESTILOS],
      ...abas.map((a, i) => [`xl/worksheets/sheet${i + 1}.xml`, aba(a.linhas, contagem)]),
    ];
    return { blob: await zip(arquivos), ...contagem };
  };
})();
