import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';

// Fase 1 do app (03/12/2026): login do profissional + agenda do dia,
// consumindo a API nova do sistema (api.php, ver app/service/api/
// ApiAuthService.php no repositorio agendamulti). Sem navegacao ainda --
// 1 tela so, por enquanto, so pra validar a "fatia vertical" de ponta a
// ponta (login -> token -> agenda). Telas novas entram por fase, ver
// combinado com o usuario.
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

  // Ao abrir o app, tenta recuperar um token salvo de uma sessao anterior
  // (expo-secure-store -- guarda no cofre criptografado do aparelho, nao
  // num arquivo texto solto) antes de mostrar a tela de login.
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
      const resp = await fetch(`${API_URL}?acao=agenda_hoje`, {
        headers: { Authorization: `Bearer ${tokenAtual}` },
      });
      const dados = await resp.json();
      if (!dados.ok) {
        throw new Error(dados.erro || 'Não foi possível carregar a agenda.');
      }
      setAgenda(dados.agendamentos);
    } catch (e: any) {
      setErroAgenda(e.message || 'Erro de conexão.');
    } finally {
      setCarregandoAgenda(false);
    }
  }, []);

  useEffect(() => {
    if (token) {
      carregarAgendaHoje(token);
    }
  }, [token, carregarAgendaHoje]);

  async function onEntrar() {
    setErroLogin('');
    if (!login.trim() || !senha) {
      setErroLogin('Informe usuário e senha.');
      return;
    }
    setEntrando(true);
    try {
      const resp = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acao: 'login', login: login.trim(), senha }),
      });
      const dados = await resp.json();
      if (!dados.ok) {
        throw new Error(dados.erro || 'Não foi possível entrar.');
      }
      await SecureStore.setItemAsync(TOKEN_KEY, dados.token);
      setNome(dados.nome);
      setSenha('');
      setToken(dados.token);
    } catch (e: any) {
      setErroLogin(e.message || 'Erro de conexão.');
    } finally {
      setEntrando(false);
    }
  }

  async function onSair() {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    setToken(null);
    setAgenda([]);
    setLogin('');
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
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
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
            {entrando ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.botaoTexto}>Entrar</Text>
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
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
        refreshControl={
          <RefreshControl refreshing={carregandoAgenda} onRefresh={() => carregarAgendaHoje(token)} />
        }
        ListEmptyComponent={
          !carregandoAgenda ? (
            <Text style={styles.vazio}>Nenhum agendamento hoje.</Text>
          ) : undefined
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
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
          </View>
        )}
      />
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
});
