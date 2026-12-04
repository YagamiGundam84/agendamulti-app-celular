import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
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
// Fase 3 (04/12/2026): fundação do Portal do Paciente -- sessão SEPARADA
// da de profissional (chave própria no SecureStore, token próprio vindo
// de `portal_login`), mesma separação que já existe no desktop entre
// LoginForm e LoginPacienteForm. Se os dois tokens existirem no mesmo
// aparelho, o do profissional tem prioridade de exibição.
const TOKEN_PACIENTE_KEY = 'agendamulti_token_paciente';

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

type ProximoAgendamentoPaciente = {
  id: number;
  data: string;
  hora_inicio: string;
  hora_fim: string;
  agenda: string;
  profissional: string;
  estado: string;
};

type LancamentoPaciente = {
  id: number;
  conta_id: number;
  dt_vencimento: string;
  dt_pagamento: string | null;
  parcela: string | null;
  valor: number;
  clinica_nome: string;
  pago: boolean;
  atrasado: boolean;
  boleto_url: string | null;
  nfs_url: string | null;
  tem_pix: boolean;
};

type PendenciaUrgente = {
  lancamento_id: number;
  dt_vencimento: string;
  valor: number;
  atrasado: boolean;
  clinica_nome: string;
  descricao: string;
  boleto_url: string | null;
  tem_pix: boolean;
};

// Fase 5 (04/12/2026): "Meus Dados" -- só os 7 campos básicos (escopo
// reduzido de propósito, decisão do usuário). Endereço/foto/responsável
// financeiro continuam só no Portal web.
type CadastroPaciente = {
  nome: string;
  documento: string;
  rg: string;
  dt_nascimento: string;
  telefone: string;
  sexo: string;
  profissao: string;
};

type CadastroPendente = {
  dt_solicitacao: string;
  dados: CadastroPaciente;
};

type FiltroFinanceiro = '' | 'vencidas' | 'vencer' | 'em_aberto';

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

function formatarDataBr(dataSql: string): string {
  const [ano, mes, dia] = dataSql.split('-');
  return `${dia}/${mes}/${ano}`;
}

