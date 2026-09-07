/**
 * interpreter/Signals.js - control-flow signals raised while executing.
 *
 * Statements throw these instead of using return codes, so they can unwind
 * through nested blocks. Each consumer catches only the signals it owns.
 */

/** `jump` - caught by the top-level interpret loop to move the program counter. */
export class GotoSignal {
  /** @param {string} labelName */
  constructor(labelName) {
    this.labelName = labelName;
  }
}

/** `result` - caught by the verb caller. */
export class ReturnSignal {
  /** @param {import('../core/Value.js').Value} value */
  constructor(value) {
    this.value = value;
  }
}

/** `break` - caught by loops. */
export class BreakSignal {}

/** `continue` - caught by loops. */
export class ContinueSignal {}
