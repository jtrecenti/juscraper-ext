# juscraper-ext (prova de conceito)

Extensão do Chrome que baixa dados dos sites dos tribunais a partir do navegador da própria pessoa. Ela é um
projeto à parte do [juscraper](https://github.com/jtrecenti/juscraper), o pacote de Python, e lê as páginas com
as mesmas regras dele.

A ideia: a pessoa entra no site do tribunal, faz a busca como sempre (e resolve o captcha, se houver). A
extensão põe um painel na página com um botão "Baixar dados desta pesquisa" e percorre as páginas seguintes com
a sessão que já está aberta, com uma barra de progresso no painel. No fim, baixa sozinha uma planilha .xlsx,
gerada no próprio navegador: uma aba por tabela (decisões, partes, movimentações...) e a aba `sobre`, com a fonte,
a busca e a data. O painel fica com os botões para baixar a planilha de novo e para o .json completo.

O Excel guarda no máximo 32.767 caracteres por célula. Um texto maior (o de um documento do JusBR, por exemplo)
é cortado na planilha, e o painel avisa; o .json tem o texto inteiro.

![A extensão na jurisprudência do TJSP: busca, painel, progresso e planilha](docs/demo-tjsp-cjsg.gif)

Vídeo em MP4: [docs/demo-tjsp-cjsg.mp4](docs/demo-tjsp-cjsg.mp4). Para gravar de novo: `uv run python scripts/gravar_demo.py`.

## O que a prova de conceito cobre

| Site | Onde o painel aparece | O que baixa |
|---|---|---|
| TJSP, jurisprudência (`cjsg`) | na página de resultados da busca | decisões, 20 por página, até a página escolhida |
| TJSP, processos do 1º grau (`cpopg`) | na consulta de processos | lista de números CNJ colada ou num arquivo: dados básicos, partes e movimentações |
| TJGO, jurisprudência (Projudi, com Cloudflare Turnstile) | na página de resultados da busca | decisões; as páginas seguintes usam a paginação do site, que não pede um novo token |
| TJMA, jurisprudência (Jurisconsult, com captcha de texto e reCAPTCHA) | na lista de resultados da busca | decisões; o captcha de texto já vem preenchido, e as páginas seguintes saem da paginação do próprio site (em teste) |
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
- no fim, a planilha é baixada sozinha, com o nome `juscraper - <fonte> - <data e hora>.xlsx` (no Playwright,
  `page.expect_download()`); os links `baixar-xlsx` e `baixar-json` do painel baixam de novo;
- o andamento fica no `progress` do painel e no texto de `.status`, que termina com "Planilha baixada".

O reCAPTCHA e o Turnstile continuam sendo da pessoa: rodam no navegador dela, na busca. A exceção é o captcha
de texto do TJMA, que a extensão preenche com a resposta que o próprio site manda junto com a imagem; a pessoa
confere e clica em consultar.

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

- Captchas de texto (TJMA e outros): rodar no navegador, com onnxruntime-web, o modelo do `txtcaptcha`
  exportado para ONNX.
- Segundo grau (`cposg`) e outros tribunais.
