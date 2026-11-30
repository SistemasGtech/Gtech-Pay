import { prioridadeMontagemGrupoNome } from './catalog';
import { TAXAS_MAQUININHA_PADRAO, taxasMaquininhaEfetivas } from './catalog';
import type { Categoria, Complemento, FormaPagamento, LojaInfo, Produto, TaxasMaquininha, Venda } from './types';

/** Data da venda a partir de timestamp ou string dd/mm/aaaa */
export function vendaDate(v: Venda): Date {
  if (v.timestamp) return new Date(v.timestamp);
  const parts = v.data?.split('/');
  if (parts?.length === 3) {
    const day = Number(parts[0]);
    const month = Number(parts[1]);
    const year = Number(parts[2]);
    if (year && month && day) return new Date(year, month - 1, day);
  }
  return new Date(NaN);
}

function isSameCalendarDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function vendasDoDia(vendas: Venda[], dataRef = new Date()): Venda[] {
  return vendas.filter((v) => {
    const d = vendaDate(v);
    return !Number.isNaN(d.getTime()) && isSameCalendarDay(d, dataRef);
  });
}

export function vendasDoMes(vendas: Venda[], dataRef = new Date()): Venda[] {
  const y = dataRef.getFullYear();
  const m = dataRef.getMonth();
  return vendas.filter((v) => {
    const d = vendaDate(v);
    return !Number.isNaN(d.getTime()) && d.getFullYear() === y && d.getMonth() === m;
  });
}

export function vendasDoAno(vendas: Venda[], dataRef = new Date()): Venda[] {
  const y = dataRef.getFullYear();
  return vendas.filter((v) => {
    const d = vendaDate(v);
    return !Number.isNaN(d.getTime()) && d.getFullYear() === y;
  });
}

export function totalFaturamento(vendas: Venda[]): number {
  return vendas.reduce((s, v) => s + (v.total || 0), 0);
}

/** Soma quantidades de todos os itens das vendas */
export function totalItensVendidos(vendas: Venda[]): number {
  return vendas.reduce((s, v) => {
    const qtd = (v.itens || []).reduce((si, it) => si + (it.quantidade || 1), 0);
    return s + qtd;
  }, 0);
}

export interface CombinacaoVendida {
  chave: string;
  produtoId: string;
  produto: string;
  complementos: string[];
  quantidade: number;
  faturamento: number;
}

function acumularCombinacoes(vendas: Venda[]): CombinacaoVendida[] {
  const map = new Map<string, CombinacaoVendida>();

  for (const venda of vendas) {
    for (const it of venda.itens || []) {
      const complementos = (it.opcoes || []).map((o) => (o.nome || '').trim()).filter(Boolean);
      const chaveOps = complementos
        .map((nome) => nome.toLocaleLowerCase('pt-BR'))
        .sort((a, b) => a.localeCompare(b, 'pt-BR'))
        .join('\u0001');
      const produtoId = String(it.produtoId || it.nome);
      const chave = `${produtoId}\u0001${chaveOps}`;
      const qtd = it.quantidade || 1;
      const fat = it.subtotal ?? (Number(it.precoUnitario) || 0) * qtd;
      const prev = map.get(chave);
      if (prev) {
        prev.quantidade += qtd;
        prev.faturamento += fat;
      } else {
        map.set(chave, {
          chave,
          produtoId,
          produto: it.nome,
          complementos,
          quantidade: qtd,
          faturamento: fat,
        });
      }
    }
  }

  return [...map.values()].sort(
    (a, b) => b.quantidade - a.quantidade || b.faturamento - a.faturamento || a.produto.localeCompare(b.produto, 'pt-BR'),
  );
}

/** Agrupa cada item pelo produto e pelo conjunto de complementos, do mais vendido ao menos. */
export function rankingCombinacoes(vendas: Venda[], limite = 10): CombinacaoVendida[] {
  return acumularCombinacoes(vendas).slice(0, limite);
}

export interface RankingProdutoCombinacoes {
  produtoId: string;
  produto: string;
  totalQuantidade: number;
  combinacoes: CombinacaoVendida[];
}

export interface RankingCategoriaCombinacoes {
  categoriaId: string;
  categoriaNome: string;
  cor: string;
  totalQuantidade: number;
  produtos: RankingProdutoCombinacoes[];
}

