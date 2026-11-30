import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import type {
  Categoria,
  Complemento,
  FormaPagamento,
  ItemCarrinho,
  LojaInfo,
  Operador,
  Produto,
  SenhaConfig,
  Venda,
} from '@gtech/shared';
import { advanceSenhaAfterSale, saveSenhaConfig, setProximaSenha, applyDailyReset, isControleSenhaAtivo, senhaParaVenda } from '@gtech/shared';
import {
  CATEGORIAS_PADRAO,
  loadComplementos,
  loadLoja,
  loadVendas,
  OPERADORES_PADRAO,
  persistVenda,
  PRODUTOS_PADRAO,
  removeVenda,
  replaceVenda,
} from './data/defaults';
import { PrinterSettingsPanel, usePrinterState } from './components/PrinterPanel';
import { UpdateSettingsPanel } from './components/UpdatePanel';
import { SenhaSettingsPanel, useSenhaState } from './components/SenhaPanel';
import { ComplementoItemModal, gruposComplementoDoProduto } from './components/ComplementoItemModal';
import { EditVendaModal } from './components/EditVendaModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { BootSplash } from './components/BootSplash';
import { VendasResumoPanel } from './components/VendasResumoPanel';
import { PdvLoginPanel } from './components/PdvLoginPanel';
import {
  getPdvAuthSession,
  operadorFromAuthUser,
  resolveStoreIdForSession,
  signOutPdv,
} from './lib/pdvAuth';
import {
  fetchPdvBootstrap,
  fetchPdvVendas,
  formatPdvError,
  getConfiguredStoreId,
  isPdvCloudEnabled,
  normalizeStoreId,
  saveConfiguredStoreId,
  syncSenhaConfigRemote,
  updateSaleRemote,
  deleteSaleRemote,
  verifyOperadorPin,
} from './lib/pdvApi';
import {
  addPendingSale,
  countPendingSales,
  isOnline,
  getNetworkConnected,
  loadLatestSnapshot,
  loadSnapshotForBootstrap,
  clearPdvSession,
  loadOperadorPinCache,
  loadPdvSession,
  saveOperadorPin,
  savePdvSession,
  saveSnapshot,
  syncVendasDisplayFromServer,
  verifyOperadorPinLocal,
  setCloudReachable,
  subscribeConnectivity,
  startNetworkMonitoring,
  getConnectivityState,
  upsertPendingSale,
  isVendaPending,
  removePendingSale,
} from './lib/offlineStore';
import { syncPendingSales } from './lib/syncSales';
import { clearResumoUnlockSession } from './lib/pdvFaturamentoPin';
import { imprimirVenda } from './services/printService';
import { PrintScheduler } from './lib/printScheduler';
import { categoriaChipStyle, normalizeCategoriaCor, produtoCategoriaStyle } from './lib/categoriaUi';

type Tab = 'vendas' | 'resumo' | 'recibos' | 'senha' | 'impressora' | 'atualizar';
type EtapaVenda = 'pedido' | 'pagamento';

type ItemModalState = {
  produto: Produto;
  editItem?: ItemCarrinho;
};

