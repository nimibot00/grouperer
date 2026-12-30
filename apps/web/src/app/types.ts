export type CommandResult<T = undefined> =
  | { readonly ok: true; readonly data?: T }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } };

export type CommandSender = (name: string, payload?: unknown) => Promise<CommandResult>;