/** Cada produto do catálogo, com o ranking dos recheios ou combinações vendidos nele. */
export function rankingCombinacoesPorCategoria(
  vendas: Venda[],
  produtos: Produto[],
  categorias: Categoria[],
  limitePorProduto = 8,
): RankingCategoriaCombinacoes[] {
  const produtoCategoria = new Map(produtos.map((p) => [String(p.id), p.categoriaId]));
  const ordemProduto = new Map<string, number>();
  produtos.forEach((p, index) => ordemProduto.set(`${p.categoriaId}:${p.id}`, index));

  const porProduto = new Map<string, CombinacaoVendida[]>();
  for (const combo of acumularCombinacoes(vendas)) {
    const list = porProduto.get(combo.produtoId) ?? [];
    list.push(combo);
    porProduto.set(combo.produtoId, list);
  }

  const porCategoria = new Map<string, RankingProdutoCombinacoes[]>();
  for (const [produtoId, combos] of porProduto) {
    const categoriaId = produtoCategoria.get(produtoId) || '__sem_categoria__';
    const ordenadas = [...combos].sort(
      (a, b) => b.quantidade - a.quantidade || b.faturamento - a.faturamento,
    );
    const produto: RankingProdutoCombinacoes = {
      produtoId,
      produto: ordenadas[0]?.produto || produtoId,
      totalQuantidade: ordenadas.reduce((s, c) => s + c.quantidade, 0),
      combinacoes: ordenadas.slice(0, limitePorProduto),
    };
    const list = porCategoria.get(categoriaId) ?? [];
    list.push(produto);
    porCategoria.set(categoriaId, list);
  }

  for (const list of porCategoria.values()) {
    list.sort((a, b) => {
      const oa = ordemProduto.get(`${produtoCategoria.get(a.produtoId) || '__sem_categoria__'}:${a.produtoId}`) ?? 9999;
      const ob = ordemProduto.get(`${produtoCategoria.get(b.produtoId) || '__sem_categoria__'}:${b.produtoId}`) ?? 9999;
      if (oa !== ob) return oa - ob;
      return a.produto.localeCompare(b.produto, 'pt-BR');
    });
  }

  const ids = [
    ...categorias.map((c) => c.id).filter((id) => porCategoria.has(id)),
    ...(porCategoria.has('__sem_categoria__') ? ['__sem_categoria__'] : []),
  ];
  const meta = new Map(categorias.map((c) => [c.id, c]));

  return ids.map((categoriaId) => {
    const produtosCat = porCategoria.get(categoriaId) ?? [];
    const cat = meta.get(categoriaId);
    return {
      categoriaId,
      categoriaNome: categoriaId === '__sem_categoria__' ? 'Sem categoria' : cat?.nome?.trim() || 'Categoria',
      cor: cat?.cor || '#6366f1',
      totalQuantidade: produtosCat.reduce((s, p) => s + p.totalQuantidade, 0),
      produtos: produtosCat,
    };
  });
}

export interface ResumoVendasPeriodo {
  ref: Date;
  labelMes: string;
  faturamentoDiario: number;
  faturamentoMensal: number;
  faturamentoAnual: number;
  itensVendidosDia: number;
  itensVendidosMes: number;
  itensVendidosAno: number;
  vendasHoje: number;
  vendasMes: number;
}

export function resumoVendas(vendas: Venda[], dataRef = new Date()): ResumoVendasPeriodo {
  const hoje = vendasDoDia(vendas, dataRef);
  const mes = vendasDoMes(vendas, dataRef);
  const ano = vendasDoAno(vendas, dataRef);

  return {
    ref: dataRef,
    labelMes: dataRef.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }),
    faturamentoDiario: totalFaturamento(hoje),
    faturamentoMensal: totalFaturamento(mes),
    faturamentoAnual: totalFaturamento(ano),
    itensVendidosDia: totalItensVendidos(hoje),
    itensVendidosMes: totalItensVendidos(mes),
    itensVendidosAno: totalItensVendidos(ano),
    vendasHoje: hoje.length,
    vendasMes: mes.length,
  };
}

/** @deprecated use totalFaturamento */
export function totalVendas(vendas: Venda[]): number {
  return totalFaturamento(vendas);
}

export interface ItemVendidoResumo {
  chave: string;
  nome: string;
  quantidade: number;
  faturamento: number;
}

