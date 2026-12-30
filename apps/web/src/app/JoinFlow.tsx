import { normalizeDisplayName } from "@grouperer/protocol";
import { type FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { errorCopy } from "../lib/errors.js";
import { loadRememberedName, rememberName } from "../lib/storage.js";
import { emitCommand } from "../net/client.js";
import { toastStore } from "../ui/toastStore.js";
import type { CommandSender } from "./types.js";

const ROOM_CODE_LENGTH = 6;

function formatCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, ROOM_CODE_LENGTH);
}

function isValidCode(code: string): boolean {
  return /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/.test(code);
}

function Shell({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col justify-center gap-8 px-4 py-8 sm:px-6">
      {children}
    </main>
  );
}

function NameField({
  value,
  onChange,
  error,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly error?: string | undefined;
}): React.JSX.Element {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium text-parchment-200">
      Your name
      <input
        name="name"
        type="text"
        autoComplete="nickname"
        maxLength={20}
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error !== undefined}
        aria-describedby={error !== undefined ? "name-error" : undefined}
        className="min-h-11 rounded-lg border border-night-700 bg-night-900 px-3 text-base text-parchment-50 placeholder:text-slate-500"
        placeholder="Lantern keeper"
      />
      {error !== undefined ? (
        <span id="name-error" className="text-xs text-danger-400" role="alert">
          {error}
        </span>
      ) : null}
    </label>
  );
}

