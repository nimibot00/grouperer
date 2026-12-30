import type { PlayerSimState } from "@grouperer/sim";
import { aimStickVector, clampAxis, moveStickVector, normalize2D } from "./aim.js";
import type { RawInputSample } from "./inputSampler.js";

const MOVE_KEYS = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "ArrowUp",
  "ArrowLeft",
  "ArrowDown",
  "ArrowRight",
]);

export type AimResolver = (
  clientX: number,
  clientY: number,
  player: {
    readonly x: number;
    readonly z: number;
    readonly facingX: number;
    readonly facingZ: number;
  },
) => {
  readonly aimX: number;
  readonly aimY: number;
  readonly pointX?: number;
  readonly pointZ?: number;
} | null;

/**
 * Collects keyboard, mouse and touch intents for the 20 Hz sampler. Key/touch state is
 * cleared on blur, visibility change, blocking overlays and detach (C2 section 2–3).
 */
export class InputController {
  private readonly keys = new Set<string>();
  private dashQueued = false;
  private interactKey = false;
  private mouseFire = false;
  private pointerValid = false;
  private pointerX = 0;
  private pointerY = 0;
  private lastAimPoint = { x: 0, z: -3 };
  private blocked = false;
  private surface: HTMLElement | null = null;
  private detachListeners: (() => void) | null = null;

  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchAimX = 0;
  private touchAimY = 0;
  private touchAimActive = false;
  private touchDashQueued = false;
  private touchInteract = false;

  attach(surface?: HTMLElement): void {
    this.detach();
    this.surface = surface ?? null;
    const add = <K extends keyof WindowEventMap>(
      target: Window | Document | HTMLElement,
      type: K | string,
      listener: (event: Event) => void,
    ): (() => void) => {
      target.addEventListener(type, listener);
      return () => target.removeEventListener(type, listener);
    };
    const cleanups: (() => void)[] = [];

    cleanups.push(
      add(window, "keydown", (event) => {
        if (this.blocked) return;
        const keyboard = event as KeyboardEvent;
        if (isEditableTarget(keyboard.target)) return;
        if (
          !MOVE_KEYS.has(keyboard.code) &&
          keyboard.code !== "Space" &&
          keyboard.code !== "KeyE"
        ) {
          return;
        }
        if (MOVE_KEYS.has(keyboard.code) || keyboard.code === "Space") {
          keyboard.preventDefault();
        }
        if (keyboard.code === "Space") {
          if (!keyboard.repeat && !this.keys.has("Space")) this.dashQueued = true;
          this.keys.add("Space");
        } else if (keyboard.code === "KeyE") {
          this.keys.add("KeyE");
          this.interactKey = true;
        } else {
          this.keys.add(keyboard.code);
        }
      }),
    );
    cleanups.push(
      add(window, "keyup", (event) => {
        const keyboard = event as KeyboardEvent;
        this.keys.delete(keyboard.code);
        if (keyboard.code === "KeyE") this.interactKey = false;
      }),
    );
    cleanups.push(
      add(window, "blur", () => {
        this.clearHeld();
      }),
    );
    cleanups.push(
      add(document, "visibilitychange", () => {
        if (document.hidden) this.clearHeld();
      }),
    );
    const updatePointer = (event: Event): void => {
      const pointer = event as PointerEvent;
      if (
        pointer.pointerType !== undefined &&
        pointer.pointerType !== "" &&
        pointer.pointerType !== "mouse"
      ) {
        return;
      }
      if (this.blocked) return;
      this.pointerValid = true;
      this.pointerX = pointer.clientX;
      this.pointerY = pointer.clientY;
    };
    cleanups.push(add(window, "pointermove", updatePointer));
    cleanups.push(add(window, "mousemove", updatePointer));
    const clearFire = (): void => {
      this.mouseFire = false;
    };
    cleanups.push(add(window, "pointerup", clearFire));
    cleanups.push(add(window, "mouseup", clearFire));
    cleanups.push(add(window, "pointercancel", clearFire));

    if (this.surface !== null) {
      const onDown = (event: Event): void => {
        if (this.blocked) return;
        const pointer = event as PointerEvent;
        if (pointer.pointerType === "touch") return;
        if ("button" in pointer && pointer.button !== 0) return;
        updatePointer(event);
        this.mouseFire = true;
      };
      cleanups.push(add(this.surface, "pointerdown", onDown));
      cleanups.push(add(this.surface, "mousedown", onDown));
    }

    this.detachListeners = () => {
      for (const cleanup of cleanups) cleanup();
    };
  }

