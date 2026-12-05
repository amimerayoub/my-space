/** Human-readable calculator errors; pos points the caret at the problem. */
export class CalcError extends Error {
  pos: number;
  constructor(msg: string, pos = 0) {
    super(msg);
    this.pos = pos;
  }
}

export const mathError = (pos = 0) => new CalcError('Math ERROR', pos);
export const syntaxError = (pos = 0) => new CalcError('Syntax ERROR', pos);
export const stackError = () => new CalcError('Stack ERROR');
export const timeError = () => new CalcError('Time ERROR');
