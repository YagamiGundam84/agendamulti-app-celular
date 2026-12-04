# Pendências — Agenda Multi App (celular)

> Arquivo irmão do `docs/pendencias-consolidadas.md` do repositório
> principal (`agendamulti`) — serve pra continuar de qualquer computador,
> já que a memória do Claude não viaja sozinha entre máquinas. Commitado
> junto com o código, então "viaja" com o `git pull`.

## Arquitetura

- **2 repositórios separados, nunca misturados**:
  - `agendamulti` — sistema desktop de sempre + a API nova (`api.php` na
    raiz + `app/service/api/ApiAuthService.php`), deploy automático de
    sempre continua intocado.
  - `agendamulti-app` (este) — React Native + Expo (TypeScript). Tem
    deploy automático PRÓPRIO desde 03/12/2026 (ver seção "Deploy
    automático (OTA)" abaixo): todo `git push` na `main` publica OTA
    sozinho. Só `.apk` novo continua manual via EAS Build (mudança
    nativa: ícone, nome, permissão, lib nativa).
- Autenticação: token JWT próprio (`ApiAuthService`), 30 dias de validade,
  guardado no celular via `expo-secure-store` (cofre criptografado, não
  arquivo texto solto). Sem refresh token ainda.
- Sem nenhuma tabela nova no banco até agora — a API só lê/grava em cima
  do que já existe.

## Fases planejadas (plano fechado com o usuário em 04/12/2026)

Decisão do usuário (04/12/2026): o app fica só com o **básico e
funcional** — o sistema desktop ainda está em desenvolvimento ativo,
então o app só espelha o que já é módulo maduro/estável lá, pra não
quebrar a cada atualização do sistema. **Primeiro Contato continua
exclusivo do computador "SISTEMA"** — nunca vai entrar no app.

1. **Fase 1 — Rotina diária do profissional** (CONCLUÍDA e CONFIRMADA,
   04/12/2026) — login, agenda do dia, ver dados do agendamento,
   confirmar presença, aguardando recepção, iniciar atendimento +
   Evolução, finalizar atendimento, editar agendamento (avulso OU série
   recorrente, com pergunta de propagar horário).
2. **Fase 2 — Profissional, o básico que faltava** (IMPLEMENTADA e
   CONFIRMADA 04/12/2026 — ver seção própria abaixo): cadastro de
   paciente SIMPLES, criar agendamento SIMPLES (sempre Avulso, sem
   Primeiro Contato), ver agenda de outros dias (não só hoje).
3. **Fase 3 — Portal do Paciente: fundação** (IMPLEMENTADA e CONFIRMADA
   04/12/2026 — ver seção própria abaixo) — login do paciente no
   app (token próprio), ver próximo agendamento, alterar senha.
4. **Fase 4 — Portal: Financeiro** (IMPLEMENTADA e CONFIRMADA 04/12/2026
   — ver seção própria abaixo) — ver/baixar boleto, Pix (código
   copia-e-cola) e nota fiscal; reaproveita a tela já madura
   `ContaReceberPacienteList` (resolve pra URL de PDF, não precisa de
   nenhuma ponte nova). "Enviar por e-mail" FICA DE FORA por enquanto
   (decisão do usuário, 04/12/2026: não existe nem no Portal web ainda —
   quando existir lá, aí sim replicar no app).
5. **Fase 5 — Portal: "Meus Dados" com aprovação** (IMPLEMENTADA
   04/12/2026, pendente testar — ver seção própria abaixo) — paciente vê
   os dados e solicita edição; reaproveita 100% o fluxo que já existe no
   sistema (`PublicoPacienteForm` → `PessoaAlteracaoPendente` →
   notificação pro profissional via sininho, `PessoaAlteracaoPendenteList`
   aprova/rejeita) — só rota de API nova, nada de novo no desktop.
   **Escopo reduzido de propósito**: só 7 campos básicos (sem endereço/
   foto/responsável financeiro, que ficam só no Portal web).
6. **Fase 6 — Infraestrutura: link temporário pro navegador** — peça
   técnica (não é tela visível) que as fases 7 usam: gera um link de
   uso único/curto a partir da sessão do app, abre uma página do
   sistema já autenticada sem pedir login de novo.
7. **Fase 7 — Portal: Exercícios e Contrato** — Exercícios: clicar no
   jogo abre o navegador (usa o link da Fase 6, zero mudança no jogo em
   si). Contrato: ver + assinar (reaproveita a captura de IP/user-agent
   já existente, nunca reconstruir a assinatura do zero).

Relatórios (preenchimento/Protocolos/Anamnese com IA) e edição
financeira completa do agendamento (plano/mensalidade/procedimento
pelo celular) ficaram de fora do plano por enquanto — só entram se o
usuário pedir depois de testar bastante o que já está nesta lista.

## Status atual (03/12/2026)

✅ **Confirmado funcionando** (testado com paciente de teste "Teste
Cristopher"): login persistente, agenda do dia (atualiza só no gesto de
puxar pra atualizar — nunca sozinho, ver decisão abaixo), tela de
detalhe do agendamento, Iniciar atendimento, Evolução (salva e aparece
certinho no sistema desktop).

✅ **Confirmado pelo usuário (03/12/2026), via atualização OTA automática**:
**Tela de login** — botão "👁️/🙈" pra mostrar/ocultar a senha digitada, e
switch "Lembrar usuário e senha" (guardado no `expo-secure-store`, separado
do token — sobrevive a um logout manual, só é apagado se o switch for
desligado num login seguinte; senha some do campo depois de entrar só
quando "Lembrar" está desligado). Primeiro recurso do app entregue 100% via
OTA, sem gerar `.apk` novo — confirma que o fluxo de deploy automático (ver
seção própria abaixo) funciona de ponta a ponta.

✅ **Confirmado pelo usuário (04/12/2026): editar agendamento, tanto único
quanto de série recorrente, "funcionou perfeitamente".**
- **Editar agendamento** (botão "Editar" no detalhe, só não aparece se já
  tiver Atendimento iniciado): muda data, horário de início/fim (seletor
  nativo de data/hora, `@react-native-community/datetimepicker`) e
  observação. Reaproveita `Agendamento::validate()` do sistema (bloqueio
  de agenda/intervalo/choque de horário), mesma mensagem de erro do
  desktop.
- **Editar agendamento de SÉRIE RECORRENTE** (antes só avulso): badge
  "🔁 Faz parte de uma série recorrente" no detalhe e no formulário de
  edição (`parte_de_serie`, API). Ao salvar, se houver sessões futuras da
  mesma série ainda sem Atendimento, a API devolve
  `pergunta_serie`+`qtd_proximos` e o app pergunta (`Alert` Sim/Não) se
  aplica o novo horário a elas também — mesmo espírito do diálogo
  "Aplicar às próximas sessões?" do desktop (skill `/agenda` seção 2),
  mas só propaga HORÁRIO (mantendo a data de cada sessão): o app não edita
  plano/procedimento/profissional (painel financeiro é só leitura), então
  não há mais nada pra propagar. Sessão com conflito (bloqueio/choque na
  agenda) é pulada sem quebrar as outras. Rota `agendamento_aplicar_proximas`.

**Fase 1 (rotina diária do profissional) está CONCLUÍDA E TESTADA.**

🆕 **Implementado, ainda pendente de testar**:
- "Marcar aguardando na recepção" (toggle; confirmação SÓ ao desmarcar).
- Painel **Financeiro** no detalhe — SÓ LEITURA (Cotas/Mensalidade/
  Avulso + status).
- **"Finalizar atendimento"** (com confirmação antes).

🐛 **Bugs achados e corrigidos nesta sessão**:
1. Botão "Finalizar" não sumia depois de usado — trocado de depender de
   um dado incerto do banco (`estado_agenda.estado_final`) pra um fato
   garantido (`Atendimento.dt_final`).
2. Evolução escrita mas não salva explicitamente se perdia ao finalizar
   — corrigido: o app salva a evolução sozinho antes de finalizar.
3. Evolução ficava travada (só leitura) depois de finalizar — conferido
   no código do sistema desktop que isso NUNCA trava lá; corrigido pra
   ficar igual (sempre editável).

## Decisões tomadas com o usuário

- **Nunca fazer atualização automática (polling) na tela da agenda** —
  risco de perder texto não salvo se alguém estiver escrevendo uma
  Evolução quando a tela recarregar sozinha. Só atualiza no gesto manual
  de puxar pra atualizar. Vale pra qualquer tela futura do app com campo
  de texto em edição.
- **Painel financeiro é só leitura por enquanto** — ver tipo de cobrança/
  status de pagamento no app, mas não mudar forma de cobrança/
  procedimento pelo celular ainda (fica pra quando fizer sentido, decisão
  futura).
- **Evolução sempre editável**, mesmo depois do atendimento finalizado —
  mesmo comportamento do sistema desktop, não inventar restrição nova só
  no app.
- **Build de produção vai ser feito com atualização OTA (EAS Update)
  configurada desde o início**, não só um `.apk` solto — assim,
  correções de JS chegam no app já instalado sem precisar gerar/reinstalar
  um `.apk` novo a cada ajuste.
- **Distribuição**: nada de Play Store por enquanto — instalar direto
  (sideload) via um link discreto no site (`agendamulti.com.br`), com ou
  sem QR code. Só pensar em Play Store (conta de $25, política de
  privacidade, formulário de segurança de dados) bem mais pra frente,
  depois de testar bastante assim.

## Rotas da API hoje (`agendamulti/api.php`)

Todas exigem `Authorization: Bearer <token>`, exceto `login`.

| Rota | O que faz |
|---|---|
| `login` | Valida usuário/senha (reaproveita a autenticação de sempre), devolve token. |
| `agenda_hoje` | Lista os agendamentos de um dia (`data=Y-m-d` opcional, default hoje) do profissional logado. |
| `agendamento_detalhe` | Dados completos de 1 agendamento (paciente, horário, financeiro). |
| `confirmar_presenca` | Agendado → Confirmado. |
| `aguardando_recepcao` | Alterna a chegada na recepção (igual ao desktop). |
| `iniciar_atendimento` | Agendado/Confirmado → Em atendimento; cria/recupera o Atendimento. |
| `evolucao_salvar` | Grava o texto da evolução do atendimento. |
| `finalizar_atendimento` | Fecha o Atendimento, Agendamento vira Atendido, roda o financeiro. |
| `agendamento_editar` | Muda data/horário/observação de um agendamento (avulso ou série); devolve `pergunta_serie`+`qtd_proximos` se houver sessões futuras da série sem Atendimento. |
| `agendamento_aplicar_proximas` | Propaga o horário editado às próximas sessões da mesma série ainda sem Atendimento (mantendo a data de cada uma). |
| `pacientes_buscar` | Busca paciente pelo nome (mín. 2 letras), pro seletor de "novo agendamento". |
| `paciente_criar` | Cadastro SIMPLES de paciente (só Nome obrigatório). |
| `agendas_disponiveis` | Lista as agendas que o usuário logado pode usar pra agendar. |
| `opcoes_procedimento` | Convênios/procedimentos da clínica da agenda + `convenio_particular_id` pra pré-selecionar. |
| `procedimento_valor` | Valor cadastrado (`ProcedimentoPreco`) pra 1 procedimento+convênio, ou `null`. |
| `agendamento_criar` | Cria agendamento novo, sempre Avulso, com convênio/procedimento/valor; `quantidade_sessoes` > 1 cria série semanal. |
| `portal_login` | Login do PACIENTE (sessão separada, `usuario=`+`senha=` -> token próprio). |
| `portal_perfil` | Nome e status do paciente logado. |
| `portal_proximo_agendamento` | Próximo agendamento futuro do paciente (ou `proximo:null`). |
| `portal_alterar_senha` | Troca a senha do paciente logado (sem pedir a atual). |
| `portal_financeiro` | Lista de lançamentos do paciente (`filtro=` opcional: vencidas/vencer/em_aberto) + pendência mais urgente, boleto/NFS-e já como URL absoluta, `tem_pix`. |
| `portal_financeiro_pix` | Payload Pix copia-e-cola (`lancamento_id=`) -- prioridade pro Pix do boleto, senão a chave Pix cadastrada do paciente. |
| `portal_cadastro` | Valores atuais dos 7 campos básicos do paciente + a última solicitação pendente de aprovação, se houver. |
| `portal_cadastro_salvar` | Cria uma solicitação de alteração de cadastro (fila de aprovação da clínica) -- reaproveita 100% a lógica de `PublicoPacienteForm::onSave()`. |

## Build e distribuição (03/12/2026) -- CONCLUÍDO

✅ **App publicado como beta instalável direto, fora do Expo Go**:
- Projeto EAS: `@agendamulti-1/agendamulti-app` (conta "agendamulti-1" no
  Expo, NÃO "yagamygundam" -- essa é a conta pessoal/login, vazia de
  projetos de propósito, não mexer/excluir). `android.package`:
  `br.com.agendamulti.app`. Projeto antigo "yagamygundam" dentro de
  "agendamulti-1" foi criado sozinho pelo túnel antes disso -- inofensivo,
  ficou largado, não precisa excluir.
- `eas.json`: perfil `preview` gera `.apk` direto (`buildType: apk`), não
  o `.aab` que só serve pra Play Store.
- **OTA (EAS Update) configurado desde o 1º build** -- `expo-updates`
  instalado, `updates.url` e `runtimeVersion` em `app.json`. Ajustes de JS
  futuros: `eas update` publica, apps já instalados buscam sozinhos.
- 1º build: ~1h25 de fila (plano gratuito do Expo, "Free Tier Queue" --
  normal, sem erro, só fila concorrida naquele horário; se isso incomodar
  no dia a dia, existe plano pago pra pular a fila).
- `.apk` baixado e commitado em `agendamulti/downloads/agendamulti.apk`
  (66MB -- GitHub avisa que passa do recomendado de 50MB mas aceita; se
  virar problema, considerar Git LFS no futuro).
- Página `agendamulti.com.br/app.html` explica a instalação (aviso sobre
  "fonte desconhecida" do Android) + botão de baixar. Link discreto "App
  para Android (beta)" na tela de login (`LoginForm.php`, bloco
  `.clinic-login-links`, junto com "Esqueci a senha"/"Parceiros").
