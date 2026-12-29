# Postos de vacinação MPOX em São Paulo

Site que mostra quais unidades de saúde da cidade de São Paulo têm vacina contra a mpox, com endereço, telefone, horário, fila e distância: [mpox.ia.br](https://mpox.ia.br).

Projeto independente, sem vínculo com a Prefeitura.

## De onde vêm os dados

- **Disponibilidade, fila e endereço:** [De Olho na Fila](https://deolhonafila.prefeitura.sp.gov.br/), da Prefeitura de São Paulo.
- **Telefone e horário:** [CNES](https://cnes.datasus.gov.br/).
- **Posição:** CNES e [OpenStreetMap](https://www.openstreetmap.org/copyright).

## Como funciona

Um Cloudflare Worker monta a página, e um Durable Object guarda a última consulta.

- A API da Prefeitura recebe no máximo uma consulta a cada 15 minutos, em horários fixos (:01, :16, :31 e :46), disparada pela primeira visita depois desse prazo. Com todas as unidades fechadas (noite, fim de semana e feriado), o intervalo sobe para 3 horas, sem passar das 7h01, logo depois que os postos abrem. Os demais visitantes veem a cópia guardada.
- `/update` pede usuário e senha (os mesmos de `/numeros`), consulta a Prefeitura na hora, sem esperar o intervalo, e volta à página principal.
- Quem dispara a consulta espera no máximo 1,5 segundo; se a Prefeitura demorar mais, vê os últimos dados, e a atualização termina em segundo plano.
- Se a consulta falha, o site mantém os últimos dados e espera cerca de 15 minutos, 1 hora e depois 4 horas para tentar de novo. Uma hora de atraso em relação à consulta prevista gera um aviso na página.
- Cada consulta fica registrada por unidade (1ª dose, 2ª dose, fila e horário informado). A aba Vacina de `/numeros` mostra, para cada dose, onde e em que dias houve vacina, contando só os dias em que abriu: com a unidade fechada, a Prefeitura repete o último estoque.
- `/numeros` é independente da página principal: tem HTML e estilo próprios. A aba Acessos traz o total desde o início, os gráficos por dia e por hora e o que vale para o período escolhido (`?periodo=hoje`, `7`, `30` ou `tudo`). `?baixar=csv` baixa todos os contadores.
- Se uma unidade nova passa a listar a vacina, telefone, horário e posição são buscados automaticamente.

## Privacidade

Sem cookies nem cadastro. A distância é calculada no navegador, e a localização não sai do aparelho. O site conta apenas totais por dia, visíveis em `/numeros` com senha: aberturas, cliques (também por unidade), ordenação, hora do dia, domínio de origem, cidade ou país aproximados e tipo de aparelho, cada um somado em separado e sem endereço IP.

Para medir uma divulgação, use um link marcado, como `https://mpox.ia.br/?de=whatsapp`.

## Desenvolvimento

Requer Node.js 22 ou mais recente.

```sh
npm install
npm test
npm run dev
```

Para abrir `/numeros` e `/update` localmente, crie `.dev.vars` com `SENHA_NUMEROS=...`. O usuário é `jeff`.

Publicação:

```sh
npm run deploy
npx wrangler secret put SENHA_NUMEROS
```

## Organização

| Caminho | Conteúdo |
|---|---|
| `src/worker.js` | Rotas, cabeçalhos de segurança e cópia dos dados |
| `src/estado.js` | Última consulta, intervalo entre consultas e contadores e histórico |
| `src/historico.js` | Consultas do histórico de vacina por unidade e por dia |
| `src/prefeitura.js` | Leitura da API da Prefeitura |
| `src/cadastro.js`, `src/cadastro.json` | Telefone, horário e posição das unidades |
| `src/visita.js` | Nome da origem, do lugar e do aparelho de cada visita |
| `src/pagina.js` | HTML da página principal |
| `src/numeros.js`, `src/graficos.js` | HTML e gráficos de `/numeros` |
| `publico/` | Estilo, script do navegador, páginas legais, fonte e ícones |

A fonte Gabarito é distribuída sob a [SIL Open Font License](publico/gabarito-OFL.txt).