/** Agrupa itens das vendas por produto (nome/id) */
export function relatorioItensVendidos(vendas: Venda[]): ItemVendidoResumo[] {
  const map = new Map<string, ItemVendidoResumo>();

  for (const venda of vendas) {
    for (const it of venda.itens || []) {
      const chave = String(it.produtoId || it.nome);
      const qtd = it.quantidade || 1;
      const fat = it.subtotal ?? (Number(it.precoUnitario) || 0) * qtd;
      const prev = map.get(chave);
      if (prev) {
        prev.quantidade += qtd;
        prev.faturamento += fat;
      } else {
        map.set(chave, {
          chave,
          nome: it.nome,
          quantidade: qtd,
          faturamento: fat,
        });
      }
    }
  }

  return [...map.values()].sort((a, b) => b.quantidade - a.quantidade || b.faturamento - a.faturamento);
}

function chaveSaborComplemento(nome: string): string {
  return nome.trim().toLowerCase();
}

function quantidadeComplementosPorSabor(vendas: Venda[]): Map<string, { nome: string; quantidade: number }> {
  const map = new Map<string, { nome: string; quantidade: number }>();

  for (const venda of vendas) {
    for (const it of venda.itens || []) {
      const qtdItem = it.quantidade || 1;
      for (const op of it.opcoes || []) {
        const label = (op.nome || '').trim();
        if (!label) continue;
        const chave = chaveSaborComplemento(label);
        const prev = map.get(chave);
        if (prev) {
          prev.quantidade += qtdItem;
        } else {
          map.set(chave, { nome: label, quantidade: qtdItem });
        }
      }
    }
  }

  return map;
}

export interface ComplementoSaborMesAno {
  chave: string;
  nome: string;
  quantidadeMes: number;
  quantidadeAno: number;
}

/** Mesmo sabor (nome) em uma linha, com totais do mês e do ano de referência */
export function relatorioComplementosSaboresMesAno(vendas: Venda[], dataRef = new Date()): ComplementoSaborMesAno[] {
  const mesMap = quantidadeComplementosPorSabor(vendasDoMes(vendas, dataRef));
  const anoMap = quantidadeComplementosPorSabor(vendasDoAno(vendas, dataRef));
  const chaves = new Set([...mesMap.keys(), ...anoMap.keys()]);

  const rows: ComplementoSaborMesAno[] = [];
  for (const chave of chaves) {
    const mes = mesMap.get(chave);
    const ano = anoMap.get(chave);
    rows.push({
      chave,
      nome: mes?.nome ?? ano?.nome ?? chave,
      quantidadeMes: mes?.quantidade ?? 0,
      quantidadeAno: ano?.quantidade ?? 0,
    });
  }

  return rows
    .filter((r) => r.quantidadeMes > 0 || r.quantidadeAno > 0)
    .sort(
      (a, b) =>
        b.quantidadeMes - a.quantidadeMes ||
        b.quantidadeAno - a.quantidadeAno ||
        a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }),
    );
}

export interface OpcaoComplementoVendida {
  opcaoId: string;
  nome: string;
  quantidade: number;
}

export interface GrupoComplementoVendido {
  grupoId: string;
  grupoNome: string;
  opcoes: OpcaoComplementoVendida[];
  totalQtd: number;
}

export interface ItemComComplementosVendidos extends ItemVendidoResumo {
  gruposComplemento: GrupoComplementoVendido[];
  totalComplementosQtd: number;
}

type OpcaoCatalogoRef = { grupoId: string; grupoNome: string; opcaoId: string; nome: string };

function indiceOpcoesComplemento(complementos: Complemento[]): {
  porId: Map<string, OpcaoCatalogoRef>;
  porNome: Map<string, OpcaoCatalogoRef>;
} {
  const porId = new Map<string, OpcaoCatalogoRef>();
  const porNome = new Map<string, OpcaoCatalogoRef>();
  for (const g of complementos) {
    for (const o of g.opcoes) {
      const ref: OpcaoCatalogoRef = { grupoId: g.id, grupoNome: g.nome, opcaoId: o.id, nome: o.nome };
      porId.set(String(o.id), ref);
      porNome.set(chaveSaborComplemento(o.nome), ref);
    }
  }
  return { porId, porNome };
}

function resolverOpcaoVendida(
  op: { id?: string; nome?: string },
  indice: ReturnType<typeof indiceOpcoesComplemento>,
): OpcaoCatalogoRef | null {
  const id = op.id ? String(op.id) : '';
  if (id && indice.porId.has(id)) return indice.porId.get(id)!;
  const nome = (op.nome || '').trim();
  if (!nome) return null;
  const porNome = indice.porNome.get(chaveSaborComplemento(nome));
  if (porNome) return porNome;
  return {
    grupoId: '__avulso__',
    grupoNome: 'Outras opções',
    opcaoId: id || chaveSaborComplemento(nome),
    nome,
  };
}

