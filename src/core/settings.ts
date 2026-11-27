/** Configurações do jogador, salvas localmente (com versão para migração futura). */
export interface Settings {
  version: 1;
  keybinds: string[];
  /** ms que a nota leva do topo até a linha de acerto */
  scrollTimeMs: number;
  /** compensação de saída de áudio (fones Bluetooth etc.), ms; positivo = áudio chega depois */
  audioOffsetMs: number;
  /** compensação de input (teclado lento etc.), ms; positivo = input chega depois */
  inputOffsetMs: number;
  volume: { master: number; music: number; sfx: number };
  hitSound: boolean;
  /** toca um clique no tempo exato de cada nota (para checar sincronia) */
  assistTick: boolean;
  autoplay: boolean;
  suddenDeath: boolean;
  /** id em src/content/characters.ts */
  character: string;
  /** pista inclinada (estrada de palco) */
  perspective: boolean;
  /** Bocchi joga no palco 3D; desligado = pista 2D (máquinas fracas) */
  bocchi3d: boolean;
  showDebug: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  keybinds: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
  scrollTimeMs: 900,
  audioOffsetMs: 0,
  inputOffsetMs: 0,
  volume: { master: 0.5, music: 0.7, sfx: 0.6 },
  hitSound: true,
  assistTick: false,
  autoplay: false,
  suddenDeath: false,
  character: 'bocchi',
  perspective: false,
  bocchi3d: true,
  showDebug: true,
};

const KEY = 'kessoku-beat:settings';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      ...structuredClone(DEFAULT_SETTINGS),
      ...parsed,
      volume: { ...DEFAULT_SETTINGS.volume, ...parsed.volume },
      version: 1,
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* armazenamento indisponível: segue sem salvar */
  }
}
