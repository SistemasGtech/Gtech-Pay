/**
 * Uma impressão por vez.
 * Pedido automático que chega com a impressora ocupada não entra na fila.
 * O clique em imprimir apaga o que estava esperando e fica só com esse cupom,
 * para o pedido seguinte poder sair sozinho.
 */
export class PrintScheduler<T extends { id: string }> {
  private busy = false;
  private printing: T | null = null;
  private nextManual: { item: T; resolvers: Array<() => void> } | null = null;
  private currentResolvers: Array<() => void> = [];

  private readonly print: (item: T) => Promise<void>;

  constructor(print: (item: T) => Promise<void>) {
    this.print = print;
  }

  get printingId(): string | null {
    return this.printing?.id ?? null;
  }

  /** Cupom do clique, no máximo um. Automáticos nunca ficam aqui. */
  get waitingId(): string | null {
    return this.nextManual?.item.id ?? null;
  }

  auto(item: T): Promise<void> {
    if (this.busy) return Promise.resolve();
    return this.run(item, []);
  }

  manual(item: T): Promise<void> {
    if (this.printing?.id === item.id) {
      this.dropWaiting();
      return new Promise((resolve) => {
        this.currentResolvers.push(resolve);
      });
    }
    if (this.nextManual?.item.id === item.id) {
      return new Promise((resolve) => {
        this.nextManual?.resolvers.push(resolve);
      });
    }
    this.dropWaiting();
    if (this.busy) {
      return new Promise((resolve) => {
        this.nextManual = { item, resolvers: [resolve] };
      });
    }
    return this.run(item, []);
  }

  private dropWaiting(): void {
    const dropped = this.nextManual;
    this.nextManual = null;
    dropped?.resolvers.forEach((resolve) => resolve());
  }

  private run(item: T, resolvers: Array<() => void>): Promise<void> {
    this.busy = true;
    this.printing = item;
    this.currentResolvers = resolvers;
    return this.print(item).finally(() => {
      const done = this.currentResolvers;
      this.currentResolvers = [];
      this.printing = null;
      done.forEach((resolve) => resolve());
      const follow = this.nextManual;
      this.nextManual = null;
      if (follow) return this.run(follow.item, follow.resolvers);
      this.busy = false;
    });
  }
}
