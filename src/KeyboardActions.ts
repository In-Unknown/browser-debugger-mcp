import type { Locator, Page } from 'playwright';

export interface KeyboardOptions {
  key?: string | string[];
  sequence?: KeyboardStep[];
  delay?: number;
  waitForSelector?: string;
}

type KeyboardStep = string | {
  up?: string[];
  down?: string[];
  press?: string;
  text?: string;
  delayMs?: number;
  waitForSelector?: string;
};

interface Group {
  up: string[];
  down: string[];
  tap: string[];
  text?: string;
  delayMs: number;
  waitForSelector?: string;
}

const aliases: Record<string, string> = {
  ctrl: 'Control', cmd: 'Meta', command: 'Meta', win: 'Meta', option: 'Alt',
  esc: 'Escape', return: 'Enter', del: 'Delete', spacebar: 'Space', plus: '+',
  ctrlormeta: 'ControlOrMeta', left: 'ArrowLeft', right: 'ArrowRight',
  up: 'ArrowUp', down: 'ArrowDown'
};
const namedKeys = [
  'Control', 'Alt', 'Shift', 'Meta', 'ControlOrMeta', 'Enter', 'Tab', 'Escape',
  'Space', 'Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'CapsLock', 'NumLock',
  'ScrollLock', 'Pause', 'ContextMenu', 'NumpadEnter', 'NumpadAdd', 'NumpadSubtract',
  'NumpadMultiply', 'NumpadDivide', 'NumpadDecimal', 'Backquote', 'Minus', 'Equal',
  'BracketLeft', 'BracketRight', 'Backslash', 'Semicolon', 'Quote', 'Comma', 'Period', 'Slash'
];
for (const key of namedKeys) aliases[key.toLowerCase()] = key;

function normalizeKey(input: string): string {
  if (typeof input !== 'string') throw new Error('Expected a key name');
  if (input === ' ') return 'Space';
  const key = input.trim();
  // Physical codes let Playwright apply a Shift held by an earlier group.
  if (/^(Key)?[A-Z]$/i.test(key)) return 'Key' + key.slice(-1).toUpperCase();
  if (/^(Digit)?[0-9]$/i.test(key)) return 'Digit' + key.slice(-1);
  if (/^[!-~]$/.test(key)) return key;
  if (/^Numpad[0-9]$/i.test(key)) return 'Numpad' + key.slice(-1);
  if (/^F([1-9]|1[0-2])$/i.test(key)) return key.toUpperCase();
  const name = aliases[key.toLowerCase()];
  if (name === 'ControlOrMeta') return process.platform === 'darwin' ? 'Meta' : 'Control';
  if (typeof name === 'string') return name;
  throw new Error('Unknown key name. Use Enter, Ctrl+A, ArrowDown or text for literal input.');
}

function keyList(value: string[] | undefined): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.length) throw new Error('down and up require nonempty key arrays');
  return value.map(normalizeKey);
}

function parseGroup(step: KeyboardStep, held: Set<string>): Group {
  const group = typeof step === 'string' ? { press: step } : step;
  if (!group || typeof group !== 'object' || Array.isArray(group) ||
      Object.keys(group).some(k => !['up', 'down', 'press', 'text', 'delayMs', 'waitForSelector'].includes(k))) {
    throw new Error('Expected a shortcut string or a keyboard group');
  }
  const { press, text, waitForSelector, delayMs = 0 } = group;
  if (press !== undefined && typeof press !== 'string') throw new Error('press must be a shortcut string');
  if (text !== undefined && (typeof text !== 'string' || !text || press !== undefined)) {
    throw new Error('Use either press or nonempty text in one group');
  }
  if (waitForSelector !== undefined && (typeof waitForSelector !== 'string' || !waitForSelector.trim())) {
    throw new Error('waitForSelector must be a nonempty selector');
  }
  if (!Number.isInteger(delayMs) || delayMs < 0) throw new Error('delayMs must be a nonnegative integer');
  const up = keyList(group.up);
  const down = keyList(group.down);
  const tap = press === undefined ? [] : press === '+' ? ['+'] : press.split('+').map(normalizeKey);
  if (!up.length && !down.length && !tap.length && !text && !delayMs && !waitForSelector) {
    throw new Error('Empty keyboard group');
  }
  for (const key of up) {
    if (!held.delete(key)) throw new Error('Cannot release a key that is not held');
  }
  for (const key of down) {
    if (held.has(key)) throw new Error('Key already held');
    held.add(key);
  }
  if (new Set(tap).size !== tap.length) throw new Error('Duplicate key in shortcut');
  if (tap.length && held.has(tap[tap.length - 1])) throw new Error('Release the held key before tapping it');
  return { up, down, tap: tap.filter(key => !held.has(key)), text, delayMs, waitForSelector };
}

