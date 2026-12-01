<div align="center">

<img src="web/public/brand/agendfix-principal.svg" alt="Agendfix" height="72" />

# Agendfix

**Agendamento online e gestão operacional para pequenos negócios que atendem com hora marcada.**

![Next.js](https://img.shields.io/badge/Next.js_16-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?logo=tailwindcss&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-3ECF8E?logo=supabase&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)

</div>

---

O Agendfix atende barbearias, clínicas, oficinas, lava-jatos, pet shops, escritórios de advocacia, instaladores, assistências técnicas e prestadores de serviço em campo. O cliente final agenda pelo link da empresa, sem criar conta. A equipe cuida de agenda, profissionais, orçamentos, ordens de serviço, tarefas e relatórios em um painel só.

## Sumário

- [O problema](#o-problema)
- [A solução](#a-solução)
- [Funcionalidades](#funcionalidades)
- [Arquitetura](#arquitetura)
- [Tecnologias](#tecnologias)
- [Como rodar](#como-rodar)
- [Testes](#testes)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Regras de negócio e segurança](#regras-de-negócio-e-segurança)
- [Limitações conhecidas](#limitações-conhecidas)
- [Autor](#autor)

## O problema

Pequenos negócios perdem tempo com mensagens do tipo "tem horário amanhã?" e erram a agenda quando dois clientes pedem o mesmo horário. As ferramentas existentes costumam ser pensadas para um único ramo, como salão, ou são complexas demais para quem atende sozinho ou com uma equipe pequena.

## A solução

O Agendfix se apoia em três ideias:

1. **O cliente agenda sozinho.** A empresa tem um link público (`/e/nome-da-empresa`) com serviços, profissionais e horários livres. O cliente escolhe e confirma sem fazer login.
2. **O banco garante a regra.** Conflito de horário, limite de tentativas, permissões por papel e isolamento entre empresas são impostos pelo PostgreSQL (RLS, restrições e funções), e não só pela tela. Mesmo uma chamada direta à API não consegue furar essas regras.
3. **O modelo se adapta ao negócio.** No onboarding, a empresa escolhe como atende e qual é o ramo. O painel mostra só o que faz sentido para ela.

### Modelos de negócio

| Modelo | Como a empresa atende | Exemplos |
| --- | --- | --- |
| Balcão | O cliente vem até o espaço, em horário fixo. O retorno é o que mais importa. | Barbearia, manicure, estética, pet shop |
| Campo | A equipe vai até o cliente, em uma janela de horário combinada. | Instalador, eletricista, encanador, técnico |
| Orçamento | O cliente pede, a empresa mede e orça, e só executa após aprovação. | Marcenaria sob medida, reforma, oficina, fotografia |
| Recorrente | Atendimento das mesmas pessoas ou casas em ciclos. | Piscineiro, faxineira, personal, professora particular |

### Segmentos

Barbearia, oficina mecânica, advocacia, clínica ou consultório, pet shop, lava-jato e outros. Cada segmento cria serviços de exemplo na conta nova, e os segmentos sensíveis (advocacia e clínica) não exibem serviço nem telefone na agenda, por sigilo.

## Funcionalidades

### Para o cliente (sem login)

- Escolha de serviço, profissional, dia e horário, respeitando a antecedência mínima.
- Pedido de orçamento ou visita para serviços que não estão na lista.
- Consulta, remarcação e cancelamento pelo link recebido na confirmação.
- Acompanhamento do pedido de orçamento pelo link.
- Fila de espera: quando o dia está lotado, o cliente deixa nome e telefone e pode sair da fila quando quiser. O dia só aceita fila se realmente não houver horário livre.

### Para a empresa (painel)

- **Visão geral** com indicadores e gráficos que mudam conforme o modelo de negócio.
- **Agenda** nas visões diária, semanal e mensal, com fechamento do atendimento (pagamento ou falta), cancelamento e remarcação pelo painel.
- **Bloqueios**: folga, feriado ou férias, de um profissional ou da empresa toda, por dia inteiro ou por horário. Nesses períodos o cliente não consegue agendar. Ao bloquear, o painel avisa quais atendimentos já marcados caem no período, sem cancelar nada sozinho. Só dono e administrador criam e removem.
- **Pacotes de sessões**: o cliente compra um pacote de um serviço (ex.: 8 aulas), com preço e validade opcionais. Cada atendimento concluído desconta uma sessão sozinho, usando primeiro o pacote que vence antes. Falta, cancelamento, outro serviço, pacote vencido ou sem saldo não consomem. A equipe vê o saldo na página do cliente.
- **Atendimentos recorrentes (clientes fixos)**: marca de uma vez um ciclo semanal, quinzenal ou a cada 4 semanas, de 2 a 52 datas, no mesmo horário. Cada data é conferida contra bloqueios, outros atendimentos e o expediente do profissional. As que não servem são puladas e a tela diz o motivo de cada uma. O ciclo inteiro pode ser cancelado de uma vez, e só os atendimentos futuros e ainda abertos são afetados.
- **Fila de espera**: quando um atendimento é cancelado e o horário fica livre, as 3 pessoas mais antigas daquele dia, cujo serviço realmente cabe na vaga, são marcadas como avisadas. O painel traz o link do WhatsApp com a mensagem pronta. Cada pessoa é avisada uma vez.
- **Solicitações**: aprovar ou recusar com confirmação. Aprovar abre uma ordem de serviço.
- **Ordens de serviço** com status, histórico de mudanças e veículo, quando houver.
- **Clientes** com busca, filtro de quem está sem retorno há 30 dias, edição, histórico completo (atendimentos, pedidos e ordens) e exclusão de dados (LGPD).
- **Serviços e equipe**: serviços, profissionais, serviços por profissional e horários de trabalho.
- **Convites** de equipe com papéis: dono, administrador, equipe e somente leitura.
- **Tarefas** em quadro Kanban, com checklist.
- **Relatórios mensais** com receita, formas de pagamento e serviços mais feitos, exportáveis em CSV e em PDF (layout de impressão).
- **Exportação em planilha** (CSV) de clientes e de atendimentos do mês, com acentos corretos no Excel.
- **Configurações da empresa**: contato, descrição, formas de pagamento e prazo de cancelamento.
- **Busca global** de clientes e serviços pelo menu lateral.
- **Confirmações** em ações sensíveis, inclusive uma confirmação extra ao concluir um atendimento com valor zero.

## Arquitetura

```
┌──────────────────────────┐        ┌──────────────────────────────────────┐
│  Navegador                │        │  Supabase                            │
│                           │        │                                      │
│  Cliente final (sem login)│        │  Auth      e-mail e senha            │
│  Equipe da empresa (login)│        │  Postgres  tabelas + RLS             │
└────────────┬──────────────┘        │            funções public_* (anon)   │
             │                       │            funções internas (equipe) │
             ▼                       └──────────────────▲───────────────────┘
┌──────────────────────────┐                            │
│  Next.js (App Router)     │ ───── services ────────────┘
│                           │
│  page → service → dto → mapper → tela
└───────────────────────────┘
```

O fluxo de dados no front-end segue sempre a mesma ordem: a **página** chama um **service**, que consulta o Supabase e devolve os dados no formato de um **dto**. Um **mapper** transforma esses dados em números e textos prontos para a tela. Os mappers são funções puras, por isso são fáceis de testar.

No banco, o visitante sem login só acessa funções `public_*` específicas. Nenhuma tabela é aberta a ele. A equipe opera pelas funções internas, que validam papel, estado e conflitos antes de gravar.

## Tecnologias

| Camada | Tecnologia |
| --- | --- |
| Interface | Next.js 16 (App Router), React 19, TypeScript |
| Estilo | Tailwind CSS 4, componentes no estilo shadcn/ui |
| Animações | Framer Motion |
| Banco, autenticação e API | Supabase (PostgreSQL, Auth, RLS, funções RPC) |
| Testes do banco | PGlite (PostgreSQL em memória) |
| Testes do web | `node --test` com TypeScript nativo do Node |
| CI | GitHub Actions |
| Hospedagem | Vercel |

## Como rodar

### Pré-requisitos

- Node.js 20 ou superior (testado com 24)
- Uma conta no [Supabase](https://supabase.com) com um projeto criado

### 1. Clonar e instalar

```bash
git clone https://github.com/ObarbosaDev/AgendFix.git
cd AgendFix
npm install            # dependências dos testes do banco
cd web
npm install            # dependências do site
```

### 2. Configurar o ambiente

Crie o arquivo `web/.env.local` com os dados do seu projeto Supabase (em *Project Settings > API*):

```bash
NEXT_PUBLIC_SUPABASE_URL=https://seu-projeto.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sua-chave-publishable
```

A chave publicável não é segredo, mas o `.env.local` está no `.gitignore` e não deve ser versionado. Nunca use a chave `service_role` no front-end.

### 3. Criar o banco

As migrations ficam em `supabase/migrations/` e precisam ser aplicadas **na ordem do nome do arquivo**. Pelo painel do Supabase, em *SQL Editor*, rode cada arquivo nessa ordem. Não renomeie nem reordene os arquivos: o nome define a sequência.

| # | Arquivo | O que faz |
| --- | --- | --- |
| 1 | `20261116000000_fundacao.sql` | Tabelas, RLS e funções de empresa e convite |
| 2 | `20261116000100_revoga_anon.sql` | Remove o acesso anônimo direto às tabelas |
| 3 | `20261116000200_operacoes.sql` | Ordens, solicitações, Kanban, notificações e auditoria |
| 4 | `20261116000300_agendamento_publico.sql` | Agendamento público sem login |
| 5 | `20261116000400_membro_ve_propria_linha.sql` | Membro lê o próprio vínculo |
| 6 | `20261116000500_funcoes_internas.sql` | Pedidos, remarcação, status de ordem e cancelamento |
| 7 | `20261116000600_perfil_empresa.sql` | Perfil público da empresa |
| 8 | `20261116000700_modelo_de_negocio.sql` | Modelo de negócio |
| 9 | `20261116000800_consulta_remarcacao.sql` | Dados para remarcar pela consulta |
| 10 | `20261116000900_fechamento_e_protecao.sql` | Fechamento, anonimização e limite de tentativas |
| 11 | `20261116001000_segmento.sql` | Segmento do negócio |
| 12 | `20261116001100_detalhes_do_segmento.sql` | Detalhes do segmento no agendamento |
| 13 | `20261116001200_vincula_atendimento_na_ordem.sql` | Atendimento ligado à ordem |
| 14 | `20261116001300_convite_nao_rebaixa.sql` | Convite aceito não rebaixa membro existente |
| 15 | `20261116001400_remarcacao_sem_conflito_consigo.sql` | Remarcação não conflita consigo mesma |
| 16 | `20261116001500_nomes_da_equipe.sql` | Nomes dos membros da equipe |
| 17 | `20261116001600_fecha_escrita_direta.sql` | Fecha escrita direta em tabelas controladas por funções |
| 18 | `20261116001700_limite_pedidos_de_orcamento.sql` | Limite de tentativas nos pedidos de orçamento |
| 19 | `20261116001800_indices_de_consulta.sql` | Índices das consultas mais usadas |
| 20 | `20261116001900_remarcar_pelo_painel.sql` | Remarcação de atendimento pelo painel |
| 21 | `20261116002000_bloqueio_de_agenda.sql` | Criação de bloqueio de agenda, com a lista de atendimentos atingidos |
| 22 | `20261116002100_fila_de_espera.sql` | Tabela da fila de espera, com RLS e telefone único por dia |
| 23 | `20261116002200_entrar_e_sair_da_fila.sql` | Entrar e sair da fila sem login, com limites contra abuso |
| 24 | `20261116002300_aviso_da_fila_no_cancelamento.sql` | Cancelamento avisa a fila e registra a notificação |
| 25 | `20261116002400_pacotes_do_cliente.sql` | Tabela de pacotes de sessões e função de cadastro |
| 26 | `20261116002500_consumo_do_pacote.sql` | Concluir o atendimento consome uma sessão do pacote |
| 27 | `20261116002600_recorrencia_de_atendimentos.sql` | Geração do ciclo de atendimentos recorrentes |
| 28 | `20261116002700_cancelar_ciclo.sql` | Cancelamento dos atendimentos futuros de um ciclo |

Em *Authentication > Providers*, mantenha o login por e-mail e senha habilitado. Para testes locais, desative a confirmação obrigatória de e-mail se quiser entrar logo após o cadastro.

### 4. Rodar o site

```bash
cd web
npm run dev
```

Abra `http://localhost:3000`, cadastre uma conta, crie a empresa e escolha o modelo e o ramo. O link público fica em `http://localhost:3000/e/seu-endereco`.

### Publicação

O projeto roda na Vercel, com o diretório `web/` como raiz do build. Configure as duas variáveis públicas no projeto da Vercel (`NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) e, no Supabase, adicione o endereço publicado em *Authentication > URL Configuration* (Site URL e Redirect URLs), para que os links de confirmação funcionem.

## Testes

**Banco de dados** (na raiz do projeto). Sobe um PostgreSQL em memória, aplica as migrations e checa permissões, isolamento entre empresas, conflitos de horário e as funções públicas:

```bash
npm run test:db
```

Resultado esperado: as oito suítes com todas as verificações em `PASS` (24, 21, 14, 21, 25, 41, 29 e 35 verificações).

**Web** (dentro de `web/`). Testes unitários das funções puras de mapeamento e do CSV (109 testes):

```bash
cd web
npm test
```

**Qualidade do código** (dentro de `web/`):

```bash
npm run lint
npx tsc --noEmit
```

A integração contínua (`.github/workflows/ci.yml`) roda tudo isso a cada push e pull request.

## Estrutura do projeto

```
AgendFix/
├── README.md
├── package.json                  # script de testes do banco
├── .github/workflows/ci.yml      # integração contínua
├── supabase/
│   ├── migrations/               # schema, RLS e funções, aplicados em ordem
│   └── tests/                    # testes de permissões e regras do banco
└── web/
    ├── src/
    │   ├── app/                  # rotas (App Router)
    │   │   ├── app/              # painel protegido (agenda, clientes, ordens...)
    │   │   ├── e/[slug]/         # página pública de agendamento
    │   │   ├── consulta/         # cliente consulta, remarca ou cancela
    │   │   ├── solicitacao/      # cliente acompanha um pedido de orçamento
    │   │   ├── convite/          # aceite de convite de equipe
    │   │   └── login, cadastro, onboarding/
    │   ├── components/           # interface por área (app, auth, booking, landing, motion, ui)
    │   ├── dto/                  # tipos dos dados que entram e saem do banco
    │   ├── services/             # consultas ao Supabase, uma por área
    │   ├── mappers/              # regras puras (contas, filtros, formatação) e seus testes
    │   ├── lib/                  # clientes do Supabase, modelos, segmentos e utilitários
    │   └── proxy.ts              # protege /app e /onboarding (exige login)
    └── public/brand/             # logo
```

## Regras de negócio e segurança

- **Isolamento entre empresas**: todas as tabelas têm RLS. Um usuário só enxerga e altera dados das empresas em que tem vínculo ativo.
- **Papéis**: dono e administrador gerenciam a empresa e a equipe; membro opera a agenda e as ordens; visualizador só lê.
- **Visitante sem login**: só acessa funções `public_*` específicas. Nenhuma tabela é aberta para ele.
- **Escrita só por funções**: status, valores e histórico não podem ser alterados direto pela API. Toda mudança passa por funções que aplicam a máquina de estados, o fechamento e o registro de histórico.
- **Tokens de consulta**: o link de agendamento e de pedido carrega um token aleatório de 64 caracteres. O banco guarda apenas o hash SHA-256.
- **Horário sem conflito**: uma restrição de intervalo no PostgreSQL impede dois agendamentos sobrepostos para o mesmo profissional. Cancelados não contam, e a remarcação não conflita consigo mesma.
- **Limites de tentativas**: 3 agendamentos ou pedidos de orçamento por telefone por dia e 60 por empresa por hora.
- **Histórico imutável**: eventos de ordem e registros de auditoria não podem ser alterados nem apagados pelo usuário.
- **LGPD**: o dono ou administrador pode apagar os dados de um cliente. Os horários futuros são cancelados e o registro fica anonimizado.

## Limitações conhecidas

- Notificações por e-mail e integração com Google Agenda ainda não estão implementadas. A confirmação do agendamento e o aviso da fila de espera são registrados na fila de notificações, mas o envio depende de um provedor ainda não contratado. Por enquanto a equipe avisa quem está na fila pelo link do WhatsApp no painel.
- A proteção contra robôs (CAPTCHA) ainda não está ligada nos formulários públicos.
- O token de consulta aparece na URL. Ele pode ficar no histórico do navegador e em logs de acesso.
- O painel ainda não passou por uma rodada completa de testes manuais no navegador depois da separação em camadas (services, mappers e dto).
- O valor de um pacote não entra nos relatórios de receita. A receita conta o que é registrado em cada atendimento concluído, então a venda do pacote não aparece sozinha.
- O ciclo recorrente respeita o expediente semanal do profissional, mas não trata feriados automaticamente: use os bloqueios de agenda para os dias sem atendimento.
- Hospedagem para uso comercial ainda não definida.

## Autor

Desenvolvido por **Matheus Barbosa** ([@ObarbosaDev](https://github.com/ObarbosaDev)).