export function LandingPage({
  send = emitCommand,
}: {
  readonly send?: CommandSender;
}): React.JSX.Element {
  const [name, setName] = useState(loadRememberedName);
  const [code, setCode] = useState("");
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [codeError, setCodeError] = useState<string | undefined>(undefined);
  const [pending, setPending] = useState<"create" | "join" | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const resolveName = (): string | null => {
    const normalized = normalizeDisplayName(name);
    if (normalized === null) {
      setNameError("Use 1–20 letters, numbers, spaces or ' . _ - characters.");
      return null;
    }
    setNameError(undefined);
    rememberName(normalized);
    setName(normalized);
    return normalized;
  };

  const runCommand = async (kind: "create" | "join", command: string, payload: unknown) => {
    setPending(kind);
    setServerError(null);
    const result = await send(command, payload);
    if (result.ok) {
      // Snapshot drives the next screen; stay in a pending state until it arrives.
      return;
    }
    setPending(null);
    const message = errorCopy(result.error.code, result.error.message);
    setServerError(message);
    if (message.length > 0) toastStore.add(message, "error");
  };

  const handleCreate = (event: FormEvent) => {
    event.preventDefault();
    const normalized = resolveName();
    if (normalized === null) return;
    void runCommand("create", "room:create", { name: normalized });
  };

  const handleJoin = (event: FormEvent) => {
    event.preventDefault();
    const normalized = resolveName();
    if (normalized === null) return;
    const formatted = formatCode(code);
    if (!isValidCode(formatted)) {
      setCodeError("Enter the 6-character room code.");
      return;
    }
    setCodeError(undefined);
    setCode(formatted);
    void runCommand("join", "room:join", { code: formatted, name: normalized });
  };

  return (
    <Shell>
      <header className="text-center">
        <p className="text-xs font-semibold tracking-[0.3em] text-lantern-400 uppercase">
          1–4 player co-op roguelike
        </p>
        <h1 className="mt-2 font-display text-5xl font-bold tracking-tight text-lantern-300 sm:text-6xl">
          Grouperer
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-base text-parchment-200">
          Follow the lantern map with up to 4 friends. Aim and blast the Gloom, shove trouble out of
          the way, and revive friends. Clear rooms, pick a shared boon, beat The Long Night.
        </p>
      </header>

      <div className="grid gap-5 md:grid-cols-2">
        <form
          onSubmit={handleCreate}
          className="flex flex-col gap-4 rounded-2xl border border-night-700 bg-night-900/80 p-5 shadow-lg shadow-black/30"
        >
          <h2 className="font-display text-xl font-semibold text-parchment-50">Create a room</h2>
          <NameField value={name} onChange={setName} error={nameError} />
          <button
            type="submit"
            disabled={pending !== null}
            className="min-h-11 rounded-lg bg-lantern-400 px-4 py-2 font-semibold text-night-950 hover:bg-lantern-300 disabled:cursor-wait disabled:opacity-60"
          >
            {pending === "create" ? "Creating room…" : "Create room"}
          </button>
          <p className="text-xs text-slate-400">You become the host. Up to 4 Grouperers total.</p>
        </form>

        <form
          onSubmit={handleJoin}
          className="flex flex-col gap-4 rounded-2xl border border-night-700 bg-night-900/80 p-5 shadow-lg shadow-black/30"
        >
          <h2 className="font-display text-xl font-semibold text-parchment-50">Join a room</h2>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-parchment-200">
            Room code
            <input
              name="code"
              type="text"
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              maxLength={ROOM_CODE_LENGTH}
              value={code}
              onChange={(event) => setCode(formatCode(event.target.value))}
              aria-invalid={codeError !== undefined}
              aria-describedby={codeError !== undefined ? "code-error" : undefined}
              className="min-h-11 rounded-lg border border-night-700 bg-night-900 px-3 font-mono text-base tracking-[0.25em] text-parchment-50 uppercase placeholder:tracking-normal placeholder:text-slate-500"
              placeholder="ABCDEF"
            />
            {codeError !== undefined ? (
              <span id="code-error" className="text-xs text-danger-400" role="alert">
                {codeError}
              </span>
            ) : null}
          </label>
          <button
            type="submit"
            disabled={pending !== null}
            className="min-h-11 rounded-lg border border-lantern-400/70 bg-night-800 px-4 py-2 font-semibold text-lantern-200 hover:border-lantern-300 hover:bg-night-700 disabled:cursor-wait disabled:opacity-60"
          >
            {pending === "join" ? "Joining…" : "Join"}
          </button>
          {serverError !== null && pending === null ? (
            <p className="text-xs text-danger-400" role="alert">
              {serverError}
            </p>
          ) : null}
        </form>
      </div>

      <section
        aria-labelledby="how-to-play"
        className="rounded-2xl border border-night-700/80 bg-night-900/50 p-5"
      >
        <h2 id="how-to-play" className="font-display text-lg font-semibold text-lantern-200">
          How to play
        </h2>
        <ol className="mt-3 grid gap-2 text-sm text-parchment-200 sm:grid-cols-3">
          <li className="rounded-lg bg-night-800/70 p-3">
            <span className="font-semibold text-lantern-300">1. Follow the map.</span> Vote with up
            to 4 friends on the next room.
          </li>
          <li className="rounded-lg bg-night-800/70 p-3">
            <span className="font-semibold text-lantern-300">2. Fight the Gloom.</span> Aim and
            blast, dash-shove trouble, and revive downed friends.
          </li>
          <li className="rounded-lg bg-night-800/70 p-3">
            <span className="font-semibold text-lantern-300">3. Beat the night.</span> Clear rooms,
            pick shared boons, and defeat The Long Night.
          </li>
        </ol>
      </section>
    </Shell>
  );
}

type InviteState =
  | { readonly kind: "form" }
  | { readonly kind: "joining" }
  | { readonly kind: "blocked"; readonly title: string; readonly message: string };

const BLOCKED_TITLES: Readonly<Record<string, string>> = {
  ROOM_NOT_FOUND: "Room not found",
  ROOM_FULL: "Room is full",
  RUN_IN_PROGRESS: "Run in progress",
};

