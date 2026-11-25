import { Howl, Howler } from 'howler';
import { storage } from './storage';

// Multi-sampled recordings from Josh Comeau's button-sounds (MIT): sample N's press
// sits at N seconds and its release 200ms later, the layout its sprite map uses.
const CLICKS = {
  ui: { file: 'uhk-soft', samples: 6, volume: 0.4 },
  hover: { file: 'hi75-soft', samples: 7, volume: 0.12 },
  rotate: { file: 'hi75-knob', samples: 8, volume: 0.45 },
  place: { file: 'popper-dice', samples: 5, volume: 0.5 },
  invalid: { file: 'raddy-low', samples: 5, volume: 0.5 },
  chime: { file: 'tonal-on', samples: 4, volume: 0.35 },
  soundOn: { file: 'synth-on', samples: 8, volume: 0.35 },
  soundOff: { file: 'synth-off', samples: 8, volume: 0.35 },
} as const;

const ONE_SHOTS = {
  match: { file: 'matches', volume: 0.45 },
  win: { file: 'fanfare', volume: 0.5 },
  lose: { file: 'game_over', volume: 0.5 },
} as const;

export type ClickSound = keyof typeof CLICKS;
export type OneShot = keyof typeof ONE_SHOTS;
type Phase = 'press' | 'release';

const howls = new Map<string, Howl>();

function clickHowl(name: ClickSound): Howl {
  let howl = howls.get(name);
  if (!howl) {
    const { file, samples } = CLICKS[name];
    const sprite: Record<string, [number, number]> = {};
    for (let i = 1; i <= samples; i++) {
      sprite[`press${i}`] = [i * 1000, 190];
      sprite[`release${i}`] = [i * 1000 + 200, 790];
    }
    howl = new Howl({ src: [`/assets/sounds/button-sounds/${file}.mp3`], sprite });
    howls.set(name, howl);
  }
  return howl;
}

function oneShotHowl(name: OneShot): Howl {
  let howl = howls.get(name);
  if (!howl) {
    howl = new Howl({ src: [`/assets/sounds/${ONE_SHOTS[name].file}.mp3`], volume: ONE_SHOTS[name].volume });
    howls.set(name, howl);
  }
  return howl;
}

const jitter = (amount: number) => 1 + (Math.random() * 2 - 1) * amount;

export function click(name: ClickSound, phase: Phase = 'press', rate = jitter(0.06)) {
  const sample = 1 + Math.floor(Math.random() * CLICKS[name].samples);
  const howl = clickHowl(name);
  const id = howl.play(`${phase}${sample}`);
  howl.volume(CLICKS[name].volume, id);
  howl.rate(rate, id);
}

export function play(name: OneShot, rate = 1) {
  const howl = oneShotHowl(name);
  howl.stop();
  howl.rate(rate, howl.play());
}

export function comboChime(multiplier: number) {
  const semitones = Math.min(multiplier - 1, 6) * 2;
  click('chime', 'press', 2 ** (semitones / 12));
}

export function preload() {
  for (const name of Object.keys(CLICKS) as ClickSound[]) clickHowl(name);
  for (const name of Object.keys(ONE_SHOTS) as OneShot[]) oneShotHowl(name);
}

// Release listens on the window so it still fires when the pointer slides off the button.
export const clicky =
  (name: ClickSound = 'ui') =>
  (el: HTMLElement) => {
    el.addEventListener('pointerdown', () => {
      click(name, 'press');
      const done = () => {
        click(name, 'release');
        removeEventListener('pointerup', done);
        removeEventListener('pointercancel', done);
      };
      addEventListener('pointerup', done);
      addEventListener('pointercancel', done);
    });
  };

Howler.mute(storage.muted());

export function setMuted(muted: boolean) {
  storage.setMuted(muted);
  if (muted) {
    click('soundOff');
    setTimeout(() => Howler.mute(true), 350);
  } else {
    Howler.mute(false);
    click('soundOn');
  }
}