- **Nenhum segredo dentro do app** -- só o endereço público da API; a
  chave que assina o login fica só no servidor.

## Fase 2 -- implementada 04/12/2026, pendente testar

🆕 **Cadastro de paciente SIMPLES**: tela "+ Cadastrar novo paciente"
dentro do fluxo de novo agendamento (nome*, telefone, data de
nascimento, sexo, CPF opcional). Só "Nome" obrigatório, mesma regra do
`PacienteForm` do desktop. Sem endereço/responsável/foto -- isso
continua exclusivo do desktop. Rota `paciente_criar`.

🆕 **Criar agendamento SIMPLES**: botão "+ Novo" na agenda abre:
buscar paciente existente pelo nome (`pacientes_buscar`, debounce 400ms)
OU cadastrar um novo (acima) -> escolher agenda (lista de chips,
`agendas_disponiveis`) -> data/horário (mesmo seletor nativo da edição)
-> observação -> **convênio + procedimento + valor** -> "Criar
agendamento". Sempre Avulso (Plano/Mensalidade continuam exclusivos do
sistema). Reaproveita `BloqueioFinanceiroService`, `Agendamento::validate()`,
histórico (`EstadoAgendamento`) e sincronização Google Agenda -- mesma
lógica central do "novo" agendamento no desktop. Rota `agendamento_criar`.