function paraDataSimples(data: Date): string {
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${data.getFullYear()}-${p2(data.getMonth() + 1)}-${p2(data.getDate())}`;
}

function dataSimplesParaDate(dataSql: string): Date | null {
  if (!dataSql) return null;
  const [ano, mes, dia] = dataSql.split('-').map(Number);
  if (!ano || !mes || !dia) return null;
  return new Date(ano, mes - 1, dia);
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

  // Fase 3: aba "Paciente" na mesma tela de login -- sessão/token
  // totalmente separados do profissional (ver TOKEN_PACIENTE_KEY).
  const [modoLogin, setModoLogin] = useState<'profissional' | 'paciente'>('profissional');
  const [tokenPaciente, setTokenPaciente] = useState<string | null>(null);
  const [nomePaciente, setNomePaciente] = useState('');
  const [usuarioPaciente, setUsuarioPaciente] = useState('');
  const [senhaPaciente, setSenhaPaciente] = useState('');
  const [entrandoPaciente, setEntrandoPaciente] = useState(false);
  const [erroLoginPaciente, setErroLoginPaciente] = useState('');
  const [mostrarSenhaPaciente, setMostrarSenhaPaciente] = useState(false);

  const [agenda, setAgenda] = useState<Agendamento[]>([]);
  const [carregandoAgenda, setCarregandoAgenda] = useState(false);
  const [erroAgenda, setErroAgenda] = useState('');
  const [dataAgenda, setDataAgenda] = useState(new Date());
  const [pickerDataAberto, setPickerDataAberto] = useState(false);

  const [agendamentoId, setAgendamentoId] = useState<number | null>(null);
  const [criandoAgendamento, setCriandoAgendamento] = useState(false);

  useEffect(() => {
    (async () => {
      const [salvo, salvoPaciente] = await Promise.all([
        SecureStore.getItemAsync(TOKEN_KEY),
        SecureStore.getItemAsync(TOKEN_PACIENTE_KEY),
      ]);
      if (salvo) setToken(salvo);
      if (salvoPaciente) setTokenPaciente(salvoPaciente);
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

  const carregarAgenda = useCallback(async (tokenAtual: string, data: Date) => {
    setCarregandoAgenda(true);
    setErroAgenda('');
    try {
      const dados = await chamarApi('agenda_hoje', tokenAtual, { data: paraDataSimples(data) }, 'GET');
      setAgenda(dados.agendamentos);
    } catch (e: any) {
      setErroAgenda(e.message);
    } finally {
      setCarregandoAgenda(false);
    }
  }, []);

  useEffect(() => {
    if (token && agendamentoId === null && !criandoAgendamento) {
      carregarAgenda(token, dataAgenda);
    }
  }, [token, agendamentoId, criandoAgendamento, dataAgenda, carregarAgenda]);

  function onMudarDataAgenda(_event: any, novaData?: Date) {
    setPickerDataAberto(false);
    if (novaData) setDataAgenda(novaData);
  }

  function onDiaAnterior() {
    setDataAgenda((d) => {
      const novo = new Date(d);
      novo.setDate(novo.getDate() - 1);
      return novo;
    });
  }

  function onDiaSeguinte() {
    setDataAgenda((d) => {
      const novo = new Date(d);
      novo.setDate(novo.getDate() + 1);
      return novo;
    });
  }

  function ehHoje(data: Date): boolean {
    const hoje = new Date();
    return (
      data.getFullYear() === hoje.getFullYear() &&
      data.getMonth() === hoje.getMonth() &&
      data.getDate() === hoje.getDate()
    );
  }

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

  async function onEntrarPaciente() {
    setErroLoginPaciente('');
    if (!usuarioPaciente.trim() || !senhaPaciente) {
      setErroLoginPaciente('Informe usuário e senha.');
      return;
    }
    setEntrandoPaciente(true);
    try {
      const dados = await chamarApi('portal_login', null, { usuario: usuarioPaciente.trim(), senha: senhaPaciente });
      await SecureStore.setItemAsync(TOKEN_PACIENTE_KEY, dados.token);
      setNomePaciente(dados.nome);
      setTokenPaciente(dados.token);
      setSenhaPaciente('');
    } catch (e: any) {
      setErroLoginPaciente(e.message);
    } finally {
      setEntrandoPaciente(false);
    }
  }

  async function onSairPaciente() {
    await SecureStore.deleteItemAsync(TOKEN_PACIENTE_KEY);
    setTokenPaciente(null);
    setNomePaciente('');
    setUsuarioPaciente('');
    setSenhaPaciente('');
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
    setCriandoAgendamento(false);
    setDataAgenda(new Date());
  }

  if (carregandoSessao) {
    return (
      <View style={styles.centro}>
        <ActivityIndicator size="large" color="#16C7B7" />
      </View>
    );
  }

  if (!token && tokenPaciente) {
    return <TelaPortalPaciente token={tokenPaciente} nome={nomePaciente} onSair={onSairPaciente} />;
  }

  if (!token) {
    return (
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <StatusBar style="dark" />
        <View style={styles.loginBox}>
          <Text style={styles.titulo}>Agenda Multi</Text>

          <View style={styles.abasLoginLinha}>
            <Pressable
              style={[styles.abaLogin, modoLogin === 'profissional' && styles.abaLoginAtiva]}
              onPress={() => setModoLogin('profissional')}
            >
              <Text style={[styles.abaLoginTexto, modoLogin === 'profissional' && styles.abaLoginTextoAtivo]}>
                Profissional
              </Text>
            </Pressable>
            <Pressable
              style={[styles.abaLogin, modoLogin === 'paciente' && styles.abaLoginAtiva]}
              onPress={() => setModoLogin('paciente')}
            >
              <Text style={[styles.abaLoginTexto, modoLogin === 'paciente' && styles.abaLoginTextoAtivo]}>
                Paciente
              </Text>
            </Pressable>
          </View>

          {modoLogin === 'profissional' ? (
            <>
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
            </>
          ) : (
            <>
              <Text style={styles.subtitulo}>Entre com seu usuário do Portal do Paciente</Text>

              <TextInput
                style={styles.input}
                placeholder="Usuário"
                autoCapitalize="none"
                autoCorrect={false}
                value={usuarioPaciente}
                onChangeText={setUsuarioPaciente}
              />
              <View style={styles.inputSenhaLinha}>
                <TextInput
                  style={styles.inputSenhaCampo}
                  placeholder="Senha"
                  secureTextEntry={!mostrarSenhaPaciente}
                  value={senhaPaciente}
                  onChangeText={setSenhaPaciente}
                  onSubmitEditing={onEntrarPaciente}
                />
                <Pressable
                  style={styles.botaoOlho}
                  onPress={() => setMostrarSenhaPaciente((v) => !v)}
                  accessibilityLabel={mostrarSenhaPaciente ? 'Ocultar senha' : 'Mostrar senha'}
                >
                  <Text style={styles.botaoOlhoTexto}>{mostrarSenhaPaciente ? '🙈' : '👁️'}</Text>
                </Pressable>
              </View>

              {!!erroLoginPaciente && <Text style={styles.erro}>{erroLoginPaciente}</Text>}

              <Pressable style={styles.botao} onPress={onEntrarPaciente} disabled={entrandoPaciente}>
                {entrandoPaciente ? <ActivityIndicator color="#fff" /> : <Text style={styles.botaoTexto}>Entrar</Text>}
              </Pressable>
            </>
          )}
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

  if (criandoAgendamento) {
    return (
      <TelaNovoAgendamento
        token={token}
        onVoltar={() => setCriandoAgendamento(false)}
        onCriado={(dataCriado) => {
          setCriandoAgendamento(false);
          setDataAgenda(paraData(dataCriado + ' 00:00:00'));
        }}
      />
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitulo}>{ehHoje(dataAgenda) ? 'Agenda de hoje' : 'Agenda do dia'}</Text>
          {!!nome && <Text style={styles.headerSub}>Olá, {nome}</Text>}
        </View>
        <Pressable onPress={onSair}>
          <Text style={styles.sair}>Sair</Text>
        </Pressable>
      </View>

      <View style={styles.navDataLinha}>
        <Pressable style={styles.navDataSeta} onPress={onDiaAnterior} hitSlop={10}>
          <Text style={styles.navDataSetaTexto}>‹</Text>
        </Pressable>
        <Pressable style={styles.navDataCentro} onPress={() => setPickerDataAberto(true)}>
          <Text style={styles.navDataTexto}>
            {ehHoje(dataAgenda) ? 'Hoje · ' : ''}
            {dataAgenda.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}
          </Text>
        </Pressable>
        <Pressable style={styles.navDataSeta} onPress={onDiaSeguinte} hitSlop={10}>
          <Text style={styles.navDataSetaTexto}>›</Text>
        </Pressable>
        <Pressable style={styles.botaoNovoAgendamento} onPress={() => setCriandoAgendamento(true)}>
          <Text style={styles.botaoNovoAgendamentoTexto}>+ Novo</Text>
        </Pressable>
      </View>

      {pickerDataAberto && (
        <DateTimePicker value={dataAgenda} mode="date" display="default" onChange={onMudarDataAgenda} />
      )}

      {!!erroAgenda && <Text style={[styles.erro, styles.erroLista]}>{erroAgenda}</Text>}

      <FlatList
        data={agenda}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.lista}
        refreshControl={<RefreshControl refreshing={carregandoAgenda} onRefresh={() => carregarAgenda(token, dataAgenda)} />}
        ListEmptyComponent={!carregandoAgenda ? <Text style={styles.vazio}>Nenhum agendamento neste dia.</Text> : undefined}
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

type PacienteBusca = { id: number; nome: string; telefone: string | null; idade: number | null };
type AgendaOpcao = { id: number; nome: string };
type ProcedimentoOpcao = { id: number; nome: string };
type ConvenioOpcao = { id: number; nome: string };

// Fase 2 (04/12/2026, escopo reduzido de propósito -- decisão do usuário:
// o app fica só com o básico/estável): cadastro de paciente SIMPLES
// (só nome obrigatório) + agendamento SIMPLES (sempre Avulso, sem
// procedimento/plano -- isso continua exclusivo do sistema desktop).
// Primeiro Contato também continua só no desktop.
function TelaNovoAgendamento({
  token,
  onVoltar,
  onCriado,
}: {
  token: string;
  onVoltar: () => void;
  onCriado: (data: string) => void;
}) {
  const [etapa, setEtapa] = useState<'paciente' | 'agenda' | 'procedimento'>('paciente');
  const [erro, setErro] = useState('');

  const [buscaPaciente, setBuscaPaciente] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [resultadosPaciente, setResultadosPaciente] = useState<PacienteBusca[]>([]);
  const [pacienteSelecionado, setPacienteSelecionado] = useState<{ id: number; nome: string } | null>(null);

  const [mostrandoCadastro, setMostrandoCadastro] = useState(false);
  const [novoNome, setNovoNome] = useState('');
  const [novoTelefone, setNovoTelefone] = useState('');
  const [novoDocumento, setNovoDocumento] = useState('');
  const [novoSexo, setNovoSexo] = useState<'M' | 'F' | ''>('');
  const [novoDtNascimento, setNovoDtNascimento] = useState<Date | null>(null);
  const [pickerNascimentoAberto, setPickerNascimentoAberto] = useState(false);
  const [cadastrando, setCadastrando] = useState(false);

  const [agendas, setAgendas] = useState<AgendaOpcao[]>([]);
  const [carregandoAgendas, setCarregandoAgendas] = useState(false);
  const [agendaSelecionada, setAgendaSelecionada] = useState<number | null>(null);
  const [inicio, setInicio] = useState(new Date());
  const [fim, setFim] = useState(new Date(Date.now() + 50 * 60000));
  const [observacao, setObservacao] = useState('');
  const [pickerAberto, setPickerAberto] = useState<'data' | 'inicio' | 'fim' | null>(null);
  const [salvando, setSalvando] = useState(false);

  const [procedimentos, setProcedimentos] = useState<ProcedimentoOpcao[]>([]);
  const [convenios, setConvenios] = useState<ConvenioOpcao[]>([]);
  const [carregandoOpcoes, setCarregandoOpcoes] = useState(false);
  const [convenioSelecionado, setConvenioSelecionado] = useState<number | null>(null);
  const [procedimentoSelecionado, setProcedimentoSelecionado] = useState<number | null>(null);
  const [valor, setValor] = useState('');
  const [buscandoValor, setBuscandoValor] = useState(false);
  const [quantidadeSessoes, setQuantidadeSessoes] = useState('1');

  // Busca com debounce -- só dispara enquanto a pessoa digita, nunca
  // sozinho (mesma cautela de nunca recarregar nada sem o usuário pedir).
  useEffect(() => {
    if (buscaPaciente.trim().length < 2) {
      setResultadosPaciente([]);
      return;
    }
    let cancelado = false;
    setBuscando(true);
    const temporizador = setTimeout(async () => {
      try {
        const resp = await chamarApi('pacientes_buscar', token, { q: buscaPaciente.trim() }, 'GET');
        if (!cancelado) setResultadosPaciente(resp.pacientes);
      } catch (e: any) {
        if (!cancelado) setErro(e.message);
      } finally {
        if (!cancelado) setBuscando(false);
      }
    }, 400);
    return () => {
      cancelado = true;
      clearTimeout(temporizador);
    };
  }, [buscaPaciente, token]);

  useEffect(() => {
    if (etapa === 'agenda' && agendas.length === 0 && !carregandoAgendas) {
      (async () => {
        setCarregandoAgendas(true);
        try {
          const resp = await chamarApi('agendas_disponiveis', token, {}, 'GET');
          setAgendas(resp.agendas);
          if (resp.agendas.length === 1) setAgendaSelecionada(resp.agendas[0].id);
        } catch (e: any) {
          setErro(e.message);
        } finally {
          setCarregandoAgendas(false);
        }
      })();
    }
  }, [etapa, agendas.length, carregandoAgendas, token]);

  useEffect(() => {
    if (etapa === 'procedimento' && agendaSelecionada && procedimentos.length === 0 && !carregandoOpcoes) {
      (async () => {
        setCarregandoOpcoes(true);
        try {
          const resp = await chamarApi('opcoes_procedimento', token, { agenda_id: agendaSelecionada }, 'GET');
          setProcedimentos(resp.procedimentos);
          setConvenios(resp.convenios);
          if (resp.convenio_particular_id) {
            setConvenioSelecionado(resp.convenio_particular_id);
          } else if (resp.convenios.length === 1) {
            setConvenioSelecionado(resp.convenios[0].id);
          }
        } catch (e: any) {
          setErro(e.message);
        } finally {
          setCarregandoOpcoes(false);
        }
      })();
    }
  }, [etapa, agendaSelecionada, procedimentos.length, carregandoOpcoes, token]);

  // Busca o valor cadastrado assim que convênio + procedimento estiverem
  // escolhidos -- o profissional ainda pode ajustar na mão antes de salvar.
  useEffect(() => {
    if (!convenioSelecionado || !procedimentoSelecionado) return;
    let cancelado = false;
    (async () => {
      setBuscandoValor(true);
      try {
        const resp = await chamarApi(
          'procedimento_valor',
          token,
          { procedimento_id: procedimentoSelecionado, convenio_id: convenioSelecionado },
          'GET'
        );
        if (!cancelado && resp.valor != null) {
          setValor(String(resp.valor).replace('.', ','));
        }
      } catch {
        // sem preço cadastrado pra essa combinação -- deixa em branco pro usuário preencher
      } finally {
        if (!cancelado) setBuscandoValor(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [convenioSelecionado, procedimentoSelecionado, token]);

  function selecionarPaciente(p: { id: number; nome: string }) {
    setPacienteSelecionado(p);
    setErro('');
    setEtapa('agenda');
  }

  async function onCadastrarPaciente() {
    if (!novoNome.trim()) {
      Alert.alert('Nome obrigatório', 'Informe o nome do paciente.');
      return;
    }
    setCadastrando(true);
    setErro('');
    try {
      const resp = await chamarApi('paciente_criar', token, {
        nome: novoNome.trim(),
        telefone: novoTelefone.trim(),
        documento: novoDocumento.trim(),
        sexo: novoSexo,
        dt_nascimento: novoDtNascimento ? paraDataSimples(novoDtNascimento) : '',
      });
      selecionarPaciente({ id: resp.paciente_id, nome: resp.paciente_nome });
    } catch (e: any) {
      Alert.alert('Não foi possível cadastrar', e.message);
    } finally {
      setCadastrando(false);
    }
  }

  function onMudarData(_event: any, novaData?: Date) {
    setPickerAberto(null);
    if (!novaData) return;
    const aplicar = (base: Date) => {
      const novo = new Date(base);
      novo.setFullYear(novaData.getFullYear(), novaData.getMonth(), novaData.getDate());
      return novo;
    };
    setInicio(aplicar(inicio));
    setFim(aplicar(fim));
  }

  function onMudarInicio(_event: any, novaHora?: Date) {
    setPickerAberto(null);
    if (novaHora) setInicio(novaHora);
  }

  function onMudarFim(_event: any, novaHora?: Date) {
    setPickerAberto(null);
    if (novaHora) setFim(novaHora);
  }

  function onContinuarParaProcedimento() {
    if (!agendaSelecionada) return;
    if (fim.getTime() <= inicio.getTime()) {
      Alert.alert('Horário inválido', 'O horário final precisa ser depois do inicial.');
      return;
    }
    setErro('');
    setEtapa('procedimento');
  }

  async function onCriarAgendamento() {
    if (!pacienteSelecionado || !agendaSelecionada) return;
    if (!convenioSelecionado || !procedimentoSelecionado) {
      Alert.alert('Falta informação', 'Escolha o convênio e o procedimento -- sem isso o agendamento não tem valor pra cobrar depois.');
      return;
    }
    const valorNumerico = parseFloat(valor.replace(',', '.'));
    if (!valorNumerico || valorNumerico <= 0) {
      Alert.alert('Valor inválido', 'Informe o valor do procedimento.');
      return;
    }
    const qtdSessoes = Math.max(1, Math.min(52, parseInt(quantidadeSessoes, 10) || 1));

    setSalvando(true);
    setErro('');
    try {
      const resp = await chamarApi('agendamento_criar', token, {
        paciente_id: pacienteSelecionado.id,
        agenda_id: agendaSelecionada,
        dt_inicial: paraDataHoraSql(inicio),
        dt_final: paraDataHoraSql(fim),
        observacao,
        procedimento_id: procedimentoSelecionado,
        convenio_id: convenioSelecionado,
        valor: valorNumerico,
        quantidade_sessoes: qtdSessoes,
      });
      if (resp.qtd_criados > 1) {
        Alert.alert('Série criada', resp.mensagem);
      }
      onCriado(resp.data);
    } catch (e: any) {
      Alert.alert('Não foi possível agendar', e.message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Pressable onPress={onVoltar} hitSlop={10}>
          <Text style={styles.voltar}>‹ Agenda</Text>
        </Pressable>
        <Text style={styles.headerSub}>Novo agendamento</Text>
      </View>

      <ScrollView contentContainerStyle={styles.detalheScroll}>
        {etapa === 'paciente' && (
          <View style={styles.detalheCard}>
            <Text style={styles.financeiroTitulo}>1. Escolha o paciente</Text>
            <TextInput
              style={styles.input}
              placeholder="Buscar paciente pelo nome"
              value={buscaPaciente}
              onChangeText={setBuscaPaciente}
              autoCorrect={false}
            />
            {buscando && <ActivityIndicator color="#16C7B7" style={{ marginBottom: 10 }} />}
            {resultadosPaciente.map((p) => (
              <Pressable key={p.id} style={styles.resultadoPacienteItem} onPress={() => selecionarPaciente(p)}>
                <Text style={styles.resultadoPacienteNome}>{p.nome}</Text>
                <Text style={styles.resultadoPacienteDetalhe}>
                  {p.telefone || 'sem telefone'}
                  {p.idade != null ? ` · ${p.idade} anos` : ''}
                </Text>
              </Pressable>
            ))}

            {!mostrandoCadastro ? (
              <Pressable onPress={() => setMostrandoCadastro(true)} style={{ marginTop: 14 }}>
                <Text style={styles.linkTexto}>+ Cadastrar novo paciente</Text>
              </Pressable>
            ) : (
              <View style={{ marginTop: 16 }}>
                <Text style={[styles.linhaDetalheLabel, { marginBottom: 6 }]}>Nome *</Text>
                <TextInput style={styles.input} value={novoNome} onChangeText={setNovoNome} placeholder="Nome completo" />

                <Text style={[styles.linhaDetalheLabel, { marginBottom: 6 }]}>Telefone</Text>
                <TextInput
                  style={styles.input}
                  value={novoTelefone}
                  onChangeText={setNovoTelefone}
                  placeholder="(99) 9 9999-9999"
                  keyboardType="phone-pad"
                />

                <Text style={[styles.linhaDetalheLabel, { marginBottom: 6 }]}>Data de nascimento</Text>
                <Pressable style={styles.campoEditavel} onPress={() => setPickerNascimentoAberto(true)}>
                  <Text style={styles.campoEditavelTexto}>
                    {novoDtNascimento ? novoDtNascimento.toLocaleDateString('pt-BR') : 'Toque para escolher'}
                  </Text>
                </Pressable>
                {pickerNascimentoAberto && (
                  <DateTimePicker
                    value={novoDtNascimento || new Date(2015, 0, 1)}
                    mode="date"
                    display="default"
                    onChange={(_e, d) => {
                      setPickerNascimentoAberto(false);
                      if (d) setNovoDtNascimento(d);
                    }}
                  />
                )}

                <Text style={[styles.linhaDetalheLabel, { marginTop: 10, marginBottom: 6 }]}>Sexo</Text>
                <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
                  {(['M', 'F'] as const).map((opcao) => (
                    <Pressable
                      key={opcao}
                      style={[styles.agendaChip, novoSexo === opcao && styles.agendaChipSelecionado]}
                      onPress={() => setNovoSexo(opcao)}
                    >
                      <Text style={[styles.agendaChipTexto, novoSexo === opcao && styles.agendaChipTextoSelecionado]}>
                        {opcao === 'M' ? 'Masculino' : 'Feminino'}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={[styles.linhaDetalheLabel, { marginBottom: 6 }]}>CPF (opcional)</Text>
                <TextInput
                  style={styles.input}
                  value={novoDocumento}
                  onChangeText={setNovoDocumento}
                  placeholder="000.000.000-00"
                  keyboardType="numeric"
                />

                <Pressable style={styles.botao} onPress={onCadastrarPaciente} disabled={cadastrando}>
                  {cadastrando ? <ActivityIndicator color="#fff" /> : <Text style={styles.botaoTexto}>Salvar e continuar</Text>}
                </Pressable>
                <Pressable style={[styles.botao, styles.botaoCancelar]} onPress={() => setMostrandoCadastro(false)} disabled={cadastrando}>
                  <Text style={styles.botaoTexto}>Cancelar</Text>
                </Pressable>
              </View>
            )}
          </View>
        )}

        {etapa === 'agenda' && pacienteSelecionado && (
          <View style={styles.detalheCard}>
            <View style={styles.pacienteSelecionadoLinha}>
              <Text style={styles.financeiroTitulo}>2. Agenda e horário</Text>
              <Pressable onPress={() => setEtapa('paciente')}>
                <Text style={styles.linkTexto}>Trocar paciente</Text>
              </Pressable>
            </View>
            <Text style={[styles.linhaDetalheValor, { marginBottom: 14 }]}>Paciente: {pacienteSelecionado.nome}</Text>

            {carregandoAgendas && <ActivityIndicator color="#16C7B7" />}
            {!carregandoAgendas && agendas.length === 0 && (
              <Text style={styles.erro}>Nenhuma agenda disponível pra você.</Text>
            )}
            {agendas.map((a) => (
              <Pressable
                key={a.id}
                style={[styles.agendaChip, agendaSelecionada === a.id && styles.agendaChipSelecionado, { marginBottom: 8 }]}
                onPress={() => setAgendaSelecionada(a.id)}
              >
                <Text style={[styles.agendaChipTexto, agendaSelecionada === a.id && styles.agendaChipTextoSelecionado]}>
                  {a.nome}
                </Text>
              </Pressable>
            ))}

            <Text style={[styles.linhaDetalheLabel, { marginTop: 14 }]}>Data</Text>
            <Pressable style={styles.campoEditavel} onPress={() => setPickerAberto('data')}>
              <Text style={styles.campoEditavelTexto}>{inicio.toLocaleDateString('pt-BR')}</Text>
            </Pressable>

            <View style={styles.editHorarioLinha}>
              <View style={styles.editHorarioCampo}>
                <Text style={styles.linhaDetalheLabel}>Início</Text>
                <Pressable style={styles.campoEditavel} onPress={() => setPickerAberto('inicio')}>
                  <Text style={styles.campoEditavelTexto}>
                    {inicio.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </Pressable>
              </View>
              <View style={styles.editHorarioCampo}>
                <Text style={styles.linhaDetalheLabel}>Fim</Text>
                <Pressable style={styles.campoEditavel} onPress={() => setPickerAberto('fim')}>
                  <Text style={styles.campoEditavelTexto}>
                    {fim.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </Pressable>
              </View>
            </View>

            <Text style={[styles.linhaDetalheLabel, { marginTop: 10 }]}>Observação</Text>
            <TextInput
              style={[styles.evolucaoInput, { minHeight: 70, marginTop: 6 }]}
              multiline
              value={observacao}
              onChangeText={setObservacao}
              textAlignVertical="top"
            />

            {pickerAberto === 'data' && <DateTimePicker value={inicio} mode="date" display="default" onChange={onMudarData} />}
            {pickerAberto === 'inicio' && <DateTimePicker value={inicio} mode="time" display="default" onChange={onMudarInicio} />}
            {pickerAberto === 'fim' && <DateTimePicker value={fim} mode="time" display="default" onChange={onMudarFim} />}

            {!!erro && <Text style={styles.erro}>{erro}</Text>}

            <Pressable
              style={styles.botao}
              onPress={onContinuarParaProcedimento}
              disabled={!agendaSelecionada}
            >
              <Text style={styles.botaoTexto}>Continuar</Text>
            </Pressable>
            <Pressable style={[styles.botao, styles.botaoCancelar]} onPress={onVoltar}>
              <Text style={styles.botaoTexto}>Cancelar</Text>
            </Pressable>
          </View>
        )}

        {etapa === 'procedimento' && pacienteSelecionado && (
          <View style={styles.detalheCard}>
            <View style={styles.pacienteSelecionadoLinha}>
              <Text style={styles.financeiroTitulo}>3. Procedimento e valor</Text>
              <Pressable onPress={() => setEtapa('agenda')}>
                <Text style={styles.linkTexto}>Voltar</Text>
              </Pressable>
            </View>

            {carregandoOpcoes && <ActivityIndicator color="#16C7B7" style={{ marginVertical: 10 }} />}

            {!carregandoOpcoes && (
              <>
                <Text style={[styles.linhaDetalheLabel, { marginTop: 10, marginBottom: 6 }]}>Convênio</Text>
                {convenios.length === 0 && <Text style={styles.erro}>Nenhum convênio cadastrado pra essa clínica.</Text>}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {convenios.map((c) => (
                    <Pressable
                      key={c.id}
                      style={[styles.agendaChip, convenioSelecionado === c.id && styles.agendaChipSelecionado]}
                      onPress={() => setConvenioSelecionado(c.id)}
                    >
                      <Text style={[styles.agendaChipTexto, convenioSelecionado === c.id && styles.agendaChipTextoSelecionado]}>
                        {c.nome}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={[styles.linhaDetalheLabel, { marginTop: 16, marginBottom: 6 }]}>Procedimento</Text>
                {procedimentos.length === 0 && <Text style={styles.erro}>Nenhum procedimento ativo cadastrado pra essa clínica.</Text>}
                {procedimentos.map((p) => (
                  <Pressable
                    key={p.id}
                    style={styles.resultadoPacienteItem}
                    onPress={() => setProcedimentoSelecionado(p.id)}
                  >
                    <Text
                      style={[
                        styles.resultadoPacienteNome,
                        procedimentoSelecionado === p.id && { color: '#0E8C7F' },
                      ]}
                    >
                      {procedimentoSelecionado === p.id ? '✓ ' : ''}
                      {p.nome}
                    </Text>
                  </Pressable>
                ))}

                <Text style={[styles.linhaDetalheLabel, { marginTop: 16, marginBottom: 6 }]}>Valor (R$)</Text>
                {buscandoValor && <ActivityIndicator color="#16C7B7" style={{ marginBottom: 8 }} />}
                <TextInput
                  style={styles.input}
                  value={valor}
                  onChangeText={setValor}
                  placeholder="0,00"
                  keyboardType="decimal-pad"
                />

                <Text style={[styles.linhaDetalheLabel, { marginTop: 4, marginBottom: 6 }]}>
                  Agendar em sequência (semanal)
                </Text>
                <TextInput
                  style={styles.input}
                  value={quantidadeSessoes}
                  onChangeText={setQuantidadeSessoes}
                  placeholder="1"
                  keyboardType="number-pad"
                  maxLength={2}
                />
                <Text style={styles.avisoSerie}>
                  {parseInt(quantidadeSessoes, 10) > 1
                    ? `Cria ${parseInt(quantidadeSessoes, 10)} sessões, toda semana no mesmo dia e horário.`
                    : 'Deixe 1 pra agendar só esta sessão, ou informe quantas semanas seguidas repetir.'}
                </Text>
              </>
            )}

            {!!erro && <Text style={styles.erro}>{erro}</Text>}

            <Pressable
              style={styles.botao}
              onPress={onCriarAgendamento}
              disabled={salvando || !convenioSelecionado || !procedimentoSelecionado}
            >
              {salvando ? <ActivityIndicator color="#fff" /> : <Text style={styles.botaoTexto}>Criar agendamento</Text>}
            </Pressable>
            <Pressable style={[styles.botao, styles.botaoCancelar]} onPress={onVoltar} disabled={salvando}>
              <Text style={styles.botaoTexto}>Cancelar</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// Fase 3 (04/12/2026, fundação do Portal do Paciente): ver o próximo
// agendamento e alterar a senha. Sessão própria (`token` aqui é o token
// do paciente, vindo de `portal_login` -- nunca o do profissional).
// Páginas restritas por status (`em_negociacao`, mesma regra de
// `MinhaPagina::onShow()` no desktop) ficam pras próximas fases, quando
// o app tiver mais telas pra restringir.
function TelaPortalPaciente({
  token,
  nome,
  onSair,
}: {
  token: string;
  nome: string;
  onSair: () => void;
}) {
  const [proximo, setProximo] = useState<ProximoAgendamentoPaciente | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  // Sessão restaurada do SecureStore ao reabrir o app não guarda o nome
  // (só o token) -- busca no perfil quando ele chegar vazio.
  const [nomeCarregado, setNomeCarregado] = useState(nome);

  const [alterandoSenha, setAlterandoSenha] = useState(false);
  const [novaSenha, setNovaSenha] = useState('');
  const [confSenha, setConfSenha] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [salvandoSenha, setSalvandoSenha] = useState(false);

  // Fase 4 (04/12/2026): Financeiro -- boleto/Pix/nota fiscal, mesma
  // regra de ContaReceberPacienteList. "Enviar por e-mail" fica de fora
  // (não existe nem no Portal web ainda).
  const [filtroFinanceiro, setFiltroFinanceiro] = useState<FiltroFinanceiro>('');
  const [lancamentos, setLancamentos] = useState<LancamentoPaciente[]>([]);
  const [pendenciaUrgente, setPendenciaUrgente] = useState<PendenciaUrgente | null>(null);
  const [carregandoFinanceiro, setCarregandoFinanceiro] = useState(true);
  const [erroFinanceiro, setErroFinanceiro] = useState('');
  const [buscandoPix, setBuscandoPix] = useState(false);
  const [pixAberto, setPixAberto] = useState<{ payload: string; info_msg: string; valor: number } | null>(null);

  // Fase 5 (04/12/2026): "Meus Dados" -- só os 7 campos básicos, sempre
  // sujeitos a aprovação da clínica (mesma fila de PessoaAlteracaoPendente
  // do Portal web). Escopo reduzido de propósito -- endereço/foto/
  // responsável financeiro continuam só no Portal web.
  const [cadastro, setCadastro] = useState<CadastroPaciente | null>(null);
  const [pendenteCadastro, setPendenteCadastro] = useState<CadastroPendente | null>(null);
  const [carregandoCadastro, setCarregandoCadastro] = useState(true);
  const [erroCadastro, setErroCadastro] = useState('');
  const [editandoCadastro, setEditandoCadastro] = useState(false);
  const [salvandoCadastro, setSalvandoCadastro] = useState(false);
  const [formNome, setFormNome] = useState('');
  const [formDocumento, setFormDocumento] = useState('');
  const [formRg, setFormRg] = useState('');
  const [formDtNascimento, setFormDtNascimento] = useState<Date | null>(null);
  const [pickerCadastroAberto, setPickerCadastroAberto] = useState(false);
  const [formTelefone, setFormTelefone] = useState('');
  const [formSexo, setFormSexo] = useState<'M' | 'F' | ''>('');
  const [formProfissao, setFormProfissao] = useState('');

  const carregarCadastro = useCallback(async () => {
    setCarregandoCadastro(true);
    setErroCadastro('');
    try {
      const resp = await chamarApi('portal_cadastro', token, {}, 'GET');
      setCadastro(resp.dados);
      setPendenteCadastro(resp.pendente);
    } catch (e: any) {
      setErroCadastro(e.message);
    } finally {
      setCarregandoCadastro(false);
    }
  }, [token]);

  useEffect(() => {
    carregarCadastro();
  }, [carregarCadastro]);

  function onAbrirEdicaoCadastro() {
    if (!cadastro) return;
    setFormNome(cadastro.nome);
    setFormDocumento(cadastro.documento);
    setFormRg(cadastro.rg);
    setFormDtNascimento(dataSimplesParaDate(cadastro.dt_nascimento));
    setFormTelefone(cadastro.telefone);
    setFormSexo(cadastro.sexo === 'M' || cadastro.sexo === 'F' ? cadastro.sexo : '');
    setFormProfissao(cadastro.profissao);
    setEditandoCadastro(true);
  }

  async function onSalvarCadastro() {
    if (!formNome.trim()) {
      Alert.alert('Nome obrigatório', 'Informe o nome.');
      return;
    }
    if (!formTelefone.trim()) {
      Alert.alert('Telefone obrigatório', 'Informe o telefone.');
      return;
    }
    setSalvandoCadastro(true);
    try {
      const resp = await chamarApi('portal_cadastro_salvar', token, {
        nome: formNome.trim(),
        documento: formDocumento.trim(),
        rg: formRg.trim(),
        dt_nascimento: formDtNascimento ? paraDataSimples(formDtNascimento) : '',
        telefone: formTelefone.trim(),
        sexo: formSexo,
        profissao: formProfissao.trim(),
      });
      Alert.alert('Pronto', resp.mensagem);
      setEditandoCadastro(false);
      carregarCadastro();
    } catch (e: any) {
      Alert.alert('Não foi possível enviar', e.message);
    } finally {
      setSalvandoCadastro(false);
    }
  }

  const carregarFinanceiro = useCallback(
    async (filtro: FiltroFinanceiro) => {
      setCarregandoFinanceiro(true);
      setErroFinanceiro('');
      try {
        const resp = await chamarApi('portal_financeiro', token, filtro ? { filtro } : {}, 'GET');
        setLancamentos(resp.lancamentos);
        setPendenciaUrgente(resp.pendencia_urgente);
      } catch (e: any) {
        setErroFinanceiro(e.message);
      } finally {
        setCarregandoFinanceiro(false);
      }
    },
    [token]
  );

  useEffect(() => {
    carregarFinanceiro(filtroFinanceiro);
  }, [carregarFinanceiro, filtroFinanceiro]);

  async function onAbrirLink(url: string | null) {
    if (!url) return;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Não foi possível abrir', 'Tente novamente em instantes.');
    }
  }

  async function onVerPix(lancamentoId: number) {
    setBuscandoPix(true);
    try {
      const resp = await chamarApi('portal_financeiro_pix', token, { lancamento_id: lancamentoId }, 'GET');
      setPixAberto({ payload: resp.payload, info_msg: resp.info_msg, valor: resp.valor });
    } catch (e: any) {
      Alert.alert('Pix indisponível', e.message);
    } finally {
      setBuscandoPix(false);
    }
  }

  const carregarProximo = useCallback(async () => {
    setCarregando(true);
    setErro('');
    try {
      const resp = await chamarApi('portal_proximo_agendamento', token, {}, 'GET');
      setProximo(resp.proximo);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setCarregando(false);
    }
  }, [token]);

  useEffect(() => {
    carregarProximo();
  }, [carregarProximo]);

  useEffect(() => {
    if (nomeCarregado) return;
    (async () => {
      try {
        const resp = await chamarApi('portal_perfil', token, {}, 'GET');
        setNomeCarregado(resp.nome);
      } catch {
        // sem nome pra mostrar -- não impede o resto da tela de funcionar
      }
    })();
  }, [nomeCarregado, token]);

  async function onSalvarSenha() {
    if (!novaSenha || novaSenha.length < 6) {
      Alert.alert('Senha inválida', 'A senha deve ter pelo menos 6 caracteres.');
      return;
    }
    if (novaSenha !== confSenha) {
      Alert.alert('Senhas diferentes', 'A confirmação precisa ser igual à nova senha.');
      return;
    }
    setSalvandoSenha(true);
    try {
      const resp = await chamarApi('portal_alterar_senha', token, { nova_senha: novaSenha, conf_senha: confSenha });
      Alert.alert('Pronto', resp.mensagem);
      setAlterandoSenha(false);
      setNovaSenha('');
      setConfSenha('');
    } catch (e: any) {
      Alert.alert('Não foi possível trocar a senha', e.message);
    } finally {
      setSalvandoSenha(false);
    }
  }

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitulo}>Portal do Paciente</Text>
          {!!nomeCarregado && <Text style={styles.headerSub}>Olá, {nomeCarregado}</Text>}
        </View>
        <Pressable onPress={onSair} hitSlop={10}>
          <Text style={styles.sair}>Sair</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.detalheScroll}
        refreshControl={<RefreshControl refreshing={carregando} onRefresh={carregarProximo} colors={['#16C7B7']} />}
      >
        <View style={styles.detalheCard}>
          <Text style={styles.financeiroTitulo}>Próximo agendamento</Text>
          {carregando && <ActivityIndicator color="#16C7B7" style={{ marginTop: 10 }} />}
          {!carregando && !!erro && <Text style={styles.erro}>{erro}</Text>}
          {!carregando && !erro && !proximo && (
            <Text style={styles.linhaDetalheValor}>Nenhum agendamento futuro.</Text>
          )}
          {!carregando && proximo && (
            <>
              <LinhaDetalhe label="Data" valor={proximo.data} />
              <LinhaDetalhe label="Horário" valor={`${proximo.hora_inicio} - ${proximo.hora_fim}`} />
              <LinhaDetalhe label="Profissional" valor={proximo.profissional || '-'} />
              <LinhaDetalhe label="Agenda" valor={proximo.agenda || '-'} />
              <LinhaDetalhe label="Situação" valor={proximo.estado || '-'} />
            </>
          )}
        </View>

        <View style={styles.detalheCard}>
          <Text style={styles.financeiroTitulo}>Financeiro</Text>

          {pendenciaUrgente && (
            <View style={pendenciaUrgente.atrasado ? styles.pacHeroAtrasado : styles.pacHeroAVencer}>
              <Text style={styles.pacHeroTitulo}>
                {pendenciaUrgente.atrasado ? 'Pagamento atrasado' : 'Falta só o pagamento'}
              </Text>
              {!!pendenciaUrgente.descricao && <Text style={styles.pacHeroDescricao}>{pendenciaUrgente.descricao}</Text>}
              <Text style={styles.pacHeroValor}>{formatarMoeda(pendenciaUrgente.valor)}</Text>
              <Text style={styles.linhaDetalheLabel}>
                {pendenciaUrgente.atrasado ? 'Venceu em ' : 'Pague até '}
                {formatarDataBr(pendenciaUrgente.dt_vencimento)}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                {!!pendenciaUrgente.boleto_url && (
                  <Pressable style={styles.pacHeroBtn} onPress={() => onAbrirLink(pendenciaUrgente.boleto_url)}>
                    <Text style={styles.pacHeroBtnTexto}>Baixar boleto</Text>
                  </Pressable>
                )}
                {pendenciaUrgente.tem_pix && (
                  <Pressable style={[styles.pacHeroBtn, styles.pacHeroBtnSecundario]} onPress={() => onVerPix(pendenciaUrgente.lancamento_id)}>
                    <Text style={styles.pacHeroBtnTexto}>Pagar com Pix</Text>
                  </Pressable>
                )}
              </View>
            </View>
          )}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6, marginBottom: 10 }}>
            {(
              [
                ['', 'Todos'],
                ['vencidas', 'Vencidas'],
                ['vencer', 'À vencer'],
                ['em_aberto', 'Em aberto'],
              ] as [FiltroFinanceiro, string][]
            ).map(([valor, rotulo]) => (
              <Pressable
                key={valor}
                style={[styles.agendaChip, filtroFinanceiro === valor && styles.agendaChipSelecionado]}
                onPress={() => setFiltroFinanceiro(valor)}
              >
                <Text style={[styles.agendaChipTexto, filtroFinanceiro === valor && styles.agendaChipTextoSelecionado]}>
                  {rotulo}
                </Text>
              </Pressable>
            ))}
          </View>

          {carregandoFinanceiro && <ActivityIndicator color="#16C7B7" style={{ marginTop: 10 }} />}
          {!carregandoFinanceiro && !!erroFinanceiro && <Text style={styles.erro}>{erroFinanceiro}</Text>}
          {!carregandoFinanceiro && !erroFinanceiro && lancamentos.length === 0 && (
            <Text style={styles.linhaDetalheValor}>Nenhum lançamento para este filtro.</Text>
          )}

          {!carregandoFinanceiro &&
            lancamentos.map((l) => (
              <View key={l.id} style={styles.pacLancamentoItem}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.resultadoPacienteNome}>
                    {formatarDataBr(l.dt_vencimento)} {l.parcela ? `· Parc. ${l.parcela}` : ''}
                  </Text>
                  <Text style={styles.resultadoPacienteDetalhe}>
                    {l.clinica_nome || '-'} · {formatarMoeda(l.valor)}
                  </Text>
                  <Text style={l.pago ? styles.pacBadgePago : l.atrasado ? styles.pacBadgeAtrasado : styles.pacBadgeAberto}>
                    {l.pago ? 'Pago' : l.atrasado ? 'Atrasado' : 'Em aberto'}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Pressable
                    style={[styles.pacIconBtn, !l.boleto_url && styles.pacIconBtnDesativado]}
                    disabled={!l.boleto_url}
                    onPress={() => onAbrirLink(l.boleto_url)}
                  >
                    <Text style={[styles.pacIconBtnTexto, !l.boleto_url && styles.pacIconBtnTextoDesativado]}>Boleto</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.pacIconBtn, !l.nfs_url && styles.pacIconBtnDesativado]}
                    disabled={!l.nfs_url}
                    onPress={() => onAbrirLink(l.nfs_url)}
                  >
                    <Text style={[styles.pacIconBtnTexto, !l.nfs_url && styles.pacIconBtnTextoDesativado]}>NFS-e</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.pacIconBtn, !l.tem_pix && styles.pacIconBtnDesativado]}
                    disabled={!l.tem_pix || buscandoPix}
                    onPress={() => onVerPix(l.id)}
                  >
                    <Text style={[styles.pacIconBtnTexto, !l.tem_pix && styles.pacIconBtnTextoDesativado]}>Pix</Text>
                  </Pressable>
                </View>
              </View>
            ))}
        </View>

        <View style={styles.detalheCard}>
          <View style={styles.pacienteSelecionadoLinha}>
            <Text style={styles.financeiroTitulo}>Meus Dados</Text>
            {!editandoCadastro && !carregandoCadastro && (
              <Pressable onPress={onAbrirEdicaoCadastro}>
                <Text style={styles.linkTexto}>Editar</Text>
              </Pressable>
            )}
          </View>

          <View style={styles.pacAvisoDestaque}>
            <Text style={styles.pacAvisoDestaqueTexto}>
              Por aqui você só altera os dados básicos abaixo. Endereço, foto e dados do responsável
              financeiro, por enquanto, só podem ser alterados direto no Portal do Paciente (pelo navegador).
            </Text>
          </View>

          {!!pendenteCadastro && (
            <View style={styles.pacAvisoPendente}>
              <Text style={styles.pacAvisoPendenteTexto}>
                Você já tem uma solicitação aguardando aprovação da clínica, enviada em{' '}
                {formatarDataBr(pendenteCadastro.dt_solicitacao)}.
              </Text>
            </View>
          )}

          {carregandoCadastro && <ActivityIndicator color="#16C7B7" style={{ marginTop: 10 }} />}
          {!carregandoCadastro && !!erroCadastro && <Text style={styles.erro}>{erroCadastro}</Text>}

          {!carregandoCadastro && !erroCadastro && !editandoCadastro && cadastro && (
            <>
              <LinhaDetalhe label="Nome" valor={cadastro.nome || '-'} />
              <LinhaDetalhe label="CPF" valor={cadastro.documento || '-'} />
              <LinhaDetalhe label="RG" valor={cadastro.rg || '-'} />
              <LinhaDetalhe
                label="Data de nascimento"
                valor={cadastro.dt_nascimento ? formatarDataBr(cadastro.dt_nascimento) : '-'}
              />
              <LinhaDetalhe label="Telefone" valor={cadastro.telefone || '-'} />
              <LinhaDetalhe
                label="Sexo"
                valor={cadastro.sexo === 'M' ? 'Masculino' : cadastro.sexo === 'F' ? 'Feminino' : '-'}
              />
              <LinhaDetalhe label="Profissão" valor={cadastro.profissao || '-'} />
            </>
          )}

          {editandoCadastro && (
            <View style={{ marginTop: 10 }}>
              <Text style={[styles.linhaDetalheLabel, { marginBottom: 6 }]}>Nome *</Text>
              <TextInput style={styles.input} value={formNome} onChangeText={setFormNome} placeholder="Nome completo" />

              <Text style={[styles.linhaDetalheLabel, { marginBottom: 6 }]}>CPF</Text>
              <TextInput
                style={styles.input}
                value={formDocumento}
                onChangeText={setFormDocumento}
                placeholder="Somente números"
                keyboardType="numeric"
              />

              <Text style={[styles.linhaDetalheLabel, { marginBottom: 6 }]}>RG</Text>
              <TextInput style={styles.input} value={formRg} onChangeText={setFormRg} />

              <Text style={[styles.linhaDetalheLabel, { marginBottom: 6 }]}>Data de nascimento</Text>
              <Pressable style={styles.campoEditavel} onPress={() => setPickerCadastroAberto(true)}>
                <Text style={styles.campoEditavelTexto}>
                  {formDtNascimento ? formDtNascimento.toLocaleDateString('pt-BR') : 'Toque para escolher'}
                </Text>
              </Pressable>
              {pickerCadastroAberto && (
                <DateTimePicker
                  value={formDtNascimento || new Date(2000, 0, 1)}
                  mode="date"
                  display="default"
                  onChange={(_e, d) => {
                    setPickerCadastroAberto(false);
                    if (d) setFormDtNascimento(d);
                  }}
                />
              )}

              <Text style={[styles.linhaDetalheLabel, { marginTop: 10, marginBottom: 6 }]}>Telefone *</Text>
              <TextInput
                style={styles.input}
                value={formTelefone}
                onChangeText={setFormTelefone}
                placeholder="(99) 9 9999-9999"
                keyboardType="phone-pad"
              />

              <Text style={[styles.linhaDetalheLabel, { marginBottom: 6 }]}>Sexo</Text>
              <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
                {(['M', 'F'] as const).map((opcao) => (
                  <Pressable
                    key={opcao}
                    style={[styles.agendaChip, formSexo === opcao && styles.agendaChipSelecionado]}
                    onPress={() => setFormSexo(opcao)}
                  >
                    <Text style={[styles.agendaChipTexto, formSexo === opcao && styles.agendaChipTextoSelecionado]}>
                      {opcao === 'M' ? 'Masculino' : 'Feminino'}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={[styles.linhaDetalheLabel, { marginBottom: 6 }]}>Profissão</Text>
              <TextInput style={styles.input} value={formProfissao} onChangeText={setFormProfissao} />

              <Pressable style={styles.botao} onPress={onSalvarCadastro} disabled={salvandoCadastro}>
                {salvandoCadastro ? <ActivityIndicator color="#fff" /> : <Text style={styles.botaoTexto}>Enviar para aprovação</Text>}
              </Pressable>
              <Pressable style={[styles.botao, styles.botaoCancelar]} onPress={() => setEditandoCadastro(false)} disabled={salvandoCadastro}>
                <Text style={styles.botaoTexto}>Cancelar</Text>
              </Pressable>
            </View>
          )}
        </View>

        <View style={styles.detalheCard}>
          <View style={styles.pacienteSelecionadoLinha}>
            <Text style={styles.financeiroTitulo}>Senha de acesso</Text>
            {!alterandoSenha && (
              <Pressable onPress={() => setAlterandoSenha(true)}>
                <Text style={styles.linkTexto}>Alterar senha</Text>
              </Pressable>
            )}
          </View>

          {alterandoSenha && (
            <>
              <Text style={[styles.linhaDetalheLabel, { marginTop: 10, marginBottom: 6 }]}>Nova senha</Text>
              <View style={styles.inputSenhaLinha}>
                <TextInput
                  style={styles.inputSenhaCampo}
                  secureTextEntry={!mostrarSenha}
                  value={novaSenha}
                  onChangeText={setNovaSenha}
                />
                <Pressable style={styles.botaoOlho} onPress={() => setMostrarSenha((v) => !v)}>
                  <Text style={styles.botaoOlhoTexto}>{mostrarSenha ? '🙈' : '👁️'}</Text>
                </Pressable>
              </View>

              <Text style={[styles.linhaDetalheLabel, { marginBottom: 6 }]}>Confirmar nova senha</Text>
              <TextInput
                style={styles.input}
                secureTextEntry={!mostrarSenha}
                value={confSenha}
                onChangeText={setConfSenha}
              />

              <Pressable style={styles.botao} onPress={onSalvarSenha} disabled={salvandoSenha}>
                {salvandoSenha ? <ActivityIndicator color="#fff" /> : <Text style={styles.botaoTexto}>Salvar nova senha</Text>}
              </Pressable>
              <Pressable
                style={[styles.botao, styles.botaoCancelar]}
                onPress={() => {
                  setAlterandoSenha(false);
                  setNovaSenha('');
                  setConfSenha('');
                }}
                disabled={salvandoSenha}
              >
                <Text style={styles.botaoTexto}>Cancelar</Text>
              </Pressable>
            </>
          )}
        </View>
      </ScrollView>

      <Modal visible={!!pixAberto} transparent animationType="fade" onRequestClose={() => setPixAberto(null)}>
        <View style={styles.pacModalFundo}>
          <View style={styles.pacModalCaixa}>
            <Text style={styles.financeiroTitulo}>Pix para pagamento</Text>
            {pixAberto && (
              <>
                <Text style={[styles.linhaDetalheLabel, { marginTop: 8 }]}>{pixAberto.info_msg}</Text>
                <Text style={[styles.pacHeroValor, { marginTop: 10 }]}>{formatarMoeda(pixAberto.valor)}</Text>
                <Text style={[styles.linhaDetalheLabel, { marginTop: 10, marginBottom: 4 }]}>
                  Copie o código abaixo (toque e segure pra selecionar) e cole no Pix Copia e Cola do seu banco:
                </Text>
                <Text selectable style={styles.pacPixCodigo}>
                  {pixAberto.payload}
                </Text>
              </>
            )}
            <Pressable style={styles.botao} onPress={() => setPixAberto(null)}>
              <Text style={styles.botaoTexto}>Fechar</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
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
  abasLoginLinha: {
    flexDirection: 'row',
    backgroundColor: '#E6ECEE',
    borderRadius: 10,
    padding: 4,
    marginTop: 18,
    marginBottom: 6,
  },
  abaLogin: { flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  abaLoginAtiva: { backgroundColor: '#fff' },
  abaLoginTexto: { fontSize: 14, color: '#7A9296', fontWeight: '600' },
  abaLoginTextoAtivo: { color: '#0C2A30' },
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
  linkTexto: { color: '#16C7B7', fontWeight: '700', fontSize: 14 },
  resultadoPacienteItem: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F3',
  },
  resultadoPacienteNome: { fontSize: 15, fontWeight: '600', color: '#0C2A30' },
  resultadoPacienteDetalhe: { fontSize: 12.5, color: '#7A9296', marginTop: 2 },
  pacienteSelecionadoLinha: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  agendaChip: {
    borderWidth: 1,
    borderColor: '#E1E8EA',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: '#fff',
  },
  agendaChipSelecionado: { borderColor: '#16C7B7', backgroundColor: '#E6FAF7' },
  agendaChipTexto: { fontSize: 14, color: '#0C2A30', textAlign: 'center' },
  agendaChipTextoSelecionado: { color: '#0E8C7F', fontWeight: '700' },
  botaoTexto: { color: '#fff', fontSize: 16, fontWeight: '600' },
  erro: { color: '#D64545', fontSize: 13, marginBottom: 8 },
  erroLista: { paddingHorizontal: 20, marginTop: 8 },

  pacHeroAtrasado: {
    backgroundColor: '#FEE2E2',
    borderLeftWidth: 4,
    borderLeftColor: '#DC2626',
    borderRadius: 10,
    padding: 14,
    marginBottom: 14,
  },
  pacHeroAVencer: {
    backgroundColor: '#FEF3C7',
    borderLeftWidth: 4,
    borderLeftColor: '#D97706',
    borderRadius: 10,
    padding: 14,
    marginBottom: 14,
  },
  // Fase 5 (04/12/2026): aviso em destaque de que o formulário completo
  // (endereço/foto/responsável financeiro) continua só no Portal web --
  // pedido explícito do usuário, pra não parecer que o app esconde campo.
  pacAvisoDestaque: {
    backgroundColor: '#E6F0FF',
    borderLeftWidth: 4,
    borderLeftColor: '#2563EB',
    borderRadius: 10,
    padding: 12,
    marginTop: 10,
    marginBottom: 10,
  },
  pacAvisoDestaqueTexto: { fontSize: 13, color: '#1E3A5F', lineHeight: 18 },
  pacAvisoPendente: {
    backgroundColor: '#FEF3C7',
    borderLeftWidth: 4,
    borderLeftColor: '#D97706',
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  pacAvisoPendenteTexto: { fontSize: 13, color: '#7A4D06', lineHeight: 18 },
  pacHeroTitulo: { fontSize: 15, fontWeight: '700', color: '#0C2A30' },
  pacHeroDescricao: { fontSize: 13, color: '#4A5A5D', marginTop: 2 },
  pacHeroValor: { fontSize: 20, fontWeight: '700', color: '#0C2A30', marginTop: 6 },
  pacHeroBtn: { backgroundColor: '#0C2A30', borderRadius: 8, paddingVertical: 9, paddingHorizontal: 14 },
  pacHeroBtnSecundario: { backgroundColor: '#8b5cf6' },
  pacHeroBtnTexto: { color: '#fff', fontSize: 13, fontWeight: '600' },

  pacLancamentoItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F3',
    gap: 8,
  },
  pacBadgePago: { fontSize: 12, color: '#2FB380', fontWeight: '700', marginTop: 4 },
  pacBadgeAtrasado: { fontSize: 12, color: '#D64545', fontWeight: '700', marginTop: 4 },
  pacBadgeAberto: { fontSize: 12, color: '#D97706', fontWeight: '700', marginTop: 4 },
  pacIconBtn: {
    borderWidth: 1,
    borderColor: '#16C7B7',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  pacIconBtnDesativado: { borderColor: '#D9E1E3' },
  pacIconBtnTexto: { fontSize: 11.5, color: '#0E8C7F', fontWeight: '600' },
  pacIconBtnTextoDesativado: { color: '#9CA3AF' },

  pacModalFundo: { flex: 1, backgroundColor: 'rgba(12,42,48,0.55)', justifyContent: 'center', padding: 24 },
  pacModalCaixa: { backgroundColor: '#fff', borderRadius: 14, padding: 20 },
  pacPixCodigo: {
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    padding: 10,
    fontSize: 12,
    color: '#0C2A30',
  },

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
  navDataLinha: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 8,
  },
  navDataSeta: { paddingHorizontal: 10, paddingVertical: 6 },
  navDataSetaTexto: { fontSize: 22, color: '#16C7B7', fontWeight: '700' },
  navDataCentro: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E1E8EA',
  },
  navDataTexto: { fontSize: 14, fontWeight: '600', color: '#0C2A30', textTransform: 'capitalize' },
  botaoNovoAgendamento: {
    backgroundColor: '#16C7B7',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  botaoNovoAgendamentoTexto: { color: '#fff', fontWeight: '700', fontSize: 13 },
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
