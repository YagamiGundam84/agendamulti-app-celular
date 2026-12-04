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
  - `agendamulti-app` (este) — React Native + Expo (TypeScript), sem
    nenhum deploy automático — só vira `.apk` quando gerado manualmente
    via EAS Build, nunca a cada push.
- Autenticação: token JWT próprio (`ApiAuthService`), 30 dias de validade,
  guardado no celular via `expo-secure-store` (cofre criptografado, não
  arquivo texto solto). Sem refresh token ainda.
- Sem nenhuma tabela nova no banco até agora — a API só lê/grava em cima
  do que já existe.

## Fases planejadas (ordem por frequência de uso + risco técnico)

1. **Rotina diária do profissional** (CONCLUÍDA, 04/12/2026) — login,
   agenda do dia, ver dados do agendamento, confirmar presença, aguardando
   recepção, iniciar atendimento + Evolução, finalizar atendimento, editar
   agendamento (avulso OU série recorrente, com pergunta de propagar
   horário — ver seção própria abaixo).
2. Primeiro Contato + cadastro de paciente + edição completa de
   agendamento (plano/procedimento/profissional pelo celular).
3. Relatórios/Protocolos (preenchimento) + Anamnese com áudio + IA.
4. Portal do Paciente completo no app.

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
| `agenda_hoje` | Lista os agendamentos de hoje do profissional logado. |
| `agendamento_detalhe` | Dados completos de 1 agendamento (paciente, horário, financeiro). |
| `confirmar_presenca` | Agendado → Confirmado. |
| `aguardando_recepcao` | Alterna a chegada na recepção (igual ao desktop). |
| `iniciar_atendimento` | Agendado/Confirmado → Em atendimento; cria/recupera o Atendimento. |
| `evolucao_salvar` | Grava o texto da evolução do atendimento. |
| `finalizar_atendimento` | Fecha o Atendimento, Agendamento vira Atendido, roda o financeiro. |
| `agendamento_editar` | Muda data/horário/observação de um agendamento (avulso ou série); devolve `pergunta_serie`+`qtd_proximos` se houver sessões futuras da série sem Atendimento. |
| `agendamento_aplicar_proximas` | Propaga o horário editado às próximas sessões da mesma série ainda sem Atendimento (mantendo a data de cada uma). |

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

## Próximos passos (retomar daqui)

1. **Testar tudo da Fase 1** (login via OTA já confirmado; o resto ainda
   não testado pelo instalável novo) -- agenda, detalhe, confirmar
   presença, aguardando recepção, iniciar atendimento, evolução,
   financeiro, finalizar atendimento, editar agendamento avulso E de série
   recorrente (conferir o diálogo "aplicar às próximas sessões?").
2. **Fase 1 está fechada** (decisão do usuário, 04/12/2026) -- próximo
   passo depois de testar é entrar na Fase 2: Primeiro Contato + cadastro
   de paciente + edição completa de agendamento (plano/procedimento/
   profissional pelo celular).
3. Pra cada ajuste futuro de JS: desde 03/12/2026, **publica sozinho** --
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