function App() {
  const [storeId, setStoreId] = useState<string | null>(() =>
    isPdvCloudEnabled ? getConfiguredStoreId() : null,
  );
  const [needsAuthLogin, setNeedsAuthLogin] = useState(false);
  const [authChecking, setAuthChecking] = useState(isPdvCloudEnabled);
  const [bootLoading, setBootLoading] = useState(false);
  const [bootError, setBootError] = useState('');

  const [usuario, setUsuario] = useState<Operador | null>(null);
  const [operadores, setOperadores] = useState<Operador[]>(OPERADORES_PADRAO);
  const [produtos, setProdutos] = useState<Produto[]>(PRODUTOS_PADRAO);
  const [categorias, setCategorias] = useState<Categoria[]>(CATEGORIAS_PADRAO);
  const [complementos, setComplementos] = useState<Complemento[]>(() =>
    isPdvCloudEnabled ? [] : loadComplementos(),
  );
  const [loja, setLoja] = useState<LojaInfo>(loadLoja);
  const itemModalAbertoRef = useRef(false);
  const [itemModal, setItemModal] = useState<ItemModalState | null>(null);
  itemModalAbertoRef.current = itemModal !== null;
  const [vendaEditando, setVendaEditando] = useState<Venda | null>(null);
  const [vendaExcluir, setVendaExcluir] = useState<Venda | null>(null);

  const [tab, setTab] = useState<Tab>('vendas');
  const [pinOp, setPinOp] = useState<Operador | null>(null);
  const [pin, setPin] = useState('');
  const [erroLogin, setErroLogin] = useState('');
  const [pinChecking, setPinChecking] = useState(false);

  const { senhaConfig, setSenhaConfig, senhaAtual } = useSenhaState();
  const controleSenhaAtivo = isControleSenhaAtivo(senhaConfig);
  const { printerConfig, setPrinterConfig } = usePrinterState();

  const [categoriaId, setCategoriaId] = useState('todas');
  const [carrinho, setCarrinho] = useState<ItemCarrinho[]>([]);
  const [pedidoAberto, setPedidoAberto] = useState(false);
  const [pagamento, setPagamento] = useState<FormaPagamento>('PIX');
  const [valorRecebido, setValorRecebido] = useState('');
  const [vendas, setVendas] = useState<Venda[]>(() => loadVendas());
  const [ultimaVenda, setUltimaVenda] = useState<Venda | null>(null);
  const [printBusyId, setPrintBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [etapaVenda, setEtapaVenda] = useState<EtapaVenda>('pedido');
  const [pendingCount, setPendingCount] = useState(() =>
    isPdvCloudEnabled ? countPendingSales() : 0,
  );
  const [syncing, setSyncing] = useState(false);
  const [connectivity, setConnectivity] = useState(getConnectivityState);

  const senhaConfigRef = useRef(senhaConfig);
  senhaConfigRef.current = senhaConfig;
  const syncingRef = useRef(false);
  const storeIdRef = useRef(storeId);
  storeIdRef.current = storeId;
  const serverVendasRef = useRef<Venda[]>([]);

  const produtosFiltrados = useMemo(() => {
    return produtos.filter((p) => {
      if (!p.ativo) return false;
      if (categoriaId !== 'todas' && String(p.categoriaId) !== categoriaId) return false;
      return true;
    });
  }, [produtos, categoriaId]);

  const total = useMemo(() => carrinho.reduce((s, i) => s + i.subtotal, 0), [carrinho]);

  const corPorCategoriaId = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categorias) map.set(String(c.id), normalizeCategoriaCor(c.cor));
    return map;
  }, [categorias]);
  const troco = useMemo(() => {
    if (pagamento !== 'Dinheiro') return 0;
    return Math.max(0, (parseFloat(valorRecebido) || 0) - total);
  }, [pagamento, valorRecebido, total]);

  const notify = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(''), 2500);
  };

  const lojaRef = useRef(loja);
  lojaRef.current = loja;
  const printerConfigRef = useRef(printerConfig);
  printerConfigRef.current = printerConfig;

  const printSchedulerRef = useRef<PrintScheduler<Venda> | null>(null);
  if (!printSchedulerRef.current) {
    printSchedulerRef.current = new PrintScheduler(async (venda) => {
      setPrintBusyId(venda.id);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      try {
        await imprimirVenda(venda, lojaRef.current, printerConfigRef.current);
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Erro ao imprimir');
      } finally {
        setPrintBusyId(null);
      }
    });
  }

  const handleImprimirVenda = useCallback((venda: Venda, origem: 'auto' | 'manual' = 'manual') => {
    const scheduler = printSchedulerRef.current;
    if (!scheduler) return Promise.resolve();
    return origem === 'auto' ? scheduler.auto(venda) : scheduler.manual(venda);
  }, []);

  const pushSenhaConfig = useCallback(
    (c: SenhaConfig) => {
      setSenhaConfig(c);
      saveSenhaConfig(c);
      if (isPdvCloudEnabled && storeId && isOnline()) {
        void syncSenhaConfigRemote(storeId, c).catch((e) => {
          notify(e instanceof Error ? e.message : 'Erro ao sincronizar senha');
        });
      }
    },
    [setSenhaConfig, storeId],
  );

  const applyBootstrap = useCallback(
    (data: Awaited<ReturnType<typeof fetchPdvBootstrap>>, sid: string) => {
      setLoja(data.loja);
      setOperadores(data.operadores);
      if (!itemModalAbertoRef.current) {
        setCategorias(data.categorias);
        setComplementos(data.complementos);
        setProdutos(data.produtos);
      }
      setSenhaConfig(data.senhaConfig);
      saveSenhaConfig(data.senhaConfig);
      serverVendasRef.current = data.vendas;
      setVendas(syncVendasDisplayFromServer(data.vendas));
      setStoreId(sid);
      setPendingCount(countPendingSales());
    },
    [setSenhaConfig],
  );

  const refreshVendasFromCloud = useCallback(async (sid: string) => {
    if (!isPdvCloudEnabled || !isOnline()) return;
    try {
      const server = await fetchPdvVendas(sid);
      serverVendasRef.current = server;
      setVendas(syncVendasDisplayFromServer(server));
      setCloudReachable(true);
    } catch {
      setCloudReachable(false);
    }
  }, []);

  const runSync = useCallback(async (silent = false, sid?: string) => {
    const effectiveStoreId = sid ?? storeIdRef.current;
    if (!isPdvCloudEnabled || !effectiveStoreId || syncingRef.current) return;
    if (!getNetworkConnected()) {
      if (!silent) notify('Sem internet para sincronizar');
      return;
    }
    syncingRef.current = true;
    setSyncing(true);
    try {
      const result = await syncPendingSales(
        effectiveStoreId,
        applyDailyReset(senhaConfigRef.current),
      );
      setPendingCount(result.remaining);
      if (result.synced > 0 && !silent) {
        notify(
          result.remaining
            ? `${result.synced} venda(s) enviada(s). ${result.remaining} pendente(s).`
            : `${result.synced} venda(s) sincronizada(s)!`,
        );
      } else if (result.failed > 0 && !silent) {
        const errMsg = result.lastError ?? 'Falha ao sincronizar';
        notify(errMsg);
        const low = errMsg.toLowerCase();
        if (
          low.includes('login') ||
          low.includes('jwt') ||
          low.includes('sessão') ||
          low.includes('session') ||
          low.includes('permissão')
        ) {
          setCloudReachable(false);
          if (low.includes('login') || low.includes('jwt') || low.includes('faça login')) {
            setNeedsAuthLogin(true);
          }
        }
      }
      if (result.synced > 0) setCloudReachable(true);
      await refreshVendasFromCloud(effectiveStoreId);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [refreshVendasFromCloud]);

  const loadFromCache = useCallback(
    (sid?: string | null) => {
      const snap = loadSnapshotForBootstrap(sid ?? null);
      if (!snap) {
        setBootError('Sem dados no tablet. Conecte à internet uma vez para baixar a loja.');
        return false;
      }
      const resolved = normalizeStoreId(snap.storeId) ?? snap.storeId;
      saveConfiguredStoreId(resolved);
      applyBootstrap(snap.bootstrap, resolved);
      setBootError('');
      return true;
    },
    [applyBootstrap],
  );

  const loadCloud = useCallback(
    async (sid: string, options?: { background?: boolean }) => {
      const normalized = normalizeStoreId(sid);
      if (!normalized) {
        setBootError('ID da loja inválido. Copie o UUID completo no dashboard → Loja.');
        setBootLoading(false);
        return;
      }

      const background = options?.background;
      if (!background) {
        setBootLoading(true);
      }
      setBootError('');
      try {
        saveConfiguredStoreId(normalized);
        const data = await fetchPdvBootstrap(normalized);
        saveSnapshot(normalized, data);
        applyBootstrap(data, normalized);
        setCloudReachable(true);
        void runSync(true, normalized);
      } catch (e) {
        if (loadFromCache(normalized)) {
          setCloudReachable(false);
          if (!background) notify('Modo offline — usando dados salvos no tablet');
        } else {
          setCloudReachable(false);
          setBootError(formatPdvError(e));
        }
      } finally {
        if (!background) setBootLoading(false);
      }
    },
    [applyBootstrap, loadFromCache, runSync],
  );

  const loadCloudRef = useRef(loadCloud);
  loadCloudRef.current = loadCloud;
  const runSyncRef = useRef(runSync);
  runSyncRef.current = runSync;

  const startCloudSession = useCallback(async () => {
    if (!isPdvCloudEnabled) return;
    setBootError('');
    try {
      const session = await getPdvAuthSession();
      if (!session?.user) {
        setNeedsAuthLogin(true);
        clearResumoUnlockSession();
        setUsuario(null);
        return;
      }
      setNeedsAuthLogin(false);
      setUsuario(operadorFromAuthUser(session.user));

      let sid = getConfiguredStoreId();
      if (isOnline()) {
        sid = (await resolveStoreIdForSession({ refreshFromServer: true })) ?? sid;
      }
      if (!sid) {
        const snap = loadLatestSnapshot();
        sid = snap ? normalizeStoreId(snap.storeId) : null;
      }
      if (!sid) {
        setBootError('Conta sem loja vinculada. Cadastre-se no dashboard com o mesmo e-mail.');
        return;
      }
      saveConfiguredStoreId(sid);

      if (getNetworkConnected()) {
        await loadCloudRef.current(sid);
      } else if (loadFromCache(sid)) {
        setCloudReachable(false);
        notify('Modo offline — vendas serão sincronizadas quando a internet voltar.');
      } else {
        setBootError('Sem internet e sem dados locais. Abra o app uma vez com Wi‑Fi/4G para baixar a loja.');
        return;
      }
    } catch (e) {
      const sid = getConfiguredStoreId();
      if (sid && loadFromCache(sid)) {
        const session = await getPdvAuthSession();
        if (session?.user) {
          setUsuario(operadorFromAuthUser(session.user));
          setNeedsAuthLogin(false);
          setBootError('');
          setCloudReachable(false);
          notify('Modo offline — usando dados salvos no tablet');
          return;
        }
      }
      setBootError(formatPdvError(e));
      const msg = String(formatPdvError(e)).toLowerCase();
      if (msg.includes('jwt') || msg.includes('session') || msg.includes('auth')) {
        setNeedsAuthLogin(true);
      }
    }
  }, [loadFromCache, notify]);

  const startCloudSessionRef = useRef(startCloudSession);
  startCloudSessionRef.current = startCloudSession;
  const bootstrappedRef = useRef(false);

  useEffect(() => {
    void startNetworkMonitoring();
    return subscribeConnectivity(() => setConnectivity(getConnectivityState()));
  }, []);

  useEffect(() => {
    if (!isPdvCloudEnabled || bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    void startCloudSessionRef.current().finally(() => setAuthChecking(false));
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (!authChecking) {
      void SplashScreen.hide({ fadeOutDuration: 150 });
    }
  }, [authChecking]);

  useEffect(() => {
    if (needsAuthLogin || authChecking || bootLoading) return;
    if (isPdvCloudEnabled) return;
    const session = loadPdvSession();
    if (!session) return;
    const op = operadores.find((o) => o.id === session.operadorId);
    if (op) setUsuario(op);
  }, [needsAuthLogin, authChecking, bootLoading, operadores]);

  useEffect(() => {
    if (!isPdvCloudEnabled) return;
    const syncWhenPossible = () => {
      const sid = storeIdRef.current ?? getConfiguredStoreId();
      if (!sid || !getNetworkConnected()) return;
      void loadCloudRef.current(sid, { background: true }).then(() => runSyncRef.current(true, sid));
    };
    window.addEventListener('online', syncWhenPossible);
    const interval = window.setInterval(() => {
      if (countPendingSales() > 0) syncWhenPossible();
    }, 45_000);
    return () => {
      window.removeEventListener('online', syncWhenPossible);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if ((tab !== 'recibos' && tab !== 'resumo') || !isPdvCloudEnabled || !storeId) return;
    const pull = () => {
      if (!isOnline()) return;
      void refreshVendasFromCloud(storeId);
    };
    pull();
    const id = window.setInterval(pull, 30_000);
    return () => window.clearInterval(id);
  }, [tab, storeId, refreshVendasFromCloud]);

  const newCarrinhoItemId = () => (isPdvCloudEnabled ? crypto.randomUUID() : String(Date.now() + Math.random()));

  const confirmItemAoCarrinho = (item: ItemCarrinho) => {
    const editando = Boolean(itemModal?.editItem);
    setCarrinho((c) => {
      const idx = c.findIndex((i) => i.carrinhoItemId === item.carrinhoItemId);
      if (idx >= 0) {
        const next = [...c];
        next[idx] = item;
        return next;
      }
      return [...c, item];
    });
    notify(editando ? 'Item atualizado' : `${item.quantidade}x ${item.nome} adicionado`);
    setItemModal(null);
  };

  const abrirEdicaoItemCarrinho = (item: ItemCarrinho) => {
    const prod = produtos.find((p) => String(p.id) === String(item.produtoId));
    if (!prod) {
      notify('Produto não encontrado no cardápio');
      return;
    }
    setItemModal({ produto: prod, editItem: item });
  };

  const handleProdutoClick = (prod: Produto) => {
    const grupos = gruposComplementoDoProduto(prod, complementos);
    if (grupos.length === 0) {
      confirmItemAoCarrinho({
        carrinhoItemId: newCarrinhoItemId(),
        produtoId: prod.id,
        nome: prod.nome,
        precoBase: prod.preco,
        precoUnitario: prod.preco,
        quantidade: 1,
        subtotal: prod.preco,
        opcoes: [],
        observacao: '',
      });
      return;
    }
    setItemModal({ produto: prod });
  };

  const irParaPagamento = useCallback(() => {
    setPagamento('PIX');
    setValorRecebido('');
    setPedidoAberto(false);
    setEtapaVenda('pagamento');
  }, []);

  const qtdItensCarrinho = useMemo(
    () => carrinho.reduce((s, i) => s + (i.quantidade || 1), 0),
    [carrinho],
  );

  const avancarSenhaPosVenda = useCallback(() => {
    setSenhaConfig((prev) => {
      const next = advanceSenhaAfterSale(prev);
      saveSenhaConfig(next);
      if (isPdvCloudEnabled && storeId && isOnline()) {
        void syncSenhaConfigRemote(storeId, next).catch(() => {
          /* senha vai na fila junto com vendas ao sincronizar */
        });
      }
      return next;
    });
  }, [setSenhaConfig, storeId]);

  const finalizar = async (opts?: { valorRecebidoDinheiro?: number }) => {
    if (!carrinho.length || !usuario) return;
    const recebidoDinheiro =
      opts?.valorRecebidoDinheiro ?? (parseFloat(valorRecebido) || 0);
    if (pagamento === 'Dinheiro' && recebidoDinheiro < total) {
      notify('Valor recebido insuficiente');
      return;
    }

    const senha = senhaParaVenda(applyDailyReset(senhaConfig));
    const agora = new Date();
    const trocoVenda =
      pagamento === 'Dinheiro' ? Math.max(0, recebidoDinheiro - total) : 0;
    const venda: Venda = {
      id: isPdvCloudEnabled ? crypto.randomUUID() : String(Date.now()),
      timestamp: Date.now(),
      senha,
      comanda: senha,
      cliente: 'Cliente Balcão',
      data: agora.toLocaleDateString('pt-BR'),
      hora: agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      pagamento,
      valorRecebido: pagamento === 'Dinheiro' ? recebidoDinheiro : total,
      troco: trocoVenda,
      itens: [...carrinho],
      total,
      operadorId:
        isPdvCloudEnabled && operadores.some((o) => o.id === usuario.id) ? usuario.id : '',
      operadorNome: usuario.nome,
    };

    const senhaPosVenda = advanceSenhaAfterSale(applyDailyReset(senhaConfig));

    if (isPdvCloudEnabled && storeId) {
      addPendingSale(venda);
      setVendas(syncVendasDisplayFromServer(serverVendasRef.current));
      setPendingCount(countPendingSales());
      if (!getNetworkConnected()) {
        notify('Venda salva offline. Envia quando a internet voltar.');
      } else {
        // Nuvem em segundo plano — cupom não espera Supabase (evita atraso após inatividade).
        void syncPendingSales(storeId, senhaPosVenda)
          .then(async (result) => {
            setPendingCount(result.remaining);
            await refreshVendasFromCloud(storeId);
          })
          .catch(() => {
            setCloudReachable(false);
          });
      }
    } else {
      setVendas(persistVenda(venda));
    }

    avancarSenhaPosVenda();

    setUltimaVenda(venda);
    setCarrinho([]);
    setValorRecebido('');
    setPagamento('PIX');
    setEtapaVenda('pedido');
    if (!isPdvCloudEnabled || isOnline()) {
      notify(senha ? `Venda #${senha} registrada` : 'Venda registrada');
    }

    if (printerConfig.imprimirAutomatico) {
      void handleImprimirVenda(venda, 'auto');
    }
  };

  const salvarVendaEditada = async (updated: Venda, reprint: boolean) => {
    if (isPdvCloudEnabled && storeId) {
      const pending = isVendaPending(updated.id);
      if (!getNetworkConnected()) {
        if (!pending) {
          notify('Conecte à internet para editar recibo já enviado.');
          return;
        }
        upsertPendingSale(updated);
        setVendas(syncVendasDisplayFromServer(serverVendasRef.current));
        setPendingCount(countPendingSales());
        notify('Alteração salva offline (venda ainda não enviada).');
      } else if (pending) {
        upsertPendingSale(updated);
        setVendas(syncVendasDisplayFromServer(serverVendasRef.current));
        setPendingCount(countPendingSales());
        const result = await syncPendingSales(storeId, applyDailyReset(senhaConfig));
        setPendingCount(result.remaining);
        await refreshVendasFromCloud(storeId);
        notify('Recibo atualizado');
      } else {
        try {
          await updateSaleRemote(storeId, updated);
          removePendingSale(updated.id);
          await refreshVendasFromCloud(storeId);
          notify('Recibo atualizado');
        } catch (e) {
          notify(formatPdvError(e));
          return;
        }
      }
    } else {
      setVendas(replaceVenda(updated));
      notify('Recibo atualizado');
    }
    setVendaEditando(null);
    if (reprint) {
      await handleImprimirVenda(updated);
    }
  };

  const confirmarExcluirVenda = async () => {
    const v = vendaExcluir;
    if (!v) return;
    setVendaExcluir(null);
    if (isPdvCloudEnabled && storeId) {
      const pending = isVendaPending(v.id);
      if (!getNetworkConnected() && !pending) {
        notify('Conecte à internet para excluir recibo já enviado.');
        return;
      }
      if (pending) {
        removePendingSale(v.id);
        setVendas(syncVendasDisplayFromServer(serverVendasRef.current));
        setPendingCount(countPendingSales());
        notify('Recibo removido');
        return;
      }
      if (!getNetworkConnected()) {
        notify('Sem internet para excluir no servidor.');
        return;
      }
      try {
        await deleteSaleRemote(storeId, v.id);
        removePendingSale(v.id);
        await refreshVendasFromCloud(storeId);
        notify('Recibo excluído');
      } catch (e) {
        notify(formatPdvError(e));
      }
    } else {
      setVendas(removeVenda(v.id));
      notify('Recibo excluído');
    }
  };

  const finishLogin = (op: Operador, pinCode: string, saveForTablet: boolean) => {
    if (saveForTablet) {
      saveOperadorPin(op.id, pinCode);
      const sid = storeId ?? getConfiguredStoreId();
      if (sid) savePdvSession(sid, op.id);
      notify('PIN salvo — próxima vez entra direto neste tablet');
    }
    setUsuario(op);
    clearResumoUnlockSession();
    setPinOp(null);
    setPin('');
    setErroLogin('');
  };

  const submitPin = (pinCode: string, saveForTablet: boolean) => {
    if (!pinOp || pinCode.length !== 4 || pinChecking) return;
    if (isPdvCloudEnabled && storeId) {
      setPinChecking(true);
      if (isOnline()) {
        void verifyOperadorPin(storeId, pinOp.id, pinCode)
          .then((op) => finishLogin(op, pinCode, saveForTablet))
          .catch((e) => {
            setErroLogin(formatPdvError(e).includes('PIN') ? 'PIN incorreto' : formatPdvError(e));
            setPin('');
          })
          .finally(() => setPinChecking(false));
      } else if (verifyOperadorPinLocal(pinOp.id, pinCode)) {
        finishLogin({ ...pinOp, pin: pinCode }, pinCode, saveForTablet);
        setPinChecking(false);
      } else {
        setErroLogin(
          loadOperadorPinCache()[pinOp.id]
            ? 'PIN incorreto'
            : saveForTablet
              ? 'Conecte à internet uma vez para validar e salvar o PIN.'
              : 'Offline: use Salvar PIN após login com internet, ou PIN já salvo.',
        );
        setPin('');
        setPinChecking(false);
      }
      return;
    }
    if (pinOp.pin === pinCode) {
      if (saveForTablet) notify('PIN salvo neste tablet');
      clearResumoUnlockSession();
      setUsuario(pinOp);
      setPinOp(null);
      setPin('');
      setErroLogin('');
    } else {
      setErroLogin('PIN incorreto');
      setPin('');
    }
  };

  const pressPin = (n: string) => {
    if (!pinOp || pin.length >= 4 || pinChecking) return;
    setPin((p) => p + n);
  };

  const entrarComPin = () => {
    if (pin.length !== 4) {
      setErroLogin('Digite os 4 dígitos do PIN');
      return;
    }
    submitPin(pin, false);
  };

  const salvarPinEEntrar = () => {
    if (pin.length !== 4) {
      setErroLogin('Digite os 4 dígitos do PIN');
      return;
    }
    submitPin(pin, true);
  };

  if (isPdvCloudEnabled && authChecking) {
    return <BootSplash message="Iniciando Gtech Pay…" />;
  }

  if (isPdvCloudEnabled && needsAuthLogin) {
    return (
      <PdvLoginPanel
        error={bootError || undefined}
        loading={bootLoading}
        onSuccess={() => {
          setAuthChecking(true);
          void startCloudSession().finally(() => setAuthChecking(false));
        }}
      />
    );
  }

  if (bootLoading) {
    return <BootSplash message="Carregando dados da loja…" />;
  }

  if (bootError && isPdvCloudEnabled) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-slate-950">
        <div className="max-w-md text-center space-y-3">
          <p className="text-red-400 font-bold text-sm">{bootError}</p>
          {getConfiguredStoreId() && (
            <button
              type="button"
              onClick={() => {
                if (loadFromCache(getConfiguredStoreId())) {
                  void getPdvAuthSession().then((session) => {
                    if (session?.user) {
                      setUsuario(operadorFromAuthUser(session.user));
                      setNeedsAuthLogin(false);
                    }
                  });
                }
              }}
              className="px-4 py-2 bg-indigo-600 rounded-xl text-xs font-bold"
            >
              Usar dados salvos (offline)
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void signOutPdv();
              setNeedsAuthLogin(true);
              setBootError('');
              clearResumoUnlockSession();
              setUsuario(null);
            }}
            className="px-4 py-2 bg-slate-800 rounded-xl text-xs font-bold"
          >
            Sair e entrar de novo
          </button>
        </div>
      </div>
    );
  }

  if (!usuario) {
    if (isPdvCloudEnabled) {
      return <BootSplash message="Preparando o PDV…" />;
    }
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-slate-950">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4">
          <div className="text-center">
            <p className="text-indigo-400 text-sm font-black uppercase">Gtech PDV</p>
            <h1 className="font-black text-xl uppercase">{loja.nome}</h1>
            {isPdvCloudEnabled && (
              <p className="text-xs text-emerald-400 font-bold mt-1">Conectado à nuvem</p>
            )}
          </div>
          {erroLogin && <p className="text-red-400 text-xs text-center font-bold">{erroLogin}</p>}
          {!pinOp ? (
            <div className="space-y-2">
              {operadores.map((op) => (
                <button
                  key={op.id}
                  type="button"
                  onClick={() => {
                    setPinOp(op);
                    setErroLogin('');
                  }}
                  className="w-full flex items-center gap-3 p-3 rounded-2xl bg-slate-800 border border-slate-700"
                >
                  <span
                    className="w-10 h-10 rounded-xl font-black text-xs flex items-center justify-center text-white"
                    style={{ backgroundColor: op.cor }}
                  >
                    {op.iniciais}
                  </span>
                  <span className="font-bold text-sm">{op.nome}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-center text-sm font-bold">{pinOp.nome}</p>
              <p className="text-center text-xs font-bold uppercase text-slate-500 tracking-wide">Digite seu PIN</p>
              <div className="flex justify-center gap-2.5 py-1" aria-label={`PIN ${pin.length} de 4 dígitos`}>
                {[0, 1, 2, 3].map((i) => {
                  const filled = pin.length > i;
                  return (
                    <div
                      key={i}
                      className={`w-12 h-14 rounded-xl border-2 flex items-center justify-center transition-all ${
                        filled
                          ? 'border-indigo-500 bg-indigo-500/25 shadow-[0_0_12px_rgba(99,102,241,0.35)]'
                          : 'border-slate-600 bg-slate-950'
                      }`}
                    >
                      <span
                        className={`text-3xl font-black leading-none ${
                          filled ? 'text-indigo-300' : 'text-slate-700'
                        }`}
                      >
                        {filled ? '•' : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
              {pinChecking && (
                <p className="text-center text-xs font-bold text-indigo-400 animate-pulse">Verificando PIN…</p>
              )}
              <div className={`grid grid-cols-3 gap-2 ${pinChecking ? 'opacity-50 pointer-events-none' : ''}`}>
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      if (k === 'C') setPin('');
                      else if (k === '⌫') setPin((p) => p.slice(0, -1));
                      else pressPin(k);
                    }}
                    className="py-3 bg-slate-800 rounded-xl font-black border border-slate-700"
                  >
                    {k}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={pin.length !== 4 || pinChecking}
                  onClick={entrarComPin}
                  className="py-3 rounded-2xl bg-indigo-600 disabled:bg-slate-800 disabled:text-slate-500 font-black text-xs uppercase border border-indigo-500/50 disabled:border-slate-700"
                >
                  Entrar
                </button>
                <button
                  type="button"
                  disabled={pin.length !== 4 || pinChecking}
                  onClick={salvarPinEEntrar}
                  className="py-3 rounded-2xl bg-emerald-600 disabled:bg-slate-800 disabled:text-slate-500 font-black text-xs uppercase leading-tight border border-emerald-500/50 disabled:border-slate-700"
                >
                  Salvar PIN
                </button>
              </div>
              <p className="text-xs text-center text-slate-500 leading-snug">
                <strong className="text-slate-400">Salvar PIN</strong> mantém você logado ao reabrir o app (valide uma vez com internet).
              </p>
              <button type="button" onClick={() => setPinOp(null)} className="text-xs text-indigo-400 w-full">
                Voltar
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="pdv-app-shell flex flex-col bg-slate-950 h-full min-h-0">
      {toast && (
        <div className="fixed top-[max(0.75rem,env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 z-50 bg-slate-800 border border-slate-600 px-4 py-2 rounded-xl text-xs font-bold">
          {toast}
        </div>
      )}

      <header className="shrink-0 flex flex-wrap gap-2 items-center justify-between p-2 border-b border-slate-800 bg-slate-900">
        <div>
          <p className="text-xs text-cyan-400/90 font-black uppercase tracking-wider">Gtech Pay</p>
          <p className="text-xs font-bold truncate max-w-[200px]">{usuario.nome}</p>
        </div>
        <nav className="flex flex-wrap gap-1">
          {(
            [
              ['vendas', 'Vendas'],
              ['resumo', 'Resumo'],
              ['recibos', 'Recibos'],
              ['senha', 'Senha'],
              ['impressora', 'Impressora'],
              ['atualizar', 'Atualizar'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (id !== 'vendas') setEtapaVenda('pedido');
                setTab(id);
              }}
              className={`px-2.5 py-1.5 rounded-xl text-sm font-bold border ${
                tab === id ? 'bg-indigo-600 border-indigo-500' : 'bg-slate-800 border-slate-700'
              }`}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setEtapaVenda('pedido');
              clearPdvSession();
              clearResumoUnlockSession();
              setUsuario(null);
              if (isPdvCloudEnabled) {
                void signOutPdv();
                setNeedsAuthLogin(true);
              }
            }}
            className="px-2.5 py-1.5 rounded-xl text-sm font-bold border border-red-500/40 text-red-400"
          >
            Sair
          </button>
        </nav>
      </header>

      {isPdvCloudEnabled && storeId && (
        <div className="shrink-0 px-2 py-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/80 text-xs">
          <span
            className={`font-bold leading-snug ${
              connectivity.network && connectivity.cloud ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {!connectivity.network
              ? pendingCount > 0
                ? `Sem internet — ${pendingCount} venda(s) guardada(s) no tablet`
                : 'Sem internet — vendas ficam no tablet até reconectar'
              : !connectivity.cloud
                ? pendingCount > 0
                  ? `Offline / rede instável — ${pendingCount} venda(s) aguardando envio`
                  : 'Offline — usando catálogo salvo no tablet'
                : pendingCount > 0
                  ? `Online — ${pendingCount} venda(s) para enviar ao dashboard`
                  : 'Online — sincronizado com o dashboard'}
          </span>
          {pendingCount > 0 && (
            <button
              type="button"
              disabled={syncing || !connectivity.network || !isOnline()}
              onClick={() => void runSync()}
              className="px-2.5 py-1 rounded-lg bg-indigo-600 disabled:bg-slate-700 font-bold"
            >
              {syncing ? 'Enviando…' : `Sincronizar (${pendingCount})`}
            </button>
          )}
        </div>
      )}

      {tab === 'senha' && (
        <div className="flex-1 min-h-0 overflow-y-auto custom-scroll">
          <SenhaSettingsPanel
            config={senhaConfig}
            onChange={(c) => pushSenhaConfig(c)}
          />
        </div>
      )}

      {tab === 'impressora' && (
        <div className="flex-1 min-h-0 overflow-y-auto custom-scroll">
          <PrinterSettingsPanel loja={loja} config={printerConfig} onChange={setPrinterConfig} />
        </div>
      )}

      {tab === 'atualizar' && (
        <div className="flex-1 min-h-0 overflow-y-auto custom-scroll">
          <UpdateSettingsPanel />
        </div>
      )}

      {tab === 'resumo' && (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <VendasResumoPanel vendas={vendas} produtos={produtos} categorias={categorias} />
        </div>
      )}

      {tab === 'recibos' && (
        <div className="flex-1 overflow-y-auto p-4 custom-scroll">
          {vendas.length === 0 ? (
            <p className="text-center text-slate-500 text-sm">Nenhuma venda ainda</p>
          ) : (
            <ul className="max-w-xl mx-auto space-y-2">
              {vendas.map((v) => (
                <li key={v.id} className="p-3 bg-slate-800 rounded-2xl border border-slate-700 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono font-black text-amber-400 text-lg">#{v.senha}</span>
                      <span className="text-sm text-slate-400 ml-2">
                        {v.data} {v.hora}
                      </span>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {v.itens.length} {v.itens.length === 1 ? 'item' : 'itens'} · {v.pagamento}
                      </p>
                    </div>
                    <span className="font-mono text-emerald-400 font-bold text-base shrink-0">
                      R$ {v.total.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setVendaEditando(v)}
                      className="flex-1 min-w-[5rem] py-2 px-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-xs font-bold"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => setVendaExcluir(v)}
                      className="flex-1 min-w-[5rem] py-2 px-2 rounded-xl border border-red-500/40 text-red-400 bg-red-500/10 text-xs font-bold"
                    >
                      Excluir
                    </button>
                    <button
                      type="button"
                      disabled={printBusyId === v.id}
                      onClick={() => void handleImprimirVenda(v, 'manual')}
                      className="flex-1 min-w-[5rem] py-2 px-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-xs font-bold"
                    >
                      {printBusyId === v.id ? 'Imprimindo…' : 'Imprimir'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'vendas' && etapaVenda === 'pedido' && (
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* Retrato: barra do pedido no topo (fácil de ver) */}
          <div className="lg:hidden shrink-0 flex flex-col bg-slate-950 border-b border-slate-700 shadow-md z-20">
            <div className="flex items-stretch min-h-[60px] bg-slate-950">
              <button
                type="button"
                onClick={() => setPedidoAberto((v) => !v)}
                className="flex-1 flex items-center gap-2 px-3 py-2 text-left border-r border-slate-700 min-w-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-black">Pedido</span>
                    <span className="inline-flex items-center justify-center min-w-[1.5rem] h-6 px-1 rounded bg-slate-800 border border-slate-600 text-sm font-mono font-black">
                      {qtdItensCarrinho}
                    </span>
                    <span className="text-slate-500 text-xs" aria-hidden>
                      {pedidoAberto ? '▴' : '▾'}
                    </span>
                  </div>
                  <p className="text-sm text-slate-400 mt-0.5 truncate">
                    Total: <span className="font-mono font-bold text-white">R$ {total.toFixed(2)}</span>
                  </p>
                </div>
              </button>
              <button
                type="button"
                disabled={!carrinho.length}
                onClick={irParaPagamento}
                className="shrink-0 w-[30%] max-w-[140px] min-w-[96px] bg-emerald-500 disabled:bg-slate-700 text-slate-950 disabled:text-slate-500 font-black text-sm uppercase tracking-wide"
              >
                Cobrar
              </button>
            </div>
            <div
              className={`bg-slate-900 border-t border-slate-800 transition-[max-height] duration-200 ease-out overflow-hidden ${
                pedidoAberto ? 'max-h-[min(40vh,360px)]' : 'max-h-0'
              }`}
            >
              <div className="max-h-[min(40vh,360px)] overflow-y-auto custom-scroll">
                {controleSenhaAtivo && (
                  <div className="p-3 flex items-center justify-between border-b border-slate-800 bg-slate-950">
                    <span className="text-xs text-slate-400 uppercase font-bold">Senha</span>
                    <div className="flex items-center gap-2 bg-amber-400 text-slate-950 px-3 py-1 rounded-2xl">
                      <button
                        type="button"
                        onClick={() =>
                          pushSenhaConfig(
                            setProximaSenha(applyDailyReset(senhaConfig), applyDailyReset(senhaConfig).proximaSenha - 1),
                          )
                        }
                        className="font-black px-1"
                      >
                        −
                      </button>
                      <span className="font-mono font-black text-3xl">#{senhaAtual}</span>
                      <button
                        type="button"
                        onClick={() =>
                          pushSenhaConfig(
                            setProximaSenha(applyDailyReset(senhaConfig), applyDailyReset(senhaConfig).proximaSenha + 1),
                          )
                        }
                        className="font-black px-1"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )}
                {carrinho.length === 0 ? (
                  <p className="p-4 text-center text-xs text-slate-500">Nenhum item no pedido</p>
                ) : (
                  <ul className="divide-y divide-slate-800">
                    {carrinho.map((item) => (
                      <li key={item.carrinhoItemId} className="px-3 py-2.5 flex items-start justify-between gap-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <p className="font-bold uppercase truncate">
                            {item.quantidade > 1 ? `${item.quantidade}x ` : ''}
                            {item.nome}
                          </p>
                          {item.opcoes.length > 0 && (
                            <p className="text-xs text-slate-500 mt-0.5">{item.opcoes.map((o) => o.nome).join(' · ')}</p>
                          )}
                          {item.observacao && (
                            <p className="text-xs text-amber-400/90 mt-0.5">Obs: {item.observacao}</p>
                          )}
                        </div>
                        <div className="shrink-0 text-right">
                          <span className="font-mono font-bold text-emerald-400">R$ {item.subtotal.toFixed(2)}</span>
                          <div className="flex gap-2 justify-end mt-1">
                            <button
                              type="button"
                              className="text-indigo-400 font-bold"
                              onClick={() => abrirEdicaoItemCarrinho(item)}
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              className="text-red-400 font-bold"
                              onClick={() => setCarrinho((c) => c.filter((i) => i.carrinhoItemId !== item.carrinhoItemId))}
                            >
                              Remover
                            </button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>

          <section className="flex-1 flex flex-col min-h-0 lg:border-r border-slate-800">
            <div className="p-2 shrink-0 border-b border-slate-800">
              <div className="flex flex-wrap gap-1.5 items-center">
                <button
                  type="button"
                  onClick={() => setCategoriaId('todas')}
                  className={`px-2.5 py-1 rounded-lg text-sm font-bold leading-tight ${
                    categoriaId === 'todas' ? 'bg-indigo-600' : 'bg-slate-800'
                  }`}
                >
                  Todos
                </button>
                {categorias.map((c) => {
                  const active = categoriaId === String(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCategoriaId(String(c.id))}
                      style={categoriaChipStyle(c.cor, active)}
                      className={`px-2.5 py-1 rounded-lg text-sm font-bold leading-tight border-2 max-w-full ${
                        active ? 'text-white shadow-sm' : 'text-slate-200'
                      }`}
                    >
                      {c.nome}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1 custom-scroll min-h-0">
              {produtosFiltrados.map((p) => {
                const catCor = corPorCategoriaId.get(String(p.categoriaId));
                return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleProdutoClick(p)}
                  style={produtoCategoriaStyle(catCor)}
                  className="w-full flex justify-between items-center p-3 pl-2.5 bg-slate-900 rounded-2xl border border-slate-800 hover:border-slate-600 text-left"
                >
                  <span className="text-xs font-bold uppercase">{p.nome}</span>
                  <span className="font-mono text-emerald-400 font-bold text-base">R$ {p.preco.toFixed(2)}</span>
                </button>
                );
              })}
            </div>
          </section>

          {/* Paisagem / tablet largo: carrinho lateral */}
          <aside className="hidden lg:flex w-[380px] flex-col bg-slate-900 shrink-0 min-h-0 border-l border-slate-800">
            {controleSenhaAtivo && (
              <div className="p-3 flex items-center justify-between border-b border-slate-800 bg-slate-950 shrink-0">
                <div>
                  <span className="text-xs text-slate-400 uppercase font-bold">Senha deste pedido</span>
                  <p className="text-sm text-slate-500">Ajuste antes de confirmar</p>
                </div>
                <div className="flex items-center gap-2 bg-amber-400 text-slate-950 px-3 py-1 rounded-2xl">
                  <button
                    type="button"
                    onClick={() =>
                      pushSenhaConfig(
                        setProximaSenha(applyDailyReset(senhaConfig), applyDailyReset(senhaConfig).proximaSenha - 1),
                      )
                    }
                    className="font-black px-1"
                  >
                    −
                  </button>
                  <span className="font-mono font-black text-3xl">#{senhaAtual}</span>
                  <button
                    type="button"
                    onClick={() =>
                      pushSenhaConfig(
                        setProximaSenha(applyDailyReset(senhaConfig), applyDailyReset(senhaConfig).proximaSenha + 1),
                      )
                    }
                    className="font-black px-1"
                  >
                    +
                  </button>
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-2 space-y-2 custom-scroll min-h-0">
              {carrinho.map((item) => (
                <div key={item.carrinhoItemId} className="p-2 bg-slate-800 rounded-xl border border-slate-700 text-xs">
                  <div className="flex justify-between font-bold gap-2">
                    <button
                      type="button"
                      className="text-left min-w-0 flex-1 hover:text-indigo-300"
                      onClick={() => abrirEdicaoItemCarrinho(item)}
                    >
                      {item.quantidade > 1 ? `${item.quantidade}x ` : ''}
                      {item.nome}
                    </button>
                    <button
                      type="button"
                      className="shrink-0 text-slate-400 hover:text-red-400"
                      onClick={() => setCarrinho((c) => c.filter((i) => i.carrinhoItemId !== item.carrinhoItemId))}
                      aria-label="Remover"
                    >
                      ✕
                    </button>
                  </div>
                  {item.opcoes.length > 0 && (
                    <p className="text-xs text-slate-400 mt-0.5">{item.opcoes.map((o) => o.nome).join(' · ')}</p>
                  )}
                  {item.observacao && <p className="text-xs text-amber-400/90 mt-0.5">Obs: {item.observacao}</p>}
                  <div className="flex items-center justify-between mt-1 gap-2">
                    <button
                      type="button"
                      className="text-xs font-bold text-indigo-400"
                      onClick={() => abrirEdicaoItemCarrinho(item)}
                    >
                      Editar
                    </button>
                    <span className="text-emerald-400 font-mono ml-auto">R$ {item.subtotal.toFixed(2)}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-3 border-t border-slate-800 space-y-2 shrink-0 pdv-bottom-actions">
              <div className="flex justify-between items-center">
                <span className="text-xs font-bold text-slate-400">
                  {carrinho.length} {carrinho.length === 1 ? 'item' : 'itens'}
                </span>
                <span className="text-3xl font-black font-mono text-emerald-400">R$ {total.toFixed(2)}</span>
              </div>
              <button
                type="button"
                disabled={!carrinho.length}
                onClick={irParaPagamento}
                className="w-full py-3 rounded-2xl bg-indigo-600 disabled:bg-slate-700 font-black text-xs uppercase"
              >
                Finalizar pedido
              </button>
            </div>
          </aside>
        </div>
      )}

      {tab === 'vendas' && etapaVenda === 'pagamento' && (
        <div className="flex-1 min-h-0 overflow-y-auto custom-scroll bg-slate-950">
          <div className="p-4 max-w-lg mx-auto w-full space-y-4 pb-6">
            <button
              type="button"
              onClick={() => setEtapaVenda('pedido')}
              className="text-xs font-bold text-indigo-400"
            >
              ← Voltar e editar pedido
            </button>

            <div className="space-y-1">
              <p className="text-xs font-black uppercase text-indigo-400">Pagamento</p>
              <h2 className="text-xl font-black">Fechar comanda</h2>
              <p className="text-xs text-slate-400">
                {controleSenhaAtivo && (
                  <>
                    Senha <span className="font-mono font-black text-amber-400">#{senhaAtual}</span>
                  </>
                )}
              </p>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
              <p className="text-xs font-bold uppercase text-slate-500">Resumo do pedido</p>
              {carrinho.map((item) => (
                <div key={item.carrinhoItemId} className="text-xs border-b border-slate-800 last:border-0 pb-2 last:pb-0">
                  <div className="flex justify-between font-bold gap-2">
                    <span>
                      {item.quantidade > 1 ? `${item.quantidade}x ` : ''}
                      {item.nome}
                    </span>
                    <span className="font-mono text-emerald-400 shrink-0">R$ {item.subtotal.toFixed(2)}</span>
                  </div>
                  {item.opcoes.length > 0 && (
                    <p className="text-xs text-slate-500">{item.opcoes.map((o) => o.nome).join(' · ')}</p>
                  )}
                  {item.observacao && <p className="text-xs text-amber-400/90">Obs: {item.observacao}</p>}
                  <button
                    type="button"
                    className="mt-1 text-xs font-bold text-indigo-400"
                    onClick={() => abrirEdicaoItemCarrinho(item)}
                  >
                    Editar item
                  </button>
                </div>
              ))}
              <div className="flex justify-between items-center pt-2 border-t border-slate-800">
                <span className="text-sm font-bold">Total</span>
                <span className="text-3xl font-black font-mono text-emerald-400">R$ {total.toFixed(2)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold uppercase text-slate-500">Forma de pagamento</p>
              <div className="grid grid-cols-2 gap-2">
                {(['PIX', 'Cartão Crédito', 'Cartão Débito', 'Dinheiro'] as FormaPagamento[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => {
                      setPagamento(f);
                      if (f !== 'Dinheiro') setValorRecebido('');
                    }}
                    className={`py-3 rounded-2xl text-sm font-bold border ${
                      pagamento === f ? 'bg-indigo-600 border-indigo-500' : 'border-slate-700 bg-slate-900'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            {pagamento === 'Dinheiro' && (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                <label className="text-xs font-bold uppercase text-slate-500 block">Valor recebido</label>
                <div className="flex gap-2 items-stretch">
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min={0}
                    value={valorRecebido}
                    onChange={(e) => setValorRecebido(e.target.value)}
                    placeholder="0,00"
                    className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-xl p-3 text-xl font-mono font-black"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setValorRecebido(total.toFixed(2));
                      void finalizar({ valorRecebidoDinheiro: total });
                    }}
                    className="shrink-0 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-black text-xs uppercase leading-tight text-center min-w-[88px]"
                  >
                    Cobrar
                    <span className="block text-xs font-mono font-bold opacity-90 mt-0.5">
                      R$ {total.toFixed(2)}
                    </span>
                  </button>
                </div>
                {(parseFloat(valorRecebido) || 0) >= total && total > 0 && (
                  <div className="flex justify-between items-center bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3">
                    <span className="text-xs font-bold text-emerald-300">Troco</span>
                    <span className="text-2xl font-black font-mono text-emerald-400">R$ {troco.toFixed(2)}</span>
                  </div>
                )}
                {(parseFloat(valorRecebido) || 0) > 0 && (parseFloat(valorRecebido) || 0) < total && (
                  <p className="text-xs font-bold text-red-400">Valor recebido menor que o total.</p>
                )}
              </div>
            )}

            <button
              type="button"
              disabled={
                !carrinho.length ||
                (pagamento === 'Dinheiro' && (parseFloat(valorRecebido) || 0) < total)
              }
              onClick={() => void finalizar()}
              className="w-full py-4 rounded-2xl bg-emerald-600 disabled:bg-slate-700 font-black text-sm uppercase mt-2"
            >
              {controleSenhaAtivo ? `Confirmar venda #${senhaAtual}` : 'Confirmar venda'}
            </button>
          </div>
        </div>
      )}

      {itemModal && tab === 'vendas' && (
        <ComplementoItemModal
          produto={itemModal.produto}
          complementos={complementos}
          initialItem={itemModal.editItem}
          onClose={() => setItemModal(null)}
          onConfirm={confirmItemAoCarrinho}
          newCarrinhoItemId={newCarrinhoItemId}
        />
      )}

      {vendaEditando && (
        <EditVendaModal
          venda={vendaEditando}
          produtos={produtos}
          complementos={complementos}
          newItemId={newCarrinhoItemId}
          onClose={() => setVendaEditando(null)}
          onSave={salvarVendaEditada}
        />
      )}

      <ConfirmDialog
        open={Boolean(vendaExcluir)}
        title="Excluir recibo"
        message={
          vendaExcluir
            ? `Excluir a venda #${vendaExcluir.senha} (${vendaExcluir.data} ${vendaExcluir.hora})? Não dá para desfazer.`
            : ''
        }
        confirmLabel="Excluir"
        danger
        onCancel={() => setVendaExcluir(null)}
        onConfirm={() => void confirmarExcluirVenda()}
      />

      {ultimaVenda && tab === 'vendas' && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-40">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-6 max-w-sm w-full text-center space-y-3">
            <p className="text-sm font-bold">Venda concluída</p>
            {ultimaVenda.senha ? (
              <p className="text-5xl font-black font-mono text-amber-400">#{ultimaVenda.senha}</p>
            ) : (
              <p className="text-2xl font-black text-emerald-400">OK</p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={printBusyId === ultimaVenda.id}
                onClick={() => void handleImprimirVenda(ultimaVenda, 'manual')}
                className="flex-1 py-2 bg-indigo-600 disabled:opacity-60 rounded-xl text-xs font-bold"
              >
                {printBusyId === ultimaVenda.id ? 'Imprimindo…' : 'Reimprimir'}
              </button>
              <button
                type="button"
                onClick={() => setUltimaVenda(null)}
                className="flex-1 py-2 bg-emerald-600 rounded-xl text-xs font-bold"
              >
                Nova venda
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                if (isPdvCloudEnabled) {
                  notify('Estorno: use o histórico no dashboard');
                  setUltimaVenda(null);
                  return;
                }
                setVendas(removeVenda(ultimaVenda.id));
                setUltimaVenda(null);
              }}
              className="text-xs text-red-400 font-bold"
            >
              Estornar venda
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
