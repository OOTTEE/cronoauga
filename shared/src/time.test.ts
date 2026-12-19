import { describe, expect, it } from 'vitest';
import { formatTime, formatTotal, normalizeCronoTime, parseStrictCronoTime, parseTime } from './time.ts';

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

  it('normalizeCronoTime e parseStrictCronoTime normalizan variantes e rexeitan lecturas non válidas', () => {
    expect(normalizeCronoTime('00:32.45')).toBe('00:32.45');
    expect(normalizeCronoTime('0:32.45')).toBe('00:32.45');
    expect(normalizeCronoTime('00:32,45')).toBe('00:32.45');
    expect(normalizeCronoTime('32.45')).toBe('00:32.45');
    // Pantalla H:MM'SS"mmm: a terceira cifra descártase
    expect(normalizeCronoTime(`0:01'05"239`)).toBe('01:05.23');
    expect(normalizeCronoTime('0:00:34.567')).toBe('00:34.56');
    expect(normalizeCronoTime(`0:75'00"000`)).toBeNull();
    expect(normalizeCronoTime('00:75.00')).toBeNull();
    expect(normalizeCronoTime('abc')).toBeNull();
    expect(normalizeCronoTime('')).toBeNull();

    expect(parseStrictCronoTime('00:32.45')).toBe(3245);
    expect(parseStrictCronoTime('0:32.45')).toBeNull();
    expect(parseStrictCronoTime('00:65.00')).toBeNull();
  });
});