function ordenarGrupoIdsMontagem(
  grupos: Map<string, Map<string, OpcaoComplementoVendida>>,
  complementos: Complemento[],
  grupoIdsOrdem?: string[],
): string[] {
  const idsVendidos = new Set(grupos.keys());
  const ordenados: string[] = [];

  if (grupoIdsOrdem?.length) {
    for (const id of grupoIdsOrdem.map(String)) {
      if (idsVendidos.has(id)) ordenados.push(id);
    }
  }

  const restantes = [...idsVendidos].filter((id) => !ordenados.includes(id));
  restantes.sort((a, b) => {
    if (a === '__avulso__') return 1;
    if (b === '__avulso__') return -1;
    const nomeA = complementos.find((g) => g.id === a)?.nome ?? '';
    const nomeB = complementos.find((g) => g.id === b)?.nome ?? '';
    const pa = prioridadeMontagemGrupoNome(nomeA);
    const pb = prioridadeMontagemGrupoNome(nomeB);
    if (pa !== pb) return pa - pb;
    const ia = complementos.findIndex((g) => g.id === a);
    const ib = complementos.findIndex((g) => g.id === b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    return a.localeCompare(b);
  });

  return [...ordenados, ...restantes];
}

function montarGruposComplemento(
  grupos: Map<string, Map<string, OpcaoComplementoVendida>>,
  complementos: Complemento[],
  grupoIdsOrdem?: string[],
): GrupoComplementoVendido[] {
  const grupoNomeCatalogo = new Map(complementos.map((g) => [g.id, g.nome]));
  const ordemOpcaoNoGrupo = new Map<string, Map<string, number>>();
  for (const g of complementos) {
    const m = new Map<string, number>();
    g.opcoes.forEach((o, i) => m.set(o.id, i));
    ordemOpcaoNoGrupo.set(g.id, m);
  }

  const grupoIds = ordenarGrupoIdsMontagem(grupos, complementos, grupoIdsOrdem);

  const gruposComplemento: GrupoComplementoVendido[] = [];
  for (const grupoId of grupoIds) {
    const opMap = grupos.get(grupoId)!;
    const ordem = ordemOpcaoNoGrupo.get(grupoId);
    const opcoes = [...opMap.values()].sort((a, b) => {
      if (b.quantidade !== a.quantidade) return b.quantidade - a.quantidade;
      const oa = ordem?.get(a.opcaoId) ?? 999;
      const ob = ordem?.get(b.opcaoId) ?? 999;
      return oa - ob || a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' });
    });
    const totalQtd = opcoes.reduce((s, o) => s + o.quantidade, 0);
    gruposComplemento.push({
      grupoId,
      grupoNome: grupoNomeCatalogo.get(grupoId) ?? (grupoId === '__avulso__' ? 'Outras opções' : 'Complemento'),
      opcoes,
      totalQtd,
    });
  }
  return gruposComplemento;
}

/** Cada item vendido com os complementos escolhidos e quantidades (período das vendas). */
export function relatorioItensComComplementos(
  vendas: Venda[],
  complementos: Complemento[],
  produtos: Produto[] = [],
): ItemComComplementosVendidos[] {
  const indiceOpc = indiceOpcoesComplemento(complementos);
  const produtoPorId = new Map(produtos.map((p) => [String(p.id), p]));

  type AccItem = ItemVendidoResumo & {
    grupos: Map<string, Map<string, OpcaoComplementoVendida>>;
  };

  const acc = new Map<string, AccItem>();

  for (const venda of vendas) {
    for (const it of venda.itens || []) {
      const chaveItem = String(it.produtoId || it.nome);
      const qtd = it.quantidade || 1;
      const fat = it.subtotal ?? (Number(it.precoUnitario) || 0) * qtd;
      let row = acc.get(chaveItem);
      if (!row) {
        row = {
          chave: chaveItem,
          nome: it.nome,
          quantidade: 0,
          faturamento: 0,
          grupos: new Map(),
        };
        acc.set(chaveItem, row);
      }
      row.quantidade += qtd;
      row.faturamento += fat;

      for (const op of it.opcoes || []) {
        const ref = resolverOpcaoVendida(op, indiceOpc);
        if (!ref) continue;
        let grupoMap = row.grupos.get(ref.grupoId);
        if (!grupoMap) {
          grupoMap = new Map();
          row.grupos.set(ref.grupoId, grupoMap);
        }
        const prevOp = grupoMap.get(ref.opcaoId);
        if (prevOp) {
          prevOp.quantidade += qtd;
        } else {
          grupoMap.set(ref.opcaoId, {
            opcaoId: ref.opcaoId,
            nome: ref.nome,
            quantidade: qtd,
          });
        }
      }
    }
  }

  return [...acc.values()]
    .map((row) => {
      const produto = produtoPorId.get(row.chave);
      const ordemMontagem = produto?.complementoIds?.map(String);
      const gruposComplemento = montarGruposComplemento(row.grupos, complementos, ordemMontagem);
      const totalComplementosQtd = gruposComplemento.reduce((s, g) => s + g.totalQtd, 0);
      const { grupos: _g, ...item } = row;
      return { ...item, gruposComplemento, totalComplementosQtd };
    })
    .sort((a, b) => b.quantidade - a.quantidade || b.faturamento - a.faturamento);
}

const SEM_CATEGORIA_ID = '__sem_categoria__';

export interface RelatorioCategoriaItensComplementos {
  categoriaId: string;
  categoriaNome: string;
  cor: string;
  itens: ItemComComplementosVendidos[];
  totalItensQtd: number;
  totalFaturamento: number;
}

function ordenarItensNaCategoria(
  itens: ItemComComplementosVendidos[],
  produtos: Produto[],
  categoriaId: string,
): ItemComComplementosVendidos[] {
  const ordemProduto = new Map<string, number>();
  produtos.forEach((p, index) => {
    if (p.categoriaId === categoriaId) ordemProduto.set(String(p.id), index);
  });
  return [...itens].sort((a, b) => {
    const oa = ordemProduto.get(a.chave) ?? 9999;
    const ob = ordemProduto.get(b.chave) ?? 9999;
    if (oa !== ob) return oa - ob;
    return b.quantidade - a.quantidade || b.faturamento - a.faturamento;
  });
}

/** Itens com complementos, agrupados na ordem das categorias do catálogo. */
export function relatorioItensComComplementosPorCategoria(
  vendas: Venda[],
  complementos: Complemento[],
  produtos: Produto[],
  categorias: Categoria[],
): RelatorioCategoriaItensComplementos[] {
  const itens = relatorioItensComComplementos(vendas, complementos, produtos);
  const produtoPorId = new Map(produtos.map((p) => [String(p.id), p]));
  const porCategoria = new Map<string, ItemComComplementosVendidos[]>();

  for (const item of itens) {
    const categoriaId = produtoPorId.get(item.chave)?.categoriaId ?? SEM_CATEGORIA_ID;
    const list = porCategoria.get(categoriaId) ?? [];
    list.push(item);
    porCategoria.set(categoriaId, list);
  }

  const idsOrdenados = [
    ...categorias.map((c) => c.id).filter((id) => porCategoria.has(id)),
    ...(porCategoria.has(SEM_CATEGORIA_ID) ? [SEM_CATEGORIA_ID] : []),
  ];

  const meta = new Map(categorias.map((c) => [c.id, c]));
  const resultado: RelatorioCategoriaItensComplementos[] = [];

  for (const categoriaId of idsOrdenados) {
    const itensCat = ordenarItensNaCategoria(porCategoria.get(categoriaId)!, produtos, categoriaId);
    const cat = meta.get(categoriaId);
    resultado.push({
      categoriaId,
      categoriaNome:
        categoriaId === SEM_CATEGORIA_ID ? 'Sem categoria' : cat?.nome?.trim() || 'Categoria',
      cor: cat?.cor || '#6366f1',
      itens: itensCat,
      totalItensQtd: itensCat.reduce((s, i) => s + i.quantidade, 0),
      totalFaturamento: itensCat.reduce((s, i) => s + i.faturamento, 0),
    });
  }

  return resultado;
}

export interface OpcaoComplementoDiaMesAno {
  opcaoId: string;
  nome: string;
  quantidadeDia: number;
  quantidadeMes: number;
  quantidadeAno: number;
}

export interface GrupoComplementoDiaMesAno {
  grupoId: string;
  grupoNome: string;
  opcoes: OpcaoComplementoDiaMesAno[];
  totalDia: number;
  totalMes: number;
  totalAno: number;
}

export interface ItemVendidoDiaMesAno {
  chave: string;
  nome: string;
  quantidadeDia: number;
  quantidadeMes: number;
  quantidadeAno: number;
  faturamentoDia: number;
  faturamentoMes: number;
  faturamentoAno: number;
  gruposComplemento: GrupoComplementoDiaMesAno[];
}

export interface RelatorioCategoriaDiaMesAno {
  categoriaId: string;
  categoriaNome: string;
  cor: string;
  itens: ItemVendidoDiaMesAno[];
  totalDia: number;
  totalMes: number;
  totalAno: number;
  faturamentoDia: number;
  faturamentoMes: number;
  faturamentoAno: number;
}

function mergeOpcoesDiaMesAno(
  dia?: GrupoComplementoVendido,
  mes?: GrupoComplementoVendido,
  ano?: GrupoComplementoVendido,
): OpcaoComplementoDiaMesAno[] {
  const ordem: string[] = [];
  const vistos = new Set<string>();
  for (const grupo of [ano, mes, dia]) {
    for (const op of grupo?.opcoes ?? []) {
      if (vistos.has(op.opcaoId)) continue;
      vistos.add(op.opcaoId);
      ordem.push(op.opcaoId);
    }
  }
  const porDia = new Map((dia?.opcoes ?? []).map((o) => [o.opcaoId, o]));
  const porMes = new Map((mes?.opcoes ?? []).map((o) => [o.opcaoId, o]));
  const porAno = new Map((ano?.opcoes ?? []).map((o) => [o.opcaoId, o]));

  return ordem
    .map((id) => ({
      opcaoId: id,
      nome: porAno.get(id)?.nome ?? porMes.get(id)?.nome ?? porDia.get(id)?.nome ?? id,
      quantidadeDia: porDia.get(id)?.quantidade ?? 0,
      quantidadeMes: porMes.get(id)?.quantidade ?? 0,
      quantidadeAno: porAno.get(id)?.quantidade ?? 0,
    }))
    .sort(
      (a, b) =>
        b.quantidadeAno - a.quantidadeAno ||
        b.quantidadeMes - a.quantidadeMes ||
        b.quantidadeDia - a.quantidadeDia ||
        a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }),
    );
}

