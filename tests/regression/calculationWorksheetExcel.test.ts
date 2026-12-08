import { describe, expect, it } from 'vitest';
import { buildEventCalculationWorkbook } from '../../src/modules/events/services/calculationWorksheetExcel';
import type {
  EventCategory,
  TournamentEntry,
  TournamentEvent,
  TournamentMatch,
  TournamentPair,
} from '../../src/modules/events/types';

const makeEntry = (id: string, name: string): TournamentEntry => ({
  email: `${id}@teste.com`,
  name,
  nickname: name,
  pin: id.toUpperCase(),
  joinedAt: 1,
  gender: 'M',
  categoryIds: ['cat1'],
});

const makePair = (id: string, p1: TournamentEntry, p2: TournamentEntry): TournamentPair => ({
  id,
  categoryId: 'cat1',
  teamCode: id,
  p1,
  p2,
});

const baseCategory: EventCategory = {
  id: 'cat1',
  name: 'Masculina A',
  abbreviation: 'MA',
  priority: 1,
};

const makeBaseEvent = (overrides: Partial<TournamentEvent> = {}): TournamentEvent => ({
  pin: 'EVT1',
  name: 'Torneio Teste',
  ownerEmail: 'admin@teste.com',
  eventType: 'Torneio',
  setsCount: 1,
  entries: [],
  pairs: [],
  matches: [],
  categories: [baseCategory],
  ...overrides,
});

