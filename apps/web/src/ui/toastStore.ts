export type ToastTone = "info" | "success" | "error";

export interface ToastItem {
  readonly id: number;
  readonly tone: ToastTone;
  readonly message: string;
}

export interface ToastStore {
  add(message: string, tone?: ToastTone): number;
  dismiss(id: number): void;
  clear(): void;
  subscribe(listener: () => void): () => void;
  getToasts(): readonly ToastItem[];
}

export function createToastStore(): ToastStore {
  let toasts: ToastItem[] = [];
  let nextId = 1;
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of listeners) listener();
  };
  return {
    add(message, tone = "info") {
      const id = nextId;
      nextId += 1;
      toasts = [...toasts, { id, tone, message }];
      notify();
      return id;
    },
    dismiss(id) {
      const next = toasts.filter((toast) => toast.id !== id);
      if (next.length === toasts.length) return;
      toasts = next;
      notify();
    },
    clear() {
      if (toasts.length === 0) return;
      toasts = [];
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getToasts() {
      return toasts;
    },
  };
}

export const toastStore = createToastStore();