export function InvitePage({
  code: rawCode,
  send = emitCommand,
}: {
  readonly code: string;
  readonly send?: CommandSender;
}): React.JSX.Element {
  const code = formatCode(rawCode);
  const validCode = isValidCode(code);
  const [name, setName] = useState(loadRememberedName);
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [state, setState] = useState<InviteState>({ kind: "form" });
  const [serverError, setServerError] = useState<string | null>(null);

  if (!validCode) {
    return (
      <Shell>
        <section className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-2xl border border-night-700 bg-night-900/80 p-6 text-center">
          <h1 className="font-display text-2xl font-bold text-danger-400">Invalid invite link</h1>
          <p className="text-sm text-parchment-200">
            That room code does not look right. Ask the host for a fresh invite link.
          </p>
          <Link
            to="/"
            className="min-h-11 rounded-lg bg-lantern-400 px-4 py-2 font-semibold text-night-950"
          >
            Back to home
          </Link>
        </section>
      </Shell>
    );
  }

  if (state.kind === "blocked") {
    return (
      <Shell>
        <section className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-2xl border border-night-700 bg-night-900/80 p-6 text-center">
          <p className="font-mono text-sm tracking-[0.25em] text-lantern-300">{code}</p>
          <h1 className="font-display text-2xl font-bold text-parchment-50">{state.title}</h1>
          <p className="text-sm text-parchment-200" role="alert">
            {state.message}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              className="min-h-11 rounded-lg bg-lantern-400 px-4 py-2 font-semibold text-night-950"
              onClick={() => setState({ kind: "form" })}
            >
              Try again
            </button>
            <Link
              to="/"
              className="min-h-11 rounded-lg border border-night-700 px-4 py-2 text-sm text-parchment-200"
            >
              Back to home
            </Link>
          </div>
        </section>
      </Shell>
    );
  }

  if (state.kind === "joining") {
    return (
      <Shell>
        <section className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-night-700 bg-night-900/80 p-6 text-center">
          <p className="font-mono text-sm tracking-[0.25em] text-lantern-300">{code}</p>
          <h1 className="font-display text-2xl font-bold text-parchment-50">
            Joining room {code}…
          </h1>
          <p className="text-sm text-parchment-200" role="status">
            Asking the host to open the door.
          </p>
        </section>
      </Shell>
    );
  }

  const handleJoin = async (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizeDisplayName(name);
    if (normalized === null) {
      setNameError("Use 1–20 letters, numbers, spaces or ' . _ - characters.");
      return;
    }
    setNameError(undefined);
    rememberName(normalized);
    setName(normalized);
    setServerError(null);
    setState({ kind: "joining" });
    const result = await send("room:join", { code, name: normalized });
    if (result.ok) return;
    const message = errorCopy(result.error.code, result.error.message);
    if (
      result.error.code === "ROOM_NOT_FOUND" ||
      result.error.code === "ROOM_FULL" ||
      result.error.code === "RUN_IN_PROGRESS"
    ) {
      setState({
        kind: "blocked",
        title: BLOCKED_TITLES[result.error.code] ?? "Cannot join room",
        message,
      });
      return;
    }
    setState({ kind: "form" });
    setServerError(message);
    if (message.length > 0) toastStore.add(message, "error");
  };

  return (
    <Shell>
      <section className="mx-auto flex w-full max-w-md flex-col gap-5 rounded-2xl border border-night-700 bg-night-900/80 p-6 shadow-lg shadow-black/30">
        <header className="text-center">
          <p className="text-xs font-semibold tracking-[0.25em] text-lantern-400 uppercase">
            Invited to Grouperer
          </p>
          <h1 className="mt-2 font-display text-3xl font-bold text-lantern-300">
            Join room {code}
          </h1>
        </header>
        <form onSubmit={handleJoin} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-parchment-200">
            Server code
            <input
              readOnly
              value={code}
              aria-readonly="true"
              className="min-h-11 rounded-lg border border-night-700 bg-night-800/60 px-3 font-mono text-base tracking-[0.25em] text-lantern-200"
            />
          </label>
          <NameField value={name} onChange={setName} error={nameError} />
          <button
            type="submit"
            className="min-h-11 rounded-lg bg-lantern-400 px-4 py-2 font-semibold text-night-950 hover:bg-lantern-300"
          >
            Join room
          </button>
          {serverError !== null ? (
            <p className="text-xs text-danger-400" role="alert">
              {serverError}
            </p>
          ) : null}
          <Link
            to="/"
            className="text-center text-xs text-slate-400 underline hover:text-parchment-200"
          >
            Back to home
          </Link>
        </form>
      </section>
    </Shell>
  );
}
