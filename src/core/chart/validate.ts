import type { ChartV2 } from './types';

export class ChartError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Chart inválido:\n- ${problems.join('\n- ')}`);
    this.name = 'ChartError';
    this.problems = problems;
  }
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Valida um JSON desconhecido como ChartV2. Lança ChartError com todos os problemas. */
export function validateChart(raw: unknown): ChartV2 {
  const p: string[] = [];
  if (!isObj(raw)) throw new ChartError(['não é um objeto']);

  if (raw.format !== 'kessoku-chart') p.push('format deve ser "kessoku-chart"');
  if (raw.version !== 2) p.push(`version não suportada: ${String(raw.version)}`);
  if (typeof raw.song !== 'string' || !raw.song) p.push('song ausente');
  const diff = raw.difficulty;
  if (!isObj(diff) || typeof diff.name !== 'string' || !isNum(diff.level))
    p.push('difficulty deve ter name e level');
  const lanes = raw.lanes;
  if (!isNum(lanes) || !Number.isInteger(lanes) || lanes < 1 || lanes > 10)
    p.push('lanes deve ser inteiro entre 1 e 10');
  if (
    raw.instrument !== undefined &&
    !['guitar', 'drums', 'bass'].includes(raw.instrument as string)
  )
    p.push('instrument deve ser guitar, drums ou bass');
  if (!isNum(raw.offsetMs)) p.push('offsetMs deve ser número');

  if (!Array.isArray(raw.timing) || raw.timing.length === 0) p.push('timing vazio');
  else {
    raw.timing.forEach((t, i) => {
      if (!isObj(t) || !isNum(t.beat) || !isNum(t.bpm) || t.bpm <= 0 || t.beat < 0)
        p.push(`timing[${i}] inválido`);
    });
    if (!raw.timing.some((t) => isObj(t) && t.beat === 0))
      p.push('timing precisa de ponto no beat 0');
  }

  if (!Array.isArray(raw.notes)) p.push('notes deve ser array');
  else {
    const laneCount = isNum(lanes) ? lanes : 0;
    raw.notes.forEach((n, i) => {
      if (!isObj(n) || !isNum(n.beat) || n.beat < 0)
        return void p.push(`notes[${i}]: beat inválido`);
      if (!isNum(n.lane) || !Number.isInteger(n.lane) || n.lane < 0 || n.lane >= laneCount)
        p.push(`notes[${i}]: lane inválida (${String(n.lane)})`);
      if (n.length !== undefined && (!isNum(n.length) || n.length < 0))
        p.push(`notes[${i}]: length inválido`);
      const len = isNum(n.length) ? n.length : 0;
      if (n.slideTo !== undefined) {
        const t = n.slideTo;
        if (!isNum(t) || !Number.isInteger(t) || t < 0 || t >= laneCount || t === n.lane)
          p.push(`notes[${i}]: slideTo inválido (outra lane da pista)`);
        if (len <= 0) p.push(`notes[${i}]: slide precisa de length`);
      }
      if (n.bend !== undefined && (!isNum(n.bend) || n.bend <= 0 || n.bend >= len))
        p.push(`notes[${i}]: bend deve cair dentro do hold`);
    });
    if (p.length === 0) p.push(...findOverlaps(raw.notes as ChartV2['notes']));
  }

  if (raw.sections !== undefined) {
    if (!Array.isArray(raw.sections)) p.push('sections deve ser array');
    else
      raw.sections.forEach((s, i) => {
        if (!isObj(s) || s.kind !== 'solo')
          return void p.push(`sections[${i}]: kind deve ser "solo"`);
        if (!isNum(s.beat) || !isNum(s.endBeat) || s.beat < 0 || s.endBeat <= s.beat)
          p.push(`sections[${i}]: beat/endBeat inválidos`);
      });
  }

  if (p.length) throw new ChartError(p);
  return raw as unknown as ChartV2;
}

/** Notas na mesma lane que colidem (mesmo beat, ou dentro de um hold). */
function findOverlaps(notes: ChartV2['notes']): string[] {
  const out: string[] = [];
  const byLane = new Map<number, { beat: number; end: number }[]>();
  for (const n of notes) {
    const list = byLane.get(n.lane) ?? [];
    list.push({ beat: n.beat, end: n.beat + (n.length ?? 0) });
    byLane.set(n.lane, list);
  }
  const EPS = 1e-6;
  for (const [lane, list] of byLane) {
    list.sort((a, b) => a.beat - b.beat);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1]!;
      const cur = list[i]!;
      if (cur.beat <= prev.end + EPS)
        out.push(`lane ${lane}: nota no beat ${cur.beat} colide com nota no beat ${prev.beat}`);
    }
  }
  return out;
}
