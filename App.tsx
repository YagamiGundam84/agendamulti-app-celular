import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';
import DateTimePicker from '@react-native-community/datetimepicker';

// Fase 1 do app (03/12/2026): login do profissional + agenda do dia +
// detalhe do agendamento (confirmar presenca, iniciar atendimento,
// evolucao), consumindo a API do sistema (api.php, ver app/service/api/
// ApiAuthService.php no repositorio agendamulti). Sem lib de navegacao
// ainda -- so uma maquina de estados simples (login -> agenda -> detalhe)
// enquanto a "fatia vertical" esta sendo validada.
const API_URL = 'https://agendamulti.com.br/api.php';
const TOKEN_KEY = 'agendamulti_token';
// Credenciais lembradas (03/12/2026, pedido do usuário) -- separado do
// TOKEN_KEY de propósito: o token já mantém a sessão (30 dias), isso aqui é
// só pra não precisar redigitar usuário/senha depois de um logout manual.
const LOGIN_SALVO_KEY = 'agendamulti_login_salvo';
const SENHA_SALVA_KEY = 'agendamulti_senha_salva';
const LEMBRAR_KEY = 'agendamulti_lembrar';

type Agendamento = {
  id: number;
  horario: string;
  paciente: string;
  especialidade: string;
  agenda: string;
  estado: string;
  estado_cor: string;
  online: boolean;
  chegou_em: string | null;
};

type Financeiro = {
  status_texto: string;
  status_cor: string;
  tipo: 'cotas' | 'mensalidade' | 'avulso';
  resumo: string | null;
  procedimentos: { nome: string; quantidade: number; valor: number; valor_total: number }[];
};

type AgendamentoDetalhe = {
  id: number;
  horario_inicio: string;
  horario_fim: string;
  data: string;
  dt_inicial: string;
  dt_final: string;
  estado: string;
  estado_cor: string;
  atendimento_finalizado: boolean;
  observacao: string;
  paciente_nome: string;
  paciente_telefone: string;
  paciente_idade: number | null;
  agenda: string;
  profissional: string;
  chegou_em: string | null;
  pode_confirmar: boolean;
  pode_editar: boolean;
  parte_de_serie: boolean;
  atendimento_id: number | null;
  evolucao_texto: string | null;
  financeiro: Financeiro;
};

function formatarMoeda(valor: number): string {
  return `R$ ${valor.toFixed(2).replace('.', ',')}`;
}

// "Y-m-d H:i:s" (como o PHP manda) <-> Date, sem depender de como cada
// motor JS interpreta espaço vs "T" no meio da string (inconsistente
// entre engines) -- normaliza pra ISO antes de criar o Date.
function paraData(dataHoraSql: string): Date {
  return new Date(dataHoraSql.replace(' ', 'T'));
}