describe('calculationWorksheetExcel', () => {
  it('preenche apenas os placares de partidas finalizadas em evento comum', () => {
    const e1 = makeEntry('e1', 'Ana');
    const e2 = makeEntry('e2', 'Bia');
    const e3 = makeEntry('e3', 'Carla');
    const e4 = makeEntry('e4', 'Dani');
    const p1 = makePair('T1', e1, e2);
    const p2 = makePair('T2', e3, e4);

    const matches: TournamentMatch[] = [
      {
        id: 'm1',
        matchNumber: 1,
        categoryId: 'cat1',
        phase: 'chave1',
        pair1Id: 'T1',
        pair2Id: 'T2',
        status: 'finished',
        scores: [{ p1: 6, p2: 4 }],
      },
      {
        id: 'm2',
        matchNumber: 2,
        categoryId: 'cat1',
        phase: 'chave1',
        pair1Id: 'T2',
        pair2Id: 'T1',
        status: 'live',
        scores: [{ p1: 3, p2: 2 }],
      },
      {
        id: 'm3',
        matchNumber: 3,
        categoryId: 'cat1',
        phase: 'chave1',
        pair1Id: 'T1',
        pair2Id: 'T2',
        status: 'waiting',
      },
    ];

    const workbook = buildEventCalculationWorkbook(
      makeBaseEvent(),
      [baseCategory],
      [e1, e2, e3, e4],
      [p1, p2],
      matches,
    );
    const sumSheet = workbook.Sheets['MA_sum'];

    // Linha 3 (index 0): partida finalizada 6 x 4
    expect(sumSheet['E3']?.v).toBe(6);
    expect(sumSheet['F3']?.v).toBe(4);
    expect(sumSheet['E3']?.s?.fill?.fgColor?.rgb).toBe('DBEAFE');

    // Linha 4 (live) e Linha 5 (waiting): permanecem em branco
    expect(sumSheet['E4']).toBeUndefined();
    expect(sumSheet['F4']).toBeUndefined();
    expect(sumSheet['E5']).toBeUndefined();
    expect(sumSheet['F5']).toBeUndefined();
  });

  it('preenche múltiplos sets, ignora set não jogado 0x0 e lê fallback de result', () => {
    const e1 = makeEntry('e1', 'João');
    const e2 = makeEntry('e2', 'Pedro');
    const e3 = makeEntry('e3', 'Lucas');
    const e4 = makeEntry('e4', 'Mateus');
    const p1 = makePair('T1', e1, e2);
    const p2 = makePair('T2', e3, e4);

    const matches: TournamentMatch[] = [
      {
        id: 'm1',
        matchNumber: 1,
        categoryId: 'cat1',
        pair1Id: 'T1',
        pair2Id: 'T2',
        status: 'finished',
        scores: [
          { p1: 6, p2: 0 },
          { p1: 6, p2: 3 },
          { p1: 0, p2: 0 },
        ],
      },
      {
        id: 'm2',
        matchNumber: 2,
        categoryId: 'cat1',
        pair1Id: 'T2',
        pair2Id: 'T1',
        status: 'finished',
        result: '7-6(4) 3/6 10-8',
      },
    ];

    const workbook = buildEventCalculationWorkbook(
      makeBaseEvent({ setsCount: 3 }),
      [baseCategory],
      [e1, e2, e3, e4],
      [p1, p2],
      matches,
    );
    const sumSheet = workbook.Sheets['MA_sum'];

    // m1: 6x0, 6x3, 3o set vazio (0x0 ignorado)
    expect(sumSheet['E3']?.v).toBe(6);
    expect(sumSheet['F3']?.v).toBe(0);
    expect(sumSheet['G3']?.v).toBe(6);
    expect(sumSheet['H3']?.v).toBe(3);
    expect(sumSheet['I3']).toBeUndefined();
    expect(sumSheet['J3']).toBeUndefined();

    // m2: fallback de result com 3 sets (tiebreak entre parênteses)
    expect(sumSheet['E4']?.v).toBe(7);
    expect(sumSheet['F4']?.v).toBe(6);
    expect(sumSheet['G4']?.v).toBe(3);
    expect(sumSheet['H4']?.v).toBe(6);
    expect(sumSheet['I4']?.v).toBe(10);
    expect(sumSheet['J4']?.v).toBe(8);
  });

  it('no Super 8 de 1 set preserva fórmula quando soma 7 e usa valor real quando soma diferente de 7', () => {
    const e1 = makeEntry('e1', 'A');
    const e2 = makeEntry('e2', 'B');
    const e3 = makeEntry('e3', 'C');
    const e4 = makeEntry('e4', 'D');
    const p1 = makePair('T1', e1, e2);
    const p2 = makePair('T2', e3, e4);

    const matches: TournamentMatch[] = [
      {
        id: 'm1',
        matchNumber: 1,
        categoryId: 'cat1',
        pair1Id: 'T1',
        pair2Id: 'T2',
        status: 'finished',
        scores: [{ p1: 4, p2: 3 }],
      },
      {
        id: 'm2',
        matchNumber: 2,
        categoryId: 'cat1',
        pair1Id: 'T2',
        pair2Id: 'T1',
        status: 'finished',
        scores: [{ p1: 6, p2: 2 }],
      },
      {
        id: 'm3',
        matchNumber: 3,
        categoryId: 'cat1',
        pair1Id: 'T1',
        pair2Id: 'T2',
        status: 'waiting',
      },
    ];

    const workbook = buildEventCalculationWorkbook(
      makeBaseEvent({ eventType: 'Super 8', setsCount: 1 }),
      [baseCategory],
      [e1, e2, e3, e4],
      [p1, p2],
      matches,
    );
    const sumSheet = workbook.Sheets['MA_sum'];

    // m1 (4x3 -> soma 7): E3 = 4, F3 mantém fórmula 7 - E3
    expect(sumSheet['E3']?.v).toBe(4);
    expect(sumSheet['F3']?.f).toBe('IF(LEN(E3)>0,7-E3,"")');

    // m2 (6x2 -> soma 8 != 7): E4 = 6, F4 = 2 direto
    expect(sumSheet['E4']?.v).toBe(6);
    expect(sumSheet['F4']?.v).toBe(2);
    expect(sumSheet['F4']?.f).toBeUndefined();

    // m3 (waiting): E5 vazio, F5 mantém fórmula 7 - E5
    expect(sumSheet['E5']).toBeUndefined();
    expect(sumSheet['F5']?.f).toBe('IF(LEN(E5)>0,7-E5,"")');
  });

  it('no Super 8 Individual omite % games pró na aba _calc e mantém nos demais formatos', () => {
    const e1 = makeEntry('e1', 'A');
    const e2 = makeEntry('e2', 'B');
    const e3 = makeEntry('e3', 'C');
    const e4 = makeEntry('e4', 'D');
    const p1 = makePair('T1', e1, e2);
    const p2 = makePair('T2', e3, e4);
    const matches: TournamentMatch[] = [
      {
        id: 'm1',
        matchNumber: 1,
        categoryId: 'cat1',
        pair1Id: 'T1',
        pair2Id: 'T2',
        status: 'finished',
        scores: [{ p1: 4, p2: 3 }],
      },
    ];

    const super8IndWorkbook = buildEventCalculationWorkbook(
      makeBaseEvent({ eventType: 'Super 8 individual', setsCount: 1 }),
      [baseCategory],
      [e1, e2, e3, e4],
      [p1, p2],
      matches,
    );
    const super8CalcSheet = super8IndWorkbook.Sheets['MA_calc'];
    expect(super8CalcSheet['K2']?.v).toBe('Sorteio comissão*');
    expect(super8CalcSheet['L2']?.v).toBe('Ordem matemática');
    expect(super8CalcSheet['M2']?.v).toBe('Classificação sem sorteio');
    expect(super8CalcSheet['N2']).toBeUndefined();
    expect(String(super8CalcSheet['K3']?.f)).toContain('SUMIF(');
    expect(String(super8CalcSheet['M3']?.f)).not.toContain('$K$3');
    expect(String(super8CalcSheet['D3']?.f)).toContain('$K$3:$K$');

    const super8DuplasWorkbook = buildEventCalculationWorkbook(
      makeBaseEvent({ eventType: 'Super 8 duplas', setsCount: 1 }),
      [baseCategory],
      [e1, e2, e3, e4],
      [p1, p2],
      matches,
    );
    const duplasCalcSheet = super8DuplasWorkbook.Sheets['MA_calc'];
    expect(duplasCalcSheet['K2']?.v).toBe('% games pró');
    expect(duplasCalcSheet['L2']?.v).toBe('Sorteio comissão*');
  });

  it('no Super 8 Duplas Fixas omite Saldo games confronto direto e % games pró na aba _calc', () => {
    const e1 = makeEntry('e1', 'A');
    const e2 = makeEntry('e2', 'B');
    const e3 = makeEntry('e3', 'C');
    const e4 = makeEntry('e4', 'D');
    const p1 = makePair('T1', e1, e2);
    const p2 = makePair('T2', e3, e4);
    const matches: TournamentMatch[] = [
      {
        id: 'm1',
        matchNumber: 1,
        categoryId: 'cat1',
        pair1Id: 'T1',
        pair2Id: 'T2',
        status: 'finished',
        scores: [{ p1: 4, p2: 3 }],
      },
    ];
    const fixedCategory: EventCategory = {
      ...baseCategory,
      scoreTarget: 'Time',
    };
    const workbook = buildEventCalculationWorkbook(
      makeBaseEvent({ eventType: 'Super 8', setsCount: 1 }),
      [fixedCategory],
      [e1, e2, e3, e4],
      [p1, p2],
      matches,
    );
    const calcSheet = workbook.Sheets['MA_calc'];
    expect(calcSheet['I2']?.v).toBe('Confronto direto');
    expect(calcSheet['J2']?.v).toBe('Sorteio comissão*');
    expect(calcSheet['K2']?.v).toBe('Ordem matemática');
    expect(calcSheet['L2']?.v).toBe('Classificação sem sorteio');
    expect(calcSheet['M2']).toBeUndefined();
    expect(String(calcSheet['J3']?.f)).toContain('SUMIF(');
    expect(String(calcSheet['L3']?.f)).not.toContain('$J$3');
    expect(String(calcSheet['D3']?.f)).toContain('$J$3:$J$');
  });
});
