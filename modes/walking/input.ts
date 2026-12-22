const forwardKeys = ['KeyW', 'ArrowUp'],
  backKeys = ['KeyS', 'ArrowDown'];
const rightKeys = ['KeyD', 'ArrowRight'],
  leftKeys = ['KeyA', 'ArrowLeft'];
const sprintKeys = ['ShiftLeft', 'ShiftRight'];
export const movementKeys = new Set([
  ...forwardKeys,
  ...backKeys,
  ...rightKeys,
  ...leftKeys,
  ...sprintKeys,
]);

// Keyboard and a virtual stick can steer simultaneously.
export function walkingInput(keys: ReadonlySet<string>, forward = 0, side = 0) {
  const down = (group: string[]) => Number(group.some((k) => keys.has(k)));
  return {
    f: forward + down(forwardKeys) - down(backKeys),
    s: side + down(rightKeys) - down(leftKeys),
    sprint: !!down(sprintKeys),
  };
}