🆕 **Ver agenda de outros dias**: seta anterior/próxima + toque na data
pra abrir o calendário e pular direto pra um dia específico (antes só
mostrava hoje). Título muda pra "Agenda do dia" quando não é hoje.

**Testar**: cadastrar um paciente novo pelo app e conferir que aparece
certinho no sistema desktop (`PacienteList`); criar um agendamento pelo
app e conferir no sistema que apareceu com o profissional/horário
certos, Avulso, com convênio/procedimento/valor certos no painel
financeiro; navegar pra ontem/amanhã e voltar pra hoje.

## Convênio/Procedimento + repetição semanal -- implementado 04/12/2026, pendente testar

🐛/🆕 **Achado do usuário ao testar a Fase 2**: criar agendamento pelo app
não pedia procedimento nenhum -- o paciente entrava na agenda mas sem
informação de valor pra cobrar depois. Corrigido: a tela de novo
agendamento ganhou uma 3ª etapa ("Procedimento e valor") com Convênio
(chips, pré-seleciona o de `cobranca_automatica='T'` quando existir) e
Procedimento (lista, só os `ativo='T'` da clínica da agenda) -> Valor
(pré-preenchido quando há preço cadastrado pra essa combinação em
`ProcedimentoPreco`, sempre editável). Decisão do usuário: versão
SIMPLES (1 procedimento só, sem o "+" de múltiplos nem repasse do
desktop -- isso fica só no sistema). Rotas `opcoes_procedimento` e
`procedimento_valor`.