function mergeGruposDiaMesAno(
  dia: GrupoComplementoVendido[],
  mes: GrupoComplementoVendido[],
  ano: GrupoComplementoVendido[],
): GrupoComplementoDiaMesAno[] {
  const porDia = new Map(dia.map((g) => [g.grupoId, g]));
  const porMes = new Map(mes.map((g) => [g.grupoId, g]));
  const porAno = new Map(ano.map((g) => [g.grupoId, g]));
  const ids: string[] = [];
  const vistos = new Set<string>();
  for (const lista of [ano, mes, dia]) {
    for (const g of lista) {
      if (vistos.has(g.grupoId)) continue;
      vistos.add(g.grupoId);
      ids.push(g.grupoId);
    }
  }

  return ids
    .map((id) => {
      const base = porAno.get(id) ?? porMes.get(id) ?? porDia.get(id)!;
      const opcoes = mergeOpcoesDiaMesAno(porDia.get(id), porMes.get(id), porAno.get(id));
      return {
        grupoId: id,
        grupoNome: base.grupoNome,
        opcoes,
        totalDia: opcoes.reduce((s, o) => s + o.quantidadeDia, 0),
        totalMes: opcoes.reduce((s, o) => s + o.quantidadeMes, 0),
        totalAno: opcoes.reduce((s, o) => s + o.quantidadeAno, 0),
      };
    })
    .filter((g) => g.totalDia + g.totalMes + g.totalAno > 0);
}