function paraDataHoraSql(data: Date): string {
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${data.getFullYear()}-${p2(data.getMonth() + 1)}-${p2(data.getDate())} ${p2(data.getHours())}:${p2(data.getMinutes())}:00`;
}

async function chamarApi(acao: string, token: string | null, dados: Record<string, any> = {}, metodo: 'GET' | 'POST' = 'POST') {
  const url = metodo === 'GET' ? `${API_URL}?acao=${acao}&${new URLSearchParams(dados).toString()}` : API_URL;
  const resp = await fetch(url, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: metodo === 'POST' ? JSON.stringify({ acao, ...dados }) : undefined,
  });
  const json = await resp.json();
  if (!json.ok) {
    throw new Error(json.erro || 'Erro de conexão.');
  }
  return json;
}

export default function App() {
  const [carregandoSessao, setCarregandoSessao] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [nome, setNome] = useState('');

  const [login, setLogin] = useState('');
  const [senha, setSenha] = useState('');
  const [entrando, setEntrando] = useState(false);
  const [erroLogin, setErroLogin] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [lembrar, setLembrar] = useState(false);

  const [agenda, setAgenda] = useState<Agendamento[]>([]);
  const [carregandoAgenda, setCarregandoAgenda] = useState(false);
  const [erroAgenda, setErroAgenda] = useState('');

  const [agendamentoId, setAgendamentoId] = useState<number | null>(null);

  useEffect(() => {
    (async () => {
      const salvo = await SecureStore.getItemAsync(TOKEN_KEY);
      if (salvo) {
        setToken(salvo);
      }
      const lembrarSalvo = await SecureStore.getItemAsync(LEMBRAR_KEY);
      if (lembrarSalvo === '1') {
        const [loginSalvo, senhaSalva] = await Promise.all([
          SecureStore.getItemAsync(LOGIN_SALVO_KEY),
          SecureStore.getItemAsync(SENHA_SALVA_KEY),
        ]);
        setLembrar(true);
        if (loginSalvo) setLogin(loginSalvo);
        if (senhaSalva) setSenha(senhaSalva);
      }
      setCarregandoSessao(false);
    })();
  }, []);

  const carregarAgendaHoje = useCallback(async (tokenAtual: string) => {
    setCarregandoAgenda(true);
    setErroAgenda('');
    try {
      const dados = await chamarApi('agenda_hoje', tokenAtual, {}, 'GET');
      setAgenda(dados.agendamentos);
    } catch (e: any) {
      setErroAgenda(e.message);
    } finally {
      setCarregandoAgenda(false);
    }
  }, []);

  useEffect(() => {
    if (token && agendamentoId === null) {
      carregarAgendaHoje(token);
    }
  }, [token, agendamentoId, carregarAgendaHoje]);

  async function onEntrar() {
    setErroLogin('');
    if (!login.trim() || !senha) {
      setErroLogin('Informe usuário e senha.');
      return;
    }
    setEntrando(true);
    try {
      const dados = await chamarApi('login', null, { login: login.trim(), senha });
      await SecureStore.setItemAsync(TOKEN_KEY, dados.token);
      if (lembrar) {
        await Promise.all([
          SecureStore.setItemAsync(LOGIN_SALVO_KEY, login.trim()),
          SecureStore.setItemAsync(SENHA_SALVA_KEY, senha),
          SecureStore.setItemAsync(LEMBRAR_KEY, '1'),
        ]);
      } else {
        await Promise.all([
          SecureStore.deleteItemAsync(LOGIN_SALVO_KEY),
          SecureStore.deleteItemAsync(SENHA_SALVA_KEY),
          SecureStore.deleteItemAsync(LEMBRAR_KEY),
        ]);
      }
      setNome(dados.nome);
      setToken(dados.token);
      if (!lembrar) {
        setSenha('');
      }
    } catch (e: any) {
      setErroLogin(e.message);
    } finally {
      setEntrando(false);
    }
  }

  async function onSair() {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    setToken(null);
    setAgenda([]);
    // "Lembrar login e senha" vale até o usuário desligar o switch -- um
    // logout manual não apaga o que foi salvo, senão a opção não serviria
    // pra nada (ver LEMBRAR_KEY).
    if (!lembrar) {
      setLogin('');
      setSenha('');
    }
    setAgendamentoId(null);
  }

  if (carregandoSessao) {
    return (
      <View style={styles.centro}>
        <ActivityIndicator size="large" color="#16C7B7" />
      </View>
    );
  }

  if (!token) {
    return (
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <StatusBar style="dark" />
        <View style={styles.loginBox}>
          <Text style={styles.titulo}>Agenda Multi</Text>
          <Text style={styles.subtitulo}>Entre com seu usuário do sistema</Text>

          <TextInput
            style={styles.input}
            placeholder="Usuário"
            autoCapitalize="none"
            autoCorrect={false}
            value={login}
            onChangeText={setLogin}
          />
          <View style={styles.inputSenhaLinha}>
            <TextInput
              style={styles.inputSenhaCampo}
              placeholder="Senha"
              secureTextEntry={!mostrarSenha}
              value={senha}
              onChangeText={setSenha}
              onSubmitEditing={onEntrar}
            />
            <Pressable
              style={styles.botaoOlho}
              onPress={() => setMostrarSenha((v) => !v)}
              accessibilityLabel={mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'}
            >
              <Text style={styles.botaoOlhoTexto}>{mostrarSenha ? '🙈' : '👁️'}</Text>
            </Pressable>
          </View>

          <Pressable style={styles.lembrarLinha} onPress={() => setLembrar((v) => !v)}>
            <Switch value={lembrar} onValueChange={setLembrar} trackColor={{ true: '#16C7B7' }} />
            <Text style={styles.lembrarTexto}>Lembrar usuário e senha</Text>
          </Pressable>

          {!!erroLogin && <Text style={styles.erro}>{erroLogin}</Text>}

          <Pressable style={styles.botao} onPress={onEntrar} disabled={entrando}>
            {entrando ? <ActivityIndicator color="#fff" /> : <Text style={styles.botaoTexto}>Entrar</Text>}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    );
  }

  if (agendamentoId !== null) {
    return (
      <TelaDetalheAgendamento
        token={token}
        id={agendamentoId}
        onVoltar={() => {
          setAgendamentoId(null);
        }}
      />
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitulo}>Agenda de hoje</Text>
          {!!nome && <Text style={styles.headerSub}>Olá, {nome}</Text>}
        </View>
        <Pressable onPress={onSair}>
          <Text style={styles.sair}>Sair</Text>
        </Pressable>
      </View>

      {!!erroAgenda && <Text style={[styles.erro, styles.erroLista]}>{erroAgenda}</Text>}

      <FlatList
        data={agenda}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.lista}
        refreshControl={<RefreshControl refreshing={carregandoAgenda} onRefresh={() => carregarAgendaHoje(token)} />}
        ListEmptyComponent={!carregandoAgenda ? <Text style={styles.vazio}>Nenhum agendamento hoje.</Text> : undefined}
        renderItem={({ item }) => (
          <Pressable style={styles.card} onPress={() => setAgendamentoId(item.id)}>
            <Text style={styles.horario}>{item.horario}</Text>
            <View style={styles.cardInfo}>
              <Text style={styles.paciente}>{item.paciente}</Text>
              <Text style={styles.detalhe}>
                {item.especialidade} · {item.agenda}
              </Text>
            </View>
            <View style={[styles.badge, { backgroundColor: item.estado_cor || '#999' }]}>
              <Text style={styles.badgeTexto}>{item.estado}</Text>
            </View>
          </Pressable>
        )}
      />
    </View>
  );
}

function TelaDetalheAgendamento({ token, id, onVoltar }: { token: string; id: number; onVoltar: () => void }) {
  const [dados, setDados] = useState<AgendamentoDetalhe | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [acaoEmAndamento, setAcaoEmAndamento] = useState(false);
  const [evolucaoTexto, setEvolucaoTexto] = useState('');

  const [editando, setEditando] = useState(false);
  const [editInicio, setEditInicio] = useState(new Date());
  const [editFim, setEditFim] = useState(new Date());
  const [editObservacao, setEditObservacao] = useState('');
  const [pickerAberto, setPickerAberto] = useState<'data' | 'inicio' | 'fim' | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro('');
    try {
      const resp = await chamarApi('agendamento_detalhe', token, { id }, 'GET');
      delete resp.ok;
      setDados(resp as AgendamentoDetalhe);
      setEvolucaoTexto(resp.evolucao_texto || '');
      setEditInicio(paraData(resp.dt_inicial));
      setEditFim(paraData(resp.dt_final));
      setEditObservacao(resp.observacao || '');
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setCarregando(false);
    }
  }, [token, id]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function onConfirmarPresenca() {
    setAcaoEmAndamento(true);
    try {
      await chamarApi('confirmar_presenca', token, { id });
      await carregar();
    } catch (e: any) {
      Alert.alert('Não foi possível confirmar', e.message);
    } finally {
      setAcaoEmAndamento(false);
    }
  }

  async function onIniciarAtendimento() {
    setAcaoEmAndamento(true);
    try {
      await chamarApi('iniciar_atendimento', token, { id });
      await carregar();
    } catch (e: any) {
      Alert.alert('Não foi possível iniciar', e.message);
    } finally {
      setAcaoEmAndamento(false);
    }
  }

  async function onSalvarEvolucao() {
    if (!dados?.atendimento_id) return;
    if (!evolucaoTexto.trim()) {
      Alert.alert('Evolução vazia', 'Escreva a evolução antes de salvar.');
      return;
    }
    setAcaoEmAndamento(true);
    try {
      await chamarApi('evolucao_salvar', token, { atendimento_id: dados.atendimento_id, texto: evolucaoTexto });
      Alert.alert('Pronto', 'Evolução salva com sucesso.');
    } catch (e: any) {
      Alert.alert('Não foi possível salvar', e.message);
    } finally {
      setAcaoEmAndamento(false);
    }
  }

  async function executarToggleRecepcao() {
    setAcaoEmAndamento(true);
    try {
      await chamarApi('aguardando_recepcao', token, { id });
      await carregar();
    } catch (e: any) {
      Alert.alert('Não foi possível marcar', e.message);
    } finally {
      setAcaoEmAndamento(false);
    }
  }

  function onAguardandoRecepcao() {
    // Pedido do usuário (03/12/2026): marcar é direto (ação comum,
    // reversível, sem risco), mas DESmarcar pede confirmação -- pra não
    // tirar sem querer um paciente que já está esperando de verdade.
    if (dados?.chegou_em) {
      Alert.alert('Desmarcar chegada?', 'O paciente deixará de aparecer como aguardando na recepção.', [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Desmarcar', style: 'destructive', onPress: executarToggleRecepcao },
      ]);
    } else {
      executarToggleRecepcao();
    }
  }

  function onFinalizarAtendimento() {
    Alert.alert('Finalizar atendimento', 'Confirma finalizar este atendimento? Isso fecha a sessão e lança o financeiro.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Finalizar',
        style: 'destructive',
        onPress: async () => {
          setAcaoEmAndamento(true);
          try {
            // Mesmo cuidado do desktop (AtendimentoFormView::onFinalizar):
            // salva a evolução que estiver escrita ANTES de finalizar, pra
            // nunca perder texto não salvo quando a pessoa esquece de
            // tocar em "Salvar evolução" antes de finalizar.
            if (dados?.atendimento_id && evolucaoTexto.trim()) {
              await chamarApi('evolucao_salvar', token, { atendimento_id: dados.atendimento_id, texto: evolucaoTexto });
            }
            await chamarApi('finalizar_atendimento', token, { id });
            await carregar();
          } catch (e: any) {
            Alert.alert('Não foi possível finalizar', e.message);
          } finally {
            setAcaoEmAndamento(false);
          }
        },
      },
    ]);
  }

  function onMudarData(_event: any, novaData?: Date) {
    setPickerAberto(null);
    if (!novaData) return;
    // Mantém a hora de cada campo, só troca o dia (igual pros 2campos).
    const aplicarData = (base: Date) => {
      const novo = new Date(base);
      novo.setFullYear(novaData.getFullYear(), novaData.getMonth(), novaData.getDate());
      return novo;
    };
    setEditInicio(aplicarData(editInicio));
    setEditFim(aplicarData(editFim));
  }

  function onMudarHoraInicio(_event: any, novaHora?: Date) {
    setPickerAberto(null);
    if (novaHora) setEditInicio(novaHora);
  }

  function onMudarHoraFim(_event: any, novaHora?: Date) {
    setPickerAberto(null);
    if (novaHora) setEditFim(novaHora);
  }

  async function onSalvarEdicao() {
    if (editFim.getTime() <= editInicio.getTime()) {
      Alert.alert('Horário inválido', 'O horário final precisa ser depois do inicial.');
      return;
    }
    setAcaoEmAndamento(true);
    try {
      const resposta = await chamarApi('agendamento_editar', token, {
        id,
        dt_inicial: paraDataHoraSql(editInicio),
        dt_final: paraDataHoraSql(editFim),
        observacao: editObservacao,
      });
      setEditando(false);
      await carregar();

      // Igual ao desktop (AgendamentoCalendarForm::onAplicarProximas, skill
      // /agenda seção 2): essa sessão faz parte de uma série com sessões
      // futuras ainda sem Atendimento -- pergunta se propaga o horário pra
      // elas também (data de cada uma continua a mesma, só a hora muda).
      if (resposta.pergunta_serie) {
        Alert.alert(
          'Série recorrente',
          `Aplicar essa mudança de horário também às ${resposta.qtd_proximos} próxima(s) sessão(ões) futura(s) desta série?`,
          [
            { text: 'Não', style: 'cancel' },
            {
              text: 'Sim',
              onPress: async () => {
                try {
                  const resultado = await chamarApi('agendamento_aplicar_proximas', token, { id });
                  Alert.alert('Série atualizada', resultado.mensagem);
                } catch (e: any) {
                  Alert.alert('Não foi possível atualizar a série', e.message);
                }
              },
            },
          ],
        );
      }
    } catch (e: any) {
      Alert.alert('Não foi possível salvar', e.message);
    } finally {
      setAcaoEmAndamento(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Pressable onPress={onVoltar} hitSlop={10}>
          <Text style={styles.voltar}>‹ Agenda</Text>
        </Pressable>
        {!!dados?.pode_editar && !editando && (
          <Pressable onPress={() => setEditando(true)} hitSlop={10}>
            <Text style={styles.voltar}>Editar</Text>
          </Pressable>
        )}
      </View>

      {carregando && (
        <View style={styles.centro}>
          <ActivityIndicator size="large" color="#16C7B7" />
        </View>
      )}

      {!carregando && !!erro && <Text style={[styles.erro, styles.erroLista]}>{erro}</Text>}

      {!carregando && dados && (
        <ScrollView contentContainerStyle={styles.detalheScroll}>
          <View style={styles.detalheTopo}>
            <Text style={styles.detalhePaciente}>{dados.paciente_nome}</Text>
            <View style={[styles.badge, { backgroundColor: dados.estado_cor || '#999' }]}>
              <Text style={styles.badgeTexto}>{dados.estado}</Text>
            </View>
          </View>

          {!editando ? (
            <View style={styles.detalheCard}>
              {dados.parte_de_serie && (
                <Text style={styles.avisoSerie}>🔁 Faz parte de uma série recorrente</Text>
              )}
              <LinhaDetalhe label="Data" valor={dados.data} />
              <LinhaDetalhe label="Horário" valor={`${dados.horario_inicio} – ${dados.horario_fim}`} />
              <LinhaDetalhe label="Telefone" valor={dados.paciente_telefone || '—'} />
              <LinhaDetalhe label="Idade" valor={dados.paciente_idade != null ? `${dados.paciente_idade} anos` : '—'} />
              <LinhaDetalhe label="Agenda" valor={dados.agenda} />
              <LinhaDetalhe label="Profissional" valor={dados.profissional} />
              {!!dados.observacao && <LinhaDetalhe label="Observação" valor={dados.observacao} />}
            </View>
          ) : (
            <View style={styles.detalheCard}>
              <Text style={styles.financeiroTitulo}>Editar agendamento</Text>
              {dados.parte_de_serie && (
                <Text style={styles.avisoSerie}>
                  🔁 Faz parte de uma série recorrente -- ao salvar, você pode optar por
                  aplicar o novo horário às próximas sessões também.
                </Text>
              )}

              <Text style={styles.linhaDetalheLabel}>Data</Text>
              <Pressable style={styles.campoEditavel} onPress={() => setPickerAberto('data')}>
                <Text style={styles.campoEditavelTexto}>
                  {editInicio.toLocaleDateString('pt-BR')}
                </Text>
              </Pressable>

              <View style={styles.editHorarioLinha}>
                <View style={styles.editHorarioCampo}>
                  <Text style={styles.linhaDetalheLabel}>Início</Text>
                  <Pressable style={styles.campoEditavel} onPress={() => setPickerAberto('inicio')}>
                    <Text style={styles.campoEditavelTexto}>
                      {editInicio.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </Pressable>
                </View>
                <View style={styles.editHorarioCampo}>
                  <Text style={styles.linhaDetalheLabel}>Fim</Text>
                  <Pressable style={styles.campoEditavel} onPress={() => setPickerAberto('fim')}>
                    <Text style={styles.campoEditavelTexto}>
                      {editFim.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </Pressable>
                </View>
              </View>

              <Text style={[styles.linhaDetalheLabel, { marginTop: 10 }]}>Observação</Text>
              <TextInput
                style={[styles.evolucaoInput, { minHeight: 80, marginTop: 6 }]}
                multiline
                value={editObservacao}
                onChangeText={setEditObservacao}
                textAlignVertical="top"
              />

              {pickerAberto === 'data' && (
                <DateTimePicker value={editInicio} mode="date" display="default" onChange={onMudarData} />
              )}
              {pickerAberto === 'inicio' && (
                <DateTimePicker value={editInicio} mode="time" display="default" onChange={onMudarHoraInicio} />
              )}
              {pickerAberto === 'fim' && (
                <DateTimePicker value={editFim} mode="time" display="default" onChange={onMudarHoraFim} />
              )}

              <Pressable style={styles.botao} onPress={onSalvarEdicao} disabled={acaoEmAndamento}>
                {acaoEmAndamento ? <ActivityIndicator color="#fff" /> : <Text style={styles.botaoTexto}>Salvar alterações</Text>}
              </Pressable>
              <Pressable
                style={[styles.botao, styles.botaoCancelar]}
                onPress={() => setEditando(false)}
                disabled={acaoEmAndamento}
              >
                <Text style={styles.botaoTexto}>Cancelar</Text>
              </Pressable>
            </View>
          )}

          {!editando && (
            <>
              <View style={styles.detalheCard}>
                <Text style={styles.financeiroTitulo}>Financeiro</Text>
                <View style={[styles.badge, styles.badgeFinanceiro, { backgroundColor: dados.financeiro.status_cor }]}>
                  <Text style={styles.badgeTexto}>{dados.financeiro.status_texto}</Text>
                </View>
                {!!dados.financeiro.resumo && <Text style={styles.financeiroResumo}>{dados.financeiro.resumo}</Text>}
                {dados.financeiro.procedimentos.map((proc, i) => (
                  <View key={i} style={styles.procedimentoLinha}>
                    <Text style={styles.procedimentoNome}>
                      {proc.quantidade}x {proc.nome}
                    </Text>
                    <Text style={styles.procedimentoValor}>{formatarMoeda(proc.valor_total)}</Text>
                  </View>
                ))}
                {!dados.financeiro.resumo && dados.financeiro.procedimentos.length === 0 && (
                  <Text style={styles.financeiroResumo}>Nenhum procedimento lançado.</Text>
                )}
              </View>

              <Pressable
                style={[styles.botao, styles.botaoSecundario, !!dados.chegou_em && styles.botaoAtivo]}
                onPress={onAguardandoRecepcao}
                disabled={acaoEmAndamento}
              >
                {acaoEmAndamento ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.botaoTexto}>
                    {dados.chegou_em ? '✓ Aguardando na recepção' : 'Marcar aguardando na recepção'}
                  </Text>
                )}
              </Pressable>

              {dados.pode_confirmar && (
                <Pressable style={styles.botao} onPress={onConfirmarPresenca} disabled={acaoEmAndamento}>
                  {acaoEmAndamento ? <ActivityIndicator color="#fff" /> : <Text style={styles.botaoTexto}>Confirmar presença</Text>}
                </Pressable>
              )}

              {!dados.atendimento_id && (
                <Pressable style={[styles.botao, styles.botaoSecundario]} onPress={onIniciarAtendimento} disabled={acaoEmAndamento}>
                  {acaoEmAndamento ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.botaoTexto}>Iniciar atendimento</Text>
                  )}
                </Pressable>
              )}

              {!!dados.atendimento_id && (
                <View style={styles.evolucaoBox}>
                  <Text style={styles.evolucaoLabel}>
                    Evolução{dados.atendimento_finalizado ? ' (atendimento finalizado, mas ainda editável)' : ''}
                  </Text>
                  <TextInput
                    style={styles.evolucaoInput}
                    multiline
                    placeholder="Escreva a evolução do atendimento..."
                    value={evolucaoTexto}
                    onChangeText={setEvolucaoTexto}
                    textAlignVertical="top"
                  />
                  <Pressable style={styles.botao} onPress={onSalvarEvolucao} disabled={acaoEmAndamento}>
                    {acaoEmAndamento ? <ActivityIndicator color="#fff" /> : <Text style={styles.botaoTexto}>Salvar evolução</Text>}
                  </Pressable>

                  {!dados.atendimento_finalizado && (
                    <Pressable style={[styles.botao, styles.botaoFinalizar]} onPress={onFinalizarAtendimento} disabled={acaoEmAndamento}>
                      {acaoEmAndamento ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <Text style={styles.botaoTexto}>Finalizar atendimento</Text>
                      )}
                    </Pressable>
                  )}
                </View>
              )}
            </>
          )}
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );
}

function LinhaDetalhe({ label, valor }: { label: string; valor: string }) {
  return (
    <View style={styles.linhaDetalhe}>
      <Text style={styles.linhaDetalheLabel}>{label}</Text>
      <Text style={styles.linhaDetalheValor}>{valor}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F7F8', paddingTop: 56 },
  centro: { flex: 1, backgroundColor: '#F4F7F8', alignItems: 'center', justifyContent: 'center' },

  loginBox: { flex: 1, justifyContent: 'center', paddingHorizontal: 28 },
  titulo: { fontSize: 28, fontWeight: '700', color: '#0C2A30', textAlign: 'center' },
  subtitulo: { fontSize: 14, color: '#7A9296', textAlign: 'center', marginTop: 6, marginBottom: 28 },
  input: {
    backgroundColor: '#fff',
    color: '#0C2A30',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E1E8EA',
  },
  inputSenhaLinha: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 10,
    paddingHorizontal: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E1E8EA',
  },
  // Cor explícita -- sem isso, alguns Android (achado em MIUI/Xiaomi,
  // 04/12/2026, Redmi Note 13 de teste) aplicam "modo escuro forçado" nos
  // campos de texto nativos quando o app não declara uma cor, deixando o
  // texto digitado branco em cima do fundo branco (senha/usuário
  // invisíveis, mesmo com "mostrar senha" ativado).
  inputSenhaCampo: { flex: 1, paddingVertical: 14, fontSize: 16, color: '#0C2A30' },
  botaoOlho: { paddingLeft: 10, paddingVertical: 8 },
  botaoOlhoTexto: { fontSize: 20 },
  lembrarLinha: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  lembrarTexto: { fontSize: 14, color: '#4A5A5D', marginLeft: 10 },
  botao: {
    backgroundColor: '#16C7B7',
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 8,
  },
  botaoSecundario: { backgroundColor: '#4F8FE8' },
  botaoAtivo: { backgroundColor: '#2FB380' },
  botaoFinalizar: { backgroundColor: '#D64545' },
  botaoCancelar: { backgroundColor: '#8696A6' },
  botaoTexto: { color: '#fff', fontSize: 16, fontWeight: '600' },
  erro: { color: '#D64545', fontSize: 13, marginBottom: 8 },
  erroLista: { paddingHorizontal: 20, marginTop: 8 },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  headerTitulo: { fontSize: 22, fontWeight: '700', color: '#0C2A30' },
  headerSub: { fontSize: 13, color: '#7A9296', marginTop: 2 },
  sair: { color: '#D64545', fontWeight: '600' },
  voltar: { color: '#16C7B7', fontWeight: '600', fontSize: 16 },

  lista: { paddingHorizontal: 16, paddingBottom: 40 },
  vazio: { textAlign: 'center', color: '#7A9296', marginTop: 40 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    gap: 12,
  },
  horario: { fontSize: 16, fontWeight: '700', color: '#0C2A30', width: 48 },
  cardInfo: { flex: 1 },
  paciente: { fontSize: 15, fontWeight: '600', color: '#0C2A30' },
  detalhe: { fontSize: 12.5, color: '#7A9296', marginTop: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  badgeTexto: { color: '#fff', fontSize: 11, fontWeight: '700' },

  detalheScroll: { paddingHorizontal: 20, paddingBottom: 40 },
  detalheTopo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  detalhePaciente: { fontSize: 20, fontWeight: '700', color: '#0C2A30', flexShrink: 1, marginRight: 10 },
  detalheCard: { backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 16 },
  linhaDetalhe: { marginBottom: 10 },
  linhaDetalheLabel: { fontSize: 11.5, color: '#7A9296', textTransform: 'uppercase', letterSpacing: 0.4 },
  linhaDetalheValor: { fontSize: 15, color: '#0C2A30', marginTop: 2 },
  avisoSerie: {
    fontSize: 12.5,
    color: '#8A5A00',
    backgroundColor: '#FFF3DB',
    borderRadius: 8,
    padding: 8,
    marginBottom: 12,
  },

  evolucaoBox: { marginTop: 8 },
  evolucaoLabel: { fontSize: 13, fontWeight: '700', color: '#0C2A30', marginBottom: 8 },
  evolucaoInput: {
    backgroundColor: '#fff',
    color: '#0C2A30',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E1E8EA',
    padding: 14,
    minHeight: 140,
    fontSize: 15,
    marginBottom: 10,
  },

  financeiroTitulo: { fontSize: 13, fontWeight: '700', color: '#0C2A30', marginBottom: 10 },
  badgeFinanceiro: { alignSelf: 'flex-start', marginBottom: 8 },
  financeiroResumo: { fontSize: 14, color: '#3A4A4D', lineHeight: 20 },
  procedimentoLinha: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 8,
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#EEF2F3',
  },
  procedimentoNome: { fontSize: 14, color: '#0C2A30', flexShrink: 1, marginRight: 8 },
  procedimentoValor: { fontSize: 14, fontWeight: '600', color: '#0C2A30' },

  campoEditavel: {
    backgroundColor: '#F4F7F8',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E1E8EA',
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginTop: 6,
    marginBottom: 4,
  },
  campoEditavelTexto: { fontSize: 15, color: '#0C2A30' },
  editHorarioLinha: { flexDirection: 'row', gap: 12, marginTop: 10 },
  editHorarioCampo: { flex: 1 },
});
