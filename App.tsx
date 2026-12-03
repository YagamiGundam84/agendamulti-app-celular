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
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';

// Fase 1 do app (03/12/2026): login do profissional + agenda do dia +
// detalhe do agendamento (confirmar presenca, iniciar atendimento,
// evolucao), consumindo a API do sistema (api.php, ver app/service/api/
// ApiAuthService.php no repositorio agendamulti). Sem lib de navegacao
// ainda -- so uma maquina de estados simples (login -> agenda -> detalhe)
// enquanto a "fatia vertical" esta sendo validada.
const API_URL = 'https://agendamulti.com.br/api.php';
const TOKEN_KEY = 'agendamulti_token';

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
  atendimento_id: number | null;
  evolucao_texto: string | null;
  financeiro: Financeiro;
};

function formatarMoeda(valor: number): string {
  return `R$ ${valor.toFixed(2).replace('.', ',')}`;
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
      setNome(dados.nome);
      setSenha('');
      setToken(dados.token);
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
    setLogin('');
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
          <TextInput
            style={styles.input}
            placeholder="Senha"
            secureTextEntry
            value={senha}
            onChangeText={setSenha}
            onSubmitEditing={onEntrar}
          />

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

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro('');
    try {
      const resp = await chamarApi('agendamento_detalhe', token, { id }, 'GET');
      delete resp.ok;
      setDados(resp as AgendamentoDetalhe);
      setEvolucaoTexto(resp.evolucao_texto || '');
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

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Pressable onPress={onVoltar} hitSlop={10}>
          <Text style={styles.voltar}>‹ Agenda</Text>
        </Pressable>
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

          <View style={styles.detalheCard}>
            <LinhaDetalhe label="Horário" valor={`${dados.horario_inicio} – ${dados.horario_fim}`} />
            <LinhaDetalhe label="Telefone" valor={dados.paciente_telefone || '—'} />
            <LinhaDetalhe label="Idade" valor={dados.paciente_idade != null ? `${dados.paciente_idade} anos` : '—'} />
            <LinhaDetalhe label="Agenda" valor={dados.agenda} />
            <LinhaDetalhe label="Profissional" valor={dados.profissional} />
            {!!dados.observacao && <LinhaDetalhe label="Observação" valor={dados.observacao} />}
          </View>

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

          {!!dados.atendimento_id && !dados.atendimento_finalizado && (
            <View style={styles.evolucaoBox}>
              <Text style={styles.evolucaoLabel}>Evolução</Text>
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

              <Pressable style={[styles.botao, styles.botaoFinalizar]} onPress={onFinalizarAtendimento} disabled={acaoEmAndamento}>
                {acaoEmAndamento ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.botaoTexto}>Finalizar atendimento</Text>
                )}
              </Pressable>
            </View>
          )}

          {!!dados.atendimento_id && dados.atendimento_finalizado && !!dados.evolucao_texto && (
            <View style={styles.evolucaoBox}>
              <Text style={styles.evolucaoLabel}>Evolução (finalizado)</Text>
              <Text style={styles.evolucaoFinalizadaTexto}>{dados.evolucao_texto}</Text>
            </View>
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
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E1E8EA',
  },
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

  evolucaoBox: { marginTop: 8 },
  evolucaoLabel: { fontSize: 13, fontWeight: '700', color: '#0C2A30', marginBottom: 8 },
  evolucaoInput: {
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E1E8EA',
    padding: 14,
    minHeight: 140,
    fontSize: 15,
    marginBottom: 10,
  },
  evolucaoFinalizadaTexto: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 14,
    fontSize: 15,
    color: '#0C2A30',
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
});