/** Cada item do catálogo com quantidade e faturamento do dia, do mês e do ano de referência. */
export function relatorioItensDiaMesAnoPorCategoria(
  vendas: Venda[],
  complementos: Complemento[],
  produtos: Produto[],
  categorias: Categoria[],
  dataRef = new Date(),
): RelatorioCategoriaDiaMesAno[] {
  const args = [complementos, produtos, categorias] as const;
  const dia = relatorioItensComComplementosPorCategoria(vendasDoDia(vendas, dataRef), ...args);
  const mes = relatorioItensComComplementosPorCategoria(vendasDoMes(vendas, dataRef), ...args);
  const ano = relatorioItensComComplementosPorCategoria(vendasDoAno(vendas, dataRef), ...args);

  const porDia = new Map(dia.map((c) => [c.categoriaId, c]));
  const porMes = new Map(mes.map((c) => [c.categoriaId, c]));
  const porAno = new Map(ano.map((c) => [c.categoriaId, c]));

  const ids: string[] = [];
  const vistos = new Set<string>();
  for (const id of categorias.map((c) => c.id)) {
    if (porDia.has(id) || porMes.has(id) || porAno.has(id)) {
      ids.push(id);
      vistos.add(id);
    }
  }
  for (const lista of [ano, mes, dia]) {
    for (const c of lista) {
      if (vistos.has(c.categoriaId)) continue;
      vistos.add(c.categoriaId);
      ids.push(c.categoriaId);
    }
  }

  const ordemProduto = new Map<string, number>();
  produtos.forEach((p, index) => ordemProduto.set(`${p.categoriaId}:${p.id}`, index));

  const resultado: RelatorioCategoriaDiaMesAno[] = [];
  for (const categoriaId of ids) {
    const base = porAno.get(categoriaId) ?? porMes.get(categoriaId) ?? porDia.get(categoriaId)!;
    const itensDia = new Map((porDia.get(categoriaId)?.itens ?? []).map((i) => [i.chave, i]));
    const itensMes = new Map((porMes.get(categoriaId)?.itens ?? []).map((i) => [i.chave, i]));
    const itensAno = new Map((porAno.get(categoriaId)?.itens ?? []).map((i) => [i.chave, i]));
    const chaves = new Set([...itensDia.keys(), ...itensMes.keys(), ...itensAno.keys()]);

    const itens: ItemVendidoDiaMesAno[] = [...chaves]
      .map((chave) => {
        const d = itensDia.get(chave);
        const m = itensMes.get(chave);
        const a = itensAno.get(chave);
        const ref = a ?? m ?? d!;
        return {
          chave,
          nome: ref.nome,
          quantidadeDia: d?.quantidade ?? 0,
          quantidadeMes: m?.quantidade ?? 0,
          quantidadeAno: a?.quantidade ?? 0,
          faturamentoDia: d?.faturamento ?? 0,
          faturamentoMes: m?.faturamento ?? 0,
          faturamentoAno: a?.faturamento ?? 0,
          gruposComplemento: mergeGruposDiaMesAno(
            d?.gruposComplemento ?? [],
            m?.gruposComplemento ?? [],
            a?.gruposComplemento ?? [],
          ),
        };
      })
      .sort((a, b) => {
        const oa = ordemProduto.get(`${categoriaId}:${a.chave}`) ?? 9999;
        const ob = ordemProduto.get(`${categoriaId}:${b.chave}`) ?? 9999;
        if (oa !== ob) return oa - ob;
        return b.quantidadeAno - a.quantidadeAno || b.quantidadeMes - a.quantidadeMes || a.nome.localeCompare(b.nome, 'pt-BR');
      });

    resultado.push({
      categoriaId,
      categoriaNome: base.categoriaNome,
      cor: base.cor,
      itens,
      totalDia: itens.reduce((s, i) => s + i.quantidadeDia, 0),
      totalMes: itens.reduce((s, i) => s + i.quantidadeMes, 0),
      totalAno: itens.reduce((s, i) => s + i.quantidadeAno, 0),
      faturamentoDia: itens.reduce((s, i) => s + i.faturamentoDia, 0),
      faturamentoMes: itens.reduce((s, i) => s + i.faturamentoMes, 0),
      faturamentoAno: itens.reduce((s, i) => s + i.faturamentoAno, 0),
    });
  }

  return resultado;
}