🆕 **Agendar em sequência pra vários dias**: campo "Agendar em sequência
(semanal)" na mesma etapa -- quantidade de sessões (1 a 52), cria uma
SÉRIE semanal (mesmo dia da semana e horário da 1ª sessão), mesmo
mecanismo de `AgendamentoCalendarForm::clonar()` do desktop (tipo
"Semanal" sem dia extra marcado), só achatado pro caso mais comum (1 dia
por semana). A série criada já é editável pelo app como série recorrente
(mesma tela da Fase 1 -- `agendamento_editar`/`agendamento_aplicar_proximas`).
Se QUALQUER sessão da sequência tiver conflito de horário, nada é criado
(tudo roda numa transação só, igual o desktop).

**Testar**: criar 1 agendamento avulso com procedimento e conferir o
valor no financeiro do sistema; criar uma sequência de 3-4 semanas e
conferir que vira uma série recorrente de verdade (editável como série
pelo app); tentar criar uma sequência que bata num horário já ocupado e
conferir que nada é criado (mensagem de erro, sem sessões soltas).

### Bug corrigido: "Sem permissão para gerenciar este registro!(Clinica)" (04/12/2026)

Achado do usuário no 1º teste real de criar agendamento pelo app. Causa
era no `agendamulti` (`ApiAuthService`): o login da API nunca gravava
`account_id` na sessão, e `BloqueioFinanceiroService::resolver()` (chamado
dentro de `agendamento_criar`) carrega um registro de `Clinica`, cuja
permissão por conta sempre barrava com esse `account_id` vazio -- pra
qualquer conta que não fosse a 1 (SaaS admin). Corrigido no backend.
**Importante: precisa sair do app e logar de novo** pra pegar um token
novo com essa informação -- quem continuar com o token antigo (emitido
antes do fix) continua vendo o mesmo erro até o próximo login.

