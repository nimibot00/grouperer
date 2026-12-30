import { useRef, useState } from "react";
import type { InputController } from "../net/inputController.js";

export const TOUCH_STICK_RADIUS = 56;

export function isTouchDevice(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const coarse =
      typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
    const hasTouch =
      "ontouchstart" in window ||
      (typeof navigator !== "undefined" && navigator.maxTouchPoints > 0);
    return Boolean(coarse || hasTouch);
  } catch {
    return false;
  }
}

export function useIsTouchDevice(): boolean {
  const [touch] = useState(isTouchDevice);
  return touch;
}

interface StickPointerState {
  pointerId: number | null;
  originX: number;
  originY: number;
}

const IDLE_BASE_STYLE: React.CSSProperties = {
  left: "calc(env(safe-area-inset-left, 0px) + 1.25rem)",
  bottom: "calc(env(safe-area-inset-bottom, 0px) + 1.25rem)",
};

function clampKnob(dx: number, dy: number, radius: number): { x: number; y: number } {
  const magnitude = Math.hypot(dx, dy);
  if (magnitude <= radius || magnitude <= 1e-6) return { x: dx, y: dy };
  return { x: (dx / magnitude) * radius, y: (dy / magnitude) * radius };
}

export interface TouchControlsProps {
  readonly controller: InputController;
  readonly forceTouch?: boolean;
  readonly disabled?: boolean;
}

/**
 * Multi-touch twin-stick overlay (C2 section 3, C9 section 6). Pointer capture keeps each
 * stick/button tied to its pointer id; sticks ignore touches starting on buttons.
 */
