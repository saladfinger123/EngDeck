/** JS counterparts of the --vx-* rhythm tokens in globals.css. Pure constants only. */
export const easeArrive = [0.16, 1, 0.3, 1] as const;
export const easeDepart = [0.4, 0, 1, 1] as const;

export const duration = {
  feedback: 0.16,
  enter: 0.22,
  staggerItem: 0.28,
  overlay: 0.2,
  exit: 0.15,
  theme: 0.2,
} as const;

export const staggerStep = 0.035;
export const staggerCap = 0.34;
export const rise = 6;
export const lift = -2;