const ORDEM_PAGAMENTO: FormaPagamento[] = ['PIX', 'Cartão Crédito', 'Cartão Débito', 'Dinheiro'];

export interface TipoPagamentoResumo {
  pagamento: string;
  quantidade: number;
  /** Valor bruto transacionado (total das vendas). */
  faturamento: number;
  taxaPercent: number;
  valorTaxa: number;
  /** Estimativa líquida após taxa da maquininha. */
  liquido: number;
}

export function taxaPercentualMaquininha(pagamento: string, taxas: TaxasMaquininha = TAXAS_MAQUININHA_PADRAO): number {
  const nome = (pagamento || '').trim();
  if (nome === 'Cartão Débito') return Math.max(0, taxas.cartaoDebito);
  if (nome === 'Cartão Crédito') return Math.max(0, taxas.cartaoCredito);
  if (nome === 'PIX') return Math.max(0, taxas.pix);
  if (nome === 'Dinheiro') return Math.max(0, taxas.dinheiro);
  return 0;
}

function completarResumoPagamentoTaxas(row: Omit<TipoPagamentoResumo, 'taxaPercent' | 'valorTaxa' | 'liquido'>, taxas: TaxasMaquininha): TipoPagamentoResumo {
  const taxaPercent = taxaPercentualMaquininha(row.pagamento, taxas);
  const valorTaxa = row.faturamento * (taxaPercent / 100);
  return {
    ...row,
    taxaPercent,
    valorTaxa,
    liquido: row.faturamento - valorTaxa,
  };
}