export async function runKeyboard(
  page: Page, locate: (target: string) => Locator, deadline: number,
  selector: string | undefined, action: string, value: string | undefined, options: KeyboardOptions
) {
  const { key, delay = 0, sequence, waitForSelector } = options;
  const held = new Set<string>();
  let completedSteps = 0;
  let step = 0;
  let actionPerformed = false;
  let phase = 'validate';
  let error: string | undefined;
  const remaining = () => {
    const ms = deadline - Date.now();
    if (ms <= 0) throw new Error('Keyboard action timed out');
    return ms;
  };
  const sleep = async (ms: number) => {
    if (ms > 0) {
      await new Promise(resolve => setTimeout(resolve, Math.min(ms, remaining())));
      remaining();
    }
  };
  const release = async (key: string) => {
    await page.keyboard.up(key);
    held.delete(key);
  };
  const hold = async (key: string) => {
    remaining();
    held.add(key);
    await page.keyboard.down(key);
    actionPerformed = true;
  };
  const releaseFailures: string[] = [];
  try {
    let steps: KeyboardStep[];
    if (action === 'press') {
      if (typeof key !== 'string' && (!Array.isArray(key) || !key.length)) {
        throw new Error('press requires key: a shortcut string or a nonempty array of shortcuts');
      }
      steps = typeof key === 'string' ? [key] : key;
    } else if (action === 'type') {
      if (!value) throw new Error('type requires value');
      steps = [{ text: value }];
    } else {
      if (!Array.isArray(sequence) || !sequence.length) throw new Error('sequence requires a nonempty array');
      steps = sequence;
    }
    if (!Number.isInteger(delay) || delay < 0) throw new Error('delay must be a nonnegative integer');
    if (waitForSelector !== undefined && (typeof waitForSelector !== 'string' || !waitForSelector.trim())) {
      throw new Error('waitForSelector must be a nonempty selector');
    }
    // Validate every group before focusing or sending any keyboard events.
    const planned = new Set<string>();
    const groups = steps.map((entry, index) => {
      step = index + 1;
      if (action === 'press' && typeof entry !== 'string') {
        throw new Error('Each key must be a shortcut string. Use sequence for objects.');
      }
      return parseGroup(entry, planned);
    });
    step = 0;
    if (selector) {
      phase = 'focus';
      const element = locate(selector);
      await element.focus({ timeout: remaining() });
      if (!await element.evaluate(el => el.matches(':focus'), undefined, { timeout: remaining() })) {
        throw new Error('Target did not receive focus');
      }
    }
    for (const group of groups) {
      step++;
      phase = 'input';
      remaining();
      for (const key of group.up) await release(key);
      for (const key of group.down) await hold(key);
      for (const key of group.tap) await hold(key);
      for (const key of [...group.tap].reverse()) await release(key);
      if (group.text) {
        let first = true;
        for (const char of group.text) {
          if (!first) await sleep(delay);
          remaining();
          await page.keyboard.type(char);
          actionPerformed = true;
          first = false;
        }
      }
      phase = 'delay';
      await sleep(group.delayMs);
      if (group.waitForSelector) {
        phase = 'wait';
        await locate(group.waitForSelector).waitFor({ state: 'visible', timeout: remaining() });
      }
      completedSteps++;
    }
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  } finally {
    for (const key of Array.from(held).reverse()) {
      try {
        await release(key);
      } catch {
        if (!page.isClosed()) releaseFailures.push(key);
      }
    }
  }
  if (releaseFailures.length && !error) {
    phase = 'release';
    error = 'Could not release all keys';
  }
  if (!error && waitForSelector) {
    phase = 'waitForSelector';
    try {
      await locate(waitForSelector).waitFor({ state: 'visible', timeout: remaining() });
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }
  if (error) {
    return {
      success: false, error, phase, actionPerformed, completedSteps,
      failedStep: step > completedSteps ? step : undefined,
      unreleasedKeys: releaseFailures.length ? releaseFailures : undefined
    };
  }
  return { success: true, completedSteps, actionPerformed, message: `Completed ${action}` };
}
