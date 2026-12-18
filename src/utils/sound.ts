import type { DropKind } from '../types';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.09,
    delay = 0,
    endFreq?: number
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (typeof endFreq === 'number') {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playHit(combo: number, kind: DropKind = 'normal'): void {
    // Gentle pentatonic pitch climb with combo
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const base = scale[Math.min(scale.length - 1, Math.max(0, (combo - 1) % scale.length))];
    const octaveBoost = combo > 6 ? 1.122 : 1;

    this.playTone(base * octaveBoost, 0.14, 'triangle', 0.085, 0, base * octaveBoost * 1.03);

    if (kind === 'heal') {
      this.playTone(659.25, 0.18, 'sine', 0.08, 0.05);
      this.playTone(987.77, 0.24, 'sine', 0.075, 0.11);
    } else if (kind === 'slow') {
      this.playTone(880, 0.2, 'sine', 0.07, 0.04, 660);
      this.playTone(1174.66, 0.26, 'sine', 0.06, 0.09, 987.77);
    } else if (kind === 'clear') {
      this.playTone(523.25, 0.22, 'triangle', 0.075, 0.04);
      this.playTone(659.25, 0.22, 'triangle', 0.075, 0.09);
      this.playTone(783.99, 0.26, 'triangle', 0.075, 0.14);
      this.playTone(1046.5, 0.34, 'sine', 0.08, 0.19);
    }
  }

  playWrong(): void {
    this.playTone(210, 0.08, 'triangle', 0.05, 0, 175);
    this.playTone(175, 0.09, 'triangle', 0.04, 0.055, 150);
  }

  playSplash(): void {
    this.playTone(220, 0.22, 'sine', 0.1, 0, 92);
    this.playTone(145, 0.18, 'triangle', 0.06, 0.03, 72);
  }

  playStageUp(): void {
    this.playTone(523.25, 0.18, 'sine', 0.07, 0);
    this.playTone(659.25, 0.18, 'sine', 0.07, 0.08);
    this.playTone(783.99, 0.28, 'sine', 0.08, 0.16);
  }

  playGameOver(): void {
    this.playTone(392.0, 0.24, 'triangle', 0.075, 0);
    this.playTone(349.23, 0.24, 'triangle', 0.07, 0.15);
    this.playTone(293.66, 0.36, 'sine', 0.075, 0.3);
  }
}

export const sound = new SoundEngine();