  detach(): void {
    this.detachListeners?.();
    this.detachListeners = null;
    this.surface = null;
    this.clearHeld();
  }

  setBlocked(blocked: boolean): void {
    this.blocked = blocked;
    if (blocked) this.clearHeld();
  }

  isBlocked(): boolean {
    return this.blocked;
  }

  getAimPoint(): { readonly x: number; readonly z: number } {
    return this.lastAimPoint;
  }

  clearHeld(): void {
    this.keys.clear();
    this.dashQueued = false;
    this.interactKey = false;
    this.mouseFire = false;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchAimX = 0;
    this.touchAimY = 0;
    this.touchAimActive = false;
    this.touchDashQueued = false;
    this.touchInteract = false;
  }

  setPointer(clientX: number, clientY: number): void {
    this.pointerValid = true;
    this.pointerX = clientX;
    this.pointerY = clientY;
  }

  setMouseFire(fire: boolean): void {
    this.mouseFire = fire;
  }

  setTouchMove(dx: number, dy: number, radius = 56): void {
    const vector = moveStickVector(dx, dy, radius);
    this.touchMoveX = vector.x;
    this.touchMoveY = vector.y;
  }

  setTouchAim(dx: number, dy: number, active: boolean, radius = 56): void {
    if (!active) {
      this.touchAimActive = false;
      this.touchAimX = 0;
      this.touchAimY = 0;
      return;
    }
    const vector = aimStickVector(dx, dy, radius);
    this.touchAimActive = vector.active;
    this.touchAimX = vector.x;
    this.touchAimY = vector.y;
  }

  pressTouchDash(): void {
    this.touchDashQueued = true;
  }

  setTouchInteract(held: boolean): void {
    this.touchInteract = held;
  }

  sampleRaw(
    predicted: PlayerSimState | null,
    aimResolver?: AimResolver | null,
  ): RawInputSample | null {
    if (this.blocked) return null;
    let moveX = 0;
    let moveY = 0;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) moveX += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) moveX -= 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) moveY += 1;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) moveY -= 1;
    moveX = clampAxis(moveX + this.touchMoveX);
    moveY = clampAxis(moveY + this.touchMoveY);

    const facing = predicted
      ? normalize2D(predicted.facingX, predicted.facingZ)
      : { x: 0, z: 0, length: 0 };
    const facingX = facing.length > 0 ? facing.x : 0;
    const facingY = facing.length > 0 ? facing.z : -1;

    let aimX = facingX;
    let aimY = facingY;
    let aimPointX: number | null = null;
    let aimPointZ: number | null = null;
    if (this.touchAimActive) {
      aimX = this.touchAimX;
      aimY = this.touchAimY;
    } else if (this.pointerValid && predicted !== null && aimResolver) {
      const resolved = aimResolver(this.pointerX, this.pointerY, {
        x: predicted.x,
        z: predicted.z,
        facingX,
        facingZ: facingY,
      });
      if (resolved !== null) {
        aimX = resolved.aimX;
        aimY = resolved.aimY;
        if (resolved.pointX !== undefined && resolved.pointZ !== undefined) {
          aimPointX = resolved.pointX;
          aimPointZ = resolved.pointZ;
        }
      }
    }
    if (predicted !== null) {
      this.lastAimPoint = {
        x: aimPointX ?? predicted.x + aimX * 3,
        z: aimPointZ ?? predicted.z + aimY * 3,
      };
    }

    const dash = this.dashQueued || this.touchDashQueued;
    this.dashQueued = false;
    this.touchDashQueued = false;

    return {
      moveX,
      moveY,
      aimX: clampAxis(aimX),
      aimY: clampAxis(aimY),
      fire: this.touchAimActive || this.mouseFire,
      dash,
      interact: this.interactKey || this.touchInteract,
    };
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}
