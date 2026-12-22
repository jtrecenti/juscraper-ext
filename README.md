# juscraper-ext (prova de conceito)

Extensão do Chrome que baixa dados dos sites dos tribunais a partir do navegador da própria pessoa. Ela é um
projeto à parte do [juscraper](https://github.com/jtrecenti/juscraper), o pacote de Python, e lê as páginas com
as mesmas regras dele.

A ideia: a pessoa entra no site do tribunal, faz a busca como sempre (e resolve o captcha, se houver). A
extensão põe um painel na página com um botão "Baixar dados desta pesquisa" e percorre as páginas seguintes com
a sessão que já está aberta. O resultado abre numa aba da extensão, com uma tabela por tipo de dado, CSV e JSON.

## O que a prova de conceito cobre

| Site | Onde o painel aparece | O que baixa |
|---|---|---|
| TJSP, jurisprudência (`cjsg`) | na página de resultados da busca | decisões, 20 por página, até a página escolhida |
| TJSP, processos do 1º grau (`cpopg`) | na consulta de processos | lista de números CNJ colada ou num arquivo: dados básicos, partes e movimentações |
| TJGO, jurisprudência (Projudi, com Cloudflare Turnstile) | na página de resultados da busca | decisões; as páginas seguintes usam a paginação do site, que não pede um novo token |
| JusBR (`portaldeservicos.pdpj.jus.br`) | no portal, com a pessoa logada pelo gov.br | lista de números CNJ: processos, movimentos, partes, documentos e, se pedido, o texto dos documentos |

No JusBR, a extensão usa o token que o próprio portal manda nas chamadas dele. O token fica só na memória da
sessão do navegador (`chrome.storage.session`) e só é entregue à página do portal.

## Instalar

1. Abra `chrome://extensions` e ligue o **Modo do desenvolvedor**.
2. Clique em **Carregar sem compactação** e escolha a pasta `extensao/`.
3. Entre no site de um dos tribunais acima e faça uma busca.

Depois de mudar o código, clique no botão de recarregar da extensão em `chrome://extensions` e recarregue a aba
do tribunal.

## Para agentes de IA

A extensão foi feita para ser usada também por um agente que controla o navegador (por exemplo, com o
Playwright). O painel fica num shadow DOM aberto, dentro de `#juscraper-ext`:

- cada botão tem `data-juscraper-acao`: `baixar-processos` nas listas de processos, `baixar-pesquisa` no TJGO e
  `baixar-<aba>` na jurisprudência do TJSP (`baixar-A` para os acórdãos);
- os campos têm ids estáveis (`#ate-pagina`, `#lista-cnj`, `#arquivo-cnj`, `#baixar-textos`);
- a aba de resultados é `resultados/resultados.html?id=...`, e a coleta inteira fica em
  `chrome.storage.local`, na chave `coleta:<id>`.

O captcha continua sendo da pessoa: a extensão não resolve nem contorna captchas. Ela só aproveita a sessão
depois que a busca foi feita.

## Testes

```
uv sync
uv run playwright install chromium
uv run pytest                 # leitores, contra páginas salvas e comparados com o juscraper
uv run pytest -m ao_vivo      # a extensão nos sites reais
```

O teste ao vivo do TJSP faz a busca e a paginação sozinho. O do TJGO espera uma pessoa resolver o Turnstile na
janela do Chromium e é pulado se ninguém resolver. O JusBR ainda não tem teste ao vivo, porque precisa do login
gov.br da pessoa.

## Ainda falta

- Teste de verdade no TJGO e no JusBR, com a extensão no Chrome de uma pessoa.
- Captchas de texto (TJMA e outros): rodar no navegador, com onnxruntime-web, o modelo do `txtcaptcha`
  exportado para ONNX.
- Segundo grau (`cposg`) e outros tribunais.