/** Agrupa vendas do período por forma de pagamento (PIX, cartões, dinheiro). */
export function relatorioTiposPagamento(
  vendas: Venda[],
  taxasInput?: TaxasMaquininha | Pick<LojaInfo, 'taxasMaquininha'>,
): TipoPagamentoResumo[] {
  const taxas =
    taxasInput && 'cartaoDebito' in taxasInput
      ? taxasInput
      : taxasInput
        ? taxasMaquininhaEfetivas(taxasInput as Pick<LojaInfo, 'taxasMaquininha'>)
        : TAXAS_MAQUININHA_PADRAO;
  const map = new Map<string, Omit<TipoPagamentoResumo, 'taxaPercent' | 'valorTaxa' | 'liquido'>>();

  for (const venda of vendas) {
    const nome = (venda.pagamento || 'Outro').trim() || 'Outro';
    const fat = venda.total || 0;
    const prev = map.get(nome);
    if (prev) {
      prev.quantidade += 1;
      prev.faturamento += fat;
    } else {
      map.set(nome, { pagamento: nome, quantidade: 1, faturamento: fat });
    }
  }

  const ordenados = [...map.values()].sort((a, b) => {
    const ia = ORDEM_PAGAMENTO.indexOf(a.pagamento as FormaPagamento);
    const ib = ORDEM_PAGAMENTO.indexOf(b.pagamento as FormaPagamento);
    if (ia !== -1 || ib !== -1) {
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    }
    return b.faturamento - a.faturamento || a.pagamento.localeCompare(b.pagamento, 'pt-BR');
  });

  return ordenados.map((row) => completarResumoPagamentoTaxas(row, taxas));
}

export interface FaturamentoBrutoLiquido {
  bruto: number;
  taxas: number;
  liquido: number;
}

/** Bruto = vendas; líquido = bruto menos taxas da maquininha (débito/crédito). */
export function faturamentoBrutoLiquido(
  vendas: Venda[],
  taxasInput?: TaxasMaquininha | Pick<LojaInfo, 'taxasMaquininha'>,
): FaturamentoBrutoLiquido {
  const rows = relatorioTiposPagamento(vendas, taxasInput);
  const bruto = rows.reduce((s, r) => s + r.faturamento, 0);
  const taxas = rows.reduce((s, r) => s + r.valorTaxa, 0);
  const liquido = rows.reduce((s, r) => s + r.liquido, 0);
  return { bruto, taxas, liquido };
}

export interface MesConcluidoResumo {
  ano: number;
  /** 0 = janeiro */
  mes: number;
  label: string;
  quantidade: number;
  bruto: number;
  taxas: number;
  liquido: number;
}

/** Meses de calendário até o mês de `dataRef` (inclui o mês atual), com faturamento bruto/líquido. */
export function relatorioMesesConcluidos(
  vendas: Venda[],
  taxasInput?: TaxasMaquininha | Pick<LojaInfo, 'taxasMaquininha'>,
  dataRef = new Date(),
): MesConcluidoResumo[] {
  const refY = dataRef.getFullYear();
  const refM = dataRef.getMonth();
  const porMes = new Map<string, Venda[]>();

  for (const v of vendas) {
    const d = vendaDate(v);
    if (Number.isNaN(d.getTime())) continue;
    const y = d.getFullYear();
    const m = d.getMonth();
    if (y > refY || (y === refY && m > refM)) continue;

    const key = `${y}-${String(m + 1).padStart(2, '0')}`;
    const list = porMes.get(key);
    if (list) list.push(v);
    else porMes.set(key, [v]);
  }

  const resultado: MesConcluidoResumo[] = [];
  for (const [key, list] of porMes) {
    const [ys, ms] = key.split('-').map(Number);
    if (!ys || !ms) continue;
    const refMes = new Date(ys, ms - 1, 1);
    const { bruto, taxas, liquido } = faturamentoBrutoLiquido(list, taxasInput);
    resultado.push({
      ano: ys,
      mes: ms - 1,
      label: refMes.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }),
      quantidade: list.length,
      bruto,
      taxas,
      liquido,
    });
  }

  resultado.sort((a, b) => b.ano - a.ano || b.mes - a.mes);
  return resultado;
}
