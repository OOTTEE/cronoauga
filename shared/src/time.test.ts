import { describe, expect, it } from 'vitest';
import { formatTime, formatTotal, parseTime } from './time.ts';

describe('time', () => {
  it('parseTime acepta segundos, mm:ss.cc, coma decimal e só díxitos', () => {
    expect(['35.42', '35,42', '1:05.3', '10542', '35'].map(parseTime)).toEqual([
      3542, 3542, 6530, 6542, 3500,
    ]);
  });

  it('parseTime rexeita entradas inválidas', () => {
    expect(['', 'abc', '1:75.00', '1.2.3'].map(parseTime)).toEqual([null, null, null, null]);
  });

  it('formatea tempos de proba e o TOTAL como a folla Resumo (mm:ss.cc)', () => {
    expect([formatTime(3542), formatTime(6507), formatTotal(17538)]).toEqual([
      '35.42',
      '1:05.07',
      '02:55.38',
    ]);
  });
});
