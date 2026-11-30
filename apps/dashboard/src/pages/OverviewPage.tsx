import { useMemo, useState } from 'react';
import type { Categoria, LojaInfo, Produto, Venda } from '@gtech/shared';
import {
  faturamentoBrutoLiquido,
  rankingCombinacoesPorCategoria,
  resumoVendas,
  vendasDoAno,
  vendasDoDia,
  vendasDoMes,
} from '@gtech/shared';

export function OverviewPage({
  vendas,
  loja,
  produtos,
  categorias,
}: {
  vendas: Venda[];
  loja: LojaInfo;
  produtos: Produto[];
  categorias: Categoria[];
}) {
  const [periodoRanking, setPeriodoRanking] = useState<'dia' | 'mes' | 'ano'>('mes');
  const resumo = resumoVendas(vendas);
  const hoje = vendasDoDia(vendas, resumo.ref);
  const ticketMedio = hoje.length ? resumo.faturamentoDiario / hoje.length : 0;

  const recebimentoDia = useMemo(
    () => faturamentoBrutoLiquido(vendasDoDia(vendas, resumo.ref), loja),
    [vendas, resumo.ref, loja],
  );
  const recebimentoMes = useMemo(
    () => faturamentoBrutoLiquido(vendasDoMes(vendas, resumo.ref), loja),
    [vendas, resumo.ref, loja],
  );
  const recebimentoAno = useMemo(
    () => faturamentoBrutoLiquido(vendasDoAno(vendas, resumo.ref), loja),
    [vendas, resumo.ref, loja],
  );
  const vendasRanking =
    periodoRanking === 'dia' ? hoje : periodoRanking === 'ano' ? vendasDoAno(vendas, resumo.ref) : vendasDoMes(vendas, resumo.ref);
  const ranking = useMemo(
    () => rankingCombinacoesPorCategoria(vendasRanking, produtos, categorias, 8),
    [vendasRanking, produtos, categorias],
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-white">Visão geral</h1>
        <p className="text-sm text-slate-400">Faturamento e volume de itens vendidos.</p>
      </div>

      <section>
        <h2 className="text-xs font-black uppercase text-slate-500 tracking-wider mb-3">Faturamento</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard label="Diário (hoje)" value={`R$ ${resumo.faturamentoDiario.toFixed(2)}`} accent="text-emerald-400" />
          <StatCard label="Mensal" value={`R$ ${resumo.faturamentoMensal.toFixed(2)}`} accent="text-emerald-400" sub={resumo.labelMes} />
          <StatCard label="Anual" value={`R$ ${resumo.faturamentoAnual.toFixed(2)}`} accent="text-emerald-400" sub={String(resumo.ref.getFullYear())} />
        </div>
      </section>

      <section>
        <h2 className="text-xs font-black uppercase text-slate-500 tracking-wider mb-3">Bruto e líquido</h2>
        <p className="text-xs text-slate-500 mb-3 -mt-1">
          Estimativa com taxas de débito/crédito do histórico (PIX e dinheiro entram sem desconto).
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <RecebimentoCard label="Hoje" dados={recebimentoDia} />
          <RecebimentoCard label="Mês" dados={recebimentoMes} sub={resumo.labelMes} />
          <RecebimentoCard label="Ano" dados={recebimentoAno} sub={String(resumo.ref.getFullYear())} />
        </div>
      </section>

      <section>
        <h2 className="text-xs font-black uppercase text-slate-500 tracking-wider mb-3">Volume</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="Itens vendidos no mês" value={String(resumo.itensVendidosMes)} accent="text-indigo-400" sub={resumo.labelMes} />
          <StatCard label="Vendas hoje" value={String(resumo.vendasHoje)} accent="text-indigo-400" />
          <StatCard label="Vendas no mês" value={String(resumo.vendasMes)} accent="text-indigo-400" />
          <StatCard label="Ticket médio (hoje)" value={`R$ ${ticketMedio.toFixed(2)}`} accent="text-amber-400" />
        </div>
      </section>

      <section className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="p-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800">
          <div>
            <h2 className="text-sm font-bold text-slate-200">Combinações que mais vendem</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Cada produto na ordem do cardápio, com o ranking dos recheios ou combinações.
            </p>
          </div>
          <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs font-bold">
            {(
              [
                ['dia', 'Hoje'],
                ['mes', 'Mês'],
                ['ano', 'Ano'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPeriodoRanking(id)}
                className={`px-3 py-1.5 rounded-lg ${periodoRanking === id ? 'bg-indigo-600 text-white' : 'text-slate-400'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {ranking.length === 0 ? (
          <p className="p-6 text-sm text-slate-500 text-center">Nenhuma combinação neste período.</p>
        ) : (
          <div className="divide-y divide-slate-800">
            {ranking.map((cat) => (
              <div key={cat.categoriaId}>
                <div className="px-4 py-3 flex items-center gap-2 bg-slate-950">
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: cat.cor }} />
                  <h3 className="text-sm font-black uppercase tracking-wide text-white truncate">{cat.categoriaNome}</h3>
                  <span className="ml-auto text-sm font-mono font-bold text-slate-400 shrink-0">{cat.totalQuantidade} un.</span>
                </div>
                <div className="divide-y divide-slate-800">
                  {cat.produtos.map((prod) => {
                    const soProduto = prod.combinacoes.length === 1 && prod.combinacoes[0].complementos.length === 0;
                    return (
                      <div key={prod.produtoId}>
                        <div className="px-4 py-3 flex items-center justify-between gap-4 bg-slate-800/40">
                          <p className="text-base font-black text-white">{prod.produto}</p>
                          <p className="font-mono text-base font-black text-white shrink-0">{prod.totalQuantidade}</p>
                        </div>
                        {!soProduto && (
                          <ol>
                            {prod.combinacoes.map((row, idx) => {
                              const pct = prod.totalQuantidade ? (row.quantidade / prod.totalQuantidade) * 100 : 0;
                              return (
                                <li key={row.chave} className="px-4 py-3 border-t border-slate-800/80">
                                  <div className="flex items-center gap-3">
                                    <span
                                      className={`inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-black shrink-0 ${
                                        idx === 0 ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-300'
                                      }`}
                                    >
                                      {idx + 1}
                                    </span>
                                    <p className="text-base text-slate-100 min-w-0 flex-1 leading-snug">
                                      {row.complementos.length > 0 ? row.complementos.join(' + ') : 'Sem complemento'}
                                    </p>
                                    <p className="font-mono text-lg font-black text-indigo-300 w-12 text-right shrink-0">{row.quantidade}</p>
                                  </div>
                                  <div className="mt-2 ml-10 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${idx === 0 ? 'bg-amber-400' : 'bg-indigo-500'}`}
                                      style={{ width: `${Math.max(pct, 2)}%` }}
                                    />
                                  </div>
                                </li>
                              );
                            })}
                          </ol>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
        <h2 className="text-sm font-bold text-slate-300 mb-3">Últimas vendas do dia</h2>
        {hoje.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhuma venda registrada hoje.</p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {hoje.slice(0, 8).map((v) => {
              const qtd = (v.itens || []).reduce((s, it) => s + (it.quantidade || 1), 0);
              return (
                <li key={v.id} className="py-2 flex justify-between text-sm gap-2">
                  <span>
                    <span className="font-mono font-bold text-amber-400 mr-2">#{v.senha}</span>
                    {v.hora}
                    <span className="text-slate-500 ml-1">({qtd} it.)</span>
                  </span>
                  <span className="font-mono text-emerald-400 shrink-0">R$ {v.total.toFixed(2)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function RecebimentoCard({
  label,
  dados,
  sub,
}: {
  label: string;
  dados: { bruto: number; taxas: number; liquido: number };
  sub?: string;
}) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
      <div>
        <p className="text-[11px] font-bold uppercase text-slate-500 tracking-wide">{label}</p>
        {sub && <p className="text-[10px] text-slate-600 capitalize mt-0.5">{sub}</p>}
      </div>
      <div className="flex justify-between items-baseline gap-2 text-sm">
        <span className="text-slate-500 font-bold">Bruto</span>
        <span className="font-mono font-black text-emerald-400">R$ {dados.bruto.toFixed(2)}</span>
      </div>
      {dados.taxas > 0 && (
        <div className="flex justify-between items-baseline gap-2 text-xs">
          <span className="text-slate-500">Taxas est.</span>
          <span className="font-mono text-red-400/90">−R$ {dados.taxas.toFixed(2)}</span>
        </div>
      )}
      <div className="flex justify-between items-baseline gap-2 pt-1 border-t border-slate-800">
        <span className="text-slate-400 font-bold text-sm">Líquido</span>
        <span className="font-mono font-black text-amber-300 text-lg">R$ {dados.liquido.toFixed(2)}</span>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  accent,
  sub,
}: {
  label: string;
  value: string;
  accent: string;
  sub?: string;
}) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
      <p className="text-[11px] font-bold uppercase text-slate-500 tracking-wide">{label}</p>
      {sub && <p className="text-[10px] text-slate-600 capitalize mt-0.5">{sub}</p>}
      <p className={`text-2xl font-black mt-1 ${accent}`}>{value}</p>
    </div>
  );
}