## Fase 3 -- fundação do Portal do Paciente, implementada 04/12/2026, pendente testar

🆕 **Nova aba "Paciente" na tela de login** (ao lado de "Profissional"),
sessão/token totalmente separados (`portal_login`, nunca mistura com o
token de profissional -- mesma separação que já existe no desktop entre
`LoginForm` e `LoginPacienteForm`). Login aceita o mesmo `usuario`/senha
que o paciente já usa no Portal web.

🆕 **Tela do Portal (paciente logado)**: card "Próximo agendamento"
(data, horário, profissional, agenda, situação -- ou "Nenhum agendamento
futuro"), reaproveitando a mesma consulta de
`PacienteHomeService::loadReplaces()` (rota `portal_proximo_agendamento`).
Card "Senha de acesso" com "Alterar senha" (nova senha + confirmação,
mínimo 6 caracteres, sem pedir a senha atual -- mesma regra de
`MinhaPagina::onAlterarSenha()` do desktop, inclusive o e-mail de
credenciais novas quando o paciente tem e-mail cadastrado). Rota
`portal_alterar_senha`.

🆕 **Decisão técnica importante**: a sessão do paciente, de propósito,
**não grava `TSession::setValue('logged', true)`** -- isso mantém o
mesmo comportamento do Portal no navegador (onde o paciente nunca é
"staff logado" pra fins de permissão) e evita o mesmo bug corrigido no
login do profissional (`account_id` ausente derrubando qualquer rota que
toque em `Clinica`).

**Testar**: logar como paciente (usuário/senha reais do Portal), conferir
que o próximo agendamento mostrado bate com o que aparece no Portal web;
trocar a senha pelo app e conferir que o login antigo deixa de funcionar
e o novo funciona (tanto no app quanto no Portal web, já que é a mesma
senha); sair e entrar de novo como profissional no mesmo aparelho pra
confirmar que as duas sessões não se misturam.

## Fase 4 -- Portal Financeiro, implementada 04/12/2026, pendente testar

🆕 **Card "Financeiro" na tela do Portal do Paciente** (entre "Próximo
agendamento" e "Senha de acesso"): reaproveita 100% a lógica de
`ContaReceberPacienteList` (skill /financeiro) via as rotas
`portal_financeiro`/`portal_financeiro_pix` -- nenhuma regra nova de
cobrança, só reaproveitamento.

- **Pendência urgente** em destaque no topo (vermelho se atrasada,
  amarelo se vence nos próximos 7 dias -- mesma janela do
  `ContaReceberPacienteList::HERO_JANELA_DIAS`), com botões "Baixar
  boleto"/"Pagar com Pix" quando disponíveis.
- **Filtros** (chips: Todos/Vencidas/À vencer/Em aberto) acima da lista.
- **Lista de lançamentos**: data, parcela, clínica, valor, situação
  (Pago/Atrasado/Em aberto) + 3 botões por linha (Boleto/NFS-e/Pix),
  desativados (cinza, sem ação) quando não há o respectivo link/chave ou
  o lançamento já está pago.
- **Boleto/NFS-e**: abre a URL via `Linking.openURL` (navegador do
  celular) -- sem endpoint de "baixar" separado, o app só repassa a
  URL já resolvida pelo backend.
- **Pix**: abre um modal com o código copia-e-cola num texto
  selecionável (toque e segure pra copiar) -- sem QR code e sem lib de
  clipboard nova de propósito (evita exigir um `.apk` novo via EAS
  Build só pra isso; ver decisão abaixo). Prioridade: Pix do boleto
  (reconciliado automático) primeiro, cai pra chave Pix cadastrada do
  paciente só quando não há boleto emitido pro lançamento.
- **"Enviar por e-mail" continua de fora** (decisão do usuário,
  04/12/2026: não existe nem no Portal web ainda).

🆕 **Decisão técnica**: nenhuma dependência nativa nova foi adicionada
(sem `expo-clipboard`, sem geração de QR code) -- só componentes
built-in do React Native (`Linking`, `Modal`, `<Text selectable>`), já
que adicionar lib nativa exigiria build novo via EAS Build (não dá pra
publicar só via OTA).

**Testar**: abrir o Portal como paciente com cobrança pendente e
conferir que a pendência urgente aparece certinho (atrasada vs. a
vencer); baixar um boleto e conferir que abre o PDF certo; ver uma
NFS-e; pedir o Pix de uma cobrança com boleto e de uma sem boleto
(usando a chave cadastrada) e conferir que o código copia-e-cola é
válido no banco; trocar os filtros e conferir que a lista muda; conferir
que lançamento já pago não oferece mais boleto/Pix.

## Fase 5 -- Portal "Meus Dados" com aprovação, implementada e CONFIRMADA 04/12/2026

✅ **Fase 2 e Fase 4 testadas e CONFIRMADAS pelo usuário** -- destravou a
Fase 5. **Fase 5 também testada e CONFIRMADA** ("perfeito funcionando") --
Fases 1-5 fecham confirmadas.

🆕 **Card "Meus Dados" na tela do Portal do Paciente** (entre "Financeiro"
e "Senha de acesso"): reaproveita 100% a lógica de
`PublicoPacienteForm::onSave()` (ramo "edição de paciente existente" --
o paciente logado pelo app sempre já tem `usuario`, então nunca cai no
ramo de "1º acesso") via as rotas `portal_cadastro`/`portal_cadastro_salvar`.
Toda alteração vai pra fila de aprovação (`PessoaAlteracaoPendente`),
exatamente como já acontece no Portal web -- a clínica aprova/rejeita em
`PessoaAlteracaoPendenteList` no desktop (sem tela nova lá).

- **Escopo reduzido de propósito** (decisão do usuário, 04/12/2026): só
  7 campos básicos editáveis -- Nome, CPF, RG, Data de nascimento,
  Telefone, Sexo, Profissão. **Sem endereço, foto, pais/responsável
  financeiro** -- isso continua só no Portal web por enquanto.
- **Aviso em destaque na tela** (pedido explícito do usuário), avisando
  que o cadastro completo só pode ser alterado direto no Portal web.
- Se já existir uma solicitação pendente, a tela mostra um aviso com a
  data do envio (não trava nova edição -- reenviar substitui a anterior,
  mesmo comportamento do Portal web).
- **Decisão técnica importante**: os campos monitorados que o app NÃO
  edita (pais/responsável financeiro/parentesco/tratamento/nome social)
  entram no `dados_json` da solicitação com o valor ATUAL inalterado --
  evita diff falso (parecer que o paciente está apagando esses campos)
  na tela de comparação do desktop, e `onAprovar()` só regrava o que está
  em `dados_json`, então nada muda neles de verdade.

**Testar**: abrir "Meus Dados" e conferir que os 7 campos mostrados
batem com o cadastro real; editar e enviar, conferir que aparece a
notificação (sininho) pro profissional no desktop e que a tela de
aprovação (`PessoaAlteracaoPendenteList`) mostra só os 7 campos como
alterados (os outros sem diff); aprovar e conferir que o paciente foi
atualizado certinho no sistema; reenviar uma 2ª solicitação antes da 1ª
ser decidida e conferir que substitui (fila não duplica).

## Próximos passos (retomar daqui)

1. Fases 1-5 confirmadas. Seguir o plano fechado em 04/12/2026 (ver seção
   "Fases planejadas"): Fase 6 (link temporário de acesso) ou Fase 7
   (Exercícios e Contrato) -- ordem ainda não confirmada com o usuário.
2. Pra cada ajuste futuro de JS: desde 03/12/2026, **publica sozinho** --
   ver seção "Deploy automático (OTA)" abaixo. Só mudança nativa (nova lib
   com código nativo, ícone, nome, permissão) continua manual: build novo
   (`eas build --platform android --profile preview`) + baixar e
   substituir `downloads/agendamulti.apk` de novo (esse `.apk` fica no
   repositório `agendamulti`, não neste).

## Deploy automático (OTA) -- configurado e CONFIRMADO em 03/12/2026

Pedido do usuário, pra ver o ajuste mais rápido, igual acontece no sistema
desktop: **todo `git push` na branch `main` deste repositório já publica a
atualização sozinho**, via Action do GitHub
(`.github/workflows/eas-update.yml`) que roda `npx eas-cli@latest update
--branch preview` -- o app já instalado no celular busca a atualização
sozinho (precisa fechar o app por completo e abrir 2x: a 1ª baixa, a 2ª já
mostra -- não é instantâneo na mesma sessão). Só entra em ação se o push
mudar algo além de `.md`/`.claude/` (push só de documentação não publica
nada). Antes de publicar, a Action roda `npx tsc --noEmit` -- se der erro
de tipo, a publicação é cancelada (não vai nada quebrado pro celular).

**✅ Testado de ponta a ponta e confirmado pelo usuário** (feature da tela
de login, acima, chegou no celular só com `git push`, sem nenhum comando
manual).

**Pegadinha já resolvida, registrada pra não repetir**: a 1ª versão do
workflow usava a Action oficial `expo/expo-github-action`, que tentou
instalar a CLI via `yarn` -- esse projeto usa `npm` (sem `yarn.lock`) e
quebrou (`exit code 1`). Trocado por `npx eas-cli@latest` direto, autenticando
só com a env var `EXPO_TOKEN` (suportada nativamente pelo `eas-cli`, sem
precisar de "eas login" nem de Action de terceiro).

**Combinado com o usuário**: isso vale **enquanto o app estiver em fase de
teste** (só ele usando, baixo risco) -- diferente do sistema desktop, aqui
não tem "recarregar a página" pra ver a correção: o que for publicado já
chega direto no celular instalado, sem revisão prévia. Reconsiderar quando
o app for pra produção de verdade (mais gente usando).

**Só cobre mudança de JS/assets.** Mudança nativa continua manual (ver item
3 de "Próximos passos" acima) -- a Action não gera `.apk` novo.

**Configuração já feita (não precisa refazer em outro computador)**: na
conta Expo `agendamulti-1` (organização, não a conta pessoal
"yagamygundam") existe um "robot user" chamado `github-actions`, papel
**Developer** (publica e vê todos os projetos da conta, sem poder de
admin), com um access token já gerado e cadastrado como secret
`EXPO_TOKEN` nas configurações do repositório `agendamulti-app-celular` no
GitHub (Settings > Secrets and variables > Actions). Se um dia o token
precisar ser trocado/revogado, é em expo.dev > conta `agendamulti-1` >
Settings > Access tokens.

## Repositório remoto

`https://github.com/YagamiGundam84/agendamulti-app-celular` (branch
`main`). **Deploy automático configurado** (ver seção acima) -- só pra
atualização OTA (JS/assets); `.apk` novo continua manual via EAS Build.
