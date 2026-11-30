import assert from 'node:assert/strict';
import { PrintScheduler } from '../src/lib/printScheduler.ts';

type Gate = {
  promise: Promise<void>;
  resolve: () => void;
};

function gate(): Gate {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function setup() {
  const started: string[] = [];
  const gates = new Map<string, Gate>();
  const scheduler = new PrintScheduler<{ id: string }>(async (item) => {
    started.push(item.id);
    const hold = gate();
    gates.set(item.id, hold);
    await hold.promise;
  });
  return { scheduler, started, gates };
}

const missed: string[] = [];

{
  const { scheduler, started, gates } = setup();
  const autoA = scheduler.auto({ id: 'A' });
  assert.equal(scheduler.printingId, 'A');

  await scheduler.auto({ id: 'B' });
  await scheduler.auto({ id: 'C' });
  assert.equal(scheduler.waitingId, null, 'automático ocupado não acumula cupom');
  assert.deepEqual(started, ['A']);

  gates.get('A')!.resolve();
  await autoA;
  assert.equal(scheduler.printingId, null);
  assert.deepEqual(started, ['A'], 'B e C não saem depois só porque ficaram pendentes');
  missed.push('B', 'C');

  const clickB = scheduler.manual({ id: 'B' });
  assert.equal(scheduler.printingId, 'B');
  assert.equal(scheduler.waitingId, null, 'clique com impressora livre não deixa fila');
  gates.get('B')!.resolve();
  await clickB;

  const autoD = scheduler.auto({ id: 'D' });
  assert.equal(scheduler.printingId, 'D', 'pedido seguinte sai automaticamente');
  gates.get('D')!.resolve();
  await autoD;
  assert.deepEqual(started, ['A', 'B', 'D']);
}

{
  const { scheduler, started, gates } = setup();
  const autoA = scheduler.auto({ id: 'A' });
  await scheduler.auto({ id: 'B' });
  await scheduler.auto({ id: 'C' });

  const clickB = scheduler.manual({ id: 'B' });
  assert.equal(scheduler.waitingId, 'B');
  const clickC = scheduler.manual({ id: 'C' });
  assert.equal(scheduler.waitingId, 'C', 'novo clique apaga o cupom que estava esperando');
  assert.equal(scheduler.printingId, 'A');

  gates.get('A')!.resolve();
  await settle();
  await clickB;
  assert.equal(started.includes('B'), false, 'B foi descartado quando clicou em C');
  assert.equal(scheduler.printingId, 'C');

  const autoDuranteC = scheduler.auto({ id: 'D' });
  await autoDuranteC;
  assert.equal(started.includes('D'), false, 'automático não entra enquanto o clique ainda imprime');

  gates.get('C')!.resolve();
  await clickC;
  await autoA;
  assert.equal(scheduler.printingId, null);
  assert.equal(scheduler.waitingId, null);

  const autoD = scheduler.auto({ id: 'D' });
  assert.equal(scheduler.printingId, 'D', 'depois de limpar a fila o próximo é automático');
  gates.get('D')!.resolve();
  await autoD;
  assert.deepEqual(started, ['A', 'C', 'D']);
}

{
  const { scheduler, started, gates } = setup();
  const autoA = scheduler.auto({ id: 'A' });
  const clickB = scheduler.manual({ id: 'B' });
  assert.equal(scheduler.waitingId, 'B');
  const clickA = scheduler.manual({ id: 'A' });
  assert.equal(scheduler.waitingId, null, 'clique no cupom atual limpa a espera');

  gates.get('A')!.resolve();
  await autoA;
  await clickA;
  await clickB;
  assert.equal(scheduler.printingId, null);
  assert.deepEqual(started, ['A']);

  const autoE = scheduler.auto({ id: 'E' });
  assert.equal(scheduler.printingId, 'E');
  gates.get('E')!.resolve();
  await autoE;
  assert.deepEqual(started, ['A', 'E']);
}

console.log('printScheduler: 3 cenários ok. Cupons que não saíram sozinhos:', missed.join(', '));
