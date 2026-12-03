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

1. **Rotina diária do profissional** (EM ANDAMENTO) — login, agenda do
   dia, ver dados do agendamento, confirmar presença, aguardando
   recepção, iniciar atendimento + Evolução, finalizar atendimento, editar
   agendamento AVULSO. Editar agendamento de SÉRIE RECORRENTE fica pra
   Fase 2 de propósito.
2. Primeiro Contato + cadastro de paciente + edição completa de
   agendamento (incluindo série recorrente).
3. Relatórios/Protocolos (preenchimento) + Anamnese com áudio + IA.
4. Portal do Paciente completo no app.

## Status atual (03/12/2026)

✅ **Confirmado funcionando** (testado com paciente de teste "Teste
Cristopher"): login persistente, agenda do dia (atualiza só no gesto de
puxar pra atualizar — nunca sozinho, ver decisão abaixo), tela de
detalhe do agendamento, Iniciar atendimento, Evolução (salva e aparece
certinho no sistema desktop).

🆕 **Implementado, ainda pendente de testar**:
- "Marcar aguardando na recepção" (toggle; confirmação SÓ ao desmarcar).
- Painel **Financeiro** no detalhe — SÓ LEITURA (Cotas/Mensalidade/
  Avulso + status).
- **"Finalizar atendimento"** (com confirmação antes).
- **Editar agendamento** (botão "Editar" no detalhe, só aparece se o
  agendamento for 100% avulso -- sem série recorrente, sem Atendimento já
  iniciado): muda data, horário de início/fim (seletor nativo de
  data/hora, `@react-native-community/datetimepicker`) e observação.
  Reaproveita `Agendamento::validate()` do sistema (bloqueio de
  agenda/intervalo/choque de horário), mesma mensagem de erro do desktop.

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
| `agendamento_editar` | Muda data/horário/observação de um agendamento AVULSO (nunca série). |

## Próximos passos (retomar daqui)

1. Testar os 4 itens implementados ainda não testados (aguardando
   recepção, painel financeiro, finalizar atendimento, editar
   agendamento) com o paciente de teste.
2. No consultório, com mais tempo: gerar o 1º build de verdade via EAS
   Build, já com OTA configurado.
3. Colocar o link discreto de download no site.
4. Depois disso, decidir o que entra a seguir na Fase 1 ou se já parte
   pra Fase 2 (Primeiro Contato + cadastro de paciente).

## Repositório remoto

`https://github.com/YagamiGundam84/agendamulti-app-celular` (branch
`main`). Sem workflow de deploy automático — o app só vira `.apk` quando
gerado manualmente via EAS Build.