export function TouchControls({
  controller,
  forceTouch = false,
  disabled = false,
}: TouchControlsProps): React.JSX.Element | null {
  const deviceTouch = useIsTouchDevice();
  const visible = forceTouch || deviceTouch;

  const moveState = useRef<StickPointerState>({ pointerId: null, originX: 0, originY: 0 });
  const aimState = useRef<StickPointerState>({ pointerId: null, originX: 0, originY: 0 });
  const moveActiveBase = useRef<HTMLDivElement | null>(null);
  const moveKnob = useRef<HTMLDivElement | null>(null);
  const aimActiveBase = useRef<HTMLDivElement | null>(null);
  const aimKnob = useRef<HTMLDivElement | null>(null);
  const moveIdle = useRef<HTMLDivElement | null>(null);
  const aimIdle = useRef<HTMLDivElement | null>(null);
  const dashPointer = useRef<number | null>(null);
  const interactPointer = useRef<number | null>(null);
  const [dashActive, setDashActive] = useState(false);
  const [interactActive, setInteractActive] = useState(false);

  if (!visible || disabled) return null;

  const showActive = (
    idle: HTMLDivElement | null,
    base: HTMLDivElement | null,
    knob: HTMLDivElement | null,
    originX: number,
    originY: number,
  ): void => {
    if (idle !== null) idle.style.opacity = "0";
    if (base !== null) {
      base.style.opacity = "0.9";
      base.style.left = `${String(originX)}px`;
      base.style.top = `${String(originY)}px`;
    }
    if (knob !== null) {
      knob.style.opacity = "1";
      knob.style.left = `${String(originX)}px`;
      knob.style.top = `${String(originY)}px`;
      knob.style.transform = "translate(-50%, -50%)";
    }
  };

  const hideActive = (
    idle: HTMLDivElement | null,
    base: HTMLDivElement | null,
    knob: HTMLDivElement | null,
  ): void => {
    if (idle !== null) idle.style.opacity = "0.35";
    if (base !== null) base.style.opacity = "0";
    if (knob !== null) knob.style.opacity = "0";
  };

  const startStick = (
    event: React.PointerEvent<HTMLDivElement>,
    state: React.MutableRefObject<StickPointerState>,
    idle: HTMLDivElement | null,
    base: HTMLDivElement | null,
    knob: HTMLDivElement | null,
    onStart: () => void,
  ): void => {
    if (state.current.pointerId !== null) return;
    event.preventDefault();
    event.stopPropagation();
    state.current.pointerId = event.pointerId;
    state.current.originX = event.clientX;
    state.current.originY = event.clientY;
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture is best-effort (older browsers/jsdom).
    }
    showActive(idle, base, knob, event.clientX, event.clientY);
    onStart();
  };

  const moveStick = (
    event: React.PointerEvent<HTMLDivElement>,
    state: React.MutableRefObject<StickPointerState>,
    knob: HTMLDivElement | null,
    onMove: (dx: number, dy: number) => void,
  ): void => {
    if (state.current.pointerId !== event.pointerId) return;
    event.preventDefault();
    const dx = event.clientX - state.current.originX;
    const dy = event.clientY - state.current.originY;
    const visual = clampKnob(dx, dy, TOUCH_STICK_RADIUS);
    if (knob !== null) {
      knob.style.transform = `translate(calc(-50% + ${String(visual.x)}px), calc(-50% + ${String(visual.y)}px))`;
    }
    onMove(dx, dy);
  };

  const endStick = (
    event: React.PointerEvent<HTMLDivElement>,
    state: React.MutableRefObject<StickPointerState>,
    idle: HTMLDivElement | null,
    base: HTMLDivElement | null,
    knob: HTMLDivElement | null,
    onEnd: () => void,
  ): void => {
    if (state.current.pointerId !== event.pointerId) return;
    state.current.pointerId = null;
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore missing capture.
    }
    hideActive(idle, base, knob);
    onEnd();
  };

  const startButton = (
    event: React.PointerEvent<HTMLButtonElement>,
    pointerRef: React.MutableRefObject<number | null>,
    pressed: (value: boolean) => void,
    onDown: () => void,
  ): void => {
    event.preventDefault();
    event.stopPropagation();
    pointerRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Ignore missing capture.
    }
    pressed(true);
    onDown();
  };

  const endButton = (
    event: React.PointerEvent<HTMLButtonElement>,
    pointerRef: React.MutableRefObject<number | null>,
    pressed: (value: boolean) => void,
    onUp: () => void,
  ): void => {
    if (pointerRef.current !== event.pointerId) return;
    pointerRef.current = null;
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore missing capture.
    }
    pressed(false);
    onUp();
  };

  return (
    <div
      data-testid="touch-controls"
      className="pointer-events-none absolute inset-0 z-[5]"
      style={{ touchAction: "none", userSelect: "none" }}
    >
      <span className="sr-only">Touch controls: left stick moves, right stick aims and fires.</span>
      {/* Left half move zone + floating stick */}
      <div
        data-testid="touch-move-zone"
        className="pointer-events-auto absolute inset-y-0 left-0 w-1/2"
        style={{ touchAction: "none" }}
        onPointerDown={(event) =>
          startStick(
            event,
            moveState,
            moveIdle.current,
            moveActiveBase.current,
            moveKnob.current,
            () => controller.setTouchMove(0, 0),
          )
        }
        onPointerMove={(event) =>
          moveStick(event, moveState, moveKnob.current, (dx, dy) =>
            controller.setTouchMove(dx, dy, TOUCH_STICK_RADIUS),
          )
        }
        onPointerUp={(event) =>
          endStick(
            event,
            moveState,
            moveIdle.current,
            moveActiveBase.current,
            moveKnob.current,
            () => controller.setTouchMove(0, 0),
          )
        }
        onPointerCancel={(event) =>
          endStick(
            event,
            moveState,
            moveIdle.current,
            moveActiveBase.current,
            moveKnob.current,
            () => controller.setTouchMove(0, 0),
          )
        }
        onLostPointerCapture={(event) =>
          endStick(
            event,
            moveState,
            moveIdle.current,
            moveActiveBase.current,
            moveKnob.current,
            () => controller.setTouchMove(0, 0),
          )
        }
      />
      {/* Right half aim/fire zone */}
      <div
        data-testid="touch-aim-zone"
        className="pointer-events-auto absolute inset-y-0 right-0 w-1/2"
        style={{ touchAction: "none" }}
        onPointerDown={(event) =>
          startStick(event, aimState, aimIdle.current, aimActiveBase.current, aimKnob.current, () =>
            controller.setTouchAim(0, 0, false),
          )
        }
        onPointerMove={(event) =>
          moveStick(event, aimState, aimKnob.current, (dx, dy) =>
            controller.setTouchAim(dx, dy, true, TOUCH_STICK_RADIUS),
          )
        }
        onPointerUp={(event) =>
          endStick(event, aimState, aimIdle.current, aimActiveBase.current, aimKnob.current, () =>
            controller.setTouchAim(0, 0, false),
          )
        }
        onPointerCancel={(event) =>
          endStick(event, aimState, aimIdle.current, aimActiveBase.current, aimKnob.current, () =>
            controller.setTouchAim(0, 0, false),
          )
        }
        onLostPointerCapture={(event) =>
          endStick(event, aimState, aimIdle.current, aimActiveBase.current, aimKnob.current, () =>
            controller.setTouchAim(0, 0, false),
          )
        }
      />

      {/* Default idle stick bases (semi-transparent, non-hiding) */}
      <div
        ref={moveIdle}
        aria-hidden="true"
        className="pointer-events-none absolute h-28 w-28 rounded-full border-2 border-parchment-200/50 bg-night-900/30"
        style={{ ...IDLE_BASE_STYLE, opacity: 0.35, transform: "translate(0, 0)" }}
      >
        <span className="absolute top-1/2 left-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full bg-parchment-200/40" />
      </div>
      <div
        ref={aimIdle}
        aria-hidden="true"
        className="pointer-events-none absolute h-28 w-28 rounded-full border-2 border-lantern-300/50 bg-night-900/30"
        style={{
          right: "calc(env(safe-area-inset-right, 0px) + 1.25rem)",
          bottom: "calc(env(safe-area-inset-bottom, 0px) + 1.25rem)",
          opacity: 0.35,
        }}
      >
        <span className="absolute top-1/2 left-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full bg-lantern-300/40" />
      </div>

      {/* Active floating stick bases + knobs */}
      <div
        ref={moveActiveBase}
        aria-hidden="true"
        className="pointer-events-none absolute h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-parchment-200/70 bg-night-900/50"
        style={{ opacity: 0 }}
      />
      <div
        ref={moveKnob}
        aria-hidden="true"
        className="pointer-events-none absolute h-12 w-12 rounded-full bg-parchment-200/80 shadow-lg"
        style={{ opacity: 0, transform: "translate(-50%, -50%)" }}
      />
      <div
        ref={aimActiveBase}
        aria-hidden="true"
        className="pointer-events-none absolute h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-lantern-300/80 bg-night-900/50"
        style={{ opacity: 0 }}
      />
      <div
        ref={aimKnob}
        aria-hidden="true"
        className="pointer-events-none absolute h-12 w-12 rounded-full bg-lantern-300/90 shadow-lg"
        style={{ opacity: 0, transform: "translate(-50%, -50%)" }}
      />

      {/* Action buttons clear of the lower corners and safe areas */}
      <button
        type="button"
        aria-label="Interact"
        data-testid="touch-interact"
        className={`pointer-events-auto absolute flex min-h-14 min-w-14 items-center justify-center rounded-full border-2 px-3 text-xs font-bold uppercase shadow-lg ${
          interactActive
            ? "border-teal-300 bg-teal-400/70 text-night-950"
            : "border-teal-400/70 bg-night-900/80 text-teal-200"
        }`}
        style={{
          left: "50%",
          bottom: "calc(env(safe-area-inset-bottom, 0px) + 1.5rem)",
          transform: "translateX(calc(-100% - 0.75rem))",
        }}
        onPointerDown={(event) =>
          startButton(event, interactPointer, setInteractActive, () =>
            controller.setTouchInteract(true),
          )
        }
        onPointerUp={(event) =>
          endButton(event, interactPointer, setInteractActive, () =>
            controller.setTouchInteract(false),
          )
        }
        onPointerCancel={(event) =>
          endButton(event, interactPointer, setInteractActive, () =>
            controller.setTouchInteract(false),
          )
        }
        onLostPointerCapture={(event) =>
          endButton(event, interactPointer, setInteractActive, () =>
            controller.setTouchInteract(false),
          )
        }
        onContextMenu={(event) => event.preventDefault()}
      >
        Interact
      </button>
      <button
        type="button"
        aria-label="Dash"
        data-testid="touch-dash"
        className={`pointer-events-auto absolute flex min-h-14 min-w-14 items-center justify-center rounded-full border-2 px-3 text-xs font-bold uppercase shadow-lg ${
          dashActive
            ? "border-lantern-200 bg-lantern-300/80 text-night-950"
            : "border-lantern-400/70 bg-night-900/80 text-lantern-200"
        }`}
        style={{
          left: "50%",
          bottom: "calc(env(safe-area-inset-bottom, 0px) + 1.5rem)",
          transform: "translateX(0.75rem)",
        }}
        onPointerDown={(event) =>
          startButton(event, dashPointer, setDashActive, () => controller.pressTouchDash())
        }
        onPointerUp={(event) => endButton(event, dashPointer, setDashActive, () => {})}
        onPointerCancel={(event) => endButton(event, dashPointer, setDashActive, () => {})}
        onLostPointerCapture={(event) => endButton(event, dashPointer, setDashActive, () => {})}
        onContextMenu={(event) => event.preventDefault()}
      >
        Dash
      </button>
    </div>
  );
}
